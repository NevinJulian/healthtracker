export interface BasicsMatch {
  name: string;
  kcal100g: number;
  protein100g: number;
  carbs100g: number;
  fat100g: number;
}

export function searchBasics(_query: string): BasicsMatch[] {
  return [];
}

export function parseGrams(_text: string, _max?: number): number | null {
  return null;
}

export function wholePackLabel(_packageG: number): string {
  return '';
}
