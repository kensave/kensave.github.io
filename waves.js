import { palette } from './palette.js';
const canvas = document.querySelector('#shoreline');
const toggle = document.querySelector('#motion-toggle');
const ctx = canvas.getContext('2d');
const preference = matchMedia('(prefers-reduced-motion: reduce)');

const gravity = 9.81;
const beachSlope = 0.043;
const breakerIndex = 0.78;
const dotBit = [[1, 8], [2, 16], [4, 32], [64, 128]];
function waveColors() {
    const [base, , , accent] = palette();
    const rgb = hex => [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16));
    const dark = rgb(base), light = rgb(accent);
    return [0.79, 0.67, 0.51, 0.34, 0.22, 0.11, 0.02].map(weight =>
        'rgb(' + dark.map((channel, i) => Math.round(channel + weight * (light[i] - channel))).join(',') + ')');
}
let colors = waveColors();
window.addEventListener('palettechange', () => {
    colors = waveColors();
    if (ctx) { cells.forEach(cell => { cell.ink = -1; }); refresh(); }
});
const components = [
    { period: 7.8, amplitude: 0.49, angle: 0.23, phase: 0.0 },
    { period: 5.6, amplitude: 0.23, angle: -0.49, phase: 2.2 },
    { period: 11.1, amplitude: 0.26, angle: 0.56, phase: 1.3 },
    { period: 3.4, amplitude: 0.09, angle: 0.73, phase: 3.7 }
].map((wave) => ({ ...wave, omega: 2 * Math.PI / wave.period }));

// Solve the finite-depth dispersion relation ω² = gk tanh(kh).
function waveNumber(omega, depth) {
    let k = Math.max(omega * omega / gravity, omega / Math.sqrt(gravity * depth));
    for (let i = 0; i < 6; i++) {
        const tanh = Math.tanh(k * depth);
        k -= (gravity * k * tanh - omega * omega) /
            (gravity * (tanh + k * depth * (1 - tanh * tanh)));
    }
    return k;
}

function groupVelocity(omega, k, depth) {
    const twiceDepth = 2 * k * depth;
    return omega / (2 * k) * (1 + twiceDepth / Math.sinh(twiceDepth));
}

// Integrate cross-shore phase while conserving the alongshore wave number.
const step = 0.25;
const offshoreDistance = 200;
const spectrum = components.map((wave) => {
    const offshoreDepth = offshoreDistance * beachSlope;
    const offshoreK = waveNumber(wave.omega, offshoreDepth);
    const along = offshoreK * Math.sin(wave.angle);
    const offshoreFlux = groupVelocity(wave.omega, offshoreK, offshoreDepth) * Math.cos(wave.angle);
    const samples = [];
    let phase = 0;
    let previousCross;
    for (let distance = 0; distance <= offshoreDistance; distance += step) {
        const depth = Math.max(0.12, distance * beachSlope);
        const k = waveNumber(wave.omega, depth);
        const cross = Math.sqrt(Math.max(0, k * k - along * along));
        if (previousCross !== undefined) phase += (cross + previousCross) * step / 2;
        const flux = groupVelocity(wave.omega, k, depth) * cross / k;
        samples.push({ phase, shoaled: wave.amplitude * Math.sqrt(offshoreFlux / flux) });
        previousCross = cross;
    }
    return { ...wave, along, samples };
});

// A finite fractal series shapes the coast and the smaller texture in the foam.
function texture(x, y, octaves) {
    let sum = 0;
    let amplitude = 0.55;
    for (let i = 0; i < octaves; i++) {
        sum += amplitude * Math.sin(x + i * 2.4) * Math.cos(y - i * 1.7);
        [x, y] = [1.73 * x - 0.91 * y, 0.91 * x + 1.73 * y];
        amplitude *= 0.48;
    }
    return sum;
}

let cells = [];
let width = 0;
let height = 0;
let time = 0;
let previousFrame;
let animation = 0;
let inView = true;
let paused = preference.matches;
const cellWidth = 8;
const cellHeight = 12;

function rebuild() {
    ({ width, height } = canvas.getBoundingClientRect());
    const scale = Math.min(devicePixelRatio || 1, 3);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.font = '13px "Apple Braille", "Segoe UI Symbol", monospace';
    ctx.textBaseline = 'top';

    cells = [];
    for (let y = 0; y < height; y += cellHeight) {
        for (let x = 0; x < width; x += cellWidth) {
            const dots = [];
            for (let row = 0; row < 4; row++) {
                for (let col = 0; col < 2; col++) {
                    const u = (x + 2 + 4 * col) / width;
                    const v = (y + 1.5 + 3 * row) / height;
                    const coast = 0.54 - v * 0.39 + 0.065 * texture(4 * v, 0.7, 5);
                    const distance = (u - coast) * 230;
                    if (distance < -22) continue;
                    const along = v * 175 + u * 32;
                    const sampleIndex = Math.min(offshoreDistance / step, Math.max(0, distance / step));
                    const index = Math.floor(sampleIndex);
                    const fraction = sampleIndex - index;
                    const waves = spectrum.map((wave) => {
                        const a = wave.samples[index];
                        const b = wave.samples[Math.min(index + 1, wave.samples.length - 1)];
                        const phase = a.phase + (b.phase - a.phase) * fraction + along * wave.along + wave.phase;
                        const height = a.shoaled + (b.shoaled - a.shoaled) * fraction;
                        return { c: height * Math.cos(phase), s: height * Math.sin(phase), height };
                    });
                    const amplitude = waves.reduce((sum, w) => sum + w.height, 0);
                    dots.push({
                        bit: dotBit[row][col], distance, waves, amplitude,
                        broken: Math.min(1, 2 * amplitude / (breakerIndex * Math.max(0.12, distance * beachSlope))),
                        grain: texture(53 * u, 59 * v, 4),
                        speckle: (Math.sin((x + col * 3.7) * 12.9898 + (y + row * 3.1) * 78.233) * 43758.5453) % 1
                    });
                }
            }
            if (dots.length) cells.push({ x, y, dots });
        }
    }
    refresh();
}

