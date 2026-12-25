import type { FoodProduct, FoodProductInput } from '../../db/database';

type Lookup = typeof import('../barcodeLookup');

const BARCODE = '5000159407236';
const originalFetch = global.fetch;

let fetchMock: jest.Mock;
let upsert: jest.Mock;

function load(): Lookup {
  jest.resetModules();
  fetchMock = jest.fn();
  global.fetch = fetchMock as unknown as typeof fetch;
  upsert = jest.fn(
    async (input: FoodProductInput): Promise<FoodProduct> => ({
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
    })
  );
  jest.doMock('../../db/database', () => ({
    ...jest.requireActual('../../db/database'),
    getFoodProductByBarcode: jest.fn().mockResolvedValue(null),
    upsertFoodProduct: upsert,
    getDatabase: () => {
      throw new Error('not initialised');
    },
    putOFFCache: jest.fn(),
  }));
  return require('../barcodeLookup') as Lookup;
}

afterEach(() => {
  global.fetch = originalFetch;
  jest.restoreAllMocks();
  jest.dontMock('../../db/database');
});

describe('parsePackSize', () => {
  it.each([
    ['500 ml', 500, 'ml'],
    ['50 cl', 500, 'ml'],
    ['0,5 l', 500, 'ml'],
    ['0.33 l', 330, 'ml'],
    ['1 l', 1000, 'ml'],
    ['250 ML', 250, 'ml'],
    ['1 kg', 1000, 'g'],
    ['500 g', 500, 'g'],
    ['500g', 500, 'g'],
    ['1,5 g', 1.5, 'g'],
    ['1.5 g', 1.5, 'g'],
    ['0,5 g', 0.5, 'g'],
    ['330 ml', 330, 'ml'],
    ['500 ml ℮', 500, 'ml'],
    ['500ml℮', 500, 'ml'],
    ['1 l PET', 1000, 'ml'],
    ['0,5 l (50 cl)', 500, 'ml'],
  ])('reads %p as %p %s', (text, amount, unit) => {
    const { parsePackSize } = load();
    expect(parsePackSize(text)).toEqual({ amount, unit });
  });

  it.each([
    ['6 x 33 cl', 'ml'],
    ['6 x 330 ml', 'ml'],
    ['20 l PET', 'ml'],
    ['5 lbs', 'g'],
    ['12 lök', 'g'],
    ['0 ml', 'ml'],
    ['20 l', 'ml'],
    ['0 g', 'g'],
    ['20000 g', 'g'],
    ['2 x 125 g', 'g'],
    ['about 500 g', 'g'],
    ['', 'g'],
    ['g', 'g'],
  ])('gives no amount for %p', (text, unit) => {
    const { parsePackSize } = load();
    expect(parsePackSize(text)).toEqual({ amount: null, unit });
  });

  it('gives no amount and grams for a missing quantity', () => {
    const { parsePackSize } = load();
    expect(parsePackSize(undefined)).toEqual({ amount: null, unit: 'g' });
  });
});

describe('lookupBarcode with a drink', () => {
  const beer = (quantity: string) => ({
    ok: true,
    status: 200,
    json: async () => ({
      status: 1,
      product: {
        product_name: 'Lager',
        quantity,
        nutriments: { 'energy-kcal_100g': 43, proteins_100g: 0.4, carbohydrates_100g: 3, fat_100g: 0 },
      },
    }),
  });

  it('saves a product in ml with its pack size', async () => {
    const { lookupBarcode } = load();
    fetchMock.mockResolvedValue(beer('500 ml'));

    const result = await lookupBarcode(BARCODE);

    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ unit: 'ml', packageG: 500, source: 'off' }));
    expect(result).toMatchObject({ kind: 'product', product: { unit: 'ml', package_g: 500 } });
  });

  it('saves a multipack in ml without a pack size', async () => {
    const { lookupBarcode } = load();
    fetchMock.mockResolvedValue(beer('6 x 33 cl'));

    await lookupBarcode(BARCODE);

    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ unit: 'ml', packageG: null }));
  });

  it('keeps a gram product in g', async () => {
    const { lookupBarcode } = load();
    fetchMock.mockResolvedValue(beer('500 g'));

    await lookupBarcode(BARCODE);

    expect(upsert.mock.calls[0][0].unit ?? 'g').toBe('g');
  });
});
