/**
 * Long-walk route planning on a map: how far from your start you can get.
 * Straight-line distances, so streets and paths make the real route longer:
 * the circles are an upper bound to plan inside.
 */
export type RouteCircles = {
  /** One way (walk there, come back by bus or train): the whole distance. */
  oneWayM: number;
  /** Out and back: turn around at this distance (half the walk). */
  turnaroundM: number;
  /** A loop of this length usually reaches about this far (a quarter of it). */
  loopM: number;
};

export function routeCircles(km: number): RouteCircles {
  const m = Math.max(0, km) * 1000;
  return { oneWayM: Math.round(m), turnaroundM: Math.round(m / 2), loopM: Math.round(m / 4) };
}

/** Where the map starts: the last centre you picked, your weather place, or Buenos Aires. */
export const DEFAULT_CENTER = { lat: -34.6037, lon: -58.3816 };
