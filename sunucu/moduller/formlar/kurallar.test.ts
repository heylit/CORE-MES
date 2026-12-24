import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sablonIcerigiSemasi } from '#paylasilan/sozlesme/formlar.ts';
import { baglamCevaplari, cevapHatalari, ortakDosyaAdi, siradakiNumara, secimKaynagi, secimSatiri, doldurmaReddi, dolduranRolReddi, ekReddi, kayitOkur, olcumSonucu, onayReddi, puanOrtalamasi, sablonHatalari, satirSonuclari, sayiOku, yazmaReddi } from './kurallar.ts';
import { TEMEL_SABLONLAR } from './temel-sablonlar.ts';

const icerik = sablonIcerigiSemasi.parse({ ogeler: [
  { anahtar: 'tedarikci', baslik: 'Tedarikçi', tur: 'bagli-alan', kaynak: 'firma', zorunlu: true },
  { anahtar: 'miktar', baslik: 'Miktar', tur: 'alan', tip: 'sayi', birim: 'adet' },
  { anahtar: 'sonuc', baslik: 'Sonuç', tur: 'alan', tip: 'secim', secenekler: ['Kabul', 'Şartlı kabul', 'Red'], zorunlu: true },
  { anahtar: 'kontrol', baslik: 'Kontrol maddeleri', tur: 'kontrol-maddeleri', maddeler: ['ORN-Ambalaj hasarsız', 'ORN-Etiket doğru'] },
  { anahtar: 'olcum', baslik: 'Ölçüm', tur: 'tablo', sutunlar: [{ ad: 'Ölçü', tur: 'metin' }, { ad: 'Nominal', tur: 'nominal' }, { ad: 'Alt', tur: 'alt-tolerans' }, { ad: 'Üst', tur: 'ust-tolerans' }, { ad: 'Ölçülen', tur: 'olculen' }] },
] });

