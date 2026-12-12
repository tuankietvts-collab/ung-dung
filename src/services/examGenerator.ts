import { Exam, ExamMatrixData } from '../types/exam';
import { detectGradeFromFileName, detectTopicFromContent, getDefaultTopicForGrade } from './fileUploadService';
import { safeParseGeminiResponse } from './safeJsonParser';
import { buildStandardGdptExam, enforceExamTopicScope } from './standardExamFallback';
import { analyzeTopicScope } from './topicScope';

export interface PromptExamRequest {
  grade: string;
  subject?: string;
  topic: string;
  textbook: string;
  difficulty?: string;
  promptCustom?: string;
  part3Type?: 'short_answer' | 'essay';
  partsStructure?: '1_part' | '2_parts' | '3_parts' | '4_parts' | 'auto';
}

export interface MatrixExamRequest {
  grade: string;
  topic?: string;
  textbook?: string;
  matrix?: ExamMatrixData;
  part3Type?: 'short_answer' | 'essay';
  partsStructure?: '1_part' | '2_parts' | '3_parts' | '4_parts' | 'auto';
  matrixFileBase64?: string;
  matrixFileName?: string;
  matrixMimeType?: string;
  extractedText?: string;
}

export interface RecreateExamRequest {
  originalExam?: Exam;
  examFileBase64?: string;
  examFileName?: string;
  examFileMimeType?: string;
  grade?: string;
  topic?: string;
  textbook?: string;
  part3Type?: 'short_answer' | 'essay';
  partsStructure?: '1_part' | '2_parts' | '3_parts' | '4_parts' | 'auto';
  extractedText?: string;
}

/**
 * CƠ CHẾ 1: TẠO ĐỀ THEO YÊU CẦU (PROMPT)
 * Khi giáo viên chọn khối lớp, chương trình và gõ yêu cầu cụ thể (chủ đề, dạng bài).
 * Tự động dự phòng thông minh (Graceful fallback) khi triển khai trên Vercel hoặc mạng lỗi.
 */
