import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { baskaIsMetni, baskaIsNotu, notuBasa, onaydanCokMu, sayiyaIyelik, enAzGeriPayi, mirasGeriPayi, mirastanCekilecek, emirsizDonusIsi, isEylemleriniSuz, geriCevirmeSinirlari, kolEksisiUstten, oncelikliSec, satirBasinaTek, ayrilanEngeli, lotsuzSatirAcigi, ayrilanSiniri, ayrilanUyarisi, hamPaylari, aileNetleri, payindanGidenler, type HamOlayi, type HamSatir, kendiHaldenHurda, baslatmaEksikUyarisi, disFirmaIsleri, kartLotuSec, eksiOnceGeriAlimi, eksiOnceGeriCevir, eksiYeri, emirsizStatuPaylari, gidisGeriMiktari, hedefAdimEngeli, irsaliyeBelgeAdi, receteDisiLot, receteDisiMetni, rezervePaylari, sartliHareketPaylari, sartliSatirPaylari, teslimEtiketAdimlari, teslimAdimiBul, parcaninCiktigiAdim, parcaninSiradakiAdimi, islenenLotunAdimi, rotadaHemenSonrakiler, ayniAdim, siradakiAdimMetni, islenmisParcaEngeli, yersizIslenmisEngeli, fasonDonusPayi, islenenPayi } from './kurallar.ts';
import {
  fisNoKimligi, hareketinFisBagi, malzemeFisiGonderilebilir, malzemeFisiNo,
  refakatBaglamaEngeli, refakatEtiketi, refakatIptalEngeli, refakatKolEngeli, refakatLotEngeli, refakatSayimEngeli, refakatTeslimEngeli, kartGerekir, refakatAnaEylemi, kartHedefAdimlari, teslimOkutEylemi, teslimHedefAdimi, teslimBaslatmaEngeli, teslimdenKart, teslimZinciriSecimi, baslatmaKartiEngeli, lotlariSec, bolunenLotAdedi, kartAdediOnerisi, kartAdediEngeli, KART_ADEDI_FAZLA, BASLATMA_KARTI_YOK, BASLATMA_KARTI_KAPALI, BASLATMA_KARTI_BASKA,
  adimdanSonraki, eklenenAdiminKoku, eklenenAdimlarsiz, sonrakiIstasyon, ciktininSonrakiYeri, kolunSonrakiYeri, hammaddeninSonrakiYeri, islenmemisGirdi, etiketsizKalan, uretimEtiketiAdedi, yerindeCikanlariDus, etiketPayiDagit, statuAramasi, statuKodlari, stoksuzStatuler,
  baslatmaEksikleri, istasyondanBeklenen, statuAkisi, havuzPayi, buradakiIstasyon, kapsamdakiAtananlar, eksikGirdiEngeli, geriCevirmeKaliteleri, istekGecisEngeli, enKotuKalite, girdiSec, sayimArtisPlani, sayimAzalisPlani, istekAcilisDurumu, istekKapsamindanMuafMi, istekliTeslimEngeli, teslimAlimMiktariEngeli, teslimFazlasi, teslimAlmaEngeli, teslimKapanisEngeli, yoldaSureSonu, kisiKoduAyristir, kisiKoduEngeli, kisiKoduGovdesi, KISI_KODU_SURESI_SN,
  binde, bindenMetin, bolmeNo, cikisOnerisi, teslimLotlari, duzeltmeEngeli, dusumKarari, eksiKapanisiCikisNotu, eksiKapanisiEngeli, eksiKapanisiMi, donenKapanisEngeli, donenTeslimEngeli, eksiKapanisiNotu, geriAlmaEngeli, sayilmisTeslimEngeli, teslimdenEksilen, gozKodu, ilkGirisBirlesik, kalanAmbalajAdedi, logoAmbari,
  logoEslesmeDurumu, kendiSayimiOnayaGiderMi, fasonTeslimMiktari, firmaKonumuMu, logoyaGiderMi, malKabulGozOnerisi, malKabulSatirTuru, farkliKartOnayiGerekir, rotaSirala, partiDenetimi, partiGereksinimi, partiSec, rafGozleri, sayimBekliyorMu, sayimFarki, sayimKarariEngeli, sayimOnayaGiderMi, siparisMalzemeEngeli, stokDurumu, stoklanirMi, tersYon,
  ihtiyacToplami, kalanSarf, stokDegeri, alisFiyatlari, tamamlamaEngeli, depoKoduOner, haritaPlani, istekListeEngeli, kapananEmrinIstegiDuserMi, adimMiktarEngeli, istekKarsilamalari,
  adetMiktari, bolunmePayi, eksilenAdet, hurdaDahaCok, hurdaliIhtiyac, hurdayiCevir, birimTopla, birlestirmeEksikDal, birimSayisi, gelenBirimi, oranliGirdi, planPayi, raftaKalanRedler, yerindeKalan, kullanilabilirGirdi, tasinanAdet, tamAdetSayisi, yuvarlamaPayi, kayipMiktari, firmadanCikan, FASON_OLCEK, fasonAdedi, fasonKusurati, gkkKararMiktari, birikimliMiktar, isMalzemesiYeterli, istenecekGirdi, kaynaklardanAl, uretimAdimPlani, dalliAdimPlani, tasimaKaynagi, gelenOrani, oranliAdet, type ZincirAdimi, rezerveSiniri, fasonGonderimiEksikMi, partiEtiketi, koduDegisenler,
  sevkAdediBinde, sevkeUygunLotlar, sevkKaynaklariSec, fasonaAyir, urunSevkAdimlari, elleSarfMahsubu, kaliteKarariHareketiMi, karantinaEngeli, FASON_DONUS_KARANTINA, fasonDonusKonumuEngeli, GKK_GIRIS_KARANTINA, gkkGirisKonumuEngeli, girisKontroluDuzeltmeEngeli, katalogEtiketiStokKodu, geriDusmeKodlari, siparisBagiEngeli, emirsizFasonAciklamasi, emirsizFasonHareketiMi, emirsizHurdaAciklamasi, FASONDA_KAYITLI, kayitliFasonEngeli, kaliteDokumu, kaliteyeDagit,
  sevkCikisEngeli, istasyondanIstekEngeli, okutarakAlmaEngeli, itirazSonu,
  eksiKaliteEngeli, uretimGirisiEngeli, uretimGirisiDurumEngeli, uretimGirisiHedefi, uretimGirisiKartEngeli, uretimGirisiKesirEngeli, statuKartEngeli, malKabulKonumuEngeli, gozTamSayildiMi, SAYIM_DISI_KONUMLAR, sevkAciklamasi, sevkTeslimIsi, faturaliSevkEngeli,
  sahipsizStatuluHesapla, planaSayilirMi, rezerveSecimi, kartFazlaNotu, kartKalani, kartPayi, kartPayiEngeli, kartPayliSatir, sepetSatiriSec, fasonRedBolumleri,
} from './kurallar.ts';

describe('4680: mal kabulün emre ayırma seçimi (saf)', () => {
  test('işaretli satırın emri önde, işareti kaldırılanınki hariç; aynı malzeme ve emirde işaretli satır kazanır; malzemeler karışmaz', () => {
    const x = (malzemeId: number, uretimEmriId: number, emreRezerve: boolean) => ({ malzemeId, uretimEmriId, emreRezerve });
    const s = rezerveSecimi([x(1, 31, false), x(1, 31, true), x(1, 32, false), x(2, 31, false), x(2, 33, true)]);
    assert.deepEqual([...s.onde], [[1, new Set([31])], [2, new Set([33])]]);
    assert.deepEqual([...s.haric], [[1, new Set([32])], [2, new Set([31])]]);
    assert.deepEqual(rezerveSecimi([]), { onde: new Map(), haric: new Map() });
  });
});

describe('4731: emirsiz fasonun Depo işleri satırı (saf)', () => {
  const d = { kalemId: 7, siparisNo: null, malzemeAd: 'ORN parça', birim: null, firmaAd: 'ORN Fason', adet: '2.5', kalan: '1', islem: 'ORN kaplama', donusTarihi: null, gonderildi: '2026-12-23T08:00:00.000Z', acildi: '2026-12-22T08:00:00.000Z' };
  test('satır siparişsizken kalem numarasını, giden ve kapanan miktarı yazar; gidişi çıkmamışsa eylemi yoktur', () => {
    const s = emirsizDonusIsi(d);
    assert.deepEqual([s.no, s.miktar, s.birim, s.aciklama, s.zaman], ['Kalem 7', '1', 'adet', 'ORN kaplama · 2,5 adet gitti, 1,5 kapandı', d.gonderildi]);
    const b = emirsizDonusIsi({ ...d, gonderildi: null, kalan: '2.5', siparisNo: 'ORN-SIP' });
    assert.deepEqual([b.no, b.aciklama, b.zaman, b.eylemler], ['ORN-SIP', 'ORN kaplama', d.acildi, []]);
  });
  test('kabul olağan mal kabul yetkisi, hurda depo çıkış yetkisi ister; dar fason dönüşü yetkisi yetmez', () => {
    const e = (...y: string[]) => isEylemleriniSuz(emirsizDonusIsi(d), y).eylemler.map((x) => x.anahtar);
    assert.deepEqual([e('stok.fason-donus'), e('stok.giris'), e('stok.cikis')], [[], ['kabul-et'], ['fason-hurda']]);
  });
});