describe('formlar kuralları', () => {
  test('sayı okuma virgülü kabul eder, boşta null verir', () => {
    assert.equal(sayiOku('40,04'), 40.04);
    assert.equal(sayiOku(' '), null);
    assert.equal(sayiOku('abc'), null);
  });

  test('tolerans dışı ölçüm RED, sınırdaki KABUL', () => {
    assert.equal(olcumSonucu('40', '-0,1', '+0,1', '40,04'), 'KABUL');
    assert.equal(olcumSonucu('40', '-0,1', '+0,1', '39,86'), 'RED');
    assert.equal(olcumSonucu('40', '-0,1', '+0,1', '39,9'), 'KABUL');
    assert.equal(olcumSonucu('3000', '0', '5', '3006'), 'RED');
    assert.equal(olcumSonucu('95', '-5', null, '96'), 'KABUL');
    assert.equal(olcumSonucu('40', null, null, '41'), null);
    assert.equal(olcumSonucu('40', '-0,1', '0,1', null), null);
  });

  test('ek yalnız ek alanına, en çok sayısına kadar; zorunluysa onaya gönderirken aranır', () => {
    const ekli = sablonIcerigiSemasi.parse({ ogeler: [{ anahtar: 'foto', baslik: 'ORN-Foto', tur: 'ek', enCok: 2, zorunlu: true }, { anahtar: 'belge', baslik: 'ORN-Belge', tur: 'ek' }, { anahtar: 'not', baslik: 'Not', tur: 'alan', tip: 'metin' }] });
    assert.equal(ekReddi(ekli, 'foto', 1), null);
    assert.equal(ekReddi(ekli, 'foto', 2), 'ORN-Foto: en çok 2 dosya eklenir.');
    assert.equal(ekReddi(ekli, 'not', 0), 'Bu alana dosya eklenmez.');
    assert.deepEqual(cevapHatalari(ekli, {}, false), []);
    assert.deepEqual(cevapHatalari(ekli, {}, true).map((h) => h.anahtar), ['foto']);
    assert.deepEqual(cevapHatalari(ekli, {}, true, new Map([['foto', 1]])), []);
    assert.deepEqual(cevapHatalari(ekli, { foto: { ekler: [] } }, false), []);
    assert.equal(cevapHatalari(ekli, { foto: { ekler: [3] } }, false).length, 1);
    // Eski formun içeriği okunup yazılınca değişmez: işaret kendiliğinden eklenmez.
    assert.equal('zorunlu' in (ekli.ogeler[1] ?? {}), false);
  });

  test('puan ortalaması ağırlıklı, eksik puanda null', () => {
    assert.equal(puanOrtalamasi([2, 1], [5, 2]), 4);
    assert.equal(puanOrtalamasi([2, 1], [5, null]), null);
  });

  test('taslakta yalnız biçim, onayda zorunlular ve olumsuz madde açıklaması', () => {
    const cevaplar = { kontrol: { maddeler: [{ cevap: 'uygun' as const, aciklama: null }, { cevap: 'uygun-degil' as const, aciklama: null }] } };
    assert.deepEqual(cevapHatalari(icerik, cevaplar, false), []);
    const tam = cevapHatalari(icerik, cevaplar, true).map((h) => h.mesaj);
    assert.ok(tam.includes('Tedarikçi zorunlu.'));
    assert.ok(tam.includes('Sonuç zorunlu.'));
    assert.ok(tam.some((m) => m.includes('açıklama zorunlu')));
  });

  test('şablonda olmayan öğe, yanlış tür, listede olmayan seçenek ve sayı olmayan değer reddedilir', () => {
    const h = cevapHatalari(icerik, { yok: { deger: 'x' }, tedarikci: { deger: 'x' }, sonuc: { deger: 'Belki' }, miktar: { deger: 'on iki' } }, false).map((x) => x.anahtar);
    assert.deepEqual(h.sort(), ['miktar', 'sonuc', 'tedarikci', 'yok']);
  });

  test('madde sayısı şablondan fazla, UD kapalıyken UD ve ölçek dışı puan taslakta da reddedilir', () => {
    const ic = sablonIcerigiSemasi.parse({ ogeler: [
      { anahtar: 'kontrol', baslik: 'Kontrol', tur: 'kontrol-maddeleri', maddeler: ['ORN-Ambalaj hasarsız'], udVar: false },
      { anahtar: 'puan', baslik: 'Puan', tur: 'puan-tablosu', olcutler: [{ ad: 'ORN-Kalite', agirlik: 1 }], olcek: 5, esik: null },
    ] });
    const madde = (cevap: 'uygun' | 'ud') => ({ cevap, aciklama: null });
    assert.deepEqual(cevapHatalari(ic, { kontrol: { maddeler: [madde('uygun'), madde('uygun')] } }, false).map((h) => h.mesaj), ['Madde sayısı şablondan fazla.']);
    assert.deepEqual(cevapHatalari(ic, { kontrol: { maddeler: [madde('ud')] } }, false).map((h) => h.mesaj), ['Kontrol: bu listede UD seçilemez.']);
    assert.deepEqual(cevapHatalari(ic, { puan: { puanlar: [6] } }, false).map((h) => h.mesaj), ['Puan: puan 1-5 arası.']);
    assert.deepEqual(cevapHatalari(ic, { puan: { puanlar: [0] } }, false).map((h) => h.mesaj), ['Puan: puan 1-5 arası.']);
    assert.deepEqual(cevapHatalari(ic, { kontrol: { maddeler: [madde('uygun')] }, puan: { puanlar: [5] } }, false), []);
  });

  test('tam tolerans sınırındaki ölçüm KABUL, sınırın hemen dışı RED (ondalık toplama hatası sonucu çevirmez)', () => {
    assert.equal(olcumSonucu('40', '-0,1', '+0,1', '40,1'), 'KABUL');
    assert.equal(olcumSonucu('40', '-0,1', '+0,1', '39,9'), 'KABUL');
    assert.equal(olcumSonucu('0,3', '-0,1', '0,1', '0,4'), 'KABUL');
    assert.equal(olcumSonucu('0,3', '-0,1', '0,1', '0,2'), 'KABUL');
    // 0.7 + 0.1 kayan noktada 0.7999...; pay olmasa sınırdaki 0,8 RED olurdu.
    assert.equal(olcumSonucu('0,7', '-0,1', '+0,1', '0,8'), 'KABUL');
    assert.equal(olcumSonucu('40', '-0,1', '+0,1', '40,101'), 'RED');
    assert.equal(olcumSonucu('40', '-0,1', '+0,1', '39,899'), 'RED');
  });

  test('kayda bağlı açılan formda yalnız kaynağı o kaydın türü olan bağlı alanlar dolar', () => {
    const ic = sablonIcerigiSemasi.parse({ ogeler: [
      { anahtar: 'emir', baslik: 'İş emri', tur: 'bagli-alan', kaynak: 'is-emri' },
      { anahtar: 'firma', baslik: 'Firma', tur: 'bagli-alan', kaynak: 'firma' },
      { anahtar: 'not', baslik: 'Not', tur: 'alan', tip: 'metin' },
    ] });
    assert.deepEqual(baglamCevaplari(ic, { tur: 'emir', id: 55, ad: 'ORN-E-0055' }), { emir: { bagli: { id: 55, ad: 'ORN-E-0055' } } });
    assert.deepEqual(baglamCevaplari(ic, { tur: 'ncr', kimlik: '7', ad: 'ORN-NCR-7' }), {});
    assert.deepEqual(baglamCevaplari(ic, null), {});
  });

  test('seçim yalnız bağlı alan ve faaliyet tablosu için; arama satırından kimlik ve ad, makine ve eylem satırı seçilmez', () => {
    const ic = sablonIcerigiSemasi.parse({ ogeler: [
      { anahtar: 'firma', baslik: 'Firma', tur: 'bagli-alan', kaynak: 'firma' },
      { anahtar: 'dof', baslik: 'Faaliyet', tur: 'faaliyet-tablosu' },
      { anahtar: 'not', baslik: 'Not', tur: 'alan', tip: 'metin' },
    ] });
    assert.equal(secimKaynagi(ic, 'firma'), 'firma');
    assert.equal(secimKaynagi(ic, 'dof'), 'kisi');
    assert.equal(secimKaynagi(ic, 'not'), null);
    assert.equal(secimKaynagi(ic, 'yok'), null);
    const s = (anahtar: string, baslik: string, aciklama: string | null = null) => ({ anahtar, baslik, aciklama });
    assert.deepEqual(secimSatiri('firma', s('9', 'ORN-TED-01', 'Ornek Tedarikci A · Tedarikçi')), { id: 9, ad: 'ORN-TED-01 Ornek Tedarikci A', aciklama: null });
    assert.equal(secimSatiri('firma', s('10', 'Ornek Kodsuz', 'Müşteri · Pasif'))?.ad, 'Ornek Kodsuz');
    assert.equal(secimSatiri('istasyon', s('istasyon-3', 'ORN-IST-3 Torna'))?.id, 3);
    assert.equal(secimSatiri('istasyon', s('makine-3', 'ORN-M-3')), null);
    assert.equal(secimSatiri('olcu-aleti', s('alet-8', 'ORN-KMP-8'))?.id, 8);
    // Ölçü aleti numara ve türle adlanır; ad, yer, sertifika ve durum dolduranına gitmez.
    assert.deepEqual(secimSatiri('olcu-aleti', s('alet-8', 'ORN-KMP-8', 'Kumpas · ORN dijital kumpas · ORN-Bölüm · geçerli')), { id: 8, ad: 'ORN-KMP-8 Kumpas', aciklama: null });
    assert.deepEqual(secimSatiri('olcu-aleti', s('alet-9', 'ORN-DIS-9', 'Diş mastarı · Sertifika ORN-S-1 · geçerli')), { id: 9, ad: 'ORN-DIS-9 Diş mastarı', aciklama: null });
    assert.equal(secimSatiri('olcu-aleti', s('kalibrasyon-kaydet-8', 'ORN-KMP-8')), null);
    assert.equal(secimSatiri('kisi', s('alet-8', 'x')), null);
  });

  test('onaylanan ve onay bekleyen kayıt yazılmaz; yalnız hazırlayan yazar', () => {
    assert.match(yazmaReddi('onaylandi', 1, 1) ?? '', /değiştirilemez/);
    assert.match(yazmaReddi('onay-bekliyor', 1, 1) ?? '', /geri gönderilmeli/);
    assert.match(yazmaReddi('taslak', 1, 2) ?? '', /hazırlayan/);
    assert.equal(yazmaReddi('geri-gonderildi', 1, 1), null);
  });

  test('kendi formunu onaylayamaz; şablonun rol listesi daraltır', () => {
    assert.match(onayReddi('onay-bekliyor', 1, 1, [10], []) ?? '', /Kendi/);
    assert.match(onayReddi('onay-bekliyor', 1, 2, [11], [10]) ?? '', /yetkiniz/);
    assert.equal(onayReddi('onay-bekliyor', 1, 2, [10], [10]), null);
    assert.equal(onayReddi('onay-bekliyor', 1, 2, [11], []), null);
    assert.match(onayReddi('taslak', 1, 2, [10], []) ?? '', /beklemiyor/);
    // Yönetici rolü bayraklıdır: onaylayan listesine takılmaz, kendi formunu yine onaylayamaz.
    assert.equal(onayReddi('onay-bekliyor', 1, 2, [11], [10], true), null);
    assert.match(onayReddi('onay-bekliyor', 1, 1, [11], [10], true) ?? '', /Kendi/);
  });

  test('yalnız yayındaki şablon doldurulur', () => {
    assert.match(doldurmaReddi('taslak', [10], []) ?? '', /yayındaki/);
    assert.match(doldurmaReddi('yayinda', [11], [10]) ?? '', /yetkiniz/);
    assert.equal(doldurmaReddi('yayinda', [11], []), null);
    // Yönetici bayraklı roldür; liste onu daraltmaz, ama yayında olmayan şablonu o da dolduramaz.
    assert.equal(doldurmaReddi('yayinda', [1], [10], true), null);
    assert.match(doldurmaReddi('arsiv', [1], [], true) ?? '', /yayındaki/);
    // Kayıttan sonra yazma kapısı: şablon durumuna bakmadan yalnız güncel dolduran listesi.
    assert.match(dolduranRolReddi([11], [10]) ?? '', /yetkiniz/);
    assert.equal(dolduranRolReddi([11], []), null);
    assert.equal(dolduranRolReddi([11], [10], true), null);
  });

  test('ölçüm tablosu satır sonuçları sütun türünden; ölçüm sütunu yoksa hepsi boş', () => {
    const turler = ['metin', 'nominal', 'alt-tolerans', 'ust-tolerans', 'olculen'];
    assert.deepEqual(satirSonuclari(turler, [['Çap', '40', '-0,1', '+0,1', '40,04'], ['Boy', '12', '0', '0,2', '12,3'], ['Delik', '8', '', '', '8']]), ['KABUL', 'RED', null]);
    assert.deepEqual(satirSonuclari(['metin'], [['a']]), [null]);
  });

  test('alan biçimi: çoklu seçim listeden, evet/hayır, tarih ve saat biçimi', () => {
    const alanlar = sablonIcerigiSemasi.parse({ ogeler: [
      { anahtar: 'c', baslik: 'Çoklu', tur: 'alan', tip: 'coklu', secenekler: ['A', 'B'] },
      { anahtar: 'e', baslik: 'Evet', tur: 'alan', tip: 'evet-hayir' },
      { anahtar: 't', baslik: 'Tarih', tur: 'alan', tip: 'tarih' },
      { anahtar: 's', baslik: 'Saat', tur: 'alan', tip: 'saat' },
    ] });
    assert.deepEqual(cevapHatalari(alanlar, { c: { deger: 'A\nB' }, e: { deger: 'evet' }, t: { deger: '2026-11-30' }, s: { deger: '08:30' } }, false), []);
    const h = cevapHatalari(alanlar, { c: { deger: 'A\nZ' }, e: { deger: 'belki' }, t: { deger: '30.11.2026' }, s: { deger: '25:00' } }, false);
    assert.deepEqual(h.map((x) => x.anahtar), ['c', 'e', 't', 's']);
  });

  test('şablon: tekrarlanan anahtar ve eksik ölçüm sütunu', () => {
    assert.deepEqual(sablonHatalari(icerik), []);
    const bozuk = sablonIcerigiSemasi.parse({ ogeler: [
      { anahtar: 'a', baslik: 'A', tur: 'alan', tip: 'secim' },
      { anahtar: 'a', baslik: 'Ölçüm', tur: 'tablo', sutunlar: [{ ad: 'Ölçülen', tur: 'olculen' }] },
    ] });
    assert.equal(sablonHatalari(bozuk).length, 3);
  });
});

