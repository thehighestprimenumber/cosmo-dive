import type { RouteCircles } from '../domain/routeMap';

/**
 * A Leaflet page for the WebView: three circles around a centre you move by
 * tapping the map (each move is posted back so the app remembers it).
 * Map tiles: OpenStreetMap, falling back to OpenTopoMap; no API key.
 */
export function routeMapHtml(center: { lat: number; lon: number }, c: RouteCircles): string {
  const data = JSON.stringify({ ...center, ...c });
  return `<!doctype html>
<html><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>html,body,#map{height:100%;margin:0;background:#1a1614}</style>
</head><body><div id="map"></div><script>
const d = ${data};
const map = L.map('map', { zoomControl: true }).setView([d.lat, d.lon], 12);
// OpenStreetMap; if its tiles fail, OpenTopoMap (trails and contour lines). Neither needs a key.
const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19, attribution: '&copy; OpenStreetMap contributors'
});
const topo = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
  maxZoom: 17, subdomains: 'abc',
  attribution: '&copy; OpenStreetMap contributors, SRTM | &copy; OpenTopoMap (CC-BY-SA)'
});
let failed = 0;
osm.on('tileerror', () => {
  if (++failed === 3) { map.removeLayer(osm); topo.addTo(map); }
});
osm.addTo(map);
let at = [d.lat, d.lon];
const far = L.circle(at, { radius: d.oneWayM, color: '#4aa3ff', weight: 2, dashArray: '2 8', fillOpacity: 0, interactive: false }).addTo(map);
const outer = L.circle(at, { radius: d.turnaroundM, color: '#ff7a1a', weight: 3, fillOpacity: 0.06, interactive: false }).addTo(map);
const inner = L.circle(at, { radius: d.loopM, color: '#2fbf71', weight: 2, dashArray: '6 6', fillOpacity: 0.05, interactive: false }).addTo(map);
const pin = L.circleMarker(at, { radius: 7, color: '#fff', weight: 2, fillColor: '#ff7a1a', fillOpacity: 1, interactive: false }).addTo(map);
map.fitBounds(far.getBounds(), { padding: [12, 12] });
function setStart(lat, lon, fit) {
  at = [lat, lon];
  far.setLatLng(at); outer.setLatLng(at); inner.setLatLng(at); pin.setLatLng(at);
  if (fit) map.fitBounds(far.getBounds(), { padding: [12, 12] });
  window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({ lat, lon }));
}
window.setStart = setStart; // from the app: "My location"
map.on('click', (e) => setStart(e.latlng.lat, e.latlng.lng, false));
</script></body></html>`;
}
