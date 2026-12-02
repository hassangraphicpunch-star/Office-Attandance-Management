import React, { useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Check, Plus, Search, Trash2, X } from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useToast } from '../components/ToastContext';
import { useOms } from '../context/OmsContext';
import { db, getFriendlyFirestoreMessage, handleFirestoreError, OperationType } from '../firebase';
import type { LeaveRequest, LeaveType } from '../types';
import { calculateDaysInclusive, getKarachiDate } from '../utils/karachiTime';

const PAGE_SIZE = 8;

export function LeavesView() {
  const {
    authUser,
    userAccount,
    role,
    currentEmployee,
    departments,
    leaves,
    settings,
    logActivity,
    sendNotification,
  } = useOms();
  const { notify } = useToast();

  const canApprove = role === 'super_admin' || role === 'hr_manager' || role === 'department_manager';
  const today = getKarachiDate();

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [page, setPage] = useState(1);

  const [applyOpen, setApplyOpen] = useState(false);
  const [reviewTarget, setReviewTarget] = useState<{ item: LeaveRequest; decision: 'approved' | 'rejected' } | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<LeaveRequest | null>(null);
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({
    leaveType: 'casual' as LeaveType,
    startDate: today,
    endDate: today,
    reason: '',
  });

  const deptMap = useMemo(() => {
    const m = new Map<string, string>();
    departments.forEach((d) => m.set(d.id, d.name));
    return m;
  }, [departments]);

  const myBalances = useMemo(() => {
    const myApproved = leaves.filter(
      (l) =>
        (currentEmployee ? l.employeeId === currentEmployee.id : l.userId === authUser?.uid) &&
        l.status === 'approved'
    );
    const used = { casual: 0, sick: 0, annual: 0, emergency: 0 };
    myApproved.forEach((l) => {
      used[l.leaveType] += l.totalDays;
    });
    return [
      { key: 'casual', label: 'Casual', used: used.casual, quota: settings.casualLeaveQuota },
      { key: 'sick', label: 'Sick', used: used.sick, quota: settings.sickLeaveQuota },
      { key: 'annual', label: 'Annual', used: used.annual, quota: settings.annualLeaveQuota },
      { key: 'emergency', label: 'Emergency', used: used.emergency, quota: settings.emergencyLeaveQuota },
    ];
  }, [leaves, currentEmployee, authUser?.uid, settings]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return leaves.filter((l) => {
      if (role === 'department_manager' && userAccount?.departmentId) {
        if (l.departmentId !== userAccount.departmentId) return false;
      }
      if (statusFilter !== 'all' && l.status !== statusFilter) return false;
      if (typeFilter !== 'all' && l.leaveType !== typeFilter) return false;
      if (q) {
        return (
          l.employeeName.toLowerCase().includes(q) ||
          l.reason.toLowerCase().includes(q) ||
          (deptMap.get(l.departmentId) || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [leaves, searchTerm, statusFilter, typeFilter, role, userAccount?.departmentId, deptMap]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const handleApplyLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authUser || !currentEmployee) {
      notify('An active employee profile must be linked before applying for leave.', 'error');
      return;
    }
    const days = calculateDaysInclusive(form.startDate, form.endDate);
    if (days <= 0) {
      notify('End date must be on or after the start date.', 'error');
      return;
    }
    if (form.reason.trim().length < 3) {
      notify('Please provide a clear reason (at least 3 characters).', 'error');
      return;
    }
    setBusy(true);
    try {
      const ref = await addDoc(collection(db, 'leaves'), {
        employeeId: currentEmployee.id,
        userId: authUser.uid,
        employeeName: currentEmployee.fullName,
        departmentId: currentEmployee.departmentId,
        leaveType: form.leaveType,
        startDate: form.startDate,
        endDate: form.endDate,
        totalDays: days,
        reason: form.reason.trim().slice(0, 600),
        status: 'pending',
        reviewedBy: '',
        reviewNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const dept = departments.find((d) => d.id === currentEmployee.departmentId);
      if (dept?.managerUserId && dept.managerUserId !== authUser.uid) {
        await sendNotification(
          dept.managerUserId,
          'New Leave Application',
          `${currentEmployee.fullName} applied for ${days} day(s) of ${form.leaveType} leave (${form.startDate}).`,
          'leave',
          'leaves'
        );
      }

      await logActivity(
        'Submitted Leave Request',
        'leaves',
        `${currentEmployee.fullName} requested ${days}d ${form.leaveType} leave (${form.startDate} to ${form.endDate})`,
        ref.id
      );
      notify('Leave request submitted.', 'success');
      setApplyOpen(false);
      setForm({ leaveType: 'casual', startDate: today, endDate: today, reason: '' });
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.CREATE, 'leaves');
    } finally {
      setBusy(false);
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    setBusy(true);
    try {
      const { item, decision } = reviewTarget;
      await updateDoc(doc(db, 'leaves', item.id), {
        status: decision,
        reviewedBy: (userAccount?.displayName || 'Administrator').slice(0, 120),
        reviewNote: reviewNote.trim().slice(0, 400),
        updatedAt: serverTimestamp(),
      });
      await sendNotification(
        item.userId,
        `Leave Request ${decision === 'approved' ? 'Approved' : 'Rejected'}`,
        `Your ${item.leaveType} leave (${item.startDate} to ${item.endDate}) was ${decision}.`,
        'leave',
        'leaves'
      );
      await logActivity(
        `Leave ${decision === 'approved' ? 'Approved' : 'Rejected'}`,
        'leaves',
        `${item.employeeName} · ${item.startDate} to ${item.endDate}`,
        item.id
      );
      notify(`Leave request ${decision}.`, 'success');
      setReviewTarget(null);
      setReviewNote('');
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.UPDATE, `leaves/${reviewTarget.item.id}`);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteLeave = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await deleteDoc(doc(db, 'leaves', deleteTarget.id));
      await logActivity(
        'Withdrew Leave Request',
        'leaves',
        `${deleteTarget.employeeName} · ${deleteTarget.startDate}`,
        deleteTarget.id
      );
      notify('Leave request removed.', 'success');
      setDeleteTarget(null);
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.DELETE, `leaves/${deleteTarget.id}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Leave Management
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Track leave balances, submit applications, and process team approvals
          </p>
        </div>
        {currentEmployee && (
          <button
            type="button"
            onClick={() => setApplyOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Apply for Leave
          </button>
        )}
      </div>

      {/* Personal Leave Balance Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {myBalances.map((b) => (
          <div
            key={b.key}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4"
          >
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{b.label} Balance</p>
            <p className="text-xl font-semibold font-mono tabular-nums mt-1.5 text-slate-900 dark:text-slate-100">
              {Math.max(0, b.quota - b.used)}{' '}
              <span className="text-xs font-normal text-slate-500">
                / {b.quota} days ({b.used} used)
              </span>
            </p>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setPage(1);
            }}
            placeholder="Search by employee or reason..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
        >
          <option value="all">All Leave Types</option>
          <option value="casual">Casual</option>
          <option value="sick">Sick</option>
          <option value="annual">Annual</option>
          <option value="emergency">Emergency</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
        >
          <option value="all">All Statuses</option>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/60 dark:bg-slate-950/40">
                <th className="py-3 px-4">Employee</th>
                <th className="py-3 px-4">Leave Type</th>
                <th className="py-3 px-4">Dates</th>
                <th className="py-3 px-4 text-right">Days</th>
                <th className="py-3 px-4">Reason</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {paged.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500 dark:text-slate-400">
                    No leave requests found.
                  </td>
                </tr>
              ) : (
                paged.map((lv) => {
                  const isOwner = lv.userId === authUser?.uid;
                  return (
                    <tr key={lv.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900 dark:text-slate-100">
                          {lv.employeeName}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {deptMap.get(lv.departmentId) || 'Department'}
                        </p>
                      </td>
                      <td className="py-3 px-4 capitalize font-medium">{lv.leaveType}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs whitespace-nowrap">
                        {lv.startDate} → {lv.endDate}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right">{lv.totalDays}</td>
                      <td className="py-3 px-4 max-w-xs">
                        <p className="truncate text-slate-700 dark:text-slate-300" title={lv.reason}>
                          {lv.reason}
                        </p>
                        {lv.reviewNote && (
                          <p className="text-xs text-slate-500 truncate">Note: {lv.reviewNote}</p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <span
                          className={`font-medium uppercase ${
                            lv.status === 'approved'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : lv.status === 'rejected'
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {lv.status}
                        </span>
                        {lv.reviewedBy && (
                          <p className="text-[11px] text-slate-400">by {lv.reviewedBy}</p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {canApprove && lv.status === 'pending' && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setReviewTarget({ item: lv, decision: 'approved' });
                                  setReviewNote('');
                                }}
                                title="Approve Leave"
                                className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer"
                              >
                                <Check className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setReviewTarget({ item: lv, decision: 'rejected' });
                                  setReviewNote('');
                                }}
                                title="Reject Leave"
                                className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </>
                          )}
                          {((isOwner && lv.status === 'pending') ||
                            role === 'super_admin' ||
                            role === 'hr_manager') && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(lv)}
                              title="Delete Request"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
            <span className="font-mono tabular-nums">
              Page {page} of {totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Apply Leave Modal */}
      {applyOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800 mb-4">
              <h3 className="text-base font-semibold">Apply for Leave</h3>
              <button
                type="button"
                onClick={() => setApplyOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={(e) => void handleApplyLeave(e)} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Leave Type *
                </label>
                <select
                  value={form.leaveType}
                  onChange={(e) => setForm((f) => ({ ...f, leaveType: e.target.value as LeaveType }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="casual">Casual Leave</option>
                  <option value="sick">Sick Leave</option>
                  <option value="annual">Annual Leave</option>
                  <option value="emergency">Emergency Leave</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Start Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={form.startDate}
                    onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    End Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={form.endDate}
                    onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
              </div>
              <p className="text-xs font-mono text-slate-500">
                Total Duration: {calculateDaysInclusive(form.startDate, form.endDate)} day(s)
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Reason *
                </label>
                <textarea
                  required
                  rows={3}
                  value={form.reason}
                  onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}
                  placeholder="Describe the reason for your leave..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setApplyOpen(false)}
                  className="px-4 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
                >
                  {busy ? 'Submitting...' : 'Submit Application'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Review Decision Modal */}
      {reviewTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h3 className="text-base font-semibold mb-2">
              {reviewTarget.decision === 'approved' ? 'Approve Leave Request' : 'Reject Leave Request'}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 mb-4">
              {reviewTarget.item.employeeName} · {reviewTarget.item.totalDays} day(s) ({reviewTarget.item.startDate} to {reviewTarget.item.endDate})
            </p>
            <form onSubmit={(e) => void handleReviewSubmit(e)} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Review Note (Optional)
                </label>
                <textarea
                  rows={3}
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  placeholder="Add note for employee..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReviewTarget(null)}
                  className="px-4 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className={`px-4 py-2 text-sm font-medium rounded-lg text-white cursor-pointer ${
                    reviewTarget.decision === 'approved'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-red-600 hover:bg-red-700'
                  }`}
                >
                  Confirm {reviewTarget.decision === 'approved' ? 'Approval' : 'Rejection'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Leave Request"
        description={`Remove leave request for ${deleteTarget?.employeeName} (${deleteTarget?.startDate})?`}
        confirmLabel="Delete"
        destructive
        busy={busy}
        onConfirm={() => void handleDeleteLeave()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
