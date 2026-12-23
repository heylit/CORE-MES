import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { LogoBelgeIcerigi } from '#paylasilan/sozlesme/logo-belge-icerigi.ts';
import { belgeIceriginiAyikla } from './belge-icerigi.ts';
import {
  LOGODAN_SATIN_ALMA_ILETILERI as I, logodanSatinAlmaDegerlendir as degerlendir, satinAlmaEkleriniAyikla, SATIN_ALMA_SIPARISI_ILETILERI as T,
  type SatinAlmaBaglami, type SatinAlmaIcerigi,
} from './logodan-satin-alma-kurallari.ts';

// 4419 (saf): Logo satın alma siparişinin alınabilirliği. Veri ORN-.
type Satir = LogoBelgeIcerigi['satirlar'][number];
const satir = (ref: number, kod: string | null, miktar: string, fiyat: string, ek: Partial<Satir> = {}): Satir => ({
  logoKayitNo: ref, kod, ad: `ORN ${kod ?? 'kodsuz'}`, miktar, birim: 'ADET', fiyat, tutar: String(Number(miktar) * Number(fiyat)), kdvOrani: '20',
  karsilanan: '0', siparisNo: null, ...ek,
});
// Net KDV dahil: satır toplamı * 1.2.
const fis = (satirlar: Satir[], ek: Partial<SatinAlmaIcerigi> = {}): SatinAlmaIcerigi => {
  const toplam = satirlar.reduce((t, s) => t + Number(s.tutar ?? 0), 0);
  return {
    tur: 'satin-alma-siparisi', logoKayitNo: 9101, no: 'ORN-SA-0101', belgeNo: 'ORN-B-77', tarih: '2026-12-09', iptal: false, cariKodu: 'ORN-320.01.001',
    cariAdi: 'ORN Tedarikçi A', odemePlani: null, projeKodu: null, dovizTuru: 0, kur: null, brut: String(toplam), iskonto: '0', kdv: String(toplam * 0.2),
    net: String(toplam * 1.2), satirlar, durum: 4, satirTurleri: satirlar.map(() => 0), ...ek,
  };
};
const baglam = (ek: Partial<SatinAlmaBaglami> = {}): SatinAlmaBaglami => ({
  firma: { id: 3, ad: 'ORN Tedarikçi A', aktif: true },
  kartlar: new Map([['ORN-MLZ-001', { no: 11, kod: 'ORN-MLZ-001', ad: 'ORN Saç', birim: 'adet', aktif: true }],
    ['ORN-MLZ-002', { no: 12, kod: 'ORN-MLZ-002', ad: 'ORN Pim', birim: 'adet', aktif: true }],
    ['ORN-MLZ-009', { no: 19, kod: 'ORN-MLZ-009', ad: 'ORN eski', birim: 'adet', aktif: false }]]),
  core: null, acikTalepler: [], ...ek,
});

// Terminler verilmezse her satırın geçerli termini vardır.
const TERMIN = '2026-12-20';
const terminliler = (f: SatinAlmaIcerigi): Record<string, string | null> => Object.fromEntries(f.satirlar.map((s) => [String(s.logoKayitNo), TERMIN]));
const logodanSatinAlmaDegerlendir = (f: SatinAlmaIcerigi, b: SatinAlmaBaglami, terminler: Record<string, string | null> | null = terminliler(f)) => degerlendir(f, b, terminler);

