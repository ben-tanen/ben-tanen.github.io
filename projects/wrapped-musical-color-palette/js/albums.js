// Getting albums: parse the text box, look up covers via oEmbed, and (if logged in) pull top tracks

// PARSING THE TEXT BOX

// one entry per non-empty line; anything after // is a comment
// (// only counts at the start of a line or after a space, so https:// links stay intact)
function parseLines(text) {
    return text.split("\n")
        .map(line => {
            const cut = line.search(/(^|\s)\/\//);
            return (cut === -1 ? line : line.slice(0, cut)).trim();
        })
        .filter(input => input.length > 0)
        .map(input => {
            const match = input.match(/(album|track|playlist|artist)[:/]([A-Za-z0-9]{22})/);
            if (match && match[1] === "album") return { input, id: match[2] };
            if (match) return { input, error: `That's a ${match[1]} link, not an album` };
            if (/^[A-Za-z0-9]{22}$/.test(input)) return { input, id: input };
            return { input, error: "Not a Spotify album URI or link" };
        });
}

// COVERS (public oEmbed endpoint: no login, CORS-enabled)

function loadImage(url) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "anonymous";  // needed to read pixels from the canvas
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("Couldn't load cover image"));
        img.src = url;
    });
}

function getPixels(img, maxSide = 256) {
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height)),
          canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
}

async function lookupAlbum(entry) {
    if (entry.error) return entry;
    try {
        // oEmbed rate-limits quickly, so remember each album's title + cover URL
        const key = `palette_album_${entry.id}`;
        let meta = JSON.parse(localStorage.getItem(key));
        if (!meta) {
            const res = await fetch(`https://open.spotify.com/oembed?url=spotify:album:${entry.id}`);
            if (!res.ok) return { ...entry, error: "Album not found" };
            const { title, thumbnail_url } = await res.json();
            meta = { title, imageUrl: thumbnail_url };
            localStorage.setItem(key, JSON.stringify(meta));
        }
        const img = await loadImage(meta.imageUrl);
        return { ...entry, ...meta, hist: imageHistogram(getPixels(img)) };
    } catch (e) {
        return { ...entry, error: e.message };
    }
}

// TOP TRACKS -> RANK-WEIGHTED ALBUMS (needs login)

// returns { albums } or { notAllowlisted: true }
async function getTopAlbums(token, timeRange = "long_term", nTracks = 150) {
    const tracks = [];
    while (tracks.length < nTracks) {
        const limit = Math.min(50, nTracks - tracks.length),
              res = await fetch(`https://api.spotify.com/v1/me/top/tracks?time_range=${timeRange}&limit=${limit}&offset=${tracks.length}`, {
                  headers: { Authorization: `Bearer ${token}` },
              });
        // dev-mode apps return 403 for users who aren't on the app's allowlist
        if (res.status === 403) return { notAllowlisted: true };
        const data = await res.json();
        if (!data.items || data.items.length === 0) break;
        tracks.push(...data.items);
    }

    // group tracks by album; score = sum of 1 / (rank + 5), so albums with several high tracks lead
    const albums = {};
    tracks.forEach((t, i) => {
        const a = t.album;
        albums[a.id] = albums[a.id] || { id: a.id, title: a.name, artist: a.artists.map(x => x.name).join(", "), score: 0 };
        albums[a.id].score += 1 / (i + 1 + 5);
    });
    return { albums: Object.values(albums).sort((a, b) => b.score - a.score) };
}
