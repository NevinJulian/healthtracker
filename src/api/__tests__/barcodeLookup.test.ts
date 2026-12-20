import type { FoodProduct, FoodProductInput } from '../../db/database';

type Lookup = typeof import('../barcodeLookup');

const BARCODE = '5000159407236';
const URL =
  'https://world.openfoodfacts.org/api/v2/product/5000159407236.json?fields=product_name,brands,generic_name,quantity,nutriments';

const originalFetch = global.fetch;

let fetchMock: jest.Mock;
let getByBarcode: jest.Mock;
let upsert: jest.Mock;

function storedProduct(input: FoodProductInput): FoodProduct {
  return {
    id: 1,
    barcode: input.barcode,
    name: input.name,
    kcal_100g: input.kcal100g,
    protein_100g: input.protein100g,
    carbs_100g: input.carbs100g,
    fat_100g: input.fat100g,
    package_g: input.packageG,
    unit: input.unit ?? 'g',
    source: input.source,
    updated_at: '2026-12-18T10:00:00.000Z',
  };
}

function load(): Lookup {
  jest.resetModules();
  fetchMock = jest.fn();
  global.fetch = fetchMock as unknown as typeof fetch;
  getByBarcode = jest.fn().mockResolvedValue(null);
  upsert = jest.fn(async (input: FoodProductInput) => storedProduct(input));
  jest.doMock('../../db/database', () => ({
    ...jest.requireActual('../../db/database'),
    getFoodProductByBarcode: getByBarcode,
    upsertFoodProduct: upsert,
    getDatabase: () => {
      throw new Error('not initialised');
    },
    putOFFCache: jest.fn(),
  }));
  return require('../barcodeLookup') as Lookup;
}

function respond(json: unknown) {
  return { ok: true, status: 200, json: async () => json };
}

function fail(status: number, retryAfter?: string) {
  return { ok: false, status, headers: { get: () => retryAfter ?? null }, json: async () => ({}) };
}

const yoghurt = {
  status: 1,
  product: {
    product_name: 'Greek yoghurt',
    brands: 'Fage',
    quantity: '500 g',
    nutriments: {
      'energy-kcal_100g': 97,
      proteins_100g: 9,
      carbohydrates_100g: 4,
      fat_100g: 5,
    },
  },
};

function withNutriments(nutriments: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return { status: 1, product: { product_name: 'Thing', nutriments, ...extra } };
}

afterEach(() => {
  global.fetch = originalFetch;
  jest.useRealTimers();
  jest.restoreAllMocks();
  jest.dontMock('../../db/database');
});