describe('4419 Logo satın alma siparişi alınabilirliği (saf)', () => {
  test('sağlam fiş alınabilir; gövde firma, para, Logo no ve satır ref taşır', () => {
    const d = logodanSatinAlmaDegerlendir(fis([satir(1, 'ORN-MLZ-001', '10', '64'), satir(2, 'ORN-MLZ-002', '5', '3')]), baglam());
    assert.equal(d.durum, 'alinabilir');
    assert.deepEqual(d.eksikler, []);
    assert.deepEqual(d.govde, {
      firmaId: 3, logoKayitNo: 9101, logoNo: 'ORN-SA-0101', tarih: '2026-12-09', paraBirimi: 'TRY', kur: null, projeKodu: null,
      satirlar: [{ malzemeNo: 11, miktar: '10', birimFiyat: '64', logoSatirRef: 1, termin: TERMIN }, { malzemeNo: 12, miktar: '5', birimFiyat: '3', logoSatirRef: 2, termin: TERMIN }],
      notlar: [],
    });
  });

  test('kısmi sevk: kalan alınır ve bilgi yazılır; tamamen sevk edilen satır alınmaz', () => {
    const d = logodanSatinAlmaDegerlendir(fis([satir(1, 'ORN-MLZ-001', '60', '12.5', { karsilanan: '20' }), satir(2, 'ORN-MLZ-002', '5', '3', { karsilanan: '5' })]), baglam());
    assert.equal(d.durum, 'alinabilir');
    assert.deepEqual(d.govde?.satirlar, [{ malzemeNo: 11, miktar: '40', birimFiyat: '12.5', logoSatirRef: 1, termin: TERMIN }]);
    assert.deepEqual(d.satirlar.map((s) => s.durum), ['eslesti', 'sevk-edildi']);
    assert.ok(d.bilgiler.includes(I.kismen('ORN-MLZ-001', '60', '20', '40', 'ADET')));
    assert.ok(d.bilgiler.includes(I.sevkEdildi('ORN-MLZ-002')));
  });

  test('bütün satırları sevk edilmiş fiş alınmaz: alınacak satır yok', () => {
    const d = logodanSatinAlmaDegerlendir(fis([satir(1, 'ORN-MLZ-001', '5', '3', { karsilanan: '5' })]), baglam());
    assert.equal(d.durum, 'alinmaz');
    assert.deepEqual(d.eksikler, [I.acikSatirYok]);
    assert.equal(d.govde, null);
  });

  test('tedarikçi: cari kodu yok, CORE\'da yok, pasif ayrı iletiler', () => {
    const s = [satir(1, 'ORN-MLZ-001', '1', '10')];
    assert.deepEqual(logodanSatinAlmaDegerlendir(fis(s, { cariKodu: null }), baglam()).eksikler, [I.cariYok]);
    assert.deepEqual(logodanSatinAlmaDegerlendir(fis(s), baglam({ firma: null })).eksikler, [I.firmaYok('ORN-320.01.001')]);
    assert.deepEqual(logodanSatinAlmaDegerlendir(fis(s), baglam({ firma: { id: 3, ad: 'ORN A', aktif: false } })).eksikler, [I.firmaPasif('ORN A')]);
  });

  test('kalem: kodsuz, kart yok, kart pasif, birim farklı, fiyatsız her biri kendi satırı ve iletisi', () => {
    const d = logodanSatinAlmaDegerlendir(fis([
      satir(1, null, '1', '1'), satir(2, 'ORN-MLZ-118', '1', '1'), satir(3, 'ORN-MLZ-009', '1', '1'),
      satir(4, 'ORN-MLZ-001', '1', '1', { birim: 'KG' }), satir(5, 'ORN-MLZ-002', '1', '0', { tutar: '0' }),
    ]), baglam());
    assert.equal(d.durum, 'eksikli');
    assert.deepEqual(d.satirlar.map((s) => s.durum), ['kodsuz', 'kart-yok', 'kart-pasif', 'birim-farkli', 'fiyatsiz']);
    assert.deepEqual(d.eksikler, [I.kodYok(1), I.kartYok('ORN-MLZ-118'), I.kartPasif('ORN-MLZ-009'), I.birim('ORN-MLZ-001', 'KG', 'adet'), I.fiyat('ORN-MLZ-002')]);
  });

  test('birim büyük-küçük harf ve boşluk farkı eşleşmeyi bozmaz', () => {
    const d = logodanSatinAlmaDegerlendir(fis([satir(1, 'ORN-MLZ-001', '1', '1', { birim: ' Adet ' })]), baglam());
    assert.equal(d.durum, 'alinabilir');
  });

  test('Logo durumu: öneri bekler, sevk edilebilir dışı ve okunamayan alınmaz (yol 27)', () => {
    const s = [satir(1, 'ORN-MLZ-001', '1', '10')];
    assert.deepEqual(logodanSatinAlmaDegerlendir(fis(s, { durum: 1 }), baglam()).eksikler, [I.oneri]);
    assert.deepEqual(logodanSatinAlmaDegerlendir(fis(s, { durum: 2 }), baglam()).eksikler, [I.durum(2)]);
    assert.deepEqual(logodanSatinAlmaDegerlendir(fis(s, { durum: null }), baglam()).eksikler, [I.durumOkunamadi]);
  });

  test('4763: malzeme dışı satır bilgidir, alma durmaz ve nota yazılır; türü okunamayan satır eksiktir', () => {
    const s = [satir(1, 'ORN-MLZ-001', '1', '10'), satir(2, null, '1', '2')];
    const ind = logodanSatinAlmaDegerlendir(fis(s, { satirTurleri: [0, 2] }), baglam());
    assert.deepEqual([ind.durum, ind.eksikSatir, ind.eksikler], ['alinabilir', 0, []]);
    assert.deepEqual(ind.satirlar.map((x) => [x.durum, x.neden]), [['eslesti', null], ['malzeme-disi', null]]);
    for (const [tur, ad] of [[2, 'indirim'], [3, 'masraf'], [4, 'hizmet']] as const) {
      assert.deepEqual(logodanSatinAlmaDegerlendir(fis(s, { satirTurleri: [0, tur] }), baglam()).govde?.notlar, [I.malzemeDisi(ad)]);
    }
    const okunamayan = logodanSatinAlmaDegerlendir(fis(s, { satirTurleri: [0, null] }), baglam());
    assert.deepEqual([okunamayan.durum, okunamayan.eksikSatir, okunamayan.eksikler], ['alinabilir', 1, [I.satirTuruOkunamadi(2)]]);
    const yalniz = logodanSatinAlmaDegerlendir(fis(s, { satirTurleri: [4, 4] }), baglam());
    assert.deepEqual([yalniz.durum, yalniz.eksikler], ['eksikli', [I.yalnizBilgi]]);
  });

  test('4763: başlık indirimi ve tutmayan toplam almayı durdurmaz, nota yazılır; not tutar taşımaz', () => {
    const s = [satir(1, 'ORN-MLZ-001', '10', '64')];
    const notlar = (ek: Partial<SatinAlmaIcerigi>) => { const d = logodanSatinAlmaDegerlendir(fis(s, ek), baglam()); return [d.durum, d.eksikler, d.govde?.notlar]; };
    assert.deepEqual(notlar({ iskonto: '15' }), ['alinabilir', [], [I.baslikIndirimi]]);
    assert.deepEqual(notlar({ net: '800', kdv: '100' }), ['alinabilir', [], [I.toplam]]);
    assert.deepEqual(notlar({ net: '768.01', kdv: '128' }), ['alinabilir', [], []], 'bir kuruş yuvarlama farkı tutar sayılır');
    assert.doesNotMatch(`${I.baslikIndirimi}${I.malzemeDisi('indirim')}${I.toplam}`, /[0-9]/);
  });

  test('4763: başlığı tam fiş tam satırlarıyla alınır, eksik satır sayılır ve nedeni kalır; başlığı eksik fiş bütünüyle bekler', () => {
    const f = [satir(1, 'ORN-MLZ-001', '10', '64'), satir(2, 'ORN-MLZ-118', '5', '3'), satir(3, 'ORN-MLZ-002', '1', '0', { tutar: '0' }), satir(4, 'ORN-MLZ-002', '5', '3', { karsilanan: '5' })];
    const d = logodanSatinAlmaDegerlendir(fis(f), baglam());
    assert.deepEqual([d.durum, d.eksikSatir, d.govde?.satirlar.map((x) => x.logoSatirRef)], ['alinabilir', 2, [1]]);
    assert.deepEqual(d.eksikler, [I.kartYok('ORN-MLZ-118'), I.fiyat('ORN-MLZ-002')]);
    const b = logodanSatinAlmaDegerlendir(fis(f), baglam({ firma: null }));
    assert.deepEqual([b.durum, b.govde, b.eksikler[0]], ['eksikli', null, I.firmaYok('ORN-320.01.001')]);
    const y = logodanSatinAlmaDegerlendir(fis([f[1]!]), baglam());
    assert.deepEqual([y.durum, y.eksikSatir, y.govde], ['eksikli', 1, null], 'tam satırı olmayan fiş');
    assert.equal(logodanSatinAlmaDegerlendir(fis([satir(1, 'ORN-MLZ-001', '1', '1')], { tarih: null }), baglam()).eksikler[0], I.tarihYok);
  });

  test('döviz: USD/EUR Logo kuruyla, kursuz döviz ve bilinmeyen döviz eksikli; TL\'ye çevrilmez', () => {
    const s = [satir(1, 'ORN-MLZ-001', '10', '455.25', { dovizFiyati: '12.5', dovizTuru: 20 })];
    const eur = logodanSatinAlmaDegerlendir(fis(s, { dovizTuru: 20, kur: '36.42' }), baglam());
    assert.equal(eur.durum, 'alinabilir');
    assert.equal(eur.govde?.paraBirimi, 'EUR');
    assert.equal(eur.govde?.kur, '36.42');
    assert.equal(eur.govde?.satirlar[0]?.birimFiyat, '12.5', 'Logo TL fiyatı (455.25) değil, döviz fiyatı');
    assert.equal(eur.satirlar[0]?.birimFiyat, '12.5', 'önizleme satırı da döviz fiyatı');
    const usd = [satir(1, 'ORN-MLZ-001', '10', '455.25', { dovizFiyati: '12.5', dovizTuru: 1 })];
    assert.deepEqual(logodanSatinAlmaDegerlendir(fis(usd, { dovizTuru: 1, kur: null }), baglam()).eksikler, [I.kurYok('USD')]);
    assert.deepEqual(logodanSatinAlmaDegerlendir(fis(s, { dovizTuru: 17 }), baglam()).eksikler, [I.para(17)]);
  });

  test('4464: TL fişte TL fiyat; dövizli fişte PRPRICE, boşsa PRICE / satır kuru ya da belge kuru; hiçbiri yoksa ya da satır dövizi farklıysa satır eksik; yuvarlama dört ondalık', () => {
    const tl = logodanSatinAlmaDegerlendir(fis([satir(1, 'ORN-MLZ-001', '10', '455.25', { dovizFiyati: '12.5', dovizTuru: 1 })]), baglam());
    assert.equal(tl.govde?.satirlar[0]?.birimFiyat, '455.25');
    const usd = (ek: Partial<Satir>) => logodanSatinAlmaDegerlendir(fis([satir(1, 'ORN-MLZ-001', '10', '455.25', ek)], { dovizTuru: 1, kur: '36.42' }), baglam());
    assert.equal(usd({}).govde?.satirlar[0]?.birimFiyat, '12.5', 'PRPRICE yok: 455.25 / belge kuru 36.42');
    assert.equal(usd({ dovizFiyati: '0', satirKuru: '40' }).govde?.satirlar[0]?.birimFiyat, '11.3813', 'satır kuru belge kurundan önce: 455.25 / 40');
    const kursuzFiyatsiz = (ek: Partial<Satir>) => logodanSatinAlmaDegerlendir(fis([satir(1, 'ORN-MLZ-001', '10', '0', ek)], { dovizTuru: 1, kur: '36.42' }), baglam());
    for (const [d, ileti] of [
      [kursuzFiyatsiz({}), /USD birim fiyatı okunamadı/],
      [kursuzFiyatsiz({ dovizFiyati: null, dovizTuru: 1 }), /USD birim fiyatı okunamadı/],
      [usd({ dovizFiyati: '12.5', dovizTuru: 20 }), /fiyat dövizi belgenin dövizinden \(USD\) farklı/],
    ] as const) {
      assert.equal(d.durum, 'eksikli');
      assert.equal(d.govde, null);
      assert.equal(d.satirlar[0]?.durum, 'fiyatsiz');
      assert.match(d.eksikler.join(' | '), ileti);
    }
    assert.equal(usd({ dovizFiyati: '12.5', dovizTuru: 0 }).govde?.satirlar[0]?.birimFiyat, '12.5', 'satır PRCURR 0 belge dövizi sayılır');
    assert.equal(usd({ dovizFiyati: '12.123456789', dovizTuru: 1 }).govde?.satirlar[0]?.birimFiyat, '12.1235');
  });

  test('4464: dövizli fişte toplam denetimi Logo TL tutarlarıyla; tutmayan toplam yine yakalanır', () => {
    const s = [satir(1, 'ORN-MLZ-001', '10', '455.25', { dovizFiyati: '12.5', dovizTuru: 20 })];
    assert.deepEqual(logodanSatinAlmaDegerlendir(fis(s, { dovizTuru: 20, kur: '36.42' }), baglam()).govde?.notlar, [], 'döviz fiyatıyla yanlış "toplam tutmuyor" çıkmaz');
    const bozuk = logodanSatinAlmaDegerlendir(fis(s, { dovizTuru: 20, kur: '36.42', net: '9999', kdv: '0' }), baglam());
    assert.deepEqual(bozuk.govde?.notlar, [I.toplam]);
  });

  test('iptal ve CORE\'a bağlı fiş: alınmaz, gövde yok; CORE bağı iptalden önce gelir', () => {
    const s = [satir(1, 'ORN-MLZ-001', '1', '10')];
    const ip = logodanSatinAlmaDegerlendir(fis(s, { iptal: true }), baglam());
    assert.equal(ip.durum, 'iptal');
    assert.equal(ip.eksikler[0], I.iptal);
    const core = logodanSatinAlmaDegerlendir(fis(s, { iptal: true }), baglam({ core: { talepId: 't', siparisNo: 'SA-ORN-0041', iptal: false } }));
    assert.equal(core.durum, 'core');
    assert.equal(core.govde, null);
  });

  test('açık talep bilgisi alınan malzemeye göre; alma durmaz', () => {
    const d = logodanSatinAlmaDegerlendir(fis([satir(1, 'ORN-MLZ-001', '1', '10')]),
      baglam({ acikTalepler: [{ talepId: 'a', no: 'TLP-ORN-0012', malzemeKodu: 'ORN-MLZ-001' }, { talepId: 'b', no: 'TLP-ORN-0013', malzemeKodu: 'ORN-MLZ-002' }] }));
    assert.equal(d.durum, 'alinabilir');
    assert.deepEqual(d.acikTalepler.map((t) => t.no), ['TLP-ORN-0012']);
    assert.ok(d.bilgiler.includes(I.acikTalep('ORN-MLZ-001', 'TLP-ORN-0012')));
  });

  test('ayıklayıcı yardımcı cevabındaki status ve lineType alanlarını okur; eksik alan null (alınmaz)', () => {
    const g = {
      type: 'satin-alma-siparisi', logicalRef: 9101, number: 'ORN-SA-0101', date: '2026-12-09', status: 4, cancelled: false, arpCode: 'ORN-320.01.001',
      lines: [{ logicalRef: 1, lineType: 0, code: 'ORN-MLZ-001', amount: 10, unitCode: 'ADET', price: 64, total: 640 }, { logicalRef: 2, code: 'ORN-X', amount: 1 }],
    };
    const e = satinAlmaEkleriniAyikla(g, belgeIceriginiAyikla(g, 'satin-alma-siparisi', true));
    assert.equal(e?.durum, 4);
    assert.deepEqual(e?.satirTurleri, [0, null]);
    const eski = satinAlmaEkleriniAyikla({ ...g, status: undefined }, belgeIceriginiAyikla({ ...g, status: undefined }, 'satin-alma-siparisi', true));
    assert.equal(eski?.durum, null);
    assert.equal(satinAlmaEkleriniAyikla(g, null), null);
  });
});

