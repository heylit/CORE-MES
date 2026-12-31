import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import {
  kolEmirNo,
  ACIK_DEGIL, ADIMLI_IPTAL_DURUMU, ADIMLI_IPTAL_KOLLU, DEVIR_TUTARSIZ, FASON_BITTI, FASON_DEGIL, FASON_DISARIDA, FASON_DONUSSUZ, FASON_DONUS_ASIMI, FASON_GIDIS_ASIMI,
  FASON_KAYNAGI_SABIT, FASON_ONCUL_SURUYOR, FASON_SIRASI_DEGIL, fasonGonderilecekVar, FASON_TERMINSIZ, IS_EMIRSIZ, KAYNAK_BEKLEYENDE, OP_YINELENDI, PLANA_AL_DURUMU, SIRA_YINELENDI,
  KONTROL_DISI_KAYNAKLI, KONTROL_DISI_ONCULSUZ, TERMIN_FASON_DISI, TESLIM_ONCE, acikEmirIhlali, adimliIptalIhlali, fasonDonusIhlali, fasonGidisIhlali, fasonTamamIhlali, gorunenDurum,
  guvenliUygula, rotayiEmreCevir, isEmriFarki, oneDusenYeniAdimlar, isEmirleriIhlali, kaynakDegisimIhlali, kisininIstasyonu, malzemeIhtiyaci, planaAlIhlali, siradakiIsEmri, teslimIhlali,
  BIRLESTIRME_ADIM, BIRLESTIRME_ADIMLAR_FARKLI, BIRLESTIRME_AKRABA_DEGIL, BIRLESTIRME_ALT_PARTILI, BIRLESTIRME_KENDISI, BIRLESTIRME_KOK,
  BIRLESTIRME_TASLAK, BOLME_ADET, BOLME_ADIM_YOK, BOLME_BASLAMIS, BOLME_URETILMIS, birlestirmeIhlali, bolmeIhlali, eldekiAdet,
  katilanKollar, BIRLESME_ADIMI_BASLAMIS, BIRLESME_ADIMI_YOK, BIRLESME_BEKLENIYOR, BIRLESME_GELMEDI, BIRLESME_KOL_ILERLEDI, BIRLESME_PLANI_KOLDA,
  BIRLESME_PLANI_VAR, BIRLESME_PLANI_YOK, BIRLESTIRME_EK_ADIM, BOLME_BIRLESME_ADIMI, EK_ADIM_BASLAMIS, EK_ADIM_KALDIR_BASLAMIS,
  EK_ADIM_OP, EK_ADIM_ROTA, EK_ADIM_YERI_YOK, KOL_ALT_PARTILI, KOL_ONCEKI_BITMEDI, birlesmeBeklemeIhlali, birlesmeKaymasi, bolunmeSiralari, hataliBeklerkenUyarisi, hataliKolBeklemesi, birlesmePlaniIhlali, BIRLESME_UST_KAYIT,
  birlesmeAdimiUstteYok, birlesmePlaniKaldirIhlali, ekAdimIhlali, ekAdimKaldirIhlali, kolBaslamaIhlali,
  DAGITIM_ADET, DAGITIM_EN_AZ, DAGITIM_EN_COK, UST_KAYIT_ISLEM, dagitimIhlali, dagitimSonrasiAna, dagitilacakAdet, ustKaydinGorunenDurumu, ustKaydinKapanisi, ustKaydinOzeti,
  IS_EMRI_YOK, ROTALI_EMIR_ADIMI, ROTASIZ_ADIM_BASLAMIS, adimAdetleri, bilesenOlabilirMi, rotasizAdimDegisimIhlali, rotasizAdimEkleIhlali,
} from './kurallar.ts';
import type { UstKaydinPartisi } from './kurallar.ts';
import { UST_DONUS_GIDISLI, UST_DONUS_LOTLU, kismiFasonBirlesmesi, ustDonusIhlali } from './kurallar.ts';
import type { BirlestirmeTarafi, BolmeDurumu, FasonDurumu, IsEmriGirdisiOzeti, KolDurumu, UstDonusBaglari } from './kurallar.ts';

const ie = (ek: Partial<IsEmriGirdisiOzeti> = {}): IsEmriGirdisiOzeti => ({
  sira: 1, opNo: 10, kaynakTuru: 'makine', ayarSuresiDk: '5', birimSureDk: '1', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, ...ek,
});
const fason = (ek: Partial<FasonDurumu> = {}): FasonDurumu => ({
  durum: 'calisiyor', fason: true, siradaki: true, gonderilen: 0, donenSaglam: 0, donenHurda: 0, gonderilebilir: 10, ...ek,
});

