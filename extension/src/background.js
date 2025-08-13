// extension/src/background.js
import { FIREWORKS_DEFAULT_KEY, TW_BACKEND_URL } from "./config.js";

const DEFAULT_FIREWORKS_KEY = FIREWORKS_DEFAULT_KEY || "";
const TW_REDIRECT_URI = `https://${chrome.runtime.id}.chromiumapp.org/callback`;

// ---------- Fireworks (Dobby) ----------
class DobbyAPI {
  constructor({ apiKey, model, endpoint }) {
    this.apiKey = apiKey || "";
    this.model =
      model ||
      "accounts/sentientfoundation-serverless/models/dobby-mini-unhinged-plus-llama-3-1-8b";
    this.endpoint =
      endpoint ||
      "https://api.fireworks.ai/inference/v1/chat/completions";
  }
  async chat(messages, { temperature = 0.4, max_tokens = 1400 } = {}) {
    if (!this.apiKey) throw new Error("Missing Fireworks API key (default/custom).");
    const res = await fetch(this.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        messages,
        temperature,
        max_tokens,
      }),
    });
    if (!res.ok) throw new Error(`Fireworks error: ${res.status} ${await res.text()}`);
    const json = await res.json();
    return json.choices?.[0]?.message?.content?.trim() || "";
  }
}

// ---------- Settings ----------
async function getSettings() {
  const st = await chrome.storage.local.get({
    useCustomKey: false,
    customApiKey: "",
    model:
      "accounts/sentientfoundation-serverless/models/dobby-mini-unhinged-plus-llama-3-1-8b",
    lang: "en", // default EN
    maxTweets: 12,
    defaultInstruction: "",
  });
  const apiKey =
    st.useCustomKey && st.customApiKey ? st.customApiKey : DEFAULT_FIREWORKS_KEY;
  return { ...st, apiKey };
}

// ---------- Prompt builder ----------
function buildThreadMessages({ text, tone, lang, maxTweets, instruction }) {
  const system = {
    role: "system",
    content:
      "You are Dobby, an expert social editor for X/Twitter.\n" +
      "- NO numbering (no 1/2 etc). No hashtags/emojis unless in source.\n" +
      "- Each tweet should be dense (aim 220–280 chars, never >280).\n" +
      "- Format per tweet:\n" +
      "  Title (plain text, no **bold**)\n\n" +
      "  Body (one short paragraph).",
  };
  const user = {
    role: "user",
    content:
      `LANGUAGE: ${lang}\nTONE: ${tone}\nTARGET TWEETS: ${maxTweets || "auto (3/5/7)"}\n` +
      (instruction ? `CUSTOM: ${instruction}\n` : "") +
      "SOURCE:\n" + text + "\n\n" +
      "OUTPUT: A thread where each tweet is `Title` + blank line + `Body`. Do not number tweets. Keep titles plain (no ** **).",
  };
  return [system, user];
}

// ---------- Normalize to tweets ----------
function normalizeToTweets(raw, targetCount) {
  if (!raw) return [];
  let blocks = raw
    .split(/\n{2,}|\r?\n\r?\n/g) // pisah per paragraf/blank line
    .map(s => s.trim())
    .filter(Boolean)
    .map(l => l
      // buang numbering/bullet + **bold**
      .replace(/^\(?\d+\/\d+\)?[.)-]?\s*/i, "")
      .replace(/^\(?\d+\)?[.)-]?\s*/i, "")
      .replace(/^[-•]\s*/, "")
      .replace(/\*{2,}(.*?)\*{2,}/g, "$1")
      .trim()
    );

  // Jaga agar target jumlah kira-kira sesuai
  if (targetCount && blocks.length > targetCount) blocks = blocks.slice(0, targetCount);

  const tweets = [];
  for (let i = 0; i < blocks.length; i++) {
    let item = blocks[i];

    // Pastikan "Title\n\nBody"
    if (!/\n{2,}/.test(item)) {
      // heuristik: ambil sebelum titik/colon/dash sebagai Title
      const m = item.match(/^(.{12,80}?)[.:–-]\s+(.*)$/s);
      if (m) item = `${m[1]}\n\n${m[2]}`;
    }

    // Clamp 280 chars—jangan potong title
    if (item.length > 280) {
      const [title, body = ""] = item.split(/\n{2,}/);
      const room = Math.max(0, 280 - (title?.length || 0) - 2);
      const shortBody = body.slice(0, room);
      item = title ? `${title}\n\n${shortBody}`.slice(0, 280) : item.slice(0, 280);
    }

    // Jika terlalu pendek, gabung dengan blok berikutnya (sekali)
    if (item.length < 80 && i + 1 < blocks.length) {
      item = `${item}\n\n${blocks[i + 1]}`.slice(0, 280);
      i += 1;
    }

    tweets.push(item);
  }

  return tweets;
}

function autoTargetCountFromText(text) {
  const len = (text || "").length;
  if (len < 1200) return 3;
  if (len < 2400) return 5;
  return 7;
}

