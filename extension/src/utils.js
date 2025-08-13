export function splitIntoTweets(lines, maxLen = 275) {
  const chunks = [];
  const push = (s) => { s = (s || "").replace(/\s+/g, " ").trim(); if (s) chunks.push(s.slice(0, maxLen)); };
  const toPieces = (str) => {
    const parts = str.split(/(?<=[\.!?])\s+|\n+/g).filter(Boolean);
    for (const p of parts) {
      if (p.length <= maxLen) push(p);
      else {
        for (let i = 0; i < p.length; i += maxLen) push(p.slice(i, i + maxLen));
      }
    }
  };
  for (const l of lines) toPieces(l);
  return chunks;
}

export function numberTweets(list) {
  const N = list.length || 1;
  return list.map((t, i) => {
    const prefix = `${i + 1}/${N} `;
    const room = 280 - prefix.length;
    return (prefix + (t || "").slice(0, room)).trim();
  });
}

export function packTweets(lines, { maxLen = 275, minLen = 220 } = {}) {
  const out = [];
  let cur = "";

  const push = () => {
    const s = cur.trim().replace(/\s+/g, " ");
    if (s) out.push(s.slice(0, maxLen));
    cur = "";
  };

  // Pecah ke kalimat, bersihkan bullet
  const parts = [];
  for (const L of lines) {
    (L || "")
      .split(/(?<=[.!?])\s+|\n+/g)
      .filter(Boolean)
      .forEach(p => parts.push(p.replace(/^\s*[-•]\s*/, "").trim()));
  }

  for (const p of parts) {
    if (!p) continue;
    // muat ke cur kalau masih muat
    if ((cur ? cur + " " + p : p).length <= maxLen) {
      cur = cur ? cur + " " + p : p;
      if (cur.length >= minLen) push();
    } else {
      if (cur) push();
      if (p.length <= maxLen) { cur = p; push(); }
      else {
        // sangat panjang → hard split
        for (let i = 0; i < p.length; i += maxLen) out.push(p.slice(i, i + maxLen));
      }
    }
  }
  if (cur) push();
  return out;
}