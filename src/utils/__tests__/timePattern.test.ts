import { TIME_PATTERN } from '../dates';

describe('TIME_PATTERN', () => {
  it.each(['00:00', '09:05', '19:59', '23:59'])('accepts %s', (time) => {
    expect(TIME_PATTERN.test(time)).toBe(true);
  });

  it.each(['', '9:05', '24:00', '12:60', '12:5', ' 12:00', '12:00 ', '12:00:00'])('rejects %j', (time) => {
    expect(TIME_PATTERN.test(time)).toBe(false);
  });

  it('captures the hour and the minute', () => {
    expect(TIME_PATTERN.exec('07:45')?.slice(1)).toEqual(['07', '45']);
  });
});
