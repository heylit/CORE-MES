import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  adimMiktarlari, agaciAc, akisiCikar, akisliBaslayabilirMi, akisliIslenebilirAdet, donguBul, dortGozEngeli,
  durumGecisiGecerliMi, etkinSure, kisiIstasyonlari, rotaOzeti, ilkAdimiDuzenle, kaynaktakiSure, izinliKomutlar, komutDenetle, ondalikMetin, onayaHazirMi,
  fasonTerminToplami, revizyonFarki, revizyonHarfi, rotasizMamuller, taslakDenetle, teorikSure, yeniOpNo,
} from './kurallar.ts';
import { DIS_KONTROL_ONCUL_ILETISI, adimYeriDenetle, disKontrolOnculIhlali } from './kurallar.ts';
import { emreKopyalanabilirMi, karttanAdimlar, kontrolListesi, operasyonKodlari, turunRotasiSec } from './kurallar.ts';
import {
  AYRI_EMIR_SEVIYESIZ, PATLATMA_AZAMI_KATMAN, SEVIYE_COK_KATMANSIZ, altEmirAdedi, ayriEmirDogrula, besledigiDugum, cokKatmanaCevir, dugumDalAdi, emirFireCarpanlari,
  emirOpNumaralari, kesilenDugumler, patlatmaOzeti, rotaPatlat,
} from './kurallar.ts';
import type { PatlatmaRotasi } from './kurallar.ts';
import { eskiTabanUyarisi, girdiEksigi, hazirlikBol, hazirlikCeliskisi, isEmriBagimliligi, onayaHazirlikHatalari, topluHataIletisi } from './kurallar.ts';
import { azOlcumUyarisi, olcumOzeti, olcumPenceresi, bekleyenOlcum, degisenTurler, degisimOrani, etkinAdimSuresi, gerceklesenDenetle, kabulDenetle, kabulSureleri, olcumMakinesi, sureAyrimi, taslakSureleri, teorikAyrim, terminalOlcumAdaylari, terminalOlcumKarari, terminalOlcumleri } from './kurallar.ts';
import { EK_ADIM_SARTNAME_BASLAMIS, EK_ADIM_SARTNAME_KAPALI, EK_ADIM_SARTNAME_ROTA, ekAdimSartnameIhlali } from './kurallar.ts';
import { adimDegerleriDenetle, cozulmusDegerler, degerHatasi, eksikZorunlular, gelmeyenSartnameNotu, kapsamUyarMi, sartnameOnayEngeli, sartnameSablonuDenetle, yayinEksigi } from './kurallar.ts';
import { adimliKontrolListesi, adimliTalimatMetni, eskiTalimatAdimi, kontrolAyrisi, kontrolKur, talimatAdimiHatasi } from './kurallar.ts';
import { AYRILMIS_SURE, FASON_KAYNAGI, excelAdimiUygula, excelDayanagiTutar, excelYeniAdimi } from './kurallar.ts';
import type { GerceklesenSatiri, SartnameAlani } from './kurallar.ts';
import type { AgacRotasi, FarkAdimi, HazirlikAdimi, KomutBaglami, TaslakAdimi } from './kurallar.ts';

const adim = (p: Partial<TaslakAdimi> = {}): TaslakAdimi => ({
  opNo: null, kaynak: { tur: 'makine', id: 1 }, ayarSuresiDk: null, birimSureDk: null, terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, makineKullanimi: 'tek', enKucukParca: null,
  adaylar: [], bilesenler: [], yanUrunler: [], ...p,
});

const baglam = (p: Partial<KomutBaglami> = {}): KomutBaglami => ({
  durum: 'taslak', islemler: [], kisiId: 1, gonderenKisiId: null, duzenleyenKisiIdleri: [], dortGozAcik: true, ...p,
});

