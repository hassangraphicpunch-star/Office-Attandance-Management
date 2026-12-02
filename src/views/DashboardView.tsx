import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock,
  Database,
  LogIn,
  LogOut,
  Megaphone,
  Users,
  Video,
} from 'lucide-react';
import { useOms } from '../context/OmsContext';
import { useToast } from '../components/ToastContext';
import { db, getFriendlyFirestoreMessage, handleFirestoreError, OperationType } from '../firebase';
import type { NavSection } from '../types';
import {
  evaluateCheckIn,
  evaluateCheckOut,
  formatTimestampKarachi,
  getKarachiDate,
  getKarachiMonth,
  getKarachiTimeHHmm,
} from '../utils/karachiTime';
import { loadOptionalDemoData } from '../utils/seedDemoData';

interface DashboardViewProps {
  onNavigate: (section: NavSection) => void;
}

export function DashboardView({ onNavigate }: DashboardViewProps) {
  const {
    authUser,
    userAccount,
    currentEmployee,
    role,
    employees,
    departments,
    attendance,
    leaves,
    tasks,
    announcements,
    meetings,
    settings,
    activityLogs,
    logActivity,
  } = useOms();
  const { notify } = useToast();

  const [clockBusy, setClockBusy] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const today = getKarachiDate();
  const currentMonth = getKarachiMonth();
  const isManagerial = role === 'super_admin' || role === 'hr_manager' || role === 'department_manager';

  // Scoped metrics strictly computed from live Firestore collections
  const scopedEmployees = useMemo(() => {
    if (role === 'department_manager' && userAccount?.departmentId) {
      return employees.filter((e) => e.departmentId === userAccount.departmentId);
    }
    return employees;
  }, [employees, role, userAccount?.departmentId]);

  const todayAttendance = useMemo(
    () =>
      attendance.filter(
        (a) =>
          a.date === today &&
          (role !== 'department_manager' ||
            !userAccount?.departmentId ||
            a.departmentId === userAccount.departmentId)
      ),
    [attendance, today, role, userAccount?.departmentId]
  );

  const myTodayAttendance = useMemo(() => {
    if (!currentEmployee) return null;
    return attendance.find((a) => a.employeeId === currentEmployee.id && a.date === today) ?? null;
  }, [attendance, currentEmployee, today]);

  const stats = useMemo(() => {
    const activeEmps = scopedEmployees.filter((e) => e.employmentStatus !== 'terminated');
    const presentToday = todayAttendance.filter(
      (a) => a.status === 'present' || a.status === 'late' || a.status === 'half_day'
    ).length;
    const lateToday = todayAttendance.filter((a) => a.isLate || a.status === 'late').length;
    const approvedLeavesToday = leaves.filter(
      (l) => l.status === 'approved' && l.startDate <= today && l.endDate >= today
    ).length;
    const onLeaveToday = Math.max(
      todayAttendance.filter((a) => a.status === 'on_leave').length,
      approvedLeavesToday
    );
    const explicitAbsent = todayAttendance.filter((a) => a.status === 'absent').length;
    const unmarkedOrAbsent = Math.max(
      explicitAbsent,
      Math.max(0, activeEmps.length - presentToday - onLeaveToday)
    );
    const pendingTasks = tasks.filter((t) => t.status !== 'completed').length;
    const upcomingMeetings = meetings.filter(
      (m) => m.status === 'scheduled' && m.meetingDate >= today
    ).length;

    return {
      totalEmployees: activeEmps.length,
      presentToday,
      absentToday: unmarkedOrAbsent,
      lateArrivals: lateToday,
      onLeave: onLeaveToday,
      totalDepartments: departments.length,
      pendingTasks,
      upcomingMeetings,
    };
  }, [scopedEmployees, todayAttendance, leaves, tasks, meetings, departments.length, today]);

  // Monthly Attendance Overview Chart (grouped by date in current PKT month)
  const monthlyAttendanceChart = useMemo(() => {
    const monthRecords = attendance.filter((a) => a.date.startsWith(currentMonth));
    const map = new Map<
      string,
      { date: string; present: number; late: number; absent: number; halfDay: number }
    >();
    for (const r of monthRecords) {
      const label = r.date.slice(5); // MM-DD
      const entry = map.get(label) ?? {
        date: label,
        present: 0,
        late: 0,
        absent: 0,
        halfDay: 0,
      };
      if (r.status === 'present') entry.present += 1;
      else if (r.status === 'late') entry.late += 1;
      else if (r.status === 'half_day') entry.halfDay += 1;
      else if (r.status === 'absent') entry.absent += 1;
      map.set(label, entry);
    }
    return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
  }, [attendance, currentMonth]);

  // Employee Performance / Task Completion Statistics
  const taskDistribution = useMemo(() => {
    const pending = tasks.filter((t) => t.status === 'pending').length;
    const inProgress = tasks.filter((t) => t.status === 'in_progress').length;
    const completed = tasks.filter((t) => t.status === 'completed').length;
    return [
      { name: 'Completed', value: completed, color: '#16a34a' },
      { name: 'In Progress', value: inProgress, color: '#4f46e5' },
      { name: 'Pending', value: pending, color: '#d97706' },
    ];
  }, [tasks]);

  // Leave Balance for current employee
  const myLeaveBalances = useMemo(() => {
    if (!currentEmployee) return [];
    const approved = leaves.filter(
      (l) => l.employeeId === currentEmployee.id && l.status === 'approved'
    );
    const used = { casual: 0, sick: 0, annual: 0, emergency: 0 };
    for (const l of approved) {
      used[l.leaveType] += l.totalDays;
    }
    return [
      { label: 'Casual Leave', used: used.casual, total: settings.casualLeaveQuota },
      { label: 'Sick Leave', used: used.sick, total: settings.sickLeaveQuota },
      { label: 'Annual Leave', used: used.annual, total: settings.annualLeaveQuota },
      { label: 'Emergency Leave', used: used.emergency, total: settings.emergencyLeaveQuota },
    ];
  }, [currentEmployee, leaves, settings]);

  const handleQuickCheckIn = async () => {
    if (!authUser || !currentEmployee) return;
    if (myTodayAttendance) {
      notify('Attendance already recorded for today.', 'info');
      return;
    }
    setClockBusy(true);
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
        'Employee Check-In',
        'attendance',
        `${currentEmployee.fullName} checked in at ${nowTime} PKT (${evalIn.status})`,
        docId
      );
      notify(`Checked in at ${nowTime} PKT (${evalIn.isLate ? 'Late' : 'On Time'}).`, 'success');
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.CREATE, 'attendance');
    } finally {
      setClockBusy(false);
    }
  };

  const handleQuickCheckOut = async () => {
    if (!myTodayAttendance || myTodayAttendance.checkOutTime) return;
    setClockBusy(true);
    try {
      const nowTime = getKarachiTimeHHmm();
      const evalOut = evaluateCheckOut(
        myTodayAttendance.checkInTime || settings.openingTime,
        nowTime,
        settings.closingTime,
        settings.halfDayHours,
        myTodayAttendance.isLate
      );
      if (!evalOut.isValidOrder) {
        notify('Check-out time must be later than check-in time.', 'error');
        setClockBusy(false);
        return;
      }
      await updateDoc(doc(db, 'attendance', myTodayAttendance.id), {
        checkOutTime: nowTime,
        workHours: evalOut.workHours,
        isEarlyDeparture: evalOut.isEarlyDeparture,
        status: evalOut.status,
        updatedAt: serverTimestamp(),
      });
      await logActivity(
        'Employee Check-Out',
        'attendance',
        `${myTodayAttendance.employeeName} checked out at ${nowTime} PKT (${evalOut.workHours}h)`,
        myTodayAttendance.id
      );
      notify(`Checked out at ${nowTime} PKT (${evalOut.workHours} hrs logged).`, 'success');
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.UPDATE, `attendance/${myTodayAttendance.id}`);
    } finally {
      setClockBusy(false);
    }
  };

  const handleSeedDemo = async () => {
    if (!authUser || !userAccount) return;
    setSeeding(true);
    try {
      await loadOptionalDemoData(authUser.uid, userAccount.displayName);
      await logActivity(
        'Loaded Optional Demo Data',
        'settings',
        'Initialized sample departments, employees, attendance, tasks, meetings, and payroll.'
      );
      notify('Sample office data loaded into Firestore.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load sample data.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  const upcomingMeetingsList = useMemo(
    () =>
      meetings
        .filter((m) => m.status === 'scheduled' && m.meetingDate >= today)
        .slice(0, 4),
    [meetings, today]
  );

  const recentAnnouncements = useMemo(() => announcements.slice(0, 3), [announcements]);

  return (
    <div className="space-y-6">
      {/* Optional Empty-Workspace Starter Banner for Admins */}
      {employees.length === 0 && (role === 'super_admin' || role === 'hr_manager') && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Initialize Your Office Workspace
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
              Your Cloud Firestore database is connected and empty. Start by creating departments and
              employees directly, or load optional sample office data to explore all modules.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('departments')}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              Create Department
            </button>
            <button
              type="button"
              disabled={seeding}
              onClick={() => void handleSeedDemo()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Database className="w-4 h-4" />
              {seeding ? 'Loading Sample Data...' : 'Load Sample Demo Data'}
            </button>
          </div>
        </div>
      )}

      {/* Self-Service Attendance Strip */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Today in Karachi · {today} · Office Hours {settings.openingTime}–{settings.closingTime} PKT
          </p>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
            {currentEmployee
              ? `Welcome, ${currentEmployee.fullName}`
              : `Welcome, ${userAccount?.displayName || 'Team Member'}`}
          </h2>
          {currentEmployee ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
              {myTodayAttendance
                ? `Check-In: ${myTodayAttendance.checkInTime || '--:--'} · Check-Out: ${
                    myTodayAttendance.checkOutTime || 'Active Shift'
                  } · Status: ${myTodayAttendance.status.replace('_', ' ').toUpperCase()}`
                : 'Not checked in yet for today.'}
            </p>
          ) : (
            <p className="text-xs text-amber-700 dark:text-amber-400 mt-1">
              No employee directory profile is linked to this email yet. Ask HR or Super Admin to link your profile.
            </p>
          )}
        </div>

        {currentEmployee && (
          <div className="flex items-center gap-3 shrink-0">
            {!myTodayAttendance ? (
              <button
                type="button"
                disabled={clockBusy}
                onClick={() => void handleQuickCheckIn()}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
              >
                <LogIn className="w-4 h-4" />
                {clockBusy ? 'Recording...' : 'Check In Now'}
              </button>
            ) : !myTodayAttendance.checkOutTime ? (
              <button
                type="button"
                disabled={clockBusy}
                onClick={() => void handleQuickCheckOut()}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-slate-900 dark:bg-indigo-600 text-white hover:opacity-90 disabled:opacity-60 transition-opacity cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-4 h-4" />
                {clockBusy ? 'Recording...' : 'Check Out'}
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
                Shift Completed ({myTodayAttendance.workHours}h)
              </span>
            )}
          </div>
        )}
      </div>

      {/* KPI Summary Grid */}
      {isManagerial ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {[
            { label: 'Total Employees', value: stats.totalEmployees, tone: 'text-slate-900 dark:text-slate-100', target: 'employees' as NavSection },
            { label: 'Present Today', value: stats.presentToday, tone: 'text-emerald-600 dark:text-emerald-400', target: 'attendance' as NavSection },
            { label: 'Absent Today', value: stats.absentToday, tone: 'text-red-600 dark:text-red-400', target: 'attendance' as NavSection },
            { label: 'Late Arrivals', value: stats.lateArrivals, tone: 'text-amber-600 dark:text-amber-400', target: 'attendance' as NavSection },
            { label: 'On Leave', value: stats.onLeave, tone: 'text-indigo-600 dark:text-indigo-400', target: 'leaves' as NavSection },
            { label: 'Total Departments', value: stats.totalDepartments, tone: 'text-slate-900 dark:text-slate-100', target: 'departments' as NavSection },
            { label: 'Pending Tasks', value: stats.pendingTasks, tone: 'text-amber-600 dark:text-amber-400', target: 'tasks' as NavSection },
            { label: 'Upcoming Meetings', value: stats.upcomingMeetings, tone: 'text-indigo-600 dark:text-indigo-400', target: 'meetings' as NavSection },
          ].map((kpi) => (
            <button
              key={kpi.label}
              type="button"
              onClick={() => onNavigate(kpi.target)}
              className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 hover:border-slate-300 dark:hover:border-slate-700 transition-colors cursor-pointer"
            >
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {kpi.label}
              </p>
              <p className={`text-2xl font-semibold font-mono tabular-nums mt-2 ${kpi.tone}`}>
                {kpi.value}
              </p>
            </button>
          ))}
        </div>
      ) : (
        /* Employee Leave Balance & Personal KPI Strip */
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {myLeaveBalances.map((b) => (
            <div
              key={b.label}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5"
            >
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{b.label}</p>
              <p className="text-2xl font-semibold font-mono tabular-nums mt-2 text-slate-900 dark:text-slate-100">
                {Math.max(0, b.total - b.used)}{' '}
                <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                  / {b.total} left
                </span>
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Interactive Analytics Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex items-center justify-between gap-4 mb-6">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Monthly Attendance Overview
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Live breakdown for {currentMonth} (Asia/Karachi)
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('attendance')}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              View Ledger <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {monthlyAttendanceChart.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
              <Clock className="w-6 h-6 mb-2 text-slate-400" />
              <p>No attendance entries recorded for {currentMonth} yet.</p>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyAttendanceChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                  <XAxis dataKey="date" tick={{ fontSize: 12 }} stroke="#64748b" />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} stroke="#64748b" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      border: '1px solid #1e293b',
                      borderRadius: '8px',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="present" name="Present" fill="#16a34a" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="late" name="Late" fill="#d97706" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="halfDay" name="Half Day" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="absent" name="Absent" fill="#dc2626" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Task & Performance Distribution */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Task Performance
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Completion breakdown across active tasks
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('tasks')}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              Tasks <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {tasks.length === 0 ? (
            <div className="h-56 flex flex-col items-center justify-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
              <p>No tasks assigned yet.</p>
            </div>
          ) : (
            <>
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={taskDistribution}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={45}
                      outerRadius={70}
                      paddingAngle={3}
                    >
                      {taskDistribution.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        border: '1px solid #1e293b',
                        borderRadius: '8px',
                        color: '#f8fafc',
                        fontSize: '12px',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2 mt-2 text-xs">
                {taskDistribution.map((item) => (
                  <div key={item.name} className="flex items-center justify-between">
                    <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                      <span
                        className="w-2.5 h-2.5 rounded-sm inline-block"
                        style={{ backgroundColor: item.color }}
                      />
                      {item.name}
                    </span>
                    <span className="font-mono tabular-nums font-medium">{item.value}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Bottom Operational Feed: Recent Activities, Upcoming Meetings, Announcements */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-4">
            Recent Office Activities
          </h3>
          {activityLogs.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-6 text-center">
              No recorded activities yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {activityLogs.slice(0, 6).map((log) => (
                <div key={log.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {log.action}
                    </span>
                    <span className="text-xs font-mono text-slate-400 shrink-0">
                      {formatTimestampKarachi(log.createdAt)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    {log.actorName} · {log.details}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Upcoming Meetings
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('meetings')}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              View All
            </button>
          </div>
          {upcomingMeetingsList.length === 0 ? (
            <div className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
              <Video className="w-5 h-5 mx-auto mb-2 text-slate-400" />
              No upcoming scheduled meetings.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {upcomingMeetingsList.map((m) => (
                <div key={m.id} className="py-3 first:pt-0 last:pb-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {m.title}
                  </p>
                  <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1">
                    {m.meetingDate} · {m.startTime}–{m.endTime} · {m.location}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Announcements
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('announcements')}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              Notice Board
            </button>
          </div>
          {recentAnnouncements.length === 0 ? (
            <div className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
              <Megaphone className="w-5 h-5 mx-auto mb-2 text-slate-400" />
              No notices published yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {recentAnnouncements.map((a) => (
                <div key={a.id} className="py-3 first:pt-0 last:pb-0">
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                    {a.category.toUpperCase()} · {a.publishDate}
                  </p>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                    {a.title}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Quick Action Strip for Managers */}
      {isManagerial && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Quick Navigation
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('employees')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Users className="w-3.5 h-3.5" /> Employees
            </button>
            <button
              type="button"
              onClick={() => onNavigate('leaves')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <CalendarDays className="w-3.5 h-3.5" /> Pending Leaves (
              {leaves.filter((l) => l.status === 'pending').length})
            </button>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Generate Reports
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
