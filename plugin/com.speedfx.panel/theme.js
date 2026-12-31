// Colour themes. theme(alpha) gives the accent colour for canvas drawing.
const theme = alpha => {
    const rgb = getComputedStyle(document.documentElement).getPropertyValue('--rgb').trim();
    return alpha ? `rgba(${rgb},${alpha})` : `rgb(${rgb})`;
};
(function () {
    const select = document.getElementById('theme'), root = document.documentElement;
    const apply = name => { if (name) root.dataset.theme = name; else delete root.dataset.theme; };
    select.value = localStorage.getItem('speedfx.theme') || '';
    apply(select.value);
    select.onchange = () => {
        localStorage.setItem('speedfx.theme', select.value);
        apply(select.value);
        // The canvases redraw themselves on resize.
        window.dispatchEvent(new Event('resize'));
    };
})();
