import { describe, expect, it } from 'vitest';
import { routeCircles } from './routeMap';

describe('route circles', () => {
  it('one way reaches the whole distance; out-and-back turns around at half; a loop reaches about a quarter', () => {
    expect(routeCircles(14)).toEqual({ oneWayM: 14000, turnaroundM: 7000, loopM: 3500 });
    expect(routeCircles(-1)).toEqual({ oneWayM: 0, turnaroundM: 0, loopM: 0 });
  });
});
