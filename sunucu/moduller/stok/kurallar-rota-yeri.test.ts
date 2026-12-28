import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  BASLATMA_KARTI_BASKA,
  BASLATMA_KARTI_KAPALI,
  BASLATMA_KARTI_YOK,
  FASONDA_KAYITLI,
  ayniAdim,
  baslatmaEksikUyarisi,
  baslatmaKartiEngeli,
  emirsizFasonAciklamasi,
  emirsizFasonHareketiMi,
  emirsizHurdaAciklamasi,
  geriDusmeKodlari,
  hedefAdimEngeli,
  islenenLotunAdimi,
  islenmisParcaEngeli,
  istasyondanIstekEngeli,
  itirazSonu,
  kaliteDokumu,
  kaliteyeDagit,
  kartFazlaNotu,
  kartGerekir,
  kartHedefAdimlari,
  kartKalani,
  kartPayi,
  kartPayiEngeli,
  kartPayliSatir,
  kayitliFasonEngeli,
  lotlariSec,
  okutarakAlmaEngeli,
  parcaninCiktigiAdim,
  parcaninSiradakiAdimi,
  refakatAnaEylemi,
  refakatBaglamaEngeli,
  refakatEtiketi,
  refakatIptalEngeli,
  refakatKolEngeli,
  refakatLotEngeli,
  refakatSayimEngeli,
  refakatTeslimEngeli,
  rotadaHemenSonrakiler,
  sepetSatiriSec,
  sevkCikisEngeli,
  siparisBagiEngeli,
  siradakiAdimMetni,
  teslimAdimiBul,
  teslimBaslatmaEngeli,
  teslimHedefAdimi,
  teslimOkutEylemi,
  teslimZinciriSecimi,
  teslimdenKart,
  yersizIslenmisEngeli,
  yoldaSureSonu,
} from './kurallar.ts';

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

// 4390: başlatma uyarısı terminalin "Malzeme istasyonda yok" satırını söyler: Durdurur'da sayım yazılmaz, Uyarır'da istasyonda eksiye düşer.
test('4390 başlatma eksik malzeme uyarısı satırın etkisine göre', () => {
  assert.equal(baslatmaEksikUyarisi(['ORN-1'], false), 'Malzeme eksik: ORN-1. İş başladı; malzeme istasyona gelmeden sayım yazılmaz.');
  assert.equal(baslatmaEksikUyarisi(['ORN-1'], true, true),
    'Malzeme eksik: ORN-1. İş başladı; malzeme istasyona gelmeden sayılırsa istasyonda eksiye düşer. Otomatik istek kapalı; gerekirse "Malzeme iste" ile isteyin.');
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
