import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { setTimeout as bekle } from 'node:timers/promises';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import type { PlanMotoruIstegi, PlanMotoruOturumu } from './servis.ts';
import { canliTut, coz, sunucuPlanCozucusu } from './plan-cozucusu.ts';
import { hazirlaVeCoz, planCoz, type HazirlikliIstek, type HazirlikliSonuc, type PlanIstegi } from './plan-motoru.ts';
import { motorPlaniDenetle } from './motor-sinir.ts';
import { NEDEN_OLCULEMEDI } from './planlanamama-kurallar.ts';

// 3724: plan kilidi altındaki işlem motoru beklerken boşta işlem sınırına takılmaz; aynı koşunun turları girdiyi bir kez okur ve tek
// süre sınırını paylaşır; yerleşmeme ölçüsü iş parçacığında alınır. Veriler uydurmadır.
const istek = (ek: Partial<PlanMotoruIstegi> = {}): PlanMotoruIstegi => ({
  kip: 'sabit', simdi: new Date('2026-10-19T05:00:00Z'), kuyruklar: [], sabitler: [], calisanlar: [], taslakId: null, ...ek,
});
// Fikstür plan-cozucusu-neden.test.ts'in en azıdır: tezgâhın iki yıllık açık süresinden uzun tek adım (yerleşmez, neden ufuk).
const V = '3';
const kaynak = (dk = 1e7) => ({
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
      routes: { 50: { base: null, steps: [{
        id: '50-o10', opNo: 10, seq: 10, opId: '13', name: 'Tornalama', stationId: '10', machineId: null, kisiId: null, fasonId: null, terminGun: null,
        setup: 0, proc: dk, chg: null, cycle: dk, dep: 'bagimli', depQty: 1, rejectPct: 0, split: 'tek', minLot: 0, resetup: false, alts: [], altTimes: {}, digerAdaylar: [], ins: [], outs: [],
      }] } },
      routeRevs: [{ id: '7', itemId: '50', no: 'A', status: 'yururlukte', surum: 1, note: '', created: 0, approvedAt: null, data: { base: null, steps: [] } }],
      wcs: [{ id: '1', code: 'IM', name: 'Merkez', aktif: true }],
      stations: [{ id: '10', code: 'TOR', name: 'Torna', wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true }],
      machines: [{ id: '100', code: 'T1', name: 'Torna 1', stationId: '10', status: 'aktif', aktif: true }],
      people: [],
      cal: { shifts: [{ id: V, name: 'Gunduz', start: '08:00', end: '16:00', breaks: [] }], holidays: [] },
      emirler: { orders: [{ id: '1', no: 'E-1', itemId: '50', qty: 2, start: '2026-10-19', due: '2026-10-30', priority: 2, status: 'serbest' }], opStatus: {}, opProg: {} },
      calisanAdimlar: [],
    },
    ek: { takvim: { hafta: { 1: { 1: [V], 2: [V], 3: [V], 4: [V], 5: [V] } }, kisiVardiyasi: {} }, makineNotu: null, kisiGorevi: null, insanliIstasyonlar: [] },
  },
});
// Dışarıdan çözülen söz: test olayı bekler, süreye bakmaz.
function acik<T>(): { promise: Promise<T>; resolve: (x: T) => void } {
  let resolve!: (x: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}
const sayan = (db: Db) => {
  const sqller: string[] = [];
  const d: Db = {
    sorgu: (sql, p) => { sqller.push(sql); return db.sorgu(sql, p); },
    tek: (sql, p) => { sqller.push(sql); return db.tek(sql, p); },
  };
  return { d, sqller };
};

describe('plan hesabı işlem süresine sığar (3724)', () => {
  let t: TestVeritabani;
  before(async () => { t = await testVeritabaniKur('plan_hesap_suresi'); });
  after(async () => { await t.kaldir(); });

  test('HS-01: canliTut hesap sürerken işlemi boşta işlem sınırından korur; korumasız işlem kesilir', async () => {
    // Korunan işlem sınırı yalnız yoklama hiç koşmazsa aşar: sınır yoklama aralığının 20 katı (yavaş CI'da olay döngüsü takılsa da
    // sınıra değmez), bekleme sınırın iki katından fazla (korumasız işlem kesin kesilir).
    const tx = (is: (db: Db) => Promise<void>) => t.vt.tx(async (db) => {
      await db.sorgu("SET LOCAL idle_in_transaction_session_timeout = '2000ms'");
      await is(db);
      await db.sorgu('SELECT 1');
    });
    await tx(async (db) => { await canliTut(db, bekle(4500), 100); });
    await assert.rejects(tx(async () => { await bekle(4500); }), /bağlantısı kullanılamaz|terminat|idle/i);
  });

  // 3774: yoklama sayısı zamanlayıcıdan değil olaydan beklenir; olay döngüsü takılınca aralıklar birleşir (Windows CI), test bunu saymaz.
  test('HS-02: canliTut hesap sürdükçe yoklar; sonucu ve hatayı aynen döndürür; süren yoklama bitmeden dönmez', async () => {
    const ikinci = acik<void>();
    const sqller: string[] = [];
    const d: Db = {
      sorgu: async <T>(sql: string) => { sqller.push(sql); if (sqller.length === 2) ikinci.resolve(); return [] as T[]; },
      tek: async () => null,
    };
    assert.equal(await canliTut(d, ikinci.promise.then(() => 7), 10), 7);
    assert.ok(sqller.length >= 2 && sqller.every((s) => s === 'SELECT 1'));
    await assert.rejects(canliTut(d, Promise.reject(new Error('hesap bozuk')), 10), /hesap bozuk/);

    // Hesap, yoklama sürerken biter: canliTut yoklamanın cevabını bekler, bağlantı sonraki sorguya boş döner.
    const yoklamaBasladi = acik<void>();
    const yoklamaBitsin = acik<void>();
    const hesapBitsin = acik<number>();
    const yavas: Db = {
      sorgu: async <T>() => { yoklamaBasladi.resolve(); await yoklamaBitsin.promise; return [] as T[]; },
      tek: async () => null,
    };
    let dondu = false;
    const sonuc = canliTut(yavas, hesapBitsin.promise, 10).then((x) => { dondu = true; return x; });
    await yoklamaBasladi.promise;
    hesapBitsin.resolve(9);
    await bekle(50);
    assert.equal(dondu, false, 'süren yoklama bitmeden dönmez');
    yoklamaBitsin.resolve();
    assert.equal(await sonuc, 9);
  });

  test('HS-03: aynı oturumun ikinci turu girdiyi yeniden okumaz ve ilk turun süre sınırını taşır; başka an yeniden okur', async () => {
    const { d, sqller } = sayan(t.vt);
    const oturum: PlanMotoruOturumu = {};
    // Boş şemada kuyruk yoktur: çözücü girdiyi okur, motoru açmadan boş plan döner. Okuma sayısı ölçülür.
    assert.deepEqual((await sunucuPlanCozucusu(d, istek({ oturum }))).yerlesimler, []);
    const ilk = sqller.length;
    const sonAn = oturum.sonAn;
    assert.ok(ilk > 0 && typeof sonAn === 'number');
    assert.deepEqual((await sunucuPlanCozucusu(d, istek({ oturum }))).yerlesimler, []);
    assert.equal(sqller.length, ilk, 'ikinci tur veritabanını okumaz');
    assert.equal(oturum.sonAn, sonAn);
    assert.deepEqual((await sunucuPlanCozucusu(d, istek({ oturum, simdi: new Date('2026-10-20T05:00:00Z') }))).yerlesimler, []);
    // Süre ayarı (4299 a) oturumda bir kez okunur: başka an yalnız girdiyi yeniden okur.
    assert.equal(sqller.length, 2 * ilk - 1, 'başka an girdiyi yeniden okur');
    assert.equal(sqller.filter((s) => s.includes('FROM ayar WHERE')).length >= 1, true);
    assert.deepEqual((await sunucuPlanCozucusu(d, istek())).yerlesimler, []);
    assert.equal(sqller.length, 3 * ilk - 1, 'oturumsuz istek her seferinde okur');
  });
});

describe('motor süresi ve yerleşmeme ölçüsü (3724, saf)', () => {
  const KUYRUK: Partial<PlanMotoruIstegi> = { kip: 'yeni', taslakId: 1, kuyruklar: [{ makineId: 100, anahtarlar: ['E-1|10'] }] };
  test('HS-04: süre sınırı geçmişse iş parçacığı açılmadan aynı meşgul iletisiyle reddedilir; iletideki süre ayarınkidir (4299)', async () => {
    await assert.rejects(coz(kaynak(30), { ...istek(KUYRUK), sonAn: Date.now() - 1, sureMs: 45_000 }), /Plan hesabı 45 sn'de bitmedi\..*Plan değişmedi\./);
  });
  test('HS-05: iş yerleşirse ölçü iletide yoktur', async () => {
    let p: HazirlikliSonuc | null = null;
    const r = await coz(kaynak(30), istek(KUYRUK), async (i) => (p = await hazirlaVeCoz(i)));
    assert.deepEqual(r.yerlesmeyen, []);
    assert.equal(p!.plan!.olcu, undefined);
  });
  test('HS-08: süre sınırı sırada beklerken dolarsa çağrı öndeki çözümü beklemeden reddedilir; öndeki çözüm sürer', async () => {
    let durum: PlanIstegi['durum'] | null = null;
    await coz(kaynak(30), istek(KUYRUK), async (i) => { const s = await hazirlaVeCoz(i); durum = s.girdi!.st; return s; });
    const sira: string[] = [];
    const onde = planCoz({ durum: durum!, kip: 'yeni', taban: null }).then(() => sira.push('onde'));
    const arkada = planCoz({ durum: durum!, kip: 'yeni', taban: null, sonAn: Date.now() + 1 }).catch((e: Error) => { sira.push('arkada'); throw e; });
    await assert.rejects(arkada, /Başka bir plan hesabı sürüyor; o bitince yeniden deneyin\. Plan değişmedi\.$/);
    await onde;
    assert.deepEqual(sira, ['arkada', 'onde']);
  });
  test('HS-09: çözücü girdiyi değiştirmez; oturumda paylaşılan girdi turdan tura aynı kalır', async () => {
    for (const [dk, ek] of [[30, {}], [1e7, {}], [30, { sanalEmirler: [{ no: 'Yeni emir', malzemeId: 50, adet: 2, baslangic: null, teslim: '2026-10-30', oncelik: 2, adimAdetleri: { 10: 2 } }] }]] as const) {
      const k = kaynak(dk);
      const once = structuredClone(k);
      await coz(k, { ...istek({ ...KUYRUK, kip: 'yeni' }), ...ek } as PlanMotoruIstegi);
      await coz(k, { ...istek({ ...KUYRUK, kip: 'sabit' }), ...ek } as PlanMotoruIstegi);
      assert.deepEqual(k, once);
    }
  });
  test('HS-06: bozuk ölçü planı reddettirmez, düşer; sonsuz malzeme saati geçerlidir', () => {
    const plan = { ops: {}, fail: ['S1.10'] };
    assert.equal(motorPlaniDenetle({ ...plan, olcu: { gelmeyen: 'x' } }).olcu, undefined);
    const olcu = { gelmeyen: [], sinirda: false, olculer: [{ ufukGun: 56, malzemeHazirSaat: Infinity, adaylar: [] }] };
    assert.deepEqual(motorPlaniDenetle({ ...plan, olcu }).olcu, olcu);
  });
  test('HS-07: çözücü ölçüyü iş parçacığından ister; ölçü gelmezse neden "ölçülemedi" kalır, ana iş parçacığı derlemez', async () => {
    let giden: HazirlikliIstek | null = null;
    const r = await coz(kaynak(), { ...istek(KUYRUK), sonAn: Date.now() + 60_000 }, async (i) => {
      giden = i;
      const s = await hazirlaVeCoz({ ...i, olcu: false });
      assert.equal(s.plan!.olcu, undefined);
      return s;
    });
    assert.equal(giden!.olcu, true);
    assert.equal(typeof giden!.sonAn, 'number');
    assert.deepEqual(r.yerlesmeyen, ['E-1|10']);
    assert.deepEqual(r.nedenler['E-1|10'], NEDEN_OLCULEMEDI);
    const tam = await coz(kaynak(), istek(KUYRUK));
    assert.equal(tam.nedenler['E-1|10']?.kod, 'ufuk', 'ölçü iş parçacığından gelince neden ölçülür');
  });
});
