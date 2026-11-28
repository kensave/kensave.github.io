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

// Integrate unit-length tangents along the cloth. Each fold consumes fabric
// in depth, so the projected fly edge contracts without stretching the flag.
function flag(time) {
    const bits = [[1, 8], [2, 16], [4, 32], [64, 128]];
    const blue = [54, 101, 206], white = [244, 244, 248], red = [222, 45, 70];
    const stripes = [blue, white, red, red, white, blue];
    const columns = [];
    const step = 0.25;
    let x = 0, z = 0;
    for (let length = 0; length < 40; length += step) {
        const u = (length + step / 2) / 40;
        const gust = 0.78 + 0.15 * Math.sin(time * 0.67);
        const phase = 8 * u - 3 * time;
        const angle = u ** 0.65 * gust * (Math.sin(phase) + 0.34 * Math.sin(2 * phase + u));
        const nextX = x + step * Math.cos(angle);
        const nextZ = z + step * Math.sin(angle);
        const pixel = columns.length;
        if (pixel + 0.5 <= nextX) {
            const depth = z + (nextZ - z) * (pixel + 0.5 - x) / (nextX - x);
            const light = 0.60 + 0.40 * Math.max(0, Math.cos(angle + 0.65));
            columns.push({ top: 3 + 0.56 * depth + u * u * (1.7 + Math.sin(phase)), light });
        }
        x = nextX;
        z = nextZ;
    }
    return Array.from({ length: 8 }, (_, row) => {
        let line = '';
        for (let col = 0; col < 21; col++) {
            let mask = 0, light = 0, count = 0;
            const votes = new Map();
            for (let dx = 0; dx < 2; dx++) {
                const slice = columns[col * 2 + dx];
                if (!slice) continue;
                for (let dy = 0; dy < 4; dy++) {
                    const band = Math.floor((row * 4 + dy + 0.5 - slice.top) / 4);
                    if (band < 0 || band >= stripes.length) continue;
                    mask |= bits[dy][dx];
                    const color = stripes[band];
                    votes.set(color, (votes.get(color) || 0) + 1);
                    light += slice.light;
                    count++;
                }
            }
            if (!count) { line += ' '; continue; }
            // A terminal cell has one foreground color. Use its dominant stripe.
            const [color] = [...votes].sort((a, b) => b[1] - a[1])[0];
            const rgb = color.map(channel => Math.round(channel * light / count)).join(';');
            line += paint('38;2;' + rgb, String.fromCharCode(0x2800 + mask));
        }
        return line;
    });
}

function terminalTheme() {
    const [background, , , accent, foreground, muted] = palette();
    return { background, foreground, cyan: accent, brightCyan: accent, cursor: accent, yellow: foreground, brightBlack: muted, blue: palette()[2] };
}

