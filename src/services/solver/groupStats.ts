import type {
  ClassroomLayout,
  GroupBalanceStat,
  LocalRosterMap,
} from '../../types/seating';
import { extractPartnersAndGroups } from '../layout/layoutPresets';

/**
 * Computes per-group / per-column balance statistics (headcount, gender split, leader/helper distribution).
 */
export function computeGroupBalanceStats(
  layout: ClassroomLayout,
  assignments: Record<string, number>,
  roster: LocalRosterMap,
): GroupBalanceStat[] {
  const { groups } = extractPartnersAndGroups(layout, assignments);
  const entries = Object.entries(groups)
    .filter(([, members]) => members.length > 0)
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));

  if (entries.length === 0) return [];

  const rawStats = entries.map(([groupId, members]) => {
    let maleCount = 0;
    let femaleCount = 0;
    let unassignedGenderCount = 0;
    let leaderCount = 0;
    let helperCount = 0;

    for (const anonId of members) {
      const entry = roster[anonId];
      if (entry?.genderTag === 'M') maleCount++;
      else if (entry?.genderTag === 'F') femaleCount++;
      else unassignedGenderCount++;

      if (entry?.traitTag === 'leader') leaderCount++;
      else if (entry?.traitTag === 'helper') helperCount++;
    }

    const num = groupId.replace(/\D/g, '');
    const label =
      layout.mode === 'GROUPS'
        ? `${num}모둠`
        : layout.mode === 'PAIR_COLUMNS'
          ? `${num}분단`
          : `구역 ${num}`;

    return {
      groupId,
      label,
      total: members.length,
      maleCount,
      femaleCount,
      unassignedGenderCount,
      leaderCount,
      helperCount,
    };
  });

  const males = rawStats.map((s) => s.maleCount);
  const females = rawStats.map((s) => s.femaleCount);
  const leaders = rawStats.map((s) => s.leaderCount);

  const maleSpread = Math.max(...males) - Math.min(...males);
  const femaleSpread = Math.max(...females) - Math.min(...females);
  const leaderSpread = Math.max(...leaders) - Math.min(...leaders);

  const hasGenderTags = males.some((v) => v > 0) || females.some((v) => v > 0);
  const hasLeaderTags = leaders.some((v) => v > 0);

  return rawStats.map((s) => ({
    ...s,
    isGenderBalanced: !hasGenderTags || (maleSpread <= 1 && femaleSpread <= 1),
    isLeaderBalanced: !hasLeaderTags || leaderSpread <= 1,
  }));
}