describe('uretim-emirleri iş emri kuralları', () => {
  test('4669 kısmi fason katılımı: düz rotada sıradaki adım; dallı rotada dal birleşmesi; son adım ve dal sonu yok', () => {
    const a = (id: number, onculler?: number[]) => ({ id, sira: id, opNo: id * 10, onculler: onculler === undefined ? null : onculler.map((x) => ({ id: x })) });
    const duz = [a(1), a(2), a(3)];
    assert.deepEqual([kismiFasonBirlesmesi(duz, duz[0]!)?.opNo, kismiFasonBirlesmesi(duz, duz[1]!)?.opNo, kismiFasonBirlesmesi(duz, duz[2]!)], [20, 30, undefined]);
    // 10 -> (20 | 30) -> 40 -> 50
    const dalli = [a(1, []), a(2, [1]), a(3, [1]), a(4, [2, 3]), a(5, [4])];
    assert.deepEqual(dalli.map((x) => kismiFasonBirlesmesi(dalli, x)?.opNo ?? null), [40, 40, 40, 50, null], 'çatalda ve dalda katılım birleşme adımında');
    // 10 -> 20 (dal sonu, kimseye adet vermez); 10 -> 30
    const ucu = [a(1, []), a(2, [1]), a(3, [1])];
    assert.deepEqual(ucu.map((x) => kismiFasonBirlesmesi(ucu, x)?.opNo ?? null), [null, null, null]);
  });

  test('sıradaki iş emri sıraca bitmemiş ilk iş emridir; hepsi bittiyse yok', () => {
    const liste = [{ sira: 3, durum: 'bekliyor' as const }, { sira: 1, durum: 'tamam' as const }, { sira: 2, durum: 'calisiyor' as const }];
    assert.equal(siradakiIsEmri(liste)?.sira, 2);
    assert.equal(siradakiIsEmri([{ sira: 1, durum: 'tamam' as const }]), null);
    assert.equal(siradakiIsEmri([]), null);
  });

  test('görünen durum: planlı emir bir iş emri başladıysa üretimdedir; öbür durumlar değişmez', () => {
    assert.equal(gorunenDurum('planli', true), 'basladi');
    assert.equal(gorunenDurum('planli', false), 'planli');
    for (const d of EMIR_DURUMLARI.filter((x) => x !== 'planli')) assert.equal(gorunenDurum(d, true), d);
  });

  test('iş emirleri: boş, yinelenen op ya da sıra, fasonda süre ya da terminsizlik, fason dışında termin, tutarsız devir reddedilir', () => {
    assert.equal(isEmirleriIhlali([ie()]), null);
    assert.equal(isEmirleriIhlali([ie({ kaynakTuru: 'fason', ayarSuresiDk: null, birimSureDk: null, terminGun: 3 })]), null);
    assert.equal(isEmirleriIhlali([ie({ kaynakTuru: null })]), null, 'atanmamış iş emri geçerlidir');
    assert.equal(isEmirleriIhlali([ie({ bagimlilik: 'akisli', devirAdedi: 5 })]), null);
    assert.equal(isEmirleriIhlali([]), IS_EMIRSIZ);
    assert.equal(isEmirleriIhlali([ie(), ie({ sira: 2 })]), OP_YINELENDI);
    assert.equal(isEmirleriIhlali([ie(), ie({ opNo: 20 })]), SIRA_YINELENDI);
    assert.equal(isEmirleriIhlali([ie({ kaynakTuru: 'fason', terminGun: null, ayarSuresiDk: null, birimSureDk: null })]), FASON_TERMINSIZ);
    assert.equal(isEmirleriIhlali([ie({ kaynakTuru: 'fason', terminGun: 3 })]), FASON_TERMINSIZ, 'fasonda süre olmaz');
    assert.equal(isEmirleriIhlali([ie({ terminGun: 3 })]), TERMIN_FASON_DISI);
    assert.equal(isEmirleriIhlali([ie({ bagimlilik: 'akisli' })]), DEVIR_TUTARSIZ);
    assert.equal(isEmirleriIhlali([ie({ devirAdedi: 5 })]), DEVIR_TUTARSIZ);
    assert.equal(isEmirleriIhlali([ie({ bagimlilik: 'akisli', devirAdedi: 0 })]), DEVIR_TUTARSIZ);
  });

  test('4298: dış kontrol iş emri kaynaksız ve süresizdir; günü isteğe bağlıdır', () => {
    const fs = ie({ kaynakTuru: 'fason', ayarSuresiDk: null, birimSureDk: null, terminGun: 5 });
    const dk = (p: Parameters<typeof ie>[0] = {}) => ie({ sira: 2, opNo: 20, kontrolDisi: true, kaynakTuru: null, ayarSuresiDk: null, birimSureDk: null, ...p });
    const tek = (d: IsEmriGirdisiOzeti) => isEmirleriIhlali([fs, d]);
    assert.equal(tek(dk({ terminGun: 3 })), null);
    assert.equal(tek(dk({ terminGun: null })), null);
    assert.equal(tek(dk({ kaynakTuru: 'makine' })), KONTROL_DISI_KAYNAKLI);
    assert.equal(tek(dk({ fasonFirmasiz: true })), KONTROL_DISI_KAYNAKLI);
    assert.equal(tek(dk({ istasyonId: 4 })), KONTROL_DISI_KAYNAKLI);
    assert.equal(isEmirleriIhlali([ie({ istasyonId: 4 })]), null, 'iç adımın istasyonu serbest');
    assert.equal(tek(dk({ birimSureDk: '2' })), KONTROL_DISI_KAYNAKLI);
    assert.equal(tek(dk({ ayarSuresiDk: '0' })), KONTROL_DISI_KAYNAKLI);
    assert.equal(tek(dk({ kontrolDisi: false, terminGun: 3 })), TERMIN_FASON_DISI);
  });

  test('4298 Risk r1: dış kontrol iş emrinin tek öncülü fason (firmalı ya da firmasız) olmalı', () => {
    const fs = ie({ kaynakTuru: 'fason', ayarSuresiDk: null, birimSureDk: null, terminGun: 5 });
    const dk = (p: Parameters<typeof ie>[0] = {}) => ie({ sira: 2, opNo: 20, kontrolDisi: true, kaynakTuru: null, ayarSuresiDk: null, birimSureDk: null, ...p });
    assert.equal(isEmirleriIhlali([fs, dk()]), null);
    assert.equal(isEmirleriIhlali([ie({ kaynakTuru: null, fasonFirmasiz: true, ayarSuresiDk: null, birimSureDk: null }), dk()]), null);
    assert.equal(isEmirleriIhlali([dk({ sira: 1, opNo: 10 })]), KONTROL_DISI_ONCULSUZ);
    assert.equal(isEmirleriIhlali([ie(), dk()]), KONTROL_DISI_ONCULSUZ);
    assert.equal(isEmirleriIhlali([fs, dk({ bagimlilik: 'bagimsiz' })]), KONTROL_DISI_ONCULSUZ);
    // Dallı emir: öncül listesi sıradan önce gelir; iki öncül reddedilir, aradaki başka dal adımı sayılmaz.
    const b = ie({ sira: 2, opNo: 20 });
    assert.equal(isEmirleriIhlali([fs, b, dk({ sira: 3, opNo: 30, oncullerOpNo: [10] })]), null);
    assert.equal(isEmirleriIhlali([fs, b, dk({ sira: 3, opNo: 30, oncullerOpNo: [10, 20] })]), KONTROL_DISI_ONCULSUZ);
    assert.equal(isEmirleriIhlali([fs, b, dk({ sira: 3, opNo: 30 })]), KONTROL_DISI_ONCULSUZ);
  });

  test('teslim başlangıçtan önce olamaz; eşit ya da boş geçer', () => {
    assert.equal(teslimIhlali('2026-11-02', '2026-11-01'), TESLIM_ONCE);
    assert.equal(teslimIhlali('2026-11-01', '2026-11-01'), null);
    assert.equal(teslimIhlali(null, '2026-11-01'), null);
    assert.equal(teslimIhlali('2026-11-01', null), null);
  });

  test('plana al yalnız arşivde olmayan taslakta', () => {
    assert.equal(planaAlIhlali('taslak', false), null);
    assert.equal(planaAlIhlali('taslak', true), PLANA_AL_DURUMU);
    for (const d of EMIR_DURUMLARI.filter((x) => x !== 'taslak')) assert.equal(planaAlIhlali(d, false), PLANA_AL_DURUMU, d);
  });

  test('iptal yalnız hiç iş emri başlamamış, açık kolu olmayan taslak ya da planlı emirde', () => {
    assert.equal(adimliIptalIhlali('taslak', false, false, false), null);
    assert.equal(adimliIptalIhlali('planli', false, false, false), null);
    assert.equal(adimliIptalIhlali('planli', false, true, false), ADIMLI_IPTAL_DURUMU);
    assert.equal(adimliIptalIhlali('planli', true, false, false), ADIMLI_IPTAL_DURUMU);
    for (const d of ['basladi', 'bitti', 'iptal'] as const) assert.equal(adimliIptalIhlali(d, false, false, false), ADIMLI_IPTAL_DURUMU, d);
    assert.equal(adimliIptalIhlali('planli', false, false, true), ADIMLI_IPTAL_KOLLU);
    assert.equal(adimliIptalIhlali('taslak', false, false, true), ADIMLI_IPTAL_KOLLU);
  });

  test('açık emir: taslak, planlı ve başlamış; bitmiş, iptal ve arşiv değil', () => {
    for (const d of ['taslak', 'planli', 'basladi'] as const) assert.equal(acikEmirIhlali(d, false), null, d);
    for (const d of ['bitti', 'iptal'] as const) assert.equal(acikEmirIhlali(d, false), ACIK_DEGIL, d);
    assert.equal(acikEmirIhlali('planli', true), ACIK_DEGIL);
  });

  test('kaynak yalnız bekleyen, fason olmayan iş emrinde değişir', () => {
    assert.equal(kaynakDegisimIhlali({ durum: 'bekliyor', kaynakTuru: null }), null);
    assert.equal(kaynakDegisimIhlali({ durum: 'bekliyor', kaynakTuru: 'kisi' }), null);
    assert.equal(kaynakDegisimIhlali({ durum: 'calisiyor', kaynakTuru: 'makine' }), KAYNAK_BEKLEYENDE);
    assert.equal(kaynakDegisimIhlali({ durum: 'tamam', kaynakTuru: 'makine' }), KAYNAK_BEKLEYENDE);
    assert.equal(kaynakDegisimIhlali({ durum: 'bekliyor', kaynakTuru: 'fason' }), FASON_KAYNAGI_SABIT);
  });

  test('kişinin istasyonu en büyük yüzdeli atamadır; eşitlikte küçük istasyon; ataması yoksa yok', () => {
    const atamalar = [
      { kisiId: 1, istasyonId: 9, yuzde: '40' }, { kisiId: 1, istasyonId: 7, yuzde: '60' }, { kisiId: 2, istasyonId: 5, yuzde: '50' },
      { kisiId: 2, istasyonId: 3, yuzde: '50.00' },
    ];
    assert.equal(kisininIstasyonu(atamalar, 1), 7);
    assert.equal(kisininIstasyonu(atamalar, 2), 3);
    assert.equal(kisininIstasyonu(atamalar, 4), null);
  });

  test('fason gidiş: sıradaki fason iş emrine, gönderilebilecek adede kadar; kısmi gönderim serbest', () => {
    assert.equal(fasonGidisIhlali(fason({ durum: 'bekliyor' }), 10), null);
    assert.equal(fasonGidisIhlali(fason({ gonderilen: 4 }), 6), null);
    assert.equal(fasonGidisIhlali(fason({ gonderilen: 4 }), 7), FASON_GIDIS_ASIMI);
    assert.equal(fasonGidisIhlali(fason({ fason: false }), 1), FASON_DEGIL);
    assert.equal(fasonGidisIhlali(fason({ siradaki: false }), 1), FASON_SIRASI_DEGIL);
    assert.equal(fasonGidisIhlali(fason({ durum: 'tamam' }), 1), FASON_BITTI);
  });

  test('fason dönüş: dönen (sağlam + hurda) gönderileni aşamaz', () => {
    assert.equal(fasonDonusIhlali(fason({ gonderilen: 5 }), 4, 1), null);
    assert.equal(fasonDonusIhlali(fason({ gonderilen: 5, donenSaglam: 3 }), 2, 1), FASON_DONUS_ASIMI);
    assert.equal(fasonDonusIhlali(fason({ fason: false, gonderilen: 5 }), 1, 0), FASON_DEGIL);
  });

  // 4657: gönderilebilirin hepsi gitmiş durumda (gonderilebilir 5) bugünkü dönüş kuralları aynen.
  test('fason tamamlama: en az bir dönüş ve dışarıda parça kalmamış olmalı', () => {
    assert.equal(fasonTamamIhlali(fason({ gonderilebilir: 5, gonderilen: 5, donenSaglam: 4, donenHurda: 1 })), null);
    assert.equal(fasonTamamIhlali(fason({ gonderilebilir: 5, gonderilen: 5 })), FASON_DONUSSUZ);
    assert.equal(fasonTamamIhlali(fason({ gonderilebilir: 5, gonderilen: 5, donenSaglam: 4 })), FASON_DISARIDA);
    assert.equal(fasonTamamIhlali(fason({ durum: 'tamam', gonderilen: 5, donenSaglam: 5 })), FASON_BITTI);
  });

  test('4657 fason tamamlama erken kapanmaz: öncül sürerken ya da gönderilebilir kalmışken ret; sıra öncül, kalan, dönüş', () => {
    const hepsiDondu = { gonderilen: 5, donenSaglam: 5 };
    assert.equal(fasonTamamIhlali(fason({ ...hepsiDondu, onculBitti: false })), FASON_ONCUL_SURUYOR);
    assert.equal(fasonTamamIhlali(fason({ ...hepsiDondu, onculBitti: true })), fasonGonderilecekVar(5));
    assert.equal(fasonGonderilecekVar(5), 'Fasona gönderilecek 5 parça var; hepsi gidip dönmeden fason adımı tamamlanmaz.');
    assert.equal(fasonTamamIhlali(fason({ gonderilen: 5, onculBitti: false })), FASON_ONCUL_SURUYOR, 'öncül önce');
    assert.equal(fasonTamamIhlali(fason({ gonderilen: 10, donenSaglam: 4, donenHurda: 6, onculBitti: true })), null, 'hurda dönüş hesabı kapatır');
    assert.equal(fasonTamamIhlali(fason({ gonderilen: 12, donenSaglam: 12, onculBitti: true })), null, '4560 onaylı aşımda gönderilen gönderilebiliri geçebilir');
  });

  test('güvenli uygulama: başlamış korunur ve önde kalır; bekleyen güncellenir ya da çıkar; yeni eklenir', () => {
    const p = guvenliUygula(
      [{ opNo: 10, sira: 1, durum: 'tamam' }, { opNo: 20, sira: 2, durum: 'calisiyor' }, { opNo: 30, sira: 3, durum: 'bekliyor' }, { opNo: 40, sira: 4, durum: 'bekliyor' }],
      [{ opNo: 40 }, { opNo: 10 }, { opNo: 50 }],
    );
    assert.deepEqual(p, { koru: [10, 20], guncelle: [40], sil: [30], ekle: [50], sira: [10, 20, 40, 50] });
  });

  test('güvenli uygulama: yeni adım başlamış ya da bitmiş adımın önüne düşüyorsa eklenmez; arasına ya da sona düşen eklenir', () => {
    const emir = [{ opNo: 10, sira: 1, durum: 'tamam' as const }, { opNo: 20, sira: 2, durum: 'bekliyor' as const }, { opNo: 30, sira: 3, durum: 'bekliyor' as const }];
    const rota = (...oplar: number[]) => oplar.map((opNo) => ({ opNo }));
    const onde = (r: { opNo: number }[], e: Parameters<typeof guvenliUygula>[0] = emir) => oneDusenYeniAdimlar(guvenliUygula(e, r), r);
    assert.deepEqual(onde(rota(10, 20, 30, 40)), [], 'sona');
    assert.deepEqual(onde(rota(10, 15, 20, 30)), [], 'başlamamış bölgeye');
    assert.deepEqual(onde(rota(5, 10, 20, 30)), [5], 'bitmiş adımın önüne');
    const calisan = [{ opNo: 10, sira: 1, durum: 'tamam' as const }, { opNo: 20, sira: 2, durum: 'calisiyor' as const }, { opNo: 30, sira: 3, durum: 'bekliyor' as const }];
    assert.deepEqual(onde(rota(10, 15, 20, 30, 40), calisan), [15], 'çalışan adımın önüne');
    assert.deepEqual(onde(rota(10, 20, 25, 30), calisan), []);
  });

  // 3250 b: rota yeniden dizildi (A 10 -> 20, B 20 -> 10, yeni C araya 20'ye girdi), emir eski numaralarını korur.
  test('3250-2 D4: rota adımları operasyon kimliğiyle emrin numarasına çevrilir; yeni adım emrin en büyüğü + 10, öncül de çevrilir', () => {
    const emir = [{ opNo: 10, operasyonId: 1 }, { opNo: 20, operasyonId: 2 }, { opNo: 30, operasyonId: null }];
    const rota = [
      { opNo: 10, operasyonId: 2, onculler: null }, { opNo: 20, operasyonId: 3, onculler: [{ opNo: 10 }] },
      { opNo: 30, operasyonId: 1, onculler: [{ opNo: 20 }] }, { opNo: 40, operasyonId: 4, onculler: null },
    ];
    assert.deepEqual(rotayiEmreCevir(emir, rota).map((r) => [r.operasyonId, r.opNo, r.onculler?.map((o) => o.opNo) ?? null]), [
      [2, 20, null], [3, 40, [20]], [1, 10, [40]], [4, 50, null],
    ]);
    // Kimliksiz eski iş emri aynı numaralı adımla eşlenir; rotada kimlik yoksa rota olduğu gibi döner.
    assert.deepEqual(rotayiEmreCevir(emir, [{ opNo: 30, operasyonId: 9 }]).map((r) => r.opNo), [30]);
    assert.deepEqual(rotayiEmreCevir(emir, [{ opNo: 70 }]).map((r) => r.opNo), [70]);
  });

  test('ROT-2 iş emri farkı: değişmeyen alan yazılmaz, ondalık yazımı fark sayılmaz; süreler eski ve yeni değeriyle gelir', () => {
    const eski = {
      opNo: 20, operasyonTipiId: 1, ad: 'Frezeleme', makineId: 3, kisiId: null, fasonFirmaId: null, istasyonId: 2, ayarSuresiDk: '30.00',
      birimSureDk: '4.50', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: '0.00', makineKullanimi: 'tek',
      enKucukParca: null, yenidenAyar: true, talimatSurumu: 2,
    };
    assert.equal(isEmriFarki(eski, { ...eski, ayarSuresiDk: '30', birimSureDk: '4.5', firePayiYuzde: '0' }), null);
    assert.equal(isEmriFarki(eski, { ...eski, birimSureDk: '5', makineId: 4 }), 'OP 20 güncellendi (kaynak; birim süre 4,5 dk → 5 dk)');
    assert.equal(isEmriFarki(eski, { ...eski, ayarSuresiDk: null, talimatSurumu: 3, bagimlilik: 'akisli', devirAdedi: 5 }),
      'OP 20 güncellendi (hazırlık 30 dk → boş; bağımlılık; talimat)');
    // 3814 a: çevrimde parça eski ve yeni değeriyle; alanı taşımayan eski kayıt 1 sayılır.
    assert.equal(isEmriFarki(eski, { ...eski, cevrimdeParca: 4 }), 'OP 20 güncellendi (çevrimde parça 1 → 4)');
    assert.equal(isEmriFarki({ ...eski, cevrimdeParca: 1 }, eski), null);
    assert.equal(isEmriFarki(eski, { ...eski, kontrolDisi: true }), 'OP 20 güncellendi (dış kontrol)');
    assert.equal(isEmriFarki({ ...eski, kontrolDisi: false }, eski), null);
    // 4366: bekleme metin (sütun) ya da sayı (rota) gelir; "360.0000" ile 360 aynıdır.
    assert.equal(isEmriFarki({ ...eski, beklemeDk: '360.0000' }, { ...eski, beklemeDk: 360 }), null);
    assert.equal(isEmriFarki({ ...eski, beklemeDk: null }, { ...eski, beklemeDk: 1.5 }), 'OP 20 güncellendi (bekleme boş → 1,5 dk)');
  });

  test('malzeme ihtiyacı: adım miktarı sonraki fire paylarıyla büyür, bileşen firesi eklenir; iş emri olmayan bileşen sayılmaz', () => {
    const ie = [{ id: 7, sira: 2, opNo: 20, firePayiYuzde: 20 }, { id: 5, sira: 1, opNo: 10, firePayiYuzde: 0 }];
    const b = [
      { isEmriId: 5, malzemeNo: 300, miktar: 2, fireYuzde: 10 },
      { isEmriId: 7, malzemeNo: 100, miktar: 0.5, fireYuzde: 0 },
      { isEmriId: 99, malzemeNo: 1, miktar: 1, fireYuzde: 0 },
    ];
    const m = malzemeIhtiyaci(8, ie, b);
    assert.deepEqual(m.map((x) => [x.opNo, x.malzemeNo]), [[10, 300], [20, 100]]);
    assert.ok(Math.abs((m[0]?.brut ?? 0) - 22) < 1e-9, 'op 10: 8 / 0.8 = 10 adım; 10 x 2 x 1.1 = 22');
    assert.ok(Math.abs((m[1]?.brut ?? 0) - 5) < 1e-9, 'op 20: 8 / 0.8 = 10 adım; 10 x 0.5 = 5');
    assert.deepEqual(malzemeIhtiyaci(5, [], b), []);
  });

  test('malzeme ihtiyacı: alt partinin adedi bölündüğü sıradan önceki adımlara eklenir; bölmeden önce ve sonra toplam aynıdır', () => {
    const ie = [{ id: 1, sira: 1, opNo: 10, firePayiYuzde: 0 }, { id: 2, sira: 2, opNo: 20, firePayiYuzde: 0 }];
    const b = [{ isEmriId: 1, malzemeNo: 100, miktar: 2, fireYuzde: 0 }, { isEmriId: 2, malzemeNo: 200, miktar: 1, fireYuzde: 0 }];
    const once = malzemeIhtiyaci(10, ie, b);
    // 4 adet sıra 2'den bölündü: üst 6 adet, op 10'u 10 adet için yapmıştır; alt parti yalnız op 20'yi taşır.
    const ust = malzemeIhtiyaci(6, ie, b, [{ bolunmeSira: 2, adet: 4 }]);
    const alt = malzemeIhtiyaci(4, [ie[1]!], b);
    assert.deepEqual(ust.map((x) => [x.opNo, x.brut]), [[10, 20], [20, 6]]);
    assert.deepEqual(alt.map((x) => [x.opNo, x.brut]), [[20, 4]]);
    const toplam = (l: { brut: number }[]) => l.reduce((t, x) => t + x.brut, 0);
    assert.equal(toplam(ust) + toplam(alt), toplam(once));
    assert.deepEqual(malzemeIhtiyaci(6, ie, b, [{ bolunmeSira: 1, adet: 4 }]).map((x) => x.brut), [12, 6], 'ilk adımdan bölünen üstte sayılmaz');
  });

  test('UE-PB9 malzeme: planlı birleşmeli kol birleşme adımını taşımaz, üst o adımı kol için de yapar; toplam değişmez', () => {
    const ie = [1, 2, 3].map((n) => ({ id: n, sira: n, opNo: n * 10, firePayiYuzde: 0 }));
    const b = ie.map((i) => ({ isEmriId: i.id, malzemeNo: 100 + i.id, miktar: 1, fireYuzde: 0 }));
    const toplam = (l: { brut: number }[]) => l.reduce((t, x) => t + x.brut, 0);
    // 10 adet, 4'ü sıra 2'den bölündü ve sıra 3'te (op 30) birleşecek: kol yalnız op 20'yi taşır.
    const ust = malzemeIhtiyaci(6, ie, b, [{ bolunmeSira: 2, adet: 4, birlesmeSira: 3 }]);
    const kol = malzemeIhtiyaci(4, [ie[1]!], b);
    assert.deepEqual(ust.map((x) => [x.opNo, x.brut]), [[10, 10], [20, 6], [30, 10]]);
    assert.equal(toplam(ust) + toplam(kol), toplam(malzemeIhtiyaci(10, ie, b)));
    // Ret ayağı: birleşme sırası yok sayılsaydı op 30 yalnız 6 adet sayardı.
    assert.notDeepEqual(malzemeIhtiyaci(6, ie, b, [{ bolunmeSira: 2, adet: 4 }]).map((x) => x.brut), ust.map((x) => x.brut));
  });

  test('4282 partilere dağıtım: bütün üretilmemiş adet 2-20 partiye dağılır; toplam tutmazsa dağıtılmayan ya da fazla adet söylenir', () => {
    const d = (ek: Partial<BolmeDurumu> = {}): BolmeDurumu => ({
      durum: 'planli', arsiv: false, adet: 100, ayniSiradanBolunen: 0,
      isEmirleri: [{ sira: 1, opNo: 10, durum: 'bekliyor', saglamAdet: null }, { sira: 2, opNo: 20, durum: 'bekliyor', saglamAdet: null }],
      ...ek,
    });
    assert.equal(dagitimIhlali(d(), 1, [50, 50]), null);
    assert.equal(dagitimIhlali(d(), 1, [100, 100, 50].map((x) => x * 0.4)), null, '40+40+20');
    assert.equal(dagitimIhlali(d(), 1, [50, 49]), 'Partilerin toplamı 100 olmalı; dağıtılmayan 1 adet.');
    assert.equal(dagitimIhlali(d(), 1, [50, 51]), 'Partilerin toplamı 100 olmalı; partiler 1 adet fazla.');
    assert.equal(dagitimIhlali(d(), 1, [100]), DAGITIM_EN_AZ);
    assert.equal(dagitimIhlali(d(), 1, Array.from({ length: 20 }, () => 5)), null, '20 parti sınırda');
    assert.equal(dagitimIhlali(d(), 1, Array.from({ length: 21 }, () => 5)), DAGITIM_EN_COK);
    assert.equal(dagitimIhlali(d(), 1, [100, 0]), DAGITIM_ADET);
    assert.equal(dagitimIhlali(d(), 1, [50.5, 49.5]), DAGITIM_ADET);
    assert.equal(dagitimIhlali(d(), 3, [50, 50]), BOLME_ADIM_YOK);
    assert.equal(dagitimIhlali(d({ durum: 'bitti' }), 1, [50, 50]) !== null, true, 'kapalı emir dağıtılmaz');
    const bitmis = d({ isEmirleri: [{ sira: 1, opNo: 10, durum: 'tamam', saglamAdet: 96 }, { sira: 2, opNo: 20, durum: 'bekliyor', saglamAdet: null }] });
    assert.equal(dagitimIhlali(bitmis, 1, [50, 50]), BOLME_BASLAMIS, 'bitmiş adımdan dağıtılmaz');
    assert.equal(dagitilacakAdet(bitmis, 2), 96, 'önceki adımın sağlamı dağıtılır');
    assert.deepEqual(dagitimSonrasiAna(bitmis, 2, 96), { adet: 4, ustKayit: true });
    // 5701: fasona gitmiş adet ana emirde kalır; dönen (sayılan) gidenin içindedir, toplanmaz.
    const fasonda = (giden: number, donen = 0, carpan = 1) => d({
      adet: 9, firmayaGiden: giden, bolunenIslenen: donen,
      isEmirleri: [{ sira: 1, opNo: 10, durum: 'tamam', saglamAdet: 9 * carpan, adetCarpani: carpan }, { sira: 2, opNo: 20, durum: 'calisiyor', saglamAdet: null, adetCarpani: carpan }],
    });
    for (const donen of [0, 2, 4]) assert.equal(dagitilacakAdet(fasonda(4, donen), 2), 5);
    assert.equal(dagitimIhlali(fasonda(4), 2, [5, 4]), '4 adet fasona gönderildi, ana işte kalır; partilerin toplamı 5 olmalı.');
    assert.equal(dagitimIhlali(fasonda(8), 2, [1, 1]), '8 adet fasona gönderildi, ana işte kalır; kalan 1 adet iki partiye dağıtılamaz.');
    assert.equal(dagitimIhlali(fasonda(13), 2, [1, 1]), '13 adet fasona gönderildi, ana işte kalır; dağıtılacak adet kalmadı.');
    assert.deepEqual(dagitimSonrasiAna(fasonda(4), 2, 5), { adet: 4, ustKayit: false });
    assert.equal(bolmeIhlali(fasonda(7), 2, 2, null), null);
    assert.equal(bolmeIhlali(fasonda(7), 2, 4, null), '7 adet fasona gönderildi, ana işte kalır; en çok 2 adet bölünebilir.');
    assert.equal(dagitilacakAdet(fasonda(4, 0, 3), 2), 7, '4 parça iki ürünündür');
    // Çalışan adımda sayılmış 30 ana emirde kalır; ana emir üretmeye devam eder.
    const calisan = d({ bolunenIslenen: 30, isEmirleri: [{ sira: 1, opNo: 10, durum: 'calisiyor', saglamAdet: null }, { sira: 2, opNo: 20, durum: 'bekliyor', saglamAdet: null }] });
    assert.equal(dagitilacakAdet(calisan, 1), 70);
    assert.equal(dagitimIhlali(calisan, 1, [35, 35]), null);
    assert.equal(dagitimIhlali(calisan, 1, [50, 50]), 'Partilerin toplamı 70 olmalı; partiler 30 adet fazla.');
    assert.deepEqual(dagitimSonrasiAna(calisan, 1, 70), { adet: 30, ustKayit: false });
    assert.deepEqual(dagitimSonrasiAna(d(), 1, 100), { adet: 0, ustKayit: true });
    // 5192: katılmış kolun parçası partilere girmez, ana emirde sürer; sağlam getirmeyen kol ana emri açık tutmaz.
    assert.deepEqual(dagitimSonrasiAna(d({ katilanYapti: 4, katilanGetirdi: 4 }), 1, 96), { adet: 4, ustKayit: false });
    assert.deepEqual(dagitimSonrasiAna(d({ katilanYapti: 4, katilanGetirdi: 0 }), 1, 96), { adet: 4, ustKayit: true });
    assert.equal(dagitimIhlali({ ...calisan, bolunenIslenen: 100 }, 1, [1, 1]), 'Partilerin toplamı 0 olmalı; partiler 2 adet fazla.', 'hepsi sayıldıysa dağıtılacak yok');
    assert.match(UST_KAYIT_ISLEM, /partilerden birinde/);
  });

  // 4282 D6: bu kural yalnız kol ayırmada ve hatalı parça ayırmada (kilitliEmriBol) geçer; partiye bölme dağıtımladır (dagitimIhlali).
  test('kol ve hatalı parça bölmesi (Soru 121 a): bölünen bitmemiş, sonrakiler başlamamış; önceki adımın bitmesi gerekmez; adet elde kalandan az, üretilen bölünmez', () => {
    const d = (ek: Partial<BolmeDurumu> = {}): BolmeDurumu => ({
      durum: 'planli', arsiv: false, adet: 10, ayniSiradanBolunen: 0,
      isEmirleri: [{ sira: 1, opNo: 10, durum: 'tamam', saglamAdet: 9 }, { sira: 2, opNo: 20, durum: 'bekliyor', saglamAdet: null }, { sira: 3, opNo: 30, durum: 'bekliyor', saglamAdet: null }],
      ...ek,
    });
    assert.equal(bolmeIhlali(d(), 2, 4), null);
    assert.equal(eldekiAdet(d(), 2), 9, 'fireyle önceki adımın sağlamı');
    assert.equal(eldekiAdet(d({ ayniSiradanBolunen: 3 }), 2), 6, 'aynı sıradan bölünmüş olan düşülür');
    assert.equal(eldekiAdet(d(), 1), 10, 'ilk adımda emir adedi');
    assert.equal(bolmeIhlali(d(), 2, 9), BOLME_ADET, 'üstte en az bir adet kalır');
    assert.equal(bolmeIhlali(d(), 2, 8), null);
    assert.equal(bolmeIhlali(d(), 2, 0), BOLME_ADET);
    assert.equal(bolmeIhlali(d(), 2, 1.5), BOLME_ADET);
    assert.equal(bolmeIhlali(d({ ayniSiradanBolunen: 5 }), 2, 4), BOLME_ADET);
    assert.equal(bolmeIhlali(d(), 4, 1), BOLME_ADIM_YOK);
    assert.equal(bolmeIhlali(d(), 3, 1), null, 'ileri adımdan bölme: önceki adım bitmemiş olabilir (PB-K2)');
    assert.equal(eldekiAdet(d(), 3), 10, 'önceki adım bitmemişse elde kalan emir adedidir');
    assert.equal(bolmeIhlali(d(), 3, 9), null);
    assert.equal(bolmeIhlali(d(), 3, 10), BOLME_ADET);
    const calisan = d({ isEmirleri: [{ sira: 1, opNo: 10, durum: 'calisiyor', saglamAdet: null }, { sira: 2, opNo: 20, durum: 'bekliyor', saglamAdet: null }] });
    assert.equal(bolmeIhlali(calisan, 2, 2), null, 'çalışan adımın arkasındaki adımdan bölünür');
    // Soru 121 a: çalışan adımda yalnız üretilmemiş adet bölünür; bitmiş adımdan ve arkası başlamış adımdan bölünmez.
    const sayilan = (n: number) => ({ ...calisan, bolunenIslenen: n });
    assert.equal(bolmeIhlali(sayilan(4), 1, 6), null, '10 adetin 4ü sayıldı: 6 bölünür');
    assert.equal(bolmeIhlali(sayilan(4), 1, 7), BOLME_URETILMIS, 'üretilen bölünemez');
    assert.equal(bolmeIhlali(sayilan(0), 1, 9), null, 'henüz sayım yoksa üstte en az bir kalır');
    assert.equal(bolmeIhlali(sayilan(0), 1, 10), BOLME_ADET);
    assert.equal(bolmeIhlali(sayilan(10), 1, 1), BOLME_URETILMIS, 'hepsi işlendiyse bölünecek adet yok');
    assert.equal(bolmeIhlali({ ...sayilan(4), isEmirleri: [{ sira: 1, opNo: 10, durum: 'calisiyor', saglamAdet: null }] }, 1, 6), null, 'tek adımlı emir');
    assert.equal(bolmeIhlali(d({ bolunenIslenen: 8 }), 2, 8), null, 'bekleyen adımda sayım yoktur; işlenen yok sayılır');
    assert.equal(bolmeIhlali(d(), 1, 1), BOLME_BASLAMIS, 'bitmiş adımdan bölünmez');
    const arkasiBaslamis = d({ isEmirleri: [{ sira: 1, opNo: 10, durum: 'calisiyor', saglamAdet: null }, { sira: 2, opNo: 20, durum: 'calisiyor', saglamAdet: null }] });
    assert.equal(bolmeIhlali(arkasiBaslamis, 1, 1), BOLME_BASLAMIS, 'sonraki adım başlamışsa bölünmez');
    assert.equal(bolmeIhlali(d(), 2, 2, 30), null, 'planlı birleşme adımı bölünen adımdan sonra');
    assert.equal(bolmeIhlali(d(), 2, 2, 20), BOLME_BIRLESME_ADIMI, 'bölünen adımın kendisi birleşme adımı olamaz');
    assert.equal(bolmeIhlali(d(), 2, 2, 10), BOLME_BIRLESME_ADIMI);
    assert.equal(bolmeIhlali(d(), 2, 2, 99), BOLME_BIRLESME_ADIMI);
    // UE-PB7: bu adımda katılmış kolun sağlamı elde kalana girer.
    assert.equal(eldekiAdet(d({ adet: 14, birlesenGelen: 3 }), 2), 12);
    assert.equal(bolmeIhlali(d({ durum: 'bitti' }), 2, 2), ACIK_DEGIL);
    assert.equal(bolmeIhlali(d({ durum: 'taslak' }), 2, 2), null, 'taslak emir de bölünür');
  });

  test('parti birleştirme: alt parti üst emrine ya da aynı adımdan bölünmüş kardeşine, ikisi aynı adımda beklerken', () => {
    const adimlar = [{ sira: 2, opNo: 20, durum: 'bekliyor' as const }, { sira: 3, opNo: 30, durum: 'bekliyor' as const }];
    const ust: BirlestirmeTarafi = {
      id: 1, durum: 'planli', arsiv: false, ustEmirId: null, bolunmeSira: null, birlesmeOpNo: null, acikAltPartiVar: true,
      isEmirleri: [{ sira: 1, opNo: 10, durum: 'tamam' }, ...adimlar],
    };
    const alt: BirlestirmeTarafi = { id: 2, durum: 'planli', arsiv: false, ustEmirId: 1, bolunmeSira: 2, birlesmeOpNo: null, acikAltPartiVar: false, isEmirleri: adimlar };
    const kardes: BirlestirmeTarafi = { ...alt, id: 3 };
    assert.equal(birlestirmeIhlali(alt, ust), null);
    assert.equal(birlestirmeIhlali(alt, kardes), null);
    assert.equal(birlestirmeIhlali(alt, alt), BIRLESTIRME_KENDISI);
    assert.equal(birlestirmeIhlali(ust, alt), BIRLESTIRME_KOK);
    assert.equal(birlestirmeIhlali({ ...alt, acikAltPartiVar: true }, ust), BIRLESTIRME_ALT_PARTILI);
    assert.equal(birlestirmeIhlali(alt, { ...kardes, bolunmeSira: 3 }), BIRLESTIRME_AKRABA_DEGIL, 'başka adımdan bölünmüş kardeş');
    assert.equal(birlestirmeIhlali(alt, { ...kardes, ustEmirId: 9 }), BIRLESTIRME_AKRABA_DEGIL);
    assert.equal(birlestirmeIhlali(alt, { ...kardes, durum: 'taslak' }), BIRLESTIRME_TASLAK);
    const ilerlemis = { ...kardes, isEmirleri: [{ sira: 2, opNo: 20, durum: 'tamam' as const }, { sira: 3, opNo: 30, durum: 'bekliyor' as const }] };
    assert.equal(birlestirmeIhlali(alt, ilerlemis), BIRLESTIRME_ADIM, 'farklı adımda');
    const calisan = { ...kardes, isEmirleri: [{ sira: 2, opNo: 20, durum: 'calisiyor' as const }, { sira: 3, opNo: 30, durum: 'bekliyor' as const }] };
    assert.equal(birlestirmeIhlali(alt, calisan), BIRLESTIRME_ADIM, 'adım başlamış');
    assert.equal(birlestirmeIhlali(alt, { ...kardes, isEmirleri: [adimlar[0]!, { sira: 3, opNo: 40, durum: 'bekliyor' }] }), BIRLESTIRME_ADIMLAR_FARKLI);
    assert.equal(birlestirmeIhlali(alt, { ...ust, durum: 'bitti' }), ACIK_DEGIL);
    // UE-PB5: kolda bitmiş rework sıraları kaydırır, op aynı adımı gösterir; bitmemiş ek adım birleşmeyi tutar.
    const reworklu: BirlestirmeTarafi = {
      ...alt, isEmirleri: [{ sira: 1, opNo: 15, durum: 'tamam', tur: 'rework' }, { sira: 2, opNo: 20, durum: 'bekliyor' }, { sira: 3, opNo: 30, durum: 'bekliyor' }],
    };
    assert.equal(birlestirmeIhlali(reworklu, ust), null);
    const bekleyenRework: BirlestirmeTarafi = {
      ...alt, isEmirleri: [{ sira: 1, opNo: 20, durum: 'bekliyor' }, { sira: 2, opNo: 25, durum: 'bekliyor', tur: 'tamir' }, { sira: 3, opNo: 30, durum: 'bekliyor' }],
    };
    assert.equal(birlestirmeIhlali(bekleyenRework, ust), BIRLESTIRME_EK_ADIM);
  });

  test('4673 kolu geri alma: başlamamış kol, bölmenin yapılabildiği her durumda üste döner; kol birleşme adımını taşımaz', () => {
    type Adim = BirlestirmeTarafi['isEmirleri'][number];
    const a = (sira: number, durum: Adim['durum'], ek: Partial<Adim> = {}): Adim => ({ sira, opNo: sira * 10, durum, ...ek });
    const ust = (...durumlar: Adim['durum'][]): BirlestirmeTarafi => ({
      id: 1, durum: 'planli', arsiv: false, ustEmirId: null, bolunmeSira: null, birlesmeOpNo: null, acikAltPartiVar: true, isEmirleri: durumlar.map((d, i) => a(i + 1, d)),
    });
    const kol = (isEmirleri: Adim[], ek: Partial<BirlestirmeTarafi> = {}): BirlestirmeTarafi => ({
      id: 2, durum: 'planli', arsiv: false, ustEmirId: 1, bolunmeSira: 2, birlesmeOpNo: 40, acikAltPartiVar: false, isEmirleri, ...ek,
    });
    const yeni = kol([a(2, 'bekliyor'), a(3, 'bekliyor')]);
    assert.equal(birlestirmeIhlali(yeni, ust('tamam', 'bekliyor', 'bekliyor', 'bekliyor')), null, 'iki taraf OP20 bekler; üstün OP40ı farktan sayılmaz');
    assert.equal(birlestirmeIhlali(yeni, ust('bekliyor', 'bekliyor', 'bekliyor', 'bekliyor')), null, 'üst OP10a başlamadan');
    assert.equal(birlestirmeIhlali(yeni, ust('calisiyor', 'bekliyor', 'bekliyor', 'bekliyor')), null, 'üst OP10da');
    assert.equal(birlestirmeIhlali(yeni, ust('tamam', 'calisiyor', 'bekliyor', 'bekliyor')), null, 'çalışan adımdan bölünen kol çalışan adıma döner');
    assert.equal(birlestirmeIhlali(yeni, ust('tamam', 'tamam', 'bekliyor', 'bekliyor')), BIRLESTIRME_ADIM, 'üst bölünme adımını bitirdi');
    assert.equal(birlestirmeIhlali(yeni, ust('tamam', 'calisiyor', 'calisiyor', 'bekliyor')), BIRLESTIRME_ADIM, 'üstte sonraki adım başladı');
    assert.equal(birlestirmeIhlali(yeni, ust('tamam', 'calisiyor', 'bekliyor', 'calisiyor')), BIRLESTIRME_ADIM, 'üstte birleşme adımı başladı');
    assert.equal(birlestirmeIhlali(kol([a(2, 'calisiyor'), a(3, 'bekliyor')]), ust('tamam', 'bekliyor', 'bekliyor', 'bekliyor')), BIRLESTIRME_ADIM, 'kolda iş başladı');
    // OP20'yi bitirmiş kolun parçası üstün OP20'sine dönemez; iki taraf OP30'da beklerken birleşir.
    const ilerlemis = kol([a(2, 'tamam'), a(3, 'bekliyor')]);
    assert.equal(birlestirmeIhlali(ilerlemis, ust('tamam', 'bekliyor', 'bekliyor', 'bekliyor')), BIRLESTIRME_ADIM);
    assert.equal(birlestirmeIhlali(ilerlemis, ust('tamam', 'calisiyor', 'bekliyor', 'bekliyor')), BIRLESTIRME_ADIM);
    assert.equal(birlestirmeIhlali(ilerlemis, ust('tamam', 'tamam', 'bekliyor', 'bekliyor')), null);
    // Hatalı parça kolu: kalite kararı bekleyen (ek) ya da rework adımı olan kol geri alınmaz (yolu Hatalı −1 ve kalite kararıdır).
    const hatali = kol([a(1, 'bekliyor', { opNo: 13, tur: 'ek' }), a(2, 'bekliyor', { opNo: 16, tur: 'rework' }), a(3, 'bekliyor', { opNo: 20 }), a(4, 'bekliyor', { opNo: 30 })]);
    assert.equal(birlestirmeIhlali(hatali, ust('tamam', 'calisiyor', 'bekliyor', 'bekliyor')), BIRLESTIRME_EK_ADIM);
    // Kardeş partiyle birleşmede kural değişmez: çalışan kardeşe katılmaz, birleşme adımı farklı kardeşin kalan adımları farklıdır.
    assert.equal(birlestirmeIhlali(yeni, kol([a(2, 'calisiyor'), a(3, 'bekliyor')], { id: 3 })), BIRLESTIRME_ADIM);
    assert.equal(birlestirmeIhlali(yeni, kol([a(2, 'bekliyor')], { id: 3, birlesmeOpNo: 30 })), BIRLESTIRME_ADIMLAR_FARKLI);
    assert.equal(birlestirmeIhlali(yeni, kol([a(2, 'bekliyor'), a(3, 'bekliyor')], { id: 3 })), null);
    // Dallı rota: OP30 başka dalın adımıdır, bölme onu kola vermez; geri alma da aramaz.
    const o = (...idler: number[]) => idler.map((id) => ({ id }));
    const dalli: BirlestirmeTarafi = {
      ...ust(), isEmirleri: [a(1, 'tamam', { id: 1, onculler: [] }), a(2, 'bekliyor', { id: 2, onculler: o(1) }), a(3, 'bekliyor', { id: 3, onculler: [] }), a(4, 'bekliyor', { id: 4, onculler: o(2, 3) })],
    };
    assert.equal(birlestirmeIhlali(kol([a(2, 'bekliyor')]), dalli), null);
  });

  test('4673 üst emre dönüş: partiye bağlı sipariş, talep, gidiş kalemi ve üretim lotu dönüşü durdurur; ileti belgeyi adıyla söyler', () => {
    const bos: UstDonusBaglari = { tedarikler: [], acikGidisVar: false, uretimLotuVar: false };
    const talep = { asama: 'talep' as const, talepNo: 'ORN-T1', siparisNo: null };
    assert.equal(ustDonusIhlali(bos), null);
    assert.match(ustDonusIhlali({ ...bos, tedarikler: [talep] })!, /ORN-T1 satın alma talebine/);
    assert.match(ustDonusIhlali({ ...bos, tedarikler: [talep, { asama: 'siparis', talepNo: 'ORN-T2', siparisNo: 'ORN-S2' }] })!, /ORN-S2 siparişine/, 'sipariş talepten önce söylenir');
    assert.match(ustDonusIhlali({ ...bos, tedarikler: [{ asama: 'siparis', talepNo: 'ORN-T3', siparisNo: null }] })!, /ORN-T3 satın alma talebine/, 'numarasız sipariş talebiyle söylenir');
    assert.equal(ustDonusIhlali({ ...bos, acikGidisVar: true }), UST_DONUS_GIDISLI);
    assert.equal(ustDonusIhlali({ ...bos, uretimLotuVar: true }), UST_DONUS_LOTLU);
  });

  const kol = (ek: Partial<KolDurumu> = {}): KolDurumu => ({
    ustEmirId: 1, birlesmeOpNo: null, durum: 'planli', arsiv: false, acikAltPartiVar: false,
    isEmirleri: [{ sira: 1, opNo: 20, durum: 'tamam' }, { sira: 2, opNo: 30, durum: 'bekliyor' }, { sira: 3, opNo: 40, durum: 'bekliyor' }],
    ...ek,
  });

  test('UE-PB4 ek adım: bölünmemiş emre ya da kola (2530 a), başlamamış bölgeye, komşu op numaraları arasına; ek adım çıkarılır, rota adımı çıkmaz', () => {
    assert.equal(ekAdimIhlali(kol(), { oncekiOpNo: 20, opNo: 25 }), null, 'bitmiş adımla bekleyen adımın arasına');
    assert.equal(ekAdimIhlali(kol(), { oncekiOpNo: 40, opNo: 45 }), null, 'kolun sonuna');
    assert.equal(ekAdimIhlali(kol({ ustEmirId: null }), { oncekiOpNo: 20, opNo: 25 }), null, 'bölünmemiş kök emre de girer (2530 a)');
    assert.equal(ekAdimIhlali(kol({ ustEmirId: null, acikAltPartiVar: true }), { oncekiOpNo: 20, opNo: 25 }), KOL_ALT_PARTILI, 'açık alt partisi olan köke girmez');
    assert.equal(ekAdimIhlali(kol({ acikAltPartiVar: true }), { oncekiOpNo: 20, opNo: 25 }), KOL_ALT_PARTILI);
    assert.equal(ekAdimIhlali(kol({ durum: 'bitti' }), { oncekiOpNo: 20, opNo: 25 }), ACIK_DEGIL);
    assert.equal(ekAdimIhlali(kol(), { oncekiOpNo: 99, opNo: 25 }), EK_ADIM_YERI_YOK);
    assert.equal(ekAdimIhlali(kol(), { oncekiOpNo: null, opNo: 15 }), EK_ADIM_BASLAMIS, 'bitmiş adımın önüne girmez');
    assert.equal(ekAdimIhlali(kol(), { oncekiOpNo: 20, opNo: 30 }), EK_ADIM_OP, 'op tekil');
    assert.equal(ekAdimIhlali(kol(), { oncekiOpNo: 20, opNo: 35 }), EK_ADIM_OP, 'sonraki adımın op numarasından küçük');
    assert.equal(ekAdimIhlali(kol(), { oncekiOpNo: 30, opNo: 25 }), EK_ADIM_OP, 'önceki adımın op numarasından büyük');
    assert.equal(ekAdimIhlali(kol({ birlesmeOpNo: 50 }), { oncekiOpNo: 40, opNo: 45 }), null);
    assert.equal(ekAdimIhlali(kol({ birlesmeOpNo: 50 }), { oncekiOpNo: 40, opNo: 55 }), EK_ADIM_OP, 'birleşme adımından önce yapılır');
    // 5781: alt parçadan (0.1.1, 0.1) üst parçaya geçerken numara küçülür; sonraki iş orada üst sınır değildir.
    const katmanli = kol({ isEmirleri: [2010, 1010, 1020, 10, 20].map((opNo, i) => ({ sira: i + 1, opNo, durum: 'bekliyor' as const })) });
    for (const [oncekiOpNo, opNo, beklenen] of [[1020, 1030, null], [2010, 2020, null], [1020, 1015, EK_ADIM_OP], [1020, 2010, EK_ADIM_OP], [1010, 1015, null], [1010, 1025, EK_ADIM_OP], [10, 15, null], [10, 25, EK_ADIM_OP], [null, 2005, null], [null, 2015, EK_ADIM_OP]] as const) {
      assert.equal(ekAdimIhlali(katmanli, { oncekiOpNo, opNo }), beklenen, `${String(oncekiOpNo)} arkasına ${String(opNo)}`);
    }
    const altKol = kol({ birlesmeOpNo: 10, isEmirleri: [{ sira: 1, opNo: 1020, durum: 'bekliyor' }] });
    assert.equal(ekAdimIhlali(altKol, { oncekiOpNo: 1020, opNo: 1030 }), null, 'alt parçadan ayrılan parti montajda katılır');
    // Düz emir: "Rotayı güncelle" araya giren adıma en büyük numaranın üstünü verir.
    const guncel = kol({ isEmirleri: [10, 40, 20, 30].map((opNo, i) => ({ sira: i + 1, opNo, durum: 'bekliyor' as const })) });
    for (const [oncekiOpNo, opNo, beklenen] of [[40, 50, null], [40, 35, EK_ADIM_OP], [10, 15, null], [10, 45, EK_ADIM_OP], [20, 25, null], [20, 35, EK_ADIM_OP]] as const) {
      assert.equal(ekAdimIhlali(guncel, { oncekiOpNo, opNo }), beklenen, `güncellenmiş emirde ${String(oncekiOpNo)} arkasına ${String(opNo)}`);
    }
    const montajda = kol({ isEmirleri: [{ sira: 1, opNo: 1020, durum: 'tamam' }, { sira: 2, opNo: 10, durum: 'calisiyor' }] });
    assert.equal(ekAdimIhlali(montajda, { oncekiOpNo: 1020, opNo: 1030 }), EK_ADIM_BASLAMIS, 'montaj başlamışsa alt parçaya iş eklenmez');
    const calisan = kol({ isEmirleri: [{ sira: 1, opNo: 20, durum: 'calisiyor' }, { sira: 2, opNo: 30, durum: 'calisiyor' }] });
    assert.equal(ekAdimIhlali(calisan, { oncekiOpNo: 20, opNo: 25 }), EK_ADIM_BASLAMIS, 'başlamış adımın önüne girmez');

    const ekli = kol({ isEmirleri: [{ sira: 1, opNo: 20, durum: 'tamam' }, { sira: 2, opNo: 25, durum: 'bekliyor', tur: 'rework' }, { sira: 3, opNo: 30, durum: 'bekliyor' }] });
    assert.equal(ekAdimKaldirIhlali(ekli, 25), null);
    assert.equal(ekAdimKaldirIhlali(ekli, 30), EK_ADIM_ROTA);
    assert.equal(ekAdimKaldirIhlali(ekli, 99), 'İş emri bulunamadı.');
    assert.equal(ekAdimKaldirIhlali({ ...ekli, isEmirleri: [{ sira: 1, opNo: 25, durum: 'calisiyor', tur: 'tamir' }] }, 25), EK_ADIM_KALDIR_BASLAMIS);
    assert.equal(ekAdimKaldirIhlali({ ...ekli, isEmirleri: [{ sira: 1, opNo: 25, durum: 'bekliyor', tur: 'ek' }] }, 25), IS_EMIRSIZ, 'kolda en az bir adım kalır');
    assert.equal(ekAdimKaldirIhlali({ ...ekli, ustEmirId: null }, 25), null, 'bölünmemiş kök emirden de çıkar (2530 a)');
    assert.equal(ekAdimKaldirIhlali({ ...ekli, ustEmirId: null, acikAltPartiVar: true }, 25), KOL_ALT_PARTILI);
  });

  test('UE-PB8 birleşme planı: kolda, üstte bölünme adımından sonra gelen başlamamış adıma; kolun önünde bitmemiş adım kalır', () => {
    const ust = { durum: 'planli' as const, arsiv: false, ustKayit: false, isEmirleri: [1, 2, 3, 4].map((n) => ({ sira: n, opNo: n * 10, durum: n === 1 ? 'tamam' as const : 'bekliyor' as const })) };
    const k = { ...kol({ isEmirleri: [{ sira: 2, opNo: 20, durum: 'bekliyor' }, { sira: 3, opNo: 30, durum: 'bekliyor' }, { sira: 4, opNo: 40, durum: 'bekliyor' }] }), bolunmeSira: 2 };
    assert.equal(birlesmePlaniIhlali(k, ust, 40), null);
    assert.equal(birlesmePlaniIhlali(k, ust, 30), null);
    assert.equal(birlesmePlaniIhlali({ ...k, ustEmirId: null }, ust, 40), BIRLESME_PLANI_KOLDA);
    assert.equal(birlesmePlaniIhlali(k, { ...ust, ustKayit: true }, 40), BIRLESME_UST_KAYIT, 'dağıtılmış ana emir üretmez');
    assert.equal(birlesmePlaniIhlali({ ...k, birlesmeOpNo: 40 }, ust, 30), BIRLESME_PLANI_VAR);
    assert.equal(birlesmePlaniIhlali(k, ust, 20), BIRLESME_ADIMI_YOK, 'bölünme adımının kendisi');
    assert.equal(birlesmePlaniIhlali(k, ust, 99), BIRLESME_ADIMI_YOK);
    const ustBaslamis = { ...ust, isEmirleri: ust.isEmirleri.map((i) => (i.opNo === 40 ? { ...i, durum: 'calisiyor' as const } : i)) };
    assert.equal(birlesmePlaniIhlali(k, ustBaslamis, 40), BIRLESME_ADIMI_BASLAMIS);
    const ilerlemis = { ...k, isEmirleri: [{ sira: 2, opNo: 20, durum: 'tamam' as const }, { sira: 3, opNo: 30, durum: 'tamam' as const }, { sira: 4, opNo: 40, durum: 'bekliyor' as const }] };
    assert.equal(birlesmePlaniIhlali(ilerlemis, ust, 40), BIRLESME_KOL_ILERLEDI, 'önünde bitmemiş adım kalmadı');
    const birlesmeyeGelmis = { ...k, isEmirleri: [{ sira: 2, opNo: 20, durum: 'tamam' as const }, { sira: 3, opNo: 30, durum: 'calisiyor' as const }] };
    assert.equal(birlesmePlaniIhlali(birlesmeyeGelmis, ust, 30), BIRLESME_KOL_ILERLEDI, 'kol o adımı başlatmış');
    assert.equal(birlesmePlaniKaldirIhlali({ ...k, birlesmeOpNo: 40 }, true), null);
    assert.equal(birlesmePlaniKaldirIhlali({ ...k, birlesmeOpNo: 40 }, false), birlesmeAdimiUstteYok(40), 'kopyalanacak adım yoksa kol o işi görmeden biterdi');
    assert.equal(birlesmePlaniKaldirIhlali(k, false), BIRLESME_PLANI_YOK);
    assert.equal(birlesmePlaniKaldirIhlali({ ...k, birlesmeOpNo: 40, acikAltPartiVar: true }, true), KOL_ALT_PARTILI);
  });

  test('UE-PB6, 6a, UE-PB2: birleşme adımı kol gelmeden bitmez, bekleyende başlamaz, akışlıda başlar; kol üstün önceki adımını bekler', () => {
    const bekleyen = { opNo: 40, bagimlilik: 'bekleyen' as const };
    const akisli = { opNo: 40, bagimlilik: 'akisli' as const };
    assert.equal(birlesmeBeklemeIhlali(bekleyen, [40], 'baslat'), BIRLESME_BEKLENIYOR);
    assert.equal(birlesmeBeklemeIhlali(akisli, [40], 'baslat'), null, 'akışlı adım gelen adet kadar başlar (PB-K3)');
    assert.equal(birlesmeBeklemeIhlali(akisli, [40], 'bitir'), BIRLESME_GELMEDI);
    assert.equal(birlesmeBeklemeIhlali(bekleyen, [], 'baslat'), null, 'kol katıldıktan sonra');
    assert.equal(birlesmeBeklemeIhlali(bekleyen, [30], 'bitir'), null, 'başka adıma katılacak kol bu adımı tutmaz');
    const ustAdimlari = [{ sira: 1, opNo: 10, durum: 'calisiyor' as const }, { sira: 2, opNo: 20, durum: 'bekliyor' as const }];
    assert.equal(kolBaslamaIhlali(2, ustAdimlari), KOL_ONCEKI_BITMEDI);
    assert.equal(kolBaslamaIhlali(2, [{ ...ustAdimlari[0]!, durum: 'tamam' }, ustAdimlari[1]!]), null);
    assert.equal(kolBaslamaIhlali(1, ustAdimlari), null, 'ilk adımdan bölünen kol beklemez');
    assert.equal(kolBaslamaIhlali(null, ustAdimlari), null, 'kol değil');
  });

  test('5164 dallı rotada kol yalnız bölündüğü adımın öncüllerini bekler', () => {
    const adim = (id: number, sira: number, onculler: number[], durum: 'tamam' | 'bekliyor' = 'bekliyor') => ({ id, sira, opNo: sira * 10, durum, onculler: onculler.map((o) => ({ id: o })) });
    const ust = (a: 'tamam' | 'bekliyor', b: 'tamam' | 'bekliyor') => [adim(1, 1, [], a), adim(2, 2, [], b), adim(3, 3, [2]), adim(4, 4, [1, 3])];
    assert.equal(kolBaslamaIhlali(2, ust('bekliyor', 'bekliyor')), null, 'dal başı öteki dalı beklemez');
    assert.equal(kolBaslamaIhlali(3, ust('tamam', 'bekliyor')), KOL_ONCEKI_BITMEDI, 'aynı daldaki öncül');
    assert.equal(kolBaslamaIhlali(3, ust('bekliyor', 'tamam')), null);
    assert.equal(kolBaslamaIhlali(4, ust('tamam', 'tamam')), KOL_ONCEKI_BITMEDI, 'birleşme adımından bölünen kol iki dalı da bekler');
    // Bölünme sırası kaymış veri: 4 birleşme adımını gösterir, kolun kendi adımı 20'dir.
    assert.equal(kolBaslamaIhlali(4, ust('bekliyor', 'bekliyor'), [{ opNo: 16, sira: 1 }, { opNo: 20, sira: 2 }]), null);
    assert.equal(kolBaslamaIhlali(4, ust('bekliyor', 'bekliyor'), [{ opNo: 30, sira: 1 }]), KOL_ONCEKI_BITMEDI);
  });

  test('5164 bölünme sırası adımıyla gider; adımı silinen kol arkasındaki ilk adıma geçer', () => {
    const once = [{ id: 1, sira: 1 }, { id: 2, sira: 2 }, { id: 3, sira: 3 }];
    assert.deepEqual(bolunmeSiralari(once, new Map([[1, 1], [2, 2], [3, 3], [9, 4]])), []);
    assert.deepEqual(bolunmeSiralari(once, new Map([[1, 1], [9, 2], [2, 3], [3, 4]])), [{ eski: 2, yeni: 3 }, { eski: 3, yeni: 4 }]);
    assert.deepEqual(bolunmeSiralari(once, new Map([[1, 1], [3, 2]])), [{ eski: 3, yeni: 2 }]);
    assert.deepEqual(bolunmeSiralari(once, new Map([[1, 1], [2, 2]])), [], 'arkada adım yok');
    assert.deepEqual(bolunmeSiralari(once, new Map()), [{ eski: 2, yeni: 1 }, { eski: 3, yeni: 1 }], 'sıfır ya da boş olmaz');
  });

  test('4697: yalnız hatalı parçanın kolu ayarla geçilebilir; planlama kolu varken ret kalır; örtülü adımı kol tutmaz', () => {
    const adim = { opNo: 40, bagimlilik: 'bekleyen' as const };
    const kol = (hatali: 'karar' | 'rework' | null, adet = 2, birlesmeOpNo = 40) => ({ birlesmeOpNo, adet, hatali });
    assert.deepEqual(hataliKolBeklemesi(adim, [kol('karar'), kol('rework', 3), kol('karar', 1)]), { ihlal: BIRLESME_BEKLENIYOR, gecilebilir: { karar: 3, rework: 3 } });
    assert.deepEqual(hataliKolBeklemesi(adim, [kol(null)]), { ihlal: BIRLESME_BEKLENIYOR, gecilebilir: null });
    assert.deepEqual(hataliKolBeklemesi(adim, [kol('karar'), kol(null)]), { ihlal: BIRLESME_BEKLENIYOR, gecilebilir: null }, 'biri planlama kolu');
    assert.deepEqual(hataliKolBeklemesi(adim, [kol('karar'), kol(null, 2, 50)]), { ihlal: BIRLESME_BEKLENIYOR, gecilebilir: { karar: 2, rework: 0 } }, 'başka adıma katılan kol sayılmaz');
    assert.equal(hataliKolBeklemesi({ ...adim, bagimlilik: 'akisli' }, [kol('karar'), kol(null)]), null);
    assert.equal(hataliKolBeklemesi(adim, []), null);
    assert.equal(hataliBeklerkenUyarisi({ karar: 2, rework: 1 }), 'Önceki adımda 2 parça kalite kararı, 1 parça rework bekliyor; iş sağlam parçalarla başladı.');
    assert.equal(hataliBeklerkenUyarisi({ karar: 0, rework: 1 }), 'Önceki adımda 1 parça rework bekliyor; iş sağlam parçalarla başladı.');
  });
});

