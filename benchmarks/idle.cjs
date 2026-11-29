// Foreground idle soak. Run from the repository root against the local preview.
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const {execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');
const url = process.env.BENCH_URL || 'http://127.0.0.1:18765/';
const seconds = Number(process.env.SOAK_SECONDS || 180);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
    const browser = await chromium.launch({channel:process.env.CHROME_CHANNEL || 'chrome'});
    try {
        const phone = process.env.PHONE === '1';
        const page = await browser.newPage({viewport:phone?{width:390,height:844}:{width:1280,height:900},
            hasTouch:phone,isMobile:phone,deviceScaleFactor:phone?3:1});
        if (process.env.BENCH_REF) {
            for (const file of ['index.html','script.js','screen.js','style.css','viewer.js']) {
                const body = execFileSync('git',['show',process.env.BENCH_REF+':'+file],{encoding:'utf8'});
                await page.route(u => u.origin === new URL(url).origin && (u.pathname === '/'+file ||
                    (file === 'index.html' && u.pathname === '/')),r => r.fulfill({body,contentType:file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html'}));
            }
        }
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
        await cdp.send('Performance.enable');
        await page.goto(url);
        const input = page.getByRole('combobox',{name:'Kenneth CLI command'});
        await input.focus();
        await page.waitForFunction(()=>document.querySelector('.cli-transcript .xterm-rows')?.textContent.includes('Kenneth CLI'));
        // Keep the animated welcome active: edit a draft without submitting it.
        await page.evaluate(()=>{
            const row = document.querySelector('.cli-controls .xterm-rows').lastElementChild;
            window.keySamples = [];
            let expected='', waiting;
            window.addEventListener('keydown', e => {
                if(e.key !== 'a') return;
                expected += 'a';
                waiting=e.timeStamp;
            },true);
            new MutationObserver(()=>{
                if(waiting!==undefined && row.textContent.trim()==='❯ '+expected){
                    window.keySamples.push(performance.now()-waiting);
                    waiting=undefined;
                }
            }).observe(row,{subtree:true,childList:true,characterData:true});
        });
        const start = performance.now();
        for(const fraction of [0,1/3,2/3,1]){
            await sleep(Math.max(0, start+1000*seconds*fraction-performance.now()));
            await cdp.send('HeapProfiler.collectGarbage');
            const heap = await cdp.send('Runtime.getHeapUsage');
            const state=await page.evaluate(()=>({
                liveChars:[...document.querySelectorAll('#terminal-output [aria-live]')].reduce((n,e)=>n+e.textContent.length,0),
                nodes:document.getElementsByTagName('*').length,
                focused:document.hasFocus()
            }));
            assert(state.focused);
            await page.evaluate(()=>{window.keySamples=[];});
            for(let i=1;i<=8;i++){
                await page.keyboard.press('a');
                await page.waitForFunction(n=>window.keySamples.length===n,i,{timeout:5000});
            }
            const samples=await page.evaluate(()=>window.keySamples.slice().sort((a,b)=>a-b));
            console.log(JSON.stringify({seconds:Math.round((performance.now()-start)/1000),
                ...state,heapMiB:+(heap.usedSize/1048576).toFixed(1),medianKeyMs:+samples[4].toFixed(1),maxKeyMs:+samples[7].toFixed(1)}));
            if(process.env.CHECK_IDLE) assert(state.liveChars<1024,'Decorative frames accumulated in live text');
        }
        if (process.env.CHECK_IDLE) {
            await page.keyboard.press('Control+l');
            await page.keyboard.type('hello');
            await page.keyboard.press('Enter');
            await page.locator('.cli-transcript .xterm-accessibility-tree')
                .filter({hasText:'Welcome to Kenneth CLI'}).waitFor();
            console.log('Accessible transcript verified after idle');
        }
    }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
