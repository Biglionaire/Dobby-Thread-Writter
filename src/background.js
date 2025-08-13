importScripts("utils.js");

class DobbyAPI {
  constructor({ apiKey, model, endpoint }) {
    this.apiKey = apiKey || '';
    this.model = model || 'accounts/sentientfoundation-serverless/models/dobby-mini-unhinged-plus-llama-3-1-8b';
    this.endpoint = endpoint || 'https://api.fireworks.ai/inference/v1/chat/completions';
  }
  async chat(messages, { temperature = 0.4, max_tokens = 1400 } = {}) {
    if (!this.apiKey) throw new Error('Missing Fireworks API key in Options.');
    const res = await fetch(this.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`
      },
      body: JSON.stringify({ model: this.model, messages, temperature, max_tokens })
    });
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`Fireworks error: ${res.status} ${t}`);
    }
    const json = await res.json();
    return json.choices?.[0]?.message?.content?.trim() || '';
  }
}

async function getSettings() {
  const { apiKey, model, lang, maxTweets, defaultInstruction } = await chrome.storage.local.get({
    apiKey: '',
    model: 'accounts/sentientfoundation-serverless/models/dobby-mini-unhinged-plus-llama-3-1-8b',
    lang: 'id',
    maxTweets: 12,
    defaultInstruction: ''
  });
  return { apiKey, model, lang, maxTweets, defaultInstruction };
}

function buildThreadMessages({ text, tone, lang, maxTweets, instruction }) {
  const system = {
    role: 'system',
    content: 'You are Dobby, an expert social media editor who turns long articles into concise, engaging Twitter/X threads. Output must be a numbered thread with each tweet under 280 characters. Prefer short, concrete sentences. Avoid fluff, clickbait, and unnecessary hashtags.'
  };
  const user = {
    role: 'user',
    content: `SOURCE ARTICLE (raw):\n\n${text}\n\nTASK: Summarize into a numbered X thread. Language=${lang}. Tone=${tone}. Max tweets=${maxTweets}.\nCUSTOM INSTRUCTION: ${instruction || '(none)'}\nRULES: Each tweet < 280 chars including numbering. Lead with the strongest insight. Use facts, metrics, and concrete claims where possible. End with a one-line takeaway or CTA.`
  };
  return [system, user];
}

function normalizeToTweets(raw, maxTweets) {
  let lines = raw.split(/\n+/).map(s => s.trim()).filter(Boolean);
  lines = lines.map(l => l.replace(/^\(?\d+\/?\d*\)?[\.|\)]?\s*/, '').trim());
  if (lines.length > maxTweets) lines = lines.slice(0, maxTweets);
  return splitIntoTweets(lines, 275);
}

// Context menu quick action
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: 'dobbyThread', title: 'Create thread with Dobby', contexts: ['page', 'selection'] });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== 'dobbyThread') return;
  const { defaultInstruction, lang, apiKey, model, maxTweets } = await chrome.storage.local.get({ defaultInstruction: '', lang: 'id', apiKey: '', model: undefined, maxTweets: 12 });

  // Prefer selection, else ask content script to extract
  let source = info.selectionText || '';
  if (!source && tab?.id) {
    try { const res = await chrome.tabs.sendMessage(tab.id, { type: 'DOBBY_EXTRACT' }); source = (res && res.text) ? res.text : ''; } catch {}
  }
  if (!source) return;

  try {
    const dobby = new DobbyAPI({ apiKey, model });
    const messages = buildThreadMessages({ text: source, tone: 'neutral', lang, maxTweets, instruction: defaultInstruction });
    const raw = await dobby.chat(messages, { temperature: 0.4, max_tokens: 1400 });
    const tweets = normalizeToTweets(raw, maxTweets).join('\n\n');
    // Show result in console (or send to content script to display/copy)
    console.log('Dobby thread:', tweets);
    if (tab?.id) chrome.tabs.sendMessage(tab.id, { type: 'DOBBY_SHOW_RESULT', data: tweets });
  } catch (e) {
    console.error('Dobby failed:', e.message);
  }
});

// Message router: summarize + chat
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    try {
      if (msg?.type === 'DOBBY_SUMMARIZE') {
        const { text, instruction, tone, lang } = msg.payload;
        const { apiKey, model, maxTweets } = await chrome.storage.local.get({ apiKey: '', model: undefined, maxTweets: 12 });
        const dobby = new DobbyAPI({ apiKey, model });
        const messages = buildThreadMessages({ text, tone, lang, maxTweets, instruction });
        const raw = await dobby.chat(messages, { temperature: 0.4, max_tokens: 1400 });
        const tweets = normalizeToTweets(raw, maxTweets);
        sendResponse({ ok: true, data: tweets.join('\n\n') });
        return;
      }

      if (msg?.type === 'DOBBY_CHAT') {
        const { history = [] } = msg.payload || {};
        const { apiKey, model } = await chrome.storage.local.get({ apiKey: '', model: undefined });
        const dobby = new DobbyAPI({ apiKey, model });
        const system = { role: 'system', content: 'You are Dobby, a friendly, concise chat assistant. Use bullets when helpful. If a SOURCE is provided, rely on it strictly.' };
        const messages = [system, ...history.slice(-12)];
        const reply = await dobby.chat(messages, { temperature: 0.5, max_tokens: 900 });
        sendResponse({ ok: true, data: reply });
        return;
      }
    } catch (e) {
      sendResponse({ ok: false, error: e.message });
    }
  })();
  return true; // async
});
