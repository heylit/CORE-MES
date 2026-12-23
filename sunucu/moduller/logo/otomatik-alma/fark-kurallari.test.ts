import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { LogoBelgeIcerigi } from '#paylasilan/sozlesme/logo-belge-icerigi.ts';
import type { LogoSiparisFarki } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { type FarkBelgesi, type FarkSatiri, farklariBul, talepFarkBelgesi, terminiDolanlariDus } from './fark-kurallari.ts';

// 4763 S5 (saf): sipariş olmuş Logo belgesinin farkı siparişe alındığı andaki değerden sayılır. Veri uydurmadır.
const satir = (ref: number, ek: Partial<FarkSatiri> = {}): FarkSatiri => ({ ref, kod: `EK-${String(ref)}`, miktar: '10', fiyat: '100', termin: '2026-12-20', iptal: false, malzeme: true, ...ek });
const belge = (satirlar: FarkSatiri[], ek: Partial<FarkBelgesi> = {}): FarkBelgesi => ({ paraBirimi: 'TRY', cariKodu: 'ORN-C', iptal: false, oneri: false, terminBilinir: true, satirlar, ...ek });
const ozet = (f: readonly LogoSiparisFarki[]) => f.map((x) => [x.ref, x.alan, x.eski, x.yeni]);
const bul = (onceki: LogoSiparisFarki[], eski: FarkBelgesi, yeni: FarkBelgesi, sipariste = [1], yeniSatirYazilir = true) =>
  farklariBul(onceki, eski, yeni, { sipariste: new Set(sipariste), yeniSatirYazilir });

describe('4763 S5: sipariş olmuş Logo belgesinin farkı', () => {
  test('değişmeyen belge fark vermez; sayı biçimi farkı değişiklik sayılmaz', () => {
    assert.deepEqual(bul([], belge([satir(1)]), belge([satir(1, { miktar: '10.0000', fiyat: '100.00' })])), []);
  });
  test('miktar, fiyat, termin, malzeme, para birimi, firma ve öneriye dönüş yazılır', () => {
    const yeni = belge([satir(1, { miktar: '12', fiyat: '90', termin: '2027-01-05', kod: 'EK-X' })], { paraBirimi: 'EUR', cariKodu: 'ORN-D', oneri: true });
    assert.deepEqual(ozet(bul([], belge([satir(1)]), yeni)), [
      [null, 'durum', null, 'oneri'], [null, 'firma', 'ORN-C', 'ORN-D'], [null, 'para', 'TRY', 'EUR'],
      [1, 'malzeme', 'EK-1', 'EK-X'], [1, 'miktar', '10', '12'], [1, 'fiyat', '100', '90'], [1, 'termin', '2026-12-20', '2027-01-05'],
    ]);
  });
  test('ikinci değişiklikte ilk değer korunur; Logo eski değerine dönünce fark kalkar', () => {
    const [ilk, ikinci] = [belge([satir(1, { miktar: '12' })]), belge([satir(1, { miktar: '15' })])];
    const f1 = bul([], belge([satir(1)]), ilk);
    const f2 = bul(f1, ilk, ikinci);
    assert.deepEqual(ozet(f2), [[1, 'miktar', '10', '15']]);
    assert.deepEqual(bul(f2, ikinci, belge([satir(1)])), []);
  });
  test('silinen ve iptal edilen satır yazılır; kişi gördükten sonra yeniden yazılmaz', () => {
    const [once, sonra] = [belge([satir(1), satir(2)]), belge([satir(2, { iptal: true })])];
    const f = bul([], once, sonra, [1, 2]);
    assert.deepEqual(ozet(f), [[1, 'satir', null, 'silindi'], [2, 'satir', null, 'iptal']]);
    assert.deepEqual(ozet(bul(f, sonra, sonra, [1, 2])), ozet(f), 'görülmemiş fark durur');
    assert.deepEqual(bul([], sonra, sonra, [1, 2]), [], 'görülmüş fark geri gelmez');
  });
  test('Logo\'ya eklenen satır yalnız eksiği kalmamış siparişte farktır; hizmet satırı fark değildir', () => {
    const yeni = belge([satir(1), satir(2), satir(3, { malzeme: false })]);
    assert.deepEqual(ozet(bul([], belge([satir(1)]), yeni)), [[2, 'satir', null, 'eklendi']]);
    assert.deepEqual(bul([], belge([satir(1)]), yeni, [1], false), []);
  });
  test('siparişte olmayan (eksik) satırın değişmesi fark değildir', () => {
    assert.deepEqual(bul([], belge([satir(1), satir(2)]), belge([satir(1), satir(2, { miktar: '3' })]), [1], false), []);
  });
  test('terminler okunamadıysa termin farkı aranmaz, önceki fark durur', () => {
    const f = bul([], belge([satir(1)]), belge([satir(1, { termin: '2027-01-05' })]));
    assert.deepEqual(ozet(bul(f, belge([satir(1, { termin: '2027-01-05' })]), belge([satir(1, { termin: null })], { terminBilinir: false }))), [[1, 'termin', '2026-12-20', '2027-01-05']]);
  });
  test('CORE\'da boşken Logo\'dan dolan terminin farkı düşer; dolmayan ve değişen termin durur', () => {
    const f = bul([], belge([satir(1, { termin: null }), satir(2, { termin: null }), satir(3)]), belge([satir(1), satir(2), satir(3, { termin: '2027-02-01' })]), [1, 2, 3]);
    assert.deepEqual(ozet(terminiDolanlariDus(f, new Set([1, 3]))), [[2, 'termin', null, '2026-12-20'], [3, 'termin', '2026-12-20', '2027-02-01']]);
  });
  test('talebe Logo\'da eklenen malzeme ve hizmet farktır; öteki satır türleri fark değildir', () => {
    const talep = (turler: number[]): LogoBelgeIcerigi => ({
      tur: 'talep', logoKayitNo: 9, no: 'ORN-LT-9', belgeNo: null, tarih: '2026-12-01', cariKodu: null, cariAdi: null, odemePlani: null, projeKodu: null, dovizTuru: null, kur: null,
      brut: null, iskonto: null, kdv: null, net: null, iptal: false,
      satirlar: turler.map((satirTuru, n) => ({ logoKayitNo: n + 1, satirTuru, kod: `EK-${String(n + 1)}`, ad: null, miktar: '4', karsilanan: '0', birim: 'ADET', fiyat: null, tutar: null, kdvOrani: null, siparisNo: null })),
    });
    assert.deepEqual(ozet(bul([], talepFarkBelgesi(talep([0])), talepFarkBelgesi(talep([0, 0, 4, 2])))), [[2, 'satir', null, 'eklendi'], [3, 'satir', null, 'eklendi']]);
  });
});
