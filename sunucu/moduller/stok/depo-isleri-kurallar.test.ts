import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IS_EYLEMLERI, IS_TURLERI, type IsSatiri } from '#paylasilan/sozlesme/stok.ts';
import {
  type AdimBirakmalari, birakilaniYaz, gelisSec, sayimDustu,
  adedinMiktari, karardanSonrakiAdim, parcaDepodaMi, parcaHazirlaEngeli, parcaHedefleri, parcaIsi, payAdedi, rafaSatirlariniSadelestir, PARCA_ARTIK_YOK, PARCA_ISTASYONU_YOK, type DepodakiParca, type ParcaAdimi,
  uretimeVerSirala, uretimeVerilirMi, YERI_BILINMIYOR, type ParcaYeri, urunSevkiIsi, gidecekYerleri, yerMetni, yoldaKismi,
  kapaliEksiIsi, ozetteKalanEksiler, type HamDeposu, type KapaliEksi, IS_KAYNAK_OKUMASI, IS_KAYNAK_SINIRI, defterIsi, isEylemiIslemleri, isEylemleriniSuz, isKaynagiOkunurMu, isleriBirlestir, istekDepoIsiMi, istekIsi, panoIsleri,
  bolunenVerilenler, emirIsi, emreVerilen, fasonaIsi, fasondanDonecekIsi, fasonSatirlariniBirlestir, fasonSevkIsi, type FasonGidisGirdisi, ilkHmAdimi, sayimFarkiIsi, tedarikMetni, sayimIsi, sevkIsi, siparisIsi, teslimIsi, toplamaIsi, rafaYerlestirIsi, rafaKaynakEngeli, rafaMiktarEngeli, emirlereBol, RAFA_KABULDE_DEGIL, RAFA_KALITE_BEKLIYOR, RAFA_RED,
} from './kurallar.ts';

// 4470 D2 (KURGU 6b, T4-T6): depo işleri satırı, kaynak okuma yetkisi ve eylem süzgeci saf kuraldır. Veriler uydurmadır (ORN-).
const ALANLAR = ['anahtar', 'tur', 'no', 'ozet', 'malzeme', 'miktar', 'birim', 'nereden', 'nereye', 'aciklama', 'durum', 'ton', 'zaman', 'eylemler', 'etiket'];
const Z = '2026-12-10T08:00:00+03:00';
const DEPOCU = ['sayfa.stok', 'stok.giris', 'stok.cikis', 'stok.transfer', 'stok.sayim'];
const siparis = { id: 7, siparisNo: 'ORN-SA-1', tedarikciAdi: 'ORN Tedarikçi', kalemAdi: 'ORN Çubuk', kalanMiktar: '10', birim: 'kg', beklenenTeslim: '2026-12-01', isEmriId: null, emirNo: null };
const istek = {
  id: 3, no: 'ORN-MI-3', kaynakKimligi: 'orn', malzemeId: 1, malzemeAd: 'ORN Çubuk', miktar: '2', karsilanan: null, istasyonId: 4, istasyonAd: 'ORN Torna',
  uretimEmriId: null, aciklama: null, durum: 'acik' as const, acilis: Z, guncelleme: Z, kisiAd: null, kapatanKisiAd: null, surum: 1, toplamaId: null, toplamaNo: null, yoldaTeslim: null,
};
const uc = { konumId: 1, kod: 'ORN-D1', ad: 'Depo', istasyonId: null };

test('T4: her kaynağın satırı türü ve bütün alanlarıyla; fiyat ya da tutar alanı yok', () => {
  const satirlar: IsSatiri[] = [
    siparisIsi(siparis, '2026-12-14'),
    siparisIsi({ ...siparis, id: 8, isEmriId: 5, emirNo: 'ORN-UE-5', beklenenTeslim: null }, '2026-12-14'),
    sevkIsi({ kalemId: 9, is: 'cikis', kaynak: 'urun', uretimEmriId: 1, emirNo: 'ORN-UE-1', isEmriId: null, opNo: null, malzemeId: 1, malzemeAd: 'ORN Parça', adet: '5', kabulAdet: null, firmaId: 2, firmaAd: 'ORN Müşteri', tasima: 'firma', tetiklendi: Z, erken: false, siparisSatirId: null } as never),
    istekIsi(istek),
    toplamaIsi({ id: 4, no: 'ORN-TL-4', ad: 'ORN liste', durum: 'topluyor', acilis: Z, kapanis: null, kisiAd: null, kapatanKisiAd: null, adimSayisi: 3, toplanan: 1, eksikVar: true, surum: 1, malzemeSayisi: 3, malzemeAd: 'ORN Çubuk', istenen: null, birim: null }),
    teslimIsi({ id: 5, no: 'ORN-TS-5', malzemeId: 1, malzemeAd: 'ORN Çubuk', miktar: '1', partiId: null, statuId: null, kaynak: { ...uc, kod: 'ORN-T1', ad: 'ORN Torna', istasyonId: 4 }, hedef: uc, uretimEmriId: null, istekId: null, aciklama: null, durum: 'yolda', alinan: null, redNedeni: null, gonderenAd: 'ORN Kişi', kapatanAd: null, aliciAd: null, gonderim: Z, kapanis: null, surum: 1 }),
    sayimIsi({ konumId: 11, kod: 'ORN-A-01', sonSayim: null }, 30),
    sayimFarkiIsi({ id: 6, konumId: 11, konumKod: 'ORN-A-01', depoId: 1, malzemeId: 1, malzemeAd: 'ORN Çubuk', partiId: null, partiEtiketi: null, sistemMiktar: '10', sayilanMiktar: '8', fark: '-2', guncelMiktar: '10', sayanKisiId: 1, sayanAd: 'ORN Sayan', sayimZamani: Z, durum: 'bekliyor', kararAd: null, kararZamani: null, kararNotu: null, hareketId: null, surum: 1, kaynak: 'sayim', neden: null, aciklama: null, dortGozsuz: false, acikEmirNo: null, baskaDurumda: false, statuId: null, kaliteDurumu: 'serbest', yalnizRet: false, ayiranlar: [], notlar: [] }),
    defterIsi({ malzemeId: 1, malzemeAd: 'ORN Çubuk', konumId: 11, konumKod: 'ORN-A-01', partiId: null, lotNo: null, statuId: null, kaliteDurumu: 'serbest', bakiye: '10', defter: '9' }, Z),
    ...panoIsleri({ eksiBakiye: 1, kritik: 0, logoFarki: 1, logoHatasi: 0, fasondaEksik: 1 }),
    rafaYerlestirIsi(lot, null, 'ORN-A-02'),
  ];
  // 4746: yalnız biten ürünün çıkışı işaretlidir; pencerede adet yazılır.
  for (const s of satirlar) assert.deepEqual(Object.keys(s), [...ALANLAR, ...(s.anahtar === 'sevk:9' ? ['urunCikisi'] : [])], s.anahtar);
  assert.deepEqual(satirlar.map((s) => s.tur), ['mal_kabul', 'fason', 'sevk', 'istek', 'transfer', 'teslim', 'sayim', 'sayim', 'uyari', 'fason', 'uyari', 'uyari', 'mal_kabul']);
  assert.equal(new Set(satirlar.map((s) => s.anahtar)).size, satirlar.length, 'anahtar tekil');
  // 4927: hazırlık işi ne topladığını söyler; miktar yalnız tek malzemede yazılır.
  const toplama = satirlar.find((s) => s.anahtar === 'toplama:4')!;
  assert.deepEqual([toplama.malzeme, toplama.miktar, toplama.birim], ['ORN Çubuk +2 malzeme', null, null]);
  const tek = { id: 4, no: 'ORN-TL-4', ad: 'ORN liste', durum: 'topluyor', acilis: Z, kapanis: null, kisiAd: null, kapatanKisiAd: null, adimSayisi: 2, toplanan: 0, eksikVar: false, surum: 1, malzemeSayisi: 1, malzemeAd: 'ORN Çubuk', istenen: '7.000', birim: 'adet' } as const;
  assert.deepEqual([toplamaIsi(tek).malzeme, toplamaIsi(tek).miktar, toplamaIsi(tek).birim], ['ORN Çubuk', '7.000', 'adet']);
  assert.equal(toplamaIsi({ ...tek, malzemeAd: null }).malzeme, null);
  // Beklenen teslim günü geçen sipariş gecikmiştir; teslim tarihi yoksa gecikme uydurulmaz.
  assert.deepEqual([satirlar[0]!.durum, satirlar[0]!.ton, satirlar[1]!.durum], ['Gecikti', 'hata', 'Bekliyor']);
  assert.deepEqual(satirlar[0]!.eylemler, [{ anahtar: 'kabul-et', kayitId: 7 }]);
  assert.deepEqual(satirlar[2]!.eylemler, [{ anahtar: 'sevk-et', kayitId: 9 }]);
  assert.deepEqual(satirlar[3]!.eylemler, [{ anahtar: 'teslim-et', kayitId: 3 }]);
  assert.deepEqual(satirlar[6]!.eylemler, [{ anahtar: 'say', kayitId: 11 }]);
  // Sayısı 0 olan özet satır doğmaz (kritik ve Logo hatası yok).
  assert.ok(!satirlar.some((s) => s.anahtar === 'pano:kritik' || s.anahtar === 'pano:logo-hatasi'));
  // 4592: kabul alanı özet satırı kalktı; yerine lot başına rafa yerleştir satırı (kayıt bakiye satırı).
  assert.ok(!satirlar.some((s) => s.anahtar === 'pano:kabulde'));
  assert.deepEqual(satirlar.at(-1)!.eylemler, [{ anahtar: 'rafa-yerlestir', kayitId: 21 }]);
});

const lot = { bakiyeId: 21, partiId: 31, lotNo: 'ORN-LOT-1', malzemeAd: 'ORN Çubuk', birim: 'kg', miktar: '8', konumKod: 'ORN-KABUL', kaliteDurumu: 'serbest' as const, konumaGelis: Z, belgeNo: 'ORN-MK-1' };
const gkk = { gkkNo: 'ORN-GKK-1', kabulMiktar: '8', hataliMiktar: '2', karar: 'kabul' as const };

