import React, { useState, useMemo, useRef } from 'react';
import {
  BookOpen,
  PlusCircle,
  Sparkles,
  Mail,
  Upload,
  Clock,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Trash2,
  Eye,
  X,
  Users,
  Calendar,
  FileImage,
  Play,
  Send,
  Edit3,
  Save,
  Image as ImageIcon,
  FileText,
  Square,
  Award
} from 'lucide-react';
import {
  AppUser,
  ClassGroup,
  Exam,
  HomeworkAssignment,
  HomeworkAttachment,
  HomeworkGradingMode,
  HomeworkSubmission,
  StudentRosterItem
} from '../types/exam';
import { compressHomeworkFile, gradeHomeworkApi } from '../services/api';
import { MathRenderer } from './MathRenderer';
import { HomeworkFeedbackCard } from './HomeworkFeedbackCard';

interface HomeworkManagerViewProps {
  currentUser: AppUser | null;
  classes: ClassGroup[];
  roster: StudentRosterItem[];
  savedExams: Exam[];
  homeworks: HomeworkAssignment[];
  homeworkSubmissions: HomeworkSubmission[];
  onSaveHomework: (hw: HomeworkAssignment) => Promise<void>;
  onDeleteHomework: (homeworkId: string) => Promise<void>;
  onSaveSubmission: (sub: HomeworkSubmission) => Promise<void>;
  onDeleteSubmission: (submissionId: string) => Promise<void>;
  onOpenProgressTracker?: () => void;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export function summarizeLinkedExamForGrading(exam?: Exam | null): string {
  if (!exam) return '';
  const parts: string[] = [`Đề thi: ${exam.title} (${exam.examCode}) - Khối ${exam.grade}`];

  if (exam.multipleChoice && exam.multipleChoice.length > 0) {
    parts.push('PHẦN I - TRẮC NGHIỆM:');
    exam.multipleChoice.forEach((q, i) => {
      parts.push(`Câu ${i + 1}: ${q.question} | Đáp án đúng: ${q.correctAnswer}${q.explanation ? ` (${q.explanation})` : ''}`);
    });
  }
  if (exam.trueFalseQuestions && exam.trueFalseQuestions.length > 0) {
    parts.push('PHẦN II - ĐÚNG / SAI:');
    exam.trueFalseQuestions.forEach((q, i) => {
      const itemsStr = q.items.map((it) => `${it.key}) ${it.statement} => ${it.isCorrect ? 'ĐÚNG' : 'SAI'}`).join(' ; ');
      parts.push(`Câu ${i + 1}: ${q.prompt} | ${itemsStr}`);
    });
  }
  const shortAndEssays = [
    ...(exam.part3 || []),
    ...(exam.part4 || []),
    ...(exam.essays || []),
  ];
  const seen = new Set<string>();
  const uniqueEssays = shortAndEssays.filter((q) => {
    if (seen.has(q.id)) return false;
    seen.add(q.id);
    return true;
  });
  if (uniqueEssays.length > 0) {
    parts.push('PHẦN TRẢ LỜI NGẮN / TỰ LUẬN:');
    uniqueEssays.forEach((q, i) => {
      const rubricTxt = (q.rubric || []).map((r) => `${r.step}: ${r.description} (${r.points}đ)`).join(' ; ');
      parts.push(`Câu ${i + 1} (${q.maxPoints}đ): ${q.question}${q.shortAnswerKey ? ` | Đáp số: ${q.shortAnswerKey}` : ''}${rubricTxt ? ` | Barem: ${rubricTxt}` : ''}${q.sampleSolution ? ` | Lời giải: ${q.sampleSolution}` : ''}`);
    });
  }
  return parts.join('\n').slice(0, 12000);
}

export const HomeworkManagerView: React.FC<HomeworkManagerViewProps> = ({
  currentUser,
  classes,
  roster,
  savedExams,
  homeworks,
  homeworkSubmissions,
  onSaveHomework,
  onDeleteHomework,
  onSaveSubmission,
  onDeleteSubmission,
  onOpenProgressTracker,
  showToast,
}) => {
  const [selectedHomeworkId, setSelectedHomeworkId] = useState<string | null>(() => homeworks[0]?.id || null);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [editingHomework, setEditingHomework] = useState<HomeworkAssignment | null>(null);

  // Create/Edit Form State
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [grade, setGrade] = useState('12');
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date(Date.now() + 3 * 24 * 3600 * 1000);
    return d.toISOString().slice(0, 16);
  });
  const [maxPoints, setMaxPoints] = useState<number>(10);
  const [gradingMode, setGradingMode] = useState<HomeworkGradingMode>('app_direct');
  const [autoGradeOnUpload, setAutoGradeOnUpload] = useState<boolean>(true);
  const [teacherEmail, setTeacherEmail] = useState<string>(currentUser?.email || 'tuankiet.vts@gmail.com');
  const [assignedClassNames, setAssignedClassNames] = useState<string[]>(() => classes.map((c) => c.name));
  const [linkedExamId, setLinkedExamId] = useState<string>('');
  const [answerKeyText, setAnswerKeyText] = useState<string>('');
  const [problemAttachments, setProblemAttachments] = useState<HomeworkAttachment[]>([]);
  const [isSavingHw, setIsSavingHw] = useState(false);

  // Sequential AI Batch Grading State
  const [isBatchGrading, setIsBatchGrading] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number; studentName: string } | null>(null);
  const stopBatchRef = useRef(false);
  const [gradingSubmissionId, setGradingSubmissionId] = useState<string | null>(null);

  // Submission Inspection & Teacher Override State
  const [inspectingSubmission, setInspectingSubmission] = useState<HomeworkSubmission | null>(null);
  const [overrideScoreInput, setOverrideScoreInput] = useState<string>('');
  const [extraCommentInput, setExtraCommentInput] = useState<string>('');

  // Teacher Email-File Batch Import Modal
  const [isImportEmailModalOpen, setIsImportEmailModalOpen] = useState(false);
  const [emailBatchItems, setEmailBatchItems] = useState<Array<{
    tempId: string;
    studentName: string;
    studentClass: string;
    studentEmail: string;
    attachments: HomeworkAttachment[];
  }>>([]);
  const [isUploadingEmailFiles, setIsUploadingEmailFiles] = useState(false);

  const selectedHomework = useMemo(() => {
    if (!homeworks.length) return null;
    return homeworks.find((h) => h.id === selectedHomeworkId) || homeworks[0];
  }, [homeworks, selectedHomeworkId]);

  const submissionsForSelected = useMemo(() => {
    if (!selectedHomework) return [];
    return homeworkSubmissions.filter((s) => s.homeworkId === selectedHomework.id);
  }, [homeworkSubmissions, selectedHomework]);

  const pendingSubmissions = useMemo(
    () => submissionsForSelected.filter((s) => s.status === 'pending' || s.status === 'error'),
    [submissionsForSelected]
  );

  const gradedSubmissions = useMemo(
    () => submissionsForSelected.filter((s) => s.status === 'graded' && s.aiGrading),
    [submissionsForSelected]
  );

  const openCreateModal = (hwToEdit?: HomeworkAssignment) => {
    if (hwToEdit) {
      setEditingHomework(hwToEdit);
      setTitle(hwToEdit.title);
      setDescription(hwToEdit.description);
      setGrade(hwToEdit.grade || '12');
      setDueDate(hwToEdit.dueDate || new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString().slice(0, 16));
      setMaxPoints(hwToEdit.maxPoints || 10);
      setGradingMode(hwToEdit.gradingMode);
      setAutoGradeOnUpload(hwToEdit.autoGradeOnUpload ?? true);
      setTeacherEmail(hwToEdit.teacherEmail || currentUser?.email || 'tuankiet.vts@gmail.com');
      setAssignedClassNames(hwToEdit.assignedClassNames || []);
      setLinkedExamId(hwToEdit.linkedExamId || '');
      setAnswerKeyText(hwToEdit.answerKeyText || '');
      setProblemAttachments(hwToEdit.problemAttachments || []);
    } else {
      setEditingHomework(null);
      setTitle('');
      setDescription('');
      setGrade('12');
      setDueDate(new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString().slice(0, 16));
      setMaxPoints(10);
      setGradingMode('app_direct');
      setAutoGradeOnUpload(true);
      setTeacherEmail(currentUser?.email || 'tuankiet.vts@gmail.com');
      setAssignedClassNames(classes.map((c) => c.name));
      setLinkedExamId('');
      setAnswerKeyText('');
      setProblemAttachments([]);
    }
    setIsCreateModalOpen(true);
  };

  const handleUploadProblemFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    try {
      const next: HomeworkAttachment[] = [];
      for (const file of Array.from(files).slice(0, 4)) {
        const att = await compressHomeworkFile(file);
        next.push(att);
      }
      setProblemAttachments((prev) => [...prev, ...next].slice(0, 4));
    } catch (err: any) {
      showToast(err.message || 'Không thể tải tệp đề bài', 'error');
    }
  };

  const handleSaveHomeworkForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      showToast('Vui lòng nhập tên bài tập về nhà.', 'error');
      return;
    }
    if (gradingMode === 'email_submission' && !teacherEmail.trim()) {
      showToast('Vui lòng nhập địa chỉ Email nhận bài của giáo viên.', 'error');
      return;
    }

    setIsSavingHw(true);
    try {
      const linkedExam = savedExams.find((ex) => ex.id === linkedExamId);
      const hwId = editingHomework?.id || `hw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const hw: HomeworkAssignment = {
        id: hwId,
        title: title.trim(),
        description: description.trim(),
        grade,
        subject: 'Toán học',
        dueDate,
        maxPoints: Number(maxPoints) > 0 ? Number(maxPoints) : 10,
        gradingMode,
        autoGradeOnUpload,
        teacherEmail: teacherEmail.trim() || undefined,
        teacherId: currentUser?.uid || currentUser?.username || 'teacher',
        teacherName: currentUser?.fullName || 'Giáo viên bộ môn Toán',
        assignedClassNames,
        linkedExamId: linkedExam?.id,
        linkedExamCode: linkedExam?.examCode,
        linkedExamTitle: linkedExam?.title,
        problemAttachments,
        answerKeyText: answerKeyText.trim() || undefined,
        createdAt: editingHomework?.createdAt || new Date().toISOString(),
        status: editingHomework?.status || 'active',
      };

      await onSaveHomework(hw);
      setSelectedHomeworkId(hw.id);
      setIsCreateModalOpen(false);
      showToast(editingHomework ? 'Đã cập nhật bài tập về nhà!' : 'Đã giao bài tập về nhà mới thành công!');
    } catch (err: any) {
      showToast(err.message || 'Lỗi khi lưu bài tập', 'error');
    } finally {
      setIsSavingHw(false);
    }
  };

  const gradeSingleSubmission = async (sub: HomeworkSubmission, hw: HomeworkAssignment): Promise<HomeworkSubmission> => {
    const linkedExam = hw.linkedExamId ? savedExams.find((ex) => ex.id === hw.linkedExamId) : undefined;
    const gradingSub: HomeworkSubmission = { ...sub, status: 'grading', gradingError: undefined };
    await onSaveSubmission(gradingSub);

    try {
      const evaluation = await gradeHomeworkApi({
        homeworkTitle: hw.title,
        homeworkDescription: hw.description,
        answerKeyText: hw.answerKeyText,
        linkedExamSummary: summarizeLinkedExamForGrading(linkedExam),
        maxPoints: hw.maxPoints,
        problemImages: hw.problemAttachments || [],
        studentImages: sub.attachments || [],
        studentName: sub.studentName,
        studentClass: sub.studentClass,
        studentNote: sub.studentNote,
      });

      const resolvedName =
        (!sub.studentName || sub.studentName.startsWith('Bài nộp từ Mail')) && evaluation.detectedStudentName
          ? evaluation.detectedStudentName
          : sub.studentName;

      const completedSub: HomeworkSubmission = {
        ...gradingSub,
        studentName: resolvedName,
        status: 'graded',
        aiGrading: evaluation,
        gradedAt: new Date().toISOString(),
      };
      await onSaveSubmission(completedSub);
      return completedSub;
    } catch (err: any) {
      const errSub: HomeworkSubmission = {
        ...gradingSub,
        status: 'error',
        gradingError: err?.message || 'Lỗi khi AI chấm bài',
      };
      await onSaveSubmission(errSub);
      throw err;
    }
  };

  const handleGradeOne = async (sub: HomeworkSubmission) => {
    if (!selectedHomework) return;
    setGradingSubmissionId(sub.id);
    try {
      const result = await gradeSingleSubmission(sub, selectedHomework);
      showToast(`Đã chấm xong bài của ${result.studentName}: ${result.aiGrading?.totalScore}/${selectedHomework.maxPoints}đ`);
      if (inspectingSubmission?.id === sub.id) {
        setInspectingSubmission(result);
      }
    } catch (err: any) {
      showToast(err.message || 'Lỗi khi AI chấm bài', 'error');
    } finally {
      setGradingSubmissionId(null);
    }
  };

  const handleSequentialBatchGrade = async (targets: HomeworkSubmission[], hw: HomeworkAssignment) => {
    if (targets.length === 0) {
      showToast('Không có bài nộp nào đang chờ chấm.', 'info');
      return;
    }
    setIsBatchGrading(true);
    stopBatchRef.current = false;
    let successCount = 0;

    for (let i = 0; i < targets.length; i++) {
      if (stopBatchRef.current) {
        showToast(`Đã tạm dừng sau khi chấm ${successCount}/${targets.length} bài.`, 'info');
        break;
      }
      const sub = targets[i];
      setBatchProgress({
        current: i + 1,
        total: targets.length,
        studentName: sub.studentName,
      });
      setGradingSubmissionId(sub.id);
      try {
        await gradeSingleSubmission(sub, hw);
        successCount++;
      } catch (err) {
        console.warn(`Batch grade error for ${sub.studentName}:`, err);
      }
    }

    setGradingSubmissionId(null);
    setBatchProgress(null);
    setIsBatchGrading(false);
    if (!stopBatchRef.current) {
      showToast(`AI đã chấm lần lượt xong ${successCount}/${targets.length} bài nộp!`);
    }
  };

  const handleImportEmailFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIsUploadingEmailFiles(true);
    try {
      const createdItems: typeof emailBatchItems = [];
      for (const file of Array.from(files)) {
        const att = await compressHomeworkFile(file);
        const cleanFileName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
        createdItems.push({
          tempId: `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          studentName: cleanFileName || `Bài nộp từ Mail`,
          studentClass: selectedHomework?.assignedClassNames?.[0] || classes[0]?.name || '',
          studentEmail: '',
          attachments: [att],
        });
      }
      setEmailBatchItems((prev) => [...prev, ...createdItems]);
    } catch (err: any) {
      showToast(err.message || 'Không thể đọc tệp ảnh từ email', 'error');
    } finally {
      setIsUploadingEmailFiles(false);
    }
  };

  const handleConfirmEmailBatchAndGrade = async (runAiImmediately: boolean) => {
    if (!selectedHomework || emailBatchItems.length === 0) return;
    const savedSubs: HomeworkSubmission[] = [];
    for (const item of emailBatchItems) {
      const sub: HomeworkSubmission = {
        id: `hwsub_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        homeworkId: selectedHomework.id,
        homeworkTitle: selectedHomework.title,
        studentId: `mail_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        studentName: item.studentName.trim() || 'Bài nộp từ Mail',
        studentClass: item.studentClass.trim() || 'Chưa rõ lớp',
        studentEmail: item.studentEmail.trim() || undefined,
        submissionChannel: 'email_submission',
        emailRecipient: selectedHomework.teacherEmail,
        attachments: item.attachments,
        status: 'pending',
        submittedAt: new Date().toISOString(),
      };
      await onSaveSubmission(sub);
      savedSubs.push(sub);
    }

    setEmailBatchItems([]);
    setIsImportEmailModalOpen(false);
    showToast(`Đã nạp ${savedSubs.length} bài kiểm tra từ Email vào danh sách.`);

    if (runAiImmediately) {
      await handleSequentialBatchGrade(savedSubs, selectedHomework);
    }
  };

  const handleSaveTeacherAdjustment = async () => {
    if (!inspectingSubmission) return;
    const parsedScore = overrideScoreInput.trim() !== '' ? Number(overrideScoreInput) : undefined;
    const updated: HomeworkSubmission = {
      ...inspectingSubmission,
      teacherScoreOverride: parsedScore !== undefined && !isNaN(parsedScore) ? parsedScore : undefined,
      teacherExtraComment: extraCommentInput.trim() || undefined,
    };
    await onSaveSubmission(updated);
    setInspectingSubmission(updated);
    showToast('Đã lưu điểm hiệu chỉnh & lời phê của giáo viên!');
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header Banner */}
      <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-indigo-50 text-indigo-700 border border-indigo-200">
              Giao Bài Tập Về Nhà & Chấm Ảnh Tự Động AI
            </span>
            <span className="text-xs text-slate-500 font-bold">
              {homeworks.length} bài tập • {homeworkSubmissions.length} bài đã nộp
            </span>
          </div>
          <h2 className="text-xl font-black text-slate-900">
            Quản Lý Bài Tập Về Nhà & Chấm Ảnh Kiểm Tra Bằng AI
          </h2>
          <p className="text-xs text-slate-500">
            Hỗ trợ 2 hình thức: học sinh nộp ảnh trực tiếp lên ứng dụng để AI chấm lần lượt, hoặc nộp file gửi qua Email và nhận phản hồi kết quả chi tiết.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {onOpenProgressTracker && (
            <button
              type="button"
              onClick={onOpenProgressTracker}
              className="px-4 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-black text-xs flex items-center gap-2 cursor-pointer"
            >
              <Award className="w-4 h-4 text-amber-600" />
              <span>Tiến Độ, Điểm Thưởng & Nhắc Nhở</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => openCreateModal()}
            className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs flex items-center gap-2 shadow-sm cursor-pointer"
          >
            <PlusCircle className="w-4 h-4" />
            <span>Tạo & Giao Bài Tập Mới</span>
          </button>
        </div>
      </div>

      {/* Main Split View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left List: Assignments */}
        <div className="lg:col-span-4 space-y-3">
          <div className="text-xs font-black uppercase tracking-wider text-slate-500 px-1">
            Danh sách bài tập đã giao ({homeworks.length})
          </div>

          {homeworks.length === 0 ? (
            <div className="bg-white p-8 rounded-3xl border-2 border-dashed border-slate-200 text-center space-y-3">
              <BookOpen className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-sm font-bold text-slate-700">Chưa có bài tập về nhà nào</p>
              <p className="text-xs text-slate-500">Bấm &quot;Tạo & Giao Bài Tập Mới&quot; để bắt đầu giao bài cho học sinh.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {homeworks.map((hw) => {
                const isSelected = selectedHomework?.id === hw.id;
                const subs = homeworkSubmissions.filter((s) => s.homeworkId === hw.id);
                const pendingCnt = subs.filter((s) => s.status === 'pending' || s.status === 'error').length;
                const gradedCnt = subs.filter((s) => s.status === 'graded').length;

                return (
                  <div
                    key={hw.id}
                    onClick={() => setSelectedHomeworkId(hw.id)}
                    className={`p-4 rounded-2xl border-2 transition-all cursor-pointer space-y-2.5 ${
                      isSelected
                        ? 'bg-indigo-50/70 border-indigo-500 shadow-sm'
                        : 'bg-white border-slate-200 hover:border-indigo-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black border ${
                          hw.gradingMode === 'app_direct'
                            ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                            : 'bg-sky-100 text-sky-800 border-sky-200'
                        }`}
                      >
                        {hw.gradingMode === 'app_direct' ? (
                          <>
                            <Sparkles className="w-3 h-3" />
                            <span>Up Trực Tiếp App • AI Chấm</span>
                          </>
                        ) : (
                          <>
                            <Mail className="w-3 h-3" />
                            <span>Nộp File Qua Mail</span>
                          </>
                        )}
                      </span>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openCreateModal(hw);
                          }}
                          className="p-1 text-slate-400 hover:text-indigo-600 rounded-lg cursor-pointer"
                          title="Chỉnh sửa bài tập"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async (e) => {
                            e.stopPropagation();
                            await onDeleteHomework(hw.id);
                            showToast('Đã xóa bài tập về nhà.');
                          }}
                          className="p-1 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer"
                          title="Xóa bài tập"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <h3 className="text-sm font-black text-slate-900 line-clamp-2">{hw.title}</h3>

                    <div className="flex items-center justify-between text-[11px] text-slate-500 flex-wrap gap-1.5">
                      <span className="flex items-center gap-1">
                        <Users className="w-3 h-3" />
                        {hw.assignedClassNames?.length > 0 ? `Lớp ${hw.assignedClassNames.join(', ')}` : 'Tất cả lớp'}
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        Hạn: {hw.dueDate ? new Date(hw.dueDate).toLocaleDateString('vi-VN') : 'Không giới hạn'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 pt-1 text-[11px] font-bold">
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                        {subs.length} bài nộp
                      </span>
                      {gradedCnt > 0 && (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800">
                          Đã chấm {gradedCnt}
                        </span>
                      )}
                      {pendingCnt > 0 && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800">
                          Chờ AI chấm {pendingCnt}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Workspace: Selected Homework Submissions & Sequential AI Grader */}
        <div className="lg:col-span-8 space-y-4">
          {!selectedHomework ? (
            <div className="bg-white p-12 rounded-3xl border border-slate-200 text-center text-slate-500 text-sm">
              Chọn một bài tập ở cột bên trái hoặc tạo bài tập mới để quản lý bài nộp và chấm điểm AI.
            </div>
          ) : (
            <div className="space-y-4">
              {/* Assignment Details + Sequential AI Grader Toolbar */}
              <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2.5 py-0.5 rounded-md text-xs font-black bg-indigo-100 text-indigo-800">
                        Thang {selectedHomework.maxPoints} điểm
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-md text-xs font-black ${
                          selectedHomework.gradingMode === 'app_direct'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-sky-100 text-sky-800'
                        }`}
                      >
                        {selectedHomework.gradingMode === 'app_direct'
                          ? 'Hình thức 1: Học sinh up trực tiếp lên App (AI chấm lần lượt)'
                          : `Hình thức 2: Up file gửi qua Mail (${selectedHomework.teacherEmail || 'Email GV'})`}
                      </span>
                    </div>
                    <h3 className="text-lg font-black text-slate-900">{selectedHomework.title}</h3>
                    {selectedHomework.description && (
                      <div className="text-xs text-slate-600 leading-relaxed bg-slate-50 p-3 rounded-xl border border-slate-200/80">
                        <MathRenderer content={selectedHomework.description} />
                      </div>
                    )}
                    {selectedHomework.linkedExamTitle && (
                      <div className="text-xs text-indigo-700 font-bold flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5" />
                        <span>Đề gắn kèm: [{selectedHomework.linkedExamCode}] {selectedHomework.linkedExamTitle}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Action Toolbar: Sequential AI Grader & Email Batch Import */}
                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    {!isBatchGrading ? (
                      <button
                        type="button"
                        disabled={pendingSubmissions.length === 0}
                        onClick={() => handleSequentialBatchGrade(pendingSubmissions, selectedHomework)}
                        className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 disabled:opacity-40 text-white font-black text-xs flex items-center gap-2 shadow-sm cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>AI Chấm Lần Lượt Bài Chờ ({pendingSubmissions.length})</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          stopBatchRef.current = true;
                        }}
                        className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs flex items-center gap-2 shadow-sm cursor-pointer"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                        <span>Dừng Chấm Lần Lượt</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setEmailBatchItems([]);
                        setIsImportEmailModalOpen(true);
                      }}
                      className="px-4 py-2.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 font-black text-xs flex items-center gap-2 cursor-pointer"
                    >
                      <Mail className="w-4 h-4 text-sky-600" />
                      <span>Nạp Ảnh Bài Thi Từ Email Để AI Chấm Lần Lượt</span>
                    </button>
                  </div>

                  <div className="text-xs font-bold text-slate-500">
                    Tổng: {submissionsForSelected.length} bài • Đã chấm: <b className="text-emerald-700">{gradedSubmissions.length}</b>
                  </div>
                </div>

                {/* Live Sequential Grading Progress */}
                {isBatchGrading && batchProgress && (
                  <div className="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200 space-y-2">
                    <div className="flex items-center justify-between text-xs font-black text-indigo-900">
                      <span className="flex items-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                        <span>
                          AI đang chấm lần lượt bài {batchProgress.current}/{batchProgress.total}: {batchProgress.studentName}
                        </span>
                      </span>
                      <span>{Math.round((batchProgress.current / batchProgress.total) * 100)}%</span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-indigo-100 overflow-hidden">
                      <div
                        className="h-full bg-indigo-600 transition-all duration-300"
                        style={{ width: `${Math.round((batchProgress.current / batchProgress.total) * 100)}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Submissions Inbox */}
              <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-3">
                <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
                  <FileImage className="w-4 h-4 text-indigo-600" />
                  <span>Danh Sách Bài Học Sinh Đã Nộp ({submissionsForSelected.length})</span>
                </h4>

                {submissionsForSelected.length === 0 ? (
                  <div className="py-10 text-center border-2 border-dashed border-slate-200 rounded-2xl space-y-2">
                    <Upload className="w-8 h-8 text-slate-300 mx-auto" />
                    <p className="text-xs font-bold text-slate-600">Chưa có học sinh nào nộp bài cho bài tập này.</p>
                    <p className="text-[11px] text-slate-400">
                      Học sinh có thể nộp ảnh trực tiếp trong tài khoản của mình, hoặc thầy/cô bấm nút &quot;Nạp Ảnh Bài Thi Từ Email&quot; để AI chấm hàng loạt.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {submissionsForSelected.map((sub) => {
                      const isGradingThis = gradingSubmissionId === sub.id || sub.status === 'grading';
                      const finalScore =
                        sub.teacherScoreOverride !== undefined
                          ? sub.teacherScoreOverride
                          : sub.aiGrading?.totalScore;

                      return (
                        <div
                          key={sub.id}
                          className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="flex items-start gap-3">
                            {sub.attachments?.[0]?.dataUrl && sub.attachments[0].mimeType.startsWith('image/') ? (
                              <img
                                src={sub.attachments[0].dataUrl}
                                alt={sub.studentName}
                                className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0 cursor-pointer"
                                onClick={() => {
                                  setInspectingSubmission(sub);
                                  setOverrideScoreInput(
                                    sub.teacherScoreOverride !== undefined
                                      ? String(sub.teacherScoreOverride)
                                      : sub.aiGrading
                                      ? String(sub.aiGrading.totalScore)
                                      : ''
                                  );
                                  setExtraCommentInput(sub.teacherExtraComment || '');
                                }}
                              />
                            ) : (
                              <div className="w-12 h-12 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 shrink-0">
                                <FileText className="w-5 h-5" />
                              </div>
                            )}

                            <div className="space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-black text-slate-900">{sub.studentName}</span>
                                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-700">
                                  Lớp {sub.studentClass || 'Chưa rõ'}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                    sub.submissionChannel === 'email_submission'
                                      ? 'bg-sky-50 text-sky-700 border border-sky-200'
                                      : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  }`}
                                >
                                  {sub.submissionChannel === 'email_submission' ? 'Qua Email' : 'Trực tiếp App'}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 flex items-center gap-2 flex-wrap">
                                <span>{sub.attachments?.length || 0} tệp đính kèm</span>
                                <span>•</span>
                                <span>{new Date(sub.submittedAt).toLocaleString('vi-VN')}</span>
                                {sub.studentEmail && (
                                  <>
                                    <span>•</span>
                                    <span className="text-sky-700">{sub.studentEmail}</span>
                                  </>
                                )}
                              </div>
                              {sub.status === 'error' && sub.gradingError && (
                                <p className="text-[11px] text-rose-600 font-semibold">{sub.gradingError}</p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 flex-wrap">
                            {isGradingThis ? (
                              <span className="px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 text-xs font-black flex items-center gap-1.5">
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                <span>Đang chấm AI...</span>
                              </span>
                            ) : sub.status === 'graded' && finalScore !== undefined ? (
                              <span className="px-3 py-1.5 rounded-xl bg-emerald-100 text-emerald-900 text-xs font-black border border-emerald-200">
                                {finalScore} / {sub.aiGrading?.maxPoints || selectedHomework.maxPoints} đ
                              </span>
                            ) : (
                              <span className="px-3 py-1.5 rounded-xl bg-amber-100 text-amber-800 text-xs font-bold">
                                Chờ chấm
                              </span>
                            )}

                            <button
                              type="button"
                              disabled={isGradingThis || isBatchGrading}
                              onClick={() => handleGradeOne(sub)}
                              className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-black flex items-center gap-1 cursor-pointer disabled:opacity-40"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              <span>{sub.status === 'graded' ? 'Chấm lại' : 'Chấm AI'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setInspectingSubmission(sub);
                                setOverrideScoreInput(
                                  sub.teacherScoreOverride !== undefined
                                    ? String(sub.teacherScoreOverride)
                                    : sub.aiGrading
                                    ? String(sub.aiGrading.totalScore)
                                    : ''
                                );
                                setExtraCommentInput(sub.teacherExtraComment || '');
                              }}
                              className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Xem & Phản Hồi</span>
                            </button>

                            <button
                              type="button"
                              onClick={async () => {
                                await onDeleteSubmission(sub.id);
                                showToast('Đã xóa bài nộp.');
                              }}
                              className="p-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Xóa bài nộp"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* MODAL 1: Create / Edit Homework */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-200">
            <div className="p-5 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white z-10">
              <div>
                <h3 className="text-base font-black text-slate-900">
                  {editingHomework ? 'Chỉnh Sửa Bài Tập Về Nhà' : 'Tạo & Giao Bài Tập Về Nhà Mới'}
                </h3>
                <p className="text-xs text-slate-500">Chọn hình thức nộp bài và tiêu chí chấm AI cho học sinh</p>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveHomeworkForm} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-black text-slate-800 mb-1">
                  Tên bài tập / Đợt kiểm tra về nhà *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ví dụ: Bài tập về nhà Tuần 5 - Khảo sát hàm số & Tích phân"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>

              {/* 2 Grading Modes Selector */}
              <div className="space-y-2">
                <label className="block text-xs font-black text-slate-800">
                  Hình thức học sinh nộp bài & AI chấm điểm *
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setGradingMode('app_direct')}
                    className={`p-3.5 rounded-2xl border-2 text-left transition-all cursor-pointer space-y-1 ${
                      gradingMode === 'app_direct'
                        ? 'border-indigo-600 bg-indigo-50/70'
                        : 'border-slate-200 hover:border-indigo-300 bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-black text-indigo-900">
                      <Sparkles className="w-4 h-4 text-indigo-600 shrink-0" />
                      <span>1. Up Trực Tiếp Lên Ứng Dụng</span>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      Học sinh chụp ảnh bài làm tải thẳng lên app để AI tự động chấm lần lượt & phản hồi chi tiết.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setGradingMode('email_submission')}
                    className={`p-3.5 rounded-2xl border-2 text-left transition-all cursor-pointer space-y-1 ${
                      gradingMode === 'email_submission'
                        ? 'border-sky-600 bg-sky-50/70'
                        : 'border-slate-200 hover:border-sky-300 bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-black text-sky-900">
                      <Mail className="w-4 h-4 text-sky-600 shrink-0" />
                      <span>2. Up File Gửi Qua Email</span>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      Học sinh tải file gửi qua Email giáo viên; AI chấm điểm & phản hồi kết quả cùng nhận xét chi tiết.
                    </p>
                  </button>
                </div>

                {gradingMode === 'app_direct' ? (
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 bg-slate-50 p-3 rounded-xl border border-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoGradeOnUpload}
                      onChange={(e) => setAutoGradeOnUpload(e.target.checked)}
                      className="w-4 h-4 rounded text-indigo-600"
                    />
                    <span>Tự động cho AI chấm ngay khi học sinh vừa tải ảnh bài làm lên (có thể bấm chấm lần lượt lại bất kỳ lúc nào)</span>
                  </label>
                ) : (
                  <div className="bg-sky-50/70 p-3 rounded-xl border border-sky-200 space-y-1.5">
                    <label className="block text-xs font-black text-sky-900">
                      Email giáo viên nhận bài *
                    </label>
                    <input
                      type="email"
                      required
                      value={teacherEmail}
                      onChange={(e) => setTeacherEmail(e.target.value)}
                      placeholder="giaovien@truong.edu.vn"
                      className="w-full px-3 py-2 rounded-xl border border-sky-300 bg-white text-xs focus:ring-2 focus:ring-sky-500 outline-none"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Khối lớp</label>
                  <select
                    value={grade}
                    onChange={(e) => setGrade(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    <option value="10">Lớp 10</option>
                    <option value="11">Lớp 11</option>
                    <option value="12">Lớp 12</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Thang điểm</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    step={0.5}
                    value={maxPoints}
                    onChange={(e) => setMaxPoints(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Hạn nộp bài</label>
                  <input
                    type="datetime-local"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
              </div>

              {/* Assign Classes */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black text-slate-800">Giao cho các lớp:</label>
                  <div className="flex gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setAssignedClassNames(classes.map((c) => c.name))}
                      className="text-indigo-600 font-bold hover:underline cursor-pointer"
                    >
                      Chọn tất cả
                    </button>
                    <button
                      type="button"
                      onClick={() => setAssignedClassNames([])}
                      className="text-slate-500 font-bold hover:underline cursor-pointer"
                    >
                      Giao chung mọi lớp
                    </button>
                  </div>
                </div>
                {classes.length === 0 ? (
                  <p className="text-xs text-slate-500 italic">Chưa tạo lớp riêng — bài tập sẽ hiển thị cho tất cả học sinh.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {classes.map((cl) => {
                      const checked = assignedClassNames.includes(cl.name);
                      return (
                        <button
                          key={cl.id}
                          type="button"
                          onClick={() => {
                            setAssignedClassNames((prev) =>
                              checked ? prev.filter((x) => x !== cl.name) : [...prev, cl.name]
                            );
                          }}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition-all ${
                            checked
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          Lớp {cl.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Problem Prompt & Linked Exam */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Gắn kèm Đề thi từ Ngân hàng (tùy chọn — AI tự dùng đề & đáp án này để chấm)
                </label>
                <select
                  value={linkedExamId}
                  onChange={(e) => setLinkedExamId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                >
                  <option value="">-- Không gắn đề thi (nhập đề tự do hoặc tải ảnh đề bên dưới) --</option>
                  {savedExams.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      [{ex.examCode}] {ex.title} (Khối {ex.grade})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nội dung yêu cầu / Đề bài (hỗ trợ LaTeX $...$)
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Nhập đề bài hoặc hướng dẫn làm bài cho học sinh..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Ảnh đề bài / Phiếu bài tập đính kèm (tối đa 4 ảnh)
                </label>
                <div className="flex items-center gap-2 flex-wrap">
                  <label className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer border border-slate-300">
                    <ImageIcon className="w-4 h-4 text-indigo-600" />
                    <span>Tải Ảnh Đề Bài</span>
                    <input
                      type="file"
                      accept="image/*,.pdf"
                      multiple
                      className="hidden"
                      onChange={(e) => handleUploadProblemFiles(e.target.files)}
                    />
                  </label>
                  {problemAttachments.map((att, idx) => (
                    <div
                      key={att.id}
                      className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-indigo-50 border border-indigo-200 text-[11px] font-bold text-indigo-800"
                    >
                      <span className="truncate max-w-[140px]">Trang {idx + 1}: {att.fileName}</span>
                      <button
                        type="button"
                        onClick={() => setProblemAttachments((prev) => prev.filter((p) => p.id !== att.id))}
                        className="text-rose-500 hover:text-rose-700 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Đáp án / Barem hướng dẫn AI chấm (tùy chọn)
                </label>
                <textarea
                  rows={2}
                  value={answerKeyText}
                  onChange={(e) => setAnswerKeyText(e.target.value)}
                  placeholder="Ví dụ: Câu 1A, Câu 2C... Câu 3 tự luận: Bước 1 tính đạo hàm (1đ), Bước 2 tìm cực trị (1.5đ)..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSavingHw}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isSavingHw ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  <span>{editingHomework ? 'Lưu Thay Đổi' : 'Giao Bài Tập Ngay'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: Teacher Batch Import Files from Email */}
      {isImportEmailModalOpen && selectedHomework && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-200">
            <div className="p-5 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white z-10">
              <div>
                <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                  <Mail className="w-5 h-5 text-sky-600" />
                  <span>Nạp Ảnh Bài Làm Từ Email Để AI Chấm Lần Lượt</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Chọn nhiều ảnh bài kiểm tra đã tải từ hộp thư mail về — AI tự nhận diện tên trên giấy và chấm lần lượt từng bài.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsImportEmailModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <label className="block border-2 border-dashed border-sky-300 bg-sky-50/50 hover:bg-sky-50 rounded-2xl p-6 text-center cursor-pointer transition-colors">
                <Upload className="w-8 h-8 text-sky-600 mx-auto mb-2" />
                <div className="text-sm font-black text-sky-950">
                  {isUploadingEmailFiles ? 'Đang nén và nạp ảnh...' : 'Chọn nhiều ảnh / file bài kiểm tra từ máy tính'}
                </div>
                <p className="text-xs text-sky-700 mt-1">
                  Hỗ trợ chọn hàng loạt ảnh JPG, PNG, PDF nhỏ (&lt;750KB). Mỗi tệp sẽ tạo 1 bài nộp để AI chấm lần lượt.
                </p>
                <input
                  type="file"
                  accept="image/*,.pdf"
                  multiple
                  className="hidden"
                  onChange={(e) => handleImportEmailFilesSelected(e.target.files)}
                />
              </label>

              {emailBatchItems.length > 0 && (
                <div className="space-y-2.5 max-h-[320px] overflow-y-auto pr-1">
                  {emailBatchItems.map((item, idx) => (
                    <div key={item.tempId} className="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex items-center gap-3">
                      {item.attachments[0]?.mimeType.startsWith('image/') && (
                        <img
                          src={item.attachments[0].dataUrl}
                          alt={item.studentName}
                          className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0"
                        />
                      )}
                      <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={item.studentName}
                          onChange={(e) => {
                            const v = e.target.value;
                            setEmailBatchItems((prev) =>
                              prev.map((p, i) => (i === idx ? { ...p, studentName: v } : p))
                            );
                          }}
                          placeholder="Họ tên học sinh (AI tự đọc nếu để mặc định)"
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold"
                        />
                        <input
                          type="text"
                          value={item.studentClass}
                          onChange={(e) => {
                            const v = e.target.value;
                            setEmailBatchItems((prev) =>
                              prev.map((p, i) => (i === idx ? { ...p, studentClass: v } : p))
                            );
                          }}
                          placeholder="Lớp (VD: 12A1)"
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                        />
                        <input
                          type="email"
                          value={item.studentEmail}
                          onChange={(e) => {
                            const v = e.target.value;
                            setEmailBatchItems((prev) =>
                              prev.map((p, i) => (i === idx ? { ...p, studentEmail: v } : p))
                            );
                          }}
                          placeholder="Email học sinh (để gửi phản hồi)"
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setEmailBatchItems((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsImportEmailModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Đóng
                </button>
                <button
                  type="button"
                  disabled={emailBatchItems.length === 0}
                  onClick={() => handleConfirmEmailBatchAndGrade(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
                >
                  Chỉ Lưu Danh Sách ({emailBatchItems.length})
                </button>
                <button
                  type="button"
                  disabled={emailBatchItems.length === 0}
                  onClick={() => handleConfirmEmailBatchAndGrade(true)}
                  className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-amber-300" />
                  <span>Nạp & Cho AI Chấm Lần Lượt ({emailBatchItems.length} bài)</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: Submission Inspection & Feedback Details */}
      {inspectingSubmission && selectedHomework && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-slate-50 rounded-3xl max-w-5xl w-full max-h-[92vh] overflow-y-auto shadow-2xl border border-slate-200">
            <div className="p-5 bg-white border-b border-slate-200 flex items-center justify-between sticky top-0 z-10">
              <div>
                <h3 className="text-base font-black text-slate-900">
                  Chi Tiết Bài Làm: {inspectingSubmission.studentName} ({inspectingSubmission.studentClass})
                </h3>
                <p className="text-xs text-slate-500">
                  {selectedHomework.title} • {inspectingSubmission.attachments?.length || 0} ảnh/file đính kèm
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={gradingSubmissionId === inspectingSubmission.id}
                  onClick={() => handleGradeOne(inspectingSubmission)}
                  className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {gradingSubmissionId === inspectingSubmission.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  )}
                  <span>{inspectingSubmission.aiGrading ? 'AI Chấm Lại' : 'AI Chấm Bài Ngay'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInspectingSubmission(null)}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-5 space-y-5">
              {/* Student Uploaded Images Grid */}
              {inspectingSubmission.attachments && inspectingSubmission.attachments.length > 0 && (
                <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3">
                  <div className="text-xs font-black text-slate-800 uppercase">
                    Ảnh / File Bài Làm Của Học Sinh ({inspectingSubmission.attachments.length})
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {inspectingSubmission.attachments.map((att, idx) => (
                      <div key={att.id || idx} className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50">
                        <div className="px-3 py-1.5 bg-slate-100 text-[11px] font-bold text-slate-700 flex items-center justify-between">
                          <span>Trang {idx + 1}: {att.fileName}</span>
                          <a
                            href={att.dataUrl}
                            download={att.fileName || `bai-lam-${idx + 1}.jpg`}
                            className="text-indigo-600 hover:underline"
                          >
                            Tải về
                          </a>
                        </div>
                        {att.mimeType.startsWith('image/') ? (
                          <img
                            src={att.dataUrl}
                            alt={`Trang ${idx + 1}`}
                            className="w-full max-h-[460px] object-contain bg-white"
                          />
                        ) : (
                          <div className="p-6 text-center text-xs text-slate-600">
                            Tệp PDF: {att.fileName} (bấm &quot;Tải về&quot; để mở xem toàn văn)
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* AI Grading Feedback Card */}
              {inspectingSubmission.aiGrading ? (
                <HomeworkFeedbackCard
                  homework={selectedHomework}
                  submission={inspectingSubmission}
                  isTeacherView={true}
                  onEmailFeedbackSent={async (updated) => {
                    await onSaveSubmission(updated);
                    setInspectingSubmission(updated);
                  }}
                />
              ) : (
                <div className="bg-amber-50 p-5 rounded-2xl border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-3">
                  <span>Bài làm này chưa được AI chấm điểm. Bấm nút &quot;AI Chấm Bài Ngay&quot; ở góc trên để AI chấm và tạo nhận xét chi tiết.</span>
                </div>
              )}

              {/* Teacher Override Score & Extra Comment */}
              <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3">
                <div className="text-xs font-black text-slate-800 uppercase">
                  Hiệu Chỉnh Điểm & Lời Phê Của Giáo Viên (Tùy chọn)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-start">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Điểm giáo viên chốt (/ {selectedHomework.maxPoints})
                    </label>
                    <input
                      type="number"
                      step={0.25}
                      min={0}
                      max={selectedHomework.maxPoints}
                      value={overrideScoreInput}
                      onChange={(e) => setOverrideScoreInput(e.target.value)}
                      placeholder="Giữ nguyên điểm AI"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Lời phê bổ sung gửi học sinh
                    </label>
                    <textarea
                      rows={2}
                      value={extraCommentInput}
                      onChange={(e) => setExtraCommentInput(e.target.value)}
                      placeholder="Nhập nhận xét thêm của thầy/cô..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleSaveTeacherAdjustment}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Lưu Điểm & Lời Phê Giáo Viên</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
