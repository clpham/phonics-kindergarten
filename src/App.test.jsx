import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, test, expect, vi, beforeEach } from 'vitest';
import App from './App';

const mockFetchFlashcards = vi.fn();

vi.mock('./services/pocketbase', () => ({
  isPocketBaseConfigured: () => true,
  fetchFlashcards: (...args) => mockFetchFlashcards(...args),
  createCustomFlashcard: vi.fn(),
}));

beforeEach(() => {
  window.localStorage.clear();
  mockFetchFlashcards.mockReset();
  mockFetchFlashcards.mockResolvedValue([
    {
      id: 'card-1',
      word: 'moon',
      vowel_text: 'oo',
      category: 'Vowel Teams & Diphthongs',
      tts_phrase: 'ooh. moon.',
    },
  ]);
});

describe('App', () => {
  test('renders main landmark, heading, and loaded flashcard', async () => {
    render(<App />);

    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: /flash card/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /hear word moon/i })).toBeInTheDocument();
  });
});
