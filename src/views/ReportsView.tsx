import React, { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { useOms } from '../context/OmsContext';
import { exportReport, type ExportFormat, type ReportExportPayload } from '../utils/exports';
import { getKarachiDate, getKarachiMonth } from '../utils/karachiTime';

type ReportKind =
  | 'daily_attendance'
  | 'monthly_attendance'
  | 'employees'
  | 'departments'
  | 'leaves'
  | 'payroll'
  | 'tasks';

export function ReportsView() {
  const { role, userAccount, employees, departments, attendance, leaves, payroll, tasks } = useOms();
  const isSuperAdmin = role === 'super_admin';

  const [reportType, setReportType] = useState<ReportKind>('daily_attendance');
  const [dateFilter, setDateFilter] = useState(getKarachiDate());
  const [monthFilter, setMonthFilter] = useState(getKarachiMonth());

  useEffect(() => {
    if (reportType === 'payroll' && !isSuperAdmin) {
      setReportType('daily_attendance');
    }
  }, [reportType, isSuperAdmin]);

  const scopedEmployees = useMemo(() => {
    if (role === 'department_manager' && userAccount?.departmentId) {
      return employees.filter((e) => e.departmentId === userAccount.departmentId);
    }
    return employees;
  }, [employees, role, userAccount?.departmentId]);

  const deptMap = useMemo(() => {
    const m = new Map<string, string>();
    departments.forEach((d) => m.set(d.id, d.name));
    return m;
  }, [departments]);

  const reportOptions: { id: ReportKind; label: string }[] = [
    { id: 'daily_attendance', label: 'Daily Attendance Report' },
    { id: 'monthly_attendance', label: 'Monthly Attendance Report' },
    { id: 'employees', label: 'Employee Report' },
    { id: 'departments', label: 'Department Report' },
    { id: 'leaves', label: 'Leave Report' },
    ...(isSuperAdmin ? [{ id: 'payroll' as ReportKind, label: 'Payroll Report' }] : []),
    { id: 'tasks', label: 'Task Performance Report' },
  ];

  const activePayload: ReportExportPayload = useMemo(() => {
    const safeDate = dateFilter || getKarachiDate();
    const safeMonth = monthFilter || getKarachiMonth();
    const effectiveType: ReportKind =
      reportType === 'payroll' && !isSuperAdmin ? 'daily_attendance' : reportType;

    switch (effectiveType) {
      case 'daily_attendance': {
        const rows = attendance.filter((a) => a.date === safeDate);
        return {
          title: 'Daily Attendance Report',
          subtitle: `Date: ${safeDate} · Asia/Karachi`,
          filenameBase: `daily_attendance_${safeDate}`,
          columns: ['Employee', 'Department', 'Check-In', 'Check-Out', 'Hours', 'Late (min)', 'Status'],
          rows: rows.map((r) => [
            r.employeeName,
            deptMap.get(r.departmentId) || r.departmentId,
            r.checkInTime || '--',
            r.checkOutTime || '--',
            r.workHours,
            r.lateMinutes,
            r.status.toUpperCase(),
          ]),
        };
      }
      case 'monthly_attendance': {
        const monthRows = attendance.filter((a) => a.date.startsWith(safeMonth));
        return {
          title: 'Monthly Attendance Summary Report',
          subtitle: `Month: ${safeMonth} · Asia/Karachi`,
          filenameBase: `monthly_attendance_${safeMonth}`,
          columns: ['Employee', 'Department', 'Present', 'Late', 'Half Day', 'Absent', 'On Leave', 'Total Hours'],
          rows: scopedEmployees.map((emp) => {
            const empAtt = monthRows.filter((a) => a.employeeId === emp.id);
            const present = empAtt.filter((a) => a.status === 'present').length;
            const late = empAtt.filter((a) => a.status === 'late').length;
            const half = empAtt.filter((a) => a.status === 'half_day').length;
            const absent = empAtt.filter((a) => a.status === 'absent').length;
            const onLeave = empAtt.filter((a) => a.status === 'on_leave').length;
            const hrs = empAtt.reduce((s, a) => s + a.workHours, 0).toFixed(1);
            return [
              emp.fullName,
              deptMap.get(emp.departmentId) || emp.departmentId,
              present,
              late,
              half,
              absent,
              onLeave,
              hrs,
            ];
          }),
        };
      }
      case 'employees':
        return {
          title: 'Employee Directory Report',
          subtitle: `Staff Count: ${scopedEmployees.length}`,
          filenameBase: 'employee_report',
          columns: ['Employee ID', 'Full Name', 'Email', 'Department', 'Designation', 'Joining Date', 'Status'],
          rows: scopedEmployees.map((e) => [
            e.employeeCode,
            e.fullName,
            e.workEmail,
            deptMap.get(e.departmentId) || e.departmentId,
            e.designation,
            e.joiningDate,
            e.employmentStatus.toUpperCase(),
          ]),
        };
      case 'departments':
        return {
          title: 'Department Operations Report',
          subtitle: `Total Departments: ${departments.length}`,
          filenameBase: 'department_report',
          columns: ['Code', 'Department Name', 'Manager', 'Location', 'Headcount', 'Active Tasks'],
          rows: departments.map((d) => {
            const mgr = employees.find((e) => e.id === d.managerEmployeeId);
            const headcount = employees.filter(
              (e) => e.departmentId === d.id && e.employmentStatus !== 'terminated'
            ).length;
            const openTasks = tasks.filter(
              (t) => t.departmentId === d.id && t.status !== 'completed'
            ).length;
            return [
              d.code,
              d.name,
              mgr ? mgr.fullName : 'Unassigned',
              d.location || '—',
              headcount,
              openTasks,
            ];
          }),
        };
      case 'leaves':
        return {
          title: 'Leave Management Report',
          subtitle: `Total Applications: ${leaves.length}`,
          filenameBase: 'leave_report',
          columns: ['Employee', 'Department', 'Type', 'Start Date', 'End Date', 'Days', 'Status', 'Reviewed By'],
          rows: leaves.map((l) => [
            l.employeeName,
            deptMap.get(l.departmentId) || l.departmentId,
            l.leaveType.toUpperCase(),
            l.startDate,
            l.endDate,
            l.totalDays,
            l.status.toUpperCase(),
            l.reviewedBy || '—',
          ]),
        };
      case 'payroll': {
        const pRows = payroll.filter((p) => p.month === safeMonth);
        return {
          title: 'Monthly Payroll Report',
          subtitle: `Month: ${safeMonth} · Currency: PKR`,
          filenameBase: `payroll_report_${safeMonth}`,
          columns: ['Employee', 'Department', 'Basic', 'Allowances', 'Bonus', 'Deductions', 'Net Salary', 'Status'],
          rows: pRows.map((p) => [
            p.employeeName,
            deptMap.get(p.departmentId) || p.departmentId,
            p.basicSalary,
            p.allowances,
            p.bonus,
            p.attendanceDeduction + p.otherDeduction,
            p.netSalary,
            p.paymentStatus.toUpperCase(),
          ]),
        };
      }
      case 'tasks':
        return {
          title: 'Task Performance Report',
          subtitle: `Total Tasks: ${tasks.length}`,
          filenameBase: 'task_performance_report',
          columns: ['Title', 'Assignee', 'Department', 'Priority', 'Deadline', 'Progress (%)', 'Status'],
          rows: tasks.map((t) => [
            t.title,
            t.assigneeName,
            deptMap.get(t.departmentId) || t.departmentId,
            t.priority.toUpperCase(),
            t.deadline,
            `${t.progress}%`,
            t.status.replace('_', ' ').toUpperCase(),
          ]),
        };
    }
  }, [reportType, isSuperAdmin, dateFilter, monthFilter, attendance, employees, scopedEmployees, departments, leaves, payroll, tasks, deptMap]);

  const handleDownload = (format: ExportFormat) => {
    exportReport(activePayload, format);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Reports & Analytics
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Preview live database reports and export as PDF, Excel (.xlsx), or CSV
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => handleDownload('pdf')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-indigo-600 text-white hover:opacity-90 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export PDF
          </button>
          <button
            type="button"
            onClick={() => handleDownload('xlsx')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export Excel
          </button>
          <button
            type="button"
            onClick={() => handleDownload('csv')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
        </div>
      </div>

      {/* Report Selector & Date Filter */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap gap-1.5">
          {reportOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setReportType(opt.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                reportType === opt.id
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="shrink-0">
          {reportType === 'daily_attendance' && (
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="px-3 py-1.5 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          )}
          {(reportType === 'monthly_attendance' || reportType === 'payroll') && (
            <input
              type="month"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="px-3 py-1.5 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          )}
        </div>
      </div>

      {/* Live Preview Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold">{activePayload.title}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">{activePayload.subtitle}</p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {activePayload.rows.length} row(s)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/60 dark:bg-slate-950/40">
                {activePayload.columns.map((col) => (
                  <th key={col} className="py-3 px-4 whitespace-nowrap">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {activePayload.rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={activePayload.columns.length}
                    className="py-12 text-center text-slate-500"
                  >
                    No records match this report filter.
                  </td>
                </tr>
              ) : (
                activePayload.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        className="py-2.5 px-4 font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap"
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