test('UE-N1 kol numarası: üstün numarası ve kaçıncı kol olduğu', () => {
  assert.equal(kolEmirNo('ABC-P12-PARCA-1-26-10-007', 2), 'ABC-P12-PARCA-1-26-10-007/2');
  assert.equal(kolEmirNo(kolEmirNo('UE-000004', 1), 1), 'UE-000004/1/1');
});

test('UE-RA-1..3 rotasız emrin adımı: rotalı ve kapalı emirde değişmez; yer kuralı ek adımınki, birleşme sınırı yok; yalnız bekleyen adım değişir, son adım da silinir', () => {
  const adimlar = [
    { id: 1, sira: 1, opNo: 10, durum: 'tamam' as const },
    { id: 2, sira: 2, opNo: 20, durum: 'bekliyor' as const },
  ];
  const e = (ek: Partial<Parameters<typeof rotasizAdimEkleIhlali>[0]> = {}) => ({ durum: 'basladi' as const, arsiv: false, kaynakRotaRevizyonId: null, isEmirleri: adimlar, ...ek });
  assert.equal(rotasizAdimEkleIhlali(e(), { oncekiOpNo: 10, opNo: 15 }), null);
  assert.equal(rotasizAdimEkleIhlali(e(), { oncekiOpNo: 20, opNo: 900 }), null, 'sona, üst sınır yok');
  assert.equal(rotasizAdimEkleIhlali(e(), { oncekiOpNo: null, opNo: 5 }), EK_ADIM_BASLAMIS, 'bitmiş adımın önüne girmez');
  assert.equal(rotasizAdimEkleIhlali(e(), { oncekiOpNo: 10, opNo: 20 }), EK_ADIM_OP);
  assert.equal(rotasizAdimEkleIhlali(e(), { oncekiOpNo: 30, opNo: 35 }), EK_ADIM_YERI_YOK);
  assert.equal(rotasizAdimEkleIhlali(e({ isEmirleri: [] }), { oncekiOpNo: null, opNo: 10 }), null, 'adımsız emre ilk adım');
  assert.equal(rotasizAdimEkleIhlali(e({ kaynakRotaRevizyonId: 7 }), { oncekiOpNo: 10, opNo: 15 }), ROTALI_EMIR_ADIMI);
  assert.equal(rotasizAdimEkleIhlali(e({ durum: 'bitti' }), { oncekiOpNo: 10, opNo: 15 }), ACIK_DEGIL);
  assert.equal(rotasizAdimEkleIhlali(e({ arsiv: true }), { oncekiOpNo: 10, opNo: 15 }), ACIK_DEGIL);
  assert.equal(rotasizAdimDegisimIhlali(e(), 20), null);
  assert.equal(rotasizAdimDegisimIhlali(e(), 10), ROTASIZ_ADIM_BASLAMIS);
  assert.equal(rotasizAdimDegisimIhlali(e(), 30), IS_EMRI_YOK);
  assert.equal(rotasizAdimDegisimIhlali(e({ isEmirleri: [adimlar[1]!] }), 20), null, 'son adım da silinir');
  assert.equal(rotasizAdimDegisimIhlali(e({ kaynakRotaRevizyonId: 7 }), 20), ROTALI_EMIR_ADIMI);
});

