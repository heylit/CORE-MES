import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { AdimGecisi, type GecisAdimi, type GecisHali, type GecisKolu, type GecisSayimi } from './adim-gecisi-kurallar.ts';

// 5386: ana iş ve kolları tek hesapta. Ana işin emri 1, adımları 10, 20, 30, 40; kolun emri 2 ya da 3, adımları 220, 230, 320 gibi. Sayaç [serbest, bekleyen, red].
const ANA = 1, A = 2, B = 3;
interface Ayrilan { ust?: number; op: number; kol: number; adet: number }
type Yazilan = GecisSayimi[] | { kol: number; hedef: number };
// Kol op'tan başlar: ondan önceki adımın parçası ayrılmıştır.
const rota = (idler: number[], ...ayrilan: Ayrilan[]): GecisAdimi[] => idler.map((id, i) => ({
  id, onculler: i === 0 ? [] : [{ id: idler[i - 1]!, oran: 1, cikan: 0, giren: 0, kollar: ayrilan.filter((a) => a.op === id).map((a) => ({ emir: a.ust ?? ANA, hedef: a.kol, cikan: a.adet, giren: 0 })) }],
}));
const satir = (isEmriId: number, tur: GecisSayimi['tur'], adet: number, ek: Partial<GecisSayimi> = {}): GecisSayimi => ({ isEmriId, tur, adet, kart: null, karar: false, ayirmaId: null, ...ek });
const saglam = (adim: number, n: number): GecisSayimi[] => [satir(adim, 'saglam', n)];
const bekler = (adim: number, n: number): GecisSayimi[] => [satir(adim, 'karar_bekliyor', n)];
const hurda = (adim: number, n: number): GecisSayimi[] => [satir(adim, 'hurda', n)];
const karar = (adim: number, n: number, sonuc: 'saglam' | 'red', ayirmaId: number | null = null): GecisSayimi[] => [satir(adim, 'karar_bekliyor', -n, { karar: true, ayirmaId }), satir(adim, sonuc, n, { karar: true, ayirmaId })];
const ayir = (adim: number, ayirmaId: number, n: number): GecisSayimi[] => [satir(adim, 'saglam', -n, { karar: true, ayirmaId }), satir(adim, 'karar_bekliyor', n, { ayirmaId })];
const katil = (kol: number, hedef = ANA): Yazilan => ({ kol, hedef });
// Kolların adımları satırlarda ve ek'te geçenlerdir.
function kur(adimlar: GecisAdimi[], kollar: Record<number, number[]>, ...yazilan: Yazilan[]): AdimGecisi {
  const satirlar: GecisSayimi[] = [], katilan = new Map<number, GecisKolu['katildigi']>();
  for (const y of yazilan) {
    if (Array.isArray(y)) satirlar.push(...y);
    else katilan.set(y.kol, { emir: y.hedef, sira: satirlar.length });
  }
  return new AdimGecisi(adimlar, satirlar, false, {
    kok: ANA, kollar: Object.entries(kollar).map(([emir, idler]) => ({ emir: Number(emir), adimlar: new Map(idler.map((id) => [id, id % 100])), katildigi: katilan.get(Number(emir)) ?? null })),
  });
}
const HALLER: GecisHali[] = ['serbest', 'bekleyen', 'red'];
const yer = (g: AdimGecisi, adim: number): string => HALLER.map((h) => g.yerler().filter((y) => y.adim === adim && y.hal === h).reduce((t, y) => t + y.adet, 0)).join(',');
const hepsi = (g: AdimGecisi, ...adimlar: number[]): string => adimlar.map((a) => yer(g, a)).join(' | ');

