import React, { useState, useMemo } from 'react';
import {
  BookOpen,
  Sparkles,
  Link2,
  ExternalLink,
  Search,
  PlusCircle,
  Play,
  Trash2,
  Copy,
  Check,
  X,
  Loader2,
  Layers,
  GraduationCap,
  FolderPlus,
  Globe,
  FileText,
  Filter
} from 'lucide-react';
import { AppUser, Exam, PracticeCategory, PracticeResource } from '../types/exam';
import { generateExamByPrompt } from '../services/examGenerator';

export const PRACTICE_SUBJECTS = [
  'Toán học',
  'Vật lí',
  'Hóa học',
  'Sinh học',
  'Ngữ văn',
  'Tiếng Anh',
  'Lịch sử',
  'Địa lí',
  'Tin học',
  'GDCD / KHTN',
];

export const PRACTICE_CATEGORIES: Array<{
  id: PracticeCategory;
  label: string;
  shortLabel: string;
  badgeClass: string;
}> = [
  {
    id: 'theo_bai',
    label: 'Ôn theo bài ở từng chương',
    shortLabel: 'Theo bài',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  {
    id: 'theo_chuong',
    label: 'Ôn tổng hợp theo chương',
    shortLabel: 'Theo chương',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  {
    id: 'giua_ky',
    label: 'Ôn thi Giữa kỳ',
    shortLabel: 'Giữa kỳ',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  {
    id: 'cuoi_ky',
    label: 'Ôn thi Cuối kỳ',
    shortLabel: 'Cuối kỳ',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
];

interface PracticeHubViewProps {
  currentUser: AppUser | null;
  savedExams: Exam[];
  practiceResources: PracticeResource[];
  onOpenPracticeExam: (exam: Exam) => void;
  onSavePracticeResource: (res: PracticeResource) => Promise<void>;
  onDeletePracticeResource: (id: string) => Promise<void>;
  onSaveGeneratedPracticeExam: (exam: Exam) => Promise<void>;
  showToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const PracticeHubView: React.FC<PracticeHubViewProps> = ({
  currentUser,
  savedExams,
  practiceResources,
  onOpenPracticeExam,
  onSavePracticeResource,
  onDeletePracticeResource,
  onSaveGeneratedPracticeExam,
  showToast,
}) => {
  const isTeacherOrAdmin = !currentUser || currentUser.role === 'teacher' || currentUser.role === 'admin';

  // Filters
  const [selectedSubject, setSelectedSubject] = useState<string>('ALL');
  const [selectedGrade, setSelectedGrade] = useState<string>('ALL');
  const [selectedCategory, setSelectedCategory] = useState<'ALL' | PracticeCategory>('ALL');
  const [selectedChapter, setSelectedChapter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // External link preview modal
  const [previewLinkResource, setPreviewLinkResource] = useState<PracticeResource | null>(null);

  // Modal 1: AI Generate Practice Exam
  const [isAiModalOpen, setIsAiModalOpen] = useState(false);
  const [aiSubject, setAiSubject] = useState('Toán học');
  const [aiGrade, setAiGrade] = useState('12');
  const [aiCategory, setAiCategory] = useState<PracticeCategory>('theo_bai');
  const [aiChapter, setAiChapter] = useState('');
  const [aiLesson, setAiLesson] = useState('');
  const [aiTextbook, setAiTextbook] = useState('Kết Nối Tri Thức Với Cuộc Sống');
  const [aiPartsStructure, setAiPartsStructure] = useState<'1_part' | '2_parts' | '3_parts' | '4_parts'>('3_parts');
  const [aiCustomPrompt, setAiCustomPrompt] = useState('');
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);

  // Modal 2: Pick from Saved Exams Bank
  const [isSyncExamModalOpen, setIsSyncExamModalOpen] = useState(false);
  const [syncExamId, setSyncExamId] = useState<string>('');
  const [syncSubject, setSyncSubject] = useState('Toán học');
  const [syncGrade, setSyncGrade] = useState('12');
  const [syncCategory, setSyncCategory] = useState<PracticeCategory>('theo_chuong');
  const [syncChapter, setSyncChapter] = useState('');
  const [syncLesson, setSyncLesson] = useState('');

  // Modal 3: External Link Integration
  const [isLinkModalOpen, setIsLinkModalOpen] = useState(false);
  const [linkTitle, setLinkTitle] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkPlatform, setLinkPlatform] = useState('Azota');
  const [linkSubject, setLinkSubject] = useState('Toán học');
  const [linkGrade, setLinkGrade] = useState('12');
  const [linkCategory, setLinkCategory] = useState<PracticeCategory>('theo_bai');
  const [linkChapter, setLinkChapter] = useState('');
  const [linkLesson, setLinkLesson] = useState('');
  const [linkDescription, setLinkDescription] = useState('');
  const [isSavingResource, setIsSavingResource] = useState(false);

  const notify = (msg: string, type: 'success' | 'error' | 'info' = 'success') => {
    if (showToast) showToast(msg, type);
  };

  // Combine saved PracticeResources + auto-inferred fallback entries for savedExams not yet wrapped if desired
  const mergedResources = useMemo(() => {
    const linkedExamIds = new Set(
      practiceResources.map((r) => r.linkedExamId).filter((id): id is string => !!id)
    );
    const wrappedExams: PracticeResource[] = savedExams
      .filter((ex) => !linkedExamIds.has(ex.id))
      .map((ex) => {
        const t = (ex.title || '').toLowerCase();
        const tp = (ex.topic || '').toLowerCase();
        let inferredCat: PracticeCategory = 'theo_chuong';
        if (/giữa\s*kỳ|gk1|gk2|giữa\s*học\s*kỳ/i.test(t + ' ' + tp)) {
          inferredCat = 'giua_ky';
        } else if (/cuối\s*kỳ|ck1|ck2|học\s*kỳ|tốt\s*nghiệp/i.test(t + ' ' + tp)) {
          inferredCat = 'cuoi_ky';
        } else if (/bài\s*\d+|tiết/i.test(t + ' ' + tp)) {
          inferredCat = 'theo_bai';
        }
        return {
          id: `auto_exam_${ex.id}`,
          title: ex.title,
          subject: ex.subject || 'Toán học',
          grade: String(ex.grade || '12'),
          category: inferredCat,
          chapterName: ex.topic || 'Tổng hợp từ Ngân hàng đề thi',
          sourceType: 'ai_exam',
          linkedExamId: ex.id,
          linkedExamCode: ex.examCode,
          description: `${ex.multipleChoice?.length || 0} TN • ${ex.trueFalseQuestions?.length || 0} Đ/S • ${ex.essays?.length || 0} TL • ${ex.durationMinutes || 45} phút`,
          createdBy: 'Từ mục Đề thi',
          createdAt: ex.createdAt || new Date().toISOString(),
        };
      });

    return [...practiceResources, ...wrappedExams];
  }, [practiceResources, savedExams]);

  const availableSubjects = useMemo(() => {
    const set = new Set<string>(PRACTICE_SUBJECTS);
    mergedResources.forEach((r) => {
      if (r.subject) set.add(r.subject);
    });
    return Array.from(set);
  }, [mergedResources]);

  const availableChapters = useMemo(() => {
    const set = new Set<string>();
    mergedResources.forEach((r) => {
      if (selectedSubject !== 'ALL' && r.subject !== selectedSubject) return;
      if (selectedGrade !== 'ALL' && r.grade !== selectedGrade) return;
      if (r.chapterName?.trim()) set.add(r.chapterName.trim());
    });
    return Array.from(set);
  }, [mergedResources, selectedSubject, selectedGrade]);

  const filteredResources = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mergedResources.filter((r) => {
      if (selectedSubject !== 'ALL' && r.subject !== selectedSubject) return false;
      if (selectedGrade !== 'ALL' && r.grade !== selectedGrade) return false;
      if (selectedCategory !== 'ALL' && r.category !== selectedCategory) return false;
      if (selectedChapter !== 'ALL' && (r.chapterName || '').trim() !== selectedChapter) return false;
      if (q) {
        const hay = `${r.title} ${r.subject} ${r.chapterName || ''} ${r.lessonName || ''} ${r.linkedExamCode || ''} ${r.externalPlatform || ''} ${r.description || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [mergedResources, selectedSubject, selectedGrade, selectedCategory, selectedChapter, searchQuery]);

  const handleGenerateAiPractice = async (e: React.FormEvent) => {
    e.preventDefault();
    const catObj = PRACTICE_CATEGORIES.find((c) => c.id === aiCategory);
    const composedTopic = [
      aiCategory === 'giua_ky' ? 'Ôn thi Giữa kỳ' : aiCategory === 'cuoi_ky' ? 'Ôn thi Cuối kỳ' : '',
      aiChapter.trim(),
      aiLesson.trim(),
    ]
      .filter(Boolean)
      .join(' - ') || `Ôn tập môn ${aiSubject} lớp ${aiGrade}`;

    setIsGeneratingAi(true);
    try {
      const generated = await generateExamByPrompt({
        grade: aiGrade,
        subject: aiSubject,
        topic: composedTopic,
        textbook: aiTextbook,
        partsStructure: aiPartsStructure,
        part3Type: 'short_answer',
        promptCustom:
          aiCustomPrompt.trim() ||
          `Tạo đề ôn tập ${catObj?.label || ''} môn ${aiSubject} lớp ${aiGrade}. Chương: ${aiChapter || 'Theo chương trình'}. Bài: ${aiLesson || 'Tổng hợp'}.`,
      });

      const savedExam: Exam = {
        ...generated,
        id: generated.id || `exam_${Date.now()}`,
        subject: aiSubject,
        grade: aiGrade,
        topic: composedTopic,
      };
      await onSaveGeneratedPracticeExam(savedExam);

      const newRes: PracticeResource = {
        id: `prac_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: savedExam.title,
        subject: aiSubject,
        grade: aiGrade,
        category: aiCategory,
        chapterName:
          aiChapter.trim() ||
          (aiCategory === 'giua_ky' ? 'Ôn thi Giữa kỳ' : aiCategory === 'cuoi_ky' ? 'Ôn thi Cuối kỳ' : 'Tổng hợp'),
        lessonName: aiLesson.trim() || undefined,
        sourceType: 'ai_exam',
        linkedExamId: savedExam.id,
        linkedExamCode: savedExam.examCode,
        description: `AI tạo chuẩn ${catObj?.shortLabel} • ${savedExam.multipleChoice?.length || 0} TN • ${savedExam.trueFalseQuestions?.length || 0} Đ/S • ${savedExam.essays?.length || 0} TL`,
        createdBy: currentUser?.fullName || currentUser?.username || 'AI / Giáo viên',
        createdAt: new Date().toISOString(),
      };
      await onSavePracticeResource(newRes);

      setIsAiModalOpen(false);
      setAiCustomPrompt('');
      setSelectedSubject(aiSubject);
      notify(`AI đã tạo thành công đề ôn tập [${savedExam.examCode}]!`);
    } catch (err: any) {
      notify(err?.message || 'Không thể tạo đề ôn tập lúc này.', 'error');
    } finally {
      setIsGeneratingAi(false);
    }
  };

  const handleConfirmSyncExam = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetExam = savedExams.find((ex) => ex.id === syncExamId) || savedExams[0];
    if (!targetExam) {
      notify('Chưa có đề thi nào trong Ngân hàng đề thi.', 'error');
      return;
    }

    setIsSavingResource(true);
    try {
      const newRes: PracticeResource = {
        id: `prac_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: targetExam.title,
        subject: syncSubject,
        grade: syncGrade,
        category: syncCategory,
        chapterName: syncChapter.trim() || targetExam.topic || 'Tổng hợp',
        lessonName: syncLesson.trim() || undefined,
        sourceType: 'ai_exam',
        linkedExamId: targetExam.id,
        linkedExamCode: targetExam.examCode,
        description: `${targetExam.multipleChoice?.length || 0} TN • ${targetExam.trueFalseQuestions?.length || 0} Đ/S • ${targetExam.essays?.length || 0} TL • ${targetExam.durationMinutes || 45} phút`,
        createdBy: currentUser?.fullName || currentUser?.username || 'Giáo viên',
        createdAt: new Date().toISOString(),
      };
      await onSavePracticeResource(newRes);
      setIsSyncExamModalOpen(false);
      notify(`Đã đưa đề [${targetExam.examCode}] vào Kho Đề Ôn Tập!`);
    } catch (err: any) {
      notify(err?.message || 'Lỗi khi lưu đề ôn tập', 'error');
    } finally {
      setIsSavingResource(false);
    }
  };

  const handleSaveExternalLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawUrl = linkUrl.trim();
    if (!linkTitle.trim() || !rawUrl) {
      notify('Vui lòng nhập tiêu đề và đường link đề ôn tập.', 'error');
      return;
    }
    const normalizedUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    try {
      new URL(normalizedUrl);
    } catch {
      notify('Đường link không đúng định dạng URL (ví dụ https://azota.vn/...).', 'error');
      return;
    }

    setIsSavingResource(true);
    try {
      const newRes: PracticeResource = {
        id: `prac_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: linkTitle.trim(),
        subject: linkSubject,
        grade: linkGrade,
        category: linkCategory,
        chapterName:
          linkChapter.trim() ||
          (linkCategory === 'giua_ky' ? 'Ôn thi Giữa kỳ' : linkCategory === 'cuoi_ky' ? 'Ôn thi Cuối kỳ' : 'Tổng hợp'),
        lessonName: linkLesson.trim() || undefined,
        sourceType: 'external_link',
        externalUrl: normalizedUrl,
        externalPlatform: linkPlatform,
        description: linkDescription.trim() || `Link tích hợp từ ${linkPlatform}`,
        createdBy: currentUser?.fullName || currentUser?.username || 'Giáo viên',
        createdAt: new Date().toISOString(),
      };
      await onSavePracticeResource(newRes);
      setIsLinkModalOpen(false);
      setLinkTitle('');
      setLinkUrl('');
      setLinkDescription('');
      setSelectedSubject(linkSubject);
      notify('Đã tích hợp link đề ôn tập vào hệ thống!');
    } catch (err: any) {
      notify(err?.message || 'Không thể lưu link đề ôn tập.', 'error');
    } finally {
      setIsSavingResource(false);
    }
  };

  const handleCopyResourceLink = (res: PracticeResource) => {
    const link =
      res.sourceType === 'external_link' && res.externalUrl
        ? res.externalUrl
        : `${window.location.origin}${window.location.pathname}?exam=${encodeURIComponent(res.linkedExamCode || res.linkedExamId || '')}`;
    navigator.clipboard.writeText(link);
    setCopiedId(res.id);
    notify('Đã sao chép đường dẫn đề ôn tập!');
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Top Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-6 rounded-3xl shadow-md relative overflow-hidden">
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-[11px] font-black uppercase tracking-wider text-sky-300">
              <GraduationCap className="w-3.5 h-3.5 text-amber-300" />
              <span>Kho Đề Ôn Tập Đa Môn Học • GDPT 2018</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black tracking-tight">
              Đề Ôn Tập Theo Bài, Theo Chương, Giữa Kỳ & Cuối Kỳ
            </h2>
            <p className="text-xs sm:text-sm text-indigo-100/90 leading-relaxed">
              Tổng hợp đề ôn tập các môn do AI tự động biên soạn, đồng bộ từ Ngân hàng đề thi hoặc tích hợp trực tiếp link luyện tập từ Azota, Google Forms, Quizizz, OLM, SHub.
            </p>
          </div>

          {isTeacherOrAdmin && (
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsAiModalOpen(true)}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-500 hover:from-indigo-600 hover:to-violet-600 text-white font-black text-xs flex items-center gap-2 shadow-md cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-amber-300" />
                <span>AI Tạo Đề Ôn Tập</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSyncExamId(savedExams[0]?.id || '');
                  setIsSyncExamModalOpen(true);
                }}
                className="px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/25 font-black text-xs flex items-center gap-2 cursor-pointer"
              >
                <FolderPlus className="w-4 h-4 text-emerald-300" />
                <span>Lấy Từ Mục Đề Thi</span>
              </button>

              <button
                type="button"
                onClick={() => setIsLinkModalOpen(true)}
                className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-black text-xs flex items-center gap-2 shadow-md cursor-pointer"
              >
                <Link2 className="w-4 h-4" />
                <span>Tích Hợp Link Ngoài</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Category Quick Tabs */}
      <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setSelectedCategory('ALL')}
            className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
              selectedCategory === 'ALL'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
            }`}
          >
            Tất cả ({mergedResources.length})
          </button>
          {PRACTICE_CATEGORIES.map((cat) => {
            const count = mergedResources.filter((r) => r.category === cat.id).length;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                  selectedCategory === cat.id
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                <span>{cat.label}</span>
                <span className="opacity-75">({count})</span>
              </button>
            );
          })}
        </div>

        {/* Multi-Subject Pills */}
        <div className="flex items-center gap-1.5 flex-wrap pt-2 border-t border-slate-100">
          <span className="text-[11px] font-black text-slate-500 uppercase mr-1 flex items-center gap-1">
            <Filter className="w-3.5 h-3.5" /> Môn học:
          </span>
          <button
            type="button"
            onClick={() => {
              setSelectedSubject('ALL');
              setSelectedChapter('ALL');
            }}
            className={`px-3 py-1 rounded-full text-xs font-bold border transition-all cursor-pointer ${
              selectedSubject === 'ALL'
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300'
            }`}
          >
            Tất cả môn
          </button>
          {availableSubjects.map((subj) => (
            <button
              key={subj}
              type="button"
              onClick={() => {
                setSelectedSubject(subj);
                setSelectedChapter('ALL');
              }}
              className={`px-3 py-1 rounded-full text-xs font-bold border transition-all cursor-pointer ${
                selectedSubject === subj
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300'
              }`}
            >
              {subj}
            </button>
          ))}
        </div>

        {/* Grade + Chapter + Search Controls */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-1">
          <div className="md:col-span-2">
            <select
              value={selectedGrade}
              onChange={(e) => setSelectedGrade(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
            >
              <option value="ALL">Tất cả khối lớp</option>
              <option value="12">Lớp 12</option>
              <option value="11">Lớp 11</option>
              <option value="10">Lớp 10</option>
              <option value="9">Lớp 9</option>
              <option value="8">Lớp 8</option>
              <option value="7">Lớp 7</option>
              <option value="6">Lớp 6</option>
            </select>
          </div>

          <div className="md:col-span-4">
            <select
              value={selectedChapter}
              onChange={(e) => setSelectedChapter(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
            >
              <option value="ALL">Tất cả chương / chuyên đề ({availableChapters.length})</option>
              {availableChapters.map((ch) => (
                <option key={ch} value={ch}>
                  {ch}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-6 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm tên đề ôn tập, tên bài học, chương, mã đề hoặc Azota/Quizizz..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-indigo-500 outline-none"
            />
          </div>
        </div>
      </div>

      {/* Practice Cards Grid */}
      {filteredResources.length === 0 ? (
        <div className="bg-white p-12 rounded-3xl border-2 border-dashed border-slate-200 text-center space-y-3">
          <BookOpen className="w-10 h-10 text-slate-300 mx-auto" />
          <h3 className="text-base font-black text-slate-800">
            Chưa có đề ôn tập nào khớp bộ lọc hiện tại
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {isTeacherOrAdmin
              ? 'Thầy/Cô có thể bấm "AI Tạo Đề Ôn Tập" cho bất kỳ môn nào, "Lấy Từ Mục Đề Thi", hoặc "Tích Hợp Link Ngoài" (Azota, Quizizz, Google Forms...).'
              : 'Thử bỏ bớt bộ lọc môn học/chương để xem thêm các đề ôn tập khác nhé!'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredResources.map((res) => {
            const catMeta = PRACTICE_CATEGORIES.find((c) => c.id === res.category) || PRACTICE_CATEGORIES[1];
            const isExplicitSaved = !res.id.startsWith('auto_exam_');
            const linkedExam = res.linkedExamId
              ? savedExams.find((ex) => ex.id === res.linkedExamId)
              : res.linkedExamCode
              ? savedExams.find((ex) => ex.examCode === res.linkedExamCode)
              : undefined;

            return (
              <div
                key={res.id}
                className="bg-white rounded-3xl border-2 border-slate-200/90 hover:border-indigo-400 hover:shadow-md transition-all p-5 flex flex-col justify-between space-y-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-indigo-600 text-white">
                        {res.subject} • Lớp {res.grade}
                      </span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${catMeta.badgeClass}`}>
                        {catMeta.shortLabel}
                      </span>
                    </div>

                    {isTeacherOrAdmin && isExplicitSaved && (
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeletePracticeResource(res.id);
                          notify('Đã gỡ đề ôn tập khỏi danh sách.');
                        }}
                        className="p-1 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer"
                        title="Xóa khỏi Kho Đề Ôn Tập"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div>
                    <h3 className="font-black text-slate-900 text-sm sm:text-base line-clamp-2">
                      {res.title}
                    </h3>
                    {(res.chapterName || res.lessonName) && (
                      <div className="text-[11px] text-indigo-700 font-bold mt-1 flex items-center gap-1 flex-wrap">
                        <Layers className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {[res.chapterName, res.lessonName].filter(Boolean).join(' • ')}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap text-[11px]">
                    {res.sourceType === 'external_link' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold">
                        <Globe className="w-3 h-3" />
                        <span>Link ngoài: {res.externalPlatform || 'Web'}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-violet-50 text-violet-800 border border-violet-200 font-bold">
                        <Sparkles className="w-3 h-3" />
                        <span>{res.linkedExamCode || 'Đề trực tiếp'}</span>
                      </span>
                    )}
                  </div>

                  {res.description && (
                    <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">
                      {res.description}
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center gap-2">
                  {res.sourceType === 'external_link' && res.externalUrl ? (
                    <button
                      type="button"
                      onClick={() => setPreviewLinkResource(res)}
                      className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Mở Đề Ôn Tập</span>
                    </button>
                  ) : linkedExam ? (
                    <button
                      type="button"
                      onClick={() => onOpenPracticeExam(linkedExam)}
                      className="flex-1 py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Làm Đề Ôn Tập</span>
                    </button>
                  ) : (
                    <span className="flex-1 py-2 px-3 rounded-xl bg-slate-100 text-slate-500 font-bold text-[11px] text-center">
                      Đề thi đã xóa khỏi Ngân hàng
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => handleCopyResourceLink(res)}
                    className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                    title="Sao chép đường link"
                  >
                    {copiedId === res.id ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL 1: AI Generate Multi-Subject Practice Exam */}
      {isAiModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-200">
            <div className="p-5 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white z-10">
              <div>
                <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-indigo-600" />
                  <span>AI Tự Động Tạo Đề Ôn Tập Đa Môn</span>
                </h3>
                <p className="text-xs text-slate-500">
                  Sinh đề theo bài ở từng chương, tổng hợp chương, giữa kỳ hoặc cuối kỳ
                </p>
              </div>
              <button
                type="button"
                onClick={() => !isGeneratingAi && setIsAiModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleGenerateAiPractice} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-black text-slate-700 mb-1">Môn học *</label>
                  <select
                    value={aiSubject}
                    onChange={(e) => setAiSubject(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-bold bg-white"
                  >
                    {PRACTICE_SUBJECTS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-black text-slate-700 mb-1">Khối lớp *</label>
                  <select
                    value={aiGrade}
                    onChange={(e) => setAiGrade(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-bold bg-white"
                  >
                    <option value="12">Lớp 12</option>
                    <option value="11">Lớp 11</option>
                    <option value="10">Lớp 10</option>
                    <option value="9">Lớp 9</option>
                    <option value="8">Lớp 8</option>
                    <option value="7">Lớp 7</option>
                    <option value="6">Lớp 6</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-black text-slate-700 mb-1">Phân loại đề ôn tập *</label>
                  <select
                    value={aiCategory}
                    onChange={(e) => setAiCategory(e.target.value as PracticeCategory)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-bold bg-white"
                  >
                    {PRACTICE_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-black text-slate-700 mb-1">Cấu trúc số phần</label>
                  <select
                    value={aiPartsStructure}
                    onChange={(e) => setAiPartsStructure(e.target.value as any)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-bold bg-white"
                  >
                    <option value="1_part">1 Phần (Trắc nghiệm 4 lựa chọn)</option>
                    <option value="2_parts">2 Phần (TN 4 lựa chọn + Trả lời ngắn)</option>
                    <option value="3_parts">3 Phần (Chuẩn GDPT 2018)</option>
                    <option value="4_parts">4 Phần (Đủ TN + Đ/S + TL ngắn + Tự luận)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-black text-slate-700 mb-1">
                    Tên Chương / Chuyên đề
                  </label>
                  <input
                    type="text"
                    value={aiChapter}
                    onChange={(e) => setAiChapter(e.target.value)}
                    placeholder="Ví dụ: Chương 1 - Ứng dụng đạo hàm"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-black text-slate-700 mb-1">
                    Tên Bài học (nếu ôn theo bài)
                  </label>
                  <input
                    type="text"
                    value={aiLesson}
                    onChange={(e) => setAiLesson(e.target.value)}
                    placeholder="Ví dụ: Bài 2 - Giá trị lớn nhất, nhỏ nhất"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-black text-slate-700 mb-1">Bộ sách giáo khoa</label>
                <select
                  value={aiTextbook}
                  onChange={(e) => setAiTextbook(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                >
                  <option value="Kết Nối Tri Thức Với Cuộc Sống">Kết Nối Tri Thức Với Cuộc Sống</option>
                  <option value="Cánh Diều">Cánh Diều</option>
                  <option value="Chân Trời Sáng Tạo">Chân Trời Sáng Tạo</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-black text-slate-700 mb-1">
                  Yêu cầu chi tiết thêm cho AI (tùy chọn)
                </label>
                <textarea
                  rows={3}
                  value={aiCustomPrompt}
                  onChange={(e) => setAiCustomPrompt(e.target.value)}
                  placeholder="Ví dụ: Tập trung dạng bài thực tế, mức độ nhận biết - thông hiểu, bám sát đề cương ôn thi giữa kỳ..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={isGeneratingAi}
                  onClick={() => setIsAiModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isGeneratingAi}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isGeneratingAi ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>AI đang soạn đề...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4 text-amber-300" />
                      <span>Tạo Đề Ôn Tập Ngay</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: Pick Exam from Ngân Hàng Đề Thi */}
      {isSyncExamModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-indigo-600" />
                  <span>Gắn Đề Từ Mục Quản Lý Đề Thi</span>
                </h3>
                <p className="text-xs text-slate-500">Phân loại đề thi có sẵn theo môn, chương, bài để học sinh ôn tập</p>
              </div>
              <button
                type="button"
                onClick={() => setIsSyncExamModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmSyncExam} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-black text-slate-700 mb-1">Chọn đề thi trong Ngân hàng *</label>
                <select
                  value={syncExamId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSyncExamId(id);
                    const ex = savedExams.find((item) => item.id === id);
                    if (ex) {
                      setSyncGrade(String(ex.grade || '12'));
                      if (ex.subject) setSyncSubject(ex.subject);
                      if (ex.topic) setSyncChapter(ex.topic);
                    }
                  }}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-bold bg-white"
                >
                  {savedExams.length === 0 ? (
                    <option value="">Chưa có đề nào trong Ngân hàng</option>
                  ) : (
                    savedExams.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        [{ex.examCode}] {ex.title} (Lớp {ex.grade})
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-black text-slate-700 mb-1">Môn học</label>
                  <select
                    value={syncSubject}
                    onChange={(e) => setSyncSubject(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
                  >
                    {PRACTICE_SUBJECTS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-black text-slate-700 mb-1">Khối lớp</label>
                  <input
                    type="text"
                    value={syncGrade}
                    onChange={(e) => setSyncGrade(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-black text-slate-700 mb-1">Phân loại</label>
                <select
                  value={syncCategory}
                  onChange={(e) => setSyncCategory(e.target.value as PracticeCategory)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
                >
                  {PRACTICE_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-black text-slate-700 mb-1">Chương</label>
                  <input
                    type="text"
                    value={syncChapter}
                    onChange={(e) => setSyncChapter(e.target.value)}
                    placeholder="Tên chương..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-black text-slate-700 mb-1">Bài học</label>
                  <input
                    type="text"
                    value={syncLesson}
                    onChange={(e) => setSyncLesson(e.target.value)}
                    placeholder="Tên bài..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsSyncExamModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSavingResource || savedExams.length === 0}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black cursor-pointer disabled:opacity-50"
                >
                  Lưu Vào Đề Ôn Tập
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: Integrate External Link */}
      {isLinkModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-200">
            <div className="p-5 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white">
              <div>
                <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-emerald-600" />
                  <span>Tích Hợp Link Đề Từ Ứng Dụng Khác</span>
                </h3>
                <p className="text-xs text-slate-500">Hỗ trợ Azota, Google Forms, Quizizz, OLM, SHub Classroom...</p>
              </div>
              <button
                type="button"
                onClick={() => setIsLinkModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveExternalLink} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-black text-slate-700 mb-1">Tiêu đề đề ôn tập *</label>
                <input
                  type="text"
                  required
                  value={linkTitle}
                  onChange={(e) => setLinkTitle(e.target.value)}
                  placeholder="Ví dụ: Đề ôn tập Giữa kỳ I Vật lí 12 - Dao động cơ"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-black text-slate-700 mb-1">Đường link URL từ ứng dụng khác *</label>
                <input
                  type="url"
                  required
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="https://azota.vn/de-thi/... hoặc https://forms.gle/..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-black text-slate-700 mb-1">Ứng dụng</label>
                  <select
                    value={linkPlatform}
                    onChange={(e) => setLinkPlatform(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
                  >
                    <option value="Azota">Azota</option>
                    <option value="Google Forms">Google Forms</option>
                    <option value="Quizizz">Quizizz</option>
                    <option value="SHub">SHub Classroom</option>
                    <option value="OLM">OLM.vn</option>
                    <option value="Khác">Ứng dụng khác</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-black text-slate-700 mb-1">Môn học</label>
                  <select
                    value={linkSubject}
                    onChange={(e) => setLinkSubject(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
                  >
                    {PRACTICE_SUBJECTS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-black text-slate-700 mb-1">Khối lớp</label>
                  <select
                    value={linkGrade}
                    onChange={(e) => setLinkGrade(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
                  >
                    <option value="12">Lớp 12</option>
                    <option value="11">Lớp 11</option>
                    <option value="10">Lớp 10</option>
                    <option value="9">Lớp 9</option>
                    <option value="8">Lớp 8</option>
                    <option value="7">Lớp 7</option>
                    <option value="6">Lớp 6</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-black text-slate-700 mb-1">Phân loại</label>
                <select
                  value={linkCategory}
                  onChange={(e) => setLinkCategory(e.target.value as PracticeCategory)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
                >
                  {PRACTICE_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-black text-slate-700 mb-1">Chương</label>
                  <input
                    type="text"
                    value={linkChapter}
                    onChange={(e) => setLinkChapter(e.target.value)}
                    placeholder="Tên chương..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-black text-slate-700 mb-1">Bài học</label>
                  <input
                    type="text"
                    value={linkLesson}
                    onChange={(e) => setLinkLesson(e.target.value)}
                    placeholder="Tên bài..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-black text-slate-700 mb-1">Ghi chú / Hướng dẫn</label>
                <input
                  type="text"
                  value={linkDescription}
                  onChange={(e) => setLinkDescription(e.target.value)}
                  placeholder="Ví dụ: Gồm 40 câu trắc nghiệm có đáp án sau khi nộp"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsLinkModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSavingResource}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black cursor-pointer disabled:opacity-50"
                >
                  {isSavingResource ? 'Đang lưu...' : 'Tích Hợp Link Vào Kho Đề'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: Safe In-App Preview / Open External Link (No window.open) */}
      {previewLinkResource && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-4xl w-full h-[85vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-3 flex-wrap bg-slate-50">
              <div className="min-w-0">
                <div className="text-[11px] font-black text-emerald-700 uppercase">
                  {previewLinkResource.externalPlatform || 'Link Ôn Tập Ngoài'} • {previewLinkResource.subject}
                </div>
                <h3 className="text-sm font-black text-slate-900 truncate">
                  {previewLinkResource.title}
                </h3>
              </div>

              <div className="flex items-center gap-2">
                <a
                  href={previewLinkResource.externalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black inline-flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Mở Trong Tab Mới</span>
                </a>
                <button
                  type="button"
                  onClick={() => handleCopyResourceLink(previewLinkResource)}
                  className="px-3 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-xs font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Chép Link</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewLinkResource(null)}
                  className="p-2 rounded-xl text-slate-500 hover:bg-slate-200 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-[11px] text-amber-900">
              Nếu trang đích ({previewLinkResource.externalPlatform || 'bên thứ ba'}) chặn nhúng trực tiếp trong khung, thầy/cô hoặc học sinh hãy bấm <b>&quot;Mở Trong Tab Mới&quot;</b> ở góc phải phía trên.
            </div>

            <iframe
              src={previewLinkResource.externalUrl}
              title={previewLinkResource.title}
              className="flex-1 w-full bg-white"
              sandbox="allow-same-origin allow-scripts allow-forms allow-popups"
            />
          </div>
        </div>
      )}
    </div>
  );
};