describe('stok kuralları (saf)', () => {
  test('94 a koduDegisenler: yalnız kodu değişip açık kalan konum yeniden basılır', () => {
    const k = (id: number, kod: string, aktif = true, satirSayisi = 0) => ({ id, kod, tur: 'raf_gozu' as const, ad: null, bolmeNo: 1, katNo: id, aktif, satirSayisi });
    assert.deepEqual(koduDegisenler([k(1, 'A-01-01'), k(2, 'A-01-02'), k(3, 'A-01-03'), k(4, 'X-01')], [k(1, 'B-01-01', true, 2), k(2, 'B-01-02', false), k(3, 'A-01-03'), k(5, 'Y-01')]),
      [{ konumId: 1, eskiKod: 'A-01-01', yeniKod: 'B-01-01', tur: 'raf_gozu', ad: null, bolmeNo: 1, katNo: 1, satirSayisi: 2 }]);
  });
  test('STK-H1 açık hazırlık listesindeki istek tek başına teslim edilmez; liste kapanınca engel kalkar', () => {
    assert.equal(istekListeEngeli({ toplamaNo: null, toplamaDurumu: null }), null);
    // 4927: [durum, üst emir, bekleyen adım, katıldığı emir] -> istek düşer mi.
    for (const [durum, ustEmirId, siradakiIsEmriId, katildigi, duser] of [
      ['basladi', null, 5, null, false], ['bitti', null, null, null, true], ['iptal', null, 5, null, true], ['iptal', 1, 5, 1, true],
      ['iptal', 1, null, 1, false], ['iptal', 1, 5, 2, false], ['iptal', null, 5, 2, false],
    ] as const) assert.equal(kapananEmrinIstegiDuserMi({ durum, ustEmirId, siradakiIsEmriId }, katildigi), duser, `${durum} ${String(ustEmirId)} ${String(siradakiIsEmriId)} ${String(katildigi)}`);
    assert.equal(istekListeEngeli({ toplamaNo: 'TL-000003', toplamaDurumu: 'bitti' }), null);
    assert.match(istekListeEngeli({ toplamaNo: 'TL-000003', toplamaDurumu: 'topluyor' })!, /TL-000003/);
  });
  test('STK-H2 adımda planlanandan azı kısmi toplanır; fazlası ve sıfır reddedilir', () => {
    assert.equal(adimMiktarEngeli('2.000', '2'), null);
    assert.equal(adimMiktarEngeli('2.000', '0.5'), null);
    assert.match(adimMiktarEngeli('2.000', '2.001')!, /en çok 2/);
    assert.notEqual(adimMiktarEngeli('2.000', '0'), null);
  });
  test('STK-H3 yolda teslimi olan isteğe ikinci teslim, listedeki isteğe tek teslim bağlanmaz', () => {
    const istek = { durum: 'acik' as const, malzemeId: 1, istasyonId: 7 };
    const teslim = { malzemeId: 1, hedefIstasyonId: 7, depoIslemi: true };
    assert.equal(istekliTeslimEngeli(istek, { ...teslim, kalan: 1n }), null);
    assert.match(istekliTeslimEngeli(istek, { ...teslim, kalan: 0n })!, /yolda/);
    assert.match(istekliTeslimEngeli({ ...istek, toplamaNo: 'TL-000004', toplamaDurumu: 'topluyor' }, teslim)!, /hazırlık listesinde/);
  });
  test('STK-H4 toplanan, aynı malzemenin isteklerine açılış sırasıyla dağıtılır; fazlası yazılmaz, kalmayan açık kalır', () => {
    const istekler = [{ id: 1, malzemeId: 9, miktar: '3' }, { id: 2, malzemeId: 9, miktar: '3' }, { id: 3, malzemeId: 9, miktar: '1' }, { id: 4, malzemeId: 8, miktar: '1' }];
    const k = istekKarsilamalari(istekler, new Map([[9, '4.5']]));
    assert.deepEqual([...k], [[1, '3'], [2, '1.5']]);
    assert.equal(k.has(3), false, 'kalmayan istek karşılanmaz');
    assert.equal(k.has(4), false, 'toplanmayan malzeme karşılanmaz');
    assert.deepEqual([...istekKarsilamalari(istekler.slice(0, 1), new Map([[9, '10']]))], [[1, '3']], 'istenenden fazlası yazılmaz');
  });
  test('STK-T1..T7 malzeme · teslim: açılış durumu, kapanış, alan taraf ve isteğe bağlı teslim', () => {
    assert.equal(istekAcilisDurumu('5.000', '5'), 'acik');
    assert.equal(istekAcilisDurumu('4.999', '5'), 'stok_yok');
    assert.equal(teslimKapanisEngeli('yolda'), null);
    assert.notEqual(teslimKapanisEngeli('teslim'), null);
    assert.notEqual(teslimAlmaEngeli(true, { tur: 'depo', depoIslemi: true }), null, 'depoya gideni gönderen alamaz');
    assert.equal(teslimAlmaEngeli(true, { tur: 'istasyon', kapsamda: true }), null, '4748 a: istasyona gideni gönderen de alır');
    assert.notEqual(teslimAlmaEngeli(true, { tur: 'istasyon', kapsamda: false }), null, 'kapsam dışı gönderen alamaz');
    assert.equal(teslimAlmaEngeli(false, { tur: 'istasyon', kapsamda: true }), null);
    assert.notEqual(teslimAlmaEngeli(false, { tur: 'istasyon', kapsamda: false }), null);
    assert.notEqual(teslimAlmaEngeli(false, { tur: 'depo', depoIslemi: false }), null);
    assert.equal(teslimAlmaEngeli(false, { tur: 'istasyon', kapsamda: true }, true), null, 'Soru 133: kişiye teslimi istasyon da alır');
    assert.notEqual(teslimAlmaEngeli(false, { tur: 'istasyon', kapsamda: false }, true), null, 'kapsam dışı yine alamaz');
    assert.equal(teslimAlmaEngeli(false, { tur: 'depo', depoIslemi: true }, true), 'Bu teslim başka bir kişiye geliyor.');
    const istek = { durum: 'stok_yok' as const, malzemeId: 1, istasyonId: 7 };
    const teslim = { malzemeId: 1, hedefIstasyonId: 7, depoIslemi: true };
    assert.equal(istekliTeslimEngeli(istek, teslim), null);
    assert.match(istekliTeslimEngeli(istek, { ...teslim, depoIslemi: false })!, /depo/);
    assert.match(istekliTeslimEngeli({ ...istek, durum: 'iptal' }, teslim)!, /kapandı/);
    assert.match(istekliTeslimEngeli(istek, { ...teslim, malzemeId: 2 })!, /malzeme/);
    assert.match(istekliTeslimEngeli({ ...istek, istasyonId: null }, teslim)!, /İstasyonsuz/);
    assert.match(istekliTeslimEngeli(istek, { ...teslim, hedefIstasyonId: 8 })!, /istasyonuna/);
    assert.equal(teslimAlimMiktariEngeli('5.000', '5', '5.000'), null);
    assert.match(teslimAlimMiktariEngeli('5.000', '5.001', '9')!, /fazla/);
    assert.match(teslimAlimMiktariEngeli('5.000', '5', '4.999')!, /Kaynakta/);
    // 4404 k1: fazla yalnız onayla ve gönderenin serbest payından (bakiye eksi yolda, bu teslim dahil).
    assert.match(teslimAlimMiktariEngeli('5.000', '6', '9', { yolda: '5', onay: false })!, /1 fazla; fazlayla almak için onaylayın/);
    assert.equal(teslimAlimMiktariEngeli('5.000', '6', '9', { yolda: '5', onay: true }), null);
    assert.equal(teslimAlimMiktariEngeli('5.000', '9', '9', { yolda: '5', onay: true }), null, 'serbest tam fazla kadar');
    assert.match(teslimAlimMiktariEngeli('5.000', '9.001', '9', { yolda: '5', onay: true })!, /serbest 4 var/);
    assert.match(teslimAlimMiktariEngeli('5.000', '6', '7', { yolda: '8', onay: true })!, /serbest 0 var/, 'eksi serbest sıfır yazılır');
    assert.equal(teslimAlimMiktariEngeli('5.000', '4', '9', { yolda: '5', onay: false }), null, 'eksik alımda onay aranmaz');
    assert.equal(teslimFazlasi('5.000', '6.5'), '1.5');
    assert.equal(teslimFazlasi('5.000', '5'), null);
    assert.equal(buradakiIstasyon(4, [3, 4]), 4, 'açık iş kapsamda');
    assert.equal(buradakiIstasyon(9, [3, 4]), null, 'kapsam dışı açık iş seçilmez');
    assert.equal(buradakiIstasyon(null, [3]), 3, 'tek istasyon');
    assert.equal(buradakiIstasyon(null, []), null);
    // 4653: açık iş, sonra kapsamdaki tek atama, sonra kapsamdaki tek istasyon.
    assert.equal(buradakiIstasyon(null, [3, 4, 5], [4]), 4, 'üç istasyonlu kapsamda tek atama');
    assert.equal(buradakiIstasyon(null, [3, 4, 5], [4, 4]), 4, 'istasyon ve makine ataması aynı istasyon: tek sayılır');
    assert.equal(buradakiIstasyon(null, [3, 4, 5], [3, 4]), null, 'iki istasyona atanmış kişi seçer');
    assert.equal(buradakiIstasyon(5, [3, 4, 5], [4]), 5, 'açık iş atamadan önce');
    assert.equal(buradakiIstasyon(null, [3, 4], [9]), null, 'kapsam dışı atama kullanılmaz');
    assert.equal(buradakiIstasyon(null, [3], [9]), 3, 'kapsam dışı atama sıradaki kurala geçer');
    assert.equal(buradakiIstasyon(null, [3, 4, 5], [9, 4]), 4, 'kapsam dışı atama sayıya girmez');
    assert.deepEqual(kapsamdakiAtananlar([3, 4, 5], [5, 9, 3, 5]), [5, 3]);
  });

  test('DEP-42 toplama rotası: önce rafsız konum, raflar sırayla, koridorda yılan, gözde kat yukarı', () => {
    const d = (konumKod: string, rafKod: string | null, bolmeNo: number | null, katNo: number | null) => ({ konumKod, rafKod, bolmeNo, katNo });
    const s = rotaSirala([d('B-01-01', 'B', 1, 1), d('A-02-01', 'A', 2, 1), d('KABUL', null, null, null), d('B-03-01', 'B', 3, 1), d('A-01-02', 'A', 1, 2), d('A-01-01', 'A', 1, 1)]);
    assert.deepEqual(s.map((x) => x.konumKod), ['KABUL', 'A-01-01', 'A-01-02', 'A-02-01', 'B-03-01', 'B-01-01']);
  });

  test('miktar binde tam sayıyla hesaplanır, ondalık hata payı olmaz', () => {
    assert.equal(binde('0.1') + binde('0.2'), binde('0.3'));
    assert.equal(bindenMetin(binde('12.500')), '12.5');
    assert.equal(bindenMetin(-binde('3')), '-3');
    assert.throws(() => binde('1.2345'));
  });

  test('DEP-14 raf adresi: Kod-Bölme-Kat; tek ve çift numaralama koridorun iki yüzü', () => {
    assert.equal(gozKodu('A', 3, 2), 'A-03-02');
    assert.deepEqual([0, 1, 2].map((k) => bolmeNo('tek', 1, k)), [1, 3, 5]);
    assert.deepEqual([0, 1, 2].map((k) => bolmeNo('cift', 1, k)), [2, 4, 6]);
    assert.deepEqual([0, 1].map((k) => bolmeNo('sirali', 7, k)), [7, 8]);
    const g = rafGozleri({ kod: 'B', numaralama: 'tek', ilkBolme: 1, bolmeSayisi: 2, katSayisi: 2 });
    assert.deepEqual(g.map((x) => x.kod), ['B-01-01', 'B-01-02', 'B-03-01', 'B-03-02']);
    assert.equal(new Set(g.map((x) => x.kod)).size, g.length);
  });

  test('DEP-02/03/04 düşüm: yeterliyse yazılır; yetmezse onay ister; onayla eksi yazılır; yeterliyken onay yok sayılır', () => {
    assert.deepEqual(dusumKarari('5', '3', false), { tur: 'yaz', onayliEksi: false });
    assert.deepEqual(dusumKarari('5', '8', false), { tur: 'onay-gerekli', mevcut: '5' });
    assert.deepEqual(dusumKarari('5', '8', true), { tur: 'yaz', onayliEksi: true });
    assert.deepEqual(dusumKarari('5', '5', true), { tur: 'yaz', onayliEksi: false });
  });

  test('DEP-05/06/07/08 çıkış önerisi: en eski giriş önce, bölünebilir; fason, üretim çıkışı ve hurda dışında; bakiye yoksa veri yetersiz', () => {
    const s = (id: number, ilk: string, miktar: string, konumTur = 'raf_gozu') => ({ bakiyeId: id, konumId: id, konumKod: `K${id}`, konumTur, partiId: null, partiEtiketi: null, miktar, ilkGiris: ilk });
    const o = cikisOnerisi([s(1, '2026-10-05T10:00:00Z', '4'), s(2, '2026-10-01T10:00:00Z', '3'), s(3, '2026-09-01T10:00:00Z', '9', 'fason')], '5');
    assert.equal(o.yeterli, true);
    assert.deepEqual(o.oneriler.map((x) => [x.bakiyeId, x.miktar]), [[2, '3'], [1, '2']]);
    assert.equal(o.mevcut, '7');
    assert.deepEqual(cikisOnerisi([], '1'), { veriYetersiz: true, yeterli: false, mevcut: '0', oneriler: [] });
    assert.equal(cikisOnerisi([s(4, '2026-10-01T10:00:00Z', '-2')], '1').veriYetersiz, true);
    assert.equal(cikisOnerisi([s(5, '2026-10-01T10:00:00Z', '4', 'hurda')], '1').veriYetersiz, true, 'hurda öneriye girmez (#1304)');
    // Y1: üretim çıkışındaki parça başka emrindir; en eski olsa da önerilmez.
    const cikis = cikisOnerisi([s(5, '2026-09-01T10:00:00Z', '9', 'uretim_cikisi'), s(6, '2026-10-01T10:00:00Z', '2')], '3');
    assert.deepEqual(cikis.oneriler.map((x) => x.bakiyeId), [6]);
    assert.equal(cikis.mevcut, '2');
  });

  test('3187 a, 3191 a teslim lotları: bütün uygun lotlar seçilen sırayla, öneri payıyla; tarihi geçen hiçbir sırada verilmez', () => {
    const s = (id: number, ilk: string, miktar: string, sonKullanma: string | null = null, konumTur = 'raf_gozu') =>
      ({ bakiyeId: id, konumId: id, konumKod: `K${id}`, konumTur, partiId: id, partiEtiketi: `L${id}`, miktar, ilkGiris: ilk, sonKullanma });
    const lotlar = [s(1, '2026-10-01T10:00:00Z', '4'), s(2, '2026-10-05T10:00:00Z', '3', '2026-12-01'), s(3, '2026-10-09T10:00:00Z', '5', '2027-01-01'), s(4, '2026-09-01T10:00:00Z', '9', '2026-11-01'), s(5, '2026-08-01T10:00:00Z', '9', null, 'istasyon')];
    const sirayla = (sira?: 'fefo' | 'fifo' | 'lifo') => teslimLotlari(lotlar, '6', '2026-11-13', sira).lotlar.map((x) => [x.bakiyeId, x.onerilen]);
    assert.deepEqual(sirayla(), [[2, '3'], [3, '3'], [1, null]], 'verilmezse bugünkü kural: son kullanma tarihi olan önce');
    assert.deepEqual(sirayla('fefo'), sirayla());
    assert.deepEqual(sirayla('fifo'), [[1, '4'], [2, '2'], [3, null]], 'ilk giren önce, tarihe bakmadan');
    assert.deepEqual(sirayla('lifo'), [[3, '5'], [2, '1'], [1, null]], 'son giren önce');
    const o = teslimLotlari(lotlar, '20', '2026-11-13', 'lifo');
    assert.deepEqual([o.yeterli, o.mevcut, o.veriYetersiz], [false, '12', false]);
    assert.deepEqual(o.lotlar[0], { bakiyeId: 3, konumId: 3, konumKod: 'K3', partiId: 3, partiEtiketi: 'L3', miktar: '5', ilkGiris: '2026-10-09T10:00:00Z', sonKullanma: '2027-01-01', onerilen: '5' });
    assert.deepEqual(teslimLotlari([], '1'), { veriYetersiz: true, yeterli: false, mevcut: '0', lotlar: [] });
    assert.deepEqual(cikisOnerisi(lotlar, '6', '2026-11-13').oneriler.map((x) => x.bakiyeId), [2, 3], 'çıkış önerisinin sırası değişmedi (2099-4 a)');
  });

  test('DEP-23/24 parti seçimi: tek parti kendiliğinden, birden çoksa seçim; partisiz satır partiyi uydurmaz', () => {
    assert.deepEqual(partiSec([7], undefined), { tur: 'tamam', partiId: 7, secim: 'tek_parti' });
    assert.deepEqual(partiSec([7, 8], undefined), { tur: 'secim-gerekli', partiler: [7, 8] });
    assert.deepEqual(partiSec([7, 8], 8), { tur: 'tamam', partiId: 8, secim: 'kisi' });
    assert.deepEqual(partiSec([null], undefined), { tur: 'tamam', partiId: null, secim: null });
  });

  test('DEP-20/48/49 parti türe göre: hammadde, yarı mamul ve mamul girişte lot alır (#1018); sarfta sertifika tek başına parti açmaz; demirbaş parti almaz', () => {
    assert.equal(partiGereksinimi('hammadde', 'mal_kabul'), 'lot');
    assert.equal(partiGereksinimi('sarf', 'mal_kabul'), 'lot');
    assert.equal(partiGereksinimi('mamul', 'uretim'), 'emir');
    assert.equal(partiGereksinimi('yarimamul', 'mal_kabul'), 'lot');
    assert.equal(partiGereksinimi('demirbas', 'mal_kabul'), 'yok');
    assert.equal(partiDenetimi('hammadde', 'mal_kabul', { parti: null }), null);
    assert.equal(partiDenetimi('hammadde', 'mal_kabul', { parti: { sertifikaNo: 'S1' } }), null);
    assert.equal(partiDenetimi('hammadde', 'mal_kabul', { parti: { dokumNo: 'D1' } }), null);
    assert.equal(partiDenetimi('sarf', 'mal_kabul', { parti: null }), null);
    assert.match(partiDenetimi('demirbas', 'mal_kabul', { parti: { tedarikciPartiNo: 'X' } }) ?? '', /Demirbaş/);
    assert.equal(partiDenetimi('mamul', 'mal_kabul', {}), null);
    assert.equal(partiDenetimi('sarf', 'mal_kabul', { parti: { sertifikaNo: 'S1' } }), null);
    assert.match(partiDenetimi('mamul', 'uretim', { parti: { sertifikaNo: 'S1' } }) ?? '', /Sertifika/);
  });

  test('DEP-09 taşımada ilk giriş ikisinin eskisi', () => {
    assert.equal(ilkGirisBirlesik('2026-10-05T10:00:00+03:00', '2026-10-01T10:00:00+03:00'), '2026-10-01T10:00:00+03:00');
  });

  test('DEP-27 ambalaj adedi miktarla orantılı azalır, kesir yukarı yuvarlanır', () => {
    assert.equal(kalanAmbalajAdedi(10, '100', '45'), 5);
    assert.equal(kalanAmbalajAdedi(10, '100', '41'), 5);
    assert.equal(kalanAmbalajAdedi(null, '100', '41'), null);
    assert.equal(kalanAmbalajAdedi(4, '10', '-2'), null);
  });

  test('DEP-28 kritik durum: tanımsızsa sayı uydurulmaz; eksi önce gelir', () => {
    assert.equal(stokDurumu('5', null), 'tanimsiz');
    assert.equal(stokDurumu('5', '5'), 'kritik');
    assert.equal(stokDurumu('6', '5'), 'yeterli');
    assert.equal(stokDurumu('-1', null), 'eksi');
  });

  test('DEP-15 sayım bekleyen: süre tanımlı değilse kural çalışmaz (null)', () => {
    assert.equal(sayimBekliyorMu(null, '2026-10-07T00:00:00Z', null), null);
    assert.equal(sayimBekliyorMu(null, '2026-10-07T00:00:00Z', 30), true);
    assert.equal(sayimBekliyorMu('2026-09-01T00:00:00Z', '2026-10-07T00:00:00Z', 30), true);
    assert.equal(sayimBekliyorMu('2026-09-20T00:00:00Z', '2026-10-07T00:00:00Z', 30), false);
  });

  test('DEP-16 sayım farkı yönü ve miktarı', () => {
    assert.deepEqual(sayimFarki('10', '12.5'), { tur: 'sayim_fazla', miktar: '2.5' });
    assert.deepEqual(sayimFarki('10', '7'), { tur: 'sayim_eksik', miktar: '3' });
    assert.deepEqual(sayimFarki('10', '10.000'), { tur: 'yok' });
  });

  test('1279 a sayım farkı eşiği ve ikinci yetkili', () => {
    assert.equal(sayimOnayaGiderMi('10', '10', '0'), false, 'fark yoksa onay yok');
    assert.equal(sayimOnayaGiderMi('10', '9.999', '0'), true, 'eşik 0 her farkı onaya gönderir');
    assert.equal(sayimOnayaGiderMi('10', '9', '10'), false, 'eşiğe eşit fark yazılır');
    assert.equal(sayimOnayaGiderMi('10', '11.001', '10'), true);
    assert.equal(sayimOnayaGiderMi('200', '195', '2.5'), false);
    assert.equal(sayimOnayaGiderMi('200', '194.9', '2.5'), true);
    assert.equal(sayimOnayaGiderMi('0', '1', '100'), true, 'sistemde stok yoksa oran tanımsız');
    assert.equal(sayimOnayaGiderMi('-2', '0', '100'), true);
    // 4815: `herFark` eşiğe baktırmaz; fark yoksa yine onay yok.
    for (const [sistem, sayilan] of [['10', '9.999'], ['10', '10.001'], ['10', '0'], ['0', '1'], ['-2', '0']] as const) assert.equal(sayimOnayaGiderMi(sistem, sayilan, '100', true), true, `${sistem} > ${sayilan}`);
    for (const m of ['10', '0', '-2']) assert.equal(sayimOnayaGiderMi(m, m, '0', true), false);
    assert.equal(sayimOnayaGiderMi('10', '0', '100', false), false, 'yüzde 100 eşikte tamamı eksik sayılan göz de yazılır');
    assert.deepEqual([[true, true], [true, false], [false, true], [false, false]].map(([dortGoz, yetki]) => kendiSayimiOnayaGiderMi(dortGoz!, yetki!)), [true, false, false, false]);
    assert.equal(sayimKarariEngeli({ durum: 'bekliyor', sayanKisiId: 5 }, 7, true), null);
    assert.equal(sayimKarariEngeli({ durum: 'bekliyor', sayanKisiId: 5 }, 5, false), null, '4745 dört göz kapalıyken sayan da karar verir');
    assert.match(sayimKarariEngeli({ durum: 'bekliyor', sayanKisiId: 5 }, 5, true) ?? '', /kendi farkını/);
    assert.match(sayimKarariEngeli({ durum: 'onaylandi', sayanKisiId: 5 }, 5, false) ?? '', /karara bağlanmış/);
  });

  test('DEP-17/18/19/53 geri alma engelleri ve ters yön', () => {
    const h = { tur: 'cikis', geriAlindi: false, malKabulSatiriMi: false, disCagriMi: false };
    assert.equal(geriAlmaEngeli(h), null);
    assert.match(geriAlmaEngeli({ ...h, tur: 'geri_alma' }) ?? '', /geri alınmaz/);
    assert.match(geriAlmaEngeli({ ...h, geriAlindi: true }) ?? '', /zaten/);
    assert.match(geriAlmaEngeli({ ...h, malKabulSatiriMi: true }) ?? '', /belgeyi düzeltin/);
    assert.match(geriAlmaEngeli({ ...h, disCagriMi: true }) ?? '', /çağrıyla/);
    assert.deepEqual(tersYon(3, null), { kaynak: null, hedef: 3 });
    assert.match(duzeltmeEngeli({ duzeltildi: true }) ?? '', /zaten düzeltildi/);
    assert.equal(duzeltmeEngeli({ duzeltildi: false }), null);
  });
  test('5007: eksi kapanışı işaretinden tanınır; uzun açıklama işareti kesmez, kişinin kendi sözü sayılmaz', () => {
    const uzun = 'ORN açıklama '.repeat(20);
    for (const no of ['TS-2600001', null]) {
      for (const a of [null, 'ORN not', uzun]) {
        for (const n of [eksiKapanisiNotu(no, a), eksiKapanisiCikisNotu(no, a)]) {
          assert.ok(n.length <= 200, String(n.length));
          assert.equal(eksiKapanisiMi(n), true, n);
        }
      }
    }
    assert.match(eksiKapanisiCikisNotu('TS-2600001', 'ORN not'), /^ORN not · Teslim TS-2600001 eksiyi kapattı$/);
    // Bir kez kapanmış çıkışın kalanı yeniden kapanır.
    assert.equal(eksiKapanisiMi(eksiKapanisiCikisNotu('TS-2600002', eksiKapanisiCikisNotu('TS-2600001', uzun))), true);
    for (const n of [null, '', 'eksiyi kapattı', 'sayan kişi eksiyi kapattı', 'Teslim eksiyi kapattı mı bakılacak', 'Ali Teslim TS-1 eksiyi kapattı']) assert.equal(eksiKapanisiMi(n), false, String(n));
  });
  test('5007: teslimden eksilen, yerinde duran ve işin olan parçayı düşer', () => {
    const e = (miktar: bigint, bakiye: bigint, net: bigint | null, oteki = 0n, emirsiz = 0n) => teslimdenEksilen({ miktar, bakiye, net, oteki, emirsiz });
    assert.deepEqual([e(3n, 3n, 3n), e(3n, 5n, 3n), e(3n, 3n, 0n), e(3n, 1n, 3n), e(3n, 3n, -2n), e(3n, 4n, 1n)], [0n, 0n, 3n, 2n, 3n, 2n]);
    assert.deepEqual([e(3n, 3n, null), e(3n, 1n, null), e(3n, 0n, null)], [0n, 2n, 3n], 'işsiz teslimde yalnız duran parçaya bakılır');
    assert.equal(e(3n, 0n, 3n, 3n), 0n, 'öteki işin eksisi duran parçayı gizlemez');
    assert.deepEqual([e(3n, 8n, 1n, 0n, 7n), e(3n, 3n, 1n, 0n, 1n), e(3n, 2n, 1n, 0n, 9n), e(3n, 5n, 3n, 0n, -4n)], [0n, 1n, 1n, 0n], 'işe bağlı olmayan duran parça örter, duranı aşmaz');
  });
  test('5007: ret yazısı işi, operasyonu, sırayı ve yapabileni söyler', () => {
    const yol = { emirNo: 'ORN-1', opNo: 20, dusurulecekOplar: [30, 20], yer: 'akis' as const, kapanisKilitli: false, roller: ['Üretim müdürü'] };
    const yazi = (ek: object, parca = true) => sayilmisTeslimEngeli({ miktar: '3', parca, birim: parca ? null : 'kg', yol: { ...yol, ...ek } });
    assert.equal(yazi({}), 'Bu teslimin 3 parçası ORN-1 OP 20 sayımında. Üretim akışında "Düzelt" ile önce OP 30, sonra OP 20 sayımını düşürün (yapabilenler: Üretim müdürü), sonra teslimi geri alın.');
    assert.equal(yazi({ yer: 'terminal', dusurulecekOplar: [20], roller: [] }, false), 'Bu teslimden 3 kg ORN-1 OP 20 sayımında. Önce sayımı düşürün: terminalden ya da Üretim akışında "Düzelt" ile, sonra teslimi geri alın.');
    assert.equal(yazi({ yer: 'smartes', dusurulecekOplar: [20] }), "Bu teslimin 3 parçası ORN-1 OP 20 sayımında. Önce OP 20 sayımı SmartES'te düşürülür, sonra teslimi geri alın.");
    assert.match(yazi({ yer: 'gecmis' }), /önce o giriş geri alınır, sonra teslimi geri alın/);
    assert.match(eksiKapanisiEngeli('Teslim TS-1 eksiyi kapattı', yol), /ORN-1 OP 20 sayımı yanlışsa: .*sonra teslimi geri alın\.$/);
    assert.doesNotMatch(eksiKapanisiEngeli('İlerleyen parça eksiyi kapattı', yol), /teslim/i);
    assert.match(eksiKapanisiEngeli(null, null), /Sayım yanlışsa sayımı düzeltin/);
  });
  test('5280: sayıldığı yere dönen parçayı yeriyle söyler; sayım da varsa önce onu düşürtür, kalanı yeni teslime bırakır', () => {
    const iki = [{ yer: 'IST-2', miktar: '2' }, { yer: 'IST-3', miktar: '1' }];
    const yol = { emirNo: 'ORN-1', opNo: 20, dusurulecekOplar: [20], yer: 'akis' as const, kapanisKilitli: false, roller: [] };
    assert.equal(donenTeslimEngeli({ donenler: iki, parca: true, birim: null, kalanVar: true }),
      'Bu teslimin 2 parçası (IST-2), 1 parçası (IST-3) alınmadan sayıldığı için sayıldığı yere döndü. Teslim geri alınmaz; kalanı yeni teslimle gönderin.');
    assert.match(donenTeslimEngeli({ donenler: iki.slice(1), parca: false, birim: 'kg', kalanVar: false }), /^Bu teslimden 1 kg \(IST-3\) .* Geri alınacak bir şey kalmadı\.$/);
    const karisik = sayilmisTeslimEngeli({ miktar: '3', parca: true, birim: null, yol, donenler: iki.slice(0, 1) });
    assert.match(karisik, /^Bu teslimin 3 parçası ORN-1 OP 20 sayımında\. .*OP 20 sayımını düşürün/);
    assert.ok(karisik.endsWith('. 2 parçası (IST-2) alınmadan sayıldığı için sayıldığı yere döndü: sayım düşünce kalanı yeni teslimle gönderin.'), karisik);
    assert.equal(sayilmisTeslimEngeli({ miktar: '3', parca: true, birim: null, yol, donenler: [] }), sayilmisTeslimEngeli({ miktar: '3', parca: true, birim: null, yol }));
    assert.match(donenKapanisEngeli('TS-1', { donenler: iki.slice(0, 1), parca: true, birim: null }), /^Bu hareketi eksi kapatma yazdı, .*Teslim TS-1: 2 parçası \(IST-2\) .*teslim yanlışsa kalanı yeni teslimle gönderin\.$/);
  });

  test('DEP-39 Logo eşleşme durumu sayılan ve irsaliye miktarından', () => {
    assert.equal(logoEslesmeDurumu('10', null), 'irsaliye_bekleniyor');
    assert.equal(logoEslesmeDurumu('10', '10.000'), 'eslesti');
    assert.equal(logoEslesmeDurumu('10', '9'), 'fark_var');
  });

  test('DEP-50/51 Logo: yalnız üretime sarf ve üretim girişi gider; ambar karşılığı yoksa uydurulmaz', () => {
    assert.equal(logoyaGiderMi({ tur: 'cikis', cikisNedeni: 'uretime_sarf', girisKaynagi: null }), true);
    assert.equal(logoyaGiderMi({ tur: 'giris', cikisNedeni: null, girisKaynagi: 'uretim' }), true);
    assert.equal(logoyaGiderMi({ tur: 'giris', cikisNedeni: null, girisKaynagi: 'mal_kabul' }), false);
    assert.equal(logoyaGiderMi({ tur: 'cikis', cikisNedeni: 'sevk', girisKaynagi: null }), false);
    assert.deepEqual(logoAmbari(null), { tur: 'karsilik-yok' });
    assert.deepEqual(logoAmbari(3), { tur: 'tamam', ambarNo: 3 });
  });

  test('DEP-34 mal kabul göz önerisi: malzemenin gözü, yoksa kolay kattaki boş göz, yoksa veri yetersiz (null)', () => {
    const a = (konumId: number, kod: string, katNo: number, bos: boolean, buMalzemeVar = false) => ({ konumId, kod, katNo, bos, buMalzemeVar });
    assert.equal(malKabulGozOnerisi([a(1, 'A-01-01', 1, true), a(2, 'A-01-03', 3, false, true)])?.konumId, 2);
    assert.equal(malKabulGozOnerisi([a(1, 'A-01-01', 1, true), a(3, 'A-01-02', 2, true)])?.konumId, 3);
    assert.equal(malKabulGozOnerisi([a(1, 'A-01-01', 1, false)]), null);
  });

  test('MH1 hizmet stoklanmaz; malzeme türleri stoklanır', () => {
    assert.equal(stoklanirMi('hizmet'), false);
    for (const tur of ['hammadde', 'yarimamul', 'mamul', 'sarf', 'demirbas']) assert.equal(stoklanirMi(tur), true);
  });

  test('KD-009 sipariş satırının kartı mal kabul kartından farklıysa engel; kartsız kalem serbest', () => {
    assert.equal(siparisMalzemeEngeli(7, 7), null);
    assert.equal(siparisMalzemeEngeli(7, null), null);
    assert.match(siparisMalzemeEngeli(7, 8) ?? '', /başka bir malzeme kartına ait/);
  });
  test('3712 farklı dönen kart onay ister; bağsız, eşleşen, onaylı ya da düzeltmede önceden kabul edilmiş kart istemez', () => {
    const b = { siparisinParcasi: 7 as number | null, donenKart: 8, onay: false, oncedenKabulEdildi: false };
    assert.equal(farkliKartOnayiGerekir(b), true);
    assert.equal(farkliKartOnayiGerekir({ ...b, siparisinParcasi: null }), false);
    assert.equal(farkliKartOnayiGerekir({ ...b, donenKart: 7 }), false);
    assert.equal(farkliKartOnayiGerekir({ ...b, onay: true }), false);
    assert.equal(farkliKartOnayiGerekir({ ...b, oncedenKabulEdildi: true }), false);
  });
  test('DEP-58 mal kabul satırı: hizmet siparişinde dönen malzeme fasondur, dönmezse saf hizmettir; karışık girdiler reddedilir', () => {
    const b = { malzemeTuru: 'yarimamul', siparisMalzemeTuru: null as string | null, siparisVar: false, fasonVar: false, konumVar: false, partiVar: false };
    assert.deepEqual(malKabulSatirTuru(b), { tur: 'stok' });
    assert.deepEqual(malKabulSatirTuru({ ...b, siparisVar: true, siparisMalzemeTuru: 'yarimamul' }), { tur: 'stok' });
    assert.deepEqual(malKabulSatirTuru({ ...b, siparisVar: true, siparisMalzemeTuru: 'hizmet', fasonVar: true }), { tur: 'fason' });
    assert.deepEqual(malKabulSatirTuru({ ...b, malzemeTuru: 'hizmet', siparisVar: true, siparisMalzemeTuru: 'hizmet' }), { tur: 'hizmet' });
    const alan = (x: ReturnType<typeof malKabulSatirTuru>) => ('hata' in x ? x.alan : null);
    assert.equal(alan(malKabulSatirTuru({ ...b, siparisVar: true, siparisMalzemeTuru: 'hizmet' })), 'fason');
    assert.equal(alan(malKabulSatirTuru({ ...b, fasonVar: true })), 'fason');
    assert.deepEqual(malKabulSatirTuru({ ...b, fasonVar: true, fasonIsiVar: true }), { tur: 'fason' });
    assert.equal(alan(malKabulSatirTuru({ ...b, siparisVar: true, siparisMalzemeTuru: 'yarimamul', fasonVar: true })), 'fason');
    assert.equal(alan(malKabulSatirTuru({ ...b, malzemeTuru: 'hizmet' })), 'siparisSatirId');
    assert.equal(alan(malKabulSatirTuru({ ...b, malzemeTuru: 'hizmet', siparisVar: true, siparisMalzemeTuru: 'hizmet', fasonVar: true })), 'malzemeId');
    assert.equal(alan(malKabulSatirTuru({ ...b, malzemeTuru: 'hizmet', siparisVar: true, siparisMalzemeTuru: 'hizmet', konumVar: true })), 'malzemeId');
    assert.equal(alan(malKabulSatirTuru({ ...b, malzemeTuru: 'hizmet', siparisVar: true, siparisMalzemeTuru: 'hizmet', partiVar: true })), 'malzemeId');
  });
  test('emir tamamlama: brüt malzeme başına toplanır ve üç ondalığa yukarı yuvarlanır; fazla verilen sarf kalanı eksiye düşürmez; engel sırası', () => {
    const t = ihtiyacToplami([{ malzemeId: 1, brut: '8.0000' }, { malzemeId: 2, brut: '1.3332' }, { malzemeId: 1, brut: '2.0000' }, { malzemeId: 3, brut: '0.0005' }, { malzemeId: 4, brut: '1.2340' }]);
    assert.deepEqual([...t.entries()], [[1, 10000n], [2, 1334n], [3, 1n], [4, 1234n]]);
    assert.deepEqual([...ihtiyacToplami([{ malzemeId: 5, brut: '0.0004' }, { malzemeId: 5, brut: '0.0006' }]).entries()], [[5, 1n]], 'önce toplanır, sonra yuvarlanır');
    assert.throws(() => ihtiyacToplami([{ malzemeId: 1, brut: '1.23456' }]));
    assert.equal(kalanSarf(10000n, 3000n), 7000n);
    assert.equal(kalanSarf(10000n, 12000n), 0n);
    assert.equal(tamamlamaEngeli({ durum: 'basladi', eksikVar: false, yapilacakVar: true }), 'Emir bitmedi; stokta tamamlama bitmiş emirde yapılır.');
    assert.equal(tamamlamaEngeli({ durum: 'bitti', eksikVar: true, yapilacakVar: true }), 'Eksik malzeme var; önce eksikleri teslim alın.');
    assert.equal(tamamlamaEngeli({ durum: 'bitti', eksikVar: false, yapilacakVar: false }), 'Bu emir stokta zaten tamamlandı.');
    assert.equal(tamamlamaEngeli({ durum: 'bitti', eksikVar: false, yapilacakVar: true }), null);
  });

  test('malzeme isteği yalnız ileri gider: açık hazırlanır; açık ve hazırlanan teslim ya da iptal olur; kapanan değişmez', () => {
    assert.equal(istekGecisEngeli('acik', 'hazirla'), null);
    assert.equal(istekGecisEngeli('hazirlaniyor', 'hazirla'), 'İstek zaten hazırlanıyor.');
    for (const g of ['teslim', 'iptal'] as const) {
      assert.equal(istekGecisEngeli('acik', g), null);
      assert.equal(istekGecisEngeli('hazirlaniyor', g), null);
    }
    for (const g of ['hazirla', 'teslim', 'iptal'] as const) {
      assert.equal(istekGecisEngeli('teslim', g), 'İstek teslim edildi; değiştirilemez.');
      assert.equal(istekGecisEngeli('iptal', g), 'İstek iptal edildi; değiştirilemez.');
    }
  });

  test('stok değeri: pozitif toplam x TRY birim fiyatı, kuruşa yarım yukarı; fiyatsız stoklu kart sayılır; hiç fiyat yoksa null', () => {
    const t = [{ malzemeId: 1, toplam: '3.5' }, { malzemeId: 2, toplam: '2' }, { malzemeId: 3, toplam: '-4' }, { malzemeId: 4, toplam: '0' }, { malzemeId: 5, toplam: '1' }];
    const f = new Map<number, string | null>([[1, '245'], [2, '175.12345'], [3, '10'], [5, null]]);
    // 3.5 x 245 = 857.5; 2 x 175.1235 (dördüncü ondalığa yuvarlanır) = 350.247 -> toplam 1207.747 -> 1207.75
    assert.deepEqual(stokDegeri(t, f), { deger: '1207.75', fiyatsizKart: 1 });
    assert.deepEqual(stokDegeri([{ malzemeId: 9, toplam: '2' }], new Map()), { deger: null, fiyatsizKart: 1 });
    assert.deepEqual(stokDegeri([], new Map()), { deger: null, fiyatsizKart: 0 });
    assert.deepEqual(stokDegeri([{ malzemeId: 1, toplam: '0.001' }], new Map([[1, '0.0049']])), { deger: '0.00', fiyatsizKart: 0 });
  });

  test('1382 d alış fiyatları: hareketli ortalama eldeki miktarla, çıkış ortalamayı değiştirmez; geri alınan kabul kendi fiyatıyla çıkar; son alış geri alınmamış en son; kesim öncesi olaylar', () => {
    const o = (gun: number, miktar: string, once: string, satir: number, fiyat: string | null, geri = false) =>
      ({ malzemeId: 1, zaman: `2026-01-${String(gun).padStart(2, '0')}T10:00:00Z`, miktar, once, malKabulSatirId: satir, geri, fiyat });
    const olaylar = [
      o(1, '5', '0', 11, '100'),
      // 4 birim çıktı: eldeki 1. Gelen 5 x 180: (1 x 100 + 5 x 180) / 6 = 166.6667.
      o(3, '5', '1', 12, '180'),
      // Fiyatsız kabul ortalamayı ve son alışı değiştirmez.
      o(4, '2', '6', 13, null),
      // 12 geri alınır: eldeki 8; (8 x 166.6667 - 5 x 180) / 3 = 144.4445.
      o(5, '5', '8', 12, '180', true),
      { ...o(2, '1', '0', 21, '50'), malzemeId: 2 },
    ];
    const [ilk, ara, son] = alisFiyatlari(olaylar, ['2026-01-02T00:00:00Z', '2026-01-04T00:00:00Z', null]);
    assert.deepEqual(ilk!.get(1), { ortalama: '100', sonAlis: '100' });
    assert.deepEqual(ilk!.get(2), { ortalama: null, sonAlis: null }, 'kesimden sonraki kabul sayılmaz');
    assert.deepEqual(ara!.get(1), { ortalama: '166.6667', sonAlis: '180' });
    assert.deepEqual(son!.get(1), { ortalama: '144.4445', sonAlis: '100' });
    assert.deepEqual(son!.get(2), { ortalama: '50', sonAlis: '50' });
    assert.equal(son!.has(3), false);
    // Eksi eldeki sıfır sayılır; kalanı sıfırlayan geri alma ortalamayı değiştirmez.
    const [eksi] = alisFiyatlari([o(1, '2', '-3', 31, '40'), o(2, '2', '0', 32, '60'), o(3, '2', '2', 32, '60', true)], [null]);
    assert.deepEqual(eksi!.get(1), { ortalama: '60', sonAlis: '40' });
    assert.deepEqual(alisFiyatlari([], [null, '2026-01-01T00:00:00Z']), [new Map(), new Map()]);
  });

  test('harita eşlemesi (#686): depo kodu bölüm kodundan, doluysa sıralı', () => {
    assert.equal(depoKoduOner('hb-1', new Set()), 'HB1');
    assert.equal(depoKoduOner('ANA', new Set(['ANA', 'ANA2'])), 'ANA3');
    assert.equal(depoKoduOner('ABCDEFGHIJK', new Set(['ABCDEFGHIJ'])), 'ABCDEFGHI2');
    assert.equal(depoKoduOner('._', new Set()), 'DEPO');
  });

  test('harita eşlemesi (#686): kod çakışan göz atlanır, stok rafından gelen konumun kodu kalır, stoklu kopuk konum kapanmaz', () => {
    const goz = (id: number, adres: string, rafAktif = true) => ({ id, adres, salonId: 1, salonKodu: 'ANA', bolme: 1, kat: 1, rafAktif });
    const konum = (id: number, kod: string, o: { rafId?: number; gozId?: number; alanId?: number; satir?: number; aktif?: boolean } = {}) =>
      ({ id, kod, tur: 'raf_gozu', depoId: 5, aktif: o.aktif ?? true, rafId: o.rafId ?? null, gozId: o.gozId ?? null, alanId: o.alanId ?? null, satirSayisi: o.satir ?? 0 });
    const plan = haritaPlani({
      gozler: [goz(1, 'A1-01-1-1'), goz(2, 'A1-02-1-1', false), goz(3, 'A1-03-1-1'), goz(4, 'A1-04-1-1')],
      alanlar: [{ id: 9, salonId: 1, tur: 'yuruyus_yolu', ad: 'x' }],
      depolar: [{ id: 5, kod: 'ANA', salonId: 1, aktif: true }],
      konumlar: [konum(10, '12-01-01', { rafId: 7, gozId: 2 }), konum(11, 'ESKI-ADRES', { gozId: 3 }), konum(12, 'B9-01-1-1', { satir: 2 }), konum(13, 'B9-02-1-1')],
      kodlar: new Set(['A1-01-1-1', '12-01-01', 'ESKI-ADRES', 'B9-01-1-1', 'B9-02-1-1']),
    });
    assert.deepEqual(plan.ekle.map((k) => k.kod), ['A1-04-1-1']);
    assert.deepEqual(plan.guncelle, [{ id: 10, kod: '12-01-01', aktif: false }, { id: 11, kod: 'A1-03-1-1', aktif: true }]);
    assert.deepEqual(plan.kapat, [13]);
    assert.deepEqual(plan.atlanan, ['A1-01-1-1', 'B9-01-1-1']);
  });

  test('harita eşlemesi (3171 R1): zincirleme ve yer değiştiren kodlar tek eşlemede değişir; dışarıdan tutulan kod zinciri durdurur', () => {
    const goz = (id: number, adres: string) => ({ id, adres, salonId: 1, salonKodu: 'ANA', bolme: 1, kat: 1, rafAktif: true });
    const konum = (id: number, kod: string, gozId: number) => ({ id, kod, tur: 'raf_gozu', depoId: 5, aktif: true, rafId: null, gozId, alanId: null, satirSayisi: 0 });
    const depolar = [{ id: 5, kod: 'ANA', salonId: 1, aktif: true }];
    // Yeniden numaralama: A7 -> A5, A8 -> A6; A5 ve A6 başka gözlerde ama onlar da kayıyor (A5 -> A7, A6 -> A8: yer değişimi).
    const takas = haritaPlani({
      gozler: [goz(1, 'A5'), goz(2, 'A6'), goz(3, 'A7'), goz(4, 'A8')], alanlar: [], depolar,
      konumlar: [konum(10, 'A7', 1), konum(11, 'A8', 2), konum(12, 'A5', 3), konum(13, 'A6', 4)], kodlar: new Set(['A5', 'A6', 'A7', 'A8']),
    });
    assert.deepEqual(takas.guncelle.map((k) => [k.id, k.kod]), [[10, 'A5'], [11, 'A6'], [12, 'A7'], [13, 'A8']]);
    assert.deepEqual(takas.atlanan, []);
    // Zincir: A1 -> A2 -> A3 -> A4 (yeni). Hepsi bir kerede.
    const zincir = haritaPlani({
      gozler: [goz(1, 'A2'), goz(2, 'A3'), goz(3, 'A4')], alanlar: [], depolar,
      konumlar: [konum(10, 'A1', 1), konum(11, 'A2', 2), konum(12, 'A3', 3)], kodlar: new Set(['A1', 'A2', 'A3']),
    });
    assert.deepEqual(zincir.guncelle.map((k) => k.kod), ['A2', 'A3', 'A4']);
    assert.deepEqual(zincir.atlanan, []);
    // Zincirin sonundaki kod elle açılmış başka konumdaysa (A4) o adım ve ona bağlı bütün adımlar durur, bildirilir; yeni göz eski kodu almaz.
    const engel = haritaPlani({
      gozler: [goz(1, 'A2'), goz(2, 'A3'), goz(3, 'A4'), goz(4, 'A1')], alanlar: [], depolar,
      konumlar: [konum(10, 'A1', 1), konum(11, 'A2', 2), konum(12, 'A3', 3), { ...konum(20, 'A4', 99), gozId: null, alanId: null, rafId: 7 }],
      kodlar: new Set(['A1', 'A2', 'A3', 'A4']),
    });
    assert.deepEqual(engel.guncelle, []);
    assert.deepEqual(engel.atlanan, ['A2', 'A3', 'A4', 'A1']);
    assert.deepEqual([engel.koduGecemeyen, engel.pasifStoklu], [['A2', 'A3', 'A4', 'A1'], []]);
    assert.deepEqual(engel.ekle, []);
  });

  test('harita eşlemesi (#711): depo olmayan bölümün gözü konum olmaz; bağlı stoksuz konumu kapanır, stoklusu bildirilir', () => {
    const goz = (id: number, salonId: number) => ({ id, adres: `U${id}-01-1-1`, salonId, salonKodu: salonId === 1 ? 'ANA' : 'URETIM', bolme: 1, kat: 1, rafAktif: true });
    const konum = (id: number, gozId: number, satir: number) => ({ id, kod: `U${gozId}-01-1-1`, tur: 'raf_gozu', depoId: 6, aktif: true, rafId: null, gozId, alanId: null, satirSayisi: satir });
    const plan = haritaPlani({
      gozler: [goz(1, 1), goz(2, 2), goz(3, 2), goz(4, 2)],
      alanlar: [{ id: 7, salonId: 2, tur: 'kabul', ad: 'Üretim kabul' }],
      depolar: [{ id: 5, kod: 'ANA', salonId: 1, aktif: true }, { id: 6, kod: 'URETIM', salonId: 2, aktif: false }],
      konumlar: [konum(20, 3, 0), konum(21, 4, 1)],
      kodlar: new Set(['U3-01-1-1', 'U4-01-1-1']),
    });
    assert.deepEqual(plan.ekle.map((k) => k.kod), ['U1-01-1-1']);
    assert.deepEqual(plan.kapat, [20]);
    assert.deepEqual(plan.atlanan, ['U4-01-1-1']);
    assert.deepEqual([plan.koduGecemeyen, plan.pasifStoklu], [[], []]);
  });

  test('harita eşlemesi (KD-042): pasif rafın stoklu gözü kapatılmaz, bildirilir; stoksuzu kapanır', () => {
    const goz = (id: number) => ({ id, adres: `P1-0${id}-1-1`, salonId: 1, salonKodu: 'ANA', bolme: id, kat: 1, rafAktif: false });
    const konum = (id: number, gozId: number, satir: number) => ({ id, kod: `P1-0${gozId}-1-1`, tur: 'raf_gozu', depoId: 5, aktif: true, rafId: null, gozId, alanId: null, satirSayisi: satir });
    const plan = haritaPlani({
      gozler: [goz(1), goz(2)], alanlar: [], depolar: [{ id: 5, kod: 'ANA', salonId: 1, aktif: true }],
      konumlar: [konum(10, 1, 2), konum(11, 2, 0)], kodlar: new Set(['P1-01-1-1', 'P1-02-1-1']),
    });
    assert.deepEqual(plan.guncelle, [{ id: 11, kod: 'P1-02-1-1', aktif: false }]);
    assert.deepEqual(plan.atlanan, ['P1-01-1-1']);
    assert.deepEqual([plan.pasifStoklu, plan.koduGecemeyen], [['P1-01-1-1'], []]);
  });

  test('harita eşlemesi (3230 a): silinip aynı adresle yeniden çizilen göz yalnız bağsız, kapalı ve bakiyesiz eski konuma bağlanır', () => {
    const goz = (id: number, adres: string) => ({ id, adres, salonId: 1, salonKodu: 'ANA', bolme: id, kat: 1, rafAktif: true });
    const konum = (id: number, kod: string, ek: Record<string, unknown> = {}) =>
      ({ id, kod, tur: 'raf_gozu', depoId: 9, aktif: false, rafId: null, gozId: null as number | null, alanId: null, satirSayisi: 0, ...ek });
    const plan = haritaPlani({
      gozler: [goz(1, 'C-01-1-1'), goz(2, 'C-02-1-1'), goz(3, 'C-03-1-1'), goz(4, 'C-04-1-1'), goz(5, 'C-05-1-1'), goz(6, 'C-06-1-1'), goz(7, 'C-07-1-1')],
      alanlar: [], depolar: [{ id: 5, kod: 'ANA', salonId: 1, aktif: true }],
      konumlar: [
        konum(10, 'C-01-1-1'),
        // Dokunulmayanlar: bağsız ama açık ve bakiyeli; stok rafına bağlı; başka türde; kapalı ama bakiye satırlı; açık ama bakiyesiz.
        konum(11, 'C-02-1-1', { aktif: true, satirSayisi: 1 }), konum(12, 'C-03-1-1', { rafId: 7 }), konum(13, 'C-04-1-1', { tur: 'kabul' }),
        konum(14, 'C-06-1-1', { satirSayisi: 1 }), konum(15, 'C-07-1-1', { aktif: true }),
      ],
      kodlar: new Set(['C-01-1-1', 'C-02-1-1', 'C-03-1-1', 'C-04-1-1', 'C-06-1-1', 'C-07-1-1']),
    });
    assert.deepEqual(plan.yenidenBagla, [{ id: 10, gozId: 1, depoId: 5, bolme: 1, kat: 1, aktif: true }]);
    assert.deepEqual(plan.koduGecemeyen, ['C-02-1-1', 'C-03-1-1', 'C-04-1-1', 'C-06-1-1', 'C-07-1-1']);
    assert.deepEqual(plan.ekle.map((k) => k.kod), ['C-05-1-1']);
    assert.deepEqual(plan.kapat, [15]);
  });

  test('harita eşlemesi (#1304): fason, ara alan ve hurda depo olmayan bölümde ANA depoya konum olur; kabul olmaz', () => {
    const plan = haritaPlani({
      gozler: [],
      alanlar: [{ id: 1, salonId: 2, tur: 'hurda', ad: 'Hurda' }, { id: 2, salonId: 2, tur: 'ara_alan', ad: 'B-4' }, { id: 3, salonId: 2, tur: 'fason', ad: 'Fason' },
        { id: 4, salonId: 2, tur: 'kabul', ad: 'Kabul' }, { id: 5, salonId: 1, tur: 'hurda', ad: 'Depo hurda' }],
      depolar: [{ id: 5, kod: 'ANA', salonId: null, aktif: true }, { id: 6, kod: 'D1', salonId: 1, aktif: true }],
      konumlar: [], kodlar: new Set(),
    });
    assert.deepEqual(plan.ekle.map((k) => [k.kod, k.tur, k.depoId]), [['ALAN-1', 'hurda', 5], ['ALAN-2', 'ara_alan', 5], ['ALAN-3', 'fason', 5], ['ALAN-5', 'hurda', 6]]);
  });

  test('harita eşlemesi (karar 97): haritanın bütün kutuları türüyle konum olur, depo olmayan bölümde ANA depoya; yürüyüş yolu olmaz', () => {
    const turler = ['oda', 'cam_oda', 'bolge', 'karantina', 'sevkiyat', 'palet', 'yuruyus_yolu'];
    const plan = haritaPlani({
      gozler: [],
      alanlar: turler.map((tur, i) => ({ id: i + 1, salonId: 2, tur, ad: tur })),
      depolar: [{ id: 5, kod: 'ANA', salonId: null, aktif: true }],
      konumlar: [], kodlar: new Set(),
    });
    assert.deepEqual(plan.ekle.map((k) => [k.kod, k.tur, k.depoId]), turler.slice(0, 6).map((tur, i) => [`ALAN-${i + 1}`, tur, 5]));
  });

  test('harita eşlemesi (#1304): alanın türü değişince stoksuz konum izler, stoklusu kalır ve bildirilir; stok dışı türe dönen kapanır', () => {
    const konum = (id: number, alanId: number, tur: string, satir: number) => ({ id, kod: `ALAN-${alanId}`, tur, depoId: 5, aktif: true, rafId: null, gozId: null, alanId, satirSayisi: satir });
    const plan = haritaPlani({
      gozler: [],
      alanlar: [{ id: 1, salonId: 1, tur: 'hurda', ad: 'a' }, { id: 2, salonId: 1, tur: 'hurda', ad: 'b' }, { id: 3, salonId: 1, tur: 'yuruyus_yolu', ad: 'c' }, { id: 4, salonId: 1, tur: 'depo_zemini', ad: 'd' }],
      depolar: [{ id: 5, kod: 'ANA', salonId: 1, aktif: true }],
      konumlar: [konum(10, 1, 'depo_zemini', 0), konum(11, 2, 'depo_zemini', 3), konum(12, 3, 'kabul', 0), konum(13, 4, 'depo_zemini', 0)],
      kodlar: new Set(['ALAN-1', 'ALAN-2', 'ALAN-3', 'ALAN-4']),
    });
    assert.deepEqual(plan.turDegisimi, [{ id: 10, tur: 'hurda', depoId: 5 }]);
    assert.deepEqual(plan.atlanan, ['ALAN-2']);
    assert.deepEqual(plan.kapat, [12]);
    assert.deepEqual(plan.guncelle, []);
  });
});

describe('stok kuralları: üretim sayımı (kart #1289)', () => {
  test('STK-U1 sağlam artışı önce gelen parçanın statüsünü çevirir, kalanı yeni giriştir; yoldakine dokunmaz', () => {
    const bakiyeler = [
      { partiId: 1, statuId: 10, miktar: '5.000', ayrilan: '2.000' },
      { partiId: 2, statuId: 20, miktar: '4.000', ayrilan: '0' },
    ];
    const p = sayimArtisPlani(5000n, 20, bakiyeler);
    assert.deepEqual(p.donusumler, [{ partiId: 1, kaynakStatuId: 10, hedefStatuId: 20, kaynakKalite: 'serbest', hedefKalite: 'serbest', miktar: 3000n }]);
    assert.equal(p.giris, 2000n);
    assert.equal(sayimArtisPlani(4000n, null, []).giris, 4000n, 'ilk adım: yalnız giriş');
  });
  test('STK-U2 sağlam azalışı teslim edilenin altına inemez; önce dönüşüm geri çevrilir, kalanı girişten düşer', () => {
    const bakiyeler = [{ partiId: 1, statuId: 20, miktar: '5.000', ayrilan: '3.000' }];
    assert.equal(sayimAzalisPlani(3000n, 20, bakiyeler, []), null, 'yoldaki 3 adet kilitli');
    const donusum = [{ partiId: 1, oncekiStatuId: 10, miktar: '1.000' }];
    const p = sayimAzalisPlani(2000n, 20, bakiyeler, donusum);
    assert.ok(p);
    assert.deepEqual(p.donusumler, [{ partiId: 1, kaynakStatuId: 20, hedefStatuId: 10, kaynakKalite: 'serbest', hedefKalite: 'serbest', miktar: 1000n }]);
    assert.deepEqual(p.geriAlinacaklar, [{ partiId: 1, statuId: 20, kaliteDurumu: 'serbest', miktar: 1000n }]);
    assert.equal(sayimAzalisPlani(1000n, 20, [{ partiId: 1, statuId: 10, miktar: '9.000', ayrilan: '0' }], []), null, 'başka statüdeki parça düşülmez');
  });
});

describe('stok kuralları: kalite durumu üretimde (131 b, 135, 138 a)', () => {
  test('138 a: en kötü kalite geçer; karar bekleyen sayım çevrilen parçayı da karar bekliyor yapar', () => {
    assert.equal(enKotuKalite('serbest', 'sartli', 'karar_bekliyor'), 'karar_bekliyor');
    assert.equal(enKotuKalite('karar_bekliyor', 'red', 'serbest'), 'red');
    assert.equal(enKotuKalite(), 'serbest');
    const bakiyeler = [{ partiId: 1, statuId: 10, kaliteDurumu: 'red' as const, miktar: '2.000', ayrilan: '0' }, { partiId: 2, statuId: 10, miktar: '5.000', ayrilan: '0' }];
    assert.deepEqual(sayimArtisPlani(4000n, 20, bakiyeler, 'karar_bekliyor').donusumler.map((d) => [d.partiId, d.kaynakKalite, d.hedefKalite, d.miktar]),
      [[1, 'red', 'red', 2000n], [2, 'serbest', 'karar_bekliyor', 2000n]]);
  });
  test('karar bekleyen düzeltme önce karar bekleyenden düşer; kalite geri çevrilmez', () => {
    const bakiyeler = [{ partiId: 1, statuId: 20, kaliteDurumu: 'serbest' as const, miktar: '3.000', ayrilan: '0' }, { partiId: 1, statuId: 20, kaliteDurumu: 'karar_bekliyor' as const, miktar: '2.000', ayrilan: '0' }];
    assert.deepEqual(sayimAzalisPlani(3000n, 20, bakiyeler, [], 'karar_bekliyor')?.geriAlinacaklar.map((g) => [g.kaliteDurumu, g.miktar]),
      [['karar_bekliyor', 2000n], ['serbest', 1000n]]);
  });
  test('135: istasyondaki red ve karar bekleyen girdi rezerve dışı alınır; serbestten yalnız emrin hakkı kadar', () => {
    const kaynaklar = [{ k: 'a', kaliteDurumu: 'serbest' as const, serbest: '5.000' }, { k: 'b', kaliteDurumu: 'red' as const, serbest: '2.000' }, { k: 'c', kaliteDurumu: 'serbest' as const, serbest: '4.000' }];
    assert.deepEqual(girdiSec(kaynaklar, 6000n, 3000n).map((x) => [x.k, x.miktar]), [['a', 3000n], ['b', 2000n]], 'serbest hakkı 3; kalan red');
    assert.deepEqual(girdiSec(kaynaklar, 4000n, 9000n).map((x) => [x.k, x.miktar]), [['a', 4000n]]);
    assert.deepEqual(girdiSec(kaynaklar, 1000n, 0n).map((x) => [x.k, x.miktar]), [['b', 1000n]]);
  });
});

