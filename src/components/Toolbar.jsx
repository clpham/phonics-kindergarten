import React from 'react';

const Toolbar = ({
  isShuffled,
  onToggleShuffle,
  audioMode,
  onToggleAudioMode,
  searchTerm,
  onSearchChange,
  onSearchFocus,
  onSearchClose,
  onJump,
  showSuggestions,
  searchSuggestions,
  currentCardId,
  onSelectCard,
  hasExactWordMatch,
  normalizedSearch,
  onCreateDynamicCard,
  searchWrapperRef,
}) => (
  <div className="pf-toolbar">
    <button
      type="button"
      className={`pf-btn pf-tool-btn${isShuffled ? ' pf-tool-btn--active' : ''}`}
      aria-pressed={isShuffled}
      onClick={onToggleShuffle}
    >
      {isShuffled ? 'Default Order' : 'Shuffle Cards'}
    </button>

    <button
      type="button"
      className={`pf-btn pf-tool-btn${audioMode === 'sound-and-word' ? ' pf-tool-btn--active' : ''}`}
      aria-pressed={audioMode === 'sound-and-word'}
      onClick={onToggleAudioMode}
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
          onFocus={onSearchFocus}
          onChange={onSearchChange}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onJump();
            else if (e.key === 'Escape') onSearchClose();
          }}
          placeholder="Jump to word or vowel..."
        />
        <button type="button" className="pf-btn pf-tool-btn" onClick={onJump}>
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
              aria-selected={currentCardId === card.id}
              className="pf-suggestion-item"
              onClick={() => onSelectCard(card)}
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
              onClick={() => onCreateDynamicCard(normalizedSearch)}
            >
              ➕ Add &quot;{normalizedSearch}&quot; as new card
            </button>
          )}
        </div>
      )}
    </div>
  </div>
);

export default Toolbar;
