import { useEffect, useState } from 'react';
import { apiRequest, getStoredToken, setStoredToken } from './api';
import type { Principal, UserRole } from '../types';

/**
 * Loads the authenticated principal and enforces the edition's allowed roles.
 */
export function useAuthSession(allowedRoles: readonly UserRole[]) {
  const [principal, setPrincipal] = useState<Principal | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    const token = getStoredToken();
    apiRequest<{ principal: Principal }>('/api/auth/me')
      .then((res) => {
        if (allowedRoles.includes(res.principal.role)) {
          setPrincipal(res.principal);
        } else {
          setStoredToken(null);
          setPrincipal(null);
        }
      })
      .catch(() => {
        if (token) setStoredToken(null);
        setPrincipal(null);
      })
      .finally(() => setCheckingSession(false));
  }, []);

  async function logout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors on logout
    }
    setStoredToken(null);
    setPrincipal(null);
  }

  return { principal, setPrincipal, checkingSession, logout };
}
