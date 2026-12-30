import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALSO, free, PLACES, outside } from '../checks/places.ts';
import { SIZE } from '../engine/types.ts';

const brand = { x: 120, y: 100 };
const text = (x: number, y: number, w: number, h: number): [number, number, number, number] => [x - w / 2, y - h / 2, x + w / 2, y + h / 2];

test('places: every entry is complete and leaves room', () => {
  for (const [id, p] of Object.entries(PLACES)) {
    assert.deepEqual(Object.keys(p), ['format', 'safe', 'feed', 'maxSeconds', 'source', 'sourceType'], id);
    assert.match(p.source, /^https:\/\//, id);
    assert.ok(['official', 'secondary', 'own'].includes(p.sourceType), id);
    const { w, h } = SIZE[p.format];
    for (const s of [p.safe, ...(ALSO[id] ?? [])]) assert.ok(w - s.left - s.right >= 600 && h - s.top - s.bottom >= 500, id);
  }
  for (const id of Object.keys(ALSO)) assert.ok(PLACES[id], id);
});
test('places: the ids of the test film exist and match their format', () => {
  assert.equal(PLACES['instagram-reel']!.format, 'tall'); assert.equal(PLACES.website!.format, 'wide');
});
test('places: the free part of the picture in pixels, so that nobody has to work it out', () => {
  assert.deepEqual(free('instagram-reel', brand), [[65, 269, 853, 1248], [65, 269, 1015, 1152]]);
  assert.deepEqual(free('website', brand), [[120, 100, 1800, 980]], 'a wide film also keeps the rule of the brand kit');
  assert.deepEqual(free('website', { x: 0, y: 0 }), [[96, 100, 1824, 980]]);
  assert.throws(() => free('instagramm', brand), /instagram-reel/);
});
test('places: the headlines of the test film fit (widths measured with Space Grotesk 700)', () => {
  assert.deepEqual(outside('instagram-reel', text(540, 400, 775.6, 92), brand), []);      // needs ALSO: it ends at x 928
  assert.deepEqual(outside('instagram-reel', text(540, 470, 688.4, 230), brand), []);
  assert.deepEqual(outside('instagram-reel', text(540, 1130, 237.9, 60), brand), []);
  assert.deepEqual(outside('website', [140, 440, 140 + 657.9, 520], brand), []);
  assert.deepEqual(outside('website', text(1300, 890, 237.9, 60), brand), []);
});
test('places: a headline at y 120 in a reel is found, with the distance', () => {
  assert.deepEqual(outside('instagram-reel', text(540, 120, 700, 92), brand), [{ side: 'top', px: 195 }]);
});
test('places: text beside the buttons is found, the same text higher up is fine', () => {
  assert.deepEqual(outside('instagram-reel', [600, 1170, 1000, 1230], brand), [{ side: 'bottom', px: 78 }]);  // smallest change: 78 px up
  assert.deepEqual(outside('instagram-reel', [600, 1080, 1000, 1140], brand), []);
  assert.deepEqual(outside('tiktok', [600, 900, 900, 960], brand), [{ side: 'right', px: 120 }]);
  assert.deepEqual(outside('tiktok', [600, 700, 900, 760], brand), []);
});
test('places: a wide film also keeps the rule of the brand kit', () => {
  assert.deepEqual(outside('presentation', [100, 300, 500, 380], brand), [{ side: 'left', px: 20 }]);
  assert.deepEqual(outside('presentation', [100, 300, 500, 380], { x: 0, y: 0 }), []);
  assert.deepEqual(outside('youtube', [200, 900, 700, 960], brand), [{ side: 'bottom', px: 10 }]);
});
test('places: the stepped top edge of YouTube ads', () => {
  assert.deepEqual(outside('youtube-ad', [600, 110, 1300, 170], brand), []);
  assert.deepEqual(outside('youtube-ad', [200, 110, 700, 170], brand), [{ side: 'top', px: 73 }]);
});
test('places: a film made for "phone-feeds" fits every phone place', () => {
  let seed = 1; const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const feeds = Object.keys(PLACES).filter(id => PLACES[id]!.format === 'tall' && id !== 'phone-feeds');
  assert.equal(feeds.length, 8);
  let inside = 0;
  for (let i = 0; i < 20000; i++) {
    const l = rnd() * 1000, t = rnd() * 1800, box: [number, number, number, number] = [l, t, l + 40 + rnd() * 900, t + 40 + rnd() * 500];
    if (outside('phone-feeds', box, brand).length) continue;
    inside++;
    for (const id of feeds) assert.deepEqual(outside(id, box, brand), [], `${id} ${box.map(Math.round)}`);
  }
  assert.ok(inside > 300, `only ${inside} boxes were inside`);
});
test('places: an unknown place names the known ones', () => {
  assert.throws(() => outside('instagramm', [0, 0, 1, 1], brand), /instagram-reel/);
});
