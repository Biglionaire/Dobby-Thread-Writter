# Dobby Thread Writer

## Install (Developer Mode)
1. Clone this folder.
2. Chrome → `chrome://extensions` → enable **Developer Mode**.
3. **Load unpacked** → select this project folder.
4. Open **Options** and paste your **Fireworks API key** (`fwk-...`).

## Use
- On any article (e.g., Medium), click the extension.
  - If Auto‑extract + Auto‑summarize are enabled, results appear immediately.
  - Or click **1‑Click Summarize**.
- Add a **custom Instruction** when you want a specific slice, e.g. *Tokenomics only*.
- Right‑click page/selection → **Create thread with Dobby** (result appears via in‑page toast or console).
- Use the floating **Chat with Dobby** button (bottom‑right of the page) for ad‑hoc Q&A.

## Notes
- Key & settings stored locally via `chrome.storage.local`.
- Fireworks API is OpenAI‑compatible; model default is Dobby mini 8B.
- Each tweet is trimmed to < 280 chars and numbered `(n/N)`.