describe('revizyon', () => {
  test('RT-03: harf açılış sırasıyla A..Z, sonra AA; iptal harfi de kullanılmış sayılır, ZZ sonrası yok', () => {
    assert.equal(revizyonHarfi([]), 'A');
    assert.equal(revizyonHarfi(['A', 'B']), 'C');
    assert.equal(revizyonHarfi(['A', 'C']), 'D');
    assert.equal(revizyonHarfi(['Y', 'Z']), 'AA');
    assert.equal(revizyonHarfi(['AZ']), 'BA');
    assert.equal(revizyonHarfi(['ZZ']), null);
  });

  test('RT-15: durum geçişleri yalnız izinli yollardır; iptal son durumdur, taslak doğrudan yürürlüğe giremez', () => {
    assert.equal(durumGecisiGecerliMi('taslak', 'onay_bekliyor'), true);
    assert.equal(durumGecisiGecerliMi('taslak', 'iptal'), true);
    assert.equal(durumGecisiGecerliMi('taslak', 'yururlukte'), false);
    assert.equal(durumGecisiGecerliMi('onay_bekliyor', 'yururlukte'), true);
    assert.equal(durumGecisiGecerliMi('onayli', 'yururlukte'), true);
    assert.equal(durumGecisiGecerliMi('yururlukte', 'onayli'), true);
    assert.equal(durumGecisiGecerliMi('iptal', 'taslak'), false);
    assert.equal(durumGecisiGecerliMi('onayli', 'taslak'), false);
  });

  test('RT-18: dört göz açıkken gönderen ve düzenleyen onaylayamaz; açan engellenmez; kapalıyken kimse engellenmez', () => {
    assert.equal(dortGozEngeli({ kisiId: 1, gonderenKisiId: 1, duzenleyenKisiIdleri: [], dortGozAcik: true }), true);
    assert.equal(dortGozEngeli({ kisiId: 2, gonderenKisiId: 1, duzenleyenKisiIdleri: [2], dortGozAcik: true }), true);
    assert.equal(dortGozEngeli({ kisiId: 3, gonderenKisiId: 1, duzenleyenKisiIdleri: [2], dortGozAcik: true }), false);
    assert.equal(dortGozEngeli({ kisiId: 1, gonderenKisiId: 1, duzenleyenKisiIdleri: [1], dortGozAcik: false }), false);
    const onaylayici = baglam({ durum: 'onay_bekliyor', islemler: ['rota.onayla'], kisiId: 5, gonderenKisiId: 5 });
    assert.deepEqual(izinliKomutlar(onaylayici), ['geri-gonder']);
    assert.equal(komutDenetle('onayla', onaylayici)?.tur, 'yetki');
    assert.deepEqual(izinliKomutlar({ ...onaylayici, kisiId: 6 }), ['geri-gonder', 'onayla']);
  });

  test('RT-04, RT-19: taslakta yazar kaydeder, gönderir, iptal eder; onay bekleyen, onaylı ve iptal revizyonda kaydet yok', () => {
    const yazar = ['rota.revizyon-yaz', 'rota.onaya-gonder', 'rota.taslak-ac'];
    assert.deepEqual(izinliKomutlar(baglam({ islemler: yazar })), ['kaydet', 'onaya-gonder', 'iptal', 'kopyala']);
    for (const durum of ['onay_bekliyor', 'onayli', 'yururlukte', 'iptal'] as const) {
      assert.equal(izinliKomutlar(baglam({ durum, islemler: yazar })).includes('kaydet'), false, durum);
      assert.equal(komutDenetle('kaydet', baglam({ durum, islemler: yazar }))?.tur, 'durum', durum);
    }
    assert.deepEqual(izinliKomutlar(baglam({ durum: 'onayli', islemler: ['rota.onayla'] })), ['yururluge-al']);
    assert.deepEqual(izinliKomutlar(baglam({ durum: 'iptal', islemler: [...yazar, 'rota.onayla'] })), []);
  });

  test('3165 a: revizyon düzenleme ile onaya gönderme ayrı eylemdir; eski toplu anahtar hiçbir komut açmaz', () => {
    assert.deepEqual(izinliKomutlar(baglam({ islemler: ['rota.revizyon-yaz'] })), ['kaydet', 'iptal']);
    // Kopya yeni taslak açar: düzenleme ile taslak açma birlikte gerekir; yalnız taslak açan kopyalayamaz.
    assert.deepEqual(izinliKomutlar(baglam({ islemler: ['rota.revizyon-yaz', 'rota.taslak-ac'] })), ['kaydet', 'iptal', 'kopyala']);
    assert.deepEqual(izinliKomutlar(baglam({ islemler: ['rota.taslak-ac'] })), []);
    assert.deepEqual(izinliKomutlar(baglam({ islemler: ['rota.onaya-gonder'] })), ['onaya-gonder']);
    assert.equal(komutDenetle('onaya-gonder', baglam({ islemler: ['rota.revizyon-yaz'] }))?.tur, 'durum');
    assert.deepEqual(izinliKomutlar(baglam({ islemler: ['rota.yaz'] })), []);
  });

  test('RT-08, RT-09: adımsız revizyon, kapalı tip, kullanımda olmayan makine ya da kişi ya da aday, eksik süre onaya gitmez; kaynağı atanmamış adım gider', () => {
    const tam: HazirlikAdimi = {
      opNo: 10, operasyonTipiAktif: true, kaynakAktif: true, adaylarAktif: [true], fason: false, makineKullanimi: 'tek', ayarSuresiDk: 0, birimSureDk: 2, terminGun: null,
      bagimlilik: 'bekleyen', girenSayisi: 1,
    };
    assert.match(onayaHazirMi([]) ?? '', /Adımı olmayan/);
    assert.equal(onayaHazirMi([tam]), null);
    assert.equal(onayaHazirMi([{ ...tam, kaynakAktif: null, adaylarAktif: [] }]), null);
    assert.match(onayaHazirMi([{ ...tam, operasyonTipiAktif: false }]) ?? '', /operasyon tipi/);
    assert.match(onayaHazirMi([{ ...tam, kaynakAktif: false }]) ?? '', /makine ya da kişi/);
    assert.match(onayaHazirMi([{ ...tam, adaylarAktif: [true, false] }]) ?? '', /aday/);
    assert.equal(onayaHazirMi([{ ...tam, birimSureDk: null }]), 'OP 10: işlem süresi girilmeli; hazırlık ve değişim 0 olabilir.');
    assert.equal(onayaHazirMi([{ ...tam, ayar: true, ayarDk: null }]), 'OP 10: ayar işaretli; ayar süresi girilmeli.');
    assert.equal(onayaHazirMi([{ ...tam, ayar: true, ayarDk: 0 }]), null);
    assert.equal(onayaHazirMi([{ ...tam, ayar: false, ayarDk: null }]), null);
    assert.match(onayaHazirMi([{ ...tam, ayarSuresiDk: null }]) ?? '', /hazırlık süresi/);
    assert.doesNotMatch(onayaHazirMi([{ ...tam, birimSureDk: null }]) ?? '', /ayar/, 'eski "ayar" adı iletide kalmaz');
    // 4298: dış kontrol adımı süresiz onaya gider; işaretsiz aynı adım süre ister.
    const disKontrol = { ...tam, kaynakAktif: null, adaylarAktif: [], ayarSuresiDk: null, birimSureDk: null, terminGun: 2 };
    assert.equal(onayaHazirMi([{ ...disKontrol, kontrolDisi: true }]), null);
    assert.match(onayaHazirMi([disKontrol]) ?? '', /işlem süresi/);
  });

  test('ROT-4: onaya hazırlık bütün sorunları sırasıyla toplar; ileti tek sorunda aynı kalır, uzun listede ilk on yazılır', () => {
    const tam: HazirlikAdimi = {
      opNo: 10, operasyonTipiAktif: true, kaynakAktif: true, adaylarAktif: [true], fason: false, makineKullanimi: 'tek', ayarSuresiDk: 0, birimSureDk: 2, terminGun: null,
      bagimlilik: 'bekleyen', girenSayisi: 1,
    };
    assert.deepEqual(onayaHazirlikHatalari([tam]), []);
    assert.deepEqual(onayaHazirlikHatalari([{ ...tam, girenSayisi: 0, birimSureDk: null }, { ...tam, opNo: 20, operasyonTipiAktif: false, ayarSuresiDk: null }]), [
      'OP 10: giren (hammadde ya da yarı mamul) seçilmeli.', 'OP 10: işlem süresi girilmeli; hazırlık ve değişim 0 olabilir.',
      'OP 20: operasyon tipi kullanıma kapalı.', 'OP 20: hazırlık süresi girilmeli; yoksa 0 yazın.',
    ]);
    assert.equal(topluHataIletisi([]), null);
    assert.equal(topluHataIletisi(['Tek sorun.']), 'Tek sorun.');
    assert.equal(topluHataIletisi(['A.', 'B.']), 'Onaya gönderilemez, 2 sorun var: A. B.');
    const on2 = topluHataIletisi(Array.from({ length: 12 }, (_, i) => `S${i}.`)) ?? '';
    assert.match(on2, /^Onaya gönderilemez, 12 sorun var: S0\. .* S9\. Ve 2 sorun daha\.$/);
    assert.doesNotMatch(on2, /S10/);
  });

  test('ROT-4: hazırlık toplamı bölümle çelişirse bildirilir; bölüm gelmezse ya da toplam boşsa ya da kuruş farkıysa çelişki yok', () => {
    assert.equal(hazirlikCeliskisi({ ayarSuresiDk: 30, hazirlikDk: 10, ayar: true, ayarDk: 20 }), null);
    assert.equal(hazirlikCeliskisi({ ayarSuresiDk: 30.004, hazirlikDk: 10, ayar: true, ayarDk: 20 }), null);
    assert.equal(hazirlikCeliskisi({ ayarSuresiDk: 99 }), null, 'bölümü bilmeyen eski görünüm');
    assert.equal(hazirlikCeliskisi({ ayarSuresiDk: null, hazirlikDk: 10, ayar: false }), null);
    assert.equal(hazirlikCeliskisi({ ayarSuresiDk: 0, hazirlikDk: null, ayar: false, ayarDk: null }), null);
    assert.equal(hazirlikCeliskisi({ ayarSuresiDk: 40, hazirlikDk: 0, ayar: true, ayarDk: 30 }), 'Hazırlık toplamı (40 dk) hazırlık ve ayar sürelerinin toplamıyla (30 dk) aynı değil.');
    assert.match(hazirlikCeliskisi({ ayarSuresiDk: 20, hazirlikDk: 15, ayar: false, ayarDk: 40 }) ?? '', /\(15 dk\)/, 'ayar kapalıyken ayar süresi toplama girmez');
  });

  test('ROT-4: eski tabandan açılan taslağa yazılan ölçümde uyarı; yürürlükteki revizyondan açılanda ya da yürürlük yokken uyarı yok', () => {
    assert.equal(eskiTabanUyarisi({ harf: 'C', kaynakRevizyonId: 2, kaynakHarf: 'B' }, { id: 2, harf: 'B' }), null);
    assert.equal(eskiTabanUyarisi({ harf: 'C', kaynakRevizyonId: 1, kaynakHarf: 'A' }, null), null);
    assert.match(eskiTabanUyarisi({ harf: 'C', kaynakRevizyonId: 1, kaynakHarf: 'A' }, { id: 2, harf: 'B' }) ?? '', /yürürlükteki Rev B yerine Rev A üzerinden açıldı/);
    assert.match(eskiTabanUyarisi({ harf: 'C', kaynakRevizyonId: null, kaynakHarf: null }, { id: 2, harf: 'B' }) ?? '', /boş ya da başka bir kaynaktan açıldı/);
  });

  test('1737 c: aday kaynakta işlem ve hazırlık süresi onayda zorunlu; hazırlık 0 olabilir, adım süresine düşülmez', () => {
    const tam: HazirlikAdimi = {
      opNo: 10, operasyonTipiAktif: true, kaynakAktif: true, adaylarAktif: [true, true], fason: false, makineKullanimi: 'tek', ayarSuresiDk: 0, birimSureDk: 2,
      terminGun: null, bagimlilik: 'bekleyen', girenSayisi: 1,
      adaySureleri: [{ ayarSuresiDk: 0, birimSureDk: 3 }, { ayarSuresiDk: 15, birimSureDk: 2.5 }],
    };
    assert.equal(onayaHazirMi([tam]), null);
    assert.equal(onayaHazirMi([{ ...tam, adaySureleri: [{ ayarSuresiDk: 0, birimSureDk: 3 }, { ayarSuresiDk: 15, birimSureDk: null }] }]),
      'OP 10: aday kaynağın işlem süresi girilmeli.');
    assert.equal(onayaHazirMi([{ ...tam, adaySureleri: [{ ayarSuresiDk: null, birimSureDk: 3 }, { ayarSuresiDk: 15, birimSureDk: 2.5 }] }]),
      'OP 10: aday kaynağın hazırlık süresi girilmeli; yoksa 0 yazın.');
    assert.match(onayaHazirMi([{ ...tam, birimSureDk: null }]) ?? '', /^OP 10: işlem süresi/, 'önce adımın kendi süresi');
    assert.equal(onayaHazirMi([{ ...tam, adaylarAktif: [], adaySureleri: [] }]), null);
  });

  test('#1372: ilk adım ve önceki adımı beklemeyen adım girensiz onaya gitmez; bekleyen ara adım önceki çıktıyı tüketir', () => {
    const ilk: HazirlikAdimi = {
      opNo: 10, operasyonTipiAktif: true, kaynakAktif: true, adaylarAktif: [], fason: false, makineKullanimi: 'tek', ayarSuresiDk: 0, birimSureDk: 2, terminGun: null,
      bagimlilik: 'bekleyen', girenSayisi: 1,
    };
    const ara: HazirlikAdimi = { ...ilk, opNo: 20, girenSayisi: 0 };
    assert.equal(onayaHazirMi([ilk, ara]), null);
    assert.equal(onayaHazirMi([{ ...ilk, girenSayisi: 0 }, ara]), 'OP 10: giren (hammadde ya da yarı mamul) seçilmeli.');
    assert.equal(onayaHazirMi([ilk, { ...ara, bagimlilik: 'bagimsiz' }]), 'OP 20: önceki adımı beklemediği için giren seçilmeli.');
    assert.equal(onayaHazirMi([ilk, { ...ara, bagimlilik: 'akisli' }]), null);
    assert.equal(onayaHazirMi([ilk, { ...ara, bagimlilik: 'bagimsiz', girenSayisi: 1 }]), null);
  });

  test('F3, F6: fason adım onaya süresiz gider, termin günü isteğe bağlıdır; pasif ya da fason işaretsiz firma onaya gitmez', () => {
    const fason: HazirlikAdimi = {
      opNo: 20, operasyonTipiAktif: true, kaynakAktif: true, adaylarAktif: [], fason: true, makineKullanimi: 'tek', ayarSuresiDk: null, birimSureDk: null, terminGun: 7,
      bagimlilik: 'bekleyen', girenSayisi: 1,
    };
    assert.equal(onayaHazirMi([fason]), null);
    assert.equal(onayaHazirMi([{ ...fason, terminGun: null }]), null, 'termini boş fason adım onaya gider');
    assert.match(onayaHazirMi([{ ...fason, kaynakAktif: false }]) ?? '', /fason firma/);
    // RT-69 onayda: kural gelmeden kaydedilmiş fason adımda aday ya da paralel bölme onaya gitmez.
    assert.match(onayaHazirMi([{ ...fason, adaylarAktif: [true] }]) ?? '', /fason adımda aday kaynak/);
    assert.match(onayaHazirMi([{ ...fason, makineKullanimi: 'paralel' }]) ?? '', /paralel bölme/);
    assert.equal(fasonTerminToplami([]), null);
    assert.equal(fasonTerminToplami([7, 3]), 10);
    assert.equal(fasonTerminToplami([7, null]), null);
  });

  test('F3: fason adımda süre, fason olmayan adımda termin günü reddedilir', () => {
    const fason = adim({ kaynak: { tur: 'fason', id: 5 }, terminGun: 7 });
    assert.equal(taslakDenetle([fason], { urunId: 99, taslaktakiOpNolari: [] }), null);
    assert.equal(taslakDenetle([{ ...fason, birimSureDk: 2 }], { urunId: 99, taslaktakiOpNolari: [] })?.alan, 'adimlar.0.ayarSuresiDk');
    assert.equal(taslakDenetle([adim({ terminGun: 7 })], { urunId: 99, taslaktakiOpNolari: [] })?.alan, 'adimlar.0.terminGun');
  });

  test('4298: dış kontrol adımı kaynaksız, süresiz, adaysız ve tek; günü isteğe bağlı', () => {
    const b = { urunId: 99, taslaktakiOpNolari: [] };
    const dk = adim({ kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun: 2, kontrolDisi: true });
    assert.equal(taslakDenetle([dk], b), null);
    assert.equal(taslakDenetle([{ ...dk, terminGun: null }], b), null);
    assert.equal(taslakDenetle([{ ...dk, kaynak: { tur: 'istasyon', id: 3 } }], b)?.alan, 'adimlar.0.kaynak');
    assert.equal(taslakDenetle([{ ...dk, kaynak: { tur: 'fason', id: null } }], b)?.alan, 'adimlar.0.kaynak');
    assert.equal(taslakDenetle([{ ...dk, birimSureDk: 2 }], b)?.alan, 'adimlar.0.ayarSuresiDk');
    assert.equal(taslakDenetle([{ ...dk, ayarSuresiDk: 0 }], b)?.alan, 'adimlar.0.ayarSuresiDk');
    assert.equal(taslakDenetle([{ ...dk, adaylar: [{ kaynak: { tur: 'makine' as const, id: 2 } }] }], b)?.alan, 'adimlar.0.adaylar');
    assert.equal(taslakDenetle([{ ...dk, makineKullanimi: 'paralel' }], b)?.alan, 'adimlar.0.makineKullanimi');
    assert.equal(taslakDenetle([{ ...dk, kontrolDisi: false }], b)?.alan, 'adimlar.0.terminGun');
  });

  test('4298 Risk r1: dış kontrolün tek öncülü fason olmalı; dallı rotada birleşen ya da başka dalın adımı reddedilir', () => {
    const fason = adim({ kaynak: { tur: 'fason', id: 5 }, terminGun: 7 });
    const dk = adim({ kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun: 2, kontrolDisi: true });
    assert.equal(disKontrolOnculIhlali([adim(), fason, dk]), null);
    assert.equal(disKontrolOnculIhlali([adim(), dk])?.alan, 'adimlar.1.kontrolDisi');
    assert.equal(disKontrolOnculIhlali([dk])?.ileti, DIS_KONTROL_ONCUL_ILETISI);
    assert.equal(disKontrolOnculIhlali([fason, { ...dk, bagimlilik: 'bagimsiz' }])?.alan, 'adimlar.1.kontrolDisi');
    assert.equal(disKontrolOnculIhlali([fason, adim(), dk])?.alan, 'adimlar.2.kontrolDisi');
    // Dallı: A dalının fasonu ardındaki dış kontrol geçer; iki dalı birleştiren dış kontrol iki öncüllüdür.
    assert.equal(disKontrolOnculIhlali([{ ...adim(), dal: 'A' }, { ...adim(), dal: 'B' }, { ...fason, dal: 'A' }, { ...dk, dal: 'A' }, { ...adim(), birlesen: ['A', 'B'] }]), null);
    assert.equal(disKontrolOnculIhlali([{ ...fason, dal: 'A' }, { ...adim(), dal: 'B' }, { ...dk, birlesen: ['A', 'B'] }])?.alan, 'adimlar.2.kontrolDisi');
  });

  test('RT-69: fason adımda aday makine ya da kişi ve paralel bölme reddedilir; makine adımında ikisi de geçer', () => {
    const fason = adim({ kaynak: { tur: 'fason', id: 5 }, terminGun: 7 });
    const aday = { kaynak: { tur: 'makine' as const, id: 2 } };
    assert.equal(taslakDenetle([fason], { urunId: 99, taslaktakiOpNolari: [] }), null);
    assert.equal(taslakDenetle([{ ...fason, adaylar: [aday] }], { urunId: 99, taslaktakiOpNolari: [] })?.alan, 'adimlar.0.adaylar');
    assert.equal(taslakDenetle([{ ...fason, makineKullanimi: 'paralel' }], { urunId: 99, taslaktakiOpNolari: [] })?.alan, 'adimlar.0.makineKullanimi');
    assert.equal(taslakDenetle([adim({ adaylar: [aday], makineKullanimi: 'paralel' })], { urunId: 99, taslaktakiOpNolari: [] }), null);
  });

});

