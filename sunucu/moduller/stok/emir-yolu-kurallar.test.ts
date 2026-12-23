import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirSevkDurumu, emirYoluAdimDurumu, emirYoluAsamasi, fasonAdimMetni, konumlariTopla, type EmirYoluAdimGirdisi } from './kurallar.ts';

// 4655 T1: Üretim emri işleri saf kuralları (operasyon durumu, sevk durumu, emir aşaması, adetlerin yeri).
const adim = (x: Partial<EmirYoluAdimGirdisi>): EmirYoluAdimGirdisi => ({ durum: 'bekliyor', fason: false, gonderilen: 0, donenSaglam: 0, donenHurda: 0, gidecek: false, ...x });

describe('4655 T1: emir yolu kuralları', () => {
  test('operasyon durumu: içeride Bekliyor / Çalışıyor / Bitti', () => {
    assert.deepEqual(emirYoluAdimDurumu(adim({})), { durum: 'Bekliyor', ton: 'pasif' });
    assert.deepEqual(emirYoluAdimDurumu(adim({ durum: 'calisiyor' })), { durum: 'Çalışıyor', ton: 'bilgi' });
    assert.deepEqual(emirYoluAdimDurumu(adim({ durum: 'tamam' })), { durum: 'Bitti', ton: 'tamam' });
    // İçerideki adımda fason alanları okunmaz.
    assert.equal(emirYoluAdimDurumu(adim({ gidecek: true, gonderilen: 3 })).durum, 'Bekliyor');
  });
  test('operasyon durumu: fason Gidecek / Fasonda / Döndü; kısmi gidişte dönen tamamsa kalan Gidecek', () => {
    const f = (x: Partial<EmirYoluAdimGirdisi>) => emirYoluAdimDurumu(adim({ fason: true, ...x })).durum;
    assert.equal(f({}), 'Bekliyor');
    assert.equal(f({ gidecek: true }), 'Gidecek');
    assert.equal(f({ gonderilen: 5, donenSaglam: 2 }), 'Fasonda');
    assert.equal(f({ gonderilen: 5, donenSaglam: 4, donenHurda: 1 }), 'Döndü');
    assert.equal(f({ gonderilen: 3, donenSaglam: 3, gidecek: true }), 'Gidecek');
    assert.equal(f({ gonderilen: 3, donenSaglam: 1, gidecek: true }), 'Fasonda', 'dönmeyen parça önce');
    assert.equal(f({ durum: 'tamam' }), 'Döndü');
  });
  test('4699: fason adımında adetler yazar; depodan çıkmamış gidiş gidecektir; adet yoksa durumun kendisi', () => {
    assert.equal(fasonAdimMetni('Gidecek', { fasonda: 0, gidecek: 5, cikacak: 0 }), 'Gidecek 5');
    assert.equal(fasonAdimMetni('Fasonda', { fasonda: 5, gidecek: 3, cikacak: 0 }), 'Fasonda 5 · Gidecek 3');
    assert.equal(fasonAdimMetni('Fasonda', { fasonda: 0, gidecek: 1, cikacak: 4 }), 'Gidecek 5');
    assert.equal(fasonAdimMetni('Bekliyor', { fasonda: 0, gidecek: 0, cikacak: 0 }), 'Bekliyor');
    assert.equal(fasonAdimMetni('Döndü', undefined), 'Döndü');
    assert.equal(emirYoluAsamasi({ malzeme: null, adimlar: [{ fason: true, durum: 'Gidecek', durumMetni: 'Gidecek 5', ton: 'bilgi' }], sevk: null }).metin, 'Fason: Gidecek 5');
  });
  test('sevk durumu: listede yok -> null, kaldırıldı -> null, işsiz ya da iş iptal -> Sevk bekliyor, işin durumu', () => {
    assert.equal(emirSevkDurumu(undefined), null);
    assert.equal(emirSevkDurumu({ kaldirildi: '2099-01-01T00:00:00Z', isDurumu: null, isIptalEdildi: false }), null);
    assert.equal(emirSevkDurumu({ kaldirildi: null, isDurumu: null, isIptalEdildi: false })?.durum, 'Sevk bekliyor');
    assert.equal(emirSevkDurumu({ kaldirildi: null, isDurumu: 'yolda', isIptalEdildi: true })?.durum, 'Sevk bekliyor');
    assert.deepEqual(emirSevkDurumu({ kaldirildi: null, isDurumu: 'yolda', isIptalEdildi: false }), { durum: 'Yolda', ton: 'uyari' });
    assert.equal(emirSevkDurumu({ kaldirildi: null, isDurumu: 'tamamlandi', isIptalEdildi: false })?.durum, 'Tamamlandı');
  });
  test('emir aşaması: malzeme > fason > sevk > üretimde; tanımsız malzeme aşamayı durdurmaz', () => {
    const m = { bekliyor: true, durum: 'Rezerve var', ton: 'bilgi' as const };
    const fasonda = { fason: true, durum: 'Fasonda', ton: 'uyari' as const };
    const sevk = { durum: 'Yolda', ton: 'uyari' as const };
    assert.deepEqual(emirYoluAsamasi({ malzeme: m, adimlar: [fasonda], sevk }), { tur: 'malzeme', metin: 'Malzeme: Rezerve var', ton: 'bilgi' });
    assert.equal(emirYoluAsamasi({ malzeme: { ...m, durum: 'Malzeme bekliyor' }, adimlar: [], sevk: null }).metin, 'Malzeme bekliyor', 'söz yinelenmez');
    assert.deepEqual(emirYoluAsamasi({ malzeme: { ...m, bekliyor: false }, adimlar: [fasonda], sevk }), { tur: 'fason', metin: 'Fason: Fasonda', ton: 'uyari' });
    assert.deepEqual(emirYoluAsamasi({ malzeme: null, adimlar: [{ fason: true, durum: 'Döndü', ton: 'tamam' }], sevk }), { tur: 'sevk', metin: 'Sevk: Yolda', ton: 'uyari' });
    assert.equal(emirYoluAsamasi({ malzeme: null, adimlar: [{ fason: false, durum: 'Fasonda', ton: 'uyari' }], sevk: null }).tur, 'uretim', 'içerideki adım fason sayılmaz');
    assert.equal(emirYoluAsamasi({ malzeme: null, adimlar: [], sevk: { durum: 'Tamamlandı', ton: 'tamam' } }).metin, 'Üretimde');
    // D2 Arayüz: Sevk et düğmesi olan emir (depodan çıkacak ürün sevki) sevk aşamasındadır, sevk durumu okunamasa da.
    assert.deepEqual(emirYoluAsamasi({ malzeme: null, adimlar: [], sevk: null, sevkIsi: true }), { tur: 'sevk', metin: 'Sevk: Depodan çıkacak', ton: 'bilgi' });
  });
  test('adetlerin yeri: aynı yer toplanır, sıra korunur, sıfır yazılmaz', () => {
    assert.deepEqual(konumlariTopla([{ yer: 'IST-1', adet: 2 }, { yer: 'DEPO', adet: 3 }, { yer: 'IST-1', adet: 4 }, { yer: 'YOL', adet: 0 }]),
      [{ yer: 'IST-1', adet: 6 }, { yer: 'DEPO', adet: 3 }]);
    assert.deepEqual(konumlariTopla([]), []);
  });
});
