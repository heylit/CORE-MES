import assert from 'node:assert/strict';
import test from 'node:test';
import { baglananTutar, faturaDagilimi, satirKalemi, type PaySatiri } from './butce-kurallar.ts';

const satir = (satirId: number, mal: number, birimNo: number | null = 1, kalem: PaySatiri['kalem'] = 'uretim_maliyeti'): PaySatiri => ({ satirId, mal, kalan: mal * 100, birimNo, kalem });

test('satirKalemi: üretime giden alım üretim maliyeti, genel gider kategorinin kalemi, bilinmeyen boş', () => {
  for (const yol of ['stok', 'emir', 'proje', 'fason'] as const) assert.equal(satirKalemi(yol, 'egitim'), 'uretim_maliyeti');
  assert.equal(satirKalemi('genel_gider', 'bakim_kalibrasyon'), 'bakim_kalibrasyon');
  assert.equal(satirKalemi('genel_gider', null), null);
  assert.equal(satirKalemi('bilinmiyor', 'egitim'), null);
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
