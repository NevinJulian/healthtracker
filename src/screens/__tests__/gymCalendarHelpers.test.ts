import {
  buildMonthGrid,
  canGoNext,
  canGoPrev,
  gymDayCount,
  monthTitle,
  shiftMonth,
  type GymCalendarCell,
} from '../gymCalendarHelpers';

const NONE = new Set<string>();
const START = '2020-01-01';
const TODAY = '2030-01-01';

function days(grid: GymCalendarCell[][]) {
  return grid.flat().filter((c): c is NonNullable<GymCalendarCell> => c !== null);
}

function leadingBlanks(grid: GymCalendarCell[][]): number {
  return grid[0].findIndex((c) => c !== null);
}

describe('buildMonthGrid layout', () => {
  it('pads a Sunday-start month (Nov 2026) with 6 leading blanks', () => {
    const grid = buildMonthGrid(2026, 11, NONE, START, TODAY);
    expect(leadingBlanks(grid)).toBe(6);
    expect(days(grid)).toHaveLength(30);
    expect(grid.every((w) => w.length === 7)).toBe(true);
    expect(grid[0][6]?.key).toBe('2026-11-01');
  });

  it('has no leading blanks for a Monday-start month (Jun 2026)', () => {
    const grid = buildMonthGrid(2026, 6, NONE, START, TODAY);
    expect(leadingBlanks(grid)).toBe(0);
    expect(grid[0][0]?.key).toBe('2026-06-01');
    expect(grid.every((w) => w.length === 7)).toBe(true);
  });

  it('has 29 days in Feb 2024 and 28 in Feb 2025', () => {
    expect(days(buildMonthGrid(2024, 2, NONE, START, TODAY))).toHaveLength(29);
    expect(days(buildMonthGrid(2025, 2, NONE, START, TODAY))).toHaveLength(28);
  });

  it.each([
    [2026, 3],
    [2026, 10],
  ])('has 31 distinct consecutive keys matching local dates in a DST month (%i-%i)', (y, m) => {
    const cells = days(buildMonthGrid(y, m, NONE, START, TODAY));
    expect(cells).toHaveLength(31);
    expect(new Set(cells.map((c) => c.key)).size).toBe(31);
    cells.forEach((c, i) => {
      const d = new Date(y, m - 1, i + 1);
      expect(c.day).toBe(d.getDate());
      expect(c.key).toBe(
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      );
    });
  });
});

describe('buildMonthGrid cells', () => {
  it('marks gym days, today, and tappability', () => {
    const grid = buildMonthGrid(2026, 11, new Set(['2026-11-03']), '2026-11-02', '2026-11-14');
    const byKey = new Map(days(grid).map((c) => [c.key, c]));
    expect(byKey.get('2026-11-03')).toMatchObject({ isGym: true, isToday: false, tappable: true });
    expect(byKey.get('2026-11-14')).toMatchObject({ isGym: false, isToday: true, tappable: true });
    expect(byKey.get('2026-11-15')?.tappable).toBe(false);
    expect(byKey.get('2026-11-01')?.tappable).toBe(false);
    expect(byKey.get('2026-11-02')?.tappable).toBe(true);
  });
});

describe('gymDayCount', () => {
  it('counts only gym keys inside the month shown', () => {
    const keys = new Set(['2026-11-03', '2026-11-30', '2026-10-31', '2026-12-01']);
    expect(gymDayCount(buildMonthGrid(2026, 11, keys, START, TODAY))).toBe(2);
  });
});

describe('month navigation', () => {
  it('shifts across year boundaries', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-05', 0)).toBe('2026-05');
  });

  it('stops going back at the start month', () => {
    expect(canGoPrev('2026-09', '2026-09-10')).toBe(false);
    expect(canGoPrev('2026-10', '2026-09-10')).toBe(true);
  });

  it('stops going forward at the current month', () => {
    expect(canGoNext('2026-11', '2026-11-14')).toBe(false);
    expect(canGoNext('2026-10', '2026-11-14')).toBe(true);
  });

  it('titles the month in English', () => {
    expect(monthTitle('2026-11')).toBe('November 2026');
  });
});