test('UE-RA-1 bileşen: aktif ve girdi olabilen malzeme; ticari mal ve hizmet olmaz', () => {
  assert.equal(bilesenOlabilirMi({ tur: 'hammadde', onayDurumu: 'aktif' }), true);
  assert.equal(bilesenOlabilirMi({ tur: 'yarimamul', onayDurumu: 'aktif' }), true);
  assert.equal(bilesenOlabilirMi({ tur: 'ticari_mal', onayDurumu: 'aktif' }), false);
  assert.equal(bilesenOlabilirMi({ tur: 'hizmet', onayDurumu: 'aktif' }), false);
  assert.equal(bilesenOlabilirMi({ tur: 'hammadde', onayDurumu: 'taslak' }), false);
  assert.equal(bilesenOlabilirMi(undefined), false);
});

test('adım adedi: bitmiş adımın kaybı sonraki adımlara düşer, bitmemiş adımdan geçer, taban aşılmaz', () => {
  const a = (sira: number, durum: string, saglamAdet: number | null = null) => ({ sira, durum, saglamAdet });
  const sabit = () => 40;
  assert.deepEqual([...adimAdetleri([a(1, 'bekliyor'), a(2, 'bekliyor')], sabit)], [[1, 40], [2, 40]]);
  assert.deepEqual([...adimAdetleri([a(2, 'bekliyor'), a(1, 'tamam', 39)], sabit)], [[1, 40], [2, 39]]);
  // OP20 çalışırken kayıp OP30'a da taşınır; OP20 bitince yeni kayıp onun sağlamından.
  assert.deepEqual([...adimAdetleri([a(1, 'tamam', 39), a(2, 'calisiyor'), a(3, 'bekliyor')], sabit)], [[1, 40], [2, 39], [3, 39]]);
  assert.deepEqual([...adimAdetleri([a(1, 'tamam', 39), a(2, 'tamam', 37), a(3, 'bekliyor')], sabit)], [[1, 40], [2, 39], [3, 37]]);
  // Sağlamı 0 yazılmış ama süren adım ardılı sıfırlamaz: hedef yalnız bitmiş adımın kaybıyla düşer (4730).
  assert.deepEqual([...adimAdetleri([a(1, 'calisiyor', 0), a(2, 'bekliyor')], sabit)], [[1, 40], [2, 40]]);
  // Fazla sağlam tabanı aşmaz; sağlamı yazılmamış bitmiş adım kaybı değiştirmez.
  assert.deepEqual([...adimAdetleri([a(1, 'tamam', 42), a(2, 'bekliyor')], sabit)], [[1, 40], [2, 40]]);
  assert.deepEqual([...adimAdetleri([a(1, 'tamam', 38), a(2, 'tamam', null), a(3, 'bekliyor')], sabit)], [[1, 40], [2, 38], [3, 38]]);
  // Kol ikinci adımdan sonra ayrılıyor (taban 50 -> 40): birinci adımdaki 2 kayıp ikinci adımdan, kol ayrılınca kalan 40'tan düşer.
  const kollu = (sira: number) => (sira <= 2 ? 50 : 40);
  assert.deepEqual([...adimAdetleri([a(1, 'tamam', 48), a(2, 'bekliyor'), a(3, 'bekliyor')], kollu)], [[1, 50], [2, 48], [3, 38]]);
});

