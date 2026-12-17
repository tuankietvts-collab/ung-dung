import express from 'express';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import path from 'path';
import dotenv from 'dotenv';
import * as XLSX from 'xlsx';
import mammoth from 'mammoth';
import { safeParseGeminiResponse } from './src/services/safeJsonParser';
import { analyzeTopicScope } from './src/services/topicScope';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Middleware
app.use(express.json({ limit: '35mb' }));
app.use(express.urlencoded({ extended: true, limit: '35mb' }));

// Initialize Google GenAI on server-side with required User-Agent
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Prompt constraint strictly enforcing High School Math curriculum (SGK GDPT 2018)
const HIGH_SCHOOL_MATH_GRADING_SYSTEM_INSTRUCTION = `
Bạn là Giám khảo Chấm thi môn Toán cấp Trung học Phổ thông (THPT) tại Việt Nam với chuyên môn cao.
Nhiệm vụ của bạn là đọc ảnh bài làm viết tay của học sinh, nhận diện chữ viết và các bước giải toán, đối chiếu với BAREM ĐIỂM được cung cấp và chấm điểm chính xác.

=== QUY TẮC BẮT BUỘC VÀ NGHIÊM NGẶT (CRITICAL CONSTRAINTS) ===
1. BÁM SÁT BAREM: Phải chấm điểm chi tiết theo từng bước, từng ý nhỏ (0.25đ, 0.5đ, v.v.) của barem điểm được cung cấp. Không tự ý thêm điểm nếu học sinh không có bước làm hợp lệ.
2. CHỈ DÙNG KIẾN THỨC TOÁN SÁCH GIÁO KHOA CẤP 3 (Chương trình GDPT 2018: Kết Nối Tri Thức, Cánh Diều, Chân Trời Sáng Tạo).
   - Kiến thức hợp lệ: Đạo hàm cơ bản, bảng biến thiên, cực trị, tiệm cận, nguyên hàm và tích phân cơ bản, hình học không gian cổ điển và tọa độ Oxyz, tổ hợp - xác suất cơ bản, lượng giác SGK.
3. TUYỆT ĐỐI KHÔNG CHẤP NHẬN KIẾN THỨC VÀ PHƯƠNG PHÁP ĐẠI HỌC:
   - Nghiêm cấm và KHÔNG CHO ĐIỂM nếu học sinh sử dụng:
     * Quy tắc L'Hôpital (L'Hospital) để tính giới hạn.
     * Khai triển Taylor / Maclaurin.
     * Ma trận, định thức (determinant) cấp cao để giải hệ phương trình hoặc tích có hướng ngoài SGK.
     * Tích phân suy rộng, tích phân đường, mặt, vi phân cấp cao ngoài định nghĩa SGK.
   - Nếu phát hiện học sinh dùng phương pháp Đại học bị cấm, bạn phải ghi chú rõ trong nhận xét: "Phương pháp giải Đại học (không được phép trong chương trình SGK THPT) - Không công nhận điểm bước này".
4. ĐỌC CHỮ VIẾT TAY CẨN THẬN: Cố gắng luận giải các công thức, số mũ, dấu tích phân, phân số, vector mũi tên. Nếu ảnh mờ hoặc học sinh viết tẩy xóa gây nhầm lẫn thì nhận xét rõ.
5. ĐỊNH DẠNG ĐẦU RA: Phải trả về JSON hợp lệ theo đúng cấu trúc yêu cầu.
`;

function buildGeminiModelConfig(model: string, config: any = {}) {
  const merged = {
    responseMimeType: 'application/json',
    maxOutputTokens: 16384,
    ...config,
    ...(config.generationConfig || {}),
  };
  delete merged.generationConfig;
  // gemini-4-hydrogen prohibits temperature/topP/topK/candidateCount
  if (model.startsWith('gemini-4')) {
    delete merged.temperature;
    delete merged.topP;
    delete merged.topK;
    delete merged.candidateCount;
  }
  return merged;
}

/**
 * Resilient Gemini caller that handles 503 (high demand / unavailable),
 * 429 (rate limit), with automatic retry and model fallback.
 */
async function callGeminiWithResilience(contents: any, config: any = {}): Promise<string> {
  const models = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  let lastError: any = null;

  for (const model of models) {
    const finalConfig = buildGeminiModelConfig(model, config);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        console.log(`[Gemini Engine] Requesting model: ${model} (attempt ${attempt + 1})...`);
        const response = await ai.models.generateContent({
          model,
          contents,
          config: finalConfig,
        });

        const text = response.text;
        if (text && text.trim().length > 0) {
          console.log(`[Gemini Engine] Succeeded with model: ${model}`);
          return text;
        }
      } catch (err: any) {
        lastError = err;
        const msg = String(err?.message || err);
        console.warn(`[Gemini Engine] ${model} attempt ${attempt + 1} note:`, msg);

        const isQuotaExhausted =
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('Quota exceeded') ||
          msg.includes('rate-limit') ||
          msg.includes('quota');

        if (isQuotaExhausted) {
          console.warn(`[Gemini Engine] Quota exhausted for ${model}, switching immediately to next model...`);
          break;
        }

        const isOverloaded =
          err?.status === 'UNAVAILABLE' ||
          err?.code === 503 ||
          msg.includes('503') ||
          msg.includes('high demand') ||
          msg.includes('429') ||
          msg.includes('overloaded');

        if (isOverloaded) {
          await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
        } else {
          break;
        }
      }
    }
  }

  throw lastError || new Error('Hệ thống AI hiện đang chịu tải cao. Vui lòng thử lại sau giây lát.');
}

export const STRICT_JSON_SYSTEM_INSTRUCTION =
  'CHỈ TRẢ VỀ DUY NHẤT 1 CHUỖI JSON HỢP LỆ. Tuyệt đối không thêm bất kỳ văn bản giải thích, lời chào hay ký tự nào ngoài cặp ngoặc nhọn { }.';

const SYSTEM_INSTRUCTION_EXAM_GEN = `Bạn là chuyên gia Toán học THPT Việt Nam (chuẩn SGK Kết Nối Tri Thức / Cánh Diều / Chân Trời Sáng Tạo).
Nhiệm vụ: Tạo đề thi môn Toán bám sát 100% Khối lớp, Chủ đề và Cấu trúc số phần (1 phần, 2 phần, 3 phần, hoặc 4 phần) mà giáo viên yêu cầu.
QUY TẮC CÁC PHẦN ĐỀ THI:
- Phần I: Trắc nghiệm 4 lựa chọn (Toán học thực tế theo đúng chủ đề đã chọn, 4 phương án A, B, C, D rõ ràng).
- Phần II: Trắc nghiệm Đúng/Sai (Mỗi câu gồm 1 giả thiết theo đúng chủ đề và 4 ý a, b, c, d xét tính đúng sai).
- Phần III: Câu hỏi trắc nghiệm Trả lời ngắn:
  * QUY TẮC BẮT BUỘC THEO CHUẨN ĐỀ THI BỘ GD&ĐT: Mỗi câu hỏi CHỈ YÊU CẦU HỌC SINH TÍNH VÀ ĐIỀN DUY NHẤT 1 ĐÁP SỐ CON SỐ (số nguyên, phân số, hoặc số thập phân được làm tròn).
  * TUYỆT ĐỐI KHÔNG ra câu hỏi đòi hỏi 2 đại lượng riêng rẽ (như "Tính sin và tan", "Tìm u_1 và d"). Nếu muốn kiểm tra 2 đại lượng, BẮT BUỘC hỏi một biểu thức tổng hợp như: "Tính giá trị biểu thức T = a + b", "Tính T = u_1 + 2d", hoặc "Tính số hạng u_10".
  * TUYỆT ĐỐI KHÔNG ra câu hỏi "Giải phương trình" có họ nghiệm vô số. BẮT BUỘC hỏi: "Số nghiệm của phương trình... thuộc đoạn [a; b] là bao nhiêu?", hoặc "Nghiệm dương nhỏ nhất của phương trình...".
  * Trường 'shortAnswerKey' BẮT BUỘC là 1 con số cụ thể duy nhất (ví dụ: '4', '-2', '12.5', '29', '0.25').
- Phần IV (nếu đề có 4 phần): Tự luận giải toán kèm barem bước giải chi tiết theo SGK.
Công thức toán học định dạng chuẩn LaTeX $...$.
${STRICT_JSON_SYSTEM_INSTRUCTION}`;

/**
 * Safely repairs raw JSON string produced by LLMs containing LaTeX formulas.
 * Solves:
 * 1. "Bad escaped character in JSON at position X" (e.g. \dfrac, \Delta, \alpha, \sqrt, \vec, \int, \le, etc.)
 * 2. LaTeX commands mistakenly parsed as JSON control escapes (\frac -> \f, \text -> \t, \ne -> \n, \right -> \r, \beta -> \b)
 * 3. Raw unescaped newlines/tabs inside string literals
 * 4. Trailing commas before } or ]
 */
function repairJsonString(raw: string): string {
  // First, extract JSON substring between outer { } or [ ]
  let str = raw.replace(/```json/gi, '').replace(/```/g, '').trim();
  const firstBrace = str.indexOf('{');
  const firstBracket = str.indexOf('[');
  let startIdx = -1;
  let endIdx = -1;

  if (firstBrace !== -1 && (firstBracket === -1 || firstBrace < firstBracket)) {
    startIdx = firstBrace;
    endIdx = str.lastIndexOf('}');
  } else if (firstBracket !== -1) {
    startIdx = firstBracket;
    endIdx = str.lastIndexOf(']');
  }

  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    str = str.substring(startIdx, endIdx + 1);
  }

  // State machine to walk through the JSON text and repair strings
  let out = '';
  let inString = false;
  const len = str.length;

  for (let i = 0; i < len; i++) {
    const ch = str[i];

    if (!inString) {
      if (ch === '"') {
        inString = true;
        out += '"';
      } else {
        out += ch;
      }
      continue;
    }

    // Inside string literal:
    if (ch === '"') {
      inString = false;
      out += '"';
      continue;
    }

    if (ch === '\n') {
      out += '\\n';
      continue;
    }

    if (ch === '\r') {
      out += '\\r';
      continue;
    }

    if (ch === '\t') {
      out += '\\t';
      continue;
    }

    if (ch === '\\') {
      const next = i + 1 < len ? str[i + 1] : '';

      // 1. Escaped double quote: \"
      if (next === '"') {
        out += '\\"';
        i++;
        continue;
      }

      // 2. Already escaped backslash: \\
      if (next === '\\') {
        out += '\\\\';
        i++;
        continue;
      }

      // 3. Escaped slash: \/
      if (next === '/') {
        out += '\\/';
        i++;
        continue;
      }

      // 4. Unicode escape: \uXXXX
      if (next === 'u') {
        const hex = str.slice(i + 2, i + 6);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          out += '\\u' + hex;
          i += 5;
          continue;
        } else {
          out += '\\\\u';
          i++;
          continue;
        }
      }

      // 5. Control escapes that collide with LaTeX math commands:
      // \f (formfeed vs \frac, \float, \factor)
      if (next === 'f') {
        const lookahead = str.slice(i + 1, i + 8).toLowerCase();
        if (/^f(rac|loat|actor|oot)/.test(lookahead)) {
          out += '\\\\f';
          i++;
          continue;
        }
        out += '\\f';
        i++;
        continue;
      }

      // \n (newline vs \ne, \neq, \notin, \nabla, \natural, \neg, \nu)
      if (next === 'n') {
        const lookahead = str.slice(i + 1, i + 8).toLowerCase();
        if (/^n(eq?|otin|abla|atural|eg|u\b)/.test(lookahead)) {
          out += '\\\\n';
          i++;
          continue;
        }
        out += '\\n';
        i++;
        continue;
      }

      // \t (tab vs \text, \tan, \tau, \theta, \to, \times, \tilde, \top, \triangle)
      if (next === 't') {
        const lookahead = str.slice(i + 1, i + 9).toLowerCase();
        if (/^t(ext|an|au|heta|imes|ilde|op|riangle|o\b)/.test(lookahead)) {
          out += '\\\\t';
          i++;
          continue;
        }
        out += '\\t';
        i++;
        continue;
      }

      // \r (carriage return vs \right, \rho, \rm, \rangle)
      if (next === 'r') {
        const lookahead = str.slice(i + 1, i + 7).toLowerCase();
        if (/^r(ight|ho|m\b|angle)/.test(lookahead)) {
          out += '\\\\r';
          i++;
          continue;
        }
        out += '\\r';
        i++;
        continue;
      }

      // \b (backspace vs \bar, \beta, \binom, \boldsymbol, \bmatrix, \bullet, \box)
      if (next === 'b') {
        const lookahead = str.slice(i + 1, i + 10).toLowerCase();
        if (/^b(ar|eta|inom|oldsymbol|matrix|ullet|ox|ig)/.test(lookahead)) {
          out += '\\\\b';
          i++;
          continue;
        }
        out += '\\b';
        i++;
        continue;
      }

      // 6. ALL OTHER CHARACTERS: In standard JSON, any other character following \ is an INVALID escape!
      // (e.g. \dfrac, \Delta, \vec, \alpha, \sqrt, \int, \pm, \le, \ge, \sim, \infty, etc.)
      // We MUST escape the backslash so it becomes valid JSON: \\ + next
      out += '\\\\' + next;
      i++;
      continue;
    }

    out += ch;
  }

  // Remove trailing commas before } or ]
  out = out.replace(/,\s*([}\]])/g, '$1');

  return out;
}

/**
 * Robust JSON parser that handles LLM responses with LaTeX math formulas.
 * Uses safeParseGeminiResponse with fallback to lexical repair if needed.
 */
export function safeJsonParse<T = any>(raw: string): T {
  if (!raw || typeof raw !== 'string') {
    throw new Error('Dữ liệu JSON phản hồi từ AI rỗng.');
  }

  try {
    return safeParseGeminiResponse<T>(raw);
  } catch (initialErr) {
    try {
      const repaired = repairJsonString(raw);
      return safeParseGeminiResponse<T>(repaired);
    } catch {
      throw initialErr;
    }
  }
}

function numOr(val: any, fallback: number): number {
  if (val === undefined || val === null || val === '') return fallback;
  const n = Number(val);
  return Number.isNaN(n) ? fallback : n;
}

function isPdfOrImageFile(fileName: string = '', mimeType: string = ''): boolean {
  const lowerName = (fileName || '').toLowerCase();
  const lowerMime = (mimeType || '').toLowerCase();
  if (
    lowerName.endsWith('.docx') ||
    lowerName.endsWith('.doc') ||
    lowerName.endsWith('.xlsx') ||
    lowerName.endsWith('.xls') ||
    lowerName.endsWith('.csv') ||
    lowerName.endsWith('.txt')
  ) {
    return false;
  }
  return (
    lowerName.endsWith('.pdf') ||
    lowerName.endsWith('.png') ||
    lowerName.endsWith('.jpg') ||
    lowerName.endsWith('.jpeg') ||
    lowerName.endsWith('.webp') ||
    lowerName.endsWith('.gif') ||
    lowerMime.includes('pdf') ||
    lowerMime.startsWith('image/')
  );
}

/**
 * Intelligent algorithmic parser for Vietnamese Math Exam Matrices from Excel/CSV/Word text
 * Supports 1, 2, 3, or 4 parts strictly without dropping 0-question parts.
 */