describe('adımdan geçiş: katılmış kol (5386)', () => {
  const UC = rota([10, 20, 30], { op: 20, kol: A, adet: 8 }), KOL = { [A]: [220, 230] };
  const once: Yazilan[] = [saglam(10, 20), saglam(20, 12), saglam(220, 5), bekler(220, 3), katil(A)];
  test('K2, K3, K4: kolun kararı, ana işin saydığı parçada da işler', () => {
    assert.equal(hepsi(kur(UC, KOL, ...once), 10, 20, 30), '0,0,0 | 17,3,0 | 0,0,0');
    assert.equal(hepsi(kur(UC, KOL, ...once, karar(220, 3, 'red')), 20), '17,0,3');
    assert.equal(hepsi(kur(UC, KOL, ...once, saglam(30, 19)), 20, 30), '0,1,0 | 17,2,0');
    assert.equal(hepsi(kur(UC, KOL, ...once, saglam(30, 19), karar(220, 3, 'red')), 20, 30), '0,0,1 | 17,0,2');
    assert.equal(hepsi(kur(UC, KOL, ...once, saglam(30, 19), karar(220, 3, 'saglam')), 20, 30), '1,0,0 | 19,0,0');
    assert.equal(hepsi(kur(UC, KOL, ...once, saglam(30, 20)), 20, 30), '0,0,0 | 17,3,0');
    assert.equal(hepsi(kur(UC, KOL, ...once, saglam(30, 20), karar(220, 3, 'red')), 20, 30), '0,0,0 | 17,0,3');
    assert.equal(hepsi(kur(UC, KOL, ...once, saglam(30, 20), karar(220, 3, 'saglam')), 20, 30), '0,0,0 | 20,0,0');
  });
  test('kararını beklerken adımın saydığından hurdaya çıkan, sayan işin adımıyla okunur; gelenden çıkan ve kararı verilen okunmaz', () => {
    const g = kur(UC, KOL, saglam(10, 20), bekler(20, 12), bekler(220, 8), hurda(20, 2), hurda(220, 1));
    assert.deepEqual([20, 220, 10].map((x) => g.hurdadaBekleyen(x)), [2, 1, 0]);
    g.kararVer(220, false);
    assert.deepEqual([20, 220].map((x) => g.hurdadaBekleyen(x)), [2, 0]);
    // Sağlam varken önce o, adıma gelip sayılmamış varken önce o hurdaya çıkar.
    assert.equal(kur(UC, KOL, saglam(10, 20), saglam(20, 9), bekler(20, 3), hurda(20, 2)).hurdadaBekleyen(20), 0);
    assert.equal(kur(UC, KOL, saglam(10, 20), bekler(20, 10), hurda(20, 2)).hurdadaBekleyen(20), 0);
  });
  test('K7: katılmadan önce ya da sonra reddedilen, üründe kırmızıdır', () => {
    assert.equal(hepsi(kur(UC, KOL, ...once.slice(0, -1), karar(220, 3, 'red'), katil(A), saglam(30, 20)), 20, 30), '0,0,0 | 17,0,3');
    assert.equal(hepsi(kur(UC, KOL, ...once, karar(220, 3, 'red'), saglam(30, 20)), 20, 30), '0,0,0 | 17,0,3');
  });
  test('K8, K8b: ölçümle ayrılan 8 parçanın kısmi kararı', () => {
    const ayrilmis: Yazilan[] = [saglam(10, 20), saglam(20, 12), saglam(220, 8), ayir(220, 7, 8), katil(A)];
    assert.equal(hepsi(kur(UC, KOL, ...ayrilmis, saglam(30, 20)), 30), '12,8,0');
    assert.equal(hepsi(kur(UC, KOL, ...ayrilmis, saglam(30, 20), karar(220, 5, 'saglam', 7)), 30), '17,3,0');
    assert.equal(hepsi(kur(UC, KOL, ...ayrilmis, saglam(30, 20), karar(220, 5, 'saglam', 7), karar(220, 3, 'saglam', 7)), 30), '20,0,0');
    assert.equal(hepsi(kur(UC, KOL, ...ayrilmis, saglam(30, 15)), 20, 30), '0,5,0 | 12,3,0');
    const g = kur(UC, KOL, ...ayrilmis, saglam(30, 15));
    g.ayrilaniOnayla(220, 7, { duran: [{ kart: null, adet: 5 }], gecen: [] });
    assert.equal(hepsi(g, 20, 30), '5,0,0 | 12,3,0');
    g.ayrilaniOnayla(220, 7, { duran: [], gecen: [{ kart: null, adet: 3 }] });
    assert.equal(hepsi(g, 20, 30), '5,0,0 | 15,0,0');
  });
  test('K9: ana işin ve kolun kararı ötekinin parçasını çözmez', () => {
    const ikisi: Yazilan[] = [saglam(10, 20), saglam(20, 8), bekler(20, 4), saglam(220, 5), bekler(220, 3), katil(A), saglam(30, 20)];
    assert.equal(hepsi(kur(UC, KOL, ...ikisi), 30), '13,7,0');
    assert.equal(hepsi(kur(UC, KOL, ...ikisi, karar(20, 4, 'saglam')), 30), '17,3,0');
    assert.equal(hepsi(kur(UC, KOL, ...ikisi, karar(20, 4, 'saglam'), karar(220, 3, 'red')), 30), '17,0,3');
    assert.equal(hepsi(kur(UC, KOL, ...ikisi, karar(220, 3, 'saglam')), 30), '16,4,0');
    assert.equal(hepsi(kur(UC, KOL, ...ikisi, karar(220, 3, 'saglam'), karar(20, 4, 'red')), 30), '16,0,4');
  });
  test('K10, K10b, K10c: son adım da karar isterse iki kararın kötüsü kalır', () => {
    const iki: Yazilan[] = [...once, bekler(30, 20)];
    assert.equal(hepsi(kur(UC, KOL, ...iki), 30), '0,20,0');
    assert.equal(hepsi(kur(UC, KOL, ...iki, karar(30, 20, 'saglam')), 30), '17,3,0');
    assert.equal(hepsi(kur(UC, KOL, ...iki, karar(30, 20, 'saglam'), karar(220, 3, 'red')), 30), '17,0,3');
    assert.equal(hepsi(kur(UC, KOL, ...iki, karar(220, 3, 'red')), 30), '0,17,3');
    assert.equal(hepsi(kur(UC, KOL, ...iki, karar(220, 3, 'red'), karar(30, 20, 'saglam')), 30), '17,0,3');
    assert.equal(hepsi(kur(UC, KOL, ...iki, karar(30, 20, 'red'), karar(220, 3, 'saglam')), 30), '0,0,20');
  });
  test('K15, K15b: ana işin son sayımı geri alınınca kolun parçası önceki adıma kendi hâliyle döner', () => {
    assert.equal(hepsi(kur(UC, KOL, ...once, saglam(30, 20), karar(220, 3, 'red'), saglam(30, -20)), 20, 30), '17,0,3 | 0,0,0');
    assert.equal(hepsi(kur(UC, KOL, ...once, saglam(30, 20), karar(220, 3, 'red'), saglam(30, -20), saglam(30, 20)), 20, 30), '0,0,0 | 17,0,3');
    assert.equal(hepsi(kur(UC, KOL, ...once, saglam(30, 20), saglam(30, -20)), 20, 30), '17,3,0 | 0,0,0');
    assert.equal(hepsi(kur(UC, KOL, ...once, saglam(30, 20), saglam(30, -20), karar(220, 3, 'red')), 20, 30), '17,0,3 | 0,0,0');
  });
  test('K15c: ana işin azaltması yalnız kendi saydığını geri alır', () => {
    assert.equal(hepsi(kur(UC, KOL, ...once, saglam(20, -2)), 10, 20), '2,0,0 | 15,3,0');
    assert.equal(hepsi(kur(UC, KOL, ...once.slice(0, -1), saglam(20, -2)), 10, 20), '2,0,0 | 15,3,0');
  });
  test('K16a, K16b: son adımın hurdası', () => {
    assert.equal(hepsi(kur(UC, KOL, ...once, saglam(30, 19), hurda(30, 1)), 20, 30), '0,0,0 | 17,2,0');
    assert.equal(hepsi(kur(UC, KOL, ...once, saglam(30, 19), hurda(30, 1), karar(220, 3, 'red')), 20, 30), '0,0,0 | 17,0,2');
    assert.equal(hepsi(kur(UC, KOL, ...once, hurda(30, 1), saglam(30, 19)), 20, 30), '0,0,0 | 16,3,0');
    assert.equal(hepsi(kur(UC, KOL, ...once, hurda(30, 1), saglam(30, 19), karar(220, 3, 'red')), 20, 30), '0,0,0 | 16,0,3');
  });
  test('K15d: ana işin azaltması yan yana süren kolun saydığına dokunmaz; yetmeyen, ana işin ileri geçmiş parçasının sayımıdır', () => {
    assert.equal(hepsi(kur(UC, KOL, saglam(10, 20), saglam(20, 12), saglam(30, 9), saglam(220, 8), saglam(20, -5)), 10, 20, 30), '3,0,0 | 8,0,0 | 9,0,0');
  });
  test('K16c: kolun hurdaya ayırdığı, ana işin azaltmasını karşılamaz; geri alınan hurda, geri alanın saydığıdır', () => {
    assert.equal(hepsi(kur(UC, KOL, saglam(10, 20), saglam(20, 12), saglam(220, 8), hurda(220, 3), saglam(20, -5)), 10, 20), '5,0,0 | 12,0,0');
    assert.equal(hepsi(kur(UC, KOL, saglam(10, 20), saglam(20, 12), bekler(220, 8), hurda(20, 2), hurda(220, 2), hurda(20, -2)), 20), '12,6,0');
  });
  test('K1b: iki dalın birinde sayanın kendi parçası kaldıysa önce o alınır', () => {
    const IKI_DAL: GecisAdimi[] = [
      { id: 10, onculler: [] }, { id: 20, onculler: [] },
      { id: 30, onculler: [10, 20].map((id) => ({ id, oran: 1, cikan: 0, giren: 0 })) },
    ];
    // Kol 10'dan gelen 5 parçasını bekletir, 20'den gelen 2'sini saymıştır; 4 parçası için 10'da kendi bekleyenini alır, ana işin sağlamını değil.
    const g = kur(IKI_DAL, { [A]: [210, 220, 230] }, saglam(10, 5), bekler(210, 5), saglam(20, 5), saglam(220, 2), saglam(230, 4));
    assert.equal(hepsi(g, 10, 20, 30), '5,1,0 | 3,0,0 | 0,4,0');
  });
  test('K13: kolun kolu, kola katılmıştır; kararı ana işin saydığında işler', () => {
    const adimlar = rota([10, 20, 30], { op: 20, kol: A, adet: 8 }, { op: 20, ust: A, kol: B, adet: 4 });
    const g = [saglam(10, 20), saglam(20, 12), saglam(220, 4), saglam(320, 1), bekler(320, 3), katil(B, A), katil(A), saglam(30, 19)];
    assert.equal(hepsi(kur(adimlar, { [A]: [220], [B]: [320] }, ...g), 20, 30), '0,1,0 | 17,2,0');
    assert.equal(hepsi(kur(adimlar, { [A]: [220], [B]: [320] }, ...g, karar(320, 3, 'red')), 20, 30), '0,0,1 | 17,0,2');
  });
  test('K14: elle birleşmiş iki partide kaynağın reddedilmişi', () => {
    const adimlar = rota([10, 20, 30]);
    assert.equal(hepsi(kur(adimlar, { [A]: [210, 220] }, saglam(10, 12), saglam(210, 8), saglam(20, 12), saglam(220, 5), bekler(220, 3), karar(220, 3, 'red'), katil(A), saglam(30, 20)), 30), '17,0,3');
  });
  test('K26: iki kolun kararı ayrıdır', () => {
    const adimlar = rota([10, 20, 30], { op: 20, kol: A, adet: 6 }, { op: 20, kol: B, adet: 6 }), kollar = { [A]: [220], [B]: [320] };
    const g = [saglam(10, 20), saglam(20, 8), saglam(220, 4), bekler(220, 2), katil(A), saglam(320, 3), bekler(320, 3), katil(B), saglam(30, 20)];
    assert.equal(hepsi(kur(adimlar, kollar, ...g), 30), '15,5,0');
    assert.equal(hepsi(kur(adimlar, kollar, ...g, karar(220, 2, 'red')), 30), '15,3,2');
    assert.equal(hepsi(kur(adimlar, kollar, ...g, karar(220, 2, 'red'), karar(320, 3, 'saglam')), 30), '18,0,2');
  });
});

