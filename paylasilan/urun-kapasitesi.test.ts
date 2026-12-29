import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  aydanSonra, ayMi, aySirasi, urunKapasiteSonuclari, urunSirasi, vardiyaAdedi,
  type HesapAyari, type HesapIstasyonu, type HesapOperasyonu, type HesapUrunu, type UrunSonucu,
} from './urun-kapasitesi.ts';

const HEPSI: HesapAyari = { paylas: true, oneUret: true };
const ist = (id: number, saat: (number | null)[], altSinir = false): HesapIstasyonu => ({ id, altSinir, kapasiteDk: saat.map((s) => (s === null ? null : s * 60)) });
const op = (istasyonId: number | null, adet: number[], dk: number | null, ek: Partial<HesapOperasyonu> = {}): HesapOperasyonu => ({
  istasyonId, fason: false, adet: dk === null ? adet.map(() => 0) : adet, yukDk: adet.map((a) => a * (dk ?? 0)), suresizAdet: dk === null ? adet.reduce((a, b) => a + b, 0) : 0, birimDk: dk, ...ek,
});
const urun = (id: number, talep: number[], oplar: HesapOperasyonu[], bilinmeyenVar = false): HesapUrunu => ({ id, talep, oplar, bilinmeyenVar });
const coz = (urunler: HesapUrunu[], istasyonlar: HesapIstasyonu[], ay: number, ayar = HEPSI): Map<number, UrunSonucu> => urunKapasiteSonuclari(urunler, istasyonlar, ay, ayar);
const yakin = (a: number, b: number, ileti?: string): void => { assert.ok(Math.abs(a - b) < 1e-6, `${ileti ?? ''} ${String(a)} != ${String(b)}`); };