test('4592 T-D6-1: rafa yerleştir satırı lot, malzeme, miktar, kabul alanı, önerilen göz ve GKK sonucunu taşır', () => {
  const s = rafaYerlestirIsi(lot, gkk, 'ORN-A-02');
  assert.deepEqual([s.anahtar, s.tur, s.no, s.ozet, s.malzeme, s.miktar, s.birim, s.nereden, s.nereye, s.durum, s.ton, s.zaman],
    ['rafa:21', 'mal_kabul', 'ORN-LOT-1', 'Rafa yerleştir', 'ORN Çubuk', '8', 'kg', 'ORN-KABUL', 'ORN-A-02', 'Rafa yerleşecek', 'bilgi', Z]);
  assert.equal(s.aciklama, 'ORN-GKK-1: 8 kabul, 2 hatalı.');
  // 4600: kabuldeki lotun etiketi satırda; lotsuz bakiyede etiket yok.
  assert.deepEqual(s.etiket, { partiId: 31, no: 'ORN-LOT-1' });
  // 4682 b: mal kabulde seçilen hedef raf önerinin yerine yazar ve kaynağı söylenir.
  const hedefli = rafaYerlestirIsi(lot, gkk, null, 'ORN-H-09');
  assert.deepEqual([hedefli.nereye, hedefli.aciklama], ['ORN-H-09', 'ORN-GKK-1: 8 kabul, 2 hatalı. Hedef raf mal kabulde seçildi.']);
  assert.equal(rafaYerlestirIsi(lot, gkk, 'ORN-A-02', 'ORN-H-09').nereye, 'ORN-H-09');
  // Şartlı lot: uyarı tonu, rafta da şartlı kalacağı yazar; öneri yoksa göz uydurulmaz.
  const sartli = rafaYerlestirIsi({ ...lot, kaliteDurumu: 'sartli' }, { ...gkk, hataliMiktar: '0', karar: 'sartli_kabul' }, null);
  assert.deepEqual([sartli.durum, sartli.ton, sartli.nereye], ['Şartlı', 'uyari', null]);
  assert.equal(sartli.aciklama, 'ORN-GKK-1: 8 kabul (şartlı kabul). Şartlı lot rafta da şartlı kalır. Göz önerisi yok; gözü seçin.');
  // GKK'sız lot (GKK gerekmeyen kart) ve lotsuz satır: no belge noya düşer.
  const lotsuz = rafaYerlestirIsi({ ...lot, lotNo: null }, null, 'ORN-A-02');
  assert.deepEqual([lotsuz.no, lotsuz.aciklama, lotsuz.etiket], ['ORN-MK-1', 'GKK kaydı yok.', null]);
});

test('4592 T-D6-2: kaynak engeli kalite önce; yalnız kabul alanındaki serbest ve şartlı yerleşir; miktar kullanılabiliri aşmaz', () => {
  assert.equal(rafaKaynakEngeli('kabul', 'serbest', false), null);
  assert.equal(rafaKaynakEngeli('kabul', 'sartli', false), null);
  assert.equal(rafaKaynakEngeli('kabul', 'karar_bekliyor', false), RAFA_KALITE_BEKLIYOR);
  assert.equal(rafaKaynakEngeli('kabul', 'red', false), RAFA_RED);
  assert.equal(rafaKaynakEngeli('raf_gozu', 'serbest', false), RAFA_KABULDE_DEGIL);
  // 4656: depo zeminine teslimle gelen lot da rafa buradan yerleşir.
  assert.equal(rafaKaynakEngeli('depo_zemini', 'serbest', false), null);
  assert.equal(rafaKaynakEngeli('depo_zemini', 'red', false), RAFA_RED);
  assert.equal(rafaMiktarEngeli(8000n, 8000n), null);
  assert.equal(rafaMiktarEngeli(8000n, 8001n), 'Bu yerde bu lottan 8 var; fazlası yerleştirilmez.');
  assert.equal(rafaMiktarEngeli(0n, 1000n), RAFA_KABULDE_DEGIL);
  assert.equal(rafaMiktarEngeli(8000n, 0n), 'Miktar sıfırdan büyük olmalı.');
});

test('4685: depo istasyonundaki bakiye yerleşir, başka istasyondaki yerleşmez; kalite engeli aynı', () => {
  assert.equal(rafaKaynakEngeli('istasyon', 'serbest', true), null);
  assert.equal(rafaKaynakEngeli('istasyon', 'sartli', true), null);
  assert.equal(rafaKaynakEngeli('istasyon', 'serbest', false), RAFA_KABULDE_DEGIL);
  assert.equal(rafaKaynakEngeli('istasyon', 'karar_bekliyor', true), RAFA_KALITE_BEKLIYOR);
  assert.equal(rafaKaynakEngeli('istasyon', 'red', true), RAFA_RED);
  assert.equal(rafaKaynakEngeli('fason', 'serbest', true), RAFA_KABULDE_DEGIL);
});

test('4685: satır açıklaması teslim nosu, yoksa depo istasyonu; GKK metni yazılmaz', () => {
  assert.equal(rafaYerlestirIsi({ ...lot, teslimNo: 'ORN-TS-1', depoIstasyonunda: true }, null, 'ORN-A-02').aciklama, 'ORN-TS-1 ile depoya teslim edildi.');
  assert.equal(rafaYerlestirIsi({ ...lot, teslimNo: null, depoIstasyonunda: true }, null, 'ORN-A-02').aciklama, 'Depo istasyonunda duruyor.');
});

test('4685 Risk K1: miktar emirlerin netine sırayla bölünür; eksi ve sıfır net pay almaz, artan emirsizdir', () => {
  const iki = [{ uretimEmriId: 1, net: 5000n }, { uretimEmriId: 2, net: 5000n }];
  assert.deepEqual(emirlereBol(6000n, iki), [{ uretimEmriId: 1, miktar: 5000n }, { uretimEmriId: 2, miktar: 1000n }]);
  assert.deepEqual(emirlereBol(3000n, iki), [{ uretimEmriId: 1, miktar: 3000n }]);
  assert.deepEqual(emirlereBol(12000n, iki), [{ uretimEmriId: 1, miktar: 5000n }, { uretimEmriId: 2, miktar: 5000n }, { uretimEmriId: null, miktar: 2000n }]);
  assert.deepEqual(emirlereBol(4000n, [{ uretimEmriId: 1, net: -2000n }, { uretimEmriId: 2, net: 0n }, { uretimEmriId: 3, net: 4000n }]), [{ uretimEmriId: 3, miktar: 4000n }]);
  assert.deepEqual(emirlereBol(4000n, []), [{ uretimEmriId: null, miktar: 4000n }]);
});

test('istek: yalnız açık ya da stok yok ve tamamı yola çıkmamış istek depo işidir (iş kutusuyla aynı koşul)', () => {
  assert.equal(istekDepoIsiMi(istek), true);
  assert.equal(istekDepoIsiMi({ ...istek, durum: 'stok_yok' }), true);
  for (const durum of ['hazirlaniyor', 'teslim', 'iptal'] as const) assert.equal(istekDepoIsiMi({ ...istek, durum }), false, durum);
  assert.equal(istekDepoIsiMi({ ...istek, yoldaTeslim: { id: 1, no: 'ORN-TS-1' } }), false);
  assert.equal(istekDepoIsiMi({ ...istek, yoldaTeslim: { id: 1, no: 'ORN-TS-1' }, yoldaKismi: { yolda: '30', kalan: '70' } }), true);
});

test('4746: kısmi yoldaki istek kalanıyla yazar; kalan yoldaki ve alınandan çıkar, sıfırlanınca null', () => {
  assert.deepEqual(yoldaKismi('100', { yolda: '30', alinan: '0' }), { yolda: '30', kalan: '70' });
  assert.deepEqual(yoldaKismi('100', { yolda: '70', alinan: '20' }), { yolda: '70', kalan: '10' });
  assert.equal(yoldaKismi('100', { yolda: '80', alinan: '20' }), null);
  assert.equal(yoldaKismi('100', { yolda: '120', alinan: '0' }), null);
  const s = istekIsi({ ...istek, durum: 'stok_yok', aciklama: 'ORN not', yoldaTeslim: { id: 1, no: 'ORN-TS-1' }, yoldaKismi: { yolda: '30', kalan: '70' } });
  assert.deepEqual([s.durum, s.miktar, s.aciklama], ['Kısmen yolda', '70', '30 yolda, 70 kaldı. ORN not']);
});

// 5249: veritabanı miktarı üç ondalıklı metindir ("51.000"); açıklamaya olduğu gibi yazılırsa Türkçede elli bir bin okunur.
test('5249: açıklamadaki miktar fazla sıfırsız ve virgüllü yazılır (sayım farkı, defter farkı, rafa yerleştirme, yoldaki kısım)', () => {
  const fark = { id: 6, konumId: 11, konumKod: 'ORN-A-01', depoId: 1, malzemeId: 1, malzemeAd: 'ORN Çubuk', partiId: null, partiEtiketi: null, sistemMiktar: '51.000', sayilanMiktar: '48.500', fark: '-2.5', guncelMiktar: '51.000', sayanKisiId: 1, sayanAd: 'ORN Sayan', sayimZamani: Z } as never;
  assert.equal(sayimFarkiIsi(fark).aciklama, 'Sistem 51, sayılan 48,5; ORN Sayan saydı.');
  const defter = { malzemeId: 1, malzemeAd: 'ORN Çubuk', konumId: 11, konumKod: 'ORN-A-01', partiId: null, lotNo: null, statuId: null, kaliteDurumu: 'serbest', bakiye: '-1250.000', defter: '0.125' } as const;
  assert.equal(defterIsi(defter, Z).aciklama, 'Bakiye -1250, hareket defteri 0,125.');
  assert.equal(rafaYerlestirIsi(lot, { ...gkk, kabulMiktar: '8.000', hataliMiktar: '2.250' }, 'ORN-A-02').aciklama, 'ORN-GKK-1: 8 kabul, 2,25 hatalı.');
  const kismi = istekIsi({ ...istek, yoldaTeslim: { id: 1, no: 'ORN-TS-1' }, yoldaKismi: yoldaKismi('1.500', { yolda: '1.125', alinan: '0.000' }) });
  assert.equal(kismi.aciklama, '1,125 yolda, 0,375 kaldı. Hazırlanıp teslim edilecek.');
});

