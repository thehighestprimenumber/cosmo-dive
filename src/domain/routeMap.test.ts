import { describe, expect, it } from 'vitest';
import { routeCircles } from './routeMap';

describe('route circles', () => {
  it('out-and-back turns around at half; a loop reaches about a quarter', () => {
    expect(routeCircles(14)).toEqual({ turnaroundM: 7000, loopM: 3500 });
    expect(routeCircles(-1)).toEqual({ turnaroundM: 0, loopM: 0 });
  });
});