describe('OP numarası ve taslak', () => {
  test('RT-31: emre eklenen adımın numarası en büyük + 10 (rotada numara sıradan verilir, 3252 b)', () => {
    assert.equal(yeniOpNo([]), 10);
    assert.equal(yeniOpNo([10, 20, 30]), 40);
    assert.equal(yeniOpNo([10, 50]), 60);
  });

  test('RT-30: dolu gelen OP numarası taslakta olmalı ve iki kez geçemez; yeni adım numarasız gelir', () => {
    const b = { urunId: 99, taslaktakiOpNolari: [10, 20] };
    assert.equal(taslakDenetle([adim({ opNo: 10 }), adim({ opNo: null })], b), null);
    assert.match(taslakDenetle([adim({ opNo: 30 })], b)?.ileti ?? '', /sistem verir/);
    assert.match(taslakDenetle([adim({ opNo: 10 }), adim({ opNo: 10 })], b)?.ileti ?? '', /iki kez/);
  });

  test('RT-33: ilk adım bekleyen sayılır ve devir adedi taşımaz', () => {
    const sonuc = ilkAdimiDuzenle([adim({ bagimlilik: 'akisli', devirAdedi: 5 }), adim({ bagimlilik: 'akisli', devirAdedi: 5 })]);
    assert.equal(sonuc[0]?.bagimlilik, 'bekleyen');
    assert.equal(sonuc[0]?.devirAdedi, null);
    assert.equal(sonuc[1]?.bagimlilik, 'akisli');
  });

  test('RT-34, RT-47: devir adedi yalnız akışlıda ve orada zorunlu; en küçük parça yalnız paralel bölmede', () => {
    const b = { urunId: 99, taslaktakiOpNolari: [] };
    assert.match(taslakDenetle([adim(), adim({ bagimlilik: 'akisli' })], b)?.ileti ?? '', /Devir/);
    assert.match(taslakDenetle([adim({ devirAdedi: 3 })], b)?.ileti ?? '', /Devir/);
    assert.equal(taslakDenetle([adim(), adim({ bagimlilik: 'akisli', devirAdedi: 3 })], b), null);
    assert.match(taslakDenetle([adim({ enKucukParca: 5 })], b)?.ileti ?? '', /paralel/);
    assert.equal(taslakDenetle([adim({ makineKullanimi: 'paralel', enKucukParca: 5 })], b), null);
  });

  test('RT-39: aday kaynak adımın kendi makinesi ya da kişisi olamaz ve iki kez eklenemez; makine ve kişi ayrı kaynaktır; boş süre adımın süresini alır', () => {
    const b = { urunId: 99, taslaktakiOpNolari: [] };
    assert.match(taslakDenetle([adim({ kaynak: { tur: 'makine', id: 4 }, adaylar: [{ kaynak: { tur: 'makine', id: 4 } }] })], b)?.ileti ?? '', /kendi makinesi/);
    assert.match(taslakDenetle([adim({ adaylar: [{ kaynak: { tur: 'makine', id: 5 } }, { kaynak: { tur: 'makine', id: 5 } }] })], b)?.ileti ?? '', /iki kez/);
    assert.equal(taslakDenetle([adim({ kaynak: { tur: 'makine', id: 4 }, adaylar: [{ kaynak: { tur: 'kisi', id: 4 } }] })], b), null);
    assert.equal(taslakDenetle([adim({ kaynak: null, adaylar: [{ kaynak: { tur: 'makine', id: 5 } }, { kaynak: { tur: 'makine', id: 6 } }] })], b), null);
    assert.deepEqual(kaynaktakiSure({ ayarSuresiDk: 30, birimSureDk: 2 }, { ayarSuresiDk: null, birimSureDk: 1.5 }), { ayarSuresiDk: 30, birimSureDk: 1.5 });
    assert.deepEqual(kaynaktakiSure({ ayarSuresiDk: 30, birimSureDk: 2 }, null), { ayarSuresiDk: 30, birimSureDk: 2 });
  });

  test('RT-55: ürün kendisini doğrudan bileşen ya da yan ürün alamaz; bir adımda aynı bileşen iki kez yazılamaz', () => {
    const b = { urunId: 99, taslaktakiOpNolari: [] };
    assert.match(taslakDenetle([adim({ bilesenler: [{ malzemeId: 99 }] })], b)?.ileti ?? '', /kendisini/);
    assert.match(taslakDenetle([adim({ yanUrunler: [{ malzemeId: 99 }] })], b)?.ileti ?? '', /yan ürün/);
    assert.match(taslakDenetle([adim({ bilesenler: [{ malzemeId: 5 }, { malzemeId: 5 }] })], b)?.ileti ?? '', /iki kez/);
  });
});

describe('akış, miktar, süre', () => {
  test('RT-45, RT-46: bekleyen ve akışlı adım öncülü tüketir; bağımsız tüketmez, sonraki bekleyen ikisini de tüketir; son çıktı ürün', () => {
    const akis = akisiCikar([
      { opNo: 10, bagimlilik: 'bekleyen' }, { opNo: 20, bagimlilik: 'akisli' }, { opNo: 30, bagimlilik: 'bagimsiz' }, { opNo: 40, bagimlilik: 'bekleyen' },
    ]);
    assert.deepEqual(akis.map((a) => a.tuketir), [[], [10], [], [20, 30]]);
    assert.deepEqual(akis.map((a) => a.cikti), [
      { tur: 'ara-hal', opNo: 10 }, { tur: 'ara-hal', opNo: 20 }, { tur: 'ara-hal', opNo: 30 }, { tur: 'urun' },
    ]);
    assert.deepEqual(akisiCikar([{ opNo: 10, bagimlilik: 'bagimsiz' }, { opNo: 20, bagimlilik: 'bekleyen' }])[1]?.tuketir, [10]);
  });

  test('RT-43, RT-44: adım miktarı ürün miktarının sonraki adımların fire paylarıyla büyümüş halidir', () => {
    const m = adimMiktarlari([{ opNo: 10, firePayiYuzde: 0 }, { opNo: 20, firePayiYuzde: 20 }, { opNo: 30, firePayiYuzde: 50 }], 100);
    assert.equal(m.get(30), 200);
    assert.equal(m.get(20), 250);
    assert.equal(m.get(10), 250);
  });

  test('2557: emir fire çarpanı emrin malzeme kuralıdır: öncül listesi yoksa önceki adım, listede sonraki sıradaki öncül sayılmaz', () => {
    const tek = emirFireCarpanlari([{ sira: 1, opNo: 10, firePayiYuzde: 20 }, { sira: 2, opNo: 20, firePayiYuzde: 50 }]);
    assert.deepEqual([...tek], [[20, 2], [10, 2.5]]);
    const dalli = emirFireCarpanlari([
      { sira: 1, opNo: 1010, firePayiYuzde: 0, onculler: [] },
      { sira: 2, opNo: 10, firePayiYuzde: 0, onculler: [] },
      { sira: 3, opNo: 20, firePayiYuzde: 50, onculler: [{ opNo: 1010 }, { opNo: 30 }] },
      { sira: 4, opNo: 30, firePayiYuzde: 10, onculler: [{ opNo: 10 }, { opNo: 20 }] },
    ]);
    assert.equal(Number(dalli.get(10)?.toFixed(4)), 1.1111);
    assert.equal(Number(dalli.get(1010)?.toFixed(4)), 2.2222);
  });

  test('2564 a: ölçüm özeti: ortanca tekte ortadaki, çiftte ortadaki ikinin ortalaması; aralık en az ve en çok; ölçüm yoksa null', () => {
    assert.equal(olcumOzeti([]), null);
    assert.deepEqual(olcumOzeti([5]), { n: 1, ortanca: 5, enAz: 5, enCok: 5 });
    assert.deepEqual(olcumOzeti([9, 3.8, 5.1]), { n: 3, ortanca: 5.1, enAz: 3.8, enCok: 9 });
    assert.deepEqual(olcumOzeti([9, 3.8, 5.1, 4]), { n: 4, ortanca: 4.55, enAz: 3.8, enCok: 9 });
    assert.match(String(azOlcumUyarisi(2)), /en az 3/);
    assert.equal(azOlcumUyarisi(3), null);
  });

  test('2564 a: ölçüm penceresi son boşaltmadan sonraki ölçümlerdir; bekleyen ölçüm pencerenin sonudur', () => {
    const x = (id: number, sureDk: number | null, kaynak: 'elle' | 'terminal' | 'kabul' = 'elle', makineId: number | null = null) => ({ id, tur: 'islem' as const, makineId, sureDk, kaynak });
    const satirlar = [x(1, 4), x(2, null), x(3, 5), x(4, 6, 'kabul'), x(5, 7, 'terminal', 9)];
    assert.deepEqual(olcumPenceresi(satirlar, null).islem.map((s) => s.id), [3, 5]);
    assert.deepEqual(olcumPenceresi(satirlar, 8).islem.map((s) => s.id), [3]);
    assert.equal(bekleyenOlcum(satirlar, null).islem?.id, 5);
  });

  test('RT-43 dallı: bir dalın firesi paralel dalı büyütmez; adım ardıllarının en büyük fire yolunu taşır (B-2485-1)', () => {
    const d = (opNo: number, firePayiYuzde: number, dal: string | null, birlesen: string[] = []) => ({ opNo, firePayiYuzde, bagimlilik: 'bekleyen' as const, dal, birlesen });
    const m = adimMiktarlari([d(10, 0, 'A'), d(20, 50, 'B'), d(30, 0, null, ['A', 'B'])], 100);
    assert.equal(m.get(30), 100);
    assert.equal(m.get(20), 200);
    assert.equal(m.get(10), 100);
    // Ortak öncül iki ardıl yolundan büyüğünü alır: OP5 ana hat, A dalı %50, B dalı %20 fireli.
    const k = adimMiktarlari([d(5, 0, null), d(10, 50, 'A'), d(20, 20, 'B'), d(30, 0, null, ['A', 'B'])], 100);
    assert.equal(k.get(10), 200);
    assert.equal(k.get(20), 125);
    assert.equal(k.get(5), 200);
    // Dal bilgisi olmayan tek hat bugünkü gibi zincir çarpar.
    assert.deepEqual(adimMiktarlari([{ opNo: 10, firePayiYuzde: 50 }, { opNo: 20, firePayiYuzde: 50 }], 100), new Map([[20, 200], [10, 400]]));
  });

  test('RT-41, RT-42: teorik süre ayar + birim x miktar, eksik süre null; etkin süre ölçülmüş varsa odur', () => {
    assert.equal(teorikSure(30, 2.5, 100), 280);
    assert.equal(teorikSure(null, 2.5, 100), null);
    assert.equal(teorikSure(30, null, 100), null);
    assert.equal(etkinSure(280, 250), 250);
    assert.equal(etkinSure(280, null), 280);
    assert.equal(etkinSure(null, null), null);
  });

  test('RT-35, RT-36: akışlı adım teslim edilen sağlam adetten fazlasını işleyemez; devir adedi birikince başlar', () => {
    assert.equal(akisliIslenebilirAdet(40, 25), 15);
    assert.equal(akisliIslenebilirAdet(40, 40), 0);
    assert.equal(akisliIslenebilirAdet(10, 25), 0);
    assert.equal(akisliBaslayabilirMi(9, 10), false);
    assert.equal(akisliBaslayabilirMi(10, 10), true);
  });

  test('RT-41: rotanın toplam teorik süresi bütün adımların süresi bilinince toplanır; en uzun adım bilinenlerden seçilir', () => {
    assert.deepEqual(rotaOzeti([{ opNo: 10, sure: 30 }, { opNo: 20, sure: 50 }]), { toplam: 80, enUzunOpNo: 20 });
    assert.deepEqual(rotaOzeti([{ opNo: 10, sure: 30 }, { opNo: 20, sure: null }]), { toplam: null, enUzunOpNo: 10 });
    assert.deepEqual(rotaOzeti([]), { toplam: null, enUzunOpNo: null });
  });

  test('ondalık metin sondaki sıfırları atar', () => {
    assert.equal(ondalikMetin(2), '2');
    assert.equal(ondalikMetin(1.25), '1.25');
    assert.equal(ondalikMetin(1 / 3), '0.3333');
  });
});

describe('çok seviyeli reçete', () => {
  test('RT-56: doğrudan ve dolaylı döngü bulunur; döngüsüz ağaçta null', () => {
    assert.deepEqual(donguBul(1, new Map([[1, [2]], [2, [3]], [3, [1]]])), [1, 2, 3, 1]);
    assert.deepEqual(donguBul(1, new Map([[1, [1]]])), [1, 1]);
    assert.equal(donguBul(1, new Map([[1, [2, 3]], [2, [3]], [3, []]])), null);
    assert.deepEqual(donguBul(1, new Map([[1, [2]], [2, [3]], [3, [2]]])), [2, 3, 2]);
  });

  test('RT-57: yürürlükte rotası olmayan bileşen mamuller bulunur', () => {
    assert.deepEqual(rotasizMamuller([5, 6, 5, 7], new Set([6])), [5, 7]);
    assert.deepEqual(rotasizMamuller([], new Set()), []);
  });

  test('RT-58: ağaç üstten aşağı açılır: alt ürün ihtiyacı fire paylı adım miktarı x birim miktar x (1 + fire); toplamlar yalnız açılmayanlar', () => {
    // Kök 1: OP 10 (fire payı %20) 2 adet alt mamul 2 (fire %10) ve 3 kg hammadde 4 tüketir.
    // Alt mamul 2: OP 10 0,5 kg hammadde 4 (fire %0) ve 1 adet sarf 5 (fire %0).
    const rotalar = new Map<number, AgacRotasi>([
      [1, { revizyonId: 11, adimlar: [{ opNo: 10, firePayiYuzde: 20, bilesenler: [{ malzemeId: 2, miktar: 2, fireYuzde: 10 }, { malzemeId: 4, miktar: 3, fireYuzde: 0 }] }] }],
      [2, { revizyonId: 12, adimlar: [{ opNo: 10, firePayiYuzde: 0, bilesenler: [{ malzemeId: 4, miktar: 0.5, fireYuzde: 0 }, { malzemeId: 5, miktar: 1, fireYuzde: 0 }] }] }],
    ]);
    const { dugumler, toplamlar } = agaciAc(1, 8, rotalar, 12);
    // 8 / 0,8 = 10 adım miktarı; alt mamul 10 x 2 x 1,1 = 22; hammadde 10 x 3 = 30; alt mamulden 22 x 0,5 = 11 hammadde, 22 sarf.
    assert.deepEqual(dugumler.map((d) => [d.derinlik, d.ust, d.malzemeId, Math.round(d.toplamMiktar * 1000) / 1000, d.revizyonId]), [
      [1, null, 2, 22, 12], [2, 0, 4, 11, null], [2, 0, 5, 22, null], [1, null, 4, 30, null],
    ]);
    assert.equal(Math.round((toplamlar.get(4) ?? 0) * 1000) / 1000, 41);
    assert.equal(toplamlar.get(5), 22);
    assert.equal(toplamlar.has(2), false);
  });

  test('RT-58: döngülü bozuk veride ağaç sonsuza gitmez, döngü düğümü açılmaz', () => {
    const rotalar = new Map<number, AgacRotasi>([
      [1, { revizyonId: 11, adimlar: [{ opNo: 10, firePayiYuzde: 0, bilesenler: [{ malzemeId: 2, miktar: 1, fireYuzde: 0 }] }] }],
      [2, { revizyonId: 12, adimlar: [{ opNo: 10, firePayiYuzde: 0, bilesenler: [{ malzemeId: 1, miktar: 1, fireYuzde: 0 }] }] }],
    ]);
    const { dugumler } = agaciAc(1, 1, rotalar, 12);
    assert.deepEqual(dugumler.map((d) => [d.malzemeId, d.revizyonId]), [[2, 12], [1, null]]);
  });
});

