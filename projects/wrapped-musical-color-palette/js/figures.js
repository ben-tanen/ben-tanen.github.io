// Methodology figure (album and artist come from data attributes in html/figure-palette.html)

// palette breakdown: cover, then a bar of its 5 colors sized by share, with %s underneath (paletteBarHtml in grid.js)
async function renderPaletteBreakdown(fig) {
    const [entry] = parseLines(fig.dataset.album),
          album = await lookupAlbum(entry);
    if (album.error) return;  // e.g. rate-limited by Spotify; leave the figure empty
    fig.innerHTML = `<img class="cover">
        <div class="breakdown"><div class="title"></div>${paletteBarHtml(extractPalette(album.hist, { nColors: 5 }))}</div>`;
    fig.querySelector(".cover").src = album.imageUrl;
    fig.querySelector(".title").textContent = `${album.title} — ${fig.dataset.artist}`;
}

// The figure sits below these scripts in the post.
document.addEventListener("DOMContentLoaded", () =>
    document.querySelectorAll("#palette-figure-breakdown").forEach(renderPaletteBreakdown));
