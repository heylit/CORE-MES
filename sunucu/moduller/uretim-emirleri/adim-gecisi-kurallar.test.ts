import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { AdimGecisi, type DonenParca, type GecisAdimi, type GecisHali, type GecisOnculu, type GecisSayimi, type HalAdetleri, hataliyaCikan, type SayilanParca } from './adim-gecisi-kurallar.ts';

// 5401: parçanın geçtiği adımların kararları. Adımlar 10, 20, 30 diye numaralıdır; sayaç biçimi [serbest, bekleyen, red].
const oncul = (id: number, ek: Partial<GecisOnculu> = {}): GecisOnculu => ({ id, oran: 1, cikan: 0, giren: 0, ...ek });
const duz = (...idler: number[]): GecisAdimi[] => idler.map((id, i) => ({ id, onculler: i === 0 ? [] : [oncul(idler[i - 1]!)] }));
const satir = (isEmriId: number, tur: GecisSayimi['tur'], adet: number, ek: Partial<GecisSayimi> = {}): GecisSayimi => ({ isEmriId, tur, adet, kart: null, karar: false, ayirmaId: null, ...ek });
const saglam = (adim: number, n: number, kart: number | null = null) => [satir(adim, 'saglam', n, { kart })];
const bekler = (adim: number, n: number, kart: number | null = null) => [satir(adim, 'karar_bekliyor', n, { kart })];
const hurda = (adim: number, n: number) => [satir(adim, 'hurda', n)];
const karar = (adim: number, n: number, sonuc: 'saglam' | 'red', kart: number | null = null) => [satir(adim, 'karar_bekliyor', -n, { karar: true, kart }), satir(adim, sonuc, n, { karar: true, kart })];
const ayrilanKarari = (adim: number, ayirmaId: number, n: number, sonuc: 'saglam' | 'red', kart: number | null = null) =>
  [satir(adim, 'karar_bekliyor', -n, { karar: true, ayirmaId, kart }), satir(adim, sonuc, n, { karar: true, ayirmaId, kart })];
const ayir = (adim: number, ayirmaId: number, n: number, kart: number | null = null) =>
  [satir(adim, 'saglam', -n, { karar: true, ayirmaId, kart }), satir(adim, 'karar_bekliyor', n, { ayirmaId, kart })];
const HALLER: GecisHali[] = ['serbest', 'bekleyen', 'red'];
const yer = (g: AdimGecisi, adim: number, kart?: number | null): string =>
  HALLER.map((h) => g.yerler().filter((y) => y.adim === adim && y.hal === h && (kart === undefined || y.kart === kart)).reduce((t, y) => t + y.adet, 0)).join(',');
const hepsi = (g: AdimGecisi, ...adimlar: number[]): string => adimlar.map((a) => yer(g, a)).join(' | ');
const kur = (adimlar: GecisAdimi[], ...satirlar: GecisSayimi[][]) => new AdimGecisi(adimlar, satirlar.flat());

describe('ölçümle ayrılıp hatalı çıkan (5630)', () => {
  const cikis = (adim: number, ayirmaId: number | null, n: number) => [satir(adim, 'karar_bekliyor', -n, { karar: true, ayirmaId })];
  test('yalnız eşi olmayan karar satırı sayılır, adım başına toplanır', () => {
    const satirlar = [saglam(20, 9), ayir(20, 7, 6), ayrilanKarari(20, 7, 1, 'saglam'), cikis(20, 7, 2), cikis(20, 7, 3), ayir(30, 8, 1), cikis(30, 8, 1), karar(10, 4, 'red'), cikis(10, null, 2)].flat();
    assert.deepEqual([...hataliyaCikan(satirlar, () => 1)], [[20, 5], [30, 1]]);
  });
  test('kararını bekleyen ve geri alınan ayırma çıkmış sayılmaz', () => {
    assert.deepEqual([...hataliyaCikan([saglam(20, 9), ayir(20, 7, 6), [satir(20, 'karar_bekliyor', -2, { ayirmaId: 7 })]].flat(), () => 1)], []);
  });
});

describe('adımdan geçiş: iki kararın parçası (5401)', () => {
  const IKI = duz(10, 20);
  test('G1, G6: karar beklerken sonraki adıma geçmiş parça kararı orada alır', () => {
    const once = [bekler(10, 4), saglam(20, 3)];
    assert.equal(hepsi(kur(IKI, ...once), 10, 20), '0,1,0 | 0,3,0');
    assert.equal(hepsi(kur(IKI, ...once, karar(10, 4, 'red')), 10, 20), '0,0,1 | 0,0,3');
    assert.equal(hepsi(kur(IKI, ...once, karar(10, 4, 'saglam')), 10, 20), '1,0,0 | 3,0,0');
  });
  test('G2, G3, G4: iki adım da karar ister; biri reddederse kırmızı, biri beklerse bekler, ikisi onaylayınca serbest', () => {
    const once = [bekler(10, 4), bekler(20, 3)];
    assert.equal(hepsi(kur(IKI, ...once, karar(10, 4, 'red'), karar(20, 3, 'saglam')), 10, 20), '0,0,1 | 0,0,3');
    assert.equal(hepsi(kur(IKI, ...once, karar(20, 3, 'saglam')), 10, 20), '0,1,0 | 0,3,0');
    assert.equal(hepsi(kur(IKI, ...once, karar(20, 3, 'saglam'), karar(10, 4, 'red')), 10, 20), '0,0,1 | 0,0,3');
    assert.equal(hepsi(kur(IKI, ...once, karar(20, 3, 'saglam'), karar(10, 4, 'saglam')), 10, 20), '1,0,0 | 3,0,0');
    assert.equal(hepsi(kur(IKI, ...once, karar(10, 4, 'saglam')), 10, 20), '1,0,0 | 0,3,0');
    assert.equal(hepsi(kur(IKI, ...once, karar(10, 4, 'saglam'), karar(20, 3, 'red')), 10, 20), '1,0,0 | 0,0,3');
  });
  test('G5: sağlam parça önce ilerler; kalanı bekleyendendir', () => {
    const once = [saglam(10, 3), bekler(10, 4), saglam(20, 5)];
    assert.equal(hepsi(kur(IKI, ...once), 10, 20), '0,2,0 | 3,2,0');
    assert.equal(hepsi(kur(IKI, ...once, karar(10, 4, 'red')), 10, 20), '0,0,2 | 3,0,2');
    assert.equal(hepsi(kur(IKI, ...once, karar(10, 4, 'saglam')), 10, 20), '2,0,0 | 5,0,0');
  });
  test('G5c, G7: ret sayımdan önce verilmişse parça ürüne kırmızı girer; arada sayılan adım değiştirmez', () => {
    assert.equal(hepsi(kur(IKI, saglam(10, 3), bekler(10, 4), karar(10, 4, 'red'), saglam(20, 5)), 10, 20), '0,0,2 | 3,0,2');
    assert.equal(hepsi(kur(duz(10, 20, 30), bekler(10, 4), saglam(20, 3), karar(10, 4, 'red'), saglam(30, 3)), 10, 20, 30), '0,0,1 | 0,0,0 | 0,0,3');
  });
  test('G8, G8b, G9: yeni sağlam reddedilenden önce sayılır; azaltınca önce sağlam döner, reddedilen yeniden sayılınca kırmızıdır', () => {
    const UC = duz(10, 20, 30), once = [bekler(10, 4), saglam(20, 3), karar(10, 4, 'red'), saglam(30, 3), saglam(10, 5), saglam(20, 6)];
    assert.equal(hepsi(kur(UC, ...once, saglam(30, 5)), 30), '5,0,3');
    assert.equal(hepsi(kur(UC, ...once, saglam(30, 6)), 30), '5,0,4');
    assert.equal(hepsi(kur(UC, ...once, saglam(30, 6), saglam(30, -2)), 20, 30), '2,0,0 | 3,0,4');
    assert.equal(hepsi(kur(UC, bekler(10, 4), saglam(20, 3), karar(10, 4, 'red'), saglam(30, 3), saglam(30, -2)), 30), '0,0,1');
    assert.equal(hepsi(kur(UC, bekler(10, 4), saglam(20, 3), karar(10, 4, 'red'), saglam(30, 3), saglam(30, -2), saglam(30, 2)), 30), '0,0,3');
  });
  test('G22, G23, G24: önceden onaylanmış parça iki retten de etkilenmez; hurda önce sağlamdan', () => {
    const once = [bekler(10, 5), karar(10, 5, 'saglam'), bekler(20, 5), karar(20, 5, 'saglam'), bekler(10, 4)];
    assert.equal(hepsi(kur(IKI, ...once, bekler(20, 3), karar(20, 3, 'red'), karar(10, 4, 'red')), 10, 20), '0,0,1 | 5,0,3');
    assert.equal(hepsi(kur(IKI, ...once, bekler(20, 3), karar(10, 4, 'red'), karar(20, 3, 'red')), 10, 20), '0,0,1 | 5,0,3');
    assert.equal(hepsi(kur(IKI, ...once, saglam(20, 2), hurda(20, 1), karar(10, 4, 'red')), 10, 20), '0,0,1 | 5,0,2');
  });
  test('G27: kartlı sayım kendi kartının parçasını alır', () => {
    const g = kur(IKI, bekler(10, 4, 1), karar(10, 4, 'red', 1), saglam(10, 5, 2), saglam(20, 3, 1), saglam(20, 5, 2));
    assert.equal(yer(g, 20, 1), '0,0,3');
    assert.equal(yer(g, 20, 2), '5,0,0');
  });
  test('G28: üç adımda önce bekleyen kararın parçası ileridedir; aradaki adımın onayı onu serbest bırakmaz', () => {
    const UC = duz(10, 20, 30), once = [saglam(10, 3), bekler(10, 4), bekler(20, 5), saglam(30, 2)];
    assert.equal(hepsi(kur(UC, ...once, karar(20, 5, 'saglam')), 10, 20, 30), '0,2,0 | 3,0,0 | 0,2,0');
    assert.equal(hepsi(kur(UC, ...once, karar(20, 5, 'saglam'), karar(10, 4, 'red')), 10, 20, 30), '0,0,2 | 3,0,0 | 0,0,2');
  });
  test('G29: aynı adımın ikinci kararı ilk retle kırmızı kalana işlemez', () => {
    const g = kur(IKI, bekler(10, 4), saglam(20, 3), karar(10, 4, 'red'), bekler(10, 5), saglam(20, 4), karar(10, 5, 'saglam'));
    assert.equal(hepsi(g, 10, 20), '1,0,1 | 4,0,3');
  });
  test('G30: ölçümle ayrılan, ilk parça onayıyla serbest kalmaz; kendi kararıyla çözülür', () => {
    const once = [saglam(10, 2), ayir(10, 7, 2), bekler(10, 2), saglam(20, 4), karar(10, 2, 'saglam')];
    assert.equal(hepsi(kur(IKI, ...once), 20), '2,2,0');
    assert.equal(hepsi(kur(IKI, ...once, ayrilanKarari(10, 7, 2, 'saglam')), 20), '4,0,0');
    assert.equal(hepsi(kur(IKI, ...once, ayrilanKarari(10, 7, 2, 'red')), 20), '2,0,2');
  });
  test('G38: önceki adımın sonradan girilen sayımı, ileride duran fazlanındır', () => {
    assert.equal(hepsi(kur(IKI, saglam(20, 3)), 10, 20), '0,0,0 | 3,0,0', 'önceki adım sayılmadan bugünkü gibi serbest');
    assert.equal(hepsi(kur(IKI, saglam(20, 3), bekler(10, 4)), 10, 20), '0,1,0 | 0,3,0');
    assert.equal(hepsi(kur(IKI, saglam(20, 3), bekler(10, 4), karar(10, 4, 'red')), 10, 20), '0,0,1 | 0,0,3');
    assert.equal(hepsi(kur(duz(10, 20, 30), saglam(30, 3), bekler(10, 4)), 10, 20, 30), '0,1,0 | 0,0,0 | 0,3,0', 'arada hiç sayılmamış adım varken');
    const ikinci = kur(IKI, bekler(10, 4), saglam(20, 6), karar(10, 4, 'saglam'), bekler(10, 2));
    assert.equal(hepsi(ikinci, 10, 20), '0,0,0 | 4,2,0', 'karardan sonra girilen, o kararla çözülmez');
  });
  test('G39: önceki adımı aşan sayım serbesttir', () => {
    assert.equal(hepsi(kur(IKI, bekler(10, 4), saglam(20, 6), karar(10, 4, 'red')), 10, 20), '0,0,0 | 2,0,4');
  });
  test('önceki adımın sayısı, parçası ilerledikten sonra azaltılınca ileridekinin fazlası serbesttir', () => {
    assert.equal(hepsi(kur(IKI, bekler(10, 4), saglam(20, 4), bekler(10, -2)), 10, 20), '0,0,0 | 2,2,0');
  });
  test('kartlar arası nakil bekleyeni taşır; bekleyen kaybolmaz', () => {
    const nakil = [satir(10, 'karar_bekliyor', -4, { karar: true, kart: null }), satir(10, 'karar_bekliyor', 4, { karar: true, kart: 1 })];
    const g = kur(IKI, bekler(10, 4), nakil, karar(10, 4, 'red', 1));
    assert.equal(yer(g, 10, 1), '0,0,4');
  });
  test('hatalı kaydına geçen ayrılmış parça adımdan çıkar', () => {
    const g = kur(IKI, saglam(10, 5), ayir(10, 7, 2), [satir(10, 'karar_bekliyor', -2, { karar: true, ayirmaId: 7 })], saglam(20, 4));
    assert.equal(hepsi(g, 10, 20), '0,0,0 | 4,0,0', 'kalan 3 sağlam ilerler, dördüncü fazladır');
  });
  test('ilk adımın hurdası ham maddeden çıkar: sayılmış parça, bekleyen de sağlam da yerinde kalır (5487)', () => {
    assert.equal(hepsi(kur(IKI, bekler(10, 1), hurda(10, 1), saglam(10, 18), saglam(20, 19)), 10, 20), '0,0,0 | 18,1,0', 'bekleyen hurdaya gitmiş sayılmaz');
    assert.equal(hepsi(kur(IKI, saglam(10, 16), hurda(10, 1), bekler(10, 4), saglam(20, 16)), 10, 20), '0,4,0 | 16,0,0', 'sağlamın yerine bekleyen geçmez');
    assert.equal(hepsi(kur(IKI, bekler(10, 3), hurda(10, 1), bekler(20, 2), karar(20, 2, 'saglam')), 10, 20), '0,1,0 | 0,2,0', 'sonraki adımın onayı önceki kararı kapatmaz');
    assert.equal(hepsi(kur(IKI, saglam(10, 3), hurda(10, 1), hurda(10, -1)), 10, 20), '3,0,0 | 0,0,0');
    assert.equal(hepsi(kur(IKI, saglam(10, 3), hurda(10, 1), saglam(10, -1)), 10, 20), '2,0,0 | 0,0,0');
  });
  test('hurda önce gelenden, gelen yoksa adımın saydığından çıkar; sayısı sonradan azaltılınca ikinci kez düşmez', () => {
    assert.equal(hepsi(kur(IKI, saglam(10, 5), saglam(20, 3), hurda(20, 1)), 10, 20), '1,0,0 | 3,0,0');
    assert.equal(hepsi(kur(IKI, saglam(10, 3), saglam(20, 3), hurda(20, 1)), 10, 20), '0,0,0 | 2,0,0');
    assert.equal(hepsi(kur(IKI, saglam(10, 3), saglam(20, 3), hurda(20, 1), saglam(20, -1)), 10, 20), '0,0,0 | 2,0,0');
    assert.equal(hepsi(kur(IKI, saglam(10, 3), saglam(20, 3), hurda(20, 1), hurda(20, -1)), 10, 20), '0,0,0 | 3,0,0');
    assert.equal(hepsi(kur(IKI, saglam(10, 1), bekler(10, 1), hurda(20, 2), hurda(20, -1)), 10), '0,1,0', 'hangisinin hurda olduğu bilinmez: bekleyen döner');
  });
});

