import axios from 'axios';

/**
 * Axios client.
 * - Access token lives in memory only (never localStorage) → not readable by injected scripts after reload.
 * - Session persistence comes from the HttpOnly refresh cookie; on 401 TOKEN_EXPIRED we refresh once and replay.
 * - CSRF: the refresh/logout endpoints need the X-CSRF-Token header to echo the uos_csrf cookie.
 */
let accessToken = null;
let onSessionExpired = () => {};
export const setAccessToken = (t) => {
  accessToken = t;
};
export const setSessionExpiredHandler = (fn) => {
  onSessionExpired = fn;
};

const readCookie = (name) => document.cookie.split('; ').find((c) => c.startsWith(`${name}=`))?.split('=')[1];

export const api = axios.create({ baseURL: import.meta.env.VITE_API_URL || '/api', withCredentials: true, timeout: 20000 });

api.interceptors.request.use((config) => {
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  const csrf = readCookie('uos_csrf');
  if (csrf) config.headers['X-CSRF-Token'] = csrf;
  return config;
});

let refreshing = null;
export async function refreshSession() {
  if (!readCookie('uos_csrf')) await axios.get(`${api.defaults.baseURL}/auth/csrf`, { withCredentials: true });
  refreshing ??= axios
    .post(`${api.defaults.baseURL}/auth/refresh`, null, { withCredentials: true, headers: { 'X-CSRF-Token': readCookie('uos_csrf') } })
    .then((r) => {
      setAccessToken(r.data.data.accessToken);
      return r.data.data;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

api.interceptors.response.use(
  (r) => r,
  async (error) => {
    const original = error.config;
    const code = error.response?.data?.error?.code;
    if (error.response?.status === 401 && ['TOKEN_EXPIRED', 'UNAUTHORIZED'].includes(code) && !original._retry && !original.url.includes('/auth/')) {
      original._retry = true;
      try {
        await refreshSession();
        return api(original);
      } catch {
        onSessionExpired();
      }
    }
    return Promise.reject(error);
  }
);

/** Human-friendly error message from an API error. */
export function errorMessage(err, fallback = 'Something went wrong. Please try again.') {
  if (!err?.response) return err?.code === 'ECONNABORTED' ? 'The server took too long to respond. Please retry.' : 'Cannot reach the server. Check your connection and retry.';
  return err.response.data?.error?.message || fallback;
}
export const errorReasons = (err) => err?.response?.data?.error?.details?.reasons ?? [];
export const errorCode = (err) => err?.response?.data?.error?.code;

/** Downloads a file (CSV/PDF) through the authenticated client. */
export async function download(url, filename) {
  const res = await api.get(url, { responseType: 'blob' });
  const href = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(href);
}
