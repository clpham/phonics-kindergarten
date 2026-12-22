import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';

const mockConfig = vi.hoisted(() => ({
  pocketbaseUrl: 'https://example.test/pocketbase',
  dictApiUrl: 'https://example.test/dict/api',
  ttsUrl: 'https://example.test/v1/audio/speech',
}));

vi.mock('../config', () => ({
  config: mockConfig,
}));

import { verifyWordSpelling } from './dictionary';
import { fetchSpeechBlob } from './tts';

const originalFetch = global.fetch;

beforeEach(() => {
  mockConfig.dictApiUrl = 'https://example.test/dict/api';
  mockConfig.ttsUrl = 'https://example.test/v1/audio/speech';
  global.fetch = vi.fn();
});

afterEach(() => {
  global.fetch = originalFetch;
});

describe('verifyWordSpelling', () => {
  test('returns missing_config when dictApiUrl is empty', async () => {
    mockConfig.dictApiUrl = '';
    const result = await verifyWordSpelling('moon');
    expect(result).toEqual({ status: 'missing_config' });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('returns valid when API responds ok', async () => {
    global.fetch.mockResolvedValue({ ok: true, status: 200 });
    const result = await verifyWordSpelling('ice cream');
    expect(result).toEqual({ status: 'valid' });
    expect(global.fetch).toHaveBeenCalledWith('https://example.test/dict/api/ice%20cream');
  });

  test('returns not_found on HTTP 404', async () => {
    global.fetch.mockResolvedValue({ ok: false, status: 404 });
    const result = await verifyWordSpelling('zzzzzz');
    expect(result).toEqual({ status: 'not_found' });
  });

  test('returns server_error on non-404 error statuses', async () => {
    global.fetch.mockResolvedValue({ ok: false, status: 503 });
    const result = await verifyWordSpelling('moon');
    expect(result).toEqual({ status: 'server_error', httpStatus: 503 });
  });
});

describe('fetchSpeechBlob', () => {
  test('returns audio blob on success', async () => {
    const fakeBlob = new Blob(['audio'], { type: 'audio/mpeg' });
    global.fetch.mockResolvedValue({
      ok: true,
      blob: async () => fakeBlob,
    });

    const blob = await fetchSpeechBlob('moon');
    expect(blob).toBe(fakeBlob);
    expect(global.fetch).toHaveBeenCalledWith(
      'https://example.test/v1/audio/speech',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      })
    );
  });

  test('throws when ttsUrl is missing', async () => {
    mockConfig.ttsUrl = '';
    await expect(fetchSpeechBlob('moon')).rejects.toThrow(/Missing VITE_TTS_URL/);
  });

  test('throws on non-ok TTS response', async () => {
    global.fetch.mockResolvedValue({
      ok: false,
      status: 500,
    });
    await expect(fetchSpeechBlob('moon')).rejects.toThrow(/Kokoro TTS server error: 500/);
  });
});
