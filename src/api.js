async function jsonFetch(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'content-type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data?.error || `HTTP ${res.status}`);
    error.status = res.status;
    error.payload = data;
    throw error;
  }
  return data;
}

export const getConfig = () => jsonFetch('/api/config');

export const createSession = (name) =>
  jsonFetch('/api/session', { method: 'POST', body: JSON.stringify({ name }) });

export const sendTurn = (id, text) =>
  jsonFetch(`/api/session/${id}/turn`, { method: 'POST', body: JSON.stringify({ text }) });

export const getReport = (id) => jsonFetch(`/api/session/${id}/report`);

export const requestTts = (id, text, mood) =>
  jsonFetch(`/api/session/${id}/tts`, { method: 'POST', body: JSON.stringify({ text, mood }) });
