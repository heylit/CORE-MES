import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tesisGunBasi } from '#paylasilan/tesis-zamani.ts';
import { cizelgeKur, okumaBasi, type CizelgeGirdisi } from './uretim-panosu-ayrinti-kurallar.ts';

const GUN_BASI = tesisGunBasi('2026-11-10');
const dk = (n: number): number => GUN_BASI + n * 60_000;
const a = (bas: number, bit: number) => ({ bas: dk(bas), bit: dk(bit) });
const girdi = (simdi: number, ek: Partial<CizelgeGirdisi> = {}): CizelgeGirdisi => ({
  simdi: dk(simdi), gunBasi: GUN_BASI, vardiyalar: [a(480, 960)], calisma: [], aralar: [], takvim: [], takvimBasi: GUN_BASI - 1440 * 60_000, kapali: null, plan: [], ...ek,
});
const dakika = (iso: string | null): number | null => (iso === null ? null : (Date.parse(iso) - GUN_BASI) / 60_000);
const oku = (g: CizelgeGirdisi) => {
  const c = cizelgeKur(g);
  return {
    eksen: [dakika(c.bas), dakika(c.bit)], seritler: c.seritler.map((s) => [s.hal, dakika(s.bas), dakika(s.bit)]),
    duruslar: c.duruslar.map((d) => [d.hal, dakika(d.bas), dakika(d.bit), d.neden, d.planliDk]), planlar: c.planlar.map((p) => [p.isEmriId, dakika(p.bas), dakika(p.bit)]),
  };
};

test('eksen: günün ilk vardiyası ile ilk kayıttan erken olanı; kayıt da vardiya da yoksa gün başı; tam saate açılır', () => {
  assert.deepEqual(oku(girdi(720)).eksen, [480, 960]);
  assert.deepEqual(oku(girdi(720, { calisma: [a(425, 500)] })).eksen, [420, 960], '07.05 kaydı');
  assert.deepEqual(oku(girdi(1000)).eksen, [480, 1020], 'vardiyadan sonra şimdiye uzar');
  assert.deepEqual(oku(girdi(725, { vardiyalar: [] })).eksen, [0, 780]);
  assert.deepEqual(oku(girdi(300)).eksen, [300, 960], 'vardiya başlamadan bakılınca şimdi çizginin içindedir');
  assert.deepEqual(oku(girdi(0, { vardiyalar: [] })).eksen, [0, 60], 'gün başında boş eksen olmaz');
});

test('eksen: gece yarısından önce başlamış vardiya sürerken onun başından; bitince günün kendi ekseni', () => {
  const vardiyalar = [a(-120, 360), a(1320, 1800)];
  assert.equal(okumaBasi(girdi(30, { vardiyalar })), dk(-120));
  assert.deepEqual(oku(girdi(30, { vardiyalar })).eksen, [-120, 1440]);
  assert.equal(okumaBasi(girdi(360, { vardiyalar })), dk(0), 'vardiya 06.00\'da bitti');
});

test('eksen: plan geceyi aşınca 24.00\'te kesilir; plan yalnız şimdiden sonrası çizilir', () => {
  assert.deepEqual(oku(girdi(720, { plan: [{ isEmriId: 1, ...a(600, 780) }, { isEmriId: 2, ...a(780, 3000) }, { isEmriId: 3, ...a(500, 700) }] })), {
    eksen: [480, 1440], seritler: [], duruslar: [], planlar: [[1, 720, 780], [2, 780, 1440]],
  });
});

test('üst üste binende çalışma, planlı duruş, durdu, duraklı, arıza sırası; şeritler birbirine binmez', () => {
  const r = oku(girdi(900, {
    calisma: [a(480, 600)], takvim: [{ baslik: 'ORN mola', ...a(590, 620) }], kapali: { hal: 'ariza', beri: dk(500) },
    aralar: [{ hal: 'durdu', bas: dk(600), bit: dk(700), neden: 'ORN takım' }, { hal: 'durakli', bas: dk(690), bit: dk(720), neden: null }],
  }));
  assert.deepEqual(r.seritler, [['calisti', 480, 600], ['planli-durus', 600, 620], ['durdu', 620, 700], ['durakli', 700, 720], ['ariza', 720, 900]]);
  assert.deepEqual(r.duruslar, [['ariza', 500, null, null, 30], ['durdu', 600, 700, 'ORN takım', 20], ['durakli', 690, 720, null, 0]]);
});

test('mola: çalışılan ve duruşun içindeki satır olmaz; boşta geçen satırdır; bittiği anda bitmiştir', () => {
  const takvim = [{ baslik: 'ORN mola', ...a(720, 750) }];
  assert.deepEqual(oku(girdi(800, { takvim, calisma: [a(480, 800)] })).duruslar, []);
  assert.deepEqual(oku(girdi(800, { takvim, aralar: [{ hal: 'durdu', bas: dk(700), bit: null, neden: null }] })).duruslar, [['durdu', 700, null, null, 30]]);
  assert.deepEqual(oku(girdi(740, { takvim })).duruslar, [['planli-durus', 720, null, 'ORN mola', null]]);
  assert.deepEqual(oku(girdi(750, { takvim })).duruslar, [['planli-durus', 720, 750, 'ORN mola', null]]);
  assert.deepEqual(oku(girdi(700, { takvim })).duruslar, [], 'başlamamış mola yazılmaz');
});

test('dünden süren duruş: şerit eksenin başından, satır gerçek saatinden; başı bilinmeyen arıza çizilmez', () => {
  const r = oku(girdi(30, { vardiyalar: [], aralar: [{ hal: 'durdu', bas: dk(-20), bit: null, neden: 'ORN' }] }));
  assert.deepEqual([r.eksen, r.seritler, r.duruslar], [[0, 60], [['durdu', 0, 30]], [['durdu', -20, null, 'ORN', 0]]]);
  assert.deepEqual(oku(girdi(720, { aralar: [{ hal: 'durdu', bas: dk(-3000), bit: null, neden: null }] })).duruslar, [['durdu', -3000, null, null, null]], 'takvimi okunmayan günün molası uydurulmaz');
  const arizali = oku(girdi(720, { kapali: { hal: 'ariza', beri: null } }));
  assert.deepEqual([arizali.seritler, arizali.duruslar], [[], []]);
});

test('duran makinenin eski arızası ekseni geriye açmaz', () => {
  const r = oku(girdi(720, { kapali: { hal: 'bakim', beri: dk(-5000) } }));
  assert.deepEqual([r.eksen, r.seritler], [[480, 960], [['bakim', 480, 720]]]);
});
