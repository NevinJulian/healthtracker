import React from 'react';

export interface DishSheetProps {
  visible: boolean;
  /** Null opens an unsaved draft; nothing is written until its first ingredient or cooked weight. */
  dishId: number | null;
  today: string;
  onClose: () => void;
  onChanged: () => void;
}

export default function DishSheet(_props: DishSheetProps) {
  return null;
}
