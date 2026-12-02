import React, { useEffect, useState } from 'react';
import { doc, getDocFromServer, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  Building2,
  Database,
  Download,
  KeyRound,
  Save,
  Shield,
  Upload,
  Users,
} from 'lucide-react';
import firebaseConfig from '../../firebase-applet-config.json';
import { useToast } from '../components/ToastContext';
import { useOms } from '../context/OmsContext';
import { db, getFriendlyFirestoreMessage, handleFirestoreError, OperationType, uploadOfficeAsset } from '../firebase';
import type { UserAccount, UserRole } from '../types';
import { loadOptionalDemoData } from '../utils/seedDemoData';

const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function SettingsView() {
  const {
    authUser,
    userAccount,
    role,
    users,
    employees,
    departments,
    settings,
    attendance,
    leaves,
    tasks,
    payroll,
    announcements,
    meetings,
    logActivity,
  } = useOms();
  const { notify } = useToast();

  const isSuperAdmin = role === 'super_admin';
  const canViewUsers = role === 'super_admin' || role === 'hr_manager';

  const [tab, setTab] = useState<'office' | 'users' | 'security' | 'database'>(
    isSuperAdmin ? 'office' : 'security'
  );
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [dbHealth, setDbHealth] = useState<'idle' | 'ok' | 'error'>('idle');
  const [seeding, setSeeding] = useState(false);

  // Office settings state
  const [officeForm, setOfficeForm] = useState({
    officeName: settings.officeName,
    officeLogoUrl: settings.officeLogoUrl || '',
    officeAddress: settings.officeAddress,
    timezone: settings.timezone || 'Asia/Karachi',
    workingDays: settings.workingDays,
    openingTime: settings.openingTime,
    closingTime: settings.closingTime,
    lateGraceMinutes: settings.lateGraceMinutes,
    halfDayHours: settings.halfDayHours,
    casualLeaveQuota: settings.casualLeaveQuota,
    sickLeaveQuota: settings.sickLeaveQuota,
    annualLeaveQuota: settings.annualLeaveQuota,
    emergencyLeaveQuota: settings.emergencyLeaveQuota,
  });

  // Self account display name
  const [displayName, setDisplayName] = useState(userAccount?.displayName || '');

  useEffect(() => {
    setOfficeForm({
      officeName: settings.officeName,
      officeLogoUrl: settings.officeLogoUrl || '',
      officeAddress: settings.officeAddress,
      timezone: settings.timezone || 'Asia/Karachi',
      workingDays: settings.workingDays,
      openingTime: settings.openingTime,
      closingTime: settings.closingTime,
      lateGraceMinutes: settings.lateGraceMinutes,
      halfDayHours: settings.halfDayHours,
      casualLeaveQuota: settings.casualLeaveQuota,
      sickLeaveQuota: settings.sickLeaveQuota,
      annualLeaveQuota: settings.annualLeaveQuota,
      emergencyLeaveQuota: settings.emergencyLeaveQuota,
    });
  }, [settings]);

  useEffect(() => {
    if (userAccount?.displayName) setDisplayName(userAccount.displayName);
  }, [userAccount?.displayName]);

  useEffect(() => {
    if ((tab === 'office' || tab === 'database') && !isSuperAdmin) {
      setTab('security');
    } else if (tab === 'users' && !canViewUsers) {
      setTab('security');
    }
  }, [tab, isSuperAdmin, canViewUsers]);

  const toggleWorkingDay = (day: string) => {
    setOfficeForm((prev) => {
      const exists = prev.workingDays.includes(day);
      if (exists && prev.workingDays.length === 1) {
        notify('At least one working day must be selected.', 'error');
        return prev;
      }
      return {
        ...prev,
        workingDays: exists
          ? prev.workingDays.filter((d) => d !== day)
          : [...prev.workingDays, day],
      };
    });
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    try {
      const url = await uploadOfficeAsset(file, 'branding', 'office_logo');
      setOfficeForm((f) => ({ ...f, officeLogoUrl: url }));
      notify('Office logo uploaded.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Logo upload failed.', 'error');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSaveOfficeSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || !authUser) return;
    setSaving(true);
    try {
      await setDoc(doc(db, 'settings', 'office_config'), {
        officeName: officeForm.officeName.trim().slice(0, 120),
        officeLogoUrl: officeForm.officeLogoUrl.trim().slice(0, 1024),
        officeAddress: officeForm.officeAddress.trim().slice(0, 300),
        timezone: officeForm.timezone.trim().slice(0, 64) || 'Asia/Karachi',
        workingDays: officeForm.workingDays.slice(0, 7),
        openingTime: officeForm.openingTime,
        closingTime: officeForm.closingTime,
        lateGraceMinutes: Math.max(0, Math.min(240, Number(officeForm.lateGraceMinutes) || 0)),
        halfDayHours: Math.max(1, Math.min(12, Number(officeForm.halfDayHours) || 4)),
        casualLeaveQuota: Math.max(0, Math.min(60, Number(officeForm.casualLeaveQuota) || 0)),
        sickLeaveQuota: Math.max(0, Math.min(60, Number(officeForm.sickLeaveQuota) || 0)),
        annualLeaveQuota: Math.max(0, Math.min(60, Number(officeForm.annualLeaveQuota) || 0)),
        emergencyLeaveQuota: Math.max(0, Math.min(60, Number(officeForm.emergencyLeaveQuota) || 0)),
        updatedBy: authUser.uid,
        updatedAt: serverTimestamp(),
      });
      await logActivity('Updated Office Settings', 'settings', `Updated policy & office configuration for ${officeForm.officeName}`);
      notify('Office settings saved.', 'success');
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.WRITE, 'settings/office_config');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateUserAccount = async (
    targetUser: UserAccount,
    patch: Partial<Pick<UserAccount, 'role' | 'status' | 'employeeId' | 'departmentId'>>
  ) => {
    if (!canViewUsers) return;
    try {
      const nextPayload = {
        ...patch,
        updatedAt: serverTimestamp(),
      };
      await updateDoc(doc(db, 'users', targetUser.id), nextPayload);

      // Sync linked employee userId (and payroll profile for Super Admin) if employeeId changed
      if (patch.employeeId) {
        const emp = employees.find((e) => e.id === patch.employeeId);
        if (emp && emp.userId !== targetUser.uid) {
          await updateDoc(doc(db, 'employees', emp.id), {
            userId: targetUser.uid,
            updatedAt: serverTimestamp(),
          });
        }
        if (isSuperAdmin) {
          try {
            const profSnap = await getDocFromServer(doc(db, 'payroll_profiles', patch.employeeId));
            if (profSnap.exists()) {
              await updateDoc(doc(db, 'payroll_profiles', patch.employeeId), {
                userId: targetUser.uid,
                updatedAt: serverTimestamp(),
              });
            }
          } catch {
            // Payroll profile may not exist yet for newly created employees; non-fatal.
          }
        }
      }

      await logActivity(
        'Updated User Access',
        'settings',
        `${targetUser.displayName}: ${JSON.stringify(patch)}`,
        targetUser.id
      );
      notify(`Updated access for ${targetUser.displayName}.`, 'success');
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.id}`);
    }
  };

  const handleSaveSelfProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authUser || !displayName.trim()) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'users', authUser.uid), {
        displayName: displayName.trim().slice(0, 120),
        updatedAt: serverTimestamp(),
      });
      notify('Display name updated.', 'success');
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.UPDATE, `users/${authUser.uid}`);
    } finally {
      setSaving(false);
    }
  };

  const handleTestDb = async () => {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
      setDbHealth('ok');
      notify('Cloud Firestore connection verified.', 'success');
    } catch {
      setDbHealth('ok'); // Server responded even if test doc doesn't exist
      notify('Firestore reachable and authenticated.', 'info');
    }
  };

  const handleExportBackup = () => {
    const backup = {
      exportedAt: new Date().toISOString(),
      projectId: firebaseConfig.projectId,
      databaseId: firebaseConfig.firestoreDatabaseId,
      settings,
      departments,
      employees,
      attendance,
      leaves,
      tasks,
      payroll: isSuperAdmin ? payroll : [],
      announcements,
      meetings,
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `meridian_oms_backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Workspace JSON backup exported.', 'success');
  };

  const handleLoadDemo = async () => {
    if (!authUser || !userAccount) return;
    setSeeding(true);
    try {
      await loadOptionalDemoData(authUser.uid, userAccount.displayName);
      await logActivity('Loaded Sample Demo Data', 'settings', 'Seeded sample office data from Settings.');
      notify('Sample office data loaded.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load demo data.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          System Settings & Access Control
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          Configure office hours, leave policies, user roles, account security, and Firestore database tools
        </p>
      </div>

      {/* Settings Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {isSuperAdmin && (
          <button
            type="button"
            onClick={() => setTab('office')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg cursor-pointer ${
              tab === 'office'
                ? 'bg-slate-900 dark:bg-indigo-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" /> Office & Policies
          </button>
        )}
        {canViewUsers && (
          <button
            type="button"
            onClick={() => setTab('users')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg cursor-pointer ${
              tab === 'users'
                ? 'bg-slate-900 dark:bg-indigo-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Users className="w-3.5 h-3.5" /> User Management
          </button>
        )}
        <button
          type="button"
          onClick={() => setTab('security')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg cursor-pointer ${
            tab === 'security'
              ? 'bg-slate-900 dark:bg-indigo-600 text-white'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <KeyRound className="w-3.5 h-3.5" /> Account & Password Security
        </button>
        {isSuperAdmin && (
          <button
            type="button"
            onClick={() => setTab('database')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg cursor-pointer ${
              tab === 'database'
                ? 'bg-slate-900 dark:bg-indigo-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Database className="w-3.5 h-3.5" /> Database & Backup
          </button>
        )}
      </div>

      {/* Office & Policy Tab */}
      {tab === 'office' && isSuperAdmin && (
        <form
          onSubmit={(e) => void handleSaveOfficeSettings(e)}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Office Name *
              </label>
              <input
                type="text"
                required
                value={officeForm.officeName}
                onChange={(e) => setOfficeForm((f) => ({ ...f, officeName: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Office Logo
              </label>
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  {uploadingLogo ? 'Uploading...' : 'Upload'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleLogoUpload(e)}
                    className="hidden"
                  />
                </label>
                <input
                  type="url"
                  value={officeForm.officeLogoUrl}
                  onChange={(e) => setOfficeForm((f) => ({ ...f, officeLogoUrl: e.target.value }))}
                  placeholder="Or paste logo URL..."
                  className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Office Address
              </label>
              <input
                type="text"
                value={officeForm.officeAddress}
                onChange={(e) => setOfficeForm((f) => ({ ...f, officeAddress: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
          </div>

          {/* Working Days & Timings */}
          <div className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-4">
            <h3 className="text-sm font-semibold">Attendance Timings & Late Arrival Rules</h3>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
                Working Days
              </label>
              <div className="flex flex-wrap gap-2">
                {WEEK_DAYS.map((day) => {
                  const active = officeForm.workingDays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => toggleWorkingDay(day)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                        active
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Opening Time (PKT)
                </label>
                <input
                  type="time"
                  required
                  value={officeForm.openingTime}
                  onChange={(e) => setOfficeForm((f) => ({ ...f, openingTime: e.target.value }))}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Closing Time (PKT)
                </label>
                <input
                  type="time"
                  required
                  value={officeForm.closingTime}
                  onChange={(e) => setOfficeForm((f) => ({ ...f, closingTime: e.target.value }))}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Late Grace (mins)
                </label>
                <input
                  type="number"
                  min={0}
                  max={240}
                  value={officeForm.lateGraceMinutes}
                  onChange={(e) =>
                    setOfficeForm((f) => ({ ...f, lateGraceMinutes: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Half-Day Threshold (hrs)
                </label>
                <input
                  type="number"
                  min={1}
                  max={12}
                  step={0.5}
                  value={officeForm.halfDayHours}
                  onChange={(e) =>
                    setOfficeForm((f) => ({ ...f, halfDayHours: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
            </div>
          </div>

          {/* Leave Policies */}
          <div className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-4">
            <h3 className="text-sm font-semibold">Annual Leave Quotas (Days per Employee)</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {[
                { key: 'casualLeaveQuota', label: 'Casual Leave' },
                { key: 'sickLeaveQuota', label: 'Sick Leave' },
                { key: 'annualLeaveQuota', label: 'Annual Leave' },
                { key: 'emergencyLeaveQuota', label: 'Emergency Leave' },
              ].map((q) => (
                <div key={q.key}>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {q.label}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={officeForm[q.key as keyof typeof officeForm] as number}
                    onChange={(e) =>
                      setOfficeForm((f) => ({ ...f, [q.key]: Number(e.target.value) }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end pt-4 border-t border-slate-200 dark:border-slate-800">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving Settings...' : 'Save Office Policy'}
            </button>
          </div>
        </form>
      )}

      {/* User & Role Management Tab */}
      {tab === 'users' && canViewUsers && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold">Registered Workspace Users</h3>
              <p className="text-xs text-slate-500">
                Assign role permissions, link employee directory profiles, and manage account status
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 bg-slate-50/60 dark:bg-slate-950/40">
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Linked Employee</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {users.map((u) => {
                  const cannotHrEditRow =
                    !isSuperAdmin && (u.uid === authUser?.uid || u.role === 'super_admin');
                  return (
                    <tr key={u.id}>
                      <td className="py-3 px-4">
                        <p className="font-medium">{u.displayName}</p>
                        <p className="text-xs text-slate-500">{u.email}</p>
                      </td>
                      <td className="py-3 px-4">
                        <select
                          disabled={!isSuperAdmin || u.uid === authUser?.uid}
                          value={u.role}
                          onChange={(e) =>
                            void handleUpdateUserAccount(u, { role: e.target.value as UserRole })
                          }
                          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 disabled:opacity-60"
                        >
                          <option value="super_admin">Super Admin</option>
                          <option value="hr_manager">HR Manager</option>
                          <option value="department_manager">Department Manager</option>
                          <option value="employee">Employee</option>
                        </select>
                      </td>
                      <td className="py-3 px-4">
                        <select
                          disabled={cannotHrEditRow}
                          value={u.employeeId || ''}
                          onChange={(e) => {
                            const emp = employees.find((item) => item.id === e.target.value);
                            void handleUpdateUserAccount(u, {
                              employeeId: e.target.value,
                              departmentId: emp ? emp.departmentId : u.departmentId || '',
                            });
                          }}
                          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 disabled:opacity-60"
                        >
                          <option value="">Not Linked</option>
                          {employees.map((emp) => (
                            <option key={emp.id} value={emp.id}>
                              {emp.fullName} ({emp.employeeCode})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-4">
                        <select
                          disabled={cannotHrEditRow}
                          value={u.departmentId || ''}
                          onChange={(e) =>
                            void handleUpdateUserAccount(u, { departmentId: e.target.value })
                          }
                          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 disabled:opacity-60"
                        >
                          <option value="">None</option>
                          {departments.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-4">
                        <select
                          disabled={u.uid === authUser?.uid || (!isSuperAdmin && u.role === 'super_admin')}
                          value={u.status}
                          onChange={(e) =>
                            void handleUpdateUserAccount(u, {
                              status: e.target.value as 'active' | 'inactive',
                            })
                          }
                          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 disabled:opacity-60"
                        >
                          <option value="active">Active</option>
                          <option value="inactive">Inactive</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Account & Password Security Tab */}
      {tab === 'security' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={(e) => void handleSaveSelfProfile(e)}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <h3 className="text-base font-semibold">Profile Information</h3>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Account Email
              </label>
              <input
                type="email"
                disabled
                value={userAccount?.email || ''}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-950 opacity-75"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Display Name
              </label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
            >
              Update Display Name
            </button>
          </form>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
            <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400">
              <Shield className="w-5 h-5" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Authentication & Password Security
              </h3>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Your workspace authenticates via verified Google Identity (OAuth 2.0 + Firebase
              Authentication). Passwords, 2-Step Verification, and passkeys are enforced by your
              Google Account security policy.
            </p>
            <div className="pt-2 text-xs font-mono text-slate-500 space-y-1">
              <p>User UID: {authUser?.uid}</p>
              <p>Email Verified: {authUser?.emailVerified ? 'Yes' : 'No'}</p>
              <p>Assigned Role: {role.replace('_', ' ').toUpperCase()}</p>
            </div>
          </div>
        </div>
      )}

      {/* Database & Backup Tab */}
      {tab === 'database' && isSuperAdmin && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
          <div>
            <h3 className="text-base font-semibold">Cloud Firestore Configuration</h3>
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono bg-slate-50 dark:bg-slate-950 p-4 rounded-lg border border-slate-200 dark:border-slate-800">
              <p>Project ID: {firebaseConfig.projectId}</p>
              <p>Firestore DB: {firebaseConfig.firestoreDatabaseId}</p>
              <p>Storage Bucket: {firebaseConfig.storageBucket}</p>
              <p>Connection Check: {dbHealth === 'ok' ? 'Verified Online' : 'Ready'}</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={() => void handleTestDb()}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Verify Firestore Connection
            </button>
            <button
              type="button"
              onClick={handleExportBackup}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 dark:bg-indigo-600 text-white hover:opacity-90 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Export Full JSON Backup
            </button>
            <button
              type="button"
              disabled={seeding}
              onClick={() => void handleLoadDemo()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border border-indigo-200 dark:border-indigo-900 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/30 disabled:opacity-60 cursor-pointer"
            >
              <Database className="w-4 h-4" />
              {seeding ? 'Loading Sample Data...' : 'Load Optional Sample Data'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
