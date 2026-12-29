/**
 * LiftingSectionCard selects the first logged exercise even though
 * `loggedExercises` is empty on the first render.
 */
import { LiftingSectionCard } from '../AnalyticsDashboardScreen';
import type { WorkoutSetSlice } from '../analyticsHelpers';

import { render } from '@testing-library/react-native';

const squatHistory: WorkoutSetSlice[] = [
  { id: 1, date: '2024-01-01', exercise: 'squat', reps: 5, weight_kg: 80 },
  { id: 2, date: '2024-01-08', exercise: 'squat', reps: 5, weight_kg: 85 },
];

describe('LiftingSectionCard — selection tracks loggedExercises as it loads (#308)', () => {
  it('auto-selects the first exercise and shows its chart once loggedExercises becomes non-empty, without a tap', () => {
    const { rerender, queryByText, getByLabelText } = render(
      <LiftingSectionCard loggedExercises={[]} historyByExercise={{}} />
    );

    // Simulate loadData() resolving: loggedExercises + historyByExercise arrive together.
    rerender(
      <LiftingSectionCard
        loggedExercises={['squat', 'bench']}
        historyByExercise={{ squat: squatHistory, bench: [] }}
      />
    );

    // The squat pill should be selected automatically (no tap performed).
    const squatPill = getByLabelText('View progression for squat');
    expect(squatPill.props.accessibilityState?.selected).toBe(true);

    // The chart for squat should be populated — the empty state must be gone.
    expect(queryByText('No data for this exercise yet.')).toBeNull();
  });

  it('shows the empty states for an exercise with only warm-up sets', () => {
    const warmupOnly: WorkoutSetSlice[] = [
      { id: 1, date: '2024-01-01', exercise: 'squat', reps: 10, weight_kg: 40, set_type: 'warmup' },
    ];
    const { getByText, queryByText } = render(
      <LiftingSectionCard loggedExercises={['squat']} historyByExercise={{ squat: warmupOnly }} />
    );
    expect(getByText('No sets logged yet.')).toBeTruthy();
    expect(queryByText('Best weight')).toBeNull();
    expect(getByText('No data for this exercise yet.')).toBeTruthy();
  });
});