describe('siradakiNumara (4102)', () => {
  test('aynı başlangıçlı en büyük numaranın bir fazlası, üç hane', () => {
    assert.equal(siradakiNumara(null, 'KAL', []), 'KAL.FR.001');
    assert.equal(siradakiNumara('ORN', 'KAL', ['ORN.KAL.FR.001', 'ORN.KAL.FR.034', 'ORN.KYS.FR.090']), 'ORN.KAL.FR.035');
    assert.equal(siradakiNumara('ORN', 'KAL', ['ORN.KAL.FR.999']), 'ORN.KAL.FR.1000');
  });
  test('başka biçimdeki ve eksik numaralar sayılmaz', () => {
    assert.equal(siradakiNumara('ORN', 'KAL', ['KAL.FR.050', 'ORN.KAL.FR.01A', 'ORN.KAL.FR.', 'ORN-KAL-FR-007']), 'ORN.KAL.FR.001');
  });
});

describe('yeni öğe türleri ve gizlilik (4102-2b)', () => {
  const yeni = {
    gizlilik: 'hizmete-ozel',
    ogeler: [
      { anahtar: 'tarih', baslik: 'Tarih', tur: 'alan', tip: 'tarih', yarim: true },
      { anahtar: 'giris', baslik: 'Giriş kontrolü', tur: 'bolum-basligi' },
      { anahtar: 'imzalar', baslik: 'İmzalar', tur: 'imza-kutulari', roller: ['ORN-Hazırlayan', 'ORN-Onaylayan'] },
    ],
  };

  test('sözleşme bölüm başlığını, imza kutularını, yarım alanı ve gizlilik derecesini kabul eder; gizlilik boş olabilir', () => {
    const s = sablonIcerigiSemasi.parse(yeni);
    assert.equal(s.gizlilik, 'hizmete-ozel');
    assert.deepEqual(s.ogeler.map((o) => o.tur), ['alan', 'bolum-basligi', 'imza-kutulari']);
    assert.equal(sablonIcerigiSemasi.parse({ ogeler: [] }).gizlilik ?? null, null);
  });

  test('imza kutusu en az bir, en çok altı rol; bilinmeyen gizlilik derecesi reddedilir', () => {
    const imza = (roller: string[]) => sablonIcerigiSemasi.safeParse({ ogeler: [{ anahtar: 'i', baslik: 'İ', tur: 'imza-kutulari', roller }] }).success;
    assert.equal(imza([]), false);
    assert.equal(imza(['a', 'b', 'c', 'd', 'e', 'f']), true);
    assert.equal(imza(['a', 'b', 'c', 'd', 'e', 'f', 'g']), false);
    assert.equal(sablonIcerigiSemasi.safeParse({ ...yeni, gizlilik: 'gizli' }).success, false);
  });

  test('bölüm başlığı ve imza kutusu cevap almaz; onayda zorunlu sayılmaz', () => {
    const s = sablonIcerigiSemasi.parse(yeni);
    const h = cevapHatalari(s, { giris: { deger: 'x' }, imzalar: { deger: 'x' } }, false).map((x) => x.anahtar);
    assert.deepEqual(h.sort(), ['giris', 'imzalar']);
    assert.deepEqual(cevapHatalari(s, {}, true), []);
  });
});

