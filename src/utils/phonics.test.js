import {
  escapeRegExp,
  extractSpeechText,
  extractPhonemeText,
  buildSpeechInput,
  getCardMasteryKey,
  filterCards,
  getOrderedVisibleCards,
  findMatchingCards,
  splitPhonicsChunks,
  shuffleArray,
} from './phonics';

describe('escapeRegExp', () => {
  test('escapes special regex characters', () => {
    const input = 'a+b(c)*?^$.[]{}|\\';
    const escaped = escapeRegExp(input);
    const regex = new RegExp(`^${escaped}$`);
    expect(regex.test(input)).toBe(true);
    expect(regex.test('ab')).toBe(false);
  });
});

describe('extractSpeechText', () => {
  test('returns second sentence for standard tts_phrase format', () => {
    expect(extractSpeechText('uh. stood.')).toBe('stood');
    expect(extractSpeechText('ooh. moon.')).toBe('moon');
  });

  test('falls back to fallbackWord when phrase is missing or empty', () => {
    expect(extractSpeechText(undefined, 'planted')).toBe('planted');
    expect(extractSpeechText(null, 'painted')).toBe('painted');
    expect(extractSpeechText('', '  melted  ')).toBe('melted');
    expect(extractSpeechText('...')).toBe('');
  });

  test('returns single sentence when only one is present', () => {
    expect(extractSpeechText('hello')).toBe('hello');
    expect(extractSpeechText('  hello.  ')).toBe('hello');
  });
});

describe('splitPhonicsChunks', () => {
  test('returns empty array for empty input', () => {
    expect(splitPhonicsChunks('')).toEqual([]);
    expect(splitPhonicsChunks(null)).toEqual([]);
  });

  test('keeps silent-e words as single chunks', () => {
    expect(splitPhonicsChunks('house', 'ou')).toEqual(['house']);
    expect(splitPhonicsChunks('sauce', 'au')).toEqual(['sauce']);
    expect(splitPhonicsChunks('mouse', 'ou')).toEqual(['mouse']);
    expect(splitPhonicsChunks('nurse', 'ur')).toEqual(['nurse']);
    expect(splitPhonicsChunks('pause', 'au')).toEqual(['pause']);
    expect(splitPhonicsChunks('cause', 'au')).toEqual(['cause']);
  });

  test('keeps consonant-le syllables separated', () => {
    expect(splitPhonicsChunks('purple', 'ur')).toEqual(['pur', 'ple']);
  });

  test('merges non-syllabic -ed endings', () => {
    expect(splitPhonicsChunks('baked', 'ed')).toEqual(['baked']);
    expect(splitPhonicsChunks('smiled', 'ed')).toEqual(['smiled']);
    expect(splitPhonicsChunks('jumped', 'ed')).toEqual(['jumped']);
    expect(splitPhonicsChunks('walked', 'ed')).toEqual(['walked']);
    expect(splitPhonicsChunks('called', 'ed')).toEqual(['called']);
    expect(splitPhonicsChunks('kissed', 'ed')).toEqual(['kissed']);
    expect(splitPhonicsChunks('played', 'ed')).toEqual(['played']);
    expect(splitPhonicsChunks('chewed', 'ed')).toEqual(['chewed']);
  });

  test('keeps syllabic -ted/-ded endings split', () => {
    expect(splitPhonicsChunks('planted', 'ed')).toEqual(['plan', 'ted']);
    expect(splitPhonicsChunks('landed', 'ed')).toEqual(['lan', 'ded']);
    expect(splitPhonicsChunks('melted', 'ed')).toEqual(['mel', 'ted']);
    expect(splitPhonicsChunks('patted', 'ed')).toEqual(['pat', 'ted']);
    expect(splitPhonicsChunks('lifted', 'ed')).toEqual(['lif', 'ted']);
    expect(splitPhonicsChunks('painted', 'ed')).toEqual(['pain', 'ted']);
  });

  test('chunks multi-syllable words cleanly and preserves original text', () => {
    const words = [
      ['direction', 'tion'],
      ['enormous', 'ous'],
      ['turkey', 'ur'],
      ['behind', 'ind'],
      ['almost', 'ost'],
    ];
    for (const [word, vowel] of words) {
      const chunks = splitPhonicsChunks(word, vowel);
      expect(chunks.join('')).toBe(word);
      expect(chunks.length).toBeGreaterThanOrEqual(2);
    }

    // Heuristic boundary splits "ing" in "whing-ding", so targetVowel merge keeps it intact
    const hyphenChunks = splitPhonicsChunks('whing-ding', 'ing');
    expect(hyphenChunks.join('')).toBe('whing-ding');
    expect(hyphenChunks).toEqual(['whing-ding']);
  });

  test('merges chunks when targetVowel spans a heuristic boundary', () => {
    const chunks = splitPhonicsChunks('playing', 'ying');
    expect(chunks.join('')).toBe('playing');
    expect(chunks.some((chunk) => chunk.toLowerCase().includes('ying'))).toBe(true);
  });
});

