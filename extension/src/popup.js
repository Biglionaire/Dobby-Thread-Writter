// popup.js — robust messaging + blocked-page handling
const $ = (id) => document.getElementById(id);

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}
function isBlockedUrl(url = "") {
  return url.startsWith("chrome://") ||
         url.startsWith("edge://") ||
         /^https?:\/\/chrome\.google\.com\/webstore/.test(url) ||
         /^https?:\/\/chromewebstore\.google\.com/.test(url) ||
         url.startsWith("about:blank");
}
async function sendToContent(type, payload) {
  const tab = await getActiveTab();
  if (!tab?.id) throw new Error("No active tab");
  if (isBlockedUrl(tab.url)) throw new Error("This page blocks extensions. Try another site.");

  // 1) try message
  try {
    return await chrome.tabs.sendMessage(tab.id, { type, ...(payload ? { payload } : {}) });
  } catch (e) {
    // 2) if content not present → inject then retry
    if (/Receiving end does not exist/i.test(String(e))) {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["src/content.js"] });
      return await chrome.tabs.sendMessage(tab.id, { type, ...(payload ? { payload } : {}) });
    }
    throw e;
  }
}

async function extractFromActiveTab() {
  const res = await sendToContent("DOBBY_EXTRACT");
  return (res && res.text) ? res.text : "";
}

// Auto-extract when popup opens (show friendly status if blocked)
(async function autoExtractOnOpen() {
  const status = $("status");
  try {
    const tab = await getActiveTab();
    if (!tab?.url) return;
    if (isBlockedUrl(tab.url)) {
      status.classList.remove("hidden");
      status.textContent = "Auto-extract tidak tersedia di halaman ini.";
      return;
    }
    const txt = await extractFromActiveTab();
    if (txt && txt.trim().length > 0) $("input").value = txt;
  } catch (e) {
    status.classList.remove("hidden");
    status.textContent = e.message || "Cannot extract on this page.";
  }
})();

$("lenMode").addEventListener("change", () => {
  $("lenCustom").style.display = $("lenMode").value === "custom" ? "block" : "none";
});

$("extract").addEventListener("click", async () => {
  const status = $("status");
  try {
    status.classList.remove("hidden"); status.textContent = "Extracting…";
    $("input").value = await extractFromActiveTab();
    status.classList.add("hidden");
  } catch (e) {
    status.classList.remove("hidden");
    status.textContent = e.message || "Cannot extract on this page.";
  }
});

async function summarize(text) {
  const instruction = $("instruction").value.trim();
  const tone = $("tone").value;
  const lang = $("lang").value;
  const mode = $("lenMode").value;
  const customCount = $("lenCustom").value;

  $("status").classList.remove("hidden");
  $("status").textContent = "Summarizing…";
  $("output").value = "Working…";

  const thread = await chrome.runtime.sendMessage({
    type: "DOBBY_SUMMARIZE",
    payload: { text, instruction, tone, lang, mode, customCount }
  });

  $("status").classList.add("hidden");
  $("output").value = thread?.ok ? thread.data : (thread?.error || "Failed.");
  $("tweet").dataset.tweets = thread?.list ? JSON.stringify(thread.list) : "[]";
}

$("summarize").addEventListener("click", async () => {
  const text = $("input").value.trim();
  if (!text) return alert("No input text.");
  await summarize(text);
});

$("oneClick").addEventListener("click", async () => {
  let text = $("input").value.trim();
  if (!text) {
    try { text = await extractFromActiveTab(); }
    catch (e) { return alert(e.message || "Cannot extract on this page."); }
  }
  if (!text) return alert("No input text.");
  $("instruction").value ||= "Summarize as an X thread with concrete facts; end with one-line takeaway.";
  await summarize(text);
});

$("tweet").addEventListener("click", async () => {
  const raw = $("tweet").dataset.tweets || "[]";
  const tweets = JSON.parse(raw);
  if (!tweets.length) return alert("Generate thread first");
  const r = await chrome.runtime.sendMessage({ type: "TWEET_THREAD", payload: { tweets } });
  alert(r?.ok ? "Thread posted ✅" : ("Tweet failed: " + (r?.error || "Unknown")));
});

$("openOptions")?.addEventListener("click", () => chrome.runtime.openOptionsPage());
