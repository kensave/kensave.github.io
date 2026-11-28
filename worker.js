import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js';

env.allowLocalModels = false;
let model;
let device = 'wasm';
let lastTopic = '';
let history = [];
const status = message => self.postMessage({ type: 'status', message });
function progress(event) {
    if (event.status === 'progress' && Number.isFinite(event.progress)) {
        const percent = Math.floor(event.progress);
        if (percent !== progress.last) {
            progress.last = percent;
            self.postMessage({ type: 'progress', message: 'Loading model file · ' + percent + '%' });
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
    if (/\bkenneth\b|\b(?:your|his) (?:experience|work|background|location|career|skills|education|projects|role|patent|resume|résumé)\b|\b(?:tell me about yourself|who are you|where (?:are you|do you live)|what (?:have|did) you (?:build|create)|have you (?:used|worked))\b/i.test(query)) return true;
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

async function respond(query, facts, personal) {
    if (personal) {
        const passages = directFacts(query, facts);
        if (passages.length) return passages.join('\n\n');
        const result = await model([
            { role: 'system', content: 'Choose up to three fact IDs that answer the question about Kenneth. Return only numbers separated by commas. Return 0 if unknown.\n' + facts.map((fact, i) => (i + 1) + '. ' + fact).join('\n') },
            { role: 'user', content: (lastTopic === 'portfolio' && history.length ? 'Previous exchange: ' + history.slice(-2).map(turn => turn.content).join(' ') + '\n' : '') + query }
        ], { max_new_tokens: 24, do_sample: false });
        const selection = result[0].generated_text.at(-1).content.trim();
        const ids = /^\d+(?:\s*,\s*\d+)*[.]?$/.test(selection) ? selection.match(/\d+/g).map(Number) : [];
        return [...new Set(ids)].filter(id => id > 0 && id <= facts.length).slice(0, 3)
            .map(id => facts[id - 1]).join('\n\n') || 'That detail isn’t documented in the portfolio.';
    }
    const result = await model([
        { role: 'system', content: 'You are a helpful conversational assistant in Kenneth CLI. Answer the current question directly in a few clear sentences. Use Markdown where helpful: short lists, **bold**, inline backticks, and fenced code blocks with a language tag. Write formatted prose directly. Reserve fenced blocks for source code or an explicit request to see raw Markdown. Markdown headings use one to six # characters followed by a space, e.g. # Title or ## Section. Use prior turns for follow-up questions. If unsure, say so. You have no live web access.' },
        ...history, { role: 'user', content: history.length && /\b(that|those|it|they|them|there|this|he|she|his|her)\b/i.test(query)
            ? 'Use this previous answer to resolve references: ' + history.at(-1).content + '\nFollow-up question: ' + query
            : query }
    ], { max_new_tokens: 256, do_sample: false, repetition_penalty: 1.08 });
    return result[0].generated_text.at(-1).content.trim() || 'Could you rephrase that question?';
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