export function createScreen(host, dispatch, names, interrupt) {
    const term = new window.Terminal({
        cols: 80, rows: 24, fontSize: 13, fontFamily: 'Menlo, Consolas, monospace',
        convertEol: true, cursorBlink: true, screenReaderMode: true,
        theme: terminalTheme()
    });
    term.open(host);
    window.addEventListener('palettechange', () => { term.options.theme = terminalTheme(); });
    term.textarea.setAttribute('aria-label', 'Kenneth CLI command');
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const at = (row, col = 1) => esc + '[' + row + ';' + col + 'H';
    const erase = esc + '[2K';
    const history = [];
    let historyIndex = 0, draft = '', value = [], cursor = 0;
    let state = 'Ready', welcome = true, frame = 0;
    let generation = 0, queue = Promise.resolve(), pendingWrites = 0;
    const log = [];
    // Rows 1–21 scroll independently. DEC save/restore protects the output
    // cursor while rendering the fixed status and the editable command line.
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
    function choices() {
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
            term.write(esc + (open ? '[?1049h' : '[?1049l'));
            if (!open) resetView();
        }
        if (open) {
            const first = Math.max(0, selected - 7);
            const shown = options.slice(first, first + 8);
            menuTop = 21 - shown.length + 1;
            let view = esc + '[2J' + at(menuTop - 2, 2) + paint('1;36', 'Slash commands');
            shown.forEach((name, i) => {
                const active = first + i === selected;
                const row = (active ? ' › ' : '   ') + name;
                view += at(menuTop + i) + paint(active ? '7;36' : '0', row.padEnd(Math.min(32, term.cols - 1)));
            });
            if (options.length > shown.length) view += at(menuTop - 2, 19) + paint('90', (selected + 1) + '/' + options.length);
            term.write(view);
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
            option.addEventListener('click', () => { execute(name); term.focus(); });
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
        term.write(esc + '7' + at(24, 3 + cursor - left) + glyph + esc + '8');
    }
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
    function footer() {
        const left = Math.max(0, cursor - term.cols + 5);
        const options = choices();
        showMenu(options);
        const hint = options.length ? '↑↓ choose · Tab fill · Enter run · Esc close' :
            term.cols >= 54 ? 'Type / for commands   ↑ history   Ctrl-C cancel' : '/ for commands';
        const activity = pendingWrites && state === 'Ready' ? 'Streaming' : state;
        const label = (' ● ' + activity).slice(0, term.cols - 2);
        const visible = value.slice(left, left + term.cols - 4).join('').replace(/\n/g, '↵');
        term.write(esc + '7' + at(22) + paint('34', '─'.repeat(term.cols - 1)) +
            at(23) + erase + paint('36', label) + paint('90', '  ' + hint.slice(0, Math.max(0, term.cols - label.length - 3))) +
            at(24) + erase + paint('1;36', '❯ ') + visible + esc + '8');
        paintCaret();
    }
    function splash() {
        const art = flag(frame);
        const wide = term.cols >= 59;
        let out = esc + '7';
        art.forEach((line, i) => { out += at(i + 2, 3) + line; });
        const row = wide ? 4 : 12, col = wide ? 27 : 3;
        out += at(row, col) + paint('1', 'Kenneth CLI') + at(row + 2, col) + 'Senior Software Engineer' +
            at(row + 3, col) + paint('36', 'Kiro CLI · AWS') + at(row + 5, col) + 'Try ' + paint('33', '/work') + ' or ' + paint('33', '/help');
        term.write(out + esc + '8');
    }
    function resetView() {
        term.write(esc + '[?25l' + esc + '[1;21r' + esc + '[2J' + at(1));
        if (welcome && !menuOpen) splash();
        else term.write(log.join(''));
        footer();
    }
    function append(text) {
        const id = generation;
        pendingWrites++;
        footer();
        queue = queue.then(async () => {
            const tokens = text.match(/\x1b\][^\x1b]*\x1b\\|\x1b\[[\d;]*m|[^\x1b]/gu) || [];
            const size = motion.matches ? tokens.length + 1 : 12;
            for (let i = 0; i < tokens.length; i += size) {
                if (id !== generation) return;
                const chunk = tokens.slice(i, i + size).join('');
                log.push(chunk);
                if (!menuOpen) term.write(chunk);
                if (i + size < tokens.length) await new Promise(done => setTimeout(done, 14));
            }
            if (id === generation) { log.push('\r\n'); if (!menuOpen) term.write('\r\n'); }
        }).finally(() => { pendingWrites--; footer(); });
    }
    function execute(command) {
        if (!command.trim()) return;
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
        log.length = history.length = historyIndex = 0;
        value = []; cursor = 0; draft = ''; dismissed = false; selected = 0; state = 'Ready';
        term.write(reset + esc + '[3J'); resetView();
    }
    function recall(delta) {
        if (historyIndex === history.length) draft = value.join('');
        historyIndex = Math.max(0, Math.min(history.length, historyIndex + delta));
        value = Array.from(history[historyIndex] ?? draft);
        cursor = value.length;
    }
    term.onData(data => {
        restartBlink();
        const options = choices();
        if (options.length) {
            if (data === '\x1b[A' || data === '\x1b[B') {
                selected = (selected + (data === '\x1b[A' ? -1 : 1) + options.length) % options.length;
                footer(); return;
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
            case '\x03': generation++; interrupt(); value = []; cursor = 0; term.write(reset + '\r\n'); break;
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
        if (!menuOpen) return;
        const rect = host.querySelector('.xterm-screen').getBoundingClientRect();
        const row = 1 + Math.floor((event.clientY - rect.top) * term.rows / rect.height);
        const options = choices();
        const index = Math.max(0, selected - 7) + row - menuTop;
        if (row >= menuTop && row <= 21 && options[index]) {
            event.preventDefault();
            execute(options[index]);
            term.focus();
        }
    });
    term.attachCustomKeyEventHandler(event => {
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
    new ResizeObserver(([entry]) => {
        lastList = '';
        term.resize(Math.max(16, Math.min(80, Math.floor((entry.contentRect.width - 16) / cell))), 24);
        resetView();
    }).observe(host);
    const timer = setInterval(() => {
        if (!welcome) { clearInterval(timer); return; }
        if (!menuOpen && !motion.matches && !document.hidden && document.hasFocus()) { frame = performance.now() / 1000; splash(); }
    }, 80);
    resetView();
    if (!location.hash && document.activeElement === document.body) {
        term.textarea.focus({ preventScroll: true });
    }
    return { execute, clear, focus: () => term.focus(), setStatus(message) { state = clean(message); footer(); },
        print(text, command) { append(command ? '\n' + paint('1;36', '❯ ') + markdown(clean(text).replace(/^\$ /, '')) : markdown(clean(text))); },
        link(label, url) { append(link(clean(label), clean(url))); }
    };
}
