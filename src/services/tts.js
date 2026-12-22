import { config } from '../config';

export async function fetchSpeechBlob(textToSpeak, { signal } = {}) {
  if (!config.ttsUrl) {
    throw new Error('Missing VITE_TTS_URL configuration');
  }

  const response = await fetch(config.ttsUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    signal,
    body: JSON.stringify({
      model: 'kokoro',
      input: `${textToSpeak}.`,
      voice: 'af_bella(2)+af_sarah(1)+am_michael(1)',
      response_format: 'mp3',
      speed: 1.0,
    }),
  });

  if (!response.ok) {
    if (response.status === 422) {
      const errorDetail = await response.json();
      console.error('422 Validation Error details:', JSON.stringify(errorDetail, null, 2));
    }

    throw new Error(`Kokoro TTS server error: ${response.status}`);
  }

  return response.blob();
}