export async function generateExamByPrompt(params: PromptExamRequest): Promise<Exam> {
  const effectiveGrade = params.grade || '11';
  const effectiveSubject = (params.subject || 'Toán học').trim() || 'Toán học';
  const isMathSubject = /^to[aá]n(\s*h[oọ]c)?$/i.test(effectiveSubject);
  let effectiveTopic = params.topic;

  // Safeguard against Grade 12 leakage when grade is 11 or 10 (for Math only)
  if (isMathSubject) {
    if (effectiveGrade === '11') {
      if (!effectiveTopic || effectiveTopic.includes('Lớp 12') || effectiveTopic.includes('Khảo sát') || effectiveTopic.includes('Tích phân')) {
        effectiveTopic = getDefaultTopicForGrade('11');
      }
    } else if (effectiveGrade === '10') {
      if (!effectiveTopic || effectiveTopic.includes('Lớp 12') || effectiveTopic.includes('Khảo sát') || effectiveTopic.includes('Tích phân')) {
        effectiveTopic = getDefaultTopicForGrade('10');
      }
    }
  } else if (!effectiveTopic) {
    effectiveTopic = `Ôn tập môn ${effectiveSubject} lớp ${effectiveGrade}`;
  }

  try {
    const response = await fetch('/api/generate-exam', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'prompt',
        grade: effectiveGrade,
        subject: effectiveSubject,
        topic: effectiveTopic,
        textbook: params.textbook || 'Kết Nối Tri Thức Với Cuộc Sống',
        difficulty: params.difficulty || `Đề ôn tập / kiểm tra chuẩn GDPT 2018 môn ${effectiveSubject} Lớp ${effectiveGrade}`,
        promptCustom: params.promptCustom || '',
        part3Type: params.part3Type || 'short_answer',
        partsStructure: params.partsStructure || '3_parts',
      }),
    });

    const rawText = await response.text();

    if (response.ok) {
      const data = safeParseGeminiResponse(rawText);
      const exam: Exam = data.exam || data;
      if (exam && Array.isArray(exam.multipleChoice) && exam.multipleChoice.length > 0) {
        exam.grade = effectiveGrade;
        exam.subject = effectiveSubject;
        if (isMathSubject) {
          if (effectiveGrade === '11') {
            if (exam.title.includes('LỚP 12') || exam.title.includes('Lớp 12')) {
              exam.title = exam.title.replace(/LỚP\s*12/gi, 'LỚP 11').replace(/Lớp\s*12/gi, 'Lớp 11');
            }
            if (!exam.title.toUpperCase().includes('LỚP 11')) {
              exam.title = `ĐỀ KIỂM TRA TOÁN LỚP 11 - ${(effectiveTopic || 'GDPT 2018').toUpperCase()}`;
            }
            if (!exam.examCode || exam.examCode.startsWith('TOAN12') || exam.examCode.startsWith('TOAN10')) {
              exam.examCode = `TOAN11-${Math.floor(100 + Math.random() * 900)}`;
            }
          } else if (effectiveGrade === '10') {
            if (exam.title.includes('LỚP 12') || exam.title.includes('Lớp 12')) {
              exam.title = exam.title.replace(/LỚP\s*12/gi, 'LỚP 10').replace(/Lớp\s*12/gi, 'Lớp 10');
            }
            if (!exam.examCode || exam.examCode.startsWith('TOAN12')) {
              exam.examCode = `TOAN10-${Math.floor(100 + Math.random() * 900)}`;
            }
          }
        }

        const rawExamObj: Exam = {
          ...exam,
          subject: effectiveSubject,
          id: `exam-${Date.now()}`,
          createdAt: new Date().toISOString().split('T')[0],
        };
        return isMathSubject
          ? enforceExamTopicScope(
              rawExamObj,
              {
                grade: effectiveGrade,
                topic: effectiveTopic,
                promptCustom: params.promptCustom,
              },
              {
                textbook: params.textbook,
                part3Type: params.part3Type,
                partsStructure: params.partsStructure,
              }
            )
          : rawExamObj;
      }
    }
  } catch (err: any) {
    console.warn('[ExamGenerator] Server /api/generate-exam unreachable or returned error, switching to standard GDPT engine:', err.message);
  }

  // Graceful fallback: Build a complete authentic standard exam
  return buildStandardGdptExam({
    grade: effectiveGrade,
    subject: effectiveSubject,
    topic: effectiveTopic,
    textbook: params.textbook,
    part3Type: params.part3Type,
    partsStructure: params.partsStructure,
    promptCustom: params.promptCustom,
  });
}

/**
 * CƠ CHẾ 2: TẠO ĐỀ THEO MA TRẬN
 * Khi tải lên file/ảnh ma trận (ví dụ: KTKG1_TOAN11.pdf), hệ thống tự động bóc tách đúng khối lớp
 * và bám sát tuyệt đối số lượng và dạng thức của ma trận để tạo đề.
 * ĐỒNG BỘ 100% KHỐI LỚP 11 VÀ LOẠI BỎ TRIỆT ĐỂ BẤT KỲ DẤU VẾT NÀO CỦA LỚP 12.
 * Tuyệt đối không bị gián đoạn hay báo lỗi NOT_FOUND khi chạy trên môi trường Vercel hoặc mạng yếu.
 */
