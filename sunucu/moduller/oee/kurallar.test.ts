import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  aralikBirlestir, aralikFarki, aralikKesisimi, donemIsciligi, iscilikMaliyeti, kisiPayiToplami, kisiPaylari, makineMaliyeti, maliyetsiz, makineOlcusu, olcuHesapla, ortalamayaGirenler,
  penceredekiDakika, penceredekiSayimlar, saatUcretiTl, tezgahlaCalisma, topla, vardiyadakiSayimlar, vardiyaIleAyir, vardiyaPencereleri,
  durusKayiplari,
} from './kurallar.ts';
import type { HamOlcu } from './kurallar.ts';

const DK = 60_000;
const ham = (h: Partial<HamOlcu> = {}): HamOlcu => ({
  vardiyaTanimli: true, planliDk: 450, takvimDk: 1440, calismaDk: 420, standartDk: 360, saglam: 98, hurda: 2, red: 0, kararBekleyen: 0, suresizSaglam: 0,
  vardiyaDisi: { calismaDk: 0, standartDk: 0, saglam: 0, hurda: 0, red: 0 },
  kisiPayi: 1, makineMaliyeti: 4500, iscilikMaliyeti: 2250, ...h,
});

describe('oee kuralları', () => {
  test('OE-01: pencere dışındaki takvim süresi sayılmaz; pencere içindeki tam sayılır', () => {
    const araliklar = [{ bas: 0, bit: 60 * DK }, { bas: 120 * DK, bit: 180 * DK }];
    assert.equal(penceredekiDakika(araliklar, 0, 180 * DK), 120);
    assert.equal(penceredekiDakika(araliklar, 30 * DK, 150 * DK), 60);
    assert.equal(penceredekiDakika(araliklar, 200 * DK, 300 * DK), 0);
  });

  test('OE-02: OEE = sağlam standart / planlı; A x P x Q OEE\'ye eşittir', () => {
    const o = olcuHesapla(ham());
    assert.equal(o.oee, 0.8);
    assert.equal(o.kullanilabilirlik, 0.9333);
    assert.equal(o.kalite, 0.98);
    assert.ok(Math.abs(o.kullanilabilirlik! * o.performans! * o.kalite! - o.oee!) < 0.001);
  });

  test('OE-02: planlı süresi bilinmeyen ya da sıfır makinede oranlar null; üretimsiz ama planlı makinenin OEE\'si gerçek sıfırdır', () => {
    const bilinmeyen = olcuHesapla(ham({ planliDk: null }));
    assert.equal(bilinmeyen.oee, null);
    assert.equal(bilinmeyen.kullanilabilirlik, null);
    assert.equal(bilinmeyen.performans, null);
    assert.equal(olcuHesapla(ham({ planliDk: 0 })).oee, null);
    const bos = olcuHesapla(ham({ calismaDk: 0, standartDk: 0, saglam: 0, hurda: 0 }));
    assert.equal(bos.oee, 0);
    assert.equal(bos.kalite, null);
    assert.equal(bos.performans, null);
  });

  test('OE-10: çalışma kaydı yokken sayım varsa veri eksik: performans, OEE ve TEEP hesaplanmaz; üretimsiz makine eksik değildir', () => {
    const e4 = olcuHesapla(ham({ planliDk: 2250, calismaDk: 0, standartDk: 30, saglam: 20, hurda: 0 }));
    assert.deepEqual([e4.veriEksik, e4.kullanilabilirlik, e4.performans, e4.oee, e4.teep], [true, 0, null, null, null]);
    assert.equal(olcuHesapla(ham({ calismaDk: 360 })).veriEksik, false);
    const bos = olcuHesapla(ham({ calismaDk: 0, standartDk: 0, saglam: 0, hurda: 0 }));
    assert.deepEqual([bos.veriEksik, bos.oee], [false, 0]);
  });

  test('OE-10b (4675): hızı %100\'ü aşan makine toplamda kalır, uyarı alır ve hızı %100 sayılır; sınırda sıçrama olmaz', () => {
    // 100 parça, hepsi sağlam, çalışma 400 dk: standart 396 hız %99, 404 hız %101.
    const m = (standartDk: number) => ham({ planliDk: 500, takvimDk: 1000, calismaDk: 400, standartDk, saglam: 100, hurda: 0, red: 0 });
    const tesis = (standartDk: number) => olcuHesapla(topla(ortalamayaGirenler([ham({ planliDk: 500, calismaDk: 400, standartDk: 200 }), m(standartDk)])));
    assert.deepEqual([396, 400, 404, 800].map((d) => tesis(d).oee), [0.596, 0.6, 0.6, 0.6]);
    assert.equal(tesis(404).planliDk, 1000, 'makinenin planlı süresi toplamda kalır');
    const [doksanDokuz, yuz, yuzBir] = [makineOlcusu(m(396)), makineOlcusu(m(400)), makineOlcusu(m(404))];
    assert.deepEqual([doksanDokuz, yuz, yuzBir].map((o) => o.standartAsildi), [false, false, true]);
    // Makine satırı: performans ve standart süre kayıttaki gibi, OEE ve TEEP toplama giren değer (400 / 500 ve 400 / 1000).
    assert.deepEqual([yuzBir.veriEksik, yuzBir.performans, yuzBir.standartDk, yuzBir.oee, yuzBir.teep], [false, 1.01, 404, 0.8, 0.4]);
    assert.equal(doksanDokuz.oee, 0.792);
    // Kalite kaybı hıza sayılmaz: 90 sağlam 10 hurda, çalışma 400 -> tam hız 360 dk.
    const hurdali = makineOlcusu(ham({ planliDk: 500, calismaDk: 400, standartDk: 380, saglam: 90, hurda: 10, red: 0 }));
    assert.deepEqual([hurdali.standartAsildi, hurdali.oee], [true, 0.72]);
    // Verisi eksik makine bu uyarıyı almaz.
    assert.equal(makineOlcusu(ham({ calismaDk: 0 })).standartAsildi, false);
  });

  test('OE-10: çalışma planlı süreden uzunsa planlı süre eksiktir: kullanılabilirlik %100\'ü aşmaz, veri eksik; eşitse %100', () => {
    // Yazılım değerlendirmesi: planlı 480, çalışma 900 -> kullanılabilirlik %187 çıkıyordu.
    const fazla = olcuHesapla(ham({ planliDk: 480, calismaDk: 900, standartDk: 600 }));
    assert.deepEqual([fazla.veriEksik, fazla.kullanilabilirlik, fazla.performans, fazla.oee, fazla.teep], [true, null, null, null, null]);
    assert.equal(olcuHesapla(topla(ortalamayaGirenler([ham({ planliDk: 480, calismaDk: 900 }), ham()]))).planliDk, 450, 'üst düzeye girmez');
    const esit = olcuHesapla(ham({ planliDk: 480, calismaDk: 480, standartDk: 400 }));
    assert.deepEqual([esit.veriEksik, esit.kullanilabilirlik], [false, 1]);
  });

  test('OE-10: verisi eksik makine üst düzey toplama girmez; hepsi eksikse üst düzey bilinmez', () => {
    const iyi = ham({ planliDk: 450, calismaDk: 420, standartDk: 360 });
    const eksik = ham({ planliDk: 450, calismaDk: 0, standartDk: 420 });
    const t = olcuHesapla(topla(ortalamayaGirenler([iyi, eksik])));
    assert.deepEqual([t.veriEksik, t.oee, t.planliDk], [false, 0.8, 450]);
    assert.equal(olcuHesapla(topla(ortalamayaGirenler([eksik]))).oee, null);
  });

  test('OE-22: vardiyası girilmemiş makine üst düzeye süresi, adedi, maliyeti ve kişi payıyla girmez; veri eksik diye ikinci kez sayılmaz', () => {
    const yok = ham({ vardiyaTanimli: false, planliDk: null, calismaDk: 0, standartDk: 500, saglam: 12, makineMaliyeti: null, iscilikMaliyeti: 900 });
    assert.deepEqual(olcuHesapla(topla(ortalamayaGirenler([ham(), yok]))), olcuHesapla(topla([ham()])));
    const o = makineOlcusu(yok);
    assert.deepEqual([o.veriEksik, o.standartAsildi, o.oee, o.teep, o.saglam], [false, false, null, null, 12]);
    const bos = olcuHesapla(topla(ortalamayaGirenler([yok])));
    assert.deepEqual([bos.oee, bos.kalite, bos.planliDk, bos.makineMaliyeti], [null, null, null, null]);
  });

  test('OE-03: TEEP takvim süresine oranlanır, OEE\'den küçük ya da eşittir', () => {
    const o = olcuHesapla(ham());
    assert.equal(o.teep, 0.25);
    assert.equal(olcuHesapla(ham({ takvimDk: 0 })).teep, null);
  });

  test('OE-04: üst düzey oranların ortalaması değil, ham değerlerin toplamıdır; bilinmeyen planlı süre üste taşınır', () => {
    const t = olcuHesapla(topla([ham({ planliDk: 450, standartDk: 450 }), ham({ planliDk: 150, calismaDk: 150, standartDk: 0 })]));
    assert.equal(t.oee, 0.75);
    assert.equal(olcuHesapla(topla([ham(), ham({ planliDk: null })])).oee, null);
    assert.equal(olcuHesapla(topla([])).oee, null);
  });

  test('OE-05: 1 kişi 3 makineye eşit atanmışsa her makinede payı 1/3; iki makinede %50 ise yarım', () => {
    const p = kisiPaylari([
      { kisiId: 1, makineId: 10, yuzde: 30 }, { kisiId: 1, makineId: 11, yuzde: 30 }, { kisiId: 1, makineId: 12, yuzde: 30 },
      { kisiId: 2, makineId: 13, yuzde: 100 },
    ]);
    assert.ok(Math.abs(p.get(10)![0]!.pay - 1 / 3) < 1e-9);
    assert.equal(p.get(13)![0]!.pay, 1);
    assert.equal(kisiPaylari([{ kisiId: 3, makineId: 14, yuzde: 0 }]).has(14), false);
  });

  test('OE-06: makine maliyeti planlı saat x saat maliyeti; biri bilinmiyorsa null', () => {
    assert.equal(makineMaliyeti(450, 600), 4500);
    assert.equal(makineMaliyeti(null, 600), null);
    assert.equal(makineMaliyeti(450, null), null);
  });

  test('OE-19: dövizli saat ücreti kurla TRY olur; kuru yoksa null', () => {
    const kurlar = new Map([['TRY', 1], ['EUR', 35]]);
    assert.equal(saatUcretiTl('600.00', 'TRY', kurlar), 600);
    assert.equal(saatUcretiTl('20.00', 'EUR', kurlar), 700);
    assert.equal(saatUcretiTl('20.00', 'USD', kurlar), null);
  });

  test('OE-20: çok günlük pencerede atama günü gününe sayılır; işçilik günlerin toplamı, kişi payı süreyle ağırlıklı', () => {
    const gun = (kisiler: { pay: number; mesaiDk: number | null; saatMaliyeti: number | null }[]) => ({ sureDk: 1440, kisiler });
    // Pazartesi üçte bir, salı yarım: son güne bakılsaydı iki gün de yarım sayılırdı.
    const d = donemIsciligi([gun([{ pay: 1 / 3, mesaiDk: 480, saatMaliyeti: 300 }]), gun([{ pay: 1 / 2, mesaiDk: 480, saatMaliyeti: 300 }])]);
    assert.equal(d.iscilikMaliyeti, 800 + 1200);
    assert.equal(Math.round(d.kisiPayi! * 1000) / 1000, 0.417);
    // Ataması olmayan gün işçilik getirmez, payı sıfır sayılır; hiçbir gün ataması yoksa ikisi de bilinmez.
    const bos = donemIsciligi([gun([{ pay: 1 / 3, mesaiDk: 480, saatMaliyeti: 300 }]), gun([])]);
    assert.equal(bos.iscilikMaliyeti, 800);
    assert.equal(Math.round(bos.kisiPayi! * 1000) / 1000, 0.167);
    assert.deepEqual(donemIsciligi([gun([]), gun([])]), { kisiPayi: null, iscilikMaliyeti: null });
    // Bir günün mesaisi ya da ücreti bilinmiyorsa dönemin işçiliği bilinmez.
    assert.equal(donemIsciligi([gun([{ pay: 1, mesaiDk: 480, saatMaliyeti: 300 }]), gun([{ pay: 1, mesaiDk: null, saatMaliyeti: 300 }])]).iscilikMaliyeti, null);
    // Tek gün OE-05 ve OE-07 ile aynıdır.
    assert.deepEqual(donemIsciligi([gun([{ pay: 1 / 3, mesaiDk: 450, saatMaliyeti: 300 }, { pay: 1, mesaiDk: 450, saatMaliyeti: 300 }])]),
      { kisiPayi: kisiPayiToplami([{ pay: 1 / 3, mesaiDk: 450, saatMaliyeti: 300 }, { pay: 1, mesaiDk: 450, saatMaliyeti: 300 }]), iscilikMaliyeti: 750 + 2250 });
  });

  test('OE-07: işçilik payla bölünür (1:3\'te üçte bir); ataması ya da maliyeti eksikse null', () => {
    const ucte = { pay: 1 / 3, mesaiDk: 450, saatMaliyeti: 300 };
    assert.equal(Math.round(iscilikMaliyeti([ucte])!), 750);
    assert.equal(iscilikMaliyeti([{ pay: 1, mesaiDk: 450, saatMaliyeti: 300 }]), 2250);
    assert.equal(iscilikMaliyeti([]), null);
    assert.equal(iscilikMaliyeti([ucte, { pay: 1, mesaiDk: null, saatMaliyeti: 300 }]), null);
    assert.equal(iscilikMaliyeti([{ pay: 1, mesaiDk: 450, saatMaliyeti: null }]), null);
    assert.equal(kisiPayiToplami([ucte, ucte, ucte]), 1);
    assert.equal(kisiPayiToplami([]), null);
  });

  test('OE-08: birim maliyet (makine + işçilik) / sağlam; sağlam yoksa ya da tutar eksikse null', () => {
    assert.equal(olcuHesapla(ham()).birimMaliyet, 68.88);
    assert.equal(olcuHesapla(ham({ saglam: 0 })).birimMaliyet, null);
    assert.equal(olcuHesapla(ham({ iscilikMaliyeti: null })).birimMaliyet, null);
  });

  test('OE-09: maliyet görme yetkisi yoksa tutarlar boşalır, oranlar kalır', () => {
    const o = maliyetsiz(olcuHesapla(ham()));
    assert.equal(o.birimMaliyet, null);
    assert.equal(o.makineMaliyeti, null);
    assert.equal(o.iscilikMaliyeti, null);
    assert.equal(o.oee, 0.8);
  });

  test('OE-15: kalite reddi hurda gibi kalite kaybıdır; performans toplam adede göre düşer, OEE sağlamın standart süresidir', () => {
    // Vardiya 450 dk, çalışma 360 dk, birim 3 dk: 100 sağlam, 5 hurda, 10 red.
    const o = olcuHesapla(ham({ calismaDk: 360, standartDk: 300, saglam: 100, hurda: 5, red: 10 }));
    assert.equal(o.red, 10);
    assert.equal(o.kalite, 0.8696);
    assert.equal(o.oee, 0.6667);
    assert.equal(o.kullanilabilirlik, 0.8);
    assert.equal(o.performans, 0.9583);
    const t = topla([ham({ red: 3 }), ham({ red: 4 })]);
    assert.equal(t.red, 7);
  });

  test('4804: karar bekleyen adet orana girmez, yanında döner; üst düzeyde toplanır', () => {
    const o = olcuHesapla(ham({ saglam: 40, hurda: 0, kararBekleyen: 3 }));
    assert.deepEqual([o.kalite, o.kararBekleyen], [1, 3]);
    assert.equal(olcuHesapla(topla([ham({ kararBekleyen: 3 }), ham({ kararBekleyen: 4 })])).kararBekleyen, 7);
  });

  test('OE-16: çalışma ve sayım takvimle kesişir; vardiya dışı, mola ve planlı duruştaki ayrı döner; uçtaki sayım içeridedir', () => {
    // Takvim 08-12 ve 13-17 (dakika ekseni); mola 12-13.
    const plan = [{ bas: 480 * DK, bit: 720 * DK }, { bas: 780 * DK, bit: 1020 * DK }];
    const kullanimlar = [{ bas: 420 * DK, bit: 540 * DK }, { bas: 700 * DK, bit: 800 * DK }, { bas: 1200 * DK, bit: 1320 * DK }];
    const sayim = (dk: number, saglam: number, ek: Partial<{ hurda: number; red: number; kararBekleyen: number; suresizSaglam: number }> = {}) =>
      ({ an: dk * DK, saglam, hurda: 0, red: 0, kararBekleyen: 0, standartSaniye: saglam * 180, suresizSaglam: 0, ...ek });
    const { ici, disi } = vardiyaIleAyir(plan, kullanimlar, [
      sayim(450, 5), sayim(500, 10, { hurda: 1, kararBekleyen: 3 }), sayim(720, 4), sayim(750, 2, { red: 2, kararBekleyen: 5 }), sayim(1020, 3, { suresizSaglam: 1 }), sayim(1250, 20),
    ]);
    assert.deepEqual(ici, { calismaDk: 60 + 20 + 20, standartDk: 3 * (10 + 4 + 3), saglam: 17, hurda: 1, red: 0, kararBekleyen: 3, suresizSaglam: 1 });
    assert.deepEqual(disi, { calismaDk: 60 + 60 + 120, standartDk: 3 * (5 + 2 + 20), saglam: 27, hurda: 0, red: 2 });
    const bilinmeyen = vardiyaIleAyir(null, kullanimlar, [sayim(450, 5), sayim(1250, 20)]);
    assert.deepEqual(bilinmeyen.disi, { calismaDk: 0, standartDk: 0, saglam: 0, hurda: 0, red: 0 });
    assert.equal(bilinmeyen.ici.calismaDk, 340);
    assert.equal(bilinmeyen.ici.saglam, 25);
    const o = olcuHesapla(ham({ ...ici, planliDk: 480, vardiyaDisi: disi }));
    assert.equal(o.veriEksik, false, 'vardiya dışı çalışma makineyi veri eksik yapmaz');
    assert.deepEqual(o.vardiyaDisi, { calismaDk: 240, standartDk: 81, saglam: 27, hurda: 0, red: 2 });
    const t = topla([ham({ vardiyaDisi: disi }), ham({ vardiyaDisi: disi })]);
    assert.equal(t.vardiyaDisi.saglam, 54);
    assert.equal(t.vardiyaDisi.calismaDk, 480);
  });

  test('OE-17: sınırdaki sayım tek pencereye düşer; sınırda biten vardiya varsa o vardiyanın penceresine', () => {
    const an = (dk: number) => ({ an: dk * DK });
    const gun = 1440;
    // Akşam vardiyası 16:00-24:00, ertesi gün 08:00-16:00 (dakika ekseni, gün 0 ve gün 1).
    const plan = [{ bas: 960 * DK, bit: gun * DK }, { bas: (gun + 480) * DK, bit: (gun + 960) * DK }];
    const sayimlar = [an(900), an(gun), an(gun + 600), an(2 * gun)];
    const dk = (l: { an: number }[]) => l.map((s) => s.an / DK);
    assert.deepEqual(dk(penceredekiSayimlar(plan, sayimlar, 0, gun * DK)), [900, gun], 'gece yarısında biten vardiyanın sayımı o güne girer');
    assert.deepEqual(dk(penceredekiSayimlar(plan, sayimlar, gun * DK, 2 * gun * DK)), [gun + 600], 'ertesi gün aynı sayımı almaz');
    assert.deepEqual(dk(penceredekiSayimlar(plan, sayimlar, 0, 2 * gun * DK)), [900, gun, gun + 600], 'iki gün birlikte günlerin toplamıdır');
    // Sınırda biten vardiya yoksa sayım başlayan pencerenindir; takvim bilinmiyorsa da öyle.
    assert.deepEqual(dk(penceredekiSayimlar(plan, sayimlar, 2 * gun * DK, 3 * gun * DK)), [2 * gun]);
    assert.deepEqual(dk(penceredekiSayimlar(null, sayimlar, 0, gun * DK)), [900]);
    assert.deepEqual(dk(penceredekiSayimlar(null, sayimlar, gun * DK, 2 * gun * DK)), [gun, gun + 600]);
  });
});

