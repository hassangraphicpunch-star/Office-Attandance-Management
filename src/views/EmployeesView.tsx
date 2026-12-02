import React, { useMemo, useState } from 'react';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Edit2,
  Eye,
  Plus,
  Search,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useToast } from '../components/ToastContext';
import { useOms } from '../context/OmsContext';
import { db, getFriendlyFirestoreMessage, handleFirestoreError, OperationType, uploadOfficeAsset } from '../firebase';
import type { Employee, EmployeePrivateDetails, EmploymentStatus, PayrollProfile } from '../types';
import { formatCurrencyPKR, getKarachiDate, sanitizeIdSegment } from '../utils/karachiTime';

const PAGE_SIZE = 8;

interface EmployeeFormState {
  employeeCode: string;
  fullName: string;
  workEmail: string;
  photoURL: string;
  departmentId: string;
  designation: string;
  joiningDate: string;
  employmentStatus: EmploymentStatus;
  phone: string;
  cnic: string;
  address: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  basicSalary: number;
  houseAllowance: number;
  transportAllowance: number;
  medicalAllowance: number;
  taxDeduction: number;
}

export function EmployeesView() {
  const {
    authUser,
    role,
    employees,
    departments,
    payrollProfiles,
    currentEmployee,
    logActivity,
  } = useOms();
  const { notify } = useToast();

  const canManageEmployees = role === 'super_admin' || role === 'hr_manager';
  const isSuperAdmin = role === 'super_admin';

  const [searchTerm, setSearchTerm] = useState('');
  const [deptFilter, setDeptFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);
  const [viewingEmployee, setViewingEmployee] = useState<Employee | null>(null);
  const [viewingPrivate, setViewingPrivate] = useState<EmployeePrivateDetails | null>(null);
  const [viewingPayroll, setViewingPayroll] = useState<PayrollProfile | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<Employee | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const generateNextCode = () => {
    const maxNum = employees.reduce((acc, e) => {
      const m = /(\d+)$/.exec(e.employeeCode);
      return m ? Math.max(acc, Number(m[1])) : acc;
    }, 100);
    return `EMP-${maxNum + 1}`;
  };

  const emptyForm = (): EmployeeFormState => ({
    employeeCode: generateNextCode(),
    fullName: '',
    workEmail: '',
    photoURL: '',
    departmentId: departments[0]?.id || '',
    designation: '',
    joiningDate: getKarachiDate(),
    employmentStatus: 'active',
    phone: '',
    cnic: '',
    address: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    basicSalary: 80000,
    houseAllowance: 15000,
    transportAllowance: 10000,
    medicalAllowance: 5000,
    taxDeduction: 0,
  });

  const [form, setForm] = useState<EmployeeFormState>(emptyForm);

  const deptNameMap = useMemo(() => {
    const map = new Map<string, string>();
    departments.forEach((d) => map.set(d.id, d.name));
    return map;
  }, [departments]);

  const filteredEmployees = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return employees.filter((emp) => {
      if (role === 'department_manager' && currentEmployee?.departmentId) {
        if (emp.departmentId !== currentEmployee.departmentId) return false;
      }
      if (deptFilter !== 'all' && emp.departmentId !== deptFilter) return false;
      if (statusFilter !== 'all' && emp.employmentStatus !== statusFilter) return false;
      if (q) {
        const deptName = (deptNameMap.get(emp.departmentId) || '').toLowerCase();
        return (
          emp.fullName.toLowerCase().includes(q) ||
          emp.employeeCode.toLowerCase().includes(q) ||
          emp.workEmail.toLowerCase().includes(q) ||
          emp.designation.toLowerCase().includes(q) ||
          deptName.includes(q)
        );
      }
      return true;
    });
  }, [employees, searchTerm, deptFilter, statusFilter, role, currentEmployee?.departmentId, deptNameMap]);

  const totalPages = Math.max(1, Math.ceil(filteredEmployees.length / PAGE_SIZE));
  const pagedEmployees = filteredEmployees.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const openAddModal = () => {
    if (departments.length === 0) {
      notify('Please create at least one department before adding employees.', 'error');
      return;
    }
    setEditingEmployee(null);
    setForm(emptyForm());
    setModalOpen(true);
  };

  const openEditModal = async (emp: Employee) => {
    setEditingEmployee(emp);
    const base: EmployeeFormState = {
      employeeCode: emp.employeeCode,
      fullName: emp.fullName,
      workEmail: emp.workEmail,
      photoURL: emp.photoURL || '',
      departmentId: emp.departmentId,
      designation: emp.designation,
      joiningDate: emp.joiningDate,
      employmentStatus: emp.employmentStatus,
      phone: '',
      cnic: '',
      address: '',
      emergencyContactName: '',
      emergencyContactPhone: '',
      basicSalary: 0,
      houseAllowance: 0,
      transportAllowance: 0,
      medicalAllowance: 0,
      taxDeduction: 0,
    };

    try {
      const privSnap = await getDoc(doc(db, 'employees', emp.id, 'private', 'details'));
      if (privSnap.exists()) {
        const p = privSnap.data() as EmployeePrivateDetails;
        base.phone = p.phone || '';
        base.cnic = p.cnic || '';
        base.address = p.address || '';
        base.emergencyContactName = p.emergencyContactName || '';
        base.emergencyContactPhone = p.emergencyContactPhone || '';
      }
    } catch {
      // Private details inaccessible for non-owner non-HR
    }

    if (isSuperAdmin) {
      const sal = payrollProfiles.find((s) => s.employeeId === emp.id);
      if (sal) {
        base.basicSalary = sal.basicSalary;
        base.houseAllowance = sal.houseAllowance;
        base.transportAllowance = sal.transportAllowance;
        base.medicalAllowance = sal.medicalAllowance;
        base.taxDeduction = sal.taxDeduction;
      }
    }

    setForm(base);
    setModalOpen(true);
  };

  const openProfileModal = async (emp: Employee) => {
    setViewingEmployee(emp);
    setViewingPrivate(null);
    setViewingPayroll(null);

    const canViewPrivate = canManageEmployees || emp.userId === authUser?.uid;
    if (canViewPrivate) {
      try {
        const snap = await getDoc(doc(db, 'employees', emp.id, 'private', 'details'));
        if (snap.exists()) {
          setViewingPrivate(snap.data() as EmployeePrivateDetails);
        }
      } catch {
        // Ignore if not permitted
      }
    }

    if (isSuperAdmin || emp.userId === authUser?.uid) {
      const sal = payrollProfiles.find((p) => p.employeeId === emp.id);
      if (sal) setViewingPayroll(sal);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const url = await uploadOfficeAsset(file, 'avatars', form.employeeCode || 'emp');
      setForm((prev) => ({ ...prev, photoURL: url }));
      notify('Profile photo attached.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to process photo.', 'error');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.fullName.trim() || !form.workEmail.trim() || !form.departmentId || !form.designation.trim()) {
      notify('Please complete all required employee fields.', 'error');
      return;
    }
    if (!/^[A-Z0-9\-]+$/.test(form.employeeCode.trim().toUpperCase())) {
      notify('Employee ID must contain only uppercase letters, numbers, and hyphens.', 'error');
      return;
    }

    setSaving(true);
    const isSelfEditOnly = !canManageEmployees && editingEmployee?.userId === authUser?.uid;
    try {
      if (isSelfEditOnly && editingEmployee) {
        // Employee updating own avatar & contact details
        await updateDoc(doc(db, 'employees', editingEmployee.id), {
          photoURL: form.photoURL.trim().slice(0, 1024),
          updatedAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'employees', editingEmployee.id, 'private', 'details'), {
          phone: form.phone.trim().slice(0, 30),
          address: form.address.trim().slice(0, 300),
          emergencyContactName: form.emergencyContactName.trim().slice(0, 120),
          emergencyContactPhone: form.emergencyContactPhone.trim().slice(0, 30),
          updatedAt: serverTimestamp(),
        });
        await logActivity('Updated Own Profile', 'employees', `Updated contact info for ${editingEmployee.fullName}`, editingEmployee.id);
        notify('Your profile has been updated.', 'success');
        setModalOpen(false);
        return;
      }

      const empCode = form.employeeCode.trim().toUpperCase().slice(0, 32);
      const empId = editingEmployee ? editingEmployee.id : `emp_${sanitizeIdSegment(empCode.toLowerCase())}_${Date.now().toString(36)}`;
      const existingUid = editingEmployee?.userId || '';

      const empPayload = {
        employeeCode: empCode,
        userId: existingUid,
        fullName: form.fullName.trim().slice(0, 120),
        workEmail: form.workEmail.trim().toLowerCase().slice(0, 254),
        photoURL: form.photoURL.trim().slice(0, 1024),
        departmentId: form.departmentId,
        designation: form.designation.trim().slice(0, 100),
        joiningDate: form.joiningDate,
        employmentStatus: form.employmentStatus,
        updatedAt: serverTimestamp(),
      };

      if (editingEmployee) {
        await updateDoc(doc(db, 'employees', empId), empPayload);
      } else {
        await setDoc(doc(db, 'employees', empId), {
          ...empPayload,
          createdAt: serverTimestamp(),
        });
      }

      // Isolated PII subcollection
      await setDoc(doc(db, 'employees', empId, 'private', 'details'), {
        employeeId: empId,
        userId: existingUid,
        phone: form.phone.trim().slice(0, 30),
        cnic: form.cnic.trim().slice(0, 25),
        address: form.address.trim().slice(0, 300),
        emergencyContactName: form.emergencyContactName.trim().slice(0, 120),
        emergencyContactPhone: form.emergencyContactPhone.trim().slice(0, 30),
        updatedAt: serverTimestamp(),
      });

      // Confidential Salary Profile (Super Admin only)
      if (isSuperAdmin) {
        await setDoc(doc(db, 'payroll_profiles', empId), {
          employeeId: empId,
          userId: existingUid,
          basicSalary: Math.max(0, Number(form.basicSalary) || 0),
          houseAllowance: Math.max(0, Number(form.houseAllowance) || 0),
          transportAllowance: Math.max(0, Number(form.transportAllowance) || 0),
          medicalAllowance: Math.max(0, Number(form.medicalAllowance) || 0),
          taxDeduction: Math.max(0, Number(form.taxDeduction) || 0),
          updatedAt: serverTimestamp(),
        });
      }

      await logActivity(
        editingEmployee ? 'Updated Employee' : 'Added Employee',
        'employees',
        `${form.fullName.trim()} (${empCode})`,
        empId
      );
      notify(editingEmployee ? 'Employee record updated.' : 'New employee added.', 'success');
      setModalOpen(false);
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, editingEmployee ? OperationType.UPDATE : OperationType.CREATE, 'employees');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEmployee = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      try {
        await deleteDoc(doc(db, 'employees', deleteTarget.id, 'private', 'details'));
      } catch {
        // Ignore if private doc does not exist
      }
      if (isSuperAdmin) {
        try {
          await deleteDoc(doc(db, 'payroll_profiles', deleteTarget.id));
        } catch {
          // Ignore if salary profile does not exist
        }
      }
      await deleteDoc(doc(db, 'employees', deleteTarget.id));
      await logActivity(
        'Deleted Employee',
        'employees',
        `Removed ${deleteTarget.fullName} (${deleteTarget.employeeCode})`,
        deleteTarget.id
      );
      notify(`Deleted employee ${deleteTarget.fullName}.`, 'success');
      setDeleteTarget(null);
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.DELETE, `employees/${deleteTarget.id}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Employee Directory
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {filteredEmployees.length} workforce records · PII & salary data strictly role-isolated
          </p>
        </div>
        {canManageEmployees && (
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add Employee
          </button>
        )}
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
            placeholder="Search by name, employee ID, email, or designation..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
        <select
          value={deptFilter}
          onChange={(e) => {
            setDeptFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="all">All Departments</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="on_leave">On Leave</option>
          <option value="probation">Probation</option>
          {canManageEmployees && <option value="terminated">Terminated</option>}
        </select>
      </div>

      {/* Data Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/60 dark:bg-slate-950/40">
                <th className="py-3 px-4">Employee</th>
                <th className="py-3 px-4">ID</th>
                <th className="py-3 px-4">Department</th>
                <th className="py-3 px-4">Designation</th>
                <th className="py-3 px-4">Joined</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {pagedEmployees.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500 dark:text-slate-400">
                    No employees match the current filters.
                  </td>
                </tr>
              ) : (
                pagedEmployees.map((emp) => {
                  const isOwnRow = emp.userId === authUser?.uid;
                  return (
                    <tr
                      key={emp.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          {emp.photoURL ? (
                            <img
                              src={emp.photoURL}
                              alt={emp.fullName}
                              referrerPolicy="no-referrer"
                              className="w-9 h-9 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-slate-200 dark:bg-slate-800 flex items-center justify-center text-xs font-semibold shrink-0">
                              {emp.fullName.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                              {emp.fullName}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              {emp.workEmail}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {emp.employeeCode}
                      </td>
                      <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                        {deptNameMap.get(emp.departmentId) || 'Unassigned'}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                        {emp.designation}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {emp.joiningDate}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`text-xs font-medium ${
                            emp.employmentStatus === 'active'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : emp.employmentStatus === 'on_leave'
                              ? 'text-indigo-700 dark:text-indigo-400'
                              : emp.employmentStatus === 'probation'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {emp.employmentStatus.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void openProfileModal(emp)}
                            title="View Employee Profile"
                            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {(canManageEmployees || isOwnRow) && (
                            <button
                              type="button"
                              onClick={() => void openEditModal(emp)}
                              title="Edit Employee"
                              className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                          )}
                          {canManageEmployees && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(emp)}
                              title="Delete Employee"
                              className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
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

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono tabular-nums">
              Page {page} of {totalPages} · {filteredEmployees.length} total
            </span>
            <div className="flex items-center gap-2">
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

      {/* Add / Edit Employee Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800 mb-5">
              <h3 className="text-lg font-semibold">
                {editingEmployee ? `Edit ${editingEmployee.fullName}` : 'Add New Employee'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveEmployee(e)} className="space-y-6">
              {/* Avatar Upload */}
              <div className="flex items-center gap-4">
                {form.photoURL ? (
                  <img
                    src={form.photoURL}
                    alt="Employee avatar"
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                    <UserCheck className="w-6 h-6" />
                  </div>
                )}
                <div className="flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      {uploadingPhoto ? 'Uploading...' : 'Upload Photo'}
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => void handlePhotoUpload(e)}
                        className="hidden"
                      />
                    </label>
                    <input
                      type="url"
                      value={form.photoURL}
                      onChange={(e) => setForm((f) => ({ ...f, photoURL: e.target.value }))}
                      placeholder="Or paste photo URL..."
                      className="flex-1 min-w-[200px] px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    />
                  </div>
                </div>
              </div>

              {/* Core Employment Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Employee ID *
                  </label>
                  <input
                    type="text"
                    required
                    disabled={!canManageEmployees}
                    value={form.employeeCode}
                    onChange={(e) => setForm((f) => ({ ...f, employeeCode: e.target.value.toUpperCase() }))}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    disabled={!canManageEmployees}
                    value={form.fullName}
                    onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Work Email Address *
                  </label>
                  <input
                    type="email"
                    required
                    disabled={!canManageEmployees}
                    value={form.workEmail}
                    onChange={(e) => setForm((f) => ({ ...f, workEmail: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Department *
                  </label>
                  <select
                    required
                    disabled={!canManageEmployees}
                    value={form.departmentId}
                    onChange={(e) => setForm((f) => ({ ...f, departmentId: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 disabled:opacity-60"
                  >
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Designation *
                  </label>
                  <input
                    type="text"
                    required
                    disabled={!canManageEmployees}
                    value={form.designation}
                    onChange={(e) => setForm((f) => ({ ...f, designation: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Joining Date *
                  </label>
                  <input
                    type="date"
                    required
                    disabled={!canManageEmployees}
                    value={form.joiningDate}
                    onChange={(e) => setForm((f) => ({ ...f, joiningDate: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Employment Status *
                  </label>
                  <select
                    disabled={!canManageEmployees}
                    value={form.employmentStatus}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, employmentStatus: e.target.value as EmploymentStatus }))
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 disabled:opacity-60"
                  >
                    <option value="active">Active</option>
                    <option value="probation">Probation</option>
                    <option value="on_leave">On Leave</option>
                    <option value="terminated">Terminated</option>
                  </select>
                </div>
              </div>

              {/* Isolated Private Contact & Emergency Details */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                <h4 className="text-sm font-semibold mb-3">
                  Personal Contact & Emergency Details (PII Isolated)
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Phone Number
                    </label>
                    <input
                      type="text"
                      value={form.phone}
                      onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                      placeholder="+92 300 0000000"
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      CNIC Number
                    </label>
                    <input
                      type="text"
                      disabled={!canManageEmployees}
                      value={form.cnic}
                      onChange={(e) => setForm((f) => ({ ...f, cnic: e.target.value }))}
                      placeholder="42101-1234567-1"
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 disabled:opacity-60"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Residential Address
                    </label>
                    <input
                      type="text"
                      value={form.address}
                      onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Emergency Contact Name
                    </label>
                    <input
                      type="text"
                      value={form.emergencyContactName}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, emergencyContactName: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Emergency Contact Phone
                    </label>
                    <input
                      type="text"
                      value={form.emergencyContactPhone}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, emergencyContactPhone: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    />
                  </div>
                </div>
              </div>

              {/* Confidential Salary Setup (Super Admin Only) */}
              {isSuperAdmin && (
                <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                  <h4 className="text-sm font-semibold mb-3">
                    Compensation Structure (PKR · Super Admin Restricted)
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    {[
                      { key: 'basicSalary', label: 'Basic Salary' },
                      { key: 'houseAllowance', label: 'House Allow.' },
                      { key: 'transportAllowance', label: 'Transport' },
                      { key: 'medicalAllowance', label: 'Medical' },
                      { key: 'taxDeduction', label: 'Tax Deduct.' },
                    ].map((field) => (
                      <div key={field.key}>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                          {field.label}
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={form[field.key as keyof EmployeeFormState] as number}
                          onChange={(e) =>
                            setForm((f) => ({ ...f, [field.key]: Number(e.target.value) }))
                          }
                          className="w-full px-2.5 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving...' : editingEmployee ? 'Save Changes' : 'Create Employee'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Employee Profile Drawer Modal */}
      {viewingEmployee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-4">
                {viewingEmployee.photoURL ? (
                  <img
                    src={viewingEmployee.photoURL}
                    alt={viewingEmployee.fullName}
                    referrerPolicy="no-referrer"
                    className="w-14 h-14 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-full bg-slate-200 dark:bg-slate-800 flex items-center justify-center text-base font-semibold">
                    {viewingEmployee.fullName.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div>
                  <h3 className="text-lg font-semibold">{viewingEmployee.fullName}</h3>
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    {viewingEmployee.designation} · {deptNameMap.get(viewingEmployee.departmentId) || 'Department'}
                  </p>
                  <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                    {viewingEmployee.employeeCode} · Joined {viewingEmployee.joiningDate}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewingEmployee(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="py-4 space-y-5 text-sm">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Work Email</p>
                  <p className="font-medium mt-0.5 break-all">{viewingEmployee.workEmail}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Employment Status</p>
                  <p className="font-medium mt-0.5 capitalize">
                    {viewingEmployee.employmentStatus.replace('_', ' ')}
                  </p>
                </div>
              </div>

              {viewingPrivate ? (
                <div className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Phone Number</p>
                    <p className="font-mono mt-0.5">{viewingPrivate.phone || '—'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">CNIC Number</p>
                    <p className="font-mono mt-0.5">{viewingPrivate.cnic || '—'}</p>
                  </div>
                  <div className="sm:col-span-2">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Address</p>
                    <p className="mt-0.5">{viewingPrivate.address || '—'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Emergency Contact</p>
                    <p className="mt-0.5">{viewingPrivate.emergencyContactName || '—'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Emergency Phone</p>
                    <p className="font-mono mt-0.5">{viewingPrivate.emergencyContactPhone || '—'}</p>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400 pt-3 border-t border-slate-200 dark:border-slate-800">
                  Personal PII (CNIC, phone, address, emergency contact) is restricted to HR & Super Admin.
                </p>
              )}

              {viewingPayroll && (
                <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                    Monthly Compensation Package
                  </p>
                  <div className="grid grid-cols-2 gap-3 font-mono tabular-nums text-xs">
                    <div>Basic: {formatCurrencyPKR(viewingPayroll.basicSalary)}</div>
                    <div>
                      Allowances:{' '}
                      {formatCurrencyPKR(
                        viewingPayroll.houseAllowance +
                          viewingPayroll.transportAllowance +
                          viewingPayroll.medicalAllowance
                      )}
                    </div>
                    <div>Tax Deduction: {formatCurrencyPKR(viewingPayroll.taxDeduction)}</div>
                    <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                      Net Package:{' '}
                      {formatCurrencyPKR(
                        viewingPayroll.basicSalary +
                          viewingPayroll.houseAllowance +
                          viewingPayroll.transportAllowance +
                          viewingPayroll.medicalAllowance -
                          viewingPayroll.taxDeduction
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Employee Record"
        description={`Are you sure you want to permanently remove ${deleteTarget?.fullName} (${deleteTarget?.employeeCode})? Historical attendance and payroll logs will remain intact.`}
        confirmLabel="Delete Employee"
        destructive
        busy={saving}
        onConfirm={() => void handleDeleteEmployee()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