export async function generateExamByMatrix(params: MatrixExamRequest): Promise<Exam> {
  const combinedRawText = params.extractedText || params.matrix?.rawMatrixText || '';
  // 1. Auto-detect grade from matrix, filename, or extracted text
  const detectedGrade = detectGradeFromFileName(
    params.matrixFileName || '',
    `${params.matrix?.topic || params.topic || ''} ${combinedRawText}`
  );
  const effectiveGrade: '10' | '11' | '12' = (
    params.matrix?.grade === '10' || params.matrix?.grade === '11' || params.matrix?.grade === '12'
      ? params.matrix.grade
      : params.matrixFileName
      ? detectedGrade
      : params.grade || detectedGrade || '11'
  ) as '10' | '11' | '12';
  const smartTopic = detectTopicFromContent(params.matrixFileName || '', combinedRawText, effectiveGrade);
  const scopePreview = analyzeTopicScope({
    grade: effectiveGrade,
    topic: params.topic || params.matrix?.topic,
    fileName: params.matrixFileName,
    extractedText: combinedRawText,
    detailedTopics: params.matrix?.detailedTopics,
    rawMatrixText: params.matrix?.rawMatrixText,
  });

  let effectiveTopic = params.topic || params.matrix?.topic;
  if (scopePreview.isSingleOrRestrictedScope && scopePreview.allowedModules.length > 0) {
    effectiveTopic = scopePreview.allowedTopicLabel;
  } else if (
    !effectiveTopic ||
    effectiveTopic.startsWith('Ma trận đề thi') ||
    effectiveTopic.startsWith('Ma trận bóc tách')
  ) {
    effectiveTopic = smartTopic;
  }

  // Strict check: only wipe genuinely leaked Grade 12-only topics when grade is 10/11
  if (effectiveGrade === '11' || effectiveGrade === '10') {
    const isGrade12Leaked =
      !effectiveTopic ||
      effectiveTopic.includes('Lớp 12') ||
      effectiveTopic.includes('LỚP 12') ||
      effectiveTopic.includes('Nguyên hàm') ||
      effectiveTopic.includes('Tích phân') ||
      effectiveTopic.includes('Oxyz');

    if (isGrade12Leaked) {
      effectiveTopic = getDefaultTopicForGrade(effectiveGrade);
    }
  }

  const effectivePartsStructure =
    params.partsStructure || params.matrix?.partsStructure || 'auto';
  const effectivePart3Type =
    params.part3Type || params.matrix?.part3Type || 'short_answer';

  try {
    const response = await fetch('/api/generate-exam', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'matrix',
        grade: effectiveGrade,
        topic: effectiveTopic,
        textbook: params.textbook || params.matrix?.textbook || 'Kết Nối Tri Thức Với Cuộc Sống',
        matrix: params.matrix,
        part3Type: effectivePart3Type,
        partsStructure: effectivePartsStructure,
        matrixFileBase64: params.matrixFileBase64,
        matrixFileName: params.matrixFileName,
        matrixMimeType: params.matrixMimeType || 'application/pdf',
        extractedText: params.extractedText || params.matrix?.rawMatrixText,
      }),
    });

    const rawText = await response.text();

    const isHtmlOrNotFound =
      rawText.trim().startsWith('<!DOCTYPE') ||
      rawText.trim().startsWith('<html') ||
      rawText.includes('NOT_FOUND') ||
      rawText.includes('could not be found');

    if (response.ok && !isHtmlOrNotFound) {
      const data = safeParseGeminiResponse(rawText);
      const exam: Exam = data.exam || data;

      const hasAnyQuestion =
        exam &&
        ((Array.isArray(exam.multipleChoice) && exam.multipleChoice.length > 0) ||
          (Array.isArray(exam.trueFalseQuestions) && exam.trueFalseQuestions.length > 0) ||
          (Array.isArray(exam.essays) && exam.essays.length > 0) ||
          (Array.isArray(exam.part3) && exam.part3.length > 0) ||
          (Array.isArray(exam.part4) && exam.part4.length > 0));

      if (hasAnyQuestion) {
        exam.grade = effectiveGrade;

        if (effectiveGrade === '11') {
          exam.title = (exam.title || '')
            .replace(/TOÁN\s*LỚP\s*12/gi, 'TOÁN LỚP 11')
            .replace(/LỚP\s*12/gi, 'LỚP 11')
            .replace(/Lớp\s*12/gi, 'Lớp 11');

          if (!exam.title.toUpperCase().includes('LỚP 11')) {
            exam.title = `ĐỀ KIỂM TRA TOÁN LỚP 11 - ${(effectiveTopic || 'MA TRẬN GDPT 2018').toUpperCase()}`;
          }

          if (!exam.examCode || exam.examCode.startsWith('TOAN12') || exam.examCode.startsWith('TOAN10') || exam.examCode.startsWith('SH-')) {
            exam.examCode = `TOAN11-${Math.floor(100 + Math.random() * 900)}`;
          }
        } else if (effectiveGrade === '10') {
          exam.title = (exam.title || '')
            .replace(/TOÁN\s*LỚP\s*12/gi, 'TOÁN LỚP 10')
            .replace(/LỚP\s*12/gi, 'LỚP 10')
            .replace(/Lớp\s*12/gi, 'Lớp 10');

          if (!exam.title.toUpperCase().includes('LỚP 10')) {
            exam.title = `ĐỀ KIỂM TRA TOÁN LỚP 10 - ${(effectiveTopic || 'MA TRẬN GDPT 2018').toUpperCase()}`;
          }

          if (!exam.examCode || exam.examCode.startsWith('TOAN12')) {
            exam.examCode = `TOAN10-${Math.floor(100 + Math.random() * 900)}`;
          }
        }

        const rawExamObj: Exam = {
          ...exam,
          id: `exam-${Date.now()}`,
          createdAt: new Date().toISOString().split('T')[0],
        };
        return enforceExamTopicScope(
          rawExamObj,
          {
            grade: effectiveGrade,
            topic: effectiveTopic,
            fileName: params.matrixFileName,
            extractedText: combinedRawText,
            detailedTopics: params.matrix?.detailedTopics,
            rawMatrixText: params.matrix?.rawMatrixText,
          },
          {
            textbook: params.textbook || params.matrix?.textbook,
            part3Type: effectivePart3Type,
            partsStructure: effectivePartsStructure,
            matrix: params.matrix,
          }
        );
      }
    }
  } catch (err: any) {
    console.warn('[ExamGenerator] Server /api/generate-exam failed, using resilient GDPT engine:', err.message);
  }

  // Resilient fallback: Instantly build authentic standard exam matching the matrix counts & structure
  console.log(`[ExamGenerator] Building resilient standard exam for Grade ${effectiveGrade} from matrix file: ${params.matrixFileName || 'Ma trận chuẩn'}`);
  return buildStandardGdptExam({
    grade: effectiveGrade,
    topic: effectiveTopic,
    textbook: params.textbook || params.matrix?.textbook,
    part3Type: effectivePart3Type,
    partsStructure: effectivePartsStructure,
    matrix: params.matrix,
    matrixFileName: params.matrixFileName,
    extractedText: combinedRawText,
  });
}

