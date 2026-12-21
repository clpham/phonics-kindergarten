import React, { useState, useEffect, useRef, useCallback } from 'react';
import PocketBase from 'pocketbase';
import { config } from './config';
import {
  escapeRegExp,
  extractSpeechText,
  splitPhonicsChunks,
  shuffleArray,
} from './utils/phonics';

const pb = config.pocketbaseUrl ? new PocketBase(config.pocketbaseUrl) : null;

const PhonicsFlashcards = () => {
  const [originalCards, setOriginalCards] = useState([]);
  const [cards, setCards] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isBlending, setIsBlending] = useState(false);
  
  // New states for the requested features
  const [isShuffled, setIsShuffled] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  const [isVerifying, setIsVerifying] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [audioError, setAudioError] = useState(null);

  const audioRef = useRef(null);
  const audioCacheRef = useRef(new Map());
  const blendTimerRef = useRef(null);
  const ttsAbortRef = useRef(null);
  const verifyRequestIdRef = useRef(0);
  const confirmTimerRef = useRef(null);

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
    if (confirmTimerRef.current) {
      clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = null;
    }
    stopCurrentAudio();
    setIsVerifying(false);
    setAudioError(null);
  }, [stopCurrentAudio]);

  useEffect(() => {
    const cache = audioCacheRef.current;
    return () => {
      verifyRequestIdRef.current += 1;
      if (confirmTimerRef.current) {
        clearTimeout(confirmTimerRef.current);
        confirmTimerRef.current = null;
      }
      stopCurrentAudio();
      cache.forEach((url) => URL.revokeObjectURL(url));
      cache.clear();
    };
  }, [stopCurrentAudio]);

  useEffect(() => {
    if (!pb) {
      setError('Missing REACT_APP_POCKETBASE_URL configuration. See .env.example.');
      setIsLoading(false);
      return;
    }

    const fetchCards = async () => {
      try {
        const records = await pb.collection('phonics_flashcards').getFullList({
          sort: 'category,vowel_text',
        });

        setOriginalCards(records);
        setCards(records);
        setIsLoading(false);
      } catch (err) {
        if (err?.isAbort) return;
        console.error("Error fetching flashcards:", err);
        setError("Failed to load flashcards. Please check your connection to the backend.");
        setIsLoading(false);
      }
    };

    fetchCards();
  }, []);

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

  const playAudioUrl = useCallback(async (url) => {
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
  }, [triggerBlend]);

  const playVoice = async (phrase, fallbackWord = '') => {
    const textToSpeak = extractSpeechText(phrase, fallbackWord);
    if (!textToSpeak) return;

    stopCurrentAudio();
    setAudioError(null);

    if (audioCacheRef.current.has(textToSpeak)) {
      try {
        await playAudioUrl(audioCacheRef.current.get(textToSpeak));
      } catch (err) {
        console.error("Failed to replay cached audio:", err);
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
          input: textToSpeak + '.',
          voice: 'af_bella(2)+af_sarah(1)+am_michael(1)', // Default Kokoro voice; adjust as needed (e.g., af_bella, am_adam)
          response_format: 'mp3',
          speed: 1.00 // Must be >= 1.00
        })
      });

      if (!response.ok) {
        if (response.status === 422) {
          const errorDetail = await response.json();
          console.error("422 Validation Error details:", JSON.stringify(errorDetail, null, 2));
        }

        throw new Error(`Kokoro TTS server error: ${response.status}`);
      }

      // Convert the response stream to a blob and cache its object URL for replay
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

      console.error("Failed to fetch audio from Kokoro:", err);

      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          const utterance = new SpeechSynthesisUtterance(textToSpeak);
          triggerBlend();
          window.speechSynthesis.speak(utterance);
          return;
        } catch (fallbackErr) {
          console.error("Web Speech API fallback failed:", fallbackErr);
        }
      }

      setAudioError('Could not play audio. Please check your TTS connection.');
    }
  };

  const handleTapToHear = async () => {
    const safeIdx = cards.length > 0 ? Math.min(currentIndex, cards.length - 1) : 0;
    const card = cards[safeIdx];
    if (!card || isVerifying) return;

    // If it's a database card, OR a dynamic card that was already checked and prompted
    if (!String(card.id).startsWith('dynamic-') || card.prompted) {
      playVoice(card.tts_phrase, card.word);
      return;
    }

    const requestId = ++verifyRequestIdRef.current;
    setIsVerifying(true);
    setAudioError(null);

    // Step 1: Verify the spelling
    if (!config.dictApiUrl) {
      setIsVerifying(false);
      alert('Missing REACT_APP_DICT_API_URL configuration.');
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
          alert(`Oops! "${card.word}" doesn't look like a real word. Try checking the spelling!`);
          const nextLength = cards.filter((c) => c.id !== card.id).length;
          setCards((prevCards) => prevCards.filter((c) => c.id !== card.id));
          setCurrentIndex((prevIndex) => {
            if (nextLength === 0) return 0;
            return Math.min(prevIndex > 0 ? prevIndex - 1 : 0, nextLength - 1);
          });
        } else {
          alert('The spelling checker had an error. Please try again.');
        }
        return;
      }
    } catch (err) {
      if (verifyRequestIdRef.current !== requestId) return;
      console.error("Dictionary API Error:", err);
      setIsVerifying(false);
      alert("Network error while checking the spelling. Please try again.");
      return;
    }

    // Step 2: Spelling is correct! Stop the loading indicator and play the audio
    setIsVerifying(false);
    playVoice(card.tts_phrase, card.word);

    // Step 3: Save to PocketBase (wrapped in a timeout to let the UI update first)
    if (confirmTimerRef.current) {
      clearTimeout(confirmTimerRef.current);
    }
    confirmTimerRef.current = setTimeout(async () => {
      confirmTimerRef.current = null;
      if (verifyRequestIdRef.current !== requestId) return;

      const shouldSave = window.confirm(`Great job, "${card.word}" is spelled correctly! Do you want to save it to Liam's flashcards?`);

      if (shouldSave) {
        if (!pb) {
          alert('Missing REACT_APP_POCKETBASE_URL configuration.');
          setCards((prevCards) => prevCards.map((c) => c.id === card.id ? { ...c, prompted: true } : c));
          return;
        }

        try {
          const savedRecord = await pb.collection('phonics_flashcards').create({
            word: card.word,
            vowel_text: card.vowel_text,
            tts_phrase: card.tts_phrase,
            category: 'Custom'
          });

          setCards((prevCards) => prevCards.map((c) => c.id === card.id ? savedRecord : c));
          setOriginalCards((prevCards) =>
            prevCards.some((c) => c.id === savedRecord.id) ? prevCards : [...prevCards, savedRecord]
          );

          alert("Word saved successfully!");
        } catch (dbError) {
          console.error("Database save error:", dbError);
          alert("The spelling is correct, but there was an error saving it to PocketBase.");

          // Mark as prompted even if the save fails so it doesn't loop
          setCards((prevCards) => prevCards.map((c) => c.id === card.id ? { ...c, prompted: true } : c));
        }
      } else {
        // User clicked cancel. Mark the card so it only plays audio on future taps.
        setCards((prevCards) => prevCards.map((c) => c.id === card.id ? { ...c, prompted: true } : c));
      }
    }, 100);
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
      // Check if this specific chunk contains Liam's target irregular vowel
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
            // Bounces and spreads the chunks apart, rather than just the vowel
            transform: isBlending ? 'scale(1.2) translateY(-8px)' : 'scale(1)',
            margin: isBlending ? '0 15px' : '0',
            transition: 'all 0.6s cubic-bezier(0.68, -0.55, 0.265, 1.55)',
            borderBottom: isBlending ? '4px solid #4A90E2' : '4px solid transparent', // Optional: underlines the syllable chunk
            paddingBottom: '4px'
          }}
        >
          {renderedChunk}
        </span>
      );
    });
  };

  const nextCard = () => {
    resetTransientInteraction();
    setCurrentIndex((prev) => (prev + 1) % cards.length);
  };

  const prevCard = () => {
    resetTransientInteraction();
    setCurrentIndex((prev) => (prev - 1 + cards.length) % cards.length);
  };

  // Shuffle implementation using Fisher-Yates, preserving unsaved dynamic cards
  const toggleShuffle = () => {
    resetTransientInteraction();
    const dynamicCards = cards.filter((c) => String(c.id).startsWith('dynamic-'));
    const combinedCards = [...originalCards, ...dynamicCards];

    if (isShuffled) {
      setCards(combinedCards);
      setIsShuffled(false);
    } else {
      setCards(shuffleArray(combinedCards));
      setIsShuffled(true);
    }
    setCurrentIndex(0); // Reset to the first card when deck order changes
  };

  // Fast forward feature
  const jumpToItem = () => {
    const normalized = searchTerm.trim().replace(/\s+/g, ' ');
    if (!normalized) return;

    const target = normalized.toLowerCase();
    resetTransientInteraction();

    // Look for an exact match in either the whole word or the vowel text
    const index = cards.findIndex((c) =>
      c.word.toLowerCase() === target ||
      (c.vowel_text && c.vowel_text.toLowerCase() === target)
    );

    if (index !== -1) {
      setCurrentIndex(index);
      setSearchTerm('');
      return;
    }

    if (!/[a-z]/i.test(target)) {
      return;
    }

    // Create a dynamic flashcard for the new word
    const newCard = {
      id: `dynamic-${Date.now()}`,
      word: target,
      vowel_text: '⭐', // A fun indicator for Liam that this is a custom word
      tts_phrase: `${target}. ${target}.` // Formatted to work with your existing TTS isolation logic
    };

    // Append the new card to the end of the deck and jump to it
    const updatedCards = [...cards, newCard];
    setCards(updatedCards);
    setCurrentIndex(updatedCards.length - 1);
    setSearchTerm('');
  };

  if (isLoading) return <div style={styles.message}>Loading flashcards...</div>;
  if (error) return <div style={{...styles.message, color: 'red'}}>{error}</div>;
  if (cards.length === 0) return <div style={styles.message}>No flashcards found.</div>;

  const safeIndex = cards.length > 0 ? Math.min(currentIndex, cards.length - 1) : 0;
  const currentCard = cards[safeIndex];

  return (
    <div style={styles.container}>
      <h1 style={styles.header}>Flash Card</h1>
      
      {/* New Toolbar for Shuffle and Jump Features */}
      <div style={styles.toolbar}>
        <button style={styles.toolButton} onClick={toggleShuffle}>
          {isShuffled ? 'Default Order' : 'Shuffle Cards'}
        </button>
        
        <div style={styles.searchContainer}>
          <input 
            style={styles.searchInput}
            type="text" 
            value={searchTerm} 
            onChange={(e) => setSearchTerm(e.target.value)} 
            onKeyDown={(e) => e.key === 'Enter' && jumpToItem()}
            placeholder="Jump to word or vowel..."
          />
          <button style={styles.toolButton} onClick={jumpToItem}>Jump</button>
        </div>
      </div>
      
      <div style={styles.card} onClick={handleTapToHear}>
        <h2 style={styles.vowel}>{currentCard.vowel_text}</h2>
        <p style={styles.word}>
          {renderBlendedWord(currentCard.word, currentCard.vowel_text)}
        </p>
        <button style={styles.audioButton}>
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
      </div>
      
      <div style={styles.controls}>
        <button style={styles.navButton} onClick={prevCard}>Back</button>
        <span style={styles.counter}>{safeIndex + 1} / {cards.length}</span>
        <button style={styles.navButton} onClick={nextCard}>Next</button>
      </div>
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
  },
  header: {
    fontSize: '3rem',
    color: '#333333',
    marginBottom: '1rem',
    textAlign: 'center',
  },
  toolbar: {
    display: 'flex',
    gap: '2rem',
    marginBottom: '2rem',
    alignItems: 'center',
    flexWrap: 'wrap',
    justifyContent: 'center'
  },
  searchContainer: {
    display: 'flex',
    gap: '0.5rem',
  },
  searchInput: {
    fontSize: '1.2rem',
    padding: '10px',
    borderRadius: '12px',
    border: '2px solid #ccc',
    width: '220px',
    outline: 'none'
  },
  toolButton: {
    fontSize: '1.2rem',
    padding: '10px 20px',
    borderRadius: '12px',
    border: 'none',
    backgroundColor: '#6C757D',
    color: 'white',
    cursor: 'pointer',
    fontWeight: 'bold'
  },
  card: {
    backgroundColor: '#ffffff',
    border: '4px solid #4A90E2',
    borderRadius: '24px',
    padding: '4rem 2rem',
    textAlign: 'center',
    width: '100%',
    maxWidth: '800px', 
    boxSizing: 'border-box', 
    boxShadow: '0 8px 16px rgba(0,0,0,0.1)',
    cursor: 'pointer',
    marginBottom: '2rem',
  },
  vowel: {
    fontSize: '3rem',
    color: '#E94E77',
    margin: '0 0 1rem 0',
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
  message: {
    fontSize: '2rem',
    textAlign: 'center',
    padding: '3rem',
    fontFamily: 'sans-serif'
  }
};

export default PhonicsFlashcards;