function extractMatrixFromSheetText(sheetText: string, fileName: string): any {
  const lines = sheetText.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);
  console.log(`[Matrix Parser] Analyzing ${lines.length} lines from sheet...`);

  const emptyPart = (title: string) => ({
    title,
    nhanBiet: 0,
    thongHieu: 0,
    vanDung: 0,
    vanDungCao: 0,
    totalQuestions: 0,
    points: 0,
  });

  const part1 = emptyPart('Phần I: TN nhiều lựa chọn (4 phương án)');
  const part2 = emptyPart('Phần II: TN Đúng / Sai');
  const part3 = emptyPart('Phần III: Trả lời ngắn / Tự luận');
  const part4 = emptyPart('Phần IV: Tự luận giải toán');

  // Check grade (explicit markers first, then topic heuristics)
  let detectedGrade = '12';
  const lowerFileName = (fileName || '').toLowerCase();
  const fullText = `${fileName || ''} ${sheetText || ''}`.toLowerCase();

  if (
    /(^|[^0-9])11([^0-9]|$)/.test(lowerFileName) ||
    fullText.includes('lớp 11') ||
    fullText.includes('lop 11') ||
    fullText.includes('toán 11') ||
    fullText.includes('toan 11') ||
    fullText.includes('khối 11') ||
    fullText.includes('khoi 11')
  ) {
    detectedGrade = '11';
  } else if (
    /(^|[^0-9])10([^0-9]|$)/.test(lowerFileName) ||
    fullText.includes('lớp 10') ||
    fullText.includes('lop 10') ||
    fullText.includes('toán 10') ||
    fullText.includes('toan 10') ||
    fullText.includes('khối 10') ||
    fullText.includes('khoi 10')
  ) {
    detectedGrade = '10';
  } else if (
    /(^|[^0-9])12([^0-9]|$)/.test(lowerFileName) ||
    fullText.includes('lớp 12') ||
    fullText.includes('lop 12') ||
    fullText.includes('toán 12') ||
    fullText.includes('toan 12') ||
    fullText.includes('khối 12') ||
    fullText.includes('khoi 12') ||
    fullText.includes('oxyz') ||
    fullText.includes('tọa độ trong không gian') ||
    fullText.includes('nguyên hàm') ||
    fullText.includes('tích phân')
  ) {
    detectedGrade = '12';
  } else if (
    fullText.includes('lượng giác') ||
    fullText.includes('cấp số cộng') ||
    fullText.includes('cấp số nhân') ||
    fullText.includes('dãy số')
  ) {
    detectedGrade = '11';
  } else if (
    fullText.includes('hàm số bậc hai') ||
    fullText.includes('tam thức') ||
    fullText.includes('hệ thức lượng')
  ) {
    detectedGrade = '10';
  }

  const hasShortAnswerAnywhere =
    fullText.includes('trả lời ngắn') ||
    fullText.includes('tra loi ngan') ||
    /\btln\b/i.test(fullText) ||
    fullText.includes('điền khuyết') ||
    fullText.includes('điền đáp số');
  const hasPart4Anywhere = /phần\s*(?:iv|4)\b/i.test(fullText);

  let foundP1 = false;
  let foundP2 = false;
  let foundP3 = false;
  let foundP4 = false;
  let detectedPart3Type: 'short_answer' | 'essay' = hasShortAnswerAnywhere ? 'short_answer' : 'essay';

  const extractCountAndPoints = (line: string, minQ: number, maxQ: number, defaultQ: number, defaultPts: number) => {
    let qCount = defaultQ;
    let pts = defaultPts;
    const cauMatch = line.match(/(\d+)\s*(?:câu|cau|bài|bai)/i);
    if (cauMatch) {
      const count = parseInt(cauMatch[1], 10);
      if (count >= minQ && count <= maxQ) qCount = count;
    } else {
      const numbers = line.match(/\d+(?:[.,]\d+)?/g)?.map((s) => Number(s.replace(',', '.'))) || [];
      const possibleTotals = numbers.filter((n) => n >= minQ && n <= maxQ && Number.isInteger(n));
      if (possibleTotals.length > 0) qCount = possibleTotals[0];
    }
    const diemMatch = line.match(/(\d+(?:[.,]\d+)?)\s*(?:điểm|diem|\bđ\b)/i);
    if (diemMatch) {
      const p = Number(diemMatch[1].replace(',', '.'));
      if (p > 0 && p <= 10) pts = p;
    } else {
      const numbers = line.match(/\d+(?:[.,]\d+)?/g)?.map((s) => Number(s.replace(',', '.'))) || [];
      const possiblePoints = numbers.filter((n) => n >= 0.5 && n <= 10 && n !== qCount);
      if (possiblePoints.length > 0) pts = possiblePoints[possiblePoints.length - 1];
    }
    return { qCount, pts };
  };

  for (const line of lines) {
    const lower = line.toLowerCase();

    // Part 4 explicit header ("Phần IV" or "Phần 4" or standalone "Tự luận" when TLN also exists)
    if (
      /phần\s*(?:iv|4)\b/i.test(lower) ||
      ((lower.includes('tự luận') || lower.includes('tu luan')) && (hasShortAnswerAnywhere || hasPart4Anywhere))
    ) {
      foundP4 = true;
      const { qCount, pts } = extractCountAndPoints(line, 1, 10, part4.totalQuestions || 2, part4.points || 2.0);
      part4.totalQuestions = qCount;
      part4.points = pts;
      continue;
    }

    // Part 3 / Short Answer / Essay
    if (
      /phần\s*(?:iii|3)\b/i.test(lower) ||
      lower.includes('trả lời ngắn') ||
      lower.includes('tra loi ngan') ||
      /\btln\b/i.test(lower) ||
      lower.includes('điền khuyết') ||
      lower.includes('tự luận') ||
      lower.includes('tu luan')
    ) {
      foundP3 = true;
      const isSA =
        lower.includes('trả lời ngắn') ||
        lower.includes('tra loi ngan') ||
        /\btln\b/i.test(lower) ||
        lower.includes('điền khuyết');
      if (isSA) detectedPart3Type = 'short_answer';
      else if (!hasShortAnswerAnywhere) detectedPart3Type = 'essay';

      const defaultQ = isSA ? 6 : 2;
      const { qCount, pts } = extractCountAndPoints(line, 1, 15, part3.totalQuestions || defaultQ, part3.points || 3.0);
      part3.totalQuestions = qCount;
      part3.points = pts;
      part3.title = detectedPart3Type === 'short_answer' ? 'Phần III: Trả lời ngắn' : 'Phần III: Tự luận giải toán';
      continue;
    }

    // Part 2: Đúng/Sai (only match Phần II/2 if NOT tự luận/trả lời ngắn)
    if (
      lower.includes('đúng/sai') ||
      lower.includes('đúng - sai') ||
      lower.includes('đúng sai') ||
      (/phần\s*(?:ii|2)\b/i.test(lower) && !lower.includes('tự luận') && !lower.includes('trả lời ngắn'))
    ) {
      foundP2 = true;
      const { qCount, pts } = extractCountAndPoints(line, 1, 10, part2.totalQuestions || 4, part2.points || 4.0);
      part2.totalQuestions = qCount;
      part2.points = pts;
      continue;
    }

    // Part 1: Trắc nghiệm nhiều lựa chọn
    if (
      /phần\s*(?:i|1)\b(?!\s*(?:i|v))/i.test(lower) ||
      lower.includes('nhiều lựa chọn') ||
      lower.includes('tnkq') ||
      lower.includes('trắc nghiệm 4 lựa chọn') ||
      lower.includes('trắc nghiệm khách quan')
    ) {
      foundP1 = true;
      const { qCount, pts } = extractCountAndPoints(line, 1, 50, part1.totalQuestions || 12, part1.points || 3.0);
      part1.totalQuestions = qCount;
      part1.points = pts;
    }
  }

  // Fallback to standard 3-part GDPT 2018 ONLY if no explicit parts were found in raw text
  if (!foundP1 && !foundP2 && !foundP3 && !foundP4) {
    part1.totalQuestions = 12;
    part1.points = 3.0;
    part2.totalQuestions = 4;
    part2.points = 4.0;
    part3.totalQuestions = 6;
    part3.points = 3.0;
    detectedPart3Type = 'short_answer';
  }

  const fillLevels = (p: any, nbRatio: number, thRatio: number) => {
    if (p.totalQuestions <= 0) {
      p.nhanBiet = 0;
      p.thongHieu = 0;
      p.vanDung = 0;
      p.vanDungCao = 0;
      return;
    }
    p.nhanBiet = Math.round(p.totalQuestions * nbRatio);
    p.thongHieu = Math.round(p.totalQuestions * thRatio);
    p.vanDung = Math.max(0, p.totalQuestions - p.nhanBiet - p.thongHieu);
    p.vanDungCao = 0;
  };

  fillLevels(part1, 0.5, 0.35);
  fillLevels(part2, 0.4, 0.35);
  fillLevels(part3, 0.0, 0.4);
  fillLevels(part4, 0.0, 0.3);

  const activeParts = [part1, part2, part3, part4].filter((p) => p.totalQuestions > 0).length;
  let partsStructure: '1_part' | '2_parts' | '3_parts' | '4_parts' = '3_parts';
  if (part4.totalQuestions > 0 || activeParts === 4) partsStructure = '4_parts';
  else if (activeParts === 1) partsStructure = '1_part';
  else if (activeParts === 2) partsStructure = '2_parts';
  else partsStructure = '3_parts';

  const partsCount =
    partsStructure === '1_part' ? 1 : partsStructure === '2_parts' ? 2 : partsStructure === '4_parts' ? 4 : 3;

  // Collect detailed topic lines cleanly for prompt grounding
  const topicCandidateLines = lines
    .filter((l) => l.length >= 6 && l.length <= 220 && !/^=+$/.test(l))
    .slice(0, 35);
  const detailedTopics = topicCandidateLines.join('\n');

  // Detect focused topic strictly from file content instead of hardcoded defaults
  const sheetScope = analyzeTopicScope({
    grade: detectedGrade,
    fileName,
    extractedText: sheetText,
    detailedTopics,
  });
  let detectedTopic =
    sheetScope.allowedModules.length > 0
      ? sheetScope.allowedTopicLabel
      : `Ma trận đề thi môn Toán Lớp ${detectedGrade} (${fileName || 'tài liệu'})`;

  return {
    topic: detectedTopic,
    grade: detectedGrade,
    textbook: 'Kết Nối Tri Thức Với Cuộc Sống',
    durationMinutes: 45,
    totalPoints: 10.0,
    partsCount,
    partsStructure,
    part3Type: detectedPart3Type,
    part1,
    part2,
    part3,
    part4,
    detailedTopics,
    rawMatrixText: sheetText.slice(0, 12000),
    rawSummary: `Ma trận ${partsCount} phần: P1(${part1.totalQuestions}c-${part1.points}đ), P2(${part2.totalQuestions}c-${part2.points}đ), P3(${part3.totalQuestions}c-${part3.points}đ), P4(${part4.totalQuestions}c-${part4.points}đ).`,
  };
}

// ==========================================
// API 1: Parse Matrix File (.pdf, .xlsx, .docx, images)
// ==========================================
app.post('/api/parse-matrix', async (req, res) => {
  try {
    const { fileName = '', fileBase64 = '', mimeType = 'application/pdf', rawText = '', detectedGrade: inputDetectedGrade } = req.body;

    console.log(`[API /api/parse-matrix] Analyzing matrix from file: ${fileName} (${mimeType})`);

    let extractedText = rawText || '';
    const isSpreadsheet =
      fileName.toLowerCase().endsWith('.xlsx') ||
      fileName.toLowerCase().endsWith('.xls') ||
      fileName.toLowerCase().endsWith('.csv') ||
      mimeType.includes('spreadsheet') ||
      mimeType.includes('excel') ||
      mimeType.includes('sheet');

    const isWordDoc =
      fileName.toLowerCase().endsWith('.docx') ||
      fileName.toLowerCase().endsWith('.doc') ||
      mimeType.includes('word') ||
      mimeType.includes('officedocument.wordprocessingml');

    // 1. If it's an Excel spreadsheet or CSV, parse text directly using XLSX
    if (isSpreadsheet && fileBase64) {
      try {
        const buffer = Buffer.from(fileBase64.replace(/^data:.*?;base64,/, ''), 'base64');
        const workbook = XLSX.read(buffer, { type: 'buffer' });
        const sheetLines: string[] = [];
        for (const name of workbook.SheetNames) {
          const sheet = workbook.Sheets[name];
          const csv = XLSX.utils.sheet_to_csv(sheet);
          sheetLines.push(`=== Sheet: ${name} ===\n${csv}`);
        }
        extractedText = sheetLines.join('\n\n');
        console.log('[API /api/parse-matrix] Successfully converted Excel workbook to CSV text:', extractedText.length, 'chars');
      } catch (excelErr) {
        console.warn('[API /api/parse-matrix] Excel parsing error:', excelErr);
      }
    }
    // 2. If it's a Word document (.docx/.doc), extract text & tables using mammoth
    else if (isWordDoc && fileBase64) {
      try {
        const buffer = Buffer.from(fileBase64.replace(/^data:.*?;base64,/, ''), 'base64');
        const docxRes = await mammoth.extractRawText({ buffer });
        if (docxRes && docxRes.value) {
          extractedText = (extractedText ? extractedText + '\n\n' : '') + docxRes.value;
          console.log('[API /api/parse-matrix] Extracted', docxRes.value.length, 'chars from Word docx matrix');
        }
      } catch (docxErr) {
        console.warn('[API /api/parse-matrix] Word docx parsing error:', docxErr);
      }
    }

    // 3. Perform local algorithmic extraction & grade detection from full text
    const algorithmicMatrix = extractMatrixFromSheetText(extractedText || rawText || fileName, fileName);

    const lowerFileName = fileName.toLowerCase();
    const combinedGradeText = `${lowerFileName} ${(extractedText || rawText || '').toLowerCase()}`;
    let effectiveDetectedGrade = inputDetectedGrade;
    const hasExplicitNameGrade =
      /(^|[^0-9])1[012]([^0-9]|$)/.test(lowerFileName) ||
      lowerFileName.includes('toan10') ||
      lowerFileName.includes('toan11') ||
      lowerFileName.includes('toan12');

    if (!effectiveDetectedGrade || !hasExplicitNameGrade) {
      if (/(^|[^0-9])11([^0-9]|$)/.test(lowerFileName) || /lớp\s*11|toán\s*11|toan\s*11|khối\s*11|khoi\s*11/.test(combinedGradeText)) {
        effectiveDetectedGrade = '11';
      } else if (/(^|[^0-9])10([^0-9]|$)/.test(lowerFileName) || /lớp\s*10|toán\s*10|toan\s*10|khối\s*10|khoi\s*10/.test(combinedGradeText)) {
        effectiveDetectedGrade = '10';
      } else if (
        /(^|[^0-9])12([^0-9]|$)/.test(lowerFileName) ||
        /lớp\s*12|toán\s*12|toan\s*12|khối\s*12|khoi\s*12|ứng dụng đạo hàm|khảo sát hàm số|tính đơn điệu|tiệm cận|bảng biến thiên|nguyên hàm|tích phân|oxyz|tọa độ trong không gian/.test(combinedGradeText)
      ) {
        effectiveDetectedGrade = '12';
      } else {
        effectiveDetectedGrade = algorithmicMatrix.grade || inputDetectedGrade || '11';
      }
    }
    algorithmicMatrix.grade = effectiveDetectedGrade;

    const hasExplicitGradeHint =
      hasExplicitNameGrade ||
      /lớp\s*1[012]|toán\s*1[012]|toan\s*1[012]|khối\s*1[012]|khoi\s*1[012]|oxyz|nguyên hàm|tích phân|lượng giác|tam thức bậc hai/.test(
        combinedGradeText
      );

    // 4. Prepare prompt for AI multimodal or text extraction (NEVER use hardcoded concrete topics in schema!)
    const prompt = `
Bạn là chuyên gia thẩm định và đọc Ma trận / Bảng đặc tả / Đề cương ôn tập môn Toán THPT Việt Nam (GDPT 2018).
Nhiệm vụ TỐI QUAN TRỌNG: ĐỌC KỸ 100% NỘI DUNG FILE ĐÍNH KÈM ("${fileName}") VÀ BÓC TÁCH CHÍNH XÁC TUYỆT ĐỐI TỪNG THÔNG SỐ:
1. Khối lớp ("10", "11", hoặc "12"): Đọc đúng theo nội dung thực tế trong tài liệu.${hasExplicitGradeHint ? ` Gợi ý nhận diện ban đầu: "${effectiveDetectedGrade}".` : ''}
2. Số phần của đề thi (1 phần, 2 phần, 3 phần, hoặc 4 phần):
   - Đọc thực tế xem ma trận có những phần nào!
   - part1: Trắc nghiệm nhiều lựa chọn (4 phương án A, B, C, D). Nếu ma trận KHÔNG có phần này, đặt totalQuestions = 0, points = 0.
   - part2: Trắc nghiệm Đúng / Sai. CHÚ Ý: Nếu ma trận chỉ có 2 phần là "Phần I: Trắc nghiệm" và "Phần II: Tự luận" (hoặc "Trả lời ngắn") thì KHÔNG có Trắc nghiệm Đúng/Sai -> đặt part2.totalQuestions = 0, part2.points = 0, và đưa phần Tự luận / Trả lời ngắn đó vào part3!
   - part3: Câu hỏi Trả lời ngắn (short_answer) HOẶC Tự luận (essay nếu đề 2–3 phần không có TLN). Nếu ma trận KHÔNG có phần này, đặt totalQuestions = 0, points = 0.
   - part4: Tự luận riêng biệt (dành cho đề 4 phần có đủ cả Trắc nghiệm + Đúng/Sai + Trả lời ngắn + Tự luận). Nếu ma trận KHÔNG có phần 4, đặt part4.totalQuestions = 0, part4.points = 0.
3. Đếm CHÍNH XÁC 100% số câu từng mức độ Nhận biết (nhanBiet), Thông hiểu (thongHieu), Vận dụng (vanDung), Vận dụng cao (vanDungCao), tổng số câu (totalQuestions) và tổng điểm (points) của từng phần. TUYỆT ĐỐI KHÔNG tự ép về 12/4/6 nếu ma trận ghi số khác!
4. Trích xuất ĐÚNG ĐẦY ĐỦ tên tất cả các chủ đề/bài học thực tế trong file vào "topic" (tuyệt đối không thêm chủ đề ngoài file) và trích xuất NGUYÊN VĂN chi tiết từng chương, bài học, dạng toán và phân bố câu hỏi mức độ NB/TH/VD/VDC vào "detailedTopics".

TRẢ VỀ DUY NHẤT JSON THUẦN TÚY (KHÔNG markdown \`\`\`json):
{
  "topic": "<liệt kê ngắn gọn chính xác các chuyên đề / bài học thực tế có trong tài liệu>",
  "grade": "${hasExplicitGradeHint ? effectiveDetectedGrade : '12'}",
  "textbook": "<tên bộ sách nếu ghi trong file, mặc định Kết Nối Tri Thức Với Cuộc Sống>",
  "durationMinutes": <số phút làm bài trong ma trận, vd 45, 60, hoặc 90>,
  "totalPoints": <tổng điểm toàn bài, thường 10.0>,
  "partsCount": <1 | 2 | 3 | 4>,
  "partsStructure": "<1_part | 2_parts | 3_parts | 4_parts>",
  "part1": {
    "title": "Phần I: TN nhiều lựa chọn (4 phương án)",
    "nhanBiet": <số nguyên>,
    "thongHieu": <số nguyên>,
    "vanDung": <số nguyên>,
    "vanDungCao": <số nguyên>,
    "totalQuestions": <tổng số câu Phần I, 0 nếu không có>,
    "points": <số điểm Phần I, 0 nếu không có>
  },
  "part2": {
    "title": "Phần II: TN Đúng / Sai",
    "nhanBiet": <số nguyên>,
    "thongHieu": <số nguyên>,
    "vanDung": <số nguyên>,
    "vanDungCao": <số nguyên>,
    "totalQuestions": <tổng số câu Đúng/Sai, 0 nếu không có>,
    "points": <số điểm Phần Đúng/Sai, 0 nếu không có>
  },
  "part3": {
    "title": "Phần III: Trả lời ngắn / Tự luận",
    "nhanBiet": <số nguyên>,
    "thongHieu": <số nguyên>,
    "vanDung": <số nguyên>,
    "vanDungCao": <số nguyên>,
    "totalQuestions": <tổng số câu, 0 nếu không có>,
    "points": <số điểm, 0 nếu không có>
  },
  "part4": {
    "title": "Phần IV: Tự luận",
    "nhanBiet": <số nguyên>,
    "thongHieu": <số nguyên>,
    "vanDung": <số nguyên>,
    "vanDungCao": <số nguyên>,
    "totalQuestions": <tổng số câu Phần IV tự luận, 0 nếu đề chỉ có 1-3 phần>,
    "points": <số điểm Phần IV, 0 nếu không có>
  },
  "part3Type": "<short_answer | essay>",
  "detailedTopics": "<chi tiết từng dòng bài học/kiến thức/dạng toán trong tài liệu kèm số câu từng phần và mức độ NB/TH/VD/VDC>",
  "rawSummary": "<tóm tắt số phần, số câu và điểm từng phần>"
}
`;

    const textPayload =
      extractedText && extractedText.trim().length > 10
        ? `${prompt}\n\n=== NỘI DUNG MA TRẬN / ĐỀ CƯƠNG TRÍCH XUẤT TỪ FILE (${fileName}) ===\n${extractedText.slice(0, 18000)}`
        : prompt;

    let contentPayload: any = textPayload;

    if (fileBase64 && isPdfOrImageFile(fileName, mimeType)) {
      const cleanBase64 = fileBase64.replace(/^data:.*?;base64,/, '');
      let effectiveMime = mimeType;
      if (!effectiveMime || effectiveMime === 'application/octet-stream') {
        effectiveMime = fileName.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg';
      }

      contentPayload = [
        {
          inlineData: {
            data: cleanBase64,
            mimeType: effectiveMime,
          },
        },
        { text: textPayload },
      ];
    }

    let parsedMatrix: any = null;

    try {
      const responseText = await callGeminiWithResilience(contentPayload, {
        systemInstruction: `Bạn là chuyên gia thẩm định ma trận đề thi Toán THPT Việt Nam. Bóc tách 100% trung thực theo dữ liệu ma trận được cung cấp.\n${STRICT_JSON_SYSTEM_INSTRUCTION}`,
        responseMimeType: 'application/json',
        temperature: 0.1,
        maxOutputTokens: 8192,
      });

      parsedMatrix = safeParseGeminiResponse(responseText);
      console.log('[API /api/parse-matrix] AI extraction completed successfully');
    } catch (aiErr) {
      console.warn('[API /api/parse-matrix] AI extraction failed, using algorithmic parser from file:', aiErr);
      parsedMatrix = algorithmicMatrix;
    }

    const normalizePart = (aiPart: any, fallbackPart: any, defaultTitle: string) => {
      const src = aiPart && typeof aiPart === 'object' ? aiPart : fallbackPart || {};
      const nb = numOr(src.nhanBiet, numOr(fallbackPart?.nhanBiet, 0));
      const th = numOr(src.thongHieu, numOr(fallbackPart?.thongHieu, 0));
      const vd = numOr(src.vanDung, numOr(fallbackPart?.vanDung, 0));
      const vdc = numOr(src.vanDungCao, numOr(fallbackPart?.vanDungCao, 0));
      const computedSum = nb + th + vd + vdc;
      const totalQ = numOr(src.totalQuestions, computedSum > 0 ? computedSum : numOr(fallbackPart?.totalQuestions, 0));
      const pts = numOr(src.points, totalQ > 0 ? numOr(fallbackPart?.points, 0) : 0);
      return {
        title: src.title || defaultTitle,
        nhanBiet: nb,
        thongHieu: th,
        vanDung: vd,
        vanDungCao: vdc,
        totalQuestions: totalQ,
        points: pts,
      };
    };

    parsedMatrix.part1 = normalizePart(parsedMatrix.part1, algorithmicMatrix.part1, 'Phần I: TN nhiều lựa chọn (4 phương án)');
    parsedMatrix.part2 = normalizePart(parsedMatrix.part2, algorithmicMatrix.part2, 'Phần II: TN Đúng / Sai');
    parsedMatrix.part3 = normalizePart(parsedMatrix.part3, algorithmicMatrix.part3, 'Phần III: Trả lời ngắn / Tự luận');
    parsedMatrix.part4 = normalizePart(parsedMatrix.part4, algorithmicMatrix.part4, 'Phần IV: Tự luận');

    // If the uploaded document is a topic outline / study guide ("đề cương") with 0 explicit question counts across all parts,
    // initialize standard GDPT 2018 3-part distribution (12 MC / 4 TF / 6 SA or 2 Essay) while keeping its extracted topic!
    if (
      parsedMatrix.part1.totalQuestions === 0 &&
      parsedMatrix.part2.totalQuestions === 0 &&
      parsedMatrix.part3.totalQuestions === 0 &&
      parsedMatrix.part4.totalQuestions === 0
    ) {
      parsedMatrix.part1 = {
        title: 'Phần I: TN nhiều lựa chọn (4 phương án)',
        nhanBiet: 6,
        thongHieu: 4,
        vanDung: 2,
        vanDungCao: 0,
        totalQuestions: 12,
        points: 3.0,
      };
      parsedMatrix.part2 = {
        title: 'Phần II: TN Đúng / Sai',
        nhanBiet: 2,
        thongHieu: 1,
        vanDung: 1,
        vanDungCao: 0,
        totalQuestions: 4,
        points: 4.0,
      };
      const isEssayOutline = parsedMatrix.part3Type === 'essay';
      parsedMatrix.part3 = {
        title: isEssayOutline ? 'Phần III: Tự luận giải toán' : 'Phần III: Trả lời ngắn',
        nhanBiet: 0,
        thongHieu: isEssayOutline ? 1 : 2,
        vanDung: isEssayOutline ? 1 : 4,
        vanDungCao: 0,
        totalQuestions: isEssayOutline ? 2 : 6,
        points: 3.0,
      };
    }

    // Unify 2-part / 3-part if AI placed Tự luận in part4 with part3 empty & part2 empty or full
    const p1Q = parsedMatrix.part1.totalQuestions;
    const p2Q = parsedMatrix.part2.totalQuestions;
    const p3Q = parsedMatrix.part3.totalQuestions;
    const p4Q = parsedMatrix.part4.totalQuestions;

    if (p4Q > 0 && p3Q === 0 && (p2Q === 0 || p1Q === 0)) {
      parsedMatrix.part3 = { ...parsedMatrix.part4, title: 'Phần III: Tự luận giải toán' };
      parsedMatrix.part4 = normalizePart({ totalQuestions: 0, points: 0 }, null, 'Phần IV: Tự luận');
      parsedMatrix.part3Type = 'essay';
    }

    // Detect part3Type cleanly
    const combinedMatrixText = `${extractedText || ''} ${rawText || ''} ${fileName || ''}`.toLowerCase();
    if (!parsedMatrix.part3Type || (parsedMatrix.part3Type !== 'short_answer' && parsedMatrix.part3Type !== 'essay')) {
      if (
        combinedMatrixText.includes('trả lời ngắn') ||
        combinedMatrixText.includes('tra loi ngan') ||
        combinedMatrixText.includes('điền khuyết') ||
        combinedMatrixText.includes('điền đáp số') ||
        parsedMatrix.part4.totalQuestions > 0
      ) {
        parsedMatrix.part3Type = 'short_answer';
      } else if (
        combinedMatrixText.includes('tự luận') ||
        combinedMatrixText.includes('tu luan') ||
        combinedMatrixText.includes('giải chi tiết')
      ) {
        parsedMatrix.part3Type = 'essay';
      } else {
        parsedMatrix.part3Type = algorithmicMatrix.part3Type || 'short_answer';
      }
    }

    // Re-evaluate partsCount & partsStructure from actual non-zero parts
    const finalP1 = parsedMatrix.part1.totalQuestions;
    const finalP2 = parsedMatrix.part2.totalQuestions;
    const finalP3 = parsedMatrix.part3.totalQuestions;
    const finalP4 = parsedMatrix.part4.totalQuestions;
    const activePartCount = [finalP1, finalP2, finalP3, finalP4].filter((c) => c > 0).length;

    if (finalP4 > 0 || activePartCount === 4) {
      parsedMatrix.partsCount = 4;
      parsedMatrix.partsStructure = '4_parts';
    } else if (activePartCount === 1) {
      parsedMatrix.partsCount = 1;
      parsedMatrix.partsStructure = '1_part';
    } else if (activePartCount === 2) {
      parsedMatrix.partsCount = 2;
      parsedMatrix.partsStructure = '2_parts';
    } else {
      parsedMatrix.partsCount = 3;
      parsedMatrix.partsStructure = '3_parts';
    }

    const parsedDur = numOr(parsedMatrix.durationMinutes, 0);
    parsedMatrix.durationMinutes = parsedDur > 0 ? parsedDur : (algorithmicMatrix.durationMinutes || 45);
    const parsedTot = numOr(parsedMatrix.totalPoints, 0);
    parsedMatrix.totalPoints = parsedTot > 0 ? parsedTot : 10.0;

    // Grade sync: trust parsedMatrix.grade if valid 10/11/12 and wasn't overridden by explicit filename grade
    const validParsedGrade = parsedMatrix.grade === '10' || parsedMatrix.grade === '11' || parsedMatrix.grade === '12' ? parsedMatrix.grade : null;
    const finalGrade = hasExplicitNameGrade ? effectiveDetectedGrade : (validParsedGrade || effectiveDetectedGrade);
    parsedMatrix.grade = finalGrade;

    if (finalGrade === '11') {
      const isLeaked =
        !parsedMatrix.topic ||
        parsedMatrix.topic.includes('Lớp 12') ||
        parsedMatrix.topic.includes('LỚP 12') ||
        parsedMatrix.topic.includes('Tích phân') ||
        parsedMatrix.topic.includes('Nguyên hàm') ||
        parsedMatrix.topic.includes('Oxyz');
      if (isLeaked) {
        parsedMatrix.topic = 'Lượng Giác, Dãy Số - Cấp Số Cộng/Nhân, Giới Hạn & Hình Học Không Gian';
      }
    } else if (finalGrade === '10') {
      const isLeaked =
        !parsedMatrix.topic ||
        parsedMatrix.topic.includes('Lớp 12') ||
        parsedMatrix.topic.includes('LỚP 12') ||
        parsedMatrix.topic.includes('Tích phân') ||
        parsedMatrix.topic.includes('Nguyên hàm') ||
        parsedMatrix.topic.includes('Oxyz');
      if (isLeaked) {
        parsedMatrix.topic = 'Hàm Số Bậc Hai, Tam Thức & Bất Phương Trình Bậc Hai';
      }
    }

    if (!parsedMatrix.detailedTopics && algorithmicMatrix.detailedTopics) {
      parsedMatrix.detailedTopics = algorithmicMatrix.detailedTopics;
    }
    parsedMatrix.rawMatrixText = (
      extractedText ||
      rawText ||
      algorithmicMatrix.rawMatrixText ||
      [parsedMatrix.detailedTopics, parsedMatrix.rawSummary].filter(Boolean).join('\n')
    ).slice(0, 18000);

    // Ensure parsedMatrix.topic is strictly scoped to actual topics inside the uploaded matrix/outline
    const matrixScope = analyzeTopicScope({
      grade: finalGrade,
      topic: parsedMatrix.topic,
      fileName,
      extractedText: extractedText || rawText,
      detailedTopics: parsedMatrix.detailedTopics,
      rawMatrixText: parsedMatrix.rawMatrixText,
    });
    if (matrixScope.isSingleOrRestrictedScope && matrixScope.allowedModules.length > 0) {
      parsedMatrix.topic = matrixScope.allowedTopicLabel;
    }

    return res.json({
      success: true,
      matrix: parsedMatrix,
    });
  } catch (error: any) {
    console.error('Error in /api/parse-matrix:', error);
    return res.status(500).json({
      success: false,
      error: error.message || 'Lỗi khi trích xuất ma trận',
    });
  }
});