describe('kart #1353 sonraki istasyon', () => {
  const adimlar = [
    { sira: 1, opNo: 10, istasyonId: 1, statuId: 110 }, { sira: 2, opNo: 20, istasyonId: 1, statuId: 120 },
    { sira: 3, opNo: 30, istasyonId: 2, statuId: 130 }, { sira: 4, opNo: 40, istasyonId: null, statuId: 140 }, { sira: 5, opNo: 50, istasyonId: 3, statuId: null },
  ];
  test('4909 kolun sonraki yeri: yalnız son adımın ardı birleşme adımıdır; aynı istasyonda teslim istenmez, fason ya da istasyonsuzda son adım kalır', () => {
    const kol = [{ sira: 1, opNo: 20, istasyonId: 2, statuId: 120 }, { sira: 2, opNo: 25, istasyonId: 5, statuId: 125 }];
    const op30 = (istasyonId: number | null) => ({ sira: 3, opNo: 30, ad: 'Kontrol', istasyonId, statuId: null });
    const yer = (ist: number, statu: number | null, b: ReturnType<typeof op30> | null) => kolunSonrakiYeri(sonrakiIstasyon(kol, ist, statu), kol, b, ist);
    assert.deepEqual(yer(5, 125, op30(3)), { istasyonId: 3, opNo: 30 });
    assert.deepEqual(yer(2, 120, op30(3)), { istasyonId: 5, opNo: 25 }, 'kolun kendi sonraki adımı');
    assert.deepEqual(yer(5, 125, op30(5)), { yok: 'ayni-istasyon', adim: { opNo: 30, ad: 'Kontrol' }, cikisOpNo: 25 });
    assert.deepEqual(yer(3, 125, op30(3)), { yok: 'ayni-istasyon', adim: { opNo: 30, ad: 'Kontrol' }, cikisOpNo: 25 }, 'birleşme istasyonuna varan parça');
    assert.deepEqual(yer(2, 110, op30(2)), { yok: 'rota-disi' }, 'kolun kendi istasyonuna işlenmek için gelen parça');
    assert.deepEqual(yer(9, 125, op30(3)), { yok: 'rota-disi' });
    assert.deepEqual([yer(5, 125, op30(null)), yer(5, 125, null)], [{ yok: 'son-adim' }, { yok: 'son-adim' }]);
  });

  test('4755: kalite kararı, rework ve yerine tekrar adımı geçen adım sonraki yer değildir', () => {
    const tekrarli = [
      { sira: 1, opNo: 10, istasyonId: 1, statuId: 110, ugramaz: true }, { sira: 2, opNo: 15, istasyonId: 8, statuId: 110, ugramaz: true }, { sira: 3, opNo: 16, istasyonId: 9, statuId: 110, ugramaz: true },
      { sira: 4, opNo: 17, istasyonId: 1, statuId: 110 }, { sira: 5, opNo: 20, istasyonId: 2, statuId: 120 },
    ];
    assert.deepEqual(sonrakiIstasyon(tekrarli, 1, 110), { istasyonId: 2, opNo: 20 }, 'tekrar adımından sonra OP20');
    assert.deepEqual(sonrakiIstasyon(tekrarli.filter((x) => x.opNo !== 16 && x.opNo !== 17).map((x) => (x.opNo === 10 ? { ...x, ugramaz: false } : x)), 1, 110), { istasyonId: 2, opNo: 20 }, 'kabul: tekrar yok');
    assert.deepEqual(sonrakiIstasyon(tekrarli, 9, 110), { istasyonId: 1, opNo: 17 }, 'rework istasyonuna elle taşınan parça tekrar adımına döner');
    assert.deepEqual(sonrakiIstasyon(tekrarli, 7, 110), { yok: 'rota-disi' });
  });
  test('5349: kabul edilen parçanın sonraki adımı hatalı için eklenen adımlar çıkarılarak bulunur; tekrarda yeniden hatalı çıkan ilk adımın ardına gider', () => {
    // 10 hatalı: 11 kalite, 12 rework, 13 tekrar; 13'te yine hatalı: 14, 15, 16.
    const adim = (id: number, opNo: number, onculler: number[] | null) => ({ id, sira: id, opNo, istasyonId: id, statuId: null, onculler });
    const rota = (oncullu: boolean) => ([[1, 10, []], [2, 11, []], [3, 12, [11]], [4, 13, [12]], [5, 14, []], [6, 15, [14]], [7, 16, [15]], [8, 20, [16]], [9, 30, [20]]] as const)
      .map(([id, op, o]) => adim(id, op, oncullu ? [...o] : null));
    const kokler = new Map([[2, 1], [3, 1], [4, 1], [5, 4], [6, 4], [7, 4]]);
    for (const oncullu of [false, true]) {
      const kalan = eklenenAdimlarsiz(rota(oncullu), kokler);
      assert.deepEqual(kalan.map((a) => a.opNo), [10, 20, 30]);
      assert.deepEqual(kalan.map((a) => a.onculler), oncullu ? [[], [10], [20]] : [null, null, null]);
      assert.equal(adimdanSonraki(kalan, 10)?.opNo, 20);
    }
    assert.deepEqual([1, 4, 7, 8].map((id) => eklenenAdiminKoku(id, kokler)), [1, 1, 1, 8]);
    assert.equal(adimdanSonraki(eklenenAdimlarsiz(rota(true), new Map()), 16)?.opNo, 20, 'eklenen adım yoksa rota değişmez');
  });
  test('4565: rotada hemen sonraki adım aynı istasyondaysa teslim istemez; sonuç o adımı söyler', () => {
    assert.deepEqual(sonrakiIstasyon(adimlar, 1, 110), { yok: 'ayni-istasyon', adim: { opNo: 20, ad: null }, cikisOpNo: 10 });
    assert.deepEqual(sonrakiIstasyon([...adimlar].reverse(), 1, 110), { yok: 'ayni-istasyon', adim: { opNo: 20, ad: null }, cikisOpNo: 10 }, 'sıra numarasıyla sıralanır');
    assert.deepEqual(sonrakiIstasyon(adimlar, 1, 120), { istasyonId: 2, opNo: 30 });
    const a = (sira: number, istasyonId: number | null, ad: string) => ({ sira, opNo: sira * 10, istasyonId, statuId: 100 + sira, ad });
    assert.deepEqual(sonrakiIstasyon([a(1, 1, 'Torna'), a(2, 1, 'Torna'), a(3, null, 'Isıl işlem')], 1, 101), { yok: 'ayni-istasyon', adim: { opNo: 20, ad: 'Torna' }, cikisOpNo: 10 }, 'canlı hata: OP20 aynı istasyonda, fason değil');
    assert.deepEqual(sonrakiIstasyon([a(1, 1, 'Torna'), a(2, 1, 'Torna'), a(3, null, 'Isıl işlem')], 1, 102), { yok: 'fason', adim: { opNo: 30, ad: 'Isıl işlem' }, cikisOpNo: 20 });
    assert.deepEqual(sonrakiIstasyon([a(1, 1, 'Torna'), a(2, null, 'Kaplama')], 1, 101), { yok: 'fason', adim: { opNo: 20, ad: 'Kaplama' }, cikisOpNo: 10 });
    assert.deepEqual(sonrakiIstasyon([a(1, 1, 'Torna'), a(2, 2, 'Freze')], 1, 101), { istasyonId: 2, opNo: 20 });
    assert.deepEqual(sonrakiIstasyon([a(1, 1, 'Torna'), a(2, 2, 'Freze'), a(3, 1, 'Torna')], 1, null), { yok: 'son-adim' }, 'statüsüz parça istasyondaki son adımdadır');
  });
  test('fason, son adım ve rota dışı ayrı nedenle döner', () => {
    assert.deepEqual(sonrakiIstasyon(adimlar, 2, 130), { yok: 'fason', adim: { opNo: 40, ad: null }, cikisOpNo: 30 });
    assert.deepEqual(sonrakiIstasyon(adimlar, 3, null), { yok: 'son-adim' });
    assert.deepEqual(sonrakiIstasyon(adimlar, 9, null), { yok: 'rota-disi' });
    assert.deepEqual(sonrakiIstasyon(adimlar, 1, 999), { yok: 'rota-disi' }, 'bu istasyonun adımına ait olmayan statü');
    assert.deepEqual(sonrakiIstasyon(adimlar, 1, null), { istasyonId: 2, opNo: 30 }, 'statüsüz parça istasyondaki son adımdan çıkar');
  });
});

describe('5115 kendi kartına çıkan ara parçanın sonraki yeri', () => {
  const a = (sira: number, istasyonId: number | null, ugramaz?: true) => ({ sira, opNo: sira * 10, istasyonId, statuId: null, ...(ugramaz ? { ugramaz } : {}) });
  const rota = [a(1, 1), a(2, null), a(3, 1), a(4, 2)];
  const yer = (r: ReturnType<typeof a>[], ist: number, ...op: number[]) => ciktininSonrakiYeri(r, ist, new Set(op));
  test('buradan çıkan parça çıktığı adımın ardına gider', () => {
    assert.deepEqual(yer(rota, 1, 10), { yok: 'fason', adim: { opNo: 20, ad: null }, cikisOpNo: 10 });
    assert.deepEqual(yer([...rota].reverse(), 1, 30), { istasyonId: 2, opNo: 40 });
    assert.deepEqual(yer([a(1, 1), a(2, 1), a(3, 2)], 1, 10), { yok: 'ayni-istasyon', adim: { opNo: 20, ad: null }, cikisOpNo: 10 });
    assert.deepEqual(yer([a(1, 1), a(2, 2), a(3, 1)], 1, 30), { yok: 'son-adim' });
    assert.deepEqual(yer(rota, 1, 10, 30), { istasyonId: 2, opNo: 40 }, 'aynı kart iki adımdan çıkıyorsa ayırt edilemez, son adım sayılır');
  });
  test('başka yerde çıkıp gelen parça burada işlenir, sonraki yer onun ardıdır', () => {
    assert.deepEqual(yer(rota, 1, 20), { istasyonId: 2, opNo: 40 });
    assert.deepEqual(yer([a(1, 1), a(2, 2), a(3, 1), a(4, 1), a(5, null), a(6, 1)], 1, 20), { yok: 'fason', adim: { opNo: 50, ad: null }, cikisOpNo: 40 });
  });
  test('dallı rotada adımın ardı onu öncül gösterendir; öteki dalın adımı sonraki yer olmaz', () => {
    const b = (sira: number, istasyonId: number | null, onculler: number[], ugramaz?: true) => ({ ...a(sira, istasyonId, ugramaz), onculler });
    const iki = [b(1, 1, []), b(2, 1, []), b(3, 2, [10, 20])];
    assert.deepEqual([yer(iki, 1, 10), yer(iki, 1, 20)], [{ istasyonId: 2, opNo: 30 }, { istasyonId: 2, opNo: 30 }]);
    const fasonlu = [b(1, 1, []), b(2, null, []), b(3, 1, [20]), b(4, 2, [10, 30])];
    assert.deepEqual([yer(fasonlu, 1, 10), yer(fasonlu, 1, 20), yer(fasonlu, 1, 30)], [{ istasyonId: 2, opNo: 40 }, { istasyonId: 2, opNo: 40 }, { istasyonId: 2, opNo: 40 }]);
    assert.deepEqual(yer([b(1, 1, []), b(2, 3, [10], true), b(3, null, [20]), b(4, 1, [30])], 1, 10), { yok: 'fason', adim: { opNo: 30, ad: null }, cikisOpNo: 10 });
    assert.deepEqual(yer([b(1, 1, []), b(2, 3, [10]), b(3, 2, [10]), b(4, 1, [20, 30])], 1, 10), { istasyonId: 3, opNo: 20 }, 'iki ardıldan sırası önde olan');
  });
  test('uğramadığı adım atlanır; çıkaran ya da buradan sonra gelen adım yoksa null', () => {
    assert.deepEqual(yer([a(1, 1), a(2, 3, true), a(3, null), a(4, 1)], 1, 10), { yok: 'fason', adim: { opNo: 30, ad: null }, cikisOpNo: 10 });
    assert.deepEqual([yer(rota, 1), yer(rota, 1, 40), yer(rota, 9, 10)], [null, null, null]);
  });
});

describe('4570 teslimsiz üretim etiketi', () => {
  test('T1 etiketsiz kalan sepetteki eksi açık etiketli pay; pay sepeti aşarsa sıfır', () => {
    assert.equal(etiketsizKalan('399.000', '150'), 249000n);
    assert.equal(etiketsizKalan('399', '399'), 0n);
    assert.equal(etiketsizKalan('100', '150'), 0n, 'etiketi fazla: kalan eksiye inmez');
  });
  test('5348: yerinde çıkan parça o anda basılmış en eski etiketten düşer, sığmayan sonrakine geçer; başka işin çıkışı düşmez', () => {
    const e = (an: number, acik: bigint, emirId = 1) => ({ an, acik, emirId });
    const c = (an: number, miktar: bigint, emirId: number | null = 1) => ({ an, miktar, emirId, karsi: 'OP20', donus: false });
    const d = (an: number, miktar: bigint, karsi = 'OP20') => ({ ...c(an, miktar), karsi, donus: true });
    const kalan = (l: Parameters<typeof yerindeCikanlariDus>[0], x: Parameters<typeof yerindeCikanlariDus>[1]) => yerindeCikanlariDus(l, x).map((y) => y.acik);
    assert.deepEqual(kalan([e(10, 7n)], [c(20, 4n)]), [3n]);
    assert.deepEqual(kalan([e(10, 5n), e(11, 2n)], [c(20, 6n)]), [0n, 1n], 'P4, E5');
    assert.deepEqual(kalan([e(10, 5n), e(30, 2n)], [c(20, 6n)]), [0n, 2n], 'E9: sonradan basılan etiket eski çıkışı taşımaz');
    assert.deepEqual(kalan([e(10, 5n)], [c(9, 4n), c(10, 4n)]), [5n], 'P5: önceki ve aynı andaki çıkış');
    assert.deepEqual(kalan([e(10, 5n), e(11, 5n, 2)], [c(20, 4n, 2)]), [5n, 1n], 'P11');
    assert.deepEqual(kalan([e(10, 5n), e(11, 5n, 2)], [c(20, 6n, null)]), [0n, 4n], 'E4: emirsiz çıkış bir kez düşer');
    assert.deepEqual(kalan([e(10, 5n), e(30, 5n)], [c(40, 2n), c(20, 5n)]), [0n, 3n], 'çıkışlar zaman sırasıyla');
    assert.deepEqual(kalan([e(10, 7n)], [c(20, 4n), d(30, 3n)]), [6n], 'P3');
    assert.deepEqual(kalan([e(10, 7n)], [d(15, 3n), c(20, 4n), d(30, 3n, 'hammadde')]), [3n], 'E1: yeni sayılan ve çıkıştan önce gelen payı açmaz');
    assert.deepEqual(kalan([e(10, 7n)], [c(20, 4n), d(30, 6n)]), [7n], 'çıkandan fazla dönen, payı etiketin üstüne çıkarmaz');
    assert.deepEqual(kalan([e(10, 7n)], [c(20, 4n), d(30, 6n), c(40, 7n)]), [0n], 'fazla dönen sonraki çıkışı eksiltmez');
    assert.deepEqual(kalan([e(10, -2n), e(11, 3n)], [c(20, 3n)]), [-2n, 0n], 'payı biten etiket atlanır, sonrakinden fazlası düşmez');
  });

  test('adet: verilmezse kalanın tamamı; kalanı aşan, sıfır ya da kalan yoksa ileti', () => {
    assert.deepEqual(uretimEtiketiAdedi('399', '150', undefined), { miktar: 249000n });
    assert.deepEqual(uretimEtiketiAdedi('399', '150', '100'), { miktar: 100000n });
    assert.deepEqual(uretimEtiketiAdedi('399', '150', '249'), { miktar: 249000n });
    assert.deepEqual(uretimEtiketiAdedi('399', '150', '250'), { hata: 'Bu satırın etiketsiz kalanı 249.' });
    assert.deepEqual(uretimEtiketiAdedi('399', '399', undefined), { hata: 'Bu satırın etiketsiz kalanı 0.' });
  });
  test('T2 teslim açık etiketli paydan önce düşer; eski etiket önce, kalan etiketsiz', () => {
    assert.deepEqual(etiketPayiDagit(100000n, [{ etiketId: 1, acik: 150000n }]), { baglar: [{ etiketId: 1, miktar: 100000n }], etiketsiz: 0n });
    assert.deepEqual(etiketPayiDagit(200000n, [{ etiketId: 1, acik: 150000n }]), { baglar: [{ etiketId: 1, miktar: 150000n }], etiketsiz: 50000n });
    assert.deepEqual(etiketPayiDagit(120000n, [{ etiketId: 7, acik: 100000n }, { etiketId: 3, acik: 50000n }, { etiketId: 5, acik: 0n }]),
      { baglar: [{ etiketId: 3, miktar: 50000n }, { etiketId: 7, miktar: 70000n }], etiketsiz: 0n }, 'kimlik sırası: eski önce; payı biten atlanır');
    assert.deepEqual(etiketPayiDagit(30000n, []), { baglar: [], etiketsiz: 30000n });
  });
});

describe('stok kuralları: terminal üretim girişi', () => {
  const hm = { malzemeNo: 1, miktar: '2.5' };
  const plan = (g: Partial<Parameters<typeof uretimAdimPlani>[0]>) => uretimAdimPlani({
    adet: 1000n, ilkAdim: false, sonAdim: false, statuId: null, oncekiStatuId: null, oncekiCiktili: false, cikti: null, girdiler: [], tasinan: hm, ...g,
  });
  test('ilk ara adım taşınanı çevirir, öteki girdiyi sarf eder; son adım taşınanı düşer ve ürün girer; tek adımlı rotada hepsi sarf', () => {
    assert.deepEqual(plan({ adet: 4000n, ilkAdim: true, statuId: 10, girdiler: [hm, { malzemeNo: 2, miktar: '0.3333' }] }),
      { sarflar: [{ malzemeId: 2, statuId: null, miktar: 1334n, birim: '0.3333' }], cevirme: { malzemeId: 1, kaynakStatuId: null, hedefStatuId: 10, miktar: 10000n }, giris: null });
    assert.deepEqual(plan({ adet: 2000n, sonAdim: true, oncekiStatuId: 20 }),
      { sarflar: [{ malzemeId: 1, statuId: 20, miktar: 5000n, tasinan: true }], cevirme: null, giris: { malzemeId: null, miktar: 2000n } });
    assert.deepEqual(plan({ ilkAdim: true, sonAdim: true, girdiler: [hm] }),
      { sarflar: [{ malzemeId: 1, statuId: null, miktar: 2500n }], cevirme: null, giris: { malzemeId: null, miktar: 1000n } });
    assert.equal(plan({ statuId: 20, oncekiStatuId: 20 }).cevirme, null, 'statü değişmeyen ara adım (ek adım) çevirmez');
  });
  test('5072 yuvarlama payı: ayrı yuvarlananların toplamı eksi tek seferdeki ihtiyaç; birimi üç haneye sığan ya da bilinmeyen kalemde sıfır', () => {
    assert.equal(bolunmePayi('1.6666', [2000n, 2000n, 5000n]), 1n);
    assert.equal(bolunmePayi('1.6666', [9000n]), 0n, 'bölünmemiş işin payı yoktur');
    assert.equal(bolunmePayi('5/3', [25000n, 2000n]), 1n);
    assert.equal(bolunmePayi('1.3333', [1000n, 1000n, 1000n]), 2n);
    assert.deepEqual([bolunmePayi('2.5', [2000n, 7000n]), bolunmePayi('6/3', [1000n, 8000n]), bolunmePayi(undefined, [1000n, 8000n])], [0n, 0n, 0n]);
  });
  test('çıktılı adım taşınanı düşer ve çıktı kartını girer; sonraki adım çıktıyı statüsüzden alır', () => {
    assert.deepEqual(plan({ adet: 2000n, oncekiStatuId: 20, cikti: 9 }),
      { sarflar: [{ malzemeId: 1, statuId: 20, miktar: 5000n, tasinan: true }], cevirme: null, giris: { malzemeId: 9, miktar: 2000n } });
    assert.deepEqual(plan({ ilkAdim: true, cikti: 9, girdiler: [hm] }),
      { sarflar: [{ malzemeId: 1, statuId: null, miktar: 2500n }], cevirme: null, giris: { malzemeId: 9, miktar: 1000n } }, 'ilk adım çıktılıysa taşınan girdi olarak düşülür');
    const ym = { malzemeNo: 9, miktar: '1' };
    assert.deepEqual(plan({ statuId: 40, oncekiStatuId: 30, oncekiCiktili: true, tasinan: ym }).cevirme,
      { malzemeId: 9, kaynakStatuId: null, hedefStatuId: 40, miktar: 1000n, tasinan: true });
    assert.deepEqual(plan({ sonAdim: true, oncekiStatuId: 30, oncekiCiktili: true, tasinan: ym }).sarflar, [{ malzemeId: 9, statuId: null, miktar: 1000n, tasinan: true }]);
  });
  // 1348 a: dallı emirde taşıma kaynağı Reçete ve Rota statü kuralıyla aynıdır.
  const z = (opNo: number, onculOpNolari: number[] | null, ek: Partial<ZincirAdimi> = {}): ZincirAdimi => ({ opNo, dal: null, onculOpNolari, girdiler: [], ...ek });
  const g1 = { malzemeNo: 1, miktar: '0.6' }, g2 = { malzemeNo: 2, miktar: '1' };
  test('1348 a taşıma kaynağı: dal başı kendi girdisi, tek öncül devam, birleştirme; ataya giden öncül sayılmaz; listesiz adım null', () => {
    const dalli = [z(10, [], { dal: 'A', girdiler: [g1] }), z(20, [], { dal: 'B', girdiler: [g2] }), z(30, [10, 20]), z(40, [30, 10])];
    assert.deepEqual(tasimaKaynagi(dalli, 10), { tur: 'ilk', girdi: g1 });
    assert.deepEqual(tasimaKaynagi(dalli, 20), { tur: 'ilk', girdi: g2 });
    assert.deepEqual(tasimaKaynagi(dalli, 30), { tur: 'birlesme', opNolari: [10, 20] });
    assert.deepEqual(tasimaKaynagi(dalli, 40), { tur: 'oncul', opNo: 30 }, 'OP10 OP30\'un atası: tek öncül');
    assert.equal(tasimaKaynagi([z(10, null), z(20, null)], 20), null);
    assert.equal(tasimaKaynagi(dalli, 99), null);
    assert.deepEqual(tasimaKaynagi([z(10, [99, 20]), z(20, [])], 10), { tur: 'ilk', girdi: null }, 'bilinmeyen ve sonraki öncül atlanır');
  });
  test('1532 a: dal adımında parça miktarı reçete miktarının çarpana bölünmüşüdür; bölme çarpımdan sonra, yukarı yuvarlı', () => {
    assert.equal(adetMiktari(20000n, '1'), 20000n);
    assert.equal(adetMiktari(20000n, '1', 2), 10000n);
    assert.equal(adetMiktari(30000n, '1', 3), 10000n, '30 parça x 1/3 tam 10');
    assert.equal(adetMiktari(1000n, '1', 3), 334n, 'tek parça yukarı yuvarlanır');
    // 1554 a: önceki adetle birikimli; parça parça sayım toplu sayıma eşittir, onceki 0 iken eski sonuç.
    assert.deepEqual([0n, 1000n, 2000n].map((o) => adetMiktari(1000n, '1', 3, o)), [334n, 333n, 333n], 'üç tek sayım toplam 1000');
    assert.equal(adetMiktari(3000n, '1', 3, 0n), 1000n);
    assert.equal(adetMiktari(1000n, '0.0004', 1, 0n) + adetMiktari(1000n, '0.0004', 1, 1000n), 1n, 'iki parça 0,8 binde: tek yuvarlama');
    assert.equal(adetMiktari(1000n, '1', 3, -5000n), 334n, 'eksi önceki sıfır sayılır');
    assert.deepEqual([0n, 1000n, 2000n].map((o) => birikimliMiktar(1000n, o, '1', undefined, { pay: 1, payda: 2 })), [500n, 500n, 500n]);
    assert.deepEqual([0n, 1000n, 2000n].map((o) => birikimliMiktar(1000n, o, '1', 3, { pay: 1, payda: 2 })), [167n, 167n, 166n], 'oran ve bölen birlikte: toplam 500');
    assert.deepEqual(dalliAdimPlani({
      adet: 20000n, sonAdim: false, statuId: 20, cikti: null, girdiler: [{ malzemeNo: 2, miktar: '1', bolen: 2 }], tasinan: { malzemeNo: 2, miktar: '1', bolen: 2 }, gelenler: [], kaynak: 'ilk',
    }).cevirme, { malzemeId: 2, kaynakStatuId: null, hedefStatuId: 20, miktar: 10000n });
  });
  test('1476-C düğüm: alt parçadan gelen tek öncül montajdır (birleşme); aynı düğümde devam ve düğümsüz emir değişmez', () => {
    const d = (opNo: number, onculler: number[], dugum: string, ek: Partial<ZincirAdimi> = {}) => z(opNo, onculler, { dugum, ...ek });
    const emir = [d(1010, [], '0.1', { dal: 'K1', girdiler: [g2] }), d(1020, [1010], '0.1', { dal: 'K1' }), d(10, [1020], '0', { girdiler: [g1] }), d(20, [10], '0')];
    assert.deepEqual(tasimaKaynagi(emir, 1010), { tur: 'ilk', girdi: g2 });
    assert.deepEqual(tasimaKaynagi(emir, 1020), { tur: 'oncul', opNo: 1010 });
    assert.deepEqual(tasimaKaynagi(emir, 10), { tur: 'birlesme', opNolari: [1020] }, 'kendi girdisi olsa da alt parçayı tüketir');
    assert.deepEqual(tasimaKaynagi(emir, 20), { tur: 'oncul', opNo: 10 });
    const dugumsuz = emir.map(({ dugum: _d, ...a }) => a);
    assert.deepEqual(tasimaKaynagi(dugumsuz, 10), { tur: 'ilk', girdi: g1 }, 'düğümsüz dallı emirde eski kural');
  });
  test('1348 a çatal: kendi girdisiyle başka dala geçen kendi girdisini taşır; aynı öncülü devralan ikinci dal taşımasızdır', () => {
    const catal = [z(10, [], { girdiler: [g1] }), z(20, [10], { dal: 'A' }), z(30, [10], { dal: 'B', girdiler: [g2] }), z(40, [10], { dal: 'C' }), z(50, [20, 30, 40])];
    assert.deepEqual(tasimaKaynagi(catal, 20), { tur: 'oncul', opNo: 10 });
    assert.deepEqual(tasimaKaynagi(catal, 30), { tur: 'ilk', girdi: g2 });
    assert.deepEqual(tasimaKaynagi(catal, 40), { tur: 'yok' }, 'OP10 parçası bir kez devralınır');
    assert.deepEqual(tasimaKaynagi([z(10, [], { girdiler: [g1] }), z(20, [10], { girdiler: [g2] })], 20), { tur: 'oncul', opNo: 10 }, 'aynı dalda ara girdi taşınanı değiştirmez');
  });
  test('1348 a dallı plan: devam çevirir, birleştirme gelenleri tüketip ürünü adım statüsüne girer, dal başı girdisini çevirir', () => {
    const dp = (g: Partial<Parameters<typeof dalliAdimPlani>[0]>) => dalliAdimPlani({
      adet: 10000n, sonAdim: false, statuId: 30, cikti: null, girdiler: [], tasinan: { malzemeNo: 9, miktar: '1' }, gelenler: [], kaynak: 'birlesme', ...g,
    });
    const gelenler = [{ malzemeId: 1, statuId: 10, miktar: '0.6' }, { malzemeId: 2, statuId: 20, miktar: '1' }];
    assert.deepEqual(dp({ gelenler, girdiler: [{ malzemeNo: 5, miktar: '2' }] }), {
      sarflar: [{ malzemeId: 5, statuId: null, miktar: 20000n }, { malzemeId: 1, statuId: 10, miktar: 6000n, tasinan: true }, { malzemeId: 2, statuId: 20, miktar: 10000n, tasinan: true }],
      cevirme: null, giris: { malzemeId: 9, miktar: 10000n, statuId: 30 },
    });
    assert.deepEqual(dp({ gelenler: [gelenler[0]!, { ...gelenler[1]!, oran: { pay: 2, payda: 1 } }] }).sarflar.map((x) => x.miktar), [6000n, 20000n], '1360: çarpan 2 dal iki parça verir');
    assert.deepEqual(oranliAdet(10000n, { pay: 1, payda: 3 }), 3333n, 'bindelik adet aşağı yuvarlanır');
    assert.deepEqual(gelenOrani({ adetCarpani: null }, {}), { pay: 1, payda: 1 });
    assert.deepEqual(dp({ gelenler, sonAdim: true }).giris, { malzemeId: null, miktar: 10000n }, 'son adım birleştirmesi ürünü statüsüz girer');
    assert.deepEqual(dp({ gelenler, cikti: 7 }).giris, { malzemeId: 7, miktar: 10000n }, 'çıktılı birleştirme çıktıyı girer');
    assert.deepEqual(dp({ kaynak: 'oncul', gelenler: [gelenler[0]!], tasinan: g1 }),
      { sarflar: [], cevirme: { malzemeId: 1, kaynakStatuId: 10, hedefStatuId: 30, miktar: 6000n, tasinan: true }, giris: null });
    assert.deepEqual(dp({ kaynak: 'ilk', tasinan: g2, girdiler: [g2] }),
      { sarflar: [], cevirme: { malzemeId: 2, kaynakStatuId: null, hedefStatuId: 30, miktar: 10000n }, giris: null });
    assert.deepEqual(dp({ kaynak: 'oncul', gelenler: [gelenler[0]!], tasinan: g1, sonAdim: true }),
      { sarflar: [{ malzemeId: 1, statuId: 10, miktar: 6000n, tasinan: true }], cevirme: null, giris: { malzemeId: null, miktar: 10000n } });
  });
  test('kaynaklardan sırayla alınır; yetmezse bulunan kadarı', () => {
    assert.deepEqual(kaynaklardanAl([{ serbest: '1.5' }, { serbest: '0' }, { serbest: '4' }], 3000n).map((x) => x.miktar), [1500n, 1500n]);
    assert.deepEqual(kaynaklardanAl([{ serbest: '1' }], 3000n).map((x) => x.miktar), [1000n]);
    assert.deepEqual([rezerveSiniri(10000n, 0n, 4000n), rezerveSiniri(10000n, 7500n, 4000n), rezerveSiniri(10000n, 12000n, 4000n)], [4000n, 2500n, 0n], 'başka emre ayrılan kullanılmaz');
  });
  test('kart #1289 başlatma eksikleri: istasyonda bir adetlik girdi yoksa eksik; istenecek emrin bütün adedinden istasyondakini çıkarır', () => {
    const girdiler = [{ malzemeNo: 1, miktar: '2.5' }, { malzemeNo: 2, miktar: '0.1' }, { malzemeNo: 2, miktar: '0.1' }, { malzemeNo: 3, miktar: '1' }];
    assert.deepEqual(baslatmaEksikleri(girdiler, new Map([[1, 1000n], [2, 200n]]), 10000n), [{ malzemeId: 1, gereken: 2500n, istasyonda: 1000n, istenecek: 24000n }, { malzemeId: 3, gereken: 1000n, istasyonda: 0n, istenecek: 10000n }]);
    assert.deepEqual(baslatmaEksikleri(girdiler, new Map([[1, 2500n], [2, 200n], [3, 1000n]]), 10000n), [], 'bir adetlik varsa başlar');
    assert.deepEqual(baslatmaEksikleri([], new Map(), 10000n), []);
  });
  test('4675 istasyondanBeklenen: elle verilen sayımın payıyla düşülür; önce ihtiyacın geri kalanı istasyondan, tükenen elle verilen düşülmez', () => {
    const b = (istenen: bigint, elle: bigint, ek: Partial<{ ihtiyac: bigint | null; cekilen: bigint; sayilan: bigint }> = {}) =>
      istasyondanBeklenen(istenen, { elle, ihtiyac: 104000n, cekilen: 0n, ...ek });
    assert.deepEqual([istasyondanBeklenen(1000n, undefined), b(1000n, 0n)], [1000n, 1000n], 'elle verilen yok: bugünkü davranış');
    assert.deepEqual([b(1000n, 104000n), b(104000n, 104000n)], [0n, 0n], 'bütün emir elle verildi: istasyondan beklenmez');
    assert.deepEqual([b(1000n, 50000n), b(104000n, 50000n)], [1000n, 54000n], '50/104: 54 istasyondan beklenir ve ilk parça ondandır');
    assert.equal(b(50000n, 50000n, { cekilen: 54000n, sayilan: 54000n }), 0n, '54 istasyondan sayıldı: kalan 50 elle verilenden');
    assert.equal(b(1000n, 104000n, { cekilen: 0n, sayilan: 104000n }), 1000n, 'elle verilenin hepsi sayıldı: fazlası istasyondan');
    assert.equal(b(5000n, 104000n, { cekilen: 0n, sayilan: 102000n }), 3000n, '2 kaldı: 5 parçanın 3 parçası istasyondan');
    assert.equal(b(1000n, 104000n, { ihtiyac: null }), 1000n, 'ihtiyaç okunamadı: elle verilen düşülmez');
    for (const elle of [0n, 3000n, 10000n, 12000n]) for (let sayilan = 0n; sayilan < 10000n; sayilan += 1000n) {
      const kota = elle >= 10000n ? 0n : 10000n - elle;
      const cekilen = sayilan < kota ? sayilan : kota;
      assert.equal(istasyondanBeklenen(1000n, { elle, ihtiyac: 10000n, cekilen, sayilan }), 1000n - havuzPayi({ q: 1000n, kota, cekilen, elleGecen: elle, sayilanOnce: sayilan }), `elle ${elle}, sayılan ${sayilan}`);
    }
    // İhtiyaçtan fazla verildi ve havuza başka statüden 6 döndü: sayımın kotası eksiye inmez, dönen 6 istasyondan beklenir.
    const fazla = { elle: 12000n, ihtiyac: 10000n, cekilen: -6000n, sayilan: 0n };
    assert.equal(istasyondanBeklenen(10000n, fazla), 10000n - havuzPayi({ q: 10000n, kota: 0n, cekilen: -6000n, elleGecen: 12000n, sayilanOnce: 0n }));
    assert.equal(istasyondanBeklenen(10000n, fazla), 6000n);
  });
  test('4675 statuAkisi: önceki adımın statüsüne net giren ve sonraki adımlara net çıkan; geri çevrilen giriş çekiş, elle verilen çıkış değildir', () => {
    const a = (tur: 'transfer' | 'cikis', kaynakStatuId: number | null, hedefStatuId: number | null, miktar: bigint, elle = false) => ({ tur, kaynakStatuId, hedefStatuId, miktar, elle });
    assert.deepEqual(statuAkisi([a('transfer', null, 10, 8n), a('transfer', 10, null, 2n)], 10), { giren: 6n, cekilen: 0n });
    assert.deepEqual(statuAkisi([a('transfer', null, 10, 8n), a('transfer', 10, 20, 5n), a('transfer', 20, 10, 1n), a('cikis', 10, null, 1n), a('cikis', null, null, 4n, true)], 10), { giren: 8n, cekilen: 5n });
    const v = { elle: 10000n, ihtiyac: 10000n, cekilen: 0n };
    assert.deepEqual([istasyondanBeklenen(1000n, { ...v, giren: 0n }), istasyondanBeklenen(1000n, { ...v, giren: 10000n })], [0n, 1000n], 'statüde duran parça istasyondan beklenir');
  });
  test('4675 başlatma eksikleri: elle verilenin karşıladığı girdi eksik değildir; kısmi verilende ve ihtiyacı okunamayanda eksiktir', () => {
    const girdiler = [{ malzemeNo: 1, miktar: '1' }, { malzemeNo: 2, miktar: '1' }];
    const v = (elle: bigint, ihtiyac: bigint | null = 104000n) => ({ elle, ihtiyac, cekilen: 0n });
    const eksik = (m: ReadonlyMap<number, ReturnType<typeof v>>) => baslatmaEksikleri(girdiler, new Map([[2, 1000n]]), 104000n, undefined, m).map((x) => x.malzemeId);
    assert.deepEqual(eksik(new Map([[1, v(104000n)]])), []);
    assert.deepEqual(eksik(new Map([[1, v(50000n)]])), [1]);
    assert.deepEqual(eksik(new Map([[1, v(104000n, null)]])), [1]);
    assert.deepEqual(eksik(new Map([[2, v(104000n)]])), [1], 'başka malzemenin elle verileni sayılmaz');
  });
  test('başlatma eksiğinde istenecek reçete miktarının dört ondalığıyla hesaplanır, tek adet önce yuvarlanmaz', () => {
    assert.deepEqual(baslatmaEksikleri([{ malzemeNo: 1, miktar: '0.0004' }], new Map(), 1000000n).map((x) => x.istenecek), [400n], '1000 adet x 0,0004 = 0,4');
    assert.deepEqual(baslatmaEksikleri([{ malzemeNo: 1, miktar: '0.0015' }], new Map(), 100000n).map((x) => x.istenecek), [150n], '100 adet x 0,0015 = 0,15');
    assert.deepEqual(baslatmaEksikleri([{ malzemeNo: 1, miktar: '0.0003' }, { malzemeNo: 1, miktar: '0.0003' }], new Map(), 1000000n).map((x) => x.istenecek), [600n], 'önce toplanır');
    assert.deepEqual(baslatmaEksikleri([{ malzemeNo: 1, miktar: '0.0004' }], new Map(), 1500n).map((x) => x.istenecek), [1n], 'stoğun üç ondalığına yukarı');
  });

  test('STK-F1 fason gönderimi eksik mi: beklenenden az taşındıysa eksik; tam ya da fazla taşıma ve sıfır beklenen eksik değil', () => {
    assert.equal(fasonGonderimiEksikMi(9000n, 7000n), true);
    assert.equal(fasonGonderimiEksikMi(9000n, 0n), true);
    assert.equal(fasonGonderimiEksikMi(9000n, 9000n), false);
    assert.equal(fasonGonderimiEksikMi(9000n, 10000n), false);
    assert.equal(fasonGonderimiEksikMi(0n, 0n), false);
  });
});

