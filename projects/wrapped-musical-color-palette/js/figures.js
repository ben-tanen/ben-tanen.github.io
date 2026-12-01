// Methodology figures (album + artist come from data attributes on each figure; swap them in html/figure-palette.html)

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

// Grouping figure: two views of the same cover colors and the rows they support.
function groupingEllipse(coords, color, index) {
    const n = coords.length,
          x = coords.reduce((sum, point) => sum + point[0], 0) / n,
          y = coords.reduce((sum, point) => sum + point[1], 0) / n;

    // Fit the covariance ellipse after projection so each panel uses its own screen scales.
    let xx = 0, yy = 0, xy = 0;
    for (const [px, py] of coords) {
        xx += (px - x) ** 2;
        yy += (py - y) ** 2;
        xy += (px - x) * (py - y);
    }
    const spread = (xx + yy) / 2,
          skew = Math.hypot((xx - yy) / 2, xy),
          rx = Math.max(4, 2 * Math.sqrt((spread + skew) / Math.max(1, n - 1))),
          ry = Math.max(4, 2 * Math.sqrt(Math.max(0, spread - skew) / Math.max(1, n - 1))),
          angle = Math.atan2(2 * xy, xx - yy) * 90 / Math.PI;
    return `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" transform="rotate(${angle} ${x} ${y})"
        fill="none" stroke="${color}" stroke-width="1.6" data-plot-row="${index}"/>`;
}

