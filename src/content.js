// Content script: extractor + floating chat popup
(function () {
  // Ensure single inject
  if (window.__DOBBY_WIDGET__) return; window.__DOBBY_WIDGET__ = true;

  function extractArticleLike() {
    const art = document.querySelector('article');
    if (art) return art.innerText;
    const kill = ['nav','footer','aside','form','button','input','iframe','script','style'];
    kill.forEach(sel => document.querySelectorAll(sel).forEach(n => n.remove()));
    return document.body.innerText || '';
  }

  // Expose extractor for popup/background
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'DOBBY_EXTRACT') {
      try { sendResponse({ text: extractArticleLike().replace(/\n{2,}/g, '\n').trim() }); } catch { sendResponse({ text: '' }); }
    }
    if (msg?.type === 'DOBBY_SHOW_RESULT') {
      showToast(msg.data || '');
    }
    return true;
  });

  // --- Floating chat widget (Shadow DOM)
  const host = document.createElement('div');
  host.id = 'dobby-widget-host';
  host.style.position = 'fixed'; host.style.zIndex = '2147483647'; host.style.right = '20px'; host.style.bottom = '20px';
  document.documentElement.appendChild(host);
  const root = host.attachShadow({ mode: 'open' });

  root.innerHTML = `
    <style>
      :host { all: initial; }
      * { box-sizing: border-box; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; }
      .fab { width:56px; height:56px; border-radius:999px; border:0; display:flex; align-items:center; justify-content:center; cursor:pointer; color:#fff; background: radial-gradient(120% 120% at 0 0, #ffb76b, #ff7b54); box-shadow: 0 10px 24px rgba(255,123,84,.35), 0 2px 6px rgba(0,0,0,.25); }
      .fab:hover { filter: brightness(1.05); }
      .fab svg { width:26px; height:26px; }
      .popup { position: fixed; right: 20px; bottom: 88px; width: 360px; max-height: 70vh; display:none; background:#fff; color:#0d1117; border-radius:14px; overflow:hidden; border:1px solid rgba(0,0,0,.08); box-shadow: 0 22px 60px rgba(0,0,0,.25); }
      .popup.open { display:block; }
      .hdr { background: linear-gradient(135deg, #ffb76b, #ff7b54); color:#fff; padding:10px 12px; display:flex; align-items:center; gap:8px; }
      .hdr .title { font-weight:700; flex:1; }
      .hdr .close { appearance:none; border:0; background:rgba(255,255,255,.25); color:#fff; width:28px; height:28px; border-radius:999px; cursor:pointer; }
      .body { padding:12px; background:#fff; max-height: calc(70vh - 140px); overflow:auto; }
      .row { margin:10px 0; display:flex; gap:8px; }
      .msg { padding:10px 12px; border-radius: 12px; max-width: 85%; line-height:1.35; box-shadow: inset 0 1px 0 rgba(0,0,0,.04); }
      .me { margin-left:auto; background:#fffaf0; border:1px solid #ffe1b3; }
      .bot { background:#fff3d6; border:1px solid #ffd59b; }
      .bar { display:flex; gap:8px; padding:10px; border-top:1px solid rgba(0,0,0,.06); background:#fafbfc; }
      .bar input { flex:1; padding:10px 12px; border-radius:10px; border:1px solid #e5e7eb; }
      .bar button { padding:10px 14px; border-radius:10px; border:0; background:#111827; color:#fff; cursor:pointer; }
      .quick { display:flex; gap:8px; padding:8px 10px; border-top:1px solid rgba(0,0,0,.06); background:#fff; }
      .pill { padding:6px 10px; border-radius:999px; border:1px solid #e5e7eb; background:#fff; cursor:pointer; font-size:12px; }
      .pill:hover { background:#f3f4f6; }
      .toast { position: fixed; right: 24px; bottom: 88px; background:#111827; color:#fff; padding:10px 12px; border-radius:10px; max-width: 380px; box-shadow:0 14px 36px rgba(0,0,0,.35); display:none; white-space:pre-wrap; }
      .toast.show { display:block; }
    </style>
    <button class="fab" id="dobby-fab" title="Chat with Dobby">
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a7 7 0 0 1 7 7v1h1a2 2 0 0 1 0 4h-1v1a7 7 0 1 1-14 0v-1H4a2 2 0 0 1 0-4h1V9a7 7 0 0 1 7-7zm-3 9a1 1 0 1 0 0 2h6a1 1 0 1 0 0-2H9z"/></svg>
    </button>
    <div class="popup" id="dobby-popup">
      <div class="hdr"><div style="width:24px;height:24px;border-radius:6px;background:rgba(255,255,255,.85);display:flex;align-items:center;justify-content:center;color:#ff7b54;font-weight:700">D</div><div class="title">Chat with Dobby</div><button class="close" id="dobby-close">✕</button></div>
      <div class="body" id="dobby-body"></div>
      <div class="quick">
        <button class="pill" id="q-sum">Summarize page</button>
        <button class="pill" id="q-token">Tokenomics only</button>
        <button class="pill" id="q-bullets">Key bullets</button>
      </div>
      <div class="bar"><input id="dobby-input" placeholder="Type your message…" /><button id="dobby-send">Send</button></div>
    </div>
    <div class="toast" id="dobby-toast"></div>
  `;

  const $ = (sel) => root.getElementById(sel);
  const popup = $('dobby-popup');
  const body = $('dobby-body');
  const input = $('dobby-input');
  const toast = $('dobby-toast');

  function addMsg(role, text) {
    const row = document.createElement('div'); row.className = 'row';
    const b = document.createElement('div'); b.className = 'msg ' + (role === 'user' ? 'me' : 'bot'); b.textContent = text;
    row.appendChild(b); body.appendChild(row); body.scrollTop = body.scrollHeight;
  }

  function showToast(text) {
    if (!text) return;
    toast.textContent = text; toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 5000);
  }

  const history = [];
  async function chatWithDobby(text) {
    history.push({ role: 'user', content: text }); addMsg('user', text);
    try {
      const res = await chrome.runtime.sendMessage({ type: 'DOBBY_CHAT', payload: { history } });
      const reply = (res && res.ok) ? res.data : (res && res.error) || 'Failed to reach Dobby.';
      history.push({ role: 'assistant', content: reply }); addMsg('assistant', reply);
    } catch (e) { addMsg('assistant', 'Error: ' + e.message); }
  }

  root.getElementById('dobby-fab').addEventListener('click', () => popup.classList.toggle('open'));
  root.getElementById('dobby-close').addEventListener('click', () => popup.classList.remove('open'));
  root.getElementById('dobby-send').addEventListener('click', () => { const t = input.value.trim(); if (!t) return; input.value = ''; chatWithDobby(t); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); root.getElementById('dobby-send').click(); }});

  // Quick actions
  root.getElementById('q-sum').addEventListener('click', () => {
    const txt = extractArticleLike(); if (!txt) return addMsg('assistant','No article text detected.');
    chatWithDobby(`Summarize the current page in 6 concise bullets. Use facts/metrics. Keep it punchy.\n\nSOURCE:\n\n【${txt}】`);
  });
  root.getElementById('q-token').addEventListener('click', () => {
    const txt = extractArticleLike(); if (!txt) return addMsg('assistant','No article text detected.');
    chatWithDobby(`From the article below, extract ONLY tokenomics: total/max supply, emissions/halving, allocations (team/investors/community), vesting & cliffs, unlock schedule, taxes/fees, major risks. Output 5–8 bullets. Ignore narrative.\n\nSOURCE:\n\n【${txt}】`);
  });
  root.getElementById('q-bullets').addEventListener('click', () => {
    const txt = extractArticleLike(); if (!txt) return addMsg('assistant','No article text detected.');
    chatWithDobby(`Give key takeaways in 5 bullets, each < 180 chars, from this article:\n\n【${txt}】`);
  });

  // Greet
  addMsg('assistant', "Hi! I'm Dobby. Click a quick action or ask me anything about this page.");
})();
