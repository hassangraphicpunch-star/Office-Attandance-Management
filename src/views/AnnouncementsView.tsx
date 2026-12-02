import React, { useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Edit2, Megaphone, Pin, Plus, Search, Trash2, X } from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useToast } from '../components/ToastContext';
import { useOms } from '../context/OmsContext';
import { db, getFriendlyFirestoreMessage, handleFirestoreError, OperationType } from '../firebase';
import type { Announcement, AnnouncementCategory } from '../types';
import { getKarachiDate } from '../utils/karachiTime';

export function AnnouncementsView() {
  const { authUser, userAccount, role, employees, announcements, logActivity, sendNotification } =
    useOms();
  const { notify } = useToast();

  const canPublish = role === 'super_admin' || role === 'hr_manager' || role === 'department_manager';
  const today = getKarachiDate();

  const [searchTerm, setSearchTerm] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Announcement | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Announcement | null>(null);
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({
    title: '',
    content: '',
    category: 'general' as AnnouncementCategory,
    isPinned: false,
    publishDate: today,
  });

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return announcements.filter((a) => {
      if (catFilter !== 'all' && a.category !== catFilter) return false;
      if (q) {
        return a.title.toLowerCase().includes(q) || a.content.toLowerCase().includes(q);
      }
      return true;
    });
  }, [announcements, searchTerm, catFilter]);

  const openAdd = () => {
    setEditing(null);
    setForm({ title: '', content: '', category: 'general', isPinned: false, publishDate: today });
    setModalOpen(true);
  };

  const openEdit = (ann: Announcement) => {
    setEditing(ann);
    setForm({
      title: ann.title,
      content: ann.content,
      category: ann.category,
      isPinned: ann.isPinned,
      publishDate: ann.publishDate,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authUser || !userAccount || form.title.trim().length < 2 || form.content.trim().length < 3) {
      notify('Please provide a valid title and notice content.', 'error');
      return;
    }
    setBusy(true);
    try {
      const payload = {
        title: form.title.trim().slice(0, 160),
        content: form.content.trim().slice(0, 3000),
        category: form.category,
        isPinned: form.isPinned,
        authorUserId: editing ? editing.authorUserId : authUser.uid,
        authorName: editing ? editing.authorName : userAccount.displayName.slice(0, 120),
        publishDate: form.publishDate,
        updatedAt: serverTimestamp(),
      };

      if (editing) {
        await updateDoc(doc(db, 'announcements', editing.id), payload);
        await logActivity('Updated Announcement', 'announcements', payload.title, editing.id);
        notify('Announcement updated.', 'success');
      } else {
        const ref = await addDoc(collection(db, 'announcements'), {
          ...payload,
          createdAt: serverTimestamp(),
        });
        // Notify linked active employees
        const recipients = new Set<string>();
        employees.forEach((emp) => {
          if (emp.userId && emp.userId !== authUser.uid) recipients.add(emp.userId);
        });
        for (const uid of recipients) {
          await sendNotification(
            uid,
            `Office Notice: ${payload.title}`,
            payload.content.slice(0, 180),
            'announcement',
            'announcements'
          );
        }
        await logActivity('Published Announcement', 'announcements', payload.title, ref.id);
        notify('Announcement published to office notice board.', 'success');
      }
      setModalOpen(false);
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, editing ? OperationType.UPDATE : OperationType.CREATE, 'announcements');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await deleteDoc(doc(db, 'announcements', deleteTarget.id));
      await logActivity('Deleted Announcement', 'announcements', deleteTarget.title, deleteTarget.id);
      notify('Announcement deleted.', 'success');
      setDeleteTarget(null);
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.DELETE, `announcements/${deleteTarget.id}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Notice & Announcements
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Company-wide notices, public holiday schedules, and policy broadcasts
          </p>
        </div>
        {canPublish && (
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Publish Notice
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search announcements..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          />
        </div>
        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value)}
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
        >
          <option value="all">All Categories</option>
          <option value="general">General</option>
          <option value="holiday">Holiday</option>
          <option value="meeting">Meeting</option>
          <option value="urgent">Urgent</option>
        </select>
      </div>

      {/* Notice Board */}
      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center text-sm text-slate-500">
          <Megaphone className="w-6 h-6 mx-auto mb-2 text-slate-400" />
          No announcements published yet.
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((ann) => {
            const canEditThis =
              role === 'super_admin' ||
              role === 'hr_manager' ||
              ann.authorUserId === authUser?.uid;
            return (
              <article
                key={ann.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6"
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500 dark:text-slate-400 mb-1">
                      <span
                        className={`font-semibold uppercase ${
                          ann.category === 'urgent'
                            ? 'text-red-600 dark:text-red-400'
                            : ann.category === 'holiday'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-indigo-600 dark:text-indigo-400'
                        }`}
                      >
                        {ann.category}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{ann.publishDate}</span>
                      <span aria-hidden="true">·</span>
                      <span>Posted by {ann.authorName}</span>
                      {ann.isPinned && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-sans font-medium">
                            <Pin className="w-3 h-3" /> Pinned
                          </span>
                        </>
                      )}
                    </div>
                    <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                      {ann.title}
                    </h3>
                  </div>

                  {canEditThis && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEdit(ann)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        title="Edit Announcement"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(ann)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        title="Delete Announcement"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                <p className="mt-3 text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                  {ann.content}
                </p>
              </article>
            );
          })}
        </div>
      )}

      {/* Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800 mb-4">
              <h3 className="text-base font-semibold">
                {editing ? 'Edit Announcement' : 'Publish New Announcement'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Title *
                </label>
                <input
                  type="text"
                  required
                  value={form.title}
                  onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Category
                  </label>
                  <select
                    value={form.category}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, category: e.target.value as AnnouncementCategory }))
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  >
                    <option value="general">General</option>
                    <option value="holiday">Holiday</option>
                    <option value="meeting">Meeting</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Publish Date
                  </label>
                  <input
                    type="date"
                    required
                    value={form.publishDate}
                    onChange={(e) => setForm((f) => ({ ...f, publishDate: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Notice Content *
                </label>
                <textarea
                  required
                  rows={5}
                  value={form.content}
                  onChange={(e) => setForm((f) => ({ ...f, content: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isPinned}
                  onChange={(e) => setForm((f) => ({ ...f, isPinned: e.target.checked }))}
                  className="rounded border-slate-300 text-indigo-600"
                />
                Pin announcement to top of notice board
              </label>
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
                  {busy ? 'Saving...' : editing ? 'Update Notice' : 'Publish'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Announcement"
        description={`Delete "${deleteTarget?.title}" from the notice board?`}
        confirmLabel="Delete"
        destructive
        busy={busy}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