describe('4717 rapor vardiya süzgeci (saf)', () => {
  const a = (bas: number, bit: number) => ({ bas: bas * DK, bit: bit * DK });
  const GUN = 1440;

  test('vardiya pencereleri: gece yarısını geçen vardiya ertesi güne taşar, önceki günün taşan vardiyası gelir, eşit saat 24 saattir', () => {
    const dk = (l: readonly { bas: number; bit: number }[]) => l.map((x) => [x.bas / DK, x.bit / DK]);
    const gunler = [-GUN * DK, 0];
    assert.deepEqual(dk(vardiyaPencereleri({ baslangic: '22:00:00', bitis: '06:00:00' }, gunler, 0, GUN * DK)), [[-120, 360], [1320, 1800]]);
    assert.deepEqual(dk(vardiyaPencereleri({ baslangic: '08:30', bitis: '16:00' }, gunler, 0, GUN * DK)), [[510, 960]]);
    assert.deepEqual(dk(vardiyaPencereleri({ baslangic: '08:00', bitis: '08:00' }, [0], 0, GUN * DK)), [[480, 1920]]);
  });

  test('sınırdaki sayım tek vardiyaya düşer: öncesinde plan sürüyorsa biten vardiyanın, sürmüyorsa başlayan vardiyanın', () => {
    const [A, B] = [[a(480, 960)], [a(960, 1440)]];
    const sayimlar = [480, 700, 960, 1200, 1440].map((x) => ({ an: x * DK }));
    const dk = (plan: { bas: number; bit: number }[] | null, v: { bas: number; bit: number }[]) => vardiyadakiSayimlar(plan, v, sayimlar).map((s) => s.an / DK);
    assert.deepEqual(dk([a(480, 1440)], A), [480, 700, 960]);
    assert.deepEqual(dk([a(480, 1440)], B), [1200, 1440]);
    assert.deepEqual(dk([a(960, 1440)], A), [480, 700]);
    assert.deepEqual(dk([a(960, 1440)], B), [960, 1200, 1440]);
    assert.deepEqual(dk(null, B), [960, 1200], 'takvim yoksa biten vardiya bilinmez');
  });
});

