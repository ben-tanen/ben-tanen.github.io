const defaultAlbums = `spotify:album:2noRn2Aes5aoNVsU6iWThc // Discovery - Daft Punk
spotify:album:2rmMeEq5D1Bg7YFRwtHBDr // xx - The xx
spotify:album:2WzybRE5n1lgRAckI3dWpL // Bite The Hand - boygenius
spotify:album:2NSzwyYvQvdOQAoEjrlw9c // Lost Weekend - Phoebe Bridgers
spotify:album:3hvjTC9OSOrf6SFQmfqLNX // Boxer - The National
spotify:album:1yEo1ZJE5ZgIF7LYrDTbMK // Double Infinity - Big Thief
spotify:album:4bJCKmpKgti10f3ltz6LLl // 22, A Million - Bon Iver
spotify:album:6DlLdXBGCsSDPOV8R2pCl7 // Two Star & The Dream Police - Mk.gee

spotify:album:0NxJjIo7cyOfhcW4Eh6j1z // Faith Crisis Pt 1 - Middle Kids
spotify:album:5FJTVcpDFYqlo7vjjHEA9V // Transatlanticism - Death Cab for Cutie
spotify:album:2Qt8Z1LB3Fsrf6nhBNsvUJ // songs - Adrianne Lenker
spotify:album:6pKaUDUnQiZgWLPZJqwkzn // Gold-Diggers Sound - Leon Bridges
spotify:album:2k8KgmDp9oHrmu0MIj4XDE // Is This It - The Strokes
spotify:album:3n66BWhi8FGqDOHFbkON6y // Say Goodbye - Future Islands

spotify:album:3T5osCmLRKocwvc1yobKwB // Portal - Balu Brigada
spotify:album:6MfWLI8m8eBjaOMyN1rwkA // I Must Be Dreaming - Alabama Shakes
spotify:album:7Jn1h8E5aT96pdyrPxrLWi // Pony - Orville Peck
spotify:album:5wyKIzvIFl1nq80552hbTu // Dear Miss Lonelyhearts - Cold War Kids
spotify:album:0VXcqDD3sHdOIGtO6oYv3d // Elephant - The White Stripes
spotify:album:4x41gTsgkdYoEZvBPPeVhi // Chinese New Year - SALES

spotify:album:6TvxpBzf9c8H1fsrAaQ8t3 // Turn Blue - Black Keys
spotify:album:4RT2pNX9ZXCB0LtqfI2sdJ // 3D Country - Geese
spotify:album:4P2Zp5t4OcVXlzMjqArzlE // Skeptic Goodbye - You Won't
spotify:album:3VULmkh5Bh1HXNGsA2JBjN // Electric Version - The New Pornographers

spotify:album:392p3shh2jkxUxY2VHvlH8 // channel ORANGE - Frank Ocean
spotify:album:4wC0XLEoaivBh8wFbYI6xx // Songs In The Key Of Life - Stevie Wonder
spotify:album:2KSWrd22LGc0Hmqs2Z5i7z // Now, Not Yet - half-alive
spotify:album:4bQi4sDv5BugGpaQWJiEXa // Grand - Matt & Kim

spotify:album:3S6frb3H1t4O1dE2roKbWD // Dream On - Palace
spotify:album:1xJHno7SmdVtZAtXbdbDZp // GUTS - Olivia Rodrigo
spotify:album:6pDQs06Zcc2Q4GPkngmJbv // Middle Kids - Middle Kids
spotify:album:6jElWH8rLoLZAecOXQNmt3 // Run Away With Me - San Fermin

spotify:album:3L3UjpXtom6T0Plt1j6l1T // SABLE, fABLE - Bon Iver
spotify:album:4Q86qieApCBrN9e2vnlzmG // Smiling Like An Idiot - Sorcha Rirchardson
spotify:album:60xQwaySMQP4FcCvUncGIF // Permanent Damage - Josef

spotify:album:4mMan8IGNJUhZ6du15ki5T // Heathen Chemistry - Oasis
spotify:album:16tV8wTfqPyA6Cu5dwJJPc // Trying Times - James Blake
spotify:album:3hKlec1wgYVJcI0YvwCFJB // Baby - Dijon

spotify:album:6d8sED7egAL2q09h2j3A16 // Creature of Habit - Courtney Barnett
spotify:album:0l8zYqoUeBYg47Gmevq9HZ // The Art of Loving - Olivia Dean
spotify:album:6yoGOJsTjU7w2amKcUUX7S // Blood - Rhye
spotify:album:4bR7pd6TVS53l24qFV4wI8 // Music, Fashion, Film - Charli xcx`;

