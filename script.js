import { createScreen } from './screen.js?v=spacing-1';

const roles = [...document.querySelectorAll('#resume-view .position')].map(position => {
    const team = position.querySelector('h3').textContent;
    const title = position.querySelector('p').textContent;
    const dates = position.querySelector('.dates').textContent;
    const highlights = [...position.querySelectorAll('li')].map(item => '- ' + item.textContent);
    return { team, title, dates, highlights };
});
const career = roles.map(({ team, title, dates, highlights }) =>
    ['## ' + team, title + ' · ' + dates, ...highlights].join('\n')
).join('\n\n');

const commands = new Map([
    ['work', career],
    ['cli', [
        '# About Kenneth CLI',
        'Kenneth CLI is a command-line app that runs in your browser. I built the prompt and commands in JavaScript and used xterm.js to render the terminal.',
        'When you run a command, the app writes text and ANSI escape sequences into the terminal. That’s how Markdown gets its colors and emphasis, and how replies scroll while your prompt stays in place.',
        'Try `/work`, then press ↑ to recall it.'
    ].join('\n\n')],
    ['waves', 'The shoreline combines four directional wave components. A numerical solver finds the wave number at each depth using ω² = gk tanh(kh). Group velocity and refraction determine shoaling. A depth-based breaker index controls foam intensity, and a five-octave fractal series shapes the coast. Every Braille cell encodes eight independently sampled points.'],
    ['about', 'Kenneth Sánchez · Senior Software Engineer\nKiro CLI at AWS · Bellevue, WA\nFocus: code analysis, developer tools, and semantic context for coding agents.'],
    ['projects', [...document.querySelectorAll('.project-grid article')].map(
        (project) => project.querySelector('h3').textContent + ' · ' + project.querySelector('h3 + p').textContent
    ).join('\n\n')],
    ['skills', 'Languages: C#, C++, Java, JavaScript, TypeScript, and Rust.\nCloud: AWS Lambda, ECS, CloudFront, and distributed systems.\nDeveloper tools: code analysis, syntax parsing, application migration, and semantic search.']
]);

const mapUrl = new URL('world.html', location.href).href;
const resumeUrl = new URL('cv.html', location.href).href;
commands.set('explore', '# Explore\n[Interactive career map](' + mapUrl + ')\n[Résumé](' + resumeUrl + ')');
commands.set('resume', '[Read résumé, download PDF, or print](' + resumeUrl + ')');
const menu = ['clear', 'cli', 'commands', 'explore', 'projects', 'work'];
commands.set('commands', '# Commands\n\n/clear     Clear conversation and history\n/cli       About this CLI\n/commands  Show this list\n/explore   Open the interactive career map\n/projects  Browse open-source projects\n/work      Profile, career, skills, and open-source projects\n\nYou can also ask a question in plain language.\n\n## Editing\n\nShift+Enter adds a line. Enter sends.\nCtrl+A/E moves to line start/end. Ctrl+B/F moves one character.\nCtrl+P/N recalls previous/next history. Ctrl+D deletes forward.\nCtrl+W cuts a word. Ctrl+U/K cuts to line start/end. Ctrl+Y pastes the cut text.');
const markdownDemo = '# Kenneth Sánchez\n\nSenior Software Engineer on **Kiro CLI** at AWS.\n\n## Selected work\n- Created the Twinki terminal rendering engine.\n- Built the `/goal` and `/workflows` experiences.\n\n[Explore RobertoMCP on GitHub](https://github.com/kensave/roberto-mcp)';

const portfolioOverview = 'The portfolio covers Kenneth’s career at AWS, Amazon, Microsoft, and Mobilize.Net. It highlights what he built for Kiro CLI, his work on Microsoft Edge, his technical skills, and open-source projects including RobertoMCP and agent-memory-rs.\n\nType `/work` for the details. You can also explore the interactive career map, download or print his résumé, and find his GitHub and LinkedIn profiles.';