describe('extractPhonemeText', () => {
  test('returns first sentence for standard tts_phrase format', () => {
    expect(extractPhonemeText('ooh. moon.')).toBe('ooh');
    expect(extractPhonemeText('uh. stood.')).toBe('uh');
  });

  test('returns empty string for single-sentence or empty phrases', () => {
    expect(extractPhonemeText('moon')).toBe('');
    expect(extractPhonemeText('moon.')).toBe('');
    expect(extractPhonemeText('')).toBe('');
    expect(extractPhonemeText(null)).toBe('');
    expect(extractPhonemeText(undefined)).toBe('');
  });
});

describe('buildSpeechInput', () => {
  test('supports word, phoneme, and sound-and-word modes', () => {
    expect(buildSpeechInput('ooh. moon.', 'moon', 'word')).toBe('moon');
    expect(buildSpeechInput('ooh. moon.', 'moon', 'phoneme')).toBe('ooh');
    expect(buildSpeechInput('ooh. moon.', 'moon', 'sound-and-word')).toBe('ooh. moon');
  });

  test('deduplicates when phoneme equals word', () => {
    expect(buildSpeechInput('cat. cat.', 'cat', 'sound-and-word')).toBe('cat');
  });

  test('falls back to word when tts_phrase is missing', () => {
    expect(buildSpeechInput(undefined, 'planted', 'word')).toBe('planted');
    expect(buildSpeechInput(undefined, 'planted', 'phoneme')).toBe('planted');
    expect(buildSpeechInput(undefined, 'planted', 'sound-and-word')).toBe('planted');
  });
});

describe('filterCards and getOrderedVisibleCards', () => {
  const sampleCards = [
    { id: '1', word: 'moon', vowel_text: 'oo', category: 'Vowel Teams' },
    { id: '2', word: 'book', vowel_text: 'oo', category: 'Vowel Teams' },
    { id: '3', word: 'bird', vowel_text: 'ir', category: 'R-Controlled' },
    { id: '4', word: 'planted', vowel_text: 'ed', category: 'Suffixes' },
  ];

  test('filters by category, vowel, and practiceOnly mastery state', () => {
    const mastery = {
      [getCardMasteryKey(sampleCards[1])]: 'practice',
      [getCardMasteryKey(sampleCards[2])]: 'mastered',
    };

    expect(filterCards(sampleCards, { category: 'Vowel Teams' }).map((c) => c.id)).toEqual([
      '1',
      '2',
    ]);
    expect(filterCards(sampleCards, { vowel: 'ir' }).map((c) => c.id)).toEqual(['3']);
    expect(
      filterCards(sampleCards, { practiceOnly: true, mastery }).map((c) => c.id)
    ).toEqual(['2']);
  });

  test('preserves shuffledOrder and appends new cards not in shuffledOrder', () => {
    const shuffledOrder = ['3', '1', '2'];
    const result = getOrderedVisibleCards(sampleCards, {
      isShuffled: true,
      shuffledOrder,
    });
    expect(result.map((c) => c.id)).toEqual(['3', '1', '2', '4']);
  });
});

describe('findMatchingCards', () => {
  const sampleCards = [
    { id: '1', word: 'house', vowel_text: 'ou', category: 'Vowel Teams' },
    { id: '2', word: 'mouse', vowel_text: 'ou', category: 'Vowel Teams' },
    { id: '3', word: 'out', vowel_text: 'ou', category: 'Vowel Teams' },
    { id: '4', word: 'shout', vowel_text: 'ou', category: 'Vowel Teams' },
    { id: '5', word: 'cloud', vowel_text: 'ou', category: 'Vowel Teams' },
    { id: '6', word: 'moon', vowel_text: 'oo', category: 'Vowel Teams' },
  ];

  test('returns empty array for empty query', () => {
    expect(findMatchingCards(sampleCards, '')).toEqual([]);
    expect(findMatchingCards(sampleCards, '   ')).toEqual([]);
  });

  test('ranks exact word > exact vowel > prefix > substring and respects limit', () => {
    expect(findMatchingCards(sampleCards, 'ou', 4).map((c) => c.word)).toEqual([
      'out',
      'cloud',
      'house',
      'mouse',
    ]);
    expect(findMatchingCards(sampleCards, 'OUT')[0].word).toBe('out');
    expect(findMatchingCards(sampleCards, 'hou').map((c) => c.word)).toEqual(['house', 'shout']);
  });
});

describe('shuffleArray', () => {
  test('preserves elements without mutating input array', () => {
    const original = ['a', 'b', 'c', 'd', 'e'];
    const snapshot = [...original];
    const result = shuffleArray(original);

    expect(original).toEqual(snapshot);
    expect(result).not.toBe(original);
    expect(result).toHaveLength(original.length);
    expect([...result].sort()).toEqual([...original].sort());
  });
});
