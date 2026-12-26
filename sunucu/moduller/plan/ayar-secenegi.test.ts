import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import vm from 'node:vm';
import { TESIS_SAAT_DILIMI } from '#paylasilan/zaman.ts';
import type { PlanMotoruIstegi } from './disari.ts';
import { coz } from './plan-cozucusu.ts';
import { cozumKodu } from './plan-girdisi.ts';

// 1310 a: rotada ayarı işaretsiz adımın hazırlık süresi sayılır ama ayarcı aranmaz; işaretli (ve alanı olmayan eski) adım ayarcı bekler.
// Tek ayarcı, iki tezgâh, aynı anda başlamak isteyen iki hazırlıklı iş. Veriler uydurmadır. Tesis Europe/Istanbul: 05:00Z tesiste 08:00.
const V = '3';
const adim = (ek: Record<string, unknown>) => ({
  id: '50-o10', opNo: 10, seq: 10, opId: '13', name: 'Tornalama', stationId: '10', machineId: null, kisiId: null, fasonId: null, terminGun: null,
  setup: 30, proc: 10, chg: null, cycle: 10, dep: 'bagimli', depQty: 1, rejectPct: 0, split: 'tek', minLot: 0, resetup: false, alts: [], altTimes: {}, digerAdaylar: [], ins: [], outs: [],
  ...ek,
});
const emir = (id: string, no: string) => ({ id, no, itemId: '50', qty: 1, start: '2026-10-19', due: '2026-10-30', priority: 2, status: 'serbest' });
const kaynak = (ek: Record<string, unknown>, ikincil: unknown = null) => ({
  calisma: {
    surum: 2, rrSavedAt: 5, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, kapali: [], olaylar: [], plan: null,
    w: { famK: 0.3, mat: 'uyari', dondurma: 4 }, param: { tampon: false, tamponZ: 0, acilPay: 0 },
    D: { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [{ id: V, bas: '08:00', bit: '16:00' }], calismaGunleri: { pzt: [V], sal: [V], car: [V], per: [V], cum: [V] },
      tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
  },
  kayit: { version: 7, savedAt: 9, items: [], opdefs: [], machines: [], routes: {}, orders: [] },
  kaynak: {
    durum: {
      items: [{ id: '50', code: 'MM-1', name: 'Ornek mil', type: 'mamul', unit: 'ad', stock: 0 }],
      opdefs: [{ id: '13', code: 'TOR', name: 'Tornalama' }],
      routes: { 50: { base: null, steps: [adim(ek)] } },
      routeRevs: [{ id: '7', itemId: '50', no: 'A', status: 'yururlukte', surum: 1, note: '', created: 0, approvedAt: null, data: { base: null, steps: [] } }],
      wcs: [{ id: '1', code: 'IM', name: 'Merkez', aktif: true }],
      stations: [{ id: '10', code: 'TOR', name: 'Torna', wcId: '1', eff: 100, opPer: 1, count: 2, aktif: true }],
      machines: [{ id: '100', code: 'T1', name: 'Torna 1', stationId: '10', status: 'aktif', aktif: true }, { id: '101', code: 'T2', name: 'Torna 2', stationId: '10', status: 'aktif', aktif: true }],
      cal: { shifts: [{ id: V, name: 'Gunduz', start: '08:00', end: '16:00', breaks: [] }], holidays: [] },
      people: [{ id: '7', name: 'Deneme ayarci', code: 'A7', wcId: '1', stationId: '10', skills: ['10'], active: true }],
      emirler: { orders: [emir('1', 'E-1'), emir('2', 'E-2')], opStatus: {}, opProg: {} },
      calisanAdimlar: [],
    },
    ek: { takvim: { hafta: { 1: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((g) => [g, [V]])) }, kisiVardiyasi: { 7: V } }, makineNotu: null, kisiGorevi: { 7: 'Ayarcı' }, ikincil },
  },
});
const istek: PlanMotoruIstegi = {
  kip: 'sabit', simdi: new Date('2026-10-19T05:00:00Z'), sabitler: [], calisanlar: [], taslakId: 1,
  kuyruklar: [{ makineId: 100, anahtarlar: ['E-1|10'] }, { makineId: 101, anahtarlar: ['E-2|10'] }],
};
const baslangiclar = async (ek: Record<string, unknown>) => {
  const r = await coz(kaynak(ek), istek);
  assert.deepEqual(r.yerlesmeyen, []);
  return ['E-1|10', 'E-2|10'].map((a) => r.yerlesimler.find((y) => y.anahtar === a)!.baslangic).sort();
};

