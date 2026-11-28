const paint = (style, text) => '\x1b[' + style + 'm' + text + '\x1b[0m';

export function checkpointFlag(time, {stiffness = .5, gusts = .15} = {}, softenEdges = false) {
    const bits = [[1, 8], [2, 16], [4, 32], [64, 128]];
    const blue = [54, 101, 206], white = [244, 244, 248], red = [222, 45, 70];
    const stripes = [blue, white, red, red, white, blue];
    const columns = [];
    const step = 0.25;
    let x = 0, z = 0;
    for (let length = 0; length < 40; length += step) {
        const u = (length + step / 2) / 40;
        const gust = 0.78 + gusts * Math.sin(time * 0.67);
        const phase = 8 * u - 3 * time;
        const angle = u ** 0.65 * gust * (Math.sin(phase) + (0.34 + (.5 - stiffness)*.5) * Math.sin(2 * phase + u));
        const nextX = x + step * Math.cos(angle);
        const nextZ = z + step * Math.sin(angle);
        const pixel = columns.length;
        if (pixel + 0.5 <= nextX) {
            const depth = z + (nextZ - z) * (pixel + 0.5 - x) / (nextX - x);
            const light = 0.60 + 0.40 * Math.max(0, Math.cos(angle + 0.65));
            columns.push({ top: 3 + 0.56 * depth + u * u * (1.7 + Math.sin(phase)), light });
        }
        x = nextX;
        z = nextZ;
    }
    return Array.from({ length: 8 }, (_, row) => {
        let line = '';
        for (let col = 0; col < 21; col++) {
            let mask = 0, light = 0, count = 0;
            const votes = new Map();
            for (let dx = 0; dx < 2; dx++) {
                const slice = columns[col * 2 + dx];
                if (!slice) continue;
                for (let dy = 0; dy < 4; dy++) {
                    const band = Math.floor((row * 4 + dy + 0.5 - slice.top) / 4);
                    if (band < 0 || band >= stripes.length) continue;
                    mask |= bits[dy][dx];
                    const color = stripes[band];
                    if (!softenEdges) votes.set(color, (votes.get(color) || 0) + 1);
                    light += slice.light;
                    count++;
                }
            }
            if (!count) { line += ' '; continue; }
            let rgb;
            if (softenEdges) {
                // Integrate stripe coverage across the two projected dot columns.
                // A quadratic weight keeps pure stripe interiors crisp and makes
                // a nearly even split cross-fade instead of jumping a whole row.
                const areas = new Map();
                for (const slice of columns.slice(col * 2, col * 2 + 2)) {
                    const start = row * 4 - slice.top;
                    for (let band = 0; band < stripes.length; band++) {
                        const area = Math.min(start + 4, 4 * (band + 1)) - Math.max(start, 4 * band);
                        if (area <= 0) continue;
                        const color = stripes[band];
                        areas.set(color, (areas.get(color) || 0) + area);
                    }
                }
                const channels = [0, 0, 0];
                let total = 0;
                for (const [color, area] of areas) {
                    const weight = area * area;
                    total += weight;
                    color.forEach((v, i) => channels[i] += v * weight);
                }
                rgb = channels.map(v => Math.round(v / total * light / count)).join(';');
            } else {
                const [color] = [...votes].sort((a, b) => b[1] - a[1])[0];
                rgb = color.map(channel => Math.round(channel * light / count)).join(';');
            }
            line += paint('38;2;' + rgb, String.fromCharCode(0x2800 + mask));
        }
        return line;
    });
}

export function smoothCheckpointFlag(time, settings) {
    return checkpointFlag(time, settings, true);
}

// The first flag used a 130 ms animation tick and colored each cell by its center.
export function firstFlag(time, {stiffness = .5, gusts = .15} = {}) {
    const frame = Math.floor(time / 0.13);
    const bits = [[1, 8], [2, 16], [4, 32], [64, 128]];
    const stripes = ['67;107;203', '242;242;244', '218;46;69', '218;46;69', '242;242;244', '67;107;203'];
    return Array.from({ length: 8 }, (_, row) => {
        let line = '';
        for (let col = 0; col < 21; col++) {
            let mask = 0;
            const x = col / 20;
            const phase = x * 6 - frame * 0.18;
            const top = 4 + 3.2 * (1 + (.5-stiffness)*.8) * (1 + (gusts-.15)*Math.sin(time*.75)) * x * Math.sin(phase);
            const stripe = Math.max(0, Math.min(5, Math.floor((row * 4 + 1.5 - top) / 4)));
            for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 2; dx++) {
                const y = row * 4 + dy - top;
                const edge = 41 - 1.4 * (1 + Math.cos(phase));
                if (y >= 0 && y < 24 && col * 2 + dx < edge &&
                    (dx === 0 || Math.cos(phase) > -0.45 || dy % 2 === 0)) mask |= bits[dy][dx];
            }
            line += paint('38;2;' + stripes[stripe], String.fromCharCode(0x2800 + mask));
        }
        return line;
    });
}
