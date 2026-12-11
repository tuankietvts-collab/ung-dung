import React, { useState, useMemo } from 'react';
import {
  BookOpen,
  Camera,
  Upload,
  Mail,
  Sparkles,
  CheckCircle2,
  Clock,
  Loader2,
  Trash2,
  Send,
  FileText,
  Download,
  ExternalLink,
  AlertCircle,
  ChevronRight,
  ArrowLeft,
  Trophy,
  Award,
  Bell,
  Star
} from 'lucide-react';
import {
  AppUser,
  Exam,
  HomeworkAssignment,
  HomeworkAttachment,
  HomeworkSubmission,
  StudentBonusPointRecord,
  StudentReminder
} from '../types/exam';
import { compressHomeworkFile, gradeHomeworkApi } from '../services/api';
import { MathRenderer } from './MathRenderer';
import { HomeworkFeedbackCard } from './HomeworkFeedbackCard';
import { summarizeLinkedExamForGrading } from './HomeworkManagerView';

interface StudentHomeworkViewProps {
  currentUser: AppUser | null;
  studentName: string;
  studentClass: string;
  studentId: string;
  savedExams: Exam[];
  homeworks: HomeworkAssignment[];
  homeworkSubmissions: HomeworkSubmission[];
  onSaveSubmission: (sub: HomeworkSubmission) => Promise<void>;
  bonusPoints?: StudentBonusPointRecord[];
  reminders?: StudentReminder[];
  onAcknowledgeReminder?: (reminder: StudentReminder) => Promise<void>;
}

