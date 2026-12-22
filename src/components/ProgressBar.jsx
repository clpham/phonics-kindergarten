import React from 'react';

const ProgressBar = ({
  masteredCount,
  practiceCount,
  totalCount,
  progressPercent,
  confirmingReset,
  onStartReset,
  onConfirmReset,
  onCancelReset,
}) => (
  <div className="pf-progress-section">
    <div className="pf-progress-header">
      <span className="pf-progress-text">
        ⭐ {masteredCount} / {totalCount} Mastered
      </span>
      {masteredCount > 0 || practiceCount > 0 ? (
        confirmingReset ? (
          <span className="pf-reset-confirm-group">
            <button
              type="button"
              className="pf-btn pf-reset-confirm-btn"
              onClick={onConfirmReset}
            >
              Confirm Reset
            </button>
            <button
              type="button"
              className="pf-btn pf-reset-cancel-btn"
              onClick={onCancelReset}
            >
              Cancel
            </button>
          </span>
        ) : (
          <button
            type="button"
            className="pf-reset-link"
            onClick={onStartReset}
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
);

export default ProgressBar;
