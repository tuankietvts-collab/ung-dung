import mammoth from 'mammoth';
import XLSX from 'xlsx-js-style';

export interface MatrixUploadPayload {
  fileName: string;
  fileBase64?: string;
  mimeType: string;
  extractedText?: string;
  isMultimodal: boolean;
  detectedGrade: '10' | '11' | '12';
  detectedTopic: string;
}

/**
 * Auto-detect high school math grade (10, 11, or 12) from filename and text content.
 * Guarantees that files like "11.pdf", "ma_tran_11.docx", "toan11.xlsx" are immediately bound to Grade 11!
 * Absolutely eliminates any hardcoded Grade 12 fallback.
 */
export function detectGradeFromFileName(fileName: string = '', textContent: string = ''): '10' | '11' | '12' {
  const cleanName = (fileName || '').toLowerCase();
  const normalized = (cleanName + ' ' + (textContent || '')).toLowerCase();

  // 1. Explicit Grade declarations in content or filename have highest priority
  if (
    /(^|[^0-9])11([^0-9]|$)/.test(cleanName) ||
    normalized.includes('toán 11') ||
    normalized.includes('toan 11') ||
    normalized.includes('toan11') ||
    normalized.includes('lớp 11') ||
    normalized.includes('lop 11') ||
    normalized.includes('lop11') ||
    normalized.includes('khối 11') ||
    normalized.includes('khoi 11')
  ) {
    return '11';
  }

  if (
    /(^|[^0-9])10([^0-9]|$)/.test(cleanName) ||
    normalized.includes('toán 10') ||
    normalized.includes('toan 10') ||
    normalized.includes('toan10') ||
    normalized.includes('lớp 10') ||
    normalized.includes('lop 10') ||
    normalized.includes('lop10') ||
    normalized.includes('khối 10') ||
    normalized.includes('khoi 10')
  ) {
    return '10';
  }

  if (
    /(^|[^0-9])12([^0-9]|$)/.test(cleanName) ||
    normalized.includes('toán 12') ||
    normalized.includes('toan 12') ||
    normalized.includes('toan12') ||
    normalized.includes('lớp 12') ||
    normalized.includes('lop 12') ||
    normalized.includes('lop12') ||
    normalized.includes('khối 12') ||
    normalized.includes('khoi 12')
  ) {
    return '12';
  }

  // 2. Topic heuristics when explicit grade label is absent
  if (
    normalized.includes('nguyên hàm') ||
    normalized.includes('nguyen ham') ||
    normalized.includes('tích phân') ||
    normalized.includes('tich phan') ||
    normalized.includes('oxyz') ||
    normalized.includes('tọa độ trong không gian') ||
    normalized.includes('toa do trong khong gian') ||
    normalized.includes('mặt cầu') ||
    normalized.includes('mat cau') ||
    normalized.includes('tích có hướng') ||
    normalized.includes('ứng dụng đạo hàm') ||
    normalized.includes('ung dung dao ham') ||
    normalized.includes('khảo sát hàm số') ||
    normalized.includes('khao sat ham so') ||
    normalized.includes('tính đơn điệu') ||
    normalized.includes('tinh don dieu') ||
    normalized.includes('tiệm cận') ||
    normalized.includes('tiem can') ||
    normalized.includes('cực trị') ||
    normalized.includes('cuc tri') ||
    normalized.includes('bảng biến thiên') ||
    normalized.includes('bang bien thien')
  ) {
    return '12';
  }

  if (
    normalized.includes('lượng giác') ||
    normalized.includes('luong giac') ||
    normalized.includes('cấp số cộng') ||
    normalized.includes('cap so cong') ||
    normalized.includes('cấp số nhân') ||
    normalized.includes('cap so nhan')
  ) {
    return '11';
  }

  if (
    normalized.includes('hàm số bậc hai') ||
    normalized.includes('ham so bac hai') ||
    normalized.includes('tam thức bậc hai') ||
    normalized.includes('vectơ') ||
    normalized.includes('vector')
  ) {
    return '10';
  }

  if (
    (normalized.includes('hàm số') || normalized.includes('ham so')) &&
    !normalized.includes('bậc hai') &&
    !normalized.includes('bac hai') &&
    !normalized.includes('lượng giác') &&
    !normalized.includes('luong giac')
  ) {
    return '12';
  }

  if (cleanName.includes('12')) return '12';
  if (cleanName.includes('10')) return '10';
  return '11';
}

/**
 * Default topic by grade - strictly adhering to the MOET GDPT 2018 curriculum:
 * Grade 11: Lượng giác, Cấp số cộng/nhân, Giới hạn, Hình không gian (NO derivatives/integrals/calculus of Grade 12!)
 */