// ---------- Context menu ----------
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "dobbyThread",
    title: "Create thread with Dobby",
    contexts: ["page", "selection"],
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== "dobbyThread") return;
  if (!tab?.id) [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  const { defaultInstruction, lang } = await chrome.storage.local.get({
    defaultInstruction: "",
    lang: "en",
  });
  const { apiKey, model } = await getSettings();

  let source = info.selectionText || "";
  if (!source && tab?.id) {
    try {
      const res = await chrome.tabs.sendMessage(tab.id, { type: "DOBBY_EXTRACT" });
      source = res?.text || "";
    } catch {}
  }
  if (!source) return;

  const target = autoTargetCountFromText(source);
  const dobby = new DobbyAPI({ apiKey, model });
  const raw = await dobby.chat(
    buildThreadMessages({
      text: source,
      tone: "neutral",
      lang,
      maxTweets: target,
      instruction: defaultInstruction,
    })
  );
  const tweets = normalizeToTweets(raw, target).join("\n\n");
  if (tab?.id) chrome.tabs.sendMessage(tab.id, { type: "DOBBY_SHOW_RESULT", data: tweets });
});

// ---------- Message bridge ----------
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    try {
      if (msg?.type === "DOBBY_SUMMARIZE") {
        const { text, instruction, tone, lang, mode, customCount } = msg.payload;
        const { apiKey, model } = await getSettings();
        const target =
          mode === "custom"
            ? Math.max(1, Math.min(25, Number(customCount || 7)))
            : autoTargetCountFromText(text);
        const dobby = new DobbyAPI({ apiKey, model });
        const raw = await dobby.chat(
          buildThreadMessages({ text, tone, lang, maxTweets: target, instruction })
        );
        const tweets = normalizeToTweets(raw, target);
        sendResponse({
          ok: true,
          data: tweets.join("\n\n"),
          list: tweets,
          count: tweets.length,
        });
        return;
      }

      if (msg?.type === "DOBBY_CHAT") {
        const { history = [] } = msg.payload || {};
        const { apiKey, model } = await getSettings();
        const dobby = new DobbyAPI({ apiKey, model });
        const system = {
          role: "system",
          content:
            "You are Dobby, concise and helpful. If SOURCE is provided, ground strictly to it.",
        };
        const messages = [system, ...history.slice(-12)];
        const reply = await dobby.chat(messages, { temperature: 0.5, max_tokens: 900 });
        sendResponse({ ok: true, data: reply });
        return;
      }

      if (msg?.type === "TW_CONNECT") {
        if (!TW_BACKEND_URL) throw new Error("TW_BACKEND_URL not set");
        const authUrl = `${TW_BACKEND_URL}/oauth/start?redirect_uri=${encodeURIComponent(
          TW_REDIRECT_URI
        )}`;
        const redirect = await chrome.identity.launchWebAuthFlow({
          url: authUrl,
          interactive: true,
        });
        const m = /[?#]token=([^&]+)/.exec(redirect || "");
        if (!m) throw new Error("No token returned");
        await chrome.storage.local.set({ twAccessToken: decodeURIComponent(m[1]) });
        sendResponse({ ok: true });
        return;
      }

      if (msg?.type === "TW_DISCONNECT") {
        await chrome.storage.local.remove(["twAccessToken"]);
        sendResponse({ ok: true });
        return;
      }

      if (msg?.type === "TWEET_THREAD") {
        const { tweets } = msg.payload || {};
        if (!tweets?.length) throw new Error("No tweets");
        if (!TW_BACKEND_URL) throw new Error("TW_BACKEND_URL not set");

        const { twAccessToken } = await chrome.storage.local.get({ twAccessToken: "" });
        if (!twAccessToken) throw new Error("Twitter not connected");

        let r, bodyText = "";
        try {
          r = await fetch(`${TW_BACKEND_URL}/tweet-thread`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Authorization": `Bearer ${twAccessToken}`,
            },
            body: JSON.stringify({ tweets }),
          });
          bodyText = await r.text();
        } catch (e) {
          throw new Error(`Tweet request failed: ${e.message}`);
        }

        if (!r.ok) {
          // tampilkan hint khusus untuk 401/429 agar gampang debug
          if (r.status === 401) {
            throw new Error(`Tweet failed 401 — Invalid/expired session. Re-connect Twitter in Options.\n${bodyText.slice(0, 300)}`);
          }
          if (r.status === 429) {
            throw new Error(`Tweet failed 429 — Rate limited by Twitter. Wait a bit and try again.\n${bodyText.slice(0, 300)}`);
          }
          throw new Error(`Tweet failed ${r.status}: ${bodyText.slice(0, 300)}`);
        }

        let data = {};
        try { data = JSON.parse(bodyText) } catch {}
        sendResponse({ ok: true, data });
        return;
      }
    } catch (e) {
      sendResponse({ ok: false, error: e.message });
    }
  })();

  return true; // keep channel open for async sendResponse
});
