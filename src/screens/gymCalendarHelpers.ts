export interface GymCalendarDay {
  key: string;
  day: number;
  isGym: boolean;
  isToday: boolean;
  tappable: boolean;
}

export type GymCalendarCell = GymCalendarDay | null;

/** Weeks of 7 cells, Monday first; `month` is 1-12. */
export function buildMonthGrid(
  _year: number,
  _month: number,
  _gymKeys: Set<string>,
  _startKey: string,
  _todayKey: string
): GymCalendarCell[][] {
  return [];
}

export function gymDayCount(_grid: GymCalendarCell[][]): number {
  return 0;
}

/** `ym` is `YYYY-MM`. */
export function shiftMonth(ym: string, _delta: number): string {
  return ym;
}

export function canGoPrev(_ym: string, _startKey: string): boolean {
  return false;
}

export function canGoNext(_ym: string, _todayKey: string): boolean {
  return false;
}

export function monthTitle(_ym: string): string {
  return '';
}
