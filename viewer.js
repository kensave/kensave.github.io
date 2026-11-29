const views = {
    home: document.querySelector('#home-view'),
    explore: document.querySelector('#explore-view'),
    resume: document.querySelector('#resume-view')
};
const titles = {home:'Kenneth Sánchez | Software Development Engineer', explore:'Interactive career map · Kenneth CLI', resume:'Kenneth Sánchez · Résumé'};
let active;
function route() {
    const [name, chapter] = location.hash.slice(1).split('/');
    const view = Object.hasOwn(views, name) ? name : 'home';
    document.body.dataset.view = view;
    for (const [key, element] of Object.entries(views)) element.hidden = key !== view;
    document.querySelector('.shore').hidden = view !== 'home';
    for (const link of document.querySelectorAll('.site-header nav a')) {
        if (link.hash === '#' + view) link.setAttribute('aria-current','page');
        else link.removeAttribute('aria-current');
    }
    if (view === 'explore') {
        const src = 'career-world/map.html?v=theme-2' + (chapter ? '#' + encodeURIComponent(chapter) : '');
        let frame = views.explore.querySelector('iframe');
        if (!frame) { frame = document.createElement('iframe'); frame.title = 'Interactive career map'; views.explore.append(frame); }
        if (frame.getAttribute('src') !== src) frame.src = src;
    } else views.explore.replaceChildren();
    document.title = titles[view];
    if (active !== view && (active || view !== 'home')) {
        window.scrollTo(0,0);
        const target = view === 'home' ? document.querySelector('.cli-controls .xterm-helper-textarea') : view === 'explore' ? views.explore.querySelector('iframe') : views[view];
        if (target) { if (view === 'resume') target.tabIndex = -1; target.focus({preventScroll:true}); }
        if (active && window.goatcounter?.count) {
            window.goatcounter.count({path:{home:'/',resume:'/cv.html',explore:'/world.html'}[view],title:document.title});
        }
    }
    active = view;
}
function navigate(raw) {
    const url = new URL(raw,location.href);
    if (url.origin !== location.origin) return false;
    if (url.pathname.endsWith('/cv.html')) location.hash = 'resume';
    else if (url.pathname.endsWith('/world.html')) location.hash = 'explore' + (url.hash ? '/' + url.hash.slice(1) : '');
    else if (url.pathname === '/' || url.pathname.endsWith('/index.html')) location.hash = 'home';
    else return false;
    return true;
}
window.addEventListener('portfolio-open', event => { if (navigate(event.detail)) event.preventDefault(); });
window.addEventListener('message',event=>{
    if(event.origin===location.origin && event.source===views.explore.querySelector('iframe')?.contentWindow &&
        typeof event.data?.portfolioLink==='string') navigate(event.data.portfolioLink);
});
document.querySelector('#print-cv').onclick=()=>window.print();
window.addEventListener('hashchange',route);
route();