describe('stok kuralları: parti etiketi emir numarası (borç #419)', () => {
  const emirli = { lotNo: 'L-1', tedarikciPartiNo: null, dokumNo: null, uretimEmriId: 41 };
  test('emir numarası varsa numara yazılır, kimlik yazılmaz', () => {
    assert.equal(partiEtiketi(emirli, 'UE-0041'), 'L-1 · Emir UE-0041');
  });
  test('numara bilinmiyorsa kimlik yedek olarak kalır; numara uydurulmaz', () => {
    assert.equal(partiEtiketi(emirli), 'L-1 · Emir #41');
    assert.equal(partiEtiketi(emirli, null), 'L-1 · Emir #41');
  });
  test('emirsiz partide numara görmezden gelinir', () => {
    assert.equal(partiEtiketi({ ...emirli, uretimEmriId: null, tedarikciPartiNo: 'TP-9' }, 'UE-0041'), 'L-1 · TP-9');
    assert.equal(partiEtiketi(null, 'UE-0041'), null);
  });

  test('235 a: sevk durumu adımlara açılır; havuz ile planlandı aynıdır, atlanan ara durum iki adımdır', () => {
    assert.deepEqual(urunSevkAdimlari('planlandi', 'yolda'), ['yola_cik']);
    assert.deepEqual(urunSevkAdimlari('havuzda', 'tamamlandi'), ['yola_cik', 'teslim']);
    assert.deepEqual(urunSevkAdimlari('tamamlandi', 'havuzda'), ['teslim_geri', 'yola_geri']);
    assert.deepEqual(urunSevkAdimlari('yolda', 'planlandi'), ['yola_geri']);
    assert.deepEqual(urunSevkAdimlari('havuzda', 'planlandi'), []);
  });
  test('1222 a: red parça serbest ve şartlı bitmeden alınmaz; verilen sıra öbürlerinde korunur', () => {
    const b = (partiId: number, kaliteDurumu: 'serbest' | 'sartli' | 'red', miktar: string, konumTuru: 'sevkiyat' | 'raf_gozu' = 'raf_gozu') =>
      ({ konumId: partiId, konumTuru, partiId, statuId: null, kaliteDurumu, miktar, ayrilan: '0' });
    const r = sevkKaynaklariSec([b(1, 'red', '5', 'sevkiyat'), b(2, 'serbest', '3'), b(3, 'sartli', '2')], 6000n);
    assert.deepEqual(r.secim.map((s) => [s.partiId, s.alinan]), [[2, 3000n], [3, 2000n], [1, 1000n]]);
    assert.deepEqual(sevkKaynaklariSec([b(1, 'red', '5', 'sevkiyat'), b(2, 'serbest', '3')], 2000n).secim.map((s) => s.partiId), [2]);
  });
  test('1222 a: açık NCR\'li parti hiç alınmaz, kalitesi ne olursa olsun; miktarı ayrıca döner', () => {
    const b = (partiId: number, kaliteDurumu: 'serbest' | 'red' | 'karar_bekliyor', miktar: string) =>
      ({ konumId: partiId, konumTuru: 'raf_gozu' as const, partiId, statuId: null, kaliteDurumu, miktar, ayrilan: '0' });
    const r = sevkKaynaklariSec([b(1, 'red', '4'), b(2, 'serbest', '3'), b(3, 'serbest', '2'), b(4, 'karar_bekliyor', '1')], 9000n, new Set([1, 3]));
    assert.deepEqual(r.secim.map((s) => s.partiId), [2]);
    assert.deepEqual([r.eksik, r.engelli, r.ncrEngelli], [6000n, 1000n, 6000n]);
    assert.equal(sevkKaynaklariSec([b(2, 'serbest', '3')], 1000n).ncrEngelli, 0n);
  });
  test('5031: fasona ayrılan pay sevke alınmaz, miktarı ayrıca döner', () => {
    const b = (partiId: number, miktar: string, fasonaAyrilan?: bigint) =>
      ({ konumId: partiId, konumTuru: 'sevkiyat' as const, partiId, statuId: null, kaliteDurumu: 'serbest' as const, miktar, ayrilan: '0', ...(fasonaAyrilan === undefined ? {} : { fasonaAyrilan }) });
    const r = sevkKaynaklariSec([b(1, '7', 4000n), b(2, '2', 2000n), b(3, '1')], 5000n);
    assert.deepEqual(r.secim.map((s) => [s.partiId, s.alinan]), [[1, 3000n], [3, 1000n]]);
    assert.deepEqual([r.eksik, r.fasonaAyrilan], [1000n, 6000n]);
  });
  test('5313: sevke uygun lotlar: aynı öncelikteki bütün lotlar sayılır, bekleyen toplam dolunca sonrakine geçilmez; karar bekleyen, karantina, açık NCR ve fasona ayrılan sayılmaz', () => {
    const b = (lotNo: string, miktar: string, ek: { konumTuru?: 'sevkiyat' | 'raf_gozu' | 'karantina'; statuId?: number | null; kaliteDurumu?: 'serbest' | 'sartli' | 'red' | 'karar_bekliyor'; partiId?: number; fasonaAyrilan?: bigint } = {}) =>
      ({ konumId: 1, konumTuru: 'raf_gozu' as const, partiId: 1, statuId: null, kaliteDurumu: 'serbest' as const, miktar, ayrilan: '0', lotNo, ...ek });
    const yok = new Set<number>();
    assert.deepEqual(sevkeUygunLotlar([], 1000n, yok), []);
    assert.deepEqual(sevkeUygunLotlar([b('A', '6'), b('B', '4')], 5000n, yok), ['A', 'B'], 'ilki 5 adede yetse de hangi lotun konacağı bilinmez');
    assert.deepEqual(sevkeUygunLotlar([b('A', '6'), b('A', '4')], 10000n, yok), ['A']);
    const alanda = b('A', '6', { konumTuru: 'sevkiyat' });
    assert.deepEqual(sevkeUygunLotlar([b('B', '4'), alanda], 6000n, yok), ['A'], 'sevkiyat alanındaki bekleyenlerin hepsine yetiyor');
    assert.deepEqual(sevkeUygunLotlar([b('B', '4'), alanda], 10000n, yok), ['A', 'B'], 'iki sevk 6 ve 4 bekliyor: biri B alır');
    assert.deepEqual(sevkeUygunLotlar([b('B', '4', { statuId: 3 }), b('A', '6')], 6000n, yok), ['A'], 'son hâldeki parça önce çıkar');
    assert.deepEqual(sevkeUygunLotlar([b('B', '4', { statuId: 3 }), b('A', '6')], null, yok), ['A', 'B'], 'adedi bilinmeyen sevkte hepsi');
    assert.deepEqual(sevkeUygunLotlar([b('A', '6'), b('K', '4', { kaliteDurumu: 'karar_bekliyor' }), b('Q', '4', { konumTuru: 'karantina' }), b('N', '4', { partiId: 9 })], 10000n, new Set([9])), ['A']);
    assert.deepEqual(sevkeUygunLotlar([b('A', '6', { kaliteDurumu: 'sartli' })], 1000n, yok), ['A']);
    assert.deepEqual(sevkeUygunLotlar([b('A', '4', { konumTuru: 'sevkiyat', fasonaAyrilan: 4000n }), b('B', '4')], 4000n, yok), ['B'], 'alandakinin hepsi fasona gidecek');
  });
  test('5313: red lot serbest yetiyorsa sayılmaz; yetmiyorsa öteki lot tek başına yazılmasın diye sayılır; yalnız red kaldıysa liste boştur', () => {
    const b = (lotNo: string, miktar: string, kaliteDurumu: 'serbest' | 'red') => ({ konumId: 1, konumTuru: 'raf_gozu' as const, partiId: 1, statuId: null, kaliteDurumu, miktar, ayrilan: '0', lotNo });
    const stok = [b('R', '4', 'red'), b('A', '6', 'serbest')];
    assert.deepEqual(sevkeUygunLotlar(stok, 6000n, new Set()), ['A']);
    assert.deepEqual(sevkeUygunLotlar(stok, 7000n, new Set()), ['A', 'R']);
    assert.deepEqual(sevkeUygunLotlar([stok[0]!], 1000n, new Set()), []);
  });
  test('5031: fasona gidecek pay önce adımın yerinden, sonra alandan, sonra depodan ayrılır; bitmiş ürün paydan düşer', () => {
    const y = (sira: 0 | 1 | 2 | null, serbest: bigint, kaliteDurumu: 'serbest' | 'sartli' | 'red' = 'serbest', konumTuru: 'sevkiyat' | 'karantina' = 'sevkiyat', kendi = true) => ({ kendi, sira, serbest, kaliteDurumu, konumTuru });
    const pay = (l: readonly ReturnType<typeof y>[], gidecek: bigint, biten: bigint | null = null) => fasonaAyir(l, gidecek, biten).map((x) => [x.satir.sira, x.miktar]);
    assert.deepEqual(pay([y(2, 5000n), y(1, 3000n), y(0, 2000n)], 6000n), [[0, 2000n], [1, 3000n], [2, 1000n]]);
    assert.deepEqual(pay([y(1, 7000n)], 4000n, 3000n), [[1, 4000n]]);
    assert.deepEqual(pay([y(1, 3000n)], 4000n, 3000n), [], 'alandaki yalnız bitmiş ürünse pay yoktur');
    assert.deepEqual(pay([y(1, 4000n), y(null, 3000n)], 4000n, 3000n), [[1, 4000n]], 'bitmiş ürün başka yerdeyse alandaki paydır');
    assert.deepEqual(pay([y(1, 2000n, 'red'), y(1, 2000n, 'serbest', 'karantina'), y(1, -1000n), y(1, 1000n, 'sartli')], 9000n), [[1, 1000n]]);
    assert.deepEqual(pay([y(1, 2000n)], 0n), []);
    assert.deepEqual(pay([y(0, 1000n, 'serbest', 'sevkiyat', false), y(1, 3000n)], 3000n), [[1, 3000n]], 'işin kendi parçası üst işten artandan önce ayrılır');
  });
  test('sevk adedi dört haneli ondalıktan binde çevrilir; binde sığmayan kesir reddedilir', () => {
    assert.deepEqual([sevkAdediBinde('6.0000'), sevkAdediBinde('2'), sevkAdediBinde('1.2500'), sevkAdediBinde('1.0005'), sevkAdediBinde('x')], [6000n, 2000n, 1250n, null, null]);
  });
  test('denetim #1: elle sarf, sayımın ihtiyacı aşan kısmından mahsup edilir; elle sarf yoksa ya da ihtiyaç bilinmiyorsa mahsup yok', () => {
    const m = (istenen: bigint, elle: bigint, net: bigint, ihtiyac: bigint | null) => elleSarfMahsubu({ istenen, elle, net, ihtiyac });
    assert.deepEqual([m(10n, 10n, 10n, 10n), m(10n, 4n, 4n, 10n), m(6n, 4n, 4n, 10n), m(4n, 4n, 10n, 10n), m(10n, 0n, 0n, 10n), m(10n, 10n, 10n, null), m(4n, 10n, 14n, 10n)],
      [10n, 4n, 0n, 4n, 0n, 0n, 4n]);
  });
  test('denetim #16: yalnız kaliteyi değiştiren hareket kalite kararıdır; kaliteyle çıkış ve aynı kalitede taşıma değildir', () => {
    const k = (kaynakKaliteDurumu: 'serbest' | 'red' | null, hedefKaliteDurumu: 'serbest' | 'red' | null) => kaliteKarariHareketiMi({ kaynakKaliteDurumu, hedefKaliteDurumu });
    assert.deepEqual([k('serbest', 'red'), k('red', null), k('red', 'red'), k(null, 'serbest')], [true, false, false, false]);
  });
  test('denetim #15: karantinadan yalnız hurdaya taşıma ve fire çıkışı; başka konumdan her şey serbest', () => {
    const e = (kaynak: 'karantina' | 'raf_gozu', g: { cikisNedeni: string } | { hedefTuru: 'hurda' | 'kabul' | 'karantina' }) => karantinaEngeli(kaynak, g) === null;
    assert.deepEqual([e('karantina', { hedefTuru: 'hurda' }), e('karantina', { cikisNedeni: 'fire' }), e('karantina', { hedefTuru: 'kabul' }), e('karantina', { cikisNedeni: 'sevk' }),
      e('raf_gozu', { hedefTuru: 'karantina' }), e('raf_gozu', { cikisNedeni: 'diger' })], [true, true, false, false, true, true]);
  });
  test('1205: fason dönüşü yalnız karantina konumuna girer; kabul, raf ve istasyon reddedilir', () => {
    assert.equal(fasonDonusKonumuEngeli('karantina'), null);
    for (const tur of ['kabul', 'raf_gozu', 'istasyon', 'depo_zemini'] as const) assert.equal(fasonDonusKonumuEngeli(tur), FASON_DONUS_KARANTINA, tur);
  });

  test('STK-T8 kişi kodu: biçim çözülür, büyük-küçük harf imzayı bozmaz; süre geçen ya da imzası tutmayan reddedilir', () => {
    const govde = kisiKoduGovdesi(42, 1_800_000_000);
    assert.equal(govde, 'KSI-42-TRO8W0');
    const imza = 'ab'.repeat(16);
    assert.deepEqual(kisiKoduAyristir(` ${govde}-${imza.toUpperCase()} `), { govde, kisiId: 42, sonSn: 1_800_000_000, imza });
    for (const k of ['KSI-42-TRO8W0', `KSI-x-TRCU80-${imza}`, `KSI-42-TRO8W0-${imza}0`, `LOC-42-TRCU80-${imza}`]) assert.equal(kisiKoduAyristir(k), null, k);
    assert.equal(kisiKoduEngeli(100, 100, true), null, 'son saniyede geçerli');
    assert.match(kisiKoduEngeli(99, 100, true)!, /süresi geçti/);
    assert.match(kisiKoduEngeli(200, 100, false)!, /geçersiz/);
    assert.match(kisiKoduEngeli(101 + KISI_KODU_SURESI_SN, 100, true)!, /geçersiz/, 'süreden uzun ileri tarihli kod');
  });
});

describe('DEP-64 katalog etiketi', () => {
  test('MK önekinden stok kodu büyük harfle çıkar; önek yoksa, gövde boşsa ya da boşluk içeriyorsa null', () => {
    assert.equal(katalogEtiketiStokKodu('MK:HM-ABC-00001'), 'HM-ABC-00001');
    assert.equal(katalogEtiketiStokKodu(' mk : hm-abc-00001 '), 'HM-ABC-00001');
    for (const ham of ['MK:', 'MK: ', 'MLZ:12', 'HM-ABC-00001', 'MK:A B', 'XMK:HM-1']) assert.equal(katalogEtiketiStokKodu(ham), null, ham);
  });
});

describe('DEP-55 geri düşme kodları', () => {
  test('konum kodu büyük harfe çevrilir, eski LOC öneki atılır; kart no düz sayı ya da MLZ önekli sayıdır', () => {
    assert.deepEqual(geriDusmeKodlari(' a-01-01 '), { konumKodu: 'A-01-01', kartNo: null });
    assert.deepEqual(geriDusmeKodlari('loc-kabul'), { konumKodu: 'KABUL', kartNo: null });
    assert.deepEqual(geriDusmeKodlari('LOC: A-02'), { konumKodu: 'A-02', kartNo: null });
    assert.deepEqual(geriDusmeKodlari('42'), { konumKodu: '42', kartNo: 42 });
    assert.deepEqual(geriDusmeKodlari('mlz-000017'), { konumKodu: 'MLZ-000017', kartNo: 17 });
  });
  test('on haneli sayı, boşluklu ya da harf karışık kod kart no değildir', () => {
    for (const ham of ['1234567890', '12 34', 'MLZ-12A', 'MK:HM-1', '']) assert.equal(geriDusmeKodlari(ham).kartNo, null, ham);
  });
  test('soru 98 a: mamul ve yarı mamul elle sevk çıkışıyla düşülmez; emirsiz malzeme ve öteki nedenler değişmez', () => {
    for (const tur of ['mamul', 'yarimamul']) assert.match(sevkCikisEngeli(tur, 'sevk') ?? '', /sevkiyat işini/, tur);
    for (const tur of ['hammadde', 'ticari_mal', 'sarf']) assert.equal(sevkCikisEngeli(tur, 'sevk'), null, tur);
    for (const neden of ['fire', 'numune', 'uretime_sarf', 'diger']) assert.equal(sevkCikisEngeli('mamul', neden), null, neden);
  });

  test('soru 96: istasyondan istek istasyona gider; okutarak yalnız serbest ve aynı emrin ya da emirsiz partisi alınır; itiraz süresi', () => {
    assert.match(istasyondanIstekEngeli(3, null) ?? '', /teslim yerini/);
    assert.match(istasyondanIstekEngeli(3, 3) ?? '', /zaten bu istasyonda/);
    assert.equal(istasyondanIstekEngeli(3, 4), null);
    const s = { kalite: 'serbest' as const, partiEmriId: null, uretimEmriId: null, kaynakIstasyonId: 1, hedefIstasyonId: 2 };
    assert.equal(okutarakAlmaEngeli(s), null);
    assert.match(okutarakAlmaEngeli({ ...s, hedefIstasyonId: 1 }) ?? '', /zaten/);
    for (const kalite of ['karar_bekliyor', 'red', 'sartli'] as const) assert.match(okutarakAlmaEngeli({ ...s, kalite }) ?? '', /Kalite/, kalite);
    assert.match(okutarakAlmaEngeli({ ...s, partiEmriId: 7 }) ?? '', /başka bir emrin/);
    assert.match(okutarakAlmaEngeli({ ...s, partiEmriId: 7, uretimEmriId: 8 }) ?? '', /başka bir emrin/);
    assert.equal(okutarakAlmaEngeli({ ...s, partiEmriId: 7, uretimEmriId: 7 }), null);
    const an = Date.parse('2026-10-22T08:00:00Z'), gunSonu = Date.parse('2026-10-22T21:00:00Z');
    assert.equal(itirazSonu(an, '2026-10-22T14:30:00Z', gunSonu), '2026-10-22T14:30:00.000Z', 'vardiya bitişi');
    assert.equal(itirazSonu(an, '2026-10-22T07:00:00Z', gunSonu), '2026-10-22T21:00:00.000Z', 'vardiya bittiyse gün sonu');
    assert.equal(itirazSonu(an, null, gunSonu), '2026-10-22T21:00:00.000Z', 'takvim yoksa gün sonu');
  });
  test('soru 104 a: satın alma kabulü sipariş satırı ister; sipariş satırı yalnız satın almada', () => {
    assert.match(siparisBagiEngeli('satin_alma', null) ?? '', /"diğer" türüyle/);
    assert.equal(siparisBagiEngeli('satin_alma', 5), null);
    // 4560 D3: fason işinden dönüş siparişsiz yazılır (bağ bekler); fasonsuz satın alma yine sipariş ister.
    assert.equal(siparisBagiEngeli('satin_alma', null, true), null);
    assert.match(siparisBagiEngeli('diger', null, true) ?? '', /yalnız satın alma/);
    assert.match(siparisBagiEngeli('satin_alma', null, false) ?? '', /"diğer" türüyle/);
    assert.equal(siparisBagiEngeli('diger', null), null);
    assert.equal(siparisBagiEngeli('iade', null), null);
    assert.match(siparisBagiEngeli('diger', 5) ?? '', /yalnız satın alma/);
    // 4731: firmada bekleyen emirsiz gönderimin dönüşü de siparişsiz yazılır.
    assert.equal(siparisBagiEngeli('satin_alma', null, false, true), null);
  });
  test('4731: fason konumundan kayıtlı gönderimin parçası eksilmez, kayıtsız fazlası eksilir; kaydı olmayan yer serbesttir', () => {
    assert.equal(kayitliFasonEngeli(15000n, 5000n, 10000n), null);
    assert.equal(kayitliFasonEngeli(15000n, 5001n, 10000n), FASONDA_KAYITLI);
    assert.equal(kayitliFasonEngeli(5000n, 9000n, 0n), null, 'kayıt yokken eksiye onay bugünkü gibi kalır');
  });
  test('4731: karışık kaliteden dönen miktar en sıkı kaliteden başlar; eldeki yetmezse dağıtılmaz', () => {
    const l = [{ kaliteDurumu: 'serbest', miktar: '6' }, { kaliteDurumu: 'sartli', miktar: '1.5' }, { kaliteDurumu: 'red', miktar: '2' }, { kaliteDurumu: 'karar_bekliyor', miktar: '1' }] as const;
    const dagit = (m: bigint) => { const p = kaliteyeDagit(l, m); return p === null ? null : kaliteDokumu(p); };
    assert.deepEqual([dagit(1000n), dagit(4000n), dagit(10_500n), dagit(10_501n), kaliteyeDagit([], 1n)],
      ['1 red', '2 red, 1 karar bekliyor, 1 şartlı', '2 red, 1 karar bekliyor, 1.5 şartlı, 6 serbest', null, null]);
  });
  test('4731: gönderimin, geri almasının ve firmada hurdanın hareketi tanınır; emirli fason çıkışı ve elle yazılmış not tanınmaz', () => {
    const mi = (akis: string | null, aciklama: string | null) => emirsizFasonHareketiMi({ akis, aciklama });
    assert.deepEqual([mi('fason', emirsizFasonAciklamasi(7)), mi('fason', 'Depo çıkışı geri alındı · kalem 7 · emirsiz fason'), mi('fason', emirsizHurdaAciklamasi(7, 'ORN')), mi('fason', 'Firmada hurda geri alındı · kalem 7')], [true, true, true, true]);
    assert.deepEqual([mi('fason', 'Depo çıkışı · kalem 7'), mi(null, emirsizFasonAciklamasi(7)), mi('fason', null)], [false, false, false]);
    assert.equal(emirsizHurdaAciklamasi(7, 'x'.repeat(300)).length, 200);
  });
  test('614 1a tek kart: refakat kartında gelen teslim önce alınır, malzeme kapsamdaki istasyondaysa iş açılır, yoksa teslim edilir', () => {
    const kapsam = new Set([7]);
    const bos = new Set<number>();
    assert.equal(refakatAnaEylemi({ gelenSayisi: 1, kartAcik: true, satirIstasyonlari: [7], kapsamdakiIstasyonlar: kapsam, baslamisIstasyonlar: bos }), 'teslim-al');
    assert.equal(refakatAnaEylemi({ gelenSayisi: 0, kartAcik: true, satirIstasyonlari: [null, 7], kapsamdakiIstasyonlar: kapsam, baslamisIstasyonlar: bos }), 'isi-ac');
    assert.equal(refakatAnaEylemi({ gelenSayisi: 0, kartAcik: true, satirIstasyonlari: [null, 8], kapsamdakiIstasyonlar: kapsam, baslamisIstasyonlar: bos }), 'teslim-et', 'başka istasyondaki malzeme');
    assert.equal(refakatAnaEylemi({ gelenSayisi: 0, kartAcik: false, satirIstasyonlari: [7], kapsamdakiIstasyonlar: kapsam, baslamisIstasyonlar: bos }), 'teslim-et', 'iptal kart iş açmaz');
    assert.equal(refakatAnaEylemi({ gelenSayisi: 0, kartAcik: true, satirIstasyonlari: [], kapsamdakiIstasyonlar: kapsam, baslamisIstasyonlar: bos }), 'teslim-et');
  });
  test('4704 kart okutma ekranının adımı: etiketin adımı, gelen, açık işi, atandığı, parçanın durduğu istasyon sırasıyla', () => {
    const adim = (isEmriId: number, istasyon: number | null, durum = 'bekliyor', baslatilabilir = false) => ({ isEmriId, istasyon: istasyon === null ? null : { id: istasyon }, durum, baslatilabilir });
    const g = { etiketAdimi: null, kapsam: new Set([5, 6]), sinirsiz: false, gelenIstasyonlari: [], acikIstasyon: null, atananlar: [], parcaIstasyonlari: [] };
    const rota = [adim(1, 5, 'tamam'), adim(2, 6, 'bekliyor', true), adim(3, 7), adim(4, null)];
    assert.deepEqual(kartHedefAdimlari({ ...g, adimlar: rota }), [2]);
    assert.deepEqual(kartHedefAdimlari({ ...g, adimlar: rota, acikIstasyon: 5 }), [1], 'bulunduğu istasyonun adımı bittiyse de o');
    assert.deepEqual(kartHedefAdimlari({ ...g, adimlar: rota, acikIstasyon: 5, gelenIstasyonlari: [6] }), [2], 'kartla gelen teslim bulunduğundan önce');
    assert.deepEqual(kartHedefAdimlari({ ...g, adimlar: rota, acikIstasyon: 9, parcaIstasyonlari: [null, 5] }), [1], 'emrin adımı olmayan yer atlanır');
    assert.deepEqual(kartHedefAdimlari({ ...g, adimlar: rota, acikIstasyon: 9, atananlar: [5], parcaIstasyonlari: [6] }), [1], 'açık işi başka emirdeyse atandığı istasyon');
    assert.deepEqual(kartHedefAdimlari({ ...g, adimlar: rota, etiketAdimi: 1, acikIstasyon: 6 }), [1], 'etiketin kendi adımı en önce');
    assert.deepEqual(kartHedefAdimlari({ ...g, adimlar: rota, etiketAdimi: 3, acikIstasyon: 6 }), [2], 'etiketin adımı kapsam dışında');
    assert.deepEqual(kartHedefAdimlari({ ...g, adimlar: rota, kapsam: new Set([8]), acikIstasyon: 6 }), [], 'emrin adımı kapsamda değil');
  });
  test('4704 aynı istasyonda: çalışan tek başına; yoksa başlatılabilirlerin hepsi; yoksa bitmemiş ilk, hepsi bittiyse sonuncu; sınırsız kapsam istasyon sayılmaz', () => {
    const adim = (isEmriId: number, durum: string, baslatilabilir: boolean) => ({ isEmriId, istasyon: { id: 5 }, durum, baslatilabilir });
    const sec = (adimlar: ReturnType<typeof adim>[], sinirsiz = false) =>
      kartHedefAdimlari({ adimlar, etiketAdimi: null, kapsam: new Set([5]), sinirsiz, gelenIstasyonlari: [], acikIstasyon: null, atananlar: [], parcaIstasyonlari: [] });
    assert.deepEqual(sec([adim(1, 'bekliyor', true), adim(2, 'calisiyor', false)]), [2]);
    assert.deepEqual(sec([adim(1, 'tamam', false), adim(2, 'bekliyor', true), adim(3, 'bekliyor', true)]), [2, 3]);
    assert.deepEqual(sec([adim(1, 'tamam', false), adim(2, 'bekliyor', false), adim(3, 'bekliyor', false)]), [2]);
    assert.deepEqual(sec([adim(1, 'tamam', false), adim(2, 'tamam', false)]), [2]);
    assert.deepEqual(sec([adim(1, 'bekliyor', true)], true), [], 'depocu ve yönetici: her emir kendi işi olmaz');
  });
  test('4404 malzeme etiketi okutma: yoldakini alan alır, gönderen ve alamayan bilgi görür; kapanmış etiket eskidir', () => {
    assert.equal(teslimOkutEylemi({ durum: 'yolda', gonderenBenim: false, alabilir: true }), 'teslim-al');
    assert.equal(teslimOkutEylemi({ durum: 'yolda', gonderenBenim: true, alabilir: true }), 'teslim-al', '4748 a');
    assert.equal(teslimOkutEylemi({ durum: 'yolda', gonderenBenim: true, alabilir: false }), 'gonderdin');
    // 4475 D4: alınmış etiket alan istasyonda refakat kartı gibi işi açar (başlatmaz); ilerlemiş parçada ve kapsam dışında eski.
    const alinmis = { durum: 'teslim' as const, gonderenBenim: false, alabilir: false, burada: true, sonrakiVar: false };
    assert.equal(teslimOkutEylemi({ ...alinmis, adimDurumu: 'bekliyor' }), 'isi-ac');
    assert.equal(teslimOkutEylemi({ ...alinmis, adimDurumu: 'calisiyor' }), 'ise-git');
    assert.equal(teslimOkutEylemi({ ...alinmis, adimDurumu: 'tamam' }), 'kapandi');
    assert.equal(teslimOkutEylemi({ ...alinmis, adimDurumu: null }), 'kapandi', 'emirsiz ya da adımı bulunmayan etiket');
    assert.equal(teslimOkutEylemi({ ...alinmis, adimDurumu: 'bekliyor', sonrakiVar: true }), 'kapandi');
    assert.equal(teslimOkutEylemi({ ...alinmis, adimDurumu: 'bekliyor', burada: false }), 'kapandi');
    assert.equal(teslimOkutEylemi({ ...alinmis, durum: 'red', adimDurumu: 'bekliyor' }), 'kapandi');
    const adimlar = [
      { isEmriId: 1, opNo: 10, istasyonId: 5, durum: 'tamam' }, { isEmriId: 2, opNo: 20, istasyonId: 5, durum: 'bekliyor' },
      { isEmriId: 3, opNo: 30, istasyonId: 6, durum: 'iptal' }, { isEmriId: 4, opNo: 40, istasyonId: 5, durum: 'bekliyor' },
    ];
    assert.equal(teslimHedefAdimi(adimlar, 4)?.opNo, 40, 'kayıttaki adım');
    assert.equal(teslimHedefAdimi(adimlar, null), null, '4666: kayıtta adım yoksa tahmin edilmez');
    assert.equal(teslimHedefAdimi(adimlar, 99), null);
    // 4666: adıma bağlanmamış alınmış teslim parça ilerlemediyse "bekliyor"dur (iş açılmaz), eski etiket değil.
    assert.equal(teslimOkutEylemi({ ...alinmis, adimDurumu: null, siradakiVar: true }), 'bekliyor');
    assert.equal(teslimOkutEylemi({ ...alinmis, burada: false, adimDurumu: null, siradakiVar: true }), 'bekliyor');
    assert.equal(teslimOkutEylemi({ ...alinmis, adimDurumu: null, siradakiVar: true, sonrakiVar: true }), 'kapandi', 'parça ilerledi');
    assert.equal(teslimOkutEylemi({ durum: 'yolda', gonderenBenim: false, alabilir: false }), 'yolda');
    for (const durum of ['teslim', 'red', 'iptal'] as const) {
      assert.equal(teslimOkutEylemi({ durum, gonderenBenim: false, alabilir: true }), 'kapandi', durum);
      assert.equal(teslimOkutEylemi({ durum, gonderenBenim: true, alabilir: false }), 'kapandi', durum);
    }
  });
  test('4404 D5 malzeme etiketiyle başlatma (Risk k3): alınmış, bu istasyona gelmiş, bu ya da yakın emrin etiketi', () => {
    const g = { durum: 'teslim' as const, hedefIstasyonId: 7, hedefAd: 'Örnek torna', istasyonId: 7, teslimEmriId: 5, uretimEmriId: 5, yakinEmirler: [] };
    assert.equal(teslimBaslatmaEngeli(g), null);
    assert.match(teslimBaslatmaEngeli({ ...g, durum: 'yolda' })!, /önce teslim alın/);
    for (const durum of ['red', 'iptal'] as const) assert.match(teslimBaslatmaEngeli({ ...g, durum })!, /kapandı/, durum);
    assert.match(teslimBaslatmaEngeli({ ...g, istasyonId: 8 })!, /Örnek torna için/);
    assert.match(teslimBaslatmaEngeli({ ...g, hedefIstasyonId: null, hedefAd: null })!, /başka bir yer için/, 'depoya giden etiket');
    assert.match(teslimBaslatmaEngeli({ ...g, teslimEmriId: 6 })!, /bu iş emrinin değil/);
    assert.match(teslimBaslatmaEngeli({ ...g, teslimEmriId: null })!, /bu iş emrinin değil/, 'emirsiz teslim');
    assert.equal(teslimBaslatmaEngeli({ ...g, teslimEmriId: 6, yakinEmirler: [6] }), null, 'yakın emir (üst ya da alt)');
  });
  test('4404 D5 etiketten refakat kartı: parti eşleşen kart; yoksa tek lot kartı; birden çoksa uydurulmaz; lot kartı yoksa istisna kartı', () => {
    const k = (id: number, partiId: number | null) => ({ id, partiId });
    assert.deepEqual(teslimdenKart(30, [k(1, 20), k(2, 30)]), { id: 2 });
    assert.deepEqual(teslimdenKart(99, [k(1, 20)]), { id: 1 }, 'üretim partisiyle gelen parça emrin tek kartına');
    assert.deepEqual(teslimdenKart(null, [k(1, 20), k(3, null)]), { id: 1 }, 'lot kartı istisnadan önce');
    assert.equal(teslimdenKart(99, [k(1, 20), k(2, 30)]), 'birden');
    assert.equal(teslimdenKart(null, [k(1, 20), k(2, 30)]), 'birden');
    assert.deepEqual(teslimdenKart(99, [k(3, null)]), { id: 3 }, 'istisna kartı');
    assert.equal(teslimdenKart(99, []), null);
    // 4706: üretim lotunun etiketi lotun kendi partisini taşır; iki lotlu emirde kart ondan bilinir.
    assert.deepEqual(teslimdenKart(99, [k(1, 20), k(2, 30)], 2), { id: 2 });
    assert.equal(teslimdenKart(99, [k(1, 20), k(2, 30)], 7), 'birden', 'başka emrin kartı seçilmez');
  });
  test('3744 başlamış adımda refakat kartı işi yeniden açmaz, işe götürür; gelen teslim yine önce gelir', () => {
    const kapsam = new Set([7, 9]);
    assert.equal(refakatAnaEylemi({ gelenSayisi: 0, kartAcik: true, satirIstasyonlari: [7], kapsamdakiIstasyonlar: kapsam, baslamisIstasyonlar: new Set([7]) }), 'ise-git');
    assert.equal(refakatAnaEylemi({ gelenSayisi: 0, kartAcik: true, satirIstasyonlari: [7], kapsamdakiIstasyonlar: kapsam, baslamisIstasyonlar: new Set([9]) }), 'isi-ac', 'başka istasyondaki başlamış adım bu işi başlamış saymaz');
    assert.equal(refakatAnaEylemi({ gelenSayisi: 2, kartAcik: true, satirIstasyonlari: [7], kapsamdakiIstasyonlar: kapsam, baslamisIstasyonlar: new Set([7]) }), 'teslim-al');
    assert.equal(refakatAnaEylemi({ gelenSayisi: 0, kartAcik: false, satirIstasyonlari: [7], kapsamdakiIstasyonlar: kapsam, baslamisIstasyonlar: new Set([7]) }), 'teslim-et', 'iptal kart');
    assert.equal(refakatAnaEylemi({ gelenSayisi: 0, kartAcik: true, satirIstasyonlari: [8], kapsamdakiIstasyonlar: kapsam, baslamisIstasyonlar: new Set([8]) }), 'teslim-et', 'kapsam dışı başlamış adım');
  });
  test('kart #123 refakat partisi: etiket emir no ve sıradır; üretim lotu kart açmaz; teslimli ya da iptal kart iptal edilmez; kartla çelişen teslim reddedilir', () => {
    assert.equal(refakatEtiketi('UE-000120', 120, 2), 'UE-000120-P2');
    assert.equal(refakatEtiketi(null, 120, 1), 'Emir #120-P1');
    assert.equal(refakatLotEngeli({ uretimEmriId: null }), null);
    assert.match(refakatLotEngeli({ uretimEmriId: 5 }) ?? '', /üretim emrinin çıktısı/);
    assert.equal(refakatIptalEngeli({ durum: 'acik', verilen: '0' }), null);
    assert.match(refakatIptalEngeli({ durum: 'acik', verilen: '0.5' }) ?? '', /teslim yapıldı/);
    assert.match(refakatIptalEngeli({ durum: 'iptal', verilen: '0' }) ?? '', /zaten iptal/);
    const r = { durum: 'acik' as const, malzemeId: 7, partiId: 40, uretimEmriId: 3 };
    assert.equal(refakatTeslimEngeli(r, { malzemeId: 7, partiId: undefined, uretimEmriId: null }), null);
    assert.equal(refakatTeslimEngeli(r, { malzemeId: 7, partiId: 40, uretimEmriId: 3 }), null);
    assert.match(refakatTeslimEngeli(r, { malzemeId: 8, partiId: null, uretimEmriId: null }) ?? '', /Malzeme/);
    assert.match(refakatTeslimEngeli(r, { malzemeId: 7, partiId: 41, uretimEmriId: null }) ?? '', /Lot/);
    assert.match(refakatTeslimEngeli(r, { malzemeId: 7, partiId: 40, uretimEmriId: 4 }) ?? '', /Emir/);
    assert.match(refakatTeslimEngeli({ ...r, durum: 'iptal' }, { malzemeId: 7, partiId: 40, uretimEmriId: 3 }) ?? '', /iptal/);
  });
  test('kart #126 sayım partiye: kart emrin ve açık olmalı; kartla üretim sayıldıysa kart iptal edilmez', () => {
    assert.equal(refakatSayimEngeli({ durum: 'acik', uretimEmriId: 3 }, 3), null);
    assert.match(refakatSayimEngeli(null, 3) ?? '', /bulunamadı/);
    assert.match(refakatSayimEngeli({ durum: 'acik', uretimEmriId: 4 }, 3) ?? '', /başka bir emrin/);
    assert.match(refakatSayimEngeli({ durum: 'iptal', uretimEmriId: 3 }, 3) ?? '', /iptal/);
    assert.match(refakatIptalEngeli({ durum: 'acik', verilen: '0' }, true) ?? '', /üretim sayıldı/);
    assert.equal(refakatIptalEngeli({ durum: 'acik', verilen: '0' }, false), null);
  });
  test('kart #126 alt parti kartı: kol üst kartla sayamaz; kol kartı yalnız kartın emrinin açık koluna, açık ve birleşmemiş karttan açılır', () => {
    assert.match(refakatSayimEngeli({ durum: 'acik', uretimEmriId: 4 }, 3, 4) ?? '', /üst partinin/);
    assert.match(refakatSayimEngeli({ durum: 'acik', uretimEmriId: 5 }, 3, 4) ?? '', /başka bir emrin/);
    const ust = { durum: 'acik' as const, uretimEmriId: 4, birlestigiRefakatPartisiId: null };
    const kol = { ustEmirId: 4, durum: 'planli', emirNo: 'UE-000004/1' };
    assert.equal(refakatKolEngeli(ust, kol), null);
    assert.match(refakatKolEngeli({ ...ust, durum: 'iptal' }, kol) ?? '', /iptal/);
    assert.match(refakatKolEngeli({ ...ust, birlestigiRefakatPartisiId: 9 }, kol) ?? '', /birleşti/);
    assert.match(refakatKolEngeli(ust, { ...kol, ustEmirId: 7 }) ?? '', /alt parti değil/);
    assert.match(refakatKolEngeli(ust, { ...kol, ustEmirId: null }) ?? '', /alt parti değil/);
    assert.match(refakatKolEngeli(ust, { ...kol, durum: 'bitti' }) ?? '', /bitti/);
  });
  test('kart #154 istisna kartı: lotsuz kartla teslim olmaz; yalnız açık, birleşmemiş, lotsuz kart aynı sürümle mal kabul lotuna bağlanır', () => {
    const r = { durum: 'acik' as const, malzemeId: 7, partiId: null, uretimEmriId: 3, birlestigiRefakatPartisiId: null, surum: 2 };
    assert.match(refakatTeslimEngeli(r, { malzemeId: 7, partiId: undefined, uretimEmriId: null }) ?? '', /lot bekliyor/);
    const lot = { uretimEmriId: null, malzemeId: 7 };
    assert.equal(refakatBaglamaEngeli(r, lot, 2), null);
    assert.match(refakatBaglamaEngeli({ ...r, durum: 'iptal' }, lot, 2) ?? '', /iptal/);
    assert.match(refakatBaglamaEngeli({ ...r, birlestigiRefakatPartisiId: 9 }, lot, 2) ?? '', /birleşti/);
    assert.match(refakatBaglamaEngeli({ ...r, partiId: 40 }, lot, 2) ?? '', /lotu var/);
    assert.match(refakatBaglamaEngeli(r, lot, 1) ?? '', /değişti/);
    assert.match(refakatBaglamaEngeli(r, { ...lot, uretimEmriId: 5 }, 2) ?? '', /üretim emrinin çıktısı/);
    assert.match(refakatBaglamaEngeli(r, { ...lot, malzemeId: 8 }, 2) ?? '', /malzemesinden değil/);
  });
  test('Soru 133 yolda süresi: ayar boşsa süre yok; varsa gönderimden dakika sonra', () => {
    assert.equal(yoldaSureSonu('2026-10-23T10:00:00.000Z', null), null);
    assert.equal(yoldaSureSonu('2026-10-23T10:00:00.000Z', 90), '2026-10-23T11:30:00.000Z');
  });
});

