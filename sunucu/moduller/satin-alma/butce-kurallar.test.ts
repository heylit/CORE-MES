import assert from 'node:assert/strict';
import test from 'node:test';
import type { AlimKalemi } from '#paylasilan/sozlesme/finans.ts';
import { artisSatirlari, baglananTutar, baskasinaKalan, butceSiniri, faturaDagilimi, payla, satirKalemi, type AlimPayiSatiri, type PaySatiri } from './butce-kurallar.ts';

const satir = (satirId: number, mal: number, birimNo: number | null = 1, kalem: PaySatiri['kalem'] = 'uretim_maliyeti'): PaySatiri => ({ satirId, mal, kalan: mal * 100, birimNo, kalem });

test('satirKalemi: üretime giden alım üretim maliyeti, genel gider kategorinin kalemi, bilinmeyen boş', () => {
  for (const yol of ['stok', 'emir', 'proje', 'fason'] as const) assert.equal(satirKalemi(yol, 'egitim'), 'uretim_maliyeti');
  assert.equal(satirKalemi('genel_gider', 'bakim_kalibrasyon'), 'bakim_kalibrasyon');
  assert.equal(satirKalemi('genel_gider', null), null);
  assert.equal(satirKalemi('bilinmiyor', 'egitim'), null);
});

test('5259 payla: ağırlıkla böler, kuruş kaybetmez; ağırlık yoksa eşit böler', () => {
  assert.deepEqual(payla(10_000, [1, 1, 1]), [3333, 3333, 3334]);
  assert.deepEqual(payla(12_000, [100, 20]), [10_000, 2000]);
  assert.deepEqual(payla(10_000, [0, 0, 0]), [3333, 3333, 3334]);
  assert.deepEqual([payla(10_000, [0, 5]), payla(0, [3, 4]), payla(500, [])], [[0, 10_000], [0, 0], []]);
});

test('5259 baskasinaKalan: teslim bitene dek ve son teslimden sonraki 30 gün sayılır, 31. gün düşer', () => {
  const kalan = (bugun: string, teslimBitti = true, sonTeslim: string | null = '2026-11-01') => baskasinaKalan({ pay: 12_000, teslimBitti, sonTeslim, bugun });
  assert.deepEqual([kalan('2026-11-01'), kalan('2026-11-30'), kalan('2026-12-01'), kalan('2026-12-02')], [12_000, 12_000, 12_000, 0]);
  assert.equal(kalan('2027-06-01', false), 12_000, 'teslimi süren satır beklenir');
  assert.equal(kalan('2027-06-01', false, null), 12_000);
  assert.equal(kalan('2026-11-01', true, null), 0, 'hiç teslim almadan kapanan siparişte beklenmez');
});

test('faturaDagilimi: eşlenen satırlar kendi birimine, siparişi aşan tutar belgeye kalır; toplam faturaya eşit', () => {
  const d = faturaDagilimi(100_000, [satir(1, 500), satir(2, 300, 2, 'egitim'), satir(3, 200, 1)], [{ satirId: 1, kurus: 40_000 }, { satirId: 2, kurus: 30_000 }, { satirId: 3, kurus: 10_000 }]);
  assert.deepEqual(d, {
    kaynak: 'esleme', paylar: [{ birimNo: 1, kalem: 'uretim_maliyeti', kurus: 50_000 }, { birimNo: 2, kalem: 'egitim', kurus: 30_000 }], belgeyeKalan: 20_000,
    satirPaylari: [{ satirId: 1, kurus: 40_000 }, { satirId: 2, kurus: 30_000 }, { satirId: 3, kurus: 10_000 }],
  });
});