describe('plan: rota adımının ayar seçeneği (1310 a)', () => {
  test('ayarlı adım tek ayarcıyı bekler: ikinci iş birincinin hazırlığından sonra başlar', async () => {
    for (const ek of [{}, { ayarli: true }]) {
      const [a, b] = await baslangiclar(ek);
      assert.equal(a, '2026-10-19T05:00:00.000Z');
      assert.ok(Date.parse(b!) - Date.parse(a!) >= 30 * 60_000, `${String(a)} ${String(b)}`);
    }
  });

  test('ayarsız adımda ayarcı aranmaz: iki iş aynı anda başlar, hazırlık süresi yine sayılır', async () => {
    const r = await coz(kaynak({ ayarli: false }), istek);
    assert.deepEqual(r.yerlesmeyen, []);
    for (const a of ['E-1|10', 'E-2|10']) {
      const y = r.yerlesimler.find((x) => x.anahtar === a)!;
      assert.equal(y.baslangic, '2026-10-19T05:00:00.000Z');
      assert.ok(Date.parse(y.bitis) - Date.parse(y.baslangic) >= 40 * 60_000, `${a} ${y.baslangic}-${y.bitis}`);
    }
  });
});

// 5183: canlıya alma ortak kaynağı tezgâh numarasıyla değil, işlerin Kokpit'teki başlangıç sırasıyla dağıtır.
describe('plan: ortak ayarcı ve aparat Kokpit sırasıyla dağıtılır (5183)', () => {
  const APARAT = { id: '1', kart: '900', kod: 'AP-ORN', ad: 'Ornek aparat', istasyon: null, adet: 1, tur: 'aparat', kisit: 'sert', kesintiler: [], omur: null, omurBirimi: null, degisimDk: null, kalanPay: null };
  const ISTER = [{ kart: '900', adet: 1, asama: 'ayar_isleme', tur: 'aparat' }];
  const ikincil = { kaynaklar: [APARAT], istekler: { 'E-1|10': ISTER, 'E-2|10': ISTER } };
  const once = '2026-10-19T05:00:00.000Z', sonra = '2026-10-19T05:30:00.000Z';
  const ilki = async (k: ReturnType<typeof kaynak>, t1: string | null, t2: string | null) => {
    const r = await coz(k, { ...istek, kuyruklar: [{ ...istek.kuyruklar[0]!, baslangiclar: [t1] }, { ...istek.kuyruklar[1]!, baslangiclar: [t2] }] });
    assert.deepEqual(r.yerlesmeyen, []);
    const l = [...r.yerlesimler].sort((a, b) => Date.parse(a.baslangic) - Date.parse(b.baslangic));
    assert.ok(Date.parse(l[1]!.baslangic) >= Date.parse(l[0]!.baslangic) + 30 * 60_000, 'ortak kaynak iki işi sıraya koyar');
    return l[0]!.anahtar;
  };
  for (const [ad, k] of [['ayarcı', kaynak({})], ['aparat', kaynak({ ayarli: false }, ikincil)]] as const) {
    test(`${ad}: Kokpit'te önce başlayan iş önce alır, hangi tezgâhta olursa olsun`, async () => {
      assert.equal(await ilki(k, sonra, once), 'E-2|10');
      assert.equal(await ilki(k, once, sonra), 'E-1|10');
      assert.equal(await ilki(k, null, once), 'E-2|10', 'saati bilinmeyen iş saati bilineni geçmez');
      assert.equal(await ilki(k, null, null), 'E-1|10', 'saat yoksa tezgâh sırası');
    });
  }

  const b = vm.createContext({ GIRDI_SAAT_DILIMI: TESIS_SAAT_DILIMI }); b['self'] = b;
  vm.runInContext(cozumKodu(), b);
  const sirasi = (l: readonly (readonly (string | null)[])[]): number[][] => JSON.parse(JSON.stringify((b['kuyrukSirasi'] as (q: unknown) => unknown)(
    l.map((baslangiclar) => ({ anahtarlar: baslangiclar.map((_, i) => String(i)), baslangiclar }))))) as number[][];
  const dk = (n: number) => new Date(Date.parse(once) + n * 60_000).toISOString();
  test('tezgâhın kendi sırası hiç bozulmaz: saati geri giden iş öndekinin, saatsiz iş öndekinin (başta arkasındakinin) saatini alır', () => {
    assert.deepEqual(sirasi([[dk(10), dk(0), dk(30)], [dk(20)]]), [[0, 1, 3], [2]]);
    assert.deepEqual(sirasi([[null, dk(10), null], [dk(5), dk(20)]]), [[1, 2, 3], [0, 4]]);
    assert.deepEqual(sirasi([[null, null], [null, null]]), [[0, 2], [1, 3]]);
  });
  test('uzun kuyrukta bir dakikalık saat farkı sırayı belirler', () => {
    const [a, c] = sirasi([Array.from({ length: 250 }, (_, i) => dk(2 * i + 1)), Array.from({ length: 250 }, (_, i) => dk(2 * i))]) as [number[], number[]];
    for (let i = 0; i < 250; i += 1) assert.deepEqual([c[i], a[i]], [2 * i, 2 * i + 1]);
  });
});
