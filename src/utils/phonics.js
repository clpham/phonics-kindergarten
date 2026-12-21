export function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function extractSpeechText(phrase, fallbackWord = '') {
  const raw = typeof phrase === 'string' ? phrase : '';
  const sentences = raw
    .split('.')
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length >= 2) return sentences[1];
  if (sentences.length === 1) return sentences[0];
  return (typeof fallbackWord === 'string' ? fallbackWord : '').trim();
}

export function splitPhonicsChunks(word, targetVowel = '') {
  if (!word) return [];

  const chunks =
    word.match(/[^aeiouy]*[aeiouy]+(?:[^aeiouy]*$|[^aeiouy](?=[^aeiouy]))?/gi) || [word];

  // Merge trailing silent-e chunks (e.g., house, sauce, mouse, nurse),
  // while keeping consonant-le syllables (e.g., purple -> pur + ple).
  if (chunks.length >= 2) {
    const last = chunks[chunks.length - 1];
    if (/^[^aeiouy]+e$/i.test(last) && !/^[^aeiouy]+le$/i.test(last)) {
      chunks.splice(chunks.length - 2, 2, chunks[chunks.length - 2] + last);
    }
  }

  // Merge trailing non-syllabic -ed chunks (e.g., baked, smiled, jumped, called),
  // while keeping syllabic -ted/-ded endings (e.g., planted -> plan + ted).
  if (chunks.length >= 2 && /[^td]ed$/i.test(word)) {
    const last = chunks[chunks.length - 1];
    if (/^[^aeiouy]*ed$/i.test(last)) {
      chunks.splice(chunks.length - 2, 2, chunks[chunks.length - 2] + last);
    }
  }

  // Keep targetVowel intact if a heuristic boundary splits it across chunks.
  if (targetVowel && /[a-z]/i.test(targetVowel) && chunks.length >= 2) {
    const lowerWord = word.toLowerCase();
    const lowerTarget = targetVowel.toLowerCase();
    let searchFrom = 0;

    while (searchFrom <= lowerWord.length - lowerTarget.length) {
      const start = lowerWord.indexOf(lowerTarget, searchFrom);
      if (start === -1) break;
      const end = start + lowerTarget.length;

      let pos = 0;
      let startIdx = -1;
      let endIdx = -1;

      for (let i = 0; i < chunks.length; i++) {
        const chunkStart = pos;
        const chunkEnd = pos + chunks[i].length;
        if (startIdx === -1 && start >= chunkStart && start < chunkEnd) {
          startIdx = i;
        }
        if (end > chunkStart && end <= chunkEnd) {
          endIdx = i;
          break;
        }
        pos = chunkEnd;
      }

      if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
        const merged = chunks.slice(startIdx, endIdx + 1).join('');
        chunks.splice(startIdx, endIdx - startIdx + 1, merged);
      }

      searchFrom = end;
    }
  }

  return chunks;
}

export function shuffleArray(items) {
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}