/**
 * CƠ CHẾ 3: TÁI TẠO ĐỀ (AI TÁI TẠO ĐỀ TƯƠNG TỰ)
 * Giữ nguyên khung cấu trúc kiến thức và độ khó của đề gốc hoặc bám sát đề cương tải lên.
 */
export async function recreateExamWithVariations(params: RecreateExamRequest): Promise<Exam> {
  const detectedG = detectGradeFromFileName(params.examFileName || '', params.extractedText || params.topic || '');
  const effectiveGrade = (params.grade || params.originalExam?.grade || detectedG || '11') as '10' | '11' | '12';
  const smartTopic =
    params.topic && !params.topic.startsWith('Tái tạo từ file')
      ? params.topic
      : params.originalExam
      ? `Tái tạo tương đương từ ${params.originalExam.title}`
      : detectTopicFromContent(params.examFileName || '', params.extractedText || '', effectiveGrade);

  try {
    const response = await fetch('/api/generate-exam', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'recreate',
        originalExam: params.originalExam,
        examFileBase64: params.examFileBase64,
        examFileName: params.examFileName,
        examFileMimeType: params.examFileMimeType,
        grade: effectiveGrade,
        topic: smartTopic,
        textbook: params.textbook || params.originalExam?.textbook || 'Kết Nối Tri Thức Với Cuộc Sống',
        part3Type: params.part3Type || params.originalExam?.part3Type || 'short_answer',
        partsStructure: params.partsStructure || '3_parts',
        extractedText: params.extractedText,
      }),
    });

    const rawText = await response.text();

    const isHtmlOrNotFound =
      rawText.trim().startsWith('<!DOCTYPE') ||
      rawText.trim().startsWith('<html') ||
      rawText.includes('NOT_FOUND') ||
      rawText.includes('could not be found');

    if (response.ok && !isHtmlOrNotFound) {
      const data = safeParseGeminiResponse(rawText);
      const exam: Exam = data.exam || data;

      if (exam && Array.isArray(exam.multipleChoice) && exam.multipleChoice.length > 0) {
        exam.grade = effectiveGrade;
        if (effectiveGrade === '11') {
          if (exam.title.includes('LỚP 12') || exam.title.includes('Lớp 12')) {
            exam.title = exam.title.replace(/LỚP\s*12/gi, 'LỚP 11').replace(/Lớp\s*12/gi, 'Lớp 11');
          }
          if (!exam.title.toUpperCase().includes('LỚP 11')) {
            exam.title = `ĐỀ THI TÁI TẠO TƯƠNG ĐƯƠNG LỚP 11 - ${(exam.topic || 'GDPT 2018').toUpperCase()}`;
          }
          if (!exam.examCode || exam.examCode.startsWith('TOAN12') || exam.examCode.startsWith('TAITAO12')) {
            exam.examCode = `TAITAO11-${Math.floor(100 + Math.random() * 900)}`;
          }
        }

        const rawExamObj: Exam = {
          ...exam,
          id: `exam-recreated-${Date.now()}`,
          createdAt: new Date().toISOString().split('T')[0],
        };
        return enforceExamTopicScope(
          rawExamObj,
          {
            grade: effectiveGrade,
            topic: params.originalExam ? params.originalExam.topic || smartTopic : smartTopic,
            fileName: params.examFileName,
            extractedText: params.extractedText,
          },
          {
            textbook: params.textbook || params.originalExam?.textbook,
            part3Type: params.part3Type || params.originalExam?.part3Type || 'short_answer',
            partsStructure: params.partsStructure,
          }
        );
      }
    }
  } catch (err: any) {
    console.warn('[ExamGenerator] Recreate API endpoint note:', err.message);
  }

  // Resilient generation: If originalExam is provided, generate genuine isomorphic variation directly!
  if (params.originalExam && (params.originalExam.multipleChoice?.length || params.originalExam.trueFalseQuestions?.length)) {
    try {
      const { generate45ExamVariants } = await import('./examPermuter');
      const randomCode = `TT${effectiveGrade}-${Math.floor(100 + Math.random() * 900)}`;
      const pkg = generate45ExamVariants(params.originalExam, [], {
        mode: 'numeric_variation',
        numVariants: 1,
      });
      if (pkg && pkg.variants.length > 0) {
        return {
          ...pkg.variants[0],
          id: `exam-recreated-${Date.now()}`,
          examCode: randomCode,
          title: `ĐỀ THI TÁI TẠO TƯƠNG ĐƯƠNG - ${params.originalExam.title.replace(/ĐỀ THI TÁI TẠO TƯƠNG ĐƯƠNG - /gi, '')}`,
          createdAt: new Date().toISOString().split('T')[0],
        };
      }
    } catch (permuteErr) {
      console.warn('Exam permutation fallback note:', permuteErr);
    }
  }

  // Resilient fallback with dynamic topic
  return buildStandardGdptExam({
    grade: effectiveGrade,
    topic: smartTopic,
    textbook: params.textbook || params.originalExam?.textbook,
    part3Type: params.part3Type || params.originalExam?.part3Type || 'short_answer',
    partsStructure: params.partsStructure,
    matrixFileName: params.examFileName,
    extractedText: params.extractedText,
  });
}