describe('lookupBarcode order', () => {
  it('returns a remembered product without any request', async () => {
    const { lookupBarcode } = load();
    const product = storedProduct({
      barcode: BARCODE, name: 'Mine', kcal100g: 50, protein100g: 1, carbs100g: 2, fat100g: 3, packageG: null, source: 'manual',
    });
    getByBarcode.mockResolvedValue(product);

    const result = await lookupBarcode(BARCODE);

    expect(result).toEqual({ kind: 'product', product, fromMemory: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it('asks Open Food Facts on a miss and remembers a complete hit with source off', async () => {
    const { lookupBarcode } = load();
    fetchMock.mockResolvedValue(respond(yoghurt));

    const result = await lookupBarcode(BARCODE);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(URL);
    expect(fetchMock.mock.calls[0][1].headers['User-Agent']).toMatch(/^HealthTracker\//);
    expect(upsert).toHaveBeenCalledWith({
      barcode: BARCODE,
      name: 'Greek yoghurt',
      kcal100g: 97,
      protein100g: 9,
      carbs100g: 4,
      fat100g: 5,
      packageG: 500,
      source: 'off',
    });
    expect(result).toMatchObject({ kind: 'product', fromMemory: false });
  });

  it('does not send a malformed barcode anywhere', async () => {
    const { lookupBarcode } = load();

    const result = await lookupBarcode('123/../x');

    expect(result).toMatchObject({ kind: 'manual', reason: 'failed' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getByBarcode).not.toHaveBeenCalled();
  });

  it('stores a product whose energy is 0 kcal with source off', async () => {
    const { lookupBarcode } = load();
    fetchMock.mockResolvedValue(
      respond(withNutriments({ 'energy-kcal_100g': 0, proteins_100g: 0, carbohydrates_100g: 0, fat_100g: 0 }, { product_name: 'Water' }))
    );

    const result = await lookupBarcode(BARCODE);

    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ name: 'Water', kcal100g: 0, source: 'off' }));
    expect(result.kind).toBe('product');
  });

  it('lets a database write error through', async () => {
    const { lookupBarcode } = load();
    fetchMock.mockResolvedValue(respond(yoghurt));
    upsert.mockRejectedValue(new Error('disk full'));

    await expect(lookupBarcode(BARCODE)).rejects.toThrow('disk full');
  });
});

describe('lookupBarcode fallbacks to the form', () => {
  it('answers not-found for an HTTP 404 with an empty draft', async () => {
    const { lookupBarcode } = load();
    fetchMock.mockResolvedValue(fail(404));

    const result = await lookupBarcode(BARCODE);

    expect(result).toEqual({
      kind: 'manual',
      reason: 'not-found',
      draft: { barcode: BARCODE, name: '', kcal100g: null, protein100g: null, carbs100g: null, fat100g: null, packageG: null },
    });
    expect(upsert).not.toHaveBeenCalled();
  });

  it('answers not-found for status 0 in a 200 body', async () => {
    const { lookupBarcode } = load();
    fetchMock.mockResolvedValue(respond({ status: 0, status_verbose: 'product not found' }));

    expect(await lookupBarcode(BARCODE)).toMatchObject({ kind: 'manual', reason: 'not-found' });
  });

  it('answers incomplete with a prefilled draft when macros are missing', async () => {
    const { lookupBarcode } = load();
    fetchMock.mockResolvedValue(respond(withNutriments({ 'energy-kcal_100g': 80 }, { quantity: '250 ml' })));

    const result = await lookupBarcode(BARCODE);

    expect(result).toEqual({
      kind: 'manual',
      reason: 'incomplete',
      draft: { barcode: BARCODE, name: 'Thing', kcal100g: 80, protein100g: null, carbs100g: null, fat100g: null, packageG: 250, unit: 'ml' },
    });
    expect(upsert).not.toHaveBeenCalled();
  });

  it('answers incomplete when a value is out of range and never saves it', async () => {
    const { lookupBarcode } = load();
    fetchMock.mockResolvedValue(
      respond(withNutriments({ 'energy-kcal_100g': 901, proteins_100g: 1, carbohydrates_100g: 1, fat_100g: 1 }))
    );

    const result = await lookupBarcode(BARCODE);

    expect(result).toMatchObject({ kind: 'manual', reason: 'incomplete', draft: { kcal100g: 901 } });
    expect(upsert).not.toHaveBeenCalled();
  });

  it('answers incomplete when the product has no name', async () => {
    const { lookupBarcode } = load();
    fetchMock.mockResolvedValue(
      respond({ status: 1, product: { nutriments: yoghurt.product.nutriments } })
    );

    expect(await lookupBarcode(BARCODE)).toMatchObject({ kind: 'manual', reason: 'incomplete', draft: { name: '', kcal100g: 97 } });
  });

  it('answers failed for another HTTP error', async () => {
    const { lookupBarcode } = load();
    fetchMock.mockResolvedValue(fail(403));

    expect(await lookupBarcode(BARCODE)).toMatchObject({ kind: 'manual', reason: 'failed' });
  });

  it('answers offline when the network is down', async () => {
    jest.useFakeTimers();
    const { lookupBarcode } = load();
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));

    const pending = lookupBarcode(BARCODE);
    await jest.advanceTimersByTimeAsync(2000);

    expect(await pending).toMatchObject({ kind: 'manual', reason: 'offline', draft: { barcode: BARCODE } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('answers offline after a timeout', async () => {
    jest.useFakeTimers();
    const { lookupBarcode } = load();
    fetchMock.mockImplementation(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(new Error('aborted')));
        })
    );

    const pending = lookupBarcode(BARCODE);
    await jest.advanceTimersByTimeAsync(8000 + 1000 + 8000);

    expect(await pending).toMatchObject({ kind: 'manual', reason: 'offline' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('answers rate-limited on a 429 and sends nothing until the pause ends', async () => {
    const { lookupBarcode } = load();
    let now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    fetchMock.mockResolvedValueOnce(fail(429, '30')).mockResolvedValue(respond(yoghurt));

    expect(await lookupBarcode(BARCODE)).toMatchObject({ kind: 'manual', reason: 'rate-limited' });
    expect(await lookupBarcode(BARCODE)).toMatchObject({ kind: 'manual', reason: 'rate-limited' });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    now += 31_000;
    expect((await lookupBarcode(BARCODE)).kind).toBe('product');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('opens a product from memory on the second scan after an offline first scan', async () => {
    jest.useFakeTimers();
    const { lookupBarcode } = load();
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    const first = lookupBarcode(BARCODE);
    await jest.advanceTimersByTimeAsync(2000);
    expect(await first).toMatchObject({ reason: 'offline' });

    const saved = storedProduct({
      barcode: BARCODE, name: 'Typed in', kcal100g: 97, protein100g: 9, carbs100g: 4, fat100g: 5, packageG: null, source: 'manual',
    });
    getByBarcode.mockResolvedValue(saved);
    fetchMock.mockClear();

    expect(await lookupBarcode(BARCODE)).toEqual({ kind: 'product', product: saved, fromMemory: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('parseOffProduct', () => {
  it('returns null when there is no product', () => {
    const { parseOffProduct } = load();
    expect(parseOffProduct(BARCODE, { status: 0 })).toBeNull();
    expect(parseOffProduct(BARCODE, null)).toBeNull();
    expect(parseOffProduct(BARCODE, 'x')).toBeNull();
    expect(parseOffProduct(BARCODE, { status: 1 })).toBeNull();
  });

  it('prefers product_name', () => {
    const { parseOffProduct } = load();
    const json = { status: 1, product: { product_name: ' Skyr ', brands: 'Arla', generic_name: 'Yoghurt', nutriments: {} } };
    expect(parseOffProduct(BARCODE, json)?.name).toBe('Skyr');
  });

  it('falls back to the first brand plus the generic name', () => {
    const { parseOffProduct } = load();
    const json = { status: 1, product: { product_name: '  ', brands: 'Alpro, Danone', generic_name: 'Soy drink', nutriments: {} } };
    expect(parseOffProduct(BARCODE, json)?.name).toBe('Alpro Soy drink');
  });

  it('uses whichever of brand and generic name exists', () => {
    const { parseOffProduct } = load();
    expect(parseOffProduct(BARCODE, { status: 1, product: { brands: 'Alpro', nutriments: {} } })?.name).toBe('Alpro');
    expect(parseOffProduct(BARCODE, { status: 1, product: { generic_name: 'Soy drink', nutriments: {} } })?.name).toBe('Soy drink');
  });

  it('cuts a name over 100 characters', () => {
    const { parseOffProduct } = load();
    const json = { status: 1, product: { product_name: 'a'.repeat(150), nutriments: {} } };
    expect(parseOffProduct(BARCODE, json)?.name).toHaveLength(100);
  });

  it('reads kcal from energy-kcal_100g, including 0', () => {
    const { parseOffProduct } = load();
    expect(parseOffProduct(BARCODE, withNutriments({ 'energy-kcal_100g': 52 }))?.kcal100g).toBe(52);
    expect(
      parseOffProduct(BARCODE, withNutriments({ 'energy-kcal_100g': 0, 'energy-kj_100g': 400, proteins_100g: 10, carbohydrates_100g: 10, fat_100g: 10 }))?.kcal100g
    ).toBe(0);
  });

  it('falls back to kJ divided by 4.184', () => {
    const { parseOffProduct } = load();
    const draft = parseOffProduct(BARCODE, withNutriments({ 'energy-kj_100g': 418.4, proteins_100g: 10, carbohydrates_100g: 10, fat_100g: 10 }));
    expect(draft?.kcal100g).toBeCloseTo(100, 1);
  });

  it('falls back to 4/4/9 from the macros', () => {
    const { parseOffProduct } = load();
    const draft = parseOffProduct(BARCODE, withNutriments({ proteins_100g: 10, carbohydrates_100g: 20, fat_100g: 5 }));
    expect(draft?.kcal100g).toBe(165);
  });

  it('leaves kcal null when nothing gives it', () => {
    const { parseOffProduct } = load();
    expect(parseOffProduct(BARCODE, withNutriments({ proteins_100g: 10 }))?.kcal100g).toBeNull();
  });

  it('accepts numeric strings and ignores other text', () => {
    const { parseOffProduct } = load();
    const draft = parseOffProduct(
      BARCODE,
      withNutriments({ 'energy-kcal_100g': '52', proteins_100g: '0.3', carbohydrates_100g: 'n/a', fat_100g: null })
    );
    expect(draft).toMatchObject({ kcal100g: 52, protein100g: 0.3, carbs100g: null, fat100g: null });
  });
});

describe('parsePackageG', () => {
  it.each([
    ['500 g', 500],
    ['500g', 500],
    ['330 ml', 330],
    ['1.5 g', 1.5],
    ['250 ML', 250],
    ['0,5 g', 0.5],
  ])('reads %p as %p', (text, expected) => {
    const { parsePackageG } = load();
    expect(parsePackageG(text)).toBe(expected);
  });

  it.each(['1 kg', '1 l', '2 x 125 g', 'about 500 g', '', '0 g', '20000 g', 'g'])('rejects %p', (text) => {
    const { parsePackageG } = load();
    expect(parsePackageG(text)).toBeNull();
  });

  it('returns null for a missing quantity', () => {
    const { parsePackageG } = load();
    expect(parsePackageG(undefined)).toBeNull();
  });
});
