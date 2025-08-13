// ---------- Config ----------
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "authorization,content-type",
  "Access-Control-Max-Age": "86400"
};

const TWEET_TIMEOUT_MS = 15000;          // per request timeout to Twitter
const MAX_RETRIES = 2;                    // extra attempts after the first (total <= 3)
const RETRY_BASE_MS = 600;                // backoff base
const SESSION_TTL = 60 * 60 * 24 * 30;    // 30 days

// ---------- Utils ----------
function withCORS(res) {
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS)) h.set(k, v);
  return new Response(res.body, { status: res.status, headers: h });
}

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...CORS, ...extraHeaders }
  });
}

function rand(n = 32) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return btoa(String.fromCharCode(...a)).replace(/[^A-Za-z0-9]/g, "");
}

async function sha256b64url(verifier) {
  const enc = new TextEncoder().encode(verifier);
  const hash = await crypto.subtle.digest("SHA-256", enc);
  const b = btoa(String.fromCharCode(...new Uint8Array(hash)));
  return b.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function timeoutFetch(url, opts, ms) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort("timeout"), ms);
  try {
    return await fetch(url, { ...opts, signal: ac.signal });
  } finally {
    clearTimeout(t);
  }
}

// ---------- KV helpers ----------
async function putJSON(kv, key, value, ttlSec) {
  await kv.put(key, JSON.stringify(value), { expirationTtl: ttlSec });
}
async function getJSON(kv, key) {
  const v = await kv.get(key, { type: "json" });
  return v || null;
}

// ---------- OAuth Flow ----------
async function startOAuth(url, env) {
  const redirectUri = url.searchParams.get("redirect_uri");
  if (!redirectUri) return json({ error: "missing redirect_uri" }, 400);

  const state = rand(24);
  const verifier = rand(48);
  const challenge = await sha256b64url(verifier);

  await putJSON(env.SESSIONS, `state:${state}`, { verifier, redirectUri }, 600);

  const auth = new URL("https://twitter.com/i/oauth2/authorize");
  auth.searchParams.set("response_type", "code");
  auth.searchParams.set("client_id", env.TW_CLIENT_ID);
  auth.searchParams.set("redirect_uri", url.origin + "/oauth/callback");
  auth.searchParams.set("scope", env.TW_SCOPES);
  auth.searchParams.set("state", state);
  auth.searchParams.set("code_challenge", challenge);
  auth.searchParams.set("code_challenge_method", "S256");

  return Response.redirect(auth.toString(), 302);
}

async function oauthCallback(url, env) {
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) return json({ error: "missing code/state" }, 400);

  const data = await getJSON(env.SESSIONS, `state:${state}`);
  if (!data) return json({ error: "state expired" }, 400);
  await env.SESSIONS.delete(`state:${state}`);

  const params = new URLSearchParams();
  params.set("code", code);
  params.set("grant_type", "authorization_code");
  params.set("client_id", env.TW_CLIENT_ID);
  params.set("redirect_uri", url.origin + "/oauth/callback");
  params.set("code_verifier", data.verifier);

  const tok = await fetch("https://api.twitter.com/2/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params
  });

  if (!tok.ok) {
    const body = await tok.text();
    console.error("token_error", tok.status, body);
    return json({ error: "token_error", status: tok.status, body }, 500);
  }

  const tokens = await tok.json();
  const sessId = rand(32);
  const stored = { ...tokens, createdAt: Date.now() };
  await putJSON(env.SESSIONS, `sess:${sessId}`, stored, SESSION_TTL);

  const ext = new URL(data.redirectUri);
  // pass back the session id (NOT access token) to the extension via fragment
  ext.hash = `token=${sessId}`;
  return Response.redirect(ext.toString(), 302);
}

// ---------- Twitter helpers ----------
async function twitterRequest(path, opts, { timeoutMs } = {}) {
  const url = `https://api.twitter.com${path}`;
  return await timeoutFetch(url, opts, timeoutMs || TWEET_TIMEOUT_MS);
}

