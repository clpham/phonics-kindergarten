export function stripTrailingSlashes(url) {
  return (url || '').trim().replace(/\/+$/, '');
}

export const config = {
  pocketbaseUrl: stripTrailingSlashes(process.env.REACT_APP_POCKETBASE_URL),
  dictApiUrl: stripTrailingSlashes(process.env.REACT_APP_DICT_API_URL),
  ttsUrl: stripTrailingSlashes(process.env.REACT_APP_TTS_URL),
};