describe('fark', () => {
  const temel: FarkAdimi = {
    opNo: 10, sira: 1, ad: 'Tornalama', operasyonTipi: 'Üretim', kaynak: 'M-01', ayarSuresiDk: '30', birimSureDk: '2', islemSuresiDk: null,
    degisimSuresiDk: null, terminGun: null,
    bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: '0', bilesenler: [{ ad: 'HM-1', miktar: '1' }],
  };
  test('RT-30: adımlar OP numarasıyla eşlenir; eklenen, çıkarılan, sıra ve alan değişiklikleri yazılır', () => {
    const yeni = [{ ...temel, opNo: 20, sira: 1, ad: 'Frezeleme' }, { ...temel, sira: 2, birimSureDk: '2.5' }];
    assert.deepEqual(revizyonFarki([temel], yeni), ['OP 20 eklendi: Frezeleme', 'OP 10 birim süre: 2 -> 2.5']);
    assert.deepEqual(revizyonFarki([temel, { ...temel, opNo: 20, ad: 'X' }], [{ ...temel, opNo: 20, ad: 'X' }, temel]), ['Adım sırası değişti']);
    // 3814 a: çevrimde parça farkı; alanı taşımayan eski adım 1 sayılır.
    assert.deepEqual(revizyonFarki([temel], [{ ...temel, cevrimdeParca: 4 }]), ['OP 10 çevrimde parça: 1 -> 4']);
    assert.deepEqual(revizyonFarki([temel], [{ ...temel, cevrimdeParca: 1 }]), []);
    // 4366 a: bekleme farkı; metin ve sayı aynı değerdir, boş "yok".
    assert.deepEqual(revizyonFarki([temel], [{ ...temel, beklemeDk: 360 }]), ['OP 10 bekleme (dk): yok -> 360']);
    assert.deepEqual(revizyonFarki([{ ...temel, beklemeDk: '360.0000' }], [{ ...temel, beklemeDk: 360 }]), []);
    assert.deepEqual(revizyonFarki([temel], []), ['OP 10 çıkarıldı: Tornalama']);
  });
  test('3250-2 R4: adımlar operasyon kimliğiyle eşlenir; araya ekleme sonrakilerin numarasını kaydırır ama onları değişmiş göstermez', () => {
    const a = { ...temel, kimlik: 1 };
    const b = { ...temel, kimlik: 2, opNo: 20, ad: 'Frezeleme' };
    const yeni = [{ ...temel, kimlik: 3, ad: 'Çapak' }, { ...a, opNo: 20 }, { ...b, opNo: 30, birimSureDk: '3' }];
    assert.deepEqual(revizyonFarki([a, b], yeni), ['OP 10 eklendi: Çapak', 'OP 30 birim süre: 2 -> 3']);
    assert.deepEqual(revizyonFarki([a, b], [{ ...b, opNo: 10 }, { ...a, opNo: 20 }]), ['Adım sırası değişti']);
  });
  test('RT-30: işlem ve değişim ayrımı farkta görünür', () => {
    assert.deepEqual(revizyonFarki([temel], [{ ...temel, islemSuresiDk: '1.6', degisimSuresiDk: '0.4' }]), [
      'OP 10 işlem süresi: yok -> 1.6', 'OP 10 değişim süresi: yok -> 0.4',
    ]);
  });
});

describe('süre ayrımı ve gerçekleşen süre', () => {
  test('RT-70: işlem ve değişim girilince birim süre toplamdır; birim süre de gelirse toplamla aynı olmalı', () => {
    assert.deepEqual(sureAyrimi({ birimSureDk: null, islemSuresiDk: 1.6, degisimSuresiDk: 0.4 }), { birimSureDk: 2 });
    assert.deepEqual(sureAyrimi({ birimSureDk: 2, islemSuresiDk: 1.6, degisimSuresiDk: 0.4 }), { birimSureDk: 2 });
    // Ondalık toplam dört basamakta tam: 0.1 + 0.2 kayan noktada 0.30000000000000004'tür.
    assert.deepEqual(sureAyrimi({ birimSureDk: 0.3, islemSuresiDk: 0.1, degisimSuresiDk: 0.2 }), { birimSureDk: 0.3 });
    assert.deepEqual(sureAyrimi({ birimSureDk: 2, islemSuresiDk: 2, degisimSuresiDk: null }), { birimSureDk: 2 });
    assert.deepEqual(sureAyrimi({ birimSureDk: 3, islemSuresiDk: null, degisimSuresiDk: null }), { birimSureDk: 3 });
    assert.deepEqual(sureAyrimi({ birimSureDk: 3, islemSuresiDk: 1.6, degisimSuresiDk: 0.4 }), { ileti: 'Birim süre işlem ve değişim süresinin toplamıdır.', alan: 'birimSureDk' });
    assert.deepEqual(sureAyrimi({ birimSureDk: 2, islemSuresiDk: null, degisimSuresiDk: 0.4 }), { ileti: 'Değişim süresi işlem süresiyle birlikte girilir.', alan: 'islemSuresiDk' });
  });
  test('RT-70: taslakta adım ve aday süreleri ayrılır; fason adımda işlem ve değişim girilmez', () => {
    const k = { tur: 'makine' as const, id: 1 };
    const sonuc = taslakSureleri([{ kaynak: k, birimSureDk: null, islemSuresiDk: 1, degisimSuresiDk: 0.5, adaylar: [{ kaynak: { tur: 'makine', id: 2 }, birimSureDk: null, islemSuresiDk: 2, degisimSuresiDk: 1 }] }]);
    assert.ok('adimlar' in sonuc);
    assert.equal(sonuc.adimlar[0]?.birimSureDk, 1.5);
    assert.equal(sonuc.adimlar[0]?.adaylar[0]?.birimSureDk, 3);
    const aday = taslakSureleri([{ kaynak: k, birimSureDk: 1, islemSuresiDk: null, degisimSuresiDk: null, adaylar: [{ kaynak: { tur: 'makine', id: 2 }, birimSureDk: 5, islemSuresiDk: 2, degisimSuresiDk: 1 }] }]);
    assert.deepEqual(aday, { hata: { alan: 'adimlar.0.adaylar.0.birimSureDk', ileti: 'Birim süre işlem ve değişim süresinin toplamıdır.' } });
    const fason = taslakSureleri([{ kaynak: { tur: 'fason', id: 3 }, birimSureDk: null, islemSuresiDk: 1, degisimSuresiDk: null, adaylar: [] }]);
    assert.deepEqual(fason, { hata: { alan: 'adimlar.0.islemSuresiDk', ileti: 'Fason adımda işlem ve değişim süresi girilmez; termin günü girilir.' } });
  });
  test('RT-71: ayrılmamış adımda işlem bugünkü çevrimdir, değişim boştur; ayrılmış adım olduğu gibi kalır', () => {
    assert.deepEqual(teorikAyrim('2.5', null, null), { islem: '2.5', degisim: null });
    assert.deepEqual(teorikAyrim('2.5', '2', '0.5'), { islem: '2', degisim: '0.5' });
    assert.deepEqual(teorikAyrim(null, null, null), { islem: null, degisim: null });
  });
  test('RT-72: değişim oranı değişim / işlem x 100; işlem ya da değişim yoksa ya da işlem 0 ise null', () => {
    assert.equal(degisimOrani(2, 0.5), 25);
    assert.equal(degisimOrani(2, 0), 0);
    assert.equal(degisimOrani(2, null), null);
    assert.equal(degisimOrani(null, 0.5), null);
    assert.equal(degisimOrani(0, 0.5), null);
  });
  const satir = (p: Partial<GerceklesenSatiri> & Pick<GerceklesenSatiri, 'id'>): GerceklesenSatiri => ({ tur: 'islem', makineId: null, sureDk: 1, kaynak: 'elle', ...p });
  test('RT-74: plan yalnız teorik süreyle çalışır; birim süre işlem + değişimdir, işlem yoksa birim süre yoktur', () => {
    assert.deepEqual(etkinAdimSuresi({ hazirlikDk: 30, islemDk: 2, degisimDk: 0.5 }), { ayarSuresiDk: 30, birimSureDk: 2.5, islemSuresiDk: 2, degisimSuresiDk: 0.5 });
    assert.equal(etkinAdimSuresi({ hazirlikDk: 30, islemDk: 2, degisimDk: null }).birimSureDk, 2);
    assert.equal(etkinAdimSuresi({ hazirlikDk: null, islemDk: null, degisimDk: 0.5 }).birimSureDk, null);
  });
  test('RT-75: ölçülen işlem (birim) süresi sıfır olamaz; hazırlık ve değişim sıfır, boş süre geçer', () => {
    assert.equal(gerceklesenDenetle('islem', 0), 'Gerçekleşen işlem süresi sıfırdan büyük olmalı.');
    assert.equal(gerceklesenDenetle('islem', 1.2), null);
    assert.equal(gerceklesenDenetle('islem', null), null);
    assert.equal(gerceklesenDenetle('hazirlik', 0), null);
    assert.equal(gerceklesenDenetle('degisim', 0), null);
  });
  test('RT-76: terminal ölçümü net birim süredir (değişim dahil); ölçülmeyen ya da sıfır süre ölçüm değildir', () => {
    assert.deepEqual(terminalOlcumleri({ hazirlikDk: 20, netBirimDk: 3 }), { hazirlik: 20, islem: 3 });
    assert.deepEqual(terminalOlcumleri({ hazirlikDk: 0, netBirimDk: 0.3 }), { hazirlik: 0, islem: 0.3 });
    assert.deepEqual(terminalOlcumleri({ hazirlikDk: null, netBirimDk: null }), { hazirlik: null, islem: null });
    assert.equal(terminalOlcumleri({ hazirlikDk: null, netBirimDk: 0 }).islem, null);
  });
  test('RT-83 (2567): terminal ölçümü adayı bitmiş, kaynaklı, fason olmayan iş emridir; ek adım ayrı döner; atlanan tür nedeniyle döner', () => {
    const ie = (id: number, opNo: number, durum: string, kaynak: string | null) => ({ id, opNo, durum, kaynak: kaynak === null ? null : { tur: kaynak }, istasyon: null });
    const { rotada, rotadaYok } = terminalOlcumAdaylari(
      [ie(1, 10, 'tamam', 'makine'), ie(2, 20, 'tamam', 'kisi'), ie(3, 30, 'tamam', 'fason'), ie(4, 40, 'devam', 'makine'), ie(5, 50, 'tamam', null), ie(6, 99, 'tamam', 'makine')],
      new Set([10, 20, 30, 40, 50]),
    );
    assert.deepEqual(rotada.map((i) => i.id), [1, 2]);
    assert.deepEqual(rotadaYok.map((i) => i.id), [6]);
    assert.deepEqual(terminalOlcumKarari({ hazirlik: 20, islem: 3 }, true), { yazilacak: [{ tur: 'hazirlik', sureDk: 20 }, { tur: 'islem', sureDk: 3 }], atlananlar: [] });
    assert.deepEqual(terminalOlcumKarari({ hazirlik: 0, islem: null }, false), { yazilacak: [{ tur: 'hazirlik', sureDk: 0 }], atlananlar: ['sayim-yok'] });
    assert.deepEqual(terminalOlcumKarari({ hazirlik: null, islem: null }, true), { yazilacak: [], atlananlar: ['ayar-yok', 'saglam-yok'] });
  });
  test('4493: yalnız istasyona verilen biten iş de ölçüm adayıdır; makinesi atanan, yoksa kullanılan tek makine, yoksa boştur', () => {
    const ie = (id: number, opNo: number, kaynak: string | null, istasyon: number | null, durum = 'tamam') =>
      ({ id, opNo, durum, kaynak: kaynak === null ? null : { tur: kaynak }, istasyon: istasyon === null ? null : { id: istasyon } });
    const { rotada, rotadaYok } = terminalOlcumAdaylari(
      [ie(1, 10, null, 5), ie(2, 20, null, null), ie(3, 30, 'fason', null), ie(4, 40, null, 5, 'devam'), ie(5, 50, 'kisi', 5), ie(6, 99, null, 5)],
      new Set([10, 20, 30, 40, 50]),
    );
    assert.deepEqual(rotada.map((i) => i.id), [1, 5], 'istasyonlu iş aday; ne kaynak ne istasyon, fason ve bitmemiş iş aday değil');
    assert.deepEqual(rotadaYok.map((i) => i.id), [6], 'rotada olmayan istasyon adımı ayrı döner');
    assert.equal(olcumMakinesi({ tur: 'makine', id: 7 }, [8]), 7, 'atanan makine kullanılandan önce gelir');
    assert.equal(olcumMakinesi({ tur: 'kisi', id: 3 }, [8]), null, 'kişili iş bugünkü gibi makinesiz');
    assert.equal(olcumMakinesi({ tur: 'fason', id: 4 }, []), null);
    assert.equal(olcumMakinesi(null, [8]), 8, 'tek makineyle çalışılan atamasız iş o makineye');
    assert.equal(olcumMakinesi(null, [8, 8]), 8);
    assert.equal(olcumMakinesi(null, [8, 9]), null, 'iki makine: makinesiz');
    assert.equal(olcumMakinesi(null, []), null, 'kullanım yok: makinesiz');
  });
  test('RT-73: bekleyen ölçüm son boşaltmadan sonraki son dolu elle ya da terminal satırıdır; makinesiz görünüm her makineninkini gösterir', () => {
    const t = (id: number, p: Partial<GerceklesenSatiri> = {}) => satir({ id, kaynak: 'terminal', ...p });
    const bos = (id: number, p: Partial<GerceklesenSatiri> = {}) => satir({ id, sureDk: null, ...p });
    assert.equal(bekleyenOlcum([t(1), t(2, { sureDk: 4 })], null).islem?.id, 2);
    assert.equal(bekleyenOlcum([t(1), satir({ id: 2 })], null).islem?.id, 2, 'elle ölçüm de ölçümdür');
    assert.equal(bekleyenOlcum([t(1), satir({ id: 2, kaynak: 'kabul' })], null).islem?.id, 1, 'kabul ölçümü kapatmaz; boşaltma yürürlükte');
    assert.equal(bekleyenOlcum([t(1), bos(2)], null).islem, null);
    assert.equal(bekleyenOlcum([bos(1), t(2)], null).islem?.id, 2);
    assert.equal(bekleyenOlcum([t(1, { tur: 'hazirlik' })], null).islem, null);
    const makineli = [t(1, { makineId: 7 }), t(2, { makineId: 8 })];
    assert.equal(bekleyenOlcum(makineli, null).islem?.id, 2);
    assert.equal(bekleyenOlcum(makineli, 7).islem?.id, 1);
    assert.equal(bekleyenOlcum([t(1)], 7).islem?.id, 1);
    // Makineye özgü kapatma makinesiz görünümün ölçümünü kapatmaz; makinesiz kapatma makine görünümününkini de kapatır.
    assert.equal(bekleyenOlcum([t(1, { makineId: 7 }), bos(2, { makineId: 7 })], null).islem?.id, 1);
    assert.equal(bekleyenOlcum([t(1, { makineId: 7 }), bos(2, { makineId: 7 })], 7).islem, null);
    assert.equal(bekleyenOlcum([t(1, { makineId: 7 }), bos(2)], 7).islem, null);
    assert.equal(bekleyenOlcum([t(1, { makineId: 7 }), bos(2, { makineId: 8 })], 7).islem?.id, 1);
  });
  test('RT-77: yalnız bu adımın bu türdeki ölçümü kabul edilir; makineye özgü kabul başka makinenin ölçümünü almaz', () => {
    const hedef = { malzemeId: 1, operasyonId: 10, tur: 'islem' as const, makineId: null };
    const olcum = { malzemeId: 1, operasyonId: 10, tur: 'islem' as const, makineId: 7, kaynak: 'terminal' as const, sureDk: 3 };
    assert.equal(kabulDenetle(olcum, hedef), null);
    assert.equal(kabulDenetle({ ...olcum, kaynak: 'elle' }, hedef), null);
    assert.equal(kabulDenetle(olcum, { ...hedef, makineId: 7 }), null);
    assert.equal(kabulDenetle({ ...olcum, makineId: null }, { ...hedef, makineId: 7 }), null);
    assert.equal(kabulDenetle(olcum, { ...hedef, makineId: 8 }), 'Ölçüm başka makinenin.');
    assert.equal(kabulDenetle({ ...olcum, kaynak: 'kabul' }, hedef), 'Yalnız ölçülmüş süre kabul edilir.');
    assert.equal(kabulDenetle({ ...olcum, kaynak: 'elle', sureDk: null }, hedef), 'Yalnız ölçülmüş süre kabul edilir.');
    for (const fark of [{ malzemeId: 2 }, { operasyonId: 20 }, { tur: 'hazirlik' as const }]) {
      assert.equal(kabulDenetle({ ...olcum, ...fark }, hedef), 'Ölçüm bu adımın bu süresine ait değil.');
    }
  });
  test('RT-78: kabul hazırlığı ayar süresine yazar; işlem ölçümü birim süredir, değişim korunur; değişim ölçümü birimi değiştirir', () => {
    const ayrik = { ayarSuresiDk: 30, birimSureDk: 2.5, islemSuresiDk: 2, degisimSuresiDk: 0.5 };
    assert.deepEqual(kabulSureleri(ayrik, 'hazirlik', 20), { ...ayrik, ayarSuresiDk: 20 });
    assert.deepEqual(kabulSureleri(ayrik, 'islem', 3), { ...ayrik, birimSureDk: 3, islemSuresiDk: 2.5 });
    assert.deepEqual(kabulSureleri(ayrik, 'degisim', 0.3), { ...ayrik, birimSureDk: 2.3, degisimSuresiDk: 0.3 });
    assert.deepEqual(kabulSureleri(ayrik, 'islem', 0.5), { ileti: 'Ölçülen birim süre değişim süresinden uzun olmalı.' });
    const ayrilmamis = { ayarSuresiDk: 30, birimSureDk: 2.5, islemSuresiDk: null, degisimSuresiDk: null };
    assert.deepEqual(kabulSureleri(ayrilmamis, 'islem', 3), { ...ayrilmamis, birimSureDk: 3 });
    assert.deepEqual(kabulSureleri(ayrilmamis, 'degisim', 0.5), { ...ayrilmamis, islemSuresiDk: 2.5, degisimSuresiDk: 0.5, birimSureDk: 3 });
    assert.deepEqual(kabulSureleri({ ...ayrilmamis, birimSureDk: null }, 'degisim', 0.5), { ileti: 'Birim süresi olmayan adıma değişim süresi yazılmaz.' });
  });
  test('RT-79: yürürlüğe giren revizyonda teorik süresi değişen türler boşaltılır; yeni adımda dolu her tür değişmiş sayılır', () => {
    const eski = { ayarSuresiDk: 30, birimSureDk: 2.5, islemSuresiDk: 2, degisimSuresiDk: 0.5 };
    assert.deepEqual(degisenTurler(eski, eski), []);
    assert.deepEqual(degisenTurler(eski, { ...eski, ayarSuresiDk: 20 }), ['hazirlik']);
    assert.deepEqual(degisenTurler(eski, { ...eski, birimSureDk: 3, islemSuresiDk: 2.5 }), ['islem']);
    assert.deepEqual(degisenTurler(eski, { ...eski, birimSureDk: 2.3, degisimSuresiDk: 0.3 }), ['islem', 'degisim']);
    assert.deepEqual(degisenTurler(null, { ayarSuresiDk: 10, birimSureDk: 2, islemSuresiDk: null, degisimSuresiDk: null }), ['hazirlik', 'islem']);
  });
});

