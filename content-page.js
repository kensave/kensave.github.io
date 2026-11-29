if (window.self !== window.top) {
    document.documentElement.classList.add('embedded');
    function syncTheme() {
        const parentStyle = getComputedStyle(parent.document.documentElement);
        const style = document.documentElement.style;
        for (const key of ['bg','surface','accent','line','muted','text']) {
            style.setProperty('--shell-' + key, parentStyle.getPropertyValue('--' + key));
        }
        window.dispatchEvent(new Event('worldpalettechange'));
    }
    syncTheme();
    parent.addEventListener('palettechange', syncTheme);
    window.addEventListener('pagehide', () => parent.removeEventListener('palettechange', syncTheme), {once:true});
    document.addEventListener('click', event => {
        const link=event.target.closest('a[href]');
        if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const url=new URL(link.href);
        if (url.origin===location.origin && (url.pathname.endsWith('/cv.html') || url.pathname==='/')) {
            event.preventDefault();
            parent.postMessage({portfolioLink:url.href},location.origin);
        }
    });
}
