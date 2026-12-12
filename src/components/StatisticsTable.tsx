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

function buildRowsForQuestion(questionText?: string): { title: string; rows: StatRow[] } {
  const txt = (questionText || '').toLowerCase();

  // Detect explicit sample size n = 100 / 100 học sinh, etc.
  const matchSize = txt.match(
    /(?:n\s*=\s*|cỡ\s*mẫu\s*(?:bằng|=)?\s*)(\d+)|\b(\d+)\s*(?:học sinh|thí sinh|người|công nhân|bạn|cây|sản phẩm|gia đình|hộ)\b/i
  );
  const sampleSize = matchSize ? Number(matchSize[1] || matchSize[2]) : 40;

  if (sampleSize === 100) {
    return {
      title: 'Bảng tần số ghép nhóm (n = 100)',
      rows: [
        { group: '$[4; 5.5)$', freq: 15 },
        { group: '$[5.5; 7.0)$', freq: 35 },
        { group: '$[7.0; 8.5)$', freq: 32 },
        { group: '$[8.5; 10.0]$', freq: 18 },
      ],
    };
  }

  if (sampleSize === 50) {
    return {
      title: 'Bảng tần số ghép nhóm (n = 50)',
      rows: [
        { group: '$[4; 5.5)$', freq: 8 },
        { group: '$[5.5; 7.0)$', freq: 16 },
        { group: '$[7.0; 8.5)$', freq: 18 },
        { group: '$[8.5; 10.0]$', freq: 8 },
      ],
    };
  }

  if (sampleSize === 60) {
    return {
      title: 'Bảng tần số ghép nhóm (n = 60)',
      rows: [
        { group: '$[4; 5.5)$', freq: 9 },
        { group: '$[5.5; 7.0)$', freq: 21 },
        { group: '$[7.0; 8.5)$', freq: 20 },
        { group: '$[8.5; 10.0]$', freq: 10 },
      ],
    };
  }

  if (sampleSize === 200) {
    return {
      title: 'Bảng tần số ghép nhóm (n = 200)',
      rows: [
        { group: '$[4; 5.5)$', freq: 30 },
        { group: '$[5.5; 7.0)$', freq: 70 },
        { group: '$[7.0; 8.5)$', freq: 64 },
        { group: '$[8.5; 10.0]$', freq: 36 },
      ],
    };
  }

  return {
    title: 'Bảng tần số ghép nhóm',
    rows: [
      { group: '$[4; 5.5)$', freq: 4 },
      { group: '$[5.5; 7.0)$', freq: 12 },
      { group: '$[7.0; 8.5)$', freq: 18 },
      { group: '$[8.5; 10.0]$', freq: 6 },
    ],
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
