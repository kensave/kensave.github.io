const picker = document.querySelector('#palette');
const root = document.documentElement;
const themes = {
    graphite: ['#171719', '#242427', '#454549', '#dadade', '#eeedf0', '#bdbdc3'],
    lavender: ['#17151c', '#24212c', '#453e50', '#c6a4ff', '#f5f2fa', '#c2bacb'],
    amber: ['#1b1612', '#2a211a', '#554333', '#ffc477', '#f7ede1', '#c7baaa'],
    moonlight: ['#101522', '#1d2536', '#394860', '#a7c8ff', '#eef3ff', '#b3bfd4']
};
const properties = ['--bg', '--surface', '--line', '--accent', '--text', '--muted'];
function apply(name) {
    const colors = themes[name] || themes.moonlight;
    properties.forEach((key, i) => root.style.setProperty(key, colors[i]));
    document.querySelector('meta[name="theme-color"]').content = colors[0];
    picker.value = name;
    window.dispatchEvent(new Event('palettechange'));
}
let initial = 'moonlight';
try {
    const saved = localStorage.getItem('kenneth-cli-palette');
    if (Object.hasOwn(themes, saved)) initial = saved;
} catch {}
apply(initial);
picker.addEventListener('change', () => {
    apply(picker.value);
    try { localStorage.setItem('kenneth-cli-palette', picker.value); } catch {}
});

export function palette() {
    return themes[picker.value];
}