describe('adımdan geçiş: yan yana sayan kol (5386)', () => {
  const DORT = rota([10, 20, 30, 40], { op: 20, kol: A, adet: 8 }), KOL = { [A]: [220, 230] };
  const once: Yazilan[] = [saglam(10, 20), saglam(20, 12), saglam(220, 5), bekler(220, 3)], ret = karar(220, 3, 'red');
  test('K11a, K11b: kol iki adım yapar; kararı kendi saydığında ve katıldıktan sonra son adımda işler', () => {
    assert.equal(hepsi(kur(DORT, KOL, ...once, saglam(230, 8), ret, saglam(30, 12)), 20, 30), '0,0,0 | 17,0,3');
    assert.equal(hepsi(kur(DORT, KOL, ...once, saglam(30, 12), saglam(230, 8), ret), 20, 30), '0,0,0 | 17,0,3');
    assert.equal(hepsi(kur(DORT, KOL, ...once, ret, saglam(230, 5), saglam(30, 12)), 20, 30), '0,0,3 | 17,0,0');
    assert.equal(hepsi(kur(DORT, KOL, ...once, saglam(230, 8), ret, saglam(30, 12), katil(A), saglam(40, 20)), 40), '17,0,3');
    assert.equal(hepsi(kur(DORT, KOL, ...once, saglam(30, 12), saglam(230, 8), ret, katil(A), saglam(40, 20)), 40), '17,0,3');
    assert.equal(hepsi(kur(DORT, KOL, ...once, ret, saglam(230, 5), saglam(30, 12), katil(A), saglam(40, 17)), 20, 40), '0,0,3 | 17,0,0');
    const son: Yazilan[] = [...once, saglam(30, 12), saglam(230, 8), katil(A), saglam(40, 20)];
    assert.equal(hepsi(kur(DORT, KOL, ...son), 40), '17,3,0');
    assert.equal(hepsi(kur(DORT, KOL, ...son, ret), 40), '17,0,3');
  });
  test('K11c: iki emrin aynı adımında karar ayrı verilir', () => {
    const g: Yazilan[] = [saglam(10, 20), saglam(20, 12), saglam(220, 8), saglam(230, 6), bekler(230, 2), saglam(30, 12)];
    assert.equal(hepsi(kur(DORT, KOL, ...g, karar(230, 2, 'red')), 30), '18,0,2');
    assert.equal(hepsi(kur(DORT, KOL, saglam(10, 20), saglam(20, 12), saglam(220, 8), saglam(230, 6), bekler(230, 2), saglam(30, 10), bekler(30, 2), karar(230, 2, 'red')), 30), '16,2,2');
  });
  test('K11d, K11e: ana iş kolun parçasını da saydı; kol kalanıyla sayar', () => {
    const g: Yazilan[] = [...once, saglam(30, 14), saglam(230, 6)];
    assert.equal(hepsi(kur(DORT, KOL, ...g), 20, 30), '0,0,0 | 17,3,0');
    assert.equal(hepsi(kur(DORT, KOL, ...g, ret), 20, 30), '0,0,0 | 17,0,3');
    assert.equal(hepsi(kur(DORT, KOL, ...g, katil(A), saglam(40, 20)), 40), '17,3,0');
    assert.equal(hepsi(kur(DORT, KOL, ...g, katil(A), saglam(40, 20), ret), 40), '17,0,3');
    assert.equal(hepsi(kur(DORT, KOL, ...g, ret, katil(A), saglam(40, 20)), 40), '17,0,3');
  });
  test('K11f: kol bir adımı hiç saymadıysa sonraki adımda kendi parçası, ana işin o adımda duranından önce alınır', () => {
    assert.equal(hepsi(kur(DORT, KOL, saglam(10, 20), bekler(20, 12), saglam(230, 8)), 10, 20, 30), '0,0,0 | 0,12,0 | 8,0,0');
  });
  test('K11g: kola dışarıdan katılan parçayı ana iş kendi parçası saymaz', () => {
    const adimlar: GecisAdimi[] = [{ id: 10, onculler: [] }, { id: 20, onculler: [{ id: 10, oran: 1, cikan: 0, giren: 0, kollar: [{ emir: A, hedef: null, cikan: 0, giren: 5 }] }] }];
    assert.equal(hepsi(kur(adimlar, { [A]: [220] }, bekler(10, 5), saglam(20, 8), bekler(10, 5), saglam(220, 5)), 10, 20), '0,2,0 | 5,8,0');
  });
  test('araya öteki emrin satırı girmiş karar, araya girmemiş gibi işler', () => {
    const [cikan, giren] = ret;
    assert.equal(hepsi(kur(DORT, KOL, ...once, saglam(230, 8), [cikan!, ...saglam(30, 1), giren!]), 20, 30), '11,0,0 | 6,0,3');
  });
  test('son satır yazıldığı emrindir; ilerlemiş bekleyen yalnız kararı bekler durandır', () => {
    const g = kur(DORT, KOL, ...once);
    assert.deepEqual([g.sonSayim(20), g.sonSayim(220).map((x) => [x.hal, x.adet])], [[], [['bekleyen', 3]]]);
    assert.deepEqual([kur(DORT, KOL, ...once, saglam(230, 8)), kur(DORT, KOL, ...once, saglam(230, 8), ret), kur(DORT, {}, bekler(10, 5), saglam(20, 5))].map((x) => x.ilerideBekleyen([10, 20])), [3, 0, 0]);
  });
  test('K12a, K12b: ayrılmadan önceki adımın kararı koldan geçen parçada da işler', () => {
    const adimlar = rota([10, 20, 30, 40], { op: 30, kol: A, adet: 16 }), kollar = { [A]: [230] };
    const g: Yazilan[] = [saglam(10, 20), ayir(10, 7, 6), saglam(20, 20), saglam(30, 4), saglam(230, 16), katil(A)];
    assert.equal(hepsi(kur(adimlar, kollar, ...g, saglam(40, 20)), 40), '14,6,0');
    assert.equal(hepsi(kur(adimlar, kollar, ...g, saglam(40, 20), karar(10, 6, 'red', 7)), 40), '14,0,6');
    assert.equal(hepsi(kur(adimlar, kollar, ...g, saglam(40, 20), karar(10, 6, 'saglam', 7)), 40), '20,0,0');
    assert.equal(hepsi(kur(adimlar, kollar, ...g, saglam(40, 15)), 30, 40), '0,5,0 | 14,1,0');
    assert.equal(hepsi(kur(adimlar, kollar, ...g, saglam(40, 15), karar(10, 6, 'red', 7)), 30, 40), '0,0,5 | 14,0,1');
  });
});