test('4746: emrin malzemesi yoldaysa düğme kalkar, bir kısmı yoldaysa kalanı teslim edilir', () => {
  const g = { emirId: 7, emirNo: 'ORN-UE-7', acilma: Z, opNo: 10, istasyonAd: 'ORN Torna', rezerveFisNo: null, malzemeler: [{ malzemeId: 1, ad: 'ORN çubuk', birim: 'adet', ihtiyac: 100_000n, verilen: 0n, rezerve: 0n }] };
  const oku = (yolda: bigint, kalan: bigint) => { const s = emirIsi({ ...g, istek: { id: 4, durum: 'acik', yolda, kalan } })!; return [s.durum, s.aciklama, s.eylemler.map((e) => e.anahtar)]; };
  assert.deepEqual(oku(0n, 100_000n), ['İstek açık', 'Verilen 0.', ['teslim-et']]);
  assert.deepEqual(oku(30_000n, 70_000n), ['Kısmen yolda', 'Verilen 0 · 30 yolda, 70 kaldı.', ['teslim-et']]);
  assert.deepEqual(oku(100_000n, 0n), ['Yolda', 'Verilen 0 · 100 yolda.', []]);
});

test('4746: parçanın yeri: aynı yer toplanır, kalite ve yoldaki hedef ayrı yazar, stok birimi adede çevrilir, bulunamayan uydurulmaz', () => {
  const yer = (x: Partial<ParcaYeri>): ParcaYeri => ({ yer: 'ORN-IST', kalite: 'serbest', miktar: '4', yolda: '0', hedef: null, ...x });
  assert.equal(yerMetni([yer({}), yer({ miktar: '2' }), yer({ yer: 'ORN-A-01' })]), 'ORN-IST 6 · ORN-A-01 4');
  assert.equal(yerMetni([yer({ kalite: 'karar_bekliyor' }), yer({ kalite: 'red', miktar: '1' }), yer({ kalite: 'sartli' })]), 'ORN-IST (kalite kararı bekliyor) 4 · ORN-IST (red) 1 · ORN-IST 4');
  assert.equal(yerMetni([yer({ yolda: '3', hedef: 'ORN-DEPO' })]), 'ORN-IST 1 · ORN-IST › ORN-DEPO 3');
  assert.equal(yerMetni([yer({ yolda: '9', hedef: null })]), 'ORN-IST › Yolda 4', 'yoldaki eldekini aşamaz');
  assert.equal(yerMetni([yer({ miktar: '5', birAdet: 2 })]), 'ORN-IST 2,5');
  assert.equal(yerMetni([yer({ miktar: '1.75', birAdet: 0.0175 }), yer({ yer: 'ORN-A-01', miktar: '0.438', birAdet: 0.0175 })]), 'ORN-IST 100 · ORN-A-01 25', '5430: çubuğun payı parçaya çevrilir');
  assert.equal(yerMetni([]), YERI_BILINMIYOR);
  // Kabuldeki, başka yerdekiler gidecek adede yetiyorsa fasondan dönmüş parçadır; yetmiyorsa gidecektir.
  const yerler = [{ ...yer({ yer: 'ORN-A-01', miktar: '10', birAdet: 2.5 }), konumTur: 'raf_gozu' }, { ...yer({ yer: 'ORN-KABUL', miktar: '7.5', birAdet: 2.5 }), konumTur: 'kabul' }];
  assert.deepEqual([yerMetni(gidecekYerleri(yerler, 4)), yerMetni(gidecekYerleri(yerler, 7))], ['ORN-A-01 4', 'ORN-A-01 4 · ORN-KABUL 3']);
});

const HM = { malzemeId: 1, statuId: 10 };
const depoParcasi = (d: Partial<DepodakiParca> & { ad?: string } = {}): DepodakiParca & { ad?: string } => ({ ...HM, kalite: 'serbest', konumTur: 'kabul', istasyonId: null, miktar: 4000n, yolda: 0n, ...d });
const rotaAdimi = (opNo: number, d: Partial<ParcaAdimi> = {}): ParcaAdimi => ({ isEmriId: opNo, opNo, ad: `ORN ${String(opNo)}`, istasyonId: opNo, acik: true, girdiler: [{ ...HM, birAdet: 1 }], fasonaAyrilan: null, ...d });
test('4746: depodaki parçanın hedefi onu alan ilk açık istasyon adımıdır; gidecek parça, kapalı adım, kendi istasyonu, red ve yoldaki pay iş olmaz', () => {
  const ozet = (p: DepodakiParca[], a: ParcaAdimi[]) => parcaHedefleri(p, a).map((h) => [h.parca.konumTur, h.adim.opNo, h.pay]);
  assert.deepEqual(ozet([depoParcasi()], [rotaAdimi(10, { girdiler: [] }), rotaAdimi(30), rotaAdimi(40)]), [['kabul', 30, 4000n]]);
  assert.deepEqual(ozet([depoParcasi()], [rotaAdimi(30, { acik: false }), rotaAdimi(40)]), [['kabul', 40, 4000n]]);
  assert.deepEqual(ozet([depoParcasi({ statuId: 20 })], [rotaAdimi(30)]), [], 'başka statüdeki parça');
  assert.deepEqual(ozet([depoParcasi({ konumTur: 'istasyon', istasyonId: 30 })], [rotaAdimi(30)]), [], 'zaten istasyonunda');
  assert.deepEqual(ozet([depoParcasi({ kalite: 'red' }), depoParcasi({ kalite: 'karar_bekliyor' })], [rotaAdimi(30)]), []);
  assert.deepEqual(ozet([depoParcasi({ kalite: 'sartli' })], [rotaAdimi(30)]), [['kabul', 30, 4000n]], 'şartlı kabul edilen de hazırlanır');
  assert.deepEqual(ozet([depoParcasi({ yolda: 3000n })], [rotaAdimi(30)]), [['kabul', 30, 1000n]]);
  assert.deepEqual(ozet([depoParcasi({ yolda: 4000n })], [rotaAdimi(30)]), []);
  // Fasona ayrılan önce kabul dışındaki yerden düşer; hepsi ayrılmışsa ya da ardında istasyon adımı yoksa satır yok.
  const fason = (n: number) => rotaAdimi(20, { istasyonId: null, fasonaAyrilan: n });
  const iki = [depoParcasi(), depoParcasi({ konumTur: 'raf_gozu', miktar: 5000n })];
  assert.deepEqual(ozet(iki, [fason(5), rotaAdimi(30)]), [['kabul', 30, 4000n]]);
  assert.deepEqual(ozet(iki, [fason(3), rotaAdimi(30)]), [['raf_gozu', 30, 2000n], ['kabul', 30, 4000n]]);
  assert.deepEqual(ozet(iki, [fason(9), rotaAdimi(30)]), []);
  assert.deepEqual(ozet(iki, [fason(0)]), []);
  // İstasyonsuz adım (giriş kontrolü) ardından istasyon adımı varsa atlanır, yoksa hedefin kendisidir; ardından fason gelirse parça onundur.
  const gkk = rotaAdimi(25, { istasyonId: null });
  assert.deepEqual(ozet([depoParcasi()], [gkk, rotaAdimi(30)]), [['kabul', 30, 4000n]]);
  assert.deepEqual(ozet([depoParcasi()], [gkk]), [['kabul', 25, 4000n]]);
  assert.deepEqual(ozet([depoParcasi()], [gkk, fason(4)]), []);
  assert.deepEqual([karardanSonrakiAdim(HM, [fason(1), gkk, rotaAdimi(30)])?.opNo, karardanSonrakiAdim(HM, [gkk])?.opNo, karardanSonrakiAdim(HM, [])], [30, 25, null]);
});
test('4746: pay adede çevrilir; tamamı gönderilince artık kalmaz, istenen payı aşmaz', () => {
  assert.deepEqual([payAdedi(7500n, 2.5), payAdedi(1000n, 1 / 3), payAdedi(400n, 1)], [3000n, 3000n, 400n]);
  const aday = { adet: 3000n, pay: 1000n, birAdet: 1 / 3 };
  assert.deepEqual([adedinMiktari(3000n, aday), adedinMiktari(1000n, aday), adedinMiktari(2999n, aday)], [1000n, 334n, 1000n]);
  // Adet katına denk gelmeyen payın tamamı istenince artık (100) yerde kalmaz; bir eksiği istenince yalnız o kadarı gider.
  const artikli = { adet: 3000n, pay: 7600n, birAdet: 2.5 };
  assert.deepEqual([adedinMiktari(3000n, artikli), adedinMiktari(2000n, artikli)], [7600n, 5000n]);
  // 5430: 1,75 çubuk 100 parçadır; yuvarlanmış 0,018'e bölünürse 97 çıkardı. Son parça 0,017 durur.
  const cubuk = { adet: 100_000n, pay: 1750n, birAdet: 0.0175 };
  assert.deepEqual([payAdedi(1750n, 0.0175), payAdedi(438n, 0.0175), payAdedi(17n, 0.0175), payAdedi(990n, 0.0033)], [100_000n, 25_000n, 1000n, 300_000n]);
  assert.deepEqual([adedinMiktari(25_000n, cubuk), adedinMiktari(40_000n, cubuk), adedinMiktari(100_000n, cubuk)], [438n, 700n, 1750n]);
  // 5475: teker teker gönderilince her parçaya miktar yeter, son parça da eksik kalmaz.
  for (const [birAdet, n] of [[0.0175, 100], [0.0033, 300], [1 / 57, 57], [0.4, 10]] as const) {
    let pay = BigInt(Math.ceil(n * birAdet * 1000 - 0.001));
    for (let kalan = n; kalan > 0; kalan -= 1) {
      const giden = adedinMiktari(1000n, { adet: BigInt(kalan) * 1000n, pay, birAdet });
      assert.ok(giden > 0n && Math.abs(Number(giden) - birAdet * 1000) <= 2, `${String(birAdet)}: ${String(kalan)} kala ${String(giden)} gitti`);
      pay -= giden;
      assert.equal(payAdedi(pay, birAdet), BigInt(kalan - 1) * 1000n);
    }
    assert.equal(pay, 0n);
  }
  assert.equal(parcaHazirlaEngeli(undefined, 1000n), PARCA_ARTIK_YOK);
  assert.equal(parcaHazirlaEngeli({ istasyonId: null, adet: 3000n }, 1000n), PARCA_ISTASYONU_YOK);
  assert.match(parcaHazirlaEngeli({ istasyonId: 1, adet: 3000n }, 4000n) ?? '', /3 adedi var; fazlası gönderilmez/);
  assert.equal(parcaHazirlaEngeli({ istasyonId: 1, adet: 3000n }, 3000n), null);
});
test('4746: parça satırı: düğme yalnız istasyonu belli ve kararı verilmiş parçada; rafa satırı yalnız tamamı parça satırlarındaysa düşer', () => {
  const g = { emirId: 7, emirNo: 'ORN-UE-7', bakiyeId: 9, malzemeAd: 'ORN Parça', adet: '4', yolda: '2', yer: 'ORN Kabul', partiId: null, lotNo: null, kalite: 'serbest' as const, konumaGelis: Z, opNo: 30, adimAd: 'Taşlama', istasyonAd: 'ORN Taşlama', rafaKalkar: true };
  const s = parcaIsi(g);
  assert.deepEqual([s.anahtar, s.durum, s.nereden, s.nereye, s.eylemler.map((e) => e.anahtar), s.aciklama], ['parca:9:7', 'Hazırlanacak', 'ORN Kabul', 'ORN Taşlama', ['parca-hazirla', 'rafa-yerlestir'], 'Sıradaki adım OP 30 Taşlama. 2 adet yolda.']);
  assert.deepEqual([parcaIsi({ ...g, istasyonAd: null }).eylemler.map((e) => e.anahtar), parcaIsi({ ...g, istasyonAd: null }).durum], [['rafa-yerlestir'], 'İstasyon bekliyor']);
  assert.deepEqual([parcaIsi({ ...g, kalite: 'karar_bekliyor' }).eylemler, parcaIsi({ ...g, kalite: 'karar_bekliyor' }).durum], [[], 'Kararda']);
  const rafa = { anahtar: 'rafa:9', miktar: '10' };
  const parca = (id: number, m: bigint) => ({ anahtar: `parca:9:${String(id)}`, miktar: '1', parcaMiktari: m });
  assert.deepEqual(rafaSatirlariniSadelestir([parca(7, 6000n), parca(8, 4000n), rafa]).map((x) => x.anahtar), ['parca:9:7', 'parca:9:8']);
  assert.deepEqual(rafaSatirlariniSadelestir([parca(7, 6000n), rafa, { anahtar: 'rafa:5', miktar: '1' }]).map((x) => x.anahtar), ['parca:9:7', 'rafa:9', 'rafa:5']);
  assert.deepEqual([parcaDepodaMi('kabul', false), parcaDepodaMi('raf_gozu', false), parcaDepodaMi('istasyon', false), parcaDepodaMi('istasyon', true), parcaDepodaMi('fason', false), parcaDepodaMi('yolda', false)], [true, true, false, true, false, false]);
});
test('4746, 5416: biten ürün satırı: düğme ve anahtar birlikte; gönderebilen ya da bırakabilen görür, yetkisiz görmez; kalite kararı bekleyen parça söylenir', () => {
  const u = { kalemId: 71, emirNo: 'ORN-UE-1', malzemeAd: 'ORN Flanş', adet: '5.0000', firmaAd: 'ORN Alıcı', siparisNo: 'ORN-SS-1', birak: 'kalem:71', bekliyor: Z };
  const b = urunSevkiIsi(u, 'ORN-A-01 5');
  assert.deepEqual([b.durum, b.miktar, b.nereden, b.nereye, b.aciklama, b.birak, b.eylemler], ['Gidecek', '5', 'ORN-A-01 5', 'ORN Alıcı', 'Sipariş ORN-SS-1.', 'kalem:71', [{ anahtar: 'sevkiyata-birak', kayitId: null }]]);
  assert.deepEqual([isEylemleriniSuz(b, ['stok.transfer']).birak, isEylemleriniSuz(b, ['stok.cikis']).birak, isEylemleriniSuz(b, ['sayfa.stok']).birak, isEylemleriniSuz(b, ['sayfa.stok']).eylemler], ['kalem:71', 'kalem:71', null, []]);
  assert.equal('neden' in b, false, 'beklenen yoksa neden yazılmaz');
  const s = urunSevkiIsi({ ...u, siparisNo: null, adet: null }, YERI_BILINMIYOR, 2);
  assert.deepEqual([s.miktar, s.aciklama, s.neden], [null, 'Siparişe bağlı değil.', '2 adet kalite kararı bekliyor. Beklenen: kalite.']);
});

