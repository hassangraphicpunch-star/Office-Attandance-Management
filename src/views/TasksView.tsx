import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { MessageSquare, Plus, Search, Send, Trash2, X } from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useToast } from '../components/ToastContext';
import { useOms } from '../context/OmsContext';
import { db, getFriendlyFirestoreMessage, handleFirestoreError, OperationType } from '../firebase';
import type { TaskComment, TaskItem, TaskPriority, TaskStatus } from '../types';
import { formatTimestampKarachi, getKarachiDate } from '../utils/karachiTime';

const PAGE_SIZE = 9;

export function TasksView() {
  const {
    authUser,
    userAccount,
    role,
    employees,
    departments,
    tasks,
    logActivity,
    sendNotification,
  } = useOms();
  const { notify } = useToast();

  const canAssign = role === 'super_admin' || role === 'hr_manager' || role === 'department_manager';
  const today = getKarachiDate();

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [page, setPage] = useState(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [selectedTask, setSelectedTask] = useState<TaskItem | null>(null);
  const [comments, setComments] = useState<TaskComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<TaskItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [sliderProgress, setSliderProgress] = useState(0);

  const [form, setForm] = useState({
    title: '',
    description: '',
    assigneeEmployeeId: '',
    priority: 'medium' as TaskPriority,
    deadline: today,
  });

  const deptMap = useMemo(() => {
    const m = new Map<string, string>();
    departments.forEach((d) => m.set(d.id, d.name));
    return m;
  }, [departments]);

  const assignableEmployees = useMemo(() => {
    if (role === 'department_manager' && userAccount?.departmentId) {
      return employees.filter((e) => e.departmentId === userAccount.departmentId);
    }
    return employees;
  }, [employees, role, userAccount?.departmentId]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return tasks.filter((t) => {
      if (role === 'department_manager' && userAccount?.departmentId) {
        if (t.departmentId !== userAccount.departmentId) return false;
      }
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (q) {
        return (
          t.title.toLowerCase().includes(q) ||
          t.assigneeName.toLowerCase().includes(q) ||
          (t.description || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [tasks, searchTerm, statusFilter, priorityFilter, role, userAccount?.departmentId]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  // Subscribe to comments when a task drawer is opened
  useEffect(() => {
    if (!selectedTask) {
      setComments([]);
      return;
    }
    const q = query(
      collection(db, 'tasks', selectedTask.id, 'comments'),
      where('taskId', '==', selectedTask.id)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<TaskComment, 'id'>),
        }));
        items.sort((a, b) => {
          const ms = (v: unknown) =>
            v && typeof v === 'object' && 'toMillis' in v
              ? (v as { toMillis: () => number }).toMillis()
              : 0;
          return ms(a.createdAt) - ms(b.createdAt);
        });
        setComments(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `tasks/${selectedTask.id}/comments`)
    );
    return () => unsub();
  }, [selectedTask?.id]);

  // Keep selectedTask synced with real-time updates
  useEffect(() => {
    if (!selectedTask) return;
    const latest = tasks.find((t) => t.id === selectedTask.id);
    if (latest) {
      setSelectedTask(latest);
      setSliderProgress(latest.progress);
    }
  }, [tasks, selectedTask?.id]);

  useEffect(() => {
    setSliderProgress(selectedTask?.progress ?? 0);
  }, [selectedTask?.id, selectedTask?.progress]);

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authUser || !userAccount) return;
    const emp = employees.find((item) => item.id === form.assigneeEmployeeId);
    if (!emp || form.title.trim().length < 2) {
      notify('Please enter a task title and select an assignee.', 'error');
      return;
    }
    setBusy(true);
    try {
      const ref = await addDoc(collection(db, 'tasks'), {
        title: form.title.trim().slice(0, 160),
        description: form.description.trim().slice(0, 2000),
        assigneeEmployeeId: emp.id,
        assigneeUserId: emp.userId || '',
        assigneeName: emp.fullName,
        departmentId: emp.departmentId,
        createdByUserId: authUser.uid,
        createdByName: userAccount.displayName.slice(0, 120),
        priority: form.priority,
        deadline: form.deadline,
        status: 'pending' as TaskStatus,
        progress: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (emp.userId) {
        await sendNotification(
          emp.userId,
          'New Task Assigned',
          `You were assigned "${form.title.trim()}" (Due ${form.deadline}).`,
          'task',
          'tasks'
        );
      }
      await logActivity(
        'Created Task',
        'tasks',
        `Assigned "${form.title.trim()}" to ${emp.fullName}`,
        ref.id
      );
      notify('Task created and assigned.', 'success');
      setModalOpen(false);
      setForm({
        title: '',
        description: '',
        assigneeEmployeeId: assignableEmployees[0]?.id || '',
        priority: 'medium',
        deadline: today,
      });
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.CREATE, 'tasks');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateProgress = async (task: TaskItem, status: TaskStatus, progress: number) => {
    const clamped = status === 'completed' ? 100 : Math.min(100, Math.max(0, progress));
    try {
      await updateDoc(doc(db, 'tasks', task.id), {
        status,
        progress: clamped,
        updatedAt: serverTimestamp(),
      });
      await logActivity(
        'Updated Task Progress',
        'tasks',
        `"${task.title}" -> ${status.replace('_', ' ')} (${clamped}%)`,
        task.id
      );
      notify('Task progress updated.', 'success');
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.UPDATE, `tasks/${task.id}`);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTask || !authUser || !userAccount || !commentText.trim()) return;
    setBusy(true);
    try {
      await addDoc(collection(db, 'tasks', selectedTask.id, 'comments'), {
        taskId: selectedTask.id,
        authorUserId: authUser.uid,
        authorName: userAccount.displayName.slice(0, 120),
        content: commentText.trim().slice(0, 1000),
        createdAt: serverTimestamp(),
      });
      setCommentText('');
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.CREATE, `tasks/${selectedTask.id}/comments`);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTask = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await deleteDoc(doc(db, 'tasks', deleteTarget.id));
      await logActivity('Deleted Task', 'tasks', deleteTarget.title, deleteTarget.id);
      if (selectedTask?.id === deleteTarget.id) setSelectedTask(null);
      notify('Task deleted.', 'success');
      setDeleteTarget(null);
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.DELETE, `tasks/${deleteTarget.id}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Task Management
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Assign deliverables, track progress, and collaborate via task comments
          </p>
        </div>
        {canAssign && (
          <button
            type="button"
            onClick={() => {
              setForm({
                title: '',
                description: '',
                assigneeEmployeeId: assignableEmployees[0]?.id || '',
                priority: 'medium',
                deadline: today,
              });
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Create Task
          </button>
        )}
      </div>

      {/* Summary Counts */}
      <div className="grid grid-cols-3 gap-4">
        {[
          { label: 'Pending', count: tasks.filter((t) => t.status === 'pending').length, color: 'text-amber-600 dark:text-amber-400' },
          { label: 'In Progress', count: tasks.filter((t) => t.status === 'in_progress').length, color: 'text-indigo-600 dark:text-indigo-400' },
          { label: 'Completed', count: tasks.filter((t) => t.status === 'completed').length, color: 'text-emerald-600 dark:text-emerald-400' },
        ].map((s) => (
          <div
            key={s.label}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4"
          >
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{s.label}</p>
            <p className={`text-2xl font-semibold font-mono tabular-nums mt-1 ${s.color}`}>{s.count}</p>
          </div>
        ))}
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
            placeholder="Search tasks by title or assignee..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
        >
          <option value="all">All Statuses</option>
          <option value="pending">Pending</option>
          <option value="in_progress">In Progress</option>
          <option value="completed">Completed</option>
        </select>
        <select
          value={priorityFilter}
          onChange={(e) => {
            setPriorityFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
        >
          <option value="all">All Priorities</option>
          <option value="urgent">Urgent</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
      </div>

      {/* Task Cards Grid */}
      {paged.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center text-sm text-slate-500">
          No tasks match the current filters.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {paged.map((task) => {
            const isOverdue = task.status !== 'completed' && task.deadline < today;
            return (
              <div
                key={task.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs mb-2">
                    <span
                      className={`font-semibold uppercase ${
                        task.priority === 'urgent' || task.priority === 'high'
                          ? 'text-red-600 dark:text-red-400'
                          : task.priority === 'medium'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {task.priority} Priority
                    </span>
                    <span
                      className={`font-mono tabular-nums ${
                        isOverdue ? 'text-red-600 font-semibold' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      Due {task.deadline}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {task.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {task.assigneeName} · {deptMap.get(task.departmentId) || 'Department'}
                  </p>
                  {task.description && (
                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-2 line-clamp-2">
                      {task.description}
                    </p>
                  )}
                </div>

                <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-slate-500 capitalize">
                        {task.status.replace('_', ' ')}
                      </span>
                      <span className="font-mono tabular-nums font-medium">{task.progress}%</span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          task.status === 'completed' ? 'bg-emerald-600' : 'bg-indigo-600'
                        }`}
                        style={{ width: `${task.progress}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <select
                      value={task.status}
                      onChange={(e) => {
                        const next = e.target.value as TaskStatus;
                        const nextProg =
                          next === 'completed' ? 100 : next === 'in_progress' ? Math.max(25, task.progress) : 0;
                        void handleUpdateProgress(task, next, nextProg);
                      }}
                      className="px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    >
                      <option value="pending">Pending</option>
                      <option value="in_progress">In Progress</option>
                      <option value="completed">Completed</option>
                    </select>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setSelectedTask(task)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Details
                      </button>
                      {canAssign && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(task)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 cursor-pointer"
                          title="Delete Task"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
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

      {/* Create Task Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800 mb-4">
              <h3 className="text-base font-semibold">Create New Task</h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreateTask(e)} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Task Title *
                </label>
                <input
                  type="text"
                  required
                  value={form.title}
                  onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Assign To Employee *
                </label>
                <select
                  required
                  value={form.assigneeEmployeeId}
                  onChange={(e) => setForm((f) => ({ ...f, assigneeEmployeeId: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  {assignableEmployees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.fullName} ({emp.designation})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Priority *
                  </label>
                  <select
                    value={form.priority}
                    onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value as TaskPriority }))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Deadline *
                  </label>
                  <input
                    type="date"
                    required
                    value={form.deadline}
                    onChange={(e) => setForm((f) => ({ ...f, deadline: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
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
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
                >
                  {busy ? 'Assigning...' : 'Assign Task'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Task Details & Comments Modal */}
      {selectedTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-h-[88vh] flex flex-col">
            <div className="flex items-start justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <p className="text-xs font-mono text-slate-500">
                  {selectedTask.priority.toUpperCase()} · Due {selectedTask.deadline}
                </p>
                <h3 className="text-lg font-semibold mt-0.5">{selectedTask.title}</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Assigned to {selectedTask.assigneeName} · Created by {selectedTask.createdByName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTask(null)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="py-4 space-y-4 overflow-y-auto flex-1">
              {selectedTask.description && (
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {selectedTask.description}
                </p>
              )}

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-medium">Progress Tracker</span>
                  <span className="font-mono tabular-nums">{sliderProgress}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={sliderProgress}
                  onChange={(e) => setSliderProgress(Number(e.target.value))}
                  onPointerUp={() => {
                    if (sliderProgress === selectedTask.progress) return;
                    const nextStatus: TaskStatus =
                      sliderProgress === 100
                        ? 'completed'
                        : sliderProgress > 0
                        ? 'in_progress'
                        : 'pending';
                    void handleUpdateProgress(selectedTask, nextStatus, sliderProgress);
                  }}
                  onKeyUp={() => {
                    if (sliderProgress === selectedTask.progress) return;
                    const nextStatus: TaskStatus =
                      sliderProgress === 100
                        ? 'completed'
                        : sliderProgress > 0
                        ? 'in_progress'
                        : 'pending';
                    void handleUpdateProgress(selectedTask, nextStatus, sliderProgress);
                  }}
                  className="w-full accent-indigo-600 cursor-pointer"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">
                  Comments ({comments.length})
                </h4>
                <div className="space-y-3 max-h-56 overflow-y-auto pr-1">
                  {comments.length === 0 ? (
                    <p className="text-xs text-slate-400">No comments yet.</p>
                  ) : (
                    comments.map((c) => (
                      <div
                        key={c.id}
                        className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                      >
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="font-semibold">{c.authorName}</span>
                          <span className="font-mono text-slate-400">
                            {formatTimestampKarachi(c.createdAt)}
                          </span>
                        </div>
                        <p className="text-sm text-slate-700 dark:text-slate-300">{c.content}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            <form
              onSubmit={(e) => void handleAddComment(e)}
              className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
            >
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Write a progress comment..."
                className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <button
                type="submit"
                disabled={busy || !commentText.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                Post
              </button>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Task"
        description={`Delete task "${deleteTarget?.title}"?`}
        confirmLabel="Delete"
        destructive
        busy={busy}
        onConfirm={() => void handleDeleteTask()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