export function getDefaultTopicForGrade(grade: '10' | '11' | '12'): string {
  if (grade === '11') {
    return 'Lượng Giác, Dãy Số - Cấp Số Cộng/Nhân, Giới Hạn & Hình Học Không Gian';
  }
  if (grade === '10') {
    return 'Hàm Số Bậc Hai, Tam Thức & Bất Phương Trình Bậc Hai';
  }
  return 'Khảo Sát Hàm Số, Cực Trị & Tích Phân';
}

/**
 * Smart topic detector from filename + document/outline content.
 * Ensures single-topic outlines (e.g. "Đề cương Hàm số", "Đề cương Hình học Oxyz") are NOT overwritten
 * with unrelated general default topics.
 */
export function detectTopicFromContent(
  fileName: string = '',
  textContent: string = '',
  grade: '10' | '11' | '12' = '12'
): string {
  const combined = `${fileName || ''} ${textContent || ''}`.toLowerCase();

  if (grade === '12') {
    const hasOxyz =
      combined.includes('oxyz') ||
      combined.includes('tọa độ trong không gian') ||
      combined.includes('toa do trong khong gian') ||
      combined.includes('tọa độ không gian') ||
      combined.includes('toa do khong gian') ||
      combined.includes('hình học không gian oxyz') ||
      combined.includes('hinh hoc oxyz') ||
      combined.includes('mặt cầu') ||
      combined.includes('mat cau') ||
      combined.includes('tích có hướng') ||
      combined.includes('vectơ pháp tuyến') ||
      combined.includes('phương trình mặt phẳng') ||
      combined.includes('phương trình đường thẳng');

    const hasCalculus =
      combined.includes('khảo sát hàm số') ||
      combined.includes('khao sat ham so') ||
      combined.includes('ứng dụng đạo hàm') ||
      combined.includes('ung dung dao ham') ||
      combined.includes('cực trị') ||
      combined.includes('cuc tri') ||
      combined.includes('cực đại') ||
      combined.includes('cực tiểu') ||
      combined.includes('tiệm cận') ||
      combined.includes('tiem can') ||
      combined.includes('tính đơn điệu') ||
      combined.includes('tinh don dieu') ||
      combined.includes('đồng biến') ||
      combined.includes('dong bien') ||
      combined.includes('nghịch biến') ||
      combined.includes('nghich bien') ||
      combined.includes('bảng biến thiên') ||
      combined.includes('bang bien thien') ||
      combined.includes('đồ thị hàm số') ||
      combined.includes('do thi ham so') ||
      combined.includes('gtln') ||
      combined.includes('gtnn') ||
      combined.includes('giá trị lớn nhất') ||
      combined.includes('giá trị nhỏ nhất') ||
      combined.includes('hàm số') ||
      combined.includes('ham so');

    const hasIntegral =
      combined.includes('nguyên hàm') ||
      combined.includes('nguyen ham') ||
      combined.includes('tích phân') ||
      combined.includes('tich phan');

    const hasStats =
      combined.includes('mẫu số liệu') ||
      combined.includes('thống kê') ||
      combined.includes('tứ phân vị') ||
      combined.includes('phương sai') ||
      combined.includes('độ lệch chuẩn') ||
      combined.includes('khoảng biến thiên');

    const hasProb =
      combined.includes('xác suất') ||
      combined.includes('xac suat') ||
      combined.includes('bayes') ||
      combined.includes('biến cố');

    const matched: string[] = [];
    if (hasCalculus) matched.push('Khảo Sát Hàm Số & Ứng Dụng Đạo Hàm');
    if (hasIntegral) matched.push('Nguyên Hàm & Tích Phân');
    if (hasOxyz) matched.push('Hình Học Không Gian Oxyz');
    if (hasStats) matched.push('Thống Kê & Mẫu Số Liệu Ghép Nhóm');
    if (hasProb) matched.push('Xác Suất Có Điều Kiện & Bayes');

    if (matched.length > 0) {
      return matched.join(', ');
    }
  } else if (grade === '11') {
    const matched: string[] = [];
    if (combined.includes('lượng giác') || combined.includes('luong giac')) {
      matched.push('Hàm Số & Phương Trình Lượng Giác');
    }
    if (combined.includes('cấp số') || combined.includes('cap so') || combined.includes('dãy số')) {
      matched.push('Dãy Số, Cấp Số Cộng & Cấp Số Nhân');
    }
    if (combined.includes('giới hạn') || combined.includes('liên tục')) {
      matched.push('Giới Hạn & Hàm Số Liên Tục');
    }
    if (combined.includes('mũ') || combined.includes('logarit')) {
      matched.push('Hàm Số Mũ & Logarit');
    }
    if (combined.includes('mẫu số liệu') || combined.includes('thống kê') || combined.includes('tứ phân vị')) {
      matched.push('Thống Kê & Mẫu Số Liệu Ghép Nhóm');
    }
    if (combined.includes('xác suất') || combined.includes('biến cố')) {
      matched.push('Xác Suất');
    }
    if (combined.includes('song song') || combined.includes('vuông góc') || combined.includes('hình chóp') || combined.includes('lăng trụ') || combined.includes('hình học')) {
      matched.push('Hình Học Không Gian');
    }
    if (matched.length > 0) {
      return matched.join(', ');
    }
  } else if (grade === '10') {
    const matched: string[] = [];
    if (combined.includes('mệnh đề') || combined.includes('tập hợp')) matched.push('Mệnh Đề & Tập Hợp');
    if (combined.includes('bất phương trình') || combined.includes('tam thức')) matched.push('Bất Phương Trình & Tam Thức Bậc Hai');
    if (combined.includes('hàm số bậc hai') || combined.includes('parabol') || combined.includes('hàm số')) matched.push('Hàm Số Bậc Hai');
    if (combined.includes('vectơ') || combined.includes('oxy') || combined.includes('tọa độ')) matched.push('Vectơ & Phương Pháp Tọa Độ Oxy');
    if (combined.includes('mẫu số liệu') || combined.includes('thống kê')) matched.push('Thống Kê');
    if (combined.includes('xác suất') || combined.includes('tổ hợp')) matched.push('Đại Số Tổ Hợp & Xác Suất');
    if (matched.length > 0) {
      return matched.join(', ');
    }
  }

  return getDefaultTopicForGrade(grade);
}

