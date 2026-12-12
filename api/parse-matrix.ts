import { GoogleGenAI } from '@google/genai';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';

function detectGradeAndTopic(fileName: string = '', text: string = '', inputGrade?: string) {
  const lowerName = fileName.toLowerCase();
  const combined = `${fileName} ${text}`.toLowerCase();
  let grade: '10' | '11' | '12' =
    inputGrade === '10' || inputGrade === '11' || inputGrade === '12' ? inputGrade : '11';

  const hasGrade12Cue =
    /(^|[^0-9])12([^0-9]|$)/.test(lowerName) ||
    /lớp\s*12|toán\s*12|toan\s*12|khối\s*12|khoi\s*12|oxyz|tọa độ trong không gian|nguyên hàm|tích phân|ứng dụng đạo hàm|khảo sát hàm số|tính đơn điệu|tiệm cận|bảng biến thiên/.test(
      combined
    );

  if (/(^|[^0-9])11([^0-9]|$)/.test(lowerName) || /lớp\s*11|toán\s*11|toan\s*11|khối\s*11|khoi\s*11/.test(combined)) {
    grade = '11';
  } else if (/(^|[^0-9])10([^0-9]|$)/.test(lowerName) || /lớp\s*10|toán\s*10|toan\s*10|khối\s*10|khoi\s*10/.test(combined)) {
    grade = '10';
  } else if (
    hasGrade12Cue ||
    (/hàm số|cực trị|đồng biến|nghịch biến/.test(combined) && !/bậc hai|parabol|lượng giác/.test(combined))
  ) {
    grade = '12';
  }

  let topic = '';
  if (grade === '12') {
    const t: string[] = [];
    const hasFunctions =
      /khảo sát hàm số|ứng dụng đạo hàm|tính đơn điệu|đồng biến|nghịch biến|cực trị|cực đại|cực tiểu|tiệm cận|bảng biến thiên|đồ thị hàm số|gtln|gtnn|giá trị lớn nhất|giá trị nhỏ nhất/.test(
        combined
      ) || (/hàm số/.test(combined) && !/bậc hai|lượng giác/.test(combined));
    if (hasFunctions) t.push('Khảo Sát Hàm Số & Ứng Dụng Đạo Hàm');
    if (/nguyên hàm|tích phân|diện tích hình phẳng|thể tích khối tròn xoay/.test(combined)) {
      t.push('Nguyên Hàm & Tích Phân');
    }
    if (/oxyz|tọa độ trong không gian|tọa độ không gian|mặt cầu|tích có hướng/.test(combined)) {
      t.push('Hình Học Không Gian Oxyz');
    }
    if (/xác suất|bayes|mẫu số liệu|tứ phân vị|phương sai|độ lệch chuẩn|thống kê/.test(combined)) {
      t.push('Xác Suất & Thống Kê');
    }
    topic = t.length > 0 ? t.join('; ') : 'Khảo Sát Hàm Số, Nguyên Hàm - Tích Phân & Tọa Độ Oxyz';
  } else if (grade === '11') {
    const t: string[] = [];
    if (/lượng giác/.test(combined)) t.push('Hàm Số & Phương Trình Lượng Giác');
    if (/cấp số|dãy số/.test(combined)) t.push('Dãy Số, Cấp Số Cộng & Cấp Số Nhân');
    if (/giới hạn|liên tục/.test(combined)) t.push('Giới Hạn & Hàm Số Liên Tục');
    if (/mũ|logarit|lũy thừa/.test(combined)) t.push('Hàm Số Mũ & Logarit');
    if (/xác suất|thống kê|mẫu số liệu/.test(combined)) t.push('Thống Kê & Xác Suất');
    if (/song song|vuông góc|hình chóp|hình học|không gian/.test(combined)) t.push('Hình Học Không Gian');
    topic = t.length > 0 ? t.join('; ') : 'Hàm số lượng giác, Cấp số cộng/nhân, Giới hạn & Quan hệ song song';
  } else {
    const t: string[] = [];
    if (/mệnh đề|tập hợp|bất phương trình bậc nhất/.test(combined)) t.push('Mệnh Đề, Tập Hợp & Hệ BPT');
    if (/hàm số bậc hai|parabol|tam thức bậc hai|hàm số/.test(combined)) t.push('Hàm Số Bậc Hai & Tam Thức Bậc Hai');
    if (/vectơ|vector|hệ thức lượng|oxy/.test(combined)) t.push('Hệ Thức Lượng & Tọa Độ Oxy');
    if (/xác suất|tổ hợp|thống kê/.test(combined)) t.push('Đại Số Tổ Hợp & Xác Suất');
    topic = t.length > 0 ? t.join('; ') : 'Mệnh đề - Tập hợp, Bất phương trình, Hàm số bậc 2 & Vectơ';
  }

  return { grade, topic };
}

