import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  agirliklaDagit, denemeEngeli, denemeUygula, denenenIstasyon, planiYerlestir, urunKapasiteSonuclari, yetenSureOrani,
  type AyAdedi, type DenemeIstasyonu, type HesapOperasyonu, type HesapUrunu, type YerlesenPlan,
} from './urun-kapasitesi.ts';

const m = (o: Readonly<Record<number, number>>): Map<number, number> => new Map(Object.entries(o).map(([k, v]) => [Number(k), v]));
const top = (x: AyAdedi): number => [...x.values()].reduce((a, b) => a + b, 0);
const kay = (x: AyAdedi, n: number): Map<number, number> => new Map([...x].map(([k, v]) => [k - n, v]));
const gec = (r: YerlesenPlan): number => r.baglar.filter((b) => b.plan > b.teslim).reduce((a, b) => a + b.adet, 0);
const ozet = (r: YerlesenPlan) => [Object.fromEntries([...r.ay].sort((a, b) => a[0] - b[0])), gec(r), top(r.tahmin)];

// Ay sırası 0 bu aydır.
describe('elle yazılan plan (5548 D2, saf)', () => {
  test('K1: üretim, yeni sipariş, iptal, termin ve ay dönümü yazılan plana doğru işlenir', () => {
    const dene = (ad: string, yazilan: object, g0: object, g1: object, beklenen: unknown[], bu = 0): void => {
      assert.deepEqual(ozet(planiYerlestir(kay(m(yazilan as Record<number, number>), bu), kay(m(g0 as Record<number, number>), bu), kay(m(g1 as Record<number, number>), bu))), beklenen, ad);
    };
    dene('400 üretildi', { 0: 1000 }, { 0: 1000 }, { 0: 600 }, [{ 0: 600 }, 0, 0]);
    dene('tahminden çok sipariş geldi', { 0: 1000 }, {}, { 0: 1200 }, [{ 0: 1200 }, 0, 0]);
    dene('üç aya dağıtıldı, ilk ay üretildi', { 0: 400, 1: 400, 2: 400 }, { 2: 1200 }, { 2: 800 }, [{ 1: 400, 2: 400 }, 0, 0]);
    dene('  ay döndü', { 0: 400, 1: 400, 2: 400 }, { 2: 1200 }, { 2: 800 }, [{ 0: 400, 1: 400 }, 0, 0], 1);
    dene('ertelenen aya yeni sipariş geldi', { 1: 1000 }, { 0: 1000 }, { 0: 1000, 1: 1000 }, [{ 1: 2000 }, 1000, 0]);
    dene('ertelenenin 400ü üretildi', { 1: 1000 }, { 0: 1000 }, { 0: 600 }, [{ 1: 600 }, 600, 0]);
    dene('öne alınan bitti', { 0: 1000 }, { 1: 1000 }, {}, [{}, 0, 0]);
    dene('yarısı kaydırıldı, hepsi bitti', { 0: 500, 1: 500 }, { 0: 1000 }, {}, [{}, 0, 0]);
    dene('geçmiş ayın ertelenmişi bir kez sayılır', { 2: 500 }, { 0: 500 }, { 0: 500 }, [{ 1: 500 }, 500, 0], 1);
    dene('sonraki siparişin iptali öndeki ayı azaltmaz', { 0: 1000, 2: 800 }, { 0: 1000, 2: 800 }, { 0: 1000 }, [{ 0: 1000 }, 0, 0]);
    dene('termin kaydı', { 0: 1000 }, { 0: 1000 }, { 2: 1000 }, [{ 2: 1000 }, 0, 0]);
    dene('az yazılan üretildi', { 0: 600 }, { 0: 1000 }, { 0: 700 }, [{ 0: 300 }, 0, 0]);
    dene('K1f: tahminin siparişi, arada üretim olmuşken gelir', { 0: 1000, 1: 1000 }, { 0: 1000 }, { 1: 1000 }, [{ 1: 1000 }, 0, 0]);
    dene('K1d: tahminin siparişi üretilince fazla görünür kalır', { 0: 1000 }, {}, {}, [{ 0: 1000 }, 0, 1000]);
    dene('K4: Martın yarısı sonraki aya', { 0: 500, 1: 500 }, { 0: 1000 }, { 0: 1000 }, [{ 0: 500, 1: 500 }, 500, 0]);
    assert.deepEqual([...planiYerlestir(m({ 0: 1000 }), m({ 0: 1000 }), m({ 2: 1000 })).eklenen], [[2, 1000]], 'eklenen sipariş ayıyla döner');
  });

  test('K1c: 12 aya eşit dağıtılan plana tam uyulunca hiçbir ay geç değildir ve kalan plan kalan siparişe eşittir', () => {
    const plan = new Map(Array.from({ length: 12 }, (_, i) => [i, 100]));
    for (let a = 0; a < 12; a += 1) {
      const r = planiYerlestir(kay(plan, a), kay(m({ 11: 1200 }), a), kay(m({ 11: 1200 - 100 * a }), a));
      assert.deepEqual([top(r.ay), r.ay.get(0), gec(r)], [1200 - 100 * a, 100, 0], String(a));
    }
  });

  test('K1b, U6: rastgele 1.000 dizi: iş gizlenmez, az yazılanın farkı büyümez, değiştirmeden kaydetmek planı ve geç adedi büyütmez', () => {
    let s = 5548;
    const ri = (a: number, b: number): number => { s = (s * 1103515245 + 12345) % 2147483648; return a + Math.floor((s / 2147483648) * (b - a + 1)); };
    const ekle = (x: Map<number, number>, k: number, n: number): void => { x.set(k, (x.get(k) ?? 0) + n); };
    for (let d = 0; d < 1000; d += 1) {
      const sip = new Map<number, number>(), plan = new Map<number, number>();
      for (let i = ri(0, 4); i > 0; i -= 1) ekle(sip, ri(0, 13), ri(1, 900));
      const t0 = top(sip), hedef = [t0, t0, t0 + ri(1, 800), Math.max(0, t0 - ri(1, 500))][ri(0, 3)]!;
      for (let n = hedef; n > 0;) { const x = ri(1, n); ekle(plan, ri(0, 13), x); n -= x; }
      const g0 = new Map(sip), eksik = Math.max(0, t0 - hedef);
      let bu = 0;
      for (let i = 0; i < 12; i += 1) {
        const dolu = [...sip.keys()].filter((k) => sip.get(k)! > 0), k = dolu[ri(0, Math.max(0, dolu.length - 1))];
        const olay = ri(0, 4);
        if (olay === 0 && k !== undefined) ekle(sip, k, -ri(1, sip.get(k)!));
        else if (olay === 1) ekle(sip, ri(bu, 16), ri(1, 600));
        else if (olay === 2 && k !== undefined) sip.set(k, 0);
        else if (olay === 3 && k !== undefined) { const x = ri(1, sip.get(k)!); ekle(sip, k, -x); ekle(sip, ri(bu, 16), x); } else bu += 1;
        const simdi = kay(sip, bu), r = planiYerlestir(kay(plan, bu), kay(g0, bu), simdi), t = top(sip), v = top(r.ay);
        const ad = `dizi ${String(d)} adım ${String(i)}`;
        assert.ok(hedef < t0 ? t - v <= eksik + 1e-3 && v <= t + 1e-3 : v >= t - 1e-3, ad);
        if (hedef === t0) assert.ok(Math.abs(v - t) < 1e-3, ad);
        const yeniden = planiYerlestir(r.ay, simdi, simdi);
        for (const a of new Set([...r.ay.keys(), ...yeniden.ay.keys()])) assert.ok(Math.abs((r.ay.get(a) ?? 0) - (yeniden.ay.get(a) ?? 0)) < 1e-3, ad);
        assert.ok(gec(yeniden) <= gec(r) + 1e-3, ad);
      }
    }
  });

  test('U6: en az geç bağlama kurulur: Şubat siparişi Şubat planıyla eşlenir, geç kalan yalnız Ocak siparişidir', () => {
    assert.deepEqual(planiYerlestir(m({ 1: 1, 2: 1 }), m({ 0: 1, 1: 1 }), m({ 0: 1, 1: 1 })).baglar.filter((b) => b.plan > b.teslim).length, 1);
    assert.equal(gec(planiYerlestir(m({ 1: 10, 3: 10 }), m({ 0: 10, 2: 10 }), m({ 0: 10, 2: 10 }))), 10);
  });

  test('K6: dağıtımda toplam bir adet kaymaz; çalışılmayan aya yazılmaz; kesirli artık kaybolmaz', () => {
    const l = agirliklaDagit(100, [1, 1, 1, 1, 1, 1, 1]);
    assert.deepEqual([l.reduce((a, b) => a + b, 0), Math.max(...l) - Math.min(...l)], [100, 1]);
    assert.deepEqual(agirliklaDagit(10, [20, 0, 20]), [5, 0, 5]);
    assert.deepEqual(agirliklaDagit(10.5, [2, 0, 1]), [7, 0, 3.5]);
    assert.deepEqual([agirliklaDagit(10, [0, 0]), agirliklaDagit(0, [1, 1])], [[0, 0], [0, 0]]);
  });
});