test('faturaDagilimi: kısmen eşlenmiş faturanın artanı eşlenmemiş satırlara değerleri kadar dağılır, aşan bölüm belgeye kalır', () => {
  const satirlar = [satir(1, 600), satir(2, 300, 2, 'egitim'), satir(3, 100, 3)], e = [{ satirId: 1, kurus: 60_000 }];
  const paylar = (kurus: number, l = satirlar) => { const d = faturaDagilimi(kurus, l, e); return [d.kaynak, d.satirPaylari.map((x) => x.kurus), d.belgeyeKalan]; };
  assert.deepEqual(paylar(100_000), ['kismi', [60_000, 30_000, 10_000], 0]);
  assert.deepEqual(paylar(80_000), ['kismi', [60_000, 15_000, 5000], 0]);
  assert.deepEqual(paylar(107_000), ['kismi', [60_000, 30_000, 10_000], 7000]);
  assert.deepEqual(paylar(60_000), ['esleme', [60_000], 0]);
  assert.deepEqual(paylar(107_000, [satirlar[0]!, { ...satirlar[1]!, kalan: null }]), ['kismi', [60_000, 47_000], 0], 'kuru bilinmeyen siparişte sınır yok');
  assert.deepEqual(paylar(107_000, [satirlar[0]!, satir(2, 0)]), ['esleme', [60_000], 47_000]);
});

test('faturaDagilimi: eşleme yoksa sipariş satırlarının değeriyle bölünür, kuruş farkı son değerli satırda', () => {
  const d = faturaDagilimi(10_000, [satir(1, 1, 1), satir(2, 1, 2), satir(3, 1, null, null), satir(4, 0, 9)], []);
  assert.equal(d.kaynak, 'siparis');
  assert.deepEqual(d.satirPaylari, [{ satirId: 1, kurus: 3333 }, { satirId: 2, kurus: 3333 }, { satirId: 3, kurus: 3334 }]);
  assert.equal(d.belgeyeKalan, 0);
  assert.deepEqual(d.paylar.at(-1), { birimNo: null, kalem: null, kurus: 3334 });
});

test('faturaDagilimi: eşlenmemiş tutar başka faturalardan kalana gider; kalan yoksa mal değeriyle bölünür', () => {
  const satirlar = (a: number | null, b: number | null) => [{ ...satir(1, 100), kalan: a }, { ...satir(2, 20, 1, 'egitim'), kalan: b }];
  const paylar = (a: number | null, b: number | null) => faturaDagilimi(2400, satirlar(a, b), []).satirPaylari.map((x) => [x.satirId, x.kurus]);
  assert.deepEqual(paylar(0, 2000), [[2, 2400]]);
  assert.deepEqual(paylar(6000, 2000), [[1, 1800], [2, 600]]);
  assert.deepEqual([paylar(0, 0), paylar(null, 2000)], [[[1, 2000], [2, 400]], [[1, 2000], [2, 400]]]);
  const kismi = faturaDagilimi(5000, satirlar(0, 500), [{ satirId: 1, kurus: 4000 }]);
  assert.deepEqual([kismi.satirPaylari.at(-1), kismi.belgeyeKalan], [{ satirId: 2, kurus: 500 }, 500], 'başka faturayla kapanmış bölüm yeniden yazılmaz');
});

test('faturaDagilimi: başka siparişin eşlemesi sayılmaz; değersiz sipariş ve faturayı aşan eşleme dağıtılmaz', () => {
  assert.equal(faturaDagilimi(5000, [satir(1, 10)], [{ satirId: 77, kurus: 5000 }]).kaynak, 'siparis');
  const bos = { kaynak: 'dagitilamadi', paylar: [], belgeyeKalan: 5000, satirPaylari: [] };
  assert.deepEqual(faturaDagilimi(5000, [satir(1, 0)], []), bos);
  assert.deepEqual(faturaDagilimi(5000, [], []), bos);
  assert.deepEqual(faturaDagilimi(5000, [satir(1, 10)], [{ satirId: 1, kurus: 5001 }]), bos);
});

