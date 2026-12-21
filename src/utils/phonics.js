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

export function extractPhonemeText(phrase) {
  const raw = typeof phrase === 'string' ? phrase : '';
  const sentences = raw
    .split('.')
    .map((s) => s.trim())
    .filter(Boolean);

  return sentences.length >= 2 ? sentences[0] : '';
}

export function buildSpeechInput(phrase, fallbackWord = '', mode = 'word') {
  const wordText = extractSpeechText(phrase, fallbackWord);
  const phonemeText = extractPhonemeText(phrase);

  if (mode === 'phoneme') {
    return phonemeText || wordText;
  }

  if (mode === 'sound-and-word') {
    if (phonemeText && wordText && phonemeText.toLowerCase() !== wordText.toLowerCase()) {
      return `${phonemeText}. ${wordText}`;
    }
    return wordText;
  }

  return wordText;
}

export function getCardMasteryKey(card) {
  return String(card?.word || '').trim().toLowerCase();
}

export function filterCards(
  allCards,
  { category = 'All', vowel = 'All', practiceOnly = false, mastery = {} } = {}
) {
  return allCards.filter((card) => {
    const cardCategory = card.category || 'Uncategorized';
    const cardVowel = card.vowel_text || '';
    const matchesCategory = category === 'All' || cardCategory === category;
    const matchesVowel = vowel === 'All' || cardVowel === vowel;
    const matchesPractice =
      !practiceOnly || mastery[getCardMasteryKey(card)] === 'practice';

    return matchesCategory && matchesVowel && matchesPractice;
  });
}

export function getOrderedVisibleCards(
  allCards,
  {
    category = 'All',
    vowel = 'All',
    practiceOnly = false,
    mastery = {},
    isShuffled = false,
    shuffledOrder = null,
  } = {}
) {
  const filtered = filterCards(allCards, { category, vowel, practiceOnly, mastery });

  if (!isShuffled || !Array.isArray(shuffledOrder)) {
    return filtered;
  }

  const positionMap = new Map();
  shuffledOrder.forEach((id, index) => {
    positionMap.set(id, index);
  });

  return filtered
    .map((card, originalIndex) => ({
      card,
      originalIndex,
      sortPos: positionMap.has(card.id) ? positionMap.get(card.id) : Number.MAX_SAFE_INTEGER,
    }))
    .sort((a, b) => a.sortPos - b.sortPos || a.originalIndex - b.originalIndex)
    .map((entry) => entry.card);
}

export function findMatchingCards(allCards, query, limit = 8) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];

  const scored = [];
  const seenIds = new Set();

  for (const card of allCards) {
    if (seenIds.has(card.id)) continue;

    const word = String(card.word || '').toLowerCase();
    const vowel = String(card.vowel_text || '').toLowerCase();
    const category = String(card.category || '').toLowerCase();

    let rank = -1;
    if (word === q) rank = 0;
    else if (vowel === q) rank = 1;
    else if (word.startsWith(q)) rank = 2;
    else if (vowel.startsWith(q)) rank = 3;
    else if (word.includes(q)) rank = 4;
    else if (category.includes(q)) rank = 5;

    if (rank !== -1) {
      seenIds.add(card.id);
      scored.push({ card, rank, word });
    }
  }

  return scored
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        a.word.length - b.word.length ||
        a.word.localeCompare(b.word)
    )
    .slice(0, limit)
    .map((entry) => entry.card);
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
