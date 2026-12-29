const UNIT_FAMILIES = new Map<string, { family: 'mass' | 'volume'; factor: number }>([
  ['g', { family: 'mass', factor: 1 }],
  ['kg', { family: 'mass', factor: 1000 }],
  ['ml', { family: 'volume', factor: 1 }],
  ['l', { family: 'volume', factor: 1000 }],
]);

// A comma inside round brackets or between two digits belongs to the name, so it does not start a preparation note.
function beforeNote(name: string): string {
  let depth = 0;
  for (let i = 0; i < name.length; i++) {
    if (name[i] === '(') depth++;
    else if (name[i] === ')') depth = Math.max(0, depth - 1);
    else if (name[i] === ',' && depth === 0 && !/^\d,\d/.test(name.slice(Math.max(0, i - 1)))) return name.slice(0, i);
  }
  return name;
}

export function shoppingName(name: string): string {
  return beforeNote(name.toLowerCase()).replace(/\s+/g, ' ').trim();
}

function singular(word: string): string {
  if (word.endsWith('ies')) return word.slice(0, -3) + 'y';
  if (/(oes|ches|shes|xes)$/.test(word)) return word.slice(0, -2);
  return /(ss|us|is)$/.test(word) ? word : word.replace(/s$/, '');
}

// For comparing only: the last word before any trailing bracket groups is made singular.
export function shoppingKey(name: string): string {
  const base = shoppingName(name);
  // "Peppers" is the vegetable, "Pepper" the spice.
  if (base === 'peppers') return base;
  return base.replace(
    /^(.*?)((?:\s*\((?:[^()]|\([^()]*\))*\))*)$/,
    (_, head: string, brackets: string) => singular(head) + brackets,
  );
}

function unitKey(unit: string): string {
  return unit.trim().toLowerCase();
}

export function unitsCompatible(a: string, b: string): boolean {
  const ka = unitKey(a);
  const kb = unitKey(b);
  if (ka === kb) return true;
  const fa = UNIT_FAMILIES.get(ka);
  const fb = UNIT_FAMILIES.get(kb);
  return fa !== undefined && fb !== undefined && fa.family === fb.family;
}

/**
 * Adds `addQuantity` (in `addUnit`) to `lineQuantity` (in `lineUnit`), expressed in
 * the line's unit. Returns null when the units cannot be combined.
 */
export function mergedQuantity(
  lineQuantity: number,
  lineUnit: string,
  addQuantity: number,
  addUnit: string,
): number | null {
  if (!unitsCompatible(lineUnit, addUnit)) return null;
  const fl = UNIT_FAMILIES.get(unitKey(lineUnit));
  const fa = UNIT_FAMILIES.get(unitKey(addUnit));
  const ratio = fl !== undefined && fa !== undefined ? fa.factor / fl.factor : 1;
  return Math.round((lineQuantity + addQuantity * ratio) * 1000) / 1000;
}
