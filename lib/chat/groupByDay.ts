const DAY = 86_400_000;

export interface DayGroup<T> { label: string; items: T[] }

/** Groups by local calendar day relative to `now`. Input order is kept within a group. */
export function groupByDay<T extends { updatedAt: string | Date }>(items: T[], now: Date): DayGroup<T>[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const buckets: Array<[string, number]> = [
    ["Today", today], ["Yesterday", today - DAY], ["Previous 7 days", today - 7 * DAY], ["Older", -Infinity],
  ];
  const groups: DayGroup<T>[] = buckets.map(([label]) => ({ label, items: [] }));
  for (const item of items) {
    const t = new Date(item.updatedAt).getTime();
    groups[buckets.findIndex(([, from]) => t >= from)].items.push(item);
  }
  return groups.filter((g) => g.items.length > 0);
}