export const StudentHomeworkView: React.FC<StudentHomeworkViewProps> = ({
  currentUser,
  studentName,
  studentClass,
  studentId,
  savedExams,
  homeworks,
  homeworkSubmissions,
  onSaveSubmission,
  bonusPoints = [],
  reminders = [],
  onAcknowledgeReminder,
}) => {
  const [showBonusHistory, setShowBonusHistory] = useState(false);
  const [selectedHomeworkId, setSelectedHomeworkId] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<HomeworkAttachment[]>([]);
  const [studentNote, setStudentNote] = useState('');
  const [studentEmail, setStudentEmail] = useState(currentUser?.email || '');
  const [isCompressing, setIsCompressing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [justDispatchedEmailSub, setJustDispatchedEmailSub] = useState<HomeworkSubmission | null>(null);

  const normStudentClass = (studentClass || currentUser?.className || '')
    .trim()
    .toUpperCase()
    .replace(/^LỚP\s+/i, '');

  const isTeacherOrAdmin = currentUser?.role === 'teacher' || currentUser?.role === 'admin';

  const relevantHomeworks = useMemo(() => {
    return homeworks.filter((hw) => {
      if (hw.status === 'closed') return false;
      if (isTeacherOrAdmin || !normStudentClass) return true;
      if (!hw.assignedClassNames || hw.assignedClassNames.length === 0) return true;
      return hw.assignedClassNames.some(
        (c) => c.trim().toUpperCase().replace(/^LỚP\s+/i, '') === normStudentClass
      );
    });
  }, [homeworks, normStudentClass, isTeacherOrAdmin]);

  const selectedHomework = useMemo(
    () => relevantHomeworks.find((h) => h.id === selectedHomeworkId) || null,
    [relevantHomeworks, selectedHomeworkId]
  );

  const getMySubmissionForHomework = (hwId: string): HomeworkSubmission | undefined => {
    const cleanName = (studentName || currentUser?.fullName || '').trim().toLowerCase();
    const cleanId = (studentId || currentUser?.sbd || currentUser?.username || '').trim().toLowerCase();
    return homeworkSubmissions.find((s) => {
      if (s.homeworkId !== hwId) return false;
      if (cleanId && s.studentId?.trim().toLowerCase() === cleanId) return true;
      if (cleanName && s.studentName?.trim().toLowerCase() === cleanName) return true;
      return false;
    });
  };

  const myExistingSub = selectedHomework ? getMySubmissionForHomework(selectedHomework.id) : undefined;

  const cleanMyName = (studentName || currentUser?.fullName || '').trim().toLowerCase();
  const cleanMyId = (studentId || currentUser?.sbd || currentUser?.username || '').trim().toLowerCase();

  const matchesMe = (sId?: string, sName?: string, sClass?: string) => {
    const idOk = cleanMyId && sId && sId.trim().toLowerCase() === cleanMyId;
    const nameOk = cleanMyName && sName && sName.trim().toLowerCase() === cleanMyName;
    if (!idOk && !nameOk) return false;
    if (normStudentClass && sClass) {
      const clsNorm = sClass.trim().toUpperCase().replace(/^LỚP\s+/i, '');
      if (clsNorm && clsNorm !== normStudentClass) return false;
    }
    return true;
  };

  const myBonusRecords = useMemo(
    () =>
      bonusPoints
        .filter((b) => matchesMe(b.studentId, b.studentName, b.className))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [bonusPoints, cleanMyId, cleanMyName, normStudentClass]
  );

  const totalBonusPoints = useMemo(
    () => Math.round(myBonusRecords.reduce((sum, b) => sum + (Number(b.points) || 0), 0) * 100) / 100,
    [myBonusRecords]
  );

  const myReminders = useMemo(
    () =>
      reminders
        .filter((r) => matchesMe(r.studentId, r.studentName, r.className))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [reminders, cleanMyId, cleanMyName, normStudentClass]
  );

  const unreadReminders = useMemo(() => myReminders.filter((r) => r.status === 'unread'), [myReminders]);

  const handleOpenHomework = (hw: HomeworkAssignment) => {
    setSelectedHomeworkId(hw.id);
    setAttachments([]);
    setStudentNote('');
    setErrorMessage(null);
    setStatusMessage(null);
    setJustDispatchedEmailSub(null);
  };

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIsCompressing(true);
    setErrorMessage(null);
    try {
      const next: HomeworkAttachment[] = [];
      for (const file of Array.from(files)) {
        if (attachments.length + next.length >= 5) {
          setErrorMessage('Tối đa 5 trang ảnh/file cho mỗi lần nộp để đảm bảo tốc độ xử lý nhanh nhất.');
          break;
        }
        const compressed = await compressHomeworkFile(file);
        next.push(compressed);
      }
      setAttachments((prev) => [...prev, ...next]);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Không thể xử lý tệp đã chọn.');
    } finally {
      setIsCompressing(false);
    }
  };

  const totalPayloadBytes = useMemo(
    () => attachments.reduce((sum, a) => sum + (a.dataUrl?.length || 0), 0),
    [attachments]
  );

  const openMailClientForSubmission = (hw: HomeworkAssignment, sub: HomeworkSubmission) => {
    const recipient = hw.teacherEmail || '';
    const subject = `[Nộp Bài Tập Về Nhà] ${hw.title} - ${sub.studentName} (${sub.studentClass})`;
    const bodyLines = [
      `Kính gửi ${hw.teacherName || 'Thầy/Cô'},`,
      ``,
      `Em là: ${sub.studentName} - Lớp: ${sub.studentClass}`,
      `Mã học sinh / SBD: ${sub.studentId}`,
      `Em xin nộp bài tập: "${hw.title}"`,
      `Số trang ảnh bài làm đính kèm: ${sub.attachments.length} tệp`,
      sub.studentNote ? `Ghi chú của em: ${sub.studentNote}` : '',
      sub.aiGrading
        ? `Kết quả AI chấm sơ bộ: ${sub.aiGrading.totalScore}/${sub.aiGrading.maxPoints} điểm`
        : '',
      ``,
      `(Lưu ý: Em đã đính kèm các file ảnh bài làm vào email này.)`,
    ].filter(Boolean);

    const url = `mailto:${encodeURIComponent(recipient)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyLines.join('\n'))}`;
    window.location.href = url;
  };

  const downloadAttachmentsForEmail = (atts: HomeworkAttachment[]) => {
    atts.forEach((att, idx) => {
      const a = document.createElement('a');
      a.href = att.dataUrl;
      a.download = att.fileName || `bai-lam-trang-${idx + 1}.jpg`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    });
  };

  const handleSubmitHomework = async () => {
    if (!selectedHomework) return;
    if (attachments.length === 0 && !studentNote.trim()) {
      setErrorMessage('Vui lòng chụp hoặc chọn ít nhất 1 ảnh/file bài làm trước khi nộp.');
      return;
    }
    if (totalPayloadBytes > 880000) {
      setErrorMessage('Tổng dung lượng các ảnh hơi lớn, vui lòng bớt 1 trang ảnh hoặc chọn ảnh gọn hơn.');
      return;
    }

    const effectiveName = (studentName || currentUser?.fullName || '').trim() || 'Học sinh';
    const effectiveClass = (studentClass || currentUser?.className || '').trim() || 'Chưa rõ lớp';
    const effectiveId = (studentId || currentUser?.sbd || currentUser?.username || `hs_${Date.now()}`).trim();

    setIsSubmitting(true);
    setErrorMessage(null);
    setStatusMessage('Đang lưu bài nộp lên hệ thống...');

    const subId = myExistingSub?.id || `hwsub_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const shouldAutoGrade =
      selectedHomework.gradingMode === 'email_submission' || selectedHomework.autoGradeOnUpload !== false;

    const baseSub: HomeworkSubmission = {
      id: subId,
      homeworkId: selectedHomework.id,
      homeworkTitle: selectedHomework.title,
      studentId: effectiveId,
      studentName: effectiveName,
      studentClass: effectiveClass,
      studentEmail: studentEmail.trim() || undefined,
      submissionChannel: selectedHomework.gradingMode,
      emailRecipient: selectedHomework.gradingMode === 'email_submission' ? selectedHomework.teacherEmail : undefined,
      emailDispatchedAt: selectedHomework.gradingMode === 'email_submission' ? new Date().toISOString() : undefined,
      attachments,
      studentNote: studentNote.trim() || undefined,
      status: shouldAutoGrade ? 'grading' : 'pending',
      submittedAt: new Date().toISOString(),
    };

    try {
      await onSaveSubmission(baseSub);

      if (!shouldAutoGrade) {
        setStatusMessage('Đã nộp bài thành công! Bài của em đã vào hàng đợi để AI và Giáo viên chấm lần lượt.');
        setAttachments([]);
        setIsSubmitting(false);
        return;
      }

      setStatusMessage('AI đang đọc ảnh bài làm và chấm điểm + viết nhận xét chi tiết...');
      const linkedExam = selectedHomework.linkedExamId
        ? savedExams.find((ex) => ex.id === selectedHomework.linkedExamId)
        : undefined;

      const evaluation = await gradeHomeworkApi({
        homeworkTitle: selectedHomework.title,
        homeworkDescription: selectedHomework.description,
        answerKeyText: selectedHomework.answerKeyText,
        linkedExamSummary: summarizeLinkedExamForGrading(linkedExam),
        maxPoints: selectedHomework.maxPoints,
        problemImages: selectedHomework.problemAttachments || [],
        studentImages: attachments,
        studentName: effectiveName,
        studentClass: effectiveClass,
        studentNote: studentNote.trim() || undefined,
      });

      const gradedSub: HomeworkSubmission = {
        ...baseSub,
        status: 'graded',
        aiGrading: evaluation,
        gradedAt: new Date().toISOString(),
      };
      await onSaveSubmission(gradedSub);

      setAttachments([]);
      setStatusMessage(
        `AI đã chấm xong! Điểm của em: ${evaluation.totalScore}/${evaluation.maxPoints} điểm. Xem nhận xét chi tiết bên dưới.`
      );

      if (selectedHomework.gradingMode === 'email_submission') {
        setJustDispatchedEmailSub(gradedSub);
        openMailClientForSubmission(selectedHomework, gradedSub);
      }
    } catch (err: any) {
      const errSub: HomeworkSubmission = {
        ...baseSub,
        status: 'error',
        gradingError: err?.message || 'Lỗi khi AI chấm bài',
      };
      await onSaveSubmission(errSub).catch(() => {});
      setErrorMessage(
        err?.message || 'Bài làm đã được lưu, nhưng AI gặp sự cố khi chấm. Thầy/Cô có thể chấm lại cho em sau.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // Detail View for Selected Homework
  if (selectedHomework) {
    const linkedExam = selectedHomework.linkedExamId
      ? savedExams.find((ex) => ex.id === selectedHomework.linkedExamId)
      : undefined;

    return (
      <div className="space-y-5 animate-in fade-in duration-200">
        <button
          type="button"
          onClick={() => setSelectedHomeworkId(null)}
          className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-indigo-600" />
          <span>Quay Lại Danh Sách Bài Tập Về Nhà</span>
        </button>

        {/* Assignment Info Card */}
        <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-black border ${
                    selectedHomework.gradingMode === 'app_direct'
                      ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                      : 'bg-sky-100 text-sky-800 border-sky-200'
                  }`}
                >
                  {selectedHomework.gradingMode === 'app_direct' ? (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Nộp trực tiếp trên ứng dụng • AI chấm tự động</span>
                    </>
                  ) : (
                    <>
                      <Mail className="w-3.5 h-3.5" />
                      <span>Nộp file qua Email: {selectedHomework.teacherEmail}</span>
                    </>
                  )}
                </span>
                <span className="px-2.5 py-0.5 rounded-md text-xs font-black bg-indigo-50 text-indigo-700 border border-indigo-200">
                  Thang {selectedHomework.maxPoints} điểm
                </span>
              </div>
              <h2 className="text-xl font-black text-slate-900">{selectedHomework.title}</h2>
              <div className="text-xs text-slate-500 flex items-center gap-3 flex-wrap">
                <span>Giáo viên: <b>{selectedHomework.teacherName || 'Giáo viên Toán'}</b></span>
                <span>•</span>
                <span>
                  Hạn nộp:{' '}
                  <b className="text-rose-700">
                    {selectedHomework.dueDate ? new Date(selectedHomework.dueDate).toLocaleString('vi-VN') : 'Không giới hạn'}
                  </b>
                </span>
              </div>
            </div>
          </div>

          {selectedHomework.description && (
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-sm text-slate-800 leading-relaxed">
              <div className="text-xs font-black text-slate-500 uppercase mb-1">Nội dung / Yêu cầu bài tập</div>
              <MathRenderer content={selectedHomework.description} />
            </div>
          )}

          {linkedExam && (
            <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-2">
              <div className="text-xs font-black text-indigo-900 flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-indigo-600" />
                <span>Đề kiểm tra đính kèm: [{linkedExam.examCode}] {linkedExam.title}</span>
              </div>
              <p className="text-xs text-indigo-800">
                Em làm bài ra giấy (ghi rõ đáp án các câu hoặc trình bày lời giải chi tiết), sau đó chụp ảnh các trang bài làm để nộp bên dưới.
              </p>
            </div>
          )}

          {selectedHomework.problemAttachments && selectedHomework.problemAttachments.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-black text-slate-700 uppercase">Tài liệu / Ảnh đề bài đính kèm</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {selectedHomework.problemAttachments.map((att, idx) => (
                  <div key={att.id || idx} className="border border-slate-200 rounded-2xl overflow-hidden bg-slate-50">
                    <div className="px-3 py-1.5 bg-slate-100 text-[11px] font-bold text-slate-700 flex items-center justify-between">
                      <span>Trang {idx + 1}: {att.fileName}</span>
                      <a href={att.dataUrl} download={att.fileName} className="text-indigo-600 hover:underline">
                        Tải về
                      </a>
                    </div>
                    {att.mimeType.startsWith('image/') ? (
                      <img src={att.dataUrl} alt={att.fileName} className="w-full max-h-[360px] object-contain bg-white" />
                    ) : (
                      <div className="p-4 text-xs text-slate-600">File PDF đính kèm — bấm &quot;Tải về&quot; để xem.</div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Existing Graded Feedback Card (if already submitted) */}
        {myExistingSub && (
          <div className="space-y-4">
            {myExistingSub.status === 'pending' && (
              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2.5">
                <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  Bài làm của em đã được nộp lúc <b>{new Date(myExistingSub.submittedAt).toLocaleString('vi-VN')}</b> và đang nằm trong hàng đợi để AI / Giáo viên chấm lần lượt.
                </span>
              </div>
            )}

            {myExistingSub.status === 'grading' && (
              <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-200 text-xs text-indigo-900 flex items-center gap-2.5">
                <Loader2 className="w-4 h-4 animate-spin text-indigo-600 shrink-0" />
                <span>AI đang chấm bài làm của em... Vui lòng đợi vài giây!</span>
              </div>
            )}

            {myExistingSub.aiGrading && (
              <HomeworkFeedbackCard
                homework={selectedHomework}
                submission={myExistingSub}
                isTeacherView={false}
              />
            )}
          </div>
        )}

        {/* Email Dispatch Helper Banner */}
        {justDispatchedEmailSub && selectedHomework.gradingMode === 'email_submission' && (
          <div className="p-5 rounded-3xl bg-sky-50 border-2 border-sky-300 space-y-3">
            <div className="text-sm font-black text-sky-950 flex items-center gap-2">
              <Mail className="w-5 h-5 text-sky-600" />
              <span>Hoàn Tất Gửi File Bài Làm Qua Email Cho Giáo Viên</span>
            </div>
            <p className="text-xs text-sky-900 leading-relaxed">
              Do trình duyệt không cho phép tự động đính kèm tệp vào ứng dụng Mail bên ngoài, em hãy bấm <b>&quot;Tải Về File Ảnh&quot;</b> rồi bấm <b>&quot;Mở Mail Gửi Giáo Viên&quot;</b> để đính kèm các ảnh vừa làm vào thư gửi tới <b>{selectedHomework.teacherEmail}</b> nhé!
            </p>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => downloadAttachmentsForEmail(justDispatchedEmailSub.attachments)}
                className="px-4 py-2 rounded-xl bg-white hover:bg-sky-100 text-sky-800 border border-sky-300 text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Tải Về File Ảnh Bài Làm ({justDispatchedEmailSub.attachments.length})</span>
              </button>
              <button
                type="button"
                onClick={() => openMailClientForSubmission(selectedHomework, justDispatchedEmailSub)}
                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <ExternalLink className="w-4 h-4" />
                <span>Mở Ứng Dụng Mail Gửi Cho Giáo Viên</span>
              </button>
            </div>
          </div>
        )}

        {/* Upload / Submit Box */}
        <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h3 className="text-base font-black text-slate-900">
                {myExistingSub ? 'Nộp Lại / Cập Nhật Ảnh Bài Làm Mới' : 'Chụp Ảnh & Tải File Bài Làm Lên'}
              </h3>
              <p className="text-xs text-slate-500">
                Chụp rõ nét từng trang bài viết tay hoặc phiếu trả lời trên giấy (tối đa 5 ảnh).
              </p>
            </div>
            {attachments.length > 0 && (
              <span className="text-[11px] font-bold text-slate-500">
                {attachments.length} tệp • ~{Math.round(totalPayloadBytes / 1024)} KB
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <label className="px-4 py-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-black flex items-center gap-2 cursor-pointer">
              <Camera className="w-4 h-4" />
              <span>Chụp Ảnh Bài Làm</span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => handleFilesSelected(e.target.files)}
              />
            </label>

            <label className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-xs font-black flex items-center gap-2 cursor-pointer">
              <Upload className="w-4 h-4" />
              <span>Chọn Ảnh / File Từ Máy ({isCompressing ? 'Đang nén...' : 'Tối đa 5 file'})</span>
              <input
                type="file"
                accept="image/*,.pdf"
                multiple
                className="hidden"
                onChange={(e) => handleFilesSelected(e.target.files)}
              />
            </label>
          </div>

          {attachments.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
              {attachments.map((att, idx) => (
                <div key={att.id} className="relative border border-slate-200 rounded-2xl overflow-hidden bg-slate-50 group">
                  {att.mimeType.startsWith('image/') ? (
                    <img src={att.dataUrl} alt={att.fileName} className="w-full h-32 object-cover" />
                  ) : (
                    <div className="w-full h-32 flex flex-col items-center justify-center p-2 text-center text-[11px] text-slate-600">
                      <FileText className="w-6 h-6 text-indigo-500 mb-1" />
                      <span className="truncate w-full">{att.fileName}</span>
                    </div>
                  )}
                  <div className="px-2 py-1 bg-white/95 border-t border-slate-100 text-[10px] font-bold text-slate-700 flex items-center justify-between">
                    <span>Trang {idx + 1}</span>
                    <button
                      type="button"
                      onClick={() => setAttachments((prev) => prev.filter((p) => p.id !== att.id))}
                      className="text-rose-500 hover:text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {selectedHomework.gradingMode === 'email_submission' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-sky-50/60 p-3.5 rounded-2xl border border-sky-200">
              <div>
                <label className="block text-[11px] font-black text-sky-900 mb-1">
                  Email của giáo viên nhận bài
                </label>
                <input
                  type="text"
                  readOnly
                  value={selectedHomework.teacherEmail || 'Chưa cấu hình'}
                  className="w-full px-3 py-2 rounded-xl border border-sky-200 bg-white/80 text-xs font-bold text-slate-700"
                />
              </div>
              <div>
                <label className="block text-[11px] font-black text-sky-900 mb-1">
                  Email của em (để nhận phản hồi kết quả từ giáo viên)
                </label>
                <input
                  type="email"
                  value={studentEmail}
                  onChange={(e) => setStudentEmail(e.target.value)}
                  placeholder="hocsinh@gmail.com"
                  className="w-full px-3 py-2 rounded-xl border border-sky-300 bg-white text-xs"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Ghi chú / Đáp án bổ sung cho giáo viên & AI (tùy chọn)
            </label>
            <textarea
              rows={2}
              value={studentNote}
              onChange={(e) => setStudentNote(e.target.value)}
              placeholder="Ví dụ: Em nộp 2 trang bài làm câu 1 và câu 2..."
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-indigo-500 outline-none"
            />
          </div>

          {errorMessage && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {statusMessage && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-bold flex items-center gap-2">
              {isSubmitting ? (
                <Loader2 className="w-4 h-4 animate-spin text-indigo-600 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              )}
              <span>{statusMessage}</span>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              disabled={isSubmitting || isCompressing || (attachments.length === 0 && !studentNote.trim())}
              onClick={handleSubmitHomework}
              className={`px-5 py-3 rounded-xl text-white font-black text-xs flex items-center gap-2 shadow-sm cursor-pointer disabled:opacity-40 ${
                selectedHomework.gradingMode === 'email_submission'
                  ? 'bg-sky-600 hover:bg-sky-700'
                  : 'bg-indigo-600 hover:bg-indigo-700'
              }`}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Đang xử lý & AI chấm bài...</span>
                </>
              ) : selectedHomework.gradingMode === 'email_submission' ? (
                <>
                  <Mail className="w-4 h-4" />
                  <span>Nộp Bài, Mở Mail Gửi File & Nhận Chấm AI</span>
                </>
              ) : selectedHomework.autoGradeOnUpload !== false ? (
                <>
                  <Sparkles className="w-4 h-4 text-amber-300" />
                  <span>Nộp Bài & Chấm Điểm AI Ngay</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>Nộp Bài Lên Ứng Dụng (Chấm Lần Lượt)</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // List View of Assigned Homework
  return (
    <div className="space-y-4">
      {/* Bonus Points & Teacher Reminders Section */}
      {(myBonusRecords.length > 0 || myReminders.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Bonus Points Card */}
          <div className="bg-gradient-to-br from-amber-50 via-white to-orange-50/70 p-5 rounded-3xl border border-amber-200 shadow-2xs space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-amber-500 text-white flex items-center justify-center shadow-sm">
                  <Award className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-[11px] font-black uppercase tracking-wider text-amber-700">
                    Điểm Thưởng Tích Lũy
                  </div>
                  <div className="text-2xl font-black text-amber-900">
                    +{totalBonusPoints} điểm{' '}
                    <span className="text-xs font-bold text-amber-700">({myBonusRecords.length} lần thưởng)</span>
                  </div>
                </div>
              </div>

              {myBonusRecords.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowBonusHistory((v) => !v)}
                  className="px-3 py-1.5 rounded-xl bg-white hover:bg-amber-100 border border-amber-200 text-[11px] font-black text-amber-900 cursor-pointer"
                >
                  {showBonusHistory ? 'Thu gọn' : 'Xem chi tiết'}
                </button>
              )}
            </div>

            {myBonusRecords.length === 0 ? (
              <p className="text-xs text-amber-800/80">
                Hoàn thành bài tập về nhà đúng hạn để nhận điểm thưởng từ thầy/cô nhé!
              </p>
            ) : showBonusHistory ? (
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {myBonusRecords.map((rec) => (
                  <div
                    key={rec.id}
                    className="p-2.5 rounded-xl bg-white border border-amber-200/80 text-xs flex items-start justify-between gap-2"
                  >
                    <div>
                      <div className="font-bold text-slate-900">{rec.reason}</div>
                      <div className="text-[11px] text-slate-500">
                        {rec.awardedBy || 'Giáo viên'} • {new Date(rec.createdAt).toLocaleString('vi-VN')}
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 font-black shrink-0">
                      +{rec.points}đ
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-amber-900 bg-white/80 p-2.5 rounded-xl border border-amber-200/70 flex items-center gap-2">
                <Star className="w-4 h-4 text-amber-500 shrink-0" />
                <span className="truncate">
                  Mới nhất: <b>+{myBonusRecords[0].points}đ</b> — {myBonusRecords[0].reason}
                </span>
              </div>
            )}
          </div>

          {/* Teacher Reminders Banner */}
          <div className="bg-gradient-to-br from-rose-50 via-white to-amber-50/50 p-5 rounded-3xl border border-rose-200 shadow-2xs space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-rose-600 text-white flex items-center justify-center shadow-sm">
                  <Bell className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-[11px] font-black uppercase tracking-wider text-rose-700">
                    Nhắc Nhở Nhiệm Vụ Học Tập
                  </div>
                  <div className="text-sm font-black text-slate-900">
                    {unreadReminders.length > 0
                      ? `Em có ${unreadReminders.length} lời nhắc chưa xác nhận`
                      : `Tất cả lời nhắc (${myReminders.length}) đã xem`}
                  </div>
                </div>
              </div>
            </div>

            {myReminders.length === 0 ? (
              <p className="text-xs text-slate-600">Chưa có nhắc nhở nào từ giáo viên.</p>
            ) : (
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {myReminders.slice(0, 5).map((rem) => {
                  const targetHw = rem.homeworkId
                    ? relevantHomeworks.find((h) => h.id === rem.homeworkId)
                    : undefined;
                  const isRead = rem.status !== 'unread';
                  return (
                    <div
                      key={rem.id}
                      className={`p-3 rounded-2xl border text-xs space-y-1.5 ${
                        isRead
                          ? 'bg-slate-50 border-slate-200 text-slate-600'
                          : 'bg-white border-rose-300 text-slate-900 shadow-2xs'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="font-black text-rose-800">
                          {rem.homeworkTitle || 'Nhắc nhở làm bài tập về nhà'}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {new Date(rem.createdAt).toLocaleString('vi-VN')}
                        </span>
                      </div>
                      <p className="leading-relaxed">{rem.message}</p>
                      <div className="flex items-center gap-2 pt-1 flex-wrap">
                        {targetHw && (
                          <button
                            type="button"
                            onClick={async () => {
                              if (!isRead && onAcknowledgeReminder) {
                                await onAcknowledgeReminder({
                                  ...rem,
                                  status: 'acknowledged',
                                  acknowledgedAt: new Date().toISOString(),
                                });
                              }
                              handleOpenHomework(targetHw);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-black text-[11px] cursor-pointer"
                          >
                            Làm bài ngay →
                          </button>
                        )}
                        {!isRead && onAcknowledgeReminder ? (
                          <button
                            type="button"
                            onClick={() =>
                              onAcknowledgeReminder({
                                ...rem,
                                status: 'acknowledged',
                                acknowledgedAt: new Date().toISOString(),
                              })
                            }
                            className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold text-[11px] cursor-pointer"
                          >
                            Đã xem nhắc nhở ✓
                          </button>
                        ) : (
                          <span className="text-[10px] font-bold text-emerald-700">✓ Đã xác nhận</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h2 className="text-lg sm:text-xl font-black text-slate-900 flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-indigo-600" />
              <span>Bài Tập Về Nhà & Chấm Ảnh Bài Làm Tự Động AI</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Chụp ảnh bài làm / bài kiểm tra giấy để nộp lên ứng dụng hoặc gửi qua Email và nhận kết quả + nhận xét chi tiết từ AI.
            </p>
          </div>
          <span className="px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-black">
            {relevantHomeworks.length} bài tập
          </span>
        </div>

      {relevantHomeworks.length === 0 ? (
        <div className="text-center py-10 space-y-2 border-2 border-dashed border-slate-200 rounded-2xl">
          <BookOpen className="w-9 h-9 text-slate-300 mx-auto" />
          <p className="text-sm font-bold text-slate-600">Chưa có bài tập về nhà nào được giao cho lớp em</p>
          <p className="text-xs text-slate-400">Khi thầy/cô giao bài tập về nhà mới, bài tập sẽ tự động hiển thị tại đây.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {relevantHomeworks.map((hw) => {
            const mySub = getMySubmissionForHomework(hw.id);
            const finalScore =
              mySub?.teacherScoreOverride !== undefined
                ? mySub.teacherScoreOverride
                : mySub?.aiGrading?.totalScore;

            return (
              <div
                key={hw.id}
                className="p-5 rounded-2xl border-2 border-slate-200 bg-white hover:border-indigo-400 hover:shadow-md transition-all flex flex-col justify-between space-y-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span
                      className={`text-[10px] font-black px-2.5 py-0.5 rounded-full border ${
                        hw.gradingMode === 'app_direct'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-sky-50 text-sky-700 border-sky-200'
                      }`}
                    >
                      {hw.gradingMode === 'app_direct' ? 'Up trực tiếp App' : 'Gửi file qua Mail'}
                    </span>

                    {mySub?.status === 'graded' ? (
                      <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
                        Đã chấm: {finalScore}/{hw.maxPoints}đ
                      </span>
                    ) : mySub?.status === 'pending' || mySub?.status === 'grading' ? (
                      <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300">
                        Đang chờ chấm
                      </span>
                    ) : (
                      <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                        Chưa nộp
                      </span>
                    )}
                  </div>

                  <h3 className="font-black text-slate-900 text-base line-clamp-2">{hw.title}</h3>

                  <div className="text-xs text-slate-500 space-y-1">
                    <div className="flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      <span>
                        Hạn nộp:{' '}
                        <b className="text-slate-700">
                          {hw.dueDate ? new Date(hw.dueDate).toLocaleDateString('vi-VN') : 'Không giới hạn'}
                        </b>
                      </span>
                    </div>
                    {mySub?.status === 'graded' && mySub.aiGrading && (
                      <div className="text-xs text-emerald-700 font-black pt-1 flex items-center gap-1">
                        <Trophy className="w-3.5 h-3.5 text-amber-500" />
                        <span>Điểm đạt được: {finalScore} / {hw.maxPoints} điểm</span>
                      </div>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleOpenHomework(hw)}
                  className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>{mySub ? 'Xem Nhận Xét & Nộp Lại' : 'Mở Bài & Nộp Ảnh Bài Làm'}</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}
      </div>
    </div>
  );
};
