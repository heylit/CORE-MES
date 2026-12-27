import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Worker } from 'node:worker_threads';
import { cozumGirdisi, cozumHazirligi, type CozumHazirligi } from './plan-girdisi.ts';
import { hazirlaVeCoz, motorYukle } from './plan-motoru.ts';

// 4955: çözümün girdisi çözümün iş parçacığında kurulur. Girdi ana iş parçacığında kurulanla aynıdır, kurulurken sunucu öteki isteklere
// bakar. Ürün 50: OP10 istasyon 10 (makine 100), OP20 fason (firma 7). Vardiya 08:00-16:00 hafta içi, 19.10 pazartesi. Veriler uydurmadır.
type Alan = Record<string, unknown>;
const V = '3';
const adim = (op: number, ist: string | null, cycle: number, a: Alan = {}): Alan => ({ id: `50-o${String(op)}`, seq: op, opNo: op, opId: '13', name: 'Isleme', stationId: ist, fasonId: null, terminGun: null, setup: 0, cycle, alts: [], altTimes: {}, ins: [], ...a });
const HAFTA = { pzt: [V], sal: [V], car: [V], per: [V], cum: [V] };
const CALISMA = {
  surum: 2, rrSavedAt: 5, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, kapali: [], olaylar: [], plan: null,
  w: { famK: 0.3, mat: 'uyari', dondurma: 4 }, param: { tampon: false, tamponZ: 0, acilPay: 0 },
  D: { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [{ id: V, bas: '08:00', bit: '16:00' }], calismaGunleri: HAFTA, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
};
function istek(anahtarlar: string[], calisma: unknown = CALISMA) {
  return {
    calisma, kayit: { version: 7, savedAt: 9, items: [], opdefs: [], machines: [], routes: {}, orders: [] },
    kaynak: {
      durum: {
        items: [{ id: '50', code: 'ORN-1', name: 'Ornek mil', type: 'mamul', unit: 'ad', stock: 0 }], opdefs: [{ id: '13', code: 'OP', name: 'Isleme' }],
        routes: { 50: { base: null, steps: [adim(10, '10', 30), adim(20, null, 0, { fasonId: '7', terminGun: 2 })] } },
        routeRevs: [{ id: '7', itemId: '50', no: 'A', status: 'yururlukte', surum: 1, note: '', created: 0, approvedAt: null, data: { base: null, steps: [] } }],
        wcs: [{ id: '1', code: 'IM', name: 'Merkez', aktif: true }], stations: [{ id: '10', code: 'I10', name: 'Istasyon', wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true }],
        machines: [{ id: '100', code: 'M100', name: 'Makine', stationId: '10', status: 'aktif', aktif: true }], people: [], fasonFirms: [{ id: '7', name: 'ORN-Kaplama' }],
        cal: { shifts: [{ id: V, name: 'Gunduz', start: '08:00', end: '16:00', breaks: [] }], holidays: [] },
        emirler: { orders: [1, 2].map((n) => ({ id: String(n), no: `E-${String(n)}`, itemId: '50', qty: 4 * n, start: '2026-10-19', due: '2026-11-20', priority: 2, status: 'serbest' })), opStatus: {}, opProg: {} },
        calisanAdimlar: [],
      },
      ek: { takvim: { hafta: { 1: { 1: [V], 2: [V], 3: [V], 4: [V], 5: [V] } }, kisiVardiyasi: {} }, makineNotu: null, kisiGorevi: null, insanliIstasyonlar: [] },
    },
    istek: { kip: 'yeni', simdi: '2026-10-19T05:00:00.000Z', kuyruklar: [{ makineId: 100, anahtarlar }], sabitler: [], calisanlar: [] },
  } as unknown as Parameters<typeof cozumHazirligi>[0];
}
const ISLER = ['E-1|10', 'E-2|10'];
const duz = (x: unknown): unknown => JSON.parse(JSON.stringify(x));

describe('çözümün girdisi iş parçacığında kurulur (4955)', () => {
  test('girdi ve plan ana iş parçacığında kurulanlarla aynıdır; çağıranın nesneleri değişmez', async () => {
    const g = istek(ISLER), once = duz(g);
    const { girdi, plan } = await hazirlaVeCoz({ hazirlik: cozumHazirligi(g), kip: 'yeni' });
    const burada = cozumGirdisi(g)!;
    assert.deepEqual(duz(g), once);
    assert.equal(burada.sira.length > 0, true);
    assert.deepEqual(duz(girdi), duz(burada));
    const m = motorYukle();
    const yerel = m.takvimliCoz(m.stHazirla({ ...burada.st, w: { ...m.W0, ...(burada.st['w'] as Alan) } }), 'yeni', burada.taban);
    assert.deepEqual(duz(plan!.ops), duz(yerel.ops));
    assert.equal(Object.keys(plan!.ops).length >= 2, true);
  });

  test('tipli kaynak dilimi iş parçacığında da bağlanır', async () => {
    const g = { ...istek(ISLER), kaynakDilimi: { vardiyalar: [{ id: 3, bas: '08:00', bit: '16:00', molalar: [] }], tatiller: ['2026-10-19'], istasyon: null, takvim: null, istasyonMaliyeti: null, kisiler: null, izinler: null } };
    const { girdi } = await hazirlaVeCoz({ hazirlik: cozumHazirligi(g), kip: 'yeni' });
    assert.deepEqual((girdi!.st['D'] as Alan)['tatiller'], ['2026-10-19']);
    assert.deepEqual(duz(girdi), duz(cozumGirdisi(g)));
  });

  test('girdi kurulurken ana iş parçacığı çalışır', async () => {
    const h = cozumHazirligi(istek(ISLER));
    // Hazırlık bilerek uzatılır ve sürdüğü aralığı girdiyle döndürür. Girdi ana iş parçacığında kurulsaydı o aralıkta hiçbir sayaç işlemezdi;
    // kaç kez işlediği makinenin hızına bağlıdır, bakılmaz.
    const uzun: CozumHazirligi = { ...h, kod: `const ornBas = Date.now(); while (Date.now() < ornBas + 600); const ornSon = Date.now();
${h.kod}
;({ sunucuCozumGirdisi: (...x) => { const g = sunucuCozumGirdisi(...x); g.st.ornAralik = [ornBas, ornSon]; return g; } })` };
    const anlar: number[] = [];
    const sayac = setInterval(() => { anlar.push(Date.now()); }, 20);
    try {
      const { girdi, plan } = await hazirlaVeCoz({ hazirlik: uzun, kip: 'yeni' });
      const [bas, son] = girdi!.st['ornAralik'] as [number, number];
      assert.ok(plan);
      assert.ok(anlar.some((a) => a > bas && a < son), `hazırlık sürerken (${String(son - bas)} ms) ana iş parçacığı hiç çalışmadı`);
    } finally { clearInterval(sayac); }
  });

  test('çalışma kaydı yoksa girdi de plan da null; dizilecek iş yoksa plan null', async () => {
    assert.deepEqual(await hazirlaVeCoz({ hazirlik: cozumHazirligi(istek(ISLER, null)), kip: 'yeni' }), { girdi: null, plan: null });
    const bos = await hazirlaVeCoz({ hazirlik: cozumHazirligi(istek([])), kip: 'yeni' });
    assert.deepEqual([bos.girdi!.sira, bos.plan], [[], null]);
  });

  test('hazırlık hata verirse çağrı o hatayla reddedilir, sıradaki çözüm sürer', async () => {
    const h = cozumHazirligi(istek(ISLER));
    const bozuk = hazirlaVeCoz({ hazirlik: { ...h, kod: "({ sunucuCozumGirdisi() { throw new Error('ORN hazırlık hatası'); } })" }, kip: 'yeni' });
    const sonraki = hazirlaVeCoz({ hazirlik: h, kip: 'yeni' });
    await assert.rejects(bozuk, /ORN hazırlık hatası/);
    assert.ok((await sonraki).plan);
  });

  test('hazırlanan girdi bozuksa plan kurulmaz; bozuk kaynak dilimi eski kaynağa düşmez', async () => {
    const h = cozumHazirligi(istek(ISLER));
    const bozuk = { ...h, kod: "({ sunucuCozumGirdisi: () => ({ st: { D: null }, taban: { ops: {} }, sira: ['x'] }) })" };
    await assert.rejects(hazirlaVeCoz({ hazirlik: bozuk, kip: 'yeni' }), /Plan motorunun girdisi geçersiz, plan kurulmadı/);
    await assert.rejects(hazirlaVeCoz({ hazirlik: { ...h, kaynakDilimi: {} as NonNullable<CozumHazirligi['kaynakDilimi']> }, kip: 'yeni' }), TypeError);
    assert.ok((await hazirlaVeCoz({ hazirlik: h, kip: 'yeni' })).plan);
  });

  test('sunucu meşgulken iş parçacığının hatası iletisini geçse de girdinin geçersiz olduğu söylenir (5296)', async () => {
    const h = cozumHazirligi(istek(ISLER));
    // `error` ayrı kapıdan gelir ve iletileri geçebilir. Yarış şansa bırakılmaz: hata hemen işlenir, iletiler iş parçacığı kapanana kadar bekler.
    // Dinleyiciler ileti gelince alınır: Node kapanışta ileti dinleyicilerini siler.
    const hataGecer = (isci: Worker): void => {
      const yay = isci.emit.bind(isci) as (ad: string, ...x: unknown[]) => boolean;
      const bekleyen: (() => void)[] = [];
      isci.emit = ((ad: string, ...x: unknown[]) => {
        if (ad === 'message') { const dinleyen = isci.listeners(ad); bekleyen.push(() => { for (const f of dinleyen) f(...x); }); return true; }
        if (ad === 'exit') for (const f of bekleyen) f();
        return yay(ad, ...x);
      }) as typeof isci.emit;
    };
    process.once('worker', hataGecer);
    try {
      const bozuk = { ...h, kod: "({ sunucuCozumGirdisi: () => ({ st: { D: null }, taban: { ops: {} }, sira: ['x'] }) })" };
      await assert.rejects(hazirlaVeCoz({ hazirlik: bozuk, kip: 'yeni' }), /Plan motorunun girdisi geçersiz, plan kurulmadı/);
    } finally { process.removeListener('worker', hataGecer); }
  });

  test('hesap süresi hazırlığı da kapsar: hazırlıkta dolan süre çözümü durdurur', async () => {
    const h = cozumHazirligi(istek(ISLER));
    await assert.rejects(hazirlaVeCoz({ hazirlik: { ...h, kod: `while (true);\n${h.kod}` }, kip: 'yeni' }, 1000), /Plan hesabı 1 sn'de bitmedi\..*Plan değişmedi\./);
  });
});
