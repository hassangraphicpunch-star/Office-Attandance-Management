import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import type {
  ActivityLog,
  Announcement,
  AppNotification,
  AttendanceRecord,
  Department,
  Employee,
  LeaveRequest,
  Meeting,
  OfficeSettings,
  PayrollProfile,
  PayrollRecord,
  TaskItem,
  UserAccount,
  UserRole,
} from '../types';

const DEFAULT_SETTINGS: OfficeSettings = {
  id: 'office_config',
  officeName: 'Meridian Technologies',
  officeLogoUrl: '',
  officeAddress: 'Shahrah-e-Faisal, Karachi, Pakistan',
  timezone: 'Asia/Karachi',
  workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
  openingTime: '09:00',
  closingTime: '18:00',
  lateGraceMinutes: 15,
  halfDayHours: 4,
  casualLeaveQuota: 10,
  sickLeaveQuota: 8,
  annualLeaveQuota: 15,
  emergencyLeaveQuota: 5,
};

interface OmsContextValue {
  authUser: User | null;
  userAccount: UserAccount | null;
  currentEmployee: Employee | null;
  role: UserRole;
  authLoading: boolean;
  dataLoading: boolean;
  users: UserAccount[];
  employees: Employee[];
  departments: Department[];
  attendance: AttendanceRecord[];
  leaves: LeaveRequest[];
  tasks: TaskItem[];
  payroll: PayrollRecord[];
  payrollProfiles: PayrollProfile[];
  announcements: Announcement[];
  meetings: Meeting[];
  notifications: AppNotification[];
  settings: OfficeSettings;
  activityLogs: ActivityLog[];
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  logActivity: (
    action: string,
    module: ActivityLog['module'],
    details: string,
    targetId?: string
  ) => Promise<void>;
  sendNotification: (
    recipientUserId: string,
    title: string,
    message: string,
    type: AppNotification['type'],
    linkView?: string
  ) => Promise<void>;
  markNotificationRead: (notificationId: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
}

const OmsContext = createContext<OmsContextValue | null>(null);

export function OmsProvider({ children }: { children: React.ReactNode }) {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [userAccount, setUserAccount] = useState<UserAccount | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [dataLoading, setDataLoading] = useState(false);

  const [users, setUsers] = useState<UserAccount[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [payroll, setPayroll] = useState<PayrollRecord[]>([]);
  const [payrollProfiles, setPayrollProfiles] = useState<PayrollProfile[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [settings, setSettings] = useState<OfficeSettings>(DEFAULT_SETTINGS);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);

  // Bootstrap or load user account on Auth state changes
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setAuthUser(fbUser);
      if (!fbUser) {
        setUserAccount(null);
        setUsers([]);
        setEmployees([]);
        setDepartments([]);
        setAttendance([]);
        setLeaves([]);
        setTasks([]);
        setPayroll([]);
        setPayrollProfiles([]);
        setAnnouncements([]);
        setMeetings([]);
        setNotifications([]);
        setActivityLogs([]);
        setAuthLoading(false);
        return;
      }

      setAuthLoading(true);
      const userDocRef = doc(db, 'users', fbUser.uid);
      try {
        const snap = await getDoc(userDocRef);
        const isBootAdmin =
          fbUser.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() &&
          fbUser.emailVerified;

        if (!snap.exists()) {
          // Check if an employee record already exists for this workEmail
          let matchedEmployeeId = '';
          let matchedDepartmentId = '';
          try {
            const empQuery = query(
              collection(db, 'employees'),
              where('employmentStatus', 'in', ['active', 'on_leave', 'probation'])
            );
            const empSnaps = await getDocs(empQuery);
            const match = empSnaps.docs.find(
              (d) => (d.data().workEmail as string)?.toLowerCase() === fbUser.email?.toLowerCase()
            );
            if (match) {
              matchedEmployeeId = match.id;
              matchedDepartmentId = (match.data().departmentId as string) || '';
              if (!match.data().userId) {
                await updateDoc(doc(db, 'employees', match.id), {
                  userId: fbUser.uid,
                  photoURL: (match.data().photoURL as string) || fbUser.photoURL || '',
                  updatedAt: serverTimestamp(),
                });
              }
            }
          } catch {
            // Directory empty or inaccessible before profile creation
          }

          const initialRole: UserRole = isBootAdmin ? 'super_admin' : 'employee';
          const newProfile = {
            uid: fbUser.uid,
            email: fbUser.email || '',
            displayName: fbUser.displayName || fbUser.email?.split('@')[0] || 'Office Member',
            role: initialRole,
            departmentId: matchedDepartmentId,
            employeeId: matchedEmployeeId,
            photoURL: fbUser.photoURL || '',
            status: 'active' as const,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          await setDoc(userDocRef, newProfile);

          if (initialRole === 'super_admin') {
            const settingsRef = doc(db, 'settings', 'office_config');
            const settingsSnap = await getDoc(settingsRef);
            if (!settingsSnap.exists()) {
              await setDoc(settingsRef, {
                officeName: DEFAULT_SETTINGS.officeName,
                officeLogoUrl: '',
                officeAddress: DEFAULT_SETTINGS.officeAddress,
                timezone: DEFAULT_SETTINGS.timezone,
                workingDays: DEFAULT_SETTINGS.workingDays,
                openingTime: DEFAULT_SETTINGS.openingTime,
                closingTime: DEFAULT_SETTINGS.closingTime,
                lateGraceMinutes: DEFAULT_SETTINGS.lateGraceMinutes,
                halfDayHours: DEFAULT_SETTINGS.halfDayHours,
                casualLeaveQuota: DEFAULT_SETTINGS.casualLeaveQuota,
                sickLeaveQuota: DEFAULT_SETTINGS.sickLeaveQuota,
                annualLeaveQuota: DEFAULT_SETTINGS.annualLeaveQuota,
                emergencyLeaveQuota: DEFAULT_SETTINGS.emergencyLeaveQuota,
                updatedBy: fbUser.uid,
                updatedAt: serverTimestamp(),
              });
            }
          }

          setUserAccount({ id: fbUser.uid, ...newProfile });
        } else {
          const data = snap.data() as Omit<UserAccount, 'id'>;
          // Ensure bootstrapped admin email retains super_admin if needed
          if (isBootAdmin && data.role !== 'super_admin') {
            await updateDoc(userDocRef, { role: 'super_admin', updatedAt: serverTimestamp() });
            setUserAccount({ id: snap.id, ...data, role: 'super_admin' });
          } else {
            setUserAccount({ id: snap.id, ...data });
          }
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `users/${fbUser.uid}`);
      } finally {
        setAuthLoading(false);
      }
    });

    return () => unsub();
  }, []);

  // Live subscription to current user's own account doc (captures role/status changes)
  useEffect(() => {
    if (!authUser) return;
    const unsub = onSnapshot(
      doc(db, 'users', authUser.uid),
      (snap) => {
        if (snap.exists()) {
          setUserAccount({ id: snap.id, ...(snap.data() as Omit<UserAccount, 'id'>) });
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${authUser.uid}`)
    );
    return () => unsub();
  }, [authUser]);

  // Real-time collection listeners strictly aligned with Firestore Security Rules
  useEffect(() => {
    if (!authUser || !userAccount) return;

    setDataLoading(true);
    const uid = authUser.uid;
    const role = userAccount.role;
    const isAdminOrHr = role === 'super_admin' || role === 'hr_manager';
    const isManagerial = isAdminOrHr || role === 'department_manager';
    const isSuperAdmin = role === 'super_admin';

    const unsubs: (() => void)[] = [];

    // 1. Settings
    unsubs.push(
      onSnapshot(
        doc(db, 'settings', 'office_config'),
        (snap) => {
          if (snap.exists()) {
            setSettings({ id: snap.id, ...(snap.data() as Omit<OfficeSettings, 'id'>) });
          }
          setDataLoading(false);
        },
        (err) => handleFirestoreError(err, OperationType.GET, 'settings/office_config')
      )
    );

    // 2. Departments
    unsubs.push(
      onSnapshot(
        query(collection(db, 'departments'), where('code', '!=', '')),
        (snap) => {
          setDepartments(
            snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<Department, 'id'>) }))
              .sort((a, b) => a.name.localeCompare(b.name))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'departments')
      )
    );

    // 3. Employees
    const empRef = isManagerial
      ? collection(db, 'employees')
      : query(
          collection(db, 'employees'),
          where('employmentStatus', 'in', ['active', 'on_leave', 'probation'])
        );
    unsubs.push(
      onSnapshot(
        empRef,
        (snap) => {
          setEmployees(
            snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<Employee, 'id'>) }))
              .sort((a, b) => a.fullName.localeCompare(b.fullName))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'employees')
      )
    );

    // 4. Attendance
    const attRef = isManagerial
      ? collection(db, 'attendance')
      : query(collection(db, 'attendance'), where('userId', '==', uid));
    unsubs.push(
      onSnapshot(
        attRef,
        (snap) => {
          setAttendance(
            snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<AttendanceRecord, 'id'>) }))
              .sort((a, b) => b.date.localeCompare(a.date))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'attendance')
      )
    );

    // 5. Leaves
    const leavesRef = isManagerial
      ? collection(db, 'leaves')
      : query(collection(db, 'leaves'), where('userId', '==', uid));
    unsubs.push(
      onSnapshot(
        leavesRef,
        (snap) => {
          setLeaves(
            snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<LeaveRequest, 'id'>) }))
              .sort((a, b) => b.startDate.localeCompare(a.startDate))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'leaves')
      )
    );

    // 6. Tasks
    const tasksRef = isManagerial
      ? collection(db, 'tasks')
      : query(collection(db, 'tasks'), where('assigneeUserId', '==', uid));
    unsubs.push(
      onSnapshot(
        tasksRef,
        (snap) => {
          setTasks(
            snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<TaskItem, 'id'>) }))
              .sort((a, b) => a.deadline.localeCompare(b.deadline))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'tasks')
      )
    );

    // 7. Payroll & Payroll Profiles (Super Admin full access; others own records only)
    const payrollRef = isSuperAdmin
      ? collection(db, 'payroll')
      : query(collection(db, 'payroll'), where('userId', '==', uid));
    unsubs.push(
      onSnapshot(
        payrollRef,
        (snap) => {
          setPayroll(
            snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<PayrollRecord, 'id'>) }))
              .sort((a, b) => b.month.localeCompare(a.month))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'payroll')
      )
    );

    const payrollProfileRef = isSuperAdmin
      ? collection(db, 'payroll_profiles')
      : query(collection(db, 'payroll_profiles'), where('userId', '==', uid));
    unsubs.push(
      onSnapshot(
        payrollProfileRef,
        (snap) => {
          setPayrollProfiles(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PayrollProfile, 'id'>) }))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'payroll_profiles')
      )
    );

    // 8. Announcements
    unsubs.push(
      onSnapshot(
        query(collection(db, 'announcements'), where('publishDate', '!=', '')),
        (snap) => {
          setAnnouncements(
            snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<Announcement, 'id'>) }))
              .sort((a, b) => {
                if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
                return b.publishDate.localeCompare(a.publishDate);
              })
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'announcements')
      )
    );

    // 9. Meetings
    const meetingsRef = isManagerial
      ? collection(db, 'meetings')
      : query(collection(db, 'meetings'), where('participantIds', 'array-contains', uid));
    unsubs.push(
      onSnapshot(
        meetingsRef,
        (snap) => {
          setMeetings(
            snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<Meeting, 'id'>) }))
              .sort((a, b) => `${a.meetingDate} ${a.startTime}`.localeCompare(`${b.meetingDate} ${b.startTime}`))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'meetings')
      )
    );

    // 10. Notifications (User-scoped)
    unsubs.push(
      onSnapshot(
        query(collection(db, 'notifications'), where('recipientUserId', '==', uid)),
        (snap) => {
          setNotifications(
            snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<AppNotification, 'id'>) }))
              .reverse()
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
      )
    );

    // 11. Users (Super Admin / HR Manager only)
    if (isAdminOrHr) {
      unsubs.push(
        onSnapshot(
          collection(db, 'users'),
          (snap) => {
            setUsers(
              snap.docs
                .map((d) => ({ id: d.id, ...(d.data() as Omit<UserAccount, 'id'>) }))
                .sort((a, b) => a.displayName.localeCompare(b.displayName))
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'users')
        )
      );
    } else {
      setUsers([userAccount]);
    }

    // 12. Activity Logs
    const logsRef = isAdminOrHr
      ? collection(db, 'activity_logs')
      : query(collection(db, 'activity_logs'), where('actorUserId', '==', uid));
    unsubs.push(
      onSnapshot(
        logsRef,
        (snap) => {
          const items = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ActivityLog, 'id'>),
          }));
          items.sort((a, b) => {
            const getMs = (v: unknown) =>
              v && typeof v === 'object' && 'toMillis' in v
                ? (v as { toMillis: () => number }).toMillis()
                : 0;
            return getMs(b.createdAt) - getMs(a.createdAt);
          });
          setActivityLogs(items.slice(0, 50));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'activity_logs')
      )
    );

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authUser, userAccount?.role, userAccount?.uid]);

  const currentEmployee = useMemo(() => {
    if (!authUser) return null;
    if (userAccount?.employeeId) {
      const byId = employees.find((e) => e.id === userAccount.employeeId);
      if (byId) return byId;
    }
    return (
      employees.find(
        (e) =>
          e.userId === authUser.uid ||
          e.workEmail.toLowerCase() === (authUser.email || '').toLowerCase()
      ) ?? null
    );
  }, [authUser, userAccount?.employeeId, employees]);

  const loginWithGoogle = useCallback(async () => {
    await signInWithPopup(auth, googleProvider);
  }, []);

  const logout = useCallback(async () => {
    await signOut(auth);
  }, []);

  const logActivity = useCallback(
    async (
      action: string,
      module: ActivityLog['module'],
      details: string,
      targetId?: string
    ) => {
      if (!authUser || !userAccount) return;
      try {
        await addDoc(collection(db, 'activity_logs'), {
          actorUserId: authUser.uid,
          actorName: userAccount.displayName.slice(0, 120),
          action: action.slice(0, 160),
          module,
          targetId: (targetId || '').slice(0, 128),
          details: details.slice(0, 400),
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'activity_logs');
      }
    },
    [authUser, userAccount]
  );

  const sendNotification = useCallback(
    async (
      recipientUserId: string,
      title: string,
      message: string,
      type: AppNotification['type'],
      linkView?: string
    ) => {
      if (!recipientUserId) return;
      try {
        await addDoc(collection(db, 'notifications'), {
          recipientUserId,
          title: title.slice(0, 160),
          message: message.slice(0, 500),
          type,
          isRead: false,
          linkView: (linkView || '').slice(0, 64),
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'notifications');
      }
    },
    []
  );

  const markNotificationRead = useCallback(async (notificationId: string) => {
    try {
      await updateDoc(doc(db, 'notifications', notificationId), { isRead: true });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notifications/${notificationId}`);
    }
  }, []);

  const markAllNotificationsRead = useCallback(async () => {
    const unread = notifications.filter((n) => !n.isRead);
    for (const item of unread) {
      try {
        await updateDoc(doc(db, 'notifications', item.id), { isRead: true });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `notifications/${item.id}`);
      }
    }
  }, [notifications]);

  const value: OmsContextValue = {
    authUser,
    userAccount,
    currentEmployee,
    role: userAccount?.role ?? 'employee',
    authLoading,
    dataLoading,
    users,
    employees,
    departments,
    attendance,
    leaves,
    tasks,
    payroll,
    payrollProfiles,
    announcements,
    meetings,
    notifications,
    settings,
    activityLogs,
    loginWithGoogle,
    logout,
    logActivity,
    sendNotification,
    markNotificationRead,
    markAllNotificationsRead,
  };

  return <OmsContext.Provider value={value}>{children}</OmsContext.Provider>;
}

export function useOms(): OmsContextValue {
  const ctx = useContext(OmsContext);
  if (!ctx) {
    throw new Error('useOms must be used within OmsProvider');
  }
  return ctx;
}