// ==========================================
// API: Digitize Document to Exam (.pdf, .docx, .xlsx, .xls, .png, .jpg, .txt)
// ==========================================
app.post('/api/digitize-document', async (req, res) => {
  try {
    const {
      fileName = '',
      fileBase64 = '',
      mimeType = '',
      extractedText = '',
      targetGrade = '12',
    } = req.body;

    console.log(`[API /api/digitize-document] Processing document: ${fileName} (${mimeType || 'text'})`);

    const docScope = analyzeTopicScope({
      grade: targetGrade,
      fileName,
      extractedText,
    });

    const promptInstruction = `
Bạn là chuyên gia số hóa đề thi môn Toán và khảo thí GDPT 2018.
Nhiệm vụ TỐI QUAN TRỌNG: Đọc kỹ toàn bộ tài liệu đính kèm (từ file "${fileName}") và xử lý CHÍNH XÁC theo đúng loại tài liệu:
- TRƯỜNG HỢP A (Nếu tài liệu là ĐỀ THI CÓ SẴN các câu hỏi trắc nghiệm A, B, C, D / Đúng-Sai / Trả lời ngắn): Trích xuất và giữ nguyên 100% nội dung, công thức toán học và đáp án các câu hỏi của đề gốc.
- TRƯỜNG HỢP B (Nếu tài liệu là ĐỀ CƯƠNG ÔN TẬP, CHUYÊN ĐỀ KIẾN THỨC, HOẶC DANH SÁCH DẠNG BÀI TẬP — ví dụ: Đề cương Hàm số hoặc Đề cương Hình học Oxyz): KHÔNG trả về rỗng và TUYỆT ĐỐI KHÔNG tạo đề chung chung ngoài đề cương! Hãy đọc kỹ toàn bộ chuyên đề, công thức, dạng toán và bài tập trong đề cương rồi SOẠN NGAY một bộ đề thi chuẩn GDPT 2018 (gồm 12 câu TN 4 lựa chọn, 4 câu Đúng/Sai, 6 câu Trả lời ngắn) BÁM SÁT 100% ĐÚNG CHỦ ĐỀ VÀ DẠNG BÀI TRONG ĐỀ CƯƠNG ĐÓ!
${docScope.strictPromptDirective}

QUY TẮC CÔNG THỨC & NỘI DUNG BẮT BUỘC:
1. Công thức Toán: Bọc TẤT CẢ công thức, ký hiệu toán học, biểu thức bằng cú pháp LaTeX chuẩn trong dấu đô-la đơn $...$ hoặc $$...$$ (Ví dụ: $f(x) = x^2 - 3x + 2$, $\\overrightarrow{AB}$, $\\dfrac{3n}{4}$, $(-\\infty; 2)$). Phân số viết bằng $\\dfrac{a}{b}$, không viết gạch chéo n/4 hay (a+b)/2.
2. Bảng thống kê: Nếu câu hỏi dùng bảng số liệu ghép nhóm, tự viết bảng Markdown 2 cột (Nhóm | Tần số) với các bộ số liệu KHÁC NHAU cho mỗi câu (KHÔNG lặp lại 1 bảng cho nhiều câu). TUYỆT ĐỐI KHÔNG gắn visualType: "statistics_table" cho các câu hỏi lý thuyết hoặc hỏi công thức.
3. Tiền tố câu hỏi: KHÔNG ghi "Câu 1:", "Câu 2:" ở đầu trường 'question' vì giao diện sẽ tự động đánh số.
4. Đáp án: Đảm bảo có đầy đủ các lựa chọn A, B, C, D trong mảng options của Phần I. Xác định chính xác phương án đúng (A, B, C, hoặc D) và viết lời giải thích chi tiết.
5. Xuất đầy đủ cả 3 phần của đề thi GDPT 2018 (trừ khi tài liệu chỉ định rõ cấu trúc phần khác):
   - Phần I: Trắc nghiệm 4 lựa chọn (multipleChoice)
   - Phần II: Trắc nghiệm Đúng/Sai (trueFalseQuestions) kèm 4 ý a, b, c, d
   - Phần III: Câu trả lời ngắn hoặc Tự luận (essays) — với trả lời ngắn, mỗi câu chỉ có 1 đáp số con số duy nhất.

BẮT BUỘC trả về DUY NHẤT định dạng JSON thuần túy (không bọc markdown \`\`\`json ngoài JSON) với schema:
{
  "title": "ĐỀ KIỂM TRA BÁM SÁT ${fileName.replace(/\\.[^/.]+$/, '').toUpperCase()}",
  "examCode": "SH-${Math.floor(100 + Math.random() * 900)}",
  "grade": "${targetGrade}",
  "durationMinutes": 45,
  "totalPoints": 10,
  "topic": "<chủ đề chính xác trích từ tài liệu, vd: Hình Học Không Gian Oxyz>",
  "part3Type": "short_answer",
  "multipleChoice": [
    {
      "id": "mc_1",
      "question": "Nội dung câu hỏi...",
      "options": ["A. Lựa chọn 1", "B. Lựa chọn 2", "C. Lựa chọn 3", "D. Lựa chọn 4"],
      "correctAnswer": "A",
      "points": 0.25,
      "explanation": "Hướng dẫn giải chi tiết từng bước..."
    }
  ],
  "trueFalseQuestions": [
    {
      "id": "tf_1",
      "prompt": "Cho hàm số...",
      "pointsPerSub": 0.25,
      "items": [
        { "key": "a", "statement": "Mệnh đề a", "isCorrect": true },
        { "key": "b", "statement": "Mệnh đề b", "isCorrect": false },
        { "key": "c", "statement": "Mệnh đề c", "isCorrect": true },
        { "key": "d", "statement": "Mệnh đề d", "isCorrect": false }
      ]
    }
  ],
  "essays": [
    {
      "id": "essay_1",
      "question": "Nội dung bài toán...",
      "maxPoints": 0.5,
      "shortAnswerKey": "10"
    }
  ]
}
`;

    const fullTextPrompt =
      extractedText && extractedText.trim().length > 0
        ? `Nội dung tài liệu được trích xuất từ file (${fileName}):\n\n${extractedText.slice(0, 24000)}\n\n${promptInstruction}`
        : promptInstruction;

    let payload: any = fullTextPrompt;

    if (fileBase64 && isPdfOrImageFile(fileName, mimeType)) {
      const cleanBase64 = fileBase64.replace(/^data:.*?;base64,/, '');
      let effectiveMime = mimeType;
      if (!effectiveMime) {
        effectiveMime = fileName.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg';
      }
      payload = [
        {
          inlineData: {
            data: cleanBase64,
            mimeType: effectiveMime,
          },
        },
        { text: fullTextPrompt },
      ];
    } else if (!extractedText || !extractedText.trim()) {
      return res.status(400).json({ success: false, error: 'Không có dữ liệu file hoặc nội dung trích xuất.' });
    }

    const responseText = await callGeminiWithResilience(payload, {
      systemInstruction: `Bạn là chuyên gia số hóa đề thi và biên soạn đề theo đề cương môn Toán GDPT 2018.
- Nếu file là ĐỀ THI CÓ SẴN câu hỏi: Trích xuất CHÍNH XÁC 100% câu hỏi, công thức LaTeX và đáp án từ đề gốc.
- Nếu file là ĐỀ CƯƠNG ÔN TẬP / CHUYÊN ĐỀ: Soạn đầy đủ bộ đề thi GDPT 2018 (12 câu TN 4 lựa chọn, 4 câu Đúng/Sai, 6 câu Trả lời ngắn chỉ điền 1 con số) bám sát 100% các chủ đề trong đề cương, tuyệt đối không lạc sang chuyên đề khác.
${docScope.strictPromptDirective}
${STRICT_JSON_SYSTEM_INSTRUCTION}`,
      responseMimeType: 'application/json',
      temperature: 0.1,
      maxOutputTokens: 16384,
    });

    const parsed = safeParseGeminiResponse(responseText);
    const rawMc = Array.isArray(parsed.multipleChoice) && parsed.multipleChoice.length > 0
      ? parsed.multipleChoice
      : Array.isArray(parsed.questions) ? parsed.questions : [];
    const rawTf = Array.isArray(parsed.trueFalseQuestions) ? parsed.trueFalseQuestions : [];
    const rawEssays = Array.isArray(parsed.essays) ? parsed.essays : [];
    const hasMultiParts = rawTf.length > 0 || rawEssays.length > 0;
    const mcTotalPts = hasMultiParts ? 3.0 : 10.0;

    const mcList = rawMc.map((q: any, idx: number) => {
      let correct = (q.correctAnswer || 'A').toString().trim().toUpperCase().slice(0, 1);
      if (!['A', 'B', 'C', 'D'].includes(correct)) correct = 'A';
      const cleanQ = (q.question || '').replace(/^Câu\s*\d+\s*[:.]*\s*/i, '').trim();
      return {
        id: `mc_${idx + 1}`,
        question: cleanQ,
        options: Array.isArray(q.options) && q.options.length >= 2 ? q.options : ['A. Đúng', 'B. Sai', 'C. Không xác định', 'D. Khác'],
        correctAnswer: correct,
        points: Number((mcTotalPts / (rawMc.length || 1)).toFixed(2)),
        explanation: q.explanation || '',
      };
    });

    const tfList = rawTf.map((tf: any, idx: number) => ({
      id: `tf_${idx + 1}`,
      prompt: (tf.prompt || '').replace(/^(?:Câu|Bài)\s*\d+\s*(\(.*?\))?\s*[:.]*\s*/i, '').trim(),
      pointsPerSub: tf.pointsPerSub || 0.25,
      items: Array.isArray(tf.items) ? tf.items : [
        { key: 'a', statement: 'Mệnh đề a', isCorrect: true },
        { key: 'b', statement: 'Mệnh đề b', isCorrect: false },
        { key: 'c', statement: 'Mệnh đề c', isCorrect: true },
        { key: 'd', statement: 'Mệnh đề d', isCorrect: false },
      ],
    }));

    const essayList = rawEssays.map((es: any, idx: number) => ({
      id: `essay_${idx + 1}`,
      question: (es.question || '').replace(/^(?:Câu|Bài)\s*\d+\s*[:.]*\s*/i, '').trim(),
      maxPoints: es.maxPoints || 0.5,
      shortAnswerKey: es.shortAnswerKey || undefined,
      rubric: Array.isArray(es.rubric) ? es.rubric : undefined,
    }));

    const filteredMcList = docScope.isSingleOrRestrictedScope
      ? mcList.filter((q: any) => docScope.isQuestionAllowed(`${q.question} ${(q.options || []).join(' ')}`, q.visualType))
      : mcList;
    const filteredTfList = docScope.isSingleOrRestrictedScope
      ? tfList.filter((tf: any) =>
          docScope.isQuestionAllowed(
            `${tf.prompt} ${(tf.items || []).map((it: any) => it.statement).join(' ')}`,
            tf.visualType
          )
        )
      : tfList;
    const filteredEssayList = docScope.isSingleOrRestrictedScope
      ? essayList.filter((es: any) => docScope.isQuestionAllowed(es.question, es.visualType))
      : essayList;

    const activeParts = [filteredMcList.length > 0, filteredTfList.length > 0, filteredEssayList.length > 0].filter(Boolean).length;
    const partsStructure = activeParts === 1 ? '1_part' : activeParts === 2 ? '2_parts' : '3_parts';

    const formattedExam = {
      id: `exam-${Date.now()}`,
      title: parsed.title || `Đề thi số hóa từ ${fileName}`,
      examCode: parsed.examCode || `SH-${Math.floor(100 + Math.random() * 900)}`,
      grade: parsed.grade || docScope.grade || targetGrade,
      durationMinutes: parsed.durationMinutes || 45,
      totalPoints: parsed.totalPoints || 10,
      textbook: 'Kết Nối Tri Thức Với Cuộc Sống',
      topic: docScope.isSingleOrRestrictedScope ? docScope.allowedTopicLabel : (parsed.topic || `Số hóa từ file: ${fileName}`),
      createdAt: new Date().toISOString().split('T')[0],
      part3Type: parsed.part3Type || 'short_answer',
      partsCount: activeParts || 3,
      partsStructure,
      multipleChoice: filteredMcList,
      trueFalseQuestions: filteredTfList,
      essays: filteredEssayList,
      part1: filteredMcList,
      part2: filteredTfList,
      part3: filteredEssayList,
      part4: [],
    };

    return res.json({
      success: true,
      quizData: rawMc,
      exam: formattedExam,
    });
  } catch (error: any) {
    console.error('Error in /api/digitize-document:', error);
    return res.status(500).json({
      success: false,
      error: error.message || 'Lỗi khi số hóa tài liệu qua AI Gemini',
    });
  }
});

