export function splitIntoTweets(lines, maxLen = 280) {
  const tweets = [];
  for (let i = 0; i < lines.length; i++) {
    let chunk = lines[i];
    if (chunk.length <= maxLen) { tweets.push(chunk); continue; }
    const sentences = chunk.split(/(?<=[.!?])\s+/);
    let current = "";
    for (const s of sentences) {
      if ((current + " " + s).trim().length <= maxLen) current = (current ? current + " " : "") + s;
      else { if (current) tweets.push(current); current = s; }
    }
    if (current) tweets.push(current);
  }
  return tweets.map((t, i, arr) => `${t} (${i+1}/${arr.length})`);
}