const allowlistEmail = "ben.tanen@gmail.com";

// LOOKUP CALLOUT

function renderLookup(results) {
    const failed = results.filter(r => r.error);
    document.getElementById("palette-lookup-summary").textContent =
        `${results.length - failed.length} albums found · ${failed.length} failed`;
    document.getElementById("palette-lookup-list").innerHTML = results.map(r => r.error
        ? `<li class="failed" title="${r.input} → ${r.error}">${r.input} → <span class="reason">${r.error}</span></li>`
        : `<li class="ok" title="${r.input} → ${r.title}">${r.input} → ${r.title}</li>`
    ).join("");
}

// STATE + SETTINGS

let albums = [],        // looked-up albums (with histograms), in text box order
    grouping = null;    // { rows, leftovers } from groupAlbums

const defaultSettings = {
    timeRange: "long_term",
    nTracks: 150,
    maxRows: 8,
    perRow: 8,
    minGroup: 3,
    favorDominant: 0.5,  // 0-1, mapped to the prominence exponent 1-3
    mute: 0.85,         // neutral (black / white / grey) colors count (1 - mute) as much
    listOrder: true,
};
let settings = { ...defaultSettings };

// the Spotify settings used for the last "Get My Top Albums" (defaults until the first pull)
let lastPulled = { timeRange: defaultSettings.timeRange, nTracks: defaultSettings.nTracks };

const timeRangeLabels = { short_term: "last 4 weeks", medium_term: "last 6 months", long_term: "last year" };

let regroupVersion = 0;

// re-run the grouping with the current settings (fast; no re-fetching)
async function regroup() {
    const version = ++regroupVersion,
          currentAlbums = albums,
          weights = currentAlbums.map((_, i) => settings.listOrder ? 1 / Math.sqrt(i + 6) : 1),
          params = {
              ...gridParams,
              maxRows: settings.maxRows,
              minGroup: settings.minGroup,
              prominencePower: 1 + 2 * settings.favorDominant,
              neutralWeight: 1 - settings.mute,
          };
    const next = await groupAlbums(currentAlbums.map(a => a.hist), weights, params);
    if (version !== regroupVersion || currentAlbums !== albums) return;
    grouping = next;
    renderGrid();
    document.dispatchEvent(new Event("palette-regrouped"));
}

// ACTIONS

async function makePalette() {
    document.getElementById("palette-grid").innerHTML = `<p class="note">Looking up albums...</p>`;
    const entries = parseLines(document.getElementById("palette-uris").value),
          results = await Promise.all(entries.map(lookupAlbum));
    albums = results.filter(r => !r.error);
    expandedRows.clear();
    renderLookup(results);
    await regroup();
}

async function fillTopAlbums() {
    const token = getToken();
    if (!token) return updateAuthUI();

    const { albums: top, notAllowlisted } = await getTopAlbums(token, settings.timeRange, settings.nTracks);
    lastPulled = { timeRange: settings.timeRange, nTracks: settings.nTracks };
    updateConfigureUI();
    if (notAllowlisted) {
        document.getElementById("palette-allowlist").classList.remove("hidden");
        return;
    }

    document.getElementById("palette-uris").value =
        `// Your top albums: ${timeRangeLabels[settings.timeRange]}, from your top ${settings.nTracks} tracks\n` +
        "// Higher in the list = more weight. Anything after // is ignored.\n\n" +
        top.map((a, i) => `spotify:album:${a.id} // ${i + 1}. ${a.title} — ${a.artist}`).join("\n");
    makePalette();
}