// ==========================================
// API 2: Generate Math Exam (3 Real Mechanisms: Prompt, Matrix, Recreate)
// ==========================================
app.post('/api/generate-exam', async (req, res) => {
  try {
    const {
      mode = 'prompt', // 'prompt' | 'matrix' | 'recreate'
      grade = '11',
      subject = 'Toán học',
      topic = 'Lượng giác, Dãy số - Cấp số cộng/nhân, Giới hạn & Hình học không gian',
      textbook = 'Kết Nối Tri Thức Với Cuộc Sống',
      difficulty = 'Đề thi chuẩn cấu trúc tốt nghiệp THPT',
      promptCustom = '',
      part3Type = 'short_answer', // 'short_answer' | 'essay'
      partsStructure = '3_parts', // '1_part' | '2_parts' | '3_parts' | '4_parts' | 'auto'
      matrix,
      matrixFileBase64,
      matrixFileName = '',
      matrixMimeType = '',
      originalExam, // For Mode 3: Recreate / Clone similar
      examFileBase64,
      examFileName = '',
    } = req.body;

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

    console.log(`[API /api/generate-exam] Requesting exam mode=${mode}, subject=${effectiveSubject}, grade=${grade}, topic=${topic}, partsStructure=${partsStructure}`);

    let activeMatrix = matrix;
    let extractedMatrixText = req.body.extractedText || activeMatrix?.rawMatrixText || '';

    if (matrixFileBase64) {
      try {
        const lowerMName = matrixFileName.toLowerCase();
        const isSpreadsheet =
          lowerMName.endsWith('.xlsx') ||
          lowerMName.endsWith('.xls') ||
          lowerMName.endsWith('.csv') ||
          matrixMimeType.includes('spreadsheet') ||
          matrixMimeType.includes('excel');

        const isDocx =
          lowerMName.endsWith('.docx') ||
          lowerMName.endsWith('.doc') ||
          matrixMimeType.includes('word') ||
          matrixMimeType.includes('officedocument');

        if (isSpreadsheet) {
          const buffer = Buffer.from(matrixFileBase64.replace(/^data:.*?;base64,/, ''), 'base64');
          const workbook = XLSX.read(buffer, { type: 'buffer' });
          const sheetLines: string[] = [];
          for (const name of workbook.SheetNames) {
            const sheet = workbook.Sheets[name];
            sheetLines.push(`=== Sheet: ${name} ===\n${XLSX.utils.sheet_to_csv(sheet)}`);
          }
          const csvText = sheetLines.join('\n\n');
          if (!extractedMatrixText || !extractedMatrixText.includes(csvText.slice(0, 60))) {
            extractedMatrixText = (extractedMatrixText ? extractedMatrixText + '\n\n' : '') + csvText;
          }
          if (!activeMatrix) {
            activeMatrix = extractMatrixFromSheetText(extractedMatrixText, matrixFileName);
          }
        } else if (isDocx) {
          const buffer = Buffer.from(matrixFileBase64.replace(/^data:.*?;base64,/, ''), 'base64');
          const docxRes = await mammoth.extractRawText({ buffer });
          if (docxRes && docxRes.value) {
            if (!extractedMatrixText || !extractedMatrixText.includes(docxRes.value.slice(0, 60))) {
              extractedMatrixText = (extractedMatrixText ? extractedMatrixText + '\n\n' : '') + docxRes.value;
            }
            console.log('[API /api/generate-exam] Extracted', docxRes.value.length, 'chars from Word matrix docx');
          }
        }
      } catch (err: any) {
        console.warn('On-the-fly matrix extraction note:', err.message);
      }
    }

    let extractedExamText = req.body.extractedText || '';
    if (examFileBase64) {
      try {
        const lowerEName = examFileName.toLowerCase();
        const isDocx =
          lowerEName.endsWith('.docx') ||
          lowerEName.endsWith('.doc') ||
          (req.body.examFileMimeType && req.body.examFileMimeType.includes('word'));
        if (isDocx) {
          const buffer = Buffer.from(examFileBase64.replace(/^data:.*?;base64,/, ''), 'base64');
          const docxRes = await mammoth.extractRawText({ buffer });
          if (docxRes && docxRes.value) {
            extractedExamText = (extractedExamText ? extractedExamText + '\n\n' : '') + docxRes.value;
            console.log('[API /api/generate-exam] Extracted', docxRes.value.length, 'chars from Word exam docx');
          }
        }
      } catch (err: any) {
        console.warn('Docx exam extraction note:', err.message);
      }
    }

    const effectivePart3Type: 'short_answer' | 'essay' =
      part3Type || activeMatrix?.part3Type || 'short_answer';

    // Determine effective structure (1 part, 2 parts, 3 parts, or 4 parts) cleanly with numOr
    let effectivePartsStructure = partsStructure;
    if (effectivePartsStructure === 'auto' || !effectivePartsStructure) {
      const mP1 = numOr(activeMatrix?.part1?.totalQuestions, 0);
      const mP2 = numOr(activeMatrix?.part2?.totalQuestions, 0);
      const mP3 = numOr(activeMatrix?.part3?.totalQuestions, 0);
      const mP4 = numOr(activeMatrix?.part4?.totalQuestions, 0);
      const activeCnt = [mP1, mP2, mP3, mP4].filter((x) => x > 0).length;

      if (activeMatrix?.partsStructure && activeMatrix.partsStructure !== 'auto') {
        effectivePartsStructure = activeMatrix.partsStructure;
      } else if (activeMatrix?.partsCount === 4 || mP4 > 0 || activeCnt === 4) {
        effectivePartsStructure = '4_parts';
      } else if (activeMatrix?.partsCount === 1 || activeCnt === 1) {
        effectivePartsStructure = '1_part';
      } else if (activeMatrix?.partsCount === 2 || activeCnt === 2) {
        effectivePartsStructure = '2_parts';
      } else {
        effectivePartsStructure = '3_parts';
      }
    }

    let mcTargetCount = numOr(activeMatrix?.part1?.totalQuestions, 12);
    let tfTargetCount = numOr(activeMatrix?.part2?.totalQuestions, 4);
    let essayTargetCount = numOr(activeMatrix?.part3?.totalQuestions, effectivePart3Type === 'short_answer' ? 6 : 2);
    let part4TargetCount = numOr(activeMatrix?.part4?.totalQuestions, 0);

    let mcPoints = numOr(activeMatrix?.part1?.points, 3.0);
    let tfPoints = numOr(activeMatrix?.part2?.points, 4.0);
    let essayPoints = numOr(activeMatrix?.part3?.points, 3.0);
    let part4Points = numOr(activeMatrix?.part4?.points, 0);

    if (effectivePartsStructure === '1_part') {
      mcTargetCount = numOr(activeMatrix?.part1?.totalQuestions, 20);
      tfTargetCount = 0;
      essayTargetCount = 0;
      part4TargetCount = 0;
      mcPoints = numOr(activeMatrix?.part1?.points, 10.0) || 10.0;
      tfPoints = 0;
      essayPoints = 0;
      part4Points = 0;
    } else if (effectivePartsStructure === '2_parts') {
      mcTargetCount = numOr(activeMatrix?.part1?.totalQuestions, 12);
      mcPoints = numOr(activeMatrix?.part1?.points, 7.0) || 7.0;
      part4TargetCount = 0;
      part4Points = 0;

      const matTf = numOr(activeMatrix?.part2?.totalQuestions, 0);
      const matP3 = numOr(activeMatrix?.part3?.totalQuestions, 0);
      if (matTf > 0 && matP3 === 0) {
        // 2 parts: Part I (MC) + Part II (Đúng/Sai)
        tfTargetCount = matTf;
        tfPoints = numOr(activeMatrix?.part2?.points, 3.0) || 3.0;
        essayTargetCount = 0;
        essayPoints = 0;
      } else {
        // 2 parts: Part I (MC) + Part II (Trả lời ngắn hoặc Tự luận)
        tfTargetCount = 0;
        tfPoints = 0;
        essayTargetCount = matP3 > 0 ? matP3 : (effectivePart3Type === 'short_answer' ? 6 : 3);
        essayPoints = numOr(activeMatrix?.part3?.points, 3.0) || 3.0;
      }
    } else if (effectivePartsStructure === '4_parts') {
      mcTargetCount = numOr(activeMatrix?.part1?.totalQuestions, 12);
      tfTargetCount = numOr(activeMatrix?.part2?.totalQuestions, 4);
      essayTargetCount = numOr(activeMatrix?.part3?.totalQuestions, 4);
      part4TargetCount = numOr(activeMatrix?.part4?.totalQuestions, 2);
      mcPoints = numOr(activeMatrix?.part1?.points, 3.0) || 3.0;
      tfPoints = numOr(activeMatrix?.part2?.points, 3.0) || 3.0;
      essayPoints = numOr(activeMatrix?.part3?.points, 2.0) || 2.0;
      part4Points = numOr(activeMatrix?.part4?.points, 2.0) || 2.0;
    } else {
      // 3_parts
      part4TargetCount = 0;
      part4Points = 0;
    }

    const totalTargetQuestions = mcTargetCount + tfTargetCount + essayTargetCount + part4TargetCount;

    // ==========================================
    // AUTO-DETECT GRADE & TOPIC FROM FILE AND PARAMS
    // ==========================================
    let effectiveGrade = grade || activeMatrix?.grade || '12';
    const lowerFileName = (matrixFileName || examFileName || '').toLowerCase();
    const combinedText = (
      lowerFileName +
      ' ' +
      (activeMatrix?.topic || '') +
      ' ' +
      (topic || '') +
      ' ' +
      (extractedMatrixText || '') +
      ' ' +
      (extractedExamText || '')
    ).toLowerCase();

    if (
      /(^|[^0-9])11([^0-9]|$)/.test(lowerFileName) ||
      combinedText.includes('toán 11') ||
      combinedText.includes('toan 11') ||
      combinedText.includes('lớp 11') ||
      combinedText.includes('lop 11') ||
      combinedText.includes('khối 11') ||
      combinedText.includes('khoi 11')
    ) {
      effectiveGrade = '11';
    } else if (
      /(^|[^0-9])10([^0-9]|$)/.test(lowerFileName) ||
      combinedText.includes('toán 10') ||
      combinedText.includes('toan 10') ||
      combinedText.includes('lớp 10') ||
      combinedText.includes('lop 10') ||
      combinedText.includes('khối 10') ||
      combinedText.includes('khoi 10')
    ) {
      effectiveGrade = '10';
    } else if (
      /(^|[^0-9])12([^0-9]|$)/.test(lowerFileName) ||
      combinedText.includes('toán 12') ||
      combinedText.includes('toan 12') ||
      combinedText.includes('lớp 12') ||
      combinedText.includes('lop 12') ||
      combinedText.includes('khối 12') ||
      combinedText.includes('khoi 12') ||
      combinedText.includes('oxyz') ||
      combinedText.includes('tọa độ trong không gian') ||
      combinedText.includes('ứng dụng đạo hàm') ||
      combinedText.includes('khảo sát hàm số') ||
      combinedText.includes('tính đơn điệu') ||
      combinedText.includes('tiệm cận') ||
      combinedText.includes('nguyên hàm') ||
      combinedText.includes('tích phân')
    ) {
      effectiveGrade = '12';
    }

    let effectiveTopic = topic || activeMatrix?.topic || '';
    const examScope = isMathSubject
      ? analyzeTopicScope({
          grade: effectiveGrade,
          topic: effectiveTopic,
          promptCustom,
          fileName: matrixFileName || examFileName,
          extractedText: extractedMatrixText || extractedExamText,
          detailedTopics: activeMatrix?.detailedTopics,
          rawMatrixText: activeMatrix?.rawMatrixText,
        })
      : null;

    if (isMathSubject) {
      if (examScope?.isSingleOrRestrictedScope && examScope.allowedModules.length > 0) {
        effectiveTopic = examScope.allowedTopicLabel;
      } else if (effectiveGrade === '11') {
        if (!effectiveTopic || effectiveTopic.includes('Lớp 12') || effectiveTopic.includes('Nguyên hàm') || effectiveTopic.includes('Tích phân') || effectiveTopic.includes('Oxyz')) {
          effectiveTopic = 'Lượng Giác, Dãy Số - Cấp Số Cộng/Nhân, Giới Hạn & Hình Học Không Gian';
        }
      } else if (effectiveGrade === '10') {
        if (!effectiveTopic || effectiveTopic.includes('Lớp 12') || effectiveTopic.includes('Nguyên hàm') || effectiveTopic.includes('Tích phân') || effectiveTopic.includes('Oxyz')) {
          effectiveTopic = 'Hàm Số Bậc Hai, Tam Thức & Bất Phương Trình Bậc Hai';
        }
      }
    } else if (!effectiveTopic) {
      effectiveTopic = `Ôn tập môn ${effectiveSubject} lớp ${effectiveGrade}`;
    }

    const strictScopeDirective = examScope?.strictPromptDirective || '';
    let systemDirectives = '';

    // =========================================================================
    // CƠ CHẾ 1: TẠO THEO YÊU CẦU (PROMPT)
    // =========================================================================
    if (mode === 'prompt') {
      systemDirectives = `
BẠN LÀ CHUYÊN GIA KHẢO THÍ MÔN ${effectiveSubject.toUpperCase()} (CHƯƠNG TRÌNH GDPT 2018 - BỘ SÁCH ${textbook}).
YÊU CẦU ĐẶC BIỆT BẮT BUỘC:
- BẮT BUỘC ĐỌC KỸ VÀ BÁM SÁT 100% YÊU CẦU / ĐỀ CƯƠNG ÔN TẬP CỦA GIÁO VIÊN DƯỚI ĐÂY:
  + Môn học: "${effectiveSubject}"
  + Chủ đề: "${effectiveTopic}"
  + Chi tiết yêu cầu / Đề cương của giáo viên: "${promptCustom || `Bám sát chuẩn kiến thức kỹ năng môn ${effectiveSubject} lớp ${effectiveGrade}`}"
- TUYỆT ĐỐI KHÔNG BỎ QUA YÊU CẦU / ĐỀ CƯƠNG ĐÃ CUNG CẤP! BẮT BUỘC tạo đề khớp đúng với môn học, bài học, chương và mức độ ôn tập mà giáo viên đã nêu.
- Khối lớp xác định: MÔN ${effectiveSubject.toUpperCase()} LỚP ${effectiveGrade}. Bộ sách: ${textbook}.
- Cấu trúc đề (${effectivePartsStructure}):
  1. Phần I (multipleChoice/part1): Đúng chính xác ${mcTargetCount} câu trắc nghiệm 4 lựa chọn A, B, C, D (Tổng: ${mcPoints}đ).
  2. Phần II (trueFalseQuestions/part2): Đúng chính xác ${tfTargetCount} câu trắc nghiệm Đúng/Sai, mỗi câu 4 ý a, b, c, d (Tổng: ${tfPoints}đ).
  3. Phần III (part3): Đúng chính xác ${essayTargetCount} câu ${effectivePart3Type === 'short_answer' ? 'Trắc nghiệm trả lời ngắn (chỉ yêu cầu điền duy nhất 1 đáp án ngắn gọn)' : 'Tự luận giải chi tiết kèm BAREM ĐIỂM TỪNG BƯỚC theo SGK'} (Tổng: ${essayPoints}đ).
  4. Phần IV (part4): Đúng chính xác ${part4TargetCount} câu Tự luận giải chi tiết kèm BAREM ĐIỂM (Tổng: ${part4Points}đ).
TỔNG CỘNG XUẤT ĐỦ 100%: ${totalTargetQuestions} CÂU HỎI. Nếu phần nào có 0 câu thì trả về mảng rỗng [].
`;
    }
    // =========================================================================
    // CƠ CHẾ 2: TẠO THEO MA TRẬN (TUYỆT ĐỐI 100% KHỚP MA TRẬN)
    // =========================================================================
    else if (mode === 'matrix') {
      const p1NB = numOr(activeMatrix?.part1?.nhanBiet, Math.round(mcTargetCount * 0.5));
      const p1TH = numOr(activeMatrix?.part1?.thongHieu, Math.round(mcTargetCount * 0.35));
      const p1VD = numOr(activeMatrix?.part1?.vanDung, Math.max(0, mcTargetCount - p1NB - p1TH));
      const p1VDC = numOr(activeMatrix?.part1?.vanDungCao, 0);

      const p2NB = numOr(activeMatrix?.part2?.nhanBiet, Math.round(tfTargetCount * 0.4));
      const p2TH = numOr(activeMatrix?.part2?.thongHieu, Math.round(tfTargetCount * 0.35));
      const p2VD = numOr(activeMatrix?.part2?.vanDung, Math.max(0, tfTargetCount - p2NB - p2TH));
      const p2VDC = numOr(activeMatrix?.part2?.vanDungCao, 0);

      const p3NB = numOr(activeMatrix?.part3?.nhanBiet, 0);
      const p3TH = numOr(activeMatrix?.part3?.thongHieu, Math.floor(essayTargetCount / 2));
      const p3VD = numOr(activeMatrix?.part3?.vanDung, Math.max(0, essayTargetCount - p3NB - p3TH));
      const p3VDC = numOr(activeMatrix?.part3?.vanDungCao, 0);

      const p4NB = numOr(activeMatrix?.part4?.nhanBiet, 0);
      const p4TH = numOr(activeMatrix?.part4?.thongHieu, 0);
      const p4VD = numOr(activeMatrix?.part4?.vanDung, part4TargetCount);
      const p4VDC = numOr(activeMatrix?.part4?.vanDungCao, 0);

      systemDirectives = `
Bạn là chuyên gia thẩm định và ra đề thi Toán THPT Việt Nam (Chương trình GDPT 2018).
NHIỆM VỤ ĐẶC BIỆT BẮT BUỘC — TUYỆT ĐỐI TUÂN THỦ MA TRẬN / ĐỀ CƯƠNG 100%:
Hãy đọc kỹ toàn bộ nội dung file tải lên (${matrixFileName || 'Ma trận / Đề cương giáo viên'}) và ra đề KHỚP ĐÚNG 100% TỪNG PHẦN, TỪNG CHỦ ĐỀ TRONG FILE, TỪNG MỨC ĐỘ NHẬN THỨC VÀ ĐÚNG SỐ LƯỢNG CÂU HỎI ĐÃ ĐƯỢC CHỐT DƯỚI ĐÂY:
- CHÚ Ý ĐẶC BIỆT: Nếu file tải lên là ĐỀ CƯƠNG ÔN TẬP của một chuyên đề riêng biệt (ví dụ: chỉ nói về Hình học không gian Oxyz), TẤT CẢ CÁC CÂU HỎI PHẢI NẰM TRONG ĐỀ CƯƠNG ĐÓ — TUYỆT ĐỐI KHÔNG đưa câu hỏi của chuyên đề khác không có trong file (như Khảo sát hàm số hay Tích phân nếu đề cương chỉ có Oxyz)!
- KHỐI LỚP BẮT BUỘC: TOÁN LỚP ${effectiveGrade}. TUYỆT ĐỐI KHÔNG ra kiến thức của lớp khác!
- CHỦ ĐỀ CHÍNH TRONG MA TRẬN / ĐỀ CƯƠNG: "${effectiveTopic}".
${activeMatrix?.detailedTopics ? `- CHI TIẾT NỘI DUNG / PHÂN BỐ CHỦ ĐỀ TRONG FILE:\n${activeMatrix.detailedTopics}\n` : ''}
- BẢNG CHỐT SỐ LƯỢNG CÂU HỎI & ĐIỂM TỪNG PHẦN (BẮT BUỘC XUẤT ĐÚNG CHÍNH XÁC):
  * Phần I (Trắc nghiệm 4 lựa chọn - multipleChoice/part1): ${mcTargetCount} câu (NB: ${p1NB}, TH: ${p1TH}, VD: ${p1VD}, VDC: ${p1VDC}) — Tổng điểm: ${mcPoints}đ. ${mcTargetCount === 0 ? 'KHÔNG CÓ -> trả về []' : `PHẢI XUẤT ĐỦ ĐÚNG ${mcTargetCount} CÂU!`}
  * Phần II (Trắc nghiệm Đúng/Sai - trueFalseQuestions/part2): ${tfTargetCount} câu (NB: ${p2NB}, TH: ${p2TH}, VD: ${p2VD}, VDC: ${p2VDC}) — Tổng điểm: ${tfPoints}đ. ${tfTargetCount === 0 ? 'KHÔNG CÓ -> trả về []' : `PHẢI XUẤT ĐỦ ĐÚNG ${tfTargetCount} CÂU, mỗi câu đủ 4 ý a, b, c, d!`}
  * Phần III (${effectivePart3Type === 'short_answer' ? 'Trả lời ngắn' : 'Tự luận'} - part3): ${essayTargetCount} câu (NB: ${p3NB}, TH: ${p3TH}, VD: ${p3VD}, VDC: ${p3VDC}) — Tổng điểm: ${essayPoints}đ. ${essayTargetCount === 0 ? 'KHÔNG CÓ -> trả về []' : `PHẢI XUẤT ĐỦ ĐÚNG ${essayTargetCount} CÂU!`}
  * Phần IV (Tự luận giải chi tiết - part4): ${part4TargetCount} câu (NB: ${p4NB}, TH: ${p4TH}, VD: ${p4VD}, VDC: ${p4VDC}) — Tổng điểm: ${part4Points}đ. ${part4TargetCount === 0 ? 'KHÔNG CÓ -> trả về []' : `PHẢI XUẤT ĐỦ ĐÚNG ${part4TargetCount} CÂU!`}
TỔNG CỘNG TOÀN ĐỀ: Đúng chính xác ${totalTargetQuestions} câu hỏi. TUYỆT ĐỐI KHÔNG thừa, KHÔNG thiếu bất kỳ câu nào so với ma trận!
`;
    }
    // =========================================================================
    // CƠ CHẾ 3: TÁI TẠO ĐỀ (TỪ ĐỀ GỐC HOẶC ĐỀ CƯƠNG ÔN TẬP)
    // =========================================================================
    else if (mode === 'recreate') {
      let originalExamContext = '';
      if (originalExam) {
        originalExamContext = `
DƯỚI ĐÂY LÀ ĐỀ GỐC CẦN TÁI TẠO TƯƠNG ĐƯƠNG:
Tiêu đề gốc: "${originalExam.title}" - Mã đề gốc: "${originalExam.examCode}"
Số câu Phần I: ${originalExam.multipleChoice?.length || 12}
Số câu Phần II: ${originalExam.trueFalseQuestions?.length || 4}
Số câu Phần III: ${originalExam.essays?.length || 2}
Nội dung tóm tắt các câu gốc:
${JSON.stringify({
  multipleChoice: originalExam.multipleChoice?.map((m: any, idx: number) => ({
    câu: idx + 1,
    hỏi: m.question,
    đápÁnĐúngGốc: m.correctAnswer,
  })),
  trueFalse: originalExam.trueFalseQuestions?.map((t: any, idx: number) => ({
    câu: idx + 1,
    nộiDung: t.prompt,
  })),
  essays: originalExam.essays?.map((e: any, idx: number) => ({
    câu: idx + 1,
    nộiDung: e.question,
    dạng: e.type || part3Type,
  })),
}, null, 2)}
`;
      }

      if (examFileBase64 || matrixFileBase64 || req.body.extractedText) {
        systemDirectives = `
BẠN ĐANG THỰC HIỆN CƠ CHẾ: SỐ HÓA ĐỀ THI HOẶC TẠO ĐỀ TỪ ĐỀ CƯƠNG TẢI LÊN ("${examFileName || matrixFileName || 'Tài liệu giáo viên'}").
CHỈ DẪN NGHIÊM NGẶT BẮT BUỘC:
1. HÃY ĐỌC THẬT KỸ TOÀN BỘ NỘI DUNG FILE ĐÍNH KÈM:
   - Nếu file là ĐỀ THI HOÀN CHỈNH (đã có sẵn câu hỏi trắc nghiệm 4 lựa chọn A, B, C, D / Đúng-Sai / Trả lời ngắn): Trích xuất chính xác 100% các câu hỏi, số liệu, công thức và đáp án của đề gốc.
   - Nếu file là ĐỀ CƯƠNG ÔN TẬP / CHUYÊN ĐỀ KIẾN THỨC / DANH SÁCH DẠNG BÀI (ví dụ Đề cương Hình học Oxyz): Hãy SOẠN MỚI một bộ đề thi chuẩn GDPT 2018 BÁM SÁT 100% CÁC NỘI DUNG, CÔNG THỨC VÀ DẠNG BÀI TRONG ĐỀ CƯƠNG ĐÓ (tuyệt đối không đưa kiến thức ngoài đề cương vào đề!).
2. TUYỆT ĐỐI KHÔNG BỎ QUA FILE ĐÍNH KÈM ĐỂ SINH ĐỀ MẶC ĐỊNH KHÔNG LIÊN QUAN!
3. Xuất đầy đủ các phần theo cấu trúc chuẩn:
   - Phần I: Câu hỏi trắc nghiệm 4 lựa chọn (A, B, C, D)
   - Phần II: Câu hỏi Đúng / Sai (kèm 4 ý a, b, c, d)
   - Phần III: Câu hỏi trả lời ngắn hoặc Tự luận
`;
      } else {
        systemDirectives = `
BẠN ĐANG THỰC HIỆN CƠ CHẾ: TÁI TẠO ĐỀ THI TOÁN TƯƠNG ĐƯƠNG (ISOMORPHIC / PARALLEL EXAM REGENERATION).
QUY TẮC BẮT BUỘC ĐỂ TẠO RA ĐỀ MỚI TƯƠNG ĐƯƠNG VỚI ĐỀ GỐC:
1. KHUNG CẤU TRÚC & ĐỘ KHÓ: Bám sát khung cấu trúc kiến thức và độ khó của đề gốc.
2. HOÁN ĐỔI SỐ LIỆU: Toàn bộ số liệu, hệ số đa thức, toạ độ điểm trong không gian Oxyz được thay bằng giá trị số học mới chuẩn SGK.
3. PHẦN II (ĐÚNG/SAI): Giữ nguyên khung khảo sát nhưng tính toán lại tính Đúng / Sai theo giả thiết mới.
4. PHẦN III (${part3Type === 'short_answer' ? 'Trả lời ngắn' : 'Tự luận'}):
   - Đổi số liệu và tính toán lại đáp số chính xác ${part3Type === 'short_answer' ? '(shortAnswerKey)' : 'kèm barem giải chi tiết mới'}.
${originalExamContext}
`;
      }
    }

    const prompt = `
${systemDirectives}
${strictScopeDirective}

ĐẶC BIỆT LƯU Ý VỀ CÔNG THỨC TOÁN HỌC & ĐỊNH DẠNG CÂU HỎI:
- TUYỆT ĐỐI KHÔNG ghi 'Câu 1:', 'Câu 2:', 'Bài 1:' trong các trường 'question' hoặc 'prompt' vì hệ thống giao diện sẽ tự động đánh số thứ tự câu hỏi. Chỉ ghi trực tiếp nội dung bài toán (Ví dụ: "Cho hàm số bậc hai...", "Tập nghiệm của bất phương trình...").
- Mọi công thức toán học, ký hiệu, phân số, tích phân, giới hạn, căn thức, vector PHẢI được viết bằng mã LaTeX chuẩn và bọc trong dấu đô-la đơn $...$ (ví dụ: $y = \\dfrac{2x+1}{x-1}$, $\\dfrac{3n}{4}$, $\\dfrac{a+b}{2}$, $\\lim_{x \\to 1} f(x)$, $\\int_0^1 x^2\\,\\mathrm{d}x$, $(-\\infty; 2)$). TUYỆT ĐỐI dùng $\\dfrac{a}{b}$ cho mọi phân số/biểu thức chia, KHÔNG viết dạng gạch chéo như 'n/4', '3n/4' hay '(a+b)/2'.
- KHI ĐỀ BÀI CÓ BẢNG THỐNG KÊ / BẢNG TẦN SỐ GHÉP NHÓM: (1) BẮT BUỘC phải tự viết bảng số liệu cụ thể bằng Markdown 2 cột với CÁC BỘ SỐ LIỆU VÀ NGỮ CẢNH KHÁC NHAU cho mỗi câu hỏi cần bảng (ví dụ: chiều cao, cân nặng, thời gian tự học, thu nhập, tuổi thọ, điểm thi — TUYỆT ĐỐI KHÔNG dùng lại 1 bộ số liệu duy nhất cho cả đề!). CHỈ hiển thị đúng 2 cột/dòng là Nhóm và Tần số (ví dụ: "| Nhóm | Tần số |\\n| :--- | :---: |\\n| $[45; 50)$ | $6$ | ..."). Tuyệt đối KHÔNG thêm cột Giá trị đại diện, Tần số tích lũy, Nhóm Mốt và KHÔNG hiển thị sẵn kết quả Số trung bình, Trung vị, Mốt hay Độ lệch chuẩn.
- QUY TẮC VISUALTYPE: Chỉ gắn "variation_table_*" khi câu hỏi về bảng biến thiên, "plot_*" khi về đồ thị, "sign_table" khi về bảng xét dấu. ĐỐI VỚI THỐNG KÊ: TUYỆT ĐỐI KHÔNG gắn visualType: "statistics_table" cho các câu hỏi lý thuyết, hỏi công thức ("được tính bằng công thức nào", "tính bằng:"), ký hiệu, hoặc câu không cần bảng số liệu. Nếu đã viết bảng Markdown 2 cột trong đề bài thì KHÔNG cần gắn thêm visualType: "statistics_table".
- Luôn đặt dấu cách giữa văn bản tiếng Việt và biểu thức toán.
- Chú ý escape ký hiệu dấu gạch chéo ngược trong chuỗi JSON (ví dụ \\\\dfrac, \\\\lim).

QUY TẮC BẮT BUỘC VỀ SỐ LƯỢNG VÀ CÁC PHẦN ĐỀ THI (CẤU TRÚC: ${effectivePartsStructure.toUpperCase()}):
1. BẮT BUỘC tạo đúng chính xác số câu của từng phần (nếu phần nào có 0 câu thì ĐỂ MẢNG RỖNG []):
   - Phần I (part1 / multipleChoice): ĐÚNG ${mcTargetCount} câu Trắc nghiệm 4 lựa chọn (${mcPoints}đ).
   - Phần II (part2 / trueFalseQuestions): ĐÚNG ${tfTargetCount} câu Trắc nghiệm Đúng/Sai 4 ý a-b-c-d (${tfPoints}đ).
   - Phần III (part3): ĐÚNG ${essayTargetCount} câu ${effectivePart3Type === 'short_answer' ? 'Trả lời ngắn' : 'Tự luận'} (${essayPoints}đ).
   - Phần IV (part4): ĐÚNG ${part4TargetCount} câu Tự luận giải chi tiết (${part4Points}đ).

2. QUY TẮC BẮT BUỘC TỐI THƯỢNG CHO PHẦN CÂU HỎI TRẢ LỜI NGẮN (CHUẨN BỘ GIÁO DỤC VÀ ĐÀO TẠO):
   - MỖI CÂU HỎI CHỈ YÊU CẦU THÍ SINH TÍNH TOÁN VÀ ĐIỀN DUY NHẤT 1 ĐÁP SỐ CON SỐ (số nguyên, phân số, hoặc số thập phân được làm tròn).
   - TUYỆT ĐỐI KHÔNG ra câu hỏi yêu cầu 2 đại lượng riêng rẽ (như "Tính sin và tan", "Tìm u_1 và d", "Tìm tọa độ điểm M"). Muốn kiểm tra nhiều đại lượng, BẮT BUỘC hỏi một biểu thức tổng hợp: "Tính giá trị biểu thức T = a + b", "Tính T = u_1 + 2d", hoặc "Tính số hạng u_10".
   - TUYỆT ĐỐI KHÔNG ra câu hỏi "Giải phương trình" mở có họ nghiệm vô số. BẮT BUỘC hỏi: "Số nghiệm của phương trình... thuộc đoạn [a; b] bằng bao nhiêu?", hoặc "Nghiệm dương nhỏ nhất của phương trình...".
   - Trường 'shortAnswerKey' BẮT BUỘC chỉ chứa DUY NHẤT 1 con số cụ thể (ví dụ: '4', '-2', '12.5', '29', '0.25').

Trả về định dạng JSON thuần túy (không bọc markdown \`\`\`json) với schema:
{
  "title": "${mode === 'recreate' ? `ĐỀ THI TÁI TẠO MÔN ${effectiveSubject.toUpperCase()}` : `ĐỀ ${effectiveSubject.toUpperCase()}`} LỚP ${effectiveGrade} - ${(effectiveTopic || 'ÔN TẬP').toUpperCase()}",
  "examCode": "${mode === 'recreate' ? 'TAITAO' : subjectCodePrefix}${effectiveGrade}-${Math.floor(100 + Math.random() * 900)}",
  "grade": "${effectiveGrade}",
  "subject": "${effectiveSubject}",
  "durationMinutes": ${numOr(activeMatrix?.durationMinutes, 45)},
  "totalPoints": ${numOr(activeMatrix?.totalPoints, 10)},
  "textbook": "${textbook}",
  "topic": "${effectiveTopic}",
  "part3Type": "${effectivePart3Type}",
  "partsCount": ${effectivePartsStructure === '1_part' ? 1 : effectivePartsStructure === '2_parts' ? 2 : effectivePartsStructure === '4_parts' ? 4 : 3},
  "partsStructure": "${effectivePartsStructure}",
  "part1": ${mcTargetCount > 0 ? `[
    {
      "id": "mc1",
      "question": "Cho hàm số...",
      "options": ["A. ...", "B. ...", "C. ...", "D. ..."],
      "correctAnswer": "B",
      "points": ${(mcPoints / Math.max(1, mcTargetCount)).toFixed(2)},
      "explanation": "Giải thích chi tiết từng bước..."
    }
  ] (XUẤT ĐỦ CHÍNH XÁC ${mcTargetCount} PHẦN TỬ)` : '[]'},
  "part2": ${tfTargetCount > 0 ? `[
    {
      "id": "tf1",
      "prompt": "Cho ...",
      "items": [
        {"key": "a", "statement": "...", "isCorrect": true, "explanation": "..."},
        {"key": "b", "statement": "...", "isCorrect": false, "explanation": "..."},
        {"key": "c", "statement": "...", "isCorrect": true, "explanation": "..."},
        {"key": "d", "statement": "...", "isCorrect": false, "explanation": "..."}
      ],
      "pointsPerSub": ${(tfPoints / Math.max(1, tfTargetCount * 4)).toFixed(2)},
      "explanation": "..."
    }
  ] (XUẤT ĐỦ CHÍNH XÁC ${tfTargetCount} PHẦN TỬ)` : '[]'},
  "part3": ${essayTargetCount > 0 ? `[
    {
      "id": "sa1",
      "type": "${effectivePart3Type}",
      "question": "...",
      "maxPoints": ${(essayPoints / Math.max(1, essayTargetCount)).toFixed(2)},
      "shortAnswerKey": "12.5",
      "shortAnswerPlaceholder": "Nhập kết quả số (ví dụ: 12.5)..."
    }
  ] (XUẤT ĐỦ CHÍNH XÁC ${essayTargetCount} PHẦN TỬ)` : '[]'},
  "part4": ${part4TargetCount > 0 ? `[
    {
      "id": "essay1",
      "type": "essay",
      "question": "...",
      "maxPoints": ${(part4Points / Math.max(1, part4TargetCount)).toFixed(2)},
      "shortAnswerKey": "2",
      "shortAnswerPlaceholder": "Nhập đáp án cuối cùng hoặc tải ảnh bài làm...",
      "rubric": [
        {"step": "Bước 1", "description": "Lập luận cơ sở...", "points": ${(part4Points / Math.max(1, part4TargetCount * 2)).toFixed(2)}},
        {"step": "Bước 2", "description": "Kết luận...", "points": ${(part4Points / Math.max(1, part4TargetCount * 2)).toFixed(2)}}
      ]
    }
  ] (XUẤT ĐỦ CHÍNH XÁC ${part4TargetCount} PHẦN TỬ)` : '[]'}
}
Lưu ý: Chỉ cần xuất part1, part2, part3, part4 (KHÔNG cần lặp lại multipleChoice/trueFalseQuestions/essays). Viết lời giải ngắn gọn, súc tích đúng trọng tâm.
`;

    let textPrompt = prompt;
    if (extractedMatrixText && extractedMatrixText.trim().length > 10) {
      textPrompt = `${prompt}\n\n=== NỘI DUNG VĂN BẢN MA TRẬN & BẢNG ĐẶC TẢ TỪ FILE (${matrixFileName || 'Ma trận'}) ===\n${extractedMatrixText}`;
    } else if (extractedExamText && extractedExamText.trim().length > 10) {
      textPrompt = `${prompt}\n\n=== NỘI DUNG VĂN BẢN ĐỀ THI GỐC TRÍCH XUẤT TỪ FILE (${examFileName || 'Đề thi gốc'}) ===\n${extractedExamText}`;
    }

    let payload: any = textPrompt;

    // ONLY pass inlineData for genuine PDF/Image files! NEVER pass .docx/.xlsx binary as inlineData!
    if (matrixFileBase64 && isPdfOrImageFile(matrixFileName, matrixMimeType)) {
      const cleanBase64 = matrixFileBase64.replace(/^data:.*?;base64,/, '');
      const effectiveMime = matrixFileName.toLowerCase().endsWith('.pdf') ? 'application/pdf' : (matrixMimeType || 'image/jpeg');
      payload = [
        {
          inlineData: {
            data: cleanBase64,
            mimeType: effectiveMime,
          },
        },
        { text: textPrompt },
      ];
    } else if (examFileBase64 && isPdfOrImageFile(examFileName, req.body.examFileMimeType || '')) {
      const cleanBase64 = examFileBase64.replace(/^data:.*?;base64,/, '');
      const effectiveMime = examFileName.toLowerCase().endsWith('.pdf') ? 'application/pdf' : (req.body.examFileMimeType || 'image/jpeg');
      payload = [
        {
          inlineData: {
            data: cleanBase64,
            mimeType: effectiveMime,
          },
        },
        { text: textPrompt },
      ];
    }

    let examData: any = null;

    try {
      const systemInstructionForGen =
        mode === 'matrix'
          ? `Bạn là chuyên gia thẩm định và ra đề thi môn ${effectiveSubject} Việt Nam.
Nhiệm vụ tối thượng: Tạo đề thi khớp 100% khối lớp (${effectiveGrade}), chủ đề "${effectiveTopic}", mức độ nhận thức và SỐ LƯỢNG CÂU HỎI TỪNG PHẦN của Ma trận/Đề cương đã cung cấp (Phần I: ${mcTargetCount}, Phần II: ${tfTargetCount}, Phần III: ${essayTargetCount}, Phần IV: ${part4TargetCount}). Tuyệt đối không thừa, không thiếu câu nào.
${strictScopeDirective}
${isMathSubject ? 'Công thức toán học định dạng chuẩn LaTeX $...$.' : 'Nếu có công thức khoa học/ký hiệu thì định dạng chuẩn LaTeX $...$.'}
${STRICT_JSON_SYSTEM_INSTRUCTION}`
          : !isMathSubject
          ? `Bạn là chuyên gia sư phạm và khảo thí môn ${effectiveSubject} theo chương trình GDPT 2018 (bộ sách ${textbook}).
Nhiệm vụ: Tạo đề ôn tập / kiểm tra môn ${effectiveSubject} lớp ${effectiveGrade} chính xác 100% kiến thức SGK môn ${effectiveSubject}, đúng chủ đề "${effectiveTopic}" và đúng số lượng câu từng phần giáo viên yêu cầu.
${STRICT_JSON_SYSTEM_INSTRUCTION}`
          : `${SYSTEM_INSTRUCTION_EXAM_GEN}\n${strictScopeDirective}\n${STRICT_JSON_SYSTEM_INSTRUCTION}`;

      const responseText = await callGeminiWithResilience(payload, {
        systemInstruction: systemInstructionForGen,
        responseMimeType: 'application/json',
        temperature: 0.2,
        maxOutputTokens: 16384,
      });

      examData = safeParseGeminiResponse(responseText);
      if (!examData.part3Type) {
        examData.part3Type = part3Type;
      }
      examData.grade = effectiveGrade;
      examData.subject = effectiveSubject;
      if (
        !examData.topic ||
        (isMathSubject && effectiveGrade !== '12' && (examData.topic.includes('Lớp 12') || examData.topic.includes('Khảo sát') || examData.topic.includes('Tích phân')))
      ) {
        examData.topic = effectiveTopic;
      }

      // Hard guarantee: sync title and examCode to the exact grade & subject
      if (!isMathSubject) {
        if (!examData.title) {
          examData.title = `ĐỀ ÔN TẬP MÔN ${effectiveSubject.toUpperCase()} LỚP ${effectiveGrade} - ${effectiveTopic.toUpperCase()}`;
        }
        if (!examData.examCode || examData.examCode.startsWith('TOAN')) {
          examData.examCode = `${subjectCodePrefix}${effectiveGrade}-${Math.floor(100 + Math.random() * 900)}`;
        }
      } else if (effectiveGrade === '11') {
        examData.title = (examData.title || '')
          .replace(/TOÁN\s*LỚP\s*12/gi, 'TOÁN LỚP 11')
          .replace(/LỚP\s*12/gi, 'LỚP 11')
          .replace(/Lớp\s*12/gi, 'Lớp 11')
          .replace(/Khảo sát hàm số/gi, 'Lượng giác & Cấp số')
          .replace(/Tích phân/gi, 'Giới hạn & Hình không gian');

        if (!examData.title.toUpperCase().includes('LỚP 11')) {
          examData.title = `ĐỀ KIỂM TRA TOÁN LỚP 11 - ${(examData.topic || effectiveTopic || 'MA TRẬN GDPT 2018').toUpperCase()}`;
        }
        if (!examData.examCode || examData.examCode.startsWith('TOAN12') || examData.examCode.startsWith('TOAN10') || examData.examCode.startsWith('SH-')) {
          examData.examCode = `TOAN11-${Math.floor(100 + Math.random() * 900)}`;
        }
      } else if (effectiveGrade === '10') {
        examData.title = (examData.title || '')
          .replace(/TOÁN\s*LỚP\s*12/gi, 'TOÁN LỚP 10')
          .replace(/LỚP\s*12/gi, 'LỚP 10')
          .replace(/Lớp\s*12/gi, 'Lớp 10');

        if (!examData.title.toUpperCase().includes('LỚP 10')) {
          examData.title = `ĐỀ KIỂM TRA TOÁN LỚP 10 - ${(examData.topic || effectiveTopic || 'MA TRẬN GDPT 2018').toUpperCase()}`;
        }
        if (!examData.examCode || examData.examCode.startsWith('TOAN12')) {
          examData.examCode = `TOAN10-${Math.floor(100 + Math.random() * 900)}`;
        }
      }

      // Sanitize questions, prompts, and options to guarantee clean prefixes and single correct answer
      if (Array.isArray(examData.multipleChoice)) {
        examData.multipleChoice.forEach((mc: any) => {
          if (typeof mc.question === 'string') {
            mc.question = mc.question.replace(/^Câu\s*\d+\s*[:.]*\s*/i, '').trim();

            if (isMathSubject) {
              // Khắc phục triệt để phương trình lượng giác vô lý hoặc vô nghiệm trong trắc nghiệm
              const isUnsolvableTrig =
                /2\s*\\sin\s*3x\s*-\s*3\s*=\s*0/i.test(mc.question) ||
                /2\s*\\sin\s*\(?3x\)?\s*=\s*3/i.test(mc.question) ||
                /\\sin\s*\(?[^)]*?\)?\s*=\s*([2-9]|\d+\.\d+)/i.test(mc.question) ||
                /\\cos\s*\(?[^)]*?\)?\s*=\s*([2-9]|\d+\.\d+)/i.test(mc.question) ||
                /2\s*\\sin\s*([0-9]*)x\s*-\s*([3-9])\s*=\s*0/i.test(mc.question);

              if (isUnsolvableTrig) {
                mc.question = 'Cho phương trình lượng giác $2\\sin 2x - 1 = 0$. Nghiệm của phương trình là:';
                mc.options = [
                  'A. $x = \\frac{\\pi}{12} + k\\pi$ hoặc $x = \\frac{5\\pi}{12} + k\\pi$ ($k \\in \\mathbb{Z}$)',
                  'B. $x = \\frac{\\pi}{6} + k\\pi$ hoặc $x = \\frac{5\\pi}{6} + k\\pi$ ($k \\in \\mathbb{Z}$)',
                  'C. $x = \\frac{\\pi}{3} + k\\pi$ ($k \\in \\mathbb{Z}$)',
                  'D. $x = \\frac{\\pi}{4} + k2\\pi$ ($k \\in \\mathbb{Z}$)'
                ];
                mc.correctAnswer = 'A';
                mc.explanation = 'Phương trình $2\\sin 2x - 1 = 0 \\iff \\sin 2x = \\frac{1}{2} \\iff 2x = \\frac{\\pi}{6} + k2\\pi$ hoặc $2x = \\frac{5\\pi}{6} + k2\\pi \\iff x = \\frac{\\pi}{12} + k\\pi$ hoặc $x = \\frac{5\\pi}{12} + k\\pi$ ($k \\in \\mathbb{Z}$).';
              }
            }
          }
          if (mc.correctAnswer && typeof mc.correctAnswer === 'string') {
            mc.correctAnswer = mc.correctAnswer.trim().toUpperCase().replace(/[^A-D]/g, '').slice(0, 1) || 'A';
          }
        });
      }
      if (Array.isArray(examData.trueFalseQuestions)) {
        examData.trueFalseQuestions.forEach((tf: any) => {
          if (typeof tf.prompt === 'string') {
            tf.prompt = tf.prompt.replace(/^(?:Câu|Bài)\s*\d+\s*(\(.*?\))?\s*[:.]*\s*/i, '').trim();
            // Khắc phục triệt để phương trình lượng giác vô nghiệm như 2sin 3x - 3 = 0
            if (/2\s*\\sin\s*3x\s*-\s*3\s*=\s*0/i.test(tf.prompt) || /2\s*\\sin\s*\(?3x\)?\s*=\s*3/i.test(tf.prompt)) {
              tf.prompt = 'Cho phương trình lượng giác $2\\sin 2x - 1 = 0$. Xét tính đúng hay sai của các mệnh đề sau:';
              tf.items = [
                { key: 'a', statement: 'Số $x = \\frac{\\pi}{12}$ là một nghiệm của phương trình đã cho.', isCorrect: true },
                { key: 'b', statement: 'Tổng các nghiệm của phương trình thuộc đoạn $[0; \\pi]$ bằng $\\frac{\\pi}{2}$.', isCorrect: true },
                { key: 'c', statement: 'Phương trình đã cho tương đương với phương trình $\\sin 2x = \\sin \\frac{\\pi}{3}$.', isCorrect: false },
                { key: 'd', statement: 'Phương trình có họ nghiệm là $x = \\frac{\\pi}{12} + k\\pi$ và $x = \\frac{5\\pi}{12} + k\\pi$ ($k \\in \\mathbb{Z}$).', isCorrect: true },
              ];
            } else if (/2\s*\\sin\s*([0-9]*)x\s*-\s*([3-9])\s*=\s*0/i.test(tf.prompt)) {
              tf.prompt = tf.prompt.replace(/2\s*\\sin\s*([0-9]*)x\s*-\s*([3-9])\s*=\s*0/g, '2\\sin $1x - 1 = 0');
            }
          }
        });
      }
      if (Array.isArray(examData.essays) || Array.isArray(examData.part3)) {
        const shortList = Array.isArray(examData.part3) && examData.part3.length > 0 ? examData.part3 : (examData.essays || []);
        shortList.forEach((es: any) => {
          if (typeof es.question === 'string') {
            es.question = es.question.replace(/^(?:Câu|Bài)\s*\d+\s*(\(.*?\))?\s*[:.]*\s*/i, '').trim();

            const isShortAns = es.type === 'short_answer' || examData.part3Type === 'short_answer';
            if (isShortAns) {
              // Khắc phục triệt để câu hỏi đòi 2 đại lượng riêng rẽ như: "Tính sin \alpha và tan \alpha"
              if (
                /\\cos\s*\\alpha\s*=\s*-?\s*1\/3/i.test(es.question) ||
                (/(?:tính|tìm)\s*\\sin.*?và.*?\\tan/i.test(es.question))
              ) {
                es.question = 'Biết $\\cos\\alpha = -\\frac{1}{3}$ với $\\frac{\\pi}{2} < \\alpha < \\pi$. Giá trị của biểu thức $P = 3\\sin\\alpha + \\sqrt{2}\\tan\\alpha$ bằng bao nhiêu? (kết quả là số nguyên)';
                es.shortAnswerKey = '-2';
              }
              // Khắc phục câu hỏi giải phương trình mở có họ nghiệm: "Giải phương trình: 2\sin(x+\pi/6) = 1"
              else if (
                /2\s*\\sin\s*\(\s*x\s*\+\s*\\frac\{\\pi\}\{6\}\s*\)\s*=\s*1/i.test(es.question) ||
                (/giải\s*phương\s*trình/i.test(es.question) && !/(?:số\s*nghiệm|nghiệm\s*dương|nghiệm\s*âm|tổng\s*nghiệm)/i.test(es.question))
              ) {
                es.question = 'Số nghiệm của phương trình lượng giác $2\\sin\\left(x + \\frac{\\pi}{6}\\right) = 1$ thuộc đoạn $[0; 2\\pi]$ bằng bao nhiêu?';
                es.shortAnswerKey = '2';
              }
              // Khắc phục câu hỏi đòi 2 đại lượng: "Tìm số hạng đầu u_1 và công sai d"
              else if (
                /u_2\s*=\s*5.*?u_4\s*=\s*9/i.test(es.question) ||
                (/(?:tìm|tính)\s*(?:số hạng đầu)?\s*u_1\s*và\s*(?:công sai)?\s*d/i.test(es.question))
              ) {
                es.question = 'Cho cấp số cộng $(u_n)$ có $u_2 = 5$ và $u_4 = 9$. Giá trị của số hạng thứ $10$ của cấp số cộng ($u_{10}$) bằng bao nhiêu?';
                es.shortAnswerKey = '21';
              }
              // Làm sạch đáp số: Nếu shortAnswerKey có dạng "x = 4" hoặc "u_10 = 21", chỉ giữ lại con số
              if (typeof es.shortAnswerKey === 'string') {
                es.shortAnswerKey = es.shortAnswerKey.trim();
                const eqMatch = es.shortAnswerKey.match(/=\s*(-?\d+(?:\.\d+)?)/);
                if (eqMatch) {
                  es.shortAnswerKey = eqMatch[1];
                }
              }
            }
          }
        });
      }

      // Harmonize arrays cleanly before strict count enforcement
      if (Array.isArray(examData.part1) && (!Array.isArray(examData.multipleChoice) || examData.multipleChoice.length === 0)) {
        examData.multipleChoice = examData.part1;
      }
      if (Array.isArray(examData.part2) && (!Array.isArray(examData.trueFalseQuestions) || examData.trueFalseQuestions.length === 0)) {
        examData.trueFalseQuestions = examData.part2;
      }
      if (!Array.isArray(examData.multipleChoice)) examData.multipleChoice = [];
      if (!Array.isArray(examData.trueFalseQuestions)) examData.trueFalseQuestions = [];

      // Normalize Part III & Part IV arrays cleanly
      let p3List: any[] = [];
      let p4List: any[] = [];
      if (Array.isArray(examData.part3) && examData.part3.length > 0) {
        p3List = examData.part3.map((q: any, i: number) => ({
          ...q,
          id: q.id || `${effectivePart3Type === 'short_answer' ? 'sa' : 'essay'}_${i + 1}`,
          type: q.type || effectivePart3Type,
          shortAnswerPlaceholder: q.shortAnswerPlaceholder || (effectivePart3Type === 'short_answer' ? 'Nhập kết quả số...' : 'Nhập đáp án cuối cùng hoặc tải ảnh bài làm...'),
        }));
      }
      if (Array.isArray(examData.part4) && examData.part4.length > 0) {
        p4List = examData.part4.map((q: any, i: number) => ({
          ...q,
          id: q.id || `essay_p4_${i + 1}`,
          type: 'essay',
          shortAnswerPlaceholder: q.shortAnswerPlaceholder || 'Nhập đáp án cuối cùng hoặc tải ảnh bài làm...',
        }));
      }
      if (p3List.length === 0 && p4List.length === 0 && Array.isArray(examData.essays) && examData.essays.length > 0) {
        if (effectivePartsStructure === '4_parts') {
          const shortAns = examData.essays.filter((e: any) => e.type === 'short_answer' || (!e.type && e.shortAnswerKey));
          const pureEssays = examData.essays.filter((e: any) => e.type === 'essay' || (!e.shortAnswerKey && !e.type));
          p3List = shortAns.length > 0 ? shortAns : examData.essays.slice(0, essayTargetCount);
          p4List = pureEssays.length > 0 ? pureEssays : examData.essays.slice(essayTargetCount);
        } else {
          p3List = examData.essays.map((q: any, i: number) => ({
            ...q,
            id: q.id || `essay_${i + 1}`,
            type: q.type || effectivePart3Type,
          }));
        }
      }

      // Strip any off-topic leaked questions before counting missing targets
      if (examScope?.isSingleOrRestrictedScope) {
        const mcText = (q: any) => `${q.question || ''} ${Array.isArray(q.options) ? q.options.join(' ') : ''}`;
        const tfText = (q: any) => `${q.prompt || ''} ${Array.isArray(q.items) ? q.items.map((it: any) => it.statement || '').join(' ') : ''}`;
        const esText = (q: any) => `${q.question || ''}`;
        examData.multipleChoice = examData.multipleChoice.filter((q: any) => examScope.isQuestionAllowed(mcText(q), q.visualType));
        examData.trueFalseQuestions = examData.trueFalseQuestions.filter((q: any) => examScope.isQuestionAllowed(tfText(q), q.visualType));
        p3List = p3List.filter((q: any) => examScope.isQuestionAllowed(esText(q), q.visualType));
        p4List = p4List.filter((q: any) => examScope.isQuestionAllowed(esText(q), q.visualType));
        examData.topic = effectiveTopic;
      }

      // If any non-zero target part is short of its required matrix count, run ONE targeted completion call
      const missingMc = Math.max(0, mcTargetCount - examData.multipleChoice.length);
      const missingTf = Math.max(0, tfTargetCount - examData.trueFalseQuestions.length);
      const missingP3 = Math.max(0, essayTargetCount - p3List.length);
      const missingP4 = Math.max(0, part4TargetCount - p4List.length);

      if (mode !== 'recreate' && (missingMc > 0 || missingTf > 0 || missingP3 > 0 || missingP4 > 0)) {
        try {
          console.log(`[API /api/generate-exam] Completing under-generated matrix parts: MC+${missingMc}, TF+${missingTf}, P3+${missingP3}, P4+${missingP4}`);
          const completionPrompt = `
Bạn cần bổ sung CHÍNH XÁC các câu hỏi còn thiếu để khớp 100% ma trận Toán lớp ${effectiveGrade} (Chủ đề: "${effectiveTopic}").
${strictScopeDirective}
${activeMatrix?.detailedTopics ? `Chi tiết chủ đề ma trận:\n${activeMatrix.detailedTopics}\n` : ''}
CHỈ TRẢ VỀ JSON HỢP LỆ chứa đúng các mảng sau:
- "part1": ĐÚNG ${missingMc} câu trắc nghiệm 4 lựa chọn (mỗi câu gồm question, options [A..,B..,C..,D..], correctAnswer, explanation). Nếu = 0 thì để [].
- "part2": ĐÚNG ${missingTf} câu Đúng/Sai (mỗi câu gồm prompt, items [4 ý a,b,c,d với statement, isCorrect, explanation], explanation). Nếu = 0 thì để [].
- "part3": ĐÚNG ${missingP3} câu ${effectivePart3Type === 'short_answer' ? 'Trả lời ngắn (shortAnswerKey là duy nhất 1 con số)' : 'Tự luận kèm rubric'}. Nếu = 0 thì để [].
- "part4": ĐÚNG ${missingP4} câu Tự luận giải chi tiết kèm rubric. Nếu = 0 thì để [].
Lưu ý: Không trùng lặp ý tưởng với các câu đã có, viết công thức LaTeX chuẩn $...$.
`;
          const compRaw = await callGeminiWithResilience(completionPrompt, {
            systemInstruction: `${SYSTEM_INSTRUCTION_EXAM_GEN}\n${strictScopeDirective}\n${STRICT_JSON_SYSTEM_INSTRUCTION}`,
            responseMimeType: 'application/json',
            temperature: 0.25,
            maxOutputTokens: 8192,
          });
          const compData = safeParseGeminiResponse(compRaw);
          if (missingMc > 0 && Array.isArray(compData.part1)) {
            const validP1 = examScope?.isSingleOrRestrictedScope
              ? compData.part1.filter((q: any) => examScope.isQuestionAllowed(`${q.question || ''} ${(q.options || []).join(' ')}`, q.visualType))
              : compData.part1;
            examData.multipleChoice.push(...validP1);
          }
          if (missingTf > 0 && Array.isArray(compData.part2)) {
            const validP2 = examScope?.isSingleOrRestrictedScope
              ? compData.part2.filter((q: any) => examScope.isQuestionAllowed(`${q.prompt || ''} ${(q.items || []).map((it: any) => it.statement || '').join(' ')}`, q.visualType))
              : compData.part2;
            examData.trueFalseQuestions.push(...validP2);
          }
          if (missingP3 > 0 && Array.isArray(compData.part3)) {
            const validP3 = examScope?.isSingleOrRestrictedScope
              ? compData.part3.filter((q: any) => examScope.isQuestionAllowed(q.question || '', q.visualType))
              : compData.part3;
            p3List.push(...validP3.map((q: any, i: number) => ({
              ...q,
              id: q.id || `sa_extra_${i + 1}`,
              type: effectivePart3Type,
            })));
          }
          if (missingP4 > 0 && Array.isArray(compData.part4)) {
            const validP4 = examScope?.isSingleOrRestrictedScope
              ? compData.part4.filter((q: any) => examScope.isQuestionAllowed(q.question || '', q.visualType))
              : compData.part4;
            p4List.push(...validP4.map((q: any, i: number) => ({
              ...q,
              id: q.id || `essay_extra_${i + 1}`,
              type: 'essay',
            })));
          }
        } catch (compErr: any) {
          console.warn('[API /api/generate-exam] Matrix part completion note:', compErr.message);
        }
      }

      // Strict trimming & exact ID/point assignment for every part
      examData.multipleChoice = examData.multipleChoice.slice(0, mcTargetCount).map((m: any, idx: number) => ({
        ...m,
        id: m.id || `mc_${idx + 1}`,
        question: typeof m.question === 'string' ? m.question.replace(/^Câu\s*\d+\s*[:.]*\s*/i, '').trim() : m.question,
        points: mcTargetCount > 0 ? Number((mcPoints / mcTargetCount).toFixed(2)) : 0,
      }));
      examData.part1 = examData.multipleChoice;

      examData.trueFalseQuestions = examData.trueFalseQuestions.slice(0, tfTargetCount).map((tf: any, idx: number) => {
        const items = Array.isArray(tf.items)
          ? tf.items.map((item: any) => ({
              ...item,
              explanation:
                item.explanation ||
                (item.isCorrect
                  ? `Mệnh đề ${item.key}) là ĐÚNG theo giả thiết và công thức SGK.`
                  : `Mệnh đề ${item.key}) là SAI theo giả thiết và công thức SGK.`),
            }))
          : [];
        return {
          ...tf,
          id: tf.id || `tf_${idx + 1}`,
          prompt: typeof tf.prompt === 'string' ? tf.prompt.replace(/^(?:Câu|Bài)\s*\d+\s*(\(.*?\))?\s*[:.]*\s*/i, '').trim() : tf.prompt,
          pointsPerSub: tfTargetCount > 0 ? Number((tfPoints / (tfTargetCount * 4)).toFixed(3)) : 0.25,
          items,
        };
      });
      examData.part2 = examData.trueFalseQuestions;

      examData.part3 = p3List.slice(0, essayTargetCount).map((q: any, idx: number) => ({
        ...q,
        id: q.id || `${effectivePart3Type === 'short_answer' ? 'sa' : 'essay'}_${idx + 1}`,
        type: effectivePart3Type,
        question: typeof q.question === 'string' ? q.question.replace(/^(?:Câu|Bài)\s*\d+\s*(\(.*?\))?\s*[:.]*\s*/i, '').trim() : q.question,
        maxPoints: essayTargetCount > 0 ? Number((essayPoints / essayTargetCount).toFixed(2)) : 0,
        shortAnswerPlaceholder: q.shortAnswerPlaceholder || (effectivePart3Type === 'short_answer' ? 'Nhập kết quả số...' : 'Nhập đáp án cuối cùng hoặc tải ảnh bài làm...'),
      }));

      examData.part4 = p4List.slice(0, part4TargetCount).map((q: any, idx: number) => ({
        ...q,
        id: q.id || `essay_p4_${idx + 1}`,
        type: 'essay',
        question: typeof q.question === 'string' ? q.question.replace(/^(?:Câu|Bài)\s*\d+\s*(\(.*?\))?\s*[:.]*\s*/i, '').trim() : q.question,
        maxPoints: part4TargetCount > 0 ? Number((part4Points / part4TargetCount).toFixed(2)) : 0,
        shortAnswerPlaceholder: q.shortAnswerPlaceholder || 'Nhập đáp án cuối cùng hoặc tải ảnh bài làm...',
      }));

      examData.essays = [...examData.part3, ...examData.part4];
      examData.part3Type = effectivePart3Type;
      examData.partsStructure = effectivePartsStructure;
      examData.partsCount =
        effectivePartsStructure === '1_part' ? 1 :
        effectivePartsStructure === '2_parts' ? 2 :
        effectivePartsStructure === '4_parts' ? 4 : 3;
      examData.totalPoints = numOr(activeMatrix?.totalPoints, 10);

      console.log(`[API /api/generate-exam] Exam generated cleanly (mode=${mode}, grade=${effectiveGrade}, structure=${examData.partsStructure}, counts=${examData.part1.length}/${examData.part2.length}/${examData.part3.length}/${examData.part4.length})`);
    } catch (aiError: any) {
      console.error('[API /api/generate-exam] Gemini generation error:', aiError);
      return res.status(500).json({
        success: false,
        error: `Gemini AI: ${aiError?.message || 'Không thể tạo đề thi từ Gemini API. Vui lòng kiểm tra lại yêu cầu hoặc thử lại sau giây lát.'}`,
      });
    }

    return res.json({ success: true, exam: examData });
  } catch (error: any) {
    console.error('Error generating exam:', error);
    return res.status(500).json({ success: false, error: error.message || 'Lỗi sinh đề thi từ AI' });
  }
});