test('T6: kaynak okuma işlemi KURGU 6b tablosuyla aynı; yalnız sayfa.stok taşıyana kendi okumalı kaynak gelmez', () => {
  assert.deepEqual(IS_KAYNAK_OKUMASI, {
    siparis: ['stok.giris', 'plan.planlama-oku'], sevk: ['stok.cikis', 'stok.giris'], 'emirsiz-donus': ['stok.cikis', 'stok.giris'], 'urun-sevki': null, fasona: null, parca: null, rafa: null, istek: null, toplama: null, teslim: ['stok.istek'], sayim: null,
    'sayim-farki': ['stok.sayim-onayla', 'stok.sayim'], defter: ['stok.eksi-onayla'], 'kapali-eksi': null, fazla: ['stok.giris', 'plan.planlama-oku', 'satin-alma.oku'], pano: null,
  });
  const okunan = (islemler: string[]): string[] => Object.keys(IS_KAYNAK_OKUMASI).filter((k) => isKaynagiOkunurMu(k as never, islemler));
  assert.deepEqual(okunan(['sayfa.stok']), ['urun-sevki', 'fasona', 'parca', 'rafa', 'istek', 'toplama', 'sayim', 'kapali-eksi', 'pano']);
  assert.deepEqual(okunan(['sayfa.stok', 'plan.planlama-oku']).sort(), ['fasona', 'fazla', 'istek', 'kapali-eksi', 'pano', 'parca', 'rafa', 'sayim', 'siparis', 'toplama', 'urun-sevki']);
  assert.ok(okunan(['sayfa.stok', 'satin-alma.oku']).includes('fazla'));
  assert.ok(okunan(['sayfa.stok', 'stok.eksi-onayla']).includes('defter'));
});

test('T5: eylem işlemi tek tabloda; depocu kendi eylemini görür, yalnız sayfa.stok yalnız Aç görür, fason dar yetkisi yalnız fason kabulünü', () => {
  const tablo = Object.fromEntries(IS_TURLERI.flatMap((t) => IS_EYLEMLERI.map((e) => [`${t}/${e}`, isEylemiIslemleri(t, e)])));
  for (const t of IS_TURLERI) {
    assert.deepEqual(tablo[`${t}/kabul-et`], t === 'fason' ? ['stok.giris', 'stok.fason-donus'] : ['stok.giris']);
    assert.deepEqual([tablo[`${t}/sevk-et`], tablo[`${t}/transfer-et`], tablo[`${t}/teslim-et`], tablo[`${t}/say`], tablo[`${t}/rafa-yerlestir`], tablo[`${t}/incele`]],
      [['stok.cikis'], ['stok.transfer'], ['stok.transfer'], ['stok.sayim'], ['stok.transfer'], null]);
    assert.deepEqual([tablo[`${t}/malzeme-hazirla`], tablo[`${t}/uretime-ver`], tablo[`${t}/fasona-gonder`], tablo[`${t}/alana-al`], tablo[`${t}/sevkiyata-birak`], tablo[`${t}/ise-gonder`]], [['stok.transfer'], ['stok.transfer'], ['stok.transfer', 'stok.cikis'], ['stok.transfer'], ['stok.transfer', 'stok.cikis'], ['stok.transfer']]);
  }
  const satir = (tur: IsSatiri['tur']): IsSatiri => ({ ...siparisIsi(siparis, '2026-12-14'), tur, eylemler: IS_EYLEMLERI.map((anahtar) => ({ anahtar, kayitId: 1 })) });
  const kalan = (tur: IsSatiri['tur'], islemler: string[]): string[] => isEylemleriniSuz(satir(tur), islemler).eylemler.map((e) => e.anahtar);
  // 4638 D3: Malzeme hazırla, Üretime ver (4682) ve Sevkiyat alanına al (5031), bitmiş işe Gönder (5812) stok.istek de ister (DEPOCU listesinde yok).
  assert.deepEqual(kalan('mal_kabul', DEPOCU), IS_EYLEMLERI.filter((e) => e !== 'malzeme-hazirla' && e !== 'parca-hazirla' && e !== 'uretime-ver' && e !== 'alana-al' && e !== 'ise-gonder'));
  assert.deepEqual(kalan('mal_kabul', [...DEPOCU, 'stok.istek']), [...IS_EYLEMLERI]);
  assert.deepEqual(kalan('mal_kabul', ['sayfa.stok']), ['incele']);
  assert.deepEqual(kalan('fason', ['sayfa.stok', 'stok.fason-donus']), ['kabul-et', 'incele']);
  assert.deepEqual(kalan('mal_kabul', ['sayfa.stok', 'stok.fason-donus']), ['incele']);
});

test('T8: çip sayısı kaynağın bütün satırlarını sayar, tablo kaynak başına sınırlı; son gelen önce, zamansız sonda; sınır en eskiyi düşürür (5136)', () => {
  // Kaynak eskiden yeniye gelir: ilk üç iş en eskisidir, sınırın dışında onlar kalır.
  const cok = Array.from({ length: IS_KAYNAK_SINIRI + 3 }, (_, i) => istekIsi({ ...istek, id: i + 1, acilis: new Date(Date.parse(Z) + i * 60_000).toISOString() }));
  const pano = panoIsleri({ eksiBakiye: 2, kritik: 0, logoFarki: 0, logoHatasi: 0, fasondaEksik: 0 });
  const c = isleriBirlestir([{ satirlar: pano }, { satirlar: cok }], ['sevk'], DEPOCU);
  assert.equal(c.sayilar.istek, IS_KAYNAK_SINIRI + 3);
  assert.equal(c.sayilar.uyari, 1);
  assert.equal(Object.values(c.sayilar).reduce((a, b) => a + b, 0), IS_KAYNAK_SINIRI + 4);
  assert.equal(c.satirlar.length, IS_KAYNAK_SINIRI + 1);
  assert.equal(c.satirlar.at(-1)!.anahtar, 'pano:eksi');
  assert.deepEqual(c.satirlar.slice(0, -1).map((s) => s.anahtar), Array.from({ length: IS_KAYNAK_SINIRI }, (_, i) => `istek:${String(IS_KAYNAK_SINIRI + 3 - i)}`));
  assert.deepEqual(c.okunamayanlar, ['sevk']);
});

