import {createCloth, clothRows, clothStep} from './flag-cloth.js';
import { firstFlag, checkpointFlag, smoothCheckpointFlag } from './flag-history.js?v=edge-3';
import { flag } from './flag.js';

const presets = {
    cloth: ['Cloth simulation', 'A pinned fabric mesh bends under gravity and angle-dependent wind pressure. Stiffness controls resistance to folding.', 1, .5, .15],
    first: ['First flag', 'The first Costa Rican flag, before the cloth and shading improvements.', 1, .5, .15],
    smooth: ['Checkpoint · smooth stripes', 'Checkpoint motion with coverage-weighted stripe edges. This is the portfolio version.', 1, .5, .15],
    checkpoint: ['Checkpoint flag', 'The deeper folds and hard stripe boundaries from checkpoint 6e0eb4b.', 1, .5, .15],
    original: ['Soft fold', 'The earlier shallow-fold flag, with a pinned hoist and a traveling fold.', 1, .5, .15],
    rolling: ['Long swell', 'One broad fold travels through the cloth. Watch the fly edge shorten as the fold turns.', .75, .4, .12],
    flutter: ['Edge flutter', 'A quicker secondary ripple builds toward the free edge.', 1.25, .3, .18],
    drape: ['Heavy cloth', 'The free corner hangs lower and the body rolls slowly.', .65, .72, .12],
    gust: ['Gust & release', 'Wind pulses change the phase and lift before the fabric relaxes.', 1.05, .44, .48]
};
const controls = [['wind','Wind speed',.25,2],['stiffness','Stiffness',0,1],['gusts','Gusts',0,.6]];
const query = new URLSearchParams(location.search);
const panels = [];
let time = 0, last = 0, raf;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let paused = reduced.matches;
function draw() {
    for (const panel of panels) {
        const {term, settings} = panel;
        const historic = { first: firstFlag, checkpoint: checkpointFlag, smooth: smoothCheckpointFlag }[settings.mode];
        let rows;
        if(settings.mode === 'cloth') {
            if(!panel.cloth || time < panel.lastTime) {
                panel.cloth=createCloth(); panel.lastTime=time; panel.remainder=0;
            }
            panel.remainder+=time-panel.lastTime;
            panel.lastTime=time;
            while(panel.remainder>=clothStep) { panel.cloth.step(settings); panel.remainder-=clothStep; }
            rows=clothRows(panel.cloth.positions);
        } else {
            panel.cloth=null;
            rows=historic ? historic(time * settings.wind,settings) : flag(time,settings);
        }
        term.write('\x1b[?25l' + Array.from({length:10},(_,i) =>
            '\x1b['+(i+1)+';1H'+(rows[i] || ' '.repeat(21))).join(''));
    }
}
for (const [letter, initial] of [['A','checkpoint'],['B','smooth']]) {
    const panel = document.createElement('article');
    panel.className = 'panel';
    panel.innerHTML = '<div class="top"><b>'+letter+'</b><select aria-label="Preset '+letter+'"></select></div><div class="art"></div><p class="desc"></p>';
    document.querySelector('section').append(panel);
    const select = panel.querySelector('select');
    Object.entries(presets).forEach(([id,[name]])=>select.add(new Option(name,id)));
    const term = new window.Terminal({cols:22,rows:10,fontSize:16,fontFamily:'Menlo, monospace',disableStdin:true,scrollback:0,theme:{background:'#101522'}});
    term.open(panel.querySelector('.art'));
    const settings = {};
    panels.push({letter,term,settings});
    const sliders = controls.map(([key,name,min,max])=>{
        const label = document.createElement('label');
        label.className='control';
        label.innerHTML='<span>'+name+'</span><input type="range" min="'+min+'" max="'+max+'" step=".01"><output></output>';
        panel.append(label);
        const input=label.querySelector('input');
        function update() {
            settings[key]=Number(input.value);
            label.querySelector('output').value=input.valueAsNumber.toFixed(2)+(key==='wind'?'×':'');
        }
        input.oninput=()=>{update();draw();};
        return {input,update,key};
    });
    function load(useLink=false) {
        settings.mode=select.value;
        const preset=presets[settings.mode];
        panel.querySelector('.desc').textContent=preset[1];
        sliders.forEach(({input,update,key},i)=>{
            const stored=useLink?query.get(letter+key):null;
            input.value=stored!==null && Number.isFinite(Number(stored)) ? stored : preset[i+2];
            update();
        });
        draw();
    }
    const requested=query.get(letter);
    select.value=Object.hasOwn(presets,requested)?requested:initial;
    select.onchange=()=>load();
    const reset=document.createElement('button');
    reset.textContent='Reset '+letter;
    reset.onclick=()=>load();
    panel.append(reset);
    load(true);
}
function tick(now) {
    if(last) time+=Math.min(.12,(now-last)/1000);
    last=now;draw();
    raf=setTimeout(()=>requestAnimationFrameIfVisible(),65);
}
function requestAnimationFrameIfVisible() {
    if(!paused&&!document.hidden) tick(performance.now());
}
function playback() {
    clearTimeout(raf);last=0;
    document.querySelector('#play').textContent=paused?'Play both':'Pause both';
    requestAnimationFrameIfVisible();
}
document.querySelector('#play').onclick=()=>{paused=!paused;playback();};
document.querySelector('#restart').onclick=()=>{time=0;last=0;draw();};
document.querySelector('#save').onclick=async()=>{
    const url=new URL(location.href);
    for(const {letter,settings} of panels){
        url.searchParams.set(letter,settings.mode);
        for(const [key] of controls)url.searchParams.set(letter+key,settings[key]);
    }
    history.replaceState(null,'',url);
    try{await navigator.clipboard.writeText(url.href);document.querySelector('#notice').value='Comparison link copied.';}
    catch{document.querySelector('#notice').value='Comparison saved in the address bar.';}
};
document.addEventListener('visibilitychange',playback);
reduced.addEventListener('change',()=>{paused=reduced.matches;playback();});
playback();
