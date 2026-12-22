import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  extractPhonemeText,
  buildSpeechInput,
  getCardMasteryKey,
  getOrderedVisibleCards,
  findMatchingCards,
  shuffleArray,
} from './utils/phonics';
import {
  MASTERY_STORAGE_KEY,
  CARDS_CACHE_STORAGE_KEY,
  readStorageJson,
  writeStorageJson,
} from './utils/storage';
import {
  isPocketBaseConfigured,
  fetchFlashcards,
  createCustomFlashcard,
} from './services/pocketbase';
import { verifyWordSpelling } from './services/dictionary';
import { fetchSpeechBlob } from './services/tts';
import Toolbar from './components/Toolbar';
import FilterBar from './components/FilterBar';
import ProgressBar from './components/ProgressBar';
import Flashcard from './components/Flashcard';
import NavigationControls from './components/NavigationControls';
import './PhonicsFlashcards.css';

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

    if (!isPocketBaseConfigured()) {
      setError('Missing VITE_POCKETBASE_URL configuration. See .env.example.');
      setIsLoading(false);
      return;
    }

    try {
      const records = await fetchFlashcards();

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
        const audioBlob = await fetchSpeechBlob(textToSpeak, { signal: controller.signal });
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

    try {
      const result = await verifyWordSpelling(card.word);
      if (verifyRequestIdRef.current !== requestId) return;

      if (result.status !== 'valid') {
        setIsVerifying(false);

        if (result.status === 'missing_config') {
          showToast('error', 'Missing VITE_DICT_API_URL configuration.');
        } else if (result.status === 'not_found') {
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

    if (!isPocketBaseConfigured()) {
      showToast('error', 'Missing VITE_POCKETBASE_URL configuration.');
      setAllCards((prev) =>
        prev.map((c) => (c.id === card.id ? { ...c, prompted: true } : c))
      );
      setPendingSaveCard(null);
      return;
    }

    setIsSavingCard(true);
    try {
      const savedRecord = await createCustomFlashcard(card);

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

  const liveAnnouncement =
    isVerifying && currentCard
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

      <Toolbar
        isShuffled={isShuffled}
        onToggleShuffle={toggleShuffle}
        audioMode={audioMode}
        onToggleAudioMode={() =>
          setAudioMode((prev) => (prev === 'word' ? 'sound-and-word' : 'word'))
        }
        searchTerm={searchTerm}
        onSearchChange={(e) => {
          setSearchTerm(e.target.value);
          setIsSearchOpen(true);
        }}
        onSearchFocus={() => setIsSearchOpen(true)}
        onSearchClose={() => setIsSearchOpen(false)}
        onJump={jumpToItem}
        showSuggestions={showSuggestions}
        searchSuggestions={searchSuggestions}
        currentCardId={currentCard?.id}
        onSelectCard={selectCard}
        hasExactWordMatch={hasExactWordMatch}
        normalizedSearch={normalizedSearch}
        onCreateDynamicCard={createDynamicCard}
        searchWrapperRef={searchWrapperRef}
      />

      <FilterBar
        categories={categories}
        selectedCategory={selectedCategory}
        onCategoryChange={handleCategoryChange}
        vowels={vowels}
        selectedVowel={selectedVowel}
        onVowelChange={handleVowelChange}
        practiceCount={practiceCount}
        practiceOnly={practiceOnly}
        onTogglePracticeOnly={handleTogglePracticeOnly}
        hasActiveFilter={hasActiveFilter}
        onClearFilters={clearFilters}
      />

      <ProgressBar
        masteredCount={masteredCount}
        practiceCount={practiceCount}
        totalCount={allCards.length}
        progressPercent={progressPercent}
        confirmingReset={confirmingReset}
        onStartReset={() => setConfirmingReset(true)}
        onConfirmReset={handleResetProgress}
        onCancelReset={() => setConfirmingReset(false)}
      />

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
          <Flashcard
            card={currentCard}
            cardMasteryStatus={cardMasteryStatus}
            hasDistinctPhoneme={hasDistinctPhoneme}
            isBlending={isBlending}
            isVerifying={isVerifying}
            isLoadingAudio={isLoadingAudio}
            audioError={audioError}
            pendingSaveCard={pendingSaveCard}
            isSavingCard={isSavingCard}
            onPlayPhoneme={() =>
              playVoice(currentCard.tts_phrase, currentCard.word, 'phoneme')
            }
            onTapToHear={handleTapToHear}
            onSavePendingCard={handleSavePendingCard}
            onDismissPendingCard={handleDismissPendingCard}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
          />

          <NavigationControls
            cardMasteryStatus={cardMasteryStatus}
            onToggleMastered={() => toggleMastery(currentCard, 'mastered')}
            onTogglePractice={() => toggleMastery(currentCard, 'practice')}
            onPrev={prevCard}
            onNext={nextCard}
            currentIndex={safeIndex}
            totalCount={visibleCards.length}
          />
        </>
      )}
    </main>
  );
};

export default PhonicsFlashcards;
