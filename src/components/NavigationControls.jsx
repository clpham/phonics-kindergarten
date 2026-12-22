import React from 'react';

const NavigationControls = ({
  cardMasteryStatus,
  onToggleMastered,
  onTogglePractice,
  onPrev,
  onNext,
  currentIndex,
  totalCount,
}) => (
  <>
    <div className="pf-mastery-row">
      <button
        type="button"
        className={`pf-btn pf-mastery-btn ${
          cardMasteryStatus === 'mastered'
            ? 'pf-mastery-btn--gotit-active'
            : 'pf-mastery-btn--gotit'
        }`}
        aria-pressed={cardMasteryStatus === 'mastered'}
        onClick={onToggleMastered}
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
        onClick={onTogglePractice}
      >
        🔁 Practice Again
      </button>
    </div>

    <div className="pf-controls">
      <button type="button" className="pf-btn pf-nav-btn" onClick={onPrev}>
        Back
      </button>
      <span className="pf-counter">
        {currentIndex + 1} / {totalCount}
      </span>
      <button type="button" className="pf-btn pf-nav-btn" onClick={onNext}>
        Next
      </button>
    </div>

    <p className="pf-shortcut-hint">
      Tip: Swipe card or use ← / → keys to switch cards, Space to hear
    </p>
  </>
);

export default NavigationControls;
