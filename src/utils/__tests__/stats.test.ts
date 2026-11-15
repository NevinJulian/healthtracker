import { leastSquaresSlope } from '../stats';

describe('leastSquaresSlope', () => {
  it('returns the slope of points on a line', () => {
    expect(leastSquaresSlope([{ x: 0, y: 80 }, { x: 7, y: 79.3 }, { x: 14, y: 78.6 }])).toBeCloseTo(-0.1, 10);
  });

  it('fits the least-squares line through scattered points', () => {
    expect(leastSquaresSlope([{ x: 0, y: 1 }, { x: 1, y: 3 }, { x: 2, y: 2 }, { x: 3, y: 4 }])).toBeCloseTo(0.8, 10);
  });

  it('returns null for fewer than two points', () => {
    expect(leastSquaresSlope([])).toBeNull();
    expect(leastSquaresSlope([{ x: 3, y: 80 }])).toBeNull();
  });

  it('returns null when every point has the same x', () => {
    expect(leastSquaresSlope([{ x: 2, y: 80 }, { x: 2, y: 81 }])).toBeNull();
  });
});
