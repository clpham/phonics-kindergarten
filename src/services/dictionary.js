import { config } from '../config';

export async function verifyWordSpelling(word) {
  if (!config.dictApiUrl) {
    return { status: 'missing_config' };
  }

  const response = await fetch(`${config.dictApiUrl}/${encodeURIComponent(word)}`);

  if (response.ok) {
    return { status: 'valid' };
  }

  if (response.status === 404) {
    return { status: 'not_found' };
  }

  return { status: 'server_error', httpStatus: response.status };
}