describe('ürün kapasite planı hesabı (5548, saf)', () => {
  test('K1: kullanıcının tablosu: 5,928 dk günde 68,8; 25,266 dk günde 16,1 adet (480 dk, %85); süre yoksa sayı yok', () => {
    assert.equal(Math.round(vardiyaAdedi(1, 1, 1, 0.85, 5.928)! * 10) / 10, 68.8);
    assert.equal(Math.round(vardiyaAdedi(1, 1, 1, 0.85, 25.266)! * 10) / 10, 16.1);
    assert.equal(vardiyaAdedi(1, 1, 1, 0.85, 0), null);
  });

  test('K2, K20: 100 saatlik istasyonda A 60 + 60, B 80 saat: 30, 30, 40 düşer; toplam kapasiteyi aşmaz', () => {
    const s = coz([urun(1, [60], [op(7, [60], 60), op(7, [60], 60)]), urun(2, [80], [op(7, [80], 60)])], [ist(7, [100])], 1);
    const dusen = [...s.values()].flatMap((u) => u.oplar.map((o) => o.dusenDk[0]! / 60));
    assert.deepEqual(dusen.map((x) => Math.round(x * 1000) / 1000), [30, 30, 40]);
    const a = s.get(1)!;
    assert.deepEqual([a.durum, Math.round(a.acik[0]!), Math.round(a.karsilanan[0]!), a.paylasilan], ['eksik', 30, 30, [7]]);
    yakin(a.oplar[0]!.oteki[0]! / 60, 40);
  });

  test('K20: her ay önceki açık + talep = karşılanan + kalan açık; açık devreder, boş ay kapatır', () => {
    const talep = [150, 50, 0, 120];
    const u = coz([urun(1, talep, [op(7, talep, 60)])], [ist(7, [100, 100, 100, 100])], 4, { paylas: true, oneUret: false }).get(1)!;
    assert.deepEqual(u.acik.map(Math.round), [50, 0, 0, 20]);
    assert.equal(u.durum, 'eksik');
    assert.equal(u.ilkAcik, 0);
    talep.forEach((t, i) => { yakin((i === 0 ? 0 : u.acik[i - 1]!) + t, u.karsilanan[i]! + u.acik[i]!, `ay ${String(i)}`); });
  });

  test('önceki boş aylarda yapılan adet ayrı yazılır: yapılabilir + önceden = karşılanan', () => {
    const u = coz([urun(1, [0, 250], [op(7, [0, 250], 60), op(8, [0, 250], 6)])], [ist(7, [100, 100]), ist(8, [100, 100])], 2).get(1)!;
    assert.deepEqual([Math.round(u.onceden[1]!), Math.round(u.karsilanan[1]!), Math.round(u.acik[1]!)], [100, 200, 50]);
    yakin(u.oplar[0]!.yapilabilir[1]! + u.oplar[0]!.onceden[1]!, u.karsilanan[1]!);
    assert.deepEqual(coz([urun(1, [0, 250], [op(7, [0, 250], 60)])], [ist(7, [100, 100])], 2, { paylas: true, oneUret: false }).get(1)!.onceden, [0, 0]);
  });

  test('yarım parçanın altındaki açık sayılmaz; geri kaldığı kesin ürün sonucu eksik olsa da öne sıralanır', () => {
    const u = coz([urun(1, [100.4], [op(7, [100.4], 60)])], [ist(7, [100])], 1).get(1)!;
    assert.deepEqual([u.durum, u.sonAcik, u.ilkAcik], ['yetisir', 0, null]);
    // Eşiğin altındaki artık sonraki ayda eksi adet yazdırmaz.
    const e = coz([urun(1, [100.4, 0.3], [op(7, [100.4, 0.3], 60)])], [ist(7, [100, 0])], 2).get(1)!;
    assert.deepEqual([e.acik[0], Math.round(e.acik[1]!), e.karsilanan[1]], [0, 1, 0]);
    const b = (durum: UrunSonucu['durum'], enAcik: number) => ({ durum, sonAcik: 0, enAcik }) as UrunSonucu;
    assert.deepEqual([b('bilinmiyor', 0), b('gec', 3), b('bilinmiyor', 9)].sort(urunSirasi).map((x) => x.enAcik), [9, 3, 0]);
  });

  test('hazırlık süreden düşer: yapılabilir adet, yetmeyen ayda karşılanan adettir; yeten ayda kalan süreden hesaplanır', () => {
    const hazirlikli = (adet: number) => urun(1, [adet], [op(7, [adet], 60, { yukDk: [adet * 60 + 600] })]);
    const dar = coz([hazirlikli(150)], [ist(7, [100])], 1).get(1)!;
    yakin(dar.oplar[0]!.yapilabilir[0]!, dar.karsilanan[0]!);
    yakin(dar.oplar[0]!.yapilabilir[0]!, 150 * (100 / 160));
    yakin(coz([hazirlikli(50)], [ist(7, [100])], 1).get(1)!.oplar[0]!.yapilabilir[0]!, 90);
  });

  test('boş ayda öne üretme açığı kapatır; kapalıyken kapatmaz; 12 ayın sonunda açık yoksa "gec"', () => {
    const talep = [0, 150, 0];
    const girdi = [urun(1, talep, [op(7, talep, 60)])];
    assert.equal(coz(girdi, [ist(7, [100, 100, 100])], 3).get(1)!.durum, 'yetisir');
    const kapali = coz(girdi, [ist(7, [100, 100, 100])], 3, { paylas: true, oneUret: false }).get(1)!;
    assert.deepEqual([kapali.durum, kapali.acik.map(Math.round)], ['gec', [0, 50, 0]]);
  });

  test('K7: darboğaz açık veren aydaki istasyondur, yıl toplamı değil; öteki ürün yoksa "paylaşıldı" denmez', () => {
    // İstasyon 1 yılın bütününde daha yüklü ama hiçbir ayda taşmaz; istasyon 2 yalnız ilk ayda taşar.
    const s = coz([urun(1, [100, 100], [op(1, [100, 100], 54), op(2, [100, 0], 60)])], [ist(1, [100, 100]), ist(2, [60, 300])], 2, { paylas: true, oneUret: false }).get(1)!;
    assert.deepEqual(s.darbogazlar, [2]);
    assert.deepEqual(s.paylasilan, []);
    assert.equal(s.oplar[1]!.paylasildi[0], false);
  });

  test('öteki ürünler sayılmayınca her ürün istasyonu tek başına kullanır', () => {
    const girdi = [urun(1, [60], [op(7, [60], 60)]), urun(2, [80], [op(7, [80], 60)])];
    assert.equal(coz(girdi, [ist(7, [100])], 1).get(1)!.durum, 'eksik');
    assert.equal(coz(girdi, [ist(7, [100])], 1, { paylas: false, oneUret: true }).get(1)!.durum, 'yetisir');
  });

  test('K8: süresi olmayan operasyon, istasyonu ya da takvimi bilinmeyen adım ve görülemeyen kaynak varken "yetişir" denmez', () => {
    const iyi = op(7, [10], 60);
    const durumu = (u: HesapUrunu, i = [ist(7, [100])]) => coz([u], i, 1).get(1)!.durum;
    assert.equal(durumu(urun(1, [10], [iyi])), 'yetisir');
    assert.equal(durumu(urun(1, [10], [iyi, op(7, [10], null)])), 'bilinmiyor');
    assert.equal(durumu(urun(1, [10], [op(null, [10], 60)])), 'bilinmiyor');
    assert.equal(durumu(urun(1, [10], [iyi]), [ist(7, [null])]), 'bilinmiyor');
    assert.equal(durumu(urun(1, [10], [iyi], true)), 'bilinmiyor');
    assert.equal(durumu(urun(1, [0], [])), 'bos');
    assert.equal(coz([urun(1, [10], [op(7, [10], 60)])], [ist(7, [null])], 1).get(1)!.oplar[0]!.yapilabilir[0], null, 'bilinmeyen kapasite sıfır yazılmaz');
  });

  test('K14: takvimi eksik tezgâhlı istasyon alt sınırdır: yetiyorsa "yetişir", yetmiyorsa eksik sayısı söylenmez', () => {
    assert.equal(coz([urun(1, [10], [op(7, [10], 60)])], [ist(7, [100], true)], 1).get(1)!.durum, 'yetisir');
    const u = coz([urun(1, [200], [op(7, [200], 60)])], [ist(7, [100], true)], 1).get(1)!;
    assert.deepEqual([u.durum, u.sonAcik], ['bilinmiyor', 0]);
  });

  test('fason operasyon sınır olmaz ve darboğaz seçilmez; sonuç fasonu ayrıca söyler', () => {
    const f = coz([urun(1, [10], [op(7, [10], 60), op(null, [10], null, { fason: true, adet: [10], suresizAdet: 0 })])], [ist(7, [100])], 1).get(1)!;
    assert.deepEqual([f.durum, f.fasonVar, f.darbogazlar], ['yetisir', true, [7]]);
  });

  test('liste sırası: eksik, geç, bilinmeyen, yetişen; içinde açığı büyük olan önce', () => {
    const u = (durum: UrunSonucu['durum'], sonAcik = 0, enAcik = sonAcik) => ({ durum, sonAcik, enAcik }) as UrunSonucu;
    const l = [u('yetisir'), u('eksik', 5), u('bilinmiyor'), u('gec', 0, 9), u('eksik', 50)];
    assert.deepEqual(l.sort(urunSirasi).map((x) => `${x.durum}${String(x.sonAcik)}`), ['eksik50', 'eksik5', 'gec0', 'bilinmiyor0', 'yetisir0']);
  });

  test('ay yardımcıları yıl sınırını geçer', () => {
    assert.deepEqual([aydanSonra('2026-12', 1), aydanSonra('2027-01', -1), aydanSonra('2026-12', 25)], ['2027-01', '2026-12', '2029-01']);
    assert.equal(aySirasi('2027-01') - aySirasi('2026-11'), 2);
    assert.deepEqual(['2026-13', '2026-1', '2026-12'].map(ayMi), [false, false, true]);
  });
});
