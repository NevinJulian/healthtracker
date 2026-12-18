import React from 'react';
import { Text } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    const R = require('react');
    R.useEffect(callback, [callback]);
  },
}));

jest.mock('../../utils/dates', () => ({
  ...jest.requireActual('../../utils/dates'),
  todayKey: () => '2026-11-14',
}));

jest.mock('../../db/database', () => ({
  getGymTrackingMode: jest.fn(),
  getDailyLogsBetween: jest.fn(),
  getWorkoutSetsBetween: jest.fn(),
  getConsumedMacrosByDay: jest.fn(),
  getNutritionGoals: jest.fn(),
  getWeightHistory: jest.fn(),
}));

import WeeklyReviewScreen from '../WeeklyReviewScreen';
import {
  getConsumedMacrosByDay,
  getDailyLogsBetween,
  getGymTrackingMode,
  getNutritionGoals,
  getWeightHistory,
  getWorkoutSetsBetween,
  type DailyLogEntry,
  type WorkoutSet,
} from '../../db/database';

function log(date: string, over: Partial<DailyLogEntry> = {}): DailyLogEntry {
  return {
    date,
    walking_task: '',
    hammer_task: '',
    walk_completed: false,
    hammer_completed: false,
    fasting_completed: false,
    is_rest_day: false,
    is_meal_prep_day: false,
    exercises: [],
    body_weight: null,
    additional_workouts: [],
    ...over,
  };
}

const SET: WorkoutSet = {
  id: 1,
  date: '2026-11-10',
  exercise: 'Squat',
  set_index: 0,
  reps: 5,
  weight_kg: 100,
  set_type: null,
  created_at: '',
};

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setImmediate(resolve));
  });

function allText(): string[] {
  return screen.UNSAFE_getAllByType(Text).map((node) => {
    const children = node.props.children;
    return Array.isArray(children) ? children.join('') : String(children);
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getDailyLogsBetween).mockResolvedValue([
    log('2026-11-09', { hammer_completed: true }),
    log('2026-11-11', { is_rest_day: true, hammer_completed: true }),
    log('2026-11-03', { hammer_completed: true }),
  ]);
  jest.mocked(getWorkoutSetsBetween).mockResolvedValue([SET]);
  jest.mocked(getConsumedMacrosByDay).mockResolvedValue([]);
  jest.mocked(getNutritionGoals).mockResolvedValue({ calories: 2400, protein: 160 } as never);
  jest.mocked(getWeightHistory).mockResolvedValue([]);
});

describe('WeeklyReviewScreen gym tracking mode', () => {
  it('shows Gym sessions, Lifting and New bests in full mode', async () => {
    jest.mocked(getGymTrackingMode).mockResolvedValue('full');
    render(<WeeklyReviewScreen />);
    await flush();
    const text = allText();
    expect(text).toContain('Gym sessions');
    expect(text).toContain('Lifting');
    expect(text).toContain('New bests');
    expect(text).not.toContain('Gym days');
  });

  it('shows Gym days, no of, and no Lifting or New bests in attendance mode', async () => {
    jest.mocked(getGymTrackingMode).mockResolvedValue('attendance');
    render(<WeeklyReviewScreen />);
    await flush();
    const text = allText();
    expect(text).toContain('Gym days');
    expect(text).toContain('2');
    expect(text).toContain('Previous: 1');
    expect(text).toContain('+1 day');
    expect(text).not.toContain('Gym sessions');
    expect(text).not.toContain('Lifting');
    expect(text).not.toContain('New bests');
    expect(text.filter((t) => / of /.test(t) && /gym/i.test(t))).toEqual([]);
  });
});