const ist = (p: Partial<DenemeIstasyonu> = {}): DenemeIstasyonu => ({ id: 1, altSinir: false, bilinenKaynak: 1, takvimDk: [19_200], kapasiteDk: [9600], tezgahGun: [20], bosCumartesi: [4], ...p });
const op = (adet: number[], dk: number, ek: Partial<HesapOperasyonu> = {}): HesapOperasyonu => ({ istasyonId: 1, fason: false, adet, yukDk: adet.map((a) => a * dk), suresizAdet: 0, birimDk: dk, ...ek });
const urun = (id: number, talep: number[], oplar: HesapOperasyonu[]): HesapUrunu => ({ id, talep, oplar, bilinmeyenVar: false });

describe('denemeler (5548 D2, saf)', () => {
  // Etkinlik yarımdır: kapasite dakikasının iki katı takvim dakikasıdır.
  const takvim = (i: DenemeIstasyonu, d: Parameters<typeof denenenIstasyon>[1]): number => Math.round(denenenIstasyon(i, d).kapasiteDk[0]! * 2);
  test('K12: vardiya 28.800, Cumartesi 23.040, tezgâh 38.400, üçü birlikte 69.120 dakika', () => {
    assert.deepEqual([{}, { vardiya: true }, { cumartesi: true }, { tezgah: true }, { vardiya: true, cumartesi: true, tezgah: true }].map((d) => takvim(ist(), d)), [19_200, 28_800, 23_040, 38_400, 69_120]);
  });
  test('K12: 3 tezgâhta vardiya üçüne de eklenir; günleri farklı iki tezgâhta 30 tezgâh-gün kadar', () => {
    assert.equal(takvim(ist({ bilinenKaynak: 3, takvimDk: [57_600], kapasiteDk: [28_800], tezgahGun: [60] }), { vardiya: true }), 86_400);
    assert.equal(takvim(ist({ bilinenKaynak: 2, takvimDk: [28_800], kapasiteDk: [14_400], tezgahGun: [30] }), { vardiya: true }), 28_800 + 14_400);
  });
  test('K12: çalışma günü olmayan ayda sıfıra bölünmez; bilinmeyen ay bilinmez kalır; engeller nedeniyle döner', () => {
    const i = ist({ takvimDk: [0, 19_200], kapasiteDk: [0, 9600], tezgahGun: [0, 20], bosCumartesi: [1, 4] });
    assert.deepEqual([denenenIstasyon(i, { vardiya: true }).kapasiteDk[0], denenenIstasyon(i, { cumartesi: true }).kapasiteDk[0]], [0, 480]);
    assert.equal(denenenIstasyon(ist({ takvimDk: [null], kapasiteDk: [null], tezgahGun: [null], bosCumartesi: [null] }), { vardiya: true }).kapasiteDk[0], null);
    assert.equal(denemeEngeli(ist(), 'vardiya', true), null);
    assert.equal(denemeEngeli(ist({ takvimDk: [20 * 1440], kapasiteDk: [20 * 1440] }), 'vardiya', true), 'uc-vardiya');
    assert.equal(denemeEngeli(ist({ bosCumartesi: [0] }), 'cumartesi', true), 'bos-cumartesi-yok');
    assert.equal(denemeEngeli(ist({ bilinenKaynak: 0 }), 'tezgah', true), 'kaynak-yok');
    assert.equal(denemeEngeli(ist({ kapasiteDk: [null] }), 'vardiya', true), 'bilinmiyor');
    assert.deepEqual([denemeEngeli(ist(), 'fason', false), denemeEngeli(ist({ kapasiteDk: [null] }), 'fason', true)], ['is-yok', null]);
  });
  test('K13: fasonda yalnız seçili ürünün o istasyondaki yükü iner; öteki ürünün sonucu da değişir', () => {
    const urunler = [urun(1, [100], [op([100], 96), op([100], 10, { istasyonId: 2 })]), urun(2, [100], [op([100], 96)])];
    const iki = [ist({ takvimDk: [33_600], kapasiteDk: [16_800] }), ist({ id: 2 })];
    const sonra = denemeUygula(urunler, iki, 1, new Map([[1, { fason: true }]]));
    assert.deepEqual([sonra.urunler[0]!.oplar[0]!.adet[0], sonra.urunler[0]!.oplar[0]!.yukDk[0], sonra.urunler[0]!.oplar[1]!.adet[0], sonra.urunler[1]!.oplar[0]!.adet[0]], [75, 7200, 100, 100]);
    const coz = (x: typeof sonra) => urunKapasiteSonuclari(x.urunler, x.istasyonlar, 1, { paylas: true, oneUret: true });
    assert.ok(coz({ urunler, istasyonlar: iki }).get(2)!.enAcik > 0);
    assert.equal(coz(sonra).get(2)!.enAcik, 0);
    assert.equal(urunler[0]!.oplar[0]!.adet[0], 100, 'girdi değişmez');
  });
  test('K17: bulunan süreyle yetişir, yüzde bir fazlasıyla yetişmez; süre sıfırken de yetişmiyorsa null', () => {
    const ayar = { paylas: true, oneUret: true };
    const coz = (dk: number, hazirlik: number) => [urun(1, [1000], [op([1000], dk, { yukDk: [1000 * dk + hazirlik] })])];
    const oran = yetenSureOrani(coz(20, 600), ist(), 1, ayar, 1, 0)!;
    assert.ok(Math.abs(oran * 20 - 9) < 0.02, String(oran * 20));
    const acik = (o: number) => urunKapasiteSonuclari(coz(20 * o, 600), [ist()], 1, ayar).get(1)!.enAcik;
    assert.deepEqual([acik(oran), acik(oran * 1.01) > 0], [0, true]);
    assert.equal(yetenSureOrani(coz(20, 9600 * 2), ist(), 1, ayar, 1, 0), null);
    assert.equal(yetenSureOrani(coz(1, 0), ist(), 1, ayar, 1, 0), 1);
  });
});
