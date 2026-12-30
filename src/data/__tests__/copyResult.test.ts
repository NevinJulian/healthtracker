import { copyResultMessage } from '../copyResult';

describe('copyResultMessage', () => {
  it.each([
    [{ copied: 2, skipped: 0 }, 'Copied', 'Copied 2 meals.'],
    [{ copied: 1, skipped: 0 }, 'Copied', 'Copied 1 meal.'],
    [{ copied: 2, skipped: 1 }, 'Copied', 'Copied 2 meals. Skipped 1 already planned.'],
    [{ copied: 1, skipped: 3 }, 'Copied', 'Copied 1 meal. Skipped 3 already planned.'],
    [{ copied: 0, skipped: 1 }, 'Nothing copied', 'Nothing copied: that slot is already planned.'],
    [{ copied: 0, skipped: 3 }, 'Nothing copied', 'Nothing copied: all 3 slots are already planned.'],
    [{ copied: 0, skipped: 0 }, 'Nothing copied', 'Nothing to copy.'],
    [{ copied: 0, skipped: 0, archived: 1 }, 'Nothing copied', '1 meal skipped because its recipe is archived.'],
    [{ copied: 0, skipped: 0, archived: 2 }, 'Nothing copied', '2 meals skipped because their recipe is archived.'],
    [{ copied: 1, skipped: 0, archived: 1 }, 'Copied', 'Copied 1 meal. 1 meal skipped because its recipe is archived.'],
    [
      { copied: 0, skipped: 1, archived: 1 },
      'Nothing copied',
      'Nothing copied: that slot is already planned. 1 meal skipped because its recipe is archived.',
    ],
    [
      { copied: 0, skipped: 2, archived: 1 },
      'Nothing copied',
      'Nothing copied: 2 slots are already planned. 1 meal skipped because its recipe is archived.',
    ],
  ])('%j', (result, title, message) => {
    expect(copyResultMessage(result)).toEqual({ title, message });
  });
});
