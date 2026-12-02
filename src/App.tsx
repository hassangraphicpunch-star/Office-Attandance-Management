import React, { useState } from 'react';
import { AppLayout } from './components/AppLayout';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { ToastProvider } from './components/ToastContext';
import { OmsProvider, useOms } from './context/OmsContext';
import type { NavSection } from './types';
import { AnnouncementsView } from './views/AnnouncementsView';
import { AttendanceView } from './views/AttendanceView';
import { DashboardView } from './views/DashboardView';
import { DepartmentsView } from './views/DepartmentsView';
import { EmployeesView } from './views/EmployeesView';
import { LeavesView } from './views/LeavesView';
import { MeetingsView } from './views/MeetingsView';
import { PayrollView } from './views/PayrollView';
import { ReportsView } from './views/ReportsView';
import { SettingsView } from './views/SettingsView';
import { TasksView } from './views/TasksView';

function OmsRouter() {
  const { authUser, userAccount, authLoading } = useOms();
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-medium">Loading Meridian OMS...</p>
        </div>
      </div>
    );
  }

  if (!authUser) {
    return <LoginScreen />;
  }

  if (userAccount?.status === 'inactive') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Account Deactivated
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-2">
            Your workspace access has been disabled by an administrator. Please contact HR or Super
            Admin.
          </p>
        </div>
      </div>
    );
  }

  const renderSection = () => {
    switch (activeSection) {
      case 'dashboard':
        return <DashboardView onNavigate={setActiveSection} />;
      case 'employees':
        return <EmployeesView />;
      case 'attendance':
        return <AttendanceView />;
      case 'leaves':
        return <LeavesView />;
      case 'departments':
        return <DepartmentsView />;
      case 'tasks':
        return <TasksView />;
      case 'payroll':
        return <PayrollView />;
      case 'announcements':
        return <AnnouncementsView />;
      case 'meetings':
        return <MeetingsView />;
      case 'reports':
        return <ReportsView />;
      case 'settings':
        return <SettingsView />;
      default:
        return <DashboardView onNavigate={setActiveSection} />;
    }
  };

  return (
    <AppLayout activeSection={activeSection} onNavigate={setActiveSection}>
      {renderSection()}
    </AppLayout>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <OmsProvider>
          <OmsRouter />
        </OmsProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
