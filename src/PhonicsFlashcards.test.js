import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import PhonicsFlashcards from './PhonicsFlashcards';

const mockGetFullList = jest.fn();

jest.mock('./config', () => ({
  config: {
    pocketbaseUrl: 'https://example.test/pocketbase',
    dictApiUrl: 'https://example.test/dict/api',
    ttsUrl: 'https://example.test/v1/audio/speech',
  },
}));

jest.mock('pocketbase', () => {
  return jest.fn().mockImplementation(() => ({
    collection: () => ({
      getFullList: mockGetFullList,
      create: jest.fn(),
    }),
  }));
});

const sampleCards = [
  {
    id: 'card-1',
    word: 'moon',
    vowel_text: 'oo',
    category: 'Vowel Teams & Diphthongs',
    tts_phrase: 'ooh. moon.',
  },
  {
    id: 'card-2',
    word: 'bird',
    vowel_text: 'ir',
    category: 'R-Controlled Vowels',
    tts_phrase: 'er. bird.',
  },
];

beforeEach(() => {
  window.localStorage.clear();
  mockGetFullList.mockReset();
  mockGetFullList.mockResolvedValue(sampleCards);
});

test('renders main landmark, loaded card, category badge, and aria-live announcement', async () => {
  render(<PhonicsFlashcards />);

  const main = screen.getByRole('main');
  expect(main).toBeInTheDocument();

  const wordButton = await screen.findByRole('button', { name: /hear word moon/i });
  expect(wordButton).toBeInTheDocument();
  expect(screen.getAllByText('Vowel Teams & Diphthongs').length).toBeGreaterThanOrEqual(1);

  const liveRegion = main.querySelector('[aria-live="polite"]');
  expect(liveRegion).toBeInTheDocument();
  expect(liveRegion).toHaveTextContent('Card 1 of 2: moon');
});

test('contains zero nested button elements', async () => {
  const { container } = render(<PhonicsFlashcards />);
  await screen.findByRole('button', { name: /hear word moon/i });

  const buttons = container.querySelectorAll('button');
  expect(buttons.length).toBeGreaterThan(0);
  buttons.forEach((button) => {
    expect(button.querySelector('button')).toBeNull();
  });
});

test('toggle buttons expose aria-pressed and update progressbar aria-valuenow', async () => {
  render(<PhonicsFlashcards />);
  await screen.findByRole('button', { name: /hear word moon/i });

  const shuffleBtn = screen.getByRole('button', { name: /shuffle cards/i });
  expect(shuffleBtn).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(shuffleBtn);
  expect(shuffleBtn).toHaveAttribute('aria-pressed', 'true');

  const audioModeBtn = screen.getByRole('button', { name: /word only/i });
  expect(audioModeBtn).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(audioModeBtn);
  expect(audioModeBtn).toHaveAttribute('aria-pressed', 'true');

  const progressbar = screen.getByRole('progressbar', {
    name: /flashcard mastery progress/i,
  });
  expect(progressbar).toHaveAttribute('aria-valuenow', '0');

  const gotItBtn = screen.getByRole('button', { name: /got it/i });
  expect(gotItBtn).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(gotItBtn);
  expect(gotItBtn).toHaveAttribute('aria-pressed', 'true');
  expect(progressbar).toHaveAttribute('aria-valuenow', '50');

  const practiceBtn = screen.getByRole('button', { name: /practice again/i });
  expect(practiceBtn).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(practiceBtn);
  expect(practiceBtn).toHaveAttribute('aria-pressed', 'true');
  expect(gotItBtn).toHaveAttribute('aria-pressed', 'false');
  expect(progressbar).toHaveAttribute('aria-valuenow', '0');
});

test('search combobox toggles aria-expanded and links to listbox id', async () => {
  render(<PhonicsFlashcards />);
  await screen.findByRole('button', { name: /hear word moon/i });

  const combobox = screen.getByRole('combobox', { name: /search flashcards/i });
  expect(combobox).toHaveAttribute('aria-expanded', 'false');
  expect(combobox).toHaveAttribute('aria-controls', 'pf-search-listbox');

  fireEvent.change(combobox, { target: { value: 'bi' } });
  expect(combobox).toHaveAttribute('aria-expanded', 'true');

  const listbox = screen.getByRole('listbox', { name: /search suggestions/i });
  expect(listbox).toHaveAttribute('id', 'pf-search-listbox');

  fireEvent.keyDown(combobox, { key: 'Escape' });
  expect(combobox).toHaveAttribute('aria-expanded', 'false');
});

test('keyboard ArrowRight and ArrowLeft navigate cards and update live region', async () => {
  const { container } = render(<PhonicsFlashcards />);
  await screen.findByRole('button', { name: /hear word moon/i });

  const liveRegion = container.querySelector('[aria-live="polite"]');
  expect(screen.getByText('1 / 2')).toBeInTheDocument();
  expect(liveRegion).toHaveTextContent('Card 1 of 2: moon');

  fireEvent.keyDown(window, { key: 'ArrowRight' });
  expect(screen.getByText('2 / 2')).toBeInTheDocument();
  expect(liveRegion).toHaveTextContent('Card 2 of 2: bird');

  fireEvent.keyDown(window, { key: 'ArrowLeft' });
  expect(screen.getByText('1 / 2')).toBeInTheDocument();
  expect(liveRegion).toHaveTextContent('Card 1 of 2: moon');
});
