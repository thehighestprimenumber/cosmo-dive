import type { GoalSpec, Progress, Settings } from './types';

/**
 * Today's goal as a Spanish sentence for the watch's voice ("Hoy te toca…"),
 * said when a guide starts. Numbers are written so the voice reads them well.
 */
export function kmEs(meters: number): string {
  const tenths = Math.round(meters / 100);
  const whole = Math.floor(tenths / 10);
  const dec = tenths % 10;
  const n = dec ? `${whole} coma ${dec}` : `${whole}`;
  return `${n} ${tenths === 10 ? 'kilómetro' : 'kilómetros'}`;
}

export function minutesEs(seconds: number): string {
  const m = Math.max(1, Math.round(seconds / 60));
  return m === 1 ? '1 minuto' : `${m} minutos`;
}

export function paceEs(sPerKm: number): string {
  const t = Math.round(sPerKm);
  const m = Math.floor(t / 60);
  const s = t % 60;
  return s ? `${m} minutos ${s} por kilómetro` : `${m} minutos por kilómetro`;
}

function goalEs(goal: GoalSpec, settings: Pick<Settings, 'rideFactor'>): string {
  switch (goal.kind) {
    case 'distance':
      return goal.suggestedSport === 'ride'
        ? `pedalear ${kmEs(goal.meters * settings.rideFactor)}, o caminar ${kmEs(goal.meters)}`
        : `caminar ${kmEs(goal.meters)}, o pedalear ${kmEs(goal.meters * settings.rideFactor)}`;
    case 'duration':
      return `${minutesEs(goal.seconds)} de movimiento, cualquier deporte`;
    case 'hr_zone':
      return `${minutesEs(goal.seconds)} en zona ${goal.zone} o más`;
    case 'heart_minutes':
      return `${goal.minutes} minutos de corazón`;
    case 'long_walk':
      return `la caminata larga: ${kmEs(goal.meters)} de una vez${goal.ascentM ? `, con ${goal.ascentM} metros de subida` : ''}`;
    case 'brisk_walk':
      return `la caminata rápida: ${kmEs(goal.meters)} a ${paceEs(goal.paceSPerKm)} o más rápido`;
    case 'strength':
      return `fuerza: ${minutesEs(goal.minutes * 60)} de ${{ lower: 'piernas', upper: 'tren superior', full: 'cuerpo completo' }[goal.focus]}`;
    case 'intervals':
      return `intervalos: ${goal.reps} de ${minutesEs(goal.workS)} en zona ${goal.zone}`;
  }
}

/** "Hoy te toca la caminata rápida: 3 kilómetros a 9 minutos 30 por kilómetro. Llevás 0 coma 5." */
export function spokenGoal(goal: GoalSpec | null | undefined, settings: Pick<Settings, 'rideFactor'>, p?: Progress | null): string {
  if (goal === undefined) return 'Hoy no hay objetivo todavía: abrí la app en el teléfono.';
  if (goal === null) return 'Hoy es día de descanso.';
  if (p?.done) return `Hoy te tocaba ${goalEs(goal, settings)}, y ya lo cumpliste.`;
  return `Hoy te toca ${goalEs(goal, settings)}.`;
}