describe('stok kuralları: test bulguları 16.1, 21.4, 17.3 (saf)', () => {
  test('16.1 eksiKaliteEngeli: red ya da karar bekleyen parça varken eksi onayı açmaz; yalnız serbest ve şartlı kalite engellemez', () => {
    assert.equal(eksiKaliteEngeli([]), null);
    assert.equal(eksiKaliteEngeli([{ kaliteDurumu: 'sartli', miktar: '3.000' }]), null);
    assert.equal(eksiKaliteEngeli([{ kaliteDurumu: 'red', miktar: '0.000' }]), null);
    assert.match(eksiKaliteEngeli([{ kaliteDurumu: 'red', miktar: '10.000' }]) ?? '', /^Bu gözdeki parça serbest değil: 10 red \(karantinada\)\. Eksi onayı kalite kararını aşmaz/);
    assert.match(eksiKaliteEngeli([{ kaliteDurumu: 'karar_bekliyor', miktar: '2.500' }, { kaliteDurumu: 'red', miktar: '1' }]) ?? '',
      /1 red \(karantinada\), 2\.5 kalite kararı bekliyor/);
  });
  test('B-7 uretimGirisiDurumEngeli: açık ve bitmiş emre giriş yazılır; taslak, iptal ve kapanışı onaylanmış emre yazılmaz', () => {
    for (const d of ['planli', 'basladi', 'bitti']) assert.equal(uretimGirisiDurumEngeli(d, false), null, d);
    assert.equal(uretimGirisiDurumEngeli('iptal', false), 'İptal edilmiş emre üretim girişi yazılmaz.');
    assert.equal(uretimGirisiDurumEngeli('taslak', false), 'Emir henüz planlanmadı; üretim girişi yazılmaz.');
    assert.equal(uretimGirisiDurumEngeli('bitti', true), 'Emrin kapanışı onaylanmış; üretim girişi yazılmaz.');
    assert.equal(uretimGirisiDurumEngeli('planli', true), 'Emrin kapanışı onaylanmış; üretim girişi yazılmaz.', 'geri açılmamış kapanış her durumda kapatır');
  });
  test('21.4 uretimGirisiEngeli: girilenle birlikte adedi aşan giriş reddedilir, sınırdaki geçer; aşılmışsa kalan 0 yazılır', () => {
    assert.equal(uretimGirisiEngeli(5, '0', '5'), null);
    assert.equal(uretimGirisiEngeli(5, '4.000', '1'), null);
    assert.equal(uretimGirisiEngeli(5, '5.000', '5'), 'Üretim girişi emrin girilmemiş adedini (0) aşamaz.');
    assert.equal(uretimGirisiEngeli(5, '2.000', '3.001'), 'Üretim girişi emrin girilmemiş adedini (3) aşamaz.');
    assert.equal(uretimGirisiEngeli(5, '7.000', '1'), 'Üretim girişi emrin girilmemiş adedini (0) aşamaz.');
    assert.equal(uretimGirisiEngeli(5, '2.000', '1', 2), null, '4760: devreye almada girilmeyen parça kalandan düşer');
    assert.equal(uretimGirisiEngeli(5, '2.000', '2', 2), 'Üretim girişi emrin girilmemiş adedini (1) aşamaz; devreye alırken 2 parça için “girme” denmiş.');
  });
  test('17.3 sevkTeslimIsi: yalnız ürün sevkinin teslim çıkışı işini verir; yola çıkış, elle sevk ve başka açıklama null', () => {
    const teslim = sevkAciklamasi(42, 'UE-2026-0007', 'teslim');
    assert.equal(sevkTeslimIsi({ tur: 'cikis', cikisNedeni: 'sevk', aciklama: teslim }), 42);
    assert.equal(sevkTeslimIsi({ tur: 'cikis', cikisNedeni: 'sevk', aciklama: `${teslim} · red parça` }), 42);
    assert.equal(sevkTeslimIsi({ tur: 'transfer', cikisNedeni: null, aciklama: sevkAciklamasi(42, 'UE-2026-0007', 'yola') }), null);
    assert.equal(sevkTeslimIsi({ tur: 'cikis', cikisNedeni: 'sevk', aciklama: 'Elle sevk' }), null);
    assert.equal(sevkTeslimIsi({ tur: 'cikis', cikisNedeni: 'diger', aciklama: teslim }), null);
    assert.equal(sevkTeslimIsi({ tur: 'cikis', cikisNedeni: 'sevk', aciklama: null }), null);
  });
  test('Soru 186 a faturaliSevkEngeli: sevki bağlayan fatura varsa geri alma numarasıyla durur', () => {
    assert.equal(faturaliSevkEngeli([]), null);
    assert.equal(faturaliSevkEngeli(['FAT-1', '#4']), 'Sevk faturalandı (FAT-1, #4); stok çıkışı geri alınmaz. Önce faturayı iptal edin ya da iade kesin.');
  });

  test('statü arama ve tanımlı statüler (K-X8): ad, malzeme ve mamül koduyla bulunur; stoklu statü tanımlı satırına düşmez', () => {
    const st = [
      { id: 3, malzemeNo: 'ym-01', ad: 'OP 10 Torna', urunKodu: 'MM-9' },
      { id: 1, malzemeNo: 'YM-01', ad: 'OP 20 İşleme', urunKodu: null },
      { id: 2, malzemeNo: 'YM-02', ad: 'OP 10 Torna', urunKodu: 'MM-9' },
    ];
    assert.deepEqual(statuAramasi(st, ' op 10 '), [3, 2]);
    assert.deepEqual(statuAramasi(st, 'işleme'), [1]);
    assert.deepEqual(statuAramasi(st, 'mm-9'), [3, 2]);
    assert.deepEqual(statuAramasi(st, '  '), []);
    assert.deepEqual(statuKodlari(st), ['YM-01', 'YM-02']);
    assert.deepEqual(stoksuzStatuler(st, 'YM-01', [{ statuId: null }, { statuId: 3 }]), [{ statuId: 1 }]);
    assert.deepEqual(stoksuzStatuler(st, 'YM-01', []), [{ statuId: 1 }, { statuId: 3 }]);
    assert.deepEqual(stoksuzStatuler(st, 'HM-1', []), []);
  });
});

describe('malzeme fişi kuralları (kart #492)', () => {
  const h = (tur: string, ek: { cikisNedeni?: string; girisKaynagi?: string; uretimEmriId?: number } = {}) =>
    ({ tur, cikisNedeni: ek.cikisNedeni ?? null, girisKaynagi: ek.girisKaynagi ?? null, uretimEmriId: ek.uretimEmriId ?? null });
  test('hareketin fişi: emirli sarf, fire, üretim girişi; sayım; taşıma ambar adayı; geri alma; emirsiz çıkış fişsiz', () => {
    assert.deepEqual(hareketinFisBagi(h('cikis', { cikisNedeni: 'uretime_sarf', uretimEmriId: 3 })), { tur: 'sarf', uretimEmriId: 3 });
    assert.deepEqual(hareketinFisBagi(h('cikis', { cikisNedeni: 'fire', uretimEmriId: 3 })), { tur: 'fire', uretimEmriId: 3 });
    assert.deepEqual(hareketinFisBagi(h('giris', { girisKaynagi: 'uretim', uretimEmriId: 3 })), { tur: 'uretim_girisi', uretimEmriId: 3 });
    assert.deepEqual(hareketinFisBagi(h('sayim_fazla')), { tur: 'sayim_fazlasi' });
    assert.deepEqual(hareketinFisBagi(h('sayim_eksik')), { tur: 'sayim_eksigi' });
    assert.deepEqual(hareketinFisBagi(h('transfer')), { tur: 'ambar_adayi' });
    assert.deepEqual(hareketinFisBagi(h('geri_alma')), { tur: 'geri_alma' });
    assert.equal(hareketinFisBagi(h('cikis', { cikisNedeni: 'fire' })), null);
    assert.equal(hareketinFisBagi(h('cikis', { cikisNedeni: 'sevk', uretimEmriId: 3 })), null);
    assert.equal(hareketinFisBagi(h('giris', { girisKaynagi: 'mal_kabul', uretimEmriId: 3 })), null);
  });
  test('fiş numarası: her tür önek ve kimlik, Logo sınırına (16) sığar; emir numarası numaraya girmez; arama önekli numarayı çözer', () => {
    assert.equal(malzemeFisiNo({ id: 4, tur: 'sarf' }), 'SR-000004');
    assert.equal(malzemeFisiNo({ id: 5, tur: 'uretim_girisi' }), 'UG-000005');
    assert.equal(malzemeFisiNo({ id: 6, tur: 'fire' }), 'FR-000006');
    assert.equal(malzemeFisiNo({ id: 12, tur: 'sayim_eksigi' }), 'SE-000012');
    assert.equal(malzemeFisiNo({ id: 12, tur: 'ambar' }), 'AF-000012');
    for (const tur of ['sarf', 'uretim_girisi', 'fire', 'sayim_fazlasi', 'sayim_eksigi', 'ambar'] as const) {
      assert.ok(malzemeFisiNo({ id: 2147483647, tur }).length <= 16, `${tur}: en büyük kimlik 16 karaktere sığar`);
    }
    assert.deepEqual(fisNoKimligi('sr-000004'), { tur: 'sarf', id: 4 });
    assert.deepEqual(fisNoKimligi('UG-5'), { tur: 'uretim_girisi', id: 5 });
    assert.deepEqual(fisNoKimligi('FR-000006'), { tur: 'fire', id: 6 });
    assert.deepEqual(fisNoKimligi('se-000012'), { tur: 'sayim_eksigi', id: 12 });
    assert.deepEqual(fisNoKimligi(' AF-7 '), { tur: 'ambar', id: 7 });
    assert.deepEqual(fisNoKimligi('mk-000031'), { tur: 'mal_kabul', id: 31 });
    assert.equal(fisNoKimligi('UE-1'), null);
    assert.equal(fisNoKimligi('SF-0'), null);
  });
  test('gönderilebilir: elle bekleyen ya da hatalı; kapalı tür, bilinmeyen durum ve boş yeni fiş gönderilmez', () => {
    const l = (durum: 'bekliyor' | 'gonderildi' | 'hata' | 'gonderilmez' | 'bilinmiyor', gonderimSekli: 'kapali' | 'otomatik' | 'elle' | null, kayitNo: string | null = null) => ({ durum, gonderimSekli, kayitNo });
    assert.equal(malzemeFisiGonderilebilir(l('bekliyor', 'elle'), true), true);
    assert.equal(malzemeFisiGonderilebilir(l('bekliyor', 'otomatik'), true), false);
    assert.equal(malzemeFisiGonderilebilir(l('hata', 'otomatik'), true), true);
    assert.equal(malzemeFisiGonderilebilir(l('gonderildi', 'elle'), true), false);
    assert.equal(malzemeFisiGonderilebilir(l('hata', 'kapali'), true), false);
    assert.equal(malzemeFisiGonderilebilir(l('bilinmiyor', null), true), false);
    assert.equal(malzemeFisiGonderilebilir(l('bekliyor', 'elle'), false), false);
    assert.equal(malzemeFisiGonderilebilir(l('bekliyor', 'elle', '55'), false), true);
  });
});

describe('stok kuralları: emre giden malzeme kart ister (615-2 a, 633 b, 3337, 3620)', () => {
  const g = { uretimEmriId: 1, partiId: 2 as number | null, statuId: null as number | null, malzemeTuru: 'hammadde' as string | null, kalite: 'serbest', emirDurumu: 'basladi' as string | null, lot: { uretimEmriId: null } as { uretimEmriId: number | null } | null };
  test('tur: açık emre lotlu teslim lot kartı, lotsuz teslim istisna kartı ister', () => {
    for (const emirDurumu of ['planli', 'basladi']) {
      assert.equal(kartGerekir({ ...g, emirDurumu }).tur, 'lot', emirDurumu);
      assert.equal(kartGerekir({ ...g, emirDurumu, partiId: null, lot: null }).tur, 'istisna', emirDurumu);
    }
  });
  test('tur yok: emirsiz, üretim lotu, bilinmeyen lot, kapalı ya da bilinmeyen emir kart açmaz', () => {
    assert.equal(kartGerekir({ ...g, uretimEmriId: null }).tur, null);
    assert.equal(kartGerekir({ ...g, uretimEmriId: null, partiId: null, lot: null }).tur, null);
    assert.equal(kartGerekir({ ...g, lot: { uretimEmriId: 9 } }).tur, null);
    assert.equal(kartGerekir({ ...g, lot: null }).tur, null);
    for (const emirDurumu of ['bitti', 'iptal', null]) {
      assert.equal(kartGerekir({ ...g, emirDurumu }).tur, null, String(emirDurumu));
      assert.equal(kartGerekir({ ...g, emirDurumu, partiId: null, lot: null }).tur, null, String(emirDurumu));
    }
  });
  test('zorunlu: emre giden lotlu, statüsüz, serbest hammadde; lotsuz, statülü, başka tür, kalitesiz ve emirsiz teslim serbest', () => {
    assert.equal(kartGerekir(g).zorunlu, true);
    assert.equal(kartGerekir({ ...g, emirDurumu: null, lot: null }).zorunlu, true, 'emir durumundan bağımsız (teslimGonder bilgisiz çağırır)');
    assert.equal(kartGerekir({ ...g, partiId: null }).zorunlu, false, 'lotsuz: istisna kartı yolu');
    assert.equal(kartGerekir({ ...g, statuId: 3 }).zorunlu, false, 'adım statüsündeki parça');
    assert.equal(kartGerekir({ ...g, malzemeTuru: 'sarf' }).zorunlu, false);
    assert.equal(kartGerekir({ ...g, malzemeTuru: null }).zorunlu, false);
    assert.equal(kartGerekir({ ...g, kalite: 'karantina' }).zorunlu, false);
    assert.equal(kartGerekir({ ...g, uretimEmriId: null }).zorunlu, false, 'emirsiz taşıma');
  });
  test('acikEmirdeZorunlu: zorunlu ve kart açılabilir; kapalı emir ve üretim lotu alımı kilitlemez', () => {
    assert.equal(kartGerekir(g).acikEmirdeZorunlu, true);
    assert.equal(kartGerekir({ ...g, emirDurumu: 'bitti' }).acikEmirdeZorunlu, false);
    assert.equal(kartGerekir({ ...g, lot: { uretimEmriId: 9 } }).acikEmirdeZorunlu, false);
    assert.equal(kartGerekir({ ...g, statuId: 3 }).acikEmirdeZorunlu, false);
  });
});

test('1214 geri çevirme kalitesi: en yeni ileri çevirmeden, önceden geri çevrilen düşülerek; kayıt yetmezse varsayılan', () => {
  const ileri = [{ miktar: 3000n, kaynakKalite: 'serbest' as const }, { miktar: 2000n, kaynakKalite: 'karar_bekliyor' as const }];
  assert.deepEqual(geriCevirmeKaliteleri(ileri, 0n, 4000n, 'red'), [{ kalite: 'serbest', miktar: 3000n }, { kalite: 'karar_bekliyor', miktar: 1000n }]);
  assert.deepEqual(geriCevirmeKaliteleri(ileri, 3000n, 2000n, 'red'), [{ kalite: 'karar_bekliyor', miktar: 2000n }], 'en yeni 3 önce geri çevrilmiş');
  assert.deepEqual(geriCevirmeKaliteleri(ileri, 4000n, 3000n, 'red'), [{ kalite: 'karar_bekliyor', miktar: 1000n }, { kalite: 'red', miktar: 2000n }]);
  assert.deepEqual(geriCevirmeKaliteleri([], 0n, 1000n, 'serbest'), [{ kalite: 'serbest', miktar: 1000n }]);
});

test('3340 eksik girdi engeli: ilk adımda hammadde, sonra önceki adımın parçası; başka emre ayrılı girdi söylenir; sayım yazılmaz', () => {
  assert.equal(eksikGirdiEngeli({ ilkAdim: true, kod: 'ORN-HM-01', eksik: 3000n, baskaEmreAyrili: 0n }),
    'Hammadde (ORN-HM-01) bu istasyonda yetmiyor; 3 eksik. Hammaddeyi bu istasyona teslim ettirin.');
  assert.equal(eksikGirdiEngeli({ ilkAdim: false, kod: 'ORN-P-01', eksik: 5400n, baskaEmreAyrili: 0n }),
    'Önceki adımın parçası (ORN-P-01) bu istasyonda yetmiyor; 5.4 eksik. Parçayı bu istasyona teslim ettirin.');
  assert.equal(eksikGirdiEngeli({ ilkAdim: true, kod: 'ORN-HM-01', eksik: 6000n, baskaEmreAyrili: 6000n }),
    'Hammadde (ORN-HM-01) bu istasyonda başka emre ayrılı (6); 6 eksik. Ayırmayı yetkili kaldırır ya da bu emre hammadde teslim edilmeli.');
  test('1246 gkkGirisKonumuEngeli ve girisKontroluDuzeltmeEngeli: GKK lotu yalnız karantinaya girer; kararı verilmiş satırın belgesi düzeltilmez', () => {
    assert.equal(gkkGirisKonumuEngeli('karantina'), null);
    assert.equal(gkkGirisKonumuEngeli('kabul'), GKK_GIRIS_KARANTINA);
    assert.equal(girisKontroluDuzeltmeEngeli([]), null);
    assert.equal(girisKontroluDuzeltmeEngeli([{ miktar: '5', bekleyen: '5.000' }]), null);
    assert.match(girisKontroluDuzeltmeEngeli([{ miktar: '5', bekleyen: '5' }, { miktar: '2', bekleyen: '0' }]) ?? '', /giriş kontrolü kararı/);
  });
});

describe('4772: iş malzemesi istenemez iletisi', () => {
  test('kalan 0 ile karşılanmış kalan ayrı söylenir; ikisi de hurda için genel isteği gösterir', () => {
    assert.match(isMalzemesiYeterli(0, false), /^Bu adımda işlenecek parça kalmadı\. Hurda yerine .*Malzeme iste/);
    assert.match(isMalzemesiYeterli(3, false), /^Kalan iş için istasyonda yeterli var\. Hurda yerine/);
    assert.match(isMalzemesiYeterli(3, true), /^Kalan işin malzemesi emre verilmiş ya da istasyonda; istek gerekmez\./);
    assert.match(isMalzemesiYeterli(3, true, true), /^Kalan işin malzemesi yolda; .*teslim alın\.$/);
    assert.match(isMalzemesiYeterli(0, false, true), /^Bu adımda işlenecek parça kalmadı/);
  });
  test('4868: istenecek miktar gerekenden istasyondaki, emre verilen ve yolda olan düşülerek bulunur, sıfırın altına inmez', () => {
    const m = { gereken: '40', istasyonda: '10' };
    assert.deepEqual(istenecekGirdi(m), { miktar: 30_000n, yoldaKarsiliyor: false });
    assert.deepEqual(istenecekGirdi({ ...m, yolda: '15.000' }), { miktar: 15_000n, yoldaKarsiliyor: false });
    assert.deepEqual(istenecekGirdi({ ...m, emreVerilen: '5', yolda: '15' }), { miktar: 10_000n, yoldaKarsiliyor: false });
    for (const yolda of ['30', '42']) assert.deepEqual(istenecekGirdi({ ...m, yolda }), { miktar: 0n, yoldaKarsiliyor: true });
    assert.deepEqual(istenecekGirdi({ ...m, istasyonda: '40', yolda: '5' }), { miktar: 0n, yoldaKarsiliyor: false }, 'eldeki yetiyorsa yoldaki sebep değildir');
  });
});

describe('1784: üretim girişi ve statü kartı', () => {
  test('K14 a: başlamamış emirde sınır kayıtlı sağlam adet (yoksa 0); başlamışta sağlam yoksa emir adedi', () => {
    assert.equal(uretimGirisiHedefi('planli', null, 10), 0);
    assert.equal(uretimGirisiHedefi('planli', 4, 10), 4);
    assert.equal(uretimGirisiHedefi('basladi', null, 10), 10);
    assert.equal(uretimGirisiHedefi('bitti', 7, 10), 7);
  });
  test('emrin ağacında olmayan mamul reddedilir; emrin ürünü, düğüm kartı ve yarı mamul geçer', () => {
    const agac = new Set([5, 9]);
    assert.equal(uretimGirisiKartEngeli('mamul', 5, agac), null);
    assert.equal(uretimGirisiKartEngeli('mamul', 9, agac), null);
    assert.equal(uretimGirisiKartEngeli('yarimamul', 3, agac), null);
    assert.ok(uretimGirisiKartEngeli('mamul', 3, agac));
  });
  test('adetle sayılan kart tam sayı ister; başkası ondalık alır', () => {
    assert.equal(uretimGirisiKesirEngeli('2', true), null);
    assert.equal(uretimGirisiKesirEngeli('2.000', true), null);
    assert.ok(uretimGirisiKesirEngeli('0.5', true));
    assert.equal(uretimGirisiKesirEngeli('0.5', false), null);
  });
  test('statü yalnız kendi kartına verilir (büyük-küçük harf ve boşluk farkı sayılmaz); listede olmayan statüye karışılmaz', () => {
    assert.equal(statuKartEngeli('HM-1', 'HM-1'), null);
    assert.equal(statuKartEngeli(' hm-1', 'HM-1'), null);
    assert.equal(statuKartEngeli(undefined, 'HM-1'), null);
    assert.ok(statuKartEngeli('HM-2', 'HM-1'));
    assert.ok(statuKartEngeli('HM-2', null));
  });
});

describe('STK-8: mal kabul konum türü', () => {
  test('depo, istasyon, fason ve karantina izinli; üretim çıkışı, hurda, yolda, sevkiyat reddedilir', () => {
    for (const t of ['kabul', 'raf_gozu', 'depo_zemini', 'ara_alan', 'karantina', 'palet', 'istasyon', 'fason'] as const) assert.equal(malKabulKonumuEngeli(t), null, t);
    for (const t of ['uretim_cikisi', 'hurda', 'yolda', 'sevkiyat'] as const) assert.ok(malKabulKonumuEngeli(t), t);
  });
});

describe('STK-9 a: sayım vadesi konumları', () => {
  test('yalnız fason ve yolda vadeye girmez; zemin, karantina, kabul ve raf gözü girer', () => {
    assert.deepEqual([...SAYIM_DISI_KONUMLAR].sort(), ['fason', 'yolda']);
    for (const t of ['raf_gozu', 'depo_zemini', 'karantina', 'kabul'] as const) assert.equal((SAYIM_DISI_KONUMLAR as readonly string[]).includes(t), false, t);
  });
});

describe('STK-3 a: göz tamamı sayılınca sayıldı', () => {
  test('boş ve kısmi sayım gözü kapatmaz; her dolu satır sayılınca kapatır; sıfır satır sayılmak zorunda değil', () => {
    const b = [{ malzemeId: 1, partiId: 7, miktar: '5' }, { malzemeId: 2, partiId: null, miktar: '1.500' }, { malzemeId: 3, partiId: null, miktar: '0' }];
    assert.equal(gozTamSayildiMi(b, []), false);
    assert.equal(gozTamSayildiMi(b, [{ malzemeId: 1, partiId: 7 }]), false);
    assert.equal(gozTamSayildiMi(b, [{ malzemeId: 1, partiId: null }, { malzemeId: 2, partiId: null }]), false, 'parti farklı satır sayılmış sayılmaz');
    assert.equal(gozTamSayildiMi(b, [{ malzemeId: 1, partiId: 7 }, { malzemeId: 2, partiId: null }]), true);
    assert.equal(gozTamSayildiMi([], []), true, 'boş göz');
    const durumlu = [{ malzemeId: 1, partiId: 7, statuId: null, kaliteDurumu: 'serbest' as const, miktar: '1' }, { malzemeId: 1, partiId: 7, statuId: 3, kaliteDurumu: 'red' as const, miktar: '1' }];
    assert.equal(gozTamSayildiMi(durumlu, [durumlu[0]!]), false, 'başka durum sayılmış sayılmaz');
    assert.equal(gozTamSayildiMi(durumlu, [durumlu[0]!, { ...durumlu[1]!, statuId: null }]), false);
    assert.equal(gozTamSayildiMi(durumlu, durumlu), true);
  });
  test('2547 a sahipsizStatuluHesapla: red sayılmaz, açık emre ayrılan önce serbest sonra şartlı kalemden düşer, kapanan emrin rezervesi düşmez', () => {
    const st = (statuId: number, kaliteDurumu: 'serbest' | 'sartli' | 'karar_bekliyor' | 'red', miktar: bigint) => ({ malzemeId: 1, statuId, kaliteDurumu, miktar, konumlar: ['K'] });
    const ozet = (x: ReturnType<typeof sahipsizStatuluHesapla>) => x.map((s) => [s.statuId, s.kaliteDurumu, s.ayrilan, s.sahipsiz]);
    const stoklar = [st(7, 'red', 5000n), st(7, 'sartli', 4000n), st(7, 'serbest', 3000n), st(7, 'karar_bekliyor', 2000n)];
    assert.deepEqual(ozet(sahipsizStatuluHesapla(stoklar, [])), [[7, 'serbest', 0n, 3000n], [7, 'sartli', 0n, 4000n], [7, 'karar_bekliyor', 0n, 2000n]], 'red listede yok');
    const acik = { malzemeId: 1, statuId: 7, miktar: 5000n, emirDurumu: 'basladi' };
    assert.deepEqual(ozet(sahipsizStatuluHesapla(stoklar, [acik])), [[7, 'sartli', 2000n, 2000n], [7, 'karar_bekliyor', 0n, 2000n]], 'serbest 3 tükenir, şartlıdan 2 düşer');
    assert.deepEqual(ozet(sahipsizStatuluHesapla(stoklar, [{ ...acik, miktar: 8000n }])), [[7, 'karar_bekliyor', 1000n, 1000n]], 'artan karar bekleyenden düşer');
    assert.deepEqual(ozet(sahipsizStatuluHesapla(stoklar, [{ ...acik, miktar: 20000n }])), [], 'red ayrılana karşılık sayılmaz, eksi uydurulmaz');
    assert.deepEqual(ozet(sahipsizStatuluHesapla(stoklar, [{ ...acik, emirDurumu: 'kapandi' }, { ...acik, emirDurumu: null }])).length, 3, 'kapanan ya da bulunamayan emrin rezervesi ayrılmış sayılmaz');
    assert.deepEqual(ozet(sahipsizStatuluHesapla([st(7, 'serbest', 1000n), st(8, 'serbest', 1000n)], [acik])), [[8, 'serbest', 0n, 1000n]], 'ayrılan yalnız kendi statüsünden düşer');
    assert.deepEqual(['serbest', 'sartli', 'karar_bekliyor', 'red'].map((k) => planaSayilirMi(k as 'serbest')), [true, true, false, false]);
  });

  test('3063 irsaliye belge adı: irsaliye no varsa ad onu taşır, ikinci belge sırasını alır, ad 120 karakteri geçmez', () => {
    assert.equal(irsaliyeBelgeAdi('MK-000001', 'ORN-1', 1), 'İrsaliye ORN-1 (MK-000001)');
    assert.equal(irsaliyeBelgeAdi('MK-000001', null, 1), 'İrsaliye (MK-000001)');
    assert.equal(irsaliyeBelgeAdi('MK-000001', null, 3), 'İrsaliye (MK-000001) · 3');
    assert.ok(irsaliyeBelgeAdi('MK-000001', 'X'.repeat(200), 2).length <= 120);
  });
});

describe('3094 a istek kapsamı', () => {
  test('Stok transferi izni olan kişi istek ve toplama listelerinde kapsamdan muaftır; yalnız toplama ya da istek izni olan değildir', () => {
    assert.equal(istekKapsamindanMuafMi(['stok.transfer']), true);
    assert.equal(istekKapsamindanMuafMi(['stok.toplama', 'sayfa.stok']), false);
    assert.equal(istekKapsamindanMuafMi(['stok.istek']), false);
    assert.equal(istekKapsamindanMuafMi([]), false);
  });
});

test('3337-2 a, 4706: okutulan başlatma kartı bu emrin ya da yakın emrin açık kartı olmalı; okutulmaması engel değildir', () => {
  const g = { refakatPartisiId: 7 as number | null, gerekce: null as string | null, kart: { durum: 'acik' as const, uretimEmriId: 1 } as { durum: 'acik' | 'iptal'; uretimEmriId: number } | null, uretimEmriId: 1, yakinEmirler: [] as number[] };
  assert.equal(baslatmaKartiEngeli(g), null);
  assert.equal(baslatmaKartiEngeli({ ...g, refakatPartisiId: null, kart: null }), null);
  assert.equal(baslatmaKartiEngeli({ ...g, refakatPartisiId: null, kart: null, gerekce: 'Kart basılamadı' }), null);
  assert.equal(baslatmaKartiEngeli({ ...g, kart: null }), BASLATMA_KARTI_YOK);
  assert.equal(baslatmaKartiEngeli({ ...g, kart: { durum: 'iptal', uretimEmriId: 1 } }), BASLATMA_KARTI_KAPALI);
  assert.equal(baslatmaKartiEngeli({ ...g, kart: { durum: 'acik', uretimEmriId: 2 } }), BASLATMA_KARTI_BASKA);
  assert.equal(baslatmaKartiEngeli({ ...g, kart: { durum: 'acik', uretimEmriId: 2 }, yakinEmirler: [2] }), null, 'montaj girdisi ya da bölünmüş emrin üstü');
});

test('4706: malzeme başına tek lot sorulmaz, aynı malzemeden birden çoğu kişiye kalır; taşınan malzemenin lotu önde', () => {
  const l = (id: number, malzemeId: number) => ({ id, malzemeId });
  assert.deepEqual(lotlariSec([], 5), { tekler: [], belirsiz: [] });
  assert.deepEqual(lotlariSec([l(1, 5)], null), { tekler: [l(1, 5)], belirsiz: [] });
  assert.deepEqual(lotlariSec([l(1, 5), l(2, 6)], 6), { tekler: [l(2, 6), l(1, 5)], belirsiz: [] });
  assert.deepEqual(lotlariSec([l(1, 5), l(2, 6), l(3, 6)], 5), { tekler: [l(1, 5)], belirsiz: [l(2, 6), l(3, 6)] });
});

describe('4348 A1: reçete dışı lot', () => {
  test('girdide ya da onaylı ikamede (ana ya da alternatif) olan malzeme reçete içidir; reçetesiz emirde denetim yok', () => {
    const ikame = [{ anaMalzemeNo: 5, alternatifMalzemeNo: 6 }];
    assert.equal(receteDisiLot([1, 2], [], 1), false, 'girdi');
    assert.equal(receteDisiLot([1, 2], [], 3), true, 'girdide yok');
    assert.equal(receteDisiLot([1, 6], ikame, 5), false, 'ikamenin ana kartı');
    assert.equal(receteDisiLot([1, 5], ikame, 6), false, 'ikamenin alternatifi');
    assert.equal(receteDisiLot([1, 2], ikame, 7), true, 'başka ikamenin dışında');
    assert.equal(receteDisiLot(null, [], 3), false, 'emir okunamadı');
    assert.equal(receteDisiLot([], [], 3), false, 'girdisiz emir');
  });
  test('metin malzemeyi ve emri adıyla söyler', () => {
    assert.equal(receteDisiMetni('ORN çubuk', 'ORN-UE-1'), 'ORN çubuk emir ORN-UE-1 reçetesinde yok. Yanlış lot olabilir.');
  });
  test('reçete dışı kartın adet önerisi emrin kalanını geçmez (girdisi bilinmeyen malzemede brüt yok)', () => {
    assert.equal(kartAdediOnerisi({ emirAdet: 10, ayrilmis: 4, brut: null, miktar: '500' }), 6);
    assert.equal(kartAdediOnerisi({ emirAdet: 10, ayrilmis: 10, brut: null, miktar: '500' }), null);
  });
});