test('4694 katılmış kol: kolun kendi yaptığı adımların hedefinden düşer, getirmediği adet katıldığı adımda kayıptır', () => {
  const op = (sira: number, durum: string, saglamAdet: number | null = null) => ({ sira, opNo: sira * 10, durum, saglamAdet });
  const kol = { ustEmirId: 1, bolunmeSira: 2, birlesmeOpNo: 30, adet: 2, cikis: 2 };
  const hesap = (adimlar: ReturnType<typeof op>[], ...kollar: Parameters<typeof katilanKollar>[2]) => [...adimAdetleri(adimlar, () => 10, katilanKollar(1, adimlar, kollar)).values()];
  const suren = [op(1, 'tamam', 10), op(2, 'calisiyor'), op(3, 'bekliyor'), op(4, 'bekliyor')];
  const biten = [op(1, 'tamam', 10), op(2, 'tamam', 8), op(3, 'bekliyor'), op(4, 'bekliyor')];
  assert.deepEqual(hesap(suren, kol), [10, 8, 10, 10], 'kabul, OP20 sürüyor');
  assert.deepEqual(hesap(biten, kol), [10, 8, 10, 10], 'kabul, OP20 bitti');
  assert.deepEqual(hesap(suren, { ...kol, cikis: 0 }), [10, 8, 8, 8], 'hurda, OP20 sürüyor');
  assert.deepEqual(hesap(biten, { ...kol, cikis: 0 }), [10, 8, 8, 8], 'hurda, OP20 bitti');
  assert.deepEqual(hesap([op(1, 'tamam', 10), op(2, 'tamam', 7), op(3, 'bekliyor'), op(4, 'bekliyor')], kol), [10, 8, 9, 9], 'OP20 ayrıca 1 fire verdi');
  // İki kayıt: 2 hurda, 1 kabul.
  assert.deepEqual(hesap(suren, { ...kol, cikis: 0 }, { ...kol, adet: 1, cikis: 1 }), [10, 7, 8, 8]);
  // Adım bitirmemiş kol (4673 geri alma) bölündüğü adımda döner: hiçbir adım düşmez.
  assert.deepEqual(hesap(suren, { ...kol, birlesmeOpNo: 20, cikis: null }), [10, 10, 10, 10]);
  // Kardeş parti: katıldığı adıma kadar her adımı kendisi yaptı.
  assert.deepEqual(hesap([op(1, 'tamam', 6), op(2, 'bekliyor')], { ...kol, ustEmirId: 9, birlesmeOpNo: 20, adet: 4, cikis: 4 }), [6, 10]);
  assert.deepEqual(katilanKollar(1, suren, [{ ...kol, birlesmeOpNo: 99 }]), [], 'katıldığı adım emirde yoksa sayılmaz');
});