const g = { deger: 100_000, faturalanan: 0, teslimBitti: false, sonTeslim: null, sonFatura: null, bugun: '2027-06-30' };
test('baglananTutar: kısmi faturada kalan, pahalı faturada sıfır', () => {
  assert.deepEqual(baglananTutar(g), { kurus: 100_000, durum: 'acik', faturasiEksik: false });
  assert.equal(baglananTutar({ ...g, faturalanan: 60_000, sonFatura: '2027-06-01' }).kurus, 40_000);
  assert.equal(baglananTutar({ ...g, faturalanan: 120_000, sonFatura: '2027-06-01' }).kurus, 0);
});

test('baglananTutar: teslim bittikten sonraki ucuz fatura kalanı kapatır, önceki kapatmaz; yarım fatura kapatmaz ve eksik sayılır', () => {
  const f = { ...g, faturalanan: 90_000, teslimBitti: true, sonTeslim: '2027-06-10', sonFatura: '2027-06-10' };
  assert.equal(baglananTutar(f).kurus, 0);
  assert.deepEqual(baglananTutar({ ...f, faturalanan: 89_999 }), { kurus: 10_001, durum: 'acik', faturasiEksik: true });
  assert.deepEqual(baglananTutar({ ...f, sonFatura: '2027-06-09' }), { kurus: 10_000, durum: 'acik', faturasiEksik: false });
  assert.equal(baglananTutar({ ...f, teslimBitti: false, sonFatura: '2027-06-20' }).kurus, 10_000);
});

test('baglananTutar: teslimi bitmiş satırın faturalanmamış kalanı 90 günden sonra ayrı sayılır, kısmen faturalanmışınki de', () => {
  const f = { ...g, teslimBitti: true };
  assert.equal(baglananTutar({ ...f, sonTeslim: '2027-04-01' }).durum, 'acik');
  assert.deepEqual(baglananTutar({ ...f, sonTeslim: '2027-03-31' }), { kurus: 100_000, durum: 'faturasi_baglanmamis', faturasiEksik: false });
  assert.deepEqual(baglananTutar({ ...f, sonTeslim: '2027-03-31', faturalanan: 40_000, sonFatura: '2027-04-02' }), { kurus: 60_000, durum: 'faturasi_baglanmamis', faturasiEksik: false });
  assert.equal(baglananTutar({ ...f, teslimBitti: false, sonTeslim: '2027-01-01' }).durum, 'acik');
});

const pay = (kurus: number | null, ek: Partial<AlimPayiSatiri> = {}): AlimPayiSatiri => ({
  yil: 2030, birimNo: 1, kalem: 'egitim', kurus, birimYazili: true, paraBirimi: 'TRY', deger: kurus ?? 0, ...ek,
});