describe('adımdan geçiş: kol, birleşme, çarpan (5401)', () => {
  test('G17: kola sağlam ayrılır; ana işin sonraki adımı bekleyeni sayar', () => {
    const adimlar: GecisAdimi[] = [{ id: 10, onculler: [] }, { id: 20, onculler: [oncul(10, { cikan: 3 })] }];
    assert.equal(hepsi(kur(adimlar, saglam(10, 3), bekler(10, 4), saglam(20, 2), karar(10, 4, 'red')), 10, 20), '0,0,2 | 0,0,2');
  });
  test('kola ayrılan, sonradan sayılmış olsa da sağlamdır; sağlam yetmezse bekleyendendir, reddedilen ayrılmaz', () => {
    const adimlar: GecisAdimi[] = [{ id: 10, onculler: [] }, { id: 20, onculler: [oncul(10, { cikan: 3 })] }];
    assert.equal(hepsi(kur(adimlar, bekler(10, 4), saglam(10, 3), saglam(20, 2), karar(10, 4, 'red')), 10, 20), '0,0,2 | 0,0,2');
    assert.equal(hepsi(kur(adimlar, bekler(10, 4), saglam(10, 1)), 10), '0,2,0');
    assert.equal(hepsi(kur(adimlar, bekler(10, 4), saglam(10, 1), karar(10, 4, 'red')), 10), '0,0,4');
  });
  test('katılan kolun parçası, işin kendi parçası bitince gelir ve bu işin kararını beklemez', () => {
    const adimlar: GecisAdimi[] = [{ id: 10, onculler: [] }, { id: 20, onculler: [oncul(10, { giren: 5 })] }];
    assert.equal(hepsi(kur(adimlar, bekler(10, 4), saglam(20, 6), karar(10, 4, 'red')), 10, 20), '0,0,0 | 2,0,4');
    assert.equal(hepsi(kur(adimlar, bekler(10, 4), saglam(20, 6), saglam(20, -2), karar(10, 4, 'red')), 10, 20), '0,0,0 | 0,0,4', 'azaltınca önce serbest döner');
    assert.equal(hepsi(kur(adimlar, bekler(10, 4), saglam(20, 6), saglam(20, -2), saglam(20, 3), karar(10, 4, 'red')), 10, 20), '0,0,0 | 3,0,4', 'dönen kol parçası yeniden sayılır');
  });
  const birlesme = (o1: number, o2: number): GecisAdimi[] => [
    { id: 10, onculler: [] }, { id: 20, onculler: [] }, { id: 30, onculler: [oncul(10, { oran: o1 }), oncul(20, { oran: o2 })] },
  ];
  test('G40: birleşmede iki dalın bekleyeni ayrı ürünlere düşer', () => {
    const once = [bekler(10, 3), saglam(10, 2), bekler(20, 2), saglam(20, 3), saglam(30, 5)];
    assert.equal(hepsi(kur(birlesme(1, 1), ...once), 30), '0,5,0');
    assert.equal(hepsi(kur(birlesme(1, 1), ...once, karar(10, 3, 'saglam')), 30), '3,2,0');
    assert.equal(hepsi(kur(birlesme(1, 1), ...once, karar(10, 3, 'red')), 30), '0,2,3');
  });
  test('bir ürüne iki parça giren dalda bekleyen her parça ayrı ürünü bekletir', () => {
    assert.equal(hepsi(kur(birlesme(2, 1), saglam(10, 7), bekler(10, 3), saglam(20, 5), saglam(30, 5)), 30), '2,3,0');
    assert.equal(hepsi(kur(birlesme(2, 1), bekler(10, 3), saglam(20, 1), saglam(30, 1), saglam(30, -1)), 10, 20), '0,3,0 | 1,0,0', 'azaltınca parçalar geldikleri dala döner');
  });
  test('bir parçadan iki adet çıkan adımda ikisi de bekler', () => {
    const adimlar: GecisAdimi[] = [{ id: 10, onculler: [] }, { id: 20, onculler: [oncul(10, { oran: 0.5 })] }];
    assert.equal(hepsi(kur(adimlar, saglam(10, 1), bekler(10, 1), saglam(20, 4)), 10, 20), '0,0,0 | 2,2,0');
  });
});

