const env = import.meta.env || {};

export function stripTrailingSlashes(url) {
  return (url || '').trim().replace(/\/+$/, '');
}

export const config = {
  pocketbaseUrl: stripTrailingSlashes(env.VITE_POCKETBASE_URL || env.REACT_APP_POCKETBASE_URL),
  dictApiUrl: stripTrailingSlashes(env.VITE_DICT_API_URL || env.REACT_APP_DICT_API_URL),
  ttsUrl: stripTrailingSlashes(env.VITE_TTS_URL || env.REACT_APP_TTS_URL),
};