describe('emre kopya', () => {
  test('RT-66, RT-67: yalnız yürürlükteki ve adımlı rota emre gider; talimatın boş olmayan her satırı kontrol maddesidir, uzun satır bölünür', () => {
    assert.equal(emreKopyalanabilirMi({ durum: 'yururlukte', adimSayisi: 2 }), null);
    assert.match(emreKopyalanabilirMi({ durum: 'onayli', adimSayisi: 2 }) ?? '', /yürürlükteki/);
    assert.match(emreKopyalanabilirMi({ durum: 'yururlukte', adimSayisi: 0 }) ?? '', /Adımı olmayan/);
    assert.deepEqual(kontrolListesi('Bir\n\n  İki  \r\nÜç').map((m) => m.ad), ['Bir', 'İki', 'Üç']);
    assert.deepEqual(kontrolListesi(null), []);
    assert.deepEqual(kontrolListesi('x'.repeat(130)).map((m) => m.ad.length), [120, 10]);
  });
});

describe('kaynak', () => {
  test('kişinin istasyonu en büyük yüzdeli atamadır; eşitlikte küçük istasyon kimliği; atamasız kişi yoktur', () => {
    const m = kisiIstasyonlari([
      { kisiId: 1, istasyonId: 5, yuzde: '40.00' },
      { kisiId: 1, istasyonId: 3, yuzde: '60.00' },
      { kisiId: 2, istasyonId: 9, yuzde: '50.00' },
      { kisiId: 2, istasyonId: 4, yuzde: '50.00' },
    ]);
    assert.equal(m.get(1), 3);
    assert.equal(m.get(2), 4);
    assert.equal(m.has(3), false);
  });
});

describe('karttan taslak (#688)', () => {
  const tipler = [{ id: 1, kod: 'uretim', ad: 'Üretim', aktif: true }, { id: 2, kod: 'CNC', ad: 'CNC tezgahı', aktif: true }, { id: 3, kod: 'kalite', ad: 'Kalite', aktif: false }];
  test('kod aktif tipe eşlenir; adsız satır tipin adını alır; eşleşmeyen ve pasif tipli satır varsayılan tiple kalır ve işaretlenir; sıra kart numarasıyla', () => {
    assert.deepEqual(karttanAdimlar([
      { no: 30, kod: 'kalite', ad: 'Son kontrol' },
      { no: 10, kod: ' cnc ', ad: 'Torna' },
      { no: 15, kod: 'CNC', ad: null },
      { no: 20, kod: 'yok', ad: null },
    ], tipler, 1), [
      { opNo: 10, operasyonTipiId: 2, ad: 'Torna', eslesti: true },
      { opNo: 15, operasyonTipiId: 2, ad: 'CNC tezgahı', eslesti: true },
      { opNo: 20, operasyonTipiId: 1, ad: 'yok', eslesti: false },
      { opNo: 30, operasyonTipiId: 1, ad: 'Son kontrol', eslesti: false },
    ]);
  });
  test('kart numarası yinelenir ya da geçersizse OP numarası taslağa bırakılır', () => {
    const yinelenen = karttanAdimlar([{ no: 10, kod: 'uretim', ad: 'A' }, { no: 10, kod: 'uretim', ad: 'B' }], tipler, 1);
    assert.deepEqual(yinelenen.map((a) => a.opNo), [null, null]);
    assert.deepEqual(karttanAdimlar([{ no: 0, kod: 'uretim', ad: 'A' }], tipler, 1).map((a) => a.opNo), [null]);
    assert.deepEqual(karttanAdimlar([], tipler, 1), []);
  });
});

