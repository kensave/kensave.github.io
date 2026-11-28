import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js';

env.allowLocalModels = false;
let model;
let device = 'wasm';
let lastTopic = '';
let history = [];
const status = message => self.postMessage({ type: 'status', message });
let lastProgressTime = -Infinity;
function progress(event) {
    if (event.status === 'progress' && Number.isFinite(event.progress)) {
        const percent = Math.floor(event.progress);
        const now = performance.now();
        if (percent !== progress.last && (now - lastProgressTime >= 150 || percent === 100)) {
            lastProgressTime = now;
            progress.last = percent;
            self.postMessage({ type: 'progress', message: 'Loading ' + percent + '%' });
        }
    }
}
async function loadSmallQA() {
    device = 'wasm';
    status('Loading 4-bit Qwen for CPU chat…');
    model = await pipeline('text-generation', 'onnx-community/Qwen2.5-0.5B-Instruct',
        { device, dtype: 'q4', progress_callback: progress });

}
async function initialize() {
    const memory = navigator.deviceMemory;
    if ((!memory || memory >= 4) && !navigator.connection?.saveData) {
        try {
            const adapter = await navigator.gpu?.requestAdapter();
            if (adapter && !adapter.isFallbackAdapter && !adapter.info?.isFallbackAdapter &&
                adapter.limits.maxBufferSize >= 268435456) {
                status('Loading Qwen 0.5B · 4-bit WebGPU…');
                model = await pipeline('text-generation', 'onnx-community/Qwen2.5-0.5B-Instruct',
                    { device: 'webgpu', dtype: 'q4', progress_callback: progress });
                device = 'webgpu';
                return;
            }
        } catch { /* Actual runtime support can be narrower than adapter limits. */ }
    }
    await loadSmallQA();
}
function portfolioQuestion(query) {
    if (/\b(?:this|the|your|his) (?:site|portfolio)\b|\b(?:kiro cli|twinki|robertomcp|agent-memory-rs)\b/i.test(query)) return true;
    if (/\bkenneth(?:['’]?s)?\b|\b(?:your|his) (?:experience|work|background|location|career|skills|education|projects|role|patent|resume|résumé)\b|\b(?:tell me about yourself|who are you|where (?:are you|do you live)|what (?:have|did) you (?:build|create)|have you (?:used|worked))\b/i.test(query)) return true;
    if (lastTopic === 'portfolio' && /\b(?:he|his|him)\b/i.test(query)) return true;
    if (/^what (?:is|are) (?:a |an |the )?/i.test(query) && !/\b(?:his|your|he)\b/i.test(query)) return false;
    return lastTopic === 'portfolio' && /^(?:and |what about |how about |tell me more|when |where |what did he|did he|what else)/i.test(query);
}

function directFacts(query, facts) {
    // Frequent portfolio intents have unambiguous source passages.
    if (/where.*(?:based|located|live)|(?:his|your|kenneth.s) location/i.test(query)) return [facts[0]];
    if (/\b(?:boto3|aws sdk|sdk for python)\b/i.test(query) && !facts.some(fact => /boto3|aws sdk/i.test(fact))) {
        return ['The portfolio documents AWS Lambda and CloudFront work. It does not specify experience with the AWS SDK for Python.'];
    }
    if (/^(?:(?:what|tell me|describe|summarize|give me).*?)(?:experience|background|career)[?.! ]*$/i.test(query) &&
        !/\b(?:microsoft|amazon|aws|edge|alexa|kiro|cloud|rust)\b/i.test(query)) {
        return [facts[0], facts[1], facts[3], facts[6]];
    }
    return [];
}

// The small model can get stuck enumerating the same list item until the token limit.
function cleanRepeatedItems(answer) {
    const kept = [];
    let previous = '', copies = 0, fence = '';
    const lines = answer.trimEnd().split('\n');
    for (const [index, line] of lines.entries()) {
        const marker = line.match(/^ {0,3}(`{3,}|~{3,})/);
        if (marker && (!fence || marker[1].startsWith(fence))) {
            fence = fence ? '' : marker[1];
            previous = '';
            copies = 0;
        }
        const item = !fence && line.match(/^\s*(?:[-*+•]|\d+[.)])\s+(.+)/);
        if (item) {
            const key = item[1].replace(/[`*_]/g, '').trim().toLowerCase();
            if (key && key === previous) { copies++; continue; }
            // A token-limit cut can leave an unfinished copy at the very end.
            if (copies >= 2 && previous.startsWith(key) && index === lines.length - 1) continue;
            previous = key;
            copies = 0;
        } else if (line.trim()) {
            previous = '';
            copies = 0;
        }
        kept.push(line);
    }
    return kept.join('\n').trim();
}

async function respond(query, facts, personal) {
    if (personal) {
        const passages = directFacts(query, facts);
        if (passages.length) return passages.join('\n\n');
        const result = await model([
            { role: 'system', content: 'Select the smallest set of passages that directly answer the question about Kenneth or his portfolio (up to three IDs). A related topic alone is insufficient. Return only numbers separated by commas. Return 0 if unknown.\n' + facts.map((fact, i) => (i + 1) + '. ' + fact).join('\n') },
            { role: 'user', content: (lastTopic === 'portfolio' && history.length ? 'Previous exchange: ' + history.slice(-2).map(turn => turn.content).join(' ') + '\n' : '') + query }
        ], { max_new_tokens: 24, do_sample: false });
        const selection = result[0].generated_text.at(-1).content.trim();
        const ids = /^\d+(?:\s*,\s*\d+)*[.]?$/.test(selection) ? selection.match(/\d+/g).map(Number) : [];
        return [...new Set(ids)].filter(id => id > 0 && id <= facts.length).slice(0, 3)
            .map(id => facts[id - 1]).join('\n\n') || 'That detail isn’t documented in the portfolio.';
    }
    const result = await model([
        { role: 'system', content: 'You are a helpful conversational assistant in Kenneth CLI. Answer the current question directly in a few clear sentences. Use Markdown where helpful: short lists, **bold**, inline backticks, and fenced code blocks with a language tag. Write formatted prose directly. Reserve fenced blocks for source code or an explicit request to see raw Markdown. Markdown headings use one to six # characters followed by a space, e.g. # Title or ## Section. Use prior turns for follow-up questions. If unsure, say so. You have no live web access.' },
        ...history, { role: 'user', content: query }
    ], { max_new_tokens: 256, do_sample: false, repetition_penalty: 1.15, no_repeat_ngram_size: 6 });
    return cleanRepeatedItems(result[0].generated_text.at(-1).content) || 'Could you rephrase that question?';
}

self.addEventListener('message', async ({ data: { type, data } }) => {
    try {
        if (type === 'clear') { history = []; lastTopic = ''; return; }
        if (type === 'init') {
            await initialize();
            self.postMessage({ type: 'ready' });
            return;
        }
        if (type !== 'generate') return;
        if (data.lastQuickExchange) {
            history = [...history, { role: 'user', content: data.lastQuickExchange.query },
                { role: 'assistant', content: data.lastQuickExchange.answer }].slice(-6);
            lastTopic = 'portfolio';
        }
        const personal = portfolioQuestion(data.query);
        let answer;
        try {
            answer = await respond(data.query, data.facts, personal);
        } catch (error) {
            if (device !== 'webgpu') throw error;
            await model.dispose();
            await loadSmallQA();
            answer = await respond(data.query, data.facts, personal);
        }
        history = [...history, { role: 'user', content: data.query }, { role: 'assistant', content: answer }].slice(-6);
        lastTopic = personal ? 'portfolio' : 'general';
        self.postMessage({ type: 'result', data: answer, engine: 'Qwen · 4-bit ' + (device === 'webgpu' ? 'GPU' : 'CPU') });
    } catch { self.postMessage({ type: 'error' }); }
});
