import { GoogleGenAI } from '@google/genai';

function parseSafeJson(raw: string): any {
  const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  const candidate = match ? match[0] : cleaned;
  try {
    return JSON.parse(candidate);
  } catch {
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
      fileName = '',
      fileBase64 = '',
      mimeType = '',
      extractedText = '',
      targetGrade = '12',
    } = req.body || {};

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(200).json({
        fallback: true,
        message: 'No GEMINI_API_KEY available on serverless environment',
      });
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });

    const promptInstruction = `Bạn là chuyên gia số hóa đề thi môn Toán cấp 3 theo chuẩn GDPT 2018 của Bộ Giáo dục & Đào tạo Việt Nam.
Nhiệm vụ TỐI QUAN TRỌNG: Đọc kỹ toàn bộ tài liệu đính kèm từ file "${fileName}" và xử lý CHÍNH XÁC theo loại tài liệu:
- TRƯỜNG HỢP A (Nếu tài liệu là ĐỀ THI CÓ SẴN các câu hỏi trắc nghiệm A, B, C, D / Đúng-Sai / Trả lời ngắn): Trích xuất CHÍNH XÁC 100% các câu hỏi trong đề gốc này.
- TRƯỜNG HỢP B (Nếu tài liệu là ĐỀ CƯƠNG ÔN TẬP, CHUYÊN ĐỀ KIẾN THỨC, HOẶC DANH SÁCH DẠNG BÀI TẬP — ví dụ: Đề cương Hình học Oxyz): KHÔNG được trả về rỗng và TUYỆT ĐỐI KHÔNG tự sinh đề mặc định của chuyên đề khác! Hãy SOẠN NGAY một bộ đề thi chuẩn GDPT 2018 (12 câu TN 4 lựa chọn, 4 câu Đúng/Sai, 6 câu Trả lời ngắn chỉ điền 1 con số) BÁM SÁT 100% ĐÚNG CHỦ ĐỀ VÀ CÁC DẠNG BÀI TRONG ĐỀ CƯƠNG ĐÓ.

CẤU TRÚC ĐỀ THI GDPT 2018:
1. Phần I: Câu hỏi trắc nghiệm nhiều lựa chọn (4 phương án A, B, C, D).
   - "question": Nội dung câu hỏi (KHÔNG ghi tiền tố 'Câu 1:', 'Câu 2:'). Bọc mọi công thức Toán trong dấu $...$ LaTeX chuẩn.
   - "options": Mảng 4 phương án dạng ["A. ...", "B. ...", "C. ...", "D. ..."].
   - "correctAnswer": 'A' | 'B' | 'C' | 'D'.
   - "explanation": Lời giải chi tiết.
2. Phần II: Câu hỏi trắc nghiệm Đúng / Sai (prompt + 4 items a, b, c, d).
3. Phần III: Câu hỏi trả lời ngắn (shortAnswerKey là 1 con số duy nhất) hoặc Tự luận.

BẮT BUỘC TRẢ VỀ DUY NHẤT 1 CHUỖI JSON HỢP LỆ VỚI SCHEMA:
{
  "title": "ĐỀ KIỂM TRA BÁM SÁT ${fileName.replace(/\\.[^/.]+$/, '').toUpperCase()}",
  "examCode": "THPT-${Math.floor(100 + Math.random() * 900)}",
  "grade": "${targetGrade}",
  "durationMinutes": 45,
  "totalPoints": 10,
  "textbook": "Kết Nối Tri Thức Với Cuộc Sống",
  "topic": "<chủ đề chính xác trích từ tài liệu, vd: Hình Học Không Gian Oxyz>",
  "part3Type": "short_answer",
  "multipleChoice": [
    {
      "id": "mc_1",
      "question": "...",
      "options": ["A. ...", "B. ...", "C. ...", "D. ..."],
      "correctAnswer": "A",
      "points": 0.25,
      "explanation": "..."
    }
  ],
  "trueFalseQuestions": [
    {
      "id": "tf_1",
      "prompt": "...",
      "pointsPerSub": 0.25,
      "items": [
        { "key": "a", "statement": "...", "isCorrect": true },
        { "key": "b", "statement": "...", "isCorrect": false },
        { "key": "c", "statement": "...", "isCorrect": true },
        { "key": "d", "statement": "...", "isCorrect": false }
      ]
    }
  ],
  "essays": [
    {
      "id": "essay_1",
      "question": "...",
      "maxPoints": 0.5,
      "shortAnswerKey": "10"
    }
  ]
}`;

    let contents: any = promptInstruction;

    if (extractedText && extractedText.trim().length > 0) {
      contents = `DƯỚI ĐÂY LÀ VĂN BẢN TRÍCH XUẤT TỪ FILE "${fileName}":\n\n${extractedText}\n\n${promptInstruction}`;
    } else if (fileBase64) {
      const cleanB64 = fileBase64.replace(/^data:.*?;base64,/, '');
      const effMime = mimeType || (fileName.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
      contents = [
        {
          inlineData: {
            data: cleanB64,
            mimeType: effMime,
          },
        },
        { text: promptInstruction },
      ];
    }

    let parsed: any = null;
    let lastError: any = null;
    for (const model of ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']) {
      try {
        const config: any = {
          responseMimeType: 'application/json',
          maxOutputTokens: 16384,
        };
        if (!model.startsWith('gemini-4')) {
          config.temperature = 0.1;
        }
        const response = await ai.models.generateContent({
          model,
          contents,
          config,
        });
        const text = response.text || '{}';
        parsed = parseSafeJson(text);
        if (parsed && (parsed.multipleChoice?.length > 0 || parsed.trueFalseQuestions?.length > 0 || parsed.essays?.length > 0)) {
          break;
        }
      } catch (err: any) {
        lastError = err;
        console.warn(`[Vercel /api/digitize-document] ${model} note:`, err?.message);
      }
    }

    if (!parsed) {
      throw lastError || new Error('AI failed to parse document');
    }

    return res.status(200).json({
      success: true,
      exam: parsed,
      quizData: (parsed.multipleChoice || []).map((mc: any, idx: number) => ({
        id: idx + 1,
        question: mc.question,
        options: mc.options,
        correctAnswer: mc.correctAnswer,
        explanation: mc.explanation || '',
      })),
    });
  } catch (error: any) {
    console.error('[Vercel API /api/digitize-document] Error:', error);
    return res.status(200).json({
      fallback: true,
      error: error?.message || 'Server error during digitization',
    });
  }
}
