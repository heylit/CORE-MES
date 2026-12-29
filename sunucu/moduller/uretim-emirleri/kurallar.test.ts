import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kodTuru } from '#paylasilan/kod-sozlugu.ts';
import { EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { EmirDurumu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import {
  ayrilanKol, BASLATMA_DURUMU, BITIRME_DURUMU, DURAKLI_DURDUR, MAKINEDE_AYNI_IS, MAKINE_DOLU, ISTASYON_PASIF_ACMA, ISTASYON_PASIF_BASLATMA, ISTASYON_YOK,
  AYAR_PLANLI_DEGIL, AYAR_YINELENDI, REFAKAT_IPTAL, adimliOzetSay, ayarIhlali, HAZIRLIK_BASLAMADI, HAZIRLIK_ZATEN_DURDU, hazirlikDurdurmaIhlali, isEmriSureOzeti, refakatIhlali, refakatQrMetni,
  acmaIstasyonIhlali, adimDegisiyorMu, adimIhlali, adimNotuIhlali, baslatmaIhlali, baslatmaIstasyonIhlali, bitirmeIhlali, calismaDurumu, devamIhlali, duraklatmaIhlali,
  durdurmaIhlali, durusNedeniIhlali, hurdaNedeniIhlali, calisilacakMakineler, devamMakinesi, makineDoluIhlali, saglamToplamIhlali, sayimIhlali, toplamAsimiIhlali,
  KAYIT_ANI_ESKI, KAYIT_ANI_GECERSIZ, KAYIT_ANI_ILERI, kayitAniIhlali, ADIM_GIRDI_ASIMI, adimGirdiAsimiIhlali, kartAdimi, kartDagilimi, kartSiniri,
  SAYIM_KATILIMSIZ, sayimYetkiIhlali, kararAnlari, fasonSirasindaMi, fasonGidisAcikMi, fasonaGidenAltinaIhlali, siradakiFasonAdimi, siradakiFasonEngeli, firmaBekleniyorMetni, ELLE_KAYNAK, TERMINAL_KAYNAK, kaynakReddi, sahipReddiMetni } from './kurallar.ts';
import { terminKarariAnahtari, terminOnerisiVarMi } from './kurallar.ts';
import { adimUretenleri, hurdaTabaniIhlali, uretenAdaylariSec } from './kurallar.ts';
import { DUGUM_GECERSIZ, dugumGirdisiIhlali, kaynakSuresi, kararBekleyenBitisIhlali, malzemeIhtiyaci } from './kurallar.ts';
import { LISTE_ADIM_BITTI, LISTE_DOLU, LISTE_ZATEN, kanitMetni, listeEkleReddi, listeIsaretReddi, ATLAMA_TEK_IS_EMRI, atlamaIhlali } from './kurallar.ts';
import type { SureGirdisi, SureSayimi } from './kurallar.ts';
import { adimSonKurulumAni } from './kurallar.ts';
import { bekleyenDurumlari, type BekleyenSayimSatiri } from './kurallar.ts';
import { netHazirlikMs } from './kurallar.ts';
import { KARTLA_GEREKCE_BIRDEN, KARTSIZ_GEREKCE_AZAMI, KARTSIZ_GEREKCE_UZUN, KARTSIZ_YETKI_YOK, kartsizBaslatmaIhlali, KARTSIZ_IZIN_BASKASI, KARTSIZ_IZIN_GECERSIZ, kartsizIzinKullanimIhlali } from './kurallar.ts';
import { fasonGidisFazlasi, fazlaBildirimiOzeti } from './kurallar.ts';

const digerleri = (haric: EmirDurumu): EmirDurumu[] => EMIR_DURUMLARI.filter((d) => d !== haric);

describe('üretim emri kuralları', () => {
  test('4827: gidiş fazlası gönderilebileni aşan adettir, eksiye inmez', () => {
    assert.deepEqual([[45, 40], [40, 40], [5, 40]].map(([gonderilen, gonderilebilir]) => fasonGidisFazlasi({ gonderilen: gonderilen!, gonderilebilir: gonderilebilir! })), [5, 0, 0]);
  });
  test('4827: dönüşte bildirilen fazla toplanır; biri bile kabul edilmediyse açık kalır', () => {
    const ozet = (...l: (number | null)[]) => { const o = fazlaBildirimiOzeti(l.map((kabulKisiId) => ({ fazlaAdet: 2, kabulKisiId }))); return [o.bildirilen, o.durum]; };
    assert.deepEqual([ozet(null), ozet(7, null), ozet(7, 8)], [[2, 'acik'], [4, 'acik'], [4, 'kabul']]);
  });
  test('4959: hatalı markalamadan gelen hurdanın altına düzeltilmez; seriler iletide, zaten altındaysa düşürmeyen yazma geçer', () => {
    const taban = [{ opNo: 40, adet: 2, seriler: ['ORN-1', 'ORN-2'] }];
    const o = (hurda: number, opNo = 40) => [{ opNo, hurda }];
    assert.equal(hurdaTabaniIhlali(taban, o(3), o(2)), null);
    assert.match(hurdaTabaniIhlali(taban, o(3), o(1)) ?? '', /^OP 40: 2 parça seri numarasıyla hurdada \(ORN-1, ORN-2\)/);
    assert.equal(hurdaTabaniIhlali(taban, o(1), o(1)), null);
    assert.notEqual(hurdaTabaniIhlali(taban, o(1), o(0)), null);
    assert.equal(hurdaTabaniIhlali(taban, [...o(2), ...o(5, 20)], [...o(2), ...o(0, 20)]), null);
    const cok = [{ opNo: 40, adet: 7, seriler: ['1', '2', '3', '4', '5', '6', '7'] }];
    assert.match(hurdaTabaniIhlali(cok, o(7), o(6)) ?? '', /\(1, 2, 3, 4, 5 ve 2 seri daha\)/);
  });
  test('185 a: sayımı işe katılan ya da düzeltme işlemi olan yazar', () => {
    assert.equal(sayimYetkiIhlali(true, false), null);
    assert.equal(sayimYetkiIhlali(false, true), null);
    assert.equal(sayimYetkiIhlali(false, false), SAYIM_KATILIMSIZ);
  });
  test('yalnız planlı emir başlar', () => {
    assert.equal(baslatmaIhlali('planli'), null);
    for (const d of digerleri('planli')) assert.equal(baslatmaIhlali(d), BASLATMA_DURUMU, d);
  });

  test('yalnız başlamış emir biter', () => {
    assert.equal(bitirmeIhlali('basladi'), null);
    for (const d of digerleri('basladi')) assert.equal(bitirmeIhlali(d), BITIRME_DURUMU, d);
  });

  test('emir yalnız aktif istasyona açılır', () => {
    assert.equal(acmaIstasyonIhlali('aktif'), null);
    assert.equal(acmaIstasyonIhlali('pasif'), ISTASYON_PASIF_ACMA);
    assert.equal(acmaIstasyonIhlali('yok'), ISTASYON_YOK);
  });

  test('emir yalnız aktif istasyonda başlar', () => {
    assert.equal(baslatmaIstasyonIhlali('aktif'), null);
    assert.equal(baslatmaIstasyonIhlali('pasif'), ISTASYON_PASIF_BASLATMA);
    assert.equal(baslatmaIstasyonIhlali('yok'), ISTASYON_YOK);
  });

  test('makinede aynı anda tek iş: açık kullanım başka işse dolu, aynı işse zaten çalışıyor; seçim yoksa atanmış makine', () => {
    assert.equal(makineDoluIhlali(null, 5), null);
    assert.equal(makineDoluIhlali(7, 5), MAKINE_DOLU);
    assert.equal(makineDoluIhlali(5, 5), MAKINEDE_AYNI_IS);
    assert.deepEqual(calisilacakMakineler([3, 4], 9), [3, 4]);
    assert.deepEqual(calisilacakMakineler(undefined, 9), [9]);
    assert.deepEqual(calisilacakMakineler(undefined, null), []);
  });

  test('çalışma durumu son olaydan türer', () => {
    assert.equal(calismaDurumu(null), 'calisiyor');
    assert.equal(calismaDurumu('devam'), 'calisiyor');
    assert.equal(calismaDurumu('duraklat'), 'durakli');
    assert.equal(calismaDurumu('durdur'), 'durdu');
  });

  test('sayım çalışırken ve duraklıyken serbest, durmuşken kapalı; başlamamış emirde hiçbir komut yok', () => {
    assert.equal(sayimIhlali('basladi', 'calisiyor'), null);
    assert.equal(sayimIhlali('basladi', 'durakli'), null);
    assert.notEqual(sayimIhlali('basladi', 'durdu'), null);
    for (const d of digerleri('basladi')) {
      for (const k of [sayimIhlali, duraklatmaIhlali, durdurmaIhlali, devamIhlali]) assert.notEqual(k(d, 'calisiyor'), null, d);
    }
  });

  test('duraklat ve durdur yalnız çalışırken, devam duraklı ya da durmuşken', () => {
    assert.equal(duraklatmaIhlali('basladi', 'calisiyor'), null);
    assert.notEqual(duraklatmaIhlali('basladi', 'durakli'), null);
    assert.notEqual(duraklatmaIhlali('basladi', 'durdu'), null);
    assert.equal(durdurmaIhlali('basladi', 'calisiyor'), null);
    assert.equal(durdurmaIhlali('basladi', 'durakli'), DURAKLI_DURDUR);
    assert.notEqual(durdurmaIhlali('basladi', 'durdu'), null);
    assert.notEqual(devamIhlali('basladi', 'calisiyor'), null);
    assert.equal(devamIhlali('basladi', 'durakli'), null);
    assert.equal(devamIhlali('basladi', 'durdu'), null);
  });

  test('sağlam toplam sıfırın altına inemez ama emir adedini aşabilir; sayaç int4 sınırını aşamaz', () => {
    assert.equal(saglamToplamIhlali(3, -3), null);
    assert.notEqual(saglamToplamIhlali(3, -4), null);
    assert.equal(saglamToplamIhlali(1000, 1000), null);
    assert.equal(toplamAsimiIhlali(2147483646, 1), null);
    assert.notEqual(toplamAsimiIhlali(2147483647, 1), null);
  });

  test('neden yoksa ya da pasifse reddedilir', () => {
    for (const k of [durusNedeniIhlali, hurdaNedeniIhlali]) {
      assert.equal(k({ aktif: true }), null);
      assert.notEqual(k({ aktif: false }), null);
      assert.notEqual(k(null), null);
    }
  });

  test('adım yalnız başlamış emirde işaretlenir; aynı duruma ayarlama değişiklik sayılmaz', () => {
    assert.equal(adimIhlali('basladi'), null);
    for (const d of digerleri('basladi')) assert.notEqual(adimIhlali(d), null, d);
    // 2098-2 teyit, 2098-10: ön hazırlık planlıda; üretim hazırlığı planlıda yalnız ayar varsa; bitmiş ve iptal emirde hiçbiri.
    assert.equal(adimIhlali('planli', 'on_hazirlik'), null);
    assert.equal(adimIhlali('planli', 'hazirlik', true), null);
    assert.notEqual(adimIhlali('planli', 'hazirlik', false), null);
    assert.notEqual(adimIhlali('planli', 'uretim', true), null);
    for (const d of ['taslak', 'bitti', 'iptal'] as const) for (const a of ['on_hazirlik', 'hazirlik', 'uretim'] as const) assert.notEqual(adimIhlali(d, a, true), null, `${d} ${a}`);
    assert.equal(adimNotuIhlali('planli', true), null);
    assert.notEqual(adimNotuIhlali('planli', false), null);
    assert.notEqual(adimNotuIhlali('bitti', true), null);
    assert.equal(adimDegisiyorMu(false, true), true);
    assert.equal(adimDegisiyorMu(true, false), true);
    assert.equal(adimDegisiyorMu(true, true), false);
    assert.equal(adimDegisiyorMu(false, false), false);
  });
});

describe('ayar ve birim süre özeti', () => {
  const an = (dk: number): string => new Date(Date.UTC(2026, 0, 1, 8, 0) + dk * 60_000).toISOString();
  const tek = (dk: number, ek: Partial<SureSayimi> = {}): SureSayimi => ({ tur: 'saglam', adet: 1, duzeltme: false, zaman: an(dk), ...ek });
  const girdi = (ek: Partial<SureGirdisi> = {}): SureGirdisi => ({
    baslama: an(0), bitis: null, simdi: an(60), ayarlar: [], olaylar: [], sayimlar: [], ...ek,
  });

  test('ayar yalnız planlı işte ve bir kez başlar', () => {
    assert.equal(ayarIhlali('planli', false), null);
    assert.equal(ayarIhlali('planli', true), AYAR_YINELENDI);
    for (const d of digerleri('planli')) assert.equal(ayarIhlali(d, false), AYAR_PLANLI_DEGIL, d);
  });

  test('hazırlık yalnız başlamamış, ayarı açılmış ve durmamış işte durur', () => {
    assert.equal(hazirlikDurdurmaIhlali('planli', true, false), null);
    assert.equal(hazirlikDurdurmaIhlali('planli', false, false), HAZIRLIK_BASLAMADI);
    assert.equal(hazirlikDurdurmaIhlali('planli', true, true), HAZIRLIK_ZATEN_DURDU);
    for (const d of digerleri('planli')) assert.equal(hazirlikDurdurmaIhlali(d, true, false), AYAR_PLANLI_DEGIL, d);
  });

  test('hazırlıkta duruş hazırlık süresinden düşülür: üst üste binen bir kez, hazırlığın dışında kalan hiç; süren duruş başlatmaya kadar', () => {
    const sure = (...l: [number, number | null][]) => isEmriSureOzeti(girdi({ ayarlar: [an(-60)], hazirlikDuruslari: l.map(([b, s]) => ({ baslangic: an(b), bitis: s === null ? null : an(s) })) })).hazirlikDk;
    assert.deepEqual([sure(), sure([-50, -30]), sure([-50, -30], [-40, -20]), sure([-70, -50]), sure([-10, 15]), sure([-10, null])], [60, 40, 30, 50, 50, 50]);
    assert.equal(sure([-60, 0]), null, 'bütünü duruş olan hazırlık sıfır dakikalık ölçüm değildir');
    assert.equal(isEmriSureOzeti(girdi({ ayarlar: [an(0)] })).hazirlikDk, 0, 'duruşsuz anlık hazırlık bugünkü sayıyı verir');
  });

  test('brüt birim süre başlattan beri geçen süre ÷ (sağlam + hurda); bitmiş işte bitişe kadar', () => {
    const o = isEmriSureOzeti(girdi({ sayimlar: [tek(10, { adet: 8 }), tek(20, { tur: 'hurda', adet: 2 })] }));
    assert.deepEqual([o.saglam, o.hurda, o.brutBirimDk], [8, 2, 6]);
    assert.equal(isEmriSureOzeti(girdi({ bitis: an(30), sayimlar: [tek(10, { adet: 10 })] })).brutBirimDk, 3, 'pencere bitişte kapanır');
  });

  test('sayım yoksa ya da iş başlamadıysa birim süre yoktur (sıfır uydurulmaz)', () => {
    const bos = isEmriSureOzeti(girdi());
    assert.deepEqual([bos.brutBirimDk, bos.netBirimDk, bos.tekliOrtalamaDk], [null, null, null]);
    const sifir = isEmriSureOzeti(girdi({ sayimlar: [tek(5), tek(6, { adet: -1, duzeltme: true })] }));
    assert.deepEqual([sifir.saglam, sifir.brutBirimDk], [0, null], 'düzeltme toplamı sıfırlarsa da yoktur');
    const baslamamis = isEmriSureOzeti(girdi({ baslama: null, ayarlar: [an(-10)], sayimlar: [tek(5)] }));
    assert.deepEqual([baslamamis.hazirlikDk, baslamamis.brutBirimDk, baslamamis.tekliAraliklarDk], [null, null, []]);
  });

  test('net birim süreden duraklama ve duruş düşülür; kapanmamış duruş pencere sonuna kadar sürer', () => {
    const o = isEmriSureOzeti(girdi({
      olaylar: [
        { olay: 'duraklat', zaman: an(10) }, { olay: 'devam', zaman: an(20) },
        { olay: 'durdur', zaman: an(40) }, { olay: 'devam', zaman: an(45) },
        { olay: 'duraklat', zaman: an(50) },
      ],
      sayimlar: [tek(5, { adet: 5 })],
    }));
    assert.deepEqual([o.brutBirimDk, o.netBirimDk], [12, 7], '60 dk brüt; 10 + 5 + 10 dk duruş düşülünce 35 dk');
    assert.equal(isEmriSureOzeti(girdi({ sayimlar: [tek(5, { adet: 5 })] })).netBirimDk, 12, 'duruş yoksa net brüte eşittir');
  });

  test('hazırlık başlatmadan önceki son ayardan ölçülür; ayar yoksa ya da başlatmadan sonraysa yoktur', () => {
    assert.equal(isEmriSureOzeti(girdi({ ayarlar: [an(-45), an(-20)] })).hazirlikDk, 20);
    assert.equal(isEmriSureOzeti(girdi()).hazirlikDk, null);
    assert.equal(isEmriSureOzeti(girdi({ ayarlar: [an(5)] })).hazirlikDk, null);
  });

  test('tekli dizi art arda 1\'er girilen sayımlardır; toplu ve düzeltme diziyi keser, aralıktan duruş düşülür', () => {
    const o = isEmriSureOzeti(girdi({
      olaylar: [{ olay: 'duraklat', zaman: an(12) }, { olay: 'devam', zaman: an(14) }],
      sayimlar: [tek(4), tek(15), tek(20, { adet: 3 }), tek(26), tek(30), tek(31, { adet: 1, duzeltme: true }), tek(35), tek(37, { tur: 'hurda' })],
    }));
    assert.deepEqual(o.tekliAraliklarDk, [4, 9, 4, 2], 'ilk aralık başlattan; toplu ve düzeltmeden sonraki ilk aralık sayılmaz; 1\'lik hurda da parçadır');
    assert.equal(o.tekliOrtalamaDk, 4.75);
    const toplu = isEmriSureOzeti(girdi({ sayimlar: [tek(5, { adet: 4 }), tek(9, { adet: 2 })] }));
    assert.deepEqual([toplu.tekliAraliklarDk, toplu.tekliOrtalamaDk], [[], null], 'yalnız toplu girişte dizi ve ortalama yoktur');
  });
});

describe('refakat kartı', () => {
  test('iptal edilmiş emir dışında her emirde basılır', () => {
    assert.equal(refakatIhlali('iptal'), REFAKAT_IPTAL);
    for (const d of digerleri('iptal')) assert.equal(refakatIhlali(d), null, d);
  });

  test('QR yalnız emir kimliğini taşır', () => {
    assert.equal(refakatQrMetni(4512), 'UE:4512');
    assert.deepEqual(kodTuru(refakatQrMetni(4512)), { tur: 'uretim-emri', deger: '4512', bicim: 'kimlik' }, 'okutan kod sözlüğü emir kimliği olarak tanır');
  });
});

describe('adimliOzetSay (ana sayfa özeti)', () => {
  test('iş emri başlamış planlı emir başladı sayılır; geciken yalnız açık emirde; biten ayrı, iptal hiçbir sayıya girmez', () => {
    const g = (durum: EmirDurumu, baslamis: boolean, gecikmis: boolean, sayi: number) => ({ durum, baslamis, gecikmis, sayi });
    assert.deepEqual(adimliOzetSay([
      g('taslak', false, true, 1), g('planli', false, false, 2), g('planli', true, true, 3), g('basladi', true, false, 4),
      g('bitti', true, true, 5), g('iptal', false, true, 6),
    ]), { taslak: 1, planli: 2, basladi: 7, acik: 10, geciken: 4, biten: 5 });
    assert.deepEqual(adimliOzetSay([]), { taslak: 0, planli: 0, basladi: 0, acik: 0, geciken: 0, biten: 0 });
  });
});

describe('kayıt anı (denetim #25)', () => {
  const simdi = '2026-10-19T12:00:00.000Z';
  test('son olaydan önce, ileride ya da geçersiz an reddedilir; son olayla aynı an geçer', () => {
    assert.equal(kayitAniIhlali('2026-10-19T11:00:00.000Z', '2026-10-19T11:30:00.000Z', simdi), KAYIT_ANI_ESKI);
    assert.equal(kayitAniIhlali('2026-10-19T12:00:01.000Z', null, simdi), KAYIT_ANI_ILERI);
    assert.equal(kayitAniIhlali('dün', null, simdi), KAYIT_ANI_GECERSIZ);
    assert.equal(kayitAniIhlali('2026-10-19T11:30:00.000Z', '2026-10-19T11:30:00.000Z', simdi), null);
    assert.equal(kayitAniIhlali('2026-10-19T09:00:00.000Z', null, simdi), null);
  });
});

describe('adım girdisi (denetim #31)', () => {
  test('artış giren adedi aşamaz; düşüş ve ilk adım serbest', () => {
    assert.equal(adimGirdiAsimiIhlali(4, 3, 2), ADIM_GIRDI_ASIMI);
    assert.equal(adimGirdiAsimiIhlali(4, 3, 1), null);
    assert.equal(adimGirdiAsimiIhlali(4, 6, -1), null);
    assert.equal(adimGirdiAsimiIhlali(null, 1000, 5), null);
  });
});

describe('refakat kartı sınırı (Soru 132, 136 a)', () => {
  const adimlar = [{ id: 12, sira: 2 }, { id: 11, sira: 1 }, { id: 13, sira: 3 }];
  const girdiler = [{ isEmriId: 11, malzemeNo: 7, miktar: 0.5 }, { isEmriId: 13, malzemeNo: 8, miktar: 3 }];
  const saglam = new Map([[11, 40], [12, 38]]);
  const sinir = (adimId: number, malzemeNo: number | null, verilen: number) =>
    kartSiniri(adimlar, adimId, girdiler, { malzemeNo, verilen }, (i) => saglam.get(i) ?? 0);

  test('girdisi kartın malzemesi olan adımda verilen bölü girdi, aşağı yuvarlanır', () => {
    assert.equal(sinir(11, 7, 2.5), 5, 'ondalık bölme 4,999 vermez');
    assert.equal(sinir(11, 7, 2.4), 4);
    assert.equal(sinir(11, 7, 0), 0);
    assert.equal(kartSiniri(adimlar, 11, girdiler, { malzemeNo: 7, verilen: null }, () => 0), null, 'verilen bilinmiyorsa sınır da bilinmez');
  });
  test('girdisi başka malzeme ya da girdisiz adımda önceki adımın kartlı sağlamı', () => {
    assert.equal(sinir(12, 7, 100), 40);
    assert.equal(sinir(13, 7, 100), 38, 'girdi kartın malzemesi değil: önceki adım');
    assert.equal(sinir(13, 8, 9), 3, 'ara adımda kartın malzemesi girerse malzemeden');
  });
  test('ilk adımda sarf yoksa ya da kart malzemesizse sınır yok', () => {
    assert.equal(sinir(11, 9, 100), null);
    assert.equal(sinir(11, null, 100), null);
    assert.equal(kartSiniri(adimlar, 11, [{ isEmriId: 11, malzemeNo: 7, miktar: 0 }], { malzemeNo: 7, verilen: 5 }, () => 0), null, 'sıfır girdi sarf sayılmaz');
  });
  test('kartın adımı: istasyonda çalışan, yoksa istasyonun sıradakisi, yoksa emrin terminaldeki adımı', () => {
    const ie = [
      { id: 1, sira: 1, durum: 'tamam' as const, istasyonId: 5 },
      { id: 2, sira: 2, durum: 'calisiyor' as const, istasyonId: 6 },
      { id: 3, sira: 3, durum: 'bekliyor' as const, istasyonId: 5 },
    ];
    assert.equal(kartAdimi(ie, 6)?.id, 2);
    assert.equal(kartAdimi(ie, 5)?.id, 3, 'bitmiş adım atlanır');
    assert.equal(kartAdimi(ie, null)?.id, 2);
    assert.equal(kartAdimi(ie, 99)?.id, 2);
    assert.equal(kartAdimi(ie.map((i) => ({ ...i, durum: 'tamam' as const })), 5), null);
  });

  test('645 a: karar bekleyen satırlar üretim anlarına bölünür; eksi düzeltme en son sayılandan düşer; toplam korunur', () => {
    assert.deepEqual(kararAnlari([
      { zaman: 't1', adet: 5 }, { zaman: 't2', adet: 3 }, { zaman: 't2', adet: 1 }, { zaman: 't3', adet: -2 }, { zaman: 't4', adet: 2 },
    ]), [{ zaman: 't1', adet: 5 }, { zaman: 't2', adet: 2 }, { zaman: 't4', adet: 2 }]);
    assert.deepEqual(kararAnlari([{ zaman: 't1', adet: 2 }, { zaman: 't2', adet: 1 }, { zaman: 't3', adet: -2 }]), [{ zaman: 't1', adet: 1 }],
      'sıfıra inen an gelmez, düzeltme önceki ana taşar');
    assert.deepEqual(kararAnlari([{ zaman: 't1', adet: -1 }, { zaman: 't2', adet: 3 }]), [{ zaman: 't1', adet: -1 }, { zaman: 't2', adet: 3 }]);
    assert.deepEqual(kararAnlari([]), []);
  });

  test('5425: karar bekleyen sayımın kalanı ve azaltılanı; azaltma önce kendi sayımından, sonra adımın son sayılanından düşer', () => {
    const satir = (id: number, adet: number, g: Partial<BekleyenSayimSatiri> = {}): BekleyenSayimSatiri =>
      ({ id, emirId: 1, isEmriId: 1, istasyonId: 1, kisiId: 1, makineId: null, refakatPartisiId: null, ayirmaId: null, adet, karar: false, ...g });
    const oku = (l: BekleyenSayimSatiri[]) => [...bekleyenDurumlari(l)].map(([id, d]) => [id, d.bekleyen, d.azaltilan]);
    const karar = { karar: true };
    assert.deepEqual(oku([satir(1, 5), satir(2, -2)]), [[1, 3, 2]]);
    assert.deepEqual(oku([satir(1, 5), satir(2, -2), satir(3, -3, karar)]), [[1, 0, 2]], 'karar azaltma sayılmaz');
    assert.deepEqual(oku([satir(1, 3), satir(2, 2), satir(3, -4)]), [[1, 1, 2], [2, 0, 2]]);
    assert.deepEqual(oku([satir(1, 3), satir(2, 2, { makineId: 7 }), satir(3, -2)]), [[1, 1, 2], [2, 2, 0]], 'öteki makinenin sayımı durur');
    assert.deepEqual(oku([satir(1, 5), satir(2, -2, { refakatPartisiId: 9 })]), [[1, 3, 2]], 'alt karttan düşülen üst karttan iner');
    assert.deepEqual(oku([satir(1, 5), satir(2, -2, karar), satir(3, 2, { ...karar, refakatPartisiId: 9 })]), [[1, 5, 0]], 'karta taşıma kalanı değiştirmez');
    assert.deepEqual(oku([satir(1, 5), satir(2, 4, { isEmriId: 2 }), satir(3, 1, { ayirmaId: 6 }), satir(4, -4, { isEmriId: 2 })]), [[1, 5, 0], [2, 0, 4], [3, 1, 0]]);
  });
});

// 1346: dallı emirde fason adımı öncülleri bitince tamamlanabilir (fasonSirasindaMi). 4657 (kullanıcı kararı 21.12): gidiş öncül sürerken de
// açıktır (fasonGidisAcikMi, siradakiFasonAdimi); öncül hiç başlamadıysa kapalı.
describe('fason sırası (1346, 4657)', () => {
  type A = { id: number; sira: number; opNo: number; bagimlilik: 'bekleyen'; durum: 'bekliyor' | 'calisiyor' | 'tamam'; fasonFirmaId: number | null;
    onculler: { id: number; tur: 'bekleyen'; devirAdedi: null }[] | null };
  const a = (id: number, durum: A['durum'], fason: boolean, onculler: number[] | null): A => ({
    id, sira: id, opNo: id * 10, bagimlilik: 'bekleyen', durum, fasonFirmaId: fason ? 7 : null, onculler: onculler?.map((o) => ({ id: o, tur: 'bekleyen', devirAdedi: null })) ?? null,
  });

  test('dallı: paralel dal çalışırken fason dalı sıradadır; öncülü bitmemiş fasonun gidişi açık, tamamlaması kapalı', () => {
    // OP1 ana; OP2 A dalı tezgah; OP3 B dalı fason; OP4 birleştirir.
    const dalli = [a(1, 'tamam', false, []), a(2, 'calisiyor', false, [1]), a(3, 'bekliyor', true, [1]), a(4, 'bekliyor', false, [2, 3])];
    assert.equal(fasonSirasindaMi(dalli, dalli[2]!), true);
    assert.equal(siradakiFasonAdimi(dalli)?.id, 3);
    const basta = [a(1, 'calisiyor', false, []), a(2, 'bekliyor', false, [1]), a(3, 'bekliyor', true, [1])];
    assert.equal(fasonSirasindaMi(basta, basta[2]!), false, 'öncül sürüyor: tamamlanmaz (1346)');
    assert.equal(fasonGidisAcikMi(basta, basta[2]!), true, '4657: öncül sürüyor, gidiş açık');
    assert.equal(siradakiFasonAdimi(basta)?.id, 3);
    const baslamadi = [a(1, 'bekliyor', false, []), a(2, 'bekliyor', true, [1])];
    assert.equal(fasonGidisAcikMi(baslamadi, baslamadi[1]!), false, 'öncül başlamadı: gidiş kapalı');
    assert.equal(siradakiFasonAdimi(baslamadi), null);
    // 4679: bekliyor görünen öncülün sağlamı sayılmışsa (SmartES tabanı) gidiş açık; sayılan başka adımsa kapalı.
    assert.equal(fasonGidisAcikMi(baslamadi, baslamadi[1]!, new Set([1])), true);
    assert.equal(fasonGidisAcikMi(baslamadi, baslamadi[1]!, new Set([2])), false);
    const bitmis = [a(1, 'tamam', false, []), a(2, 'tamam', true, [1])];
    assert.equal(fasonSirasindaMi(bitmis, bitmis[1]!), false, 'bitmiş fason sırada değildir');
    assert.equal(fasonGidisAcikMi(bitmis, bitmis[1]!), false, 'bitmiş fasonun gidişi kapalı');
  });

  test('4657 fasonGidisAcikMi: iki öncülden biri başlamadıysa kapalı; ikisi sürerken açık; dal başı fason açıktır', () => {
    const iki = [a(1, 'calisiyor', false, []), a(2, 'bekliyor', false, []), a(3, 'bekliyor', true, [1, 2])];
    assert.equal(fasonGidisAcikMi(iki, iki[2]!), false);
    const ikiSurer = [a(1, 'calisiyor', false, []), a(2, 'calisiyor', false, []), a(3, 'bekliyor', true, [1, 2])];
    assert.equal(fasonGidisAcikMi(ikiSurer, ikiSurer[2]!), true);
    const dalBasi = [a(1, 'bekliyor', true, [])];
    assert.equal(fasonGidisAcikMi(dalBasi, dalBasi[0]!), true, 'öncülsüz fason (ilk adım) emir adediyle açık');
  });

  test('öncül listesiz eski emir: tamamlama önceki adımların hepsini bekler; gidiş en yakın önceki adım başlayınca açılır', () => {
    const eski = [a(1, 'tamam', false, null), a(2, 'calisiyor', false, null), a(3, 'bekliyor', true, null)];
    assert.equal(fasonSirasindaMi(eski, eski[2]!), false);
    assert.equal(fasonGidisAcikMi(eski, eski[2]!), true);
    assert.equal(siradakiFasonAdimi(eski)?.id, 3);
    const onceki = [a(1, 'calisiyor', false, null), a(2, 'bekliyor', false, null), a(3, 'bekliyor', true, null)];
    assert.equal(fasonGidisAcikMi(onceki, onceki[2]!), false, 'en yakın önceki adım (OP2) başlamadı');
    const sirada = [a(1, 'tamam', false, null), a(2, 'tamam', false, null), a(3, 'bekliyor', true, null)];
    assert.equal(fasonSirasindaMi(sirada, sirada[2]!), true);
    assert.equal(siradakiFasonAdimi(sirada)?.id, 3);
  });

  test('4657 siradakiFasonEngeli: nedenin tam metni; gidiş açıksa null', () => {
    const t = { opNo: 20, firmaBekleniyor: false, acik: true, gonderilen: 0, gonderilebilir: 0, onculOplari: [10] };
    assert.equal(siradakiFasonEngeli(t), 'OP 20 fason; önceki adımda (OP 10) sayılmış sağlam parça yok.');
    assert.equal(siradakiFasonEngeli({ ...t, gonderilebilir: 5 }), null);
    assert.equal(siradakiFasonEngeli({ ...t, gonderilen: 5, gonderilebilir: 5 }), 'OP 20 fason; gönderilecek yeni sağlam parça yok (5 gitti).');
    assert.equal(siradakiFasonEngeli({ ...t, acik: false }), 'OP 20 fason; önceki adım (OP 10) henüz başlamadı.');
    assert.equal(siradakiFasonEngeli({ ...t, firmaBekleniyor: true, gonderilebilir: 5 }), 'OP 20 fason. Bu adımın firması yok. Firmayı emrin adımından ya da siparişten seçin.');
    assert.equal(siradakiFasonEngeli({ ...t, firmaBekleniyor: true, gonderilebilir: 5, siparis: { siparisNo: 'SP-1', firmaId: null, tedarikciAdi: 'ORN Tedarik' } }),
      "OP 20 fason. Bu adımın firması yok. SP-1 tedarikçisi 'ORN Tedarik' kayıtlı firma değil. Firmayı emrin adımından ya da siparişten seçin.");
    assert.equal(firmaBekleniyorMetni({ siparisNo: 'SP-1', firmaId: 8, tedarikciAdi: null }, 'satir'), 'Bu adımın firması yok. Firmayı bu satırdan seçin.', 'kayıtlı tedarikçide ad yazılmaz');
    assert.equal(siradakiFasonEngeli({ ...t, onculOplari: [10, 15] }), 'OP 20 fason; önceki adımda (OP 10, OP 15) sayılmış sağlam parça yok.');
  });

  test('4657 fasonaGidenAltinaIhlali: aşım artarsa ret; önceden aşan (4560) artmadıkça geçer; eşitlik geçer', () => {
    const f = (asim: number) => new Map([[3, { opNo: 20, gonderilen: 5, asim }]]);
    assert.equal(fasonaGidenAltinaIhlali(f(0), f(0)), null, 'sağlam gönderilene eşit: geçer');
    assert.equal(fasonaGidenAltinaIhlali(f(0), f(1)), 'OP 20 fasonuna 5 parça gitti; önceki adımın sağlamı 5 adedin altına inemez.');
    assert.equal(fasonaGidenAltinaIhlali(f(2), f(2)), null, 'onaylı aşım (4560) aynı kaldıkça engel değil');
    assert.equal(fasonaGidenAltinaIhlali(f(2), f(3)), 'OP 20 fasonuna 5 parça gitti; önceki adımın sağlamı 5 adedin altına inemez.', 'onaylı aşım sağlamın düşmesine izin vermez');
    assert.equal(fasonaGidenAltinaIhlali(new Map(), f(1)), 'OP 20 fasonuna 5 parça gitti; önceki adımın sağlamı 5 adedin altına inemez.');
  });
});

describe('1476 çok katmanlı emir girdisi', () => {
  const d = (ad: string) => ({ dugum: { ad, malzemeNo: 5, kaynakOpNo: 10, birimCarpani: '2' } });
  test('tek katmanlı emirde düğüm olmaz; çok katmanlıda her adım geçerli düğüm taşır ve kök düğüm vardır; taslak koşulu yok (1476-C)', () => {
    assert.equal(dugumGirdisiIhlali(null, [{}]), null);
    assert.equal(dugumGirdisiIhlali(null, [d('0')]), DUGUM_GECERSIZ);
    assert.equal(dugumGirdisiIhlali(3, [d('0')]), null);
    assert.equal(dugumGirdisiIhlali(3, [d('0'), d('0.1')]), null);
    assert.equal(dugumGirdisiIhlali(3, [d('0.1')]), DUGUM_GECERSIZ);
    assert.equal(dugumGirdisiIhlali(3, [d('0'), {}]), DUGUM_GECERSIZ);
    assert.equal(dugumGirdisiIhlali(3, [d('0'), d('1.2')]), DUGUM_GECERSIZ);
    assert.equal(dugumGirdisiIhlali(3, [d('0'), { dugum: { ad: '0.1', malzemeNo: 5, kaynakOpNo: 10, birimCarpani: '0' } }]), DUGUM_GECERSIZ);
  });
  test('1476-C: alt düğümün bileşeni kök başına adetle çarpılır; kök ve tek katmanlı adım çarpılmaz; fire tüketen adımdan alt düğüme geçer', () => {
    const adimlar = [
      { id: 1, sira: 1, opNo: 1010, firePayiYuzde: 0, onculler: [], birimCarpani: 6 },
      { id: 2, sira: 2, opNo: 1020, firePayiYuzde: 0, onculler: [{ id: 1 }], birimCarpani: 2 },
      { id: 3, sira: 3, opNo: 10, firePayiYuzde: 0, onculler: [], birimCarpani: 1 },
      { id: 4, sira: 4, opNo: 20, firePayiYuzde: 20, onculler: [{ id: 3 }, { id: 2 }], birimCarpani: 1 },
    ];
    const bilesenler = [{ isEmriId: 1, malzemeNo: 7, miktar: 1, fireYuzde: 0 }, { isEmriId: 3, malzemeNo: 8, miktar: 1, fireYuzde: 0 }];
    assert.deepEqual(malzemeIhtiyaci(4, adimlar, bilesenler).map((m) => [m.opNo, m.malzemeNo, m.brut]), [[10, 8, 5], [1010, 7, 30]]);
    assert.deepEqual(malzemeIhtiyaci(4, adimlar.map((a) => ({ ...a, birimCarpani: null })), bilesenler).map((m) => m.brut), [5, 5]);
  });
});

describe('1713 (1682 b): kaynak adaysa süre adaydan gelir, eski ana kaynak adaylara geçer', () => {
  const ana = { makineId: 1, kisiId: null, ayarSuresiDk: '10', birimSureDk: '1.5' };
  const aday = { makineId: 2, kisiId: null, ayarSuresiDk: '20', birimSureDk: '2.5' };
  const kisi = { makineId: null, kisiId: 7, ayarSuresiDk: null, birimSureDk: '4' };
  test('adaya geçişte takas', () => {
    assert.deepEqual(kaynakSuresi(ana, { makineId: 2, kisiId: null }, [aday, kisi]), {
      sure: { ayarSuresiDk: '20', birimSureDk: '2.5' }, cikanAday: { makineId: 2, kisiId: null }, girenAday: ana,
    });
    assert.deepEqual(kaynakSuresi(ana, { makineId: null, kisiId: 7 }, [aday, kisi])?.sure, { ayarSuresiDk: null, birimSureDk: '4' });
  });
  test('aday olmayan ya da aynı kaynakta süre ve adaylar değişmez', () => {
    assert.equal(kaynakSuresi(ana, { makineId: 9, kisiId: null }, [aday]), null);
    assert.equal(kaynakSuresi(ana, { makineId: 1, kisiId: null }, [aday]), null);
    assert.equal(kaynakSuresi(ana, { makineId: null, kisiId: null }, [aday]), null);
  });
  test('kaynaksız ana satırın süresi adaya geçmez', () => {
    assert.equal(kaynakSuresi({ ...ana, makineId: null }, { makineId: 2, kisiId: null }, [aday])?.girenAday, null);
  });
});

test('2521 b: karar bekleyen parça varken bitirme ihlali adedi ve adımı söyler; bekleyen yoksa null', () => {
  assert.equal(kararBekleyenBitisIhlali(3, 10), '3 parça ilk parça kararı bekliyor (OP 10). Kalite Merkezi kararı gelmeden iş bitirilemez.');
  assert.equal(kararBekleyenBitisIhlali(2, null), '2 parça ilk parça kararı bekliyor. Kalite Merkezi kararı gelmeden iş bitirilemez.');
  assert.equal(kararBekleyenBitisIhlali(0, 10), null);
});

test('3249 b: biten adımın listesi işaretlenmez ve madde almaz; liste en çok 40 madde; kanıt kısa metni', () => {
  assert.equal(listeIsaretReddi(true, false, true), LISTE_ADIM_BITTI);
  assert.equal(listeIsaretReddi(true, true, false), LISTE_ADIM_BITTI);
  assert.equal(listeIsaretReddi(false, true, true), LISTE_ZATEN);
  assert.equal(listeIsaretReddi(false, false, true), null);
  assert.equal(listeEkleReddi(true, 0), LISTE_ADIM_BITTI);
  assert.equal(listeEkleReddi(false, 39), null);
  assert.equal(listeEkleReddi(false, 40), LISTE_DOLU);
  assert.equal(kanitMetni({ olcum: 9.98, secim: null, foto: null }), '9.98');
  assert.equal(kanitMetni({ olcum: 0, secim: null, foto: null }), '0', 'sıfır ölçüm de yazılır');
  assert.equal(kanitMetni({ olcum: null, secim: 'Geçti', foto: null }), 'Geçti');
  assert.equal(kanitMetni({ olcum: null, secim: null, foto: 'ORN-ozet-ab12' }), 'Fotoğraf', 'fotoğraf özeti gösterilmez');
  assert.equal(kanitMetni({ olcum: null, secim: null, foto: null }), null);
});

test('3337-2 a: kartsız başlatma gerekçesi yetki ister; kartla birlikte, boş ya da uzun gerekçe geçersizdir', () => {
  assert.equal(kartsizBaslatmaIhlali({ refakatPartisiId: 4, gerekce: null }, false), null, 'kartla başlatma yetki aramaz');
  assert.equal(kartsizBaslatmaIhlali({ refakatPartisiId: null, gerekce: null }, false), null, 'kartsızı stok denetler');
  assert.deepEqual(kartsizBaslatmaIhlali({ refakatPartisiId: null, gerekce: 'Kart basılamadı' }, false), { tur: 'yetki', ileti: KARTSIZ_YETKI_YOK });
  assert.equal(kartsizBaslatmaIhlali({ refakatPartisiId: null, gerekce: 'Kart basılamadı' }, true), null);
  assert.deepEqual(kartsizBaslatmaIhlali({ refakatPartisiId: 4, gerekce: 'x' }, true), { tur: 'gecersiz', ileti: KARTLA_GEREKCE_BIRDEN });
  assert.equal(kartsizBaslatmaIhlali({ refakatPartisiId: null, gerekce: '  ' }, true)?.tur, 'gecersiz');
  assert.deepEqual(kartsizBaslatmaIhlali({ refakatPartisiId: null, gerekce: 'x'.repeat(KARTSIZ_GEREKCE_AZAMI + 1) }, true), { tur: 'gecersiz', ileti: KARTSIZ_GEREKCE_UZUN });
});

describe('3337-3 a: kartın sabit adedi ve dağılımı', () => {
  const adimlar = [{ id: 1, sira: 1 }, { id: 2, sira: 2 }, { id: 3, sira: 3 }];
  const sayimlar = new Map([[1, { saglam: 27, kayip: 2 }], [2, { saglam: 12, kayip: 1 }], [3, { saglam: 4, kayip: 5 }]]);
  test('toplam sabit: sağlam + hurda + işlemde = adet; sınır önceki adımların kaybı kadar düşer', () => {
    const { sinir, dagilim } = kartDagilimi(30, adimlar, 2, (i) => sayimlar.get(i));
    assert.equal(sinir, 28);
    assert.deepEqual(dagilim, { adet: 30, saglam: 12, hurda: 3, kolda: 0, islemde: 15 });
    assert.equal(dagilim.saglam + dagilim.hurda + dagilim.islemde, dagilim.adet);
  });
  test('ilk adımda sınır adettir; sayım yoksa hepsi işlemde', () => {
    assert.deepEqual(kartDagilimi(30, adimlar, 1, () => undefined), { sinir: 30, dagilim: { adet: 30, saglam: 0, hurda: 0, kolda: 0, islemde: 30 } });
  });
  test('bölünmüş kola giden parça kolda görünür; sınır ve işlemde o kadar düşer, toplam yine adet', () => {
    const { sinir, dagilim } = kartDagilimi(30, adimlar, 2, (i) => sayimlar.get(i), 6);
    assert.equal(sinir, 22);
    assert.deepEqual(dagilim, { adet: 30, saglam: 12, hurda: 3, kolda: 6, islemde: 9 });
    assert.equal(dagilim.saglam + dagilim.hurda + dagilim.kolda + dagilim.islemde, dagilim.adet);
  });
  test('kayıp adedi aşsa da sınır ve işlemde eksiye düşmez', () => {
    assert.deepEqual(kartDagilimi(3, adimlar, 3, (i) => sayimlar.get(i)), { sinir: 0, dagilim: { adet: 3, saglam: 4, hurda: 8, kolda: 0, islemde: 0 } });
  });
});

test('3338-4: talimat atlama tek iş emrinin adımlarıdır; iş emrisiz eski adım atlanamaz', () => {
  assert.equal(atlamaIhlali([{ isEmriId: 5 }, { isEmriId: 5 }]), null);
  assert.equal(atlamaIhlali([{ isEmriId: 5 }, { isEmriId: 6 }]), ATLAMA_TEK_IS_EMRI);
  assert.equal(atlamaIhlali([{ isEmriId: null }]), ATLAMA_TEK_IS_EMRI);
});

describe('3429-3 G: termin önerisi kuralı (UE-TB-6)', () => {
  const e = (d: Partial<{ durum: string; arsiv: boolean; teslim: string | null }> = {}) => ({ durum: 'planli', arsiv: false, teslim: '2027-01-20', ...d });
  test('taslak, planlı ve başlamış açık emirde fark öneri; biten, iptal ve arşivdeki emirde yok; termin yoksa ya da eşitse yok', () => {
    for (const durum of ['taslak', 'planli', 'basladi']) assert.equal(terminOnerisiVarMi(e({ durum }), '2027-02-10', new Set()), true, durum);
    for (const durum of ['bitti', 'iptal']) assert.equal(terminOnerisiVarMi(e({ durum }), '2027-02-10', new Set()), false, durum);
    assert.equal(terminOnerisiVarMi(e({ arsiv: true }), '2027-02-10', new Set()), false, 'arşiv');
    assert.equal(terminOnerisiVarMi(e(), null, new Set()), false);
    assert.equal(terminOnerisiVarMi(e({ teslim: '2027-02-10' }), '2027-02-10', new Set()), false);
    assert.equal(terminOnerisiVarMi(e({ teslim: null }), '2027-02-10', new Set()), true, 'teslimsiz emir');
  });
  test('karar o termin ve kararın verildiği teslim içindir; teslim sonradan değişirse öneri yeniden çıkar', () => {
    const k = new Set([terminKarariAnahtari('2027-02-10', '2027-01-20')]);
    assert.equal(terminOnerisiVarMi(e(), '2027-02-10', k), false);
    assert.equal(terminOnerisiVarMi(e({ teslim: '2027-03-01' }), '2027-02-10', k), true);
    assert.equal(terminOnerisiVarMi(e(), '2027-02-11', k), true);
    assert.equal(terminOnerisiVarMi(e({ teslim: null }), '2027-02-10', new Set([terminKarariAnahtari('2027-02-10', null)])), false);
  });
});

// 3649: adımın son kurulum anı; plan ve ilk parça kapısı aynı kuralı okur.
describe('netHazirlikMs (5344)', () => {
  test('üst üste binen duruş bir kez düşülür, süren duruş aralığın sonuna kadardır', () => {
    const an = (dk: number) => new Date(dk * 60_000).toISOString();
    const net = (...d: [number, number | null][]) => netHazirlikMs(0, 60 * 60_000, d.map(([a, b]) => ({ baslangic: an(a), bitis: b === null ? null : an(b) }))) / 60_000;
    assert.deepEqual([net(), net([10, 30]), net([10, 30], [20, 40]), net([50, null]), net([0, 60])], [60, 40, 30, 50, 0]);
  });
});

describe('adimSonKurulumAni', () => {
  const B = '2026-11-24T08:00:00.000Z';
  const o = (olay: 'ayar' | 'duraklat' | 'durdur' | 'devir' | 'devam', zaman: string) => ({ olay, zaman });
  test('başlamamış adımda yok', () => assert.equal(adimSonKurulumAni(null, []), null));
  test('dönüş yoksa başlama anı', () => assert.equal(adimSonKurulumAni(B, [o('ayar', '2026-11-24T07:50:00.000Z')]), B));
  test('duraklat ve devam dönüş sayılmaz', () => assert.equal(adimSonKurulumAni(B, [o('duraklat', '2026-11-24T09:00:00.000Z'), o('devam', '2026-11-24T09:10:00.000Z')]), B));
  test('durdur sonrası devam dönüştür; çok dönüşte sonuncusu', () => {
    const ev = [o('durdur', '2026-11-24T09:00:00.000Z'), o('devam', '2026-11-24T10:00:00.000Z'), o('durdur', '2026-11-24T11:00:00.000Z'), o('devam', '2026-11-24T12:00:00.000Z')];
    assert.equal(adimSonKurulumAni(B, ev), '2026-11-24T12:00:00.000Z');
    assert.equal(adimSonKurulumAni(B, ev.slice(0, 2)), '2026-11-24T10:00:00.000Z');
  });
  test('aynı anda kaydedilen durdur ve devam girdi sırasını (olay kimliği sırası) korur', () => {
    const t = '2026-11-24T10:00:00.000Z';
    assert.equal(adimSonKurulumAni(B, [o('durdur', t), o('devam', t)]), t);
    assert.equal(adimSonKurulumAni(B, [o('devam', t), o('durdur', t)]), B);
  });
  test('makine devri duraklatması durdur gibi sayılır; sorgunun işaretlemediği duraklatma sayılmaz', () => {
    assert.equal(adimSonKurulumAni(B, [o('devir', '2026-11-24T09:00:00.000Z'), o('devam', '2026-11-24T10:00:00.000Z')]), '2026-11-24T10:00:00.000Z');
    assert.equal(adimSonKurulumAni(B, [o('devir', '2026-11-24T09:00:00.000Z')]), B);
  });
  test('dönülmemiş durdur kurulum anını değiştirmez; sıra zamana göre', () => {
    assert.equal(adimSonKurulumAni(B, [o('durdur', '2026-11-24T09:00:00.000Z')]), B);
    assert.equal(adimSonKurulumAni(B, [o('devam', '2026-11-24T10:00:00.000Z'), o('durdur', '2026-11-24T09:00:00.000Z')]), '2026-11-24T10:00:00.000Z');
  });
});

test('3771 a: kartsız izin, izinden önce tarihli başlatmada ve süre dolunca kullanılmaz', () => {
  const z = { durum: 'izin' as const, istekAn: '2026-11-27T08:00:00+03:00', kararAn: '2026-11-27T08:02:00+03:00', uretimEmriId: 5, isEmriId: 41, isteyenKisiId: 9 };
  const b = (an: string) => ({ uretimEmriId: 5, isEmriId: 41, kisiId: 9, anMs: Date.parse(an) });
  assert.equal(kartsizIzinKullanimIhlali(z, b('2026-11-27T08:05:00+03:00')), null);
  assert.equal(kartsizIzinKullanimIhlali(z, { ...b('2026-11-27T08:05:00+03:00'), isEmriId: 42 }), KARTSIZ_IZIN_BASKASI, 'aynı emrin başka adımı');
  assert.equal(kartsizIzinKullanimIhlali({ ...z, isEmriId: null }, { ...b('2026-11-27T08:05:00+03:00'), isEmriId: 42 }), null, 'adımsız istek emrin her adımında');
  assert.equal(kartsizIzinKullanimIhlali(z, b('2026-11-27T08:01:00+03:00')), KARTSIZ_IZIN_GECERSIZ);
  assert.equal(kartsizIzinKullanimIhlali(z, b('2026-11-27T08:13:00+03:00')), KARTSIZ_IZIN_GECERSIZ);
});

test('4248 K2: kaynak reddi: elle kapalıda elle, yok makinesinde terminal; Terminal + SmartES\'te sahibi olmayan kaynak; sahip bilinmiyorsa serbest', () => {
  const ikisi = { kaynak: 'ikisi' as const, elle: true };
  assert.equal(kaynakReddi({ kaynak: 'terminal', elle: false }, 'elle', null), ELLE_KAYNAK);
  assert.equal(kaynakReddi({ kaynak: 'terminal', elle: false }, 'terminal', null), null);
  assert.equal(kaynakReddi({ kaynak: 'yok', elle: true }, 'terminal', null), TERMINAL_KAYNAK);
  assert.equal(kaynakReddi({ kaynak: 'yok', elle: true }, 'elle', null), null);
  assert.equal(kaynakReddi(ikisi, 'smartes', 'terminal'), sahipReddiMetni('terminal'));
  assert.equal(kaynakReddi(ikisi, 'terminal', 'smartes'), sahipReddiMetni('smartes'));
  assert.equal(kaynakReddi(ikisi, 'elle', 'smartes'), sahipReddiMetni('smartes'));
  assert.equal(kaynakReddi(ikisi, 'terminal', 'terminal'), null);
  assert.equal(kaynakReddi(ikisi, 'smartes', null), null, 'eski başlatma: bugünkü kural');
  assert.equal(kaynakReddi({ kaynak: 'smartes', elle: false }, 'terminal', 'smartes'), null, 'tek kaynakta sahip kuralı yok (SmartES engeli ayrı)');
});

test('4270 Üreten adayları: yalnız rol yönetmeyen Arkon operatörü; kimse uymazsa bütün kişiler', () => {
  const kisiler = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
  const islemler = new Map<number, string[]>([[1, ['arkon.operator']], [2, ['arkon.operator', 'kisiler.rol-yonet']], [3, ['stok.oku']]]);
  assert.deepEqual(uretenAdaylariSec(kisiler, islemler).map((k) => k.id), [1], 'yönetici, depocu ve girişsiz kişi yok');
  assert.deepEqual(uretenAdaylariSec(kisiler, new Map([[3, ['stok.oku']]])).map((k) => k.id), [1, 2, 3, 4], 'operatör rolü kurulmamış tesiste bütün kişiler');
});

test('4270 adımın Üreten listesi: iş merkezine izinli adaylar; iş merkezi bilinmiyorsa bütün adaylar', () => {
  const adaylar = [{ id: 1 }, { id: 2 }];
  const izinli = (k: number, m: number) => k === 1 || m === 9;
  assert.deepEqual(adimUretenleri(adaylar, 5, izinli), [1]);
  assert.deepEqual(adimUretenleri(adaylar, 9, izinli), [1, 2]);
  assert.deepEqual(adimUretenleri(adaylar, null, () => false), [1, 2], 'istasyonsuz ya da bulunamayan istasyonda liste boş kalmaz');
});

test('4693: birden çok makinede durmuş iş tek makinede sürer: atanmış makinesi aralarındaysa o, değilse seçilmeli; tek makine olduğu gibi', () => {
  assert.deepEqual(devamMakinesi([], 1), []);
  assert.deepEqual(devamMakinesi([2], 1), [2]);
  assert.deepEqual(devamMakinesi([1, 2], 2), [2]);
  assert.equal(devamMakinesi([1, 2], 3), 'secilmeli');
  assert.equal(devamMakinesi([1, 2], null), 'secilmeli');
});

test('4924: ana emre parça getiren kol "Birleşti" kalır; bütün adedi ayrılan kol hurda ya da reddir', () => {
  assert.deepEqual([[10, 2, 0], [10, 0, 0], [10, 2, 7], [10, 10, 0], [10, 3, 7], [10, 0, 10]].map(([adet, hurda, red]) => ayrilanKol({ adet: adet!, hurda: hurda!, red: red! })),
    [null, null, null, 'hurda', 'hurda', 'red']);
});
