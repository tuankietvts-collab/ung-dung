import React, { useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Sparkles,
  Award,
  ThumbsUp,
  AlertTriangle,
  Lightbulb,
  FileText,
  ChevronDown,
  ChevronUp,
  MessageSquare,
  Mail,
  Copy,
  Check
} from 'lucide-react';
import { HomeworkAssignment, HomeworkSubmission } from '../types/exam';
import { MathRenderer } from './MathRenderer';

export function buildHomeworkEmailFeedbackText(
  hw: HomeworkAssignment | null | undefined,
  sub: HomeworkSubmission
): { subject: string; body: string } {
  const ai = sub.aiGrading;
  const finalScore = sub.teacherScoreOverride !== undefined ? sub.teacherScoreOverride : ai?.totalScore;
  const maxPoints = ai?.maxPoints || hw?.maxPoints || 10;
  const hwTitle = hw?.title || sub.homeworkTitle || 'Bài tập về nhà';

  const subject = `[EduMath AI] Kết quả & Nhận xét bài làm: ${hwTitle} - ${sub.studentName} (${sub.studentClass})`;

  const lines: string[] = [
    `Kính gửi em ${sub.studentName} (Lớp ${sub.studentClass}),`,
    ``,
    `Thầy/Cô gửi kết quả chấm bài tập về nhà / bài kiểm tra: "${hwTitle}"`,
    `--------------------------------------------------`,
    `• Điểm số đạt được: ${finalScore !== undefined ? `${finalScore} / ${maxPoints} điểm` : 'Đang cập nhật'}`,
    `• Hình thức nộp: ${sub.submissionChannel === 'email_submission' ? 'Nộp file qua Email' : 'Nộp trực tiếp trên ứng dụng'}`,
    `• Thời gian nộp: ${sub.submittedAt ? new Date(sub.submittedAt).toLocaleString('vi-VN') : ''}`,
    ``,
  ];

  if (ai) {
    lines.push(`NHẬN XÉT CHI TIẾT CỦA AI & GIÁO VIÊN:`);
    lines.push(ai.detailedFeedback || '');
    lines.push(``);

    if (ai.itemEvaluations && ai.itemEvaluations.length > 0) {
      lines.push(`ĐÁNH GIÁ TỪNG PHẦN / TỪNG CÂU:`);
      ai.itemEvaluations.forEach((it, idx) => {
        lines.push(`${idx + 1}. ${it.itemTitle}: ${it.awardedPoints}/${it.maxPoints} điểm — ${it.comment}`);
      });
      lines.push(``);
    }

    if (ai.strengths && ai.strengths.length > 0) {
      lines.push(`ĐIỂM MẠNH:`);
      ai.strengths.forEach((s) => lines.push(`+ ${s}`));
      lines.push(``);
    }

    if (ai.weaknesses && ai.weaknesses.length > 0) {
      lines.push(`ĐIỂM CẦN KHẮC PHỤC:`);
      ai.weaknesses.forEach((w) => lines.push(`- ${w}`));
      lines.push(``);
    }

    if (ai.improvementSuggestions && ai.improvementSuggestions.length > 0) {
      lines.push(`GỢI Ý ÔN TẬP:`);
      ai.improvementSuggestions.forEach((g) => lines.push(`* ${g}`));
      lines.push(``);
    }
  }

  if (sub.teacherExtraComment) {
    lines.push(`LỜI PHÊ BỔ SUNG CỦA GIÁO VIÊN:`);
    lines.push(sub.teacherExtraComment);
    lines.push(``);
  }

  lines.push(`Trân trọng,`);
  lines.push(hw?.teacherName || 'Giáo viên bộ môn Toán');

  return { subject, body: lines.join('\n') };
}

interface HomeworkFeedbackCardProps {
  homework?: HomeworkAssignment | null;
  submission: HomeworkSubmission;
  isTeacherView?: boolean;
  onEmailFeedbackSent?: (submission: HomeworkSubmission) => void;
}

