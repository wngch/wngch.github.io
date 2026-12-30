'use strict';

const SHU = '#c03a1e';
const DETAIL_ZOOM = 10; // これより縮小すると宿場の丸がつながって線を隠すため、小さい点にする
const GSI = '<a href="https://maps.gsi.go.jp/development/ichiran.html">地理院タイル</a>';
const OSM = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const map = L.map('map', { zoomControl: false, zoomAnimation: !reduceMotion, fadeAnimation: !reduceMotion })
  .setView([35.3, 137.8], 7); // 位置が決まるまで宿場名の要素は作られないため、先に決める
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

const km = (meters) => `${(meters / 1000).toFixed(1)}\u00a0km`; // 数値と単位の間で改行しない

function load(id) {
  cache[id] ??= fetch(`data/${id}.json`).then((response) => {
    if (!response.ok) throw new Error(`${id}: HTTP ${response.status}`);
    return response.json();
  });
  return cache[id];
}

/** 縮尺に合わせて印の大きさを変え、重なる宿場名を隠す。選んだ区間の両端を優先する */
function updateMarks() {
  if (!layers) return;
  const detailed = map.getZoom() >= DETAIL_ZOOM;
  layers.marks.forEach((mark) => mark.setStyle({ weight: detailed ? 3 : 1 }).setRadius(detailed ? 6 : 2.5));
  const ends = layers.selected === null ? [] : [layers.selected, layers.selected + 1];
  const order = [...new Set([...ends, ...layers.marks.keys()])];
  const shown = [];
  for (const i of order) {
    const label = layers.marks[i].getTooltip().getElement();
    const box = label.getBoundingClientRect();
    const free = detailed && shown.every((b) => box.right < b.left || b.right < box.left || box.bottom < b.top || b.bottom < box.top);
    label.style.visibility = free ? '' : 'hidden';
    if (free) shown.push(box);
  }
}
map.on('zoomend', updateMarks);

function select(index, animate = !reduceMotion) {
  layers.selected = index;
  layers.lines.forEach((line, i) => line.setStyle({ weight: i === index ? 7 : 4, opacity: index === null || i === index ? 0.95 : 0.75 }));
  [...list.querySelectorAll('button')].forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
  const target = index === null ? layers.group.getBounds() : layers.lines[index].getBounds();
  map.fitBounds(target, { paddingTopLeft: [28, 28], paddingBottomRight: [index === null ? 28 : 100, 28], animate }); // 右は宿場名の分
  updateMarks();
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
    if (requested !== id) return;
    layers?.group.remove();
    layers = null;
    list.replaceChildren();
    summary.textContent = '街道のデータを読み込めませんでした。通信を確かめて、もう一度街道を選んでください。';
    return;
  }
  if (requested !== id) return; // 読み込み中に別の街道が選ばれた

  layers?.group.remove();
  const lines = data.sections.map((section) => L.polyline(section.path, { color: SHU, weight: 4 }));
  const marks = data.shukuba.map((s) => L.circleMarker(s.at, { radius: 6, color: SHU, weight: 3, fillColor: '#fffdf8', fillOpacity: 1 })
    .bindTooltip(s.name, { permanent: true, direction: 'right', offset: [8, 0], className: 'shukuba-label' }));
  layers = { lines, marks, selected: null, group: L.featureGroup([...lines, ...marks]).addTo(map) };
  lines.forEach((line, i) => line.on('click', () => {
    select(i);
    list.children[i].scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
  }));

  let walked = 0;
  list.replaceChildren(...data.sections.map((section, i) => {
    const [from, to] = [data.shukuba[i], data.shukuba[i + 1]];
    walked += section.m; // アプリの一覧と同じく、区間の終わりまでの距離
    const button = document.createElement('button');
    button.type = 'button';
    for (const [className, text] of [
      ['name', `${from.name} → ${to.name}`],
      ['km', km(section.m)],
      ['sub', `${from.reading} → ${to.reading}　`],
    ]) {
      const span = document.createElement('span');
      span.className = className;
      span.textContent = text;
      button.append(span);
    }
    const total = document.createElement('span');
    total.className = 'total';
    total.textContent = `起点から ${km(walked)}`;
    button.lastChild.append(total);
    button.addEventListener('click', () => select(i));
    const item = document.createElement('li');
    item.append(button);
    return item;
  }));
  const first = data.shukuba[0], last = data.shukuba.at(-1);
  summary.textContent = `${data.name}　${first.name}〜${last.name}　${data.sections.length} 区間・${km(walked)}`;
  select(null, false); // 街道の切り替えは離れた場所へ移るため、動きを付けない
}

tabs.forEach((tab) => tab.addEventListener('click', () => {
  history.replaceState(null, '', `#${tab.dataset.kaido}`);
  show(tab.dataset.kaido);
}));
document.getElementById('whole').addEventListener('click', () => layers && select(null));

const fromHash = location.hash.slice(1);
show(tabs.some((tab) => tab.dataset.kaido === fromHash) ? fromHash : 'tokaido');