describe('adımdan geçiş: stokla uzlaştırma (5401)', () => {
  test('G37: sağlam yerinde kalmış, bekleyen teslim edilmişse ileridekinin beklediği karar odur', () => {
    const g = kur(duz(10, 20), saglam(10, 5), bekler(10, 4), bekler(20, 3));
    assert.equal(hepsi(g, 10, 20), '2,4,0 | 0,3,0');
    g.uzlastir([{ adimlar: [10], serbest: 5, bekleyen: 1, red: 0, eksi: 0, tekKalitede: 0, net: 0, atlananNet: 0 }]);
    assert.equal(hepsi(g, 10, 20), '5,1,0 | 0,3,0');
    g.kararVer(20, false);
    assert.equal(hepsi(g, 10, 20), '5,1,0 | 0,3,0', 'OP 20 onayı OP 10 kararının yerine geçmez');
    g.kararVer(10, true);
    assert.equal(hepsi(g, 10, 20), '5,0,1 | 0,0,3');
  });
  test('G12: önceki adımda bekleyen elle düşülmüş, sağlam da yoksa ileridekine yüklenmez', () => {
    const g = kur(duz(10, 20), saglam(10, 2), bekler(20, 2), bekler(10, 4), saglam(20, 1));
    g.uzlastir([{ adimlar: [10], serbest: 0, bekleyen: 1, red: 0, eksi: 0, tekKalitede: 0, net: 0, atlananNet: 0 }]);
    g.kararVer(10, true);
    assert.equal(yer(g, 20), '0,2,1');
  });
  test('G29 stok sırasıyla: eski kırmızı yeni bekleyenden önce ilerlemişse kırmızı ileridedir', () => {
    const g = kur(duz(10, 20), bekler(10, 4), saglam(20, 3), karar(10, 4, 'red'), bekler(10, 5), saglam(20, 4));
    assert.equal(hepsi(g, 10, 20), '0,1,1 | 0,4,3');
    g.uzlastir([{ adimlar: [10], serbest: 0, bekleyen: 2, red: 0, eksi: 0, tekKalitede: 0, net: 0, atlananNet: 0 }]);
    g.kararVer(10, false);
    assert.equal(hepsi(g, 10, 20), '2,0,0 | 3,0,4');
  });
  const DURAN = { serbest: 0, bekleyen: 0, red: 0, eksi: 0, tekKalitede: 0, net: 0, atlananNet: 0 };
  const uzlasan = (g: AdimGecisi, ...stok: (Partial<typeof DURAN> & { adimlar: number[] })[]): AdimGecisi => { g.uzlastir(stok.map((s) => ({ ...DURAN, ...s }))); return g; };
  test('hurdaya hangi parçanın çıktığını da stok söyler: sayımda ya da önceki adımda', () => {
    // Hesap önce sağlamın hurdaya çıktığını varsayar; istasyonda ilk teslim alınan bekleyen parça çıkmıştır.
    const once = [bekler(10, 1), saglam(10, 1), hurda(20, 1), saglam(20, 1)];
    assert.equal(hepsi(kur(duz(10, 20), ...once), 20), '0,1,0');
    assert.equal(hepsi(uzlasan(kur(duz(10, 20), ...once), { adimlar: [10] }, { adimlar: [20], serbest: 1 }), 20), '1,0,0');
    const g = uzlasan(kur(duz(10, 20, 30), ...once, saglam(30, 1)), { adimlar: [10] }, { adimlar: [20] }, { adimlar: [30], serbest: 1 });
    assert.equal(hepsi(g, 20, 30), '0,0,0 | 1,0,0');
    g.kararVer(10, true);
    assert.equal(hepsi(g, 20, 30), '0,0,0 | 1,0,0', 'reddedilen hurdaya çıkandır');
  });
  test('başka işin parçası sayılmışsa işin bekleyeni yerinde kalır, ilerdeki parça bu işin kararını beklemez', () => {
    // OP 20'nin aldığı 3 parça ortak yerdeki öteki işindir: işin serbesti -3, bekleyeninin dördü de yerindedir.
    assert.equal(hepsi(uzlasan(kur(duz(10, 20), bekler(10, 4), saglam(20, 3)), { adimlar: [10], serbest: -3, bekleyen: 4 }), 10, 20), '0,4,0 | 3,0,0');
  });
  test('G36: teslim alınmadan sayılan parça yerinde görünse de ilerlemiştir', () => {
    const once = [bekler(10, 4), saglam(20, 3)];
    assert.equal(hepsi(uzlasan(kur(duz(10, 20), ...once), { adimlar: [10], serbest: -3, bekleyen: 4, eksi: 3 }), 10, 20), '0,1,0 | 0,3,0');
    // Eksinin biri işindir, ikisi başka işin parçasıyla karşılanmıştır.
    assert.equal(hepsi(uzlasan(kur(duz(10, 20), ...once), { adimlar: [10], serbest: -3, bekleyen: 4, eksi: 1 }), 10, 20), '0,3,0 | 2,1,0');
  });
  test('tek kalitede yazılmış eski sayımın sağlamı bekleyen sayılmaz', () => {
    const g = uzlasan(kur(duz(10, 20), saglam(10, 3), bekler(10, 4), saglam(20, 5)), { adimlar: [10], bekleyen: 2 }, { adimlar: [20], bekleyen: 5, tekKalitede: 5 });
    assert.equal(hepsi(g, 10, 20), '0,2,0 | 3,2,0');
    assert.deepEqual(g.yerler().filter((y) => y.adim === 20).map((y) => [y.hal, y.adet, y.birlikte]).sort(), [['bekleyen', 2, false], ['serbest', 3, true]]);
  });
  test('statüsü ortak adımlar stokta tek yerdir', () => {
    // OP 15 rework adımıdır, parçası OP 10'unkiyle aynı satırda durur. Bekleyen OP 20'ye geçmiş, sağlam ikisi geride kalmıştır.
    const g = uzlasan(kur(duz(10, 15, 20), saglam(10, 2), bekler(10, 2), saglam(15, 3), saglam(20, 2)), { adimlar: [10, 15], serbest: 2 }, { adimlar: [20], bekleyen: 2 });
    assert.deepEqual([yer(g, 20), ['serbest', 'bekleyen', 'red'].map((h) => g.yerler().filter((y) => y.adim < 20 && y.hal === h).reduce((t, y) => t + y.adet, 0))], ['0,2,0', [2, 0, 0]]);
  });
  // OP 20 fasondur ya da hiç sayılmamıştır: hesapta yoktur, stokta hâli eksiye iner.
  const ATLANAN: GecisAdimi[] = [{ id: 10, onculler: [] }, { id: 30, onculler: [oncul(10, { atlanan: [20] })] }];
  test('ara adımı sayılmadan ilerlemiş parça yerinden düşülmez: karar durduğu yerde de sayıldığı yerde de işler', () => {
    const once = [saglam(10, 3), bekler(10, 2), saglam(30, 5)], stok = [{ adimlar: [10], serbest: 3, bekleyen: 2, net: 5, atlananNet: -5 }, { adimlar: [30], serbest: 3, bekleyen: 2, net: 5 }];
    for (const [red, sonra] of [[true, '3,0,2 | 3,0,2'], [false, '5,0,0 | 5,0,0']] as const) {
      const g = uzlasan(kur(ATLANAN, ...once), ...stok);
      assert.equal(hepsi(g, 10, 30), '3,2,0 | 3,2,0');
      g.kararVer(10, red);
      assert.equal(hepsi(g, 10, 30), sonra);
    }
    // Ret önce verilmişse yerinde duran da kırmızıdır.
    assert.equal(hepsi(uzlasan(kur(ATLANAN, ...once, karar(10, 2, 'red')), { ...stok[0]!, bekleyen: 0, red: 2 }, { ...stok[1]!, bekleyen: 0, red: 2 }), 10, 30), '3,0,2 | 3,0,2');
    // Son adımda hurdaya çıkan da yerinde duruyor görünür.
    assert.equal(hepsi(uzlasan(kur(ATLANAN, bekler(10, 2), hurda(30, 1), saglam(30, 1)), { adimlar: [10], bekleyen: 2, net: 2, atlananNet: -2 }, { adimlar: [30], bekleyen: 1, net: 1 }), 10, 30), '0,2,0 | 0,1,0');
  });
  test('ara adım eksik sayılmışsa yalnız sayılmadan ilerleyen kadarı iki yerdedir', () => {
    // OP 20'de 1 sayıldı, OP 30'da 4: üçü OP 10'dan düşülmedi, OP 20'nin yeri -3'te.
    const g = uzlasan(kur(duz(10, 20, 30), bekler(10, 4), saglam(20, 1), saglam(30, 4)), { adimlar: [10], bekleyen: 3, net: 3 }, { adimlar: [20], serbest: -3, eksi: 3, net: -3 }, { adimlar: [30], bekleyen: 4, net: 4 });
    assert.equal(hepsi(g, 10, 20, 30), '0,3,0 | 0,0,0 | 0,4,0');
    g.kararVer(10, true);
    assert.equal(hepsi(g, 10, 20, 30), '0,0,3 | 0,0,0 | 0,0,4');
  });
  test('sayılmadan geçilen her adımın parçası bir önceki sayılan yerde durur; daha öncekinde aranmaz', () => {
    // OP 30 hiç sayılmadı.
    const rota: GecisAdimi[] = [...duz(10, 20), { id: 40, onculler: [oncul(20, { atlanan: [30] })] }], sonu = { adimlar: [40], bekleyen: 4, net: 4 };
    const tam = [bekler(10, 4), saglam(20, 4), saglam(40, 4)], op20 = { adimlar: [20], bekleyen: 4, net: 4, atlananNet: -4 };
    assert.equal(hepsi(uzlasan(kur(rota, ...tam), { adimlar: [10] }, op20, sonu), 10, 20, 40), '0,0,0 | 0,4,0 | 0,4,0');
    // OP 10'daki 1 bekleyen elle eklenmiştir: ilerlemiş dördün hiçbiri değildir.
    assert.equal(hepsi(uzlasan(kur(rota, ...tam), { adimlar: [10], bekleyen: 1, net: 1 }, op20, sonu), 10, 20, 40), '0,0,0 | 0,4,0 | 0,4,0');
    // OP 20 de eksik sayılmış: 1'i orada, 3'ü OP 10'da durur.
    assert.equal(hepsi(uzlasan(kur(rota, bekler(10, 4), saglam(20, 1), saglam(40, 4)), { adimlar: [10], bekleyen: 3, net: 3 }, { adimlar: [20], bekleyen: 1, net: 1, atlananNet: -4 }, sonu), 10, 20, 40), '0,3,0 | 0,1,0 | 0,4,0');
  });
  test('işin hareketlerinde fazlası yoksa duran parça başka işin yerine kalmıştır, iki yerde sayılmaz', () => {
    const once = [bekler(10, 4), saglam(30, 3)];
    assert.equal(hepsi(uzlasan(kur(ATLANAN, ...once), { adimlar: [10], serbest: -3, bekleyen: 4, net: 1 }, { adimlar: [30], serbest: 3, net: 3 }), 10, 30), '0,4,0 | 3,0,0');
    // Ara adımın yeri eksiye inmemişse fazla parça elle eklenmiştir.
    assert.equal(hepsi(uzlasan(kur(ATLANAN, ...once), { adimlar: [10], bekleyen: 4, net: 4 }, { adimlar: [30], bekleyen: 3, net: 3 }), 10, 30), '0,1,0 | 0,3,0');
  });
  test('stok aynıysa hiçbir şey değişmez; eksik kalan hâl uydurulmaz', () => {
    const g = kur(duz(10, 20), saglam(10, 3), bekler(10, 4), saglam(20, 5));
    g.uzlastir([{ adimlar: [10], serbest: 0, bekleyen: 2, red: 0, eksi: 0, tekKalitede: 0, net: 0, atlananNet: 0 }]);
    g.uzlastir([{ adimlar: [10], serbest: 0, bekleyen: 0, red: 0, eksi: 0, tekKalitede: 0, net: 0, atlananNet: 0 }]);
    assert.equal(hepsi(g, 10, 20), '0,2,0 | 3,2,0');
  });
});

