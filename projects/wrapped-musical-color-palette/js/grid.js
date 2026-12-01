// The album grid (one row per color + an "everything else" row) and the hover card

const expandedRows = new Set();   // rows (by hex) the user has expanded past the per-row limit
let showEverythingElse = false;

// how many covers fit beside the swatch, capped by the "albums per row" setting
function coversPerRow(setting) {
    // measure the explorer, not the grid: the grid shrinks to fit its widest row
    const width = document.getElementById("palette-explorer").clientWidth,
          tile = window.innerWidth < 600 ? 52 : 84;  // tile + gap (matches the CSS)
    return Math.max(2, Math.min(setting, Math.floor(width / tile) - 1));
}

function textColorFor(oklab) {
    return oklab[0] > 0.6 ? "#222" : "white";
}

function rowHtml(key, swatchStyle, swatchLabel, albumIds, perRow) {
    const expanded = expandedRows.has(key),
          shown = expanded ? albumIds : albumIds.slice(0, perRow),
          extra = albumIds.length - perRow;
    let more = "";
    if (extra > 0) more = expanded
        ? `<a class="palette-more" data-row="${key}">less</a>`
        : `<a class="palette-more" data-row="${key}">+${extra}</a>`;

    return `<div class="palette-row">
        <div class="palette-swatch" style="${swatchStyle}">${swatchLabel ? `<span>${swatchLabel}</span>` : ""}</div>
        <div class="palette-row-covers" style="max-width:${perRow * 84}px">
            ${shown.map(i => `<img class="palette-cover" src="${albums[i].imageUrl}" data-index="${i}">`).join("")}
        </div>
        ${more}
    </div>`;
}

function renderGrid() {
    const grid = document.getElementById("palette-grid"),
          toggle = document.getElementById("palette-everything-else");
    if (!grouping) return;

    const { rows, leftovers } = grouping,
          perRow = coversPerRow(settings.perRow),
          albumLabel = leftovers.length === 1 ? "album" : "albums";

    if (rows.length === 0) {
        grid.innerHTML = `<p class="note">Not enough albums share a color to make rows. Try adding more albums, or lowering "Min albums per row".</p>`;
    } else {
        grid.innerHTML = rows.map(r => rowHtml(
            r.hex,
            `background:${r.hex}; color:${textColorFor(r.oklab)}`,
            `${r.hex}<br>${r.albums.length} albums`,
            r.albums, perRow
        )).join("");
        if (showEverythingElse && leftovers.length > 0) {
            const palette = extractPalette(combine(leftovers.map(i => albums[i].hist)), { nColors: 4 });
            let swatchStyle = "outline:1px dashed #ccc; outline-offset:-1px";
            if (palette.length > 1) {
                const corners = ["top left", "top right", "bottom right", "bottom left"],
                      gradients = corners.map((corner, i) =>
                          `radial-gradient(ellipse farthest-corner at ${corner}, ${palette[i % palette.length].hex} 8%, transparent 68%)`
                      );
                swatchStyle = `background-color:${palette[0].hex}; background-image:${gradients.join(", ")}`;
            }
            grid.innerHTML += `<div class="palette-overflow">
                <div class="palette-overflow-label">Everything else <span>· ${leftovers.length} ${albumLabel}</span></div>
                ${rowHtml("rest", swatchStyle, "", leftovers, perRow)}
            </div>`;
        }
    }

    toggle.classList.toggle("hidden", leftovers.length === 0 || rows.length === 0);
    toggle.textContent = showEverythingElse
        ? "▴ Hide everything else"
        : `▸ Show everything else (${leftovers.length} more ${albumLabel})`;

    // wire up covers (hover card) and +N / less links
    grid.querySelectorAll("img.palette-cover").forEach(img => {
        img.addEventListener("mouseenter", () => showHoverCard(albums[img.dataset.index], img));
        img.addEventListener("mouseleave", hideHoverCard);
    });
    grid.querySelectorAll("a.palette-more").forEach(a => a.addEventListener("click", () => {
        const key = a.dataset.row;
        expandedRows.has(key) ? expandedRows.delete(key) : expandedRows.add(key);
        renderGrid();
    }));
}

// PALETTE BAR (shared by the hover card and the methodology figure)

// one slice per color sized by share, with %s underneath; small slices skip their labels
function paletteBarHtml(palette, hexMin = 0.12, pctMin = 0.05) {
    const pct = s => s < 0.01 ? "<1%" : `${Math.round(s * 100)}%`;
    return `<div class="palette-bar">${palette.map(c =>
        `<div style="flex:${c.share}; background:${c.hex}; color:${textColorFor(c.oklab)}">${c.share >= hexMin ? c.hex : ""}</div>`
    ).join("")}</div>
    <div class="palette-shares">${palette.map(c =>
        `<div style="flex:${c.share}">${c.share >= pctMin ? pct(c.share) : ""}</div>`
    ).join("")}</div>`;
}

// HOVER CARD

function showHoverCard(album, img) {
    clearTimeout(hideTimer);
    const card = document.getElementById("palette-hover-card"),
          palette = extractPalette(album.hist, { nColors: 5 });

    document.getElementById("palette-hover-cover").src = album.imageUrl;
    document.getElementById("palette-hover-title").textContent = album.title;
    document.getElementById("palette-hover-link").href = `https://open.spotify.com/album/${album.id}`;

    // the card is narrow, so only label slices that are 30%+ with their hex
    document.getElementById("palette-hover-bar").innerHTML = paletteBarHtml(palette, 0.3);

    // place the card just below-right of the cover, flipping left if it would run off the explorer
    const explorer = document.getElementById("palette-explorer").getBoundingClientRect(),
          box = img.getBoundingClientRect();
    card.classList.remove("hidden");
    let left = box.left - explorer.left + box.width * 0.6;
    if (left + card.offsetWidth > explorer.width) left = box.right - explorer.left - box.width * 0.6 - card.offsetWidth;
    card.style.left = `${Math.max(left, 0)}px`;
    card.style.top = `${box.top - explorer.top + box.height * 0.6}px`;
}

// hide after a short delay so the mouse can move onto the card (to click "Open in Spotify")
let hideTimer = null;

function hideHoverCard() {
    hideTimer = setTimeout(() => document.getElementById("palette-hover-card").classList.add("hidden"), 150);
}

function setupHoverCard() {
    const card = document.getElementById("palette-hover-card");
    card.addEventListener("mouseenter", () => clearTimeout(hideTimer));
    card.addEventListener("mouseleave", hideHoverCard);
}