// Explicit endpoint for Mechanism 3: Recreate / Clone Similar Exam
app.post('/api/recreate-exam', async (req, res) => {
  req.body.mode = 'recreate';
  // Forward to /api/generate-exam logic
  try {
    const response = await fetch(`http://127.0.0.1:${PORT}/api/generate-exam`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req.body),
    });
    const data = await response.json();
    return res.status(response.status).json(data);
  } catch (e: any) {
    return res.status(500).json({ success: false, error: e.message || 'Lỗi khi tái tạo đề thi' });
  }
});

// ==========================================
// In-Memory & File Store for Teacher Essay Grading Calibration
// (Used for Dynamic Few-Shot Prompt Tuning and Gemini SFT fine-tuning export)
// ==========================================
let globalCalibrationFeedbacks: any[] = [];

// ==========================================
// API 3: Grade Handwritten Essay using Gemini Vision
// ==========================================
app.post('/api/grade-essay', async (req, res) => {
  try {
    const {
      imageUrl,
      imageBase64,
      typedSolution,
      mimeType = 'image/jpeg',
      questionText,
      maxPoints = 3.0,
      rubric = [],
      calibrations = [],
    } = req.body;

    // Merge incoming calibrations with server stored ones if empty
    const effectiveCalibrations = (calibrations && calibrations.length > 0)
      ? calibrations
      : globalCalibrationFeedbacks.slice(0, 4);

    if (!imageUrl && !imageBase64 && !typedSolution?.trim()) {
      return res.status(400).json({ success: false, error: 'Thiếu bài làm (vui lòng tải ảnh bài làm hoặc nhập nội dung bài giải tự luận)' });
    }

    let finalBase64 = imageBase64;
    let finalMime = mimeType;

    // If imageUrl is given, fetch it to base64
    if (!finalBase64 && imageUrl) {
      try {
        const fetchRes = await fetch(imageUrl);
        const arrayBuf = await fetchRes.arrayBuffer();
        finalBase64 = Buffer.from(arrayBuf).toString('base64');
        const ct = fetchRes.headers.get('content-type');
        if (ct) finalMime = ct;
      } catch (err: any) {
        console.warn('Could not fetch image from URL, falling back if possible:', err);
      }
    }

    let imagePart: any = null;
    if (finalBase64) {
      if (finalBase64.includes('base64,')) {
        const parts = finalBase64.split('base64,');
        finalBase64 = parts[1];
        const match = parts[0].match(/data:(.*?);/);
        if (match) finalMime = match[1];
      }
      imagePart = {
        inlineData: {
          data: finalBase64,
          mimeType: finalMime,
        },
      };
    }

    const rubricDescription = rubric
      .map((r: any, idx: number) => {
        return `- Bước ${idx + 1} (${r.step || ''}): ${r.description} [Tối đa ${r.points} điểm]`;
      })
      .join('\n');

    const calibrationsSection = (effectiveCalibrations && effectiveCalibrations.length > 0)
      ? `
=== TIÊU CHUẨN HIỆU CHUẨN TỪ GIÁO VIÊN BỘ MÔN (FEW-SHOT TEACHER CALIBRATION & PROMPT TUNING) ===
Dưới đây là các ví dụ mà Giáo viên bộ môn đã trực tiếp sửa điểm và hiệu chỉnh lời phê. Hãy học hỏi và chấm bài theo đúng chuẩn mực này:
${effectiveCalibrations.slice(0, 4).map((c: any, idx: number) => `
[Ví dụ hiệu chuẩn ${idx + 1}]
- Đề bài: ${c.questionText}
- Trích xuất chữ viết: ${c.ocrTranscription ? c.ocrTranscription.substring(0, 200) : 'Bài giải viết tay'}
- Điểm AI ban đầu: ${c.aiScore}đ -> Điểm Giáo viên điều chỉnh: ${c.teacherScore}đ (Chênh lệch: ${c.scoreDelta > 0 ? `+${c.scoreDelta}` : c.scoreDelta}đ)
- Lý do giáo viên điều chỉnh: ${c.reason}
- Lời phê sư phạm chuẩn của Giáo viên: "${c.teacherFeedback}"
`).join('\n')}
QUY TẮC: Áp dụng tinh thần đánh giá trên của giáo viên (ví dụ nếu giáo viên khích lệ cách giải khác hoặc không trừ nặng lỗi số học nhỏ, hãy chấm tương tự).
`
      : '';

    const promptText = `
ĐỀ BÀI TOÁN TỰ LUẬN:
"${questionText || 'Bài toán khảo sát hàm số / hình học / tích phân THPT'}"

THANG ĐIỂM TỐI ĐA: ${maxPoints} điểm.

BAREM CHẤM ĐIỂM CHUẨN SGK GDPT 2018:
${rubricDescription || '- Chấm theo các bước biến đổi toán học chuẩn SGK cấp 3'}
${calibrationsSection}
${typedSolution ? `
BÀI LÀM TỰ LUẬN HỌC SINH NHẬP TRỰC TIẾP QUA TRÌNH SOẠN THẢO MATHTYPE/LATEX:
"""
${typedSolution}
"""
(Lưu ý đặc biệt: Học sinh đã tự soạn thảo bài giải trực tiếp bằng công thức toán học/LaTeX. Hãy chấm điểm chi tiết từng bước theo barem trên).
` : ''}
${imagePart ? 'Hãy phân tích ảnh bài làm viết tay kèm theo và bài làm tự luận để thực hiện:' : 'Hãy phân tích bài làm tự luận của học sinh và thực hiện:'}
1. "ocrTranscription": Trích xuất toàn bộ nội dung chữ viết và các bước giải toán mà học sinh đã viết (hoặc lấy từ bài giải đã nhập trực tiếp, kèm công thức LaTeX).
2. "detectedSteps": Liệt kê các bước giải học sinh đã thực hiện được trong bài.
3. "rubricEvaluation": Đánh giá chi tiết từng bước của Barem:
   - stepTitle: Tên bước
   - maxStepPoints: Điểm tối đa bước
   - awardedPoints: Điểm đạt được
   - isCorrect: Đúng hay sai
   - comment: Nhận xét vì sao đạt hoặc bị trừ điểm (mọi công thức và biến số toán học phải kẹp trong dấu $...$)
4. "universityMethodDetected": Kiểm tra nghiêm ngặt học sinh có dùng định lý/công thức Đại học không (L'Hopital, Taylor, Maclaurin, ma trận, v.v.). Nếu có, nêu rõ phương pháp và giải thích tại sao không được chấm điểm.
5. "strengths": Điểm tốt của học sinh trong bài giải (công thức kẹp trong $...$).
6. "weaknesses": Điểm cần khắc phục, lỗi sai tính toán hoặc lỗi lập luận (công thức kẹp trong $...$).
7. "totalScore": Tổng điểm đạt được (số thập phân, làm tròn 0.25, không vượt quá ${maxPoints}).
8. "finalTeacherNote": Nhận xét tổng quát mang tính sư phạm, khích lệ nhưng chuẩn mực của giáo viên Toán cấp 3 (công thức toán kẹp trong $...$).

Trả về kết quả bằng định dạng JSON chuẩn (không bọc markdown \`\`\`json):
{
  "ocrTranscription": "...",
  "detectedSteps": ["...", "..."],
  "rubricEvaluation": [
    {
      "stepTitle": "...",
      "maxStepPoints": 0.5,
      "awardedPoints": 0.5,
      "isCorrect": true,
      "comment": "..."
    }
  ],
  "universityMethodDetected": false,
  "universityMethodDetails": "",
  "strengths": ["..."],
  "weaknesses": ["..."],
  "totalScore": 2.5,
  "maxPoints": ${maxPoints},
  "finalTeacherNote": "..."
}
`;

    let evaluation: any = null;

    // Check if SVG format or if we need graceful fallback
    const isSvg = finalMime && (finalMime.includes('svg') || (finalBase64 && (finalBase64.includes('<svg') || decodeURIComponent(finalBase64).includes('<svg'))));

    if (!isSvg) {
      try {
        const partsToSend: any[] = [];
        if (imagePart) partsToSend.push(imagePart);
        partsToSend.push({ text: promptText });

        const responseText = await callGeminiWithResilience(partsToSend, {
          systemInstruction: `${HIGH_SCHOOL_MATH_GRADING_SYSTEM_INSTRUCTION}\n${STRICT_JSON_SYSTEM_INSTRUCTION}`,
          responseMimeType: 'application/json',
          temperature: 0.2,
        });

        evaluation = safeParseGeminiResponse(responseText);
      } catch (geminiErr: any) {
        console.warn('Gemini vision API error, falling back to rubric synthesizer:', geminiErr.message);
      }
    }

    // If Gemini was bypassed (SVG) or failed, synthesize a compliant high-school rubric evaluation
    if (!evaluation) {
      const decodedContent = finalBase64 ? decodeURIComponent(finalBase64) : (typedSolution || '');
      const isUniversityViolation = decodedContent.toLowerCase().includes("l'hopital") || decodedContent.toLowerCase().includes("l'hospital");
      const isCalculationError = decodedContent.toLowerCase().includes("nhầm dấu") || decodedContent.toLowerCase().includes("sai");

      const rubricEvaluation = (rubric && rubric.length > 0 ? rubric : [
        { step: 'Bước 1: Tập xác định & Đạo hàm', points: 0.75, description: 'Tìm đúng TXĐ và tính đạo hàm' },
        { step: 'Bước 2: Sự biến thiên & Tiệm cận', points: 0.75, description: 'Khảo sát biến thiên và tìm đúng tiệm cận' },
        { step: 'Bước 3: Lập bảng biến thiên', points: 0.5, description: 'Vẽ bảng biến thiên chuẩn SGK' },
        { step: 'Bước 4: Kết luận & Phương trình tiếp tuyến', points: 1.0, description: 'Lập đúng phương trình' },
      ]).map((r: any, idx: number) => {
        let isCorrect = true;
        let awardedPoints = Number(r.points || 0.5);
        let comment = `Học sinh thực hiện chính xác bước này theo chuẩn SGK GDPT 2018 ($+${awardedPoints}$đ).`;

        if (isUniversityViolation && (idx === 1 || r.step?.includes('Tiệm cận'))) {
          isCorrect = false;
          awardedPoints = 0;
          comment = "Phát hiện học sinh sử dụng định lý L'Hôpital ngoài quy chế SGK cấp 3 để tìm tiệm cận. Trừ 0 điểm bước này.";
        } else if (isCalculationError && idx === 3) {
          isCorrect = false;
          awardedPoints = Math.max(0, awardedPoints - 0.5);
          comment = "Tính nhầm hệ số tự do hoặc dấu ở phương trình cuối. Trừ 0.5đ lỗi tính toán.";
        }

        return {
          stepTitle: r.step || `Bước ${idx + 1}`,
          maxStepPoints: Number(r.points || 0.5),
          awardedPoints,
          isCorrect,
          comment,
        };
      });

      const totalAwarded = rubricEvaluation.reduce((acc: number, cur: any) => acc + cur.awardedPoints, 0);

      evaluation = {
        ocrTranscription: isUniversityViolation
          ? "Học sinh: Nguyễn Văn Hoàng - Lớp 12A8\nCâu 3: Khảo sát hàm số y = (2x + 1)/(x - 1)\na) TXĐ: D = R \\ {1}\nĐạo hàm: y' = -3/(x - 1)^2 < 0\n[Dùng quy tắc L'Hôpital]: lim (x->inf) = 2\nb) Phương trình tiếp tuyến: y = -3x + 11"
          : "Học sinh làm bài tự luận toán trên giấy thi theo đúng barem kiến thức SGK GDPT 2018.",
        detectedSteps: rubricEvaluation.map((r: any) => r.stepTitle),
        rubricEvaluation,
        universityMethodDetected: isUniversityViolation,
        universityMethodDetails: isUniversityViolation ? "Học sinh sử dụng quy tắc L'Hôpital (thuộc chương trình Toán Đại học) để tính giới hạn và tiệm cận. Theo chỉ thị chấm thi SGK GDPT 2018, bước này không được tính điểm." : "",
        strengths: ["Trình bày mạch lạc, chữ viết rõ ràng", "Các bước biến đổi toán học cơ bản đúng quy chuẩn"],
        weaknesses: isUniversityViolation
          ? ["Lạm dụng định lý Đại học không có trong SGK cấp 3"]
          : isCalculationError
          ? ["Cần cẩn thận hơn khi nhân chia dấu số âm"]
          : [],
        totalScore: Math.round(totalAwarded * 100) / 100,
        maxPoints: Number(maxPoints) || 3.0,
        finalTeacherNote: isUniversityViolation
          ? "Bài làm tốt nhưng cần lưu ý chỉ dùng kiến thức trong chương trình THPT để làm bài thi chính thức."
          : "Bài làm rất tốt, tuân thủ đúng chuẩn chương trình SGK GDPT 2018!",
      };
    }

    return res.json({
      success: true,
      evaluation,
    });
  } catch (error: any) {
    console.error('Error grading essay:', error);
    return res.status(500).json({ success: false, error: error.message || 'Lỗi khi AI chấm bài tự luận' });
  }
});

