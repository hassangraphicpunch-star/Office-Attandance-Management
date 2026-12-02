import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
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
  db,
  getFriendlyAuthError,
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
  authError: string;
  clearAuthError: () => void;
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
  const [authError, setAuthError] = useState('');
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

  const clearAuthError = useCallback(() => setAuthError(''), []);

  // Capture any pending OAuth redirect completion & listen for auth state
  useEffect(() => {
    void getRedirectResult(auth).catch((err) => {
      setAuthError(getFriendlyAuthError(err));
    });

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
      setAuthError('');
      const userDocRef = doc(db, 'users', fbUser.uid);

      try {
        const snap = await getDoc(userDocRef);

        if (!snap.exists()) {
          // Match pre-registered employee record by verified workEmail if available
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
                  photoURL: ((match.data().photoURL as string) || fbUser.photoURL || '').slice(0, 1024),
                  updatedAt: serverTimestamp(),
                });
              }
            }
          } catch {
            // Directory empty or inaccessible prior to registration
          }

          // Strict RBAC: newly registered users always start as standard 'employee'
          const newProfile = {
            uid: fbUser.uid,
            email: fbUser.email || '',
            displayName: (fbUser.displayName || fbUser.email?.split('@')[0] || 'Office Member').slice(0, 120),
            role: 'employee' as UserRole,
            departmentId: matchedDepartmentId,
            employeeId: matchedEmployeeId,
            photoURL: (fbUser.photoURL || '').slice(0, 1024),
            status: 'active' as const,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          await setDoc(userDocRef, newProfile);
          setUserAccount({ id: fbUser.uid, ...newProfile });
        } else {
          const data = snap.data() as Omit<UserAccount, 'id'>;
          setUserAccount({ id: snap.id, ...data });
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to initialize workspace profile in Cloud Firestore.';
        setAuthError(msg);
      } finally {
        setAuthLoading(false);
      }
    });

    return () => unsub();
  }, []);

  // Live subscription to current user's own account doc (captures role/status changes in real time)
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

  // Real-time collection listeners strictly aligned with Firestore Security Rules & active status
  useEffect(() => {
    if (!authUser || !userAccount || userAccount.status !== 'active') return;

    setDataLoading(true);
    const uid = authUser.uid;
    const role = userAccount.role;
    const deptId = userAccount.departmentId || '';
    const isAdminOrHr = role === 'super_admin' || role === 'hr_manager';
    const isDeptMgr = role === 'department_manager';
    const isManagerial = isAdminOrHr || isDeptMgr;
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

    // 3. Employees Directory (non-PII operational fields only)
    const empRef = isAdminOrHr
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

    // 4. Attendance (Admin/HR: all; Dept Manager: department-scoped; Employee: self)
    const attRef = isAdminOrHr
      ? collection(db, 'attendance')
      : isDeptMgr && deptId
      ? query(collection(db, 'attendance'), where('departmentId', '==', deptId))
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

    // 5. Leaves (Admin/HR: all; Dept Manager: department-scoped; Employee: self)
    const leavesRef = isAdminOrHr
      ? collection(db, 'leaves')
      : isDeptMgr && deptId
      ? query(collection(db, 'leaves'), where('departmentId', '==', deptId))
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

    // 6. Tasks (Admin/HR: all; Dept Manager: department-scoped; Employee: assigned)
    const tasksRef = isAdminOrHr
      ? collection(db, 'tasks')
      : isDeptMgr && deptId
      ? query(collection(db, 'tasks'), where('departmentId', '==', deptId))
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

    // 7. Payroll & Payroll Profiles (Super Admin full access; all others own records only)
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
  }, [authUser, userAccount?.role, userAccount?.uid, userAccount?.status, userAccount?.departmentId]);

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
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code: unknown }).code)
          : '';
      // On standalone domains (e.g. Vercel), fall back to redirect only if browser blocked popup
      const isTopLevelWindow = typeof window !== 'undefined' && window.self === window.top;
      if (code === 'auth/popup-blocked' && isTopLevelWindow) {
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      throw err;
    }
  }, []);

  const logout = useCallback(async () => {
    setAuthError('');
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
    authError,
    clearAuthError,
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