describe('3337-3 a: kart adedi önerisi', () => {
  test('lot miktarının karşıladığı parça emrin kalanıyla sınırlı; bilinmeyende kalan; pozitif değilse null', () => {
    // Emir 10 adet, parça başı 2 kg (brüt 20): 8 kg lot 4 parça taşır.
    assert.equal(kartAdediOnerisi({ emirAdet: 10, ayrilmis: 0, brut: 20, miktar: '8.000' }), 4);
    assert.equal(kartAdediOnerisi({ emirAdet: 10, ayrilmis: 8, brut: 20, miktar: '8.000' }), 2, 'kalan sınırlar');
    assert.equal(kartAdediOnerisi({ emirAdet: 10, ayrilmis: 3, brut: null, miktar: '8.000' }), 7, 'girdi bilinmezse kalan');
    assert.equal(kartAdediOnerisi({ emirAdet: 10, ayrilmis: 3, brut: 20, miktar: null }), 7, 'miktar bilinmezse kalan');
    assert.equal(kartAdediOnerisi({ emirAdet: 3, ayrilmis: 0, brut: 1.5, miktar: '1.5' }), 3, 'ondalık bölme tam çıkar');
    assert.equal(kartAdediOnerisi({ emirAdet: 10, ayrilmis: 10, brut: 20, miktar: '8' }), null);
    assert.equal(kartAdediOnerisi({ emirAdet: 10, ayrilmis: 0, brut: 20, miktar: '1' }), null, 'bir parçaya yetmeyen lot');
  });
  test('bölünen lottan ayrılan adet emrin kalanına bakmaz; üst lotun kalanını geçmez, bilinmeyende uydurulmaz', () => {
    assert.equal(bolunenLotAdedi({ ustKalan: 10, miktar: '8.000', adetBasina: 2 }), 4);
    assert.equal(bolunenLotAdedi({ ustKalan: 3, miktar: '8.000', adetBasina: 2 }), 3);
    assert.equal(bolunenLotAdedi({ ustKalan: null, miktar: '8.000', adetBasina: 2 }), 4, 'üst lotun adedi bilinmese de ayrılanınki bellidir');
    assert.equal(bolunenLotAdedi({ ustKalan: 10, miktar: '1.5', adetBasina: 0.5 }), 3, 'ondalık bölme tam çıkar');
    assert.equal(bolunenLotAdedi({ ustKalan: 10, miktar: '1', adetBasina: 2 }), null, 'bir parçaya yetmeyen miktar');
    assert.equal(bolunenLotAdedi({ ustKalan: 10, miktar: '8', adetBasina: null }), null);
  });
  test('depocunun adedi emrin adedini geçemez', () => {
    assert.equal(kartAdediEngeli(10, 10), null);
    assert.equal(kartAdediEngeli(11, 10), KART_ADEDI_FAZLA);
  });
});

describe('fason gidişinde taşınan adet (4000 R1)', () => {
  test('tam taşımada yukarı yuvarlanan birimde eksik adet çıkmaz; kısmi taşıma karşılanan tam adedi verir', () => {
    for (const birim of ['0.3333', '0.0005', '1', '2.5']) assert.equal(tasinanAdet(adetMiktari(3000n, birim), 3, birim), 3, birim);
    assert.equal(tasinanAdet(2000n, 3, '1'), 2);
    assert.equal(tasinanAdet(0n, 3, '1'), 0);
    assert.equal(tasinanAdet(adetMiktari(1000n, '0.3333'), 3, '0.3333'), 1);
    assert.equal(tasinanAdet(adetMiktari(1000n, '0.3333') - 1n, 3, '0.3333'), 0);
  });
});

describe('5027: kesirli birimde parça parça fason (saf)', () => {
  const B = '0.3333';
  const adet = (n: number): bigint => BigInt(n) * 1000n;

  test('yuvarlama payı: hareket başına bir binde, en çok yarım parça; üç haneli birimde ve hareketsiz sıfır', () => {
    assert.equal(yuvarlamaPayi(B, 3), 3n);
    assert.equal(yuvarlamaPayi('0.0127', 50), 6n);
    for (const birim of ['0.333', '1', '5', '0']) assert.equal(yuvarlamaPayi(birim, 9), 0n, birim);
    assert.equal(yuvarlamaPayi(B, 0), 0n);
  });

  test('tam adet: pay içindeki eksik parçayı düşürmez, bir gram fazlası ve gerçekten eksik parça düşürür', () => {
    assert.equal(tamAdetSayisi(1666n, B), 4n);
    assert.equal(tamAdetSayisi(1666n, B, 3), 5n);
    assert.equal(tamAdetSayisi(1663n, B, 3), 4n);
    assert.equal(tamAdetSayisi(2667n, B, 20), 8n);
    assert.equal(tamAdetSayisi(4999n, '5', 20), 0n);
    assert.equal(tamAdetSayisi(0n, B, 20), 0n);
  });

  test('5057: aynı karttaki dalların birimi kesirle toplanır; yuvarlama birikmez', () => {
    assert.equal(birimTopla('0.3333', '12.75'), '13.0833');
    assert.equal(birimTopla('2.0000/3', '1.0000/3'), '1.0000');
    assert.equal(adetMiktari(90000n, birimTopla('2.0000/3', '1')), 150000n);
  });

  test('5057: eksik dal iletisi en az daldaki adedi önerir; hiç parça yoksa önermez', () => {
    assert.match(birlestirmeEksikDal(9, [{ opNo: 10, giden: 7 }, { opNo: 20, giden: 6 }]), /OP 10: stokta 7 adetlik parça var; OP 20: stokta 6 adetlik parça var\. Gidiş yazılmadı; 6 adet gönderin/);
    assert.match(birlestirmeEksikDal(9, [{ opNo: 20, giden: 0 }]), /Gidiş yazılmadı; eksik parçanın sayımını ve yerini düzeltin\.$/);
  });

  test('taşınan adet: ikinci gidişin miktarı toplamın farkıdır, taşınmayan parça çıkmaz; hiç taşınmayan sıfırdır', () => {
    assert.equal(tasinanAdet(1666n, 5, B), 4);
    assert.equal(tasinanAdet(1666n, 5, B, adet(4)), 5);
    assert.equal(tasinanAdet(1665n, 5, B, adet(4)), 4);
    assert.equal(tasinanAdet(1665n, 5, B, adet(4), 1), 5);
    assert.equal(tasinanAdet(1333n, 5, B, adet(4), 3), 4);
    assert.equal(tasinanAdet(0n, 5, '0.0005', 0n, 9), 0);
  });

  test('kayıp aşağı yuvarlanır; toplamı tek seferdekine eşittir ve sağlama yetecek miktarı bırakır', () => {
    assert.equal(kayipMiktari(adet(1), B), 333n);
    assert.equal(kayipMiktari(adet(1), B, adet(3)), 334n);
    for (const birim of [B, '0.0333', '2.3456', '1']) {
      const tekTek = [0, 1, 2, 3].reduce((t, i) => t + kayipMiktari(adet(1), birim, adet(i)), 0n);
      assert.equal(tekTek, kayipMiktari(adet(4), birim), birim);
      for (let n = 0; n <= 9; n += 1) assert.ok(adetMiktari(adet(9), birim) - kayipMiktari(adet(n), birim) >= adetMiktari(adet(9 - n), birim), `${birim} ${String(n)}`);
    }
  });

  test('firmadan çıkan: gereken yoksa olan; son parçada yalnız pay kadar artan da çıkar', () => {
    const g = { gereken: 1666n, birim: B, hareket: 2, sonu: true };
    assert.equal(firmadanCikan({ ...g, firmada: 1665n }), 1665n);
    assert.equal(firmadanCikan({ ...g, firmada: 1668n }), 1668n);
    assert.equal(firmadanCikan({ ...g, firmada: 1669n }), 1666n);
    assert.equal(firmadanCikan({ ...g, firmada: 1668n, sonu: false }), 1666n);
    assert.equal(firmadanCikan({ ...g, firmada: -5n }), 0n);
  });

  test('fason adedi: tek dönüşte ve ayrı ayrı yuvarlanmış kararlarda parça düşmez; eksik parça sayılmaz; küsurat parça değildir', () => {
    const olcek = adetMiktari(FASON_OLCEK, B);
    assert.equal(fasonAdedi(3000n, olcek), 9);
    assert.equal(fasonAdedi(333_300n, olcek), 1000);
    assert.equal(fasonAdedi(2998n, olcek), 9);
    assert.equal(fasonAdedi(2900n, olcek), 8);
    assert.equal(fasonAdedi(0n, olcek), 0);
    assert.equal(fasonAdedi(3000n, null), null);
    assert.equal(fasonAdedi(4999n, adetMiktari(FASON_OLCEK, '5')), 0);
    assert.equal(fasonKusurati(1n, olcek), true);
    assert.equal(fasonKusurati(333n, olcek), false);
    assert.equal(fasonKusurati(0n, olcek), false);
    assert.equal(fasonKusurati(1n, adetMiktari(FASON_OLCEK, '5')), false);
  });

  test('GKK kararı: hangi dönüş ve karar sırası olursa olsun kabul edilen adet sonraki adımın istediğinden eksik gelmez', () => {
    for (const birim of [B, '0.0333', '2.3456', '0.0127', '5']) for (const ilk of [2, 4, 7]) for (const redIlk of [0, 1, 2]) for (const redSon of [0, 1, 2]) for (const acik of [false, true]) {
      const olcekli = adetMiktari(FASON_OLCEK, birim);
      const d = { bekleyen: 0n, kabul: 0n, red: 0n, bekleyenAdet: 0, kabulAdet: 0 };
      const karar = (red: boolean, n: number, gelecekVar: boolean): void => {
        if (n === 0) return;
        assert.equal(fasonAdedi(d.bekleyen, olcekli), d.bekleyenAdet, `${birim} bekleyen`);
        const m = gkkKararMiktari({ red, adet: n, bekleyenAdet: d.bekleyenAdet, bekleyen: d.bekleyen, kabul: d.kabul, oncekiRed: d.red, olcekli, gelecekVar });
        d.bekleyen -= m;
        d.bekleyenAdet -= n;
        if (red) d.red += m;
        else { d.kabul += m; d.kabulAdet += n; }
      };
      const gelen = (n: number, once: number): void => { d.bekleyen += adetMiktari(adet(n), birim, 1, adet(once)); d.bekleyenAdet += n; };
      gelen(ilk, 0);
      karar(true, redIlk, true);
      karar(false, ilk - redIlk, true);
      gelen(9 - ilk, ilk);
      karar(false, 9 - ilk - redSon, acik);
      karar(true, redSon, acik);
      const ad = `${birim} ${String(ilk)}/${String(redIlk)}/${String(redSon)}/${String(acik)}`;
      assert.ok(d.bekleyen === 0n || (acik && fasonKusurati(d.bekleyen, olcekli)), ad);
      assert.equal(fasonAdedi(d.red, olcekli), redIlk + redSon, ad);
      assert.equal(d.kabulAdet, 9 - redIlk - redSon, ad);
      const fark = d.kabul - adetMiktari(adet(d.kabulAdet), birim);
      assert.ok(fark >= 0n && fark <= 1n, `${ad}: ${String(fark)}`);
    }
  });

  test('GKK kararı: tek tek red küçük birimde de adet düşürmez; bekleyen her karardan sonra doğru', () => {
    for (const birim of [B, '0.0333', '0.0127', '0.0031']) for (const gelen of [9, 20]) {
      const olcekli = adetMiktari(FASON_OLCEK, birim);
      let bekleyen = adetMiktari(adet(gelen), birim);
      let red = 0n;
      for (let i = 1; i < gelen; i += 1) {
        const m = gkkKararMiktari({ red: true, adet: 1, bekleyenAdet: gelen - i + 1, bekleyen, kabul: 0n, oncekiRed: red, olcekli, gelecekVar: true });
        bekleyen -= m;
        red += m;
        assert.deepEqual([fasonAdedi(red, olcekli), fasonAdedi(bekleyen, olcekli)], [i, gelen - i], `${birim} ${String(gelen)}/${String(i)}`);
      }
    }
  });

  test('GKK kabulü önceki kabulün yuvarlama fazlasını ya da eksiğini kapatır; bir parçalık farkı kendine saymaz', () => {
    const g = { red: false, adet: 2, bekleyenAdet: 5, bekleyen: 1667n, oncekiRed: 0n, olcekli: adetMiktari(FASON_OLCEK, B), gelecekVar: false };
    assert.equal(gkkKararMiktari({ ...g, kabul: 1000n }), 667n);
    assert.equal(gkkKararMiktari({ ...g, kabul: 1001n }), 666n);
    assert.equal(gkkKararMiktari({ ...g, kabul: 999n }), 668n);
    assert.equal(gkkKararMiktari({ ...g, kabul: 1200n }), 667n);
  });

  test('gidiş düzeltmesi: pay içinde eksik taşınmış gidiş tam sayılır, taşınandan fazlası geri gelmez', () => {
    const g = { oncekiKayit: 1667n, yeniKayit: 0n, duzeltilen: 1667n };
    assert.equal(gidisGeriMiktari({ ...g, tasinan: 1666n, pay: 2n }), 1666n);
    assert.equal(gidisGeriMiktari({ oncekiKayit: 1667n, yeniKayit: 1000n, duzeltilen: 667n, tasinan: 1666n, pay: 2n }), 667n);
    assert.equal(gidisGeriMiktari({ oncekiKayit: 1667n, yeniKayit: 1000n, duzeltilen: 667n, tasinan: 1333n, pay: 2n }), 333n);
  });
});

describe('stok kuralları: 4282 ayrılanın partilere paylaştırılması (Risk p6)', () => {
  test('adet oranında; adet biriminde tam sayı, diğerinde binde bir; artan son paya, toplam korunur', () => {
    assert.deepEqual(rezervePaylari(100_000n, [0, 33, 33, 34], true), [0n, 33_000n, 33_000n, 34_000n]);
    assert.deepEqual(rezervePaylari(10_000n, [0, 3, 3, 3], true), [0n, 3_000n, 3_000n, 4_000n], 'adette kesir yok, artan son partiye');
    assert.deepEqual(rezervePaylari(10_000n, [0, 3, 3, 3], false), [0n, 3_333n, 3_333n, 3_334n]);
    assert.deepEqual(rezervePaylari(10_500n, [0, 33, 33, 34], false), [0n, 3_465n, 3_465n, 3_570n]);
    assert.deepEqual(rezervePaylari(100_000n, [30, 35, 35], true), [30_000n, 35_000n, 35_000n], 'başlamış emirde ana emrin kalan payı');
    assert.deepEqual(rezervePaylari(1_000n, [0, 50, 50], true), [0n, 0n, 1_000n], '1 adet bölünmez; son partiye');
    assert.deepEqual(rezervePaylari(5_000n, [2, 0], true), [5_000n, 0n], 'artan ağırlığı olan son paya, 0 ağırlığa değil');
    assert.deepEqual(rezervePaylari(0n, [0, 1, 1], true), [0n, 0n, 0n]);
    for (const [m, a, t] of [[7_777n, [1, 2, 3, 4], false], [99_000n, [0, 7, 11, 13], true]] as const) {
      const p = rezervePaylari(m, a, t);
      assert.equal(p.reduce((x, y) => x + y, 0n), m, 'toplam ayrılana eşit');
      assert.ok(p.every((x) => x >= 0n));
    }
  });
});

// 4390: başlatma uyarısı terminalin "Malzeme istasyonda yok" satırını söyler: Durdurur'da sayım yazılmaz, Uyarır'da istasyonda eksiye düşer.
test('4390 başlatma eksik malzeme uyarısı satırın etkisine göre', () => {
  assert.equal(baslatmaEksikUyarisi(['ORN-1'], false), 'Malzeme eksik: ORN-1. İş başladı; malzeme istasyona gelmeden sayım yazılmaz.');
  assert.equal(baslatmaEksikUyarisi(['ORN-1'], true, true),
    'Malzeme eksik: ORN-1. İş başladı; malzeme istasyona gelmeden sayılırsa istasyonda eksiye düşer. Otomatik istek kapalı; gerekirse "Malzeme iste" ile isteyin.');
});

describe('4404 malzeme etiketi adım numaraları', () => {
  const a = (id: number, opNo: number, istasyonId: number | null, statuId: number | null, durum = 'bekliyor', onculOpNolari: number[] | null = null) =>
    ({ id, sira: opNo / 10, opNo, ad: `Adım ${String(opNo)}`, istasyonId, durum, statuId, onculOpNolari });
  // OP 10 torna (1), OP 20 dış işlem (istasyonsuz), OP 90 paketleme depo istasyonunda (9).
  const rota = [a(1, 10, 1, 101), a(2, 20, null, 102), a(9, 90, 9, null)];
  test('4666 adım çıktısı parçada yapıldığı çıktığı adım; adımsız teslimde sonraki rotadaki sıradaki adım', () => {
    const op = teslimEtiketAdimlari(rota, 1, null, 101);
    assert.deepEqual([op.kaynak?.opNo, op.hedef?.opNo, op.bagli], [10, 20, false], 'OP 90 değil OP 20');
    const bagli = teslimEtiketAdimlari(rota, 1, 9, 102);
    assert.deepEqual([bagli.kaynak?.opNo, bagli.hedef?.opNo, bagli.bagli], [20, 90, true]);
  });
  test('statüsüz parçada sonraki yalnız kayıttaki adım, yapıldığı kaynak istasyonda ondan önceki son adım', () => {
    const iki = [a(1, 10, 1, null, 'tamam'), a(2, 20, 2, null), a(3, 30, 1, null), a(4, 40, 3, null), a(5, 50, 1, null)];
    const op = (k: number | null, h: number | null) => { const r = teslimEtiketAdimlari(iki, k, h, null); return [r.kaynak?.opNo ?? null, r.hedef?.opNo ?? null]; };
    assert.deepEqual(op(1, 2), [10, 20]);
    assert.deepEqual(op(1, 4), [30, 40]);
    assert.deepEqual(op(null, 5), [null, 50]);
    assert.deepEqual(op(2, null), [20, null], 'kayıtta adım yok: tahmin edilmez');
    assert.deepEqual(op(9, 999), [null, null], 'rotada olmayan kayıt');
    assert.deepEqual(teslimEtiketAdimlari([], 1, 2, null).hedef, null);
  });
});

describe('4666 teslimin adımı parçanın rotadaki yerinden', () => {
  const a = (id: number, opNo: number, istasyonId: number | null, statuId: number | null, durum = 'bekliyor', onculOpNolari: number[] | null = null) =>
    ({ id, sira: opNo / 10, opNo, ad: `Adım ${String(opNo)}`, istasyonId, durum, statuId, onculOpNolari });
  const DEPO = 9;
  const dogrusal = [a(1, 10, 1, 101, 'tamam'), a(2, 20, null, 102), a(3, 30, 3, 103), a(8, 80, 4, 108), a(9, 90, DEPO, null)];
  test('kabul 1: OP 10 parçası depo istasyonuna gider, OP 20 dış işlem: teslim adımsız, OP 90 yazılmaz', () => {
    assert.equal(teslimAdimiBul(dogrusal, 101, DEPO), null);
    assert.equal(parcaninCiktigiAdim(dogrusal, 101)?.opNo, 10);
    assert.equal(parcaninSiradakiAdimi(dogrusal, 101)?.opNo, 20);
  });
  test('4706: malzemesi bitmiş kartın adımı, malzemeyi harcayanın bitmemiş sonrakisidir; harcayan bilinmiyorsa ilk açık adım', () => {
    assert.equal(islenenLotunAdimi(dogrusal, 2)?.opNo, 30);
    assert.equal(islenenLotunAdimi(dogrusal, null)?.opNo, 20);
    assert.equal(islenenLotunAdimi(dogrusal, 9), null);
  });
  test('kabul 2: OP 80 parçası aynı istasyona gider: OP 90', () => {
    assert.equal(teslimAdimiBul(dogrusal, 108, DEPO)?.opNo, 90);
  });
  test('kabul 3: OP 10 ve OP 30 aynı istasyonda, OP 20 parçası OP 30a bağlanır; OP 10 açık olsa da yazılmaz', () => {
    const r = [a(1, 10, 5, 101), a(2, 20, 6, 102), a(3, 30, 5, 103)];
    assert.equal(teslimAdimiBul(r, 102, 5)?.opNo, 30);
    assert.equal(teslimAdimiBul(r, 101, 5), null, 'OP 10 parçası OP 20 istasyonunda değil');
  });
  test('kabul 4: statüsüz hammadde ilk adımın istasyonuna gider: bugünkü kural (bitmemiş ilk adım, iptal ve tamam atlanır)', () => {
    const r = [a(1, 10, 5, 101, 'tamam'), a(2, 20, 5, 102, 'iptal'), a(3, 30, 5, 103), a(4, 40, 5, null)];
    assert.equal(teslimAdimiBul(r, null, 5)?.opNo, 30);
    assert.equal(teslimAdimiBul(r, null, 7), null);
    assert.equal(teslimAdimiBul(r, null, null), null);
  });
  test('kabul 7: iptal edilmiş ara adım atlanır', () => {
    const r = [a(1, 10, 1, 101), a(2, 20, 2, 102, 'iptal'), a(3, 30, 3, 103)];
    assert.equal(teslimAdimiBul(r, 101, 3)?.opNo, 30);
    assert.equal(teslimAdimiBul(r, 101, 2), null, 'iptal adıma bağlanmaz');
    assert.equal(parcaninSiradakiAdimi(r, 101)?.opNo, 30);
  });
  test('kabul 7: dallı rotada hemen sonraki öncül bağıyla; aynı istasyonda iki aday varsa sırası küçük olan', () => {
    // OP 10 -> (OP 20 | OP 30) -> OP 40; OP 30 ve OP 40 istasyon 7'de, OP 20 istasyon 6'da.
    const r = [a(1, 10, 5, 101, 'bekliyor', []), a(2, 20, 6, 102, 'bekliyor', [10]), a(3, 30, 7, 103, 'bekliyor', [10]), a(4, 40, 7, null, 'bekliyor', [20, 30])];
    assert.equal(teslimAdimiBul(r, 101, 7)?.opNo, 30, 'OP 40 OP 10un ardılı değil');
    assert.equal(teslimAdimiBul(r, 102, 7)?.opNo, 40);
    assert.equal(teslimAdimiBul(r, 101, 6)?.opNo, 20);
    assert.deepEqual(rotadaHemenSonrakiler(r, r[0]!).map((x) => x.opNo), [20, 30]);
    const ikiAday = [a(1, 10, 5, 101, 'bekliyor', []), a(3, 30, 7, 103, 'bekliyor', [10]), a(2, 20, 7, 102, 'bekliyor', [10])];
    assert.equal(teslimAdimiBul(ikiAday, 101, 7)?.opNo, 20);
    const iptalDal = [a(1, 10, 5, 101, 'bekliyor', []), a(2, 20, 6, 102, 'iptal', [10]), a(3, 30, 7, 103, 'bekliyor', [20])];
    assert.equal(teslimAdimiBul(iptalDal, 101, 7)?.opNo, 30, 'iptal dalın ardılı');
  });
  test('statüsü rotada olmayan parça adımsızdır; son adımın ardılı yoktur', () => {
    assert.equal(teslimAdimiBul(dogrusal, 999, DEPO), null);
    assert.equal(parcaninSiradakiAdimi(dogrusal, 999), null);
    assert.deepEqual(rotadaHemenSonrakiler(dogrusal, dogrusal[4]!), []);
  });
  test('5418: iki parça ayrı adım bekliyorsa ya da biri belli değilse sistem adım seçmez', () => {
    assert.equal(ayniAdim([dogrusal[1]!, { ...dogrusal[1]! }])?.opNo, 20);
    assert.equal(ayniAdim([dogrusal[1]!, dogrusal[2]!]), null);
    assert.equal(ayniAdim([dogrusal[1]!, null]), null);
    assert.equal(ayniAdim([]), null);
  });
  test('5419: işlem görmüş parçanın nedeni kalan işlenmemişi ve nasıl gönderileceğini söyler', () => {
    const op20 = { opNo: 20, ad: 'Kaplama' };
    assert.equal(siradakiAdimMetni(op20), 'OP 20 Kaplama');
    const neden = 'Bu parça işlem gördü; işlenmemiş malzeme olarak sepete girmez, taşınmaz, düşülmez.';
    const eldeki = 'Elinizdeki parça işlenmemişse önce buraya getirilişini (taşıma ya da teslim) yazın ya da sayım girin.';
    assert.equal(islenmisParcaEngeli(null, op20), `${neden} Sırada OP 20 Kaplama: kartını okutup Teslim et ile gönderin. ${eldeki}`);
    assert.equal(islenmisParcaEngeli(null, { ...op20, fason: true }), `${neden} Sırada OP 20 Kaplama (fason): Depo işleri'nden gönderin. ${eldeki}`);
    assert.equal(islenmisParcaEngeli('5', null), `Burada 5 işlenmemiş var, gerisi işlem gördü; miktarı azaltın. İşlem görmüş parçanın kartını okutup Teslim et ile gönderin. ${eldeki}`);
    assert.equal(islenmisParcaEngeli(null, op20, 'cikis'), `${neden} ${eldeki}`, 'çıkışta gönderme yolu yazılmaz');
    assert.match(yersizIslenmisEngeli('ORN mil', '0', ['A1', 'B2']), /^ORN mil: depoda 0 işlenmemiş var; A1, B2 yerindeki parça işlem gördü\./);
  });
  test('4475 adıma teslim engeli: adım emrin olmalı, yer adımın istasyonu olmalı; istasyonsuz adımda yer denetlenmez', () => {
    assert.equal(hedefAdimEngeli(undefined, 1), 'Seçilen adım bu emrin adımı değil.');
    assert.equal(hedefAdimEngeli({ opNo: 20, istasyonId: 2 }, 1), 'Teslim yeri seçilen adımın (OP 20) istasyonu değil.');
    assert.equal(hedefAdimEngeli({ opNo: 20, istasyonId: 2 }, 2), null);
    assert.equal(hedefAdimEngeli({ opNo: 20, istasyonId: null }, null), null);
    // İstasyonsuz adımda (fason, elle) teslim yeri denetlenmez: hangi yere gönderilirse gönderilsin engel yok (Test P5).
    assert.equal(hedefAdimEngeli({ opNo: 30, istasyonId: null }, 1), null);
    // 4475 D2: iptal edilmiş adıma teslim edilmez.
    assert.equal(hedefAdimEngeli({ opNo: 20, istasyonId: 2, iptal: true }, 2), 'Seçilen adım (OP 20) iptal edilmiş.');
  });
  test('4404 D6 teslim zinciri: başka kartın lotu çıkar, lotu ayrılamayan teslim ortak', () => {
    const tek = teslimZinciriSecimi({ id: 1, partiId: 20 }, [{ id: 1, partiId: 20 }]);
    assert.deepEqual(tek.haricPartiler, []);
    assert.equal(tek.ortakMi(99), false, 'tek kartta ortak yok');
    const iki = teslimZinciriSecimi({ id: 1, partiId: 20 }, [{ id: 1, partiId: 20 }, { id: 2, partiId: 30 }, { id: 3, partiId: 30 }, { id: 4, partiId: null }, { id: 5, partiId: 20 }]);
    assert.deepEqual(iki.haricPartiler, [30], 'aynı lotlu kol kartı ve lotsuz istisna kartı dışlamaz');
    assert.equal(iki.ortakMi(20), false);
    assert.equal(iki.ortakMi(99), true, 'üretim partisi');
    assert.equal(iki.ortakMi(null), true);
    assert.deepEqual(teslimZinciriSecimi({ id: 4, partiId: null }, [{ id: 4, partiId: null }, { id: 2, partiId: 30 }]).haricPartiler, [30]);
  });
});

// 4481 D2: emirsiz partinin statülü satırları emirlerin rezervine bölünür; rezerv konumsuzdur, bir kez dağıtılır.
describe('sartliSatirPaylari (4762)', () => {
  const p = (serbest: number, l: [number, number][]) => sartliSatirPaylari(BigInt(serbest), l.map(([uretimEmriId, m]) => ({ uretimEmriId, miktar: BigInt(m) }))).map((x) => [x.uretimEmriId, Number(x.miktar)]);
  test('paylar satırın serbestini aşmaz; boş pay yazılmaz', () => {
    assert.deepEqual(p(5, [[7, 2], [3, 2], [9, 0]]), [[3, 2], [7, 2]]);
    assert.deepEqual(p(2, [[3, 3], [7, 2]]), [[3, 2]]);
    assert.deepEqual(p(0, [[3, 3]]), []);
  });
});

describe('sartliHareketPaylari (4835)', () => {
  type H = [emir: number | null, miktar: number];
  const g = (l: readonly H[], kapali: readonly number[] = []) => sartliHareketPaylari(l.map(([emirId, m]) => ({ emirId, miktar: BigInt(m) })), new Set(kapali));
  const s = (...l: H[]) => k([], ...l);
  const k = (kapali: readonly number[], ...l: H[]) => { const r = g(l, kapali); return [Object.fromEntries([...r.kesin].map(([k, v]) => [k, Number(v)])), Number(r.emirsiz)]; };
  test('T1: emirsiz çıkış tek seferde ya da parça parça aynı sonucu verir', () => {
    for (const cikis of [[-3], [-2, -1], [-1, -1, -1]]) assert.deepEqual(s([1, 3], [2, 2], ...cikis.map((m): H => [null, m])), [{ 1: 0, 2: 0 }, 2], String(cikis));
  });
  test('K3, K4, K7, K12: kesin kalan pay, sahipsizin önce gitmesi, sonradan gelen parça', () => {
    assert.deepEqual(s([1, 3], [2, 2], [null, -2]), [{ 1: 1, 2: 0 }, 2]);
    assert.deepEqual(s([1, 3], [null, -2]), [{ 1: 1 }, 0], 'tek emirde belirsiz yok');
    assert.deepEqual(s([1, 3], [2, 2], [null, -5], [2, 2]), [{ 1: 0, 2: 2 }, 0]);
    assert.deepEqual(s([1, 1], [null, 2], [null, -2]), [{ 1: 1 }, 0]);
    assert.deepEqual(s([null, 2], [3, -2], [3, 2]), [{ 3: 2 }, 0]);
  });
  test('T2, T3: emirli çıkış önce kendi payından, sonra sahipsizden, sonra belirsizden, en son ötekilerden', () => {
    assert.deepEqual(s([1, 3], [2, 2], [null, -2], [2, -2]), [{ 1: 1, 2: 0 }, 0]);
    assert.deepEqual(s([1, 3], [3, -1]), [{ 1: 2, 3: 0 }, 0]);
    assert.deepEqual(s([1, 2], [2, 2], [2, -3]), [{ 1: 1, 2: 0 }, 0]);
  });
  test('T10: kapanmış emrin artığı açık emirlerin payından önce gider; iki kapalıdan hangisinin gittiği bilinmeyen pay sahipsizdir', () => {
    assert.deepEqual(k([9], [1, 3], [9, 2], [null, -2]), [{ 1: 3, 9: 0 }, 0]);
    assert.deepEqual(k([9], [1, 3], [9, 2], [null, -3]), [{ 1: 2, 9: 0 }, 0]);
    assert.deepEqual(k([9], [1, 1], [9, 2], [3, -2]), [{ 1: 1, 9: 0, 3: 0 }, 0]);
    assert.deepEqual(k([8, 9], [1, 3], [8, 2], [9, 2], [null, -1], [null, -1]), [{ 1: 3, 8: 1, 9: 1 }, 0]);
  });
  test('satır eksideyken giriş önce açığı kapatır', () => {
    assert.deepEqual(s([1, -2], [2, 3]), [{ 1: 0, 2: 1 }, 0]);
    assert.deepEqual(s([1, -2]), [{ 1: 0 }, -2]);
  });
  test('T4: rastgele dizilerde paylar ile emirsiz satırın toplamıdır, eksi olmaz, kesin pay gerçek paydan büyük değildir', () => {
    let t = 7;
    const r = (n: number): number => { t = (t * 48_271) % 2_147_483_647; return t % n; };
    let kesinGorulen = 0;
    for (let d = 0; d < 1500; d += 1) {
      const gercek = [0, 0, 0, 0]; // 0: sahipsiz
      const l: H[] = [];
      for (let i = 0; i < 12; i += 1) {
        const e = r(4);
        const emir = e === 0 ? null : e;
        const toplam = gercek.reduce((a, b) => a + b, 0);
        if (r(2) === 0 || toplam === 0) {
          const m = 1 + r(4);
          gercek[e]! += m;
          l.push([emir, m]);
        } else {
          const m = 1 + r(toplam);
          let k = m;
          const al = (x: number, enCok: number) => { const a = Math.min(Math.max(0, enCok), k); gercek[x]! -= a; k -= a; };
          if (e !== 0) al(e, gercek[e]!);
          al(0, gercek[0]!);
          // Çekme sınırı: emir öteki emrin kesin payını ancak başka parça kalmayınca alır.
          const { kesin } = g(l);
          if (e !== 0) for (const x of [1, 2, 3]) al(x, gercek[x]! - Number(kesin.get(x) ?? 0n));
          while (k > 0) { const x = 1 + r(3); al(x, Math.min(1, gercek[x]!)); }
          l.push([emir, -m]);
        }
        const p = g(l);
        assert.ok(p.emirsiz >= 0n);
        for (const [x, v] of p.kesin) {
          assert.ok(v >= 0n && Number(v) <= gercek[x]!, JSON.stringify([l, gercek]));
          if (v > 0n) kesinGorulen += 1;
        }
        assert.equal([...p.kesin.values()].reduce((a, b) => a + b, p.emirsiz), BigInt(gercek.reduce((a, b) => a + b, 0)));
      }
    }
    assert.ok(kesinGorulen > 5000, String(kesinGorulen));
  });
});

