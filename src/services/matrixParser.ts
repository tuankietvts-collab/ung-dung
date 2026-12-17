import { ExamMatrixData } from '../types/exam';
import { detectGradeFromFileName, detectTopicFromContent, getDefaultTopicForGrade, prepareMatrixUploadPayload } from './fileUploadService';
import { safeParseGeminiResponse } from './safeJsonParser';
import { analyzeTopicScope } from './topicScope';

/**
 * Creates a default standard GDPT 2018 matrix tailored to the specific grade (10, 11, or 12).
 * Eliminates any hardcoded Grade 12 default!
 */
export function createDefaultMatrixForGrade(grade: '10' | '11' | '12' = '11', customTopic?: string): ExamMatrixData {
  const topic = customTopic || getDefaultTopicForGrade(grade);

  return {
    topic,
    grade,
    durationMinutes: 45,
    totalPoints: 10.0,
    textbook: 'Kết Nối Tri Thức Với Cuộc Sống',
    part1: {
      title: 'Phần I: TN nhiều lựa chọn (4 phương án)',
      nhanBiet: 6,
      thongHieu: 4,
      vanDung: 2,
      vanDungCao: 0,
      totalQuestions: 12,
      points: 3.0,
    },
    part2: {
      title: 'Phần II: TN Đúng / Sai',
      nhanBiet: 2,
      thongHieu: 1,
      vanDung: 1,
      vanDungCao: 0,
      totalQuestions: 4,
      points: 4.0,
    },
    part3: {
      title: 'Phần III: Tự luận / Trả lời ngắn',
      nhanBiet: 0,
      thongHieu: 1,
      vanDung: 1,
      vanDungCao: 0,
      totalQuestions: 2,
      points: 3.0,
    },
    rawSummary: `Ma trận chuẩn môn Toán Lớp ${grade} (GDPT 2018): 12 câu TN (3.0đ) + 4 câu Đúng/Sai (4.0đ) + 2 câu Trả lời ngắn/Tự luận (3.0đ).`,
  };
}

/**
 * Parses an uploaded matrix or outline document (.pdf, .docx, .xlsx, images).
 */