test('artisSatirlari: aynı birim, yıl ve kalem birlikte; azalan ve değişmeyen satır çıkmaz, birim değişince yeni birim tam artar', () => {
  assert.deepEqual(artisSatirlari([pay(100), pay(50)], [pay(120), pay(40)]).map((x) => x.kurus), [10]);
  assert.deepEqual(artisSatirlari([pay(100)], [pay(100)]), []);
  assert.deepEqual(artisSatirlari([pay(100)], [pay(90)]), []);
  assert.deepEqual(artisSatirlari([pay(100)], [pay(100, { birimNo: 2 })]).map((x) => [x.birimNo, x.kurus]), [[2, 100]]);
  assert.deepEqual(artisSatirlari([pay(100, { yil: 2029 })], [pay(100)]).map((x) => [x.yil, x.kurus]), [[2030, 100]]);
});
test('artisSatirlari: kuru bilinmeyen tutar değişmediyse artış yok, değiştiyse bilinmeyen artış', () => {
  const usd = (deger: number) => pay(null, { paraBirimi: 'USD', deger });
  assert.deepEqual(artisSatirlari([usd(5)], [usd(5)]), []);
  assert.deepEqual(artisSatirlari([usd(5)], [usd(4)]).map((x) => x.kurus), [null]);
});
test('butceSiniri: kalan kadar artış sığar, bir kuruş fazlası aşar; kalan artıştan öncedir', () => {
  const sinir = (artis: number | null, kullanilan: number, butce: [AlimKalemi, number][], ek: { kalem?: AlimKalemi | null; birimYazili?: boolean; birimNo?: number | null } = {}) => {
    const h = { yil: 2030, birimNo: ek.birimNo === undefined ? 1 : ek.birimNo, kalem: ek.kalem === undefined ? 'egitim' : ek.kalem };
    const [r] = butceSiniri([{ ...h, kurus: artis, birimYazili: ek.birimYazili ?? true }], butce.map(([kalem, kurus]) => ({ yil: 2030, birimNo: 1, kalem, kurus })), [{ ...h, kurus: kullanilan }]);
    return [r!.durum, r!.butce, r!.kalan];
  };
  assert.deepEqual(sinir(40, 100, [['egitim', 100]]), ['sigiyor', 100, 40]);
  assert.deepEqual(sinir(41, 101, [['egitim', 100]]), ['asiyor', 100, 40]);
  assert.deepEqual(sinir(1, 1, [['yatirim', 100]]), ['asiyor', 0, 0], 'birimin boş kalemi sıfır bütçedir');
  assert.deepEqual(sinir(1, 1, []), ['butcesiz', null, null]);
  assert.deepEqual(sinir(1, 1, [], { birimNo: null, birimYazili: false }), ['asiyor', null, null], 'birimi boş bırakmak sınırı dolanmaz');
  assert.deepEqual(sinir(90, 90, [['egitim', 50], ['yatirim', 50]], { kalem: null }), ['sigiyor', 100, 100], 'eşlenmemiş kalem birimin toplamıyla');
  assert.equal(sinir(null, 0, [['egitim', 100]])[0], 'hesaplanamadi');
});
test('butceSiniri: kalemi seçilmemiş kullanım öteki kalemlerin boşuna sayılır, sığmayanı bu kalemin kalanından düşer; sıra sonucu değiştirmez', () => {
  const h = { yil: 2030, birimNo: 1 };
  const sinir = (artis: number, kalem: AlimKalemi | null, butce: [AlimKalemi, number][], once: [AlimKalemi | null, number][]) => {
    const [r] = butceSiniri([{ ...h, kalem, kurus: artis, birimYazili: true }], butce.map(([k, kurus]) => ({ ...h, kalem: k, kurus })), [...once, [kalem, artis] as const].map(([k, kurus]) => ({ ...h, kalem: k, kurus })));
    return [r!.durum, r!.kalan];
  };
  assert.deepEqual(sinir(100, 'egitim', [['egitim', 100]], [[null, 100]]), ['asiyor', 0], 'aynı para iki kez onaylanmaz');
  assert.deepEqual(sinir(100, null, [['egitim', 100]], [['egitim', 100]]), ['asiyor', 0]);
  const iki: [AlimKalemi, number][] = [['egitim', 100], ['yatirim', 100]];
  assert.deepEqual(sinir(50, 'egitim', iki, [[null, 150]]), ['sigiyor', 50]);
  assert.deepEqual(sinir(51, 'egitim', iki, [[null, 150]]), ['asiyor', 50]);
  assert.deepEqual(sinir(150, null, iki, [['egitim', 50]]), ['sigiyor', 150]);
  assert.deepEqual(sinir(151, null, iki, [['egitim', 50]]), ['asiyor', 150]);
  assert.deepEqual(sinir(60, 'egitim', iki, [['yatirim', 130], [null, 40]]), ['sigiyor', 60], 'öteki kalemin aşımı bu kalemden düşmez');
  assert.deepEqual(sinir(61, 'egitim', iki, [['yatirim', 130], [null, 40]]), ['asiyor', 60]);
});
