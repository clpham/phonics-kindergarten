import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import PocketBase from 'pocketbase';
import { config } from './config';
import {
  escapeRegExp,
  extractPhonemeText,
  buildSpeechInput,
  getCardMasteryKey,
  getOrderedVisibleCards,
  findMatchingCards,
  splitPhonicsChunks,
  shuffleArray,
} from './utils/phonics';

const pb = config.pocketbaseUrl ? new PocketBase(config.pocketbaseUrl) : null;

const MASTERY_STORAGE_KEY = 'phonics_kindergarten_mastery_v1';
const CARDS_CACHE_STORAGE_KEY = 'phonics_kindergarten_cards_cache_v1';

function readStorageJson(key, fallback) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (err) {
    console.warn(`Could not read "${key}" from localStorage:`, err);
    return fallback;
  }
}

function writeStorageJson(key, value) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn(`Could not write "${key}" to localStorage:`, err);
  }
}

const PhonicsFlashcards = () => {
  const [allCards, setAllCards] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isOffline, setIsOffline] = useState(false);
  const [isBlending, setIsBlending] = useState(false);

  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedVowel, setSelectedVowel] = useState('All');
  const [practiceOnly, setPracticeOnly] = useState(false);
  const [isShuffled, setIsShuffled] = useState(false);
  const [shuffledOrder, setShuffledOrder] = useState(null);
  const [mastery, setMastery] = useState(() => readStorageJson(MASTERY_STORAGE_KEY, {}));
  const [confirmingReset, setConfirmingReset] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);

  const [audioMode, setAudioMode] = useState('word');
  const [isVerifying, setIsVerifying] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [audioError, setAudioError] = useState(null);

  const [toast, setToast] = useState(null);
  const [pendingSaveCard, setPendingSaveCard] = useState(null);
  const [isSavingCard, setIsSavingCard] = useState(false);

  const audioRef = useRef(null);
  const audioCacheRef = useRef(new Map());
  const blendTimerRef = useRef(null);
  const ttsAbortRef = useRef(null);
  const verifyRequestIdRef = useRef(0);
  const toastTimerRef = useRef(null);
  const swipeResetTimerRef = useRef(null);
  const touchStartRef = useRef(null);
  const justSwipedRef = useRef(false);
  const searchWrapperRef = useRef(null);
  const keyHandlersRef = useRef({});

  const showToast = useCallback((type, message) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToast({ type, message });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 4000);
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const stopCurrentAudio = useCallback(() => {
    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }

    if (blendTimerRef.current) {
      clearTimeout(blendTimerRef.current);
      blendTimerRef.current = null;
    }
    setIsBlending(false);

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }

    setIsLoadingAudio(false);
  }, []);

  const resetTransientInteraction = useCallback(() => {
    verifyRequestIdRef.current += 1;
    stopCurrentAudio();
    setIsVerifying(false);
    setAudioError(null);
    setPendingSaveCard(null);
  }, [stopCurrentAudio]);

  useEffect(() => {
    writeStorageJson(MASTERY_STORAGE_KEY, mastery);
  }, [mastery]);

  useEffect(() => {
    const cache = audioCacheRef.current;
    return () => {
      verifyRequestIdRef.current += 1;
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      if (swipeResetTimerRef.current) {
        clearTimeout(swipeResetTimerRef.current);
        swipeResetTimerRef.current = null;
      }
      stopCurrentAudio();
      cache.forEach((url) => URL.revokeObjectURL(url));
      cache.clear();
    };
  }, [stopCurrentAudio]);

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (searchWrapperRef.current && !searchWrapperRef.current.contains(event.target)) {
        setIsSearchOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const loadCards = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    if (!pb) {
      setError('Missing REACT_APP_POCKETBASE_URL configuration. See .env.example.');
      setIsLoading(false);
      return;
    }

    try {
      const records = await pb.collection('phonics_flashcards').getFullList({
        sort: 'category,vowel_text',
      });

      writeStorageJson(CARDS_CACHE_STORAGE_KEY, records);
      setAllCards(records);
      setIsOffline(false);
      setError(null);
      setIsLoading(false);
    } catch (err) {
      if (err?.isAbort) return;
      console.error('Error fetching flashcards:', err);

      const cached = readStorageJson(CARDS_CACHE_STORAGE_KEY, null);
      if (Array.isArray(cached) && cached.length > 0) {
        setAllCards(cached);
        setIsOffline(true);
        setError(null);
      } else {
        setError('Failed to load flashcards. Please check your connection to the backend.');
      }
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCards();
  }, [loadCards]);

  const categories = useMemo(() => {
    const unique = new Set(allCards.map((c) => c.category || 'Uncategorized'));
    return Array.from(unique).sort((a, b) => a.localeCompare(b));
  }, [allCards]);

  const vowels = useMemo(() => {
    const unique = new Set();
    allCards.forEach((card) => {
      const cardCategory = card.category || 'Uncategorized';
      if (selectedCategory !== 'All' && cardCategory !== selectedCategory) return;
      if (card.vowel_text && card.vowel_text !== '⭐') {
        unique.add(card.vowel_text);
      }
    });
    return Array.from(unique).sort((a, b) => a.localeCompare(b));
  }, [allCards, selectedCategory]);

  const visibleCards = useMemo(
    () =>
      getOrderedVisibleCards(allCards, {
        category: selectedCategory,
        vowel: selectedVowel,
        practiceOnly,
        mastery,
        isShuffled,
        shuffledOrder,
      }),
    [allCards, selectedCategory, selectedVowel, practiceOnly, mastery, isShuffled, shuffledOrder]
  );

  const { masteredCount, practiceCount } = useMemo(() => {
    let mastered = 0;
    let practice = 0;
    allCards.forEach((card) => {
      const status = mastery[getCardMasteryKey(card)];
      if (status === 'mastered') mastered += 1;
      else if (status === 'practice') practice += 1;
    });
    return { masteredCount: mastered, practiceCount: practice };
  }, [allCards, mastery]);

  const safeIndex = visibleCards.length > 0 ? Math.min(currentIndex, visibleCards.length - 1) : 0;
  const currentCard = visibleCards[safeIndex] || null;

  const normalizedSearch = searchTerm.trim().replace(/\s+/g, ' ').toLowerCase();
  const searchSuggestions = useMemo(
    () => findMatchingCards(allCards, normalizedSearch, 8),
    [allCards, normalizedSearch]
  );
  const hasExactWordMatch = useMemo(
    () =>
      Boolean(
        normalizedSearch &&
          allCards.some((c) => String(c.word || '').toLowerCase() === normalizedSearch)
      ),
    [allCards, normalizedSearch]
  );

  const triggerBlend = useCallback(() => {
    setIsBlending(true);
    if (blendTimerRef.current) {
      clearTimeout(blendTimerRef.current);
    }
    blendTimerRef.current = setTimeout(() => {
      setIsBlending(false);
      blendTimerRef.current = null;
    }, 800);
  }, []);

  const playAudioUrl = useCallback(
    async (url) => {
      const audio = new Audio(url);
      audioRef.current = audio;

      audio.onerror = () => {
        if (audioRef.current === audio) {
          audioRef.current = null;
          setAudioError('Could not play audio. Please try again.');
        }
      };

      audio.onended = () => {
        if (audioRef.current === audio) {
          audioRef.current = null;
        }
      };

      triggerBlend();
      await audio.play();
    },
    [triggerBlend]
  );

  const playVoice = useCallback(
    async (phrase, fallbackWord = '', mode = audioMode) => {
      const textToSpeak = buildSpeechInput(phrase, fallbackWord, mode);
      if (!textToSpeak) return;

      stopCurrentAudio();
      setAudioError(null);

      if (audioCacheRef.current.has(textToSpeak)) {
        try {
          await playAudioUrl(audioCacheRef.current.get(textToSpeak));
        } catch (err) {
          console.error('Failed to replay cached audio:', err);
          setAudioError('Could not play audio. Please try again.');
        }
        return;
      }

      const controller = new AbortController();
      ttsAbortRef.current = controller;
      setIsLoadingAudio(true);

      try {
        if (!config.ttsUrl) {
          throw new Error('Missing REACT_APP_TTS_URL configuration');
        }

        const response = await fetch(config.ttsUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          signal: controller.signal,
          body: JSON.stringify({
            model: 'kokoro',
            input: `${textToSpeak}.`,
            voice: 'af_bella(2)+af_sarah(1)+am_michael(1)',
            response_format: 'mp3',
            speed: 1.0,
          }),
        });

        if (!response.ok) {
          if (response.status === 422) {
            const errorDetail = await response.json();
            console.error('422 Validation Error details:', JSON.stringify(errorDetail, null, 2));
          }

          throw new Error(`Kokoro TTS server error: ${response.status}`);
        }

        const audioBlob = await response.blob();
        if (ttsAbortRef.current !== controller) {
          return;
        }

        const audioUrl = URL.createObjectURL(audioBlob);
        audioCacheRef.current.set(textToSpeak, audioUrl);
        ttsAbortRef.current = null;
        setIsLoadingAudio(false);

        await playAudioUrl(audioUrl);
      } catch (err) {
        const isActive = ttsAbortRef.current === controller;
        if (isActive) {
          ttsAbortRef.current = null;
          setIsLoadingAudio(false);
        }

        if (err?.name === 'AbortError' || !isActive) {
          return;
        }

        console.error('Failed to fetch audio from Kokoro:', err);

        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          try {
            const utterance = new SpeechSynthesisUtterance(textToSpeak);
            triggerBlend();
            window.speechSynthesis.speak(utterance);
            return;
          } catch (fallbackErr) {
            console.error('Web Speech API fallback failed:', fallbackErr);
          }
        }

        setAudioError('Could not play audio. Please check your TTS connection.');
      }
    },
    [audioMode, stopCurrentAudio, playAudioUrl, triggerBlend]
  );

  const handleTapToHear = useCallback(async () => {
    if (justSwipedRef.current) return;
    if (!currentCard || isVerifying) return;

    if (!String(currentCard.id).startsWith('dynamic-') || currentCard.prompted) {
      playVoice(currentCard.tts_phrase, currentCard.word, audioMode);
      return;
    }

    const card = currentCard;
    const requestId = ++verifyRequestIdRef.current;
    setIsVerifying(true);
    setAudioError(null);

    if (!config.dictApiUrl) {
      setIsVerifying(false);
      showToast('error', 'Missing REACT_APP_DICT_API_URL configuration.');
      return;
    }

    try {
      const response = await fetch(
        `${config.dictApiUrl}/${encodeURIComponent(card.word)}`
      );

      if (verifyRequestIdRef.current !== requestId) return;

      if (!response.ok) {
        setIsVerifying(false);

        if (response.status === 404) {
          showToast(
            'error',
            `Oops! "${card.word}" doesn't look like a real word. Try checking the spelling!`
          );
          const nextAllCards = allCards.filter((c) => c.id !== card.id);
          const nextShuffledOrder = shuffledOrder
            ? shuffledOrder.filter((id) => id !== card.id)
            : null;
          const nextVisibleLength = getOrderedVisibleCards(nextAllCards, {
            category: selectedCategory,
            vowel: selectedVowel,
            practiceOnly,
            mastery,
            isShuffled,
            shuffledOrder: nextShuffledOrder,
          }).length;

          setAllCards(nextAllCards);
          if (shuffledOrder) setShuffledOrder(nextShuffledOrder);
          setCurrentIndex((prevIndex) => {
            if (nextVisibleLength === 0) return 0;
            return Math.min(prevIndex > 0 ? prevIndex - 1 : 0, nextVisibleLength - 1);
          });
        } else {
          showToast('error', 'The spelling checker had an error. Please try again.');
        }
        return;
      }
    } catch (err) {
      if (verifyRequestIdRef.current !== requestId) return;
      console.error('Dictionary API Error:', err);
      setIsVerifying(false);
      showToast('error', 'Network error while checking the spelling. Please try again.');
      return;
    }

    setIsVerifying(false);
    playVoice(card.tts_phrase, card.word, audioMode);
    setPendingSaveCard(card);
  }, [
    currentCard,
    isVerifying,
    audioMode,
    playVoice,
    showToast,
    allCards,
    shuffledOrder,
    selectedCategory,
    selectedVowel,
    practiceOnly,
    mastery,
    isShuffled,
  ]);

  const handleSavePendingCard = async () => {
    if (!pendingSaveCard || isSavingCard) return;
    const card = pendingSaveCard;

    if (!pb) {
      showToast('error', 'Missing REACT_APP_POCKETBASE_URL configuration.');
      setAllCards((prev) =>
        prev.map((c) => (c.id === card.id ? { ...c, prompted: true } : c))
      );
      setPendingSaveCard(null);
      return;
    }

    setIsSavingCard(true);
    try {
      const savedRecord = await pb.collection('phonics_flashcards').create({
        word: card.word,
        vowel_text: card.vowel_text,
        tts_phrase: card.tts_phrase,
        category: 'Custom',
      });

      setAllCards((prev) => {
        const replaced = prev.map((c) => (c.id === card.id ? savedRecord : c));
        if (!isOffline) {
          writeStorageJson(CARDS_CACHE_STORAGE_KEY, replaced.filter((c) => !String(c.id).startsWith('dynamic-')));
        }
        return replaced;
      });
      setShuffledOrder((prev) =>
        prev ? prev.map((id) => (id === card.id ? savedRecord.id : id)) : prev
      );
      setPendingSaveCard(null);
      showToast('success', `Saved "${savedRecord.word}" to Liam's flashcards!`);
    } catch (dbError) {
      console.error('Database save error:', dbError);
      setAllCards((prev) =>
        prev.map((c) => (c.id === card.id ? { ...c, prompted: true } : c))
      );
      setPendingSaveCard(null);
      showToast(
        'error',
        `The spelling is correct, but "${card.word}" could not be saved right now.`
      );
    } finally {
      setIsSavingCard(false);
    }
  };

  const handleDismissPendingCard = () => {
    if (!pendingSaveCard) return;
    const cardId = pendingSaveCard.id;
    setAllCards((prev) =>
      prev.map((c) => (c.id === cardId ? { ...c, prompted: true } : c))
    );
    setPendingSaveCard(null);
  };

  const nextCard = useCallback(() => {
    if (visibleCards.length === 0) return;
    resetTransientInteraction();
    setCurrentIndex((prev) => (prev + 1) % visibleCards.length);
  }, [visibleCards.length, resetTransientInteraction]);

  const prevCard = useCallback(() => {
    if (visibleCards.length === 0) return;
    resetTransientInteraction();
    setCurrentIndex((prev) => (prev - 1 + visibleCards.length) % visibleCards.length);
  }, [visibleCards.length, resetTransientInteraction]);

  useEffect(() => {
    keyHandlersRef.current = {
      nextCard,
      prevCard,
      handleTapToHear,
      hasCards: visibleCards.length > 0,
    };
  }, [nextCard, prevCard, handleTapToHear, visibleCards.length]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsSearchOpen(false);
        return;
      }

      const target = event.target;
      const active = document.activeElement;
      const isEditable = (el) =>
        el &&
        (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable);

      if (isEditable(target) || isEditable(active)) return;
      if (!keyHandlersRef.current.hasCards) return;

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        keyHandlersRef.current.nextCard();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        keyHandlersRef.current.prevCard();
      } else if (event.key === ' ' || event.code === 'Space') {
        if (target && target.tagName === 'BUTTON') return;
        event.preventDefault();
        keyHandlersRef.current.handleTapToHear();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleTouchStart = (event) => {
    const touch = event.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (event) => {
    if (!touchStartRef.current) return;
    const touch = event.changedTouches[0];
    if (!touch) {
      touchStartRef.current = null;
      return;
    }

    const dx = touch.clientX - touchStartRef.current.x;
    const dy = touch.clientY - touchStartRef.current.y;
    touchStartRef.current = null;

    if (Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      justSwipedRef.current = true;
      if (swipeResetTimerRef.current) {
        clearTimeout(swipeResetTimerRef.current);
      }
      swipeResetTimerRef.current = setTimeout(() => {
        justSwipedRef.current = false;
        swipeResetTimerRef.current = null;
      }, 300);

      if (dx < 0) nextCard();
      else prevCard();
    }
  };

  const toggleShuffle = () => {
    resetTransientInteraction();
    if (isShuffled) {
      setShuffledOrder(null);
      setIsShuffled(false);
    } else {
      setShuffledOrder(shuffleArray(allCards).map((c) => c.id));
      setIsShuffled(true);
    }
    setCurrentIndex(0);
  };

  const handleCategoryChange = (event) => {
    resetTransientInteraction();
    setSelectedCategory(event.target.value);
    setSelectedVowel('All');
    setCurrentIndex(0);
  };

  const handleVowelChange = (event) => {
    resetTransientInteraction();
    setSelectedVowel(event.target.value);
    setCurrentIndex(0);
  };

  const handleTogglePracticeOnly = () => {
    resetTransientInteraction();
    setPracticeOnly((prev) => !prev);
    setCurrentIndex(0);
  };

  const clearFilters = () => {
    resetTransientInteraction();
    setSelectedCategory('All');
    setSelectedVowel('All');
    setPracticeOnly(false);
    setCurrentIndex(0);
  };

  const toggleMastery = (card, targetStatus) => {
    const key = getCardMasteryKey(card);
    if (!key) return;

    setMastery((prev) => {
      const next = { ...prev };
      if (next[key] === targetStatus) {
        delete next[key];
      } else {
        next[key] = targetStatus;
      }
      return next;
    });
  };

  const handleResetProgress = () => {
    setMastery({});
    setPracticeOnly(false);
    setConfirmingReset(false);
    showToast('info', 'Progress cleared.');
  };

  const selectCard = (card) => {
    resetTransientInteraction();
    setSearchTerm('');
    setIsSearchOpen(false);

    const existingVisibleIndex = visibleCards.findIndex((c) => c.id === card.id);
    if (existingVisibleIndex !== -1) {
      setCurrentIndex(existingVisibleIndex);
      return;
    }

    setSelectedCategory('All');
    setSelectedVowel('All');
    setPracticeOnly(false);

    const nextVisible = getOrderedVisibleCards(allCards, {
      category: 'All',
      vowel: 'All',
      practiceOnly: false,
      mastery,
      isShuffled,
      shuffledOrder,
    });
    const nextIndex = nextVisible.findIndex((c) => c.id === card.id);
    setCurrentIndex(Math.max(0, nextIndex));
  };

  const createDynamicCard = (target) => {
    resetTransientInteraction();
    const newCard = {
      id: `dynamic-${Date.now()}`,
      word: target,
      vowel_text: '⭐',
      category: 'Custom',
      tts_phrase: `${target}. ${target}.`,
    };

    const nextAllCards = [...allCards, newCard];
    const nextShuffledOrder = shuffledOrder ? [...shuffledOrder, newCard.id] : null;
    const nextVisible = getOrderedVisibleCards(nextAllCards, {
      category: 'All',
      vowel: 'All',
      practiceOnly: false,
      mastery,
      isShuffled,
      shuffledOrder: nextShuffledOrder,
    });
    const nextIndex = nextVisible.findIndex((c) => c.id === newCard.id);

    setAllCards(nextAllCards);
    if (shuffledOrder) setShuffledOrder(nextShuffledOrder);
    setSelectedCategory('All');
    setSelectedVowel('All');
    setPracticeOnly(false);
    setCurrentIndex(Math.max(0, nextIndex));
    setSearchTerm('');
    setIsSearchOpen(false);
  };

  const jumpToItem = () => {
    if (!normalizedSearch) return;

    const exactMatch = allCards.find(
      (c) =>
        String(c.word || '').toLowerCase() === normalizedSearch ||
        (c.vowel_text && c.vowel_text.toLowerCase() === normalizedSearch)
    );

    if (exactMatch) {
      selectCard(exactMatch);
      return;
    }

    if (searchSuggestions.length > 0) {
      selectCard(searchSuggestions[0]);
      return;
    }

    if (/[a-z]/i.test(normalizedSearch)) {
      createDynamicCard(normalizedSearch);
    }
  };

  const renderBlendedWord = (word, targetVowel) => {
    if (!word) return null;

    const chunks = splitPhonicsChunks(word, targetVowel);
    const hasAlphabeticTarget = Boolean(targetVowel && /[a-z]/i.test(targetVowel));
    const targetLower = hasAlphabeticTarget ? targetVowel.toLowerCase() : '';
    const highlightRegex = hasAlphabeticTarget
      ? new RegExp(`(${escapeRegExp(targetVowel)})`, 'i')
      : null;

    return chunks.map((chunk, index) => {
      let renderedChunk = chunk;
      if (highlightRegex && chunk.toLowerCase().includes(targetLower)) {
        const parts = chunk.split(highlightRegex);
        renderedChunk = parts.map((part, i) => (
          <span
            key={i}
            style={{ color: part.toLowerCase() === targetLower ? '#E94E77' : 'inherit' }}
          >
            {part}
          </span>
        ));
      }

      return (
        <span
          key={index}
          style={{
            display: 'inline-block',
            color: '#333333',
            transform: isBlending ? 'scale(1.2) translateY(-8px)' : 'scale(1)',
            margin: isBlending ? '0 15px' : '0',
            transition: 'all 0.6s cubic-bezier(0.68, -0.55, 0.265, 1.55)',
            borderBottom: isBlending ? '4px solid #4A90E2' : '4px solid transparent',
            paddingBottom: '4px',
          }}
        >
          {renderedChunk}
        </span>
      );
    });
  };

  if (isLoading) return <div style={styles.message}>Loading flashcards...</div>;

  if (error) {
    return (
      <div style={styles.message}>
        <div style={{ color: '#B91C1C', marginBottom: '1.5rem' }}>{error}</div>
        <button type="button" style={styles.navButton} onClick={loadCards}>
          Retry
        </button>
      </div>
    );
  }

  if (allCards.length === 0) {
    return (
      <div style={styles.message}>
        <div style={{ marginBottom: '1.5rem' }}>No flashcards found.</div>
        <button type="button" style={styles.navButton} onClick={loadCards}>
          Retry
        </button>
      </div>
    );
  }

  const hasActiveFilter =
    selectedCategory !== 'All' || selectedVowel !== 'All' || practiceOnly;
  const progressPercent =
    allCards.length > 0 ? Math.round((masteredCount / allCards.length) * 100) : 0;

  const cardMasteryStatus = currentCard ? mastery[getCardMasteryKey(currentCard)] : null;
  const cardPhoneme = currentCard ? extractPhonemeText(currentCard.tts_phrase) : '';
  const hasDistinctPhoneme = Boolean(
    currentCard &&
      cardPhoneme &&
      cardPhoneme.toLowerCase() !== String(currentCard.word || '').toLowerCase()
  );

  return (
    <div style={styles.container}>
      <h1 style={styles.header}>Flash Card</h1>

      {toast && (
        <div
          role={toast.type === 'error' ? 'alert' : 'status'}
          style={{
            ...styles.toast,
            ...(toast.type === 'success'
              ? styles.toastSuccess
              : toast.type === 'error'
                ? styles.toastError
                : styles.toastInfo),
          }}
        >
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={dismissToast}
            aria-label="Dismiss notification"
            style={styles.toastClose}
          >
            ×
          </button>
        </div>
      )}

      {isOffline && (
        <div role="status" style={styles.offlineBanner}>
          <span>Offline mode — showing saved flashcards.</span>
          <button type="button" style={styles.offlineRetryButton} onClick={loadCards}>
            Retry
          </button>
        </div>
      )}

      {/* Primary Toolbar */}
      <div style={styles.toolbar}>
        <button type="button" style={styles.toolButton} onClick={toggleShuffle}>
          {isShuffled ? 'Default Order' : 'Shuffle Cards'}
        </button>

        <button
          type="button"
          style={{
            ...styles.toolButton,
            backgroundColor: audioMode === 'sound-and-word' ? '#4A90E2' : '#6C757D',
          }}
          onClick={() =>
            setAudioMode((prev) => (prev === 'word' ? 'sound-and-word' : 'word'))
          }
        >
          {audioMode === 'sound-and-word' ? '🗣️ Sound + Word' : '🔊 Word Only'}
        </button>

        <div ref={searchWrapperRef} style={styles.searchWrapper}>
          <div style={styles.searchContainer}>
            <input
              style={styles.searchInput}
              type="text"
              value={searchTerm}
              onFocus={() => setIsSearchOpen(true)}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setIsSearchOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') jumpToItem();
                else if (e.key === 'Escape') setIsSearchOpen(false);
              }}
              placeholder="Jump to word or vowel..."
              aria-label="Search flashcards"
            />
            <button type="button" style={styles.toolButton} onClick={jumpToItem}>
              Jump
            </button>
          </div>

          {isSearchOpen && normalizedSearch.length > 0 && (
            <div style={styles.suggestionsMenu} role="listbox" aria-label="Search suggestions">
              {searchSuggestions.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  role="option"
                  aria-selected={currentCard?.id === card.id}
                  style={styles.suggestionItem}
                  onClick={() => selectCard(card)}
                >
                  <span style={styles.suggestionWord}>{card.word}</span>
                  <span style={styles.suggestionMeta}>
                    <span style={styles.suggestionVowel}>{card.vowel_text}</span>
                    {card.category && (
                      <span style={styles.suggestionCategory}>{card.category}</span>
                    )}
                  </span>
                </button>
              ))}

              {!hasExactWordMatch && /[a-z]/i.test(normalizedSearch) && (
                <button
                  type="button"
                  style={{ ...styles.suggestionItem, ...styles.suggestionAdd }}
                  onClick={() => createDynamicCard(normalizedSearch)}
                >
                  ➕ Add &quot;{normalizedSearch}&quot; as new card
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Category & Sound Filter Bar */}
      <div style={styles.filterBar}>
        <select
          style={styles.filterSelect}
          value={selectedCategory}
          onChange={handleCategoryChange}
          aria-label="Filter by category"
        >
          <option value="All">All Categories</option>
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>

        <select
          style={styles.filterSelect}
          value={selectedVowel}
          onChange={handleVowelChange}
          aria-label="Filter by sound pattern"
        >
          <option value="All">All Sounds</option>
          {vowels.map((vowel) => (
            <option key={vowel} value={vowel}>
              {vowel}
            </option>
          ))}
        </select>

        {(practiceCount > 0 || practiceOnly) && (
          <button
            type="button"
            style={{
              ...styles.filterButton,
              backgroundColor: practiceOnly ? '#D97706' : '#FEF3C7',
              color: practiceOnly ? '#ffffff' : '#92400E',
              borderColor: practiceOnly ? '#D97706' : '#F59E0B',
            }}
            onClick={handleTogglePracticeOnly}
          >
            🔁 Practice Again ({practiceCount})
          </button>
        )}

        {hasActiveFilter && (
          <button type="button" style={styles.clearFilterButton} onClick={clearFilters}>
            Clear Filters
          </button>
        )}
      </div>

      {/* Progress Bar */}
      <div style={styles.progressSection}>
        <div style={styles.progressHeader}>
          <span style={styles.progressText}>
            ⭐ {masteredCount} / {allCards.length} Mastered
          </span>
          {masteredCount > 0 || practiceCount > 0 ? (
            confirmingReset ? (
              <span style={styles.resetConfirmGroup}>
                <button
                  type="button"
                  style={styles.resetConfirmButton}
                  onClick={handleResetProgress}
                >
                  Confirm Reset
                </button>
                <button
                  type="button"
                  style={styles.resetCancelButton}
                  onClick={() => setConfirmingReset(false)}
                >
                  Cancel
                </button>
              </span>
            ) : (
              <button
                type="button"
                style={styles.resetLinkButton}
                onClick={() => setConfirmingReset(true)}
              >
                Reset Progress
              </button>
            )
          ) : null}
        </div>
        <div style={styles.progressTrack} aria-label={`${progressPercent}% mastered`}>
          <div style={{ ...styles.progressFill, width: `${progressPercent}%` }} />
        </div>
      </div>

      {/* Active Card or Empty Filter State */}
      {!currentCard ? (
        <div style={styles.card}>
          <p style={styles.emptyFilterText}>
            {practiceOnly
              ? '🎉 All caught up! No cards left to practice.'
              : 'No flashcards match the current filter.'}
          </p>
          <button type="button" style={styles.navButton} onClick={clearFilters}>
            Show All Cards
          </button>
        </div>
      ) : (
        <>
          <div
            style={styles.card}
            onClick={handleTapToHear}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
          >
            <div style={styles.cardBadges}>
              <span style={styles.categoryBadge}>
                {currentCard.category || 'Phonics'}
              </span>
              {cardMasteryStatus === 'mastered' && (
                <span style={styles.masteredBadge}>⭐ Mastered</span>
              )}
              {cardMasteryStatus === 'practice' && (
                <span style={styles.practiceBadge}>🔁 Practice</span>
              )}
            </div>

            {hasDistinctPhoneme ? (
              <button
                type="button"
                style={styles.vowelButton}
                onClick={(e) => {
                  e.stopPropagation();
                  playVoice(currentCard.tts_phrase, currentCard.word, 'phoneme');
                }}
                title="Tap to hear vowel sound"
                aria-label={`Hear sound for ${currentCard.vowel_text}`}
              >
                <span>{currentCard.vowel_text}</span>
                <span style={styles.vowelAudioHint}>🔊</span>
              </button>
            ) : (
              <h2 style={styles.vowel}>{currentCard.vowel_text}</h2>
            )}

            <p style={styles.word}>
              {renderBlendedWord(currentCard.word, currentCard.vowel_text)}
            </p>

            <button type="button" style={styles.audioButton}>
              {isVerifying
                ? '⏳ Checking spelling...'
                : isLoadingAudio
                  ? '⏳ Loading audio...'
                  : '🔊 Tap to Hear'}
            </button>

            {audioError && (
              <div role="alert" style={styles.audioError}>
                {audioError}
              </div>
            )}

            {pendingSaveCard && pendingSaveCard.id === currentCard.id && (
              <div
                style={styles.savePrompt}
                onClick={(e) => e.stopPropagation()}
                role="region"
                aria-label="Save custom word"
              >
                <p style={styles.savePromptText}>
                  Great job! &quot;{pendingSaveCard.word}&quot; is spelled correctly. Save
                  it to Liam&apos;s flashcards?
                </p>
                <div style={styles.savePromptActions}>
                  <button
                    type="button"
                    style={styles.saveConfirmButton}
                    onClick={handleSavePendingCard}
                    disabled={isSavingCard}
                  >
                    {isSavingCard ? 'Saving...' : 'Save Word'}
                  </button>
                  <button
                    type="button"
                    style={styles.saveDismissButton}
                    onClick={handleDismissPendingCard}
                    disabled={isSavingCard}
                  >
                    Not Now
                  </button>
                </div>
              </div>
            )}
          </div>

          <div style={styles.masteryRow}>
            <button
              type="button"
              style={{
                ...styles.masteryButton,
                backgroundColor:
                  cardMasteryStatus === 'mastered' ? '#16A34A' : '#DCFCE7',
                color: cardMasteryStatus === 'mastered' ? '#ffffff' : '#166534',
                borderColor: cardMasteryStatus === 'mastered' ? '#16A34A' : '#86EFAC',
              }}
              onClick={() => toggleMastery(currentCard, 'mastered')}
            >
              ⭐ Got It!
            </button>
            <button
              type="button"
              style={{
                ...styles.masteryButton,
                backgroundColor:
                  cardMasteryStatus === 'practice' ? '#D97706' : '#FEF3C7',
                color: cardMasteryStatus === 'practice' ? '#ffffff' : '#92400E',
                borderColor: cardMasteryStatus === 'practice' ? '#D97706' : '#FCD34D',
              }}
              onClick={() => toggleMastery(currentCard, 'practice')}
            >
              🔁 Practice Again
            </button>
          </div>

          <div style={styles.controls}>
            <button type="button" style={styles.navButton} onClick={prevCard}>
              Back
            </button>
            <span style={styles.counter}>
              {safeIndex + 1} / {visibleCards.length}
            </span>
            <button type="button" style={styles.navButton} onClick={nextCard}>
              Next
            </button>
          </div>

          <p style={styles.shortcutHint}>
            Tip: Swipe card or use ← / → keys to switch cards, Space to hear
          </p>
        </>
      )}
    </div>
  );
};