// Aynı kuralın parça parça yazılmış hâli: her parça tek tek tutulur, gruplama yoktur.
interface Kat { adim: number; kart: number | null; bekler: string | null; red: string | null; birlikte: string }
interface Parca { katlar: Kat[]; yer: string }
class Model {
  parcalar: Parca[] = [];
  private readonly adimlar: number[];
  private readonly karar = new Map<number, { sira: number; verildi: boolean }>();
  constructor(adimlar: number[]) { this.adimlar = adimlar; }
  private yazi(p: Parca, enCok = Infinity): string {
    return p.katlar.filter((k) => k.adim <= enCok).reduce((ic, k) => `${k.adim}/${String(k.kart)}/${k.bekler ?? ''}/${k.red ?? ''}/${k.birlikte}(${ic === '' ? '' : `1*${ic}`})`, '');
  }
  private bekledigi(p: Parca, enCok = Infinity): string[] { return p.katlar.flatMap((k) => (k.adim <= enCok && k.bekler !== null ? [k.bekler] : [])); }
  hal(p: Parca, enCok = Infinity): number { return p.katlar.some((k) => k.adim <= enCok && k.red !== null) ? 2 : this.bekledigi(p, enCok).length > 0 ? 1 : 0; }
  private sirala(l: Parca[], olcu: (p: Parca) => number[]): Parca[] {
    return l.map((p) => ({ p, o: olcu(p), y: this.yazi(p) })).sort((a, b) => a.o.reduce((f, x, i) => (f !== 0 ? f : x - b.o[i]!), 0) || (a.y < b.y ? -1 : a.y > b.y ? 1 : 0)).map((x) => x.p);
  }
  private alma(kart: number | null) {
    return (p: Parca): number[] => {
      const k = p.katlar.at(-1)!, b = this.hal(p) === 1 ? this.bekledigi(p) : [];
      return [kart === null || k.kart === kart ? 0 : k.kart === null ? 1 : 2, this.hal(p), Math.min(this.adimlar.length, ...b.map((x) => this.adimlar.indexOf(Number(/^\d+/.exec(x)![0])))), -b.length];
    };
  }
  duran(adim: number): Parca[] { return this.parcalar.filter((p) => p.yer === `d${adim}`); }
  private onceki(adim: number): number { return this.adimlar[this.adimlar.indexOf(adim) - 1] ?? 0; }
  isaret(adim: number, yeni: boolean): string {
    const t = this.karar.get(adim) ?? { sira: 0, verildi: false };
    this.karar.set(adim, t);
    if (yeni && t.verildi) { t.sira += 1; t.verildi = false; }
    return `${adim}#${t.sira}`;
  }
  say(adim: number, kart: number | null, n: number, bekler: string | null): void {
    const ilk = adim === this.adimlar[0];
    const alinan = ilk ? Array.from({ length: n }, (): Parca => ({ katlar: [], yer: '' })) : this.sirala(this.duran(this.onceki(adim)), this.alma(kart)).slice(0, n);
    assert.equal(alinan.length, n, 'üretici önceki adımı aşmaz');
    if (ilk) this.parcalar.push(...alinan);
    for (const p of alinan) { p.katlar.push({ adim, kart, bekler, red: null, birlikte: '' }); p.yer = `d${adim}`; }
    if (adim !== this.adimlar.at(-1)) return;
    const birlikte = [...new Set(alinan.filter((p) => this.hal(p) === 1).flatMap((p) => this.bekledigi(p)))].sort().join(',');
    for (const p of alinan) if (this.hal(p) === 0) p.katlar.at(-1)!.birlikte = birlikte;
  }
  private don(p: Parca): void { p.katlar.pop(); const k = p.katlar.at(-1); if (k === undefined) this.parcalar.splice(this.parcalar.indexOf(p), 1); else p.yer = `d${k.adim}`; }
  azalt(adim: number, kart: number | null, n: number, bekler: string | null): void {
    const cikmis = bekler === null ? this.sirala(this.parcalar.filter((p) => p.yer === `kendi${adim}`), () => [0]).slice(0, n) : [];
    for (const p of cikmis) p.yer = `hurda${adim}`;
    let kalan = n - cikmis.length;
    for (const a of this.adimlar.slice(this.adimlar.indexOf(adim))) {
      const uyar = (p: Parca): Kat | undefined => p.katlar.find((k) => k.adim === adim && k.red === null && k.bekler === bekler);
      const atladi = (p: Parca): number => (adim !== this.adimlar[0] && !p.katlar.some((k) => k.adim === this.onceki(adim)) ? 0 : 1);
      for (const p of this.sirala(this.duran(a).filter((x) => uyar(x) !== undefined), (x) => [kart === null || uyar(x)!.kart === kart ? 0 : 1, atladi(x), this.hal(x, adim), this.bekledigi(x, adim).length]).slice(0, kalan)) {
        if (a === adim) this.don(p);
        else p.katlar.splice(p.katlar.indexOf(uyar(p)!), 1);
        kalan -= 1;
      }
    }
    assert.equal(kalan, 0, 'üretici sayılandan fazlasını azaltmaz');
    // Sayılmışı duran adımı atlamış parça onu alır, kendi geçmişi geri döner.
    for (const sonra of this.adimlar.slice(this.adimlar.indexOf(adim) + 1)) for (const p of this.sirala(this.duran(sonra).filter((x) => !x.katlar.some((k) => k.adim === adim)), () => [0])) {
      const yeri = p.katlar.findIndex((k) => k.adim > adim), duran = this.sirala(this.duran(adim), this.alma(p.katlar[yeri]!.kart))[0];
      if (duran === undefined) return;
      [p.katlar, duran.katlar] = [[...duran.katlar, ...p.katlar.slice(yeri)], [...p.katlar.slice(0, yeri), duran.katlar.at(-1)!]];
      this.don(duran);
    }
  }
  hurda(adim: number, kart: number | null, n: number): void {
    if (adim === this.adimlar[0]) return;
    const gelen = this.sirala(this.duran(this.onceki(adim)), this.alma(kart)).slice(0, n);
    for (const p of gelen) { p.katlar.push({ adim, kart, bekler: null, red: null, birlikte: '' }); p.yer = `hurda${adim}`; }
    for (const p of this.sirala(this.duran(adim), this.alma(kart)).slice(0, n - gelen.length)) p.yer = `kendi${adim}`;
  }
  hurdaGeri(adim: number, n: number): void {
    const kendi = this.sirala(this.parcalar.filter((p) => p.yer === `kendi${adim}`), () => [0]).slice(0, n);
    for (const p of kendi) p.yer = `d${adim}`;
    for (const p of this.sirala(this.parcalar.filter((x) => x.yer === `hurda${adim}`), (x) => [-this.hal(x)]).slice(0, n - kendi.length)) this.don(p);
  }
  kapat(adim: number, isaret: string, red: boolean, kart: number | null | undefined, n: number): number {
    let kalan = n;
    for (const p of this.sirala(this.parcalar, (x) => [x.yer[0] === 'd' ? Number(x.yer.slice(1)) : 1e6])) {
      const k = p.katlar.find((x) => x.adim === adim && x.bekler === isaret && (kart === undefined || x.kart === kart));
      if (k === undefined || kalan <= 0) continue;
      k.bekler = null;
      if (red) k.red = isaret;
      kalan -= 1;
    }
    for (const p of this.parcalar) for (const k of p.katlar) if (k.birlikte !== '' && kart === undefined) k.birlikte = k.birlikte.split(',').filter((i) => i !== isaret).join(',');
    if (isaret.includes('#')) this.karar.get(adim)!.verildi = true;
    return kalan;
  }
  bekleyeni(adim: number, isaret: string): number { return this.parcalar.filter((p) => p.katlar.some((k) => k.adim === adim && k.bekler === isaret)).length; }
  sagladigi(adim: number): number { return this.parcalar.filter((p) => p.yer[0] === 'd' && p.katlar.some((k) => k.adim === adim && k.bekler === null && k.red === null)).length; }
  ozet(): string { return this.adimlar.map((a) => [1, 2, null].map((k) => [0, 1, 2].map((h) => this.duran(a).filter((p) => this.hal(p) === h && p.katlar.at(-1)!.kart === k).length).join(',')).join(' ')).join(' | '); }
}
// Tohumlu üretici: düşen dizi yeniden kurulabilir.
describe('adımdan geçiş: kararı verene söylenen (5401)', () => {
  const UC = duz(10, 20, 30);
  test('karar yalnız adımın parçasınınsa ileriye bakılmaz', () => {
    assert.equal(kur(UC, bekler(10, 4)).yalnizAdimda(10), true);
    assert.equal(kur(UC, saglam(10, 5), saglam(20, 2), bekler(20, 3)).yalnizAdimda(20), true);
    assert.equal(kur(UC, bekler(10, 4), saglam(20, 3)).yalnizAdimda(10), false);
    // İleride hurdaya çıkan da geçmiştir; önceki kararı da bekleyen ya da reddedilmiş parça yalnız bu kararın değildir.
    assert.equal(kur(UC, bekler(10, 4), hurda(20, 1)).yalnizAdimda(10), false);
    assert.equal(kur(UC, bekler(10, 4), bekler(20, 4)).yalnizAdimda(20), false);
    assert.equal(kur(UC, bekler(10, 4), bekler(20, 4), karar(10, 4, 'red')).yalnizAdimda(20), false);
    assert.equal(kur(UC, bekler(10, 4), bekler(20, 4), karar(10, 4, 'saglam')).yalnizAdimda(20), true);
    // Önceki adımda duran bekleyen ya da kırmızı, stokta sağlamın yerine ilerlemiş olabilir (G37).
    assert.equal(kur(UC, saglam(10, 5), bekler(10, 4), bekler(20, 3)).yalnizAdimda(20), false);
    assert.equal(kur(UC, saglam(10, 5), bekler(10, 4), karar(10, 4, 'red'), bekler(20, 3)).yalnizAdimda(20), false);
    assert.equal(kur(UC, saglam(10, 5), bekler(10, 4), karar(10, 4, 'saglam'), bekler(20, 3)).yalnizAdimda(20), true);
  });
  test('ilk karardan önceki adımlar ve sayılmayan adım okunmaz', () => {
    assert.deepEqual(kur(UC, saglam(10, 9), bekler(20, 4), saglam(30, 2)).adimlar(), [20, 30]);
    assert.deepEqual(kur(UC, bekler(10, 4), karar(10, 4, 'red'), saglam(30, 1)).adimlar(), [10, 20, 30]);
    assert.deepEqual(kur(UC, saglam(10, 9)).adimlar(), []);
  });
  test('adımdan sonraki sayılmayan adımlar söylenir; ortak yerdeki adımların hepsinden', () => {
    const g = kur([{ id: 10, onculler: [] }, { id: 20, onculler: [oncul(10)] }, { id: 50, onculler: [oncul(20, { atlanan: [40, 30] })] }], bekler(10, 4));
    assert.deepEqual([g.atlananlar([10]), g.atlananlar([20]), g.atlananlar([10, 20]), g.atlananlar([50])], [[], [40, 30], [40, 30], []]);
  });
  test('beklenen başka karar kalıp kalmadığı söylenir; katılan kolunki bilinmez', () => {
    const g = kur(UC, bekler(10, 4), bekler(20, 3));
    assert.equal(g.kalanKarar(), 'var');
    g.kararVer(10, true);
    assert.equal(g.kalanKarar(), 'yok', 'reddedilen başka karar beklemez');
    const onayli = kur(UC, bekler(10, 4), bekler(20, 3));
    onayli.kararVer(10, false);
    assert.equal(onayli.kalanKarar(), 'var');
    assert.equal(kur([{ id: 10, onculler: [] }, { id: 20, onculler: [oncul(10, { giren: 2 })] }], saglam(10, 4)).kalanKarar(), 'bilinmiyor');
  });
  test('adımın kendi kararı beklenerek sayılan adet: düzeltme düşülür, ayrılan ve karar satırı sayılmaz', () => {
    const g = kur(UC, bekler(10, 4), bekler(10, -1), saglam(20, 3), ayir(20, 7, 1), bekler(30, 2), karar(10, 3, 'red'));
    assert.deepEqual([g.kendiBekleyeni([10]), g.kendiBekleyeni([20]), g.kendiBekleyeni([10, 30])], [3, 0, 5]);
  });
  test('G30: ayrılan parçanın kartlara göre onayı ilerideki parçayı da çözer; ilk parça kararı kalır', () => {
    const once = [bekler(10, 3), karar(10, 3, 'saglam'), ayir(10, 7, 2), saglam(20, 2)], g = kur(duz(10, 20), ...once);
    assert.equal(hepsi(g, 10, 20), '0,1,0 | 1,1,0');
    assert.equal(g.ayrilanDuran(10, 7), 1);
    g.ayrilaniOnayla(10, 7, { duran: [{ kart: null, adet: 1 }], gecen: [{ kart: null, adet: 1 }] });
    assert.equal(hepsi(g, 10, 20), '1,0,0 | 2,0,0');
  });
  test('ayrılanın onayı yalnız söylenen yerde işlenir; önce kararın kartındaki', () => {
    // 4 parça ikişer ikişer 5 ve 6 numaralı kartta ayrılmış; ikisi OP 20'ye geçmiş, biri yolda olduğu için yerinde bekler.
    const g = kur(duz(10, 20), saglam(10, 2, 5), saglam(10, 2, 6), ayir(10, 7, 2, 5), ayir(10, 7, 2, 6), saglam(20, 1, 5), saglam(20, 1, 6));
    assert.equal(hepsi(g, 10, 20), '0,2,0 | 0,2,0');
    g.ayrilaniOnayla(10, 7, { duran: [{ kart: 6, adet: 1 }], gecen: [{ kart: 5, adet: 2 }] });
    assert.equal(hepsi(g, 10, 20), '1,1,0 | 2,0,0');
    assert.deepEqual([g.ayrilanDuran(10, 7), g.yerler().filter((y) => y.adim === 10).map((y) => [y.kart, y.hal])], [1, [[5, 'bekleyen'], [6, 'serbest']]]);
  });
  test('bir adede birden çok parça giren adım bilinir', () => {
    assert.deepEqual([kur(UC, saglam(10, 1)).birebir(), kur([{ id: 10, onculler: [] }, { id: 20, onculler: [oncul(10, { oran: 2 })] }], saglam(10, 2)).birebir()], [true, false]);
  });
});

