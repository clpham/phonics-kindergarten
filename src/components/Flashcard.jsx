import React from 'react';
import { escapeRegExp, splitPhonicsChunks } from '../utils/phonics';

function renderBlendedWord(word, targetVowel, isBlending) {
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
}

const Flashcard = ({
  card,
  cardMasteryStatus,
  hasDistinctPhoneme,
  isBlending,
  isVerifying,
  isLoadingAudio,
  audioError,
  pendingSaveCard,
  isSavingCard,
  onPlayPhoneme,
  onTapToHear,
  onSavePendingCard,
  onDismissPendingCard,
  onTouchStart,
  onTouchEnd,
}) => (
  <section
    className="pf-card"
    aria-label="Flashcard"
    onTouchStart={onTouchStart}
    onTouchEnd={onTouchEnd}
  >
    <div className="pf-card-badges">
      <span className="pf-category-badge">{card.category || 'Phonics'}</span>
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
        onClick={onPlayPhoneme}
        title="Tap to hear vowel sound"
        aria-label={`Hear sound for ${card.vowel_text}`}
      >
        <span>{card.vowel_text}</span>
        <span className="pf-vowel-audio-hint" aria-hidden="true">
          🔊
        </span>
      </button>
    ) : (
      <h2 className="pf-vowel">{card.vowel_text}</h2>
    )}

    <button
      type="button"
      className="pf-word-trigger"
      onClick={onTapToHear}
      aria-busy={isVerifying || isLoadingAudio}
      aria-label={`Hear word ${card.word}`}
    >
      <span className="pf-word">
        {renderBlendedWord(card.word, card.vowel_text, isBlending)}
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

    {pendingSaveCard && pendingSaveCard.id === card.id && (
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
            onClick={onSavePendingCard}
            disabled={isSavingCard}
          >
            {isSavingCard ? 'Saving...' : 'Save Word'}
          </button>
          <button
            type="button"
            className="pf-btn pf-save-dismiss-btn"
            onClick={onDismissPendingCard}
            disabled={isSavingCard}
          >
            Not Now
          </button>
        </div>
      </div>
    )}
  </section>
);

export default Flashcard;