describe('4400 tezgâhla çalışma (saf)', () => {
  const a = (bas: number, bit: number) => ({ bas: bas * DK, bit: bit * DK });
  const dk = (l: readonly { bas: number; bit: number }[]) => l.map((x) => [x.bas / DK, x.bit / DK]);

  test('aralık işlemleri: birleştirme, kesişim, fark', () => {
    assert.deepEqual(dk(aralikBirlestir([a(50, 60), a(0, 10), a(10, 20), a(15, 30), a(40, 40)])), [[0, 30], [50, 60]]);
    assert.deepEqual(dk(aralikKesisimi([a(0, 30), a(50, 60)], [a(20, 55)])), [[20, 30], [50, 55]]);
    assert.deepEqual(dk(aralikFarki([a(0, 100)], [a(10, 20), a(15, 30), a(90, 120)])), [[0, 10], [30, 90]]);
  });

  test('geçiş pencereye değmiyorsa ya da çözücü yoksa kullanımlar olduğu gibi döner, kaynak terminal', () => {
    const k = [a(60, 120)];
    const yok = tezgahlaCalisma(k, null, null, 0, 1440 * DK);
    assert.equal(yok.kullanimlar, k);
    assert.deepEqual([yok.kaynak, yok.veriBosluguMs], ['terminal', 0]);
    const disarida = tezgahlaCalisma(k, { gecisler: [a(1440, 2000)], calisma: [a(1500, 1600)], kopuk: [] }, null, 0, 1440 * DK);
    assert.equal(disarida.kullanimlar, k);
    assert.equal(disarida.kaynak, 'terminal');
  });

  test('pencere geçişin içinde ve bağlantı tam: çalışma tezgâhtan, terminal kullanımı yok sayılır, kaynak tezgâh', () => {
    const t = tezgahlaCalisma([a(60, 120)], { gecisler: [a(-100, 2000)], calisma: [a(480, 720), a(780, 900)], kopuk: [] }, [a(480, 960)], 0, 1440 * DK);
    assert.deepEqual(dk(t.kullanimlar), [[480, 720], [780, 900]]);
    assert.deepEqual([t.kaynak, t.veriBosluguMs], ['tezgah', 0]);
  });

  test('geçiş pencere içinde başlar: önce terminal, sonra tezgâh; an iki kez sayılmaz, boşluk kalmaz', () => {
    const t = tezgahlaCalisma([a(540, 840)], { gecisler: [a(720, 1440)], calisma: [a(660, 780)], kopuk: [] }, [a(480, 960)], 0, 1440 * DK);
    assert.deepEqual(dk(t.kullanimlar), [[540, 780]], 'terminal 09:00-12:00 + tezgâh 12:00-13:00');
    assert.equal(t.kaynak, 'karma');
  });

  test('bağlantı yok diliminde çalışma terminalden; veri boşluğu yalnız planla kesişen süre; boşluk varsa karma', () => {
    const t = tezgahlaCalisma(
      [a(600, 630), a(1200, 1260)],
      { gecisler: [a(0, 1440)], calisma: [a(420, 600), a(660, 840)], kopuk: [a(600, 660), a(1140, 1320)] },
      [a(480, 960)], 0, 1440 * DK,
    );
    assert.deepEqual(dk(t.kullanimlar), [[420, 630], [660, 840], [1200, 1260]]);
    assert.equal(t.veriBosluguMs / DK, 60, 'gece kopukluğu plan dışında: boşluk sayılmaz');
    assert.equal(t.kaynak, 'karma');
    const gece = tezgahlaCalisma([], { gecisler: [a(0, 1440)], calisma: [a(480, 960)], kopuk: [a(1140, 1320)] }, [a(480, 960)], 0, 1440 * DK);
    assert.deepEqual([gece.kaynak, gece.veriBosluguMs], ['tezgah', 0], 'plan dışı kopukluk kaynağı karma yapmaz');
    const takvimsiz = tezgahlaCalisma([], { gecisler: [a(0, 1440)], calisma: [], kopuk: [a(1140, 1320)] }, null, 0, 1440 * DK);
    assert.equal(takvimsiz.veriBosluguMs / DK, 180, 'takvim yoksa pencere');
  });
});

