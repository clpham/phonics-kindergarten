export const MASTERY_STORAGE_KEY = 'phonics_kindergarten_mastery_v1';
export const CARDS_CACHE_STORAGE_KEY = 'phonics_kindergarten_cards_cache_v1';

export function readStorageJson(key, fallback) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (err) {
    console.warn(`Could not read "${key}" from localStorage:`, err);
    return fallback;
  }
}

export function writeStorageJson(key, value) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn(`Could not write "${key}" to localStorage:`, err);
  }
}