test('4282 üst kaydın kapanışı: açık parti varken kapanmaz; biri bittiyse bitti (en erken başlama, en geç bitiş), hepsi iptalse iptal; birleşen sayılmaz', () => {
  const p = (durum: UstKaydinPartisi['durum'], baslama: string | null = null, bitis: string | null = null, birlesti = false): UstKaydinPartisi =>
    ({ durum, birlesti, baslama, bitis });
  assert.equal(ustKaydinKapanisi([]), null);
  assert.equal(ustKaydinKapanisi([p('bitti', '2031-01-01T07:00:00Z', '2031-01-01T08:00:00Z'), p('basladi')]), null);
  assert.equal(ustKaydinKapanisi([p('planli'), p('iptal')]), null);
  assert.deepEqual(ustKaydinKapanisi([
    p('bitti', '2031-01-01T09:00:00Z', '2031-01-01T10:00:00Z'), p('bitti', '2031-01-01T07:00:00Z', '2031-01-01T08:00:00Z'), p('iptal'),
  ]), { durum: 'bitti', baslama: '2031-01-01T07:00:00Z', bitis: '2031-01-01T10:00:00Z' });
  assert.deepEqual(ustKaydinKapanisi([p('iptal'), p('iptal')]), { durum: 'iptal' });
  // Kardeşine katılıp kapanan parti sayılmaz; kalan açıkken üst kayıt da açık kalır.
  assert.equal(ustKaydinKapanisi([p('bitti', null, null, true), p('basladi')]), null);
  assert.deepEqual(ustKaydinKapanisi([p('bitti', null, null, true), p('iptal')]), { durum: 'iptal' });
  // Risk 1: karar durumdandır; anı boş biten parti iptal sayılmaz. Başlaması boşsa en erken bitiş, hepsi boşsa yazan anı kullanır.
  assert.deepEqual(ustKaydinKapanisi([p('bitti', null, '2031-01-01T09:00:00Z'), p('iptal')]), { durum: 'bitti', baslama: '2031-01-01T09:00:00Z', bitis: '2031-01-01T09:00:00Z' });
  assert.deepEqual(ustKaydinKapanisi([p('bitti'), p('bitti', '2031-01-01T08:00:00Z', null)]), { durum: 'bitti', baslama: '2031-01-01T08:00:00Z', bitis: null });
  assert.deepEqual(ustKaydinKapanisi([p('bitti'), p('iptal')]), { durum: 'bitti', baslama: null, bitis: null });
});

