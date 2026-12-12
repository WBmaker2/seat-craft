import { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  RefreshCw,
  Sparkles,
  Users,
} from 'lucide-react';
import type {
  DisplayMode,
  LocalRosterMap,
  RoleFairnessReport,
  SeatingFairnessReport,
} from '../types/seating';
import { formatStudentLocalLabel } from '../services/privacy/localNameMapper';
import { pairKey } from '../services/solver/fairnessAnalytics';

interface FairnessAnalyticsBoardProps {
  classNameLabel: string;
  studentIds: number[];
  roster: LocalRosterMap;
  displayMode: DisplayMode;
  seatingReport: SeatingFairnessReport;
  roleReport: RoleFairnessReport;
  fairnessRotationEnabled: boolean;
  onToggleFairnessRotation: (enabled: boolean) => void;
}

type SortKey = 'ID' | 'BACK_DESC' | 'FRONT_DESC';

export function FairnessAnalyticsBoard({
  classNameLabel,
  studentIds,
  roster,
  displayMode,
  seatingReport,
  roleReport,
  fairnessRotationEnabled,
  onToggleFairnessRotation,
}: FairnessAnalyticsBoardProps) {
  const [sortBy, setSortBy] = useState<SortKey>('BACK_DESC');
  const [selectedStudentId, setSelectedStudentId] = useState<number>(studentIds[0] ?? 1);
  const showNames = displayMode !== 'ANON_ONLY';

  const effectiveSelectedId = studentIds.includes(selectedStudentId)
    ? selectedStudentId
    : studentIds[0] ?? 1;

  const sortedStudentRows = useMemo(() => {
    const list = [...seatingReport.studentStats];
    if (sortBy === 'BACK_DESC') {
      list.sort(
        (a, b) =>
          b.backCount - a.backCount ||
          b.avgNormalizedRow - a.avgNormalizedRow ||
          a.anonId - b.anonId,
      );
    } else if (sortBy === 'FRONT_DESC') {
      list.sort(
        (a, b) =>
          b.frontCount - a.frontCount ||
          a.avgNormalizedRow - b.avgNormalizedRow ||
          a.anonId - b.anonId,
      );
    } else {
      list.sort((a, b) => a.anonId - b.anonId);
    }
    return list;
  }, [seatingReport.studentStats, sortBy]);

  const partnerBreakdown = useMemo(() => {
    const met: Array<{ peerId: number; count: number }> = [];
    const neverMet: number[] = [];
    for (const peerId of studentIds) {
      if (peerId === effectiveSelectedId) continue;
      const cnt = seatingReport.pairCounts[pairKey(effectiveSelectedId, peerId)] ?? 0;
      if (cnt > 0) met.push({ peerId, count: cnt });
      else neverMet.push(peerId);
    }
    met.sort((a, b) => b.count - a.count || a.peerId - b.peerId);
    return { met, neverMet };
  }, [effectiveSelectedId, seatingReport.pairCounts, studentIds]);

  const frontPriorityCandidates = useMemo(
    () =>
      seatingReport.studentStats
        .filter((s) => s.frontPriorityScore >= 0.25)
        .sort((a, b) => b.frontPriorityScore - a.frontPriorityScore)
        .slice(0, 6),
    [seatingReport.studentStats],
  );

  return (
    <div className="space-y-5">
      {/* Top Banner + Fairness Rotation Toggle */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#DEDAD0] bg-white p-4 shadow-xs">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EBF3EF] text-[#1F4A3C]">
            <BarChart3 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-[#14201C]">
              {classNameLabel || '학급'} 누적 공정성 분석 대시보드
            </h2>
            <p className="mt-0.5 text-xs text-[#5B6B64]">
              확정 저장된 월별 자리·역할 이력을 바탕으로 앞·뒷줄 편중, 짝꿍 중복, 역할 순환 현황을 100% 로컬에서 분석합니다.
            </p>
          </div>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-3 rounded-xl border border-[#D4CFC3] bg-[#FAF8F3] px-3.5 py-2.5 transition hover:border-[#1F4A3C]/50">
          <input
            type="checkbox"
            checked={fairnessRotationEnabled}
            onChange={(e) => onToggleFairnessRotation(e.target.checked)}
            className="h-4 w-4 accent-[#1F4A3C]"
          />
          <div>
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#14201C]">
              <RefreshCw className="h-3.5 w-3.5 text-[#1F4A3C]" />
              <span>장기 앞·뒷줄 자동 순환 보정</span>
            </div>
            <p className="text-[11px] text-[#5B6B64]">
              뒷줄 누적이 많은 학생에게 다음 배정 시 앞·중간줄 소프트 우선 가중치 적용
            </p>
          </div>
        </label>
      </section>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-[#DEDAD0] bg-white p-4 shadow-xs">
          <span className="text-[11px] font-semibold text-[#63736C]">누적 자리배치 이력</span>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="tabular-nums text-2xl font-black text-[#14201C]">
              {seatingReport.monthsRecorded}
            </span>
            <span className="text-xs font-semibold text-[#5B6B64]">회 저장됨</span>
          </div>
        </div>

        <div className="rounded-xl border border-[#DEDAD0] bg-white p-4 shadow-xs">
          <span className="text-[11px] font-semibold text-[#63736C]">앞·뒷줄 편차 지수</span>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="tabular-nums text-2xl font-black text-[#1F4A3C]">
              {seatingReport.monthsRecorded > 0 ? seatingReport.rowSpreadIndex.toFixed(2) : '-'}
            </span>
            <span className="text-xs font-semibold text-[#5B6B64]">
              {seatingReport.monthsRecorded === 0
                ? '이력 대기'
                : seatingReport.rowSpreadIndex <= 0.22
                  ? '균형 양호'
                  : '순환 보정 권장'}
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-[#DEDAD0] bg-white p-4 shadow-xs">
          <span className="text-[11px] font-semibold text-[#63736C]">2회+ 중복 짝꿍·모둠 쌍</span>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="tabular-nums text-2xl font-black text-amber-700">
              {seatingReport.topRepeatedPairs.length}
            </span>
            <span className="text-xs font-semibold text-[#5B6B64]">쌍</span>
          </div>
        </div>

        <div className="rounded-xl border border-[#DEDAD0] bg-white p-4 shadow-xs">
          <span className="text-[11px] font-semibold text-[#63736C]">1인 1역할 평균 다양성</span>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="tabular-nums text-2xl font-black text-[#14201C]">
              {roleReport.monthsRecorded > 0 ? roleReport.avgUniqueRoles.toFixed(1) : '-'}
            </span>
            <span className="text-xs font-semibold text-[#5B6B64]">
              종 / 학생 ({roleReport.monthsRecorded}회 이력)
            </span>
          </div>
        </div>
      </div>

      {frontPriorityCandidates.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs text-emerald-950">
          <Sparkles className="h-4 w-4 shrink-0 text-emerald-700" />
          <span className="font-bold">다음 달 앞줄 우선 추천 학생:</span>
          {frontPriorityCandidates.map((s) => (
            <span
              key={s.anonId}
              className="rounded-md border border-emerald-300 bg-white px-2 py-0.5 font-semibold text-emerald-900"
            >
              {formatStudentLocalLabel(s.anonId, roster, showNames)} (뒷줄 {s.backCount}회)
            </span>
          ))}
        </div>
      )}

      {/* Main 2-column Analytics */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1.25fr_1fr]">
        {/* Left: Per-Student Row Distribution */}
        <section className="rounded-xl border border-[#DEDAD0] bg-white p-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] pb-3">
            <div>
              <h3 className="text-sm font-bold text-[#14201C]">학생별 앞·중·뒷줄 누적 분포</h3>
              <p className="text-[11px] text-[#63736C]">
                앞줄(1~2행 · 초록) · 중간줄(하늘) · 뒷줄(마지막 2행 · 주황)
              </p>
            </div>
            <div className="inline-flex items-center gap-1 rounded-lg border border-[#DAD5CA] bg-[#FAF9F5] p-0.5 text-[11px] font-semibold">
              <ArrowUpDown className="ml-1.5 h-3 w-3 text-[#63736C]" />
              {(
                [
                  { k: 'BACK_DESC', label: '뒷줄 많은 순' },
                  { k: 'FRONT_DESC', label: '앞줄 많은 순' },
                  { k: 'ID', label: '번호순' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.k}
                  type="button"
                  onClick={() => setSortBy(opt.k)}
                  className={`rounded-md px-2 py-1 transition ${
                    sortBy === opt.k ? 'bg-white text-[#16352B] shadow-xs' : 'text-[#63736C]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {seatingReport.monthsRecorded === 0 ? (
            <div className="py-12 text-center text-xs text-[#63736C]">
              아직 확정 저장된 자리 배치 이력이 없습니다. 자리 배정 후{' '}
              <strong>[이번 달 배치 확정 저장]</strong>을 누르면 자동 집계됩니다.
            </div>
          ) : (
            <div className="mt-3 max-h-[420px] space-y-2 overflow-y-auto pr-1">
              {sortedStudentRows.map((stat) => {
                const total = Math.max(1, stat.totalRecords);
                const frontPct = (stat.frontCount / total) * 100;
                const midPct = (stat.middleCount / total) * 100;
                const backPct = (stat.backCount / total) * 100;

                return (
                  <div
                    key={stat.anonId}
                    className="grid grid-cols-[112px_1fr_92px] items-center gap-3 rounded-lg border border-[#EFECE4] bg-[#FCFBF8] px-3 py-1.5 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedStudentId(stat.anonId)}
                      className={`truncate text-left font-bold transition ${
                        effectiveSelectedId === stat.anonId
                          ? 'text-[#1F4A3C] underline'
                          : 'text-[#18221E] hover:text-[#1F4A3C]'
                      }`}
                    >
                      {formatStudentLocalLabel(stat.anonId, roster, showNames)}
                    </button>

                    <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-[#ECE8DD]">
                      {stat.frontCount > 0 && (
                        <div
                          style={{ width: `${frontPct}%` }}
                          className="bg-emerald-500"
                          title={`앞줄 ${stat.frontCount}회`}
                        />
                      )}
                      {stat.middleCount > 0 && (
                        <div
                          style={{ width: `${midPct}%` }}
                          className="bg-sky-400"
                          title={`중간줄 ${stat.middleCount}회`}
                        />
                      )}
                      {stat.backCount > 0 && (
                        <div
                          style={{ width: `${backPct}%` }}
                          className="bg-amber-500"
                          title={`뒷줄 ${stat.backCount}회`}
                        />
                      )}
                    </div>

                    <div className="tabular-nums text-right text-[11px] font-semibold text-[#5B6B64]">
                      앞{stat.frontCount} · 중{stat.middleCount} · 뒤{stat.backCount}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: Partner Co-occurrence & Explorer */}
        <section className="space-y-4">
          <div className="rounded-xl border border-[#DEDAD0] bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between gap-2 border-b border-[#EFECE4] pb-2.5">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[#1F4A3C]" />
                <h3 className="text-sm font-bold text-[#14201C]">학생별 짝꿍·모둠원 만남 탐색</h3>
              </div>
              <select
                aria-label="학생 선택"
                value={effectiveSelectedId}
                onChange={(e) => setSelectedStudentId(Number(e.target.value))}
                className="rounded-lg border border-[#D4CFC3] bg-[#FAF9F5] px-2.5 py-1 text-xs font-bold text-[#14201C]"
              >
                {studentIds.map((id) => (
                  <option key={id} value={id}>
                    {formatStudentLocalLabel(id, roster, showNames)}
                  </option>
                ))}
              </select>
            </div>

            <div className="mt-3 space-y-3 text-xs">
              <div>
                <p className="mb-1.5 font-bold text-[#18221E]">
                  함께 짝/모둠이었던 친구 ({partnerBreakdown.met.length}명)
                </p>
                {partnerBreakdown.met.length === 0 ? (
                  <p className="text-[11px] text-[#7A8882]">기록된 짝/모둠 이력이 없습니다.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {partnerBreakdown.met.map(({ peerId, count }) => (
                      <span
                        key={peerId}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                          count >= 2
                            ? 'border-amber-300 bg-amber-50 text-amber-900'
                            : 'border-[#DDD8CE] bg-[#FAF9F5] text-[#2A3933]'
                        }`}
                      >
                        <span>{formatStudentLocalLabel(peerId, roster, showNames)}</span>
                        <span className="tabular-nums opacity-75">{count}회</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <p className="mb-1.5 font-bold text-[#18221E]">
                  아직 함께 앉지 않은 친구 ({partnerBreakdown.neverMet.length}명)
                </p>
                <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
                  {partnerBreakdown.neverMet.map((peerId) => (
                    <span
                      key={peerId}
                      className="rounded bg-[#F4F1EA] px-2 py-0.5 text-[11px] font-medium text-[#5B6B64]"
                    >
                      {formatStudentLocalLabel(peerId, roster, showNames)}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#DEDAD0] bg-white p-4 shadow-xs">
            <h3 className="text-sm font-bold text-[#14201C] border-b border-[#EFECE4] pb-2">
              누적 2회 이상 중복 짝꿍·모둠 쌍
            </h3>
            {seatingReport.topRepeatedPairs.length === 0 ? (
              <p className="mt-3 flex items-center gap-1.5 text-xs font-medium text-emerald-800">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                2회 이상 겹친 짝꿍·모둠 쌍이 없습니다.
              </p>
            ) : (
              <ul className="mt-2.5 max-h-40 space-y-1.5 overflow-y-auto text-xs">
                {seatingReport.topRepeatedPairs.slice(0, 12).map((p) => (
                  <li
                    key={`${p.studentA}-${p.studentB}`}
                    className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50/50 px-3 py-1.5"
                  >
                    <span className="font-semibold text-[#18221E]">
                      {formatStudentLocalLabel(p.studentA, roster, showNames)} ↔{' '}
                      {formatStudentLocalLabel(p.studentB, roster, showNames)}
                    </span>
                    <span className="tabular-nums rounded bg-amber-200/70 px-1.5 py-0.5 text-[11px] font-bold text-amber-950">
                      {p.count}회 중복
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      {/* Role Rotation Fairness Table */}
      <section className="rounded-xl border border-[#DEDAD0] bg-white p-4 shadow-xs">
        <div className="flex items-center justify-between gap-2 border-b border-[#EFECE4] pb-2.5">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-[#1F4A3C]" />
            <h3 className="text-sm font-bold text-[#14201C]">1인 1역할 누적 순환 현황</h3>
          </div>
          <span className="text-[11px] font-medium text-[#63736C]">
            최근 저장 이력 {roleReport.monthsRecorded}건 기준
          </span>
        </div>

        {roleReport.monthsRecorded === 0 ? (
          <p className="py-8 text-center text-xs text-[#63736C]">
            [1인 1역할 배정] 탭에서 배정 결과를 확정 저장하면 학생별 역할 순환 이력이 여기에 표시됩니다.
          </p>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {roleReport.studentStats.map((st) => (
              <div
                key={st.anonId}
                className="rounded-lg border border-[#EAE6DC] bg-[#FCFBF8] px-3 py-2 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#14201C]">
                    {formatStudentLocalLabel(st.anonId, roster, showNames)}
                  </span>
                  <span className="tabular-nums text-[10px] font-bold text-[#1F4A3C]">
                    고유 {st.uniqueRoleCount}종
                  </span>
                </div>
                <p className="mt-1 truncate text-[11px] text-[#5B6B64]">
                  {st.recentRoleNames.length > 0 ? st.recentRoleNames.join(' → ') : '이력 없음'}
                </p>
                {st.repeatedRoleNames.length > 0 && (
                  <p className="mt-0.5 text-[10px] font-semibold text-amber-700">
                    중복: {st.repeatedRoleNames.join(', ')}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
