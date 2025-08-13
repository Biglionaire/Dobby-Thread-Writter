const $ = (id) => document.getElementById(id);

(async function init() {
  const { apiKey, model, lang, maxTweets, autoExtract, autoSummarize, defaultInstruction } = await chrome.storage.local.get({
    apiKey: "",
    model: "accounts/sentientfoundation-serverless/models/dobby-mini-unhinged-plus-llama-3-1-8b",
    lang: "id",
    maxTweets: 12,
    autoExtract: true,
    autoSummarize: true,
    defaultInstruction: ""
  });
  $("apiKey").value = apiKey || ""; $("model").value = model; $("lang").value = lang; $("maxTweets").value = maxTweets;
  $("autoExtract").checked = !!autoExtract; $("autoSummarize").checked = !!autoSummarize; $("defaultInstruction").value = defaultInstruction || "";
})();

$("save").addEventListener("click", async () => {
  await chrome.storage.local.set({
    apiKey: $("apiKey").value.trim(), model: $("model").value.trim(), lang: $("lang").value,
    maxTweets: Math.max(5, Math.min(25, Number($("maxTweets").value))),
    autoExtract: $("autoExtract").checked, autoSummarize: $("autoSummarize").checked,
    defaultInstruction: $("defaultInstruction").value.trim()
  });
  alert("Saved ✔");
});