describe('4763 satır termini (saf): Logo teslim tarihi boş ya da sipariş tarihinden önceyse satır terminsiz alınır', () => {
  const f = fis([satir(1, 'ORN-MLZ-001', '10', '64'), satir(2, 'ORN-MLZ-002', '5', '3')]);
  const terminler = (t: Record<string, string | null> | null) => { const d = logodanSatinAlmaDegerlendir(f, baglam(), t); return [d.durum, d.eksikler, d.govde?.satirlar.map((x) => x.termin)]; };
  test('alınan her satır kendi terminini alır; sipariş günü geçerlidir', () => {
    assert.deepEqual(terminler({ 1: '2026-12-20', 2: '2026-12-09' }), ['alinabilir', [], ['2026-12-20', '2026-12-09']]);
  });
  test('terminsiz ve erken terminli satır boş terminle alınır; hiç termin yoksa neden yazılır; terminler okunamadıysa fiş bekler', () => {
    assert.deepEqual(terminler({ 1: '2026-12-20', 2: '2026-12-08' }), ['alinabilir', [], ['2026-12-20', null]]);
    assert.deepEqual(terminler({ 1: null, 2: '2026-12-08' }), ['alinabilir', [I.terminYok], [null, null]]);
    assert.deepEqual(terminler(null), ['eksikli', [T.terminOkunamadi], undefined]);
  });
});
