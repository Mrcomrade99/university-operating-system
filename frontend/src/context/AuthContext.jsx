import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, refreshSession, setAccessToken, setSessionExpiredHandler } from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | authenticated | anonymous
  const [registrationClock, setRegistrationClock] = useState(null);

  const loadMe = useCallback(async () => {
    const me = await api.get('/auth/me');
    setUser(me.data.data.user);
    setRegistrationClock(me.data.data.registrationClock);
    setStatus('authenticated');
  }, []);

  // Restore session from the HttpOnly refresh cookie on page load.
  useEffect(() => {
    setSessionExpiredHandler(() => {
      setAccessToken(null);
      setUser(null);
      setStatus('anonymous');
    });
    refreshSession()
      .then(loadMe)
      .catch(() => setStatus('anonymous'));
  }, [loadMe]);

  const login = useCallback(
    async (identifier, password) => {
      const res = await api.post('/auth/login', { identifier, password });
      setAccessToken(res.data.data.accessToken);
      await loadMe();
      return res.data.data.user;
    },
    [loadMe]
  );

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      setAccessToken(null);
      setUser(null);
      setStatus('anonymous');
    }
  }, []);

  const value = useMemo(() => ({ user, status, login, logout, registrationClock, refreshMe: loadMe }), [user, status, login, logout, registrationClock, loadMe]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
};

export const homeFor = (role) => ({ student: '/student', admin: '/admin', teacher: '/teacher' })[role] ?? '/login';
