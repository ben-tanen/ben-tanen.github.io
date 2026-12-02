// Spotify PKCE auth (adapted from album-progress). Client ID is public; no secret needed.
// localStorage keys are prefixed so they don't collide with album-progress (same origin, different app)

const clientId = "86acb57305984e0cb09854a933d1d254";
const redirectUri = window.location.origin + window.location.pathname;
const scopes = ["user-top-read"];
const storagePrefix = "palette_";

function generateRandomString(length) {
    const possible = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    return Array.from({ length }, () => possible.charAt(Math.floor(Math.random() * possible.length))).join("");
}

function base64urlencode(a) {
    let str = "";
    const bytes = new Uint8Array(a);
    for (let i = 0; i < bytes.byteLength; i++) str += String.fromCharCode(bytes[i]);
    return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function generateCodeChallenge(codeVerifier) {
    const hashed = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(codeVerifier));
    return base64urlencode(hashed);
}

async function login() {
    const codeVerifier = generateRandomString(128);
    localStorage.setItem(storagePrefix + "code_verifier", codeVerifier);

    const args = new URLSearchParams({
        response_type: "code",
        client_id: clientId,
        scope: scopes.join(" "),
        redirect_uri: redirectUri,
        state: generateRandomString(16),
        code_challenge_method: "S256",
        code_challenge: await generateCodeChallenge(codeVerifier),
    });

    window.location = "https://accounts.spotify.com/authorize?" + args.toString();
}

async function handleCallback() {
    const code = new URLSearchParams(window.location.search).get("code");
    if (!code) return;

    const body = new URLSearchParams({
        client_id: clientId,
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        code_verifier: localStorage.getItem(storagePrefix + "code_verifier"),
    });

    const response = await fetch("https://accounts.spotify.com/api/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
    });

    const data = await response.json();
    if (data.access_token) {
        localStorage.setItem(storagePrefix + "access_token", data.access_token);
        localStorage.setItem(storagePrefix + "expires_at", String(Date.now() + data.expires_in * 1000));
    } else {
        console.error("Token exchange failed:", data);
    }
    window.history.replaceState({}, document.title, redirectUri);
}

// no refresh flow: once the token expires, the login button just shows again
function getToken() {
    const token = localStorage.getItem(storagePrefix + "access_token"),
          expiresAt = Number(localStorage.getItem(storagePrefix + "expires_at"));
    return (token && Date.now() < expiresAt - 60000) ? token : null;
}

function logout() {
    ["access_token", "expires_at", "code_verifier"].forEach(k => localStorage.removeItem(storagePrefix + k));
}