const facts = [
    'Kenneth Sánchez is a Senior Software Engineer on Kiro CLI at Amazon Web Services in Bellevue, Washington.',
    'At Kiro CLI, he created Knowledge, Code Intelligence, /goal, the Twinki terminal rendering engine, and the /workflows experience.',
    'His code intelligence work includes language-server integration, syntax parsing, and local semantic search.',
    'At Microsoft, he was a Software Engineer II on Edge and reduced enterprise search load time from about one minute to three seconds.',
    'At Amazon Seller Services, he worked on serverless micro-frontends using AWS Lambda and CloudFront.',
    'He was a Software Development Engineer II on Alexa Shopping at Amazon.',
    'At Mobilize.Net, he was a Senior Software Engineer working on application migration.',
    'He co-invented US Patent 12,764,034 for secure multi-model hosting and experimentation.',
    'His open-source projects include RobertoMCP for code analysis and agent-memory-rs for agent memory in Rust.',
    commands.get('skills'),
    'He studied Computer Engineering at Universidad de Costa Rica from 2008 to 2011.',
    portfolioOverview,
    ...career.split('\n\n'),
    commands.get('projects'),
    ...[...document.querySelectorAll('#work article a, .resume-contact a[href^="https"]')].map(link =>
        link.closest('#work')
            ? link.closest('article').querySelector('h3').textContent + ' · [' + link.textContent + '](' + link.href + ')'
            : 'Kenneth’s [' + link.textContent + '](' + link.href + ')')
];

const questionGuide = 'Ask about Kenneth’s career, skills, or projects. Try:\n\n' +
    '- Who is Kenneth?\n- What did he build at Kiro CLI?\n- What did he do at Microsoft?\n- What open-source projects has he built?';

