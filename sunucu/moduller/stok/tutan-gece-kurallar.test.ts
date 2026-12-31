import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { type AcikSatir, type BilinmeyenGecisi, kontrolsuzAcilan, artArdaTemiz, geceDurumu, type GeceDurumu, geceFarklari, hataliPaylari, type GeceGirdisi, type GeceSatiri, type KapanisEnCok, kapanisiKiyasla, type KapanisSatiri, type OlaysizGiris } from './tutan-gece-kurallar.ts';
import type { AcilacakSatir } from './tutan-kurallar.ts';

// 5563 3b-1c: gece farklarının nedene ayrılması, kapanışın iki hesabı, art arda sayısı. Miktarlar binde tam sayıdır.
const satir = (bakiye: bigint, dilim: bigint, ek: Partial<GeceSatiri> = {}): GeceSatiri => ({ malzemeId: 1, konumId: 10, partiId: 5, statuId: null, kalite: 'red', bakiye, dilim, bilinmiyor: 0n, ...ek });
const BOS: GeceGirdisi = { onceki: { satirlar: [], bilinmeyen: new Map() }, satirlar: [], girisler: [], islenen: new Map(), hatalilar: [] };
const fark = (g: Partial<GeceGirdisi>): [string, bigint][] => geceFarklari({ ...BOS, ...g }).farklar.map((f) => [f.tur, f.miktar]);
const giris = (yol: OlaysizGiris['yol'], miktar: bigint, ek: Partial<OlaysizGiris> = {}): OlaysizGiris => ({ malzemeId: 1, konumId: 10, partiId: 5, statuId: null, kalite: 'red', yol, miktar, ...ek });
const bilinen = (onceden: bigint, olaysiz = 0n, ek = {}) => ({ malzemeId: 1, konumId: 10, partiId: 5, statuId: null, kalite: 'red', onceden, olaysiz, ...ek });