describe('adımdan geçiş: azaltmada geri dönen parça (5401)', () => {
  const IKI = duz(10, 20), KARISIK = [saglam(10, 3), bekler(10, 4), saglam(20, 5)];
  const adetler = (serbest: number, bekleyen: number, red: number): HalAdetleri => ({ serbest, bekleyen, red });
  // Azaltması bekleyen hesap; stok verilirse önce onunla uzlaştırılır.
  const bekleten = (satirlar: GecisSayimi[][], stok: Readonly<Record<number, HalAdetleri>> = {}): AdimGecisi => {
    const g = new AdimGecisi(IKI, satirlar.flat(), true);
    g.uzlastir(Object.entries(stok).map(([adim, h]) => ({ adimlar: [Number(adim)], ...h, eksi: 0, tekKalitede: 0, net: 0, atlananNet: 0 })));
    return g;
  };
  const yazili = (l: readonly DonenParca[]): string => l.map((d) => `${String(d.adim)} ${d.hal} ${String(d.adet)}`).sort().join(', ');
  const donen = (...satirlar: GecisSayimi[][]): string => yazili(bekleten(satirlar).azaltmadanDonen(20, null));
  test('parça önceki adıma, kararı o ilerideyken verilmişse o kararla döner', () => {
    assert.equal(donen(...KARISIK, saglam(20, -5)), '10 bekleyen 2, 10 serbest 3');
    assert.equal(donen(...KARISIK, karar(10, 4, 'saglam'), saglam(20, -5)), '10 serbest 5');
    assert.equal(donen(...KARISIK, karar(10, 4, 'red'), saglam(20, -5)), '10 red 2, 10 serbest 3');
    assert.equal(donen(...KARISIK, karar(10, 4, 'red'), saglam(20, -2)), '10 serbest 2', 'önce sağlam döner');
    assert.equal(donen(saglam(10, 3), bekler(10, 4), bekler(20, 5), karar(10, 4, 'red'), bekler(20, -5)), '10 red 2, 10 serbest 3');
  });
  test('hurdadan dönen: önceki adımın parçası da adımın kendi saydığı da bugünkü kararıyla', () => {
    const once = [bekler(10, 4), hurda(20, 2)];
    assert.equal(donen(...once, hurda(20, -2)), '10 bekleyen 2');
    assert.equal(donen(...once, karar(10, 4, 'saglam'), hurda(20, -2)), '10 serbest 2');
    assert.equal(donen(bekler(10, 3), bekler(20, 3), hurda(20, 1), karar(10, 3, 'saglam'), karar(20, 3, 'red'), hurda(20, -1)), '20 red 1');
  });
  test('sağlam geride kalmış, bekleyen ilerlemişse dönen odur: bunu azaltmadan önceki stok söyler', () => {
    const once = [saglam(10, 1), bekler(10, 1), saglam(20, 1)];
    const don = (satirlar: GecisSayimi[][], stok: Readonly<Record<number, HalAdetleri>>): string => yazili(bekleten([...once, ...satirlar, saglam(20, -1)], stok).azaltmadanDonen(20, null));
    assert.equal(don([], { 10: adetler(1, 0, 0), 20: adetler(0, 1, 0) }), '10 bekleyen 1');
    assert.equal(don([], { 10: adetler(0, 1, 0), 20: adetler(1, 0, 0) }), '10 serbest 1');
    assert.equal(don([karar(10, 1, 'red')], { 10: adetler(1, 0, 0), 20: adetler(0, 0, 1) }), '10 red 1');
    const hurdasi = bekleten([saglam(10, 2), bekler(10, 1), hurda(20, 1), hurda(20, 1), hurda(20, -1)], { 10: adetler(1, 0, 0), 20: adetler(0, 0, 0) });
    assert.equal(yazili(hurdasi.azaltmadanDonen(20, null)), '10 bekleyen 1');
  });
  test('stoğun adımdan aldığı biliniyorsa dönen odur', () => {
    const once = [saglam(10, 3), bekler(10, 4), saglam(20, 7), karar(10, 4, 'red')], don = (n: number, alinan: HalAdetleri): string => yazili(bekleten([...once, saglam(20, -n)]).azaltmadanDonen(20, alinan));
    assert.equal(don(2, adetler(1, 0, 1)), '10 red 1, 10 serbest 1');
    assert.equal(don(2, adetler(0, 0, 2000)), '10 red 2', 'miktarın birimi önemsizdir');
    assert.equal(don(5, adetler(0, 0, 5)), '10 red 4, 10 serbest 1', 'hesapta o kadarı yoksa kalanı sırasıyladır');
  });
  test('sayılmış parçanın hurdası azaltmada önce yerine konur, adımdan alınanla birlikte döner', () => {
    const once = [saglam(10, 2), bekler(10, 1), saglam(20, 3), hurda(20, 1), karar(10, 1, 'red')], stok = { 10: adetler(0, 0, 0), 20: adetler(2, 0, 0) };
    const g = bekleten([...once, saglam(20, -2)], stok);
    assert.deepEqual([yazili(g.yerineKonan(20, 1)), yazili(g.yerineKonan(20, 3)), yazili(g.yerineKonan(10, 1))], ['20 red 1', '20 red 1', '']);
    assert.equal(yazili(g.azaltmadanDonen(20, adetler(1, 0, 1))), '10 red 1, 10 serbest 1');
    assert.equal(yazili(bekleten([...once, hurda(20, -1)], stok).yerineKonan(20, 1)), '', 'hurdanın kendisi azaltılıyorsa yerine konan yoktur');
  });
  test('adım atlamış parça dönünce önceki adımdaki ikizi kalkar: stokta tek yerde görünecektir', () => {
    const hic = [{ id: 10, onculler: [] }, { id: 30, onculler: [oncul(10, { atlanan: [20] })] }], DURAN = { serbest: 0, bekleyen: 0, eksi: 0, tekKalitede: 0, atlananNet: 0 };
    const satirlar = (...op20: GecisSayimi[][]): GecisSayimi[] => [bekler(10, 4), ...op20, saglam(30, 3), karar(10, 4, 'red'), saglam(30, -2)].flat();
    const a = new AdimGecisi(hic, satirlar(), true), b = new AdimGecisi(duz(10, 20, 30), satirlar(saglam(20, 1)), true);
    a.uzlastir([{ ...DURAN, adimlar: [10], red: 4, net: 4, atlananNet: -3 }, { ...DURAN, adimlar: [30], red: 3, net: 3 }]);
    b.uzlastir([{ ...DURAN, adimlar: [10], red: 3, net: 3 }, { ...DURAN, adimlar: [20], red: 0, net: -2 }, { ...DURAN, adimlar: [30], red: 3, net: 3 }]);
    assert.deepEqual([hepsi(a, 10, 30), hepsi(b, 10, 20, 30)], ['0,0,4 | 0,0,3', '0,0,3 | 0,0,0 | 0,0,3']);
    assert.deepEqual([yazili(a.azaltmadanDonen(30, adetler(0, 0, 2))), yazili(b.azaltmadanDonen(30, adetler(0, 0, 2)))], ['10 red 2', '10 red 2']);
    assert.deepEqual([hepsi(a, 10, 30), hepsi(b, 10, 20, 30)], ['0,0,2 | 0,0,1', '0,0,1 | 0,0,0 | 0,0,1']);
  });
  test('ara adımda eksik sayılmış işte azaltma önce orada sayılmadan geçeni döndürür: döndüğü adım ondan öncekidir', () => {
    const don = (n: number): string => yazili(new AdimGecisi(duz(10, 20, 30), [saglam(10, 1), bekler(10, 4), saglam(20, 1), saglam(30, 3), saglam(30, -n)].flat(), true).azaltmadanDonen(30, null));
    assert.deepEqual([don(1), don(2), don(3)], ['10 bekleyen 1', '10 bekleyen 2', '10 bekleyen 2, 20 serbest 1']);
  });
  test('son satır o adımın değilse dönen söylenmez', () => {
    assert.equal(donen(...KARISIK, saglam(20, -5), saglam(10, -1)), '');
    assert.equal(donen(...KARISIK), '');
    assert.equal(yazili(bekleten([saglam(10, 3), saglam(10, -1)]).azaltmadanDonen(10, null)), '', 'ilk adımın öncülü yoktur');
  });
  test('son sayımın bıraktığı ve azaltmanın aldığı parça hâliyle söylenir; önceki adımda sayılmamış olan fazladır', () => {
    const yaz = (l: ReturnType<AdimGecisi['sonSayim']>) => l.map((x) => `${String(x.adet)} ${x.hal}${x.fazla ? ' fazla' : ''}`).sort();
    const son = (...satirlar: GecisSayimi[][]) => yaz(kur(IKI, ...satirlar).sonSayim(20)), once = [saglam(10, 3), bekler(10, 4), saglam(20, 9)];
    assert.deepEqual(son(...once), ['2 serbest fazla', '3 serbest', '4 bekleyen']);
    assert.deepEqual(son(...once, saglam(20, -3)), ['1 serbest', '2 serbest fazla']);
    assert.deepEqual(son(...once, karar(10, 4, 'red'), saglam(20, -8)), ['2 serbest fazla', '3 red', '3 serbest']);
    assert.deepEqual([son(...once, saglam(10, 1)), son(...once, hurda(20, 1)), son(...once, karar(10, 4, 'red'))], [[], [], []]);
    // Adımda duranların tümü ve son satırdan önceki hesap.
    const g = kur(IKI, ...once, saglam(20, -3), bekler(20, 1));
    assert.deepEqual([yaz(g.sayilanlar(20)), yaz(g.sonSatirsiz().sayilanlar(20))], [['1 bekleyen', '2 serbest', '4 bekleyen'], ['2 serbest', '4 bekleyen']]);
  });
  test('kararın parça çıktıktan sonra verilip verilmediği bilinir', () => {
    const gec = (...satirlar: GecisSayimi[][]) => { const { onay, ret } = kur(IKI, ...satirlar).gecKarar; return [onay, ret]; };
    assert.deepEqual(gec(...KARISIK), [false, false]);
    assert.deepEqual(gec(...KARISIK, karar(10, 4, 'saglam')), [true, false]);
    assert.deepEqual(gec(...KARISIK, karar(10, 4, 'red')), [false, true]);
    assert.deepEqual(gec(bekler(10, 4), hurda(20, 1), karar(10, 4, 'saglam')), [true, false], 'hurdaya çıkan da çıkmıştır');
    assert.deepEqual(gec(bekler(10, 4), karar(10, 4, 'saglam'), saglam(20, 3), bekler(20, 1), karar(20, 1, 'red')), [false, false], 'karar parça yerindeyken verildi');
    assert.deepEqual(gec(saglam(10, 1), bekler(10, 1), saglam(20, 1), karar(10, 1, 'saglam')), [true, false], 'geçen, sağlam sanılsa da bekleyen olabilir');
    assert.deepEqual(gec(saglam(10, 4), bekler(20, 4), hurda(20, 1), karar(20, 3, 'red')), [false, true], 'adımın kendi saydığından hurdaya çıkan');
    assert.deepEqual(gec(bekler(10, 4), hurda(10, 1), karar(10, 3, 'red')), [false, false], 'ilk adımın hurdası ham maddedendir');
  });
});

