import { addDays, dateKeyToLocalDate, localDateKey } from '../utils/dates';

export interface GymCalendarDay {
  key: string;
  day: number;
  isGym: boolean;
  isToday: boolean;
  tappable: boolean;
}

export type GymCalendarCell = GymCalendarDay | null;

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function parseYm(ym: string): { year: number; month: number } {
  const [year, month] = ym.split('-').map(Number);
  return { year, month };
}

/** Weeks of 7 cells, Monday first; `month` is 1-12. */
export function buildMonthGrid(
  year: number,
  month: number,
  gymKeys: Set<string>,
  startKey: string,
  todayKey: string
): GymCalendarCell[][] {
  const firstKey = `${year}-${pad(month)}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const blanks = (dateKeyToLocalDate(firstKey).getDay() + 6) % 7;

  const cells: GymCalendarCell[] = Array(blanks).fill(null);
  for (let i = 0; i < lastDay; i++) {
    const key = addDays(firstKey, i);
    cells.push({
      key,
      day: i + 1,
      isGym: gymKeys.has(key),
      isToday: key === todayKey,
      tappable: key >= startKey && key <= todayKey,
    });
  }
  while (cells.length % 7 !== 0) cells.push(null);

  const weeks: GymCalendarCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export function gymDayCount(grid: GymCalendarCell[][]): number {
  return grid.flat().filter((c) => c?.isGym).length;
}

/** `ym` is `YYYY-MM`. */
export function shiftMonth(ym: string, delta: number): string {
  const { year, month } = parseYm(ym);
  const d = new Date(year, month - 1 + delta, 1);
  return localDateKey(d).slice(0, 7);
}

export function canGoPrev(ym: string, startKey: string): boolean {
  return ym > startKey.slice(0, 7);
}

export function canGoNext(ym: string, todayKey: string): boolean {
  return ym < todayKey.slice(0, 7);
}

export function monthTitle(ym: string): string {
  const { year, month } = parseYm(ym);
  return `${MONTH_NAMES[month - 1]} ${year}`;
}