describe('5563 gece farkları', () => {
  test('kaydı tutan satır fark değildir; şartlı parçada süren tutma da değildir, serbest parçada farktır (19)', () => {
    assert.deepEqual(fark({ satirlar: [satir(5n, 5n), satir(0n, 3n, { kalite: 'sartli' })] }), []);
    assert.deepEqual(fark({ satirlar: [satir(0n, 3n, { kalite: 'serbest' })] }), [['serbestte', 3n]]);
  });
  test('her bozma kendi türünde (3)', () => {
    assert.deepEqual(fark({ satirlar: [satir(5n, 2n)] }), [['kayitsiz', 3n]]);
    assert.deepEqual(fark({ satirlar: [satir(2n, 5n)] }), [['stokta-yok', 3n]]);
    // Eksideki satırda kayıt da yoksa fark yoktur; varsa bütünü farktır.
    assert.deepEqual([fark({ satirlar: [satir(-2n, 0n)] }), fark({ satirlar: [satir(-2n, 3n)] })], [[], [['stokta-yok', 3n]]]);
    assert.deepEqual(fark({ satirlar: [satir(5n, 1n, { bilinmiyor: 4n })] }), [['bilinmeyen', 4n]]);
    assert.deepEqual(fark({ satirlar: [], islenen: new Map([[1, { tutmayaniBirakti: 2n, oncedenBilinmeyen: 0n }]]) }), [['tutmayani-birakan', 2n]]);
    assert.deepEqual(fark({ hatalilar: [{ kayit: '7', malzemeId: 1, pay: 5n, dilim: 2n }, { kayit: '8', malzemeId: 1, pay: 1n, dilim: 1n }] }), [['hatali-adedi', 3n]]);
  });
  test('hatalı kaydının payı malzeme başınadır; payı bilinmeyen kıyaslanmaz', () => {
    const h = { kayit: '7', adet: 3, lotAdedi: 3, ayrilan: [{ malzemeId: 1, miktar: 15_000n }, { malzemeId: 2, miktar: 600n }], dilimler: [{ malzemeId: 1, miktar: 15_000n }, { malzemeId: 3, miktar: 9_000n }] };
    assert.deepEqual(hataliPaylari(h), [{ kayit: '7', malzemeId: 1, pay: 15_000n, dilim: 15_000n }, { kayit: '7', malzemeId: 2, pay: 600n, dilim: 0n }]);
    // Adedi azalan kaydın payı da azalır.
    assert.deepEqual(hataliPaylari({ ...h, adet: 2 }).map((x) => x.pay), [10_000n, 400n]);
    assert.deepEqual([hataliPaylari({ ...h, lotAdedi: null }), hataliPaylari({ ...h, ayrilan: [] })], [[], []]);
  });
  test('ilk gece eksik "kayıttan önce"dir; ertesi gece yalnız azalabilir, artan kadarı farktır (4, 14)', () => {
    const ilk = geceFarklari({ ...BOS, onceki: null, satirlar: [satir(5n, 0n)] });
    assert.deepEqual([ilk.farklar, ilk.bilinen.map((b) => b.onceden)], [[], [5n]]);
    const onceki = { satirlar: ilk.bilinen, bilinmeyen: ilk.bilinmeyen };
    for (const [m, beklenen] of [[5n, []], [3n, []], [6n, [['kayitsiz', 1n]]]] as const) assert.deepEqual(fark({ onceki, satirlar: [satir(m, 0n)] }), beklenen);
    // Aynı satırda kaydı olan parçadan bir adet silinirse görünür.
    assert.deepEqual(fark({ onceki, satirlar: [satir(8n, 2n)] }), [['kayitsiz', 1n]]);
  });
  test('olaysız yol yalnız kendi satırında, girdiği kadar açıklar (4, 14)', () => {
    assert.deepEqual(fark({ satirlar: [satir(4n, 0n)], girisler: [giris('olaysiz', 4n)] }), []);
    assert.deepEqual(fark({ satirlar: [satir(5n, 0n)], girisler: [giris('olaysiz', 4n)] }), [['kayitsiz', 1n]]);
    assert.deepEqual(fark({ satirlar: [satir(4n, 0n, { konumId: 11 })], girisler: [giris('olaysiz', 4n)] }), [['kayitsiz', 4n]]);
  });
  test('bilinen parça taşınınca açıklaması ardından gider; taşınandan ve ayrılandan çoğu açıklanmaz', () => {
    const onceki = { satirlar: [bilinen(5n)], bilinmeyen: new Map<number, bigint>() }, tasindi = giris('tasima', 3n, { konumId: 11 });
    const s = geceFarklari({ ...BOS, onceki, satirlar: [satir(2n, 0n), satir(3n, 0n, { konumId: 11 })], girisler: [tasindi] });
    assert.deepEqual([s.farklar, s.bilinen.map((b) => [b.konumId, b.onceden])], [[], [[10, 2n], [11, 3n]]]);
    // Kaynağında 5 durmaya devam ediyorsa taşınan parça bilinen parça değildir.
    assert.deepEqual(fark({ onceki, satirlar: [satir(5n, 0n), satir(3n, 0n, { konumId: 11 })], girisler: [tasindi] }), [['kayitsiz', 3n]]);
    assert.deepEqual(fark({ onceki, satirlar: [satir(1n, 0n), satir(4n, 0n, { konumId: 11 })], girisler: [tasindi] }), [['kayitsiz', 1n]]);
    // Kayıttan önceki malzemeden yapılan ürün ve geri dönen çıkış.
    assert.deepEqual(fark({ satirlar: [satir(2n, 0n)], girisler: [giris('donusum', 2n)] }), []);
    // Fark değildir ama girdisinin kaydı aynı gün eksik kalmış olabilir: adedi ayrıca yazılır; ilk gecede sayılmaz.
    const dogan = { ...BOS, satirlar: [satir(2n, 0n)], girisler: [giris('donusum', 2n)] };
    assert.deepEqual([geceFarklari(dogan).donusumden, geceFarklari({ ...dogan, onceki: null }).donusumden], [2n, 0n]);
    assert.deepEqual(fark({ satirlar: [satir(2n, 0n)], girisler: [giris('donen', 1n)] }), [['kayitsiz', 1n]]);
  });
  test('kayıttan önce tutulmuş parçanın bırakılması ve geri dönmesi açıklanır, fazlası açıklanmaz', () => {
    const onceki = { satirlar: [bilinen(5n)], bilinmeyen: new Map([[1, 2n]]) }, islenen = (t: bigint, b: bigint) => new Map([[1, { tutmayaniBirakti: t, oncedenBilinmeyen: b }]]);
    assert.deepEqual(fark({ onceki, satirlar: [satir(2n, 0n)], islenen: islenen(3n, 0n) }), []);
    assert.deepEqual(fark({ onceki, satirlar: [satir(2n, 0n)], islenen: islenen(4n, 0n) }), [['tutmayani-birakan', 1n]]);
    assert.deepEqual(fark({ onceki, satirlar: [satir(8n, 0n, { bilinmiyor: 3n })], islenen: islenen(0n, 1n) }), []);
    assert.deepEqual(fark({ onceki, satirlar: [satir(9n, 0n, { bilinmiyor: 4n })], islenen: islenen(0n, 1n) }), [['bilinmeyen', 1n]]);
  });
  test('kimin tuttuğu bilinmeyen parça sayılınca nedeni ürüne, ürün azaltılınca geri geçer; yalnız kaynaktan ayrılmış bilinen kadar', () => {
    const gecis = (kaynak: number, hedef: number, miktar: bigint, urun = miktar): BilinmeyenGecisi => ({ kaynak, hedef, miktar, urun });
    const kimin = (malzemeId: number, n: bigint): GeceSatiri => satir(n, 0n, { malzemeId, bilinmiyor: n }), onceki = (l: [number, bigint][]) => ({ satirlar: [], bilinmeyen: new Map(l) });
    const bak = (g: Partial<GeceGirdisi>): unknown => { const s = geceFarklari({ ...BOS, ...g }); return [s.farklar.map((f) => [f.malzemeId, f.tur, f.miktar]), [...s.bilinmeyen].sort()]; };
    assert.deepEqual(bak({ onceki: onceki([[1, 3n]]), satirlar: [kimin(1, 2n), kimin(2, 1n)], gecisler: [gecis(1, 2, 1n)] }), [[], [[1, 2n], [2, 1n]]]);
    // Geçen 1, üründe 2; kaynakta ayrılan 1 iken geçen 2; hiç geçiş yok.
    assert.deepEqual(bak({ onceki: onceki([[1, 3n]]), satirlar: [kimin(1, 2n), kimin(2, 2n)], gecisler: [gecis(1, 2, 1n)] }), [[[2, 'bilinmeyen', 1n]], [[1, 2n], [2, 1n]]]);
    assert.deepEqual(bak({ onceki: onceki([[1, 3n]]), satirlar: [kimin(1, 2n), kimin(2, 2n)], gecisler: [gecis(1, 2, 2n)] }), [[[2, 'bilinmeyen', 1n]], [[1, 2n], [2, 1n]]]);
    assert.deepEqual(bak({ onceki: onceki([[1, 3n]]), satirlar: [kimin(2, 1n)] }), [[[2, 'bilinmeyen', 1n]], []]);
    // Aradan geçtiği malzemede kalmayan; aynı gece gidip dönen; birimi değişen (2 kg'dan 5 adet).
    assert.deepEqual(bak({ onceki: onceki([[1, 3n]]), satirlar: [kimin(3, 3n)], gecisler: [gecis(1, 2, 3n), gecis(2, 3, 3n)] }), [[], [[3, 3n]]]);
    assert.deepEqual(bak({ onceki: onceki([[1, 3n]]), satirlar: [kimin(1, 3n)], gecisler: [gecis(1, 2, 3n), gecis(2, 1, 3n)] }), [[], [[1, 3n]]]);
    assert.deepEqual(bak({ onceki: onceki([[1, 2000n]]), satirlar: [kimin(2, 5000n)], gecisler: [gecis(1, 2, 2000n, 5000n)] }), [[], [[2, 5000n]]]);
    assert.deepEqual(bak({ onceki: onceki([[1, 1000n]]), satirlar: [kimin(2, 5000n)], gecisler: [gecis(1, 2, 2000n, 5000n)] }), [[[2, 'bilinmeyen', 2500n]], [[2, 2500n]]]);
    // Kaynağın ilk gecesi: hepsi kayıttan öncedir. Karşılaştırılmayan ürüne geçen ertesi geceye saklanır.
    assert.deepEqual(bak({ onceki: onceki([]), ilkler: new Set([1]), islenen: new Map([[1, { tutmayaniBirakti: 0n, oncedenBilinmeyen: 0n }]]), satirlar: [kimin(2, 2n)], gecisler: [gecis(1, 2, 2n)] }), [[], [[2, 2n]]]);
    assert.deepEqual(bak({ onceki: onceki([[1, 3n]]), satirlar: [kimin(1, 1n)], gecisler: [gecis(1, 2, 2n)], bakilmayan: new Set([2]) }), [[], [[1, 1n], [2, 2n]]]);
    // Aynı arada geçip bırakılan, kaydı bilinmeyen parçanın bırakılmasıdır; tutması yazılmamış parçanınki değildir.
    const birakti = (tutmayaniBirakti: bigint, bilinmeyeniBirakti: bigint) => new Map([[2, { tutmayaniBirakti, bilinmeyeniBirakti, oncedenBilinmeyen: 0n }]]);
    assert.deepEqual(bak({ onceki: onceki([[1, 3n]]), islenen: birakti(2n, 2n), gecisler: [gecis(1, 2, 2n)] }), [[], []]);
    assert.deepEqual(bak({ onceki: onceki([[1, 3n]]), islenen: birakti(2n, 0n), gecisler: [gecis(1, 2, 2n)] }), [[[2, 'tutmayani-birakan', 2n]], []]);
    assert.deepEqual(bak({ onceki: onceki([[2, 3n]]), satirlar: [kimin(2, 1n)], islenen: birakti(3n, 2n) }), [[[2, 'tutmayani-birakan', 1n]], [[2, 1n]]]);
  });
  test('kapanışta kararı verilemediği için açılan parça serbestte bilinir: yerinde ya da aynı lotun girdiği satırda, o kadar', () => {
    const acik = (miktar: bigint, ek: Partial<AcikSatir> = {}): AcikSatir => ({ malzemeId: 1, konumId: 10, partiId: 5, statuId: null, kalite: 'serbest', miktar, ...ek });
    const serbest = (dilim: bigint, ek: Partial<GeceSatiri> = {}): GeceSatiri => satir(0n, dilim, { kalite: 'serbest', ...ek });
    const bak = (satirlar: GeceSatiri[], bilinenler: AcikSatir[], girisler: AcikSatir[] = []): unknown => {
      const s = geceFarklari({ ...BOS, satirlar, acik: { bilinen: bilinenler, girisler } });
      return [s.farklar.map((f) => [f.tur, f.miktar]), s.acik.map((x) => [x.konumId, x.miktar])];
    };
    assert.deepEqual(bak([serbest(2n)], [acik(2n)]), [[], [[10, 2n]]]);
    assert.deepEqual(bak([serbest(3n)], [acik(2n)]), [[['serbestte', 1n]], [[10, 2n]]]);
    assert.deepEqual(bak([serbest(1n)], [acik(2n)]), [[], [[10, 1n]]]);
    const oteki = { konumId: 11 };
    assert.deepEqual(bak([serbest(1n), serbest(1n, oteki)], [acik(2n)], [acik(1n, oteki)]), [[], [[10, 1n], [11, 1n]]]);
    assert.deepEqual(bak([serbest(1n), serbest(1n, oteki)], [acik(2n)]), [[['serbestte', 1n]], [[10, 1n]]]);
    assert.deepEqual(bak([serbest(2n), serbest(1n, oteki)], [acik(2n)], [acik(1n, oteki)]), [[['serbestte', 1n]], [[10, 2n]]]);
    assert.deepEqual(bak([serbest(1n, { malzemeId: 2 })], [acik(2n)], [acik(1n, { malzemeId: 2 })]), [[['serbestte', 1n]], []]);
  });
  test('kaydı olmayan bilinen parça uygunsuzluğa alınınca gece temiz kalır; aynı parça hem onu hem bırakılanı açıklamaz', () => {
    const onceki = { satirlar: [bilinen(5n)], bilinmeyen: new Map<number, bigint>() }, birakti = (t: bigint) => new Map([[1, { tutmayaniBirakti: t, oncedenBilinmeyen: 0n }]]);
    const alindi = [satir(5n, 0n, { bilinmiyor: 2n })];
    const s = geceFarklari({ ...BOS, onceki, satirlar: alindi });
    assert.deepEqual([s.farklar, s.bilinen.map((b) => b.onceden), s.bilinmeyen.get(1)], [[], [3n], 2n]);
    assert.deepEqual(fark({ onceki, satirlar: alindi, islenen: birakti(2n) }), [['tutmayani-birakan', 2n]]);
    assert.deepEqual(fark({ onceki, satirlar: [satir(3n, 0n, { bilinmiyor: 2n })], islenen: birakti(2n) }), []);
    assert.deepEqual(fark({ onceki, satirlar: [satir(6n, 0n, { bilinmiyor: 6n })] }), [['bilinmeyen', 1n]]);
    // Aynı gün kaydı olmadan girip uygunsuzluğa alınan.
    for (const yol of ['olaysiz', 'donusum', 'donen'] as const) {
      assert.deepEqual(fark({ satirlar: [satir(2n, 0n, { bilinmiyor: 2n })], girisler: [giris(yol, 2n)] }), [], yol);
      assert.deepEqual(fark({ satirlar: [satir(3n, 0n, { bilinmiyor: 3n })], girisler: [giris(yol, 2n)] }), [['bilinmeyen', 1n]], yol);
    }
    assert.deepEqual(fark({ satirlar: [satir(4n, 0n, { bilinmiyor: 2n })], girisler: [giris('donusum', 2n)] }), [['bilinmeyen', 2n]]);
  });
});

