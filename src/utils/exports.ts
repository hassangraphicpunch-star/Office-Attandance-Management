import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { PayrollRecord } from '../types';
import { formatCurrencyPKR, getKarachiDate } from './karachiTime';

export type ExportFormat = 'pdf' | 'xlsx' | 'csv';

export interface ReportExportPayload {
  title: string;
  subtitle: string;
  filenameBase: string;
  columns: string[];
  rows: (string | number)[][];
}

export function exportReport(payload: ReportExportPayload, format: ExportFormat): void {
  const stamp = getKarachiDate();
  const filename = `${payload.filenameBase}_${stamp}`;

  if (format === 'csv') {
    const escapeCsv = (val: string | number) => {
      const s = String(val ?? '');
      if (/[",\n]/.test(s)) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };
    const csvContent = [
      payload.columns.map(escapeCsv).join(','),
      ...payload.rows.map((row) => row.map(escapeCsv).join(',')),
    ].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    triggerDownload(blob, `${filename}.csv`);
    return;
  }

  if (format === 'xlsx') {
    const worksheet = XLSX.utils.aoa_to_sheet([
      [payload.title],
      [payload.subtitle],
      [],
      payload.columns,
      ...payload.rows,
    ]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Report');
    XLSX.writeFile(workbook, `${filename}.xlsx`);
    return;
  }

  // PDF Export
  const doc = new jsPDF({ orientation: payload.columns.length > 6 ? 'landscape' : 'portrait' });
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text(payload.title, 14, 18);

  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(`${payload.subtitle} · Generated ${stamp} (Asia/Karachi)`, 14, 25);

  autoTable(doc, {
    startY: 32,
    head: [payload.columns],
    body: payload.rows.map((r) => r.map((c) => String(c ?? ''))),
    styles: { fontSize: 8.5, cellPadding: 3 },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255] },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  doc.save(`${filename}.pdf`);
}

export function generateSalarySlipPDF(
  record: PayrollRecord,
  officeName: string,
  officeAddress: string,
  departmentName: string,
  employeeCode: string
): void {
  const doc = new jsPDF();
  doc.setFontSize(18);
  doc.setTextColor(15, 23, 42);
  doc.text(officeName || 'Meridian Office', 14, 20);

  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(officeAddress || 'Karachi, Pakistan', 14, 26);

  doc.setDrawColor(226, 232, 240);
  doc.line(14, 31, 196, 31);

  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(`Salary Slip — ${record.month}`, 14, 40);

  autoTable(doc, {
    startY: 46,
    theme: 'plain',
    styles: { fontSize: 9.5, cellPadding: 2.5 },
    body: [
      ['Employee Name', record.employeeName, 'Employee ID', employeeCode || record.employeeId],
      ['Department', departmentName, 'Pay Period', record.month],
      ['Payment Status', record.paymentStatus.toUpperCase(), 'Paid Date', record.paidAt || 'Pending'],
    ],
  });

  const afterMetaY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 76;

  autoTable(doc, {
    startY: afterMetaY + 6,
    head: [['Earnings & Attendance Breakdown', 'Details / Amount']],
    body: [
      ['Basic Salary', formatCurrencyPKR(record.basicSalary)],
      ['Allowances (House / Transport / Medical)', formatCurrencyPKR(record.allowances)],
      ['Performance / Other Bonus', formatCurrencyPKR(record.bonus)],
      ['Attendance Summary', `${record.presentDays} Present · ${record.lateDays} Late · ${record.halfDays} Half-Day · ${record.absentDays} Absent`],
      ['Attendance Deduction', `- ${formatCurrencyPKR(record.attendanceDeduction)}`],
      ['Tax & Other Deductions', `- ${formatCurrencyPKR(record.otherDeduction)}`],
      ['Net Payable Salary', formatCurrencyPKR(record.netSalary)],
    ],
    styles: { fontSize: 10, cellPadding: 4 },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255] },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 150;
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`Computer-generated payroll slip · ${officeName} · Generated ${getKarachiDate()} PKT`, 14, finalY + 14);

  doc.save(`Salary_Slip_${record.employeeName.replace(/\s+/g, '_')}_${record.month}.pdf`);
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
