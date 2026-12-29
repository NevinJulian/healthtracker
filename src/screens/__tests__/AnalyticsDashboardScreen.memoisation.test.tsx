/**
 * StrengthProgressionCard and LiftingSectionCard recompute their chart data only
 * when a relevant prop changes: unchanged props must not re-run the helpers,
 * and changed ones must (a stale dependency array would draw a stale chart).
 */
import * as analyticsHelpers from '../analyticsHelpers';
import type { WorkoutSetSlice } from '../analyticsHelpers';

import { render } from '@testing-library/react-native';

import { StrengthProgressionCard, LiftingSectionCard } from '../AnalyticsDashboardScreen';

const squatHistory: WorkoutSetSlice[] = [
  { id: 1, date: '2024-01-01', exercise: 'squat', reps: 5, weight_kg: 80 },
  { id: 2, date: '2024-01-08', exercise: 'squat', reps: 5, weight_kg: 85 },
];

describe('StrengthProgressionCard memoisation (#327)', () => {
  const computeSpy = jest.spyOn(analyticsHelpers, 'computeStrengthProgression');

  beforeEach(() => {
    computeSpy.mockClear();
  });

  afterAll(() => {
    computeSpy.mockRestore();
  });

  it('does not re-invoke computeStrengthProgression on a re-render with identical props', () => {
    const { rerender } = render(
      <StrengthProgressionCard startDateISO="2024-01-01" todayISO="2024-03-01" />
    );
    expect(computeSpy).toHaveBeenCalledTimes(1);

    // Same prop values (a real parent re-rendering with unchanged state
    // would pass the same primitive strings).
    rerender(
      <StrengthProgressionCard startDateISO="2024-01-01" todayISO="2024-03-01" />
    );
    expect(computeSpy).toHaveBeenCalledTimes(1);
  });

  it('re-invokes computeStrengthProgression when todayISO changes', () => {
    const { rerender } = render(
      <StrengthProgressionCard startDateISO="2024-01-01" todayISO="2024-03-01" />
    );
    expect(computeSpy).toHaveBeenCalledTimes(1);

    rerender(
      <StrengthProgressionCard startDateISO="2024-01-01" todayISO="2024-03-02" />
    );
    expect(computeSpy).toHaveBeenCalledTimes(2);
  });

  it('re-invokes computeStrengthProgression when startDateISO changes but todayISO does not', () => {
    const { rerender } = render(
      <StrengthProgressionCard startDateISO="2024-01-01" todayISO="2024-03-01" />
    );
    expect(computeSpy).toHaveBeenCalledTimes(1);

    // windowStart = max(today-89, startDateISO), so it moves from
    // 2024-01-01 to 2024-01-15 even though todayISO is unchanged. A memo
    // dep array of just [todayISO] (dropping windowStart) would miss this
    // and serve a stale chart.
    rerender(
      <StrengthProgressionCard startDateISO="2024-01-15" todayISO="2024-03-01" />
    );
    expect(computeSpy).toHaveBeenCalledTimes(2);
  });
});

describe('LiftingSectionCard memoisation (#327)', () => {
  const bestSetSpy = jest.spyOn(analyticsHelpers, 'bestSetPerDay');

  beforeEach(() => {
    bestSetSpy.mockClear();
  });

  afterAll(() => {
    bestSetSpy.mockRestore();
  });

  it('does not re-invoke bestSetPerDay on a re-render with identical props', () => {
    const { rerender } = render(
      <LiftingSectionCard
        loggedExercises={['squat']}
        historyByExercise={{ squat: squatHistory }}
      />
    );
    expect(bestSetSpy).toHaveBeenCalledTimes(1);

    // Same loggedExercises values and the SAME squatHistory array
    // reference — what a parent that hasn't reloaded data would pass.
    rerender(
      <LiftingSectionCard
        loggedExercises={['squat']}
        historyByExercise={{ squat: squatHistory }}
      />
    );
    expect(bestSetSpy).toHaveBeenCalledTimes(1);
  });

  it('re-invokes bestSetPerDay when the selected exercise history changes', () => {
    const { rerender } = render(
      <LiftingSectionCard
        loggedExercises={['squat']}
        historyByExercise={{ squat: squatHistory }}
      />
    );
    expect(bestSetSpy).toHaveBeenCalledTimes(1);

    const updatedHistory: WorkoutSetSlice[] = [
      ...squatHistory,
      { id: 3, date: '2024-01-15', exercise: 'squat', reps: 5, weight_kg: 90 },
    ];
    rerender(
      <LiftingSectionCard
        loggedExercises={['squat']}
        historyByExercise={{ squat: updatedHistory }}
      />
    );
    expect(bestSetSpy).toHaveBeenCalledTimes(2);
  });

  it('re-invokes bestSetPerDay when loggedExercises changes the auto-selected exercise, even with the same historyByExercise reference', () => {
    const benchHistory: WorkoutSetSlice[] = [
      { id: 4, date: '2024-02-01', exercise: 'bench', reps: 5, weight_kg: 60 },
    ];
    // Same object reference passed on both renders below — only the order
    // of loggedExercises changes. No pill is tapped, so the active
    // exercise is entirely auto-resolved (resolveSelectedExercise) from
    // loggedExercises[0].
    const sharedHistoryByExercise: Record<string, WorkoutSetSlice[]> = {
      squat: squatHistory,
      bench: benchHistory,
    };

    const { rerender } = render(
      <LiftingSectionCard
        loggedExercises={['squat', 'bench']}
        historyByExercise={sharedHistoryByExercise}
      />
    );
    expect(bestSetSpy).toHaveBeenCalledTimes(1);

    rerender(
      <LiftingSectionCard
        loggedExercises={['bench', 'squat']}
        historyByExercise={sharedHistoryByExercise}
      />
    );
    expect(bestSetSpy).toHaveBeenCalledTimes(2);
  });

  it('does not re-invoke bestSetPerDay across re-renders when there is no history for the active exercise', () => {
    // historyByExercise has no entry for 'bench' at all, so the fallback
    // (`?? []` / `: []`) path is exercised on every render. A fresh []
    // literal each render would defeat a useMemo keyed on that value even
    // though nothing meaningful changed.
    const { rerender } = render(
      <LiftingSectionCard loggedExercises={['bench']} historyByExercise={{}} />
    );
    expect(bestSetSpy).toHaveBeenCalledTimes(1);

    rerender(
      <LiftingSectionCard loggedExercises={['bench']} historyByExercise={{}} />
    );
    expect(bestSetSpy).toHaveBeenCalledTimes(1);
  });
});
