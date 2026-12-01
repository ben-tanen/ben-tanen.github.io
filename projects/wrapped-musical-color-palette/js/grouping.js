// Group albums into color rows, ported from the sandbox album_grid.py
// 1. each album contributes one point per significant palette color
// 2. cluster those points (average linkage) at several cut levels -> candidate color groups
// 3. an integer program (HiGHS) picks groups + assigns each album to at most one of them

const gridParams = {
    minShare: 0.12,          // palette color must cover this much of a cover to become a point
    neutralMinShare: 0.30,   // stricter bar for gray/white/black colors
    neutralChroma: 0.025,    // chroma below this counts as neutral (relative to lightness)
    neutralWeight: 0.5,      // neutral points score this fraction of their share
    chromaScale: 2.0,        // stretch a/b so hue/chroma differences outweigh lightness
    refLightness: 0.5,       // lightness at which relative chroma equals absolute chroma
    lightnessFloor: 0.2,     // relative-chroma boost peaks here (dark-but-visible colors like navy)
    blackLightness: 0.10,    // boost fades to 0 by here: near-black tints read as black
    darkCompression: 0.5,    // shrink lightness gaps below lightnessFloor
    cutLevels: [0.06, 0.09, 0.12, 0.16, 0.20],
    fitSigma: 0.05,          // how fast an album's score drops with distance from the group color
    maxColorDistance: 0.12,  // ignore colors farther than this from the candidate centroid
    minCoverage: 0.20,       // an album joins a row only if its matching colors cover this much of the cover
    minGroup: 3,
    maxRows: 8,
    weightPower: 1.0,        // exponent on album weight
    prominencePower: 2.0,    // exponent on color prominence; >1 favors covers dominated by the color
};

// load the solver once (highs.js defines a global `Module` loader; the .wasm sits next to it)
const highsReady = Module({ locateFile: file => `/assets/js/lib/${file}` });

// STEP 1: COLOR POINTS

// OKLab chroma shrinks with lightness (dark navy has little absolute chroma), so rescale a/b
// by refLightness / L (peaking at lightnessFloor, fading out toward black)
function chromaGain(L, p) {
    if (L >= p.lightnessFloor) return p.refLightness / L;
    const peak = p.refLightness / p.lightnessFloor;
    return peak * Math.max(0, (L - p.blackLightness) / (p.lightnessFloor - p.blackLightness));
}

// the space used for clustering: stretched a/b, compressed lightness among very dark colors
function toFeature(lab, p) {
    const k = p.chromaScale * chromaGain(lab[0], p),
          L = lab[0] < p.lightnessFloor ? p.lightnessFloor - (p.lightnessFloor - lab[0]) * p.darkCompression : lab[0];
    return [L, lab[1] * k, lab[2] * k];
}

function colorPoints(hists, p) {
    const points = [];
    hists.forEach((h, album) => {
        extractPalette(h, { nColors: 5, chromaBoost: 0.5, extremePenalty: 0 }).forEach(c => {
            const neutral = Math.hypot(c.oklab[1], c.oklab[2]) * chromaGain(c.oklab[0], p) < p.neutralChroma;
            if (c.share < (neutral ? p.neutralMinShare : p.minShare)) return;
            if (neutral && p.neutralWeight === 0) return;  // fully muted: zero-score points would break the averages
            points.push({
                album,
                lab: c.oklab,
                share: c.share,
                score: c.share * (neutral ? p.neutralWeight : 1),
                feat: toFeature(c.oklab, p),
            });
        });
    });
    return points;
}

// STEP 2: CANDIDATE GROUPS (average-linkage clustering, snapshotted at each cut level)