async function postTweetWithRetry(tokens, body) {
  let attempt = 0;
  let lastError = null;

  while (attempt <= MAX_RETRIES) {
    attempt++;
    try {
      const r = await twitterRequest("/2/tweets", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tokens.access_token}`
        },
        body: JSON.stringify(body)
      });

      if (r.ok) return { ok: true, json: await r.json(), status: r.status };

      // Capture rate-limit info
      const errText = await r.text().catch(() => "");
      const rate = {
        limit: r.headers.get("x-rate-limit-limit"),
        remaining: r.headers.get("x-rate-limit-remaining"),
        reset: r.headers.get("x-rate-limit-reset")
      };

      // 401 — token expired/invalid; let caller decide to refresh
      if (r.status === 401) {
        return { ok: false, status: 401, body: errText, rate };
      }

      // 429/5xx — retry with backoff
      if (r.status === 429 || r.status >= 500) {
        lastError = { status: r.status, body: errText, rate };
        if (attempt <= MAX_RETRIES) {
          const wait = RETRY_BASE_MS * Math.pow(2, attempt - 1);
          await sleep(wait);
          continue;
        }
        return { ok: false, ...lastError };
      }

      // other errors — no retry
      return { ok: false, status: r.status, body: errText, rate };
    } catch (e) {
      lastError = { status: 0, body: String(e) };
      if (attempt <= MAX_RETRIES) {
        const wait = RETRY_BASE_MS * Math.pow(2, attempt - 1);
        await sleep(wait);
        continue;
      }
      return { ok: false, ...lastError };
    }
  }

  return { ok: false, status: 0, body: "unknown_error" };
}

async function refreshIfNeeded(env, sessKey, tokens) {
  // If we have a refresh_token, try to refresh. Twitter OAuth2 PKCE allows refresh without client_secret for public clients.
  if (!tokens?.refresh_token) return null;

  const params = new URLSearchParams();
  params.set("grant_type", "refresh_token");
  params.set("refresh_token", tokens.refresh_token);
  params.set("client_id", env.TW_CLIENT_ID);

  const resp = await fetch("https://api.twitter.com/2/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params
  });

  if (!resp.ok) {
    const t = await resp.text();
    console.error("refresh_error", resp.status, t);
    return null;
  }

  const fresh = await resp.json();
  const updated = { ...tokens, ...fresh, refreshedAt: Date.now() };
  await putJSON(env.SESSIONS, sessKey, updated, SESSION_TTL);
  return updated;
}

// ---------- Business endpoints ----------
async function tweetThread(req, env) {
  const auth = req.headers.get("authorization") || "";
  const m = /Bearer\s+(.+)/i.exec(auth);
  if (!m) return json({ error: "unauthorized" }, 401);

  const sessKey = `sess:${m[1]}`;
  let tokens = await getJSON(env.SESSIONS, sessKey);
  if (!tokens?.access_token) return json({ error: "invalid session" }, 401);

  const { tweets } = await req.json().catch(() => ({}));
  if (!Array.isArray(tweets) || tweets.length === 0) return json({ error: "no tweets" }, 400);

  // 1) post first tweet
  let r = await postTweetWithRetry(tokens, { text: tweets[0] });

  // 1a) handle 401 by refreshing once
  if (!r.ok && r.status === 401) {
    const fresh = await refreshIfNeeded(env, sessKey, tokens);
    if (!fresh) return json({ error: "auth_failed", detail: r.body, status: r.status }, 401);
    tokens = fresh;
    r = await postTweetWithRetry(tokens, { text: tweets[0] });
  }

  if (!r.ok) {
    return json({ error: "upstream_fail_first", status: r.status || 0, body: r.body || "", rate: r.rate || null }, r.status || 502);
  }

  let first = r.json;
  let lastId = first?.data?.id;

  // 2) chain replies
  for (let i = 1; i < tweets.length; i++) {
    let rr = await postTweetWithRetry(tokens, { text: tweets[i], reply: { in_reply_to_tweet_id: lastId } });

    if (!rr.ok && rr.status === 401) {
      const fresh = await refreshIfNeeded(env, sessKey, tokens);
      if (!fresh) return json({ error: "auth_failed_reply", index: i, status: rr.status, body: rr.body }, 401);
      tokens = fresh;
      rr = await postTweetWithRetry(tokens, { text: tweets[i], reply: { in_reply_to_tweet_id: lastId } });
    }

    if (!rr.ok) {
      return json({ error: "upstream_fail_reply", index: i, status: rr.status || 0, body: rr.body || "", rate: rr.rate || null }, rr.status || 502);
    }

    lastId = rr.json?.data?.id || lastId;
  }

  return json({ ok: true, firstTweetId: first?.data?.id });
}

// ---------- Main fetch ----------
export default {
  async fetch(req, env) {
    const url = new URL(req.url);

    // CORS preflight
    if (req.method === "OPTIONS") return withCORS(new Response("ok"));

    try {
      if (url.pathname === "/health") return withCORS(json({ ok: true }));
      if (url.pathname === "/oauth/start") return withCORS(await startOAuth(url, env));
      if (url.pathname === "/oauth/callback") return withCORS(await oauthCallback(url, env));
      if (url.pathname === "/tweet-thread" && req.method === "POST") return withCORS(await tweetThread(req, env));

      return withCORS(json({ ok: true, path: url.pathname }));
    } catch (e) {
      console.error("worker_error", e);
      return withCORS(json({ error: "worker_error", message: String(e?.message || e) }, 500));
    }
  }
};
