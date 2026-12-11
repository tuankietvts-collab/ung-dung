import React, { useState, useMemo } from 'react';
import {
  Award,
  BellRing,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Search,
  Sparkles,
  Send,
  Copy,
  Check,
  Trash2,
  PlusCircle,
  Mail,
  Users,
  BookOpen,
  Star,
  X,
  History
} from 'lucide-react';
import {
  AppUser,
  ClassGroup,
  HomeworkAssignment,
  HomeworkSubmission,
  StudentBonusPointRecord,
  StudentReminder,
  StudentRosterItem
} from '../types/exam';
import { isInvalidStudentName } from '../services/studentRosterParser';

interface ClassHomeworkProgressViewProps {
  currentUser: AppUser | null;
  classes: ClassGroup[];
  roster: StudentRosterItem[];
  homeworks: HomeworkAssignment[];
  homeworkSubmissions: HomeworkSubmission[];
  bonusPoints: StudentBonusPointRecord[];
  reminders: StudentReminder[];
  initialClassName?: string | null;
  lockClassFilter?: boolean;
  onSaveBonusPoint: (record: StudentBonusPointRecord) => Promise<void>;
  onDeleteBonusPoint: (bonusId: string) => Promise<void>;
  onSaveReminder: (reminder: StudentReminder) => Promise<void>;
  onDeleteReminder: (reminderId: string) => Promise<void>;
  onOpenHomeworkManager?: () => void;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const normalizeClassName = (cls?: string) =>
  (cls || '').trim().toUpperCase().replace(/^LỚP\s+/i, '');

const normalizeText = (s?: string) => (s || '').trim().toLowerCase();

interface StudentRowData {
  key: string;
  studentId: string;
  studentName: string;
  className: string;
  stt: number;
  sbd: string;
  assignedHomeworks: HomeworkAssignment[];
  homeworkStatuses: Array<{
    homework: HomeworkAssignment;
    submission?: HomeworkSubmission;
    state: 'graded' | 'pending' | 'overdue' | 'missing';
    score?: number;
  }>;
  completedCount: number;
  totalAssigned: number;
  completionRate: number;
  avgHomeworkScore: number | null;
  bonusRecords: StudentBonusPointRecord[];
  totalBonusPoints: number;
  studentReminders: StudentReminder[];
  latestReminder?: StudentReminder;
  isFullyCompleted: boolean;
}

export const ClassHomeworkProgressView: React.FC<ClassHomeworkProgressViewProps> = ({
  currentUser,
  classes,
  roster,
  homeworks,
  homeworkSubmissions,
  bonusPoints,
  reminders,
  initialClassName,
  lockClassFilter = false,
  onSaveBonusPoint,
  onDeleteBonusPoint,
  onSaveReminder,
  onDeleteReminder,
  onOpenHomeworkManager,
  showToast,
}) => {
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>(
    initialClassName || (classes.length === 1 ? classes[0].name : 'all')
  );
  const [selectedHomeworkFilter, setSelectedHomeworkFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'incomplete' | 'completed' | 'has_bonus'>('all');
  const [searchTerm, setSearchTerm] = useState('');

  // Modal states
  const [bonusModalStudent, setBonusModalStudent] = useState<StudentRowData | null>(null);
  const [bonusPointsInput, setBonusPointsInput] = useState<string>('1');
  const [bonusReasonInput, setBonusReasonInput] = useState<string>('Hoàn thành tốt bài tập về nhà đúng hạn');
  const [bonusHomeworkId, setBonusHomeworkId] = useState<string>('');
  const [isSavingBonus, setIsSavingBonus] = useState(false);

  const [reminderModalStudent, setReminderModalStudent] = useState<StudentRowData | null>(null);
  const [reminderMessage, setReminderMessage] = useState<string>('');
  const [reminderHomeworkId, setReminderHomeworkId] = useState<string>('');
  const [isSendingReminder, setIsSendingReminder] = useState(false);

  const [historyStudent, setHistoryStudent] = useState<StudentRowData | null>(null);
  const [copiedZaloList, setCopiedZaloList] = useState(false);
  const [isBatchProcessing, setIsBatchProcessing] = useState(false);

  const activeClassFilter = lockClassFilter && initialClassName ? initialClassName : selectedClassFilter;
  const activeClassNorm = activeClassFilter === 'all' ? '' : normalizeClassName(activeClassFilter);

  // Active homeworks matching class filter
  const relevantHomeworks = useMemo(() => {
    const active = homeworks.filter((h) => h.status !== 'closed');
    if (!activeClassNorm) return active;
    return active.filter((hw) => {
      if (!hw.assignedClassNames || hw.assignedClassNames.length === 0) return true;
      return hw.assignedClassNames.some((c) => normalizeClassName(c) === activeClassNorm);
    });
  }, [homeworks, activeClassNorm]);

  const evaluatedHomeworks = useMemo(() => {
    if (selectedHomeworkFilter === 'all') return relevantHomeworks;
    return relevantHomeworks.filter((h) => h.id === selectedHomeworkFilter);
  }, [relevantHomeworks, selectedHomeworkFilter]);

  // Build unified student rows from roster + unrostered submissions
  const studentRows: StudentRowData[] = useMemo(() => {
    const filteredRoster = roster.filter((st) => {
      if (isInvalidStudentName(st.fullName)) return false;
      if (!activeClassNorm) return true;
      return normalizeClassName(st.className) === activeClassNorm;
    });

    const rowMap = new Map<string, {
      studentId: string;
      studentName: string;
      className: string;
      stt: number;
      sbd: string;
    }>();

    filteredRoster.forEach((st, idx) => {
      const cNorm = normalizeClassName(st.className);
      const idKey = normalizeText(st.sbd || st.id);
      const nameKey = normalizeText(st.fullName);
      const mapKey = `${cNorm}__${idKey || nameKey}`;
      rowMap.set(mapKey, {
        studentId: st.sbd || st.id || `${st.className}_${idx + 1}`,
        studentName: st.fullName,
        className: st.className,
        stt: st.stt || idx + 1,
        sbd: st.sbd || '',
      });
    });

    // Also include students who submitted homework even if not yet in roster
    homeworkSubmissions.forEach((sub) => {
      const cNorm = normalizeClassName(sub.studentClass);
      if (activeClassNorm && cNorm !== activeClassNorm) return;
      const subName = normalizeText(sub.studentName);
      const subId = normalizeText(sub.studentId);
      const alreadyExists = Array.from(rowMap.values()).some(
        (r) =>
          normalizeClassName(r.className) === cNorm &&
          ((subId && (normalizeText(r.studentId) === subId || normalizeText(r.sbd) === subId)) ||
            (subName && normalizeText(r.studentName) === subName))
      );
      if (!alreadyExists && sub.studentName) {
        rowMap.set(`${cNorm}__extra_${subId || subName}`, {
          studentId: sub.studentId || sub.studentName,
          studentName: sub.studentName,
          className: sub.studentClass || activeClassFilter || 'Chưa rõ',
          stt: rowMap.size + 1,
          sbd: sub.studentId || '',
        });
      }
    });

    const nowMs = Date.now();

    return Array.from(rowMap.entries())
      .map(([key, st]) => {
        const stClassNorm = normalizeClassName(st.className);
        const stNameNorm = normalizeText(st.studentName);
        const stIdNorm = normalizeText(st.studentId);
        const stSbdNorm = normalizeText(st.sbd);

        const matchesStudent = (recStudentId?: string, recStudentName?: string, recClass?: string) => {
          const rClassNorm = normalizeClassName(recClass);
          if (stClassNorm && rClassNorm && rClassNorm !== 'CHƯA RÕ LỚP' && stClassNorm !== rClassNorm) {
            return false;
          }
          const rId = normalizeText(recStudentId);
          const rName = normalizeText(recStudentName);
          if (rId && (rId === stIdNorm || (stSbdNorm && rId === stSbdNorm))) return true;
          if (rName && rName === stNameNorm) return true;
          return false;
        };

        const assignedHomeworks = evaluatedHomeworks.filter((hw) => {
          if (!hw.assignedClassNames || hw.assignedClassNames.length === 0) return true;
          return hw.assignedClassNames.some((c) => normalizeClassName(c) === stClassNorm);
        });

        const homeworkStatuses = assignedHomeworks.map((hw) => {
          const sub = homeworkSubmissions.find(
            (s) => s.homeworkId === hw.id && matchesStudent(s.studentId, s.studentName, s.studentClass)
          );
          if (sub && sub.status === 'graded') {
            const score =
              sub.teacherScoreOverride !== undefined
                ? sub.teacherScoreOverride
                : sub.aiGrading?.totalScore;
            return { homework: hw, submission: sub, state: 'graded' as const, score };
          }
          if (sub && (sub.status === 'pending' || sub.status === 'grading' || sub.status === 'error')) {
            return { homework: hw, submission: sub, state: 'pending' as const };
          }
          const isOverdue = Boolean(hw.dueDate && new Date(hw.dueDate).getTime() < nowMs);
          return {
            homework: hw,
            state: isOverdue ? ('overdue' as const) : ('missing' as const),
          };
        });

        const completedCount = homeworkStatuses.filter(
          (hs) => hs.state === 'graded' || hs.state === 'pending'
        ).length;
        const totalAssigned = assignedHomeworks.length;
        const completionRate = totalAssigned > 0 ? Math.round((completedCount / totalAssigned) * 100) : 100;

        const gradedScores = homeworkStatuses
          .map((hs) => hs.score)
          .filter((sc): sc is number => typeof sc === 'number' && !isNaN(sc));
        const avgHomeworkScore =
          gradedScores.length > 0
            ? Number((gradedScores.reduce((a, b) => a + b, 0) / gradedScores.length).toFixed(2))
            : null;

        const studentBonusRecords = bonusPoints.filter((b) =>
          matchesStudent(b.studentId, b.studentName, b.className)
        );
        const totalBonusPoints = Number(
          studentBonusRecords.reduce((sum, r) => sum + (Number(r.points) || 0), 0).toFixed(2)
        );

        const studentReminders = reminders.filter((r) =>
          matchesStudent(r.studentId, r.studentName, r.className)
        );

        return {
          key,
          studentId: st.studentId,
          studentName: st.studentName,
          className: st.className,
          stt: st.stt,
          sbd: st.sbd,
          assignedHomeworks,
          homeworkStatuses,
          completedCount,
          totalAssigned,
          completionRate,
          avgHomeworkScore,
          bonusRecords: studentBonusRecords,
          totalBonusPoints,
          studentReminders,
          latestReminder: studentReminders[0],
          isFullyCompleted: totalAssigned > 0 ? completedCount >= totalAssigned : true,
        };
      })
      .sort((a, b) => a.stt - b.stt);
  }, [roster, homeworkSubmissions, evaluatedHomeworks, bonusPoints, reminders, activeClassNorm, activeClassFilter]);

  const filteredRows = useMemo(() => {
    return studentRows.filter((row) => {
      if (statusFilter === 'incomplete' && (row.totalAssigned === 0 || row.isFullyCompleted)) return false;
      if (statusFilter === 'completed' && !row.isFullyCompleted) return false;
      if (statusFilter === 'has_bonus' && row.totalBonusPoints <= 0) return false;

      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        return (
          row.studentName.toLowerCase().includes(q) ||
          row.sbd.toLowerCase().includes(q) ||
          row.className.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [studentRows, statusFilter, searchTerm]);

  // KPI metrics
  const kpis = useMemo(() => {
    const totalStudents = studentRows.length;
    const completedStudents = studentRows.filter((r) => r.totalAssigned > 0 && r.isFullyCompleted).length;
    const incompleteStudents = studentRows.filter((r) => r.totalAssigned > 0 && !r.isFullyCompleted).length;
    const totalPairs = studentRows.reduce((s, r) => s + r.totalAssigned, 0);
    const donePairs = studentRows.reduce((s, r) => s + r.completedCount, 0);
    const overallPct = totalPairs > 0 ? Math.round((donePairs / totalPairs) * 100) : 0;
    const totalBonusAwarded = Number(
      studentRows.reduce((s, r) => s + Math.max(0, r.totalBonusPoints), 0).toFixed(2)
    );
    const totalRemindersCount = studentRows.reduce((s, r) => s + r.studentReminders.length, 0);
    return {
      totalStudents,
      completedStudents,
      incompleteStudents,
      overallPct,
      totalBonusAwarded,
      totalRemindersCount,
    };
  }, [studentRows]);

  const awardQuickBonus = async (row: StudentRowData, pts: number, reason: string, hwId?: string) => {
    const hwObj = hwId ? relevantHomeworks.find((h) => h.id === hwId) : undefined;
    const rec: StudentBonusPointRecord = {
      id: `bonus_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      studentId: row.studentId,
      studentName: row.studentName,
      className: row.className,
      points: pts,
      reason: reason.trim() || 'Thưởng hoàn thành tốt bài tập về nhà',
      homeworkId: hwObj?.id,
      homeworkTitle: hwObj?.title,
      awardedBy: currentUser?.fullName || 'Giáo viên',
      createdAt: new Date().toISOString(),
    };
    await onSaveBonusPoint(rec);
    showToast(`Đã cộng ${pts > 0 ? `+${pts}` : pts} điểm thưởng cho ${row.studentName}!`);
  };

  const handleConfirmBonusModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bonusModalStudent) return;
    const pts = Number(bonusPointsInput);
    if (isNaN(pts) || pts === 0) {
      showToast('Vui lòng nhập số điểm thưởng hợp lệ khác 0.', 'error');
      return;
    }
    setIsSavingBonus(true);
    try {
      await awardQuickBonus(bonusModalStudent, pts, bonusReasonInput, bonusHomeworkId || undefined);
      setBonusModalStudent(null);
    } catch (err: any) {
      showToast(err?.message || 'Lỗi khi lưu điểm thưởng', 'error');
    } finally {
      setIsSavingBonus(false);
    }
  };

  const openReminderModal = (row: StudentRowData) => {
    const missingHws = row.homeworkStatuses
      .filter((hs) => hs.state === 'missing' || hs.state === 'overdue')
      .map((hs) => hs.homework.title);
    const defaultMsg =
      missingHws.length > 0
        ? `Nhắc nhở em ${row.studentName} (${row.className}): Em chưa hoàn thành ${missingHws.length} nhiệm vụ BTVN (${missingHws.join(', ')}). Vui lòng hoàn thành và chụp ảnh nộp bài lên hệ thống sớm nhất nhé!`
        : `Nhắc nhở em ${row.studentName} (${row.className}): Em chú ý kiểm tra và hoàn thành đầy đủ bài tập về nhà giáo viên đã giao.`;
    setReminderMessage(defaultMsg);
    setReminderHomeworkId(
      row.homeworkStatuses.find((hs) => hs.state === 'missing' || hs.state === 'overdue')?.homework.id || ''
    );
    setReminderModalStudent(row);
  };

  const handleSendReminderModal = async (channel: 'in_app' | 'email' | 'zalo_copy') => {
    if (!reminderModalStudent || !reminderMessage.trim()) return;
    setIsSendingReminder(true);
    try {
      const hwObj = reminderHomeworkId
        ? relevantHomeworks.find((h) => h.id === reminderHomeworkId)
        : undefined;
      const reminder: StudentReminder = {
        id: `rem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        studentId: reminderModalStudent.studentId,
        studentName: reminderModalStudent.studentName,
        className: reminderModalStudent.className,
        homeworkId: hwObj?.id,
        homeworkTitle: hwObj?.title,
        message: reminderMessage.trim(),
        channel,
        status: 'unread',
        sentBy: currentUser?.fullName || 'Giáo viên',
        createdAt: new Date().toISOString(),
      };
      await onSaveReminder(reminder);

      if (channel === 'zalo_copy') {
        navigator.clipboard?.writeText(reminderMessage.trim());
        showToast(`Đã lưu nhắc nhở và sao chép tin nhắn cho ${reminderModalStudent.studentName}!`);
      } else if (channel === 'email') {
        const subject = encodeURIComponent(`[Nhắc nhở BTVN] ${reminderModalStudent.studentName} - Lớp ${reminderModalStudent.className}`);
        const body = encodeURIComponent(reminderMessage.trim());
        window.location.href = `mailto:?subject=${subject}&body=${body}`;
        showToast(`Đã ghi nhận nhắc nhở và mở ứng dụng Email!`);
      } else {
        showToast(`Đã gửi thông báo nhắc nhở trong ứng dụng tới ${reminderModalStudent.studentName}!`);
      }
      setReminderModalStudent(null);
    } catch (err: any) {
      showToast(err?.message || 'Lỗi khi gửi nhắc nhở', 'error');
    } finally {
      setIsSendingReminder(false);
    }
  };

  const handleBatchRemindIncomplete = async () => {
    const targets = studentRows.filter((r) => r.totalAssigned > 0 && !r.isFullyCompleted);
    if (targets.length === 0) {
      showToast('Tất cả học sinh đều đã hoàn thành bài tập được giao!', 'info');
      return;
    }
    setIsBatchProcessing(true);
    try {
      for (const row of targets) {
        const missing = row.homeworkStatuses
          .filter((hs) => hs.state === 'missing' || hs.state === 'overdue')
          .map((hs) => hs.homework.title);
        const rem: StudentReminder = {
          id: `rem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          studentId: row.studentId,
          studentName: row.studentName,
          className: row.className,
          homeworkId: row.homeworkStatuses.find((hs) => hs.state === 'missing' || hs.state === 'overdue')?.homework.id,
          homeworkTitle: missing[0],
          message: `Nhắc nhở em ${row.studentName}: Em còn ${missing.length} bài tập về nhà chưa nộp (${missing.join(', ')}). Hãy hoàn thành và nộp lên ứng dụng ngay nhé!`,
          channel: 'in_app',
          status: 'unread',
          sentBy: currentUser?.fullName || 'Giáo viên',
          createdAt: new Date().toISOString(),
        };
        await onSaveReminder(rem);
      }
      showToast(`Đã gửi nhắc nhở đồng loạt tới ${targets.length} học sinh chưa hoàn thành bài tập!`);
    } catch (err: any) {
      showToast(err?.message || 'Lỗi khi gửi nhắc nhở hàng loạt', 'error');
    } finally {
      setIsBatchProcessing(false);
    }
  };

  const handleBatchBonusCompleted = async () => {
    const targets = studentRows.filter((r) => r.totalAssigned > 0 && r.isFullyCompleted);
    if (targets.length === 0) {
      showToast('Chưa có học sinh nào hoàn thành đủ bài tập về nhà.', 'info');
      return;
    }
    setIsBatchProcessing(true);
    try {
      for (const row of targets) {
        const rec: StudentBonusPointRecord = {
          id: `bonus_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          studentId: row.studentId,
          studentName: row.studentName,
          className: row.className,
          points: 1,
          reason: 'Hoàn thành 100% bài tập về nhà được giao',
          awardedBy: currentUser?.fullName || 'Giáo viên',
          createdAt: new Date().toISOString(),
        };
        await onSaveBonusPoint(rec);
      }
      showToast(`Đã cộng +1 điểm thưởng cho ${targets.length} học sinh hoàn thành đủ bài tập!`);
    } catch (err: any) {
      showToast(err?.message || 'Lỗi khi cộng điểm thưởng hàng loạt', 'error');
    } finally {
      setIsBatchProcessing(false);
    }
  };

  const handleCopyZaloReminderSummary = () => {
    const incomplete = studentRows.filter((r) => r.totalAssigned > 0 && !r.isFullyCompleted);
    if (incomplete.length === 0) {
      showToast('Cả lớp đã hoàn thành 100% bài tập về nhà!', 'info');
      return;
    }
    const header = `📢 NHẮC NHỞ BÀI TẬP VỀ NHÀ${activeClassFilter !== 'all' ? ` - LỚP ${activeClassFilter}` : ''}\nHiện có ${incomplete.length} học sinh chưa hoàn thành đủ nhiệm vụ BTVN:\n`;
    const lines = incomplete.map((r, i) => {
      const missing = r.homeworkStatuses
        .filter((hs) => hs.state === 'missing' || hs.state === 'overdue')
        .map((hs) => hs.homework.title);
      return `${i + 1}. ${r.studentName} (${r.className}) — còn thiếu: ${missing.join(', ')}`;
    });
    const footer = `\nCác em khẩn trương làm bài và chụp ảnh nộp lên EduMath AI nhé!`;
    navigator.clipboard?.writeText(header + lines.join('\n') + footer);
    setCopiedZaloList(true);
    setTimeout(() => setCopiedZaloList(false), 3000);
    showToast(`Đã sao chép danh sách nhắc nhở ${incomplete.length} học sinh để dán gửi Zalo/Nhóm lớp!`);
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-300">
      {/* Header Banner */}
      <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-indigo-50 text-indigo-700 border border-indigo-200">
              Theo Dõi Tiến Độ BTVN • Điểm Thưởng • Nhắc Nhở
            </span>
            {activeClassFilter !== 'all' && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-emerald-50 text-emerald-700 border border-emerald-200">
                Lớp {activeClassFilter}
              </span>
            )}
          </div>
          <h2 className="text-lg sm:text-xl font-black text-slate-900">
            Theo Dõi Tiến Độ Làm Bài Tập Về Nhà, Điểm Thưởng & Nhắc Nhở Học Sinh
          </h2>
          <p className="text-xs text-slate-500">
            Kiểm soát tỷ lệ hoàn thành bài tập từng em, cộng điểm thưởng khích lệ và gửi thông báo nhắc nhở học sinh chưa làm bài.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {onOpenHomeworkManager && (
            <button
              type="button"
              onClick={onOpenHomeworkManager}
              className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-black flex items-center gap-1.5 cursor-pointer"
            >
              <BookOpen className="w-4 h-4 text-indigo-600" />
              <span>Quản Lý & Chấm BTVN ({relevantHomeworks.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="text-[11px] font-bold uppercase text-slate-500 flex items-center justify-between">
            <span>Tỷ lệ hoàn thành BTVN</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-emerald-700 mt-1">{kpis.overallPct}%</div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {kpis.completedStudents}/{kpis.totalStudents} HS đã làm đủ bài
          </div>
        </div>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'incomplete' ? 'all' : 'incomplete')}
          className={`text-left p-4 rounded-2xl border transition-all cursor-pointer shadow-2xs ${
            statusFilter === 'incomplete'
              ? 'bg-rose-50 border-rose-400 ring-2 ring-rose-500/20'
              : 'bg-white border-slate-200 hover:border-rose-300'
          }`}
        >
          <div className="text-[11px] font-bold uppercase text-slate-500 flex items-center justify-between">
            <span>Chưa hoàn thành BTVN</span>
            <AlertTriangle className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-black text-rose-600 mt-1">{kpis.incompleteStudents} HS</div>
          <div className="text-[11px] text-rose-700 font-semibold mt-0.5">
            {statusFilter === 'incomplete' ? 'Đang lọc danh sách chưa xong' : 'Bấm để lọc HS cần nhắc nhở'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'has_bonus' ? 'all' : 'has_bonus')}
          className={`text-left p-4 rounded-2xl border transition-all cursor-pointer shadow-2xs ${
            statusFilter === 'has_bonus'
              ? 'bg-amber-50 border-amber-400 ring-2 ring-amber-500/20'
              : 'bg-white border-slate-200 hover:border-amber-300'
          }`}
        >
          <div className="text-[11px] font-bold uppercase text-slate-500 flex items-center justify-between">
            <span>Tổng điểm thưởng đã trao</span>
            <Award className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-2xl font-black text-amber-600 mt-1">+{kpis.totalBonusAwarded}đ</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Khích lệ tinh thần tự học</div>
        </button>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="text-[11px] font-bold uppercase text-slate-500 flex items-center justify-between">
            <span>Nhắc nhở đã gửi</span>
            <BellRing className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-black text-indigo-700 mt-1">{kpis.totalRemindersCount}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Thông báo tới học sinh chưa xong</div>
        </div>
      </div>

      {/* Filters & Batch Actions */}
      <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {!lockClassFilter && (
              <select
                value={selectedClassFilter}
                onChange={(e) => setSelectedClassFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold text-slate-800 outline-none"
              >
                <option value="all">Tất cả lớp ({classes.length})</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.name}>
                    Lớp {c.name}
                  </option>
                ))}
              </select>
            )}

            <select
              value={selectedHomeworkFilter}
              onChange={(e) => setSelectedHomeworkFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold text-slate-800 outline-none max-w-xs"
            >
              <option value="all">Tất cả bài tập về nhà ({relevantHomeworks.length})</option>
              {relevantHomeworks.map((hw) => (
                <option key={hw.id} value={hw.id}>
                  {hw.title}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold text-slate-800 outline-none"
            >
              <option value="all">Tất cả học sinh ({studentRows.length})</option>
              <option value="incomplete">Chưa hoàn thành ({kpis.incompleteStudents})</option>
              <option value="completed">Đã hoàn thành đủ ({kpis.completedStudents})</option>
              <option value="has_bonus">Đã nhận điểm thưởng</option>
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Tìm tên hoặc SBD..."
                className="pl-8 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-medium outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
          </div>

          {/* Batch Tools */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isBatchProcessing || kpis.completedStudents === 0}
              onClick={handleBatchBonusCompleted}
              className="px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              title="Cộng +1 điểm thưởng cho tất cả học sinh đã hoàn thành 100% bài tập"
            >
              <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400" />
              <span>Thưởng +1đ HS Hoàn Thành</span>
            </button>

            <button
              type="button"
              disabled={isBatchProcessing || kpis.incompleteStudents === 0}
              onClick={handleBatchRemindIncomplete}
              className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-40"
            >
              <BellRing className="w-3.5 h-3.5" />
              <span>Nhắc Nhở Tất Cả HS Chưa Làm ({kpis.incompleteStudents})</span>
            </button>

            <button
              type="button"
              disabled={kpis.incompleteStudents === 0}
              onClick={handleCopyZaloReminderSummary}
              className="px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              {copiedZaloList ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedZaloList ? 'Đã Chép DS Nhắc!' : 'Chép DS Nhắc Gửi Zalo'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Warning if no homeworks yet */}
      {relevantHomeworks.length === 0 && (
        <div className="p-5 rounded-3xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <BookOpen className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-900">
              <div className="font-black text-sm">Chưa có Bài Tập Về Nhà nào được giao cho lớp này</div>
              <p className="mt-0.5 text-amber-800">
                Thầy/Cô vẫn có thể cộng điểm thưởng hoặc gửi nhắc nhở cho học sinh ngay bên dưới, hoặc tạo bài tập về nhà để hệ thống tự động thống kê tiến độ nộp bài.
              </p>
            </div>
          </div>
          {onOpenHomeworkManager && (
            <button
              type="button"
              onClick={onOpenHomeworkManager}
              className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black text-xs shrink-0 cursor-pointer"
            >
              + Giao Bài Tập Về Nhà Ngay
            </button>
          )}
        </div>
      )}

      {/* Student Roster Progress Table */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
        {filteredRows.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Users className="w-10 h-10 text-slate-300 mx-auto" />
            <div className="text-sm font-black text-slate-700">Chưa có học sinh nào khớp bộ lọc</div>
            <p className="text-xs text-slate-500">
              Hãy kiểm tra danh sách học sinh trong lớp hoặc điều chỉnh bộ lọc phía trên.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 font-black uppercase text-[11px] border-b border-slate-200">
                <tr>
                  <th className="p-4 w-12 text-center">STT</th>
                  <th className="p-4">Học Sinh / Lớp</th>
                  <th className="p-4 min-w-[240px]">Tiến Độ Làm Bài Tập Về Nhà</th>
                  <th className="p-4 text-center">Điểm TB BTVN</th>
                  <th className="p-4 min-w-[190px]">Điểm Thưởng</th>
                  <th className="p-4 min-w-[200px]">Nhắc Nhở Nhiệm Vụ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.map((row, index) => (
                  <tr key={row.key} className="hover:bg-slate-50/80 transition-colors">
                    <td className="p-4 text-center font-mono font-bold text-slate-500">{row.stt || index + 1}</td>

                    <td className="p-4">
                      <div className="font-black text-slate-900 text-sm">{row.studentName}</div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                        <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-bold">
                          {row.className}
                        </span>
                        {row.sbd && <span className="font-mono">SBD: {row.sbd}</span>}
                      </div>
                    </td>

                    <td className="p-4 space-y-2">
                      {row.totalAssigned === 0 ? (
                        <span className="text-[11px] text-slate-400 italic">Chưa có BTVN được giao</span>
                      ) : (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-black text-slate-800">
                              {row.completedCount}/{row.totalAssigned} bài ({row.completionRate}%)
                            </span>
                            {row.isFullyCompleted ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200">
                                Hoàn thành
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800 border border-rose-200">
                                Thiếu {row.totalAssigned - row.completedCount} bài
                              </span>
                            )}
                          </div>
                          <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden border border-slate-200">
                            <div
                              className={`h-full rounded-full transition-all ${
                                row.isFullyCompleted
                                  ? 'bg-emerald-500'
                                  : row.completionRate > 0
                                  ? 'bg-amber-500'
                                  : 'bg-rose-400'
                              }`}
                              style={{ width: `${Math.max(5, row.completionRate)}%` }}
                            />
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {row.homeworkStatuses.map((hs) => (
                              <span
                                key={hs.homework.id}
                                title={`${hs.homework.title}`}
                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                                  hs.state === 'graded'
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : hs.state === 'pending'
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : hs.state === 'overdue'
                                    ? 'bg-rose-50 text-rose-800 border-rose-300'
                                    : 'bg-slate-100 text-slate-600 border-slate-200'
                                }`}
                              >
                                {hs.homework.title.slice(0, 18)}
                                {hs.homework.title.length > 18 ? '…' : ''}:{' '}
                                {hs.state === 'graded'
                                  ? `${hs.score ?? 0}đ`
                                  : hs.state === 'pending'
                                  ? 'Chờ chấm'
                                  : hs.state === 'overdue'
                                  ? 'Quá hạn'
                                  : 'Chưa nộp'}
                              </span>
                            ))}
                          </div>
                        </>
                      )}
                    </td>

                    <td className="p-4 text-center">
                      {row.avgHomeworkScore !== null ? (
                        <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 font-black">
                          {row.avgHomeworkScore}đ
                        </span>
                      ) : (
                        <span className="text-slate-400">--</span>
                      )}
                    </td>

                    {/* Điểm Thưởng Column */}
                    <td className="p-4 space-y-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-black ${
                            row.totalBonusPoints > 0
                              ? 'bg-amber-100 text-amber-900 border border-amber-300'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          <Star className={`w-3.5 h-3.5 ${row.totalBonusPoints > 0 ? 'text-amber-500 fill-amber-400' : 'text-slate-400'}`} />
                          <span>{row.totalBonusPoints > 0 ? `+${row.totalBonusPoints}đ` : '0đ'}</span>
                        </span>

                        {row.bonusRecords.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setHistoryStudent(row)}
                            className="text-[11px] font-bold text-indigo-600 hover:underline flex items-center gap-0.5 cursor-pointer"
                          >
                            <History className="w-3 h-3" />
                            <span>({row.bonusRecords.length})</span>
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1 flex-wrap">
                        <button
                          type="button"
                          onClick={() => awardQuickBonus(row, 0.5, 'Hoàn thành tốt bài tập về nhà')}
                          className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-black text-[11px] cursor-pointer"
                        >
                          +0.5đ
                        </button>
                        <button
                          type="button"
                          onClick={() => awardQuickBonus(row, 1, 'Chủ động & hoàn thành xuất sắc bài tập')}
                          className="px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 font-black text-[11px] cursor-pointer"
                        >
                          +1đ
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setBonusModalStudent(row);
                            setBonusPointsInput('1');
                            setBonusReasonInput('Hoàn thành tốt bài tập về nhà đúng hạn');
                            setBonusHomeworkId('');
                          }}
                          className="px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                        >
                          <PlusCircle className="w-3 h-3" />
                          <span>Tùy chỉnh</span>
                        </button>
                      </div>
                    </td>

                    {/* Nhắc Nhở Column */}
                    <td className="p-4 space-y-2">
                      {row.latestReminder ? (
                        <div className="text-[11px] flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`px-2 py-0.5 rounded-full font-black border ${
                              row.latestReminder.status === 'acknowledged' || row.latestReminder.status === 'completed'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {row.latestReminder.status === 'acknowledged'
                              ? 'HS đã xem nhắc nhở'
                              : row.latestReminder.status === 'completed'
                              ? 'Đã hoàn thành'
                              : `Đã nhắc (${row.studentReminders.length} lần)`}
                          </span>
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-400">
                          {row.isFullyCompleted ? 'Không cần nhắc' : 'Chưa gửi nhắc nhở'}
                        </div>
                      )}

                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => openReminderModal(row)}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-black flex items-center gap-1 cursor-pointer ${
                            !row.isFullyCompleted && row.totalAssigned > 0
                              ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-2xs'
                              : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200'
                          }`}
                        >
                          <BellRing className="w-3 h-3" />
                          <span>Nhắc nhở HS</span>
                        </button>

                        {row.studentReminders.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setHistoryStudent(row)}
                            className="px-2 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 text-[11px] font-bold cursor-pointer"
                          >
                            Lịch sử
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal: Cộng Điểm Thưởng Tùy Chỉnh */}
      {bonusModalStudent && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                  <Award className="w-5 h-5 text-amber-500" />
                  <span>Cộng Điểm Thưởng Học Sinh</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {bonusModalStudent.studentName} — Lớp {bonusModalStudent.className}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBonusModalStudent(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmBonusModal} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Số điểm thưởng cộng thêm</label>
                <div className="flex items-center gap-2">
                  {['0.25', '0.5', '1', '2'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setBonusPointsInput(preset)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-black border cursor-pointer ${
                        bonusPointsInput === preset
                          ? 'bg-amber-500 text-white border-amber-500'
                          : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      +{preset}đ
                    </button>
                  ))}
                  <input
                    type="number"
                    step="0.25"
                    value={bonusPointsInput}
                    onChange={(e) => setBonusPointsInput(e.target.value)}
                    className="w-24 px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-black"
                  />
                </div>
              </div>

              {relevantHomeworks.length > 0 && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Gắn với bài tập (tùy chọn)</label>
                  <select
                    value={bonusHomeworkId}
                    onChange={(e) => setBonusHomeworkId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    <option value="">-- Thưởng chung quá trình học --</option>
                    {relevantHomeworks.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Lý do thưởng điểm *</label>
                <textarea
                  rows={2}
                  required
                  value={bonusReasonInput}
                  onChange={(e) => setBonusReasonInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  placeholder="Ví dụ: Nộp bài tập sớm và trình bày lời giải cẩn thận..."
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setBonusModalStudent(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSavingBonus}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{isSavingBonus ? 'Đang lưu...' : 'Xác Nhận Cộng Điểm'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Gửi Nhắc Nhở Học Sinh */}
      {reminderModalStudent && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                  <BellRing className="w-5 h-5 text-rose-600" />
                  <span>Gửi Nhắc Nhở Nhiệm Vụ Bài Tập</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Học sinh: <b>{reminderModalStudent.studentName}</b> — Lớp {reminderModalStudent.className}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReminderModalStudent(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {relevantHomeworks.length > 0 && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Bài tập liên quan</label>
                <select
                  value={reminderHomeworkId}
                  onChange={(e) => setReminderHomeworkId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                >
                  <option value="">-- Nhắc nhở chung --</option>
                  {relevantHomeworks.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Nội dung nhắc nhở *</label>
              <textarea
                rows={4}
                value={reminderMessage}
                onChange={(e) => setReminderMessage(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs leading-relaxed"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isSendingReminder}
                onClick={() => handleSendReminderModal('zalo_copy')}
                className="px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Lưu & Chép Gửi Zalo</span>
              </button>

              <button
                type="button"
                disabled={isSendingReminder}
                onClick={() => handleSendReminderModal('email')}
                className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Lưu & Gửi Email</span>
              </button>

              <button
                type="button"
                disabled={isSendingReminder}
                onClick={() => handleSendReminderModal('in_app')}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Gửi Thông Báo Trong App</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Lịch sử Điểm thưởng & Nhắc nhở của học sinh */}
      {historyStudent && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-xl w-full max-h-[85vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-base font-black text-slate-900">
                  Lịch Sử Điểm Thưởng & Nhắc Nhở — {historyStudent.studentName}
                </h3>
                <p className="text-xs text-slate-500">
                  Lớp {historyStudent.className} • Tổng điểm thưởng: <b className="text-amber-600">+{historyStudent.totalBonusPoints}đ</b>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryStudent(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              {/* Bonus list */}
              <div className="space-y-2">
                <div className="text-xs font-black uppercase text-amber-700 flex items-center gap-1.5">
                  <Award className="w-4 h-4" />
                  <span>Các lượt điểm thưởng ({historyStudent.bonusRecords.length})</span>
                </div>
                {historyStudent.bonusRecords.length === 0 ? (
                  <p className="text-xs text-slate-400 italic">Chưa có điểm thưởng nào.</p>
                ) : (
                  <div className="space-y-2">
                    {historyStudent.bonusRecords.map((rec) => (
                      <div key={rec.id} className="p-3 rounded-2xl bg-amber-50/70 border border-amber-200 flex items-center justify-between gap-3 text-xs">
                        <div>
                          <div className="font-black text-amber-900">
                            {rec.points > 0 ? `+${rec.points}` : rec.points} điểm — {rec.reason}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {new Date(rec.createdAt).toLocaleString('vi-VN')} • {rec.awardedBy}
                            {rec.homeworkTitle ? ` • Bài: ${rec.homeworkTitle}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteBonusPoint(rec.id);
                            showToast('Đã xóa bản ghi điểm thưởng.');
                          }}
                          className="p-1.5 text-rose-500 hover:bg-rose-100 rounded-lg cursor-pointer"
                          title="Xóa điểm thưởng này"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Reminders list */}
              <div className="space-y-2">
                <div className="text-xs font-black uppercase text-rose-700 flex items-center gap-1.5">
                  <BellRing className="w-4 h-4" />
                  <span>Lịch sử nhắc nhở ({historyStudent.studentReminders.length})</span>
                </div>
                {historyStudent.studentReminders.length === 0 ? (
                  <p className="text-xs text-slate-400 italic">Chưa có nhắc nhở nào.</p>
                ) : (
                  <div className="space-y-2">
                    {historyStudent.studentReminders.map((rem) => (
                      <div key={rem.id} className="p-3 rounded-2xl bg-rose-50/60 border border-rose-200 flex items-start justify-between gap-3 text-xs">
                        <div>
                          <div className="font-bold text-slate-900">{rem.message}</div>
                          <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-2">
                            <span>{new Date(rem.createdAt).toLocaleString('vi-VN')}</span>
                            <span>•</span>
                            <span className="font-bold text-indigo-700">
                              {rem.status === 'acknowledged' ? 'Học sinh đã xem' : rem.status === 'completed' ? 'Đã hoàn thành' : 'Chưa xem'}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteReminder(rem.id);
                            showToast('Đã xóa nhắc nhở.');
                          }}
                          className="p-1.5 text-rose-500 hover:bg-rose-100 rounded-lg cursor-pointer shrink-0"
                          title="Xóa nhắc nhở"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
