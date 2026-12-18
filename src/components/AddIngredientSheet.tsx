import React from 'react';
import type { CookedDishItemInput } from '../db/database';

export interface AddIngredientSheetProps {
  visible: boolean;
  onClose: () => void;
  onAdd: (item: CookedDishItemInput) => Promise<void>;
}

export default function AddIngredientSheet(_props: AddIngredientSheetProps) {
  return null;
}
