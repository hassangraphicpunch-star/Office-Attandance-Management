import React, { useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { BellRing, Calendar, CheckCircle2, MapPin, Plus, Search, Trash2, Video, X } from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useToast } from '../components/ToastContext';
import { useOms } from '../context/OmsContext';
import { db, getFriendlyFirestoreMessage, handleFirestoreError, OperationType } from '../firebase';
import type { Meeting } from '../types';
import { getKarachiDate, timeToMinutes } from '../utils/karachiTime';

export function MeetingsView() {
  const { authUser, userAccount, role, employees, meetings, logActivity, sendNotification } =
    useOms();
  const { notify } = useToast();

  const canSchedule = role === 'super_admin' || role === 'hr_manager' || role === 'department_manager';
  const today = getKarachiDate();

  const [tab, setTab] = useState<'upcoming' | 'history'>('upcoming');
  const [searchTerm, setSearchTerm] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Meeting | null>(null);
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({
    title: '',
    meetingDate: today,
    startTime: '11:00',
    endTime: '12:00',
    location: 'Boardroom A',
    description: '',
    selectedEmpIds: [] as string[],
  });

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return meetings.filter((m) => {
      const isUpcoming = m.status === 'scheduled' && m.meetingDate >= today;
      if (tab === 'upcoming' && !isUpcoming) return false;
      if (tab === 'history' && isUpcoming) return false;
      if (q) {
        return (
          m.title.toLowerCase().includes(q) ||
          m.location.toLowerCase().includes(q) ||
          m.organizerName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [meetings, tab, today, searchTerm]);

  const toggleParticipant = (empId: string) => {
    setForm((prev) => {
      const exists = prev.selectedEmpIds.includes(empId);
      if (!exists && prev.selectedEmpIds.length >= 49) {
        notify('Maximum 50 participants per meeting.', 'error');
        return prev;
      }
      return {
        ...prev,
        selectedEmpIds: exists
          ? prev.selectedEmpIds.filter((id) => id !== empId)
          : [...prev.selectedEmpIds, empId],
      };
    });
  };

  const handleSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authUser || !userAccount) return;
    if (timeToMinutes(form.endTime) <= timeToMinutes(form.startTime)) {
      notify('End time must be after start time.', 'error');
      return;
    }
    setBusy(true);
    try {
      const selectedEmps = employees.filter((emp) => form.selectedEmpIds.includes(emp.id));
      const participantIds = Array.from(
        new Set([authUser.uid, ...selectedEmps.map((e) => e.userId).filter(Boolean) as string[]])
      ).slice(0, 50);
      const participantNames = Array.from(
        new Set([userAccount.displayName, ...selectedEmps.map((e) => e.fullName)])
      ).slice(0, 50);

      const ref = await addDoc(collection(db, 'meetings'), {
        title: form.title.trim().slice(0, 160),
        meetingDate: form.meetingDate,
        startTime: form.startTime,
        endTime: form.endTime,
        location: form.location.trim().slice(0, 160),
        description: form.description.trim().slice(0, 1500),
        organizerUserId: authUser.uid,
        organizerName: userAccount.displayName.slice(0, 120),
        participantIds,
        participantNames,
        status: 'scheduled',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      for (const uid of participantIds) {
        if (uid !== authUser.uid) {
          await sendNotification(
            uid,
            `Meeting Scheduled: ${form.title.trim()}`,
            `${form.meetingDate} at ${form.startTime} PKT · ${form.location.trim()}`,
            'meeting',
            'meetings'
          );
        }
      }

      await logActivity(
        'Scheduled Meeting',
        'meetings',
        `${form.title.trim()} on ${form.meetingDate} (${form.startTime})`,
        ref.id
      );
      notify('Meeting scheduled and invites dispatched.', 'success');
      setModalOpen(false);
      setForm({
        title: '',
        meetingDate: today,
        startTime: '11:00',
        endTime: '12:00',
        location: 'Boardroom A',
        description: '',
        selectedEmpIds: [],
      });
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.CREATE, 'meetings');
    } finally {
      setBusy(false);
    }
  };

  const handleSendReminder = async (meeting: Meeting) => {
    setBusy(true);
    try {
      let count = 0;
      for (const uid of meeting.participantIds) {
        if (uid) {
          await sendNotification(
            uid,
            `Meeting Reminder: ${meeting.title}`,
            `Reminder for ${meeting.meetingDate} at ${meeting.startTime} PKT · ${meeting.location}`,
            'meeting',
            'meetings'
          );
          count += 1;
        }
      }
      notify(`Reminder sent to ${count} participant(s).`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to send reminder.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleStatusChange = async (meeting: Meeting, status: 'completed' | 'cancelled') => {
    try {
      await updateDoc(doc(db, 'meetings', meeting.id), {
        status,
        updatedAt: serverTimestamp(),
      });
      await logActivity(
        `Meeting ${status}`,
        'meetings',
        `${meeting.title} (${meeting.meetingDate})`,
        meeting.id
      );
      notify(`Meeting marked ${status}.`, 'success');
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.UPDATE, `meetings/${meeting.id}`);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await deleteDoc(doc(db, 'meetings', deleteTarget.id));
      await logActivity('Deleted Meeting', 'meetings', deleteTarget.title, deleteTarget.id);
      notify('Meeting removed.', 'success');
      setDeleteTarget(null);
    } catch (err) {
      notify(getFriendlyFirestoreMessage(err), 'error');
      handleFirestoreError(err, OperationType.DELETE, `meetings/${deleteTarget.id}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Meeting Management
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Schedule office briefings, dispatch participant reminders, and review meeting history
          </p>
        </div>
        {canSchedule && (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Schedule Meeting
          </button>
        )}
      </div>

      {/* Tabs & Search */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setTab('upcoming')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'upcoming'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Upcoming
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'history'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Meeting History
          </button>
        </div>
        <div className="relative sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search meetings..."
            className="w-full pl-9 pr-3 py-1.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          />
        </div>
      </div>

      {/* Meeting List */}
      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center text-sm text-slate-500">
          <Video className="w-6 h-6 mx-auto mb-2 text-slate-400" />
          No {tab === 'upcoming' ? 'upcoming' : 'historical'} meetings found.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((m) => {
            const canEdit =
              role === 'super_admin' ||
              role === 'hr_manager' ||
              m.organizerUserId === authUser?.uid;
            return (
              <div
                key={m.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span
                        className={`text-xs font-semibold uppercase ${
                          m.status === 'completed'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : m.status === 'cancelled'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-indigo-600 dark:text-indigo-400'
                        }`}
                      >
                        {m.status}
                      </span>
                      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                        {m.title}
                      </h3>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(m)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 cursor-pointer"
                        title="Delete Meeting"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div className="mt-2 space-y-1 text-xs font-mono text-slate-600 dark:text-slate-300">
                    <p className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      {m.meetingDate} · {m.startTime}–{m.endTime} PKT
                    </p>
                    <p className="flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" />
                      {m.location}
                    </p>
                  </div>

                  {m.description && (
                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-3">
                      {m.description}
                    </p>
                  )}

                  <p className="text-xs text-slate-500 mt-3">
                    Organizer: {m.organizerName} · Participants: {m.participantNames.join(', ')}
                  </p>
                </div>

                {canEdit && m.status === 'scheduled' && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSendReminder(m)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <BellRing className="w-3.5 h-3.5" />
                      Send Reminder
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleStatusChange(m, 'completed')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Mark Complete
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleStatusChange(m, 'cancelled')}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                    >
                      Cancel Meeting
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Schedule Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800 mb-4">
              <h3 className="text-base font-semibold">Schedule Meeting</h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSchedule(e)} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Meeting Title *
                </label>
                <input
                  type="text"
                  required
                  value={form.title}
                  onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={form.meetingDate}
                    onChange={(e) => setForm((f) => ({ ...f, meetingDate: e.target.value }))}
                    className="w-full px-2.5 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Start (PKT) *
                  </label>
                  <input
                    type="time"
                    required
                    value={form.startTime}
                    onChange={(e) => setForm((f) => ({ ...f, startTime: e.target.value }))}
                    className="w-full px-2.5 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    End (PKT) *
                  </label>
                  <input
                    type="time"
                    required
                    value={form.endTime}
                    onChange={(e) => setForm((f) => ({ ...f, endTime: e.target.value }))}
                    className="w-full px-2.5 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Location / Room or Link *
                </label>
                <input
                  type="text"
                  required
                  value={form.location}
                  onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Agenda / Description
                </label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Participants ({form.selectedEmpIds.length} selected)
                </label>
                <div className="max-h-36 overflow-y-auto border border-slate-200 dark:border-slate-700 rounded-lg p-2 space-y-1 bg-slate-50 dark:bg-slate-950">
                  {employees.map((emp) => (
                    <label key={emp.id} className="flex items-center gap-2 text-xs py-1 px-1.5 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 rounded">
                      <input
                        type="checkbox"
                        checked={form.selectedEmpIds.includes(emp.id)}
                        onChange={() => toggleParticipant(emp.id)}
                        className="rounded border-slate-300 text-indigo-600"
                      />
                      <span>{emp.fullName}</span>
                      <span className="text-slate-400 font-mono">({emp.employeeCode})</span>
                    </label>
                  ))}
                </div>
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
                  {busy ? 'Scheduling...' : 'Schedule Meeting'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Meeting"
        description={`Delete scheduled meeting "${deleteTarget?.title}"?`}
        confirmLabel="Delete"
        destructive
        busy={busy}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
