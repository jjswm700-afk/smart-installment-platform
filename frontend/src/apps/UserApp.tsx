import React from 'react';
import { CustomerPortal } from '../portals/CustomerPortal';
import { UserLoginPage } from '../components/auth/UserLoginPage';
import { SessionLoadingScreen } from '../components/common/SessionLoadingScreen';
import { useAuthSession } from '../lib/useAuthSession';

const USER_ROLES = ['CUSTOMER'] as const;

export default function UserApp() {
  const { principal, setPrincipal, checkingSession, logout } = useAuthSession(USER_ROLES);

  if (checkingSession) {
    return <SessionLoadingScreen title="المنصة الإلكترونية" />;
  }

  if (!principal || principal.role !== 'CUSTOMER') {
    return <UserLoginPage onLoginSuccess={setPrincipal} />;
  }

  return (
    <CustomerPortal
      principal={principal}
      onPrincipalUpdate={setPrincipal}
      onLogout={() => void logout()}
    />
  );
}
