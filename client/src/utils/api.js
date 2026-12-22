const AUTH_STORAGE_KEY = 'krikbuzz_auth_v1';
const CACHE_STORAGE_PREFIX = 'krikbuzz_offline_match_v1_';

export function getSavedAuth() {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    return raw ? JSON.parse(raw) : { token: null, user: null };
  } catch {
    return { token: null, user: null };
  }
}

export function saveAuth(auth) {
  try {
    if (!auth || !auth.token) {
      localStorage.removeItem(AUTH_STORAGE_KEY);
    } else {
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(auth));
    }
  } catch {
    // Ignore storage quota issues
  }
}

export function saveOfflineMatchSnapshot(matchId, data) {
  try {
    localStorage.setItem(
      `${CACHE_STORAGE_PREFIX}${matchId}`,
      JSON.stringify({ ...data, cachedAt: new Date().toISOString() })
    );
  } catch {
    // Ignore storage errors
  }
}

export function loadOfflineMatchSnapshot(matchId) {
  try {
    const raw = localStorage.getItem(`${CACHE_STORAGE_PREFIX}${matchId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function apiRequest(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}