describe('adımdan geçiş: adımda sayılmış parçalar (5487)', () => {
  const UC = duz(10, 20, 30), CATAL: GecisAdimi[] = [{ id: 10, onculler: [] }, { id: 20, onculler: [oncul(10)] }, { id: 30, onculler: [oncul(10)] }, { id: 40, onculler: [oncul(20), oncul(30)] }];
  const yaz = (l: readonly SayilanParca[]): string => HALLER.map((h) => l.filter((x) => x.hal === h).reduce((t, x) => t + x.adet, 0)).join(',');
  test('ileri geçmiş ve ileride hurdaya çıkmış olan da sayılır; hâli bu adımdakidir', () => {
    const once = [saglam(10, 16), bekler(10, 4), saglam(20, 20), bekler(30, 18), hurda(30, 1)], sayilan = (...l: GecisSayimi[][]): string[] => [10, 20, 30].map((a) => yaz(kur(UC, ...once, ...l).sayilanlar(a)));
    assert.deepEqual(sayilan(), ['16,4,0', '16,4,0', '0,18,0']);
    assert.deepEqual(sayilan(karar(10, 4, 'red')), ['16,0,4', '16,0,4', '0,16,2']);
    assert.deepEqual(sayilan(karar(30, 18, 'red')), ['16,4,0', '16,4,0', '0,0,18'], 'sonraki adımın kararı önceki adımın sayımını değiştirmez');
  });
  test('kola ayrılan da sayılır; bir adede birden çok ya da yarım parça giren adımda parçanın kendisi sayılır', () => {
    const iki = (ek: Partial<GecisOnculu>, ...l: GecisSayimi[][]): string => yaz(kur([{ id: 10, onculler: [] }, { id: 20, onculler: [oncul(10, ek)] }], ...l).sayilanlar(10));
    assert.equal(iki({ cikan: 2 }, saglam(10, 3), bekler(10, 4), saglam(20, 5)), '3,4,0');
    assert.equal(iki({ oran: 2 }, saglam(10, 3), bekler(10, 1), saglam(20, 2)), '3,1,0');
    assert.equal(iki({ oran: 0.5 }, saglam(10, 1), bekler(10, 1), saglam(20, 4)), '1,1,0');
  });
  test('iki dala giden adımın parçası bir kez sayılır', () => {
    assert.equal(yaz(kur(CATAL, saglam(10, 3), bekler(10, 1), saglam(20, 4), saglam(30, 2)).sayilanlar(10)), '3,1,0');
  });
  test('sonraki adım önceden sayılmışsa son satırın parçası bugünkü hâliyle döner, ilerlemiş olanıyla birlikte', () => {
    assert.equal(yaz(kur(UC, bekler(10, 4), saglam(30, 3), karar(10, 4, 'red'), saglam(20, 4)).sonSayim(20)), '0,0,4');
    assert.equal(yaz(kur(UC, saglam(20, 3), bekler(10, 4)).sonSayim(10)), '0,4,0');
    assert.equal(yaz(kur(UC, saglam(10, 4), bekler(10, 4), saglam(20, 2), saglam(30, 5), saglam(20, 4)).sonSayim(20)), '2,2,0');
  });
  test('rastgele sırada adımda sayılmış parça, sayılan adet kadardır; son satırınki satırın adedi kadardır ve hesaba eklediğidir', () => {
    for (let tohum = 1; tohum <= 400; tohum += 1) {
      const r = ureteci(tohum), rota = tohum % 4 === 0 ? CATAL : duz(...[10, 20, 30, 40].slice(0, 2 + r(3))), satirlar: GecisSayimi[] = [], yazi: string[] = [];
      const sayac = new Map(rota.map((a) => [a.id, { saglam: 0, karar_bekliyor: 0, red: 0 }]));
      for (let i = 0; i < 12; i += 1) {
        const adim = rota[r(rota.length)]!.id, s = sayac.get(adim)!, tur = r(10), alan = r(2) === 0 ? 'karar_bekliyor' as const : 'saglam' as const, n = 1 + r(5);
        if (tur < 6) { satirlar.push(satir(adim, alan, n)); s[alan] += n; yazi.push(`${adim}${alan === 'saglam' ? '+' : '?'}${n}`); }
        else if (tur === 6 && s[alan] >= n) { satirlar.push(satir(adim, alan, -n)); s[alan] -= n; yazi.push(`${adim}${alan === 'saglam' ? '-' : 'x'}${n}`); }
        else if (tur === 7) { satirlar.push(satir(rota[0]!.id, 'hurda', n)); yazi.push(`10h${n}`); }
        else if (tur > 7 && s.karar_bekliyor > 0) {
          const sonuc = tur === 8 ? 'red' as const : 'saglam' as const;
          satirlar.push(...karar(adim, s.karar_bekliyor, sonuc)); s[sonuc] += s.karar_bekliyor; s.karar_bekliyor = 0; yazi.push(`${adim}:${sonuc}`);
        } else continue;
        const g = new AdimGecisi(rota, satirlar), ileti = `tohum ${tohum}: ${yazi.join(' ')}`, adet = (l: readonly SayilanParca[]): number => l.reduce((t, x) => t + x.adet, 0);
        for (const a of rota) assert.equal(adet(g.sayilanlar(a.id)), Object.values(sayac.get(a.id)!).reduce((x, y) => x + y, 0), `${ileti}; ${a.id}`);
        if (tur >= 6) continue;
        assert.equal(adet(g.sonSayim(adim)), n, `${ileti}; son satır`);
        const say = (l: readonly SayilanParca[]): number[] => HALLER.map((h) => adet(l.filter((x) => x.hal === h))), once = say(g.sonSatirsiz().sayilanlar(adim));
        assert.deepEqual(say(g.sonSayim(adim)), say(g.sayilanlar(adim)).map((x, h) => x - once[h]!), `${ileti}; son satırın hâlleri`);
      }
    }
  });
});

