# Liam's Phonics Flashcards

An interactive, kid-friendly React flashcard app built with Vite and Vitest for practicing kindergarten phonics patterns with audio blending.

## Features

* **Phonics blending & audio playback:** Tap a word card to hear it via Kokoro TTS (with in-memory caching and a Web Speech API fallback) while syllables bounce apart and highlight the target vowel pattern.
* **Isolated phoneme sounds:** Tap the vowel badge (when a card has a distinct sound in `tts_phrase`) or toggle between **Word Only** and **Sound + Word**.
* **Filtering & shuffle:** Filter by category (`Vowel Teams & Diphthongs`, `R-Controlled Vowels`, `Glued Sounds`, `Suffixes & Endings`, `Custom`), filter by sound pattern, shuffle while preserving unsaved custom words, and search with live suggestions.
* **Custom words:** Add new words from search, verify spelling via the dictionary API, and save them to PocketBase with an inline confirmation prompt (no native browser dialogs).
* **Progress tracking & offline fallback:** Mark words as **Got It!** or **Practice Again** (persisted in `localStorage`) with a mastery progress bar and offline cache fallback when PocketBase is unreachable.
* **Accessible & mobile-ready:** Responsive layout, `>= 44px` touch targets, swipe left/right navigation, `←` / `→` / `Space` keyboard shortcuts, `:focus-visible` outlines, WCAG AA colors, `aria-live` updates, and `prefers-reduced-motion` support.

## Setup

1. Copy `.env.example` to `.env.local` and configure your endpoints:

   ```bash
   cp .env.example .env.local
   ```

   Variables:
   * `VITE_POCKETBASE_URL` — PocketBase server URL
   * `VITE_DICT_API_URL` — Dictionary lookup API base URL
   * `VITE_TTS_URL` — Kokoro-compatible speech synthesis endpoint

2. Install dependencies:

   ```bash
   npm install
   ```

## Scripts

* `npm run dev` (or `npm start`) — Start the Vite development server.
* `npm run build` — Build production bundle to `build/`.
* `npm run preview` — Preview the production build locally.
* `npm test` — Run all Vitest unit and accessibility tests once.
* `npm run test:watch` — Run Vitest in watch mode.

## Data Import / Export Scripts

Both CLI scripts use ES modules and read configuration from environment variables:

```bash
PB_URL=http://127.0.0.1:8090 \
PB_ADMIN_EMAIL=admin@example.com \
PB_ADMIN_PASSWORD=your-password \
node pocketbase-import.js
```

```bash
PB_URL=http://127.0.0.1:8090 node get_pocketbase_collection_records.js phonics_flashcards
```

## Project Structure

```text
├── index.html
├── vite.config.js
├── public/
│   └── manifest.json
├── flashcards.json
├── pocketbase-import.js
├── get_pocketbase_collection_records.js
└── src/
    ├── index.jsx
    ├── App.jsx
    ├── PhonicsFlashcards.jsx
    ├── PhonicsFlashcards.css
    ├── config.js
    ├── setupTests.js
    ├── components/
    │   ├── FilterBar.jsx
    │   ├── Flashcard.jsx
    │   ├── NavigationControls.jsx
    │   ├── ProgressBar.jsx
    │   └── Toolbar.jsx
    ├── services/
    │   ├── dictionary.js
    │   ├── pocketbase.js
    │   ├── tts.js
    │   └── services.test.js
    └── utils/
        ├── phonics.js
        ├── phonics.test.js
        └── storage.js
```