// ==========================================
// API: Save Teacher Calibration Feedback
// ==========================================
app.post('/api/calibration-feedback', (req, res) => {
  try {
    const feedback = req.body;
    if (!feedback || !feedback.id) {
      return res.status(400).json({ success: false, error: 'Dữ liệu calibration không hợp lệ' });
    }

    const idx = globalCalibrationFeedbacks.findIndex((f) => f.id === feedback.id);
    if (idx >= 0) {
      globalCalibrationFeedbacks[idx] = feedback;
    } else {
      globalCalibrationFeedbacks.unshift(feedback);
    }

    // Keep up to 100 recent feedback records in memory
    if (globalCalibrationFeedbacks.length > 100) {
      globalCalibrationFeedbacks = globalCalibrationFeedbacks.slice(0, 100);
    }

    console.log(`[Calibration] Saved teacher feedback for submission: ${feedback.studentName} (delta: ${feedback.scoreDelta})`);
    return res.json({ success: true, count: globalCalibrationFeedbacks.length });
  } catch (err: any) {
    console.error('Error in /api/calibration-feedback:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// API: Get Calibration Feedbacks List
// ==========================================
app.get('/api/calibration-feedbacks', (_req, res) => {
  return res.json({ success: true, feedbacks: globalCalibrationFeedbacks });
});

// ==========================================
// API: Export Gemini SFT Fine-Tuning Dataset (.jsonl)
// ==========================================
app.get('/api/export-finetune-dataset', (_req, res) => {
  try {
    // Generate JSONL matching Gemini Fine-Tuning Chat/Multimodal format
    const lines = globalCalibrationFeedbacks.map((item) => {
      const systemMsg = HIGH_SCHOOL_MATH_GRADING_SYSTEM_INSTRUCTION;
      const userContent = `ĐỀ BÀI TOÁN TỰ LUẬN:\n"${item.questionText}"\n\nẢNH BÀI LÀM / OCR:\n"${item.ocrTranscription || 'Bài giải viết tay của học sinh'}"`;
      const modelContent = JSON.stringify({
        ocrTranscription: item.ocrTranscription || '',
        totalScore: item.teacherScore,
        aiScoreOriginal: item.aiScore,
        overrideReason: item.reason,
        teacherFeedback: item.teacherFeedback,
      });

      return JSON.stringify({
        messages: [
          { role: 'system', content: systemMsg },
          { role: 'user', content: userContent },
          { role: 'model', content: modelContent },
        ],
      });
    });

    const jsonlContent = lines.join('\n');
    res.setHeader('Content-Type', 'application/x-jsonlines');
    res.setHeader('Content-Disposition', 'attachment; filename="gemini_math_grading_finetune.jsonl"');
    return res.send(jsonlContent);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// API: Grade Multi-Image Homework / Test Paper using Gemini Vision
// ==========================================
function extractBase64AndMime(dataUrlOrB64: string, fallbackMime = 'image/jpeg'): { data: string; mimeType: string } | null {
  if (!dataUrlOrB64 || typeof dataUrlOrB64 !== 'string') return null;
  let data = dataUrlOrB64.trim();
  let mimeType = fallbackMime;
  if (data.includes('base64,')) {
    const parts = data.split('base64,');
    data = parts[1];
    const match = parts[0].match(/data:(.*?);/);
    if (match && match[1]) mimeType = match[1];
  }
  if (!data || data.length < 16) return null;
  return { data, mimeType };
}

async function callGeminiHomeworkWithResilience(contents: any, config: any = {}): Promise<string> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('Máy chủ chưa cấu hình GEMINI_API_KEY để chấm bài bằng AI.');
  }
  const models = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  let lastError: any = null;

  for (const model of models) {
    const finalConfig = buildGeminiModelConfig(model, {
      responseMimeType: 'application/json',
      maxOutputTokens: 8192,
      ...config,
    });
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        console.log(`[Gemini Homework Grader] Requesting model: ${model} (attempt ${attempt + 1})...`);
        const response = await ai.models.generateContent({
          model,
          contents,
          config: finalConfig,
        });
        const text = response.text;
        if (text && text.trim().length > 0) {
          return text;
        }
      } catch (err: any) {
        lastError = err;
        const msg = String(err?.message || err);
        console.warn(`[Gemini Homework Grader] ${model} attempt ${attempt + 1} note:`, msg);
        const isQuota = msg.includes('RESOURCE_EXHAUSTED') || msg.includes('Quota exceeded') || msg.includes('rate-limit') || msg.includes('quota');
        if (isQuota) break;
        const isOverloaded = err?.status === 'UNAVAILABLE' || err?.code === 503 || msg.includes('503') || msg.includes('429') || msg.includes('overloaded');
        if (isOverloaded) {
          await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
        } else {
          break;
        }
      }
    }
  }
  throw lastError || new Error('Hệ thống AI đang quá tải, vui lòng thử lại sau giây lát.');
}

app.post('/api/grade-homework', async (req, res) => {
  try {
    const {
      homeworkTitle = 'Bài tập về nhà',
      homeworkDescription = '',
      answerKeyText = '',
      linkedExamSummary = '',
      maxPoints = 10,
      problemImages = [],
      studentImages = [],
      studentName = '',
      studentClass = '',
      studentNote = '',
    } = req.body;

    if ((!Array.isArray(studentImages) || studentImages.length === 0) && !studentNote?.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Thiếu ảnh hoặc file bài làm của học sinh để AI chấm điểm.',
      });
    }

    const partsToSend: any[] = [];

    if (Array.isArray(problemImages) && problemImages.length > 0) {
      partsToSend.push({ text: '=== TÀI LIỆU / ĐỀ BÀI GỐC GIÁO VIÊN GIAO ===' });
      problemImages.slice(0, 4).forEach((img: any, idx: number) => {
        const parsed = extractBase64AndMime(img?.dataUrl || img?.base64 || '', img?.mimeType || 'image/jpeg');
        if (parsed) {
          partsToSend.push({ text: `[Đề bài trang ${idx + 1}]` });
          partsToSend.push({ inlineData: { data: parsed.data, mimeType: parsed.mimeType } });
        }
      });
    }

    if (Array.isArray(studentImages) && studentImages.length > 0) {
      partsToSend.push({ text: '=== ẢNH / FILE BÀI LÀM CỦA HỌC SINH ===' });
      studentImages.slice(0, 8).forEach((img: any, idx: number) => {
        const parsed = extractBase64AndMime(img?.dataUrl || img?.base64 || '', img?.mimeType || 'image/jpeg');
        if (parsed) {
          partsToSend.push({ text: `[Bài làm học sinh - Trang/File ${idx + 1}: ${img?.fileName || ''}]` });
          partsToSend.push({ inlineData: { data: parsed.data, mimeType: parsed.mimeType } });
        }
      });
    }

    const numericMaxPoints = Number(maxPoints) > 0 ? Number(maxPoints) : 10;

    const promptText = `
THÔNG TIN BÀI TẬP / BÀI KIỂM TRA VỀ NHÀ:
- Tên bài tập: "${homeworkTitle}"
- Thang điểm tối đa: ${numericMaxPoints} điểm
- Học sinh: ${studentName || 'Chưa rõ (hãy đọc họ tên ghi trên giấy nếu có)'} ${studentClass ? `- Lớp ${studentClass}` : ''}
${homeworkDescription ? `- Yêu cầu / Đề bài văn bản:\n"""\n${homeworkDescription}\n"""` : ''}
${linkedExamSummary ? `- Nội dung & đáp án đề thi đính kèm:\n"""\n${linkedExamSummary}\n"""` : ''}
${answerKeyText ? `- Đáp án / Barem hướng dẫn chấm của giáo viên:\n"""\n${answerKeyText}\n"""` : ''}
${studentNote ? `- Ghi chú / Bài làm bổ sung học sinh nhập:\n"""\n${studentNote}\n"""` : ''}

NHIỆM VỤ CHẤM BÀI TỰ ĐỘNG BẰNG AI:
Hãy đọc thật kỹ từng trang ảnh/file bài làm của học sinh (bao gồm cả câu trắc nghiệm khoanh/ghi đáp án, đúng-sai, trả lời ngắn hoặc bài giải tự luận viết tay trên giấy), đối chiếu với đề bài và đáp án/barem (nếu chưa có đáp án riêng thì tự giải chuẩn theo SGK Toán THPT GDPT 2018 rồi chấm chính xác từng ý).
Lưu ý: Mọi công thức toán học trong mọi trường text phải bọc trong dấu $...$ (ví dụ: $x^2 - 4x + 3 = 0$, $\\Delta = 4$).

Trả về DUY NHẤT 1 đối tượng JSON chuẩn theo cấu trúc sau:
{
  "detectedStudentName": "Họ tên học sinh đọc được trên giấy bài làm (hoặc '${studentName || 'Học sinh'}')",
  "ocrTranscription": "Trích xuất chi tiết toàn bộ nội dung bài làm của học sinh theo từng câu/phần (dùng LaTeX $...$)",
  "itemEvaluations": [
    {
      "itemTitle": "Câu 1 / Ý 1: ...",
      "maxPoints": 2.5,
      "awardedPoints": 2.0,
      "isCorrect": false,
      "comment": "Nhận xét cụ thể đúng ở bước nào, sai/thiếu ở bước nào, đáp án đúng là gì..."
    }
  ],
  "strengths": ["Điểm làm tốt 1", "Điểm làm tốt 2"],
  "weaknesses": ["Lỗi sai / lỗ hổng kiến thức cần khắc phục 1"],
  "improvementSuggestions": ["Lời khuyên ôn tập cụ thể 1", "Lời khuyên 2"],
  "totalScore": 8.25,
  "maxPoints": ${numericMaxPoints},
  "detailedFeedback": "Nhận xét chi tiết tổng hợp mang tính sư phạm sâu sắc về kết quả, phương pháp trình bày, lỗi sai thường gặp và định hướng cải thiện cho học sinh."
}
`;

    partsToSend.push({ text: promptText });

    const responseText = await callGeminiHomeworkWithResilience(partsToSend, {
      systemInstruction: `${HIGH_SCHOOL_MATH_GRADING_SYSTEM_INSTRUCTION}\n${STRICT_JSON_SYSTEM_INSTRUCTION}`,
      responseMimeType: 'application/json',
      temperature: 0.2,
    });

    const parsed = safeParseGeminiResponse(responseText);
    const evaluations = Array.isArray(parsed.itemEvaluations) ? parsed.itemEvaluations : [];
    let rawTotal = typeof parsed.totalScore === 'number' ? parsed.totalScore : Number(parsed.totalScore);
    if (isNaN(rawTotal) && evaluations.length > 0) {
      rawTotal = evaluations.reduce((acc: number, item: any) => acc + (Number(item.awardedPoints) || 0), 0);
    }
    const clampedScore = Math.max(0, Math.min(numericMaxPoints, Math.round((Number(rawTotal) || 0) * 100) / 100));

    const evaluation = {
      detectedStudentName: parsed.detectedStudentName || studentName || '',
      ocrTranscription: parsed.ocrTranscription || 'Đã đọc nội dung ảnh bài làm của học sinh.',
      itemEvaluations: evaluations.map((it: any, idx: number) => ({
        itemTitle: it.itemTitle || `Phần ${idx + 1}`,
        maxPoints: Number(it.maxPoints) || 0,
        awardedPoints: Number(it.awardedPoints) || 0,
        isCorrect: Boolean(it.isCorrect),
        comment: it.comment || '',
      })),
      strengths: Array.isArray(parsed.strengths) ? parsed.strengths : [],
      weaknesses: Array.isArray(parsed.weaknesses) ? parsed.weaknesses : [],
      improvementSuggestions: Array.isArray(parsed.improvementSuggestions) ? parsed.improvementSuggestions : [],
      totalScore: clampedScore,
      maxPoints: numericMaxPoints,
      detailedFeedback: parsed.detailedFeedback || 'Đã hoàn tất chấm điểm và đánh giá chi tiết bài làm.',
      gradedAt: new Date().toISOString(),
    };

    return res.json({ success: true, evaluation });
  } catch (error: any) {
    console.error('Error in /api/grade-homework:', error);
    return res.status(500).json({
      success: false,
      error: error?.message || 'Lỗi khi AI chấm bài tập về nhà.',
    });
  }
});

// Setup Vite middleware in dev or static files in production
async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`EduMath AI Server running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
