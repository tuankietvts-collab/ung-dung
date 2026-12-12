import React from 'react';
import { MathRenderer } from './MathRenderer';

export const StatisticsTable: React.FC = () => {
  return (
    <div className="my-4 p-4 bg-white rounded-xl border border-slate-300 shadow-xs max-w-md mx-auto font-sans text-xs">
      <div className="text-center font-bold text-slate-800 mb-2.5">
        Bảng tần số ghép nhóm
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
            <tr>
              <td className="py-2 px-4 border-r border-slate-200 font-medium">
                <MathRenderer content="$[4; 5.5)$" />
              </td>
              <td className="py-2 px-4 font-bold text-slate-800">4</td>
            </tr>
            <tr className="bg-slate-50/50">
              <td className="py-2 px-4 border-r border-slate-200 font-medium">
                <MathRenderer content="$[5.5; 7.0)$" />
              </td>
              <td className="py-2 px-4 font-bold text-slate-800">12</td>
            </tr>
            <tr>
              <td className="py-2 px-4 border-r border-slate-200 font-medium">
                <MathRenderer content="$[7.0; 8.5)$" />
              </td>
              <td className="py-2 px-4 font-bold text-slate-800">18</td>
            </tr>
            <tr className="bg-slate-50/50">
              <td className="py-2 px-4 border-r border-slate-200 font-medium">
                <MathRenderer content="$[8.5; 10.0]$" />
              </td>
              <td className="py-2 px-4 font-bold text-slate-800">6</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
};
