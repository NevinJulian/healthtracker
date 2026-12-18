import React from 'react';
import type { CookedDishSummary } from '../db/database';

export interface DishPortionPromptProps {
  dish: CookedDishSummary;
  today: string;
  /** When set, the day is fixed by the caller and no day chips are shown. */
  day?: string;
  onLogged: () => void;
  onCancel: () => void;
}

export default function DishPortionPrompt(_props: DishPortionPromptProps) {
  return null;
}
