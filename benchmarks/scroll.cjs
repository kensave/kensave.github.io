// Start the site locally, install Playwright, then run: node benchmarks/scroll.cjs
// Set BENCH_URL, PLAYWRIGHT_PATH or CHROME_CHANNEL to override the defaults.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const { strict: assert } = require('node:assert');
const { execFileSync } = require('node:child_process');

const url = process.env.BENCH_URL || 'http://127.0.0.1:18765/';
const repeats = Number(process.env.REPEATS || 3);
const round = n => Math.round(n * 10) / 10;
const median = values => values.slice().sort((a, b) => a - b)[Math.floor(values.length / 2)];

// Schedule from the start of the gesture; browser processing time must not
// slow down the synthetic finger or wheel on the more expensive revision.
async function waitForSample(start, index) {
    const delay = start + index * 16 - performance.now();
    if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
}

async function drag(cdp, x, y, distance) {
    const send = (type, offset) => cdp.send('Input.dispatchTouchEvent', {
        type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: y + offset }]
    });
    await send('touchStart', 0);
    const start = performance.now();
    for (let i = 1; i <= 24; i++) {
        await waitForSample(start, i);
        await send('touchMove', distance * i / 24);
    }
    await send('touchEnd', 0);
}

async function measure(page, cdp, touch, target) {
    const inner = target === 'transcript';
    await page.evaluate(() => window.scrollTo(0, 0));
    const rect = await page.locator(target === 'footer' ? '.cli-controls .xterm-rows > div:last-child' : '.cli-transcript').boundingBox();
    const x = target === 'page' ? 5 : Math.round(rect.x + rect.width / 2);
    const y = target === 'page' ? 280 : Math.round(rect.y + rect.height / 2);
    const position = () => page.evaluate(inner => inner ?
        document.querySelector('.cli-transcript .xterm-viewport').scrollTop : window.scrollY, inner);
    if (inner) await page.evaluate(() => {
        const v = document.querySelector('.cli-transcript .xterm-viewport');
        v.scrollTop = v.scrollHeight;
    });
    await page.waitForTimeout(200);
    const initial = await position();
    await page.evaluate(({ inner, touch }) => {
        const viewport = inner ? document.querySelector('.cli-transcript .xterm-viewport') : document;
        const listeners = new AbortController();
        let firstInput;
        window.scrollDelay = null;
        window.addEventListener(touch ? 'touchmove' : 'wheel', e => { firstInput = e.timeStamp; },
            { once: true, capture: true, passive: true, signal: listeners.signal });
        viewport.addEventListener('scroll', () => {
            if (firstInput !== undefined && window.scrollDelay === null) window.scrollDelay = performance.now() - firstInput;
        }, { passive: true, signal: listeners.signal });
        window.stopProbe = () => listeners.abort();
        window.frameTimes = [];
        function frame(now) { window.frameTimes.push(now); window.sampleFrame = requestAnimationFrame(frame); }
        window.sampleFrame = requestAnimationFrame(frame);
    }, { inner, touch });
    const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name,m.value]));
    const start = await metrics();
    if (touch) await drag(cdp, x, y, inner ? 144 : -144);
    else {
        await page.mouse.move(x, y);
        const start = performance.now();
        for (let i = 0; i < 24; i++) {
            await waitForSample(start, i);
            await page.mouse.wheel(0, inner ? -6 : 6);
        }
    }
    await page.waitForTimeout(100);
    const end = await metrics();
    const intervals = await page.evaluate(() => {
        window.stopProbe();
        cancelAnimationFrame(window.sampleFrame);
        return window.frameTimes.slice(1).map((t, i) => t - window.frameTimes[i]);
    });
    assert(intervals.length >= 5);
    const delay = await page.evaluate(() => window.scrollDelay);
    intervals.sort((a,b) => a-b);
    return { movedPx: round(Math.abs((await position()) - initial)),
        firstScrollMs: delay === null ? null : round(delay),
        p95FrameMs: round(intervals[Math.ceil(intervals.length * .95)-1]),
        over25msPct: round(100 * intervals.filter(t => t > 25).length / intervals.length),
        mainThreadMsPerSec: round(1000 * (end.TaskDuration - start.TaskDuration) / (end.Timestamp - start.Timestamp)) };
}

(async () => {
    const browser = await chromium.launch({channel: process.env.CHROME_CHANNEL || 'chrome'});
    try {
        console.log('Chromium', browser.version(), '4x CPU slowdown;', repeats, 'runs per case');
        for (const touch of [false, true]) {
            const page = await browser.newPage({viewport: touch ? {width:390,height:844} : {width:1280,height:900},
                isMobile:touch, hasTouch:touch, deviceScaleFactor:touch ? 3 : 1});
            const cdp = await page.context().newCDPSession(page);
            await cdp.send('Performance.enable');
            await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
            // Replay the baseline locally with the same harness and server.
            if (process.env.BENCH_REF) {
                const revision = process.env.BENCH_REF;
                for (const name of ['index.html','script.js','screen.js','waves.js']) {
                    const body = execFileSync('git',['show',revision + ':' + name],{encoding:'utf8'});
                    await page.route(u => u.origin === new URL(url).origin && (u.pathname === '/' + name ||
                        (name === 'index.html' && u.pathname === '/')), route => route.fulfill({
                        body, contentType: name.endsWith('.js') ? 'text/javascript' : 'text/html'
                    }));
                }
            }
            await page.goto(url);
            // Populate real scrollback quickly, then enable motion for every timed gesture.
            await page.emulateMedia({reducedMotion:'reduce'});
            await page.evaluate(() => { document.querySelector('.portfolio').open = true; });
            for (let i=0;i<3;i++) await page.getByRole('button',{name:'work',exact:true}).click();
            await page.waitForFunction(() => document.querySelector('.cli-controls .xterm-rows').textContent.includes('Ready'));
            await page.emulateMedia({reducedMotion:'no-preference'});
            for (const target of ['page','transcript','footer']) {
                const runs=[];
                for(let i=0;i<repeats;i++) runs.push(await measure(page,cdp,touch,target));
                const summary=Object.fromEntries(Object.keys(runs[0]).map(k=>[k,median(runs.map(r=>r[k]))]));
                console.log(touch?'touch':'wheel',target,JSON.stringify(summary));
                if (process.env.CHECK_SCROLL) assert(runs.every(run=>run.movedPx>0),target+' failed to move');
            }
            await page.close();
        }
    } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1});
