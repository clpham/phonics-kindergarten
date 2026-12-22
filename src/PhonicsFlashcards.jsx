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
import './PhonicsFlashcards.css';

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
  const showSuggestions = Boolean(isSearchOpen && normalizedSearch.length > 0);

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
          writeStorageJson(
            CARDS_CACHE_STORAGE_KEY,
            replaced.filter((c) => !String(c.id).startsWith('dynamic-'))
          );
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
        renderedChunk = parts.map((part, i) =>
          part.toLowerCase() === targetLower ? (
            <span key={i} className="pf-chunk-vowel">
              {part}
            </span>
          ) : (
            <React.Fragment key={i}>{part}</React.Fragment>
          )
        );
      }

      return (
        <span
          key={index}
          className={`pf-chunk${isBlending ? ' pf-chunk--blending' : ''}`}
        >
          {renderedChunk}
        </span>
      );
    });
  };

  if (isLoading) {
    return (
      <main className="pf-container">
        <div className="pf-message" role="status">
          Loading flashcards...
        </div>
      </main>
    );
  }

  if (error) {
    return (
      <main className="pf-container">
        <div className="pf-message">
          <div className="pf-error-text" role="alert">
            {error}
          </div>
          <button type="button" className="pf-btn pf-nav-btn" onClick={loadCards}>
            Retry
          </button>
        </div>
      </main>
    );
  }

  if (allCards.length === 0) {
    return (
      <main className="pf-container">
        <div className="pf-message">
          <div className="pf-empty-text">No flashcards found.</div>
          <button type="button" className="pf-btn pf-nav-btn" onClick={loadCards}>
            Retry
          </button>
        </div>
      </main>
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

  const liveAnnouncement = isVerifying && currentCard
    ? `Checking spelling for ${currentCard.word}`
    : isLoadingAudio && currentCard
      ? `Loading audio for ${currentCard.word}`
      : currentCard
        ? `Card ${safeIndex + 1} of ${visibleCards.length}: ${currentCard.word}`
        : 'No flashcards match the current filter';

  return (
    <main className="pf-container">
      <div className="pf-sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      <h1 className="pf-header">Flash Card</h1>

      {toast && (
        <div
          role={toast.type === 'error' ? 'alert' : 'status'}
          className={`pf-toast pf-toast--${toast.type}`}
        >
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={dismissToast}
            aria-label="Dismiss notification"
            className="pf-toast-close"
          >
            ×
          </button>
        </div>
      )}

      {isOffline && (
        <div role="status" className="pf-offline-banner">
          <span>Offline mode — showing saved flashcards.</span>
          <button
            type="button"
            className="pf-btn pf-offline-retry-btn"
            onClick={loadCards}
          >
            Retry
          </button>
        </div>
      )}

      {/* Primary Toolbar */}
      <div className="pf-toolbar">
        <button
          type="button"
          className={`pf-btn pf-tool-btn${isShuffled ? ' pf-tool-btn--active' : ''}`}
          aria-pressed={isShuffled}
          onClick={toggleShuffle}
        >
          {isShuffled ? 'Default Order' : 'Shuffle Cards'}
        </button>

        <button
          type="button"
          className={`pf-btn pf-tool-btn${audioMode === 'sound-and-word' ? ' pf-tool-btn--active' : ''}`}
          aria-pressed={audioMode === 'sound-and-word'}
          onClick={() =>
            setAudioMode((prev) => (prev === 'word' ? 'sound-and-word' : 'word'))
          }
        >
          {audioMode === 'sound-and-word' ? '🗣️ Sound + Word' : '🔊 Word Only'}
        </button>

        <div ref={searchWrapperRef} className="pf-search-wrapper">
          <div className="pf-search-container">
            <input
              className="pf-input pf-search-input"
              type="text"
              role="combobox"
              aria-expanded={showSuggestions}
              aria-controls="pf-search-listbox"
              aria-autocomplete="list"
              aria-label="Search flashcards"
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
            />
            <button type="button" className="pf-btn pf-tool-btn" onClick={jumpToItem}>
              Jump
            </button>
          </div>

          {showSuggestions && (
            <div
              id="pf-search-listbox"
              className="pf-suggestions-menu"
              role="listbox"
              aria-label="Search suggestions"
            >
              {searchSuggestions.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  role="option"
                  aria-selected={currentCard?.id === card.id}
                  className="pf-suggestion-item"
                  onClick={() => selectCard(card)}
                >
                  <span className="pf-suggestion-word">{card.word}</span>
                  <span className="pf-suggestion-meta">
                    <span className="pf-suggestion-vowel">{card.vowel_text}</span>
                    {card.category && (
                      <span className="pf-suggestion-category">{card.category}</span>
                    )}
                  </span>
                </button>
              ))}

              {!hasExactWordMatch && /[a-z]/i.test(normalizedSearch) && (
                <button
                  type="button"
                  className="pf-suggestion-item pf-suggestion-add"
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
      <div className="pf-filter-bar">
        <select
          className="pf-select pf-filter-select"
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
          className="pf-select pf-filter-select"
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
            className={`pf-btn pf-filter-btn${practiceOnly ? ' pf-filter-btn--active' : ''}`}
            aria-pressed={practiceOnly}
            onClick={handleTogglePracticeOnly}
          >
            🔁 Practice Again ({practiceCount})
          </button>
        )}

        {hasActiveFilter && (
          <button
            type="button"
            className="pf-btn pf-clear-filter-btn"
            onClick={clearFilters}
          >
            Clear Filters
          </button>
        )}
      </div>

      {/* Progress Bar */}
      <div className="pf-progress-section">
        <div className="pf-progress-header">
          <span className="pf-progress-text">
            ⭐ {masteredCount} / {allCards.length} Mastered
          </span>
          {masteredCount > 0 || practiceCount > 0 ? (
            confirmingReset ? (
              <span className="pf-reset-confirm-group">
                <button
                  type="button"
                  className="pf-btn pf-reset-confirm-btn"
                  onClick={handleResetProgress}
                >
                  Confirm Reset
                </button>
                <button
                  type="button"
                  className="pf-btn pf-reset-cancel-btn"
                  onClick={() => setConfirmingReset(false)}
                >
                  Cancel
                </button>
              </span>
            ) : (
              <button
                type="button"
                className="pf-reset-link"
                onClick={() => setConfirmingReset(true)}
              >
                Reset Progress
              </button>
            )
          ) : null}
        </div>
        <div
          className="pf-progress-track"
          role="progressbar"
          aria-valuenow={progressPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Flashcard mastery progress"
        >
          <div className="pf-progress-fill" style={{ width: `${progressPercent}%` }} />
        </div>
      </div>

      {/* Active Card or Empty Filter State */}
      {!currentCard ? (
        <section className="pf-card" aria-label="Empty filter message">
          <p className="pf-empty-filter-text">
            {practiceOnly
              ? '🎉 All caught up! No cards left to practice.'
              : 'No flashcards match the current filter.'}
          </p>
          <button type="button" className="pf-btn pf-nav-btn" onClick={clearFilters}>
            Show All Cards
          </button>
        </section>
      ) : (
        <>
          <section
            className="pf-card"
            aria-label="Flashcard"
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
          >
            <div className="pf-card-badges">
              <span className="pf-category-badge">
                {currentCard.category || 'Phonics'}
              </span>
              {cardMasteryStatus === 'mastered' && (
                <span className="pf-mastered-badge">⭐ Mastered</span>
              )}
              {cardMasteryStatus === 'practice' && (
                <span className="pf-practice-badge">🔁 Practice</span>
              )}
            </div>

            {hasDistinctPhoneme ? (
              <button
                type="button"
                className="pf-vowel-btn"
                onClick={() => playVoice(currentCard.tts_phrase, currentCard.word, 'phoneme')}
                title="Tap to hear vowel sound"
                aria-label={`Hear sound for ${currentCard.vowel_text}`}
              >
                <span>{currentCard.vowel_text}</span>
                <span className="pf-vowel-audio-hint" aria-hidden="true">
                  🔊
                </span>
              </button>
            ) : (
              <h2 className="pf-vowel">{currentCard.vowel_text}</h2>
            )}

            <button
              type="button"
              className="pf-word-trigger"
              onClick={handleTapToHear}
              aria-busy={isVerifying || isLoadingAudio}
              aria-label={`Hear word ${currentCard.word}`}
            >
              <span className="pf-word">
                {renderBlendedWord(currentCard.word, currentCard.vowel_text)}
              </span>
              <span className="pf-audio-pill">
                {isVerifying
                  ? '⏳ Checking spelling...'
                  : isLoadingAudio
                    ? '⏳ Loading audio...'
                    : '🔊 Tap to Hear'}
              </span>
            </button>

            {audioError && (
              <div role="alert" className="pf-audio-error">
                {audioError}
              </div>
            )}

            {pendingSaveCard && pendingSaveCard.id === currentCard.id && (
              <div
                className="pf-save-prompt"
                role="region"
                aria-label="Save custom word"
              >
                <p className="pf-save-prompt-text">
                  Great job! &quot;{pendingSaveCard.word}&quot; is spelled correctly. Save
                  it to Liam&apos;s flashcards?
                </p>
                <div className="pf-save-prompt-actions">
                  <button
                    type="button"
                    className="pf-btn pf-save-confirm-btn"
                    onClick={handleSavePendingCard}
                    disabled={isSavingCard}
                  >
                    {isSavingCard ? 'Saving...' : 'Save Word'}
                  </button>
                  <button
                    type="button"
                    className="pf-btn pf-save-dismiss-btn"
                    onClick={handleDismissPendingCard}
                    disabled={isSavingCard}
                  >
                    Not Now
                  </button>
                </div>
              </div>
            )}
          </section>

          <div className="pf-mastery-row">
            <button
              type="button"
              className={`pf-btn pf-mastery-btn ${
                cardMasteryStatus === 'mastered'
                  ? 'pf-mastery-btn--gotit-active'
                  : 'pf-mastery-btn--gotit'
              }`}
              aria-pressed={cardMasteryStatus === 'mastered'}
              onClick={() => toggleMastery(currentCard, 'mastered')}
            >
              ⭐ Got It!
            </button>
            <button
              type="button"
              className={`pf-btn pf-mastery-btn ${
                cardMasteryStatus === 'practice'
                  ? 'pf-mastery-btn--practice-active'
                  : 'pf-mastery-btn--practice'
              }`}
              aria-pressed={cardMasteryStatus === 'practice'}
              onClick={() => toggleMastery(currentCard, 'practice')}
            >
              🔁 Practice Again
            </button>
          </div>

          <div className="pf-controls">
            <button type="button" className="pf-btn pf-nav-btn" onClick={prevCard}>
              Back
            </button>
            <span className="pf-counter">
              {safeIndex + 1} / {visibleCards.length}
            </span>
            <button type="button" className="pf-btn pf-nav-btn" onClick={nextCard}>
              Next
            </button>
          </div>

          <p className="pf-shortcut-hint">
            Tip: Swipe card or use ← / → keys to switch cards, Space to hear
          </p>
        </>
      )}
    </main>
  );
};

export default PhonicsFlashcards;