function ureteci(tohum: number): (n: number) => number {
  let x = tohum >>> 0;
  return (n) => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return Math.floor((x / 2 ** 32) * n); };
}

describe('adımdan geçiş: rastgele diziler (5401)', () => {
  test('gruplu hesap, parça parça tutulan modelle her adımda aynıdır', () => {
    for (let tohum = 1; tohum <= 400; tohum += 1) {
      const r = ureteci(tohum), adimlar = [10, 20, 30, 40].slice(0, 2 + r(3)), rota = duz(...adimlar);
      const isteyen = new Set(adimlar.filter(() => r(3) > 0)), model = new Model(adimlar), satirlar: GecisSayimi[] = [], yazi: string[] = [];
      const kartli = r(2) === 0;
      let bitti = false;
      for (let i = 0; i < 14; i += 1) {
        const adim = adimlar[r(adimlar.length)]!, kart = kartli ? [1, 2, null][r(3)]! : null, tur = r(10);
        const enCok = adim === adimlar[0] ? 5 : model.duran(adimlar[adimlar.indexOf(adim) - 1]!).length, isaret = isteyen.has(adim) ? model.isaret(adim, false) : null;
        if (tur < 5 && enCok > 0) {
          const n = 1 + r(Math.min(4, enCok)), bekler_ = isteyen.has(adim) && r(4) > 0 ? model.isaret(adim, true) : null;
          satirlar.push(satir(adim, bekler_ === null ? 'saglam' : 'karar_bekliyor', n, { kart }));
          model.say(adim, kart, n, bekler_);
          yazi.push(`${adim}:${bekler_ === null ? '+' : '?'}${n}/${String(kart)}`);
        } else if (tur === 5 && isaret !== null && model.bekleyeni(adim, isaret) > 0) {
          const n = model.bekleyeni(adim, isaret), red = r(2) === 0;
          satirlar.push(...karar(adim, n, red ? 'red' : 'saglam'));
          model.kapat(adim, isaret, red, undefined, Infinity);
          yazi.push(`${adim}:${red ? 'ret' : 'onay'}`);
        } else if (tur === 6 && model.sagladigi(adim) > 0) {
          const n = 1 + r(Math.min(3, model.sagladigi(adim)));
          satirlar.push(satir(adim, 'saglam', -n, { kart }));
          // İleri geçmiş parçanın sayımı düşünce dizi biter; sonrasını aşağıdaki deneme ölçer.
          bitti = n > model.duran(adim).filter((p) => p.katlar.at(-1)!.bekler === null && p.katlar.at(-1)!.red === null).length;
          model.azalt(adim, kart, n, null);
          yazi.push(`${adim}:-${n}/${String(kart)}`);
        } else if (tur === 7 && model.duran(adim).length + enCok > 0 && adim !== adimlar[0]) {
          const n = 1 + r(Math.min(2, model.duran(adim).length + enCok));
          satirlar.push(satir(adim, 'hurda', n, { kart }));
          model.hurda(adim, kart, n);
          yazi.push(`${adim}:h${n}/${String(kart)}`);
        } else if (tur === 8) {
          const n = model.parcalar.filter((p) => p.yer === `kendi${adim}` || p.yer === `hurda${adim}`).length;
          if (n === 0) continue;
          satirlar.push(satir(adim, 'hurda', -1));
          model.hurdaGeri(adim, 1);
          yazi.push(`${adim}:h-1`);
        } else continue;
        const g = new AdimGecisi(rota, satirlar);
        const ozet = adimlar.map((a) => [1, 2, null].map((k) => yer(g, a, k)).join(' ')).join(' | ');
        assert.equal(ozet, model.ozet(), `tohum ${tohum}: ${yazi.join(' ')}`);
        if (bitti) break;
      }
    }
  });
  // 5624: stokta duran, hesaptakinden farklıdır; adımın hurdasına başka işin parçası çıkmış sayılabilir.
  test('stokla uzlaşan hesap hiçbir dizide durmaz: karar verilir, sayım ve hurda geri alınır, adet eksiye düşmez', () => {
    const rotalar: GecisAdimi[][] = [
      duz(10, 20, 30), duz(10, 20, 30, 40), [{ id: 10, onculler: [] }, { id: 20, onculler: [oncul(10, { oran: 2 })] }, { id: 30, onculler: [oncul(20)] }],
      [{ id: 10, onculler: [] }, { id: 20, onculler: [oncul(10)] }, { id: 30, onculler: [oncul(10)] }, { id: 40, onculler: [oncul(20), oncul(30)] }],
    ];
    for (const [sira, rota] of rotalar.entries()) for (let tohum = 1; tohum <= 1500; tohum += 1) {
      const r = ureteci(tohum * 31 + sira), adimlar = rota.map((a) => a.id), satirlar: GecisSayimi[] = [], cikan = new Map<number, number>();
      for (let i = 0, n = 4 + r(8); i < n; i += 1) {
        const tur = r(7), adim = adimlar[r(adimlar.length)]!, m = 1 + r(4);
        if (tur > 4) cikan.set(adim, m);
        satirlar.push(satir(adim, tur < 3 ? 'saglam' : tur < 5 ? 'karar_bekliyor' : 'hurda', m));
      }
      const son = adimlar[r(adimlar.length)]!, geri = cikan.has(son) ? 'hurda' : satirlar.some((s) => s.isEmriId === son && s.tur === 'saglam') ? 'saglam' : null;
      if (geri !== null) satirlar.push(satir(son, geri, -1));
      const stok = adimlar.map((a) => { const serbest = r(5), bekleyen = r(5); return { adimlar: [a], serbest, bekleyen, red: r(4) === 0 ? 1 : 0, eksi: r(5) === 0 ? 1 : 0, tekKalitede: 0, net: serbest + bekleyen - r(3), atlananNet: 0 }; });
      const ileti = `rota ${String(sira)}, tohum ${String(tohum)}: ${satirlar.map((s) => `${String(s.isEmriId)}:${s.tur}${String(s.adet)}`).join(' ')}`;
      assert.doesNotThrow(() => {
        const g = new AdimGecisi(rota, satirlar, geri !== null);
        g.uzlastir(stok);
        const donen = geri === null ? [] : [...g.yerineKonan(son, 1), ...g.azaltmadanDonen(son, null)];
        g.kararVer(adimlar[r(adimlar.length)]!, true);
        assert.ok([...donen, ...g.yerler()].every((y) => y.adet >= 0 && adimlar.includes(y.adim)));
      }, ileti);
    }
  });
  test('sıra dışı girilen sayımlarda adet ve bekleyen korunur: ret, adımın bekleyen sayısı kadar parçayı kırmızı yapar', () => {
    for (let tohum = 1; tohum <= 400; tohum += 1) {
      const r = ureteci(tohum), adimlar = [10, 20, 30, 40].slice(0, 2 + r(3)), rota = duz(...adimlar), satirlar: GecisSayimi[] = [], yazi: string[] = [];
      const sayac = new Map(adimlar.map((a) => [a, { saglam: 0, bekleyen: 0 }]));
      for (let i = 0; i < 12; i += 1) {
        const adim = adimlar[r(adimlar.length)]!, s = sayac.get(adim)!, tur = r(8);
        if (tur < 5) {
          const n = 1 + r(5), bekleyen = r(2) === 0;
          satirlar.push(satir(adim, bekleyen ? 'karar_bekliyor' : 'saglam', n));
          s[bekleyen ? 'bekleyen' : 'saglam'] += n;
          yazi.push(`${adim}:${bekleyen ? '?' : '+'}${n}`);
        } else if (tur < 7 && s[tur === 5 ? 'bekleyen' : 'saglam'] > 0) {
          const alan = tur === 5 ? 'bekleyen' : 'saglam', n = 1 + r(s[alan]);
          satirlar.push(satir(adim, alan === 'bekleyen' ? 'karar_bekliyor' : 'saglam', -n));
          s[alan] -= n;
          yazi.push(`${adim}:${alan === 'bekleyen' ? '?' : ''}-${n}`);
        } else if (tur === 7 && s.bekleyen > 0) {
          satirlar.push(...karar(adim, s.bekleyen, 'saglam'));
          s.saglam += s.bekleyen;
          s.bekleyen = 0;
          yazi.push(`${adim}:onay`);
        } else continue;
        const sayilan = (a: number): number => sayac.get(a)!.saglam + sayac.get(a)!.bekleyen;
        const adet = (g: AdimGecisi, uyar: (y: { adim: number; hal: GecisHali }) => boolean): number => g.yerler().filter(uyar).reduce((x, y) => x + y.adet, 0);
        const ileti = `tohum ${tohum}: ${yazi.join(' ')}`;
        adimlar.forEach((a, n) => {
          assert.equal(adet(new AdimGecisi(rota, satirlar), (y) => y.adim === a), Math.max(0, sayilan(a) - Math.max(0, ...adimlar.slice(n + 1).map(sayilan))), `${ileti}; ${a}'da duran`);
          const g = new AdimGecisi(rota, satirlar);
          g.kararVer(a, true);
          assert.equal(adet(g, (y) => y.hal === 'red'), sayac.get(a)!.bekleyen, `${ileti}; ${a}'un reddi`);
        });
      }
    }
  });
  test('dallanıp birleşen rotada kararı bekleyen parça kaybolmaz', () => {
    const rota: GecisAdimi[] = [
      { id: 10, onculler: [] }, { id: 20, onculler: [oncul(10)] }, { id: 30, onculler: [oncul(10)] }, { id: 40, onculler: [oncul(20), oncul(30)] },
    ];
    for (let tohum = 1; tohum <= 400; tohum += 1) {
      const r = ureteci(tohum), satirlar: GecisSayimi[] = [], yazi: string[] = [];
      const sayac = new Map(rota.map((a) => [a.id, { saglam: 0, bekleyen: 0 }]));
      for (let i = 0; i < 12; i += 1) {
        const adim = rota[r(4)]!.id, s = sayac.get(adim)!, tur = r(8), alan = r(2) === 0 ? 'bekleyen' : 'saglam', n = 1 + r(4);
        if (tur >= 6 && s[alan] < n) continue;
        satirlar.push(satir(adim, alan === 'bekleyen' ? 'karar_bekliyor' : 'saglam', tur < 6 ? n : -n));
        s[alan] += tur < 6 ? n : -n;
        yazi.push(`${adim}:${alan === 'bekleyen' ? '?' : ''}${tur < 6 ? n : -n}`);
        const sayilan = (a: number): number => sayac.get(a)!.saglam + sayac.get(a)!.bekleyen, son = sayilan(40);
        // 10'da sayılmadan geçenler sağlam sayılır; en az gerisi kararını bekler.
        const atlayan = Math.max(0, sayilan(20) - sayilan(10), sayilan(30) - sayilan(10), son - sayilan(10));
        for (const a of rota) {
          const { saglam, bekleyen } = sayac.get(a.id)!, g = new AdimGecisi(rota, satirlar);
          g.kararVer(a.id, true);
          const reddedilen = (uyar: (adim: number) => boolean): number => g.yerler().filter((y) => y.hal === 'red' && uyar(y.adim)).reduce((x, y) => x + y.adet, 0);
          const ileti = `tohum ${tohum}: ${yazi.join(' ')}; ${a.id}'un reddi`;
          assert.ok(reddedilen((x) => x === 40) >= Math.min(bekleyen, son - saglam - (a.id === 10 ? atlayan : 0)), ileti);
          if (a.id !== 10) assert.equal(reddedilen(() => true), bekleyen, ileti);
        }
      }
    }
  });
});