describe('emirsizStatuPaylari (4481 D2)', () => {
  const p = (satirlar: [number, number][], rezervler: [number, number][]) => [...emirsizStatuPaylari(
    satirlar.map(([id, m]) => ({ id, miktar: BigInt(m) * 1000n })), rezervler.map(([e, m]) => ({ uretimEmriId: e, miktar: BigInt(m) * 1000n })),
  )].map(([id, x]) => [id, x.map((y) => [y.uretimEmriId, Number(y.miktar / 1000n)])]);
  test('tek satır, tek emir: rezerv kadar', () => assert.deepEqual(p([[1, 5]], [[7, 5]]), [[1, [[7, 5]]]]));
  test('iki emir 3 + 2: her biri kendi payını alır; satır 4 iken küçük kimlikli emir önce, toplam satırı aşmaz', () => {
    assert.deepEqual(p([[1, 5]], [[9, 2], [8, 3]]), [[1, [[8, 3], [9, 2]]]]);
    assert.deepEqual(p([[1, 4]], [[8, 3], [9, 2]]), [[1, [[8, 3], [9, 1]]]]);
  });
  test('iki konum: pay bir kez dağıtılır, ilk satırda karşılanan ikinci satırda görünmez', () => {
    assert.deepEqual(p([[1, 4], [2, 5]], [[8, 3], [9, 2]]), [[1, [[8, 3], [9, 1]]], [2, [[9, 1]]]]);
  });
  test('rezerv yoksa ya da satır boşsa pay yok', () => {
    assert.deepEqual(p([[1, 5]], []), []);
    assert.deepEqual(p([[1, 0]], [[8, 3]]), []);
  });
  test('4985: yeri bilinmeyen ayrılan önce bitmiş işten artan olmayan parçadan karşılanır; yetmezse ondan', () => {
    const q = (rezerv: number) => [...emirsizStatuPaylari([{ id: 1, miktar: 3000n, artan: 3000n }, { id: 2, miktar: 4000n, artan: 1000n }], [{ uretimEmriId: 8, miktar: BigInt(rezerv) * 1000n }])]
      .map(([id, x]) => [id, x.map((y) => Number(y.miktar / 1000n))]);
    assert.deepEqual([q(3), q(5), q(9)], [[[2, [3]]], [[1, [2]], [2, [3]]], [[1, [3]], [2, [4]]]]);
  });
  // 4700: emir önce kendi ürettiği satırdan alır; her durumda satırın toplamı miktarını, emrin toplamı rezervini aşmaz.
  const k = (satirlar: [number, number][], rezervler: [number, number][], kendi: [satir: number, emir: number, miktar: number][]) => {
    const m = new Map<number, { uretimEmriId: number; miktar: bigint }[]>();
    for (const [s, e, x] of kendi) m.set(s, [...(m.get(s) ?? []), { uretimEmriId: e, miktar: BigInt(x) }]);
    const c = [...emirsizStatuPaylari(satirlar.map(([id, x]) => ({ id, miktar: BigInt(x) })), rezervler.map(([e, x]) => ({ uretimEmriId: e, miktar: BigInt(x) })), m)]
      .map(([id, x]): [number, [number, number][]] => [id, x.map((y) => [y.uretimEmriId, Number(y.miktar)])]);
    const topla = (x: [number, number][]) => x.reduce((t, y) => t + y[1], 0);
    for (const [id, x] of c) assert.ok(topla(x) <= satirlar.find((s) => s[0] === id)![1], 'satır aşılmaz');
    for (const [e, r] of rezervler) assert.ok(topla(c.flatMap(([, x]) => x.filter((y) => y[0] === e))) <= r, 'rezerv aşılmaz');
    assert.equal(topla(c.flatMap(([, x]) => x)), Math.min(topla(satirlar), topla(rezervler)), 'dağıtılan toplam, kendi parçası olsa da olmasa da aynı');
    return c;
  };
  test('eski giriş başka emrin artığıysa pay emrin kendi satırından; yetmezse kalanı artıktan', () => {
    assert.deepEqual(k([[1, 5], [2, 8]], [[9, 8]], [[2, 9, 8]]), [[2, [[9, 8]]]]);
    assert.deepEqual(k([[1, 5], [2, 8]], [[9, 10]], [[2, 9, 8]]), [[1, [[9, 2]]], [2, [[9, 8]]]]);
    assert.deepEqual(k([[1, 5], [2, 8]], [[9, 6]], [[2, 9, 8]]), [[2, [[9, 6]]]], 'pay rezervle sınırlı');
  });
  test('küçük kimlikli emir öteki emrin satırını almaz; aynı satırda her emir kendi netini alır', () => {
    assert.deepEqual(k([[1, 8], [2, 5]], [[7, 5], [9, 8]], [[1, 9, 8], [2, 7, 5]]), [[1, [[9, 8]]], [2, [[7, 5]]]]);
    assert.deepEqual(k([[1, 8]], [[7, 8], [9, 3]], [[1, 7, 5], [1, 9, 3]]), [[1, [[7, 5], [9, 3]]]]);
    assert.deepEqual(k([[1, 9]], [[7, 8], [9, 3]], [[1, 7, 5], [1, 9, 3]]), [[1, [[7, 6], [9, 3]]]], 'iki geçişin payı tek satırda birleşir');
  });
  test('netler satırdan çoksa küçük kimlik önce; eksi net pay vermez', () => {
    assert.deepEqual(k([[1, 6]], [[7, 5], [9, 3]], [[1, 7, 5], [1, 9, 3]]), [[1, [[7, 5], [9, 1]]]]);
    assert.deepEqual(k([[1, 4], [2, 4]], [[9, 4]], [[1, 9, -2], [2, 9, 4]]), [[2, [[9, 4]]]]);
  });
  // 4822: eksi, ayrılana yalnız emrin kendi satırlarında duran ve ayrılanın karşılamadığı parçası kadar eklenir.
  const ek = (satirlar: [number, number][], rezervler: [emir: number, ayrilan: number, eksi: number][], kendi: [satir: number, emir: number, miktar: number][]) =>
    [...emirsizStatuPaylari(satirlar.map(([id, x]) => ({ id, miktar: BigInt(x) })), rezervler.map(([e, x, y]) => ({ uretimEmriId: e, miktar: BigInt(x), eksi: BigInt(y) })),
      new Map(satirlar.map(([id]) => [id, kendi.filter((k) => k[0] === id).map(([, e, x]) => ({ uretimEmriId: e, miktar: BigInt(x) }))])))]
      .map(([id, x]): [number, [number, number][]] => [id, x.map((y) => [y.uretimEmriId, Number(y.miktar)])]);
  test('4822: eksi kadar pay kendi satırından gelir; üretilmeyen parça ve öteki emrin ayrılanı alınmaz', () => {
    assert.deepEqual(ek([[1, 15]], [[7, 3, 3], [9, 4, 0]], [[1, 7, 6], [1, 9, 4]]), [[1, [[7, 6], [9, 4]]]]);
    assert.deepEqual(ek([[1, 15]], [[7, 0, 5]], [[1, 7, 3]]), [[1, [[7, 3]]]], 'üretilenden fazlası sayıldı');
    assert.deepEqual(ek([[1, 9]], [[7, 0, 3]], []), [], 'hiç üretilmedi');
    assert.deepEqual(ek([[1, 6], [2, 4]], [[7, 0, 6], [9, 4, 0]], [[1, 7, 6]]), [[1, [[7, 6]]], [2, [[9, 4]]]]);
    assert.deepEqual(ek([[1, 3], [2, 4]], [[7, 0, 6], [9, 4, 0]], [[1, 7, 6]]), [[1, [[7, 3]]], [2, [[9, 4]]]], 'satırından eksilen kısım öteki satırdan tamamlanmaz');
    assert.deepEqual(ek([[1, 5], [2, 3]], [[7, 5, 4]], [[2, 7, 3]]), [[1, [[7, 2]]], [2, [[7, 3]]]], 'kendi parçası ayrılandan azsa eksi pay eklemez');
  });
  test('4822: rastgele dağılımda satır aşılmaz, pay eksi olmaz, en çok ayrılan + eksi; eksi arttıkça emrin toplam payı azalmaz', () => {
    let t = 4822;
    const r = (n: number): number => { t = (t * 1103515245 + 12345) % 2147483648; return Math.floor((t / 2147483648) * n); };
    for (let i = 0; i < 2000; i += 1) {
      const satirlar = Array.from({ length: 1 + r(4) }, (_, n): [number, number] => [n + 1, r(12) - 2]);
      const rezervler = Array.from({ length: 1 + r(4) }, (_, n): [number, number, number] => [n + 10, r(9) - 1, r(3) === 0 ? r(8) : 0]);
      const kendi = satirlar.flatMap(([s]) => rezervler.map(([e]): [number, number, number] => [s, e, r(9) - 2]));
      const c = ek(satirlar, rezervler, kendi);
      for (const [id, x] of c) {
        assert.ok(x.every((y) => y[1] > 0));
        assert.ok(x.reduce((n, y) => n + y[1], 0) <= satirlar.find((s) => s[0] === id)![1]);
      }
      const toplam = (l: typeof c, e: number) => l.flatMap(([, x]) => x).filter((y) => y[0] === e).reduce((n, y) => n + y[1], 0);
      for (const [e, a, y] of rezervler) assert.ok(toplam(c, e) <= Math.max(a, 0) + y);
      const eksisiz = ek(satirlar, rezervler.map(([e, a]) => [e, a, 0]), kendi);
      const [e] = rezervler[0]!;
      const yalniz = ek(satirlar, rezervler.map(([k, a, y], n) => [k, a, n === 0 ? y : 0]), kendi);
      assert.ok(toplam(yalniz, e) >= toplam(eksisiz, e));
    }
  });
});

test('4940 lotsuzSatirAcigi: satırın eksisi ya da ötekiler düşülünce kalan eksi, hangisi büyükse; en çok ailenin kendi eksisi', () => {
  const acik = (bakiye: bigint, kendi: bigint, oteki: bigint) => lotsuzSatirAcigi({ bakiye, kendi, oteki });
  assert.deepEqual([acik(-2n, -2n, 0n), acik(1n, -2n, 3n), acik(0n, -2n, 2n), acik(-1n, -3n, 2n)], [2n, 2n, 2n, 3n]);
  // Sayım farkı: fazlası eksiyi kapatır, eksiği ailenin eksisini büyütmez.
  assert.deepEqual([acik(0n, -2n, 0n), acik(3n, -2n, 3n), acik(2n, -2n, 3n), acik(0n, -2n, 3n), acik(-4n, -2n, 0n)], [0n, 0n, 1n, 2n, 2n]);
  // Ötekilerin eksisi: satırda duran eksi kadarı açıktır; kendi eksisi olmayan ailenin açığı yoktur.
  assert.deepEqual([acik(-5n, -5n, -5n), acik(0n, -5n, 0n), acik(-3n, 0n, -3n), acik(-3n, 2n, -5n)], [5n, 0n, 0n, 0n]);
});

describe('4492: sayım düzeltmesinde açık eksi önce kapanır', () => {
  test('eksiOnceGeriCevir: pay partisiz satırlardan önce, gerçek bakiyeyle sınırlı; kalan bugünkü sırayla; pay 0 iken sıra değişmez', () => {
    const satir = (ad: string, partiId: number | null, serbest: string) => ({ ad, partiId, serbest });
    const kaynaklar = [satir('parti', 7, '3'), satir('partisiz', null, '0.6')];
    const al = (istenen: bigint, pay: bigint) => eksiOnceGeriCevir(kaynaklar, istenen, pay).map((x) => [x.ad, x.miktar]);
    assert.deepEqual(al(600n, 600n), [['partisiz', 600n]], 'eksi payı önce');
    assert.deepEqual(al(600n, 0n), [['parti', 600n]], 'eksi yoksa bugünkü sıra');
    assert.deepEqual(al(1200n, 600n), [['partisiz', 600n], ['parti', 600n]], 'pay yetmezse kalan bugünkü sırayla');
    assert.deepEqual(al(600n, 1200n), [['partisiz', 600n]], 'istenenden çok geri çevrilmez');
    assert.deepEqual(eksiOnceGeriCevir([satir('parti', 7, '3'), satir('partisiz', null, '0.3')], 1200n, 1200n).map((x) => [x.ad, x.miktar]),
      [['partisiz', 300n], ['parti', 900n]], 'pay partisiz satırın bakiyesini aşmaz (Risk U1)');
    assert.deepEqual(eksiOnceGeriCevir([satir('partisiz', null, '1'), satir('parti', 7, '3')], 1500n, 600n).map((x) => [x.ad, x.miktar]),
      [['partisiz', 1000n], ['parti', 500n]], 'aynı satır payla ve sırayla alınınca birleşir');
  });
  test('4989: geri çevrilen parça önce emrin, sonra geldiği emrin, sonra kimsenin; öteki emrinkine en son geçilir', () => {
    // Emir 1, geldiği emir 9, öteki emir 2.
    const kesin: Record<string, ReadonlyMap<number, bigint>> = {
      otekinin: new Map([[2, 5000n]]), ustun: new Map([[9, 1000n], [2, 1000n]]), kendi: new Map([[1, 2000n], [2, 1000n]]), sahipsiz: new Map([[2, 1000n]]),
    };
    const satir = (ad: string, serbest: string, partiId: number | null = 7) => ({ ad, partiId, serbest });
    const satirlar = [satir('otekinin', '5'), satir('sahipsiz', '3'), satir('ustun', '2'), satir('kendi', '3')];
    const sinirlar = geriCevirmeSinirlari<(typeof satirlar)[number]>(1, [9], (k) => ({ serbest: BigInt(k.serbest) * 1000n, kesin: kesin[k.ad]! }));
    const al = (istenen: bigint, sira = satirlar) => Object.fromEntries(eksiOnceGeriCevir(satirlar, istenen, 0n, { sira, sinirlar }).map((x) => [x.ad, x.miktar]));
    assert.deepEqual(al(2000n), { kendi: 2000n });
    assert.deepEqual(al(3000n), { kendi: 2000n, ustun: 1000n });
    assert.deepEqual(al(5000n), { kendi: 2000n, ustun: 1000n, sahipsiz: 2000n });
    assert.deepEqual(al(6000n), { kendi: 2000n, ustun: 1000n, sahipsiz: 2000n, otekinin: 1000n });
    assert.deepEqual(al(13000n), { otekinin: 5000n, sahipsiz: 3000n, ustun: 2000n, kendi: 3000n }, 'toplam bakiyeyi aşmaz');
    const ikisi = [satir('a', '2'), satir('b', '2')];
    const benim = geriCevirmeSinirlari<(typeof ikisi)[number]>(1, [], () => ({ serbest: 2000n, kesin: new Map([[1, 2000n]]) }));
    assert.deepEqual(eksiOnceGeriCevir(ikisi, 2000n, 0n, { sira: [...ikisi].reverse(), sinirlar: benim }).map((x) => x.ad), ['b'], 'kendi payında verilen sıra');
    const eksili = [satir('partisiz', '1', null), satir('kendi', '3')];
    const s2 = geriCevirmeSinirlari<(typeof eksili)[number]>(1, [], (k) => ({ serbest: BigInt(k.serbest) * 1000n, kesin: new Map([[1, BigInt(k.serbest) * 1000n]]) }));
    assert.deepEqual(eksiOnceGeriCevir(eksili, 2500n, 1000n, { sira: eksili, sinirlar: s2 }).map((x) => [x.ad, x.miktar]), [['partisiz', 1000n], ['kendi', 1500n]], 'eksi payı bir kez sayılır');
  });
  test('eksiOnceGeriAlimi: açık eksili yerin onaylı eksi partisiz çıkışı önce, açık eksi kadar; eksi kapalıysa sıra değişmez', () => {
    const cikis = (id: number, miktar: string, partiId: number | null, onayliEksi: boolean, statuId: number | null = 5) =>
      ({ id, miktar, konumId: 1, partiId, statuId, kaliteDurumu: 'serbest' as const, onayliEksi });
    const liste = [cikis(3, '0.6', 9, false), cikis(2, '0.6', null, true), cikis(1, '0.6', 8, false)];
    const ozet = (a: ReturnType<typeof eksiOnceGeriAlimi<ReturnType<typeof cikis>>>) => a.map((x) => [x.cikislar.map((h) => h.id), x.miktar]);
    assert.deepEqual(ozet(eksiOnceGeriAlimi(liste, new Map([[eksiYeri(1, 5), 600n]]), 600n)), [[[2], 600n], [[3, 1], 0n]], 'açık eksi önce');
    assert.deepEqual(ozet(eksiOnceGeriAlimi(liste, new Map([[eksiYeri(1, 5), 0n]]), 600n)), [[[3, 2, 1], 600n]], 'eksi kapalı: en yeniden');
    assert.deepEqual(ozet(eksiOnceGeriAlimi(liste, new Map(), 600n)), [[[3, 2, 1], 600n]]);
    assert.deepEqual(ozet(eksiOnceGeriAlimi(liste, new Map([[eksiYeri(1, 5), 600n]]), 1200n)), [[[2], 600n], [[3, 1], 600n]], 'kalan bugünkü sırayla');
    const iki = [cikis(5, '0.6', null, true), cikis(4, '0.6', null, true), cikis(3, '0.6', 9, false)];
    assert.deepEqual(ozet(eksiOnceGeriAlimi(iki, new Map([[eksiYeri(1, 5), 600n]]), 1200n)), [[[5], 600n], [[4, 3], 600n]],
      'öne alınan açık eksiyi aşmaz (Risk U2); fazlası bugünkü sırada');
    assert.deepEqual(ozet(eksiOnceGeriAlimi([cikis(2, '0.6', null, true, null)], new Map([[eksiYeri(1, 5), 600n]]), 600n)), [[[2], 600n]], 'başka yerin eksisi öne alınmaz');
  });
});

describe('4494 D2: kartın lotu emrin tek mal kabul lotu', () => {
  test('tek lot ve engel yok -> lot; aynı lot iki kez -> lot; iki lot, üretim çıktısı lot ya da lot yok -> null (lot uydurulmaz)', () => {
    assert.equal(kartLotuSec([{ id: 7, uretimEmriId: null }]), 7);
    assert.equal(kartLotuSec([{ id: 7, uretimEmriId: null }, { id: 7, uretimEmriId: null }]), 7);
    assert.equal(kartLotuSec([{ id: 7, uretimEmriId: null }, { id: 8, uretimEmriId: null }]), null);
    assert.equal(kartLotuSec([{ id: 7, uretimEmriId: 3 }]), null);
    assert.equal(kartLotuSec([]), null);
  });
});

describe('4817: gözdeki lotun sepet satırı', () => {
  const s = (id: number, refakatPartisiId: number | null, kart = refakatPartisiId) => ({ id, refakatPartisiId, kart });
  const sec = (kart: number | null, ...l: ReturnType<typeof s>[]) => sepetSatiriSec(l, kart)?.id ?? null;
  test('kart kendi satırına, yoksa kartsız satıra; başka kartın satırına düşmez', () => {
    assert.equal(sec(5, s(1, null), s(2, 5)), 2);
    assert.equal(sec(5, s(1, 4), s(2, null)), 2);
    assert.equal(sec(5, s(1, 4)), null);
    assert.equal(sec(5), null);
  });
  test('birleşen kartın satırı bulunur; kartın kendi numarasını taşıyan satır önce gelir', () => {
    assert.equal(sec(5, s(1, 4, 5)), 1);
    assert.equal(sec(5, s(1, 4, 5), s(2, 5)), 2);
  });
  test('kartsız okutma kartsız satıra, yoksa tek satıra; iki kart varsa hiçbirine', () => {
    assert.equal(sec(null, s(1, 4), s(2, null)), 2);
    assert.equal(sec(null, s(1, 4)), 1);
    assert.equal(sec(null, s(1, 4), s(2, 5)), null);
  });
});

describe('4703: numarasız kartın payı ve kalanı', () => {
  const pay = (serbest: bigint, ...netler: [boolean, bigint][]) => kartPayi(serbest, netler.map(([kendi, net]) => ({ kendi, net })));
  test('pay: kendi neti; sahipsiz miktar her karta, başka emrin artısı hiçbirine; serbesti ve sıfırı aşmaz', () => {
    assert.equal(pay(20n, [true, 10n], [false, 10n]), 10n);
    assert.equal(pay(10n, [false, 10n]), 0n);
    assert.equal(pay(25n, [true, 10n], [false, 10n]), 15n);
    assert.equal(pay(8n, [true, -2n], [false, 10n]), 0n);
    assert.equal(pay(8n, [true, 10n], [false, -2n]), 8n);
    assert.equal(pay(10n, [true, 1n], [false, 10n], [false, -3n]), 1n, 'bir emrin eksiği ötekinin payını sahipsiz göstermez');
    assert.equal(pay(-3n, [true, 5n]), 0n);
  });
  test('paylı satır: üretim yeri ya da statülü; depodaki statüsüz satır serbest stoktur', () => {
    assert.deepEqual(['istasyon', 'ara_alan', 'yolda', 'fason', 'uretim_cikisi'].map((t) => kartPayliSatir(t, null)), [true, true, true, true, true]);
    assert.deepEqual(['raf_gozu', 'kabul', 'depo_zemini'].map((t) => kartPayliSatir(t, null)), [false, false, false]);
    assert.equal(kartPayliSatir('raf_gozu', 5), true);
  });
  test('kalan: kart, emir ve ağaç kalanının en azı; kart ihtiyacı üç haneye yukarı; adetsiz kartta emrin kalanı', () => {
    const bos = { ihtiyac: 10_000n, verilen: 0n };
    assert.deepEqual(kartKalani({ adet: 5, emirAdet: 10, karta: 1_000n, emir: bos, agac: bos }), { ihtiyac: 5_000n, kalan: 4_000n });
    assert.deepEqual(kartKalani({ adet: 5, emirAdet: 10, karta: 0n, emir: { ihtiyac: 10_000n, verilen: 8_000n }, agac: bos }), { ihtiyac: 5_000n, kalan: 2_000n });
    assert.deepEqual(kartKalani({ adet: 5, emirAdet: 10, karta: 0n, emir: bos, agac: { ihtiyac: 20_000n, verilen: 25_000n } }), { ihtiyac: 5_000n, kalan: 0n });
    assert.equal(kartKalani({ adet: 1, emirAdet: 3, karta: 0n, emir: { ihtiyac: 1_000n, verilen: 0n }, agac: bos }).ihtiyac, 334n);
    assert.deepEqual(kartKalani({ adet: null, emirAdet: 10, karta: 9_000n, emir: { ihtiyac: 10_000n, verilen: 3_000n }, agac: bos }), { ihtiyac: 10_000n, kalan: 7_000n });
  });
  test('fazla notu yalnız kalanı aşınca; engel başka emri söyler', () => {
    assert.equal(kartFazlaNotu(10_000n, 10_000n), null);
    assert.match(kartFazlaNotu(10_000n, 40_000n)!, /^kartın kalanından 30(\.000)? fazla/);
    assert.match(kartPayiEngeli('UE-000001-P1', 0n), /malzemesi yok; buradaki başka emrin/);
  });
});

describe('4707 Türkiye haritasında dışarıdaki işler', () => {
  const bos = { stok: [], adimlar: [], gidisler: [], sevkGunu: () => null, tedarikci: () => true };
  const adim = (ek: object = {}) => ({ uretimEmriId: 1, firmaId: 5, opNo: 20, adim: 'Kaplama', gonderilen: 9, donen: 0, hurda: 0, termin: '2026-12-20', gecikme: 2, ...ek });
  const stok = (ek: object = {}) => ({ firmaId: 5, yer: 'fason' as const, malzemeId: 7, miktar: '9', uretimEmriId: 1 as number | null, netler: [] as { uretimEmriId: number; net: string }[], ...ek });
  const ozet = (g: Partial<Parameters<typeof disFirmaIsleri>[0]>) => (disFirmaIsleri({ ...bos, ...g }).get(5) ?? []).map((i) => [i.yer, i.uretimEmriId, i.miktar]);

  test('emirlerin neti bakiyeyi aşarsa kırpılır, artan emirsiz yazılır: toplam hep bakiyedir', () => {
    assert.deepEqual(ozet({ stok: [stok({ miktar: '10', uretimEmriId: null, netler: [{ uretimEmriId: 1, net: '6' }, { uretimEmriId: 2, net: '9' }] })] }), [['firmada', 1, '6'], ['firmada', 2, '4']]);
    assert.deepEqual(ozet({ stok: [stok({ miktar: '10.5', uretimEmriId: null, netler: [{ uretimEmriId: 1, net: '4' }] })] }), [['firmada', 1, '4'], ['firmada', null, '6.5']]);
  });
  test('aynı emir ve kartın partileri toplanır; yolda ve firmada ayrı satırdır', () => {
    assert.deepEqual(ozet({ stok: [stok({ miktar: '3' }), stok({ miktar: '2' }), stok({ yer: 'yolda', miktar: '4' })] }), [['firmada', 1, '5'], ['yolda', 1, '4']]);
  });
  test('üretimdeki adet miktarı değiştirmez; adım yalnız tekse yazılır, birden çoksa en erken termin ve en büyük gecikme kalır', () => {
    const [tek] = disFirmaIsleri({ ...bos, stok: [stok({ miktar: '4' })], adimlar: [adim({ gonderilen: 40 })] }).get(5)!;
    assert.deepEqual([tek?.miktar, tek?.opNo, tek?.adim, tek?.tarih, tek?.gecikme], ['4', 20, 'Kaplama', '2026-12-20', 2]);
    const [iki] = disFirmaIsleri({ ...bos, stok: [stok()], adimlar: [adim(), adim({ opNo: 40, termin: '2026-12-18', gecikme: 4 })] }).get(5)!;
    assert.deepEqual([iki?.opNo, iki?.adim, iki?.tarih, iki?.gecikme], [null, null, '2026-12-18', 4]);
    const [donmus] = disFirmaIsleri({ ...bos, stok: [stok()], adimlar: [adim({ donen: 8, hurda: 1 }), adim({ opNo: 40, firmaId: 6 })] }).get(5)!;
    assert.deepEqual([donmus?.opNo, donmus?.gecikme], [null, null], 'hepsi dönmüş ya da başka firmanın adımı yazılmaz');
  });
  test('yoldaki parça: fason adımı ya da tedarikçi ise fason, değilse müşteri sevki ve işin günü', () => {
    const tur = (g: Partial<Parameters<typeof disFirmaIsleri>[0]>) => disFirmaIsleri({ ...bos, stok: [stok({ yer: 'yolda' })], sevkGunu: () => '2026-12-23', ...g }).get(5)!.map((i) => [i.tur, i.tarih]);
    assert.deepEqual(tur({ tedarikci: () => false }), [['sevkiyat', '2026-12-23']]);
    assert.deepEqual(tur({ tedarikci: () => false, adimlar: [adim()] }), [['fason', '2026-12-20']]);
    assert.deepEqual(tur({}), [['fason', null]]);
  });
  test('gidecek parça ayrı satırdır, gecikme taşımaz; sıfır ya da firmasız gidiş yazılmaz', () => {
    const g = (ek: object) => ({ uretimEmriId: 1, firmaId: 5, malzemeNo: 7, opNo: 20, gidecek: 3, ...ek });
    const l = disFirmaIsleri({ ...bos, adimlar: [adim()], gidisler: [g({}), g({ gidecek: 0 }), g({ firmaId: null })] });
    assert.deepEqual([...l].map(([f, i]) => [f, i.map((x) => [x.yer, x.miktar, x.adim, x.gecikme])]), [[5, [['gidecek', '3', 'Kaplama', null]]]]);
  });
});

test('4750 işlenmemiş girdi: teslim alınmış, statüsüz ve ürün olmayan satır, istasyondaki son adım parçaya statü veriyorsa', () => {
  const adimlar = [{ sira: 2, opNo: 20, istasyonId: 1, statuId: 120 }, { sira: 1, opNo: 10, istasyonId: 1, statuId: null }, { sira: 3, opNo: 30, istasyonId: 2, statuId: null }];
  const x = { koken: 'teslim' as const, malzemeId: 5, statuId: null };
  assert.equal(islenmemisGirdi(x, 9, adimlar, 1), true);
  assert.deepEqual([islenmemisGirdi({ ...x, koken: 'uretim' }, 9, adimlar, 1), islenmemisGirdi({ ...x, koken: null }, 9, adimlar, 1), islenmemisGirdi({ ...x, statuId: 110 }, 9, adimlar, 1),
    islenmemisGirdi(x, 5, adimlar, 1), islenmemisGirdi(x, 9, adimlar, 2), islenmemisGirdi(x, 9, adimlar, 3)], [false, false, false, false, false, false]);
  const reworklu = [...adimlar, { sira: 4, opNo: 21, istasyonId: 1, statuId: null, ugramaz: true }];
  assert.equal(islenmemisGirdi(x, 9, reworklu, 1), true, 'uğranmayan rework adımı istasyonun son adımı değildir');
});

describe('fason dönüşünün siparişe teslimi (4828)', () => {
  const kart = { stokBirimi: 'kg', kgBasina: 1, birimKg: null, alisBirimi: 'Boy', alisKatsayisi: '10' };
  const teslim = (siparisBirimi: string, k: Parameters<typeof fasonTeslimMiktari>[0]['kart'] = kart) => fasonTeslimMiktari({ adet: '2', stokMiktari: '5', siparisBirimi, kart: k });
  test('adet siparişe dönen adet, öteki birime kartın karşılığı; bilinmeyen birim null', () => {
    assert.deepEqual(['adet', ' ADET ', 'kg', 'boy', 'm2'].map((b) => teslim(b)), ['2', '2', '5', '0.5', null]);
  });
  test('parça başına birden çok birim giden adetli kartta da sipariş adedi dönen adettir', () => {
    assert.equal(teslim('adet', { ...kart, stokBirimi: 'adet', kgBasina: null }), '2');
  });
  test('kartı ya da stok birimi bilinmeyen dönüş yalnız adet siparişe yazılır', () => {
    assert.deepEqual([teslim('adet', undefined), fasonTeslimMiktari({ adet: '2', stokMiktari: '5', siparisBirimi: 'kg', kart: undefined }), teslim('kg', { ...kart, stokBirimi: null })], ['2', null, null]);
  });
});

test('4825: firma konumu yalnız yolda ve fasondur', () => {
  assert.deepEqual((['fason', 'yolda', 'kabul', 'raf_gozu', 'karantina', 'istasyon'] as const).filter((x) => firmaKonumuMu(x)), ['fason', 'yolda']);
});

test('4842 işlenmemiş hammaddenin sonraki yeri işleneceği adımdandır; ondan sonra fason varsa daha sonraki istasyon yazılmaz', () => {
  const a = (opNo: number, istasyonId: number | null, ek: object = {}) => ({ sira: opNo / 10, opNo, istasyonId, statuId: null, ad: `Adım ${String(opNo)}`, ...ek });
  const ops = (...n: number[]) => new Set(n);
  const donen = [a(10, 1), a(20, null), a(30, 1), a(40, 2)];
  const fason = { yok: 'fason', adim: { opNo: 20, ad: 'Adım 20' }, cikisOpNo: 10 };
  assert.deepEqual(hammaddeninSonrakiYeri(donen, 1, ops(10)), fason);
  assert.deepEqual(hammaddeninSonrakiYeri(donen, 1, ops()), fason, 'girdi alan adım bilinmiyorsa ilk adım');
  assert.deepEqual(hammaddeninSonrakiYeri(donen, 1, ops(30)), { istasyonId: 2, opNo: 40 }, 'yalnız OP30 alıyorsa OP30dan sonrası');
  assert.deepEqual(hammaddeninSonrakiYeri([a(10, 1), a(20, 1), a(30, 2)], 1, ops(10)), { istasyonId: 2, opNo: 30 }, 'aynı istasyondaki ardışık adım atlanır');
  assert.deepEqual(hammaddeninSonrakiYeri([a(10, 1), a(15, 9, { ugramaz: true }), a(20, 1)], 1, ops(10)), { yok: 'son-adim' });
  assert.deepEqual(hammaddeninSonrakiYeri(donen, 7, ops(10)), { yok: 'rota-disi' });
  assert.deepEqual(hammaddeninSonrakiYeri(donen, 1, ops(40)), { istasyonId: 2, opNo: 40 }, 'buradaki adımlar almıyorsa alan adımın istasyonu');
  assert.deepEqual(hammaddeninSonrakiYeri([a(10, 1), a(20, 3), a(30, 1), a(40, 2)], 1, ops(40)), { istasyonId: 2, opNo: 40 }, 'geriye, OP20ye önerilmez');
  assert.deepEqual(hammaddeninSonrakiYeri(donen, 1, ops(20)), fason, 'alan adım fason');
  // Depodan: malzemenin gideceği yer onu alan adımdır.
  const once = [a(10, null), a(20, 2), a(30, 3)];
  assert.deepEqual(hammaddeninSonrakiYeri(once, null, ops(10)), { yok: 'fason', adim: { opNo: 10, ad: 'Adım 10' }, cikisOpNo: 10 });
  assert.deepEqual(hammaddeninSonrakiYeri(once, null, ops(30)), { istasyonId: 3, opNo: 30 });
  assert.deepEqual(hammaddeninSonrakiYeri([a(10, 5), a(20, null)], null, ops()), { istasyonId: 5, opNo: 10 });
  assert.deepEqual(hammaddeninSonrakiYeri([], null, ops()), { yok: 'rota-disi' });
});

describe('dal çarpanlı fason birimi (5064)', () => {
  const B = gelenBirimi('2.0000', 3, undefined);
  const adet = (n: number, birim = B): bigint => adetMiktari(BigInt(n) * 1000n, birim);
  test('birim tam çıkıyorsa düz sayı, çıkmıyorsa kesirdir; oran da çarpılır', () => {
    assert.deepEqual([gelenBirimi('2.0000', 1, undefined), gelenBirimi('3.0000', 3, undefined), B], ['2.0000', '1.0000', '2.0000/3']);
    assert.deepEqual([gelenBirimi('2.0000', 3, { pay: 3, payda: 1 }), gelenBirimi('5.0000', undefined, { pay: 1, payda: 3 })], ['2.0000', '5.0000/3']);
    assert.deepEqual([birimSayisi('2.5'), birimSayisi('2.0000/4')], [2.5, 0.5]);
  });
  test('90 parça tam 60 kg eder; parça parça da toplamı aşmaz', () => {
    assert.equal(adet(90), 60000n);
    assert.equal(adet(40) + adetMiktari(50000n, B, 1, 40000n), 60000n);
    assert.equal(tasinanAdet(60000n, 90, B), 90);
    assert.equal(tamAdetSayisi(60000n, B), 90n);
    assert.equal(tamAdetSayisi(59999n, B), 89n);
    assert.equal(kayipMiktari(90000n, B), 60000n);
  });
  test('yuvarlanmış kalan, hareket sayısı kadar payla tam adet sayılır; tam bölünen kesirde pay yoktur', () => {
    assert.deepEqual([tamAdetSayisi(1999n, B), tamAdetSayisi(1999n, B, 1), tamAdetSayisi(1665n, B, 20)], [2n, 3n, 2n]);
    assert.equal(tamAdetSayisi(1999n, '2.0000/2', 5), 1n);
  });
  test('sayım planının payı: kesirli birimde bindelik adet yuvarlaması kadar geniş, düz birimde yuvarlama payı', () => {
    assert.equal(planPayi('2', 5), yuvarlamaPayi('2', 5));
    assert.equal(planPayi(B, 1), yuvarlamaPayi(B, 1) + 3n);
  });
});

describe('dalda değişen çarpanın girdisi (5065)', () => {
  test('oran birse girdi aynen kalır; değişince miktar payla çarpılır, payda bölene geçer', () => {
    assert.deepEqual(oranliGirdi({ miktar: '5', bolen: 3 }, { pay: 2, payda: 2 }), { miktar: '5', bolen: 3 });
    assert.deepEqual(oranliGirdi({ miktar: '5' }, { pay: 1, payda: 1 }), { miktar: '5' });
    assert.deepEqual(oranliGirdi({ miktar: '5', bolen: 3 }, { pay: 3, payda: 1 }), { miktar: '15.0000', bolen: 3 });
    assert.deepEqual(oranliGirdi({ miktar: '0.3333' }, { pay: 1, payda: 3 }), { miktar: '0.3333', bolen: 3 });
  });
});

describe('fason gidiş düzeltmesinde geri gelen miktar (4844)', () => {
  // Kayıt ve düzeltme adet, taşınan stok miktarıdır; kayıt gidişteki adetten yeni adede düzeltilir.
  const geri = (tasinan: string, onceki: number, yeni: number, birim = '1'): string => {
    const m = (adet: number) => adetMiktari(BigInt(adet) * 1000n, birim);
    return bindenMetin(gidisGeriMiktari({ tasinan: binde(tasinan), oncekiKayit: m(onceki), yeniKayit: m(yeni), duzeltilen: m(onceki - yeni) }));
  };
  test('önce taşınmamış adet düşer; kalan kaydın üstündeki parça döner', () => {
    assert.deepEqual([3, 2, 0].map((yeni) => geri('3', 4, yeni)), ['0', '1', '3']);
    assert.equal(geri('0', 4, 0), '0');
    assert.equal(geri('6', 4, 2, '2.5'), '1', 'taşınan tam adet tutmaz');
  });
  test('tam taşınan gidişte düzeltilen adedin miktarı döner; yuvarlanan birimde de', () => {
    assert.deepEqual([geri('4', 4, 3), geri('10', 4, 3, '2.5'), geri('1', 3, 2, '0.3333')], ['1', '2.5', '0.334']);
    assert.equal(geri('5', 4, 3), '1', 'kayıttan fazlası taşınmışsa da yalnız düzeltilen döner');
  });
  test('birim gidişten sonra büyüdüyse firmada yeni kaydın miktarı kalır', () => {
    assert.equal(geri('10', 4, 3, '3'), '1');
  });
});

describe('4826: raftaKalanRedler', () => {
  const an = (dk: number) => new Date(Date.UTC(2026, 0, 1, 8, dk)).toISOString();
  const red = (kayitId: number, miktar: bigint, dk: number, emirler: number[] = [1]) => ({ kayitId, miktar, zaman: an(dk), emirler });
  const cikan = (miktar: bigint, dk: number, emirId: number | null = 1) => ({ miktar, zaman: an(dk), emirId });
  const kalan = (kayitlar: ReturnType<typeof red>[], cikanlar: ReturnType<typeof cikan>[]) => [...raftaKalanRedler(kayitlar, cikanlar)];
  test('çıkış karardan sonra ve kaydın emirlerinden birine yazılmışsa düşer; redden fazlası düşmez', () => {
    assert.deepEqual(kalan([red(1, 2n, 10)], [cikan(1n, 5), cikan(1n, 20, 2), cikan(1n, 20, null)]), [[1, 2n]]);
    assert.deepEqual(kalan([red(1, 2n, 10, [1, 2])], [cikan(1n, 20, 2)]), [[1, 1n]]);
    assert.deepEqual(kalan([red(1, 2n, 10)], [cikan(5n, 20)]), [[1, 0n]]);
  });
  test('iki kayıtta aradaki çıkış yalnız ilkini karşılar; bir çıkış iki kez düşmez', () => {
    assert.deepEqual(kalan([red(2, 2n, 30), red(1, 2n, 10)], [cikan(3n, 20)]), [[1, 0n], [2, 2n]]);
    assert.deepEqual(kalan([red(1, 2n, 10), red(2, 2n, 10)], [cikan(3n, 20)]), [[1, 0n], [2, 1n]]);
  });
  test('geri dönen parça en son düşülene döner, kaydın miktarını aşmaz', () => {
    assert.deepEqual(kalan([red(1, 2n, 10), red(2, 2n, 10)], [cikan(3n, 20), cikan(-2n, 30)]), [[1, 1n], [2, 2n]]);
    assert.deepEqual(kalan([red(1, 2n, 10)], [cikan(1n, 20), cikan(-5n, 30)]), [[1, 2n]]);
  });
});

test('4852: işlenmiş parçadan ileri giden düşer, eksiye inmez; kullanılabilir girdi hatalıyı, işlenmişi ve önceki adımdan geçeni aşmaz', () => {
  assert.deepEqual([yerindeKalan(5n, 0n), yerindeKalan(5n, 4n), yerindeKalan(5n, 6n)], [5n, 1n, 0n]);
  const girdi = (istasyonda: bigint, hatali: bigint, islenmis: bigint, enCok: bigint | null = null) => kullanilabilirGirdi({ istasyonda, hatali, islenmis, enCok });
  assert.deepEqual([girdi(7n, 0n, 5n), girdi(7n, 2n, 5n), girdi(7n, 2n, 6n), girdi(7n, 0n, 0n)], [2n, 0n, 0n, 7n]);
  assert.deepEqual([girdi(7n, 0n, 3n, 2n), girdi(7n, 0n, 3n, 9n), girdi(7n, 0n, 3n, 0n), girdi(7n, 0n, 3n, -1n)], [2n, 4n, 0n, 0n]);
});

