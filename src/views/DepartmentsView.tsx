import React, { useMemo, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Edit2, Plus, Search, Trash2, Users, X } from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useToast } from '../components/ToastContext';
import { useOms } from '../context/OmsContext';
import { db, getFriendlyFirestoreMessage, handleFirestoreError, OperationType } from '../firebase';
import type { Department } from '../types';
import { getKarachiDate, sanitizeIdSegment } from '../utils/karachiTime';

const PAGE_SIZE = 8;

export function DepartmentsView() {
  const { role, departments, employees, attendance, tasks, logActivity } = useOms();
  const { notify } = useToast();

  const canManage = role === 'super_admin' || role === 'hr_manager';
  const today = getKarachiDate();

  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<Department | null>(null);
  const [reportDept, setReportDept] = useState<Department | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Department | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    name: '',
    code: '',
    description: '',
    managerEmployeeId: '',
    location: '',
  });

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return departments.filter(
      (d) =>
        !q ||
        d.name.toLowerCase().includes(q) ||
        d.code.toLowerCase().includes(q) ||
        (d.location || '').toLowerCase().includes(q)
    );
  }, [departments, searchTerm]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const deptMetrics = useMemo(() => {
    const map = new Map<
      string,
      { headcount: number; presentToday: number; openTasks: number; managerName: string }
    >();
    for (const d of departments) {
      const deptEmps = employees.filter(
        (e) => e.departmentId === d.id && e.employmentStatus !== 'terminated'
      );
      const present = attendance.filter(
        (a) =>
          a.departmentId === d.id &&
          a.date === today &&
          (a.status === 'present' || a.status === 'late' || a.status === 'half_day')
      ).length;
      const openTasks = tasks.filter(
        (t) => t.departmentId === d.id && t.status !== 'completed'
      ).length;
      const mgr = employees.find((e) => e.id === d.managerEmployeeId);
      map.set(d.id, {
        headcount: deptEmps.length,
        presentToday: present,
        openTasks,
        managerName: mgr ? mgr.fullName : 'Unassigned',
      });
    }
    return map;
  }, [departments, employees, attendance, tasks, today]);

  const openAdd = () => {
    setEditingDept(null);
    setForm({ name: '', code: '', description: '', managerEmployeeId: '', location: '' });
    setModalOpen(true);
  };

  const openEdit = (d: Department) => {
    setEditingDept(d);
    setForm({
      name: d.name,
      code: d.code,
      description: d.description,
      managerEmployeeId: d.managerEmployeeId || '',
      location: d.location || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = form.code.trim().toUpperCase();
    if (!form.name.trim() || !/^[A-Z0-9\-]+$/.test(code)) {
      notify('Department name and uppercase alphanumeric code are required.', 'error');
      return;
    }
    setSaving(true);
    try {
      const mgrEmp = employees.find((emp) => emp.id === form.managerEmployeeId);
      const deptId = editingDept
        ? editingDept.id
        : `dept_${sanitizeIdSegment(code.toLowerCase())}_${Date.now().toString(36)}`;

      const payload = {
        name: form.name.trim().slice(0, 100),
        code: code.slice(0, 20),
        description: form.description.trim().slice(0, 500),
        managerEmployeeId: form.managerEmployeeId || '',
        managerUserId: mgrEmp?.userId || '',
        location: form.location.trim().slice(0, 120),
        updatedAt: serverTimestamp(),
      };

      if (editingDept) {
        await updateDoc(doc(db, 'departments', deptId), payload);
      } else {
        await setDoc(doc(db, 'departments', deptId), {
          ...payload,
          createdAt: serverTimestamp(),
        });
      }

      await logActivity(
        editingDept ? 'Updated Department' : 'Created Department',
        'departments',
        `${payload.name} (${payload.code})`,
        deptId
      );
      notify(editingDept ? 'Department updated.' : 'Department created.', 'success');
      setModalOpen(false);
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, editingDept ? OperationType.UPDATE : OperationType.CREATE, 'departments');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    const assignedCount = employees.filter((e) => e.departmentId === deleteTarget.id).length;
    if (assignedCount > 0) {
      notify(
        `Cannot delete ${deleteTarget.name} while ${assignedCount} employee(s) are assigned to it.`,
        'error'
      );
      setDeleteTarget(null);
      return;
    }
    setSaving(true);
    try {
      await deleteDoc(doc(db, 'departments', deleteTarget.id));
      await logActivity(
        'Deleted Department',
        'departments',
        `${deleteTarget.name} (${deleteTarget.code})`,
        deleteTarget.id
      );
      notify(`Deleted department ${deleteTarget.name}.`, 'success');
      setDeleteTarget(null);
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.DELETE, `departments/${deleteTarget.id}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Department Management
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Organize teams, assign department managers, and inspect unit-level operations
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            New Department
          </button>
        )}
      </div>

      {/* Search Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setPage(1);
            }}
            placeholder="Search departments by name, code, or wing..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
      </div>

      {/* Department Grid */}
      {paged.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center text-sm text-slate-500 dark:text-slate-400">
          No departments found. Create your first department to begin structuring teams.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {paged.map((dept) => {
            const m = deptMetrics.get(dept.id) || {
              headcount: 0,
              presentToday: 0,
              openTasks: 0,
              managerName: 'Unassigned',
            };
            return (
              <div
                key={dept.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        {dept.code} {dept.location ? `· ${dept.location}` : ''}
                      </p>
                      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                        {dept.name}
                      </h3>
                    </div>
                    {canManage && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEdit(dept)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          title="Edit Department"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(dept)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          title="Delete Department"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">
                    {dept.description || 'No description provided.'}
                  </p>
                </div>

                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-4 text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                    <span>Lead: {m.managerName}</span>
                    <span>Staff: {m.headcount}</span>
                    <span>Present: {m.presentToday}</span>
                    <span>Open Tasks: {m.openTasks}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReportDept(dept)}
                    className="inline-flex items-center gap-1 font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5" />
                    Roster & Report
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-slate-500">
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

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800 mb-4">
              <h3 className="text-lg font-semibold">
                {editingDept ? 'Edit Department' : 'Create Department'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Department Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Software Engineering"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Code *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.code}
                    onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                    placeholder="ENG"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Department Manager
                </label>
                <select
                  value={form.managerEmployeeId}
                  onChange={(e) => setForm((f) => ({ ...f, managerEmployeeId: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="">Unassigned</option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.fullName} ({emp.employeeCode})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Office Location / Wing
                </label>
                <input
                  type="text"
                  value={form.location}
                  onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
                  placeholder="Floor 4, North Wing"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Description
                </label>
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div className="flex justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving...' : editingDept ? 'Update Department' : 'Create Department'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Department Roster & Report Modal */}
      {reportDept && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800 mb-4">
              <div>
                <h3 className="text-lg font-semibold">
                  {reportDept.name} ({reportDept.code})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Department Roster & Live Daily Status ({today})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReportDept(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {(() => {
              const deptEmps = employees.filter((e) => e.departmentId === reportDept.id);
              return deptEmps.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  No employees currently assigned to this department.
                </p>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                      <th className="py-2">Employee</th>
                      <th className="py-2">Designation</th>
                      <th className="py-2">Today Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {deptEmps.map((emp) => {
                      const att = attendance.find(
                        (a) => a.employeeId === emp.id && a.date === today
                      );
                      return (
                        <tr key={emp.id}>
                          <td className="py-2.5 font-medium">
                            {emp.fullName}{' '}
                            <span className="text-xs font-mono text-slate-400">
                              {emp.employeeCode}
                            </span>
                          </td>
                          <td className="py-2.5 text-slate-600 dark:text-slate-400">
                            {emp.designation}
                          </td>
                          <td className="py-2.5 font-mono text-xs capitalize">
                            {att ? `${att.status.replace('_', ' ')} (${att.checkInTime || '--'})` : 'Not marked'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              );
            })()}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Department"
        description={`Delete department "${deleteTarget?.name}"? Only departments with zero assigned employees can be deleted.`}
        confirmLabel="Delete Department"
        destructive
        busy={saving}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
