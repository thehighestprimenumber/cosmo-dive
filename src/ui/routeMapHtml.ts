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
<style>html,body,#map{height:100%;margin:0;background:#1a1614}
.gmaps{display:inline-block;margin-top:6px;font-weight:600;color:#1a73e8}
.poi{font-size:20px;line-height:20px;text-shadow:0 0 3px #fff}
#cafes{position:absolute;z-index:1000;top:10px;right:10px;padding:8px 12px;border-radius:16px;border:0;
  font:600 14px sans-serif;background:#fff;color:#222;box-shadow:0 1px 4px rgba(0,0,0,.4)}
#cafes.on{background:#ff7a1a;color:#fff}</style>
</head><body><div id="map"></div><button id="cafes">☕ Cafés</button><script>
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
// Cafés and restaurants near the blue circle (one way: the café at the end), from OpenStreetMap.
const pois = L.layerGroup().addTo(map);
const btn = document.getElementById('cafes');
let showCafes = false;
let asked = 0;
// Public Overpass servers, tried in turn (the main one is often busy).
const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
function ring(r) {
  const pts = [];
  for (let i = 0; i <= 32; i++) {
    const t = (i / 32) * 2 * Math.PI;
    pts.push((at[0] + (r * Math.cos(t)) / 111320).toFixed(5), (at[1] + (r * Math.sin(t)) / (111320 * Math.cos((at[0] * Math.PI) / 180))).toFixed(5));
  }
  return pts.join(',');
}
async function loadCafes() {
  const me = ++asked;
  pois.clearLayers();
  btn.textContent = '☕ Loading…';
  const near = (r) => 'nwr(around:' + Math.max(300, Math.min(800, r * 0.06)) + ',' + ring(r) + ')[amenity~"^(cafe|restaurant)$"];';
  const q = '[out:json][timeout:40];(' + near(d.oneWayM) + ');out center 300;';
  let json = null, why = '';
  for (const server of SERVERS) {
    try {
      const res = await fetch(server, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(q),
      });
      if (!res.ok) { why = String(res.status); continue; }
      json = await res.json();
      break;
    } catch (err) {
      why = 'offline?';
    }
    if (me !== asked) return;
  }
  try {
    if (!json) throw new Error(why);
    if (me !== asked) return;
    const from = L.latLng(at);
    for (const e of json.elements) {
      const lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
      if (lat == null) continue;
      const cafe = e.tags.amenity === 'cafe';
      const km = (from.distanceTo([lat, lon]) / 1000).toFixed(1);
      const name = (e.tags.name || (cafe ? 'Café' : 'Restaurant')).replace(/[<>&]/g, '');
      L.marker([lat, lon], { icon: L.divIcon({ className: 'poi', html: cafe ? '☕' : '🍽️', iconSize: [20, 20] }) })
        .bindPopup('<b>' + name + '</b><br>' + km + ' km from the start (straight line)' +
          (e.tags.name ? '<br><a href="#" class="gmaps" data-q="' + encodeURIComponent(e.tags.name) + '" data-at="' + lat + ',' + lon + '">⭐ Ratings, photos, menu: Google Maps</a>' : ''))
        .addTo(pois);
    }
    btn.textContent = '☕ ' + json.elements.length + ' places';
  } catch (err) {
    if (me === asked) btn.textContent = '☕ Couldn’t load (' + err.message + '): tap to retry';
  }
}
// "Google Maps" in a place's popup: search its name right there (opens the Maps app).
document.addEventListener('click', (ev) => {
  const a = ev.target.closest && ev.target.closest('a.gmaps');
  if (!a) return;
  ev.preventDefault();
  const url = 'https://www.google.com/maps/search/' + a.dataset.q + '/@' + a.dataset.at + ',18z';
  window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({ open: url }));
});
btn.onclick = (ev) => {
  ev.stopPropagation();
  showCafes = !showCafes || btn.textContent.includes('retry');
  btn.classList.toggle('on', showCafes);
  if (showCafes) loadCafes(); else { asked++; pois.clearLayers(); btn.textContent = '☕ Cafés'; }
};
L.DomEvent.disableClickPropagation(btn);

function setStart(lat, lon, fit) {
  at = [lat, lon];
  far.setLatLng(at); outer.setLatLng(at); inner.setLatLng(at); pin.setLatLng(at);
  if (fit) map.fitBounds(far.getBounds(), { padding: [12, 12] });
  if (showCafes) loadCafes();
  window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({ lat, lon }));
}
window.setStart = setStart; // from the app: "My location"
map.on('click', (e) => setStart(e.latlng.lat, e.latlng.lng, false));
</script></body></html>`;
}