describe('işlem şartnamesi kuralları (971 a)', () => {
  const alan = (p: Partial<SartnameAlani> & Pick<SartnameAlani, 'anahtar' | 'tur'>): SartnameAlani => ({
    ad: p.anahtar, secenekler: null, varsayilan: null, zorunlu: false, adimdaDegisir: true, ...p,
  });
  const secim = alan({ anahtar: 'sinif', tur: 'secim', secenekler: ['A', 'B'], varsayilan: 'A' });

  test('değer alanın türüne uyar; null her türde geçer', () => {
    assert.equal(degerHatasi(alan({ anahtar: 'x', tur: 'sayi' }), 3), null);
    assert.match(degerHatasi(alan({ anahtar: 'x', tur: 'sayi' }), '3') ?? '', /sayı/);
    assert.equal(degerHatasi(alan({ anahtar: 'x', tur: 'aralik' }), [1, 2]), null);
    assert.match(degerHatasi(alan({ anahtar: 'x', tur: 'aralik' }), [2, 1]) ?? '', /alt değer/);
    assert.equal(degerHatasi(secim, 'B'), null);
    assert.match(degerHatasi(secim, 'C') ?? '', /seçenek/);
    assert.equal(degerHatasi({ ...secim, tur: 'coklu' }, ['A', 'B']), null);
    assert.match(degerHatasi({ ...secim, tur: 'coklu' }, ['A', 'A']) ?? '', /iki kez/);
    assert.match(degerHatasi(alan({ anahtar: 'x', tur: 'metin' }), '  ') ?? '', /metin/);
    assert.match(degerHatasi(alan({ anahtar: 'x', tur: 'evet' }), 1) ?? '', /evet/);
    for (const tur of ['sayi', 'aralik', 'secim', 'coklu', 'metin', 'evet'] as const) assert.equal(degerHatasi(alan({ anahtar: 'x', tur }), null), null);
  });

  test('adım yalnız adımda değişen alana değer verir; çözülmüş değerde sabit alan şablondan, boş ya da türü tutmayan adım değeri varsayılandan gelir', () => {
    const alanlar = [secim, alan({ anahtar: 'crvi', tur: 'evet', varsayilan: true, adimdaDegisir: false }), alan({ anahtar: 'renk', tur: 'metin', zorunlu: true })];
    assert.match(adimDegerleriDenetle(alanlar, { crvi: false }) ?? '', /sabittir/);
    assert.match(adimDegerleriDenetle(alanlar, { yok: 1 }) ?? '', /böyle bir alan yok/);
    assert.equal(adimDegerleriDenetle(alanlar, { sinif: 'B', renk: null }), null);
    assert.deepEqual(cozulmusDegerler(alanlar, { sinif: 'C', renk: 'Kırmızı', crvi: false }), { sinif: 'A', crvi: true, renk: 'Kırmızı' });
    assert.deepEqual(eksikZorunlular(alanlar, cozulmusDegerler(alanlar, { renk: '' })), ['renk']);
    assert.deepEqual(eksikZorunlular([alan({ anahtar: 'k', tur: 'coklu', secenekler: ['A'], varsayilan: [], zorunlu: true })], { k: [] }), ['k'], 'boş çoklu seçim değer sayılmaz');
  });

  test('şablon: seçenek yalnız seçimli türde, yinelenen anahtar ve atıf yok; sabit zorunlu alan değersizse yayın eksiği', () => {
    const b = (p: Partial<SartnameAlani> & Pick<SartnameAlani, 'anahtar' | 'tur'>) => ({ ...alan(p), birim: null });
    assert.equal(sartnameSablonuDenetle([b({ anahtar: 'a', tur: 'secim', secenekler: ['X'] })], [{ standartId: 1, rol: 'yontem' }, { standartId: 1, rol: 'kabul' }]), null);
    assert.equal(sartnameSablonuDenetle([b({ anahtar: 'a', tur: 'sayi', secenekler: ['X'] })], [])?.alan, 'parametreler.0.secenekler');
    assert.equal(sartnameSablonuDenetle([b({ anahtar: 'a', tur: 'secim', secenekler: ['X', 'X'] })], [])?.alan, 'parametreler.0.secenekler');
    assert.equal(sartnameSablonuDenetle([b({ anahtar: 'a', tur: 'sayi' }), b({ anahtar: 'a', tur: 'sayi' })], [])?.alan, 'parametreler.1.anahtar');
    assert.equal(sartnameSablonuDenetle([], [{ standartId: 1, rol: 'yontem' }, { standartId: 1, rol: 'yontem' }])?.alan, 'atiflar.1');
    assert.match(yayinEksigi([alan({ anahtar: 's', tur: 'metin', zorunlu: true, adimdaDegisir: false })]) ?? '', /s$/);
    assert.equal(yayinEksigi([alan({ anahtar: 's', tur: 'metin', zorunlu: true, adimdaDegisir: true })]), null, 'adımda değişen zorunlu alanı adım doldurur');
  });

  test('972 a: fason adım fason ya da ikisi, iç adım iç ya da ikisi kapsamlı şartname alır; onay engeli ilk sorunu adım numarasıyla söyler', () => {
    assert.deepEqual([kapsamUyarMi('fason', true), kapsamUyarMi('ic', true), kapsamUyarMi('ikisi', true)], [true, false, true]);
    assert.deepEqual([kapsamUyarMi('fason', false), kapsamUyarMi('ic', false), kapsamUyarMi('ikisi', false)], [false, true, true]);
    const tamam = { opNo: 10, kod: 'X', aktif: true, yururlukteVar: true, kapsamUyar: true, eksikler: [] };
    assert.equal(sartnameOnayEngeli([tamam]), null);
    assert.match(sartnameOnayEngeli([tamam, { ...tamam, opNo: 20, eksikler: ['renk'] }]) ?? '', /^OP 20: X .*renk/);
    assert.match(sartnameOnayEngeli([{ ...tamam, aktif: false }]) ?? '', /kullanımda değil/);
    assert.match(sartnameOnayEngeli([{ ...tamam, yururlukteVar: false }]) ?? '', /yayınlanmış/);
    assert.match(sartnameOnayEngeli([{ ...tamam, kapsamUyar: false }]) ?? '', /kaynağına uymuyor/);
  });
});

describe('adım adım talimat (989 a, 993 a)', () => {
  const adim = { baslik: 'Ölç', metin: null, zorunlu: false, medya: [], asama: 'uretim', hedefSureDk: null } as const;
  test('zorunlu adım kontrol noktası ister; ölçüm sınırı ters olamaz; seçenekler büyük-küçük harf ayrımsız tekil', () => {
    assert.match(talimatAdimiHatasi({ ...adim, zorunlu: true, kontrol: { tur: 'yok' } }) ?? '', /zorunlu olamaz/);
    assert.match(talimatAdimiHatasi({ ...adim, kontrol: { tur: 'olcum', ad: 'Çap', alt: 5, ust: 4, birim: 'mm' } }) ?? '', /alt sınırı/);
    assert.equal(talimatAdimiHatasi({ ...adim, kontrol: { tur: 'olcum', ad: 'Çap', alt: null, ust: 4, birim: 'mm' } }), null);
    assert.match(talimatAdimiHatasi({ ...adim, kontrol: { tur: 'secim', secenekler: ['İyi', 'iyi'] } }) ?? '', /farklı/);
  });
  test('kontrol noktası tür ve ayar olarak ayrılır ve geri kurulur; bozuk ayar sınırsız okunur', () => {
    const k = { tur: 'olcum', ad: 'Çap', alt: 1, ust: 2, birim: 'mm' } as const;
    const { tur, ayar } = kontrolAyrisi(k);
    assert.deepEqual(kontrolKur(tur, ayar), k);
    assert.deepEqual(kontrolKur('olcum', { alt: 'x' }), { tur: 'olcum', ad: 'Ölçüm', alt: null, ust: null, birim: '' });
    assert.deepEqual(kontrolKur('bilinmeyen', {}), { tur: 'yok' });
  });
  test('sürüm metni başlıklardır; kontrol listesi açıklaması 300 karaktere kısalır; eski düz metin tek adımdır', () => {
    assert.equal(adimliTalimatMetni([{ baslik: 'A' }, { baslik: 'B' }]), 'A\nB');
    const l = adimliKontrolListesi([{ baslik: 'A', metin: 'x'.repeat(301), asama: 'on_hazirlik' }, { baslik: 'B', metin: null, asama: 'bitis', zorunlu: true }]);
    assert.equal(l[0]?.aciklama?.length, 300);
    assert.equal(l[1]?.aciklama, null);
    // 2098-1 a: aşama maddeyle emre gider.
    assert.deepEqual(l.map((x) => x.asama), ['on_hazirlik', 'bitis']);
    // 3338-4 a: zorunluluk da emre gider; verilmeyen zorunlu değildir.
    assert.deepEqual(l.map((x) => x.zorunlu), [false, true]);
    assert.deepEqual(eskiTalimatAdimi('\n  İlk satır \nİkinci'), { sira: 1, baslik: 'İlk satır', metin: '\n  İlk satır \nİkinci', kontrol: { tur: 'yok' }, zorunlu: false, medya: [], asama: 'uretim', hedefSureDk: null });
  });
});

describe('ek adımın şartnamesi (1034)', () => {
  const acik = { durum: 'basladi', arsiv: false };
  test('yalnız bekleyen rework, tamir ya da ek adıma sabitlenir; rota adımı, başlamış adım ve kapanmış emir reddedilir', () => {
    for (const tur of ['rework', 'tamir', 'ek']) assert.equal(ekAdimSartnameIhlali(acik, { tur, durum: 'bekliyor' }), null, tur);
    assert.equal(ekAdimSartnameIhlali({ durum: 'taslak', arsiv: false }, { tur: 'rework', durum: 'bekliyor' }), null);
    assert.equal(ekAdimSartnameIhlali(acik, { tur: 'rota', durum: 'bekliyor' }), EK_ADIM_SARTNAME_ROTA);
    assert.equal(ekAdimSartnameIhlali(acik, { tur: 'rework', durum: 'calisiyor' }), EK_ADIM_SARTNAME_BASLAMIS);
    assert.equal(ekAdimSartnameIhlali(acik, { tur: 'rework', durum: 'tamam' }), EK_ADIM_SARTNAME_BASLAMIS);
    for (const durum of ['bitti', 'iptal']) assert.equal(ekAdimSartnameIhlali({ durum, arsiv: false }, { tur: 'rework', durum: 'bekliyor' }), EK_ADIM_SARTNAME_KAPALI);
    assert.equal(ekAdimSartnameIhlali({ durum: 'planli', arsiv: true }, { tur: 'rework', durum: 'bekliyor' }), EK_ADIM_SARTNAME_KAPALI);
  });
});

describe('çok dallı rota (1248 a)', () => {
  test('girdi: dallı rotada öncülü olmayan adım girensiz olmaz; tek hatlı rotada bugünkü kural', () => {
    const g = (opNo: number, girenSayisi: number, dal: string | null, birlesen: string[] = []) => ({ opNo, bagimlilik: 'bekleyen' as const, girenSayisi, dal, birlesen });
    assert.equal(girdiEksigi([g(10, 1, 'A'), g(20, 0, 'B'), g(30, 0, null, ['A', 'B'])]), 'OP 20: hiçbir adımı beklemediği için giren seçilmeli.');
    assert.equal(girdiEksigi([g(10, 1, 'A'), g(20, 1, 'B'), g(30, 0, null, ['A', 'B'])]), null);
    assert.equal(girdiEksigi([{ opNo: 10, bagimlilik: 'bekleyen', girenSayisi: 1 }, { opNo: 20, bagimlilik: 'bekleyen', girenSayisi: 0 }]), null);
  });

  test('akış: dallı rotada adım öncüllerinin çıktısını tüketir', () => {
    const r = akisiCikar([
      { opNo: 10, bagimlilik: 'bekleyen', dal: 'A', birlesen: [] }, { opNo: 20, bagimlilik: 'bekleyen', dal: 'B', birlesen: [] },
      { opNo: 30, bagimlilik: 'bekleyen', dal: null, birlesen: ['A', 'B'] },
    ]);
    assert.deepEqual(r.map((x) => x.tuketir), [[], [], [10, 20]]);
    assert.deepEqual(r[2]?.cikti, { tur: 'urun' });
  });

  test('iş emri: dal başı bağımsız, öncüllü adım ilk öncülün türünü alır; tek hatlı rotada bağımlılık olduğu gibi kalır', () => {
    assert.deepEqual(isEmriBagimliligi({ bagimlilik: 'bekleyen', devirAdedi: null, dal: 'A', onculler: [] }), {
      bagimlilik: 'bagimsiz', devirAdedi: null, dal: 'A', onculler: [],
    });
    assert.deepEqual(isEmriBagimliligi({ bagimlilik: 'akisli', devirAdedi: 3, dal: null, onculler: [{ opNo: 10, tur: 'akisli', devirAdedi: 3 }] }), {
      bagimlilik: 'akisli', devirAdedi: 3, dal: null, onculler: [{ opNo: 10, tur: 'akisli', devirAdedi: 3 }],
    });
    assert.deepEqual(isEmriBagimliligi({ bagimlilik: 'bagimsiz', devirAdedi: null, dal: null, onculler: null }), {
      bagimlilik: 'bagimsiz', devirAdedi: null, dal: null, onculler: null,
    });
  });
});

