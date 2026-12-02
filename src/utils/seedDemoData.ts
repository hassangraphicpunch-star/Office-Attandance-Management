import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { getKarachiDate, getKarachiMonth } from './karachiTime';

const AVATAR_DIRECTOR = '/src/assets/images/avatar_director_male_1796164232007.jpg';
const AVATAR_HR = '/src/assets/images/avatar_hr_female_1796164231755.jpg';
const AVATAR_ENGINEER = '/src/assets/images/avatar_engineer_male_1796164232871.jpg';

/**
 * Optional demo dataset loader for Super Admin / HR Manager.
 * Writes departments first so Firestore security rule exists(/departments/...)
 * validates cleanly when employees and payroll records are created.
 */
export async function loadOptionalDemoData(actorUid: string, actorName: string): Promise<void> {
  const today = getKarachiDate();
  const month = getKarachiMonth();

  const d = new Date();
  d.setDate(d.getDate() - 1);
  const yesterday = getKarachiDate(d);
  d.setDate(d.getDate() - 1);
  const twoDaysAgo = getKarachiDate(d);
  const nextWeekDate = (() => {
    const f = new Date();
    f.setDate(f.getDate() + 5);
    return getKarachiDate(f);
  })();

  const departments = [
    {
      id: 'dept_eng',
      name: 'Software Engineering',
      code: 'ENG',
      description: 'Core product engineering, cloud infrastructure, and quality assurance.',
      managerEmployeeId: 'emp_001',
      managerUserId: actorUid,
      location: 'Floor 4, North Wing',
    },
    {
      id: 'dept_hr',
      name: 'Human Resources',
      code: 'HR',
      description: 'Talent acquisition, employee relations, compliance, and attendance.',
      managerEmployeeId: 'emp_002',
      managerUserId: '',
      location: 'Floor 2, Executive Suite',
    },
    {
      id: 'dept_fin',
      name: 'Finance & Payroll',
      code: 'FIN',
      description: 'Corporate accounting, treasury, vendor settlements, and payroll.',
      managerEmployeeId: 'emp_004',
      managerUserId: '',
      location: 'Floor 3, East Wing',
    },
    {
      id: 'dept_ops',
      name: 'Operations & Admin',
      code: 'OPS',
      description: 'Facilities management, procurement, and daily office logistics.',
      managerEmployeeId: 'emp_005',
      managerUserId: '',
      location: 'Floor 1, Reception Hub',
    },
  ];

  // Step 1: Create departments first (Master Source of Truth)
  for (const dept of departments) {
    try {
      await setDoc(doc(db, 'departments', dept.id), {
        ...dept,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `departments/${dept.id}`);
    }
  }

  const demoEmployees = [
    {
      id: 'emp_001',
      employeeCode: 'EMP-101',
      userId: actorUid,
      fullName: actorName || 'Tariq Mahmood',
      workEmail: 'tariq.mahmood@meridian.pk',
      photoURL: AVATAR_DIRECTOR,
      departmentId: 'dept_eng',
      designation: 'Director of Engineering',
      joiningDate: '2022-03-15',
      employmentStatus: 'active',
      privateDetails: {
        phone: '+92 300 8214490',
        cnic: '42101-7482910-1',
        address: 'Block 4, Clifton, Karachi',
        emergencyContactName: 'Sadia Mahmood',
        emergencyContactPhone: '+92 300 8214499',
      },
      salary: {
        basicSalary: 240000,
        houseAllowance: 45000,
        transportAllowance: 20000,
        medicalAllowance: 15000,
        taxDeduction: 18500,
      },
    },
    {
      id: 'emp_002',
      employeeCode: 'EMP-102',
      userId: '',
      fullName: 'Ayesha Siddiqui',
      workEmail: 'ayesha.siddiqui@meridian.pk',
      photoURL: AVATAR_HR,
      departmentId: 'dept_hr',
      designation: 'HR Operations Lead',
      joiningDate: '2023-01-10',
      employmentStatus: 'active',
      privateDetails: {
        phone: '+92 321 4490123',
        cnic: '42201-5920184-2',
        address: 'DHA Phase 6, Karachi',
        emergencyContactName: 'Kamran Siddiqui',
        emergencyContactPhone: '+92 321 4490120',
      },
      salary: {
        basicSalary: 165000,
        houseAllowance: 30000,
        transportAllowance: 15000,
        medicalAllowance: 12000,
        taxDeduction: 9800,
      },
    },
    {
      id: 'emp_003',
      employeeCode: 'EMP-103',
      userId: '',
      fullName: 'Bilal Ahmed Khan',
      workEmail: 'bilal.khan@meridian.pk',
      photoURL: AVATAR_ENGINEER,
      departmentId: 'dept_eng',
      designation: 'Senior Full-Stack Engineer',
      joiningDate: '2023-08-01',
      employmentStatus: 'active',
      privateDetails: {
        phone: '+92 333 9102841',
        cnic: '42301-8471029-3',
        address: 'Gulshan-e-Iqbal Block 13-D, Karachi',
        emergencyContactName: 'Nasreen Khan',
        emergencyContactPhone: '+92 333 9102800',
      },
      salary: {
        basicSalary: 185000,
        houseAllowance: 32000,
        transportAllowance: 15000,
        medicalAllowance: 12000,
        taxDeduction: 11400,
      },
    },
    {
      id: 'emp_004',
      employeeCode: 'EMP-104',
      userId: '',
      fullName: 'Zainab Raza',
      workEmail: 'zainab.raza@meridian.pk',
      photoURL: '',
      departmentId: 'dept_fin',
      designation: 'Senior Financial Analyst',
      joiningDate: '2024-02-12',
      employmentStatus: 'on_leave',
      privateDetails: {
        phone: '+92 345 2019482',
        cnic: '42101-3391024-8',
        address: 'PECHS Block 2, Karachi',
        emergencyContactName: 'Haider Raza',
        emergencyContactPhone: '+92 345 2019400',
      },
      salary: {
        basicSalary: 150000,
        houseAllowance: 25000,
        transportAllowance: 12000,
        medicalAllowance: 10000,
        taxDeduction: 7600,
      },
    },
    {
      id: 'emp_005',
      employeeCode: 'EMP-105',
      userId: '',
      fullName: 'Usman Farooq',
      workEmail: 'usman.farooq@meridian.pk',
      photoURL: '',
      departmentId: 'dept_ops',
      designation: 'Facilities Coordinator',
      joiningDate: '2024-06-03',
      employmentStatus: 'probation',
      privateDetails: {
        phone: '+92 312 7739201',
        cnic: '42501-9910284-5',
        address: 'North Nazimabad Block H, Karachi',
        emergencyContactName: 'Farooq Ahmed',
        emergencyContactPhone: '+92 312 7739200',
      },
      salary: {
        basicSalary: 95000,
        houseAllowance: 15000,
        transportAllowance: 10000,
        medicalAllowance: 8000,
        taxDeduction: 2500,
      },
    },
  ];

  // Step 2: Create employees, private PII, and payroll profiles
  for (const emp of demoEmployees) {
    try {
      await setDoc(doc(db, 'employees', emp.id), {
        employeeCode: emp.employeeCode,
        userId: emp.userId,
        fullName: emp.fullName,
        workEmail: emp.workEmail,
        photoURL: emp.photoURL,
        departmentId: emp.departmentId,
        designation: emp.designation,
        joiningDate: emp.joiningDate,
        employmentStatus: emp.employmentStatus,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'employees', emp.id, 'private', 'details'), {
        employeeId: emp.id,
        userId: emp.userId,
        ...emp.privateDetails,
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'payroll_profiles', emp.id), {
        employeeId: emp.id,
        userId: emp.userId,
        ...emp.salary,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `employees/${emp.id}`);
    }
  }

  // Link current user account to emp_001
  try {
    await setDoc(
      doc(db, 'users', actorUid),
      {
        employeeId: 'emp_001',
        departmentId: 'dept_eng',
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${actorUid}`);
  }

  // Step 3: Attendance records (today + recent days)
  const attendanceSeed = [
    {
      id: `emp_001_${today}`,
      employeeId: 'emp_001',
      userId: actorUid,
      employeeName: actorName || 'Tariq Mahmood',
      departmentId: 'dept_eng',
      date: today,
      checkInTime: '08:54',
      checkOutTime: '',
      status: 'present',
      isLate: false,
      lateMinutes: 0,
      isEarlyDeparture: false,
      workHours: 0,
      correctionStatus: 'none',
    },
    {
      id: `emp_002_${today}`,
      employeeId: 'emp_002',
      userId: 'demo_hr',
      employeeName: 'Ayesha Siddiqui',
      departmentId: 'dept_hr',
      date: today,
      checkInTime: '09:05',
      checkOutTime: '',
      status: 'present',
      isLate: false,
      lateMinutes: 5,
      isEarlyDeparture: false,
      workHours: 0,
      correctionStatus: 'none',
    },
    {
      id: `emp_003_${today}`,
      employeeId: 'emp_003',
      userId: 'demo_eng',
      employeeName: 'Bilal Ahmed Khan',
      departmentId: 'dept_eng',
      date: today,
      checkInTime: '09:38',
      checkOutTime: '',
      status: 'late',
      isLate: true,
      lateMinutes: 38,
      isEarlyDeparture: false,
      workHours: 0,
      correctionStatus: 'pending',
      correctionReason: 'Traffic congestion on Shahrah-e-Faisal.',
      requestedCheckIn: '09:10',
      requestedCheckOut: '',
    },
    {
      id: `emp_004_${today}`,
      employeeId: 'emp_004',
      userId: 'demo_fin',
      employeeName: 'Zainab Raza',
      departmentId: 'dept_fin',
      date: today,
      checkInTime: '',
      checkOutTime: '',
      status: 'on_leave',
      isLate: false,
      lateMinutes: 0,
      isEarlyDeparture: false,
      workHours: 0,
      correctionStatus: 'none',
    },
    {
      id: `emp_005_${today}`,
      employeeId: 'emp_005',
      userId: 'demo_ops',
      employeeName: 'Usman Farooq',
      departmentId: 'dept_ops',
      date: today,
      checkInTime: '',
      checkOutTime: '',
      status: 'absent',
      isLate: false,
      lateMinutes: 0,
      isEarlyDeparture: false,
      workHours: 0,
      correctionStatus: 'none',
    },
    {
      id: `emp_001_${yesterday}`,
      employeeId: 'emp_001',
      userId: actorUid,
      employeeName: actorName || 'Tariq Mahmood',
      departmentId: 'dept_eng',
      date: yesterday,
      checkInTime: '08:58',
      checkOutTime: '18:10',
      status: 'present',
      isLate: false,
      lateMinutes: 0,
      isEarlyDeparture: false,
      workHours: 9.2,
      correctionStatus: 'none',
    },
    {
      id: `emp_002_${yesterday}`,
      employeeId: 'emp_002',
      userId: 'demo_hr',
      employeeName: 'Ayesha Siddiqui',
      departmentId: 'dept_hr',
      date: yesterday,
      checkInTime: '09:02',
      checkOutTime: '18:00',
      status: 'present',
      isLate: false,
      lateMinutes: 2,
      isEarlyDeparture: false,
      workHours: 8.97,
      correctionStatus: 'none',
    },
    {
      id: `emp_003_${twoDaysAgo}`,
      employeeId: 'emp_003',
      userId: 'demo_eng',
      employeeName: 'Bilal Ahmed Khan',
      departmentId: 'dept_eng',
      date: twoDaysAgo,
      checkInTime: '09:10',
      checkOutTime: '13:05',
      status: 'half_day',
      isLate: false,
      lateMinutes: 10,
      isEarlyDeparture: true,
      workHours: 3.92,
      correctionStatus: 'none',
    },
  ];

  for (const att of attendanceSeed) {
    try {
      await setDoc(doc(db, 'attendance', att.id), {
        ...att,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `attendance/${att.id}`);
    }
  }

  // Step 4: Leave requests
  const leavesSeed = [
    {
      id: 'leave_demo_1',
      employeeId: 'emp_004',
      userId: actorUid,
      employeeName: 'Zainab Raza',
      departmentId: 'dept_fin',
      leaveType: 'annual',
      startDate: today,
      endDate: nextWeekDate,
      totalDays: 5,
      reason: 'Scheduled family travel out of Karachi.',
      status: 'approved',
      reviewedBy: actorName || 'Super Admin',
      reviewNote: 'Approved for Q4 leave balance.',
    },
    {
      id: 'leave_demo_2',
      employeeId: 'emp_003',
      userId: actorUid,
      employeeName: 'Bilal Ahmed Khan',
      departmentId: 'dept_eng',
      leaveType: 'sick',
      startDate: nextWeekDate,
      endDate: nextWeekDate,
      totalDays: 1,
      reason: 'Dental surgical appointment in the morning.',
      status: 'pending',
      reviewedBy: '',
      reviewNote: '',
    },
  ];

  for (const lv of leavesSeed) {
    try {
      await setDoc(doc(db, 'leaves', lv.id), {
        ...lv,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `leaves/${lv.id}`);
    }
  }

  // Step 5: Tasks
  const tasksSeed = [
    {
      id: 'task_demo_1',
      title: 'Finalize Q4 Payroll Reconciliation',
      description: 'Audit attendance deductions, tax withholdings, and bonus disbursements prior to bank transfer.',
      assigneeEmployeeId: 'emp_004',
      assigneeUserId: actorUid,
      assigneeName: 'Zainab Raza',
      departmentId: 'dept_fin',
      createdByUserId: actorUid,
      createdByName: actorName || 'Tariq Mahmood',
      priority: 'urgent',
      deadline: nextWeekDate,
      status: 'in_progress',
      progress: 65,
    },
    {
      id: 'task_demo_2',
      title: 'Deploy Biometric Attendance Sync Service',
      description: 'Connect lobby terminal check-in logs with Meridian OMS attendance portal.',
      assigneeEmployeeId: 'emp_003',
      assigneeUserId: actorUid,
      assigneeName: 'Bilal Ahmed Khan',
      departmentId: 'dept_eng',
      createdByUserId: actorUid,
      createdByName: actorName || 'Tariq Mahmood',
      priority: 'high',
      deadline: nextWeekDate,
      status: 'in_progress',
      progress: 80,
    },
    {
      id: 'task_demo_3',
      title: 'Complete Annual Policy Handbook Update',
      description: 'Update remote work guidelines and Asia/Karachi public holiday calendar for upcoming year.',
      assigneeEmployeeId: 'emp_002',
      assigneeUserId: actorUid,
      assigneeName: 'Ayesha Siddiqui',
      departmentId: 'dept_hr',
      createdByUserId: actorUid,
      createdByName: actorName || 'Tariq Mahmood',
      priority: 'medium',
      deadline: nextWeekDate,
      status: 'pending',
      progress: 20,
    },
    {
      id: 'task_demo_4',
      title: 'Fire Safety & Generator Inspection',
      description: 'Quarterly preventive maintenance check across Floor 1 to Floor 4.',
      assigneeEmployeeId: 'emp_005',
      assigneeUserId: actorUid,
      assigneeName: 'Usman Farooq',
      departmentId: 'dept_ops',
      createdByUserId: actorUid,
      createdByName: actorName || 'Tariq Mahmood',
      priority: 'low',
      deadline: today,
      status: 'completed',
      progress: 100,
    },
  ];

  for (const t of tasksSeed) {
    try {
      await setDoc(doc(db, 'tasks', t.id), {
        ...t,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `tasks/${t.id}`);
    }
  }

  // Step 6: Announcements & Meetings
  const announcementsSeed = [
    {
      id: 'ann_demo_1',
      title: 'Updated Office Hours & 15-Minute Grace Window',
      content: 'Effective immediately, core office hours operate 09:00 AM to 06:00 PM PKT (Monday–Friday). Arrivals past 09:15 AM PKT are automatically flagged as late.',
      category: 'general',
      isPinned: true,
      authorUserId: actorUid,
      authorName: actorName || 'Tariq Mahmood',
      publishDate: today,
    },
    {
      id: 'ann_demo_2',
      title: 'Public Holiday Notice — Quaid-e-Azam Day',
      content: 'The Karachi headquarters will remain closed on December 25th. All scheduled deployments should conclude before December 24th at 05:00 PM PKT.',
      category: 'holiday',
      isPinned: false,
      authorUserId: actorUid,
      authorName: actorName || 'Tariq Mahmood',
      publishDate: today,
    },
  ];

  for (const ann of announcementsSeed) {
    try {
      await setDoc(doc(db, 'announcements', ann.id), {
        ...ann,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `announcements/${ann.id}`);
    }
  }

  const meetingsSeed = [
    {
      id: 'meet_demo_1',
      title: 'Monthly Leadership & Operations Review',
      meetingDate: today,
      startTime: '15:00',
      endTime: '16:00',
      location: 'Boardroom A — Floor 4',
      description: 'Review monthly attendance metrics, department headcount plans, and payroll cutoffs.',
      organizerUserId: actorUid,
      organizerName: actorName || 'Tariq Mahmood',
      participantIds: [actorUid],
      participantNames: [actorName || 'Tariq Mahmood', 'Ayesha Siddiqui', 'Zainab Raza'],
      status: 'scheduled',
    },
    {
      id: 'meet_demo_2',
      title: 'Engineering Sprint Planning',
      meetingDate: nextWeekDate,
      startTime: '11:00',
      endTime: '12:00',
      location: 'Glass Pod 2 — North Wing',
      description: 'Prioritize Q1 infrastructure tasks and release schedule.',
      organizerUserId: actorUid,
      organizerName: actorName || 'Tariq Mahmood',
      participantIds: [actorUid],
      participantNames: [actorName || 'Tariq Mahmood', 'Bilal Ahmed Khan'],
      status: 'scheduled',
    },
  ];

  for (const mt of meetingsSeed) {
    try {
      await setDoc(doc(db, 'meetings', mt.id), {
        ...mt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `meetings/${mt.id}`);
    }
  }

  // Step 7: Monthly Payroll sample
  for (const emp of demoEmployees.slice(0, 3)) {
    const allowances =
      emp.salary.houseAllowance + emp.salary.transportAllowance + emp.salary.medicalAllowance;
    const netSalary = emp.salary.basicSalary + allowances - emp.salary.taxDeduction;
    const payrollId = `${emp.id}_${month}`;
    try {
      await setDoc(doc(db, 'payroll', payrollId), {
        employeeId: emp.id,
        userId: emp.userId || '',
        employeeName: emp.fullName,
        departmentId: emp.departmentId,
        month,
        basicSalary: emp.salary.basicSalary,
        allowances,
        bonus: emp.id === 'emp_001' ? 25000 : 0,
        attendanceDeduction: 0,
        otherDeduction: emp.salary.taxDeduction,
        presentDays: 20,
        lateDays: emp.id === 'emp_003' ? 2 : 0,
        halfDays: 0,
        absentDays: 0,
        netSalary: netSalary + (emp.id === 'emp_001' ? 25000 : 0),
        paymentStatus: emp.id === 'emp_001' ? 'paid' : 'pending',
        paidAt: emp.id === 'emp_001' ? today : '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `payroll/${payrollId}`);
    }
  }
}
