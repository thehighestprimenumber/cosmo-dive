import { describe, expect, it } from 'vitest';
import { spokenGoal } from './spoken';

const s = { rideFactor: 3 };
describe('spoken goal (watch voice, Spanish)', () => {
  it('brisk walk: distance and pace', () => {
    expect(spokenGoal({ kind: 'brisk_walk', meters: 3000, paceSPerKm: 570 }, s)).toBe(
      'Hoy te toca la caminata rápida: 3 kilómetros a 9 minutos 30 por kilómetro o más rápido.',
    );
  });
  it('other goals', () => {
    expect(spokenGoal({ kind: 'heart_minutes', minutes: 25 }, s)).toBe('Hoy te toca 25 minutos de corazón.');
    expect(spokenGoal({ kind: 'distance', meters: 2500, suggestedSport: 'walk' }, s)).toBe(
      'Hoy te toca caminar 2 coma 5 kilómetros, o pedalear 7 coma 5 kilómetros.',
    );
    expect(spokenGoal(null, s)).toBe('Hoy es día de descanso.');
  });
});