// ---- parça parça tutulan model ----
interface Kat { adim: number; sayan: number; elinde: number | null; bekler: string | null; red: string | null; birlikte: string }
interface Parca { katlar: Kat[]; yer: string }
const emri = (sayan: number): number => (sayan < 100 ? ANA : Math.floor(sayan / 100));
class Model {
  parcalar: Parca[] = [];
  readonly adimlar: number[];
  readonly katilmis = new Map<number, number>();
  private readonly ayrilacak: { once: number; hedef: number; kalan: number }[];
  private readonly karar = new Map<number, { sira: number; verildi: boolean }>();
  constructor(adimlar: number[], ayrilan: Ayrilan[]) {
    this.adimlar = adimlar;
    this.ayrilacak = ayrilan.map((a) => ({ once: this.onceki(a.op), hedef: a.kol, kalan: a.adet }));
  }
  onceki(adim: number): number { return this.adimlar[this.adimlar.indexOf(adim) - 1] ?? 0; }
  sureni(emir: number): number { const h = this.katilmis.get(emir); return h === undefined ? emir : this.sureni(h); }
  tutan(p: Parca): number { const k = p.katlar.at(-1)!; return this.sureni(k.elinde ?? emri(k.sayan)); }
  private yazi(p: Parca): string {
    return p.katlar.reduce((ic, k) => `${k.adim}${k.sayan === k.adim ? '' : `.${k.sayan}`}${k.elinde === null ? '' : `@${k.elinde}`}/null/${k.bekler ?? ''}/${k.red ?? ''}/${k.birlikte}(${ic === '' ? '' : `1*${ic}`})`, '');
  }
  private bekledigi(p: Parca, enCok = Infinity): string[] { return p.katlar.flatMap((k) => (k.adim <= enCok && k.bekler !== null ? [k.bekler] : [])); }
  hal(p: Parca, enCok = Infinity): number { return p.katlar.some((k) => k.adim <= enCok && k.red !== null) ? 2 : this.bekledigi(p, enCok).length > 0 ? 1 : 0; }
  private sirala(l: Parca[], olcu: (p: Parca) => number[]): Parca[] {
    return l.map((p) => ({ p, o: olcu(p), y: this.yazi(p) })).sort((a, b) => a.o.reduce((f, x, i) => (f !== 0 ? f : x - b.o[i]!), 0) || (a.y < b.y ? -1 : a.y > b.y ? 1 : 0)).map((x) => x.p);
  }
  private alma(alan: number | null, enCok = Infinity) {
    return (p: Parca): number[] => {
      const b = this.hal(p, enCok) === 1 ? this.bekledigi(p, enCok) : [];
      return [alan === null || this.tutan(p) === alan ? 0 : 1, this.hal(p, enCok), Math.min(this.adimlar.length, ...b.map((x) => this.adimlar.indexOf(Number(/^\d+/.exec(x)![0]) % 100))), -b.length];
    };
  }
  duran(adim: number, sahibi?: number): Parca[] { return this.parcalar.filter((p) => p.yer === `d${adim}` && (sahibi === undefined || this.tutan(p) === sahibi)); }
  isaret(sayan: number, yeni: boolean): string {
    const t = this.karar.get(sayan) ?? { sira: 0, verildi: false };
    this.karar.set(sayan, t);
    if (yeni && t.verildi) { t.sira += 1; t.verildi = false; }
    return `${sayan}#${t.sira}`;
  }
  // Her olaydan sonra: kola yalnız sağlam ayrılır.
  kollaraAyir(): void {
    for (const a of this.ayrilacak) if (this.sureni(a.hedef) !== ANA) for (const p of this.sirala(this.duran(a.once, ANA).filter((x) => this.hal(x) === 0), () => [0]).slice(0, a.kalan)) {
      p.katlar.at(-1)!.elinde = a.hedef;
      a.kalan -= 1;
    }
  }
  private kat(sayan: number, bekler: string | null): Kat { return { adim: sayan % 100, sayan, elinde: null, bekler, red: null, birlikte: '' }; }
  say(sayan: number, n: number, bekler: string | null): void {
    const adim = sayan % 100, alinan = adim === this.adimlar[0] ? Array.from({ length: n }, (): Parca => ({ katlar: [], yer: '' })) : this.sirala(this.duran(this.onceki(adim)), this.alma(this.sureni(emri(sayan)))).slice(0, n);
    assert.equal(alinan.length, n, 'üretici duranı aşmaz');
    if (adim === this.adimlar[0]) this.parcalar.push(...alinan);
    for (const p of alinan) { p.katlar.push(this.kat(sayan, bekler)); p.yer = `d${adim}`; }
    if (adim !== this.adimlar.at(-1)) return;
    const birlikte = [...new Set(alinan.filter((p) => this.hal(p) === 1).flatMap((p) => this.bekledigi(p)))].sort().join(',');
    for (const p of alinan) if (this.hal(p) === 0) p.katlar.at(-1)!.birlikte = birlikte;
  }
  private don(p: Parca): void { p.katlar.pop(); const k = p.katlar.at(-1); if (k === undefined) this.parcalar.splice(this.parcalar.indexOf(p), 1); else p.yer = `d${k.adim}`; }
  // Adımın kendi saydığı; ileri geçmişse parçanın geçmişi değişir, dizi orada biter.
  azalabilen(sayan: number, bekler: string | null): number { return this.parcalar.filter((p) => (p.yer[0] === 'd' || (bekler === null && p.yer === `kendi${sayan % 100}`)) && p.katlar.some((k) => k.sayan === sayan && k.bekler === bekler && k.red === null)).length; }
  azalt(sayan: number, n: number, bekler: string | null): boolean {
    const adim = sayan % 100, kendi = bekler !== null ? [] : this.sirala(this.parcalar.filter((p) => p.yer === `kendi${adim}` && p.katlar.at(-1)!.sayan === sayan), (p) => [this.hal(p)]).slice(0, n);
    for (const p of kendi) p.yer = `hurda${adim}`;
    const duran = this.duran(adim).filter((p) => { const k = p.katlar.at(-1)!; return k.sayan === sayan && k.bekler === bekler && k.red === null; });
    if (duran.length < n - kendi.length) return false;
    for (const p of this.sirala(duran, (x) => [this.hal(x), this.bekledigi(x).length]).slice(0, n - kendi.length)) this.don(p);
    return true;
  }
  // İlk adımda hurdaya çıkan sayılmadan ayrılmıştır, hesaba girmez.
  hurda(sayan: number, n: number): void {
    if (sayan % 100 === this.adimlar[0]) return;
    const adim = sayan % 100, alan = this.sureni(emri(sayan)), cikar = (l: Parca[]): void => { for (const p of l) { p.katlar.push(this.kat(sayan, null)); p.yer = `hurda${adim}`; } };
    const kendisi = this.sirala(this.duran(this.onceki(adim), alan), this.alma(alan)).slice(0, n);
    cikar(kendisi);
    const saydigi = this.sirala(this.duran(adim, alan), this.alma(alan)).slice(0, n - kendisi.length);
    for (const p of saydigi) p.yer = `kendi${adim}`;
    cikar(this.sirala(this.duran(this.onceki(adim)), this.alma(alan)).slice(0, n - kendisi.length - saydigi.length));
  }
  hurdadaki(adim: number): Parca[] { return this.parcalar.filter((p) => p.yer === `kendi${adim}` || p.yer === `hurda${adim}`); }
  hurdaGeri(sayan: number): void {
    const adim = sayan % 100, sira = (p: Parca): number[] => [p.katlar.at(-1)!.sayan === sayan ? 0 : 1, -this.hal(p)], kendi = this.sirala(this.parcalar.filter((p) => p.yer === `kendi${adim}`), sira)[0];
    if (kendi !== undefined) kendi.yer = `d${adim}`;
    else this.don(this.sirala(this.parcalar.filter((p) => p.yer === `hurda${adim}`), sira)[0]!);
  }
  private parcalarSirayla(sayan: number): Parca[] { return this.adimlar.slice(this.adimlar.indexOf(sayan % 100)).flatMap((a) => this.duran(a)); }
  ayrilabilen(sayan: number): number { return this.parcalarSirayla(sayan).filter((p) => p.katlar.some((k) => k.sayan === sayan && k.bekler === null && k.red === null)).length; }
  ayir(sayan: number, n: number, isaret: string): void {
    const uyan = this.parcalarSirayla(sayan).filter((p) => p.katlar.some((k) => k.sayan === sayan && k.bekler === null && k.red === null));
    for (const p of this.sirala(uyan, (x) => [Number(x.yer.slice(1)), ...this.alma(null, sayan % 100)(x)]).slice(0, n)) p.katlar.find((k) => k.sayan === sayan)!.bekler = isaret;
  }
  bekleyeni(isaret: string): number { return this.parcalar.filter((p) => p.katlar.some((k) => k.bekler === isaret)).length; }
  kapat(isaret: string, red: boolean, n = Infinity): void {
    let kalan = n;
    // Ölçümle ayrılanın kararı hurdaya çıkmış parçada aranmaz.
    const bekleyen = this.parcalar.filter((p) => (isaret.includes('#') || p.yer[0] === 'd') && p.katlar.some((k) => k.bekler === isaret));
    for (const p of this.sirala(bekleyen, (x) => [x.yer[0] === 'd' ? Number(x.yer.slice(1)) : 1e6])) {
      if (kalan <= 0) break;
      const k = p.katlar.find((x) => x.bekler === isaret)!;
      k.bekler = null;
      if (red) k.red = isaret;
      kalan -= 1;
    }
    if (!isaret.includes('#')) return;
    for (const p of this.parcalar) for (const k of p.katlar) if (k.birlikte !== '') k.birlikte = k.birlikte.split(',').filter((i) => i !== isaret).join(',');
    this.karar.get(Number(isaret.split('#')[0]))!.verildi = true;
  }
  ozet(l = this.parcalar.filter((p) => p.yer[0] === 'd')): string { return this.adimlar.map((a) => [0, 1, 2].map((h) => l.filter((p) => p.yer === `d${a}` && this.hal(p) === h).length).join(',')).join(' | '); }
}
// Tohumlu üretici: düşen dizi yeniden kurulabilir.
function ureteci(tohum: number): (n: number) => number {
  let x = tohum >>> 0;
  return (n) => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return Math.floor((x / 2 ** 32) * n); };
}

