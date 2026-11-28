import { createScreen } from './screen.js?v=shimmer-4';

const career = [...document.querySelectorAll('#resume-view .position')].map(position => {
    const team = position.querySelector('h3').textContent;
    const title = position.querySelector('p').textContent;
    const dates = position.querySelector('.dates').textContent;
    const highlights = [...position.querySelectorAll('li')].map(item => '- ' + item.textContent);
    return ['## ' + team, title + ' · ' + dates, ...highlights].join('\n');
}).join('\n\n');

const commands = new Map([
    ['work', career],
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
const menu = ['clear', 'commands', 'work'];
commands.set('commands', '# Commands\n\n/clear     Clear conversation and history\n/commands  Show this list\n/work      Profile, career, skills, and open-source projects\n\nYou can also ask a question in plain language.');
const markdownDemo = '# Kenneth Sánchez\n\nSenior Software Engineer on **Kiro CLI** at AWS.\n\n## Selected work\n- Created the Twinki terminal rendering engine.\n- Built the `/goal` and `/workflows` experiences.\n\n[Explore RobertoMCP on GitHub](https://github.com/kensave/roberto-mcp)';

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
    career
];

let worker;
let pendingQuestion;
let questionTimeout;
const screen = createScreen(document.querySelector('#terminal-output'), run, menu, () => {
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
    finishQuestion('The Q&A model could not finish. Try again or type help for built-in commands.', 'Model unavailable');
}

function submitQuestion() {
    screen.setStatus('Finding an answer…', true);
    worker.postMessage({
        type: 'generate',
        data: { query: pendingQuestion, facts }
    });
}

function startWorker() {
    worker = new Worker(new URL('./worker.js?v=9', import.meta.url), { type: 'module' });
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

function run(rawCommand) {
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
    if (/^(?:hi|hello|hey|hola|good morning|good afternoon|good evening)(?:[ ,]+kenneth)?[!.?]*$/i.test(command)) {
        writeLine('Hello! Welcome to Kenneth CLI. Type `/work` for my career history and highlights, or ask a question about my experience or another topic.');
    } else if (key === 'clear') {
        screen.clear();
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
    } else {
        pendingQuestion = command;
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
