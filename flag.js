// Integrate unit-length tangents along the cloth. Each fold consumes fabric
// in depth, so the projected fly edge contracts without stretching the flag.
export function flag(time, settings = {}) {
    const { wind = 1, stiffness = 0.5, gusts = 0.15, mode = 'original' } = settings;
    const t = time * wind;
    const bits = [[1, 8], [2, 16], [4, 32], [64, 128]];
    const blue = [54, 101, 206], white = [244, 244, 248], red = [222, 45, 70];
    const stripes = [blue, white, red, red, white, blue];
    const columns = [];
    const step = 0.25;
    let x = 0, z = 0;
    for (let length = 0; length < 40; length += step) {
        const u = (length + step / 2) / 40;
        const swell = Math.sin(t * 0.67);
        const gust = 0.78 + gusts * swell;
        const loose = 1 - stiffness;
        const bearing = mode === 'rolling' ? 5.2 : mode === 'flutter' ? 11 : 8;
        const drift = mode === 'gust' ? 0.85 * Math.sin(t * .59 - u) : 0;
        const phase = bearing * u - 3 * t + drift;
        const flutter = mode === 'flutter' ? 0.48 * u ** 3 * Math.sin(17*u - 8*t) : 0;
        const angle = u ** (0.4 + stiffness * 0.5) * gust * (1.35 - 0.7 * stiffness) *
            (Math.sin(phase) + (0.12 + 0.44 * loose) * Math.sin(2 * phase + u)) + flutter;
        const nextX = x + step * Math.cos(angle);
        const nextZ = z + step * Math.sin(angle);
        const pixel = columns.length;
        if (pixel + 0.5 <= nextX) {
            const depth = z + (nextZ - z) * (pixel + 0.5 - x) / (nextX - x);
            const light = 0.60 + 0.40 * Math.max(0, Math.cos(angle + 0.65));
            const sag = mode === 'drape' ? (2.8 + 2 * loose) * u*u * (1 - .25*swell) : 0;
            const lift = mode === 'gust' ? 1.4 * u*u * Math.sin(phase + drift) : 0;
            const scaleY = mode === 'original' ? 1 : 1 - 0.08*u*(1 - Math.cos(angle));
            columns.push({ top: 3 + 0.36 * depth + u * u * (1.1 + 0.7 * Math.sin(phase)) + sag - lift, light, scaleY });
        }
        x = nextX;
        z = nextZ;
    }
    return Array.from({ length: mode === 'original' ? 8 : 10 }, (_, row) => {
        let line = '';
        for (let col = 0; col < 21; col++) {
            let mask = 0, coverage = 0;
            const channels = [0, 0, 0];
            for (let dx = 0; dx < 2; dx++) {
                const slice = columns[col * 2 + dx];
                if (!slice) continue;
                const top = row * 4 - slice.top;
                for (let dy = 0; dy < 4; dy++) {
                    const center = (top + dy + 0.5) / slice.scaleY;
                    if (center >= 0 && center < 24) mask |= bits[dy][dx];
                }
                // One foreground per glyph. Integrate fractional band coverage
                // so a moving boundary never flips a whole cell between colors.
                for (let band = 0; band < stripes.length; band++) {
                    const overlap = Math.min(top + 4, (band + 1) * 4 * slice.scaleY) - Math.max(top, band * 4 * slice.scaleY);
                    if (overlap <= 0) continue;
                    coverage += overlap;
                    for (let i = 0; i < 3; i++) channels[i] += stripes[band][i] * overlap * slice.light;
                }
            }
            if (!mask) { line += ' '; continue; }
            const rgb = channels.map(sum => Math.round(sum / coverage)).join(';');
            line += '\x1b[38;2;' + rgb + 'm' + String.fromCharCode(0x2800 + mask) + '\x1b[0m';
        }
        return line;
    });
}

