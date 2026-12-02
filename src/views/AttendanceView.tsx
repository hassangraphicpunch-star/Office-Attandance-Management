import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  AlertCircle,
  Check,
  Clock,
  Download,
  LogIn,
  LogOut,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { useToast } from '../components/ToastContext';
import { useOms } from '../context/OmsContext';
import { db, getFriendlyFirestoreMessage, handleFirestoreError, OperationType } from '../firebase';
import type { AttendanceRecord, AttendanceStatus } from '../types';
import { exportReport } from '../utils/exports';
import {
  evaluateCheckIn,
  evaluateCheckOut,
  getKarachiDate,
  getKarachiTimeHHmm,
  timeToMinutes,
} from '../utils/karachiTime';

const PAGE_SIZE = 10;

export function AttendanceView() {
  const {
    authUser,
    userAccount,
    role,
    currentEmployee,
    employees,
    departments,
    attendance,
    settings,
    logActivity,
    sendNotification,
  } = useOms();
  const { notify } = useToast();

  const canManage = role === 'super_admin' || role === 'hr_manager' || role === 'department_manager';
  const canEditManual = role === 'super_admin' || role === 'hr_manager';

  const today = getKarachiDate();
  const [periodMode, setPeriodMode] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [selectedDate, setSelectedDate] = useState(today);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);

  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [correctionTarget, setCorrectionTarget] = useState<AttendanceRecord | null>(null);
  const [correctionForm, setCorrectionForm] = useState({
    requestedCheckIn: '09:00',
    requestedCheckOut: '18:00',
    reason: '',
  });
  const [manualForm, setManualForm] = useState({
    employeeId: '',
    date: today,
    checkInTime: '09:00',
    checkOutTime: '18:00',
    status: 'present' as AttendanceStatus,
  });
  const [busy, setBusy] = useState(false);

  const deptMap = useMemo(() => {
    const m = new Map<string, string>();
    departments.forEach((d) => m.set(d.id, d.name));
    return m;
  }, [departments]);

  const myTodayRecord = useMemo(() => {
    if (!currentEmployee) return null;
    return attendance.find((a) => a.employeeId === currentEmployee.id && a.date === today) ?? null;
  }, [attendance, currentEmployee, today]);

  const safeSelectedDate = /^\d{4}-\d{2}-\d{2}$/.test(selectedDate) ? selectedDate : today;

  const filteredRecords = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const refDate = new Date(`${safeSelectedDate}T00:00:00Z`);
    const weekAgo = new Date(refDate);
    weekAgo.setUTCDate(weekAgo.getUTCDate() - 6);
    const weekStartStr = weekAgo.toISOString().slice(0, 10);
    const monthPrefix = safeSelectedDate.slice(0, 7);

    return attendance.filter((rec) => {
      if (role === 'department_manager' && userAccount?.departmentId) {
        if (rec.departmentId !== userAccount.departmentId) return false;
      }
      if (periodMode === 'daily' && rec.date !== safeSelectedDate) return false;
      if (periodMode === 'weekly' && (rec.date < weekStartStr || rec.date > safeSelectedDate)) return false;
      if (periodMode === 'monthly' && !rec.date.startsWith(monthPrefix)) return false;

      if (statusFilter === 'corrections') {
        if (rec.correctionStatus !== 'pending') return false;
      } else if (statusFilter !== 'all' && rec.status !== statusFilter) {
        return false;
      }

      if (q) {
        const dName = (deptMap.get(rec.departmentId) || '').toLowerCase();
        return rec.employeeName.toLowerCase().includes(q) || dName.includes(q);
      }
      return true;
    });
  }, [attendance, periodMode, selectedDate, statusFilter, searchTerm, role, userAccount?.departmentId, deptMap]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const pagedRecords = filteredRecords.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const handleCheckIn = async () => {
    if (!authUser || !currentEmployee) {
      notify('Link an employee profile before checking in.', 'error');
      return;
    }
    if (myTodayRecord) {
      notify('Duplicate check-in prevented: attendance for today already exists.', 'error');
      return;
    }
    setBusy(true);
    try {
      const nowTime = getKarachiTimeHHmm();
      const evalIn = evaluateCheckIn(nowTime, settings.openingTime, settings.lateGraceMinutes);
      const docId = `${currentEmployee.id}_${today}`;
      await setDoc(doc(db, 'attendance', docId), {
        employeeId: currentEmployee.id,
        userId: authUser.uid,
        employeeName: currentEmployee.fullName,
        departmentId: currentEmployee.departmentId,
        date: today,
        checkInTime: nowTime,
        checkOutTime: '',
        status: evalIn.status,
        isLate: evalIn.isLate,
        lateMinutes: evalIn.lateMinutes,
        isEarlyDeparture: false,
        workHours: 0,
        correctionStatus: 'none',
        correctionReason: '',
        requestedCheckIn: '',
        requestedCheckOut: '',
        approvedBy: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logActivity(
        'Check-In Recorded',
        'attendance',
        `${currentEmployee.fullName} checked in at ${nowTime} PKT`,
        docId
      );
      notify(`Checked in at ${nowTime} PKT.`, 'success');
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.CREATE, 'attendance');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckOut = async () => {
    if (!myTodayRecord || myTodayRecord.checkOutTime) return;
    setBusy(true);
    try {
      const nowTime = getKarachiTimeHHmm();
      const evalOut = evaluateCheckOut(
        myTodayRecord.checkInTime || settings.openingTime,
        nowTime,
        settings.closingTime,
        settings.halfDayHours,
        myTodayRecord.isLate
      );
      if (!evalOut.isValidOrder) {
        notify('Check-out time must be later than check-in time.', 'error');
        setBusy(false);
        return;
      }
      await updateDoc(doc(db, 'attendance', myTodayRecord.id), {
        checkOutTime: nowTime,
        workHours: evalOut.workHours,
        isEarlyDeparture: evalOut.isEarlyDeparture,
        status: evalOut.status,
        updatedAt: serverTimestamp(),
      });
      await logActivity(
        'Check-Out Recorded',
        'attendance',
        `${myTodayRecord.employeeName} checked out at ${nowTime} PKT (${evalOut.workHours} hrs)`,
        myTodayRecord.id
      );
      notify(`Checked out at ${nowTime} PKT (${evalOut.workHours}h logged).`, 'success');
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.UPDATE, `attendance/${myTodayRecord.id}`);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctionTarget) return;
    if (
      correctionForm.requestedCheckOut &&
      timeToMinutes(correctionForm.requestedCheckOut) <= timeToMinutes(correctionForm.requestedCheckIn)
    ) {
      notify('Requested check-out time must be after check-in time.', 'error');
      return;
    }
    setBusy(true);
    try {
      await updateDoc(doc(db, 'attendance', correctionTarget.id), {
        correctionStatus: 'pending',
        correctionReason: correctionForm.reason.trim().slice(0, 500),
        requestedCheckIn: correctionForm.requestedCheckIn,
        requestedCheckOut: correctionForm.requestedCheckOut,
        updatedAt: serverTimestamp(),
      });
      const dept = departments.find((d) => d.id === correctionTarget.departmentId);
      if (dept?.managerUserId) {
        await sendNotification(
          dept.managerUserId,
          'Attendance Correction Request',
          `${correctionTarget.employeeName} requested an attendance correction for ${correctionTarget.date}.`,
          'attendance',
          'attendance'
        );
      }
      await logActivity(
        'Requested Attendance Correction',
        'attendance',
        `${correctionTarget.employeeName} for ${correctionTarget.date}`,
        correctionTarget.id
      );
      notify('Correction request submitted for manager approval.', 'success');
      setCorrectionTarget(null);
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.UPDATE, `attendance/${correctionTarget.id}`);
    } finally {
      setBusy(false);
    }
  };

  const handleApproveCorrection = async (rec: AttendanceRecord, approve: boolean) => {
    setBusy(true);
    try {
      if (!approve) {
        await updateDoc(doc(db, 'attendance', rec.id), {
          correctionStatus: 'rejected',
          approvedBy: userAccount?.displayName || 'Manager',
          updatedAt: serverTimestamp(),
        });
        if (rec.userId) {
          await sendNotification(
            rec.userId,
            'Attendance Correction Rejected',
            `Your correction request for ${rec.date} was rejected.`,
            'attendance',
            'attendance'
          );
        }
        notify('Correction request rejected.', 'info');
      } else {
        const newIn = rec.requestedCheckIn || rec.checkInTime || settings.openingTime;
        const newOut = rec.requestedCheckOut || rec.checkOutTime || '';
        const evalIn = evaluateCheckIn(newIn, settings.openingTime, settings.lateGraceMinutes);
        let status: AttendanceStatus = evalIn.status;
        let workHours = rec.workHours;
        let isEarlyDeparture = rec.isEarlyDeparture;

        if (newOut) {
          const evalOut = evaluateCheckOut(
            newIn,
            newOut,
            settings.closingTime,
            settings.halfDayHours,
            evalIn.isLate
          );
          if (evalOut.isValidOrder) {
            status = evalOut.status;
            workHours = evalOut.workHours;
            isEarlyDeparture = evalOut.isEarlyDeparture;
          }
        }

        await updateDoc(doc(db, 'attendance', rec.id), {
          checkInTime: newIn,
          checkOutTime: newOut,
          status,
          isLate: evalIn.isLate,
          lateMinutes: evalIn.lateMinutes,
          isEarlyDeparture,
          workHours,
          correctionStatus: 'approved',
          approvedBy: userAccount?.displayName || 'Manager',
          updatedAt: serverTimestamp(),
        });

        if (rec.userId) {
          await sendNotification(
            rec.userId,
            'Attendance Correction Approved',
            `Your attendance for ${rec.date} has been updated and approved.`,
            'attendance',
            'attendance'
          );
        }
        await logActivity(
          'Approved Attendance Correction',
          'attendance',
          `${rec.employeeName} (${rec.date}) updated to ${newIn}–${newOut || '--'}`,
          rec.id
        );
        notify('Attendance correction approved.', 'success');
      }
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.UPDATE, `attendance/${rec.id}`);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    const emp = employees.find((item) => item.id === manualForm.employeeId);
    if (!emp) {
      notify('Please select an employee.', 'error');
      return;
    }
    const docId = `${emp.id}_${manualForm.date}`;
    const existing = attendance.find((a) => a.id === docId);

    if (
      manualForm.status !== 'absent' &&
      manualForm.status !== 'on_leave' &&
      manualForm.checkOutTime &&
      timeToMinutes(manualForm.checkOutTime) <= timeToMinutes(manualForm.checkInTime)
    ) {
      notify('Check-out time must be later than check-in time.', 'error');
      return;
    }

    setBusy(true);
    try {
      let isLate = false;
      let lateMinutes = 0;
      let isEarlyDeparture = false;
      let workHours = 0;
      let finalStatus: AttendanceStatus = manualForm.status;

      if (manualForm.status !== 'absent' && manualForm.status !== 'on_leave') {
        const evalIn = evaluateCheckIn(
          manualForm.checkInTime,
          settings.openingTime,
          settings.lateGraceMinutes
        );
        isLate = evalIn.isLate;
        lateMinutes = evalIn.lateMinutes;
        if (manualForm.checkOutTime) {
          const evalOut = evaluateCheckOut(
            manualForm.checkInTime,
            manualForm.checkOutTime,
            settings.closingTime,
            settings.halfDayHours,
            isLate
          );
          workHours = evalOut.workHours;
          isEarlyDeparture = evalOut.isEarlyDeparture;
          finalStatus = manualForm.status === 'half_day' ? 'half_day' : evalOut.status;
        }
      }

      const payload = {
        employeeId: emp.id,
        userId: emp.userId || authUser?.uid || '',
        employeeName: emp.fullName,
        departmentId: emp.departmentId,
        date: manualForm.date,
        checkInTime:
          manualForm.status === 'absent' || manualForm.status === 'on_leave'
            ? ''
            : manualForm.checkInTime,
        checkOutTime:
          manualForm.status === 'absent' || manualForm.status === 'on_leave'
            ? ''
            : manualForm.checkOutTime,
        status: finalStatus,
        isLate,
        lateMinutes,
        isEarlyDeparture,
        workHours,
        correctionStatus: 'none' as const,
        correctionReason: '',
        requestedCheckIn: '',
        requestedCheckOut: '',
        approvedBy: userAccount?.displayName || '',
        updatedAt: serverTimestamp(),
      };

      if (existing) {
        await updateDoc(doc(db, 'attendance', docId), payload);
      } else {
        await setDoc(doc(db, 'attendance', docId), {
          ...payload,
          createdAt: serverTimestamp(),
        });
      }

      await logActivity(
        'Marked Attendance Record',
        'attendance',
        `${emp.fullName} on ${manualForm.date}: ${finalStatus}`,
        docId
      );
      notify(`Attendance saved for ${emp.fullName}.`, 'success');
      setManualModalOpen(false);
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.WRITE, `attendance/${docId}`);
    } finally {
      setBusy(false);
    }
  };

  const handleExport = (format: 'csv' | 'xlsx' | 'pdf') => {
    exportReport(
      {
        title: `Attendance Report (${periodMode.toUpperCase()})`,
        subtitle: `Reference Date: ${selectedDate} · Timezone: Asia/Karachi`,
        filenameBase: `attendance_${periodMode}`,
        columns: ['Date', 'Employee', 'Department', 'Check-In', 'Check-Out', 'Hours', 'Late (min)', 'Status'],
        rows: filteredRecords.map((r) => [
          r.date,
          r.employeeName,
          deptMap.get(r.departmentId) || r.departmentId,
          r.checkInTime || '--',
          r.checkOutTime || '--',
          r.workHours,
          r.lateMinutes,
          r.status.replace('_', ' ').toUpperCase(),
        ]),
      },
      format
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Attendance & Time Tracking
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Automatic Asia/Karachi timestamps · Opening {settings.openingTime} PKT ({settings.lateGraceMinutes} min grace)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {currentEmployee && !myTodayRecord && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCheckIn()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <LogIn className="w-4 h-4" />
              Check In
            </button>
          )}
          {currentEmployee && myTodayRecord && !myTodayRecord.checkOutTime && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCheckOut()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 dark:bg-indigo-600 text-white hover:opacity-90 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-4 h-4" />
              Check Out
            </button>
          )}
          {canEditManual && (
            <button
              type="button"
              onClick={() => {
                setManualForm({
                  employeeId: employees[0]?.id || '',
                  date: selectedDate,
                  checkInTime: settings.openingTime,
                  checkOutTime: settings.closingTime,
                  status: 'present',
                });
                setManualModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Mark / Edit Entry
            </button>
          )}
        </div>
      </div>

      {/* Period Switcher & Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(['daily', 'weekly', 'monthly'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setPeriodMode(m);
                  setPage(1);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer ${
                  periodMode === m
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <input
            type="date"
            value={selectedDate}
            onChange={(e) => {
              setSelectedDate(e.target.value);
              setPage(1);
            }}
            className="px-3 py-1.5 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-1.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          >
            <option value="all">All Statuses</option>
            <option value="present">Present</option>
            <option value="late">Late</option>
            <option value="half_day">Half Day</option>
            <option value="absent">Absent</option>
            <option value="on_leave">On Leave</option>
            <option value="corrections">Pending Corrections</option>
          </select>
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('pdf')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> PDF
          </button>
        </div>
      </div>

      {/* Attendance Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/60 dark:bg-slate-950/40">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Employee</th>
                <th className="py-3 px-4">Check-In</th>
                <th className="py-3 px-4">Check-Out</th>
                <th className="py-3 px-4 text-right">Work Hrs</th>
                <th className="py-3 px-4">Status & Flags</th>
                <th className="py-3 px-4">Correction</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {pagedRecords.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-500 dark:text-slate-400">
                    No attendance records found for this period.
                  </td>
                </tr>
              ) : (
                pagedRecords.map((rec) => {
                  const isOwn = rec.userId === authUser?.uid;
                  return (
                    <tr key={rec.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono tabular-nums text-xs whitespace-nowrap">
                        {rec.date}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900 dark:text-slate-100">
                          {rec.employeeName}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {deptMap.get(rec.departmentId) || 'Department'}
                        </p>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs">
                        {rec.checkInTime ? `${rec.checkInTime} PKT` : '—'}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs">
                        {rec.checkOutTime ? `${rec.checkOutTime} PKT` : '—'}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-right">
                        {rec.workHours > 0 ? `${rec.workHours.toFixed(1)}h` : '—'}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <span
                          className={`font-medium ${
                            rec.status === 'present'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : rec.status === 'late'
                              ? 'text-amber-700 dark:text-amber-400'
                              : rec.status === 'half_day'
                              ? 'text-indigo-700 dark:text-indigo-400'
                              : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {rec.status.replace('_', ' ').toUpperCase()}
                        </span>
                        {rec.isLate && (
                          <span className="text-slate-500 dark:text-slate-400 ml-1.5 font-mono">
                            (+{rec.lateMinutes}m)
                          </span>
                        )}
                        {rec.isEarlyDeparture && (
                          <span className="text-amber-600 dark:text-amber-400 ml-1.5">
                            · Early Out
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        {rec.correctionStatus === 'pending' ? (
                          <div>
                            <span className="font-medium text-amber-700 dark:text-amber-400">
                              Pending ({rec.requestedCheckIn}–{rec.requestedCheckOut || '--'})
                            </span>
                            <p className="text-slate-500 truncate max-w-[180px]" title={rec.correctionReason}>
                              {rec.correctionReason}
                            </p>
                          </div>
                        ) : rec.correctionStatus !== 'none' ? (
                          <span className="capitalize text-slate-500">
                            {rec.correctionStatus}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {canManage && rec.correctionStatus === 'pending' && (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleApproveCorrection(rec, true)}
                                title="Approve Correction"
                                className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer"
                              >
                                <Check className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleApproveCorrection(rec, false)}
                                title="Reject Correction"
                                className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </>
                          )}
                          {isOwn && rec.correctionStatus !== 'pending' && (
                            <button
                              type="button"
                              onClick={() => {
                                setCorrectionTarget(rec);
                                setCorrectionForm({
                                  requestedCheckIn: rec.checkInTime || settings.openingTime,
                                  requestedCheckOut: rec.checkOutTime || settings.closingTime,
                                  reason: '',
                                });
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <AlertCircle className="w-3.5 h-3.5" />
                              Request Fix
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
              Page {page} of {totalPages} · {filteredRecords.length} records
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

      {/* Correction Request Modal */}
      {correctionTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800 mb-4">
              <h3 className="text-base font-semibold">
                Request Correction ({correctionTarget.date})
              </h3>
              <button
                type="button"
                onClick={() => setCorrectionTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSubmitCorrection(e)} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Correct Check-In
                  </label>
                  <input
                    type="time"
                    required
                    value={correctionForm.requestedCheckIn}
                    onChange={(e) =>
                      setCorrectionForm((f) => ({ ...f, requestedCheckIn: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Correct Check-Out
                  </label>
                  <input
                    type="time"
                    value={correctionForm.requestedCheckOut}
                    onChange={(e) =>
                      setCorrectionForm((f) => ({ ...f, requestedCheckOut: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Reason for Correction *
                </label>
                <textarea
                  required
                  rows={3}
                  value={correctionForm.reason}
                  onChange={(e) => setCorrectionForm((f) => ({ ...f, reason: e.target.value }))}
                  placeholder="Explain missed check-in/out or system issue..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCorrectionTarget(null)}
                  className="px-4 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
                >
                  Submit Request
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manual Admin / HR Attendance Modal */}
      {manualModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800 mb-4">
              <h3 className="text-base font-semibold flex items-center gap-2">
                <Clock className="w-4 h-4 text-indigo-600" />
                Mark / Update Attendance
              </h3>
              <button
                type="button"
                onClick={() => setManualModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveManual(e)} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Employee *
                </label>
                <select
                  required
                  value={manualForm.employeeId}
                  onChange={(e) => setManualForm((f) => ({ ...f, employeeId: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.fullName} ({emp.employeeCode})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={manualForm.date}
                    onChange={(e) => setManualForm((f) => ({ ...f, date: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Status *
                  </label>
                  <select
                    value={manualForm.status}
                    onChange={(e) =>
                      setManualForm((f) => ({ ...f, status: e.target.value as AttendanceStatus }))
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  >
                    <option value="present">Present (Full Day)</option>
                    <option value="late">Late</option>
                    <option value="half_day">Half Day</option>
                    <option value="absent">Absent</option>
                    <option value="on_leave">On Leave</option>
                  </select>
                </div>
              </div>
              {manualForm.status !== 'absent' && manualForm.status !== 'on_leave' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Check-In Time
                    </label>
                    <input
                      type="time"
                      required
                      value={manualForm.checkInTime}
                      onChange={(e) =>
                        setManualForm((f) => ({ ...f, checkInTime: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Check-Out Time
                    </label>
                    <input
                      type="time"
                      value={manualForm.checkOutTime}
                      onChange={(e) =>
                        setManualForm((f) => ({ ...f, checkOutTime: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    />
                  </div>
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setManualModalOpen(false)}
                  className="px-4 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
                >
                  Save Attendance
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