function dist(a, b) {
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function clusterAtCuts(points, cutLevels) {
    let clusters = points.map((_, i) => [i]);
    // d[i][j] = average distance between clusters i and j
    let d = points.map(a => points.map(b => dist(a.feat, b.feat)));
    const snapshots = [];
    let cutIndex = 0;

    while (cutIndex < cutLevels.length) {
        // find the closest pair of clusters
        let best = { d: Infinity };
        for (let i = 0; i < clusters.length; i++) {
            for (let j = i + 1; j < clusters.length; j++) {
                if (d[i][j] < best.d) best = { i, j, d: d[i][j] };
            }
        }
        // every cut below the next merge height sees the current clusters
        while (cutIndex < cutLevels.length && best.d > cutLevels[cutIndex]) {
            snapshots.push(clusters.map(c => [...c]));
            cutIndex++;
        }
        if (best.d === Infinity) break;

        // merge j into i (Lance-Williams update for average linkage), then drop j
        const { i, j } = best,
              ni = clusters[i].length, nj = clusters[j].length;
        for (let k = 0; k < clusters.length; k++) {
            d[i][k] = d[k][i] = (ni * d[i][k] + nj * d[j][k]) / (ni + nj);
        }
        clusters[i] = clusters[i].concat(clusters[j]);
        clusters.splice(j, 1);
        d.splice(j, 1);
        d.forEach(row => row.splice(j, 1));
    }
    return snapshots;
}

function candidateGroups(points, p) {
    const seen = new Set(), cands = [];
    clusterAtCuts(points, p.cutLevels).forEach(clusters => {
        clusters.forEach(c => {
            const key = [...c].sort((a, b) => a - b).join(","),
                  nAlbums = new Set(c.map(q => points[q].album)).size;
            if (nAlbums >= p.minGroup && !seen.has(key)) {
                seen.add(key);
                cands.push(c);
            }
        });
    });
    return cands;
}

// STEP 3: PICK GROUPS + ASSIGN ALBUMS (integer program)

async function groupAlbums(hists, weights, p = gridParams) {
    const allAlbums = hists.map((_, i) => i).sort((a, b) => weights[b] - weights[a]);
    const points = colorPoints(hists, p);
    if (points.length < 2) return { rows: [], leftovers: allAlbums, points };

    const cands = candidateGroups(points, p);
    if (cands.length === 0) return { rows: [], leftovers: allAlbums, points };

    // each candidate's color = score-weighted centroid of its points
    const centroids = cands.map(c => {
        const total = c.reduce((s, q) => s + points[q].score, 0);
        return [0, 1, 2].map(d => c.reduce((s, q) => s + points[q].feat[d] * points[q].score, 0) / total);
    });
    const fit = (q, k) => points[q].score * Math.exp(-(dist(points[q].feat, centroids[k]) ** 2) / (2 * p.fitSigma ** 2));

    const matchingPoints = cands.map((c, k) => c.filter(q => dist(points[q].feat, centroids[k]) <= p.maxColorDistance));

    // possible (album, candidate) pairs: album's matching colors must cover >= minCoverage
    // pair score = weight^α × prominence^β, where prominence = Σ fit of the album's matching colors
    const pairs = [];
    matchingPoints.forEach((c, k) => {
        new Set(c.map(q => points[q].album)).forEach(album => {
            const mine = c.filter(q => points[q].album === album),
                  coverage = mine.reduce((s, q) => s + points[q].share, 0);
            if (coverage < p.minCoverage) return;
            const prominence = mine.reduce((s, q) => s + fit(q, k), 0);
            pairs.push({ album, k, score: weights[album] ** p.weightPower * prominence ** p.prominencePower });
        });
    });
    if (pairs.length === 0) return { rows: [], leftovers: allAlbums, points };

    // write the problem in LP format: x{j} = pair j chosen, y{k} = candidate k used as a row
    const num = v => v.toExponential(8),
          lines = [];
    lines.push("Maximize", " obj: " + pairs.map((pr, j) => `${num(pr.score)} x${j}`).join(" + "), "Subject To");
    hists.forEach((_, album) => {                                    // each album at most once
        const xs = pairs.map((pr, j) => pr.album === album ? `x${j}` : null).filter(Boolean);
        if (xs.length > 1) lines.push(` ${xs.join(" + ")} <= 1`);
    });
    pairs.forEach((pr, j) => lines.push(` x${j} - y${pr.k} <= 0`));    // album only in a chosen row
    cands.forEach((_, k) => {                                        // chosen row has >= minGroup albums
        const xs = pairs.map((pr, j) => pr.k === k ? ` + x${j}` : "").join("");
        lines.push(` ${xs.slice(3)} - ${p.minGroup} y${k} >= 0`);
    });
    lines.push(" " + cands.map((_, k) => `y${k}`).join(" + ") + ` <= ${p.maxRows}`);  // at most maxRows rows
    cands.forEach((a, k1) => cands.forEach((b, k2) => {             // chosen rows can't share points
        if (k2 > k1 && a.some(q => b.includes(q))) lines.push(` y${k1} + y${k2} <= 1`);
    }));
    lines.push("Binary", " " + pairs.map((_, j) => `x${j}`).concat(cands.map((_, k) => `y${k}`)).join(" "), "End");

    const highs = await highsReady,
          result = highs.solve(lines.join("\n"), { output_flag: false });
    if (result.Status !== "Optimal") throw new Error(`Solver failed: ${result.Status}`);

    // build rows: swatch = score-weighted average color of the assigned albums' points
    const members = {};
    pairs.forEach((pr, j) => {
        if (result.Columns[`x${j}`].Primal > 0.5) (members[pr.k] = members[pr.k] || []).push(pr);
    });
    const rows = Object.entries(members).map(([k, prs]) => {
        const albums = prs.map(pr => pr.album),
              pts = matchingPoints[k].filter(q => albums.includes(points[q].album)),
              total = pts.reduce((s, q) => s + points[q].score, 0),
              lab = [0, 1, 2].map(d => pts.reduce((s, q) => s + points[q].lab[d] * points[q].score, 0) / total);
        return {
            hex: toHex(oklabToSrgb(lab)),
            oklab: lab,
            pointIds: pts,
            albums: prs.sort((a, b) => b.score - a.score).map(pr => pr.album),
        };
    });
    const rowWeight = r => r.albums.reduce((s, i) => s + weights[i], 0);
    rows.sort((a, b) => rowWeight(b) - rowWeight(a));

    const used = new Set(rows.flatMap(r => r.albums));
    return { rows, leftovers: allAlbums.filter(i => !used.has(i)), points };
}