export const HomeworkFeedbackCard: React.FC<HomeworkFeedbackCardProps> = ({
  homework,
  submission,
  isTeacherView = false,
  onEmailFeedbackSent,
}) => {
  const [showOcr, setShowOcr] = useState(false);
  const [copied, setCopied] = useState(false);

  const ai = submission.aiGrading;
  if (!ai) return null;

  const finalScore =
    submission.teacherScoreOverride !== undefined
      ? submission.teacherScoreOverride
      : ai.totalScore;
  const maxPoints = ai.maxPoints || homework?.maxPoints || 10;
  const ratio = maxPoints > 0 ? finalScore / maxPoints : 0;

  let badgeText = 'Cần cố gắng';
  let badgeClass = 'bg-rose-100 text-rose-800 border-rose-200';
  if (ratio >= 0.85) {
    badgeText = 'Xuất sắc';
    badgeClass = 'bg-emerald-100 text-emerald-800 border-emerald-200';
  } else if (ratio >= 0.7) {
    badgeText = 'Khá / Giỏi';
    badgeClass = 'bg-sky-100 text-sky-800 border-sky-200';
  } else if (ratio >= 0.5) {
    badgeText = 'Đạt yêu cầu';
    badgeClass = 'bg-amber-100 text-amber-800 border-amber-200';
  }

  const handleCopyFeedback = () => {
    const { subject, body } = buildHomeworkEmailFeedbackText(homework, submission);
    navigator.clipboard.writeText(`${subject}\n\n${body}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
  };

  const handleOpenMailtoFeedback = () => {
    const { subject, body } = buildHomeworkEmailFeedbackText(homework, submission);
    const targetEmail = submission.studentEmail?.trim() || '';
    const mailtoUrl = `mailto:${encodeURIComponent(targetEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.slice(0, 1800))}`;
    window.location.href = mailtoUrl;
    if (onEmailFeedbackSent) {
      onEmailFeedbackSent({
        ...submission,
        feedbackEmailSentAt: new Date().toISOString(),
      });
    }
  };

  return (
    <div className="bg-white rounded-2xl border-2 border-indigo-200/80 shadow-sm overflow-hidden space-y-0">
      {/* Header Score Summary */}
      <div className="p-4 sm:p-5 bg-gradient-to-r from-indigo-50 via-sky-50 to-emerald-50 border-b border-indigo-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-black bg-indigo-600 text-white">
              <Sparkles className="w-3 h-3 text-amber-300" />
              <span>Kết Quả Chấm AI</span>
            </span>
            <span className={`px-2.5 py-0.5 rounded-md text-[11px] font-black border ${badgeClass}`}>
              {badgeText}
            </span>
            {submission.teacherScoreOverride !== undefined && (
              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                GV đã hiệu chỉnh điểm (AI gốc: {ai.totalScore}đ)
              </span>
            )}
          </div>
          <h4 className="text-sm font-black text-slate-900">
            {submission.studentName} {submission.studentClass ? `• Lớp ${submission.studentClass}` : ''}
          </h4>
          {ai.detectedStudentName && ai.detectedStudentName !== submission.studentName && (
            <p className="text-[11px] text-slate-600">
              Tên đọc được trên giấy bài làm: <b>{ai.detectedStudentName}</b>
            </p>
          )}
        </div>

        <div className="flex items-center gap-3">
          <div className="px-4 py-2 rounded-2xl bg-white border-2 border-indigo-200 shadow-2xs text-center min-w-[110px]">
            <div className="text-[10px] font-bold uppercase text-slate-500">Tổng điểm</div>
            <div className="text-2xl font-black text-indigo-700 leading-tight">
              {finalScore} <span className="text-xs font-bold text-slate-400">/ {maxPoints}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="p-4 sm:p-5 space-y-4">
        {/* Detailed Pedagogical Feedback */}
        <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200/80 space-y-1.5">
          <div className="text-xs font-black text-indigo-900 flex items-center gap-1.5">
            <Award className="w-4 h-4 text-indigo-600 shrink-0" />
            <span>Nhận Xét Chi Tiết Từ AI:</span>
          </div>
          <div className="text-xs sm:text-sm text-slate-800 leading-relaxed">
            <MathRenderer content={ai.detailedFeedback || ''} />
          </div>
        </div>

        {/* Teacher Extra Comment */}
        {submission.teacherExtraComment && (
          <div className="p-4 rounded-2xl bg-emerald-50/80 border border-emerald-200 space-y-1.5">
            <div className="text-xs font-black text-emerald-900 flex items-center gap-1.5">
              <MessageSquare className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Lời Phê Bổ Sung Của Giáo Viên:</span>
            </div>
            <div className="text-xs sm:text-sm text-emerald-950 leading-relaxed">
              <MathRenderer content={submission.teacherExtraComment} />
            </div>
          </div>
        )}

        {/* Item-by-Item Evaluation */}
        {ai.itemEvaluations && ai.itemEvaluations.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs font-black text-slate-800 uppercase tracking-wide">
              Chi Tiết Chấm Điểm Từng Câu / Từng Bước
            </div>
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-2xl overflow-hidden">
              {ai.itemEvaluations.map((item, idx) => (
                <div key={idx} className="p-3 bg-white hover:bg-slate-50/70 transition-colors space-y-1">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2 text-xs font-bold text-slate-900">
                      {item.isCorrect ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                      )}
                      <MathRenderer content={item.itemTitle} />
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-black shrink-0 ${
                        item.isCorrect
                          ? 'bg-emerald-100 text-emerald-800'
                          : item.awardedPoints > 0
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {item.awardedPoints} / {item.maxPoints} đ
                    </span>
                  </div>
                  {item.comment && (
                    <div className="pl-6 text-xs text-slate-600 leading-relaxed">
                      <MathRenderer content={item.comment} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Strengths, Weaknesses, Improvement Suggestions */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {ai.strengths && ai.strengths.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-1.5">
              <div className="text-xs font-black text-emerald-900 flex items-center gap-1.5">
                <ThumbsUp className="w-3.5 h-3.5 text-emerald-600" />
                <span>Điểm Mạnh</span>
              </div>
              <ul className="space-y-1 text-xs text-emerald-900">
                {ai.strengths.map((s, idx) => (
                  <li key={idx} className="flex items-start gap-1.5">
                    <span className="font-bold">+</span>
                    <div className="flex-1"><MathRenderer content={s} /></div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {ai.weaknesses && ai.weaknesses.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-rose-50/70 border border-rose-200 space-y-1.5">
              <div className="text-xs font-black text-rose-900 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                <span>Điểm Cần Khắc Phục</span>
              </div>
              <ul className="space-y-1 text-xs text-rose-900">
                {ai.weaknesses.map((w, idx) => (
                  <li key={idx} className="flex items-start gap-1.5">
                    <span className="font-bold">•</span>
                    <div className="flex-1"><MathRenderer content={w} /></div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {ai.improvementSuggestions && ai.improvementSuggestions.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-1.5">
              <div className="text-xs font-black text-amber-900 flex items-center gap-1.5">
                <Lightbulb className="w-3.5 h-3.5 text-amber-600" />
                <span>Hướng Dẫn Ôn Tập</span>
              </div>
              <ul className="space-y-1 text-xs text-amber-900">
                {ai.improvementSuggestions.map((g, idx) => (
                  <li key={idx} className="flex items-start gap-1.5">
                    <span className="font-bold">→</span>
                    <div className="flex-1"><MathRenderer content={g} /></div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Collapsible OCR Transcription */}
        {ai.ocrTranscription && (
          <div className="border border-slate-200 rounded-2xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowOcr(!showOcr)}
              className="w-full px-4 py-2.5 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 flex items-center justify-between cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <FileText className="w-3.5 h-3.5 text-slate-500" />
                <span>Nội dung AI đọc được từ ảnh bài làm (OCR)</span>
              </span>
              {showOcr ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
            {showOcr && (
              <div className="p-3.5 bg-white text-xs text-slate-700 whitespace-pre-wrap leading-relaxed border-t border-slate-200">
                <MathRenderer content={ai.ocrTranscription} />
              </div>
            )}
          </div>
        )}

        {/* Email / Copy Feedback Actions */}
        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
          <div className="text-[11px] text-slate-500">
            Chấm lúc: {ai.gradedAt ? new Date(ai.gradedAt).toLocaleString('vi-VN') : 'Vừa xong'}
            {submission.feedbackEmailSentAt && (
              <span className="ml-2 text-emerald-700 font-bold">
                • Đã mở Mail gửi phản hồi ({new Date(submission.feedbackEmailSentAt).toLocaleTimeString('vi-VN')})
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyFeedback}
              className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Đã Sao Chép' : 'Sao Chép Nhận Xét'}</span>
            </button>

            {isTeacherView && (
              <button
                type="button"
                onClick={handleOpenMailtoFeedback}
                className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Gửi Kết Quả & Nhận Xét Qua Mail</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
