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

function buildDigitizeScope(fileName: string, extractedText: string, grade: string) {
  const combined = `${fileName} ${extractedText}`.toLowerCase();
  const allowed = new Set<string>();
  const isQuad = /hàm số bậc hai|parabol/.test(combined);
  const isTrig = /hàm số lượng giác|phương trình lượng giác|lượng giác/.test(combined);
  const isExpLog = /hàm số mũ|hàm số logarit|phương trình mũ|phương trình logarit|bất phương trình mũ|bất phương trình logarit|mũ và logarit|mũ & logarit|lũy thừa/.test(combined);
  if (
    grade !== '10' &&
    (/khảo sát hàm số|ứng dụng đạo hàm|tính đơn điệu|đồng biến|nghịch biến|cực trị|cực đại|cực tiểu|tiệm cận|bảng biến thiên|gtln|gtnn/.test(combined) ||
      (grade === '12' && /hàm số|đạo hàm/.test(combined) && !isQuad && !isTrig && !isExpLog))
  ) {
    allowed.add('functions');
  }
  if (/nguyên hàm|tích phân|diện tích hình phẳng|thể tích khối tròn xoay/.test(combined)) allowed.add('integrals');
  if (/oxyz|tọa độ trong không gian|tọa độ không gian|hình học oxyz|mặt cầu|tích có hướng|vectơ pháp tuyến|vectơ chỉ phương|phương trình mặt phẳng|phương trình đường thẳng/.test(combined)) allowed.add('geometry_oxyz');
  if (/hình chóp|lăng trụ|tứ diện|quan hệ song song|quan hệ vuông góc/.test(combined) || (grade === '11' && /hình học không gian|hình không gian/.test(combined))) allowed.add('geometry_space');
  if (/mẫu số liệu|tần số ghép nhóm|tứ phân vị|phương sai|độ lệch chuẩn|khoảng biến thiên|khoảng tứ phân vị|số trung bình|trung vị|nhóm chứa mốt|thống kê/.test(combined)) allowed.add('statistics');
  if (/xác suất|biến cố|bayes|xác suất toàn phần|xác suất có điều kiện|tổ hợp|chỉnh hợp|hoán vị|nhị thức newton/.test(combined)) allowed.add('probability');
  if (isTrig) allowed.add('trig');
  if (/cấp số|dãy số/.test(combined)) allowed.add('sequences');
  if (/giới hạn|liên tục/.test(combined)) allowed.add('limits');
  if (isExpLog) allowed.add('exp_log');
  if (grade === '10') {
    if (/mệnh đề|tập hợp|bất phương trình bậc nhất/.test(combined)) allowed.add('sets_logic');
    if (isQuad || /tam thức bậc hai|bất phương trình bậc hai/.test(combined)) allowed.add('quad_functions');
    if (/vectơ|vector|hệ thức lượng|\boxy\b|tọa độ trong mặt phẳng|đường tròn trong mặt phẳng/.test(combined)) allowed.add('oxy_vectors');
  }

  const coreModules =
    grade === '12'
      ? ['functions', 'integrals', 'geometry_oxyz', 'statistics', 'probability']
      : grade === '11'
      ? ['trig', 'sequences', 'limits', 'exp_log', 'geometry_space', 'statistics', 'probability']
      : ['sets_logic', 'quad_functions', 'oxy_vectors', 'statistics', 'probability'];

  const isRestricted = allowed.size > 0 && coreModules.some((m) => !allowed.has(m));
  const labels: Record<string, string> = {
    functions: 'Hàm số & Ứng dụng đạo hàm',
    integrals: 'Nguyên hàm & Tích phân',
    geometry_oxyz: 'Hình học không gian Oxyz',
    geometry_space: 'Hình học không gian cổ điển',
    statistics: 'Thống kê & Mẫu số liệu ghép nhóm',
    probability: 'Xác suất & Tổ hợp',
    trig: 'Hàm số & Phương trình lượng giác',
    sequences: 'Dãy số, Cấp số cộng & Cấp số nhân',
    limits: 'Giới hạn & Hàm số liên tục',
    exp_log: 'Hàm số Mũ & Logarit',
    sets_logic: 'Mệnh đề, Tập hợp & Bất phương trình',
    quad_functions: 'Hàm số bậc hai, Parabol & Tam thức bậc hai',
    oxy_vectors: 'Hệ thức lượng, Vectơ & Tọa độ Oxy',
  };
  const allowedLabel = Array.from(allowed).map((k) => labels[k] || k).join('; ');

  const isAllowedQuestion = (text: string, visualType?: string): boolean => {
    if (!isRestricted) return true;
    const v = (visualType || '').toLowerCase();
    if (v === 'geometry_oxyz' && !allowed.has('geometry_oxyz')) return false;
    if (v === 'geometry_pyramid' && !allowed.has('geometry_space')) return false;
    if (v === 'statistics_table' && !allowed.has('statistics')) return false;
    if (['variation_table_cubic', 'variation_table_rational', 'variation_table_quartic', 'plot_cubic', 'plot_rational', 'plot_quartic', 'sign_table'].includes(v) && !allowed.has('functions')) {
      return false;
    }
    const t = (text || '').toLowerCase();
    if (!allowed.has('integrals') && /nguyên hàm|tích phân|\\int(?:_|\\limits|\s|\()|diện tích hình phẳng|thể tích khối tròn xoay/.test(t)) return false;
    if (!allowed.has('geometry_oxyz') && /oxyz|không gian với hệ tọa độ|vectơ pháp tuyến|vectơ chỉ phương|phương trình mặt cầu/.test(t)) return false;
    if (!allowed.has('geometry_space') && /hình chóp|khối chóp|hình lăng trụ|khối lăng trụ|tứ diện đều/.test(t)) return false;
    if (!allowed.has('statistics') && /mẫu số liệu|tần số ghép nhóm|bảng tần số|tứ phân vị|khoảng biến thiên|khoảng tứ phân vị|phương sai|độ lệch chuẩn|nhóm chứa mốt/.test(t)) return false;
    if (!allowed.has('probability') && /xác suất|biến cố|công thức bayes|xác suất toàn phần|xác suất có điều kiện|con xúc xắc|tung đồng xu|viên bi|xạ thủ/.test(t)) return false;
    if (!allowed.has('functions') && /tiệm cận đứng|tiệm cận ngang|tiệm cận xiên|bảng biến thiên|điểm cực trị|đồng biến trên khoảng|nghịch biến trên khoảng/.test(t)) return false;
    return true;
  };

  return {
    isRestricted,
    allowedLabel,
    directive: isRestricted
      ? `\n=== RÀNG BUỘC PHẠM VI TUYỆT ĐỐI ===\nCHỈ ĐƯỢC PHÉP SOẠN 100% TRONG PHẠM VI: ${allowedLabel}. TUYỆT ĐỐI CẤM (0 CÂU) ra câu hỏi thuộc chuyên đề khác không có trong tài liệu!`
      : '',
    isAllowedQuestion,
  };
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

    const scope = buildDigitizeScope(fileName, extractedText, targetGrade);

    const promptInstruction = `Bạn là chuyên gia số hóa đề thi môn Toán cấp 3 theo chuẩn GDPT 2018 của Bộ Giáo dục & Đào tạo Việt Nam.
Nhiệm vụ TỐI QUAN TRỌNG: Đọc kỹ toàn bộ tài liệu đính kèm từ file "${fileName}" và xử lý CHÍNH XÁC theo loại tài liệu:
- TRƯỜNG HỢP A (Nếu tài liệu là ĐỀ THI CÓ SẴN các câu hỏi trắc nghiệm A, B, C, D / Đúng-Sai / Trả lời ngắn): Trích xuất CHÍNH XÁC 100% các câu hỏi trong đề gốc này.
- TRƯỜNG HỢP B (Nếu tài liệu là ĐỀ CƯƠNG ÔN TẬP, CHUYÊN ĐỀ KIẾN THỨC, HOẶC DANH SÁCH DẠNG BÀI TẬP — ví dụ: Đề cương Hàm số, Đề cương Thống kê, hoặc Đề cương Hình học Oxyz): KHÔNG được trả về rỗng và TUYỆT ĐỐI KHÔNG tự sinh đề mặc định của chuyên đề khác! Hãy SOẠN NGAY một bộ đề thi chuẩn GDPT 2018 (12 câu TN 4 lựa chọn, 4 câu Đúng/Sai, 6 câu Trả lời ngắn chỉ điền 1 con số) BÁM SÁT 100% ĐÚNG CHỦ ĐỀ VÀ CÁC DẠNG BÀI TRONG ĐỀ CƯƠNG ĐÓ.
${scope.directive}

CẤU TRÚC & ĐỊNH DẠNG ĐỀ THI GDPT 2018:
1. Công thức Toán: Bọc mọi công thức trong dấu $...$ LaTeX chuẩn, phân số phải viết $\\dfrac{a}{b}$ (không viết gạch chéo n/4 hay (a+b)/2).
2. Bảng thống kê: Nếu câu hỏi dùng bảng số liệu ghép nhóm, tự viết bảng Markdown 2 cột (Nhóm | Tần số) với các bộ số liệu KHÁC NHAU cho mỗi câu (KHÔNG lặp lại 1 bảng duy nhất cho nhiều câu). TUYỆT ĐỐI KHÔNG gắn visualType: "statistics_table" cho các câu hỏi lý thuyết hoặc hỏi công thức.
3. Phần I (multipleChoice): Câu hỏi trắc nghiệm 4 phương án A, B, C, D (KHÔNG ghi 'Câu 1:', 'Câu 2:').
4. Phần II (trueFalseQuestions): Câu hỏi Đúng / Sai (prompt + 4 items a, b, c, d).
5. Phần III (essays): Câu hỏi trả lời ngắn (shortAnswerKey là 1 con số duy nhất) hoặc Tự luận.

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

    const lowerFile = fileName.toLowerCase();
    const isPdfOrImage = Boolean(
      fileBase64 && (lowerFile.endsWith('.pdf') || lowerFile.endsWith('.png') || lowerFile.endsWith('.jpg') || lowerFile.endsWith('.jpeg') || mimeType.includes('pdf') || mimeType.startsWith('image/'))
    );
    const fullTextPrompt = extractedText && extractedText.trim().length > 0
      ? `DƯỚI ĐÂY LÀ VĂN BẢN TRÍCH XUẤT TỪ FILE "${fileName}":\n\n${extractedText.slice(0, 24000)}\n\n${promptInstruction}`
      : promptInstruction;

    let contents: any = fullTextPrompt;
    if (isPdfOrImage) {
      const cleanB64 = fileBase64.replace(/^data:.*?;base64,/, '');
      const effMime = lowerFile.endsWith('.pdf') || mimeType.includes('pdf') ? 'application/pdf' : (mimeType || 'image/jpeg');
      contents = [
        {
          inlineData: {
            data: cleanB64,
            mimeType: effMime,
          },
        },
        { text: fullTextPrompt },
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

    if (scope.isRestricted) {
      if (Array.isArray(parsed.multipleChoice)) {
        parsed.multipleChoice = parsed.multipleChoice.filter((mc: any) =>
          scope.isAllowedQuestion(`${mc.question || ''} ${(mc.options || []).join(' ')}`, mc.visualType)
        );
      }
      if (Array.isArray(parsed.trueFalseQuestions)) {
        parsed.trueFalseQuestions = parsed.trueFalseQuestions.filter((tf: any) =>
          scope.isAllowedQuestion(`${tf.prompt || ''} ${(tf.items || []).map((it: any) => it.statement || '').join(' ')}`, tf.visualType)
        );
      }
      if (Array.isArray(parsed.essays)) {
        parsed.essays = parsed.essays.filter((es: any) =>
          scope.isAllowedQuestion(es.question || '', es.visualType)
        );
      }
      if (scope.allowedLabel) {
        parsed.topic = scope.allowedLabel;
      }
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
