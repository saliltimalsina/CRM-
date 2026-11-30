const HONORIFICS = new Set([
  "dai", "daju", "didi", "di", "bhai", "bahini", "ji", "jee", "sir", "madam", "mam", "maam", "uncle", "aunty", "auntie",
  "sahu", "sahuji", "saathi", "mr", "mrs", "ms", "miss", "shree", "shri", "sri", "lai", "ko", "le", "bata", "dada",
]);

export function normalizeName(value: string) {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((token) => token && !HONORIFICS.has(token))
    .join(" ");
}

export function levenshtein(a: string, b: string) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length];
}

function similarity(a: string, b: string) {
  const longest = Math.max(a.length, b.length);
  return longest === 0 ? 1 : 1 - levenshtein(a, b) / longest;
}

// Light stemming so "shirts" finds "shirt" and "jutta" finds "jutta".
function stem(token: string) {
  return token.length > 3 && token.endsWith("s") ? token.slice(0, -1) : token;
}

export function nameScore(query: string, candidate: string) {
  const q = normalizeName(query);
  const c = normalizeName(candidate);
  if (!q || !c) return 0;
  if (q === c) return 1;
  const qTokens = q.split(" ").map(stem);
  const cTokens = c.split(" ").map(stem);
  if (qTokens.join(" ") === cTokens.join(" ")) return 0.98;
  if (c.startsWith(q + " ") || q.startsWith(c + " ")) return 0.9;
  if (qTokens.every((t) => cTokens.includes(t))) return 0.88;
  if (cTokens.every((t) => qTokens.includes(t))) return 0.84;
  // A lone first name ("Ram") points at every Ram; multi-word queries must agree word by word.
  if (qTokens.length === 1 && qTokens[0] === cTokens[0] && qTokens[0].length >= 3) return 0.78;
  const fuzzy = similarity(qTokens.join(" "), cTokens.join(" ")) * 0.9;
  const perToken = qTokens.map((qt) => Math.max(...cTokens.map((ct) => (qt === ct ? 1 : qt.length >= 4 && ct.length >= 4 ? similarity(qt, ct) : 0))));
  const average = perToken.reduce((sum, s) => sum + s, 0) / perToken.length;
  const tokenFuzzy = perToken.every((s) => s >= 0.75) ? average * 0.92 : 0;
  return Math.max(fuzzy, tokenFuzzy);
}

export type Match<T> = { item: T; score: number };

export function rankMatches<T>(query: string, items: T[], names: (item: T) => string[]) {
  return items
    .map((item) => ({ item, score: Math.max(...names(item).filter(Boolean).map((name) => nameScore(query, name)), 0) }))
    .filter((m) => m.score > 0.5)
    .sort((a, b) => b.score - a.score);
}

// A match is trusted only when it is strong and clearly ahead of the runner-up.
export function bestMatch<T>(query: string, items: T[], names: (item: T) => string[], threshold = 0.75) {
  const ranked = rankMatches(query, items, names);
  const [first, second] = ranked;
  if (!first || first.score < threshold) return { match: null, candidates: ranked.slice(0, 5) };
  if (second && second.score >= threshold && first.score - second.score < 0.08 && first.score < 0.98) {
    return { match: null, candidates: ranked.slice(0, 5) };
  }
  return { match: first, candidates: ranked.slice(0, 5) };
}

export function splitAliases(aliases: string) {
  return aliases
    .split(",")
    .map((a) => a.trim())
    .filter(Boolean);
}
