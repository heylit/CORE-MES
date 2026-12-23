import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  EKSIKLI_ALMA_ILETILERI as E, LOGODAN_ALMA_ILETILERI as I, belgeGosterimi, eksikliAlmaDegerlendir, eksikliSatirlar, logodanAlmaDegerlendir, type AlmaBaglami, type AlmaKarti,
} from './logodan-alma-kurallari.ts';
import { SATIS_SIPARISI_ILETILERI } from './otomatik-alma/kurallar.ts';
import type { SatisSiparisiIcerigi, SatisSiparisiSatiri } from './satis-siparisi-sozlesmesi.ts';

// 4763 (saf): eksik de olsa alınan Logo satış siparişi. Veri uydurmadır (ORN-).
const satir = (o: Partial<SatisSiparisiSatiri> = {}): SatisSiparisiSatiri => ({
  logoKayitNo: 11, siraNo: 1, hizmet: false, kod: 'ORN-MLZ-1', birim: 'ADET', miktar: '10', sevkEdilen: '0', kapali: false, iptal: false,
  fiyat: '100', dovizFiyati: null, dovizTuru: null, satirKuru: null, tutar: '1000', kdvOrani: '20', termin: '2026-12-20', sevkler: [], ...o,
});
const siparis = (satirlar: SatisSiparisiSatiri[] = [satir()], o: Partial<SatisSiparisiIcerigi> = {}): SatisSiparisiIcerigi => ({
  logoKayitNo: 1, siparisNo: 'ORN-SS-1', tarih: '2026-12-01', belgeNo: null, musteriSiparisNo: 'ORN-PO-1', cariKodu: 'ORN-ALICI-1', durum: 4, iptal: false,
  dovizTuru: null, kur: null, brut: '1000', iskonto: '0', kdv: '200', net: '1200', dovizNet: null, odemePlani: null, proje: null, degisme: null,
  satirlar, ...o,
});
const KART: AlmaKarti = { no: 7, kod: 'ORN-MLZ-1', ad: 'ORN Mil', birim: 'ADET', aktif: true };
const baglam = (o: Partial<AlmaBaglami> = {}): AlmaBaglami => ({
  firma: { id: 3, ad: 'ORN Makine', aktif: true },
  kartlar: new Map([['ORN-MLZ-1', KART], ['ORN-MLZ-2', { ...KART, no: 8, kod: 'ORN-MLZ-2' }], ['ORN-PASIF', { ...KART, no: 9, aktif: false }], ['ORN-TASLAK', { ...KART, no: 10, aktif: false, onayBekliyor: true }]]),
  core: null, proje: null, musteriNoKullanan: null, ...o,
});
const EKSIK = satir({ logoKayitNo: 12, kod: 'ORN-YOK' });

