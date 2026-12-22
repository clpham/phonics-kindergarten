import React from 'react';

const FilterBar = ({
  categories,
  selectedCategory,
  onCategoryChange,
  vowels,
  selectedVowel,
  onVowelChange,
  practiceCount,
  practiceOnly,
  onTogglePracticeOnly,
  hasActiveFilter,
  onClearFilters,
}) => (
  <div className="pf-filter-bar">
    <select
      className="pf-select pf-filter-select"
      value={selectedCategory}
      onChange={onCategoryChange}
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
      onChange={onVowelChange}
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
        onClick={onTogglePracticeOnly}
      >
        🔁 Practice Again ({practiceCount})
      </button>
    )}

    {hasActiveFilter && (
      <button
        type="button"
        className="pf-btn pf-clear-filter-btn"
        onClick={onClearFilters}
      >
        Clear Filters
      </button>
    )}
  </div>
);

export default FilterBar;
