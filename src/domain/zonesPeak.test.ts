import { describe, expect, it } from 'vitest';
import { sustainedPeak } from './zones';

const series = (bpms: number[], stepS = 10) => bpms.map((bpm, i) => ({ t: 1_000_000 + i * stepS * 1000, bpm }));

describe('sustainedPeak', () => {
  it('ignores a one-off spike and returns the best 2-minute floor', () => {
    const hr = series([...Array(12).fill(150), 206, ...Array(12).fill(170), ...Array(6).fill(120)]);
    expect(sustainedPeak([{ start: 0, hr }])?.bpm).toBe(170);
  });
  it('needs a stretch of about 2 minutes without gaps', () => {
    expect(sustainedPeak([{ start: 0, hr: series([180, 180, 180]) }])).toBeNull();
    expect(sustainedPeak([{ start: 0, hr: series([180, 180, 180, 180, 180], 70) }])).toBeNull();
  });
});

describe('suggestedMaxHr', async () => {
  const { suggestedMaxHr } = await import('./zones');
  it('is what you held for 2 min plus 5, not the spike', () => {
    expect(suggestedMaxHr(178, 206)).toBe(183);
    expect(suggestedMaxHr(178, 180)).toBe(180);
  });
});
