import React from 'react';
import { SupplierPortal } from '../portals/SupplierPortal';
import { AccountantPortal } from '../portals/AccountantPortal';
import { ProcurementPortal } from '../portals/ProcurementPortal';
import { AdminPortal } from '../portals/AdminPortal';
import { StaffLoginPage } from '../components/auth/StaffLoginPage';
import { SessionLoadingScreen } from '../components/common/SessionLoadingScreen';
import { useAuthSession } from '../lib/useAuthSession';

const STAFF_ROLES = ['SUPPLIER', 'ACCOUNTANT', 'PROCUREMENT', 'SUPER_ADMIN'] as const;

export default function StaffApp() {
  const { principal, setPrincipal, checkingSession, logout } = useAuthSession(STAFF_ROLES);

  if (checkingSession) {
    return <SessionLoadingScreen title="المنصة الإلكترونية - إدارة" />;
  }

  if (!principal) {
    return <StaffLoginPage onLoginSuccess={setPrincipal} />;
  }

  switch (principal.role) {
    case 'SUPPLIER':
      return <SupplierPortal principal={principal} onLogout={() => void logout()} />;
    case 'ACCOUNTANT':
      return <AccountantPortal principal={principal} onLogout={() => void logout()} />;
    case 'PROCUREMENT':
      return <ProcurementPortal principal={principal} onLogout={() => void logout()} />;
    case 'SUPER_ADMIN':
      return <AdminPortal principal={principal} onLogout={() => void logout()} />;
    default:
      return <StaffLoginPage onLoginSuccess={setPrincipal} />;
  }
}
