import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';

import Card from '../components/Card';
import LoadErrorView from '../components/LoadErrorView';
import ScreenHeader from '../components/ScreenHeader';
import { getDailyLogsBetween, getStartDate, upsertLogField } from '../db/database';
import { Colors, Radius, Spacing, Typography } from '../theme/tokens';
import { todayKey } from '../utils/dates';
import {
  buildMonthGrid,
  canGoNext,
  canGoPrev,
  gymDayCount,
  monthTitle,
  shiftMonth,
  type GymCalendarDay,
} from './gymCalendarHelpers';

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const CELL_HEIGHT = 40;
const TODAY_BORDER = 2;

function monthRange(ym: string): { first: string; last: string; year: number; month: number } {
  const [year, month] = ym.split('-').map(Number);
  const lastDay = new Date(year, month, 0).getDate();
  return { first: `${ym}-01`, last: `${ym}-${String(lastDay).padStart(2, '0')}`, year, month };
}

function DayCell({ cell, onToggle }: { cell: GymCalendarDay; onToggle: (key: string) => void }) {
  const label = `Day ${cell.day}, ${cell.isGym ? 'gym' : 'no gym'}`;
  const inner = (
    <View style={[styles.circle, cell.isGym && styles.circleGym, cell.isToday && styles.circleToday]}>
      <Text style={[styles.dayText, cell.isGym && styles.dayTextGym, !cell.tappable && styles.dayTextMuted]}>
        {cell.day}
      </Text>
    </View>
  );
  if (!cell.tappable) {
    return (
      <View style={styles.cell} accessible accessibilityLabel={label}>
        {inner}
      </View>
    );
  }
  return (
    <TouchableOpacity
      style={styles.cell}
      onPress={() => onToggle(cell.key)}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      {inner}
    </TouchableOpacity>
  );
}

export default function GymCalendarScreen() {
  const [ym, setYm] = useState(() => todayKey().slice(0, 7));
  const [startKey, setStartKey] = useState<string | null>(null);
  const [gymKeys, setGymKeys] = useState<Set<string>>(new Set());
  const [loadError, setLoadError] = useState<'initial' | 'refresh' | null>(null);
  const runIdRef = useRef(0);
  const mountedRef = useRef(true);
  const hasLoadedOnceRef = useRef(false);

  useEffect(() => {
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadData = useCallback(async () => {
    runIdRef.current += 1;
    const myRunId = runIdRef.current;
    const isCurrent = () => mountedRef.current && runIdRef.current === myRunId;

    setLoadError(null);
    try {
      const { first, last } = monthRange(ym);
      const [start, logs] = await Promise.all([getStartDate(), getDailyLogsBetween(first, last)]);
      if (isCurrent()) {
        setStartKey(start);
        setGymKeys(new Set(logs.filter((l) => l.hammer_completed).map((l) => l.date)));
        hasLoadedOnceRef.current = true;
      }
    } catch (err) {
      console.error('Failed to load the gym calendar', err);
      if (isCurrent()) setLoadError(hasLoadedOnceRef.current ? 'refresh' : 'initial');
    }
  }, [ym]);

  useFocusEffect(
    useCallback(() => {
      loadData();
      return () => {
        runIdRef.current += 1;
      };
    }, [loadData])
  );

  const toggle = useCallback(
    async (key: string) => {
      const wasOn = gymKeys.has(key);
      setGymKeys((prev) => {
        const next = new Set(prev);
        if (wasOn) next.delete(key);
        else next.add(key);
        return next;
      });
      try {
        await upsertLogField(key, 'hammer_completed', !wasOn);
      } catch (err) {
        console.error('Failed to update the gym check', err);
        loadData();
      }
    },
    [gymKeys, loadData]
  );

  if (loadError === 'initial') {
    return (
      <View style={styles.screen}>
        <ScreenHeader title="Gym calendar" />
        <LoadErrorView variant="screen" title="Couldn't load your gym calendar" onRetry={loadData} />
      </View>
    );
  }

  if (startKey === null) {
    return (
      <View style={styles.screen}>
        <ScreenHeader title="Gym calendar" />
      </View>
    );
  }

  const today = todayKey();
  const { year, month } = monthRange(ym);
  const grid = buildMonthGrid(year, month, gymKeys, startKey, today);
  const count = gymDayCount(grid);
  const prevOn = canGoPrev(ym, startKey);
  const nextOn = canGoNext(ym, today);

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <ScreenHeader title="Gym calendar" />
        {loadError === 'refresh' && <LoadErrorView variant="banner" onRetry={loadData} />}
        <Card style={styles.card}>
          <View style={styles.monthRow}>
            <TouchableOpacity
              onPress={() => setYm(shiftMonth(ym, -1))}
              disabled={!prevOn}
              accessibilityRole="button"
              accessibilityLabel="Previous month"
              accessibilityState={{ disabled: !prevOn }}
              style={styles.arrow}
            >
              <Ionicons
                name="chevron-back"
                size={Typography.sizes.xl}
                color={prevOn ? Colors.textPrimary : Colors.textSecondary}
              />
            </TouchableOpacity>
            <View style={styles.monthTitleBlock}>
              <Text style={styles.monthTitle}>{monthTitle(ym)}</Text>
              <Text style={styles.count}>{count === 1 ? '1 gym day' : `${count} gym days`}</Text>
            </View>
            <TouchableOpacity
              onPress={() => setYm(shiftMonth(ym, 1))}
              disabled={!nextOn}
              accessibilityRole="button"
              accessibilityLabel="Next month"
              accessibilityState={{ disabled: !nextOn }}
              style={styles.arrow}
            >
              <Ionicons
                name="chevron-forward"
                size={Typography.sizes.xl}
                color={nextOn ? Colors.textPrimary : Colors.textSecondary}
              />
            </TouchableOpacity>
          </View>
          <View style={styles.week}>
            {WEEKDAYS.map((d, i) => (
              <Text key={i} style={styles.weekday}>
                {d}
              </Text>
            ))}
          </View>
          {grid.map((week, wi) => (
            <View key={wi} style={styles.week}>
              {week.map((cell, ci) =>
                cell ? (
                  <DayCell key={cell.key} cell={cell} onToggle={toggle} />
                ) : (
                  <View key={`blank-${ci}`} style={styles.cell} />
                )
              )}
            </View>
          ))}
        </Card>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Colors.canvas,
  },
  scrollContent: {
    paddingBottom: Spacing.xl,
    gap: Spacing.md,
  },
  card: {
    marginHorizontal: Spacing.lg,
  },
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  arrow: {
    padding: Spacing.sm,
  },
  monthTitleBlock: {
    flex: 1,
    alignItems: 'center',
  },
  monthTitle: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.lg,
    color: Colors.textPrimary,
  },
  count: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: Colors.textSecondary,
  },
  week: {
    flexDirection: 'row',
  },
  weekday: {
    flex: 1,
    textAlign: 'center',
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    color: Colors.textSecondary,
    paddingBottom: Spacing.xs,
  },
  cell: {
    flex: 1,
    height: CELL_HEIGHT + Spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circle: {
    width: CELL_HEIGHT,
    height: CELL_HEIGHT,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleGym: {
    backgroundColor: Colors.accent,
  },
  circleToday: {
    borderWidth: TODAY_BORDER,
    borderColor: Colors.accentDark,
  },
  dayText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: Colors.textPrimary,
  },
  dayTextGym: {
    color: Colors.textOnAccent,
  },
  dayTextMuted: {
    color: Colors.textSecondary,
  },
});