export async function parseMatrixDocument(
  fileOrPayload: File | { fileName: string; fileBase64?: string; mimeType?: string; extractedText?: string }
): Promise<ExamMatrixData> {
  let fileName = '';
  let fileBase64 = '';
  let mimeType = 'application/pdf';
  let rawText = '';
  let detectedGrade: '10' | '11' | '12' = '11';

  if (fileOrPayload instanceof File) {
    const payload = await prepareMatrixUploadPayload(fileOrPayload);
    fileName = payload.fileName;
    fileBase64 = payload.fileBase64 || '';
    mimeType = payload.mimeType;
    rawText = payload.extractedText || '';
    detectedGrade = payload.detectedGrade;
  } else {
    fileName = fileOrPayload.fileName;
    fileBase64 = fileOrPayload.fileBase64 || '';
    mimeType = fileOrPayload.mimeType || 'application/pdf';
    rawText = fileOrPayload.extractedText || '';
    detectedGrade = detectGradeFromFileName(fileName, rawText);
  }

  const detectedTopic = detectTopicFromContent(fileName, rawText, detectedGrade);

  try {
    const response = await fetch('/api/parse-matrix', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName,
        fileBase64,
        mimeType,
        rawText,
        detectedGrade,
      }),
    });

    const responseText = await response.text();
    if (!response.ok) {
      let errDetail = 'Máy chủ không thể trích xuất ma trận từ file';
      try {
        const errObj = safeParseGeminiResponse(responseText);
        errDetail = errObj.error || errDetail;
      } catch {}
      throw new Error(errDetail);
    }

    const data = safeParseGeminiResponse(responseText);
    const matrix: ExamMatrixData = data.matrix || createDefaultMatrixForGrade(detectedGrade, detectedTopic);

    const finalGrade = (matrix.grade === '10' || matrix.grade === '11' || matrix.grade === '12')
      ? matrix.grade
      : detectedGrade;
    matrix.grade = finalGrade;

    if (rawText && !matrix.rawMatrixText) {
      matrix.rawMatrixText = rawText;
    } else if (!matrix.rawMatrixText && (matrix.detailedTopics || matrix.rawSummary)) {
      matrix.rawMatrixText = [matrix.detailedTopics, matrix.rawSummary].filter(Boolean).join('\n');
    }

    // If server returned a generic/filename-only/broad topic while uploaded document focuses on specific module(s), enforce exact scope
    const scope = analyzeTopicScope({
      grade: finalGrade,
      topic: matrix.topic,
      fileName,
      extractedText: rawText,
      detailedTopics: matrix.detailedTopics,
      rawMatrixText: matrix.rawMatrixText,
    });
    const isGenericTopic =
      !matrix.topic ||
      matrix.topic.startsWith('Ma trận đề thi') ||
      matrix.topic.startsWith('Ma trận bóc tách');
    if (scope.isSingleOrRestrictedScope && scope.allowedModules.length > 0) {
      matrix.topic = scope.allowedTopicLabel;
    } else if (isGenericTopic) {
      matrix.topic = detectTopicFromContent(
        fileName,
        `${rawText} ${matrix.detailedTopics || ''} ${matrix.rawSummary || ''}`,
        finalGrade
      );
    }

    // Strict validation: only wipe genuinely leaked Grade 12-only terms when grade is 10/11
    if (finalGrade === '11') {
      const isLop12Topic =
        !matrix.topic ||
        matrix.topic.includes('Lớp 12') ||
        matrix.topic.includes('LỚP 12') ||
        matrix.topic.includes('Tích phân') ||
        matrix.topic.includes('Nguyên hàm') ||
        matrix.topic.includes('Oxyz');

      if (isLop12Topic) {
        matrix.topic = detectTopicFromContent(fileName, rawText, '11');
      }
    } else if (finalGrade === '10') {
      const isLop12Topic =
        !matrix.topic ||
        matrix.topic.includes('Lớp 12') ||
        matrix.topic.includes('LỚP 12') ||
        matrix.topic.includes('Tích phân') ||
        matrix.topic.includes('Nguyên hàm') ||
        matrix.topic.includes('Oxyz');

      if (isLop12Topic) {
        matrix.topic = detectTopicFromContent(fileName, rawText, '10');
      }
    }

    // Infer partsCount / partsStructure cleanly from non-zero parts if missing
    const p1 = matrix.part1?.totalQuestions ?? 0;
    const p2 = matrix.part2?.totalQuestions ?? 0;
    const p3 = matrix.part3?.totalQuestions ?? 0;
    const p4 = matrix.part4?.totalQuestions ?? 0;
    if (!matrix.partsStructure || matrix.partsStructure === 'auto') {
      if (p4 > 0) matrix.partsStructure = '4_parts';
      else if (p2 > 0 && p3 > 0) matrix.partsStructure = '3_parts';
      else if (p1 > 0 && (p3 > 0 || p2 > 0)) matrix.partsStructure = '2_parts';
      else if (p1 > 0) matrix.partsStructure = '1_part';
      else matrix.partsStructure = '3_parts';
    }
    if (!matrix.partsCount) {
      matrix.partsCount =
        matrix.partsStructure === '1_part' ? 1 :
        matrix.partsStructure === '2_parts' ? 2 :
        matrix.partsStructure === '4_parts' ? 4 : 3;
    }

    return matrix;
  } catch (err: any) {
    console.warn('[MatrixParser] Server extraction fallback to local detected matrix:', err.message);
    const fallback = createDefaultMatrixForGrade(detectedGrade, detectedTopic);
    if (rawText) {
      fallback.rawMatrixText = rawText;
      fallback.detailedTopics = rawText.split('\n').map(l => l.trim()).filter(l => l.length >= 6).slice(0, 30).join('\n');
    }
    return fallback;
  }
}