describe('4763 eksikli alma kuralı (saf)', () => {
  test('EK-1 tam sipariş bugünkü kuralın gövdesiyle açılır', () => {
    const s = siparis([satir({ sevkEdilen: '4' }), satir({ logoKayitNo: 13, kod: 'ORN-MLZ-2', termin: '2026-12-18' })]);
    const eski = logodanAlmaDegerlendir(s, baglam(), false);
    const r = eksikliAlmaDegerlendir(s, baglam());
    assert.deepEqual([r.sonuc, r.eksikSatir, r.nedenler], ['acilir', 0, []]);
    assert.deepEqual(r.govde, eski.govde);
    assert.deepEqual(r.satirKayitNolari, eski.satirKayitNolari);
  });

  test('EK-2 bir satırı eksik sipariş tam satırıyla açılır; eksik satır nedeniyle ayrı durur, bağı yoktur', () => {
    const r = eksikliAlmaDegerlendir(siparis([EKSIK, satir()]), baglam());
    assert.equal(r.sonuc, 'acilir');
    assert.equal(r.eksikSatir, 1);
    assert.deepEqual(r.govde?.satirlar.map((x) => x.malzemeNo), [7]);
    assert.deepEqual(r.satirKayitNolari, [11]);
    assert.deepEqual(r.satirlar.map((x) => [x.logoKayitNo, x.sonuc, x.etiket]), [[12, 'eksik', 'CORE\'da yok'], [11, 'tam', null]]);
    assert.deepEqual(r.nedenler, [I.kartYok('ORN-YOK')]);
  });

  test('EK-3 tam satırı olmayan sipariş bekler', () => {
    const r = eksikliAlmaDegerlendir(siparis([EKSIK]), baglam());
    assert.deepEqual([r.sonuc, r.govde, r.eksikSatir], ['bekler', null, 1]);
  });

  test('EK-4 başlık eksikleri: firma yok, pasif, müşteri değil, cari yok, döviz karşılıksız; her biri kendi nedeniyle bekler', () => {
    const bekler = (s: SatisSiparisiIcerigi, b: AlmaBaglami, ileti: string) => {
      const r = eksikliAlmaDegerlendir(s, b);
      assert.deepEqual([r.sonuc, r.nedenler, r.govde], ['bekler', [ileti], null]);
    };
    bekler(siparis(), baglam({ firma: null }), I.firmaYok('ORN-ALICI-1'));
    bekler(siparis(), baglam({ firma: { id: 3, ad: 'ORN Makine', aktif: false } }), I.firmaPasif('ORN Makine'));
    bekler(siparis(), baglam({ retler: { firma: 'müşteri değil', satirlar: new Map() } }), 'ORN Makine: müşteri değil');
    bekler(siparis(undefined, { cariKodu: null }), baglam({ firma: null }), I.cariYok);
    bekler(siparis(undefined, { dovizTuru: 99 }), baglam(), I.para(99));
    bekler(siparis([satir({ kdvOrani: null })]), baglam(), I.kdvYok);
  });

  test('EK-5 Logo durumu: yalnız 4 açılır; 1 öneri, ötekiler sevk edilebilir değil', () => {
    const sonuc = (durum: number | null) => { const r = eksikliAlmaDegerlendir(siparis(undefined, { durum }), baglam()); return [r.sonuc, ...r.nedenler]; };
    assert.deepEqual(sonuc(4), ['acilir']);
    assert.deepEqual(sonuc(1), ['bekler', SATIS_SIPARISI_ILETILERI.oneri]);
    for (const d of [0, 2, 9, null]) assert.deepEqual(sonuc(d), ['bekler', E.sevkEdilemez(d)]);
  });

  test('EK-6 satır eksikleri: kart pasif, birim farklı, KDV farklı, siparişin kendi kuralı; onay bekleyen Logo kartı eksik değildir', () => {
    const [pasif, birim, kdv, ret, taslak, tam] = eksikliAlmaDegerlendir(siparis([
      satir({ logoKayitNo: 1, kod: 'ORN-PASIF' }), satir({ logoKayitNo: 2, birim: 'KG' }), satir({ logoKayitNo: 3, kdvOrani: '10' }), satir({ logoKayitNo: 4 }),
      satir({ logoKayitNo: 5, kod: 'ORN-TASLAK' }), satir({ logoKayitNo: 6, kdvOrani: '20.00' }),
    ]), baglam({ retler: { firma: null, satirlar: new Map([[4, 'satılmaz']]) } })).satirlar;
    assert.deepEqual([pasif?.sonuc, pasif?.neden], ['eksik', I.kartPasif('ORN-PASIF')]);
    assert.deepEqual([birim?.sonuc, birim?.neden], ['eksik', I.birim('ORN-MLZ-1', 'KG', 'ADET')]);
    assert.deepEqual([kdv?.sonuc, kdv?.etiket, kdv?.kalem], ['eksik', 'KDV farklı', null]);
    assert.deepEqual([ret?.sonuc, ret?.neden], ['eksik', 'Malzeme ORN-MLZ-1: satılmaz']);
    assert.equal(taslak?.sonuc, 'tam');
    assert.equal(tam?.sonuc, 'tam', '20 ile 20.00 aynı orandır');
  });

  test('EK-7 fiyatı okunamayan ya da sıfır satır fiyatsız (null) girer; sipariş tarihinden önceki termin boş kalır', () => {
    const r = eksikliAlmaDegerlendir(siparis([satir({ fiyat: null }), satir({ logoKayitNo: 13, fiyat: '0', termin: '2026-11-01' })]), baglam());
    assert.equal(r.sonuc, 'acilir');
    assert.deepEqual(r.govde?.satirlar.map((x) => [x.birimFiyat, x.termin]), [[null, '2026-12-20'], [null, null]]);
    assert.equal(r.govde?.termin, '2026-12-20');
  });

  test('EK-7b termini olmayan ya da hepsi sipariş tarihinden önce olan sipariş beklemez, termini boş açılır; başka nedenle bekliyorsa eksiği de yazar', () => {
    for (const termin of [null, '2026-11-30']) {
      const r = eksikliAlmaDegerlendir(siparis([satir({ termin })]), baglam());
      assert.deepEqual([r.sonuc, r.nedenler, r.govde?.termin, r.govde?.satirlar[0]?.termin], ['acilir', [I.terminYok], null, null]);
      assert.deepEqual(eksikliAlmaDegerlendir(siparis([satir({ termin })]), baglam({ firma: null })).nedenler, [I.firmaYok('ORN-ALICI-1'), I.terminYok]);
    }
    assert.equal(eksikliAlmaDegerlendir(siparis([satir({ termin: '2026-12-01' })]), baglam()).govde?.termin, '2026-12-01', 'sipariş gününün kendisi geçerlidir');
  });

  test('EK-8 hizmet satırı bilgidir; belge indirimi açıklamada tutarsız anılır; yalnız hizmet satırlı sipariş bekler', () => {
    const r = eksikliAlmaDegerlendir(siparis([satir(), satir({ logoKayitNo: 14, hizmet: true, kod: 'ORN-HZM' })], { iskonto: '50' }), baglam());
    assert.deepEqual([r.sonuc, r.eksikSatir, r.govde?.satirlar.length], ['acilir', 0, 1]);
    assert.equal(r.govde?.aciklama, `Logo'dan alındı: ORN-SS-1. ${E.indirimVar}`);
    assert.doesNotMatch(r.govde?.aciklama ?? '', /50/);
    assert.deepEqual(eksikliAlmaDegerlendir(siparis([satir({ hizmet: true })]), baglam()).nedenler, [E.yalnizBilgi]);
  });

  test('EK-9 iptal, tamamı sevk edilmiş ve müşteri numarası kullanılmış sipariş numara almaz türden sonuç verir', () => {
    assert.equal(eksikliAlmaDegerlendir(siparis(undefined, { iptal: true }), baglam()).sonuc, 'iptal');
    assert.equal(eksikliAlmaDegerlendir(siparis([satir({ sevkEdilen: '10' }), satir({ logoKayitNo: 12, kapali: true })]), baglam()).sonuc, 'alinmaz');
    const r = eksikliAlmaDegerlendir(siparis(), baglam({ musteriNoKullanan: 'ORN-CORE-9' }));
    assert.deepEqual([r.sonuc, r.nedenler, r.govde], ['cift-sayim', [I.musteriNo('ORN-PO-1', 'ORN-CORE-9')], null]);
  });

  test('EK-10 açılmış siparişe eklemede siparişin KDV oranı esastır', () => {
    const s = siparis([satir({ kdvOrani: '10' })]);
    assert.equal(eksikliSatirlar(s, baglam()).satirlar[0]?.sonuc, 'tam');
    assert.equal(eksikliSatirlar(s, baglam(), '20').satirlar[0]?.sonuc, 'eksik');
  });

  test('EK-11 gösterim: TL belge Logo fiyatıyla, dövizli belge döviz fiyatıyla; TL fiyat döviz diye gösterilmez, termin açık ve geçerli satırların en erkeni', () => {
    assert.deepEqual(belgeGosterimi(siparis([satir(), satir({ termin: '2026-12-18' }), satir({ termin: '2026-12-05', iptal: true }), satir({ termin: '2026-12-06', kapali: true }), satir({ termin: '2026-11-30' })])), {
      paraBirimi: 'TRY', net: '1200', termin: '2026-12-18', satirlar: Array.from({ length: 5 }, () => ({ birimFiyat: '100', tutar: '1000' })),
    });
    const euro = belgeGosterimi(siparis([satir({ dovizFiyati: '2.5', dovizTuru: 20, termin: null }), satir({ termin: null })], { dovizTuru: 20, dovizNet: '30' }));
    assert.deepEqual(euro, { paraBirimi: 'EUR', net: '30', termin: null, satirlar: [{ birimFiyat: '2.5', tutar: null }, { birimFiyat: null, tutar: null }] });
    assert.deepEqual(belgeGosterimi(siparis([satir()], { dovizTuru: 99, dovizNet: '30' })), { paraBirimi: null, net: null, termin: '2026-12-20', satirlar: [{ birimFiyat: null, tutar: null }] });
  });
});
