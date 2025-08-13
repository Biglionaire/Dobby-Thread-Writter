const $ = (id) => document.getElementById(id);

(async function init() {
  const st = await chrome.storage.local.get({
    useCustomKey: false, customApiKey: '',
    model: 'accounts/sentientfoundation-serverless/models/dobby-mini-unhinged-plus-llama-3-1-8b',
    lang: 'en', maxTweets: 12,
    defaultInstruction: '', twAccessToken: ''
  });
  $("model").value = st.model; $("lang").value = st.lang; $("maxTweets").value = st.maxTweets;
  $("defaultInstruction").value = st.defaultInstruction || '';
  $("useDefault").checked = !st.useCustomKey; $("useCustom").checked = !!st.useCustomKey;
  $("customApiKey").style.display = st.useCustomKey ? 'block' : 'none';
  $("customApiKey").value = st.customApiKey || '';
  $("twStatus").textContent = st.twAccessToken ? 'Connected' : 'Not connected';
})();

$("useDefault").addEventListener('change', () => { $("customApiKey").style.display = 'none'; });
$("useCustom").addEventListener('change', () => { $("customApiKey").style.display = 'block'; });

$("save").addEventListener("click", async () => {
  await chrome.storage.local.set({
    useCustomKey: $("useCustom").checked,
    customApiKey: $("customApiKey").value.trim(),
    model: $("model").value.trim(),
    lang: $("lang").value,
    maxTweets: Math.max(5, Math.min(25, Number($("maxTweets").value))),
    defaultInstruction: $("defaultInstruction").value.trim()
  });
  alert("Saved ✔");
});

$("twConnect").addEventListener('click', async () => {
  const r = await chrome.runtime.sendMessage({ type: 'TW_CONNECT' });
  alert(r?.ok ? 'Twitter connected' : ('Connect failed: ' + (r?.error || '')));
  const { twAccessToken } = await chrome.storage.local.get({ twAccessToken: '' });
  $("twStatus").textContent = twAccessToken ? 'Connected' : 'Not connected';
});

$("twDisconnect").addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'TW_DISCONNECT' });
  $("twStatus").textContent = 'Not connected';
});