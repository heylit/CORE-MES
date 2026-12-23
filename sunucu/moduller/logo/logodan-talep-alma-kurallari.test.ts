import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { LogoBelgeIcerigi } from '#paylasilan/sozlesme/logo-belge-icerigi.ts';
import { kalanMiktar, logodanTalepDegerlendir, SATIN_ALMA_TALEBI_ILETILERI, type TalepAlmaBaglami, talepTuruOkunmamisMi } from './logodan-talep-alma-kurallari.ts';

// 4268 (saf): Logo talep fişinin alınabilirliği. Veri ORN-.
const satir = (ref: number, kod: string | null, miktar: string, ek: Partial<LogoBelgeIcerigi['satirlar'][number]> = {}): LogoBelgeIcerigi['satirlar'][number] => ({
  logoKayitNo: ref, kod, ad: null, miktar, birim: 'ADET', fiyat: null, tutar: null, kdvOrani: null, karsilanan: '0', siparisNo: null, satirTuru: 0, ...ek,
});
const fis = (satirlar: LogoBelgeIcerigi['satirlar'], ek: Partial<LogoBelgeIcerigi> = {}): LogoBelgeIcerigi => ({
  tur: 'talep', logoKayitNo: 9, no: 'ORN-TF-9', belgeNo: null, tarih: '2026-12-04', iptal: false, cariKodu: null, cariAdi: null, odemePlani: null,
  projeKodu: null, dovizTuru: null, kur: null, brut: null, iskonto: null, kdv: null, net: null, satirlar, ...ek,
});
const baglam = (ek: Partial<TalepAlmaBaglami> = {}): TalepAlmaBaglami => ({
  kartlar: new Map([['ORN-A', { no: 1, kod: 'ORN-A', ad: 'ORN a', birim: 'adet', aktif: true }], ['ORN-H', { no: 2, kod: 'ORN-H', ad: 'ORN h', birim: 'adet', aktif: true }]]),
  kartReddi: new Map([[1, null], [2, 'Bu kart türü talepte seçilemez.']]), hizmetKartReddi: new Map([[1, 'Bu kart türü talepte seçilemez.'], [2, null]]),
  core: null, proje: null, ...ek,
});