describe('hazırlık bölümü (1310 a)', () => {
  test('toplam hazırlık ile ayarın toplamıdır; ayar kapalıyken ayar süresi yok sayılır; ikisi de boşsa toplam boştur', () => {
    assert.deepEqual(hazirlikBol({ ayarSuresiDk: 99, hazirlikDk: 10, ayar: true, ayarDk: 20 }, null), { hazirlikDk: 10, ayar: true, ayarDk: 20, toplam: 30 });
    assert.deepEqual(hazirlikBol({ ayarSuresiDk: 99, hazirlikDk: 10, ayar: false, ayarDk: 20 }, null), { hazirlikDk: 10, ayar: false, ayarDk: null, toplam: 10 });
    assert.deepEqual(hazirlikBol({ ayarSuresiDk: null, hazirlikDk: null, ayar: true, ayarDk: 15 }, null), { hazirlikDk: null, ayar: true, ayarDk: 15, toplam: 15 });
    assert.deepEqual(hazirlikBol({ ayarSuresiDk: 5, hazirlikDk: null, ayar: false }, null), { hazirlikDk: null, ayar: false, ayarDk: null, toplam: null });
  });

  test('yalnız toplamı yollayan eski istemci: toplam aynıysa bölüm kalır; değiştiyse işaret korunur, fark ayara ya da hazırlığa yazılır; kayıt yoksa göç kuralı', () => {
    const eski = { hazirlikDk: 10, ayar: true, ayarDk: 20, toplam: 30 };
    assert.deepEqual(hazirlikBol({ ayarSuresiDk: 30 }, eski), eski);
    assert.deepEqual(hazirlikBol({ ayarSuresiDk: 45 }, eski), { hazirlikDk: 10, ayar: true, ayarDk: 35, toplam: 45 });
    assert.deepEqual(hazirlikBol({ ayarSuresiDk: 4 }, eski), { hazirlikDk: 4, ayar: true, ayarDk: 0, toplam: 4 });
    assert.deepEqual(hazirlikBol({ ayarSuresiDk: 12 }, { hazirlikDk: 8, ayar: false, ayarDk: null, toplam: 8 }), { hazirlikDk: 12, ayar: false, ayarDk: null, toplam: 12 });
    assert.deepEqual(hazirlikBol({ ayarSuresiDk: null }, eski), { hazirlikDk: null, ayar: true, ayarDk: null, toplam: null });
    assert.deepEqual(hazirlikBol({ ayarSuresiDk: 25 }, null), { hazirlikDk: 0, ayar: true, ayarDk: 25, toplam: 25 });
    assert.deepEqual(hazirlikBol({ ayarSuresiDk: 0 }, null), { hazirlikDk: 0, ayar: false, ayarDk: null, toplam: 0 });
    assert.deepEqual(hazirlikBol({ ayarSuresiDk: null }, null), { hazirlikDk: null, ayar: false, ayarDk: null, toplam: null });
  });
});

describe('1476 patlamış rota ve çok katmanlı emir', () => {
  const rota = (revizyonId: number, adimlar: [number, [number, number][]][]): PatlatmaRotasi => ({
    revizyonId, adimlar: adimlar.map(([opNo, b], i) => ({ id: revizyonId * 100 + i, opNo, sira: i + 1, bilesenler: b.map(([malzemeId, miktar]) => ({ malzemeId, miktar })) })),
  });
  test('döngü, katman sınırı ve kök rotası olmayan patlatma reddedilir; rotası olmayan bileşen açılmaz', () => {
    assert.deepEqual(rotaPatlat(1, new Map()), { ileti: 'Kök ürünün rotası yok.' });
    const dongu = rotaPatlat(1, new Map([[1, rota(10, [[10, [[2, 1]]]])], [2, rota(20, [[10, [[1, 1]]]])]]));
    assert.ok('ileti' in dongu && /döngüsü/.test(dongu.ileti));
    assert.deepEqual('yol' in dongu ? dongu.yol : null, [1, 2, 1]);
    const zincir = new Map(Array.from({ length: PATLATMA_AZAMI_KATMAN + 2 }, (_, i) => [i + 1, rota(i + 1, [[10, [[i + 2, 1]]]])] as const));
    assert.ok('ileti' in rotaPatlat(1, zincir));
    const p = rotaPatlat(1, new Map([[1, rota(10, [[10, [[99, 5]]], [20, [[2, 2]]]])], [2, rota(20, [[10, []]])]]));
    assert.ok('satirlar' in p);
    assert.deepEqual(p.satirlar.map((x) => [x.sira, x.dugum, x.birimCarpani, x.tuketenOpNo]), [[1, '0.1', 2, 20], [2, '0', 1, null], [3, '0', 1, null]]);
    assert.equal(patlatmaOzeti(p.satirlar), '1:10,2:20');
  });
  // 4309: kök 1 > alt 2 (OP 10) ve 3 (OP 20) > 2'nin altı 4 > 4'ün altı 5; 99 rotasız satın alınan bileşen. Derinlik 3.
  const dortKat = () => new Map([
    [1, rota(10, [[10, [[2, 2], [99, 1]]], [20, [[3, 1]]]])],
    [2, rota(20, [[10, [[4, 3]]]])],
    [3, rota(30, [[10, []]])],
    [4, rota(40, [[10, [[5, 1]]]])],
    [5, rota(50, [[10, []]])],
  ]);
  const dugumler = (p: ReturnType<typeof rotaPatlat>) => ('satirlar' in p ? [...new Set(p.satirlar.map((x) => x.dugum))] : p.ileti);
  test('4309 seviye sınırı: seviye 1 yalnız ilk katı açar, alt parça tüketen adımın bileşeni kalır; sınırsız bugünkü patlatmadır', () => {
    const tum = rotaPatlat(1, dortKat());
    assert.ok('satirlar' in tum);
    assert.deepEqual(dugumler(tum), ['0.1.1.1', '0.1.1', '0.1', '0.2', '0']);
    assert.equal(tum.derinlik, 3);
    assert.deepEqual(tum.kesilenler, []);
    const s1 = rotaPatlat(1, dortKat(), 1);
    assert.ok('satirlar' in s1);
    assert.deepEqual(dugumler(s1), ['0.1', '0.2', '0']);
    assert.ok(s1.satirlar.every((x) => x.katman <= 1));
    assert.deepEqual(s1.satirlar.map((x) => x.sira), [1, 2, 3, 4]);
    assert.equal(s1.derinlik, 3);
    assert.deepEqual(s1.kesilenler, [{ dugum: '0.1.1', malzemeId: 4, tuketenDugum: '0.1', tuketenOpNo: 10 }]);
  });
  test('4309 seviye 2 ara kattır: 2. kat açık, 3. kat kesilir', () => {
    const s2 = rotaPatlat(1, dortKat(), 2);
    assert.ok('satirlar' in s2);
    assert.deepEqual(dugumler(s2), ['0.1.1', '0.1', '0.2', '0']);
    assert.deepEqual(s2.kesilenler, [{ dugum: '0.1.1.1', malzemeId: 5, tuketenDugum: '0.1.1', tuketenOpNo: 10 }]);
  });
  test('4309 derinliğe eşit ya da büyük sınır sınırsızla aynıdır; döngü ve katman iletisi sınırla da aynı', () => {
    const tum = rotaPatlat(1, dortKat());
    assert.deepEqual(rotaPatlat(1, dortKat(), 3), tum);
    assert.deepEqual(rotaPatlat(1, dortKat(), 5), tum);
    const donguluAgac = new Map([[1, rota(10, [[10, [[2, 1]]]])], [2, rota(20, [[10, [[3, 1]]]])], [3, rota(30, [[10, [[2, 1]]]])]]);
    const dongu = rotaPatlat(1, donguluAgac, 1);
    assert.ok('ileti' in dongu && /döngüsü/.test(dongu.ileti));
    assert.deepEqual('yol' in dongu ? dongu.yol : null, [1, 2, 3, 2]);
    const zincir = new Map(Array.from({ length: PATLATMA_AZAMI_KATMAN + 2 }, (_, i) => [i + 1, rota(i + 1, [[10, [[i + 2, 1]]]])] as const));
    const katman = rotaPatlat(1, zincir, 1);
    assert.ok('ileti' in katman && katman.ileti === `Reçete en çok ${String(PATLATMA_AZAMI_KATMAN)} katman açılır.`);
  });
  test('4309 kesilen yalnız rotası olan alt parçadır: rotasız bileşen hiçbir seviyede kesilenlerde yok', () => {
    const s1 = rotaPatlat(1, dortKat(), 1);
    assert.ok('satirlar' in s1);
    assert.ok(!s1.kesilenler.some((x) => x.malzemeId === 99));
    assert.ok(s1.kesilenler.some((x) => x.malzemeId === 4));
    const tek = rotaPatlat(99, new Map([[99, rota(90, [[10, [[98, 1]]]])]]), 1);
    assert.ok('satirlar' in tek);
    assert.equal(tek.derinlik, 0);
    assert.deepEqual(tek.kesilenler, []);
  });
  // 4309 D2: kesilen düğümler tam (sınırsız) patlatmadan, her katman; enUst tüketeni emirde kalan katmandır.
  const tamSatirlar = () => { const p = rotaPatlat(1, dortKat()); assert.ok('satirlar' in p); return p.satirlar; };
  test('4309 D2 kesilenDugumler: seviyenin altındaki her rotalı düğüm ağaç sırasıyla; derinlikte ya da altında boş; rotasız kesilmez', () => {
    const k1 = kesilenDugumler(tamSatirlar(), 1);
    assert.deepEqual(k1.map((x) => [x.dugum, x.katman, x.malzemeId, x.birimCarpani, x.tuketenDugum, x.tuketenOpNo, x.enUst]),
      [['0.1.1', 2, 4, 6, '0.1', 10, true], ['0.1.1.1', 3, 5, 6, '0.1.1', 10, false]]);
    assert.deepEqual(kesilenDugumler(tamSatirlar(), 2).map((x) => [x.dugum, x.enUst]), [['0.1.1.1', true]]);
    assert.deepEqual(kesilenDugumler(tamSatirlar(), 3), []);
    assert.deepEqual(kesilenDugumler(tamSatirlar(), 5), []);
    // T5: kesilecek katta yalnız rotasız bileşen var: düğüm yok, kesilen yok.
    const rotasiz = rotaPatlat(1, new Map([[1, rota(10, [[10, [[2, 1]]]])], [2, rota(20, [[10, [[98, 4]]]])]]));
    assert.ok('satirlar' in rotasiz);
    assert.deepEqual(kesilenDugumler(rotasiz.satirlar, 1), []);
  });
  test('4309 D2 ayriEmirDogrula: seviyesiz, tek katmanlı, kesilmeyen, rotasız ve stoktan altındaki düğüm reddedilir', () => {
    const t = (g: Partial<Parameters<typeof ayriEmirDogrula>[0]>) => ayriEmirDogrula({ cokKatmanli: true, seviye: 1, ayriEmirDugumleri: [], stoktan: [], satirlar: tamSatirlar(), ...g });
    assert.equal(t({ ayriEmirDugumleri: ['0.1.1', '0.1.1.1'] }), null);
    assert.equal(t({}), null);
    assert.equal(t({ seviye: null }), null);
    assert.equal(t({ seviye: null, ayriEmirDugumleri: ['0.1.1'] })?.ileti, AYRI_EMIR_SEVIYESIZ);
    assert.equal(t({ cokKatmanli: false, seviye: null, satirlar: null, ayriEmirDugumleri: ['0.1.1'] })?.ileti, AYRI_EMIR_SEVIYESIZ);
    assert.equal(t({ cokKatmanli: false, satirlar: null })?.ileti, SEVIYE_COK_KATMANSIZ);
    assert.match(t({ ayriEmirDugumleri: ['0.1'] })?.ileti ?? '', /seviyenin altında değil/);
    assert.match(t({ ayriEmirDugumleri: ['0.1.2'] })?.ileti ?? '', /rotası yok/);
    assert.match(t({ ayriEmirDugumleri: ['0.1.1.1'], stoktan: ['0.1.1'] })?.ileti ?? '', /stoktan/);
  });
  test('4309 D2 zincir kuralı ve alt emir adedi: en yakın seçili ata, yoksa ana emir; kesirli adet null', () => {
    assert.equal(besledigiDugum('0.1.1.1', ['0.1.1', '0.1.1.1']), '0.1.1');
    assert.equal(besledigiDugum('0.1.1.1', ['0.1.1.1']), null);
    assert.equal(besledigiDugum('0.1.1', ['0.1.1', '0.1.1.1']), null);
    assert.equal(besledigiDugum('0.1.10', ['0.1.1']), null);
    assert.equal(besledigiDugum('0.1.1.1.1', ['0.1', '0.1.1']), '0.1.1');
    assert.equal(altEmirAdedi(6, 4), 24);
    assert.equal(altEmirAdedi(0.5, 3), null);
    assert.equal(altEmirAdedi(0.5, 4), 2);
    assert.equal(altEmirAdedi(0.1, 30), 3);
  });
  test('4309 D2 kesilen en üst düğüm emre girmez, tüketen adımda bileşen kalır; stoktan listesine karışmaz', () => {
    const adim = (opNo: number, sira: number, bilesenler: { malzemeNo: number; miktar: string }[] = []) =>
      ({ sira, opNo, bagimlilik: 'bekleyen' as const, devirAdedi: null, dal: null, onculler: null, adetCarpani: null, bilesenler });
    const girdiler = new Map([
      ['0', [adim(10, 1, [{ malzemeNo: 2, miktar: '2' }]), adim(20, 2, [{ malzemeNo: 3, miktar: '1' }])]],
      ['0.1', [adim(10, 1, [{ malzemeNo: 4, miktar: '3' }])]], ['0.2', [adim(10, 1)]],
    ]);
    const c = cokKatmanaCevir(tamSatirlar(), girdiler, [], ['0.1.1']);
    assert.ok('girdiler' in c);
    assert.deepEqual([...new Set(c.girdiler.map((x) => x.dugum.ad))], ['0.1', '0.2', '0']);
    assert.deepEqual(c.girdiler.find((x) => x.dugum.ad === '0.1')?.bilesenler, [{ malzemeNo: 4, miktar: '3' }]);
    assert.match(String((cokKatmanaCevir(tamSatirlar(), girdiler, [], ['0.9']) as { ileti: string }).ileti), /patlatmada yok/);
  });
  test('çok katmana çevirme: kesirli ya da 1000 üstü düğüm adedi ve kök düğümü stoktan reddedilir; alt düğümsüz emir tek hatlı kalır', () => {
    const adim = (opNo: number, sira: number) => ({ sira, opNo, bagimlilik: 'bekleyen' as const, devirAdedi: null, dal: null, onculler: null, adetCarpani: null, bilesenler: [] });
    const p = rotaPatlat(1, new Map([[1, rota(10, [[10, [[2, 0.5]]]])], [2, rota(20, [[10, []]])]]));
    assert.ok('satirlar' in p);
    const girdiler = new Map([['0', [adim(10, 1)]], ['0.1', [adim(10, 1)]]]);
    assert.match(String((cokKatmanaCevir(p.satirlar, girdiler, []) as { ileti: string }).ileti), /tam sayı/);
    assert.match(String((cokKatmanaCevir(p.satirlar, girdiler, ['0']) as { ileti: string }).ileti), /Kök/);
    const tek = cokKatmanaCevir(p.satirlar, girdiler, ['0.1']);
    assert.ok('girdiler' in tek);
    assert.deepEqual(tek.girdiler.map((g) => [g.opNo, g.onculler, g.dugum.ad]), [[10, null, '0']]);
  });
  test('1476-F önizleme numarası: kök numarası korunur, alt düğümler satır sırasıyla sonraki binlikten onar artar; dal adı kökte yok', () => {
    const satirlar = [{ dugum: '0.1.1', kaynakOpNo: 10 }, { dugum: '0.1', kaynakOpNo: 10 }, { dugum: '0.1', kaynakOpNo: 20 }, { dugum: '0', kaynakOpNo: 10 }, { dugum: '0', kaynakOpNo: 1200 }];
    assert.deepEqual([...emirOpNumaralari(satirlar)], [['0.1.1|10', 2010], ['0.1|10', 2020], ['0.1|20', 2030], ['0|10', 10], ['0|1200', 1200]]);
    assert.deepEqual(['0', '0.1', '0.2.13'].map(dugumDalAdi), [null, 'K1', 'K2.13']);
  });
  test('dallı alt düğümün birleşmeyen son adımları tüketen adımın öncülü olur', () => {
    const p = rotaPatlat(1, new Map([[1, rota(10, [[10, [[2, 1]]]])], [2, rota(20, [[10, []], [20, []], [30, []]])]]));
    assert.ok('satirlar' in p);
    const g = (opNo: number, sira: number, dal: string | null, onculler: { opNo: number; tur: 'bekleyen'; devirAdedi: null }[] | null) =>
      ({ sira, opNo, bagimlilik: 'bekleyen' as const, devirAdedi: null, dal, onculler, adetCarpani: null });
    const c = cokKatmanaCevir(p.satirlar, new Map([
      ['0', [g(10, 1, null, null)]],
      ['0.1', [g(10, 1, 'A', []), g(20, 2, 'B', []), g(30, 3, null, [{ opNo: 10, tur: 'bekleyen', devirAdedi: null }])]],
    ]), []);
    assert.ok('girdiler' in c);
    assert.deepEqual(c.girdiler.map((x) => [x.opNo, x.dal, x.onculler?.map((o) => o.opNo)]), [
      [1010, 'K1/A', []], [1020, 'K1/B', []], [1030, 'K1', [1010]], [10, null, [1020, 1030]],
    ]);
  });
});

