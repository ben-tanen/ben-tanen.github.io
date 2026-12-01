// Palette extraction, ported from the sandbox palette.py
// image -> OKLab pixels -> binned histogram (L x C x hue) -> greedy distinct picks -> palette with shares

// OKLAB CONVERSION (Björn Ottosson, https://bottosson.github.io/posts/oklab/)

const M1 = [[0.4122214708, 0.5363325363, 0.0514459929],
            [0.2119034982, 0.6806995451, 0.1073969566],
            [0.0883024619, 0.2817188376, 0.6299787005]];
const M2 = [[0.2104542553, 0.7936177850, -0.0040720468],
            [1.9779984951, -2.4285922050, 0.4505937099],
            [0.0259040371, 0.7827717662, -0.8086757660]];
// inverses of M1 / M2, for going back to sRGB
const M1_INV = [[4.0767416621, -3.3077115913, 0.2309699292],
                [-1.2684380046, 2.6097574011, -0.3413193965],
                [-0.0041960863, -0.7034186147, 1.7076147010]];
const M2_INV = [[1.0, 0.3963377774, 0.2158037573],
                [1.0, -0.1055613458, -0.0638541728],
                [1.0, -0.0894841775, -1.2914855480]];

function mul(m, v) {
    return [0, 1, 2].map(i => m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2]);
}

function srgbToOklab(r, g, b) {
    const lin = [r, g, b].map(c => {
        c = c / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return mul(M2, mul(M1, lin).map(Math.cbrt));
}

function oklabToSrgb(lab) {
    const lin = mul(M1_INV, mul(M2_INV, lab).map(c => c ** 3));
    return lin.map(c => {
        c = Math.min(Math.max(c, 0), 1);
        c = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
        return Math.round(Math.min(Math.max(c, 0), 1) * 255);
    });
}

function toHex(rgb) {
    return "#" + rgb.map(v => v.toString(16).padStart(2, "0")).join("");
}

// HISTOGRAM

const L_BINS = 12, C_BINS = 8, H_BINS = 24;
const N_BINS = L_BINS * C_BINS * H_BINS;
const C_MAX = 0.32,      // chroma beyond this goes in the top bin
      NEUTRAL_C = 0.02;  // below this, hue is meaningless -> hue bin 0

function emptyHistogram() {
    return { counts: new Float64Array(N_BINS), labSum: new Float64Array(N_BINS * 3) };
}

// pixels = RGBA Uint8ClampedArray from a canvas (transparent pixels skipped)
function imageHistogram(pixels) {
    const hist = emptyHistogram();
    for (let p = 0; p < pixels.length; p += 4) {
        if (pixels[p + 3] < 128) continue;
        const lab = srgbToOklab(pixels[p], pixels[p + 1], pixels[p + 2]),
              chroma = Math.hypot(lab[1], lab[2]),
              hue = (Math.atan2(lab[2], lab[1]) + 2 * Math.PI) % (2 * Math.PI);

        const li = Math.min(Math.floor(lab[0] * L_BINS), L_BINS - 1),
              ci = Math.min(Math.floor(chroma / C_MAX * C_BINS), C_BINS - 1),
              hi = chroma < NEUTRAL_C ? 0 : Math.min(Math.floor(hue / (2 * Math.PI) * H_BINS), H_BINS - 1),
              k = (Math.max(li, 0) * C_BINS + ci) * H_BINS + hi;

        hist.counts[k] += 1;
        for (let d = 0; d < 3; d++) hist.labSum[k * 3 + d] += lab[d];
    }
    return hist;
}

// weighted sum of histograms; each one is normalized first so every cover counts equally
function combine(hists, weights = hists.map(() => 1)) {
    const out = emptyHistogram();
    hists.forEach((h, i) => {
        const total = h.counts.reduce((a, b) => a + b, 0),
              scale = total > 0 ? weights[i] / total : 0;
        for (let k = 0; k < N_BINS; k++) out.counts[k] += h.counts[k] * scale;
        for (let k = 0; k < N_BINS * 3; k++) out.labSum[k] += h.labSum[k] * scale;
    });
    return out;
}

// PALETTE SELECTION

function extractPalette(hist, { nColors = 6, minDistance = 0.10, chromaBoost = 2.0, extremePenalty = 0.5 } = {}) {
    // occupied bins -> mean OKLab color + share of pixels
    const bins = [];
    for (let k = 0; k < N_BINS; k++) {
        const n = hist.counts[k];
        if (n > 0) bins.push({ n, lab: [0, 1, 2].map(d => hist.labSum[k * 3 + d] / n) });
    }
    if (bins.length === 0) return [];
    const total = bins.reduce((a, b) => a + b.n, 0);

    // score = log-compressed share (so big flat areas don't drown everything)
    //         x chroma bonus x penalty for very dark / very light bins
    bins.forEach(b => {
        const chroma = Math.hypot(b.lab[1], b.lab[2]),
              extremeness = Math.min(Math.abs(b.lab[0] - 0.55) / 0.45, 1) ** 2;
        b.score = Math.log1p(b.n / total * 1000)
                * (1 + chromaBoost * Math.min(chroma / 0.2, 1))
                * (1 - extremePenalty * extremeness);
    });

    // greedy: repeatedly take the best-scoring bin that is far enough from all picks (relax if stuck)
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const picks = [];
    let minDist = minDistance;
    while (picks.length < nColors && minDist > minDistance * 0.25) {
        const candidates = bins.filter(b => picks.every(p => dist(b.lab, p.lab) >= minDist));
        if (candidates.length === 0) {
            minDist *= 0.8;
            continue;
        }
        picks.push(candidates.reduce((best, b) => b.score > best.score ? b : best));
    }

    // final shares: assign every bin to its nearest pick
    const shares = picks.map(() => 0);
    bins.forEach(b => {
        let nearest = 0;
        picks.forEach((p, i) => { if (dist(b.lab, p.lab) < dist(b.lab, picks[nearest].lab)) nearest = i; });
        shares[nearest] += b.n / total;
    });

    return picks
        .map((p, i) => ({ hex: toHex(oklabToSrgb(p.lab)), oklab: p.lab, share: shares[i] }))
        .sort((a, b) => b.share - a.share);
}