describe('4268 Logo talep fişi alınabilirliği (saf)', () => {
  test('kalan miktar dört basamakta, sıfır ve eksi kalan "0"', () => {
    assert.equal(kalanMiktar('40', '15'), '25');
    assert.equal(kalanMiktar('1.3', '0.1'), '1.2');
    assert.equal(kalanMiktar('0.3', '0.1'), '0.2', 'kayan nokta artığı yuvarlanır');
    assert.equal(kalanMiktar('1', '0.00004'), '1');
    assert.equal(kalanMiktar('5', '5'), '0');
    assert.equal(kalanMiktar('5', '7'), '0');
    assert.equal(kalanMiktar('2.5', null), '2.5');
  });
  test('eşleşen satırlar kalan miktarla kalem olur; kısmen karşılanan bilgi, proje bağlanır', () => {
    const d = logodanTalepDegerlendir(fis([satir(91, 'ORN-A', '12'), satir(92, 'ORN-A', '40', { karsilanan: '15' })], { projeKodu: 'ORN.P1' }),
      baglam({ proje: { id: 7, kod: 'ORN.P1' } }));
    assert.equal(d.kayit.durum, 'alinabilir');
    assert.deepEqual(d.kalemler, [{ malzemeNo: 1, miktar: '12', logoSatirRef: 91, hizmet: false }, { malzemeNo: 1, miktar: '25', logoSatirRef: 92, hizmet: false }]);
    assert.equal(d.projeId, 7);
    // Bir kalemi eksik fiş tam kalemiyle açılır (4763): projesi de bağlanır. CORE'da olanda yeniden bağlanmaz.
    const eksikli = logodanTalepDegerlendir(fis([satir(91, 'ORN-A', '12'), satir(92, 'ORN-YOK', '3')], { projeKodu: 'ORN.P1' }), baglam({ proje: { id: 7, kod: 'ORN.P1' } }));
    assert.deepEqual([eksikli.kayit.durum, eksikli.eslesenler.length, eksikli.projeId], ['eksikli', 1, 7]);
    assert.deepEqual(d.kayit.bilgiler, ["2. satır Logo'da 40 ADET istenmiş, 15 karşılanmış; kalan 25 alınır."]);
  });
  test('Logo eksi karşılanan gönderirse sıfır sayılır, kalan miktarın tamamıdır', () => {
    const d = logodanTalepDegerlendir(fis([satir(93, 'ORN-A', '6', { karsilanan: '-2' })]), baglam());
    assert.deepEqual(d.kayit.satirlar.map((x) => [x.karsilanan, x.kalan, x.durum]), [['0', '6', 'eslesti']]);
    assert.deepEqual(d.kalemler, [{ malzemeNo: 1, miktar: '6', logoSatirRef: 93, hizmet: false }]);
  });
  test('kart yok, talebe uygun değil, birim farklı, kodsuz satır eksiktir; kalanı olmayan satır yalnız atlanır', () => {
    const d = logodanTalepDegerlendir(fis([
      satir(1, 'ORN-YOK', '1'), satir(2, 'ORN-H', '1'), satir(3, 'ORN-A', '1', { birim: 'KG' }), satir(4, null, '1'), satir(5, 'ORN-A', '3', { karsilanan: '3' }),
      satir(6, 'ORN-A', '2', { birim: 'adet' }),
    ]), baglam());
    assert.equal(d.kayit.durum, 'eksikli');
    assert.equal(d.kalemler, null);
    assert.deepEqual(d.kayit.satirlar.map((x) => x.durum), ['kart-yok', 'kart-uygun-degil', 'birim-farkli', 'kodsuz', 'karsilandi', 'eslesti']);
    assert.equal(d.kayit.eksikler.length, 4);
    assert.match(d.kayit.eksikler[1]!, /ORN-H: Bu kart türü talepte seçilemez/);
  });
  test('Logo birimi yoksa birim farklı sayılır (satış almasındaki kural)', () => {
    assert.equal(logodanTalepDegerlendir(fis([satir(1, 'ORN-A', '1', { birim: null })]), baglam()).kayit.satirlar[0]!.durum, 'birim-farkli');
  });
  test('hepsi karşılanmış fiş eksikli; numarasız fiş eksikli', () => {
    assert.match(logodanTalepDegerlendir(fis([satir(1, 'ORN-A', '3', { karsilanan: '4' })]), baglam()).kayit.eksikler.join(), /alınacak satır yok/);
    const d = logodanTalepDegerlendir(fis([satir(1, 'ORN-A', '3')], { no: null }), baglam());
    assert.deepEqual([d.kayit.durum, d.kayit.no], ['eksikli', '#9']);
  });
  test('iptal fiş iptal, CORE\'a bağlı fiş CORE\'da; ikisi de kalem vermez', () => {
    const iptal = logodanTalepDegerlendir(fis([satir(1, 'ORN-A', '3')], { iptal: true }), baglam({ core: { talepId: 'x', no: 'ST-2026-001' } }));
    assert.deepEqual([iptal.kayit.durum, iptal.kalemler], ['iptal', null]);
    assert.match(iptal.kayit.eksikler[0]!, /iptal edilmiş/);
    const core = logodanTalepDegerlendir(fis([satir(1, 'ORN-YOK', '3')]), baglam({ core: { talepId: 'x', no: 'ST-2026-001' } }));
    assert.deepEqual([core.kayit.durum, core.kalemler, core.projeId], ['core', null, null]);
  });
  test('proje kodu CORE\'da yoksa bilgi, talep projesiz', () => {
    const d = logodanTalepDegerlendir(fis([satir(1, 'ORN-A', '3')], { projeKodu: 'ORN.YOK' }), baglam());
    assert.deepEqual([d.kayit.durum, d.projeId], ['alinabilir', null]);
    assert.match(d.kayit.bilgiler.join(), /Proje ORN\.YOK CORE'da yok/);
  });
  // 4667: hizmet satırı (tür 4) alınan hizmet kartına bağlanır; aynı kodlu malzeme kartı kullanılmaz. Türü okunamayan ve malzeme/hizmet olmayan satır alınmaz.
  test('hizmet satırı hizmet kartıyla, malzeme satırı malzeme kartıyla tek talepte alınır', () => {
    const d = logodanTalepDegerlendir(fis([satir(1, 'ORN-A', '2'), satir(2, 'ORN-H', '1', { satirTuru: 4 })]), baglam());
    assert.equal(d.kayit.durum, 'alinabilir');
    assert.deepEqual(d.kalemler, [{ malzemeNo: 1, miktar: '2', logoSatirRef: 1, hizmet: false }, { malzemeNo: 2, miktar: '1', logoSatirRef: 2, hizmet: true }]);
    assert.deepEqual(d.kayit.satirlar.map((x) => x.satirTuru), [0, 4]);
  });
  test('türüne uymayan kart: hizmet satırı malzeme kartına, malzeme satırı hizmet kartına bağlanmaz', () => {
    const d = logodanTalepDegerlendir(fis([satir(1, 'ORN-A', '2', { satirTuru: 4 }), satir(2, 'ORN-H', '1')]), baglam());
    assert.deepEqual(d.kayit.satirlar.map((x) => x.durum), ['kart-uygun-degil', 'kart-uygun-degil']);
    assert.match(d.kayit.eksikler[0]!, /^Hizmet ORN-A: /);
    assert.match(d.kayit.eksikler[1]!, /^Malzeme ORN-H: /);
    assert.match(logodanTalepDegerlendir(fis([satir(1, 'ORN-YOK', '1', { satirTuru: 4 })]), baglam()).kayit.eksikler[0]!, /^Hizmet ORN-YOK CORE'da yok/);
  });
  test('satır türü okunamadıysa (eski yardımcı) satır alınmaz, malzeme sayılmaz', () => {
    const d = logodanTalepDegerlendir(fis([satir(1, 'ORN-A', '2', { satirTuru: null }), satir(2, 'ORN-A', '1', { satirTuru: undefined })]), baglam());
    assert.equal(d.kayit.durum, 'eksikli');
    assert.equal(d.kalemler, null);
    assert.deepEqual(d.kayit.satirlar.map((x) => [x.durum, x.malzemeNo, x.satirTuru]), [['tur-okunamadi', null, null], ['tur-okunamadi', null, null]]);
    assert.match(d.kayit.eksikler[0]!, /satır türü okunamadı; Logo yardımcısı güncellenmeli/);
    assert.equal(SATIN_ALMA_TALEBI_ILETILERI.kalemEksigi('tur-okunamadi'), 'Logo yardımcısı güncellenmeli');
    assert.equal(talepTuruOkunmamisMi(fis([satir(1, 'ORN-A', '2'), satir(2, 'ORN-A', '1', { satirTuru: null })])), true);
    assert.equal(talepTuruOkunmamisMi(fis([satir(1, 'ORN-A', '2'), satir(2, 'ORN-H', '1', { satirTuru: 4 })])), false);
  });
  test('malzeme ya da hizmet olmayan satır türü numarasıyla eksik, kart aranmaz', () => {
    const d = logodanTalepDegerlendir(fis([satir(1, null, '1', { satirTuru: 3 })]), baglam());
    assert.deepEqual([d.kayit.satirlar[0]!.durum, d.kayit.satirlar[0]!.satirTuru], ['tur-disi', 3]);
    assert.match(d.kayit.eksikler[0]!, /1\. satır Logo satır türü 3; yalnız malzeme ve hizmet satırı alınır/);
  });
});