/**
 * Convert file to raw Base64 string (without data: prefix)
 */
export const fileToBase64 = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => {
      const result = reader.result as string;
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = (err) => reject(err);
  });

/**
 * Extract text from document files (.docx, .xlsx, .xls, .txt, .csv)
 */
export async function extractDocumentText(file: File): Promise<string> {
  const lowerName = file.name.toLowerCase();

  // Word document (.docx)
  if (lowerName.endsWith('.docx')) {
    try {
      const arrayBuffer = await file.arrayBuffer();
      const res = await mammoth.extractRawText({ arrayBuffer });
      return res.value || '';
    } catch (e) {
      console.warn('[FileUploadService] Mammoth extract warning:', e);
      return '';
    }
  }

  // Excel spreadsheets (.xlsx, .xls) & CSV
  if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls') || lowerName.endsWith('.csv')) {
    try {
      const arrayBuffer = await file.arrayBuffer();
      const workbook = XLSX.read(arrayBuffer, { type: 'array' });
      let text = '';
      workbook.SheetNames.forEach((sheetName) => {
        const sheet = workbook.Sheets[sheetName];
        text += `[Sheet: ${sheetName}]\n` + XLSX.utils.sheet_to_csv(sheet) + '\n\n';
      });
      return text;
    } catch (e) {
      console.warn('[FileUploadService] XLSX extract warning:', e);
      return '';
    }
  }

  // Plain Text (.txt)
  if (lowerName.endsWith('.txt')) {
    try {
      return await file.text();
    } catch (e) {
      return '';
    }
  }

  return '';
}

/**
 * Complete pre-processor for matrix upload files:
 * Extracts text, converts to Base64, and auto-detects grade.
 * Directly supports: .pdf, .docx, .xlsx, .xls, .png, .jpg, .jpeg, .txt
 */
export async function prepareMatrixUploadPayload(file: File): Promise<MatrixUploadPayload> {
  const lowerName = file.name.toLowerCase();
  let extractedText = '';
  let fileBase64 = '';
  let isMultimodal = false;
  let effectiveMime = file.type || 'application/octet-stream';

  if (file.type.startsWith('image/')) {
    isMultimodal = true;
    fileBase64 = await fileToBase64(file);
    effectiveMime = file.type || 'image/png';
  } else if (file.type === 'application/pdf' || lowerName.endsWith('.pdf')) {
    isMultimodal = true;
    fileBase64 = await fileToBase64(file);
    effectiveMime = 'application/pdf';
  } else if (lowerName.endsWith('.docx') || lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls') || lowerName.endsWith('.csv') || lowerName.endsWith('.txt')) {
    isMultimodal = false;
    extractedText = await extractDocumentText(file);
    fileBase64 = await fileToBase64(file);
    effectiveMime = lowerName.endsWith('.docx')
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : lowerName.endsWith('.xlsx')
      ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      : 'text/plain';
  } else {
    // Other files: convert to base64
    fileBase64 = await fileToBase64(file);
    isMultimodal = true;
  }

  // Detect grade and topic from both filename and extracted text
  const detectedGrade = detectGradeFromFileName(file.name, extractedText);
  const detectedTopic = detectTopicFromContent(file.name, extractedText, detectedGrade);

  return {
    fileName: file.name,
    fileBase64,
    mimeType: effectiveMime,
    extractedText,
    isMultimodal,
    detectedGrade,
    detectedTopic,
  };
}