test('4865: doğrudan hurda gelen payı aşan kadar sayılmış parçadan gider; kalan ihtiyacı ve hurdayı aşmaz', () => {
  assert.deepEqual([kendiHaldenHurda(2n, 2n, 3n), kendiHaldenHurda(2n, 2n, 2n), kendiHaldenHurda(3n, 3n, 1n), kendiHaldenHurda(3n, 1n, 1n)], [0n, 0n, 2n, 1n]);
  assert.deepEqual([kendiHaldenHurda(2n, 2n, 0n), kendiHaldenHurda(2n, 2n, -1n), kendiHaldenHurda(2n, 0n, 0n)], [2n, 2n, 0n]);
});

test('4825 fasonRedBolumleri: karar bekleyen düşülür, önce red dönen adım alır, artan hiçbir adıma yazılmaz', () => {
  const a = (miktar: bigint, redDuran: bigint) => ({ miktar, redDuran });
  // Tek adım: 5 döndü, 3'ü bekliyor.
  assert.deepEqual(fasonRedBolumleri(2n, 3n, [a(5n, 2n)]), [2n]);
  assert.deepEqual(fasonRedBolumleri(1n, 3n, [a(5n, 0n)]), [1n], 'karantinada sonradan red olan');
  // Hepsi bekliyor: red başka işindir.
  assert.deepEqual(fasonRedBolumleri(1n, 4n, [a(4n, 0n)]), [0n]);
  assert.deepEqual(fasonRedBolumleri(3n, 3n, [a(5n, 2n)]), [2n]);
  // Ortak lot.
  assert.deepEqual(fasonRedBolumleri(2n, 4n, [a(3n, 0n), a(3n, 2n)]), [0n, 2n]);
  assert.deepEqual(fasonRedBolumleri(3n, 3n, [a(3n, 0n), a(3n, 2n)]), [1n, 2n]);
  assert.deepEqual(fasonRedBolumleri(1n, 9n, [a(3n, 1n)]), [0n], 'bekleyende başka işin parçası da varsa eksiye inmez');
  assert.deepEqual(fasonRedBolumleri(1n, 0n, []), []);
  });

describe('4866: hamPaylari', () => {
  const satir = (anahtar: string, miktar: bigint, netler: [number, bigint][], sahibi: number | null = null): HamSatir => ({ anahtar, yer: anahtar, kullanilir: true, miktar, sahibi, netler: new Map(netler) });
  const kalite = (ad: string, miktar: bigint, netler: [number, bigint][], kullanilir = true): HamSatir => ({ ...satir(ad, miktar, netler), yer: 'x', kullanilir });
  const bol = (satirlar: HamSatir[], ihtiyac: [number, bigint | null][] = []) => [...hamPaylari(satirlar, new Map(ihtiyac))].map(([a, x]) => [a, [...x.paylar], x.ortak]);
  test('pay getirilen eksi harcanandır; kalan ihtiyacı aşan ortaktır, ihtiyacı bilinmeyende sınır yoktur', () => {
    assert.deepEqual(bol([satir('x', 9n, [[1, 4n]])], [[1, 4n]]), [['x', [[1, 4n]], 5n]]);
    assert.deepEqual(bol([satir('x', 10n, [[1, 10n]])], [[1, 4n]]), [['x', [[1, 4n]], 6n]]);
    assert.deepEqual(bol([satir('x', 10n, [[1, 10n]])], [[1, null]]), [['x', [[1, 10n]], 0n]]);
    assert.deepEqual(bol([satir('x', 10n, [[1, 10n]])], [[1, 0n]]), [['x', [], 10n]]);
  });
  test('sınır satırlara bir kez dağılır; işin kendi lotu ihtiyacını önce karşılar', () => {
    assert.deepEqual(bol([satir('x', 4n, [[1, 4n]]), satir('y', 4n, [[1, 4n]])], [[1, 6n]]), [['x', [[1, 4n]], 0n], ['y', [[1, 2n]], 2n]]);
    assert.deepEqual(bol([satir('x', 4n, [[1, 4n]]), satir('y', 3n, [], 1)], [[1, 4n]]), [['x', [[1, 1n]], 3n], ['y', [[1, 3n]], 0n]]);
  });
  test('paylar duranı aşarsa eski iş önce alır; eksiye düşmüş işin payı yoktur', () => {
    assert.deepEqual(bol([satir('x', 1n, [[1, 4n], [2, -3n]])]), [['x', [[1, 1n]], 0n]]);
    assert.deepEqual(bol([satir('x', 5n, [[7, 4n], [3, 4n], [9, -3n]])]), [['x', [[3, 4n], [7, 1n]], 0n]]);
    assert.deepEqual(bol([satir('x', -2n, [[1, 4n]])]), [['x', [], 0n]]);
  });
  test('kaliteyi emirsiz karar değiştirdiyse pay partinin öteki kalitesinden alınır', () => {
    assert.deepEqual(bol([kalite('serbest', 0n, [[1, 4n]]), kalite('sartli', 4n, [])]), [['serbest', [], 0n], ['sartli', [[1, 4n]], 0n]]);
    // Karardan sonra harcanan yeni kalitede eksidir; kalan 2'dir. Kendi neti olan iş önce alır.
    assert.deepEqual(bol([kalite('serbest', 0n, [[1, 4n]]), kalite('sartli', 5n, [[1, -2n], [2, 3n]])]), [['serbest', [], 0n], ['sartli', [[2, 3n], [1, 2n]], 0n]]);
    assert.deepEqual(bol([kalite('serbest', 1n, [[1, 4n]]), kalite('sartli', 6n, [])], [[1, 3n]]), [['serbest', [[1, 1n]], 0n], ['sartli', [[1, 2n]], 4n]]);
  });
  test('red ve karar bekleyen satır kendi netini tutar; ihtiyacı karşılamaz ve kullanılabilir satıra pay taşımaz', () => {
    assert.deepEqual(bol([kalite('red', 4n, [[1, 4n]], false), kalite('serbest', 9n, [[1, 4n]])], [[1, 4n]]), [['red', [[1, 4n]], 0n], ['serbest', [[1, 4n]], 5n]]);
    assert.deepEqual(bol([kalite('red', 4n, [[1, 4n]], false), kalite('serbest', 9n, [])]), [['red', [[1, 4n]], 0n], ['serbest', [], 9n]]);
  });
  test('rastgele hareketlerde paylar ile ortağın toplamı duran kadardır, hiçbiri eksi değildir', () => {
    let tohum = 4866;
    const sayi = (n: number): number => { tohum = (tohum * 1103515245 + 12345) % 2147483648; return tohum % n; };
    const miktar = new Map([['x', 0n], ['y', 0n]]);
    const netler = new Map([['x', new Map<number, bigint>()], ['y', new Map<number, bigint>()]]);
    for (let i = 0; i < 200; i += 1) {
      const [yer, emir, m] = [sayi(2) === 0 ? 'x' : 'y', sayi(4), BigInt(sayi(9) - 4)];
      if (miktar.get(yer)! + m < 0n) continue;
      miktar.set(yer, miktar.get(yer)! + m);
      if (emir > 0) netler.get(yer)!.set(emir, (netler.get(yer)!.get(emir) ?? 0n) + m);
      const l = hamPaylari(['x', 'y'].map((a) => ({ anahtar: a, yer: 'x', kullanilir: true, miktar: miktar.get(a)!, sahibi: null, netler: netler.get(a)! })), new Map([[1, 5n], [2, null], [3, 2n]]));
      for (const [a, p] of l) {
        const paylar = [...p.paylar.values()];
        assert.equal(paylar.reduce((t, x) => t + x, p.ortak), miktar.get(a));
        assert.ok([...paylar, p.ortak].every((x) => x >= 0n));
      }
      assert.ok([...l.values()].reduce((t, p) => t + (p.paylar.get(3) ?? 0n), 0n) <= 2n);
    }
  });
});

describe('5283: payindanGidenler', () => {
  type O = [is: number | null, miktar: bigint, tur?: HamOlayi['tur'] | 'sarf', kalite?: string, oteki?: number];
  const olay = ([is, miktar, tur = miktar < 0n ? 'giden' : 'gelen', kalite = 'serbest', oteki = -1]: O): HamOlayi => (
    { is, miktar, kalite, oteki: oteki === -1 ? null : oteki, tur: tur === 'sarf' ? 'giden' : tur, sarf: tur === 'sarf' || tur === 'borc' || tur === 'donen' });
  const giden = (olaylar: O[], ihtiyac: [number, bigint | null][] = []) => payindanGidenler(olaylar.map(olay), new Map(ihtiyac)).map((x) => [x.is, x.kalite, x.miktar]);
  // Düzeltilmiş payı kalan işler.
  const kalanlar = (olaylar: O[], ihtiyac: [number, bigint | null][] = []): Record<string, bigint> => {
    const netler = new Map<number, bigint>();
    for (const [is, x] of [...olaylar, ...giden(olaylar, ihtiyac).map(([is, , x]) => [is, x])] as [number | null, bigint][]) if (is !== null) netler.set(is, (netler.get(is) ?? 0n) + x);
    return Object.fromEntries([...netler].filter(([, x]) => x !== 0n).map(([is, x]) => [String(is), x]));
  };
  test('işin kendi götürdüğü ve ortaktan giden başkasının payına dokunmaz', () => {
    assert.deepEqual(giden([[1, 4n], [1, -4n]]), []);
    assert.deepEqual(giden([[1, 4n], [null, 5n], [null, -5n]]), []);
    assert.deepEqual(giden([[1, 4n], [2, 3n], [2, -3n]]), []);
  });
  test('işsiz ya da başka iş adına giden, payın sahibinden düşer; götüren işin eksisi borç kalmaz', () => {
    assert.deepEqual(giden([[1, 4n], [null, -4n]]), [[1, 'serbest', -4n]]);
    assert.deepEqual(giden([[1, 4n], [2, -4n]]), [[1, 'serbest', -4n], [2, 'serbest', 4n]]);
    assert.deepEqual(giden([[null, 4n], [2, -4n]]), [[2, 'serbest', 4n]]);
  });
  test('duran parçadan harcanan da öyledir; gelmeden harcanan (onaylı eksi) kimseden düşmez, borç kalır', () => {
    assert.deepEqual(giden([[1, 4n], [2, -3n, 'sarf']]), [[1, 'serbest', -3n], [2, 'serbest', 3n]]);
    assert.deepEqual(kalanlar([[1, 4n], [2, -3n, 'borc']]), { 1: 4n, 2: -3n });
    assert.deepEqual(kalanlar([[1, 4n], [null, 2n], [2, -2n, 'sarf'], [2, -3n, 'borc'], [2, 5n]]), { 1: 4n, 2: 2n });
  });
  test('önce ihtiyacı aşan, sonra malzemesi en önce gelen iş eksilir; işin sonradan harcadığı o gün ihtiyacıydı', () => {
    assert.deepEqual(giden([[3, 3n], [1, 10n], [null, -6n]], [[1, 4n], [3, 3n]]), [[1, 'serbest', -6n]]);
    assert.deepEqual(giden([[3, 3n], [1, 4n], [null, -4n]], [[1, 4n], [3, 3n]]), [[3, 'serbest', -3n], [1, 'serbest', -1n]]);
    assert.deepEqual(giden([[3, 3n], [1, 4n], [null, -3n], [1, -4n, 'sarf']], [[1, 0n], [3, 3n]]), [[3, 'serbest', -3n]]);
  });
  test('giden kalitenin neti önce düşer; kalite değişimi çıkış değildir', () => {
    assert.deepEqual(giden([[1, 4n], [1, 4n, 'gelen', 'red'], [null, -4n, 'giden', 'red']]), [[1, 'red', -4n]]);
    assert.deepEqual(giden([[1, 4n], [null, -4n, 'giden', 'sartli']]), [[1, 'serbest', -4n]]);
    assert.deepEqual(giden([[1, 4n], [1, -4n, 'degisen'], [1, 4n, 'degisen', 'sartli']]), []);
  });
  test('sayımı azaltılan üretimden dönen, harcanırken kimdense onundur; son harcanan önce döner', () => {
    assert.deepEqual(kalanlar([[null, 4n], [3, 2n], [2, -4n, 'sarf'], [2, 3n, 'donen']]), { 3: 2n });
    assert.deepEqual(kalanlar([[1, 4n], [2, -4n, 'sarf'], [2, 3n, 'donen']]), { 1: 3n });
    assert.deepEqual(kalanlar([[2, 2n], [null, 2n], [2, -4n, 'sarf'], [2, 3n, 'donen']]), { 2: 1n });
    assert.deepEqual(kalanlar([[null, 2n], [2, -2n, 'sarf'], [2, -3n, 'borc'], [2, 4n, 'donen']]), {});
  });
  test('işin götürdüğünü aynı yerden geri getirmesi iadedir, giderken kimdense onundur; başka yerden getirdiği kendisinindir', () => {
    const tasi = (is: number | null, m: bigint, oteki: number): O => [is, m, undefined, undefined, oteki];
    assert.deepEqual(kalanlar([[null, 8n], tasi(2, -8n, 50), tasi(2, 4n, 50)]), {});
    assert.deepEqual(kalanlar([[null, 8n], tasi(2, -8n, 50), tasi(2, 4n, 60)]), { 2: 4n });
    assert.deepEqual(kalanlar([[1, 4n], tasi(2, -4n, 50), tasi(2, 4n, 50)]), { 1: 4n });
    assert.deepEqual(kalanlar([[1, 4n], tasi(2, -4n, 50), tasi(2, 6n, 50)]), { 1: 4n, 2: 2n });
    assert.deepEqual(kalanlar([[1, 4n], tasi(null, -4n, 50), tasi(null, 4n, 50)]), {});
  });
  test('depoda sahibin payı gidenle gider ama götüren bağışlanmaz: alıp fazlasını bıraktığı depo malıdır', () => {
    const duzelt = (olaylar: O[]) => payindanGidenler(olaylar.map(olay), new Map(), true).map((x) => [x.is, x.miktar]);
    assert.deepEqual(duzelt([[null, 9n], [2, -8n], [2, 4n]]), []);
    assert.deepEqual(duzelt([[1, 4n], [null, -4n], [3, 3n]]), [[1, -4n]]);
    assert.deepEqual(duzelt([[1, 4n], [2, -4n]]), [[1, -4n]]);
    const tasi = (m: bigint): O => [2, m, undefined, undefined, 50];
    assert.deepEqual(duzelt([[null, 9n], tasi(-8n), tasi(4n)]), []);
    assert.deepEqual(duzelt([[1, 4n], tasi(-4n), tasi(4n)]), [[1, -4n], [1, 4n]]);
  });
  test('kapanmış işin artanı ortaktan sonra, duran işlerin fazlasından önce gider; ihtiyacı okunamayan iş kapanmış değildir', () => {
    assert.deepEqual(giden([[1, 5n], [2, 4n], [null, 1n], [null, -6n]], [[1, 3n]]), [[2, 'serbest', -4n], [1, 'serbest', -1n]]);
    assert.deepEqual(giden([[1, 5n], [2, 4n], [null, -4n]], [[1, 5n], [2, null]]), [[1, 'serbest', -4n]]);
  });
  test('ailenin düzeltmesi emirlere yazılır: kolun harcadığı üstünden, bağışlanan eksisi olana, eksilen son emirden', () => {
    const aile = (netler: [number, bigint][], duzeltme: bigint) => Object.fromEntries(aileNetleri(new Map(netler), duzeltme, (e) => (e === 1 ? [] : [1])));
    assert.deepEqual(aile([[1, 4n], [2, -1n]], 0n), { 1: 3n, 2: 0n });
    assert.deepEqual(aile([[2, 2n], [1, 4n]], -3n), { 1: 3n, 2: 0n });
    assert.deepEqual(aile([[1, -4n], [2, 3n]], 5n), { 1: 1n, 2: 3n });
    assert.deepEqual(aile([[1, 0n]], 4n), { 1: 4n });
    assert.deepEqual(aile([[1, -3n]], 0n), { 1: -3n });
  });
  test('istasyon sayımında eksik çıkan sonra fazla çıkarsa önceki sahibine döner; eksik çıkmamışsa ortaktır', () => {
    assert.deepEqual(kalanlar([[1, 4n], [null, -3n, 'eksik'], [null, 3n, 'fazla']]), { 1: 4n });
    assert.deepEqual(kalanlar([[1, 4n], [null, -3n, 'eksik'], [3, 3n], [null, 5n, 'fazla']]), { 1: 4n, 3: 3n });
    assert.deepEqual(kalanlar([[1, 4n], [null, 2n], [null, -3n, 'eksik'], [null, 1n, 'fazla']]), { 1: 4n });
    assert.deepEqual(kalanlar([[1, 4n], [null, 3n, 'fazla']]), { 1: 4n });
  });
  test('rastgele: payların toplamı duranı aşmaz, boşalan satırda pay kalmaz, hiçbir iş getirdiğinden çok pay almaz', () => {
    let tohum = 5283;
    const sayi = (n: number): number => { tohum = (tohum * 1103515245 + 12345) % 2147483648; return Math.floor(tohum / 65536) % n; };
    for (let d = 0; d < 60; d += 1) {
      const olaylar: O[] = [];
      const harcanan = new Map<number, bigint>();
      let [duran, eksik] = [0n, 0n];
      for (let i = 0; i < 25; i += 1) {
        const [is, m, ne] = [[null, 1, 2, 3][sayi(4)]!, BigInt(1 + sayi(6)), sayi(4)];
        const [cikan, donebilen] = [m < duran ? m : duran, is === null ? eksik : harcanan.get(is) ?? 0n];
        if (ne < 2) olaylar.push([is, m, 'gelen', 'serbest', sayi(2)]);
        else if (ne === 2 && donebilen > 0n) olaylar.push([is, m < donebilen ? m : donebilen, is === null ? 'fazla' : 'donen']);
        else if (cikan > 0n) olaylar.push(sayi(2) === 0 ? [is, -cikan, 'giden', 'serbest', sayi(2)] : [is, -cikan, is === null ? 'eksik' : 'sarf']);
        else continue;
        const [, x, tur] = olaylar.at(-1)!;
        duran += x;
        if (tur === 'eksik' || tur === 'fazla') eksik -= x;
        if (tur === 'sarf' || tur === 'donen') harcanan.set(is!, (harcanan.get(is!) ?? 0n) - x);
        const paylar = kalanlar(olaylar, [[1, 5n], [2, null], [3, 2n]]);
        assert.ok(Object.values(paylar).every((p) => p >= 0n) && Object.values(paylar).reduce((t, p) => t + p, 0n) <= duran, JSON.stringify([d, i, String(duran), Object.entries(paylar).map(String)]));
        for (const [k, p] of Object.entries(paylar)) assert.ok(p <= olaylar.reduce((t, [o, y, z]) => (String(o) === k && y > 0n && z !== 'donen' ? t + y : t), 0n), JSON.stringify([d, i, k, String(p)]));
      }
    }
  });
});

describe('istasyondan ayrılmış parçanın sınırı (4883)', () => {
  const b = (n: number): bigint => BigInt(Math.round(n * 1000));
  // sayilan: isteğin öncesindeki adet; birim: parça başı malzeme. paylar: [emir, miktar]; cevrilen: [burada, miktar].
  const sinir = (g: { sayilan: number; dus: number; duran: number; paylar: [number, number][]; cevrilen: [boolean, number][]; birim?: number; emirler?: number[] }) => ayrilanSiniri({
    emirler: g.emirler ?? [1], paylar: g.paylar.map(([uretimEmriId, m]) => ({ uretimEmriId, miktar: b(m) })), duran: b(g.duran), cevrilen: g.cevrilen.map(([burada, m]) => ({ burada, miktar: b(m) })),
    istenen: b(g.dus * (g.birim ?? 1)), azalis: { adet: b(g.dus), kalan: b(g.sayilan - g.dus) },
  });
  test('istasyonda emrin payı yetiyorsa geçer, yetmiyorsa ayrılmış adet söylenir', () => {
    const g = { sayilan: 10, duran: 3, paylar: [[1, 3]] as [number, number][], cevrilen: [[true, 10]] as [boolean, number][] };
    assert.equal(sinir({ ...g, dus: 3 }), null);
    assert.deepEqual(sinir({ ...g, dus: 4 }), { ayrilan: 7n });
    assert.deepEqual(sinir({ ...g, dus: 10 }), { ayrilan: 7n });
  });
  test('başka emrin payı düşülür; emirsiz taşınan parça bakiyeden görülür', () => {
    const g = { sayilan: 10, dus: 10, cevrilen: [[true, 10]] as [boolean, number][] };
    assert.deepEqual(sinir({ ...g, duran: 10, paylar: [[1, 3], [2, 7]] }), { ayrilan: 7n });
    assert.deepEqual(sinir({ ...g, duran: 4, paylar: [[1, 10]] }), { ayrilan: 6n }, 'emirsiz çıkan 6');
    assert.equal(sinir({ ...g, duran: 10, paylar: [[1, 3]] }), null, 'emirli çıkan 7 emirsiz döndü');
    assert.equal(sinir({ ...g, duran: 10, paylar: [[1, 8], [3, 2]], emirler: [1, 3] }), null, 'katılmış kol');
  });
  test('stoğa yansımamış sayım engel değildir', () => {
    const g = { sayilan: 10, duran: 2, paylar: [[1, 2]] as [number, number][], cevrilen: [[true, 5]] as [boolean, number][] };
    assert.equal(sinir({ ...g, dus: 7 }), null);
    assert.deepEqual(sinir({ ...g, dus: 8 }), { ayrilan: 3n });
    assert.equal(sinir({ sayilan: 10, dus: 10, duran: 0, paylar: [], cevrilen: [] }), null);
  });
  test('başka istasyonda sayılan kısım buradan geri alınmaz; ayrılan yalnız buradakidir', () => {
    const g = { sayilan: 10, cevrilen: [[true, 4], [false, 6]] as [boolean, number][] };
    assert.deepEqual(sinir({ ...g, dus: 6, duran: 4, paylar: [[1, 4]] }), { buradan: 4n });
    assert.deepEqual(sinir({ ...g, dus: 4, duran: 3, paylar: [[1, 3]] }), { ayrilan: 1n });
    assert.equal(sinir({ ...g, dus: 4, duran: 4, paylar: [[1, 4]] }), null);
  });
  test('kesirli birimde ayrılan yukarı, geri alınabilen aşağı yuvarlanır', () => {
    assert.deepEqual(sinir({ sayilan: 10, dus: 8, birim: 2.5, duran: 19, paylar: [[1, 19]], cevrilen: [[true, 25]] }), { ayrilan: 3n });
    assert.deepEqual(sinir({ sayilan: 10, dus: 6, birim: 2.5, duran: 9, paylar: [[1, 9]], cevrilen: [[true, 10], [false, 15]] }), { buradan: 3n });
  });
  test('iletiler OP numarasını ve adedi söyler', () => {
    assert.match(ayrilanEngeli(10, { ayrilan: 7n }), /^OP 10: 7 adet bu istasyondan ayrıldı/u);
    assert.match(ayrilanEngeli(null, { buradan: 4n }), /^bu istasyondan en çok 4 adet/u);
    assert.match(ayrilanUyarisi(20, { ayrilan: 7n }), /^OP 20: 7 adet istasyondan ayrıldığı/u);
  });
});

describe('4980: kolun harcadığı parça geldiği emrin payından düşer', () => {
  const dus = (netler: Record<number, bigint>, ustler: Record<number, readonly number[]>) =>
    Object.fromEntries([...kolEksisiUstten(new Map(Object.entries(netler).map(([e, m]) => [Number(e), m])), (e) => ustler[e] ?? [])]);
  test('en yakın üstten başlar; üstün neti sıfırın altına inmez, fazlası kolda kalır; başka emir değişmez', () => {
    assert.deepEqual(dus({ 1: 7n, 2: -1n, 9: 3n }, { 2: [1] }), { 1: 6n, 2: 0n, 9: 3n });
    assert.deepEqual(dus({ 1: 7n, 2: 2n, 3: -3n }, { 2: [1], 3: [2, 1] }), { 1: 6n, 2: 0n, 3: 0n });
    assert.deepEqual(dus({ 1: 2n, 3: -5n, 9: 4n }, { 3: [2, 1] }), { 1: 0n, 3: -3n, 9: 4n });
    assert.deepEqual(dus({ 1: 4n, 2: -1n, 3: -2n }, { 2: [1], 3: [1] }), { 1: 1n, 2: 0n, 3: 0n });
  });
  test('üstü olmayan emrin eksisi ve kolun artı neti kimseden düşmez', () => {
    assert.deepEqual(dus({ 1: 4n, 2: 1n, 5: -2n }, { 2: [1] }), { 1: 4n, 2: 1n, 5: -2n });
    assert.deepEqual(dus({ 1: -4n, 2: -1n }, { 2: [1] }), { 1: -4n, 2: -1n });
  });
  test('şartlı satırda kolun çıkışı kendi payından sonra üstünkinden, en son sahipsizden düşer', () => {
    const g = (l: readonly (readonly [number | null, number])[]) => {
      const s = sartliHareketPaylari(l.map(([emirId, m]) => ({ emirId, miktar: BigInt(m) })), new Set(), (e) => (e === 2 ? [1] : []));
      return [[...s.kesin].filter(([, m]) => m !== 0n).map(([e, m]) => [e, Number(m)]), Number(s.emirsiz)];
    };
    assert.deepEqual(g([[1, 3], [9, 2], [null, 1], [2, -1]]), [[[1, 2], [9, 2]], 1]);
    assert.deepEqual(g([[1, 3], [2, 1], [9, 2], [2, -2]]), [[[1, 2], [9, 2]], 0]);
    assert.deepEqual(g([[1, 1], [9, 2], [null, 1], [2, -2]]), [[[9, 2]], 0]);
  });
  test('aynı satırdan iki kez seçilen tek harekettir; kalite, yer ve parti ayrı kalır', () => {
    const x = (konumId: number, partiId: number | null, kaliteDurumu: 'serbest' | 'sartli', miktar: bigint) => ({ konumId, partiId, kaliteDurumu, miktar });
    assert.deepEqual(satirBasinaTek([x(1, 5, 'serbest', 2n), x(1, 6, 'serbest', 1n), x(1, 5, 'serbest', 3n), x(1, 5, 'sartli', 1n), x(2, 5, 'serbest', 1n), x(1, null, 'serbest', 1n)]),
      [x(1, 5, 'serbest', 5n), x(1, 6, 'serbest', 1n), x(1, 5, 'sartli', 1n), x(2, 5, 'serbest', 1n), x(1, null, 'serbest', 1n)]);
  });
  test('istenen önce sıradaki paylardan ayrılır, satırların kalanı arkadan gelir; yetmeyen eksik döner', () => {
    const l = [{ partiId: 5, miktar: 2n }, { partiId: 6, miktar: 2n }, { partiId: 5, miktar: 3n }];
    assert.deepEqual(oncelikliSec(l, 4n), { satirlar: [{ partiId: 5, miktar: 2n }, { partiId: 6, miktar: 2n }, { partiId: 5, miktar: 3n }], eksik: 0n });
    assert.deepEqual(oncelikliSec(l, 9n), { satirlar: [{ partiId: 5, miktar: 5n }, { partiId: 6, miktar: 2n }], eksik: 2n });
    assert.deepEqual(oncelikliSec(l, 0n), { satirlar: [{ partiId: 5, miktar: 5n }, { partiId: 6, miktar: 2n }], eksik: 0n });
  });
});

describe('4827: fason dönüşünde girilen adedin ayrılışı', () => {
  const pay = (girilen: number, acik: number, stok: number, hasar = 0) => { const p = fasonDonusPayi({ girilen, hasar, acik, stok }); return [p.islenen, p.fazla, p.tasinmamis]; };
  test('açığa sığmayan fazla, sığıp stokta görünmeyen taşınmamıştır; hasarlı ikisinden de düşer; üçünün toplamı girilendir', () => {
    assert.deepEqual([pay(10, 10, 10), pay(8, 10, 10), pay(12, 10, 10)], [[10, 0, 0], [8, 0, 0], [10, 2, 0]]);
    assert.deepEqual([pay(10, 10, 8), pay(12, 10, 8), pay(8, 10, 8)], [[8, 0, 2], [8, 2, 2], [8, 0, 0]]);
    assert.deepEqual(pay(12, 10, 13), [10, 2, 0], 'stokta çok görünen başka parça sayacı aşırmaz');
    assert.deepEqual([pay(12, 10, 10, 1), pay(9, 10, 10, 1), pay(9, 10, 10, 2)], [[9, 3, 0], [9, 0, 0], [8, 1, 0]]);
    assert.deepEqual([pay(3, 0, 0), pay(3, 2, 0)], [[0, 3, 0], [0, 1, 2]], 'belgede önceki satır firmadakini bitirdi');
  });
  test('yazılan sipariş miktarı işlenen adede oranlanır; hepsi işlendiyse ya da yazılmadıysa aynen kalır', () => {
    assert.deepEqual([islenenPayi('24', 10n, 12n), islenenPayi('24', 12n, 12n), islenenPayi(undefined, 10n, 12n)].map((x) => (x === undefined ? null : Number(x))), [20, 24, null]);
  });
});

describe('hurdaliIhtiyac (5112): önceki hurda sonraki adımın birimiyle', () => {
  const parca = (n: bigint) => hurdayiCevir({ adet: n * 1000n, bolen: 1n }, 3, 1);
  test('üçü bir mamul olan parçada 1 + 2 hurda bir mamul eksiltir ve 1 g fazla götürür; yarım mamul eksiltmez', () => {
    assert.equal(eksilenAdet([parca(1n), parca(2n)]), 1000n);
    assert.equal(eksilenAdet([parca(2n)]), 0n);
    // 9 mamul x 5 kg: hurdaya 1,667 + 3,334 gider, kalan 39,999 ile 8 mamul biter.
    assert.deepEqual(hurdaliIhtiyac('5', [{ adet: 8000n, hurdalar: [parca(1n), parca(2n)] }]), { pay: 1n, gereken: 39_999n });
    assert.deepEqual(hurdaliIhtiyac('5', [{ adet: 9000n, hurdalar: [] }]), { pay: 0n, gereken: 45_000n });
  });
  test('kesirli parçada her hurda ayrı yuvarlanır', () => {
    const h = [{ adet: 2000n, bolen: 1n }, { adet: 2000n, bolen: 1n }];
    assert.deepEqual(hurdaliIhtiyac('5.0000/3', [{ adet: 23_000n, hurdalar: h }]), { pay: 2n, gereken: 38_332n });
  });
  test('ayrı dallarda en çok eksilen, kesirleriyle karşılaştırılır', () => {
    assert.equal(hurdaDahaCok([parca(2n)], [{ adet: 1000n, bolen: 1n }]), false);
    assert.equal(hurdaDahaCok([parca(4n)], [{ adet: 1000n, bolen: 1n }]), true);
  });
});

test('5163, 5165: geri verilen, kayıtlı hareketin kalan sayının isteyebileceğini aşan kadarından az olmaz', () => {
  assert.equal(enAzGeriPayi(5000n, 5000n, 0n), 5000n, 'geri alınan hurdanın kendi çıkışı');
  assert.equal(enAzGeriPayi(5000n, 10_000n, 5000n), 5000n, 'kalan sağlamdan fazla parça');
  assert.equal(enAzGeriPayi(5000n, 7000n, 5000n), 2000n, 'bir kısmı elle verilenden');
  assert.equal(enAzGeriPayi(5000n, 5000n, 10_000n), 0n, 'elle verilenin payı dönmez');
  assert.equal(enAzGeriPayi(1667n, 3334n, 3333n), 0n, 'yuvarlama');
  assert.equal(enAzGeriPayi(1000n, 1n, 0n), 1n, 'kalan adet yoksa artık da döner');
});
describe('5152 üst işin parçasından fazla sayılanın geri alınması', () => {
  test('geri verilen, çekilenin kalan sayımın gerektirdiğini aşan kadarıdır', () => {
    assert.equal(mirasGeriPayi(2000n, 12_000n, 12_000n), 0n, 'düşülmemiş fazla');
    assert.equal(mirasGeriPayi(2000n, 12_000n, 10_000n), 2000n, 'haklı sayım');
    assert.equal(mirasGeriPayi(6000n, 12_000n, 8000n), 4000n, 'bir kısmı düşülmemiş');
    assert.equal(mirasGeriPayi(2000n, 6000n, 10_000n), 0n);
    assert.equal(mirasGeriPayi(2000n, 6000n, 10_000n, 0n), 2000n, 'fazlası olmayan sayımın eksiği eski kuraldandır');
    assert.equal(mirasGeriPayi(6000n, 12_000n, 12_000n, 2000n), 4000n, 'yalnız fazlası geri verilmez');
  });
  test('öncülün bırakmadığı parça çekilmiş sayılmaz', () => {
    const akis = [{ tur: 'transfer' as const, kaynakStatuId: null, hedefStatuId: 1, elle: false, miktar: 8000n }, { tur: 'transfer' as const, kaynakStatuId: 1, hedefStatuId: 2, elle: false, miktar: 8000n }];
    const hal = { akis, statuId: 1, hedefStatuId: 2 };
    assert.equal(mirastanCekilecek({ ...hal, beklenen: 8000n }, 12_000n), 12_000n);
    assert.equal(mirastanCekilecek({ ...hal, beklenen: 12_000n }, 12_000n), 8000n);
    assert.equal(mirastanCekilecek({ ...hal, beklenen: 12_000n }, 2000n), 0n);
  });
});
describe('5279 başka iş için getirilen hammaddenin sorusu', () => {
  test('sayının eki okunuşuna uyar', () => {
    for (const x of ["1'i", "2'si", "3'ü", "4'ü", "5'i", "6'sı", "7'si", "8'i", "9'u", "10'u", "12'si", "20'si", "30'u", "40'ı", "50'si", "60'ı", "70'i", "80'i", "90'ı", "100'ü", "110'u", "1000'i", "1200'ü", "10000'i", "1000000'u", "0'ı", "1,5'i", "2,05'i", "0,125'i"]) {
      assert.equal(sayiyaIyelik(x.split("'")[0]!), x);
    }
  });
  test('ileti işleri ve miktarlarını yazar; adet dışındaki birim sayıyla birlikte söylenir', () => {
    const is = (n: number, miktar: string, birim: string | null = 'adet') => ({ emirNo: `ORN-${String(n)}`, miktar, birim });
    assert.equal(baskaIsMetni([is(1, '4.000')], 'gonder'), "Bu malzemenin 4'ü ORN-1 için getirildi. Gönderirseniz o iş eksik kalır.");
    assert.equal(baskaIsMetni([is(1, '4.000', null), is(2, '1000.000')], 'al'), "Bu malzemenin 4'ü ORN-1, 1000'i ORN-2 için getirildi. Alırsanız bu işler eksik kalır.");
    assert.equal(baskaIsMetni([is(1, '1.667', 'kg')], 'gonder'), 'Bu malzemenin 1,667 kg kadarı ORN-1 için getirildi. Gönderirseniz o iş eksik kalır.');
  });
  test('onay görülen iş ve miktar kadardır', () => {
    const onay = [{ uretimEmriId: 1, miktar: '4' }];
    assert.equal(onaydanCokMu(new Map(), []), false);
    assert.equal(onaydanCokMu(new Map([[1, 4000n]]), []), true);
    assert.equal(onaydanCokMu(new Map([[1, 4000n]]), onay), false);
    assert.equal(onaydanCokMu(new Map([[1, 3000n]]), onay), false);
    assert.equal(onaydanCokMu(new Map([[1, 4001n]]), onay), true);
    assert.equal(onaydanCokMu(new Map([[2, 4000n]]), onay), true, 'başka işin onayı sayılmaz');
    assert.equal(onaydanCokMu(new Map([[1, 4000n], [2, 1000n]]), onay), true);
  });
  test('kimin için getirildiği notun başındadır; uzun not sondan kesilir', () => {
    assert.equal(notuBasa(null, 'ORN not'), 'ORN not');
    assert.equal(notuBasa(null, null), null);
    assert.equal(notuBasa(baskaIsNotu(['ORN-1', 'ORN-2']), null), 'ORN-1, ORN-2 için getirilmişti');
    const uzun = notuBasa(baskaIsNotu(['ORN-1']), 'x'.repeat(200))!;
    assert.equal(uzun.length, 200);
    assert.ok(uzun.startsWith('ORN-1 için getirilmişti · x'));
  });
});
