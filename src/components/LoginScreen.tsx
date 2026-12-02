import React, { useState } from 'react';
import { Building2, Clock, ShieldCheck, Users } from 'lucide-react';
import { useOms } from '../context/OmsContext';
import { getFriendlyAuthError } from '../firebase';
import { formatKarachiDisplayDate, formatKarachiDisplayTime } from '../utils/karachiTime';

export function LoginScreen() {
  const { loginWithGoogle, authError, clearAuthError } = useOms();
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const displayError = errorMsg || authError;

  const handleSignIn = async () => {
    setBusy(true);
    setErrorMsg('');
    clearAuthError();
    try {
      await loginWithGoogle();
    } catch (err) {
      setErrorMsg(getFriendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Left Brand & Architectural Photo Panel */}
      <div className="lg:col-span-7 relative flex flex-col justify-between p-8 lg:p-14 overflow-hidden bg-slate-900 text-white">
        <img
          src="/src/assets/images/office_workspace_banner_1796164231178.jpg"
          alt="Modern corporate headquarters interior"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-50"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/55 to-slate-950/40" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-indigo-600 flex items-center justify-center">
            <Building2 className="w-5 h-5 text-white" />
          </div>
          <span className="text-lg font-semibold tracking-tight">Meridian OMS</span>
        </div>

        <div className="relative z-10 max-w-xl my-12 lg:my-0">
          <p className="text-sm font-medium text-indigo-300 mb-3">
            Centralized Office Operations · Asia/Karachi (PKT)
          </p>
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight leading-tight [text-wrap:balance]">
            Manage workforce, attendance, payroll, and daily operations from one workspace.
          </h1>
          <p className="mt-4 text-base text-slate-300 leading-relaxed max-w-lg">
            Real-time attendance tracking, automated leave workflows, department coordination, and
            role-verified payroll reporting built on Cloud Firestore.
          </p>
        </div>

        <div className="relative z-10 grid grid-cols-1 sm:grid-cols-3 gap-6 pt-6 border-t border-white/15 text-sm">
          <div>
            <div className="flex items-center gap-2 font-medium text-white mb-1">
              <Clock className="w-4 h-4 text-indigo-300" />
              <span>PKT Timezone Sync</span>
            </div>
            <p className="text-slate-300 text-xs leading-relaxed">
              Automatic late-arrival and early-departure detection.
            </p>
          </div>
          <div>
            <div className="flex items-center gap-2 font-medium text-white mb-1">
              <Users className="w-4 h-4 text-indigo-300" />
              <span>Department Control</span>
            </div>
            <p className="text-slate-300 text-xs leading-relaxed">
              Unified employee profiles, task boards, and leave balances.
            </p>
          </div>
          <div>
            <div className="flex items-center gap-2 font-medium text-white mb-1">
              <ShieldCheck className="w-4 h-4 text-indigo-300" />
              <span>Role-Based Security</span>
            </div>
            <p className="text-slate-300 text-xs leading-relaxed">
              Strict Firestore rules isolating PII and payroll records.
            </p>
          </div>
        </div>
      </div>

      {/* Right Authentication Card */}
      <div className="lg:col-span-5 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8">
          <div className="mb-8">
            <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mb-2">
              {formatKarachiDisplayDate()} · {formatKarachiDisplayTime()} PKT
            </p>
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Sign in to Workspace
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Authenticate with your corporate Google account to access your role-specific office
              portal.
            </p>
          </div>

          {displayError && (
            <div
              role="alert"
              className="mb-6 p-3.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-sm text-red-700 dark:text-red-300 leading-relaxed break-words"
            >
              {displayError}
            </div>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={handleSignIn}
            className="w-full flex items-center justify-center gap-3 px-4 py-3 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-sm font-medium hover:opacity-95 transition-opacity disabled:opacity-60 cursor-pointer"
          >
            {busy ? (
              <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
            )}
            {busy ? 'Authenticating...' : 'Continue with Google'}
          </button>

          <div className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs text-slate-500 dark:text-slate-400">
            <p className="font-medium text-slate-700 dark:text-slate-300">
              Role Access Levels
            </p>
            <p>
              Super Admin · HR Manager · Department Manager · Employee
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