test('5136: anı kaynağında belli satırın kişisi ilk kayıttan; anı bilinmeyende an ve kişi aynı kayıttan; bilinmeyen boş kalır', () => {
  const siparisten = { zaman: '2026-12-02T08:00:00Z', kimden: 'Deneme Satınalma' };
  const bos = { zaman: null, kimden: null };
  assert.deepEqual(gelisSec(Z, [bos, siparisten]), { zaman: Z, kimden: null }, 'başka kaydın kişisi bu ana yazılmaz');
  assert.deepEqual(gelisSec(Z, [{ zaman: null, kimden: 'Deneme Depo' }]), { zaman: Z, kimden: 'Deneme Depo' });
  assert.deepEqual(gelisSec(null, [bos, siparisten]), siparisten, 'üretimi olmayan fason işi siparişin anını taşır');
  assert.deepEqual(gelisSec(null, []), bos);
});

test('5136: sayım işi sayım süresinin dolduğu an düşer; hiç sayılmamış gözde an uydurulmaz', () => {
  assert.equal(sayimDustu('2026-10-01T08:00:00Z', 30), '2026-10-31T08:00:00.000Z');
  assert.equal(sayimDustu(null, 30), null);
});

test('5698: sayım satırı ne isteneni söyler; tarih tesis günüdür, gün ayardan gelir', () => {
  const satir = (sonSayim: string | null, gun: number): string => sayimIsi({ konumId: 11, kod: 'ORN-A-01', sonSayim }, gun).aciklama;
  assert.equal(satir(null, 30), 'Bu yerdeki malı sayın: hiç sayılmadı.');
  // UTC'de 11.11, tesiste 12.11.
  assert.equal(satir('2026-11-11T21:30:00Z', 30), 'Bu yerdeki malı sayın: son sayım 12.11.2026, 30 günden eski.');
  assert.equal(satir('2026-11-11T21:30:00Z', 60), 'Bu yerdeki malı sayın: son sayım 12.11.2026, 60 günden eski.');
});

// 4638 D1-2 (V4, Risk 5): aynı iş emrinin depo sevk çıkışı (gidiş) ve fason sipariş satırı (dönüş) tek satırdır; eylem gidişin var olan
// eylemidir (aynı kalem kimliği). İş emri boş, eşi olmayan ya da gidiş olmayan (dönüş kabulü) satır değişmez.
test('4638 D1-2: fason gidiş ve dönüşü aynı iş emrinde tek satır; eylem sevk kaleminin kimliğiyle; eşsiz ve iş emirsiz satır değişmez', () => {
  const gidis = { ...sevkIsi({ kalemId: 55, is: 'cikis', kaynak: 'fason', uretimEmriId: 9, emirNo: 'ORN-UE-9', isEmriId: 77, opNo: 30, malzemeId: 1, malzemeAd: 'ORN Flanş',
    adet: '40', kabulAdet: null, firmaId: 3, firmaAd: 'ORN Kaplama', tasima: 'firma', tetiklendi: Z, erken: false, siparisSatirId: 108 }), isEmriId: 77, fasonGidisi: true };
  const donus = { ...siparisIsi({ ...siparis, id: 108, siparisNo: 'ORN-SA-108', tedarikciAdi: 'ORN Kaplama', isEmriId: 77, emirNo: 'ORN-UE-9' }, '2026-11-01'), isEmriId: 77 };
  const esiz = { ...siparisIsi({ ...siparis, id: 109, siparisNo: 'ORN-SA-109', isEmriId: 78, emirNo: 'ORN-UE-9' }, '2026-11-01'), isEmriId: 78 };
  const emirsiz = { ...siparisIsi(siparis, '2026-11-01'), isEmriId: null };
  const l = fasonSatirlariniBirlestir([gidis, donus, esiz, emirsiz]);
  assert.deepEqual(l.map((s) => s.anahtar), ['fason:77', 'siparis:109', 'siparis:7']);
  const f = l[0]!;
  assert.equal(f.tur, 'fason');
  assert.equal(f.no, 'ORN-SA-108', 'satırın numarası fason siparişi');
  assert.equal(f.durum, 'Gidecek');
  assert.deepEqual(f.eylemler, [{ anahtar: 'sevk-et', kayitId: 55 }], 'eylem gidişin var olan ucu, aynı kalem kimliği');
  assert.equal(f.nereye, 'ORN Kaplama');
  assert.equal(l[1], esiz, 'eşi olmayan dönüş aynı nesne');
  assert.equal(l[2], emirsiz);
  // Gidiş yapılınca sevk satırı kaynakta düşer: dönüş bugünkü fason satırıyla kalır.
  assert.deepEqual(fasonSatirlariniBirlestir([donus]).map((s) => [s.anahtar, s.eylemler]), [['siparis:108', [{ anahtar: 'kabul-et', kayitId: 108 }]]]);
  // Dönüş kabulü (sevk giriş) gidiş değildir, birleşmez.
  const kabul = { ...gidis, anahtar: 'sevk:56', fasonGidisi: false };
  assert.deepEqual(fasonSatirlariniBirlestir([kabul, donus]).map((s) => s.anahtar), ['sevk:56', 'siparis:108']);
});

// Risk (D1 bakışı): parçalı gidiş ya da bölünmüş dönüşte birleşme olmaz; her kalem kendi satırı ve eylemiyle kalır, anahtar tekil.
test('4638 D1-3: iki gidiş + bir dönüş ya da bir gidiş + iki dönüş birleşmez; satır, anahtar ve eylem kaybolmaz', () => {
  const gidis = (kalemId: number) => ({ ...sevkIsi({ kalemId, is: 'cikis', kaynak: 'fason', uretimEmriId: 9, emirNo: 'ORN-UE-9', isEmriId: 77, opNo: 30, malzemeId: 1,
    malzemeAd: 'ORN Flanş', adet: '20', kabulAdet: null, firmaId: 3, firmaAd: 'ORN Kaplama', tasima: 'firma', tetiklendi: Z, erken: false, siparisSatirId: 108 }), isEmriId: 77, fasonGidisi: true });
  const donus = (id: number) => ({ ...siparisIsi({ ...siparis, id, siparisNo: `ORN-SA-${id}`, tedarikciAdi: 'ORN Kaplama', isEmriId: 77, emirNo: 'ORN-UE-9' }, '2026-11-01'), isEmriId: 77 });
  for (const girdi of [[gidis(55), gidis(56), donus(108)], [gidis(55), donus(108), donus(109)]]) {
    const l = fasonSatirlariniBirlestir(girdi);
    assert.equal(l.length, girdi.length);
    assert.equal(new Set(l.map((s) => s.anahtar)).size, l.length, 'anahtar tekil');
    assert.ok(!l.some((s) => s.anahtar.startsWith('fason:')));
    assert.deepEqual(l.map((s) => s.eylemler), girdi.map((s) => s.eylemler), 'her kalemin eylemi kalır');
  }
});