describe('adımdan geçiş: kollu işte rastgele diziler (5386)', () => {
  test('ana iş ve kolları elindekinden fazla da sayar; hesap, parça parça tutulan modelle her adımda aynıdır', () => {
    for (let tohum = 1; tohum <= 500; tohum += 1) {
      const r = ureteci(tohum), adimlar = [10, 20, 30, 40].slice(0, 3 + r(2)), ikiKol = r(3) === 0;
      const ayrilan: Ayrilan[] = [{ op: [20, 30][r(2)]!, kol: A, adet: 1 + r(6) }, ...(ikiKol ? [{ op: [20, 30][r(2)]!, kol: B, adet: 1 + r(4) }] : [])];
      const kollar = Object.fromEntries(ayrilan.map((a) => [a.kol, adimlar.filter((x) => x >= a.op).map((x) => a.kol * 100 + x)]));
      const idler = [...adimlar, ...Object.values(kollar).flat()], isteyen = new Set(idler.filter(() => r(3) > 0));
      const model = new Model(adimlar, ayrilan), yazilan: Yazilan[] = [], yazi: string[] = [], ayrilmalar = new Map<string, number>(), asan = new Set<string>();
      for (let i = 0; i < 18; i += 1) {
        const sayan = idler[r(idler.length)]!, adim = sayan % 100, emir = emri(sayan), tur = r(13), once = model.onceki(adim);
        if (tur === 12) {
          const kol = ayrilan[r(ayrilan.length)]!.kol, hedef = ikiKol && ayrilan[0]!.op === ayrilan[1]!.op && r(3) === 0 && !model.katilmis.has(kol === A ? B : A) ? (kol === A ? B : A) : ANA;
          if (model.katilmis.has(kol) || i < 4) continue;
          model.katilmis.set(kol, hedef);
          yazilan.push(katil(kol, hedef));
          yazi.push(`${kol}>${hedef}`);
        } else if (tur < 5) {
          // Katılmış kol saymaz; kimse adım atlamaz. Önceki adımda elindekini aşan orada yeniden saymaz: aştığı, sonradan girilen o sayımdan da olabilirdi.
          const saydi = adim === 10 || kollar[emir]?.[0] === sayan || yazilan.some((y) => Array.isArray(y) && y.some((s) => s.isEmriId % 100 === once && model.sureni(emri(s.isEmriId)) === emir));
          const enCok = adim === 10 ? 6 : model.duran(once).length;
          if (model.katilmis.has(emir) || !saydi || enCok === 0 || asan.has(`${emir}/${adim}`)) continue;
          const n = 1 + r(Math.min(5, enCok)); if (adim !== 10 && n > model.duran(once, emir).length) asan.add(`${emir}/${once}`);
          const isaret = isteyen.has(sayan) && r(4) > 0 ? model.isaret(sayan, true) : null;
          yazilan.push(isaret === null ? saglam(sayan, n) : bekler(sayan, n));
          model.say(sayan, n, isaret);
          yazi.push(`${sayan}:${isaret === null ? '+' : '?'}${n}`);
        } else if (tur < 7 && isteyen.has(sayan) && model.bekleyeni(model.isaret(sayan, false)) > 0) {
          const isaret = model.isaret(sayan, false), n = model.bekleyeni(isaret), red = r(2) === 0;
          yazilan.push(karar(sayan, n, red ? 'red' : 'saglam'));
          model.kapat(isaret, red);
          yazi.push(`${sayan}:${red ? 'ret' : 'onay'}`);
        } else if (tur === 7 && !model.katilmis.has(emir)) {
          const isaret = isteyen.has(sayan) && r(2) === 0 ? model.isaret(sayan, false) : null, enCok = model.azalabilen(sayan, isaret);
          if (enCok === 0) continue;
          const n = 1 + r(Math.min(3, enCok));
          // İleri geçmiş parçanın sayımı düşünce hangi parçanın kaldığını aşağıdaki deneme ölçer.
          if (!model.azalt(sayan, n, isaret)) break;
          yazilan.push(isaret === null ? saglam(sayan, -n) : bekler(sayan, -n));
          yazi.push(`${sayan}:${isaret === null ? '' : '?'}-${n}`);
        } else if (tur === 8 && !model.katilmis.has(emir)) {
          const enCok = model.duran(adim, emir).length + (adim === 10 ? 0 : model.duran(once).length);
          if (enCok === 0 || (adim !== 10 && kollar[emir]?.[0] !== sayan && !yazilan.some((y) => Array.isArray(y) && y.some((s) => s.isEmriId % 100 === once && model.sureni(emri(s.isEmriId)) === emir)))) continue;
          const n = 1 + r(Math.min(2, enCok));
          if (adim !== 10 && n > model.duran(once, emir).length + model.duran(adim, emir).length) asan.add(`${emir}/${once}`);
          yazilan.push(hurda(sayan, n));
          model.hurda(sayan, n);
          yazi.push(`${sayan}:h${n}`);
        } else if (tur === 9 && !model.katilmis.has(emir) && model.hurdadaki(adim).some((p) => p.katlar.at(-1)!.sayan === sayan)) {
          yazilan.push(hurda(sayan, -1));
          model.hurdaGeri(sayan);
          yazi.push(`${sayan}:h-1`);
        } else if (tur === 10 && adim !== adimlar.at(-1) && model.ayrilabilen(sayan) > 0) {
          const n = 1 + r(model.ayrilabilen(sayan)), no = ayrilmalar.size + 1, isaret = `${sayan}:${no}`;
          ayrilmalar.set(isaret, no);
          yazilan.push(ayir(sayan, no, n));
          model.ayir(sayan, n, isaret);
          yazi.push(`${sayan}:ayir${no}x${n}`);
        } else if (tur === 11 && ayrilmalar.size > 0) {
          const [isaret, no] = [...ayrilmalar][r(ayrilmalar.size)]!, bekleyen = model.bekleyeni(isaret);
          if (bekleyen === 0) continue;
          const n = 1 + r(bekleyen), red = r(2) === 0;
          yazilan.push(karar(Number(isaret.split(':')[0]), n, red ? 'red' : 'saglam', no));
          model.kapat(isaret, red, n);
          yazi.push(`${isaret}:${red ? 'ret' : 'onay'}${n}`);
        } else continue;
        if (Array.isArray(yazilan.at(-1))) model.kollaraAyir();
        const g = kur(rota(adimlar, ...ayrilan), kollar, ...yazilan), ileti = `tohum ${tohum}: ${JSON.stringify(ayrilan)} ${yazi.join(' ')}`;
        assert.equal(hepsi(g, ...adimlar), model.ozet(), ileti);
        const son = adimlar.at(-1)!, sondaki = (l: readonly { hal: GecisHali; adet: number }[]): string => HALLER.map((h) => l.reduce((t, x) => (x.hal === h ? t + x.adet : t), 0)).join(',');
        assert.equal(sondaki(g.sayilanlar(son)), model.ozet(model.duran(son).filter((p) => p.katlar.at(-1)!.sayan === son)).split(' | ').at(-1), `${ileti}; ana işin saydığı`);
      }
    }
  });
  test('sıra dışı girilen, adım atlayan, geri alınan sayımlarda bekleyen kaybolmaz: ret, o adımın o emirdeki bekleyeni kadar parçayı kırmızı yapar', () => {
    for (let tohum = 1; tohum <= 300; tohum += 1) {
      const r = ureteci(tohum), adimlar = [10, 20, 30, 40].slice(0, 3 + r(2)), ayrilan: Ayrilan[] = [{ op: [20, 30][r(2)]!, kol: A, adet: 1 + r(6) }];
      const kolunki = adimlar.filter((x) => x >= ayrilan[0]!.op).map((x) => A * 100 + x), idler = [...adimlar, ...kolunki], yazilan: Yazilan[] = [], yazi: string[] = [];
      const sayac = new Map(idler.map((a) => [a, { saglam: 0, bekleyen: 0 }]));
      let katildi = false;
      for (let i = 0; i < 14; i += 1) {
        const sayan = idler[r(idler.length)]!, s = sayac.get(sayan)!, tur = r(9), alan = tur % 2 === 0 ? 'bekleyen' : 'saglam', n = 1 + r(5), y = alan === 'bekleyen' ? bekler : saglam;
        if (tur === 8 && !katildi && i > 3) { katildi = true; yazilan.push(katil(A)); yazi.push('katıldı'); }
        else if (tur < 5 && !(katildi && sayan > 100)) { yazilan.push(y(sayan, n)); s[alan] += n; yazi.push(`${sayan}:${alan}+${n}`); }
        else if (tur < 7 && s[alan] >= n && !(katildi && sayan > 100)) { yazilan.push(y(sayan, -n)); s[alan] -= n; yazi.push(`${sayan}:${alan}-${n}`); }
        else if (tur === 7 && s.bekleyen > 0) { yazilan.push(karar(sayan, s.bekleyen, 'saglam')); s.saglam += s.bekleyen; s.bekleyen = 0; yazi.push(`${sayan}:onay`); }
        else continue;
        for (const id of idler) {
          const g = kur(rota(adimlar, ...ayrilan), { [A]: kolunki }, ...yazilan);
          g.kararVer(id, true);
          assert.equal(g.yerler().reduce((t, x) => (x.hal === 'red' ? t + x.adet : t), 0), sayac.get(id)!.bekleyen, `tohum ${tohum}: ${JSON.stringify(ayrilan)} ${yazi.join(' ')}; ${id}'un reddi`);
        }
      }
    }
  });
});
