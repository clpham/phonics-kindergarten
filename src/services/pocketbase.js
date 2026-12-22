import PocketBase from 'pocketbase';
import { config } from '../config';

const pb = config.pocketbaseUrl ? new PocketBase(config.pocketbaseUrl) : null;

export function isPocketBaseConfigured() {
  return Boolean(pb);
}

export async function fetchFlashcards() {
  if (!pb) {
    throw new Error('Missing VITE_POCKETBASE_URL configuration. See .env.example.');
  }

  return pb.collection('phonics_flashcards').getFullList({
    sort: 'category,vowel_text',
  });
}

export async function createCustomFlashcard(card) {
  if (!pb) {
    throw new Error('Missing VITE_POCKETBASE_URL configuration.');
  }

  return pb.collection('phonics_flashcards').create({
    word: card.word,
    vowel_text: card.vowel_text,
    tts_phrase: card.tts_phrase,
    category: 'Custom',
  });
}