// 4699: önceki adımın ürettiği, gönderilmemiş sağlam "Fasona gidecek" satırıdır; siparişin firması, nosu ve adedi satırda.
const gidis4699 = (g: Partial<FasonGidisGirdisi>): FasonGidisGirdisi => ({
  isEmriId: 77, emirNo: 'ORN-UE-9', malzemeAd: 'ORN Flanş', firmaAd: 'ORN Kaplama', gonderilen: 0, gidecek: 5, cikacak: 0, fasonda: 0, asama: 'birakilir', birak: 'fason:77',
  siparisler: [{ no: 'ORN-SA-108', firma: 'ORN Kaplama', miktar: '10', birim: 'adet' }], ...g,
});
const donus4699 = (id: number) => ({ ...siparisIsi({ ...siparis, id, siparisNo: `ORN-SA-${String(id)}`, tedarikciAdi: 'ORN Kaplama', isEmriId: 77, emirNo: 'ORN-UE-9' }, '2026-11-01'), isEmriId: 77 });
test('4699: gidecek kadar satır; sipariş no, firma ve adet; siparişsiz ve firmasız adım da görünür, düğmesiz', () => {
  const s = fasonaIsi(gidis4699({}))!;
  assert.deepEqual([s.tur, s.no, s.miktar, s.birim, s.nereye, s.durum, s.aciklama, s.birak], ['fason', 'ORN-SA-108', '5', 'adet', 'ORN Kaplama', 'Gidecek', 'ORN-SA-108 · ORN Kaplama · 10 adet', 'fason:77']);
  assert.deepEqual(s.eylemler, [{ anahtar: 'fasona-gonder', kayitId: null }]);
  const siparissiz = fasonaIsi(gidis4699({ siparisler: [] }))!;
  assert.deepEqual([siparissiz.no, siparissiz.aciklama, siparissiz.nereye, siparissiz.eylemler.length, siparissiz.neden, 'neden' in s], ['ORN-UE-9', 'Sipariş yok', 'ORN Kaplama', 1, 'Sipariş yok. Beklenen: satın alma.', false]);
  const firmasiz = fasonaIsi(gidis4699({ siparisler: [], firmaAd: null, asama: 'firma-yok', birak: null }))!;
  assert.deepEqual([firmasiz.durum, firmasiz.ton, firmasiz.nereye, firmasiz.eylemler, firmasiz.neden], ['Firma seçilmedi', 'uyari', null, [], 'Gönderilemez: firma seçilmedi. Beklenen: satın alma.']);
  const iki = fasonaIsi(gidis4699({ firmaAd: null, siparisler: [{ no: 'ORN-SA-1', firma: 'ORN A', miktar: '6.5', birim: null }, { no: 'ORN-SA-2', firma: 'ORN B', miktar: '4', birim: 'adet' }] }))!;
  assert.deepEqual([iki.no, iki.nereye, iki.aciklama], ['ORN-SA-1 +1', 'ORN A / ORN B', 'ORN-SA-1 · ORN A · 6,5 adet; ORN-SA-2 · ORN B · 4 adet']);
  // 5031: alanda olmayan parça varken aynı satırdan alana alınır; firma seçilmemişken de.
  assert.deepEqual(fasonaIsi(gidis4699({}), 'Depo', true)!.eylemler, [{ anahtar: 'fasona-gonder', kayitId: null }, { anahtar: 'alana-al', kayitId: 77 }]);
  assert.deepEqual(fasonaIsi(gidis4699({ asama: 'firma-yok', birak: null }), 'Depo', true)!.eylemler.map((e) => e.anahtar), ['alana-al']);
  const bekleyen = fasonaIsi(gidis4699({ asama: 'sevkiyatta', birak: null }), 'Depo', false, 3)!;
  assert.deepEqual([bekleyen.durum, bekleyen.eylemler, bekleyen.neden], ['Üretim bekliyor', [], 'Önceki operasyon bitmedi. Beklenen: üretim. 3 adet kalite kararı bekliyor. Beklenen: kalite.']);
  assert.equal(fasonaIsi(gidis4699({ asama: 'depoda', birak: null })), null, 'depoda son çıkış bekleyen sevk satırıdır, ikinci satır yok');
  assert.equal(fasonaIsi(gidis4699({ gonderilen: 5, gidecek: 0, fasonda: 5, asama: null, birak: null })), null, 'hepsi gitti: satır yok');
});
test('5416: düğmesiz fason satırı nedenini yazar; firma, sipariş, aşama ve adedin her hâlinde', () => {
  const siparis1 = [{ no: 'ORN-SA-108', firma: 'ORN Kaplama', miktar: '10', birim: 'adet' }];
  let dugmesiz = 0;
  for (const siparisler of [[], siparis1]) for (const firmaId of [null, 7]) for (const asama of ['birakilir', 'depoda', 'sevkiyatta', 'firma-yok', null] as const) for (const gidecek of [0, 5]) for (const fasonda of [0, 2]) {
    const g = gidis4699({ siparisler, firmaId, asama, gidecek, fasonda, gonderilen: fasonda, birak: asama === 'birakilir' ? 'fason:77' : null });
    const satirlar = [fasonaIsi(g), fasondanDonecekIsi(g)].filter((s) => s !== null);
    for (const l of [satirlar, fasonSatirlariniBirlestir([...satirlar, donus4699(3)])]) for (const s of l) {
      if (s.eylemler.length > 0) continue;
      dugmesiz += 1;
      assert.ok((s.neden ?? '') !== '', JSON.stringify([asama, gidecek, fasonda, firmaId, s]));
    }
  }
  assert.ok(dugmesiz > 20);
});
test('4746: firmadaki parça kendi "Fasondan dönecek" satırıdır; dönüşü siparişte ya da sevkiyat kaleminde duruyorsa ikinci satır olmaz, gidiş satırı onu düşürmez', () => {
  assert.equal(fasondanDonecekIsi(gidis4699({})), null, 'firmada parça yoksa satır yok');
  const g = gidis4699({ gonderilen: 9, gidecek: 2, fasonda: 4, siparisler: [] });
  const s = fasondanDonecekIsi(g)!;
  assert.deepEqual([s.tur, s.no, s.miktar, s.nereden, s.nereye, s.aciklama, s.eylemler], ['fason', 'ORN-UE-9', '4', 'ORN Kaplama', 'Depo', 'Sipariş yok', [{ anahtar: 'kabul-et', kayitId: null }]]);
  const anahtarlar = (l: Parameters<typeof fasonSatirlariniBirlestir>[0]) => fasonSatirlariniBirlestir(l).map((x) => x.anahtar);
  assert.deepEqual(anahtarlar([fasonaIsi(g)!, s]), ['fasona:77', 'fasonda:77']);
  assert.deepEqual(anahtarlar([donus4699(108), s]), ['siparis:108']);
  const sevk = (is: 'cikis' | 'kabul', kaynak: 'fason' | 'fason-donus') => ({ ...sevkIsi({ kalemId: 56, is, kaynak, uretimEmriId: 9, emirNo: 'ORN-UE-9', isEmriId: 77, opNo: 30, malzemeId: 1, malzemeAd: 'ORN Flanş', adet: '4.0000',
    kabulAdet: null, firmaId: 3, firmaAd: 'ORN Kaplama', tasima: 'firma', tetiklendi: Z, erken: false, siparisSatirId: null }), isEmriId: 77, fasonGidisi: is === 'cikis' });
  assert.deepEqual(anahtarlar([sevk('kabul', 'fason-donus'), s]), ['sevk:56']);
  assert.deepEqual(anahtarlar([sevk('cikis', 'fason'), s]), ['sevk:56', 'fasonda:77'], 'çıkmayı bekleyen gidiş dönüş değildir');
  assert.deepEqual(anahtarlar([{ ...donus4699(109), isEmriId: 78 }, s]), ['siparis:109', 'fasonda:77'], 'başka adımın dönüşü bu adımı kapatmaz');
});
test('4699: depoda son çıkış bekleyen gidiş siparişin nosunu, firmasını ve adedini taşır; erken bırakılan "Erken" kalır', () => {
  const sevk = (erken: boolean) => sevkIsi({ kalemId: 55, is: 'cikis', kaynak: 'fason', uretimEmriId: 9, emirNo: 'ORN-UE-9', isEmriId: 77, opNo: 30, malzemeId: 1, malzemeAd: 'ORN Flanş', adet: '5.0000',
    kabulAdet: null, firmaId: null, firmaAd: null, tasima: 'firma', tetiklendi: Z, erken, siparisSatirId: null });
  const iki = [{ no: 'ORN-SA-1', firma: 'ORN A', miktar: '6', birim: 'adet' }, { no: 'ORN-SA-2', firma: 'ORN B', miktar: '4', birim: 'adet' }];
  const s = fasonSevkIsi(sevk(false), gidis4699({ firmaAd: null, siparisler: iki }));
  assert.deepEqual([s.tur, s.no, s.miktar, s.nereye, s.durum, s.aciklama], ['fason', 'ORN-SA-1 +1', '5', 'ORN A / ORN B', 'Gidecek', 'ORN-SA-1 · ORN A · 6 adet; ORN-SA-2 · ORN B · 4 adet']);
  assert.deepEqual(s.eylemler, [{ anahtar: 'sevk-et', kayitId: 55 }]);
  // 4708: gidişi önceden yazılmış kalemin adedi pencerede değişmez; bilgi satıra taşınır, yoksa hiç yazılmaz.
  assert.equal('adetSabit' in s, false);
  assert.equal(fasonSevkIsi(sevkIsi({ kalemId: 55, is: 'cikis', kaynak: 'fason', uretimEmriId: 9, emirNo: 'ORN-UE-9', isEmriId: 77, opNo: 30, malzemeId: 1, malzemeAd: 'ORN Flanş', adet: '5.0000',
    kabulAdet: null, firmaId: null, firmaAd: null, tasima: 'firma', tetiklendi: Z, erken: false, siparisSatirId: null, adetSabit: true }), gidis4699({})).adetSabit, true);
  const siparissiz = fasonSevkIsi(sevk(true), gidis4699({ siparisler: [] }));
  assert.deepEqual([siparissiz.no, siparissiz.nereye, siparissiz.durum, siparissiz.aciklama], [sevk(true).no, 'ORN Kaplama', 'Erken', 'Sipariş yok']);
});
test('4699: hiç parça gitmemişken tek satır, Kabul et yok; firmada parça varken aynı satırda gönder ve kabul; çok siparişte satırlar ayrı', () => {
  const [once, ...fazla] = fasonSatirlariniBirlestir([donus4699(108), fasonaIsi(gidis4699({}))!]);
  assert.equal(fazla.length, 0);
  assert.deepEqual([once!.anahtar, once!.no, once!.miktar, once!.eylemler.map((e) => e.anahtar)], ['fason:77', 'ORN-SA-108', '5', ['fasona-gonder']]);
  const uretilmedi = fasonaIsi(gidis4699({ gidecek: 0, asama: null, birak: null }))!;
  // Erken bırakılmış gidiş son çıkışta beklerken adımın "bekliyor" satırı ikinci satır açmaz; dönüş onunla birleşir.
  const erken = { ...uretilmedi, anahtar: 'sevk:55', durum: 'Erken', eylemler: [{ anahtar: 'sevk-et' as const, kayitId: 55 }], fasonBekliyor: false };
  assert.deepEqual(fasonSatirlariniBirlestir([erken, donus4699(108), uretilmedi]).map((s) => [s.anahtar, s.eylemler]), [['fason:77', [{ anahtar: 'sevk-et', kayitId: 55 }]]]);
  assert.deepEqual(fasonSatirlariniBirlestir([donus4699(108), uretilmedi]).map((s) => [s.anahtar, s.durum, s.miktar, s.eylemler]), [['fason:77', 'Üretim bekliyor', null, []]]);
  assert.deepEqual(fasonSatirlariniBirlestir([uretilmedi]), [], 'siparişsiz, üretilmemiş adım iş değildir');
  const kismi = fasonSatirlariniBirlestir([donus4699(108), fasonaIsi(gidis4699({ gonderilen: 5, gidecek: 3, fasonda: 5 }))!]);
  assert.deepEqual(kismi.map((s) => [s.anahtar, s.miktar, s.eylemler]), [['fason:77', '3', [{ anahtar: 'fasona-gonder', kayitId: null }, { anahtar: 'kabul-et', kayitId: 108 }]]]);
  assert.match(kismi[0]!.aciklama, /^5 adet fasonda; dönüş/);
  // İki sipariş: birleşmez, gitmeden kabul edilmez; parça gidince dönüşler kabul edilir.
  const ayri = fasonSatirlariniBirlestir([donus4699(108), donus4699(109), fasonaIsi(gidis4699({}))!]);
  assert.deepEqual(ayri.map((s) => [s.anahtar, s.eylemler.map((e) => e.anahtar)]), [['siparis:108', []], ['siparis:109', []], ['fasona:77', ['fasona-gonder']]]);
  assert.deepEqual(fasonSatirlariniBirlestir([donus4699(108), donus4699(109), uretilmedi]).map((s) => s.durum), ['Önce gönderilir', 'Önce gönderilir']);
  const sonra = fasonSatirlariniBirlestir([donus4699(108), donus4699(109), fasonaIsi(gidis4699({ gonderilen: 5, fasonda: 5 }))!]);
  assert.deepEqual(sonra.map((s) => s.eylemler.map((e) => e.anahtar)), [['kabul-et'], ['kabul-et'], ['fasona-gonder']]);
});