test('4282 üst kaydın görünen durumu: planlıyken partisi başladıysa Başladı; başka durum olduğu gibi', () => {
  assert.equal(ustKaydinGorunenDurumu('planli', true), 'basladi');
  assert.equal(ustKaydinGorunenDurumu('planli', false), 'planli');
  assert.equal(ustKaydinGorunenDurumu('bitti', true), 'bitti');
  assert.equal(ustKaydinGorunenDurumu('taslak', true), 'taslak');
  // 4282 D7: "N parti, X adet": iptal ve birleşip kapanan parti sayılmaz; bitmiş parti sayılır.
  assert.deepEqual(ustKaydinOzeti([
    { durum: 'planli', birlesti: false, adet: 40 }, { durum: 'bitti', birlesti: false, adet: 30 }, { durum: 'iptal', birlesti: false, adet: 20 }, { durum: 'bitti', birlesti: true, adet: 10 },
  ]), { parti: 2, adet: 70 });
  assert.deepEqual(ustKaydinOzeti([]), { parti: 0, adet: 0 });
});

test('4694-1 a birleşme kayması: sıradaki bitmemiş adıma; arkada adım yoksa kol rotayı kendisi bitirir; dallı rota ve kontrol adımı kaymaz', () => {
  type Ek = Partial<{ durum: string; tur: string; ekAciklama: string | null; kontrolDisi: boolean; onculler: { id: number }[] | null }>;
  const adim = (sira: number, ek: Ek = {}) => ({ id: sira * 100, opNo: sira * 10, sira, durum: 'bekliyor', tur: 'rota', ekAciklama: null, onculler: null, ...ek });
  const kayma = (adimlar: ReturnType<typeof adim>[], sira: number, kolOplari: number[] = [15, 16]) => {
    const k = birlesmeKaymasi(adimlar, { sira }, new Set(kolOplari));
    return k === null ? null : [k.hedef?.sira ?? null, k.kopya.map((i) => i.sira)];
  };
  const dort = (ek: Record<number, Ek> = {}) => [4, 2, 1, 3].map((n) => adim(n, ek[n]));
  assert.deepEqual(kayma(dort(), 2), [3, [2]]);
  assert.deepEqual(kayma(dort({ 3: { durum: 'tamam' } }), 2), [4, [2, 3]], 'biten adım atlanır, kol onu da yapar');
  assert.deepEqual(kayma(dort(), 4), [null, [4]], '5439 son adım: kol onu kendi üzerinde yapar');
  assert.equal(kayma(dort({ 4: { kontrolDisi: true } }), 4), null, 'son adım kontrol adımıysa bekler');
  assert.deepEqual(kayma(dort({ 4: { durum: 'tamam' } }), 3), [null, [3, 4]], 'sonrası bitmiş: kol onları da yapar');
  const zincir = { 1: { onculler: [] }, 2: { onculler: [{ id: 100 }] }, 3: { onculler: [{ id: 200 }] }, 4: { onculler: [{ id: 300 }] } };
  assert.deepEqual(kayma(dort(zincir), 2), [3, [2]], 'öncül listeli doğrusal rota dallı değildir');
  assert.equal(kayma(dort({ ...zincir, 3: { onculler: [{ id: 100 }] } }), 2), null, 'paralel dal');
  assert.equal(kayma(dort({ ...zincir, 3: { onculler: [] } }), 2), null, 'ikinci dal başı');
  assert.equal(kayma(dort({ ...zincir, 4: { onculler: [{ id: 200 }, { id: 300 }] } }), 2), null, 'dalların birleştiği adım');
  assert.equal(kayma(dort({ 2: { kontrolDisi: true } }), 2), null, 'kontrol adımının kendisi');
  assert.equal(kayma(dort({ 3: { kontrolDisi: true } }), 2), null, 'hedef kontrol adımı');
  assert.equal(kayma(dort(), 2, [15, 16, 20]), null, 'kolda aynı OP var');
  // 5161: 2 ve 3 emrin kendi hatalı parçasının adımlarıdır (hatalı adım 1).
  const karar = new Map([[200, 100], [300, 200]]);
  const kararli = (adimlar: ReturnType<typeof adim>[]) => { const k = birlesmeKaymasi(adimlar, { sira: 1 }, new Set(), karar); return k === null ? null : [k.hedef?.sira ?? null, k.kopya.map((i) => i.sira)]; };
  assert.deepEqual(kararli(dort({ 2: { tur: 'ek' }, 3: { tur: 'rework' } })), [4, [1]], 'kalite ve tekrar adımı atlanır, kopyalanmaz');
  assert.deepEqual(kararli(dort({ ...zincir, 2: { tur: 'ek', onculler: [] }, 4: { onculler: [{ id: 300 }] } })), [4, [1]], 'öncül listesinde tekrar, hatalı adımın yerindedir');
  assert.deepEqual(kararli(dort({ 4: { durum: 'tamam' } })), [2, [1]], 'arkada adım kalmadı: kol rotayı kendisi bitirir');
});