describe('5563 kapanışın iki hesabı', () => {
  const stok = (ek: Partial<KapanisSatiri>, konum = 10): KapanisSatiri => ({ konum, statu: null, enCok: '0.000', yolda: '0.000', sayim: '0.000', bekleyen: '0.000', sayilan: '0.000', kontrolsuz: '0.000', ...ek });
  const enCok = (satirlar: KapanisSatiri[], ek: Partial<KapanisEnCok> = {}, belirsiz = '0.000'): KapanisEnCok => ({ lotlar: [{ parti: 5, belirsiz, satirlar }], acikta: [], hareketler: [], ...ek });
  const kayit = (acilan: bigint, bekleyen = 0n, ek: Partial<AcilacakSatir> = {}): AcilacakSatir => ({ konumId: 10, partiId: 5, statuId: null, acilan: acilan * 1000n, bekleyen: bekleyen * 1000n, bilinmiyor: 0n, ...ek });
  const birakilan = (n: bigint, ek = {}) => ({ konumId: 10, partiId: 5, statuId: null, miktar: n * 1000n, ...ek });
  const bak = (...g: Parameters<typeof kapanisiKiyasla>): unknown[] => { const s = kapanisiKiyasla(...g); return [s.sinif, s.fazla / 1000n, s.az / 1000n, s.aciklanan / 1000n, s.bekleyen / 1000n]; };
  const sekiz = enCok([stok({ enCok: '8.000' })]);
  test('bütünü, azı ve hiçbiri bırakılan; iki yöndeki fark (8)', () => {
    assert.deepEqual(bak(true, sekiz, [kayit(8n)], [birakilan(8n)]), ['esit', 0n, 0n, 0n, 0n]);
    assert.deepEqual(bak(true, sekiz, [kayit(8n)], [birakilan(3n)]), ['kismi', 0n, 0n, 0n, 0n]);
    assert.deepEqual(bak(true, sekiz, [kayit(9n)], [birakilan(8n)]), ['fark', 1n, 0n, 0n, 0n]);
    assert.deepEqual(bak(true, sekiz, [kayit(6n)], [birakilan(8n)]), ['fark', 0n, 2n, 0n, 0n]);
    assert.deepEqual(bak(false, null, [], []), ['birakmayan', 0n, 0n, 0n, 0n]);
  });
  test('toplam aynı, satır yanlış: fark sayılır (15)', () => {
    assert.deepEqual(bak(true, sekiz, [kayit(8n, 0n, { konumId: 11 })], [birakilan(8n)]), ['fark', 8n, 8n, 0n, 0n]);
    assert.deepEqual(bak(true, sekiz, [kayit(8n, 0n, { partiId: 6 })], [birakilan(8n)]), ['fark', 8n, 8n, 0n, 0n]);
  });
  test('karşılaştırılamayan eşit sayılmaz: bildirilmemiş, belirsizli, kaydı bilinmeyen, lotsuzu tutmayan, payı saklanmamış', () => {
    for (const s of [
      bak(true, null, [kayit(8n)], [birakilan(8n)]), bak(true, enCok([stok({ enCok: '8.000' })], {}, '2.000'), [kayit(8n)], [birakilan(8n)]), bak(true, sekiz, [kayit(8n, 0n, { bilinmiyor: 1n })], [birakilan(8n)]),
      bak(true, enCok([]), [kayit(4n, 0n, { partiId: null })], [birakilan(3n, { partiId: null })]), bak(true, sekiz, null, [birakilan(8n)]),
    ]) assert.equal(s[0], 'karsilastirilamadi');
  });
  test('bilinen kural yalnız kendi adedi kadar açıklar', () => {
    assert.deepEqual(bak(true, enCok([stok({ enCok: '5.000', yolda: '3.000' })]), [kayit(8n)], [birakilan(5n)]), ['esit', 0n, 0n, 0n, 0n]);
    assert.deepEqual(bak(true, enCok([stok({ enCok: '8.000', sayim: '2.000' })]), [kayit(6n)], [birakilan(8n)]), ['esit', 0n, 0n, 0n, 0n]);
    assert.deepEqual(bak(true, enCok([stok({ enCok: '5.000', sayilan: '2.000' })]), [kayit(8n)], [birakilan(5n)]), ['fark', 1n, 0n, 2n, 0n]);
    assert.deepEqual(bak(true, enCok([stok({ enCok: '3.000', kontrolsuz: '3.000' })]), [kayit(0n, 3n)], [birakilan(3n)]), ['aciklanan', 0n, 0n, 3n, 0n]);
    assert.deepEqual(bak(true, enCok([], { acikta: [5] }), [kayit(3n)], []), ['aciklanan', 0n, 0n, 3n, 0n]);
  });
  test('kararı verilemediği için açılan parça satır satır döner: kaydın beklettiği ve stokun açtığı kadar', () => {
    const l = (kayitta: AcilacakSatir[], e = enCok([stok({ enCok: '3.000', kontrolsuz: '2.000' }), stok({ enCok: '1.000' }, 11)])) => kontrolsuzAcilan(e, kayitta).map((x) => [x.konumId, x.partiId, x.miktar / 1000n]);
    assert.deepEqual(l([kayit(1n, 2n), kayit(1n, 0n, { konumId: 11 })]), [[10, 5, 2n]]);
    assert.deepEqual(l([kayit(2n, 1n)]), [[10, 5, 1n]]);
    assert.deepEqual(l([kayit(3n)]), []);
    assert.deepEqual(l([kayit(1n, 2n)], enCok([stok({ enCok: '3.000', kontrolsuz: '2.000' })], { acikta: [5] })), []);
    assert.deepEqual([kontrolsuzAcilan(null, [kayit(1n, 2n)]), kontrolsuzAcilan(enCok([stok({ enCok: '2.000', kontrolsuz: '2.000' })]), null)], [[], []]);
  });
  test('bekleyene dönen ayrıdır: reddedilmişi bekler saymak ayrı sınıf, bekleyeni açmak tehlikeli yöndür (15)', () => {
    const iki = enCok([stok({ enCok: '5.000', bekleyen: '2.000' })]);
    assert.deepEqual(bak(true, iki, [kayit(3n, 2n)], [birakilan(5n)]), ['esit', 0n, 0n, 0n, 0n]);
    assert.deepEqual(bak(true, iki, [kayit(3n, 6n)], [birakilan(5n)]), ['bekleyen', 0n, 0n, 0n, 4n]);
    assert.deepEqual(bak(true, iki, [kayit(5n)], [birakilan(5n)]), ['fark', 2n, 2n, 0n, 0n]);
  });
});