describe('ürünün sayım geçmişinden hesabı (5494)', () => {
  const UC = duz(10, 20, 30);
  test('sıra dışı: bir adım öncülünden çok sayılmışsa, sonradan yetişilmiş olsa da', () => {
    for (const [satirlar, beklenen] of [
      [[saglam(10, 5), saglam(20, 5), saglam(30, 5)], false], [[saglam(20, 2), saglam(10, 2)], true], [[saglam(10, 5), saglam(20, 3), saglam(30, 4), saglam(20, 1)], true], [[saglam(10, 5), hurda(20, 3), saglam(20, 2)], false],
      [[saglam(10, 5), hurda(20, 3), saglam(20, 3)], true], [[bekler(10, 5), saglam(20, 5), karar(10, 5, 'red')], false], [[saglam(10, 6), saglam(20, 6), ayir(20, 7, 4), ayrilanKarari(20, 7, 4, 'red')], false], [[hurda(10, 2), saglam(20, 2)], false],
      [[saglam(20, 3), saglam(20, -3), saglam(10, 3), saglam(20, 3)], true],
    ] as const) assert.equal(kur(UC, ...satirlar as readonly GecisSayimi[][]).siraDisi(), beklenen, JSON.stringify(satirlar));
  });
  test('düz rota: dal, birleşme, kol ve bire bir olmayan adım yok', () => {
    const rota = (...a: GecisAdimi[]): boolean => kur(a, saglam(10, 1)).duzRota();
    assert.equal(kur(UC, saglam(10, 1)).duzRota(), true);
    assert.equal(rota({ id: 10, onculler: [] }, { id: 20, onculler: [] }, { id: 30, onculler: [oncul(10), oncul(20)] }), false);
    assert.equal(rota({ id: 10, onculler: [] }, { id: 20, onculler: [oncul(10)] }, { id: 30, onculler: [oncul(10)] }), false);
    // Ara adımı atlayan kol: tek başlangıç var ama son adıma iki yerden girilir.
    assert.equal(rota({ id: 10, onculler: [] }, { id: 20, onculler: [oncul(10)] }, { id: 30, onculler: [oncul(10), oncul(20)] }), false);
    for (const ek of [{ oran: 2 }, { cikan: 1 }, { giren: 1 }]) assert.equal(rota({ id: 10, onculler: [] }, { id: 20, onculler: [oncul(10, ek)] }), false, JSON.stringify(ek));
  });
  const urun = (g: AdimGecisi): number[] => HALLER.map((h) => g.sayilanlar(30).reduce((t, x) => (x.hal === h ? t + x.adet : t), 0));
  test('son adımın hurdası stokta ürünü eksiltmez: önce de sonra da sayılsa reddedilenin hepsi üründedir', () => {
    for (const satirlar of [
      [saglam(30, 3), hurda(30, 2), saglam(10, 5), bekler(20, 5), karar(20, 5, 'red')], [saglam(20, 3), saglam(30, 2), hurda(30, 2), bekler(10, 5), karar(10, 5, 'red'), hurda(30, 2)], [saglam(20, 5), saglam(30, 3), hurda(30, 2), bekler(10, 5), karar(10, 5, 'red')],
    ]) assert.deepEqual(urun(kur(UC, ...satirlar).stoktakiUrune()), [0, 0, satirlar.flat().reduce((t, s) => (s.isEmriId === 30 && s.tur === 'saglam' ? t + s.adet : t), 0)]);
    // Son satırsız hesap da aynı görünümdedir: hurda ürünün reddini eksiltmez.
    const hurdadanSonra = kur(UC, [saglam(30, 3), hurda(30, 2), saglam(10, 5), bekler(20, 5), karar(20, 5, 'red'), saglam(30, 1)].flat()).stoktakiUrune();
    assert.deepEqual(urun(hurdadanSonra.sonSatirsiz()), [0, 0, 3]);
    // Ara adımın hurdası üründen değildir, hesap olduğu gibidir.
    const ara = [saglam(10, 6), saglam(20, 6), hurda(20, 2), saglam(30, 4)];
    assert.deepEqual(urun(kur(UC, ...ara).stoktakiUrune()), urun(kur(UC, ...ara)));
  });
  test('sayımlar hangi sırayla girilirse girilsin, sonda reddedilenlerin hepsi ürünün kırmızısıdır; sayım eklendikçe kırmızı azalmaz', () => {
    for (let tohum = 1; tohum <= 600; tohum += 1) {
      const r = ureteci(tohum), n = 4 + r(8), kalan = new Map([[10, n], [20, n], [30, n]]), kararli = r(2) === 0 ? 10 : 20, satirlar: GecisSayimi[] = [];
      let acik = 0, red = 0, onceki = 0;
      while (acik > 0 || [...kalan.values()].some((k) => k > 0)) {
        const adimlar = [...kalan].filter(([, k]) => k > 0).map(([a]) => a);
        if (acik > 0 && (adimlar.length === 0 || r(4) === 0)) {
          const ret = r(3) > 0;
          satirlar.push(...karar(kararli, acik, ret ? 'red' : 'saglam'));
          red += ret ? acik : 0;
          acik = 0;
        } else {
          const a = adimlar[r(adimlar.length)]!, m = 1 + r(kalan.get(a)!), bekle = a === kararli && r(2) === 0;
          kalan.set(a, kalan.get(a)! - m);
          satirlar.push(...(bekle ? bekler : saglam)(a, m));
          acik += bekle ? m : 0;
        }
        const simdi = urun(kur(UC, satirlar).stoktakiUrune())[2]!;
        assert.ok(simdi >= onceki, `tohum ${String(tohum)}: ${String(onceki)} iken ${String(simdi)}`);
        onceki = simdi;
      }
      assert.deepEqual(urun(kur(UC, satirlar).stoktakiUrune()), [n - red, 0, red], `tohum ${String(tohum)}`);
    }
  });
  test('sayılmış parçayı reddeden karar: yoksa null, birden çoksa en çok parçayı reddeden; ileri geçmiş parça da sayılır (5563)', () => {
    const UC3 = duz(10, 20, 30), bak = (adim: number, ...l: GecisSayimi[][]) => kur(UC3, ...l).reddeden(adim);
    assert.equal(bak(30, saglam(10, 5), saglam(20, 5), saglam(30, 5)), null);
    assert.equal(bak(30, bekler(10, 3), saglam(20, 3), saglam(30, 3)), null, 'bekleyen karar ret değildir');
    assert.deepEqual(bak(30, bekler(10, 3), karar(10, 3, 'red'), saglam(20, 3), saglam(30, 3)), { isEmriId: 10, ayirmaId: null });
    const iki = [bekler(10, 1), karar(10, 1, 'red'), saglam(10, 5), bekler(20, 2), karar(20, 2, 'red'), saglam(20, 4), saglam(30, 6)];
    assert.deepEqual(bak(30, ...iki), { isEmriId: 20, ayirmaId: null });
    assert.deepEqual(bak(10, ...iki), { isEmriId: 10, ayirmaId: null }, 'sonraki operasyonun reddi önceki adımınkine karışmaz');
    assert.deepEqual(bak(30, saglam(10, 4), ayir(10, 7, 2), ayrilanKarari(10, 7, 2, 'red'), saglam(20, 4), saglam(30, 4)), { isEmriId: 10, ayirmaId: 7 });
  });
});

// 5841: ayrılıp kabul edilen parça, ayrıldığı adımdan sonraki adımın öncülüne katılır.
test('dışarıdan katılan, iki ardılı olan adımda bir kez sayılır', () => {
  const rota: GecisAdimi[] = [{ id: 10, onculler: [] }, { id: 20, onculler: [oncul(10, { giren: 3 })] }, { id: 30, onculler: [oncul(10, { giren: 3 })] }, { id: 40, onculler: [oncul(20), oncul(30, { giren: 2 })] }];
  const g = kur(rota, saglam(10, 6));
  assert.deepEqual([[10], [20], [30], [40], [10, 20, 30]].map((a) => g.disaridanKatilan(a)), [3, 0, 2, 0, 5]);
});
