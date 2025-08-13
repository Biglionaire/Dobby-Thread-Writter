const $ = (id) => document.getElementById(id);

async function extractFromActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const res = await chrome.tabs.sendMessage(tab.id, { type: "DOBBY_EXTRACT" });
  return (res && res.text) ? res.text : "";
}

async function summarize(text) {
  const instruction = $("instruction").value.trim();
  const tone = $("tone").value; const lang = $("lang").value;
  $("status").classList.remove('hidden'); $("status").textContent = 'Summarizing…';
  $("output").value = "Working…";
  const thread = await chrome.runtime.sendMessage({ type: "DOBBY_SUMMARIZE", payload: { text, instruction, tone, lang } });
  $("status").classList.add('hidden');
  $("output").value = thread && thread.ok ? thread.data : (thread && thread.error) || "Failed.";
}

$("extract").addEventListener("click", async () => { $("input").value = await extractFromActiveTab(); });
$("summarize").addEventListener("click", async () => { const text = $("input").value.trim(); if (!text) return alert("No input text."); await summarize(text); });
$("oneClick").addEventListener("click", async () => { const text = await extractFromActiveTab(); if (!text) return alert("Extraction failed."); $("input").value = text; await summarize(text); });
$("openOptions").addEventListener("click", () => chrome.runtime.openOptionsPage());

// Auto‑flow on popup open
window.addEventListener('DOMContentLoaded', async () => {
  const { autoExtract, autoSummarize, defaultInstruction, lang } = await chrome.storage.local.get({ autoExtract: true, autoSummarize: true, defaultInstruction: '', lang: 'id' });
  $("instruction").value = defaultInstruction || ''; $("lang").value = lang || 'id';
  if (autoExtract) { const text = await extractFromActiveTab(); if (text) { $("input").value = text; if (autoSummarize) await summarize(text); } }
});
