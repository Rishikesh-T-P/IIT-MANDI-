/**
 * bus-route-geometry.js — COMPAT SHIM.
 *
 * The real geometry now lives in bus-geometry-2.js (renamed to escape the year-immutable
 * cache after its exports changed for the old/new multi-route rebuild). This file stays so
 * that any browser still running a stale-cached bus.js — which imports this path — resolves
 * to working code instead of a 404 or missing exports. It re-exports the current API plus the
 * legacy single-route constants the oldest bus.js expected. Safe to delete once caches age out.
 */
export {
  routePath, routeStops, routeTotalLen, snapToRoute, pointAtDistance, etaToStop,
  setActiveRoute, activeRouteId, ROUTE_IDS
} from "./bus-geometry-2.js";

import { routePath, routeStops, routeTotalLen } from "./bus-geometry-2.js";

// Legacy constants (used by the pre-rebuild Leaflet bus.js).
export const ROUTE_PATH = routePath();
export const STOPS = routeStops();
export const TOTAL_LEN = routeTotalLen();
export const CUM_DIST = (() => {
  const R = 6371000, toRad = d => d * Math.PI / 180, p = ROUTE_PATH, c = [0];
  const hav = (a, b, cc, d) => { const dLat = toRad(cc - a), dLng = toRad(d - b); const s = Math.sin(dLat/2)**2 + Math.cos(toRad(a))*Math.cos(toRad(cc))*Math.sin(dLng/2)**2; return 2*R*Math.asin(Math.sqrt(s)); };
  for (let i = 1; i < p.length; i++) c.push(c[i-1] + hav(p[i-1][0], p[i-1][1], p[i][0], p[i][1]));
  return c;
})();