function groupingPlot(id, panel, dots, outlines) {
    const left = 54, top = 29, side = 247,
          right = left + side, bottom = top + side,
          middle = left + side / 2,
          scaleX = value => left + side * (value - panel.xMin) / (panel.xMax - panel.xMin),
          scaleY = value => bottom - side * (value - panel.yMin) / (panel.yMax - panel.yMin),
          position = lab => {
              const [x, y] = panel.coordinates(lab);
              return [scaleX(x).toFixed(2), scaleY(y).toFixed(2)].map(Number);
          };
    const radiusScale = 7 * Math.min(1, Math.sqrt(140 / dots.length)),
          opacity = dots.length > 180 ? 0.64 : 0.83;
    const xTicks = panel.xTicks.map(tick => {
        const x = scaleX(tick);
        return `<path d="M${x},${bottom}v4"/><text x="${x}" y="${bottom + 17}" text-anchor="middle" stroke="none">${tick}</text>`;
    }).join("");
    const yTicks = panel.yTicks.map(tick => {
        const y = scaleY(tick);
        return `<path d="M${left},${y}h-4"/><text x="${left - 8}" y="${y + 3}" text-anchor="end" stroke="none">${tick}</text>`;
    }).join("");
    const guides = panel.zeroAxes
        ? `<path d="M${scaleX(0)},${top}V${bottom} M${left},${scaleY(0)}H${right}" stroke="#ddd"/>`
        : "";
    const circles = dots.map(dot => {
        const [x, y] = position(dot.lab);
        return `<circle cx="${x}" cy="${y}" r="${(radiusScale * Math.sqrt(dot.share)).toFixed(2)}"
            fill="${dot.hex}" fill-opacity="${opacity}" stroke="#666" stroke-opacity="0.35" stroke-width="0.65"
            data-plot-row="${dot.row}"><title>${dot.label}</title></circle>`;
    }).join("");
    const ellipses = outlines.map((row, index) =>
        groupingEllipse(row.labs.map(position), row.stroke, index)).join("");
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 318 322" role="img" aria-label="${panel.title}"
        font-family="Arial, sans-serif" font-size="10" fill="#555">
        <defs><clipPath id="${id}-clip"><rect x="${left}" y="${top}" width="${side}" height="${side}"/></clipPath></defs>
        <text x="${middle}" y="18" text-anchor="middle" font-size="13" font-weight="600" fill="#222">${panel.title}</text>
        ${guides}
        <g clip-path="url(#${id}-clip)">${circles}${ellipses}</g>
        <rect x="${left}" y="${top}" width="${side}" height="${side}" fill="none" stroke="#888"/>
        <g stroke="#888" stroke-width="0.8">${xTicks}${yTicks}</g>
        <text x="${middle}" y="314" text-anchor="middle" font-size="11">${panel.xLabel}</text>
        <text x="13" y="${top + side / 2}" text-anchor="middle" font-size="11"
            transform="rotate(-90 13 ${top + side / 2})">${panel.yLabel}</text>
    </svg>`;
}

function groupingFigureHtml({ points, rows }, albums) {
    if (!points.length) return "<figcaption>No qualifying cover colors to plot.</figcaption>";

    // Use one representative point per member, chosen from the points that actually supported its row.
    const rowByPoint = new Map();
    const outlines = rows.map((row, index) => {
        const nearest = new Map();
        for (const id of row.pointIds) {
            rowByPoint.set(id, index);
            const { album, lab } = points[id],
                  distance = dist(lab, row.oklab);
            if (!nearest.has(album) || distance < nearest.get(album).distance) {
                nearest.set(album, { lab, distance });
            }
        }
        const stroke = row.oklab[0] > 0.82 ? toHex(oklabToSrgb([0.68, ...row.oklab.slice(1)])) : row.hex;
        return { stroke, labs: Array.from(nearest.values(), point => point.lab) };
    });
    const dots = points.map(({ album, lab, share }, id) => {
        const hex = toHex(oklabToSrgb(lab)),
              label = `${albums[album].title} · ${hex} · ${Math.round(share * 100)}% of cover`
                  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
        return { lab, hex, share, label, row: rowByPoint.get(id) ?? "" };
    }).sort((a, b) => b.share - a.share);
    const hueLimit = Math.max(0.225, ...points.map(({ lab }) => 1.06 * Math.max(Math.abs(lab[1]), Math.abs(lab[2])))),
          chromaLimit = Math.max(0.25, ...points.map(({ lab }) => 1.06 * Math.hypot(lab[1], lab[2]))),
          hueTicks = [-0.2, -0.1, 0, 0.1, 0.2];
    const hue = groupingPlot("palette-hue", {
        title: "Hue plane (OKLab a/b)", xLabel: "a (green ↔ red)", yLabel: "b (blue ↔ yellow)",
        xMin: -hueLimit, xMax: hueLimit, yMin: -hueLimit, yMax: hueLimit,
        xTicks: hueTicks, yTicks: hueTicks, zeroAxes: true, coordinates: ([, a, b]) => [a, b],
    }, dots, outlines);
    const chroma = groupingPlot("palette-chroma", {
        title: "Chroma vs lightness", xLabel: "Chroma (colorfulness)", yLabel: "Lightness L",
        xMin: -0.035, xMax: chromaLimit, yMin: -0.04, yMax: 1.04,
        xTicks: [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3].filter(tick => tick <= chromaLimit),
        yTicks: [0, 0.2, 0.4, 0.6, 0.8, 1], coordinates: ([l, a, b]) => [Math.hypot(a, b), l],
    }, dots, outlines);

    const legend = rows.length ? `<div class="palette-grouping-legend" role="group" aria-label="Highlight a generated row">
        <button type="button" data-plot-focus="" aria-pressed="true">All rows</button>
        ${rows.map((row, index) => `<button type="button" data-plot-focus="${index}" aria-pressed="false"
            aria-label="${row.hex}, ${row.albums.length} albums"><span style="background:${row.hex}" aria-hidden="true"></span>${row.hex} (${row.albums.length})</button>`).join("")}
    </div>` : "";
    const count = (n, noun) => `${n} ${noun}${n === 1 ? "" : "s"}`;
    return `<figcaption><strong>${count(points.length, "color point")} from ${count(albums.length, "album")} → ${count(rows.length, "row")}</strong>
        <small>Dot size shows how much of the cover the color occupies.${rows.length ? " Select a row to highlight its colors." : ""}</small></figcaption>
        <div class="palette-grouping-plots">${hue}${chroma}</div>${legend}`;
}

function renderGroupingFigure() {
    const figure = document.getElementById("palette-figure-grouping");
    if (!figure || !grouping) return;
    figure.innerHTML = groupingFigureHtml(grouping, albums);

    const buttons = figure.querySelectorAll("button[data-plot-focus]"),
          marks = figure.querySelectorAll("[data-plot-row]");
    buttons.forEach(button => button.addEventListener("click", () => {
        const selected = button.dataset.plotFocus;
        buttons.forEach(item => item.setAttribute("aria-pressed", item === button));
        marks.forEach(mark => mark.classList.toggle("muted", selected !== "" && mark.dataset.plotRow !== selected));
    }));
}

// Figures sit below these scripts in the post.
document.addEventListener("palette-regrouped", renderGroupingFigure);
document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("#palette-figure-breakdown").forEach(renderPaletteBreakdown);
    renderGroupingFigure();
});
