import React, { useMemo, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  Calculator,
  CheckCircle2,
  Download,
  FileText,
  Lock,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useToast } from '../components/ToastContext';
import { useOms } from '../context/OmsContext';
import { db, getFriendlyFirestoreMessage, handleFirestoreError, OperationType } from '../firebase';
import type { PayrollRecord } from '../types';
import { exportReport, generateSalarySlipPDF } from '../utils/exports';
import { formatCurrencyPKR, getKarachiDate, getKarachiMonth } from '../utils/karachiTime';

const PAGE_SIZE = 10;

export function PayrollView() {
  const {
    role,
    employees,
    departments,
    attendance,
    payroll,
    payrollProfiles,
    settings,
    logActivity,
    sendNotification,
  } = useOms();
  const { notify } = useToast();

  const isSuperAdmin = role === 'super_admin';
  const [selectedMonth, setSelectedMonth] = useState(getKarachiMonth());
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);

  const [editingRecord, setEditingRecord] = useState<PayrollRecord | null>(null);
  const [editBonus, setEditBonus] = useState(0);
  const [editOtherDeduction, setEditOtherDeduction] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState<PayrollRecord | null>(null);
  const [busy, setBusy] = useState(false);

  const deptMap = useMemo(() => {
    const m = new Map<string, string>();
    departments.forEach((d) => m.set(d.id, d.name));
    return m;
  }, [departments]);

  const empMap = useMemo(() => {
    const m = new Map<string, string>();
    employees.forEach((e) => m.set(e.id, e.employeeCode));
    return m;
  }, [employees]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return payroll.filter((p) => {
      if (selectedMonth && p.month !== selectedMonth) return false;
      if (statusFilter !== 'all' && p.paymentStatus !== statusFilter) return false;
      if (q) {
        return (
          p.employeeName.toLowerCase().includes(q) ||
          (deptMap.get(p.departmentId) || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [payroll, selectedMonth, statusFilter, searchTerm, deptMap]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const totals = useMemo(() => {
    return filtered.reduce(
      (acc, r) => {
        acc.gross += r.basicSalary + r.allowances + r.bonus;
        acc.deductions += r.attendanceDeduction + r.otherDeduction;
        acc.net += r.netSalary;
        if (r.paymentStatus === 'paid') acc.paidCount += 1;
        return acc;
      },
      { gross: 0, deductions: 0, net: 0, paidCount: 0 }
    );
  }, [filtered]);

  const handleGenerateMonthlyPayroll = async () => {
    if (!isSuperAdmin) return;
    const activeEmps = employees.filter((e) => e.employmentStatus !== 'terminated');
    if (activeEmps.length === 0) {
      notify('No active employees available to generate payroll.', 'error');
      return;
    }

    setBusy(true);
    let generatedCount = 0;
    try {
      for (const emp of activeEmps) {
        const profile = payrollProfiles.find((p) => p.employeeId === emp.id);
        const basicSalary = profile?.basicSalary ?? 60000;
        const allowances =
          (profile?.houseAllowance ?? 0) +
          (profile?.transportAllowance ?? 0) +
          (profile?.medicalAllowance ?? 0);
        const taxDeduction = profile?.taxDeduction ?? 0;

        const empMonthAtt = attendance.filter(
          (a) => a.employeeId === emp.id && a.date.startsWith(selectedMonth)
        );
        const presentDays = empMonthAtt.filter((a) => a.status === 'present').length;
        const lateDays = empMonthAtt.filter((a) => a.status === 'late' || a.isLate).length;
        const halfDays = empMonthAtt.filter((a) => a.status === 'half_day').length;
        const absentDays = empMonthAtt.filter((a) => a.status === 'absent').length;

        const dailyRate = basicSalary / 30;
        const latePenaltyDays = Math.floor(lateDays / 3);
        const attendanceDeduction = Math.round(
          (absentDays + halfDays * 0.5 + latePenaltyDays) * dailyRate
        );

        const existing = payroll.find((p) => p.employeeId === emp.id && p.month === selectedMonth);
        const bonus = existing?.bonus ?? 0;
        const otherDeduction = existing?.otherDeduction ?? taxDeduction;
        const netSalary = Math.max(
          0,
          Math.round(basicSalary + allowances + bonus - attendanceDeduction - otherDeduction)
        );

        const docId = `${emp.id}_${selectedMonth}`;
        const payload = {
          employeeId: emp.id,
          userId: emp.userId || '',
          employeeName: emp.fullName,
          departmentId: emp.departmentId,
          month: selectedMonth,
          basicSalary,
          allowances,
          bonus,
          attendanceDeduction,
          otherDeduction,
          presentDays,
          lateDays,
          halfDays,
          absentDays,
          netSalary,
          paymentStatus: existing?.paymentStatus ?? ('pending' as const),
          paidAt: existing?.paidAt ?? '',
          updatedAt: serverTimestamp(),
        };

        if (existing) {
          await updateDoc(doc(db, 'payroll', docId), payload);
        } else {
          await setDoc(doc(db, 'payroll', docId), {
            ...payload,
            createdAt: serverTimestamp(),
          });
        }
        generatedCount += 1;
      }

      await logActivity(
        'Generated Monthly Payroll',
        'payroll',
        `Calculated ${generatedCount} payroll record(s) for ${selectedMonth}`
      );
      notify(`Payroll generated for ${generatedCount} employee(s) (${selectedMonth}).`, 'success');
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.WRITE, 'payroll');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRecord) return;
    setBusy(true);
    try {
      const bonus = Math.max(0, Number(editBonus) || 0);
      const otherDeduction = Math.max(0, Number(editOtherDeduction) || 0);
      const netSalary = Math.max(
        0,
        Math.round(
          editingRecord.basicSalary +
            editingRecord.allowances +
            bonus -
            editingRecord.attendanceDeduction -
            otherDeduction
        )
      );
      await updateDoc(doc(db, 'payroll', editingRecord.id), {
        bonus,
        otherDeduction,
        netSalary,
        updatedAt: serverTimestamp(),
      });
      await logActivity(
        'Adjusted Payroll',
        'payroll',
        `${editingRecord.employeeName} (${editingRecord.month}): Net ${formatCurrencyPKR(netSalary)}`,
        editingRecord.id
      );
      notify('Payroll adjustment saved.', 'success');
      setEditingRecord(null);
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.UPDATE, `payroll/${editingRecord.id}`);
    } finally {
      setBusy(false);
    }
  };

  const handleMarkPaid = async (record: PayrollRecord) => {
    setBusy(true);
    try {
      const nextStatus = record.paymentStatus === 'paid' ? 'pending' : 'paid';
      const paidAt = nextStatus === 'paid' ? getKarachiDate() : '';
      await updateDoc(doc(db, 'payroll', record.id), {
        paymentStatus: nextStatus,
        paidAt,
        updatedAt: serverTimestamp(),
      });
      if (nextStatus === 'paid' && record.userId) {
        await sendNotification(
          record.userId,
          `Salary Disbursed (${record.month})`,
          `Your salary slip for ${record.month} (${formatCurrencyPKR(record.netSalary)}) has been marked as paid.`,
          'payroll',
          'payroll'
        );
      }
      await logActivity(
        `Payroll Marked ${nextStatus.toUpperCase()}`,
        'payroll',
        `${record.employeeName} (${record.month})`,
        record.id
      );
      notify(`Marked ${record.employeeName} as ${nextStatus}.`, 'success');
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.UPDATE, `payroll/${record.id}`);
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePayroll = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await deleteDoc(doc(db, 'payroll', deleteTarget.id));
      await logActivity('Deleted Payroll Entry', 'payroll', `${deleteTarget.employeeName} (${deleteTarget.month})`, deleteTarget.id);
      notify('Payroll entry deleted.', 'success');
      setDeleteTarget(null);
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.DELETE, `payroll/${deleteTarget.id}`);
    } finally {
      setBusy(false);
    }
  };

  const handleExport = (format: 'pdf' | 'xlsx' | 'csv') => {
    exportReport(
      {
        title: `Payroll Report — ${selectedMonth}`,
        subtitle: `${filtered.length} records · Currency: PKR`,
        filenameBase: `payroll_${selectedMonth}`,
        columns: [
          'Employee',
          'Department',
          'Basic',
          'Allowances',
          'Bonus',
          'Att. Deduct',
          'Tax/Other',
          'Net Salary',
          'Status',
        ],
        rows: filtered.map((r) => [
          r.employeeName,
          deptMap.get(r.departmentId) || r.departmentId,
          r.basicSalary,
          r.allowances,
          r.bonus,
          r.attendanceDeduction,
          r.otherDeduction,
          r.netSalary,
          r.paymentStatus.toUpperCase(),
        ]),
      },
      format
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            {isSuperAdmin ? 'Salary & Payroll Management' : 'My Salary Slips'}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" />
            {isSuperAdmin
              ? 'Attendance-based payroll calculation in PKR · Restricted to Super Admin'
              : 'Confidential personal salary history and downloadable PDF salary slips'}
          </p>
        </div>

        {isSuperAdmin && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleGenerateMonthlyPayroll()}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Calculator className="w-4 h-4" />
            {busy ? 'Calculating...' : `Generate ${selectedMonth} Payroll`}
          </button>
        )}
      </div>

      {/* Totals Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500">Gross Payroll</p>
          <p className="text-lg font-semibold font-mono tabular-nums mt-1">
            {formatCurrencyPKR(totals.gross)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total Deductions</p>
          <p className="text-lg font-semibold font-mono tabular-nums mt-1 text-red-600 dark:text-red-400">
            {formatCurrencyPKR(totals.deductions)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500">Net Payable</p>
          <p className="text-lg font-semibold font-mono tabular-nums mt-1 text-emerald-600 dark:text-emerald-400">
            {formatCurrencyPKR(totals.net)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500">Disbursed Slips</p>
          <p className="text-lg font-semibold font-mono tabular-nums mt-1">
            {totals.paidCount} / {filtered.length}
          </p>
        </div>
      </div>

      {/* Controls */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => {
              setSelectedMonth(e.target.value);
              setPage(1);
            }}
            className="px-3 py-1.5 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          />
          {isSuperAdmin && (
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setPage(1);
                }}
                placeholder="Search employee..."
                className="pl-9 pr-3 py-1.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
          )}
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-1.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          >
            <option value="all">All Statuses</option>
            <option value="paid">Paid</option>
            <option value="pending">Pending</option>
          </select>
        </div>

        {isSuperAdmin && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleExport('csv')}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              type="button"
              onClick={() => handleExport('xlsx')}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Excel
            </button>
            <button
              type="button"
              onClick={() => handleExport('pdf')}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> PDF
            </button>
          </div>
        )}
      </div>

      {/* Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/60 dark:bg-slate-950/40">
                <th className="py-3 px-4">Employee</th>
                <th className="py-3 px-4 text-right">Basic</th>
                <th className="py-3 px-4 text-right">Allowances</th>
                <th className="py-3 px-4 text-right">Bonus</th>
                <th className="py-3 px-4 text-right">Deductions</th>
                <th className="py-3 px-4 text-right">Net Salary</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {paged.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-500">
                    No payroll records found for {selectedMonth}.
                  </td>
                </tr>
              ) : (
                paged.map((rec) => (
                  <tr key={rec.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        {rec.employeeName}
                      </p>
                      <p className="text-xs font-mono text-slate-500">
                        {deptMap.get(rec.departmentId) || 'Dept'} · {rec.presentDays}P / {rec.lateDays}L / {rec.absentDays}A
                      </p>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs">
                      {formatCurrencyPKR(rec.basicSalary)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs">
                      {formatCurrencyPKR(rec.allowances)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs">
                      {formatCurrencyPKR(rec.bonus)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-red-600 dark:text-red-400">
                      -{formatCurrencyPKR(rec.attendanceDeduction + rec.otherDeduction)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                      {formatCurrencyPKR(rec.netSalary)}
                    </td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      <span
                        className={`font-semibold uppercase ${
                          rec.paymentStatus === 'paid'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {rec.paymentStatus}
                      </span>
                      {rec.paidAt && (
                        <p className="text-[11px] font-mono text-slate-400">{rec.paidAt}</p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            generateSalarySlipPDF(
                              rec,
                              settings.officeName,
                              settings.officeAddress,
                              deptMap.get(rec.departmentId) || 'Department',
                              empMap.get(rec.employeeId) || rec.employeeId
                            )
                          }
                          title="Download Salary Slip PDF"
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          Slip
                        </button>
                        {isSuperAdmin && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingRecord(rec);
                                setEditBonus(rec.bonus);
                                setEditOtherDeduction(rec.otherDeduction);
                              }}
                              className="px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              Adjust
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleMarkPaid(rec)}
                              title={rec.paymentStatus === 'paid' ? 'Mark Pending' : 'Mark Paid'}
                              className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer"
                            >
                              <CheckCircle2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(rec)}
                              title="Delete Payroll Entry"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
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

      {/* Adjust Bonus / Deduction Modal */}
      {editingRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800 mb-4">
              <h3 className="text-base font-semibold">
                Adjust Payroll — {editingRecord.employeeName}
              </h3>
              <button
                type="button"
                onClick={() => setEditingRecord(null)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveAdjustment(e)} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Performance / Festival Bonus (PKR)
                </label>
                <input
                  type="number"
                  min={0}
                  value={editBonus}
                  onChange={(e) => setEditBonus(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Tax & Other Deductions (PKR)
                </label>
                <input
                  type="number"
                  min={0}
                  value={editOtherDeduction}
                  onChange={(e) => setEditOtherDeduction(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingRecord(null)}
                  className="px-4 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
                >
                  Save Adjustment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Payroll Record"
        description={`Delete payroll slip for ${deleteTarget?.employeeName} (${deleteTarget?.month})?`}
        confirmLabel="Delete"
        destructive
        busy={busy}
        onConfirm={() => void handleDeletePayroll()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