describe('OE-21 duruş kayıpları (4924)', () => {
  const a = (bas: number, bit: number, nedenId = 1) => ({ bas: bas * 60_000, bit: bit * 60_000, nedenId });
  test('nedenler uzundan kısaya, en çok beş; toplam bütün nedenlerin', () => {
    const k = durusKayiplari(null, [], [10, 60, 20, 50, 30, 40].map((dk, i) => a(i * 100, i * 100 + dk, i + 1)));
    assert.deepEqual([k.nedenler.map((n) => n.dk), k.toplamDk], [[60, 50, 40, 30, 20], 210]);
  });
  test('yalnız vardiya içi sayılır; makinenin o sırada çalıştığı süre kayıp değildir', () => {
    assert.deepEqual(durusKayiplari([a(0, 100)], [a(60, 80)], [a(50, 130, 7)]), { nedenler: [{ nedenId: 7, dk: 30 }], toplamDk: 30 });
  });
  test('aynı anda duran iki işte süre ilk durana yazılır; toplam şişmez', () => {
    assert.deepEqual(durusKayiplari(null, [], [a(10, 50, 2), a(0, 30, 1)]), { nedenler: [{ nedenId: 1, dk: 30 }, { nedenId: 2, dk: 20 }], toplamDk: 50 });
  });
  test('devralınan makinede saliselik duruş satır vermez', () => {
    assert.deepEqual(durusKayiplari(null, [], [{ bas: 0, bit: 40, nedenId: 3 }, a(10, 20, 1)]), { nedenler: [{ nedenId: 1, dk: 10 }], toplamDk: 10 });
  });
  test('duruşu olmayan makinede neden listesi boş', () => {
    assert.deepEqual(durusKayiplari([a(0, 100)], [a(0, 50)], []), { nedenler: [], toplamDk: 0 });
  });
});