describe('temel şablonlar (4102-4)', () => {
  test('sekiz aile, anahtarlar tekil; her biri hatasız yayınlanabilir ve örnek dışı veri taşımaz', () => {
    assert.equal(TEMEL_SABLONLAR.length, 8);
    assert.equal(new Set(TEMEL_SABLONLAR.map((t) => t.anahtar)).size, 8);
    for (const t of TEMEL_SABLONLAR) {
      assert.ok(t.icerik.ogeler.length > 0, t.anahtar);
      assert.deepEqual(sablonHatalari(t.icerik), [], t.anahtar);
    }
    assert.equal(TEMEL_SABLONLAR.find((t) => t.anahtar === 'takip-cizelgesi')?.yon, 'yatay');
  });
});

test('doldurulan formu kim okur: ilgilisi her zaman, başkası yalnız şablon açtıysa; boş liste kimseye açmaz (4893)', () => {
  const kisi = { kisiId: 1, roller: [10], yonetici: false, onaylar: false };
  const kapali = { herkesGorur: false, gorenRoller: [], onaylayanRoller: [] };
  assert.equal(kayitOkur(kisi, kapali, 1, null), true, 'dolduran');
  assert.equal(kayitOkur(kisi, kapali, 2, 1), true, 'onaylamış olan');
  assert.equal(kayitOkur(kisi, kapali, 2, 3), false, 'ilgisiz');
  assert.equal(kayitOkur({ ...kisi, yonetici: true }, kapali, 2, null), true, 'yönetici');
  assert.equal(kayitOkur({ ...kisi, onaylar: true }, kapali, 2, null), true, 'onaylayan seçilmemiş, onay yetkisi var');
  assert.equal(kayitOkur({ ...kisi, onaylar: true }, { ...kapali, onaylayanRoller: [11] }, 2, null), false, 'onaylayan başka rol');
  assert.equal(kayitOkur(kisi, { ...kapali, onaylayanRoller: [10] }, 2, null), false, 'rolü listede ama onay yetkisi yok');
  assert.equal(kayitOkur(kisi, { ...kapali, gorenRoller: [10] }, 2, null), true, 'gören rol');
  assert.equal(kayitOkur(kisi, { ...kapali, gorenRoller: [11] }, 2, null), false, 'başka gören rol');
  assert.equal(kayitOkur(kisi, { ...kapali, herkesGorur: true }, 2, null), true, 'herkes');
});

test('Ortak Dosyalar dosya adı numara ve addır; geçersiz karakter tireye döner, ad 120 karaktere sığar (4102-5)', () => {
  assert.equal(ortakDosyaAdi('ORN.KAL.FR.001', 'ORN-Giriş / kontrol: formu?'), 'ORN.KAL.FR.001 ORN-Giriş - kontrol- formu-.pdf');
  assert.equal(ortakDosyaAdi('K', 'a'.repeat(300)).length, 119);
});