const styles = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    fontFamily: 'sans-serif',
    padding: '2rem',
    maxWidth: '900px',
    margin: '0 auto',
    boxSizing: 'border-box',
  },
  header: {
    fontSize: '3rem',
    color: '#333333',
    marginBottom: '1rem',
    marginTop: 0,
    textAlign: 'center',
  },
  toast: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '1rem',
    width: '100%',
    maxWidth: '800px',
    padding: '0.85rem 1.25rem',
    borderRadius: '12px',
    marginBottom: '1rem',
    fontSize: '1.05rem',
    fontWeight: 'bold',
    boxSizing: 'border-box',
  },
  toastSuccess: {
    backgroundColor: '#DCFCE7',
    color: '#166534',
    border: '2px solid #86EFAC',
  },
  toastError: {
    backgroundColor: '#FEE2E2',
    color: '#991B1B',
    border: '2px solid #FCA5A5',
  },
  toastInfo: {
    backgroundColor: '#DBEAFE',
    color: '#1E40AF',
    border: '2px solid #93C5FD',
  },
  toastClose: {
    border: 'none',
    background: 'transparent',
    fontSize: '1.5rem',
    lineHeight: 1,
    cursor: 'pointer',
    color: 'inherit',
    padding: '0 0.25rem',
  },
  offlineBanner: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '1rem',
    flexWrap: 'wrap',
    width: '100%',
    maxWidth: '800px',
    padding: '0.65rem 1rem',
    borderRadius: '12px',
    backgroundColor: '#FEF3C7',
    color: '#92400E',
    border: '2px solid #FCD34D',
    marginBottom: '1rem',
    fontSize: '1rem',
    fontWeight: 'bold',
    boxSizing: 'border-box',
  },
  offlineRetryButton: {
    border: 'none',
    backgroundColor: '#D97706',
    color: 'white',
    borderRadius: '8px',
    padding: '0.4rem 0.9rem',
    fontSize: '0.95rem',
    fontWeight: 'bold',
    cursor: 'pointer',
  },
  toolbar: {
    display: 'flex',
    gap: '1rem',
    marginBottom: '1rem',
    alignItems: 'center',
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
  searchWrapper: {
    position: 'relative',
  },
  searchContainer: {
    display: 'flex',
    gap: '0.5rem',
  },
  searchInput: {
    fontSize: '1.1rem',
    padding: '10px 12px',
    borderRadius: '12px',
    border: '2px solid #ccc',
    width: '220px',
    outline: 'none',
  },
  suggestionsMenu: {
    position: 'absolute',
    top: 'calc(100% + 6px)',
    left: 0,
    right: 0,
    backgroundColor: '#ffffff',
    border: '2px solid #4A90E2',
    borderRadius: '12px',
    boxShadow: '0 8px 20px rgba(0,0,0,0.15)',
    zIndex: 20,
    maxHeight: '300px',
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
  },
  suggestionItem: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '0.75rem',
    width: '100%',
    textAlign: 'left',
    padding: '0.65rem 0.9rem',
    border: 'none',
    borderBottom: '1px solid #E5E7EB',
    backgroundColor: '#ffffff',
    cursor: 'pointer',
    fontSize: '1.05rem',
  },
  suggestionWord: {
    fontWeight: 'bold',
    color: '#1F2937',
  },
  suggestionMeta: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.4rem',
  },
  suggestionVowel: {
    backgroundColor: '#FCE7F3',
    color: '#BE185D',
    borderRadius: '8px',
    padding: '0.15rem 0.45rem',
    fontSize: '0.85rem',
    fontWeight: 'bold',
  },
  suggestionCategory: {
    color: '#6B7280',
    fontSize: '0.75rem',
  },
  suggestionAdd: {
    color: '#2563EB',
    fontWeight: 'bold',
    borderBottom: 'none',
  },
  toolButton: {
    fontSize: '1.05rem',
    padding: '10px 18px',
    borderRadius: '12px',
    border: 'none',
    backgroundColor: '#6C757D',
    color: 'white',
    cursor: 'pointer',
    fontWeight: 'bold',
  },
  filterBar: {
    display: 'flex',
    gap: '0.75rem',
    marginBottom: '1rem',
    alignItems: 'center',
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
  filterSelect: {
    fontSize: '1rem',
    padding: '8px 12px',
    borderRadius: '12px',
    border: '2px solid #D1D5DB',
    backgroundColor: '#ffffff',
    color: '#374151',
    cursor: 'pointer',
  },
  filterButton: {
    fontSize: '0.95rem',
    padding: '8px 14px',
    borderRadius: '12px',
    border: '2px solid transparent',
    cursor: 'pointer',
    fontWeight: 'bold',
  },
  clearFilterButton: {
    fontSize: '0.95rem',
    padding: '8px 14px',
    borderRadius: '12px',
    border: '2px solid #D1D5DB',
    backgroundColor: '#F9FAFB',
    color: '#374151',
    cursor: 'pointer',
    fontWeight: 'bold',
  },
  progressSection: {
    width: '100%',
    maxWidth: '800px',
    marginBottom: '1.25rem',
  },
  progressHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '0.35rem',
    flexWrap: 'wrap',
    gap: '0.5rem',
  },
  progressText: {
    fontSize: '1rem',
    fontWeight: 'bold',
    color: '#374151',
  },
  progressTrack: {
    width: '100%',
    height: '12px',
    backgroundColor: '#E5E7EB',
    borderRadius: '999px',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#16A34A',
    borderRadius: '999px',
    transition: 'width 0.3s ease',
  },
  resetLinkButton: {
    border: 'none',
    background: 'transparent',
    color: '#6B7280',
    fontSize: '0.9rem',
    textDecoration: 'underline',
    cursor: 'pointer',
    padding: 0,
  },
  resetConfirmGroup: {
    display: 'inline-flex',
    gap: '0.5rem',
  },
  resetConfirmButton: {
    border: 'none',
    backgroundColor: '#DC2626',
    color: 'white',
    borderRadius: '8px',
    padding: '0.25rem 0.65rem',
    fontSize: '0.85rem',
    fontWeight: 'bold',
    cursor: 'pointer',
  },
  resetCancelButton: {
    border: '1px solid #D1D5DB',
    backgroundColor: '#ffffff',
    color: '#374151',
    borderRadius: '8px',
    padding: '0.25rem 0.65rem',
    fontSize: '0.85rem',
    cursor: 'pointer',
  },
  card: {
    backgroundColor: '#ffffff',
    border: '4px solid #4A90E2',
    borderRadius: '24px',
    padding: '2.5rem 2rem 3rem',
    textAlign: 'center',
    width: '100%',
    maxWidth: '800px',
    boxSizing: 'border-box',
    boxShadow: '0 8px 16px rgba(0,0,0,0.1)',
    cursor: 'pointer',
    marginBottom: '1.5rem',
  },
  cardBadges: {
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    gap: '0.5rem',
    flexWrap: 'wrap',
    marginBottom: '1rem',
  },
  categoryBadge: {
    backgroundColor: '#EFF6FF',
    color: '#1D4ED8',
    border: '1px solid #BFDBFE',
    borderRadius: '999px',
    padding: '0.25rem 0.85rem',
    fontSize: '0.9rem',
    fontWeight: 'bold',
  },
  masteredBadge: {
    backgroundColor: '#DCFCE7',
    color: '#166534',
    border: '1px solid #86EFAC',
    borderRadius: '999px',
    padding: '0.25rem 0.75rem',
    fontSize: '0.85rem',
    fontWeight: 'bold',
  },
  practiceBadge: {
    backgroundColor: '#FEF3C7',
    color: '#92400E',
    border: '1px solid #FCD34D',
    borderRadius: '999px',
    padding: '0.25rem 0.75rem',
    fontSize: '0.85rem',
    fontWeight: 'bold',
  },
  vowel: {
    fontSize: '3rem',
    color: '#E94E77',
    margin: '0 0 1rem 0',
  },
  vowelButton: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.45rem',
    fontSize: '2.75rem',
    fontWeight: 'bold',
    color: '#E94E77',
    backgroundColor: '#FFF1F2',
    border: '2px solid #FECDD3',
    borderRadius: '16px',
    padding: '0.2rem 1rem',
    margin: '0 0 1rem 0',
    cursor: 'pointer',
  },
  vowelAudioHint: {
    fontSize: '1.25rem',
  },
  word: {
    fontSize: '4rem',
    color: '#333333',
    margin: '0 0 2rem 0',
  },
  audioButton: {
    fontSize: '1.5rem',
    padding: '10px 20px',
    borderRadius: '12px',
    border: 'none',
    backgroundColor: '#F3F4F6',
    pointerEvents: 'none',
  },
  audioError: {
    color: '#B91C1C',
    fontSize: '1.1rem',
    marginTop: '1rem',
    fontWeight: 'bold',
  },
  savePrompt: {
    marginTop: '1.5rem',
    padding: '1rem 1.25rem',
    borderRadius: '16px',
    backgroundColor: '#EFF6FF',
    border: '2px solid #93C5FD',
    cursor: 'default',
  },
  savePromptText: {
    margin: '0 0 0.85rem 0',
    fontSize: '1.1rem',
    color: '#1E3A8A',
    fontWeight: 'bold',
  },
  savePromptActions: {
    display: 'flex',
    justifyContent: 'center',
    gap: '0.75rem',
    flexWrap: 'wrap',
  },
  saveConfirmButton: {
    fontSize: '1rem',
    fontWeight: 'bold',
    padding: '0.6rem 1.25rem',
    borderRadius: '10px',
    border: 'none',
    backgroundColor: '#16A34A',
    color: 'white',
    cursor: 'pointer',
  },
  saveDismissButton: {
    fontSize: '1rem',
    fontWeight: 'bold',
    padding: '0.6rem 1.25rem',
    borderRadius: '10px',
    border: '2px solid #CBD5E1',
    backgroundColor: '#ffffff',
    color: '#334155',
    cursor: 'pointer',
  },
  emptyFilterText: {
    fontSize: '1.6rem',
    color: '#374151',
    margin: '1rem 0 1.5rem',
  },
  masteryRow: {
    display: 'flex',
    gap: '1rem',
    marginBottom: '1.5rem',
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
  masteryButton: {
    fontSize: '1.15rem',
    fontWeight: 'bold',
    padding: '0.65rem 1.4rem',
    borderRadius: '12px',
    border: '2px solid transparent',
    cursor: 'pointer',
  },
  controls: {
    display: 'flex',
    alignItems: 'center',
    gap: '2rem',
  },
  navButton: {
    fontSize: '1.5rem',
    padding: '15px 30px',
    borderRadius: '12px',
    border: 'none',
    backgroundColor: '#4A90E2',
    color: 'white',
    cursor: 'pointer',
  },
  counter: {
    fontSize: '1.5rem',
    fontWeight: 'bold',
  },
  shortcutHint: {
    fontSize: '0.9rem',
    color: '#6B7280',
    marginTop: '1rem',
    textAlign: 'center',
  },
  message: {
    fontSize: '2rem',
    textAlign: 'center',
    padding: '3rem',
    fontFamily: 'sans-serif',
  },
};

export default PhonicsFlashcards;
