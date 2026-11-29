// Run against the same local server and Playwright installation as scroll.cjs.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const url = process.env.BENCH_URL || 'http://127.0.0.1:18765/';
const repeats = Number(process.env.REPEATS || 3);
const draft = 'the quick brown fox jumps';
const percentile = (samples, p) => {
    const sorted = samples.slice().sort((a,b) => a-b);
    return Math.round(sorted[Math.ceil(sorted.length*p)-1]*10)/10;
};

async function trial(page, mode) {
    const input = page.getByRole('combobox', {name:'Kenneth CLI command'});
    await input.focus();
    await page.keyboard.press('Control+c');
    await page.keyboard.press('Control+l');
    const footer = page.locator('.cli-controls .xterm-rows > div');
    await page.waitForFunction(() => document.querySelector('.cli-controls .xterm-rows').lastElementChild.textContent.trim() === '❯');
    if (mode === 'stream') {
        await page.getByRole('button',{name:'work',exact:true}).click();
        await footer.nth(22).filter({hasText:'Streaming'}).waitFor();
    }
    if (mode === 'loading') {
        await page.keyboard.type('What is a compiler?');
        await page.keyboard.press('Enter');
        const choice = page.getByRole('listbox',{name:'Enable general chat?'});
        if (await choice.count()) {
            await page.keyboard.press('ArrowDown');
            await page.keyboard.press('Enter');
        }
        await footer.nth(22).filter({hasText:'Loading'}).waitFor();
    }
    await input.focus();
    await page.evaluate(() => {
        const row = document.querySelector('.cli-controls .xterm-rows').lastElementChild;
        const probe = window.probe = { expected:'', pending:[], dom:[], frame:[] };
        const keydown = event => {
            if (event.key.length !== 1) return;
            probe.expected += event.key;
            probe.pending.push({ text:probe.expected, time:event.timeStamp });
        };
        window.addEventListener('keydown',keydown,true);
        const observer = new MutationObserver(() => {
            const visible = row.textContent.trimStart();
            while (probe.pending.length && visible.startsWith('❯ ' + probe.pending[0].text)) {
                const {time} = probe.pending.shift();
                probe.dom.push(performance.now()-time);
                requestAnimationFrame(() => probe.frame.push(performance.now()-time));
            }
        });
        observer.observe(row,{childList:true,characterData:true,subtree:true});
        probe.stop = () => {observer.disconnect();window.removeEventListener('keydown',keydown,true);};
    });
    const start = performance.now();
    for (const [i, ch] of [...draft].entries()) {
        const delay = start+i*55-performance.now();
        if (delay>0) await new Promise(resolve=>setTimeout(resolve,delay));
        await page.keyboard.press(ch === ' ' ? 'Space' : ch);
    }
    await page.waitForFunction(n => window.probe.frame.length===n,draft.length,{timeout:5000});
    const result = await page.evaluate(() => {
        window.probe.stop();
        return { dom:window.probe.dom, frame:window.probe.frame, text:document.querySelector('.cli-controls .xterm-rows').lastElementChild.textContent.trim() };
    });
    assert.equal(result.text,'❯ '+draft);
    return result;
}

(async()=>{
    const browser = await chromium.launch({channel:process.env.CHROME_CHANNEL || 'chrome'});
    try {
        console.log('Chromium',browser.version(),'4x CPU slowdown;',repeats,'runs per case');
        for(const phone of [false,true]) {
            const page = await browser.newPage({viewport:phone?{width:390,height:844}:{width:1280,height:900},
                hasTouch:phone,isMobile:phone,deviceScaleFactor:phone?3:1});
            if (!phone) await page.addInitScript(()=>{
                Object.defineProperty(navigator,'deviceMemory',{get:()=>8});
                Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>8});
            });
            // Deterministic worker progress; downloads and inference are outside this test.
            await page.route('**/worker.js?*', route=>route.fulfill({contentType:'text/javascript',
                body:"onmessage=e=>{if(e.data.type==='init'){let i=0;setInterval(()=>postMessage({type:'progress',message:'Loading '+(++i%100)+'%'}),150)}}" }));
            if (process.env.BENCH_REF) {
                for(const name of ['index.html','script.js','screen.js','waves.js']){
                    const body=execFileSync('git',['show',process.env.BENCH_REF+':'+name],{encoding:'utf8'});
                    await page.route(u=>u.origin===new URL(url).origin && (u.pathname==='/'+name || (name==='index.html'&&u.pathname==='/')),
                        route=>route.fulfill({body,contentType:name.endsWith('.js')?'text/javascript':'text/html'}));
                }
            }
            const cdp=await page.context().newCDPSession(page);
            await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
            await page.goto(url);
            for(const mode of phone?['idle','stream']:['idle','stream','loading']){
                const dom=[], frame=[];
                for(let i=0;i<repeats;i++){
                    const sample=await trial(page,mode);
                    dom.push(...sample.dom);frame.push(...sample.frame);
                }
                console.log(phone?'phone':'desktop',mode,JSON.stringify({keys:dom.length,
                    medianDomMs:percentile(dom,.5),p95DomMs:percentile(dom,.95),p95NextFrameMs:percentile(frame,.95)}));
            }
            await page.close();
        }
    }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
