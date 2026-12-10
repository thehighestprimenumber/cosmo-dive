import { describe, expect, it } from 'vitest';
import { briskSeconds, goalTitle, walkMeters } from './format';
import { DEFAULT_SETTINGS } from './types';

describe('brisk walk time and the route map', () => {
  it('the time at the target speed, rounded up to 5 minutes, in the title', () => {
    const g = { kind: 'brisk_walk' as const, meters: 3000, paceSPerKm: 650 }; // 32.5 min
    expect(briskSeconds(g)).toBe(35 * 60);
    expect(goalTitle(g, DEFAULT_SETTINGS)).toContain('(~35 min)');
  });
  it('any walking distance gets a map; time and heart-rate goals don’t', () => {
    expect(walkMeters({ kind: 'distance', meters: 5000, suggestedSport: 'walk' })).toBe(5000);
    expect(walkMeters({ kind: 'brisk_walk', meters: 3000, paceSPerKm: 650 })).toBe(3000);
    expect(walkMeters({ kind: 'duration', seconds: 1800 })).toBeNull();
  });
});
