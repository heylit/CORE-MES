import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { AlanGovdesi } from '#paylasilan/sozlesme/markalama.ts';
import {
  alanHatasi, baslangicHatasi, durumGecisi, emreOzelRevizyonHatasi, hurdaOnSecimi, tanimAdimi, yalnizSeriKarari, revizyonAnahtari, isoHafta, kapsamAnahtari, normalHatasi, olcuHatasi, sablonHatasi, sablonCakismasi, seriAlaniVarMi, seriNoUret, seriUzunlukHatasi, tanimSec,
  adetMetni, aralikKesintiliMi, sevkSuzgecindenGecer, asimNotu, hataliNedeniHatasi, HATALI_NEDEN_GEREKLI, numaraDegistiHatasi, seriAsimi, seriSiniri, yenidenYazimHatasi,
} from './kurallar.ts';
import type { SablonAdayi, TanimAdayi } from './kurallar.ts';

const alan = (a: Partial<AlanGovdesi> = {}): AlanGovdesi => ({
  ad: 'Seri', icerik: 'seri', sabitMetin: null, kodTuru: 'yok', yontem: 'lazer', yaziYuksekligiMm: null, yaziDerinligiMm: null, yaziTipi: null, program: null, yuzey: null, yer: null, ...a,
});

describe('markalama kuralları', () => {
  test('MRK-17: seri sayısı gelen parçayla ve emrin adediyle sınırlıdır; hatalı da gelen parçayı tüketir', () => {
    const d = (g: Partial<Parameters<typeof seriSiniri>[0]>) => seriSiniri({ hedef: 10, giren: 10, ilkAdim: true, onayBekleyen: 0, verilen: 0, iyi: 0, ...g });
    const tablo: [string, Partial<Parameters<typeof seriSiniri>[0]>, kalan: number, iyi: RegExp | null, hatali: RegExp | null][] = [
      ['ilk adım, son parça', { verilen: 9, iyi: 9 }, 1, null, null],
      ['ilk adım, emrin adedi doldu', { verilen: 10, iyi: 10 }, 0, /^Emrin adedi 10, 10 numara verildi\.$/, /Emrin adedi 10/],
      ['hatalı da parça tüketir', { verilen: 10, iyi: 9 }, 0, /10 numara verildi/, /10 numara verildi/],
      ['önceki adım hiç saymadı', { ilkAdim: false, giren: 0 }, 0, /^Önceki adımdan 0 parça geldi, 0 numara verildi\.$/, /0 parça geldi/],
      ['ilk parça kararı bekliyor', { ilkAdim: false, giren: 0, onayBekleyen: 1 }, 0, /İlk parça onayı bekleyen 1 adet var\.$/, /onayı bekleyen 1/],
      ['önceki adım fazla üretti', { ilkAdim: false, giren: 12, verilen: 10, iyi: 10 }, 0, /^Emrin adedi 10, 10 sağlam numara verildi\.$/, null],
      ['dal adımının hedefi çarpanlı', { ilkAdim: false, hedef: 20, giren: 20, verilen: 10, iyi: 10 }, 10, null, null],
      ['gelen sonradan düştü', { ilkAdim: false, giren: 4, verilen: 5, iyi: 5 }, -1, /4 parça geldi, 5 numara/, /4 parça geldi/],
      ['emirde operasyon yok: gelen bilinmez', { giren: null, verilen: 9, iyi: 9 }, 1, null, null],
      ['emirde operasyon yok, adet doldu', { giren: null, verilen: 10, iyi: 10 }, 0, /10 sağlam numara/, null],
    ];
    for (const [ad, g, kalan, iyi, hatali] of tablo) {
      const x = d(g);
      assert.equal(x.kalan, kalan, ad);
      for (const [sonuc, beklenen] of [['iyi', iyi], ['hatali', hatali]] as const) {
        const ileti = seriAsimi(x, sonuc);
        if (beklenen === null) assert.equal(ileti, null, `${ad} (${sonuc})`); else assert.match(ileti ?? '', beklenen, `${ad} (${sonuc})`);
      }
    }
    assert.equal(asimNotu(d({ giren: null, verilen: 10 }), 'Fazla üretildi'), 'Sınır aşıldı (emir 10, gelen bilinmiyor, verilen 10): Fazla üretildi');
  });

  test('MRK-23: yeniden yazım hurdayla birlikte girilmez; parçadaki numara sıradaki numara olmalıdır', () => {
    assert.equal(yenidenYazimHatasi('iyi', {}), null);
    assert.equal(yenidenYazimHatasi('hatali', null), null);
    assert.match(yenidenYazimHatasi('hatali', {}) ?? '', /ikisi birlikte girilmez/);
    assert.equal(numaraDegistiHatasi('ORN-5', 'ORN-5'), null);
    assert.equal(numaraDegistiHatasi('ORN-5', 'ORN-6'), 'Sıradaki numara değişti: parçada ORN-5, şimdi ORN-6. Numara verilmedi; vazgeçin ve parçayı ORN-6 numarasıyla yeniden yazın.');
  });

  test('MRK-18: hatalı markalama hurda nedeni ister, sağlam numara neden taşımaz', () => {
    assert.equal(hataliNedeniHatasi('hatali', null), HATALI_NEDEN_GEREKLI);
    assert.equal(hataliNedeniHatasi('hatali', 9), null);
    assert.equal(hataliNedeniHatasi('iyi', null), null);
    assert.match(hataliNedeniHatasi('iyi', 9) ?? '', /nedeni verilmez/);
  });

  test('MRK-01: geçerli şablon kabul edilir; parça kodu, tek sıra ve kapsam parçası zorunlu', () => {
    assert.equal(sablonHatasi('{PARCA}-{YY}{WW}-{SEQ:5}', 'malzeme'), null);
    assert.equal(sablonHatasi('{PARCA}-{EMIR}-{SEQ}', 'emir'), null);
    assert.equal(sablonHatasi('{PARCA}/{YYYY}.{SEQ:3}', 'yil'), null);
    assert.match(sablonHatasi('{YY}-{SEQ:5}', 'malzeme') ?? '', /\{PARCA\}/);
    assert.match(sablonHatasi('{PARCA}', 'malzeme') ?? '', /tam bir kez/);
    assert.match(sablonHatasi('{PARCA}-{SEQ}-{SEQ}', 'malzeme') ?? '', /tam bir kez/);
    assert.match(sablonHatasi('{PARCA}-{SEQ}', 'emir') ?? '', /\{EMIR\}/);
    assert.match(sablonHatasi('{PARCA}-{SEQ}', 'yil') ?? '', /\{YY\}/);
    assert.match(sablonHatasi('{PARCA}-{FIRMA}-{SEQ}', 'malzeme') ?? '', /bilinmeyen/);
    assert.match(sablonHatasi('{PARCA:2}-{SEQ}', 'malzeme') ?? '', /bilinmeyen/);
    assert.match(sablonHatasi('{PARCA} {SEQ}', 'malzeme') ?? '', /yalnız harf/);
  });

  test('MRK-02: sabit markanın metni olur, seri markanın olmaz; seri alanı yoksa birim izlenmez', () => {
    assert.equal(alanHatasi([alan(), alan({ icerik: 'sabit', sabitMetin: 'C' })]), null);
    assert.match(alanHatasi([alan({ icerik: 'sabit' })]) ?? '', /sabit metni boş/);
    assert.match(alanHatasi([alan({ sabitMetin: 'C' })]) ?? '', /sabit metin yazılmaz/);
    assert.equal(alanHatasi([alan(), alan({ icerik: 'sabit', sabitMetin: 'REV C-1/2.0_A' })]), null);
    assert.match(alanHatasi([alan({ icerik: 'sabit', sabitMetin: 'ÇĞŞ' })]) ?? '', /yalnız İngilizce harf/);
    assert.match(alanHatasi([alan({ icerik: 'sabit', sabitMetin: 'A<b>' })]) ?? '', /yalnız İngilizce harf/);
    assert.equal(seriAlaniVarMi([alan({ icerik: 'sabit', sabitMetin: 'C' })]), false);
    assert.equal(seriAlaniVarMi([alan({ icerik: 'sabit', sabitMetin: 'C' }), alan()]), true);
  });

  test('MRK-03: seri no şablondan üretilir; sıra genişliğe doldurulur, taşarsa kısalmaz', () => {
    const b = { parca: 'ORN-A', emir: 'UE-7', gun: '2026-10-27' };
    assert.equal(seriNoUret('{PARCA}-{YY}{WW}-{SEQ:5}', b, 128), 'ORN-A-2644-00128');
    assert.equal(seriNoUret('{PARCA}.{EMIR}.{YYYY}{MM}{DD}.{SEQ}', b, 7), 'ORN-A.UE-7.20261027.0007');
    assert.equal(seriNoUret('{PARCA}-{SEQ:2}', b, 123), 'ORN-A-123');
    assert.equal(isoHafta('2026-01-01'), 1);
    assert.equal(isoHafta('2027-01-01'), 53);
    assert.equal(kapsamAnahtari('malzeme', 5, '2026-10-27'), '');
    assert.equal(kapsamAnahtari('emir', 5, '2026-10-27'), 'E5');
    assert.equal(kapsamAnahtari('yil', 5, '2026-10-27'), 'Y2026');
  });

  test('MRK-04: durum geçişi; rework yalnız red birime, hurda son durumdur', () => {
    assert.equal(durumGecisi('saglam', 'red'), 'red');
    assert.equal(durumGecisi('red', 'rework'), 'rework');
    assert.equal(durumGecisi('rework', 'kabul'), 'saglam');
    assert.equal(durumGecisi('red', 'kabul'), 'saglam');
    assert.equal(durumGecisi('rework', 'hurda'), 'hurda');
    assert.equal(durumGecisi('saglam', 'rework'), null);
    assert.equal(durumGecisi('saglam', 'kabul'), null);
    for (const k of ['red', 'rework', 'kabul', 'hurda'] as const) assert.equal(durumGecisi('hurda', k), null);
  });

  test('MRK-19: sayılmış mı sorusunda yalnız sayılardan kesin çıkan hâl önerilir; bağsız hurda varken öneri yok', () => {
    const sec = (saglam: number | null, kalan: number | null, bagsizHurda = 0) => hurdaOnSecimi({ saglam, kalan, bagsizHurda });
    assert.deepEqual([sec(null, 5), sec(0, 5), sec(0, 0)], ['sayilmadi', 'sayilmadi', 'sayilmadi']);
    assert.deepEqual([sec(3, 0), sec(3, -1)], ['saglam', 'saglam']);
    assert.deepEqual([sec(3, 2), sec(3, null)], [null, null]);
    assert.deepEqual([sec(0, 0, 1), sec(3, 0, 1)], [null, null]);
  });

  test('MRK-20: tanımın emirdeki operasyonu kimliğiyle bulunur; numara yalnız kimlik yokken', () => {
    const adimlar = [{ opNo: 20, operasyonId: 7 }, { opNo: 30, operasyonId: 8 }, { opNo: 40, operasyonId: null }];
    assert.equal(tanimAdimi(adimlar, { opNo: 30, operasyonId: 7 })?.opNo, 20);
    assert.equal(tanimAdimi(adimlar, { opNo: 30, operasyonId: 99 }), null, 'numara başka operasyonun');
    assert.equal(tanimAdimi(adimlar, { opNo: 30, operasyonId: null })?.opNo, 30);
    assert.equal(tanimAdimi(adimlar, { opNo: 40, operasyonId: 99 })?.opNo, 40);
  });

  test('MRK-21: yalnız seri kaydı ancak hiçbir operasyona yazılamıyorsa; bağsız hurda, istasyonsuz ve onay bekleyen operasyon açmaz', () => {
    const adim = { kilit: null as string | null, smartes: false, istasyonsuz: false, bagsizHurda: 0, kararBekleyen: 0 };
    const kilitli = { ...adim, kilit: 'Deneme' };
    const karar = (kapali: 'emir-kapali' | null, ...adimlar: (typeof adim)[]) => yalnizSeriKarari({ kapali, adimlar });
    assert.deepEqual(karar(null, adim, kilitli), { karar: 'dene' });
    assert.deepEqual(karar('emir-kapali', adim), { karar: 'acik', neden: 'emir-kapali' });
    assert.deepEqual(karar('emir-kapali', { ...adim, bagsizHurda: 1 }), { karar: 'acik', neden: 'emir-kapali' });
    assert.deepEqual(karar(null, { ...adim, bagsizHurda: 1 }), { karar: 'kapali' });
    assert.deepEqual(karar(null, kilitli), { karar: 'acik', neden: 'kilitli' });
    assert.deepEqual(karar(null, kilitli, { ...kilitli, smartes: true }), { karar: 'acik', neden: 'smartes' });
    assert.deepEqual(karar(null, { ...kilitli, istasyonsuz: true }), { karar: 'kapali' });
    assert.deepEqual(karar(null, { ...adim, kararBekleyen: 2 }), { karar: 'kapali' });
  });

  test('MRK-12: işaretlenen yerin yüzey yönü sıfır olamaz; yeri olmayan marka denetlenmez', () => {
    const yer = (normal: [number, number, number]) => ({ merkez: [0, 0, 0] as [number, number, number], normal, enMm: 5, boyMm: 2, aciDerece: 0 });
    assert.equal(normalHatasi([alan(), alan({ yer: yer([0, 0, 1]) })]), null);
    assert.deepEqual(normalHatasi([alan(), alan({ yer: yer([0, 0, 0]) })])?.alan, 'alanlar.1.yer.normal');
  });

  test('MRK-10: sıfıra yuvarlanan ölçü ve sınır dışı yer markanın sırasıyla reddedilir', () => {
    const yer = { merkez: [0, 0, 0] as [number, number, number], normal: [0, 0, 1] as [number, number, number], enMm: 5, boyMm: 2, aciDerece: 0 };
    assert.equal(olcuHatasi([alan({ yaziYuksekligiMm: 0.01, yaziDerinligiMm: 0.001, yer })]), null);
    assert.equal(olcuHatasi([alan(), alan({ yaziYuksekligiMm: 0.004 })])?.alan, 'alanlar.1.yaziYuksekligiMm');
    assert.equal(olcuHatasi([alan({ yaziDerinligiMm: 0.0004 })])?.alan, 'alanlar.0.yaziDerinligiMm');
    assert.equal(olcuHatasi([alan({ yer: { ...yer, merkez: [0, -1e7, 0] } })])?.alan, 'alanlar.0.yer.merkez');
    assert.equal(olcuHatasi([alan({ yer: { ...yer, enMm: 0.001 } })])?.alan, 'alanlar.0.yer.enMm');
    assert.equal(olcuHatasi([alan({ yer: { ...yer, aciDerece: 359.999 } })])?.alan, 'alanlar.0.yer.aciDerece');
  });

  test('MRK-11: seri no en çok 80 karakter', () => {
    assert.equal(seriUzunlukHatasi('A'.repeat(80)), null);
    assert.match(seriUzunlukHatasi('A'.repeat(81)) ?? '', /81 karakter/);
  });

  test('MRK-09: başlangıç sırası sayacın ilerisine alınabilir', () => {
    assert.equal(baslangicHatasi(5, null), null);
    assert.equal(baslangicHatasi(13, 12), null);
    assert.match(baslangicHatasi(12, 12) ?? '', /en az 13/);
  });

  test('MRK-14: tanım sırası emre özel, emrin revizyonu, revizyonsuz genel; başka revizyonun tanımı kullanılmaz', () => {
    const aday = (id: number, a: Partial<TanimAdayi> = {}): TanimAdayi => ({ id, aktif: true, uretimEmriId: null, cizimRevizyonKodu: null, ...a });
    const genel = aday(1);
    const revB = aday(2, { cizimRevizyonKodu: 'B' });
    const revC = aday(3, { cizimRevizyonKodu: 'C' });
    const ozel = aday(4, { uretimEmriId: 5, cizimRevizyonKodu: 'B' });
    const baskaEmrin = aday(5, { uretimEmriId: 6 });
    assert.deepEqual(tanimSec([genel, revB, revC, ozel], 5, 'B'), { durum: 'bulundu', id: 4 });
    assert.deepEqual(tanimSec([genel, revB, revC, ozel], 7, 'B'), { durum: 'bulundu', id: 2 }, 'başka emrin özel tanımı geçmez');
    assert.deepEqual(tanimSec([genel, revB, revC], 5, ' b '), { durum: 'bulundu', id: 2 }, 'revizyon büyük-küçük harf ve boşluk ayırmaz');
    assert.deepEqual(tanimSec([genel, revC], 5, 'B'), { durum: 'bulundu', id: 1 }, 'revizyonsuz genel geçer');
    assert.deepEqual(tanimSec([revC], 5, 'B'), { durum: 'revizyon-tanimi-yok' });
    assert.deepEqual(tanimSec([revB], 5, null), { durum: 'revizyon-tanimi-yok' }, 'revizyonu sabitlenmemiş emirde revizyonlu tanım geçmez');
    assert.deepEqual(tanimSec([genel], 5, null), { durum: 'bulundu', id: 1 });
    assert.deepEqual(tanimSec([baskaEmrin], 5, 'B'), { durum: 'tanim-yok' });
    assert.deepEqual(tanimSec([aday(1, { aktif: false })], 5, null), { durum: 'tanim-yok' }, 'pasif tanım sayılmaz');
    assert.deepEqual(tanimSec([], 5, 'B'), { durum: 'tanim-yok' });
    assert.deepEqual(tanimSec([aday(8, { uretimEmriId: 5, aktif: false }), genel], 5, null), { durum: 'bulundu', id: 1 }, 'pasif emre özel tanım genele düşer');
    assert.deepEqual(tanimSec([ozel, genel], 5, 'C'), { durum: 'bulundu', id: 1 }, 'emrin revizyonu değiştiyse eski emre özel tanım kullanılmaz');
    assert.deepEqual(tanimSec([aday(9, { uretimEmriId: 5, cizimRevizyonKodu: 'C' }), ozel], 5, 'B'), { durum: 'bulundu', id: 4 }, 'aynı emre iki revizyonlu tanımdan emrin revizyonundaki');
  });

  test('MRK-14: revizyon anahtarı veritabanının upper(btrim()) kuralıyla aynı: dil kuralsız büyük harf', () => {
    assert.equal(revizyonAnahtari(' i '), 'I');
    assert.equal(revizyonAnahtari('b2'), 'B2');
    assert.equal(revizyonAnahtari(null), null);
  });

  test('MRK-2 (3788 Daralt): aynı operasyonun varyantı aynı sayaçla aynı şablonu kullanır; başka operasyon ya da başka sayaç reddedilir', () => {
    const a = (id: number | null, b: Partial<SablonAdayi> = {}): SablonAdayi => ({ id, opNo: 40, operasyonId: 7, seriSablonu: '{PARCA}-{SEQ:5}', sayacKapsami: 'malzeme', ...b });
    const genel = a(1);
    assert.equal(sablonCakismasi([genel], a(null)), null, 'aynı operasyon, aynı sayaç');
    assert.equal(sablonCakismasi([genel], a(null, { opNo: 70, operasyonId: 8 }))?.tur, 'baska-operasyon');
    assert.equal(sablonCakismasi([genel], a(null, { sayacKapsami: 'yil' }))?.tur, 'baska-sayac');
    assert.equal(sablonCakismasi([genel], a(null, { opNo: 10 })), null, 'numara değişse de operasyon kimliği aynıysa aynı adım');
    assert.equal(sablonCakismasi([a(1, { operasyonId: null })], a(null, { operasyonId: null, opNo: 70 }))?.tur, 'baska-operasyon', 'kimliksizde numara karşılaştırılır');
    assert.equal(sablonCakismasi([genel], a(1, { sayacKapsami: 'yil' })), null, 'kendisiyle çakışmaz');
    assert.equal(sablonCakismasi([genel], a(null, { seriSablonu: 'B{PARCA}-{SEQ:5}', opNo: 70, operasyonId: 8 })), null, 'başka şablon serbest');
  });

  test('MRK-15: emre özel tanımın revizyonu emrinkidir', () => {
    assert.equal(emreOzelRevizyonHatasi(null, 'B'), null);
    assert.equal(emreOzelRevizyonHatasi('b', 'B'), null);
    assert.match(emreOzelRevizyonHatasi('C', 'B') ?? '', /revizyonu B/);
    assert.match(emreOzelRevizyonHatasi('C', null) ?? '', /sabitlenmemiş/);
  });

  test('4527: aralık ilk-son sıra arası adet kadar değilse kesintili; sevk süzgeci; adet metni sıfırsız, yuvarlanmaz', () => {
    assert.equal(aralikKesintiliMi(1, 5, 5), false);
    assert.equal(aralikKesintiliMi(1, 5, 3), true);
    assert.equal(aralikKesintiliMi(7, 7, 1), false);
    assert.deepEqual([sevkSuzgecindenGecer('hepsi', 0), sevkSuzgecindenGecer('edildi', 0), sevkSuzgecindenGecer('edildi', 2), sevkSuzgecindenGecer('edilmedi', 0), sevkSuzgecindenGecer('edilmedi', 1)],
      [true, false, true, true, false]);
    assert.deepEqual([adetMetni('3.0000'), adetMetni('2.5000'), adetMetni('10'), adetMetni('0.1250'), adetMetni(null)], ['3', '2.5', '10', '0.125', null]);
  });
});