// 4638 D3 (V2, Risk 1): emir satırı ilk hammadde adımının malzemesini izler; verilen teslim alınan ile net sarfın büyüğüdür.
test('4638 D3-3: ilk HM adımı en küçük hammadde OP; verilen max(teslim, sarf); satır eksik varken durur, hepsi verilince düşer', () => {
  const hm = new Set([1, 2]);
  const ilk = ilkHmAdimi([{ malzemeNo: 3, opNo: 5, brut: '1.0000' }, { malzemeNo: 2, opNo: 20, brut: '4.0000' }, { malzemeNo: 1, opNo: 10, brut: '2.5000' }, { malzemeNo: 1, opNo: 10, brut: '1.2504' }], (m) => hm.has(m));
  assert.deepEqual(ilk, { opNo: 10, ihtiyac: new Map([[1, 3751n]]) }, 'tamamlamadaki gibi yukarı yuvarlanır');
  assert.equal(ilkHmAdimi([{ malzemeNo: 3, opNo: 10, brut: '1' }], (m) => hm.has(m)), null, 'hammaddesiz emir');
  assert.equal(emreVerilen(6000n, 6000n), 6000n, 'teslim edilip sarf edilen iki kez sayılmaz');
  assert.equal(emreVerilen(2000n, 7000n), 7000n);
  const girdi = { emirId: 9, emirNo: 'ORN-UE-9', acilma: Z, opNo: 10, istasyonAd: 'ORN Testere', istek: null, rezerveFisNo: null };
  const m = { malzemeId: 1, ad: 'ORN Çubuk', birim: 'kg', ihtiyac: 10000n, verilen: emreVerilen(6000n, 6000n), rezerve: 0n };
  const s = emirIsi({ ...girdi, malzemeler: [m] })!;
  assert.deepEqual(Object.keys(s).sort(), [...ALANLAR].sort());
  assert.equal(s.anahtar, 'emir:9');
  assert.equal(s.tur, 'uretim');
  assert.equal(s.durum, 'Malzeme bekliyor');
  assert.equal(s.miktar, '10');
  assert.deepEqual(s.eylemler, [{ anahtar: 'malzeme-hazirla', kayitId: 9 }]);
  assert.equal(emirIsi({ ...girdi, malzemeler: [{ ...m, verilen: emreVerilen(10000n, 6000n) }] }), null, 'verildi: satır düşer');
  assert.equal(emirIsi({ ...girdi, malzemeler: [{ ...m, rezerve: 4000n }], rezerveFisNo: 'RZ-000002' })!.durum, 'Rezerve var');
  assert.match(emirIsi({ ...girdi, malzemeler: [{ ...m, rezerve: 4000n }], rezerveFisNo: 'RZ-000002' })!.aciklama, /Rezerve 4 kg \(RZ-000002\)/);
  const istekli = emirIsi({ ...girdi, malzemeler: [m], istek: { id: 31, durum: 'hazirlandi' } })!;
  assert.equal(istekli.durum, 'Hazırlandı');
  assert.deepEqual(istekli.eylemler, [{ anahtar: 'teslim-et', kayitId: 31 }]);
  const iki = emirIsi({ ...girdi, malzemeler: [m, { ...m, malzemeId: 2, ad: 'ORN Sac', verilen: 10000n }] })!;
  assert.equal(iki.malzeme, 'ORN Çubuk', '4746: biri verilmişse eksik olan yazar');
  assert.match(iki.aciklama, /^Eksik: ORN Çubuk/);
  assert.equal(iki.miktar, null);
  assert.equal(emirIsi({ ...girdi, malzemeler: [m, { ...m, malzemeId: 2, ad: 'ORN Sac' }] })!.malzeme, '2 malzeme');
});

test('4746: bölünen emre verilen malzeme partilerinindir; toplam artmaz, üstün kendi ihtiyacı önce gelir, iptal parti pay almaz', () => {
  const e = (id: number, ustId: number | null, ihtiyac: bigint, verilen: bigint, ek: { ustKayit?: boolean; iptal?: boolean } = {}) => ({ id, ustId, ihtiyac, verilen, ustKayit: false, iptal: false, ...ek });
  const oku = (l: Parameters<typeof bolunenVerilenler>[0]) => [...bolunenVerilenler(l)].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  assert.deepEqual(oku([e(1, null, 4n, 4n, { ustKayit: true }), e(2, 1, 2n, 0n), e(3, 1, 2n, 0n)]), [0n, 2n, 2n]);
  assert.deepEqual(oku([e(1, null, 4n, 3n, { ustKayit: true }), e(2, 1, 2n, 0n), e(3, 1, 2n, 0n)]), [0n, 2n, 1n], 'kısmi verilen sırayla geçer');
  assert.deepEqual(oku([e(1, null, 3n, 4n), e(2, 1, 2n, 0n)]), [3n, 1n], 'üstte kalanın ihtiyacı üstte durur');
  assert.deepEqual(oku([e(1, null, 4n, 4n, { ustKayit: true }), e(2, 1, 2n, 0n, { iptal: true }), e(3, 1, 2n, 1n)]), [3n, 0n, 2n]);
  assert.deepEqual(oku([e(1, null, 4n, 4n, { ustKayit: true }), e(2, 1, 4n, 0n, { ustKayit: true }), e(3, 2, 4n, 0n)]), [0n, 0n, 4n], 'partinin partisi');
  assert.deepEqual(oku([{ ...e(1, null, 2n, 3n, { ustKayit: true }), cekilen: 2n }, e(2, 1, 2n, 0n)]), [2n, 1n], '5028: üstün dağıtılmadan önce kullandığı partiye geçmez');
});

test("4682: Üretime ver yalnız kabul alanındaki serbest ve statüsüz lotta; Rafa yerleştir önde kalır", () => {
  assert.equal(uretimeVerilirMi('kabul', 'serbest', null), true);
  for (const [tur, kalite, statu] of [['depo_zemini', 'serbest', null], ['raf_gozu', 'serbest', null], ['kabul', 'sartli', null], ['kabul', 'karar_bekliyor', null], ['kabul', 'red', null], ['kabul', 'serbest', 4]] as const) {
    assert.equal(uretimeVerilirMi(tur, kalite, statu), false, `${tur} ${kalite} ${String(statu)}`);
  }
  assert.deepEqual(rafaYerlestirIsi({ ...lot, uretimeVerilir: true }, gkk, null).eylemler, [{ anahtar: 'rafa-yerlestir', kayitId: 21 }, { anahtar: 'uretime-ver', kayitId: 21 }]);
  assert.deepEqual(rafaYerlestirIsi({ ...lot, uretimeVerilir: false }, gkk, null).eylemler, [{ anahtar: 'rafa-yerlestir', kayitId: 21 }]);
});

test('4682: lottan verilebilecek lot, emrin hakkı, istek ve eksiğin küçüğüdür; sıra: seçilebilen, malzemesi ayrılmış, öncelik, termin, açılış', () => {
  const aday = { emirId: 1, oncelik: 3, teslim: null, istasyonAd: 'ORN Torna', eksik: 5000n, ayrilan: 0n, hak: 9000n, istenen: null, yoldaTeslimNo: null };
  const tek = (ek: Partial<typeof aday> | object, lotMiktari = 8000n) => { const [s] = uretimeVerSirala([{ ...aday, ...ek }], lotMiktari); return [s!.verilebilecek, s!.engel]; };
  assert.deepEqual(tek({}), [5000n, null]);
  assert.deepEqual(tek({ eksik: 20000n }), [8000n, null], 'lot kadar');
  assert.deepEqual(tek({ hak: 2000n }), [2000n, null], 'başka emre ayrılan düşülmüş hak kadar');
  assert.deepEqual(tek({ istenen: 3000n }), [3000n, null], 'açık istek kadar');
  assert.deepEqual(tek({ istenen: 7000n }), [5000n, null], 'istek eksikten büyükse eksik kadar');
  assert.deepEqual(tek({ hak: -1000n }), [0n, 'Stok başka emirlere ayrılmış.']);
  assert.deepEqual(tek({ istasyonAd: null }), [5000n, 'Adımın istasyonu yok ya da adım fasonda; buradan verilmez.']);
  assert.deepEqual(tek({ yoldaTeslimNo: 'ORN-TS-1' }), [5000n, 'ORN-TS-1 yolda; istasyon alınca kalanı verilir.']);
  const sira = uretimeVerSirala([
    { ...aday, emirId: 1, hak: 0n, ayrilan: 1n, oncelik: 1 }, { ...aday, emirId: 2 }, { ...aday, emirId: 3, teslim: '2099-02-01' }, { ...aday, emirId: 4, teslim: '2099-01-01' },
    { ...aday, emirId: 6, oncelik: 1 }, { ...aday, emirId: 5, ayrilan: 1000n }, { ...aday, emirId: 0 },
  ], 8000n);
  assert.deepEqual(sira.map((s) => s.emirId), [5, 6, 4, 3, 0, 2, 1]);
});

test('4638 D3-5: Malzeme hazırla iki yetki ister (stok.transfer ve stok.istek)', () => {
  const hazirla = emirIsi({ emirId: 9, emirNo: 'ORN-UE-9', acilma: Z, opNo: 10, istasyonAd: null, rezerveFisNo: null, istek: null,
    malzemeler: [{ malzemeId: 1, ad: 'ORN', birim: null, ihtiyac: 1000n, verilen: 0n, rezerve: 0n }] })!;
  assert.deepEqual(hazirla.eylemler, [{ anahtar: 'malzeme-hazirla', kayitId: 9 }]);
  assert.deepEqual(isEylemleriniSuz(hazirla, ['stok.transfer']).eylemler, []);
  assert.deepEqual(isEylemleriniSuz(hazirla, ['stok.istek']).eylemler, []);
  assert.deepEqual(isEylemleriniSuz(hazirla, ['stok.transfer', 'stok.istek']).eylemler, hazirla.eylemler);
});