function quickAnswer(query) {
    const question = query.toLowerCase().replace(/’/g, "'").replace(/[?!.]+$/, '').trim();
    const subject = question.replace(/\bkenneth(?: s[aá]nchez)?(?:'s)?\b/g, 'kenneth');
    if (/^(?:(?:and|what about|how about) )?kenneth$/.test(subject)) return facts.slice(0, 2).join('\n\n');
    const overview = subject.match(/^(?:(?:tell me about|summarize|describe|list|show me|what is|what's) )?(?:(?:kenneth|his|your) )?(work experience|work history|experience|background|career|work)$/);
    if (overview) {
        if (overview[1] === 'work') return [facts[1], facts[2], facts[3]].join('\n\n');
        return facts[0] + '\n\n' + roles.map(({ team, title, dates }) =>
            '- **' + team + '** · ' + title + ' · ' + dates).join('\n');
    }
    const teams = question.replace(/\baws\b/g, 'amazon web services');
    const matches = roles.filter(({ team }) => team.toLowerCase().split(' · ').some(part =>
        part === 'amazon' ? /\bamazon\b(?! web services)/.test(teams) : teams.includes(part)));
    const asksTitle = /\b(?:roles?|(?:job )?titles?|positions?|jobs?)\b/.test(question);
    const checksTitle = /\b(?:software developer|technical architect|project manager|product owner)\b/.test(question);
    if ((asksTitle || checksTitle) && matches.length ||
        asksTitle && /\b(?:kenneth|his|your|he held|you held|did he|did you)\b/.test(question)) {
        const selected = matches.length ? matches : roles;
        return 'Kenneth’s résumé lists:\n\n' + selected.map(({ team, title }) => '- **' + team + '** · ' + title).join('\n');
    }
    if (/^(?:what(?:'s| is) (?:in|on) (?:this |the |your )?portfolio|what (?:details|information|topics|content)(?: are| is)? (?:covered|included|available|listed|shown) (?:in|on|by) (?:this |the |your )?portfolio|what does (?:this |the |your )?portfolio (?:cover|include|contain|show))$/.test(question)) return portfolioOverview;
    if (/^(?:who is|who's|tell me about|introduce) kenneth(?: s[aá]nchez)?$/.test(question) ||
        /^(?:who are you|tell me about yourself)$/.test(question)) return facts.slice(0, 2).join('\n\n');
    if (/^what (?:(?:types?|kinds?) of questions? |questions? )?can i ask(?: you)?(?: about)?$/.test(question) ||
        question === 'what can you help me with') return questionGuide;
    if (/^what (?:did|does) (?:kenneth|he|you) (?:build|create|do) (?:at|on) kiro(?: cli)?$/.test(question)) return facts[1];
    if (/^what did (?:kenneth|he|you) do at microsoft$/.test(question)) return facts[3];
    if (/^what open[- ]source projects (?:has (?:kenneth|he)|have you) built$/.test(question)) return commands.get('projects');
}

// Browser memory is a coarse device estimate. Require positive capacity signals
// before importing the inference runtime, even when WebGPU is available.
function canLoadChatModel() {
    const mobile = navigator.userAgentData?.mobile || /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent);
    const desktopModeTablet = /Mac/i.test(navigator.platform) && navigator.maxTouchPoints > 1;
    return !modelFailed && !mobile && !desktopModeTablet && !navigator.connection?.saveData &&
        navigator.deviceMemory >= 8 && navigator.hardwareConcurrency >= 4;
}

function lightweightAnswer(query) {
    if (/\b(?:based|located|location|live)\b/i.test(query)) return facts[0];
    if (/\b(?:kiro|twinki|workflows|code intelligence)\b/i.test(query)) return facts[1];
    if (/\b(?:robertomcp|agent-memory-rs|open.source|projects?)\b/i.test(query)) return commands.get('projects');
    if (/\b(?:languages|skills|tech stack)\b/i.test(query)) return commands.get('skills');
    const role = roles.find(({ team }) => team.toLowerCase().split(' · ').some(part => query.toLowerCase().includes(part)));
    if (role) return [role.team + ' · ' + role.title, role.dates, ...role.highlights].join('\n');
    return 'This device is using lightweight portfolio Q&A. ' + questionGuide;
}

let modelFailed = false;
let lastQuickExchange;
let worker;
let pendingQuestion;
let questionTimeout;
const screen = createScreen(document.querySelector('#terminal-output'), run, menu, () => {
    lastQuickExchange = undefined;
    if (!pendingQuestion) { worker?.postMessage({ type: 'clear' }); return; }
    clearTimeout(questionTimeout);
    worker?.terminate();
    worker = undefined;
    pendingQuestion = undefined;
    screen.setStatus('Ready');
});

function writeLinks(section) {
    for (const link of document.querySelectorAll(section + ' article a')) {
        screen.link(link.textContent, link.href);
    }
}

function writeLine(text, className) {
    screen.print(text, className === 'terminal-command');
}

function finishQuestion(message, statusMessage) {
    clearTimeout(questionTimeout);
    pendingQuestion = undefined;
    screen.setStatus(statusMessage);
    writeLine(message);
}

function modelUnavailable() {
    worker?.terminate();
    worker = undefined;
    modelFailed = true;
    finishQuestion(lightweightAnswer(pendingQuestion || ''), 'Ready');
}

function submitQuestion() {
    screen.setStatus('Finding an answer…', true);
    worker.postMessage({
        type: 'generate',
        data: { query: pendingQuestion, facts, lastQuickExchange }
    });
    lastQuickExchange = undefined;
}

function startWorker() {
    worker = new Worker(new URL('./worker.js?v=render-1', import.meta.url), { type: 'module' });
    worker.addEventListener('error', modelUnavailable);
    worker.addEventListener('message', ({ data }) => {
        switch (data.type) {
            case 'status':
            case 'progress':
                clearTimeout(questionTimeout);
                questionTimeout = setTimeout(modelUnavailable, 120_000);
                screen.setStatus(data.message, true);
                break;
            case 'ready':
                submitQuestion();
                break;
            case 'result':
                finishQuestion(data.data || 'No answer found in the portfolio.', data.engine);
                break;
            case 'error':
                modelUnavailable();
                break;
        }
    });
    worker.postMessage({ type: 'init' });
}

let modelPreference;

async function run(rawCommand) {
    const command = rawCommand.trim();
    if (!command) return;

    writeLine('$ ' + command, 'terminal-command');
    const name = command.toLowerCase().replace(/^\//, '');
    const aliases = { help: 'commands', experience: 'work' };
    const key = Object.hasOwn(aliases, name) ? aliases[name] : name;
    const preview = command.match(/^\/markdown(?:\s+([\s\S]+))?$/i);
    const requestsDemo = /^(?:(?:can you|please|how can(?: you| i)?)\s*)?(?:render|show|preview|demonstrate)\s+(?:(?:me|some|a|an)\s+)*markdown(?:\s+(?:example|demo))?[?!. ]*$/i.test(command);
    if (preview || requestsDemo) {
        const source = preview?.[1] || markdownDemo;
        const wrapper = source.match(/^```(?:markdown|md)\s*\n([\s\S]*?)\n```$/i);
        writeLine(wrapper ? wrapper[1] : source);
        return;
    }
    const query = command.replace(/\bkenneth(?:['’]?s)\b/gi, "Kenneth's").replace(/\b(?:portafolio|porfolio|portofolio)\b/gi, 'portfolio').replace(/\bcoverred\b/gi, 'covered');
    const answer = quickAnswer(query);
    if (answer) {
        lastQuickExchange = { query, answer };
        writeLine(answer);
        return;
    }
    if (/^(?:hi|hello|hey|hola|good morning|good afternoon|good evening)(?:[ ,]+kenneth)?[!.?]*$/i.test(command)) {
        writeLine('Hello! Welcome to Kenneth CLI. Type `/work` for my career history and highlights, or ask a question about my experience or another topic.');
    } else if (key === 'clear') {
        screen.clear();
    } else if (key === 'explore') {
        location.hash = 'explore';
    } else if (commands.has(key)) {
        if (key === 'work') {
            writeLine(commands.get('about') + '\n\n' + career);
            writeLinks('#work');
            writeLine('## Skills\n' + commands.get('skills') + '\n\n## Open source\n' + commands.get('projects'));
            writeLinks('#projects');
            writeLine(commands.get('explore'));
            return;
        }
        writeLine(commands.get(key));
        if (key === 'projects') writeLinks('#projects');
    } else if (command.startsWith('/')) {
        writeLine('Unknown command. Type `/commands` for the list.');
    } else if (pendingQuestion) {
        writeLine('A question is already in progress. Built-in commands are still available.');
    } else if (!canLoadChatModel() || modelPreference === 'lightweight') {
        writeLine(lightweightAnswer(query));
    } else {
        if (!modelPreference) {
            const choice = await screen.ask('Enable general chat?', ['Keep lightweight Q&A', 'Download model (~800 MB)']);
            if (choice === -1) return;
            modelPreference = choice === 1 ? 'download' : 'lightweight';
            if (modelPreference === 'lightweight' || !canLoadChatModel()) {
                writeLine(lightweightAnswer(query));
                return;
            }
        }
        pendingQuestion = query;
        questionTimeout = setTimeout(modelUnavailable, 120_000);
        try {
            if (worker) {
                submitQuestion();
            } else {
                screen.setStatus('Loading Q&A model…', true);
                startWorker();
            }
        } catch {
            modelUnavailable();
        }
    }
}

document.querySelectorAll('[data-command]').forEach(button => {
    button.addEventListener('click', () => {
        screen.execute(button.dataset.command);
        screen.focus();
    });
});
