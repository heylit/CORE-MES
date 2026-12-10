import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { PlanMotoruIstegi } from './disari.ts';
import { coz } from './plan-cozucusu.ts';

// 4362 (kullanıcı kararı 10.12: "fason gibi gün beklemesi"): dış kontrol adımı (kaynaksız kalite adımı) iş olarak dizilmez; motor onu
// fason gibi kurar, ardılı öncülünün bitişinden dış kontrolün termin günü kadar sonra başlar. Rotadaki dış kontrol de emirde sonradan dış
// kontrole alınan adım da (opYer kontrolDisi) aynıdır; beklemesi başlamışsa geçen gün (gecenGun) düşülür. Veriler uydurmadır.
// Tesis Europe/Istanbul (UTC+3): 05:00Z tesiste 08:00, vardiya 08:00-16:00; şimdi pazartesi 19.10 08:00.

const V = '3';
const adim = (opNo: number, dk: number) => ({
  id: `50-o${String(opNo)}`, opNo, seq: opNo, opId: '13', name: 'Tornalama', stationId: '10', machineId: null, kisiId: null, fasonId: null, terminGun: null,
  setup: 0, proc: dk, chg: null, cycle: dk, dep: 'bagimli', depQty: 1, rejectPct: 0, split: 'tek', minLot: 0, resetup: false, alts: [], altTimes: {}, digerAdaylar: [], ins: [], outs: [],
});
const disKontrol = (opNo: number, terminGun: number | null) =>
  ({ ...adim(opNo, 0), opId: '14', name: 'Kaynağında muayene', stationId: null, fason: false, terminGun, setup: null, proc: null, cycle: null, kontrolDisi: true });
const fason = (opNo: number, terminGun: number) => ({ ...adim(opNo, 0), stationId: null, fasonId: '9', fason: true, terminGun, setup: 0, proc: 0, cycle: 0 });
const emir = (id: string, no: string) => ({ id, no, itemId: '50', qty: 2, start: '2026-10-19', due: '2026-10-30', priority: 2, status: 'serbest' });
type Emirler = { orders: ReturnType<typeof emir>[]; opStatus: Record<string, string>; opProg: Record<string, number>; opYer?: Record<string, unknown> };
const kaynak = (steps: unknown[], emirler: Emirler = { orders: [emir('1', 'E-1')], opStatus: {}, opProg: {} }) => ({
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
      opdefs: [{ id: '13', code: 'TOR', name: 'Tornalama' }, { id: '14', code: 'KYM', name: 'Kaynağında muayene' }],
      routes: { 50: { base: null, steps } },
      routeRevs: [{ id: '7', itemId: '50', no: 'A', status: 'yururlukte', surum: 1, note: '', created: 0, approvedAt: null, data: { base: null, steps: [] } }],
      wcs: [{ id: '1', code: 'IM', name: 'Merkez', aktif: true }],
      stations: [{ id: '10', code: 'TOR', name: 'Torna', wcId: '1', eff: 100, opPer: 1, count: 2, aktif: true }],
      machines: [{ id: '100', code: 'T1', name: 'Torna 1', stationId: '10', status: 'aktif', aktif: true }, { id: '101', code: 'T2', name: 'Torna 2', stationId: '10', status: 'aktif', aktif: true }],
      cal: { shifts: [{ id: V, name: 'Gunduz', start: '08:00', end: '16:00', breaks: [] }], holidays: [] },
      emirler,
      calisanAdimlar: [],
    },
    ek: null,
  },
});
const istek = (ek: Partial<PlanMotoruIstegi>): PlanMotoruIstegi => ({
  kip: 'sabit', simdi: new Date('2026-10-19T05:00:00Z'), kuyruklar: [], sabitler: [], calisanlar: [], taslakId: 1, ...ek,
});
const yer = (r: Awaited<ReturnType<typeof coz>>, a: string) => r.yerlesimler.find((y) => y.anahtar === a);
// Emirde dış kontrole alınan adımın emir kopyası (Reçete ve Rota emirleriCevir opYer biçimi).
const disYeri = (terminGun: number | null, gecenGun?: number) =>
  ({ fasonId: null, terminGun, stationId: null, setup: null, cycle: null, kontrolDisi: true, ...(gecenGun === undefined ? {} : { gecenGun }) });
// Sunucu planı ardılın beklemesini Üretim Emirleri'nden verir: motorsuz yol için tam gün, motora giden payda dış kontrol yok.
const bekleme = (gun: number) => ({ fasonBekleme: [{ anahtar: 'E-1|30', gun }] });

