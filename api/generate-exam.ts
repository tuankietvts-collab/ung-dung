import { GoogleGenAI } from '@google/genai';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';

function parseSafeJson(raw: string): any {
  const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  const candidate = match ? match[0] : cleaned;
  try {
    return JSON.parse(candidate);
  } catch {
    // Repair unescaped LaTeX backslashes inside JSON string literals
    const repaired = candidate.replace(/\\(?![\\"\/bfnrtu])/g, '\\\\');
    return JSON.parse(repaired);
  }
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const {
      mode = 'prompt',
      grade = '11',
      subject = 'Toán học',
      topic = 'Lượng giác, Cấp số cộng/nhân, Giới hạn & Hình không gian',
      textbook = 'Kết Nối Tri Thức Với Cuộc Sống',
      part3Type = 'short_answer',
      partsStructure = '3_parts',
      promptCustom = '',
      matrix,
      matrixFileName = '',
      matrixFileBase64 = '',
      matrixMimeType = '',
      examFileName = '',
      examFileBase64 = '',
      examFileMimeType = '',
      originalExam,
      extractedText = '',
    } = req.body || {};

    const effectiveSubject = String(subject || 'Toán học').trim() || 'Toán học';
    const isMathSubject = /^to[aá]n(\s*h[oọ]c)?$/i.test(effectiveSubject);
    const subjectCodePrefix = isMathSubject
      ? 'TOAN'
      : effectiveSubject
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/đ/gi, 'd')
          .replace(/[^a-zA-Z0-9]/g, '')
          .toUpperCase()
          .slice(0, 6) || 'ONTAP';

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(200).json({
        fallback: true,
        message: 'No Gemini API key on Vercel server, client will render standard exam',
      });
    }

    let fullExtractedText = extractedText || matrix?.rawMatrixText || '';
    const activeBase64 = matrixFileBase64 || examFileBase64 || '';
    const activeName = (matrixFileName || examFileName || '').toLowerCase();
    const activeMime = (matrixMimeType || examFileMimeType || '').toLowerCase();

    if (!fullExtractedText && activeBase64) {
      try {
        const buffer = Buffer.from(activeBase64.replace(/^data:.*?;base64,/, ''), 'base64');
        if (activeName.endsWith('.docx') || activeMime.includes('word')) {
          const docxRes = await mammoth.extractRawText({ buffer });
          fullExtractedText = docxRes.value || '';
        } else if (activeName.endsWith('.xlsx') || activeName.endsWith('.xls') || activeName.endsWith('.csv') || activeMime.includes('sheet') || activeMime.includes('excel')) {
          const wb = XLSX.read(buffer, { type: 'buffer' });
          fullExtractedText = wb.SheetNames.map((n) => `=== ${n} ===\n${XLSX.utils.sheet_to_csv(wb.Sheets[n])}`).join('\n\n');
        }
      } catch (err: any) {
        console.warn('[Vercel /api/generate-exam] Extract note:', err?.message);
      }
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });

    const numOr = (v: any, fb: number) => (v !== undefined && v !== null && !Number.isNaN(Number(v)) ? Number(v) : fb);

    let effectiveStructure = partsStructure;
    if (!effectiveStructure || effectiveStructure === 'auto') {
      effectiveStructure = matrix?.partsStructure || '3_parts';
    }

    let mcTarget = numOr(matrix?.part1?.totalQuestions, 12);
    let tfTarget = numOr(matrix?.part2?.totalQuestions, 4);
    let p3Target = numOr(matrix?.part3?.totalQuestions, part3Type === 'short_answer' ? 6 : 2);
    let p4Target = numOr(matrix?.part4?.totalQuestions, 0);

    if (effectiveStructure === '1_part') {
      mcTarget = numOr(matrix?.part1?.totalQuestions, 20);
      tfTarget = 0;
      p3Target = 0;
      p4Target = 0;
    } else if (effectiveStructure === '2_parts') {
      mcTarget = numOr(matrix?.part1?.totalQuestions, 12);
      if (tfTarget > 0 && p3Target === 0) {
        p3Target = 0;
      } else {
        tfTarget = 0;
        p3Target = numOr(matrix?.part3?.totalQuestions, part3Type === 'short_answer' ? 6 : 3);
      }
      p4Target = 0;
    } else if (effectiveStructure === '4_parts') {
      mcTarget = numOr(matrix?.part1?.totalQuestions, 12);
      tfTarget = numOr(matrix?.part2?.totalQuestions, 4);
      p3Target = numOr(matrix?.part3?.totalQuestions, 4);
      p4Target = numOr(matrix?.part4?.totalQuestions, 2);
    }

    const systemInstruction = `Bạn là chuyên gia khảo thí và ra đề thi môn ${effectiveSubject} theo chuẩn GDPT 2018 của Bộ GD&ĐT Việt Nam.
${isMathSubject ? 'CÔNG THỨC TOÁN HỌC: Bắt buộc viết bằng LaTeX chuẩn và bọc trong dấu đô la đơn $...$ (ví dụ: $f(x) = x^2 - 4x + 3$).' : 'Nếu có công thức khoa học/toán học, hãy viết bằng LaTeX chuẩn $...$.'}
CHỈ TRẢ VỀ DUY NHẤT 1 CHUỖI JSON HỢP LỆ THEO SCHEMA YÊU CẦU. Không dùng markdown \`\`\`json.`;

    let userPrompt = '';

    if (mode === 'matrix') {
      userPrompt = `NHIỆM VỤ: Đọc kỹ toàn bộ nội dung file "${matrixFileName || 'Ma trận / Đề cương'}" và chủ đề "${topic}" để tạo đề thi môn ${effectiveSubject} Lớp ${grade}.
CHÚ Ý ĐẶC BIỆT: Nếu file tải lên là ĐỀ CƯƠNG ÔN TẬP của một chuyên đề riêng (ví dụ: Hình học không gian Oxyz), 100% CÂU HỎI PHẢI NẰM TRONG ĐỀ CƯƠNG ĐÓ — TUYỆT ĐỐI KHÔNG ra câu hỏi của chuyên đề khác không có trong đề cương!
${matrix?.detailedTopics ? `\nChi tiết nội dung từ file:\n${matrix.detailedTopics}` : ''}
Cấu trúc bắt buộc (${effectiveStructure}):
- Phần I (multipleChoice): Đúng ${mcTarget} câu trắc nghiệm 4 lựa chọn (A, B, C, D).
- Phần II (trueFalseQuestions): Đúng ${tfTarget} câu đúng/sai (mỗi câu 4 ý a, b, c, d).
- Phần III (part3): Đúng ${p3Target} câu ${part3Type === 'short_answer' ? 'trả lời ngắn' : 'tự luận kèm rubric'}.
- Phần IV (part4): Đúng ${p4Target} câu tự luận giải chi tiết kèm rubric.
${fullExtractedText ? `\n=== NỘI DUNG TỪ FILE ===\n${fullExtractedText.slice(0, 12000)}` : ''}`;
    } else if (mode === 'recreate') {
      userPrompt = `NHIỆM VỤ: Đọc kỹ tài liệu "${examFileName || 'Tài liệu gốc'}" (Môn ${effectiveSubject}, Chủ đề: "${topic}"):
- Nếu tài liệu là ĐỀ THI CÓ SẴN các câu hỏi A, B, C, D: Trích xuất đúng 100% các câu hỏi, công thức và đáp án của đề gốc.
- Nếu tài liệu là ĐỀ CƯƠNG ÔN TẬP / DANH SÁCH KIẾN THỨC & DẠNG BÀI: Hãy SOẠN MỚI một bộ đề thi chuẩn GDPT 2018 BÁM SÁT 100% NỘI DUNG VÀ CHỦ ĐỀ TRONG ĐỀ CƯƠNG ĐÓ. Tuyệt đối không đưa chuyên đề ngoài đề cương vào đề!
${fullExtractedText ? `\n=== NỘI DUNG FILE ===\n${fullExtractedText.slice(0, 12000)}` : ''}
${originalExam ? `\n=== ĐỀ GỐC TRƯỚC ĐÓ ===\n${JSON.stringify(originalExam, null, 2)}` : ''}`;
    } else {
      userPrompt = `NHIỆM VỤ: Tạo đề thi / ôn tập môn ${effectiveSubject} Lớp ${grade}.
Chủ đề: "${topic}".
Bộ sách giáo khoa: "${textbook}".
Yêu cầu cụ thể của giáo viên: "${promptCustom || 'Chuẩn cấu trúc kỳ thi tốt nghiệp THPT theo chương trình GDPT 2018'}".
Cấu trúc (${effectiveStructure}): Phần I (${mcTarget} câu TN 4 lựa chọn), Phần II (${tfTarget} câu Đúng/Sai), Phần III (${p3Target} câu ${part3Type === 'short_answer' ? 'Trả lời ngắn' : 'Tự luận'}), Phần IV (${p4Target} câu Tự luận).`;
    }

    userPrompt += `\n
ĐỊNH DẠNG JSON ĐẦU RA BẮT BUỘC:
{
  "title": "${mode === 'recreate' ? 'ĐỀ KIỂM TRA TỪ TÀI LIỆU' : `ĐỀ ÔN TẬP MÔN ${effectiveSubject.toUpperCase()}`} LỚP ${grade} - ${(topic || 'GDPT 2018').toUpperCase()}",
  "examCode": "${mode === 'recreate' ? 'TAITAO' : subjectCodePrefix}${grade}-${Math.floor(100 + Math.random() * 900)}",
  "grade": "${grade}",
  "subject": "${effectiveSubject}",
  "durationMinutes": 45,
  "totalPoints": 10,
  "textbook": "${textbook}",
  "topic": "${topic}",
  "part3Type": "${part3Type}",
  "partsStructure": "${effectiveStructure}",
  "multipleChoice": [
    {
      "id": "mc_1",
      "question": "Nội dung bài toán...",
      "options": ["A. ...", "B. ...", "C. ...", "D. ..."],
      "correctAnswer": "A",
      "explanation": "Lời giải chi tiết...",
      "points": 0.25
    }
  ],
  "trueFalseQuestions": [
    {
      "id": "tf_1",
      "prompt": "Giả thiết bài toán...",
      "items": [
        {"key": "a", "statement": "...", "isCorrect": true},
        {"key": "b", "statement": "...", "isCorrect": false},
        {"key": "c", "statement": "...", "isCorrect": true},
        {"key": "d", "statement": "...", "isCorrect": false}
      ]
    }
  ],
  "part3": [
    {
      "id": "sa_1",
      "type": "${part3Type}",
      "question": "Nội dung bài...",
      "maxPoints": 0.5,
      "shortAnswerKey": "4",
      "rubric": [{"step": "Bước 1", "description": "...", "points": 0.5}]
    }
  ],
  "part4": []
}`;

    let contents: any = userPrompt;
    const isPdfOrImage =
      activeName.endsWith('.pdf') ||
      activeName.endsWith('.png') ||
      activeName.endsWith('.jpg') ||
      activeName.endsWith('.jpeg') ||
      activeMime.includes('pdf') ||
      activeMime.startsWith('image/');

    if (!fullExtractedText && activeBase64 && isPdfOrImage) {
      const cleanBase64 = activeBase64.replace(/^data:.*?;base64,/, '');
      const mimeType = activeName.endsWith('.pdf') || activeMime.includes('pdf') ? 'application/pdf' : 'image/jpeg';
      contents = [
        { inlineData: { data: cleanBase64, mimeType } },
        { text: userPrompt },
      ];
    }

    const candidateModels = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
    let lastGenError: any = null;
    let parsed: any = null;

    for (const model of candidateModels) {
      try {
        const config: any = {
          systemInstruction,
          responseMimeType: 'application/json',
          maxOutputTokens: 16384,
        };
        if (!model.startsWith('gemini-4')) {
          config.temperature = 0.2;
        }
        const response = await ai.models.generateContent({
          model,
          contents,
          config,
        });

        const text = response.text || '{}';
        parsed = parseSafeJson(text);
        if (parsed && (parsed.part1 || parsed.multipleChoice || parsed.trueFalseQuestions || parsed.part3 || parsed.essays)) {
          if (Array.isArray(parsed.part1) && (!Array.isArray(parsed.multipleChoice) || parsed.multipleChoice.length === 0)) {
            parsed.multipleChoice = parsed.part1;
          }
          if (Array.isArray(parsed.part2) && (!Array.isArray(parsed.trueFalseQuestions) || parsed.trueFalseQuestions.length === 0)) {
            parsed.trueFalseQuestions = parsed.part2;
          }
          if (Array.isArray(parsed.part3) && (!Array.isArray(parsed.essays) || parsed.essays.length === 0)) {
            parsed.essays = [...parsed.part3, ...(Array.isArray(parsed.part4) ? parsed.part4 : [])];
          }
          break;
        }
      } catch (err: any) {
        lastGenError = err;
        console.warn(`[Vercel API /api/generate-exam] ${model} note:`, err.message);
      }
    }

    if (!parsed) {
      throw lastGenError || new Error('Không thể tạo đề từ AI Gemini');
    }

    return res.status(200).json({ success: true, exam: parsed });
  } catch (error: any) {
    console.error('[Vercel API /api/generate-exam] Error:', error);
    return res.status(200).json({
      fallback: true,
      error: error?.message || 'Server error, falling back to local engine',
    });
  }
}
