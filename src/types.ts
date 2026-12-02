export type UserRole = 'super_admin' | 'hr_manager' | 'department_manager' | 'employee';

export type NavSection =
  | 'dashboard'
  | 'employees'
  | 'attendance'
  | 'leaves'
  | 'departments'
  | 'tasks'
  | 'payroll'
  | 'announcements'
  | 'meetings'
  | 'reports'
  | 'settings';

export interface UserAccount {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  departmentId?: string;
  employeeId?: string;
  photoURL?: string;
  status: 'active' | 'inactive';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type EmploymentStatus = 'active' | 'on_leave' | 'probation' | 'terminated';

export interface Employee {
  id: string;
  employeeCode: string;
  userId?: string;
  fullName: string;
  workEmail: string;
  photoURL?: string;
  departmentId: string;
  designation: string;
  joiningDate: string; // YYYY-MM-DD
  employmentStatus: EmploymentStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface EmployeePrivateDetails {
  employeeId: string;
  userId?: string;
  phone: string;
  cnic: string;
  address: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  updatedAt?: unknown;
}

export interface PayrollProfile {
  id: string;
  employeeId: string;
  userId?: string;
  basicSalary: number;
  houseAllowance: number;
  transportAllowance: number;
  medicalAllowance: number;
  taxDeduction: number;
  updatedAt?: unknown;
}

export interface Department {
  id: string;
  name: string;
  code: string;
  description: string;
  managerEmployeeId?: string;
  managerUserId?: string;
  location?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AttendanceStatus = 'present' | 'late' | 'half_day' | 'absent' | 'on_leave';
export type CorrectionStatus = 'none' | 'pending' | 'approved' | 'rejected';

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  userId: string;
  employeeName: string;
  departmentId: string;
  date: string; // YYYY-MM-DD
  checkInTime?: string; // HH:mm
  checkOutTime?: string; // HH:mm
  status: AttendanceStatus;
  isLate: boolean;
  lateMinutes: number;
  isEarlyDeparture: boolean;
  workHours: number;
  correctionStatus: CorrectionStatus;
  correctionReason?: string;
  requestedCheckIn?: string;
  requestedCheckOut?: string;
  approvedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type LeaveType = 'casual' | 'sick' | 'annual' | 'emergency';
export type LeaveStatus = 'pending' | 'approved' | 'rejected';

export interface LeaveRequest {
  id: string;
  employeeId: string;
  userId: string;
  employeeName: string;
  departmentId: string;
  leaveType: LeaveType;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  totalDays: number;
  reason: string;
  status: LeaveStatus;
  reviewedBy?: string;
  reviewNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'pending' | 'in_progress' | 'completed';

export interface TaskItem {
  id: string;
  title: string;
  description?: string;
  assigneeEmployeeId: string;
  assigneeUserId?: string;
  assigneeName: string;
  departmentId: string;
  createdByUserId: string;
  createdByName: string;
  priority: TaskPriority;
  deadline: string; // YYYY-MM-DD
  status: TaskStatus;
  progress: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TaskComment {
  id: string;
  taskId: string;
  authorUserId: string;
  authorName: string;
  content: string;
  createdAt?: unknown;
}

export interface PayrollRecord {
  id: string;
  employeeId: string;
  userId?: string;
  employeeName: string;
  departmentId: string;
  month: string; // YYYY-MM
  basicSalary: number;
  allowances: number;
  bonus: number;
  attendanceDeduction: number;
  otherDeduction: number;
  presentDays: number;
  lateDays: number;
  halfDays: number;
  absentDays: number;
  netSalary: number;
  paymentStatus: 'pending' | 'paid';
  paidAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AnnouncementCategory = 'general' | 'holiday' | 'meeting' | 'urgent';

export interface Announcement {
  id: string;
  title: string;
  content: string;
  category: AnnouncementCategory;
  isPinned: boolean;
  authorUserId: string;
  authorName: string;
  publishDate: string; // YYYY-MM-DD
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Meeting {
  id: string;
  title: string;
  meetingDate: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  location: string;
  description?: string;
  organizerUserId: string;
  organizerName: string;
  participantIds: string[];
  participantNames: string[];
  status: 'scheduled' | 'completed' | 'cancelled';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AppNotification {
  id: string;
  recipientUserId: string;
  title: string;
  message: string;
  type: 'announcement' | 'leave' | 'task' | 'attendance' | 'meeting' | 'payroll';
  isRead: boolean;
  linkView?: string;
  createdAt?: unknown;
}

export interface OfficeSettings {
  id: string;
  officeName: string;
  officeLogoUrl?: string;
  officeAddress: string;
  timezone: string;
  workingDays: string[];
  openingTime: string; // HH:mm
  closingTime: string; // HH:mm
  lateGraceMinutes: number;
  halfDayHours: number;
  casualLeaveQuota: number;
  sickLeaveQuota: number;
  annualLeaveQuota: number;
  emergencyLeaveQuota: number;
  updatedBy?: string;
  updatedAt?: unknown;
}

export interface ActivityLog {
  id: string;
  actorUserId: string;
  actorName: string;
  action: string;
  module:
    | 'employees'
    | 'attendance'
    | 'leaves'
    | 'departments'
    | 'tasks'
    | 'payroll'
    | 'announcements'
    | 'meetings'
    | 'settings'
    | 'auth';
  targetId?: string;
  details: string;
  createdAt?: unknown;
}