describe('plan motoru: dış kontrol adımı fason gibi gün beklemesidir (4362)', () => {
  test('iç -> dış kontrol (2 gün) -> iç: ardıl yerleşir, öncülün bitişinden iki gün sonra (dört değil); dış kontrol yerleşim değildir', async () => {
    const r = await coz(kaynak([adim(10, 30), disKontrol(20, 2), adim(30, 15)]), istek({ kuyruklar: [{ makineId: 100, anahtarlar: ['E-1|10', 'E-1|30'] }], ...bekleme(2) }));
    assert.deepEqual(r.yerlesmeyen, []);
    assert.equal(yer(r, 'E-1|20'), undefined, 'dış kontrol tezgâha yerleşmez');
    assert.equal(yer(r, 'E-1|10')!.bitis, '2026-10-19T06:00:00.000Z');
    assert.equal(yer(r, 'E-1|30')!.baslangic, '2026-10-21T06:00:00.000Z', 'iki gün sonra, vardiya içinde');
  });

  test('termin günü boşsa motorun fason süresi (7 gün)', async () => {
    const r = await coz(kaynak([adim(10, 30), disKontrol(20, null), adim(30, 15)]), istek({ kuyruklar: [{ makineId: 100, anahtarlar: ['E-1|10', 'E-1|30'] }], ...bekleme(7) }));
    assert.equal(yer(r, 'E-1|30')!.baslangic, '2026-10-26T06:00:00.000Z');
  });

  test('iç -> fason (1 gün) -> dış kontrol (2 gün) -> iç: ardıl fason dönüşünden iki gün sonra', async () => {
    const r = await coz(kaynak([adim(10, 30), fason(20, 1), disKontrol(25, 2), adim(30, 15)]),
      istek({ kuyruklar: [{ makineId: 100, anahtarlar: ['E-1|10', 'E-1|30'] }], ...bekleme(3) }));
    assert.deepEqual(r.yerlesmeyen, []);
    assert.equal(yer(r, 'E-1|30')!.baslangic, '2026-10-22T06:00:00.000Z', 'bir gün fason, iki gün dış kontrol');
  });

  test('iki emrin dış kontrolü birbirini beklemez (hat hemen çıkar, kapasitesizdir)', async () => {
    const steps = [adim(10, 30), disKontrol(20, 2), adim(30, 15)];
    const r = await coz(kaynak(steps, { orders: [emir('1', 'E-1'), emir('2', 'E-2')], opStatus: {}, opProg: {} }), istek({
      kuyruklar: [{ makineId: 100, anahtarlar: ['E-1|10', 'E-1|30'] }, { makineId: 101, anahtarlar: ['E-2|10', 'E-2|30'] }],
    }));
    assert.deepEqual([yer(r, 'E-1|30')!.baslangic, yer(r, 'E-2|30')!.baslangic], ['2026-10-21T06:00:00.000Z', '2026-10-21T06:00:00.000Z']);
  });

  test('emirde dış kontrole alınan adım (rotada iç) da fason gibi döner; rotadaki istasyon ona iş kurmaz', async () => {
    const r = await coz(kaynak([adim(10, 30), adim(20, 15), adim(30, 15)], { orders: [emir('1', 'E-1')], opStatus: {}, opProg: {}, opYer: { '1|root|2': disYeri(2) } }),
      istek({ kuyruklar: [{ makineId: 100, anahtarlar: ['E-1|10', 'E-1|30'] }], ...bekleme(2) }));
    assert.deepEqual(r.yerlesmeyen, []);
    assert.equal(yer(r, 'E-1|20'), undefined);
    assert.equal(yer(r, 'E-1|30')!.baslangic, '2026-10-21T06:00:00.000Z');
  });

  test('beklemesi başlamış dış kontrolde geçen gün düşülür; süresi geçmişse ardıl beklemez', async () => {
    const k = (gecenGun: number) => kaynak([adim(10, 30), disKontrol(20, 2), adim(30, 15)],
      { orders: [emir('1', 'E-1')], opStatus: { '1|root|1': 'tamam' }, opProg: {}, opYer: { '1|root|2': disYeri(2, gecenGun) } });
    const i = istek({ kuyruklar: [{ makineId: 100, anahtarlar: ['E-1|30'] }] });
    assert.equal(yer(await coz(k(1), i), 'E-1|30')!.baslangic, '2026-10-20T05:00:00.000Z', 'iki günün biri geçti: yarın');
    assert.equal(yer(await coz(k(3), i), 'E-1|30')!.baslangic, '2026-10-19T05:00:00.000Z', 'süresi geçti: şimdi');
  });

  // Risk k4: motor rotasında dış kontrol yoksa (öncül iç adım, ör. ek adımın önü) ardıl Üretim Emirleri'nin tam beklemesini (gun) bekler.
  test('öncülü motorda fason değilse ardıl fasonBekleme gününün tamamını bekler', async () => {
    const r = await coz(kaynak([adim(10, 30), adim(20, 15), adim(30, 15)]), istek({ kuyruklar: [{ makineId: 100, anahtarlar: ['E-1|30'] }], ...bekleme(2) }));
    assert.equal(yer(r, 'E-1|30')!.baslangic, '2026-10-21T05:00:00.000Z');
  });
});
