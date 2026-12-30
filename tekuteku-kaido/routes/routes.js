'use strict';

const SHU = '#c03a1e';
const LABEL_ZOOM = 11; // これより縮小すると宿場名が重なるため、名前を隠す
const GSI = '<a href="https://maps.gsi.go.jp/development/ichiran.html">地理院タイル</a>';
const OSM = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const map = L.map('map', { zoomControl: false, zoomAnimation: !reduceMotion, fadeAnimation: !reduceMotion });
map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>').addAttribution(OSM);
L.control.zoom({ position: 'bottomright', zoomInTitle: '拡大', zoomOutTitle: '縮小' }).addTo(map);
L.control.scale({ imperial: false }).addTo(map);

const tile = (id, ext) => L.tileLayer(`https://cyberjapandata.gsi.go.jp/xyz/${id}/{z}/{x}/{y}.${ext}`, { attribution: GSI, minZoom: 5, maxZoom: 18 });
const pale = tile('pale', 'png').addTo(map);
L.control.layers({ '淡色地図': pale, '標準地図': tile('std', 'png'), '航空写真': tile('seamlessphoto', 'jpg') }).addTo(map);

const summary = document.getElementById('summary');
const list = document.getElementById('sections');
const tabs = [...document.querySelectorAll('[data-kaido]')];
const cache = {};
let layers = null; // 表示中の街道の線と印
let requested = null;

const km = (meters) => `${(meters / 1000).toFixed(1)} km`;

function load(id) {
  cache[id] ??= fetch(`data/${id}.json`).then((response) => {
    if (!response.ok) throw new Error(`${id}: HTTP ${response.status}`);
    return response.json();
  });
  return cache[id];
}

function updateLabels() {
  document.getElementById('map').querySelector('.leaflet-tooltip-pane').style.display = map.getZoom() >= LABEL_ZOOM ? '' : 'none';
}
map.on('zoomend', updateLabels);

function select(index, animate = !reduceMotion) {
  layers.lines.forEach((line, i) => line.setStyle({ weight: i === index ? 7 : 4, opacity: index === null || i === index ? 0.95 : 0.5 }));
  [...list.querySelectorAll('button')].forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
  const target = index === null ? layers.group.getBounds() : layers.lines[index].getBounds();
  map.fitBounds(target, { padding: [28, 28], animate });
}

async function show(id) {
  requested = id;
  tabs.forEach((tab) => tab.setAttribute('aria-pressed', String(tab.dataset.kaido === id)));
  let data;
  try {
    data = await load(id);
  } catch (error) {
    console.error(error);
    delete cache[id];
    if (requested === id) summary.textContent = '街道のデータを読み込めませんでした。通信を確かめて、もう一度街道を選んでください。';
    return;
  }
  if (requested !== id) return; // 読み込み中に別の街道が選ばれた

  layers?.group.remove();
  const lines = data.sections.map((section) => L.polyline(section.path, { color: SHU, weight: 4 }));
  const marks = data.shukuba.map((s) => L.circleMarker(s.at, { radius: 6, color: SHU, weight: 3, fillColor: '#fffdf8', fillOpacity: 1 })
    .bindTooltip(s.name, { permanent: true, direction: 'right', offset: [8, 0], className: 'shukuba-label' }));
  layers = { lines, group: L.featureGroup([...lines, ...marks]).addTo(map) };
  lines.forEach((line, i) => line.on('click', () => {
    select(i);
    list.children[i].scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
  }));

  let walked = 0;
  list.replaceChildren(...data.sections.map((section, i) => {
    const [from, to] = [data.shukuba[i], data.shukuba[i + 1]];
    const button = document.createElement('button');
    button.type = 'button';
    for (const [className, text] of [
      ['name', `${from.name} → ${to.name}`],
      ['km', km(section.m)],
      ['sub', `${from.reading} → ${to.reading}・起点から ${km(walked)}`],
    ]) {
      const span = document.createElement('span');
      span.className = className;
      span.textContent = text;
      button.append(span);
    }
    button.addEventListener('click', () => select(i));
    walked += section.m;
    const item = document.createElement('li');
    item.append(button);
    return item;
  }));
  const first = data.shukuba[0], last = data.shukuba.at(-1);
  summary.textContent = `${data.name}　${first.name}〜${last.name}　${data.sections.length} 区間・${km(walked)}`;
  select(null, false); // 街道の切り替えは離れた場所へ移るため、動きを付けない
  updateLabels();
}

tabs.forEach((tab) => tab.addEventListener('click', () => {
  history.replaceState(null, '', `#${tab.dataset.kaido}`);
  show(tab.dataset.kaido);
}));
document.getElementById('whole').addEventListener('click', () => layers && select(null));

const fromHash = location.hash.slice(1);
show(tabs.some((tab) => tab.dataset.kaido === fromHash) ? fromHash : 'tokaido');