function parseSafeJson(raw: string): any {
  const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  const candidate = match ? match[0] : cleaned;
  return JSON.parse(candidate);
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
      rawText = '',
      detectedGrade: inputGrade,
    } = req.body || {};

    let extractedText = rawText || '';
    const lowerName = fileName.toLowerCase();

    if (!extractedText && fileBase64) {
      try {
        const cleanB64 = fileBase64.replace(/^data:.*?;base64,/, '');
        const buffer = Buffer.from(cleanB64, 'base64');
        if (lowerName.endsWith('.docx') || mimeType.includes('word')) {
          const docx = await mammoth.extractRawText({ buffer });
          extractedText = docx.value || '';
        } else if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls') || lowerName.endsWith('.csv') || mimeType.includes('sheet') || mimeType.includes('excel')) {
          const wb = XLSX.read(buffer, { type: 'buffer' });
          extractedText = wb.SheetNames.map((n) => `=== ${n} ===\n${XLSX.utils.sheet_to_csv(wb.Sheets[n])}`).join('\n\n');
        }
      } catch (extractErr: any) {
        console.warn('[Vercel /api/parse-matrix] Local extract note:', extractErr?.message);
      }
    }

    const { grade, topic: detectedTopic } = detectGradeAndTopic(fileName, extractedText, inputGrade);

    const apiKey = process.env.GEMINI_API_KEY;
    if (apiKey && (extractedText.trim().length > 10 || (fileBase64 && (lowerName.endsWith('.pdf') || mimeType.includes('pdf') || mimeType.startsWith('image/'))))) {
      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });

        const prompt = `Đọc kỹ toàn bộ nội dung file "${fileName}" (có thể là Ma trận đề thi HOẶC Đề cương ôn tập chuyên đề Toán THPT) và trích xuất JSON chuẩn xác:
- Xác định đúng khối lớp ("10", "11", hoặc "12"). Gợi ý: "${grade}".
- Xác định ĐÚNG CHÍNH XÁC chủ đề thực tế trong file vào "topic" (Ví dụ nếu là đề cương Oxyz thì ghi rõ "Hình Học Không Gian Oxyz", KHÔNG tự thêm các chủ đề khác không có trong file!).
- Đếm đúng số phần (1_part, 2_parts, 3_parts, hoặc 4_parts) và số câu từng phần nếu file có ma trận (nếu file là đề cương không ghi bảng ma trận thì dùng 12 câu TN, 4 câu Đúng/Sai, 6 câu Trả lời ngắn).
Trả về DUY NHẤT 1 JSON:
{
  "topic": "${detectedTopic}",
  "grade": "${grade}",
  "textbook": "Kết Nối Tri Thức Với Cuộc Sống",
  "durationMinutes": 45,
  "totalPoints": 10,
  "partsCount": 3,
  "partsStructure": "3_parts",
  "part3Type": "short_answer",
  "part1": { "title": "Phần I: TN nhiều lựa chọn (4 phương án)", "nhanBiet": 6, "thongHieu": 4, "vanDung": 2, "vanDungCao": 0, "totalQuestions": 12, "points": 3.0 },
  "part2": { "title": "Phần II: TN Đúng / Sai", "nhanBiet": 2, "thongHieu": 1, "vanDung": 1, "vanDungCao": 0, "totalQuestions": 4, "points": 4.0 },
  "part3": { "title": "Phần III: Trả lời ngắn / Tự luận", "nhanBiet": 0, "thongHieu": 2, "vanDung": 4, "vanDungCao": 0, "totalQuestions": 6, "points": 3.0 },
  "part4": { "title": "Phần IV: Tự luận", "nhanBiet": 0, "thongHieu": 0, "vanDung": 0, "vanDungCao": 0, "totalQuestions": 0, "points": 0 },
  "detailedTopics": "<liệt kê chi tiết các nội dung / chuyên đề trong file>",
  "rawSummary": "<tóm tắt ngắn gọn cấu trúc đề>"
}`;

        const contents: any = extractedText.trim().length > 10
          ? `${prompt}\n\n=== NỘI DUNG FILE ===\n${extractedText.slice(0, 12000)}`
          : [
              {
                inlineData: {
                  data: fileBase64.replace(/^data:.*?;base64,/, ''),
                  mimeType: lowerName.endsWith('.pdf') ? 'application/pdf' : mimeType || 'image/jpeg',
                },
              },
              { text: prompt },
            ];

        for (const model of ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']) {
          try {
            const response = await ai.models.generateContent({
              model,
              contents,
              config: { responseMimeType: 'application/json' },
            });
            if (response.text) {
              const parsed = parseSafeJson(response.text);
              if (parsed && parsed.topic) {
                parsed.grade = parsed.grade === '10' || parsed.grade === '11' || parsed.grade === '12' ? parsed.grade : grade;
                const totQ =
                  (parsed.part1?.totalQuestions || 0) +
                  (parsed.part2?.totalQuestions || 0) +
                  (parsed.part3?.totalQuestions || 0) +
                  (parsed.part4?.totalQuestions || 0);
                if (totQ === 0) {
                  parsed.part1 = { title: 'Phần I: TN nhiều lựa chọn (4 phương án)', nhanBiet: 6, thongHieu: 4, vanDung: 2, vanDungCao: 0, totalQuestions: 12, points: 3.0 };
                  parsed.part2 = { title: 'Phần II: TN Đúng / Sai', nhanBiet: 2, thongHieu: 1, vanDung: 1, vanDungCao: 0, totalQuestions: 4, points: 4.0 };
                  parsed.part3 = { title: 'Phần III: Trả lời ngắn', nhanBiet: 0, thongHieu: 2, vanDung: 4, vanDungCao: 0, totalQuestions: 6, points: 3.0 };
                  parsed.part4 = { title: 'Phần IV: Tự luận', nhanBiet: 0, thongHieu: 0, vanDung: 0, vanDungCao: 0, totalQuestions: 0, points: 0 };
                  parsed.partsCount = 3;
                  parsed.partsStructure = '3_parts';
                }
                if (!parsed.durationMinutes || parsed.durationMinutes <= 0) parsed.durationMinutes = 45;
                if (!parsed.totalPoints || parsed.totalPoints <= 0) parsed.totalPoints = 10;
                parsed.rawMatrixText = extractedText.slice(0, 12000);
                return res.status(200).json({ success: true, matrix: parsed });
              }
            }
          } catch (err: any) {
            console.warn(`[Vercel /api/parse-matrix] ${model} note:`, err?.message);
          }
        }
      } catch (aiErr: any) {
        console.warn('[Vercel /api/parse-matrix] AI note:', aiErr?.message);
      }
    }

    return res.status(200).json({
      success: true,
      matrix: {
        topic: detectedTopic,
        grade,
        durationMinutes: 45,
        totalPoints: 10.0,
        textbook: 'Kết Nối Tri Thức Với Cuộc Sống',
        partsCount: 3,
        partsStructure: '3_parts',
        part3Type: 'short_answer',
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
          thongHieu: 2,
          vanDung: 4,
          vanDungCao: 0,
          totalQuestions: 6,
          points: 3.0,
        },
        part4: {
          title: 'Phần IV: Tự luận',
          nhanBiet: 0,
          thongHieu: 0,
          vanDung: 0,
          vanDungCao: 0,
          totalQuestions: 0,
          points: 0,
        },
        detailedTopics: extractedText
          ? extractedText.split('\n').map((l: string) => l.trim()).filter((l: string) => l.length >= 6).slice(0, 30).join('\n')
          : detectedTopic,
        rawMatrixText: extractedText.slice(0, 12000),
        rawSummary: `Ma trận môn Toán Lớp ${grade} (${detectedTopic}) từ ${fileName}`,
      },
    });
  } catch (error: any) {
    return res.status(200).json({
      fallback: true,
      error: error?.message || 'Server error',
    });
  }
}