function draw() {
    const rotation = spectrum.map((wave) => wave.omega * time);
    const cos = rotation.map(Math.cos), sin = rotation.map(Math.sin);
    for (const cell of cells) {
        const { x, y, dots } = cell;
        let mask = 0;
        let brightness = 0;
        let count = 0;
        for (const dot of dots) {
            let elevation = 0;
            const amplitude = dot.amplitude;
            let slope = 0;
            for (let i = 0; i < dot.waves.length; i++) {
                const wave = dot.waves[i];
                elevation += wave.c * cos[i] - wave.s * sin[i];
                slope += wave.s * cos[i] + wave.c * sin[i];
            }
            const crest = elevation / amplitude;
            const runup = 2.2 * ((dot.waves[0].c * cos[0] - dot.waves[0].s * sin[0]) / dot.waves[0].height);
            const wet = dot.distance > -runup;
            const foam = wet ? Math.max(0, crest + dot.grain * 0.42 - 0.38) * dot.broken : 0;
            const glint = wet ? 0.25 * Math.pow(Math.max(0, crest), 5) : 0;
            const swash = Math.max(0, 1 - Math.abs(dot.distance + runup) / 1.5);
            const light = wet
                ? 0.27 + 0.13 * slope / amplitude + 0.78 * foam + 0.62 * swash + glint
                : Math.max(0, 0.12 + dot.grain * 0.2 + dot.distance * 0.006);
            if (light > Math.abs(dot.speckle)) {
                mask |= dot.bit;
                brightness += light;
                count++;
            }
        }
        const color = count ? Math.min(colors.length - 1, Math.floor(brightness / count * colors.length)) : 0;
        const ink = color * 256 + mask;
        if (cell.ink === ink) continue;
        cell.ink = ink;
        ctx.clearRect(x, y, cellWidth, cellHeight);
        if (mask) {
            ctx.fillStyle = colors[color];
            ctx.fillText(String.fromCharCode(0x2800 + mask), x, y);
        }
    }
}

let frameInterval = 1000 / 60;
window.addEventListener('model-busy', event => {
    frameInterval = 1000 / (event.detail ? 30 : 60);
    nextFrame = 0;
});
let nextFrame = 0;
let dirty = true;

function visibleAndFocused() {
    return inView && !document.hidden && document.hasFocus();
}

function refresh() {
    dirty = true;
    if (visibleAndFocused()) { draw(); dirty = false; }
}

// Give the compositor and transcript priority during a gesture, including momentum.
let resumeDrawingAt = 0;
function deferWaveFrame() {
    resumeDrawingAt = performance.now() + 120;
}
function tick(now) {
    if (!visibleAndFocused() || paused) return;
    if (now >= resumeDrawingAt && now + 0.5 >= nextFrame) {
        if (previousFrame !== undefined) time += Math.min(0.1, (now - previousFrame) / 1000);
        previousFrame = now;
        nextFrame = nextFrame ? Math.max(nextFrame + frameInterval, now + 1) : now + frameInterval;
        draw();
        dirty = false;
    }
    animation = requestAnimationFrame(tick);
}

function updateMotion() {
    cancelAnimationFrame(animation);
    previousFrame = undefined;
    nextFrame = 0;
    toggle.textContent = paused ? 'Play waves' : 'Pause waves';
    toggle.setAttribute('aria-pressed', String(paused));
    if (!visibleAndFocused()) return;
    if (paused && dirty) refresh();
    if (!paused) animation = requestAnimationFrame(tick);
}

if (ctx) {
    const terminal = document.getElementById('terminal-output');
    terminal.addEventListener('keydown', deferWaveFrame, { passive: true });
    terminal.addEventListener('input', deferWaveFrame, { passive: true });
    document.addEventListener('scroll', deferWaveFrame, { capture: true, passive: true });
    window.addEventListener('wheel', deferWaveFrame, { passive: true });
    window.addEventListener('touchstart', deferWaveFrame, { passive: true });
    window.addEventListener('touchmove', deferWaveFrame, { passive: true });
    new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; updateMotion(); }).observe(canvas);
    new ResizeObserver(rebuild).observe(canvas);
    toggle.addEventListener('click', () => {
        paused = !paused;
        updateMotion();
    });
    preference.addEventListener('change', () => {
        paused = preference.matches;
        updateMotion();
    });
    window.addEventListener('focus', updateMotion);
    window.addEventListener('blur', updateMotion);
    document.addEventListener('visibilitychange', updateMotion);
    updateMotion();
} else {
    toggle.hidden = true;
}
