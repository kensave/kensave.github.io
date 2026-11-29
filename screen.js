import { smoothCheckpointFlag as flag } from './flag-history.js?v=edge-3';
import { palette } from './palette.js';
// Terminal controls are produced here. Command input and model output stay text.
const esc = '\x1b';
const reset = esc + '[0m';
const clean = value => String(value).replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, '');
const paint = (style, text) => esc + '[' + style + 'm' + text + reset;

function link(label, url) {
    if (!/^https?:\/\//i.test(url)) return label;
    return esc + ']8;;' + url + esc + '\\' + paint('4;36', label) + esc + ']8;;' + esc + '\\';
}

// Parse text before applying ANSI so user-supplied escapes never reach xterm.
function inlineMarkdown(text) {
    const spans = /(`+)(.*?)\1|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*(.+?)\*\*|__(.+?)__|\*([^*\n]+)\*|(?<!\w)_([^_\n]+)_(?!\w)|~~(.+?)~~/g;
    return text.replace(spans, (_, ticks, code, label, url, bold, strong, italic, emphasis, strike) => {
        if (ticks) return paint('33', code);
        if (label) return link(label, url);
        if (bold || strong) return paint('1', bold || strong);
        if (strike) return paint('9', strike);
        return paint('3', italic || emphasis);
    });
}

function markdown(text) {
    let fence = '';
    return text.replace(/\r\n?/g, '\n').split('\n').map(line => {
        const marker = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
        if (marker && (!fence || (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()))) {
            if (fence) { fence = ''; return ''; }
            fence = marker[1];
            return paint('90', marker[2].trim() || 'code');
        }
        if (fence) return paint('33', '  ' + line);
        if (/^ {0,3}#{1,6} /.test(line)) return paint('1;36', inlineMarkdown(line.replace(/^ {0,3}#{1,6} /, '')));
        if (/^ {0,3}([-*])(?: *\1){2,} *$/.test(line)) return paint('90', '────────────');
        if (/^ *>/.test(line)) return paint('90', '│ ') + inlineMarkdown(line.replace(/^ *> ?/, ''));
        return inlineMarkdown(line.replace(/^( *)(?:[-*+]) /, '$1• '));
    }).join('\n');
}

function terminalTheme() {
    const [background, surface, , accent, foreground, muted] = palette();
    return { background, foreground, white: foreground, black: surface, green: '#78cf98', cyan: accent, brightCyan: accent, cursor: accent, yellow: foreground, brightBlack: muted, blue: palette()[2] };
}

export function createScreen(host, dispatch, names, interrupt) {
    const settings = {
        linkHandler: { activate(event, uri) {
            const url = new URL(uri, location.href);
            if (!['http:', 'https:'].includes(url.protocol)) return;
            if (!event.metaKey && !event.ctrlKey && !window.dispatchEvent(new CustomEvent('portfolio-open', { detail: url.href, cancelable: true }))) return;
            window.open(url.href, '_blank', 'noopener,noreferrer');
        } },
        cols: 80, rows: 24, fontSize: 13, fontFamily: 'Menlo, Consolas, monospace',
        convertEol: true, cursorBlink: true, screenReaderMode: true,
        theme: terminalTheme()
    };
    const stage = document.createElement('div');
    stage.className = 'cli-stage';
    const transcript = document.createElement('div');
    transcript.className = 'cli-transcript';
    const controls = document.createElement('div');
    controls.className = 'cli-controls';
    stage.append(transcript, controls);
    host.append(stage);

    // xterm virtualizes the transcript and reflows wrapped lines on resize.
    // A separate input surface keeps the prompt independent of its viewport.
    const output = new window.Terminal({ ...settings, rows: 21, scrollback: 5000, disableStdin: true });
    const term = new window.Terminal({ ...settings, scrollback: 0 });
    output.open(transcript);
    output.textarea.tabIndex = -1;
    output.textarea.setAttribute('aria-label', 'Terminal output');
    term.open(controls);
    transcript.addEventListener('click', () => {
        if (!output.hasSelection()) term.focus();
    });
    window.addEventListener('palettechange', () => {
        term.options.theme = output.options.theme = terminalTheme();
    });
    term.textarea.setAttribute('aria-label', 'Kenneth CLI command');
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const at = (row, col = 1) => esc + '[' + row + ';' + col + 'H';
    const erase = esc + '[2K';
    const history = [];
    let historyIndex = 0, draft = '', value = [], cursor = 0;
    let state = 'Ready', welcome = true, frame = 0;
    let generation = 0, queue = Promise.resolve(), pendingWrites = 0;
    const menu = document.createElement('div');
    menu.className = 'slash-menu';
    menu.id = 'slash-menu';
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('aria-label', 'Slash commands');
    menu.hidden = true;
    host.append(menu);
    term.textarea.setAttribute('role', 'combobox');
    term.textarea.setAttribute('aria-controls', menu.id);
    term.textarea.setAttribute('aria-autocomplete', 'list');
    let selected = 0, dismissed = false, lastList = '', menuOpen = false, menuTop = 0;
    let dividerCache = '', badgeStart = 0, badgeEnd = 0;
    function updateDivider() {
        const { baseY, viewportY } = output.buffer.active;
        const count = menuOpen ? 0 : baseY - viewportY;
        const label = count ? ' ↓ ' + count + (count === 1 ? ' line' : ' lines') +
            (term.cols < 22 ? ' ' : ' below ') : '';
        const left = Math.floor((term.cols - label.length) / 2);
        badgeStart = left;
        badgeEnd = left + label.length;
        const line = paint('34', '─'.repeat(left)) + (label ? paint('90', label) : '') +
            paint('34', '─'.repeat(term.cols - badgeEnd));
        if (line === dividerCache) return;
        dividerCache = line;
        term.write(esc + '7' + at(term.rows - 2) + line + esc + '8');
    }
    output.onScroll(updateDivider);
    output.onWriteParsed(updateDivider);
    let question;
    function ask(title, options) {
        return new Promise(resolve => {
            question = { title, options, resolve };
            selected = 0;
            footer();
            term.focus();
        });
    }
    function choose(index) {
        if (!question) { execute(choices()[index]); return; }
        const { resolve } = question;
        question = undefined;
        selected = 0;
        footer();
        resolve(index);
    }
    document.addEventListener('pointerdown', event => {
        if (question && !host.contains(event.target)) choose(0);
    });
    function choices() {
        if (question) return question.options;
        const prefix = value.join('').toLowerCase();
        return !dismissed && prefix.startsWith('/') ? names.map(name => '/' + name).filter(name => name.startsWith(prefix)) : [];
    }
    function showMenu(options) {
        const key = options.join(' ') + ':' + selected;
        if (key === lastList) return;
        lastList = key;
        const open = options.length > 0;
        if (open !== menuOpen) {
            menuOpen = open;
            stage.classList.toggle('menu-open', open);

        }
        if (open) {
            const first = Math.max(0, selected - 7);
            const shown = options.slice(first, first + 8);
            menuTop = output.rows - shown.length + 1;
            const title = question?.title || 'Slash commands';
            menu.setAttribute('aria-label', title);
            let view = esc + '[2J' + at(menuTop - 2, 2) + paint('1;36', title.slice(0, term.cols - 1));
            shown.forEach((name, i) => {
                const active = first + i === selected;
                const row = (active ? ' › ' : '   ') + name;
                view += at(menuTop + i) + paint(active ? '7;36' : '0', row.padEnd(Math.min(32, term.cols - 1)));
            });
            if (options.length > shown.length) view += at(menuTop - 2, 19) + paint('90', (selected + 1) + '/' + options.length);
            term.write(view);
            statusCache = '';
            dividerCache = '';
        }
        menu.hidden = !options.length;
        term.textarea.setAttribute('aria-expanded', String(!!options.length));
        menu.replaceChildren();
        term.textarea.removeAttribute('aria-activedescendant');
        options.forEach((name, i) => {
            const option = document.createElement('div');
            option.id = 'slash-option-' + i;
            option.setAttribute('role', 'option');
            option.setAttribute('aria-selected', String(i === selected));
            option.textContent = name;
            option.addEventListener('pointerdown', event => event.preventDefault());
            option.addEventListener('click', () => { choose(i); term.focus(); });
            menu.append(option);
            if (i === selected) term.textarea.setAttribute('aria-activedescendant', option.id);
        });
        const active = menu.children[selected];
        if (active) menu.scrollTop = Math.max(0, active.offsetTop - menu.clientHeight + active.offsetHeight);
    }
    let caretOn = true;
    let blinkTimer;
    function paintCaret() {
        const left = Math.max(0, cursor - term.cols + 5);
        const character = value[cursor] === '\n' ? '↵' : value[cursor] || ' ';
        const focused = document.activeElement === term.textarea && document.hasFocus();
        const glyph = focused && caretOn ? paint('7', character) : character;
        const position = at(term.rows, 3 + cursor - left);
        term.write(position + glyph + position);
    }
    // Only the transcript scrolls inside xterm. Reveal the input by moving the page.
    const touchInput = matchMedia('(any-pointer: coarse)');
    const visual = window.visualViewport;
    let revealFrame = 0;
    function revealPrompt() {
        if (!touchInput.matches || revealFrame || document.activeElement !== term.textarea) return;
        revealFrame = requestAnimationFrame(() => {
            revealFrame = 0;
            if (document.activeElement !== term.textarea || !stage.getClientRects().length) return;
            const top = visual?.offsetTop ?? 0;
            const bottom = top + (visual?.height ?? window.innerHeight);
            // Overlay keyboards shrink the visual viewport without extending the page's scroll range.
            const inset = visual && visual.scale === 1 ? Math.max(0, window.innerHeight - visual.height) : 0;
            document.body.style.setProperty('--terminal-keyboard-inset', inset + 'px');
            const rect = controls.getBoundingClientRect();
            const footerTop = rect.bottom - 3 * rect.height / term.rows;
            const delta = rect.bottom + 20 > bottom ? rect.bottom + 20 - bottom :
                Math.min(0, footerTop - top - 12);
            if (Math.abs(delta) > 1) window.scrollBy({ top: delta, behavior: 'instant' });
        });
    }
    term.textarea.addEventListener('focus', revealPrompt);
    term.textarea.addEventListener('blur', () => document.body.style.removeProperty('--terminal-keyboard-inset'));
    controls.addEventListener('click', revealPrompt);
    visual?.addEventListener('resize', revealPrompt);
    window.addEventListener('resize', revealPrompt);

    function restartBlink() {
        clearInterval(blinkTimer);
        caretOn = true;
        paintCaret();
        if (!motion.matches && !document.hidden && document.hasFocus() && document.activeElement === term.textarea) {
            blinkTimer = setInterval(() => { caretOn = !caretOn; paintCaret(); }, 550);
        }
    }
    for (const target of [term.textarea, window]) {
        target.addEventListener('focus', restartBlink);
        target.addEventListener('blur', restartBlink);
    }
    document.addEventListener('visibilitychange', restartBlink);
    motion.addEventListener('change', restartBlink);
    let busy = false, shimmerLabel = '', shimmerTimer, shimmerStart = 0;
    let statusCache = '';
    function shimmerText(label) {
        const [background, , , , foreground] = palette();
        const channels = color => color.slice(1).match(/../g).map(hex => parseInt(hex, 16));
        const base = channels(background);
        const ink = channels(foreground);
        const center = (Math.floor((performance.now() - shimmerStart) / 50) / 2) % (label.length + 3);
        const shades = [0.90, 0.81, 0.72, 0.645, 0.57, 0.525, 0.48].map(weight => '38;2;' +
            ink.map((channel, i) => Math.round(base[i] + (channel - base[i]) * weight)).join(';'));
        return Array.from(label, (ch, i) => paint(shades[Math.min(6, 2 * Math.abs(i - center))], ch)).join('');
    }
    function paintShimmer() {
        term.write(esc + '7' + at(term.rows - 1, 4) + shimmerText(shimmerLabel) + esc + '8');
    }
    function syncShimmer() {
        const animate = shimmerLabel && !motion.matches && !document.hidden && document.hasFocus();
        if (animate && shimmerTimer === undefined) {
            shimmerStart = performance.now();
            paintShimmer();
            shimmerTimer = setInterval(paintShimmer, 50);
        } else if (!animate && shimmerTimer !== undefined) {
            clearInterval(shimmerTimer);
            shimmerTimer = undefined;
            if (shimmerLabel) term.write(esc + '7' + at(term.rows - 1, 4) + paint('36', shimmerLabel) + esc + '8');
        }
    }
    window.addEventListener('focus', syncShimmer);
    window.addEventListener('blur', syncShimmer);
    document.addEventListener('visibilitychange', syncShimmer);
    motion.addEventListener('change', syncShimmer);
    function footer() {
        const left = Math.max(0, cursor - term.cols + 5);
        const options = choices();
        showMenu(options);
        updateDivider();
        drawStatus();
        const visible = value.slice(left, left + term.cols - 4).join('').replace(/\n/g, '↵');
        term.write(esc + '7' + at(term.rows) + erase + paint('1;36', '❯ ') + visible + esc + '8');
        paintCaret();
    }
    function drawStatus() {
        const activity = pendingWrites && state === 'Ready' ? 'Streaming' : state;
        const key = [term.rows, term.cols, activity, busy, menuOpen].join('|');
        if (key === statusCache) return;
        statusCache = key;
        const hints = question ? ['↑↓ choose · Enter confirm · Esc skip', 'Enter confirm · Esc skip', 'Enter confirm'] : menuOpen
            ? ['↑↓ choose · Tab fill · Enter run · Esc close', '↑↓ choose · Enter run', 'Enter run']
            : ['Type / for commands   ↑ history   Ctrl-C cancel', '/ commands   ↑ history', '/ commands'];
        // Reserve status space by viewport width so activity changes never move the shortcuts.
        const hint = hints.find(text => text.length <= term.cols - 20) || '';
        const hintCol = term.cols - hint.length;
        const available = hintCol - (hint ? 6 : 3);
        const label = activity.length > available ? activity.slice(0, available - 1) + '…' : activity;
        const dot = paint(activity === 'Ready' ? '32' : '36', '●');
        shimmerLabel = busy || activity === 'Streaming' ? label : '';
        const statusText = shimmerTimer !== undefined && shimmerLabel ? shimmerText(label) : paint('36', label);
        term.write(esc + '7' +
            at(term.rows - 1) + erase + ' ' + dot + ' ' + statusText + (hint ? at(term.rows - 1, hintCol) + paint('90', hint) : '') + esc + '8');
        syncShimmer();
    }
    function splash() {
        const art = flag(frame);
        const wide = term.cols >= 59;
        let out = esc + '7';
        art.forEach((line, i) => { out += at(i + 2, 3) + line; });
        const row = wide ? 4 : 12, col = wide ? 27 : 3;
        out += at(row, col) + paint('1', 'Kenneth CLI') + at(row + 2, col) + 'Senior Software Engineer' +
            at(row + 3, col) + paint('36', 'Kiro CLI · AWS') + at(row + 5, col) + 'Try ' + paint('33', '/work') + ' or ' + paint('33', '/commands');
        output.write(out + esc + '8');
    }
    function resetView() {
        output.write(reset + esc + '[?25l' + esc + '[2J' + at(1));
        if (welcome) splash();
        footer();
    }
    function append(text, immediate = false) {
        const id = generation;
        if (++pendingWrites === 1) footer();
        queue = queue.then(async () => {
            if (id !== generation) return;
            // Keep SGR and hyperlink sequences intact across frame boundaries.
            const tokens = text.match(/\x1b\][^\x1b]*\x1b\\|\x1b\[[\d;]*[mK]|[^\x1b]/gu) || [];
            tokens.push('\r\n');
            let index = 0;
            let last = performance.now() - 16;
            while (id === generation && index < tokens.length) {
                const now = performance.now();
                const size = immediate || motion.matches || document.hidden ? tokens.length :
                    Math.max(1, Math.min(64, Math.round((now - last) * 0.85)));
                last = now;
                const chunk = tokens.slice(index, index + size).join('');
                index += size;
                await new Promise(done => output.write(chunk, done));
                if (index < tokens.length && !document.hidden) await new Promise(requestAnimationFrame);
            }
        }).finally(() => { if (--pendingWrites === 0) footer(); });
    }
    function execute(command) {
        if (!command.trim()) return;
        if (question) choose(0);
        dismissed = false; selected = 0;
        if (welcome) { welcome = false; resetView(); }
        if (history.at(-1) !== command) history.push(command);
        historyIndex = history.length;
        draft = '';
        value = []; cursor = 0;
        dispatch(command);
        footer();
    }
    function clear() {
        generation++; interrupt();
        history.length = historyIndex = 0;
        value = []; cursor = 0; draft = ''; dismissed = false; selected = 0; state = 'Ready';
        output.write(reset + esc + '[3J'); resetView();
    }
    function recall(delta) {
        if (historyIndex === history.length) draft = value.join('');
        historyIndex = Math.max(0, Math.min(history.length, historyIndex + delta));
        value = Array.from(history[historyIndex] ?? draft);
        cursor = value.length;
    }
    term.onData(data => {
        revealPrompt();
        restartBlink();
        const options = choices();
        if (options.length) {
            if (data === '\x1b[A' || data === '\x1b[B') {
                selected = (selected + (data === '\x1b[A' ? -1 : 1) + options.length) % options.length;
                footer(); return;
            }
            if (question) {
                if (data === '\r') choose(selected);
                else if (data === '\x1b' || data === '\x03') choose(0);
                else if (data === '\t') { selected = (selected + 1) % options.length; footer(); }
                return;
            }
            if (data === '\t') {
                value = Array.from(options[selected]); cursor = value.length;
                dismissed = true; footer(); return;
            }
            if (data === '\r') { execute(options[selected]); return; }
            if (data === '\x1b') { dismissed = true; footer(); return; }
        }
        selected = 0; dismissed = false;
        switch (data) {
            case '\r': execute(value.join('')); break;
            case '\x03': generation++; interrupt(); value = []; cursor = 0; output.write(reset + '\r\n'); break;
            case '\x0c': clear(); break;
            case '\x7f': if (cursor) value.splice(--cursor, 1); break;
            case '\x1b[3~': value.splice(cursor, 1); break;
            case '\x1b[D': cursor = Math.max(0, cursor - 1); break;
            case '\x1b[C': cursor = Math.min(value.length, cursor + 1); break;
            case '\x01': case '\x1b[H': cursor = 0; break;
            case '\x05': case '\x1b[F': cursor = value.length; break;
            case '\x1b[A': recall(-1); break;
            case '\x1b[B': recall(1); break;
            case '\t': {
                const prefix = value.join('').toLowerCase();
                const matches = names.filter(name => name.startsWith(prefix));
                if (prefix && matches.length === 1) {
                    value = Array.from('/' + matches[0]); cursor = value.length; dismissed = true;
                }
                break;
            }
            default: {
                if (data.startsWith(esc)) break;
                const chars = Array.from(clean(data.replace(/\r\n?/g, '\n'))).slice(0, 2048 - value.length);
                value.splice(cursor, 0, ...chars); cursor += chars.length;
            }
        }
        footer();
    });
    host.addEventListener('pointerdown', event => {
        const rect = controls.querySelector('.xterm-screen').getBoundingClientRect();
        const row = 1 + Math.floor((event.clientY - rect.top) * term.rows / rect.height);
        if (!menuOpen) {
            const col = Math.floor((event.clientX - rect.left) * term.cols / rect.width);
            if (row === term.rows - 2 && col >= badgeStart && col < badgeEnd) {
                event.preventDefault();
                output.scrollToBottom();
                term.focus();
            }
            return;
        }
        const options = choices();
        const index = Math.max(0, selected - 7) + row - menuTop;
        if (row >= menuTop && row <= output.rows && options[index]) {
            event.preventDefault();
            choose(index);
            term.focus();
        }
    });
    term.attachCustomKeyEventHandler(event => {
        if (!menuOpen && (event.key === 'PageUp' || event.key === 'PageDown')) {
            if (event.type === 'keydown') output.scrollPages(event.key === 'PageUp' ? -1 : 1);
            event.preventDefault();
            return false;
        }
        if (event.key === 'Enter' && event.shiftKey) {
            if (event.type === 'keydown' && value.length < 2048) {
                value.splice(cursor++, 0, '\n');
                restartBlink();
                footer();
            }
            event.preventDefault();
            return false;
        }
        return !(event.key === 'Tab' && event.shiftKey);
    });
    const probe = document.createElement('canvas').getContext('2d');
    probe.font = '13px Menlo, Consolas, monospace';
    const cell = Math.ceil(probe.measureText('W').width * devicePixelRatio) / devicePixelRatio;
    const sizeButton = document.getElementById('terminal-size');
    const desktop = host.closest('.desktop');
    let expanded = false;
    function fitTerminal() {
        const style = getComputedStyle(host);
        const width = host.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        if (width <= 0) return;
        const cols = Math.max(16, Math.min(expanded ? 120 : 80, Math.floor((width - 16) / cell)));
        const rowHeight = controls.querySelector('.xterm-screen').getBoundingClientRect().height / term.rows;
        const rows = expanded ? Math.max(24, Math.min(38, Math.floor((window.innerHeight - 120) / (rowHeight || 16)))) : 24;
        if (cols === term.cols && rows === term.rows) return;
        lastList = dividerCache = '';
        term.resize(cols, rows);
        output.resize(cols, rows - 3);
        stage.style.setProperty('--transcript-height', (100 * output.rows / rows) + '%');
        if (welcome) resetView();
        else footer();
    }
    sizeButton.addEventListener('click', () => {
        expanded = !expanded;
        desktop.classList.toggle('terminal-expanded', expanded);
        sizeButton.setAttribute('aria-expanded', String(expanded));
        sizeButton.title = expanded ? 'Restore terminal size' : 'Expand terminal';
        sizeButton.setAttribute('aria-label', sizeButton.title);
        fitTerminal();
        host.closest('.terminal-window').scrollIntoView({ block: 'nearest' });
        term.textarea.focus({ preventScroll: true });
    });
    new ResizeObserver(fitTerminal).observe(host);
    window.addEventListener('resize', fitTerminal);
    const timer = setInterval(() => {
        if (!welcome) { clearInterval(timer); return; }
        if (!menuOpen && !motion.matches && !document.hidden && document.hasFocus()) { frame = performance.now() / 1000; splash(); }
    }, 80);
    term.write(esc + '[?25l');
    resetView();
    if (!touchInput.matches && !location.hash && document.activeElement === document.body) {
        term.textarea.focus({ preventScroll: true });
    }
    return { execute, clear, ask, focus: () => term.focus(), setStatus(message, active = false) {
            state = clean(message);
            if (busy !== active) window.dispatchEvent(new CustomEvent('model-busy', { detail: active }));
            busy = active;
            drawStatus();
        },
        print(text, command) {
            if (!command) { append(markdown(clean(text))); return; }
            const background = esc + '[40m';
            const prompt = paint('1;36', '❯ ') + markdown(clean(text).replace(/^\$ /, ''));
            const shaded = prompt.replaceAll(reset, reset + background)
                .replaceAll('\n', esc + '[K\n');
            append('\n' + background + shaded + esc + '[K' + reset + '\n', true);
        },
        link(label, url) { append(link(clean(label), clean(url))); }
    };
}
