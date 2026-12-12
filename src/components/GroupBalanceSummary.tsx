import { Scale, CheckCircle2, AlertCircle } from 'lucide-react';
import type { GroupBalanceStat } from '../types/seating';

interface GroupBalanceSummaryProps {
  stats: GroupBalanceStat[];
}

export function GroupBalanceSummary({ stats }: GroupBalanceSummaryProps) {
  if (stats.length === 0) return null;

  const allGenderBalanced = stats.every((s) => s.isGenderBalanced);
  const allLeaderBalanced = stats.every((s) => s.isLeaderBalanced);
  const hasGenderData = stats.some((s) => s.maleCount > 0 || s.femaleCount > 0);
  const hasLeaderData = stats.some((s) => s.leaderCount > 0 || s.helperCount > 0);

  return (
    <section
      aria-label="모둠·분단 균형 요약"
      className="no-print rounded-xl border border-[#DEDAD0] bg-white p-4 shadow-xs space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Scale className="h-4 w-4 text-[#1F4A3C]" />
          <h3 className="text-xs font-bold text-[#18221E]">모둠·분단별 균형 현황</h3>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
          {hasGenderData && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 ${
                allGenderBalanced
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}
            >
              {allGenderBalanced ? (
                <CheckCircle2 className="h-3 w-3" />
              ) : (
                <AlertCircle className="h-3 w-3" />
              )}
              성비 {allGenderBalanced ? '균형 충족' : '편차 주의'}
            </span>
          )}
          {hasLeaderData && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 ${
                allLeaderBalanced
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}
            >
              {allLeaderBalanced ? (
                <CheckCircle2 className="h-3 w-3" />
              ) : (
                <AlertCircle className="h-3 w-3" />
              )}
              리더 {allLeaderBalanced ? '균등 배치' : '편차 주의'}
            </span>
          )}
          {!hasGenderData && !hasLeaderData && (
            <span className="text-[#788781] font-normal">
              로컬 명단에 성별·리더 태그를 입력하면 균형 편차가 자동 분석됩니다.
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
        {stats.map((g) => (
          <div
            key={g.groupId}
            className="rounded-lg border border-[#E6E2D8] bg-[#FAF9F5] px-3 py-2 text-xs"
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#18221E]">{g.label}</span>
              <span className="tabular-nums text-[11px] font-semibold text-[#5B6B64]">
                {g.total}명
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#4E5E57] tabular-nums">
              {hasGenderData && (
                <>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
                    남 {g.maleCount}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
                    여 {g.femaleCount}
                  </span>
                </>
              )}
              {hasLeaderData && (
                <span className="font-semibold text-[#1F4A3C]">리더 {g.leaderCount}</span>
              )}
              {!hasGenderData && !hasLeaderData && (
                <span className="text-[#8A9791]">배정 완료</span>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