function updateAuthUI() {
    const loggedIn = getToken() !== null;
    document.getElementById("palette-login-btn").classList.toggle("hidden", loggedIn);
    document.getElementById("palette-top-btn").classList.toggle("hidden", !loggedIn);
    document.getElementById("palette-auth-note").classList.toggle("hidden", !loggedIn);
    updateConfigureUI();
}

// CONFIGURE PANEL

function updateConfigureUI() {
    document.querySelectorAll("#palette-configure input[data-setting]").forEach(input => {
        input.value = settings[input.dataset.setting];
        input.previousElementSibling.querySelector("span").textContent = input.value;
    });
    document.querySelectorAll("#palette-time-range button").forEach(b =>
        b.classList.toggle("selected", b.dataset.range === settings.timeRange));
    document.getElementById("palette-list-order").checked = settings.listOrder;
    // the Spotify settings (and their summary) only matter when logged in
    const loggedIn = getToken() !== null;
    document.getElementById("palette-spotify-settings").classList.toggle("hidden", !loggedIn);
    const changed = settings.timeRange !== lastPulled.timeRange || settings.nTracks !== lastPulled.nTracks;
    document.getElementById("palette-apply-note").classList.toggle("hidden", !changed);
    const isDefault = Object.keys(defaultSettings).every(k => settings[k] === defaultSettings[k]);
    document.getElementById("palette-reset").classList.toggle("hidden", isDefault);
    document.getElementById("palette-configure-summary").textContent =
        `${settings.maxRows} rows · ${settings.perRow} per row` +
        (loggedIn ? ` · listening data from ${timeRangeLabels[settings.timeRange]}` : "");
}

function setupConfigure() {
    // sliders: update the label while dragging, apply on release
    document.querySelectorAll("#palette-configure input[data-setting]").forEach(input => {
        input.addEventListener("input", () => input.previousElementSibling.querySelector("span").textContent = input.value);
        input.addEventListener("change", () => {
            const key = input.dataset.setting;
            settings[key] = Number(input.value);
            updateConfigureUI();
            if (key === "perRow") renderGrid();                    // layout only
            else if (key !== "nTracks") regroup();                 // nTracks applies on next "Get My Top Albums"
        });
    });
    document.querySelectorAll("#palette-time-range button").forEach(b => b.addEventListener("click", () => {
        settings.timeRange = b.dataset.range;
        updateConfigureUI();
    }));
    document.getElementById("palette-list-order").addEventListener("change", (e) => {
        settings.listOrder = e.target.checked;
        updateConfigureUI();
        regroup();
    });
    document.getElementById("palette-reset").addEventListener("click", () => {
        settings = { ...defaultSettings };
        updateConfigureUI();
        regroup();
    });
    updateConfigureUI();
}

// SETUP

document.getElementById("palette-uris").value = defaultAlbums;
setupHoverCard();
setupConfigure();
document.getElementById("palette-make-btn").addEventListener("click", makePalette);
document.getElementById("palette-login-btn").addEventListener("click", login);
document.getElementById("palette-top-btn").addEventListener("click", fillTopAlbums);
document.getElementById("palette-logout").addEventListener("click", (e) => {
    e.preventDefault();
    logout();
    updateAuthUI();
});
document.getElementById("palette-everything-else").addEventListener("click", () => {
    showEverythingElse = !showEverythingElse;
    renderGrid();
});
document.getElementById("palette-allowlist-email").href = `mailto:${allowlistEmail}?` + new URLSearchParams({
    subject: "Musical color palette: Spotify access request",
    body: "Hi Ben! Could you add me to the allowlist for the color palette app? My Spotify account email is: ",
}).toString().replace(/\+/g, "%20");

// re-fit covers per row when the window size changes
let resizeTimer = null;
window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(renderGrid, 150);
});

handleCallback().then(() => {
    updateAuthUI();
    makePalette();
});
