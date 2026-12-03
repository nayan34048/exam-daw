import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Edit2,
  KeyRound,
  UserCheck,
  UserX,
} from 'lucide-react';
import {
  createStudentAuthAccount,
  formatFirebaseError,
  requireFirebase,
} from '../firebase';
import type { Exam, StudentAccount, StudentSlotId, Submission } from '../types';
import { formatDateTime, toBengaliNumber } from '../utils/bengali';

interface TeacherStudentsViewProps {
  onBack: () => void;
  onOpenExamSubmissions: (examId: string) => void;
}

const SLOTS: { id: StudentSlotId; label: string }[] = [
  { id: 'slot1', label: 'শিক্ষার্থী অ্যাকাউন্ট ১' },
  { id: 'slot2', label: 'শিক্ষার্থী অ্যাকাউন্ট ২' },
  { id: 'slot3', label: 'শিক্ষার্থী অ্যাকাউন্ট ৩' },
];

export function TeacherStudentsView({
  onBack,
  onOpenExamSubmissions,
}: TeacherStudentsViewProps) {
  const [accounts, setAccounts] = useState<Record<string, StudentAccount>>({});
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [exams, setExams] = useState<Record<string, Exam>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  // Form state for creating/replacing or editing a slot
  const [editingSlot, setEditingSlot] = useState<StudentSlotId | null>(null);
  const [mode, setMode] = useState<'create' | 'edit'>('create');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);

  // Filter performance by student
  const [filterStudentUid, setFilterStudentUid] = useState<string>('all');

  useEffect(() => {
    const { db } = requireFirebase();

    const unsubAcc = onSnapshot(
      collection(db, 'student_accounts'),
      (snap) => {
        const map: Record<string, StudentAccount> = {};
        snap.docs.forEach((d) => {
          map[d.id] = { id: d.id, ...(d.data() as Omit<StudentAccount, 'id'>) };
        });
        setAccounts(map);
        setLoading(false);
      },
      (err) => {
        setError(formatFirebaseError(err));
        setLoading(false);
      }
    );

    const unsubExams = onSnapshot(
      collection(db, 'exams'),
      (snap) => {
        const map: Record<string, Exam> = {};
        snap.docs.forEach((d) => {
          map[d.id] = { id: d.id, ...(d.data() as Omit<Exam, 'id'>) };
        });
        setExams(map);
      },
      (err) => setError(formatFirebaseError(err))
    );

    const unsubSubs = onSnapshot(
      collection(db, 'submissions'),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Submission, 'id'>),
        }));
        list.sort((a, b) => {
          const tA = a.startedAt?.toMillis?.() || 0;
          const tB = b.startedAt?.toMillis?.() || 0;
          return tB - tA;
        });
        setSubmissions(list);
      },
      (err) => setError(formatFirebaseError(err))
    );

    return () => {
      unsubAcc();
      unsubExams();
      unsubSubs();
    };
  }, []);

  function openCreateOrReplace(slotId: StudentSlotId) {
    const existing = accounts[slotId];
    setEditingSlot(slotId);
    setMode('create');
    setUsername('');
    setDisplayName(existing?.displayName || '');
    setPassword('');
    setError('');
    setStatusMsg('');
  }

  function openEditProfile(slotId: StudentSlotId) {
    const existing = accounts[slotId];
    if (!existing) return;
    setEditingSlot(slotId);
    setMode('edit');
    setUsername(existing.username);
    setDisplayName(existing.displayName);
    setPassword('');
    setError('');
    setStatusMsg('');
  }

  async function handleSubmitSlot(e: FormEvent) {
    e.preventDefault();
    if (!editingSlot) return;
    setError('');
    setStatusMsg('');

    const cleanName = displayName.trim();
    if (!cleanName) {
      setError('শিক্ষার্থীর নাম লিখুন।');
      return;
    }

    setSaving(true);
    try {
      const { db } = requireFirebase();
      const existing = accounts[editingSlot];

      if (mode === 'edit' && existing) {
        const batch = writeBatch(db);
        batch.update(doc(db, 'student_accounts', editingSlot), {
          displayName: cleanName,
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'student_uids', existing.uid), {
          displayName: cleanName,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        setStatusMsg('শিক্ষার্থীর নাম আপডেট করা হয়েছে।');
        setEditingSlot(null);
      } else {
        const cleanUser = username.trim().toLowerCase();
        if (!/^[a-z0-9_.-]{2,32}$/.test(cleanUser)) {
          setError(
            'ইউজারনেমে শুধু ইংরেজি ছোট হাতের অক্ষর, সংখ্যা, (_ . -) থাকতে পারবে (২–৩২ অক্ষর)।'
          );
          setSaving(false);
          return;
        }
        if (password.length < 6) {
          setError('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
          setSaving(false);
          return;
        }

        const otherSlots = Object.values(accounts).filter(
          (a) => a.slotId !== editingSlot && a.username === cleanUser
        );
        if (otherSlots.length > 0) {
          setError('এই ইউজারনেমটি অন্য একটি শিক্ষার্থী স্লটে ব্যবহৃত হচ্ছে।');
          setSaving(false);
          return;
        }

        const { uid } = await createStudentAuthAccount(cleanUser, password);

        const batch = writeBatch(db);
        // If replacing an existing student account in this slot, deactivate old uid without deleting history
        if (existing && existing.uid !== uid) {
          batch.set(
            doc(db, 'student_uids', existing.uid),
            {
              uid: existing.uid,
              slotId: editingSlot,
              username: existing.username,
              displayName: existing.displayName,
              active: false,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        }

        batch.set(doc(db, 'student_accounts', editingSlot), {
          slotId: editingSlot,
          username: cleanUser,
          displayName: cleanName,
          uid,
          active: true,
          createdAt: existing?.createdAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        batch.set(doc(db, 'student_uids', uid), {
          uid,
          slotId: editingSlot,
          username: cleanUser,
          displayName: cleanName,
          active: true,
          updatedAt: serverTimestamp(),
        });

        await batch.commit();
        setStatusMsg(
          `অ্যাকাউন্ট সংরক্ষিত হয়েছে। ইউজারনেম: ${cleanUser}`
        );
        setEditingSlot(null);
      }
    } catch (err) {
      setError(formatFirebaseError(err));
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(acc: StudentAccount) {
    setError('');
    setStatusMsg('');
    try {
      const { db } = requireFirebase();
      const nextActive = !acc.active;
      const batch = writeBatch(db);
      batch.update(doc(db, 'student_accounts', acc.slotId), {
        active: nextActive,
        updatedAt: serverTimestamp(),
      });
      await setDoc(
        doc(db, 'student_uids', acc.uid),
        {
          uid: acc.uid,
          slotId: acc.slotId,
          username: acc.username,
          displayName: acc.displayName,
          active: nextActive,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await batch.commit();
      setStatusMsg(
        nextActive
          ? `${acc.displayName}-এর অ্যাকাউন্ট সক্রিয় করা হয়েছে।`
          : `${acc.displayName}-এর অ্যাকাউন্ট নিষ্ক্রিয় করা হয়েছে।`
      );
    } catch (err) {
      setError(formatFirebaseError(err));
    }
  }

  const studentSummaries = useMemo(() => {
    return SLOTS.map((slot) => {
      const acc = accounts[slot.id];
      if (!acc) return { slot, acc: null, count: 0, totalObtained: 0, totalPossible: 0 };
      const subs = submissions.filter((s) => s.studentUid === acc.uid);
      const finished = subs.filter(
        (s) => s.status === 'submitted' || s.status === 'graded'
      );
      let totalObtained = 0;
      let totalPossible = 0;
      for (const s of finished) {
        totalObtained += Number(s.totalScore) || 0;
        totalPossible += Number(exams[s.examId]?.totalMarks) || 0;
      }
      return {
        slot,
        acc,
        count: finished.length,
        totalObtained,
        totalPossible,
      };
    });
  }, [accounts, submissions, exams]);

  const filteredSubmissions = useMemo(() => {
    if (filterStudentUid === 'all') return submissions;
    return submissions.filter((s) => s.studentUid === filterStudentUid);
  }, [submissions, filterStudentUid]);

  return (
    <div className="min-h-screen bg-white px-4 py-6">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-base font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-5 w-5" />
            ড্যাশবোর্ড
          </button>
          <h1 className="text-xl font-bold text-slate-900">
            শিক্ষার্থী অ্যাকাউন্ট ও ফলাফল
          </h1>
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}
        {statusMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            {statusMsg}
          </div>
        )}

        {/* 3 Student Account Slots */}
        <section className="space-y-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              নির্ধারিত ৩টি শিক্ষার্থী অ্যাকাউন্ট
            </h2>
            <p className="text-sm text-slate-600">
              সর্বোচ্চ ৩ জন শিক্ষার্থী আলাদা ইউজারনেম ও পাসওয়ার্ড দিয়ে লগইন করতে পারবে।
            </p>
          </div>

          {loading ? (
            <p className="py-6 text-center text-base text-slate-500">লোড হচ্ছে...</p>
          ) : (
            <div className="space-y-3">
              {studentSummaries.map(({ slot, acc, count, totalObtained, totalPossible }) => (
                <div
                  key={slot.id}
                  className="rounded-xl border border-slate-200 bg-white p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-slate-500">
                        {slot.label}
                      </p>
                      {acc ? (
                        <>
                          <h3 className="text-lg font-bold text-slate-900">
                            {acc.displayName}
                          </h3>
                          <p className="text-sm text-slate-700">
                            ইউজারনেম: <code className="rounded bg-slate-100 px-1.5 py-0.5">{acc.username}</code>
                          </p>
                          <p className="mt-1 text-sm text-slate-600">
                            সম্পন্ন পরীক্ষা: {toBengaliNumber(count)}টি • মোট নম্বর:{' '}
                            {toBengaliNumber(totalObtained)} / {toBengaliNumber(totalPossible)}
                          </p>
                        </>
                      ) : (
                        <p className="mt-1 text-base text-slate-500">
                          এখনো অ্যাকাউন্ট তৈরি করা হয়নি
                        </p>
                      )}
                    </div>

                    {acc && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-semibold ${
                          acc.active
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : 'border-red-200 bg-red-50 text-red-700'
                        }`}
                      >
                        {acc.active ? (
                          <>
                            <UserCheck className="h-3.5 w-3.5" />
                            সক্রিয়
                          </>
                        ) : (
                          <>
                            <UserX className="h-3.5 w-3.5" />
                            নিষ্ক্রিয়
                          </>
                        )}
                      </span>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    {!acc ? (
                      <button
                        type="button"
                        onClick={() => openCreateOrReplace(slot.id)}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
                      >
                        <KeyRound className="h-4 w-4" />
                        অ্যাকাউন্ট তৈরি করুন
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditProfile(slot.id)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
                        >
                          <Edit2 className="h-4 w-4" />
                          নাম পরিবর্তন
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleActive(acc)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
                        >
                          {acc.active ? 'নিষ্ক্রিয় করুন' : 'সক্রিয় করুন'}
                        </button>
                        <button
                          type="button"
                          onClick={() => openCreateOrReplace(slot.id)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
                        >
                          <KeyRound className="h-4 w-4" />
                          নতুন লগইন সেট করুন
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          <p className="text-xs text-slate-500">
            * ফ্রি Firebase Spark প্ল্যানে সরাসরি পুরোনো ইউজারনেমের পাসওয়ার্ড পরিবর্তন করতে Firebase Console → Authentication → Users ব্যবহার করুন, অথবা এখান থেকে "নতুন লগইন সেট করুন" দিয়ে নতুন ইউজারনেম ও পাসওয়ার্ড তৈরি করুন (পুরোনো পরীক্ষার রেকর্ড সংরক্ষিত থাকবে)।
          </p>
        </section>

        {/* Create / Edit Account Modal Card */}
        {editingSlot && (
          <form
            onSubmit={handleSubmitSlot}
            className="space-y-4 rounded-xl border border-slate-300 bg-slate-50 p-4"
          >
            <h3 className="text-lg font-bold text-slate-900">
              {mode === 'edit'
                ? 'শিক্ষার্থীর নাম পরিবর্তন'
                : `${SLOTS.find((s) => s.id === editingSlot)?.label} — নতুন লগইন`}
            </h3>

            <div>
              <label className="mb-1 block text-base font-medium text-slate-800">
                শিক্ষার্থীর নাম
              </label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="যেমন: রাফি / আমিনা"
                className="min-h-[48px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>

            {mode === 'create' && (
              <>
                <div>
                  <label className="mb-1 block text-base font-medium text-slate-800">
                    ইউজারনেম (ইংরেজিতে, যেমন: rafi)
                  </label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="rafi"
                    className="min-h-[48px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-base font-medium text-slate-800">
                    পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)
                  </label>
                  <input
                    type="text"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড"
                    className="min-h-[48px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </>
            )}

            <div className="flex flex-wrap gap-3">
              <button
                type="submit"
                disabled={saving}
                className="min-h-[48px] flex-1 rounded-lg bg-slate-900 px-4 py-2.5 text-base font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
              </button>
              <button
                type="button"
                onClick={() => setEditingSlot(null)}
                className="min-h-[48px] rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-base font-medium text-slate-700"
              >
                বাতিল
              </button>
            </div>
          </form>
        )}

        {/* All Students Performance History */}
        <section className="space-y-3 border-t border-slate-200 pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-slate-900">
              সকল শিক্ষার্থীর পরীক্ষার ফলাফল ({toBengaliNumber(filteredSubmissions.length)})
            </h2>
            <select
              value={filterStudentUid}
              onChange={(e) => setFilterStudentUid(e.target.value)}
              className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            >
              <option value="all">সকল শিক্ষার্থী</option>
              {Object.values(accounts).map((acc) => (
                <option key={acc.uid} value={acc.uid}>
                  {acc.displayName} ({acc.username})
                </option>
              ))}
            </select>
          </div>

          {filteredSubmissions.length === 0 ? (
            <div className="rounded-xl border border-slate-200 p-6 text-center text-base text-slate-500">
              এখনো কোনো পরীক্ষার রেকর্ড নেই।
            </div>
          ) : (
            <div className="space-y-3">
              {filteredSubmissions.map((sub) => {
                const examTotal = exams[sub.examId]?.totalMarks ?? 0;
                const statusText =
                  sub.status === 'graded'
                    ? 'মূল্যায়িত'
                    : sub.status === 'submitted'
                      ? 'জমা দিয়েছে'
                      : 'চলমান';
                return (
                  <div
                    key={sub.id}
                    className="rounded-xl border border-slate-200 bg-white p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-base font-bold text-slate-900">
                          {sub.studentName}
                          {sub.studentUsername ? ` (${sub.studentUsername})` : ''}
                        </p>
                        <p className="text-sm font-medium text-slate-700">
                          {sub.examTitle}
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-0.5 text-xs font-semibold ${
                          sub.status === 'graded'
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : sub.status === 'submitted'
                              ? 'border-slate-300 bg-slate-100 text-slate-800'
                              : 'border-amber-300 bg-amber-50 text-amber-800'
                        }`}
                      >
                        {sub.status === 'graded' && <CheckCircle2 className="h-3.5 w-3.5" />}
                        {statusText}
                      </span>
                    </div>

                    <div className="mt-2 space-y-1 text-sm text-slate-600">
                      <p>
                        নম্বর: <strong>{toBengaliNumber(sub.totalScore)}</strong> /{' '}
                        {toBengaliNumber(examTotal)} (MCQ: {toBengaliNumber(sub.mcqScore)}/
                        {toBengaliNumber(sub.mcqTotal)}, লিখিত:{' '}
                        {toBengaliNumber(sub.manualTotal)})
                      </p>
                      <p>
                        তারিখ: {formatDateTime(sub.submittedAt || sub.startedAt)}
                      </p>
                    </div>

                    {exams[sub.examId] && (
                      <button
                        type="button"
                        onClick={() => onOpenExamSubmissions(sub.examId)}
                        className="mt-3 inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
                      >
                        <ClipboardList className="h-4 w-4" />
                        উত্তরপত্র দেখুন / নম্বর দিন
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
