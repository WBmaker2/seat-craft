import { CheckCircle2, Columns3 } from 'lucide-react';
import type { CandidateComparisonMetric } from '../types/seating';

interface CandidateComparisonPanelProps {
  metrics: CandidateComparisonMetric[];
  activePlanId: 'A' | 'B' | 'C';
  onSelectPlan: (planId: 'A' | 'B' | 'C') => void;
}

export function CandidateComparisonPanel({
  metrics,
  activePlanId,
  onSelectPlan,
}: CandidateComparisonPanelProps) {
  if (metrics.length < 2) return null;

  return (
    <div className="no-print rounded-xl border border-[#DEDAD0] bg-white p-3.5 shadow-xs space-y-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-bold text-[#14201C]">
          <Columns3 className="h-4 w-4 text-[#1F4A3C]" />
          <span>후보안 A / B / C 한눈에 비교</span>
        </div>
        <span className="text-[11px] text-[#63736C]">
          전월 대비 자리 이동률 · 새 짝꿍 비율 · 모둠 균형 · 희망 구역 만족도
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#EFECE4] bg-[#FAF9F5] text-left text-[11px] text-[#5B6B64]">
              <th className="px-2.5 py-1.5 font-bold">후보안</th>
              <th className="px-2.5 py-1.5 font-bold text-center">필수 위반</th>
              <th className="px-2.5 py-1.5 font-bold text-center">선호 점수</th>
              <th className="px-2.5 py-1.5 font-bold text-center">전월 대비 이동률</th>
              <th className="px-2.5 py-1.5 font-bold text-center">새 짝꿍 비율</th>
              <th className="px-2.5 py-1.5 font-bold text-center">균형 모둠</th>
              <th className="px-2.5 py-1.5 font-bold text-center">희망 구역 만족</th>
              <th className="px-2.5 py-1.5 font-bold text-right">선택</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFECE4]">
            {metrics.map((m) => {
              const isActive = m.planId === activePlanId;
              return (
                <tr
                  key={m.planId}
                  className={isActive ? 'bg-[#EBF3EF]/60 font-semibold' : 'hover:bg-[#FAF9F5]'}
                >
                  <td className="px-2.5 py-2 font-bold text-[#14201C]">
                    후보안 {m.planId}
                  </td>
                  <td className="px-2.5 py-2 text-center tabular-nums">
                    {m.hardViolations === 0 ? (
                      <span className="inline-flex items-center gap-0.5 text-emerald-700 font-bold">
                        <CheckCircle2 className="h-3.5 w-3.5" />0건
                      </span>
                    ) : (
                      <span className="text-red-700 font-bold">{m.hardViolations}건</span>
                    )}
                  </td>
                  <td className="px-2.5 py-2 text-center tabular-nums font-bold text-[#1F4A3C]">
                    {m.softScore}점
                  </td>
                  <td className="px-2.5 py-2 text-center tabular-nums text-[#3C4B44]">
                    {m.seatMoveRate !== null ? `${m.seatMoveRate}%` : '-'}
                  </td>
                  <td className="px-2.5 py-2 text-center tabular-nums text-[#3C4B44]">
                    {m.newPartnerRate !== null ? `${m.newPartnerRate}%` : '-'}
                  </td>
                  <td className="px-2.5 py-2 text-center tabular-nums text-[#3C4B44]">
                    {m.totalGroupCount > 0 ? `${m.balancedGroupCount}/${m.totalGroupCount}` : '-'}
                  </td>
                  <td className="px-2.5 py-2 text-center tabular-nums text-[#3C4B44]">
                    {m.zonePrefSatisfactionRate !== null ? `${m.zonePrefSatisfactionRate}%` : '-'}
                  </td>
                  <td className="px-2.5 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => onSelectPlan(m.planId)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                        isActive
                          ? 'bg-[#1F4A3C] text-white'
                          : 'border border-[#D4CFC3] bg-white text-[#2A3933] hover:bg-[#EFECE4]'
                      }`}
                    >
                      {isActive ? '선택됨' : '보기'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
