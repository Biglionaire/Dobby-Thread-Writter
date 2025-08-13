// Content script: extractor + floating chat popup + result modal (Shadow DOM)
(function () {
  // ----- single inject guard -----
  if (window.__DOBBY_WIDGET__) return;
  window.__DOBBY_WIDGET__ = true;

  // =========================
  // Extractor
  // =========================
  const MAX_CHARS = 16000;
  const clip = (s) =>
    (s || "")
      .replace(/\u00A0/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .slice(0, MAX_CHARS);

  const sel = () => {
    try {
      const t = window.getSelection().toString();
      return t && t.trim().length > 80 ? t.trim() : "";
    } catch { return ""; }
  };

  function extractArticleLike() {
    const s = sel();
    if (s) return clip(s);
    const a = document.querySelector("article");
    if (a) return clip(a.innerText);
    const m = document.querySelector("main");
    if (m) return clip(m.innerText);
    return clip(document.body?.innerText || "");
  }

  // =========================
  // Message bridge
  // =========================
  chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
    if (msg?.type === "DOBBY_EXTRACT") {
      try { sendResponse({ text: extractArticleLike() }); }
      catch { sendResponse({ text: "" }); }
      return true;
    }
    if (msg?.type === "DOBBY_SHOW_RESULT") {
      const text = msg.data || "";
      (async () => {
        try { await navigator.clipboard.writeText(text); showToast("Thread copied to clipboard ✅"); } catch {}
        showResultModal(text);
      })();
      return false;
    }
  });

  // =========================
  // Shadow DOM UI
  // =========================
  const host = document.createElement("div");
  Object.assign(host.style, { position: "fixed", zIndex: 2147483647, right: "20px", bottom: "20px" });
  document.documentElement.appendChild(host);
  const root = host.attachShadow({ mode: "open" });

  root.innerHTML = `
    <style>
      :host { all: initial; }
      *{ box-sizing:border-box; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; }

      /* Floating Action Button (draggable) */
      .fab{
        width:56px;height:56px;border-radius:999px;border:0;display:flex;align-items:center;justify-content:center;
        cursor:pointer;background:#f97316; /* orange */
        box-shadow:0 10px 24px rgba(0,0,0,.25), 0 2px 6px rgba(0,0,0,.18);
      }
      .fab:hover{ filter:brightness(1.05); }
      .fab img{ width:26px;height:26px;border-radius:6px; display:block; }

      /* Popup: neutral white/gray look */
      .popup{
        position:fixed;right:20px;bottom:88px;width:360px;max-height:70vh;display:none;background:#fff;color:#111827;
        border-radius:14px;overflow:hidden;border:1px solid #e5e7eb; box-shadow:0 22px 60px rgba(0,0,0,.25);
      }
      .popup.open{ display:block; }
      .hdr{
        display:flex;align-items:center;gap:8px;padding:10px 12px;background:#fafafa;border-bottom:1px solid #e5e7eb;
      }
      .hdr .title{ font-weight:700;flex:1; }
      .hdr .close{
        appearance:none;border:0;background:#111827;color:#fff;width:28px;height:28px;border-radius:999px;cursor:pointer;
      }
      .logo{ width:24px;height:24px;border-radius:6px;object-fit:cover; }

      .body{ padding:12px;background:#fff;max-height:calc(70vh - 140px);overflow:auto; }
      .row{ margin:10px 0;display:flex;gap:8px; }
      .msg{ padding:10px 12px;border-radius:12px;max-width:85%;line-height:1.35;background:#f8fafc;border:1px solid #e5e7eb; }
      .me{ margin-left:auto;background:#fffdf4;border:1px solid #fde68a; }

      .bar{ display:flex;gap:8px;padding:10px;border-top:1px solid #e5e7eb;background:#fafafa; }
      .bar input{ flex:1;padding:10px 12px;border-radius:10px;border:1px solid #e5e7eb; }
      .bar button{ padding:10px 14px;border-radius:10px;border:0;background:#111827;color:#fff;cursor:pointer; }

      .quick{ display:flex;gap:8px;padding:8px 10px;border-top:1px solid #e5e7eb;background:#fff;flex-wrap:wrap; }
      .pill{ padding:6px 10px;border-radius:999px;border:1px solid #e5e7eb;background:#fff;cursor:pointer;font-size:12px; }
      .pill:hover{ background:#f3f4f6; }

      .toast{
        position:fixed;right:24px;bottom:88px;background:#111827;color:#fff;padding:10px 12px;border-radius:10px;
        max-width:380px;box-shadow:0 14px 36px rgba(0,0,0,.35);display:none;white-space:pre-wrap;
      }
      .toast.show{ display:block; }
    </style>

    <button class="fab" id="dobby-fab" title="Chat with Dobby"><img id="dobby-fab-img" alt="Dobby"/></button>

    <div class="popup" id="dobby-popup">
      <div class="hdr">
        <img id="dobby-logo" class="logo" alt="logo"/>
        <div class="title">Chat with Dobby</div>
        <button class="close" id="dobby-close">✕</button>
      </div>
      <div class="body" id="dobby-body"></div>
      <div class="quick">
        <button class="pill" id="q-sum">Summarize page</button>
        <button class="pill" id="q-titlelead">Title + lead (EN)</button>
        <button class="pill" id="q-bullets">Key bullets</button>
      </div>
      <div class="bar">
        <input id="dobby-input" placeholder="Type your message…" />
        <button id="dobby-send">Send</button>
      </div>
    </div>

    <div class="toast" id="dobby-toast"></div>
  `;

  // set icons from extension package
  const iconURL = chrome.runtime.getURL("icons/48.png");
  root.getElementById("dobby-logo").src = iconURL;
  root.getElementById("dobby-fab-img").src = iconURL;

  const $ = (id) => root.getElementById(id);
  const popup = $("dobby-popup");
  const body = $("dobby-body");
  const input = $("dobby-input");
  const toastEl = $("dobby-toast");
  const fabBtn = $("dobby-fab");

  // =========================
  // Helpers
  // =========================
  function addMsg(role, text) {
    const row = document.createElement("div");
    row.className = "row";
    const b = document.createElement("div");
    b.className = "msg " + (role === "user" ? "me" : "bot");
    b.textContent = text;
    row.appendChild(b);
    body.appendChild(row);
    body.scrollTop = body.scrollHeight;
  }

  function showToast(msg) {
    if (!msg) return;
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    setTimeout(() => toastEl.classList.remove("show"), 5000);
  }

  function showResultModal(text) {
    const wrap = document.createElement("div");
    Object.assign(wrap.style, {
      position: "fixed", inset: "0", zIndex: 2147483646,
      background: "rgba(0,0,0,.35)", display: "flex", alignItems: "center", justifyContent: "center",
    });

    const card = document.createElement("div");
    Object.assign(card.style, {
      width: "min(720px,92vw)", maxHeight: "80vh", overflow: "auto",
      background: "#0b1020", color: "#e6eaf2",
      borderRadius: "14px", boxShadow: "0 20px 60px rgba(0,0,0,.45)", border: "1px solid rgba(255,255,255,.08)",
    });

    const hdr = document.createElement("div");
    hdr.textContent = "Dobby — Thread Ready";
    Object.assign(hdr.style, {
      padding: "12px 14px", background: "linear-gradient(135deg,#7c3aed,#0ea5a3)",
      fontWeight: "700", borderTopLeftRadius: "14px", borderTopRightRadius: "14px",
    });

    const pre = document.createElement("textarea");
    pre.value = text;
    Object.assign(pre.style, {
      width: "100%", minHeight: "340px", border: "0", outline: "none",
      resize: "vertical", padding: "14px", background: "transparent", color: "inherit",
    });

    const bar = document.createElement("div");
    Object.assign(bar.style, {
      display: "flex", gap: "8px", padding: "10px 14px",
      borderTop: "1px solid rgba(255,255,255,.08)", alignItems: "center", justifyContent: "space-between",
    });

    const credit = document.createElement("div");
    credit.innerHTML =
      '<a href="https://twitter.com/intent/follow?screen_name=biglionaire" target="_blank" rel="noopener" style="color:#9aa3b2;text-decoration:none">built by <strong>biglionaire</strong> ↗</a>';

    const btns = document.createElement("div");
    Object.assign(btns.style, { display: "flex", gap: "8px" });

    const copyBtn = document.createElement("button");
    copyBtn.textContent = "Copy";
    const closeBtn = document.createElement("button");
    closeBtn.textContent = "Close";
    [copyBtn, closeBtn].forEach((b) =>
      Object.assign(b.style, {
        padding: "10px 14px", borderRadius: "10px",
        border: "1px solid rgba(255,255,255,.15)", background: "rgba(255,255,255,.06)",
        color: "#e6eaf2", cursor: "pointer",
      })
    );

    copyBtn.onclick = async () => {
      try { await navigator.clipboard.writeText(pre.value); showToast("Thread copied to clipboard ✅"); }
      catch { showToast("Unable to copy — select & copy manually."); }
    };
    closeBtn.onclick = () => wrap.remove();

    btns.append(copyBtn, closeBtn);
    bar.append(credit, btns);
    card.append(hdr, pre, bar);
    wrap.append(card);
    document.body.appendChild(wrap);
  }

  // =========================
  // Dragging via FAB (avoid double-open on drag)
  // =========================
  (function enableDragByFab() {
    let dragging = false;
    let startX = 0, startY = 0, originLeft = 0, originTop = 0;
    const CLICK_TOLERANCE_PX = 5;

    fabBtn.addEventListener("pointerdown", (e) => {
      fabBtn.setPointerCapture(e.pointerId);
      dragging = true;
      const rect = host.getBoundingClientRect();
      // switch to left/top positioning for free dragging
      host.style.left = rect.left + "px";
      host.style.top = rect.top + "px";
      host.style.right = "auto";
      host.style.bottom = "auto";
      startX = e.clientX; startY = e.clientY;
      originLeft = rect.left; originTop = rect.top;
    });

    fabBtn.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      let x = originLeft + dx;
      let y = originTop + dy;
      const maxX = window.innerWidth - 60;
      const maxY = window.innerHeight - 60;
      x = Math.max(0, Math.min(maxX, x));
      y = Math.max(0, Math.min(maxY, y));
      host.style.left = x + "px";
      host.style.top = y + "px";
    });

    fabBtn.addEventListener("pointerup", (e) => {
      const moved = Math.hypot(e.clientX - startX, e.clientY - startY) > CLICK_TOLERANCE_PX;
      dragging = false;
      // Only toggle popup if it was a click (not a drag)
      if (!moved) popup.classList.toggle("open");
    });
  })();

  // =========================
  // Chat bridge
  // =========================
  const history = [];
  async function chatWithDobby(text) {
    history.push({ role: "user", content: text });
    addMsg("user", text);
    try {
      const res = await chrome.runtime.sendMessage({ type: "DOBBY_CHAT", payload: { history } });
      const reply = (res && res.ok) ? res.data : (res && res.error) || "Failed to reach Dobby.";
      history.push({ role: "assistant", content: reply });
      addMsg("assistant", reply);
    } catch (e) {
      addMsg("assistant", "Error: " + e.message);
    }
  }

  // =========================
  // Events
  // =========================
  root.getElementById("dobby-close").addEventListener("click", () => popup.classList.remove("open"));
  root.getElementById("dobby-send").addEventListener("click", () => {
    const t = input.value.trim(); if (!t) return; input.value = ""; chatWithDobby(t);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); root.getElementById("dobby-send").click(); }
  });

  // Quick actions
  $("q-sum").addEventListener("click", () => {
    const txt = extractArticleLike(); if (!txt) return addMsg("assistant", "No article text detected.");
    chatWithDobby(
`Summarize the current page in 6 concise bullets. Use facts/metrics. Keep it punchy.

SOURCE:

【${txt}】`
    );
  });

  $("q-titlelead").addEventListener("click", () => {
    const txt = extractArticleLike(); if (!txt) return addMsg("assistant", "No article text detected.");
    chatWithDobby(
`From the article below, write ONLY:
1) a compelling English title (<= 70 chars), and
2) the opening paragraph OR a single lead sentence (<= 220 chars).
Return exactly two parts separated by a blank line.
No hashtags, no emojis.

SOURCE:

【${txt}】`
    );
  });

  $("q-bullets").addEventListener("click", () => {
    const txt = extractArticleLike(); if (!txt) return addMsg("assistant", "No article text detected.");
    chatWithDobby(
`Give key takeaways in 5 bullets, each < 180 chars, from this article:

【${txt}】`
    );
  });

  // Greet
  addMsg("assistant", "Hi! I'm Dobby. Click a quick action or ask me anything about this page.");
})();