describe('Excel ile rota adımları (2627)', () => {
  const hedef = () => ({ operasyonTipiId: 1, ad: 'Adım', kaynak: { tur: 'fason', id: 4 } as { tur: string; id: number | null } | null,
    ayarSuresiDk: '30' as number | string | null, birimSureDk: 2 as number | string | null, islemSuresiDk: null, degisimSuresiDk: null });
  test('gelen alan yazılır, gelmeyen değişmez; hazırlık değişimi bildirilir; fason adıma kaynak yazılmaz (2703 b)', () => {
    const h = hedef();
    assert.deepEqual(excelAdimiUygula(h, { ad: 'Yeni' }), { hazirlikDegisti: false });
    assert.deepEqual([h.ad, h.ayarSuresiDk], ['Yeni', '30']);
    assert.deepEqual(excelAdimiUygula(h, { ad: 'Yazılmaz', kaynak: { tur: 'makine', id: 9 } }), { hata: FASON_KAYNAGI });
    assert.deepEqual([h.ad, h.kaynak], ['Yeni', { tur: 'fason', id: 4 }]);
    const ic = { ...hedef(), kaynak: { tur: 'istasyon', id: 2 } };
    assert.deepEqual(excelAdimiUygula(ic, { kaynak: { tur: 'makine', id: 9 }, ayarSuresiDk: 12 }), { hazirlikDegisti: true });
    assert.deepEqual([ic.kaynak, ic.ayarSuresiDk], [{ tur: 'makine', id: 9 }, 12]);
  });
  test('işlem/değişim olarak ayrılmış birim süre değiştirilmez ve adıma hiç dokunulmaz', () => {
    const h = { ...hedef(), islemSuresiDk: 1.5 };
    assert.deepEqual(excelAdimiUygula(h, { ad: 'X', birimSureDk: 3 }), { hata: AYRILMIS_SURE });
    assert.equal(h.ad, 'Adım');
  });
  test('yeni adım tip ve ad ister; gerisi varsayılandan', () => {
    assert.equal(excelYeniAdimi({ ad: 'Tipsiz' }), null);
    const y = excelYeniAdimi({ operasyonTipiId: 3, ad: 'Ek' });
    assert.deepEqual([y?.opNo, y?.kaynak, y?.bagimlilik, y?.makineKullanimi, y?.ilkParca, y?.ayar], [null, null, 'bekleyen', 'tek', 'yok', true]);
  });
  test('dayanak: revizyon ve sürüm aynıysa tutar; revizyonsuz ürün yalnız dayanaksız dosyayla', () => {
    assert.equal(excelDayanagiTutar({ revizyonId: 7, surum: 3 }, { id: 7, surum: 3 }), true);
    assert.equal(excelDayanagiTutar({ revizyonId: 7, surum: 3 }, { id: 7, surum: 4 }), false);
    assert.equal(excelDayanagiTutar({ revizyonId: 7, surum: 3 }, { id: 8, surum: 3 }), false);
    assert.equal(excelDayanagiTutar(null, null), true);
    assert.equal(excelDayanagiTutar(null, { id: 8, surum: 1 }), false);
    assert.equal(excelDayanagiTutar({ revizyonId: 7, surum: 3 }, null), false);
  });
});

describe('3411 a: emir türünün rotası', () => {
  const seri = { rotaId: 1, ad: 'Seri', standart: true, revizyonId: 10, turun: false };
  const fai = (revizyonId: number | null) => ({ rotaId: 2, ad: 'FAI', standart: false, revizyonId, turun: true });
  test('türün yürürlükte rotası varsa o seçilir', () => {
    assert.deepEqual(turunRotasiSec([seri, fai(20)], 'fai'), { rotaId: 2, ad: 'FAI', standart: false, revizyonId: 20, seriyeDustu: false, turunRotasi: null });
  });
  test('türün rotası yürürlükte değilse ya da yoksa Seri seçilir ve düşüş söylenir', () => {
    assert.deepEqual(turunRotasiSec([seri, fai(null)], 'fai'), { rotaId: 1, ad: 'Seri', standart: true, revizyonId: 10, seriyeDustu: true, turunRotasi: 'FAI' });
    assert.deepEqual(turunRotasiSec([seri], 'numune'), { rotaId: 1, ad: 'Seri', standart: true, revizyonId: 10, seriyeDustu: true, turunRotasi: null });
  });
  test('Seri türünde ve türsüz okumada düşüş yoktur; Seri rotası yoksa türün rotası kalır', () => {
    assert.equal(turunRotasiSec([seri], 'seri')?.seriyeDustu, false);
    assert.equal(turunRotasiSec([seri], null)?.seriyeDustu, false);
    assert.equal(turunRotasiSec([fai(null)], 'fai')?.rotaId, 2);
    assert.equal(turunRotasiSec([], 'fai'), null);
  });
});

describe('türetilmiş operasyon kodu ve adı (3381)', () => {
  const tipler = new Map([[1, { kisaltma: 'TRN', ad: 'Torna' }], [2, { kisaltma: 'FRZ', ad: 'Freze' }]]);
  test('kod tip kısaltması ile tip içinde 10\'ar, ad tip adı ile tip içinde 1\'er artar; sıra girdiden değil adım sırasındandır', () => {
    const adimlar = [{ sira: 3, operasyonTipiId: 1 }, { sira: 1, operasyonTipiId: 1 }, { sira: 2, operasyonTipiId: 2 }];
    assert.deepEqual(operasyonKodlari(adimlar, tipler), [
      { kod: 'TRN20', ad: 'Torna 2. operasyon' }, { kod: 'TRN10', ad: 'Torna 1. operasyon' }, { kod: 'FRZ10', ad: 'Freze 1. operasyon' },
    ]);
  });
  test('tipi bilinmeyen adımın kodu null; sayacı başka tipi kaydırmaz', () => {
    assert.deepEqual(operasyonKodlari([{ sira: 1, operasyonTipiId: 9 }, { sira: 2, operasyonTipiId: 2 }], tipler), [null, { kod: 'FRZ10', ad: 'Freze 1. operasyon' }]);
    assert.deepEqual(operasyonKodlari([], tipler), []);
  });
});

describe('adım yeri denetimi (4248 R)', () => {
  const yerler = new Map([
    [1, { kod: 'ORN-ARA', tur: 'ara_alan', aktif: true }], [2, { kod: 'ORN-KABUL', tur: 'kabul', aktif: true }], [3, { kod: 'ORN-PASIF', tur: 'raf_gozu', aktif: false }],
  ]);
  const hepsiYeni = () => true;
  test('boş yer ve izinli tür geçer; kabul türü ve pasif yer alanıyla reddedilir; olmayan yer reddedilir', () => {
    assert.equal(adimYeriDenetle([{ girisKonumId: null, cikisKonumId: 1 }], { yerler, yeniSecim: hepsiYeni }), null);
    assert.deepEqual(adimYeriDenetle([{ girisKonumId: null, cikisKonumId: null }, { girisKonumId: 2, cikisKonumId: null }], { yerler, yeniSecim: hepsiYeni })?.alan, 'adimlar.1.girisKonumId');
    assert.match(adimYeriDenetle([{ girisKonumId: null, cikisKonumId: 3 }], { yerler, yeniSecim: hepsiYeni })?.ileti ?? '', /kullanımda değil/);
    assert.equal(adimYeriDenetle([{ girisKonumId: 9, cikisKonumId: null }], { yerler, yeniSecim: hepsiYeni })?.ileti, 'Yer bulunamadı.');
  });
  test('var olan seçim pasifleşse de geçer (yeni seçim değil)', () => {
    assert.equal(adimYeriDenetle([{ girisKonumId: 3, cikisKonumId: null }], { yerler, yeniSecim: () => false }), null);
  });
});

describe('5312 B: kopyada gelmeyen şartnamenin notu', () => {
  const g = (n: number) => Array.from({ length: n }, (_, i) => ({ opNo: (i + 1) * 10, adim: 'Deneme adım', sartname: `Deneme şartname ${i + 1}`, neden: 'kullanımda değil' }));

  test('gelmeyen yoksa not değişmez; varsa yazanın notundan sonra adımı, adı ve nedeniyle yazılır', () => {
    assert.equal(gelmeyenSartnameNotu(null, [], 300), null);
    assert.equal(gelmeyenSartnameNotu('ORN-1 rotasından kopyalandı', [], 300), 'ORN-1 rotasından kopyalandı');
    assert.equal(gelmeyenSartnameNotu('ORN-1 rotasından kopyalandı', g(1), 300),
      'ORN-1 rotasından kopyalandı. Gelmeyen şartname: OP 10 Deneme adım: Deneme şartname 1 (kullanımda değil).');
    assert.equal(gelmeyenSartnameNotu(null, [{ opNo: 10, adim: 'Deneme', sartname: null, neden: 'kaynak adım bulunamadı' }], 300), 'Gelmeyen şartname: OP 10 Deneme: şartnameler (kaynak adım bulunamadı).');
  });

  test('sınırı aşan liste sayıyla biter; dolu notta en az sayısı kalır, hiçbir durumda sınır aşılmaz', () => {
    assert.match(gelmeyenSartnameNotu('Not', g(12), 300)!, /; 8 şartname daha\.$/);
    assert.match(gelmeyenSartnameNotu('x'.repeat(260), g(12), 300)!, /^x{260}\. Gelmeyen şartname: 12 adet\.$/);
    assert.match(gelmeyenSartnameNotu('x'.repeat(300), g(2), 300)!, /^x+… Gelmeyen şartname: 2 adet\.$/);
    for (const n of [0, 1, 200, 260, 270, 299, 300]) for (const k of [1, 2, 12]) assert.ok(gelmeyenSartnameNotu('x'.repeat(n) || null, g(k), 300)!.length <= 300, `${n}/${k}`);
  });
});
