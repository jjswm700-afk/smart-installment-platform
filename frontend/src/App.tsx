import React, { useEffect, useState } from 'react';
import { LoginPage } from './components/auth/LoginPage';
import { CustomerPortal } from './portals/CustomerPortal';
import { SupplierPortal } from './portals/SupplierPortal';
import { AccountantPortal } from './portals/AccountantPortal';
import { ProcurementPortal } from './portals/ProcurementPortal';
import { AdminPortal } from './portals/AdminPortal';
import { apiRequest, getStoredToken, setStoredToken } from './lib/api';
import type { Principal } from './types';

export default function App() {
  const [principal, setPrincipal] = useState<Principal | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    const token = getStoredToken();
    apiRequest<{ principal: Principal }>('/api/auth/me')
      .then((res) => setPrincipal(res.principal))
      .catch(() => {
        if (token) setStoredToken(null);
        setPrincipal(null);
      })
      .finally(() => setCheckingSession(false));
  }, []);

  async function handleLogout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors on logout
    }
    setStoredToken(null);
    setPrincipal(null);
  }

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-navy-950 flex items-center justify-center text-white font-cairo">
        <div className="text-center space-y-2">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-gold-400 border-t-transparent" />
          <p className="text-sm font-bold text-gold-400">جاري تهيئة منصة التقسيط الذكية...</p>
        </div>
      </div>
    );
  }

  if (!principal) {
    return <LoginPage onLoginSuccess={setPrincipal} />;
  }

  switch (principal.role) {
    case 'CUSTOMER':
      return (
        <CustomerPortal
          principal={principal}
          onPrincipalUpdate={setPrincipal}
          onLogout={() => void handleLogout()}
        />
      );
    case 'SUPPLIER':
      return <SupplierPortal principal={principal} onLogout={() => void handleLogout()} />;
    case 'ACCOUNTANT':
      return <AccountantPortal principal={principal} onLogout={() => void handleLogout()} />;
    case 'PROCUREMENT':
      return <ProcurementPortal principal={principal} onLogout={() => void handleLogout()} />;
    case 'SUPER_ADMIN':
      return <AdminPortal principal={principal} onLogout={() => void handleLogout()} />;
    default:
      return <LoginPage onLoginSuccess={setPrincipal} />;
  }
}