test('4638 D4-6: tedarik metni talepte talep no ve durum, siparişte sipariş no ve termin, aynı belge bir kez; emirli siparişte talep no', () => {
  assert.equal(tedarikMetni([
    { asama: 'talep', talepNo: 'TL-1', talepDurumu: 'teklif_isteniyor', siparisNo: null, termin: null },
    { asama: 'siparis', talepNo: 'TL-2', talepDurumu: 'siparis_verildi', siparisNo: 'SA-9', termin: '2026-12-24' },
    { asama: 'siparis', talepNo: 'TL-2', talepDurumu: 'siparis_verildi', siparisNo: 'SA-9', termin: '2026-12-24' },
  ]), 'Talep TL-1: teklif isteniyor · Sipariş SA-9, termin 2026-12-24');
  const girdi = { emirId: 9, emirNo: 'ORN-UE-9', acilma: Z, opNo: 10, istasyonAd: null, istek: null, rezerveFisNo: null,
    malzemeler: [{ malzemeId: 1, ad: 'ORN', birim: 'kg', ihtiyac: 1000n, verilen: 0n, rezerve: 0n }] };
  assert.equal(emirIsi({ ...girdi, tedarik: [{ asama: 'talep', talepNo: 'TL-1', talepDurumu: 'degerlendirme', siparisNo: null, termin: null }] })!.aciklama,
    'Verilen 0 · Talep TL-1: teklifler değerlendiriliyor.');
  assert.equal(siparisIsi({ ...siparis, talepNo: 'TL-7', uretimEmriId: 9 }, '2026-11-01').aciklama.startsWith('Talep TL-7 · '), true);
  assert.equal(siparisIsi({ ...siparis, talepNo: 'TL-7', uretimEmriId: null }, '2026-11-01').aciklama.includes('TL-7'), false, 'emirsiz siparişte yazılmaz');
});

test('5415: bırakılan parça adımın satırına yazılır; teslim alma öndedir, satır listenin başındadır', () => {
  const s = fasonaIsi(gidis4699({}), 'Depo', true)!;
  const b = (ek: Partial<AdimBirakmalari['birakmalar'][number]> = {}): AdimBirakmalari['birakmalar'][number] =>
    ({ parca: '1:0', konumId: 4, yer: 'ORN Tesviye', hedefYeri: null, adet: 2, ilkAdet: 2, alinan: 0, eksikNedeni: null, kisiAd: 'ORN Kişi', zaman: Z, ...ek });
  const yaz = (birakmalar: AdimBirakmalari['birakmalar'], ek: Partial<AdimBirakmalari> = {}): IsSatiri => birakilaniYaz(s, { birakmalar, bosta: [], alinabilir: true, firmaVar: true, ...ek }, 77);
  assert.equal(yaz([]), s);
  const iki = yaz([b(), b({ adet: 1, ilkAdet: 3, alinan: 2, eksikNedeni: 'ORN neden' }), b({ konumId: 5, hedefYeri: 'ALAN-1, ORN A1' })], { bosta: [{ parca: '1:0', adet: 3 }] });
  assert.deepEqual([iki.nereden, iki.birakilan], ['Çıkış alanı: ORN Tesviye (3) · Sevkiyat alanı: ALAN-1, ORN A1 (2) · Bırakılmadı (3)', { adet: 5, bilgi: '2/3 alındı: ORN neden', yerler: [{ konumId: 4, adet: 3 }, { konumId: 5, adet: 2 }] }]);
  assert.deepEqual([iki.durum, iki.zaman, iki.kimden, iki.eylemler.map((e) => e.anahtar)], ['Teslim alınacak', Z, 'ORN Kişi', ['fason-teslim-al', 'fasona-gonder', 'alana-al']]);
  assert.equal(yaz([b({ eksikNedeni: 'ORN yerinde yok' })]).birakilan!.bilgi, '0/2 alındı: ORN yerinde yok', 'hiç alınamayanın nedeni de görünür');
  // Birleştirmede iki dalın parçası bir adettir: 9 set iki dalda 18 yazılmaz.
  const dalli = yaz([b({ parca: '1:1', adet: 9 }), b({ parca: '1:2', adet: 7 })], { bosta: [{ parca: '1:2', adet: 2 }] });
  assert.deepEqual([dalli.birakilan!.adet, dalli.birakilan!.yerler, dalli.nereden], [9, [{ konumId: 4, adet: 9 }], 'Çıkış alanı: ORN Tesviye (9) · Bırakılmadı (2)']);
  assert.deepEqual(yaz([b()]).eylemler.map((e) => e.anahtar), ['fason-teslim-al', 'fasona-gonder'], 'hepsi bırakıldıysa alma teslim almadır');
  // Çizili alan yokken: firması olan parça olduğu yerden gider, firması da yoksa yol yoktur.
  assert.deepEqual([yaz([b()], { alinabilir: false }).durum, yaz([b()], { alinabilir: false }).eylemler.map((e) => e.anahtar)], ['Teslim alınacak', ['fasona-gonder']]);
  assert.deepEqual([yaz([b()], { alinabilir: false, firmaVar: false }).durum, yaz([b()], { alinabilir: false, firmaVar: false }).birakilan!.bilgi], ['Teslim alınamaz', 'Teslim alınamaz: sevkiyat alanı çizili değil, firma seçilmedi']);
  const yeni: IsSatiri = { ...s, anahtar: 'fasona:78', zaman: '2026-12-11T08:00:00+03:00' };
  assert.deepEqual(isleriBirlestir([{ satirlar: [yeni, iki] }], [], DEPOCU).satirlar.map((x) => x.anahtar), ['fasona:77', 'fasona:78']);
  assert.ok(!isEylemleriniSuz(iki, ['sayfa.stok']).eylemler.some((e) => e.anahtar === 'fason-teslim-al'));
});

test('5812: kapanmış işin eksisi satırı; önce iade, sonra gönderim; gönderilemiyorsa nedeni; özet yalnız açıklanmayanı sayar', () => {
  const lot = { konumId: 11, konumKod: 'ORN-A-01', partiId: 31 };
  const depo: HamDeposu = { hal: 'var', gonderilir: 9000n, ayrildi: false, lot };
  const eksi: KapaliEksi = { uretimEmriId: 7, emirNo: 'ORN-UE-7', durum: 'bitti', malzemeId: 1, malzeme: 'ORN Çubuk', birim: 'kg', konumId: 21, yer: 'ORN Torna', istasyonId: 4, statuId: null, tur: 'ham', opNo: null, eksi: 5000n, yolda: 0n, issizYolda: 0n, iade: 0n, depo };
  const oku = (g: Partial<KapaliEksi>) => { const s = kapaliEksiIsi({ ...eksi, ...g }); return [s.miktar, s.aciklama, s.eylemler.map((x) => x.anahtar), s.iseGonder !== undefined]; };
  assert.deepEqual(oku({}), ['5', 'Depodan bu iş adına gönderilip alınınca kapanır.', ['ise-gonder'], true]);
  assert.deepEqual(oku({ yolda: 5000n, depo: null }), ['5', 'Malzeme yolda; istasyonda alınınca kapanır.', [], false]);
  assert.deepEqual(oku({ yolda: 6000n, depo: null }).slice(0, 1), ['5'], 'fazlası yoldaysa eksiye inmez');
  assert.deepEqual(oku({ yolda: 2000n }).slice(0, 1), ['3']);
  assert.match(String(oku({ depo: { ...depo, gonderilir: 2000n } })[1]), /Depodan şimdi en çok 2 kg gönderilebilir\.$/);
  assert.deepEqual([oku({ issizYolda: 3000n })[1], kapaliEksiIsi({ ...eksi, issizYolda: 3000n }).neden], ['Depodan bu iş adına gönderilip alınınca kapanır. İş yazılmadan 3 kg yolda; bu iş içinse önce onu alıp depoya geri gönderin.', 'İş yazılmadan 3 kg yolda.']);
  assert.deepEqual(oku({ iade: 5000n }).slice(2), [['incele'], false], 'istasyondaki yetiyorken depodan ikinci kez istenmez');
  assert.match(String(oku({ iade: 2000n, depo: { hal: 'yok', gonderilir: 0n, ayrildi: false, lot: null } })[1]), /Kalan 3 kg için: Depoda bu malzemeden yok/);
  const nedenler = (['ayrili', 'karar', 'sartli', 'lotsuz', 'verilemez', 'yok'] as const).map((hal) => oku({ depo: { hal, gonderilir: 0n, ayrildi: false, lot: null } }));
  assert.equal(new Set(nedenler.map((x) => x[1])).size, 6);
  for (const x of nedenler) assert.deepEqual(x.slice(2), [['incele'], false]);
  // Düğmenin altındaki kısa neden: önce iade ya da gönderilememe; düz gönderimde yoktur.
  assert.deepEqual([{}, { iade: 2000n }, { depo: { ...depo, hal: 'yok' as const } }].map((g) => kapaliEksiIsi({ ...eksi, ...g }).neden), [undefined, 'Önce istasyondaki 2 kg malzemeyi depoya geri gönderin.', 'Depoda bu malzemeden yok.']);
  // Anahtar işin, malzemenin, yerin ve statünün tekidir: aynı işin iki istasyonu iki satırdır (K26).
  assert.notEqual(kapaliEksiIsi(eksi).anahtar, kapaliEksiIsi({ ...eksi, konumId: 22 }).anahtar);
  assert.equal(kapaliEksiIsi({ ...eksi, tur: 'parca', statuId: 5, opNo: 20 }).ozet, 'Bitmiş işin OP 20 parçası eksi');
  assert.equal(ozetteKalanEksiler([{ id: 1, miktar: '-3' }, { id: 2, miktar: '-7' }, { id: 3, miktar: '-1' }], new Map([[1, 3000n], [2, 3000n]])), 2);
});
