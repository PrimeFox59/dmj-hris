import React from 'react';
import { Employee, SystemRole } from '../types';
import { UatPlanSection } from './UatPlanSection';

interface InvoiceTabProps {
  onNavigateToTab?: (tab: string) => void;
  currentUser?: Employee | null;
  authUsername?: string;
  systemRole?: SystemRole;
  showToast?: (msg: string, type?: 'success' | 'warn' | 'info') => void;
}

export const InvoiceTab: React.FC<InvoiceTabProps> = ({
  currentUser,
  authUsername,
  systemRole,
  showToast
}) => {
  const canAccessUatTab =
    systemRole === 'hr' ||
    systemRole === 'admin' ||
    systemRole === 'superuser' ||
    currentUser?.role === 'HR_Manager' ||
    currentUser?.role === 'Director';

  if (!canAccessUatTab) {
    return (
      <div className="max-w-3xl mx-auto bg-white border border-slate-200 rounded-2xl p-6 text-center text-xs text-slate-600">
        Akses modul UAT &amp; Pengesahan hanya tersedia untuk HR Manager dan Superuser.
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-12">
      <UatPlanSection currentUser={currentUser} authUsername={authUsername} showToast={showToast} />
    </div>
  );
};
