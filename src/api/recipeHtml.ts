import { parseIngredientLine } from '../nutrition/parseIngredientLine';

export interface RecipeDraftIngredient {
  name: string;
  quantity: number;
  unit: string;
}

export interface RecipeDraft {
  title: string;
  servings: number | null;
  prepMinutes: number | null;
  ingredients: RecipeDraftIngredient[];
  instructions: string;
  nutrition?: { calories: number; protein: number; carbs: number; fat: number };
}

export type RecipeHtmlResult =
  | { ok: true; draft: RecipeDraft }
  | { ok: false; reason: 'no-recipe' };

const NO_RECIPE: RecipeHtmlResult = { ok: false, reason: 'no-recipe' };

const MAX_BLOCKS = 50;
const MAX_BLOCK_CHARS = 1_000_000;
const MAX_ATTR_CHARS = 1000;
const MAX_DEPTH = 6;
const MAX_NODES = 2000;
const MAX_TITLE = 120;
const MAX_INGREDIENTS = 60;
const MAX_INGREDIENT = 200;
const MAX_STEPS = 60;
const MAX_STEP = 1000;
const MAX_INSTRUCTIONS = 20000;
const MAX_SECTION_DEPTH = 4;
const MAX_DURATION_CHARS = 50;
const MAX_MINUTES = 1440;
const MAX_SERVINGS = 99;
const MAX_AMOUNT_CHARS = 200;

const SKIPPED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const TAG_START = /^[a-z/!?]/i;
const RAW_TEXT_TAG = /^(?:script|style)(?=[\s/>])/i;
const SPACE_BEFORE_PUNCTUATION = / (?=[.,;:!?](?: |$))/g;
const WRAPPERS = [
  ['<!--', '-->'],
  ['<![CDATA[', ']]>'],
] as const;
const LD_JSON_TYPE = /(?:^|\s)type\s*=\s*["']?application\/ld\+json/;
const ENTITY = /&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|amp|lt|gt|quot|apos|nbsp);/gi;
const INVISIBLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F​-‏‪-‮⁦-⁩﻿]/g;
const DURATION = /^P(?:(\d{1,6})D)?(?:T(?:(\d{1,6})H)?(?:(\d{1,6})M)?(?:(\d{1,9}(?:\.\d+)?)S)?)?$/i;

const PER_UNIT = '(?:g|gr|gram|grams|gramm|ml|millilit(?:er|re)s?)';
// "100 g", "100 (g)" or "(100 g)", round or square.
const PER_100 = new RegExp(
  `^(?:(?:per|pro|je) ?)?(?:100 ?(?:${PER_UNIT}|\\( ?${PER_UNIT} ?\\)|\\[ ?${PER_UNIT} ?\\])|\\( ?100 ?${PER_UNIT} ?\\)|\\[ ?100 ?${PER_UNIT} ?\\])$`,
  'i',
);
const THOUSANDS = /[., ](?=\d{3}(?!\d))/g;
// A leading 0 or a fourth digit after the separator means a decimal.
const GRAM_THOUSANDS = /^([1-9]\d{0,2})[.,](?=\d{3}(?!\d))/;
// Unit -> divisor to kcal or grams.
const CALORIE_UNITS = new Map([
  ['', 1],
  ['kcal', 1],
  ['calorie', 1],
  ['calories', 1],
  ['kalorie', 1],
  ['kalorien', 1],
  ['cal', 1],
  ['kj', 4.184],
  ['kilojoule', 4.184],
  ['kilojoules', 4.184],
]);
const GRAM_UNITS = new Map([
  ['', 1],
  ['g', 1],
  ['gr', 1],
  ['gram', 1],
  ['grams', 1],
  ['gramm', 1],
]);

// Optional prefix, the number, an optional range end, then the unit or a whole
// bracket. The unit class also takes %, µ and apostrophes, so "9 %", "9 µg" and
// "1'234" are refused.
const amountPattern = (number: string) =>
  new RegExp(
    `^(?:(?:ca\\.?|approx\\.?|~|\u2248) ?)?(${number})(?: ?[-\u2013] ?\\d[\\d., ]*)? ?([(\\[][^)\\]]*[)\\]]?|[a-z%'\u2019\u00b5\u00c0-\u024f\u0370-\u03ff]*)`,
    'i',
  );
const BRACKETED = /^(?:\( ?(?:in )?([^ ]+) ?\)|\[ ?(?:in )?([^ ]+) ?\])$/i;
const ENERGY = amountPattern('\\d+(?:[., ]\\d{3}(?!\\d))*(?:[.,]\\d+)?');
const GRAMS = amountPattern('\\d+(?:[.,]\\d+)?');

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function own(node: object, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(node, key)
    ? (node as Record<string, unknown>)[key]
    : undefined;
}

