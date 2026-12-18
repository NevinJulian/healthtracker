import React from 'react';
import type { CookedDishSummary } from '../db/database';

export interface DishesTabProps {
  dishes: CookedDishSummary[];
  onNew: () => void;
  onOpen: (id: number) => void;
}

export default function DishesTab(_props: DishesTabProps) {
  return null;
}
