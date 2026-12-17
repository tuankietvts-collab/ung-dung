import React from 'react';
import { MathRenderer } from './MathRenderer';

interface StatisticsTableProps {
  questionText?: string;
  caption?: string;
}

interface StatRow {
  group: string;
  freq: number;
}

const TABLE_PRESETS: Array<{ key: string; regex: RegExp; title: string; rows: StatRow[] }> = [
  {
    key: 'height',
    regex: /chiều\s*cao|cm\b|cây\s*giống/i,
    title: 'Bảng tần số ghép nhóm chiều cao (cm)',
    rows: [
      { group: '$[150; 155)$', freq: 6 },
      { group: '$[155; 160)$', freq: 14 },
      { group: '$[160; 165)$', freq: 12 },
      { group: '$[165; 170]$', freq: 8 },
    ],
  },
  {
    key: 'weight',
    regex: /cân\s*nặng|khối\s*lượng|kg\b/i,
    title: 'Bảng tần số ghép nhóm cân nặng (kg)',
    rows: [
      { group: '$[45; 50)$', freq: 5 },
      { group: '$[50; 55)$', freq: 13 },
      { group: '$[55; 60)$', freq: 15 },
      { group: '$[60; 65]$', freq: 7 },
    ],
  },
  {
    key: 'time',
    regex: /thời\s*gian|phút|giờ|tự\s*học|chạy/i,
    title: 'Bảng tần số ghép nhóm thời gian (phút)',
    rows: [
      { group: '$[20; 30)$', freq: 7 },
      { group: '$[30; 40)$', freq: 15 },
      { group: '$[40; 50)$', freq: 11 },
      { group: '$[50; 60]$', freq: 7 },
    ],
  },
  {
    key: 'income',
    regex: /thu\s*nhập|lương|doanh\s*thu|triệu/i,
    title: 'Bảng tần số ghép nhóm thu nhập (triệu đồng)',
    rows: [
      { group: '$[8; 12)$', freq: 8 },
      { group: '$[12; 16)$', freq: 17 },
      { group: '$[16; 20)$', freq: 10 },
      { group: '$[20; 24]$', freq: 5 },
    ],
  },
  {
    key: 'lifespan',
    regex: /tuổi\s*thọ|bóng\s*đèn|pin|thiết\s*bị/i,
    title: 'Bảng tần số ghép nhóm tuổi thọ (nghìn giờ)',
    rows: [
      { group: '$[1.0; 1.5)$', freq: 6 },
      { group: '$[1.5; 2.0)$', freq: 16 },
      { group: '$[2.0; 2.5)$', freq: 12 },
      { group: '$[2.5; 3.0]$', freq: 6 },
    ],
  },
  {
    key: 'score',
    regex: /điểm|kiểm\s*tra|bài\s*thi/i,
    title: 'Bảng tần số ghép nhóm điểm kiểm tra',
    rows: [
      { group: '$[4; 5.5)$', freq: 4 },
      { group: '$[5.5; 7.0)$', freq: 12 },
      { group: '$[7.0; 8.5)$', freq: 18 },
      { group: '$[8.5; 10.0]$', freq: 6 },
    ],
  },
];

function hashText(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) >>> 0;
  }
  return h;
}

function buildRowsForQuestion(questionText?: string): { title: string; rows: StatRow[] } {
  const txt = (questionText || '').toLowerCase();

  // Detect explicit sample size n = 100 / 100 học sinh, etc.
  const matchSize = txt.match(
    /(?:n\s*=\s*|cỡ\s*mẫu\s*(?:bằng|=)?\s*)(\d+)|\b(\d+)\s*(?:học sinh|thí sinh|người|công nhân|bạn|cây|sản phẩm|gia đình|hộ|bóng đèn)\b/i
  );
  const sampleSize = matchSize ? Number(matchSize[1] || matchSize[2]) : 40;

  const matchedPreset =
    TABLE_PRESETS.find((p) => p.regex.test(txt)) ||
    TABLE_PRESETS[hashText(txt || 'default') % TABLE_PRESETS.length];

  const baseSum = matchedPreset.rows.reduce((acc, r) => acc + r.freq, 0);
  if (sampleSize > 0 && sampleSize !== baseSum && sampleSize <= 500) {
    const scaled = matchedPreset.rows.map((r) => Math.max(1, Math.round((r.freq / baseSum) * sampleSize)));
    const diff = sampleSize - scaled.reduce((a, b) => a + b, 0);
    if (diff !== 0) {
      scaled[1] = Math.max(1, scaled[1] + diff);
    }
    return {
      title: `${matchedPreset.title} (n = ${sampleSize})`,
      rows: matchedPreset.rows.map((r, idx) => ({ group: r.group, freq: scaled[idx] })),
    };
  }

  return {
    title: matchedPreset.title,
    rows: matchedPreset.rows,
  };
}

export const StatisticsTable: React.FC<StatisticsTableProps> = ({ questionText, caption }) => {
  const { title, rows } = buildRowsForQuestion(questionText);

  return (
    <div className="my-4 p-4 bg-white rounded-xl border border-slate-300 shadow-xs max-w-md mx-auto font-sans text-xs">
      <div className="text-center font-bold text-slate-800 mb-2.5">
        {caption || title}
      </div>

      <div className="overflow-x-auto border border-slate-300 rounded-lg">
        <table className="w-full text-center border-collapse text-xs sm:text-sm">
          <thead className="bg-slate-100 font-semibold text-slate-800 border-b border-slate-300">
            <tr>
              <th className="py-2.5 px-4 border-r border-slate-300">Nhóm</th>
              <th className="py-2.5 px-4">
                Tần số (<MathRenderer content="$n_i$" />)
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {rows.map((row, idx) => (
              <tr key={idx} className={idx % 2 === 1 ? 'bg-slate-50/50' : 'bg-white'}>
                <td className="py-2 px-4 border-r border-slate-200 font-medium">
                  <MathRenderer content={row.group} />
                </td>
                <td className="py-2 px-4 font-bold text-slate-800">{row.freq}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