// Script and style contents are dropped with their tags.
function stripTags(text: string): string {
  let out = '';
  let from = 0;
  while (from < text.length) {
    const lt = text.indexOf('<', from);
    if (lt < 0) break;
    if (!TAG_START.test(text.charAt(lt + 1))) {
      out += text.slice(from, lt + 1);
      from = lt + 1;
      continue;
    }
    const gt = text.indexOf('>', lt + 1);
    if (gt < 0) break;
    out += text.slice(from, lt) + ' ';
    from = gt + 1;
    const raw = RAW_TEXT_TAG.exec(text.slice(lt + 1, lt + 8));
    if (raw) {
      const close = new RegExp(`</${raw[0]}`, 'gi');
      close.lastIndex = from;
      from = close.exec(text)?.index ?? text.length;
    }
  }
  return out + text.slice(from);
}

function decodeEntity(_match: string, body: string): string {
  const lower = body.toLowerCase();
  if (lower.charAt(0) !== '#') return NAMED_ENTITIES[lower] ?? '';
  const code = lower.charAt(1) === 'x' ? parseInt(lower.slice(2), 16) : parseInt(lower.slice(1), 10);
  if (!Number.isFinite(code) || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '';
  return String.fromCodePoint(code);
}

function clean(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  const bounded = value.slice(0, maxLength * 4);
  return stripTags(bounded)
    .replace(ENTITY, decodeEntity)
    .replace(INVISIBLE, '')
    .replace(/\s+/g, ' ')
    .replace(SPACE_BEFORE_PUNCTUATION, '')
    .trim()
    .slice(0, maxLength)
    .trim();
}

function findScriptBlocks(html: string): string[] {
  const lower = html.replace(/[A-Z]/g, (c) => c.toLowerCase());
  const blocks: string[] = [];
  let pos = 0;
  let tagEnd = -1;
  let closeAt = -1;

  while (blocks.length < MAX_BLOCKS) {
    const open = lower.indexOf('<script', pos);
    if (open < 0) break;
    const nameEnd = open + '<script'.length;
    const next = lower.charAt(nameEnd);
    if (next !== '' && next !== '>' && next !== '/' && !/\s/.test(next)) {
      pos = nameEnd;
      continue;
    }

    if (tagEnd < nameEnd) {
      tagEnd = lower.indexOf('>', nameEnd);
      if (tagEnd < 0) break;
    }
    if (tagEnd - nameEnd > MAX_ATTR_CHARS) {
      pos = nameEnd;
      continue;
    }

    const bodyStart = tagEnd + 1;
    if (closeAt < bodyStart) {
      closeAt = lower.indexOf('</script', bodyStart);
      if (closeAt < 0) break;
    }

    if (
      closeAt - bodyStart <= MAX_BLOCK_CHARS &&
      LD_JSON_TYPE.test(lower.slice(nameEnd, tagEnd))
    ) {
      blocks.push(html.slice(bodyStart, closeAt));
    }
    pos = closeAt + '</script'.length;
  }
  return blocks;
}

function unwrap(block: string): string {
  let text = block.trim();
  for (const [open, close] of WRAPPERS) {
    if (text.startsWith(open) && text.endsWith(close)) {
      text = text.slice(open.length, -close.length).trim();
    }
  }
  return text;
}

function isRecipeType(type: unknown): boolean {
  const matches = (t: unknown) =>
    typeof t === 'string' && (t === 'Recipe' || t.endsWith('/Recipe') || t.endsWith(':Recipe'));
  return Array.isArray(type) ? type.some(matches) : matches(type);
}

function findDraft(root: unknown): RecipeDraft | null {
  let budget = MAX_NODES;

  const visit = (value: unknown, depth: number): RecipeDraft | null => {
    if (budget <= 0 || depth > MAX_DEPTH) return null;
    budget--;
    if (typeof value !== 'object' || value === null) return null;

    if (Array.isArray(value)) {
      for (const item of value) {
        if (budget <= 0) return null;
        const found = visit(item, depth + 1);
        if (found) return found;
      }
      return null;
    }

    if (isRecipeType(own(value, '@type'))) {
      const draft = toDraft(value);
      if (draft) return draft;
    }
    for (const key of Object.keys(value)) {
      if (budget <= 0) return null;
      if (SKIPPED_KEYS.has(key)) continue;
      const found = visit(own(value, key), depth + 1);
      if (found) return found;
    }
    return null;
  };

  return visit(root, 0);
}

function collectSteps(value: unknown, out: string[], depth: number): void {
  if (out.length >= MAX_STEPS || depth > MAX_SECTION_DEPTH) return;
  if (typeof value === 'string') {
    for (const line of value.split(/\r?\n/)) {
      if (out.length >= MAX_STEPS) return;
      const step = clean(line, MAX_STEP);
      if (step !== '') out.push(step);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      if (out.length >= MAX_STEPS) return;
      collectSteps(item, out, depth + 1);
    }
    return;
  }
  if (typeof value !== 'object' || value === null) return;

  const items = own(value, 'itemListElement');
  if (items !== undefined) {
    collectSteps(items, out, depth + 1);
    return;
  }
  const text = clean(own(value, 'text'), MAX_STEP);
  const step = text !== '' ? text : clean(own(value, 'name'), MAX_STEP);
  if (step !== '') out.push(step);
}

function readInstructions(recipe: object): string {
  const steps: string[] = [];
  collectSteps(own(recipe, 'recipeInstructions'), steps, 0);
  return steps.join('\n').slice(0, MAX_INSTRUCTIONS);
}

function readIngredients(recipe: object): RecipeDraftIngredient[] {
  const raw = own(recipe, 'recipeIngredient');
  const lines = Array.isArray(raw) ? raw : [raw];
  const out: RecipeDraftIngredient[] = [];
  for (const entry of lines) {
    if (out.length >= MAX_INGREDIENTS) break;
    const line = clean(entry, MAX_INGREDIENT);
    if (line === '') continue;
    const parsed = parseIngredientLine(line);
    const name = clean(parsed.name, MAX_INGREDIENT);
    if (name === '') continue;
    out.push({ name, quantity: parsed.quantity, unit: parsed.unit });
  }
  return out;
}

function readServings(recipe: object): number | null {
  const raw = own(recipe, 'recipeYield');
  const entries = Array.isArray(raw) ? raw : [raw];
  const first = entries.find((e) => typeof e === 'number' || typeof e === 'string');
  if (first === undefined) return null;
  const digits = /\d+/.exec(String(first).slice(0, 100));
  if (!digits) return null;
  const n = Number(digits[0]);
  return n >= 1 && n <= MAX_SERVINGS ? n : null;
}

function durationToMinutes(value: unknown): number | null {
  if (typeof value !== 'string' || value.length > MAX_DURATION_CHARS) return null;
  const m = DURATION.exec(value.trim());
  if (!m) return null;
  const minutes =
    Number(m[1] ?? 0) * 24 * 60 +
    Number(m[2] ?? 0) * 60 +
    Number(m[3] ?? 0) +
    Math.ceil(Number(m[4] ?? 0) / 60);
  return Number.isFinite(minutes) && minutes >= 1 && minutes <= MAX_MINUTES ? minutes : null;
}

function readMinutes(recipe: object): number | null {
  return durationToMinutes(own(recipe, 'totalTime')) ?? durationToMinutes(own(recipe, 'prepTime'));
}

function readAmount(raw: unknown, units: Map<string, number>, min: number, max: number): number | null {
  let value: number;
  if (typeof raw === 'number') {
    value = raw;
  } else {
    if (typeof raw !== 'string' || raw.length > MAX_AMOUNT_CHARS) return null;
    const energy = units === CALORIE_UNITS;
    const match = (energy ? ENERGY : GRAMS).exec(clean(raw, MAX_AMOUNT_CHARS));
    if (!match) return null;
    let unit: string | undefined = match[2];
    if (/^[(\[]/.test(unit)) {
      const inner = BRACKETED.exec(unit);
      unit = inner?.[1] ?? inner?.[2];
    }
    const divisor = unit === undefined ? undefined : units.get(unit.toLowerCase());
    if (!divisor) return null;
    const digits = energy ? match[1].replace(THOUSANDS, '') : match[1].replace(GRAM_THOUSANDS, '$1');
    value = Number(digits.replace(',', '.')) / divisor;
  }
  return value >= min && value <= max ? Math.round(value) : null;
}

function readNutrition(recipe: object): RecipeDraft['nutrition'] {
  const node = own(recipe, 'nutrition');
  if (typeof node !== 'object' || node === null || Array.isArray(node)) return undefined;
  if (PER_100.test(clean(own(node, 'servingSize'), MAX_AMOUNT_CHARS))) return undefined;
  const calories = readAmount(own(node, 'calories'), CALORIE_UNITS, 1, 5000);
  const protein = readAmount(own(node, 'proteinContent'), GRAM_UNITS, 0, 500);
  const carbs = readAmount(own(node, 'carbohydrateContent'), GRAM_UNITS, 0, 500);
  const fat = readAmount(own(node, 'fatContent'), GRAM_UNITS, 0, 500);
  if (calories === null || protein === null || carbs === null || fat === null) return undefined;
  return { calories, protein, carbs, fat };
}

function toDraft(recipe: object): RecipeDraft | null {
  const draft: RecipeDraft = {
    title: clean(own(recipe, 'name'), MAX_TITLE),
    servings: readServings(recipe),
    prepMinutes: readMinutes(recipe),
    ingredients: readIngredients(recipe),
    instructions: readInstructions(recipe),
  };
  const empty = draft.title === '' && draft.ingredients.length === 0 && draft.instructions === '';
  if (empty) return null;
  const nutrition = readNutrition(recipe);
  return nutrition ? { ...draft, nutrition } : draft;
}

export function parseRecipeHtml(html: string): RecipeHtmlResult {
  try {
    if (typeof html !== 'string') return NO_RECIPE;
    for (const text of findScriptBlocks(html)) {
      let data: unknown;
      try {
        data = JSON.parse(unwrap(text));
      } catch {
        continue;
      }
      const draft = findDraft(data);
      if (draft) return { ok: true, draft };
    }
    return NO_RECIPE;
  } catch {
    return NO_RECIPE;
  }
}