describe('5563 gecenin hükmü ve art arda sayısı', () => {
  const g = { ilk: false, fark: false, eksik: false, yenidenBasladi: false, tutulan: 5n, tutanHareket: 1 };
  test('hüküm: fark ve eksik önce gelir; bakılacak parçası ya da hareketi olmayan gece temiz değildir (22)', () => {
    assert.deepEqual([
      geceDurumu(g), geceDurumu({ ...g, fark: true, eksik: true }), geceDurumu({ ...g, eksik: true, yenidenBasladi: true }), geceDurumu({ ...g, ilk: true }), geceDurumu({ ...g, yenidenBasladi: true }),
      geceDurumu({ ...g, tutulan: 0n }), geceDurumu({ ...g, tutanHareket: 0 }),
    ], ['temiz', 'farkli', 'yarim', 'ilk', 'yeniden', 'bos', 'bos']);
  });
  test('bos ve yeniden gece ne ekler ne koparır; fark, yarım gece ve satırı olmayan gün koparır (5, 17, 18)', () => {
    const say = (...l: (GeceDurumu | null)[]): number => artArdaTemiz(l.flatMap((durum, i) => (durum === null ? [] : [{ gun: `2026-12-${String(28 + i)}`.replace('2026-12-32', '2027-01-01').replace('2026-12-33', '2027-01-02'), durum }])));
    assert.equal(say('ilk', 'temiz', 'bos', 'temiz', 'yeniden', 'temiz'), 3);
    assert.equal(say('temiz', 'farkli', 'temiz'), 1);
    assert.equal(say('temiz', 'yarim'), 0);
    assert.equal(say('temiz', null, 'temiz', 'temiz'), 2);
    assert.equal(say(), 0);
  });
});
