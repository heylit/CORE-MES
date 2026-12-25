import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  adimaVerilen, adimEngelleri, adimMalzemesiIsi, emirIsi, emirSiparisiDurumu, istegiAdiminMi, malzemeAdimlari, malzemeEngeli, sevkEngeli,
  type AdimEngeliGirdisi, type EmirMalzemesi,
} from './kurallar.ts';

// 4746 D4: Üretim emri işlerinde açılan satırın saf kuralları (adımın malzemesi, yapılamayan işin nedeni, siparişin durumu). Veriler uydurmadır.
const emir = { emirId: 9, emirNo: 'ORN-UE-9', acilma: '2026-12-10T08:00:00+03:00', opNo: 10, istasyonAd: null, rezerveFisNo: null, istek: null };
const malzeme = (x: Partial<EmirMalzemesi> = {}): EmirMalzemesi => ({ malzemeId: 1, ad: 'ORN', birim: 'kg', ihtiyac: 5000n, verilen: 0n, rezerve: 0n, ...x });
const YETKI = ['stok.transfer', 'stok.istek'];
const DEPOCU = [...YETKI, 'stok.giris', 'stok.cikis'];

describe('4746 D4: emir ayrıntısı kuralları', () => {
  test('malzeme isteyen adımlar OP sırasıyla; aynı adımın aynı malzemesi toplanır, adımsız ve verilmeyen tür girmez', () => {
    const l = malzemeAdimlari([
      { malzemeNo: 2, opNo: 20, brut: '1' }, { malzemeNo: 1, opNo: 10, brut: '2' }, { malzemeNo: 1, opNo: 10, brut: '0.5' }, { malzemeNo: 1, opNo: null, brut: '9' }, { malzemeNo: 7, opNo: 10, brut: '1' },
    ], (m) => m !== 7);
    assert.deepEqual(l.map((a) => [a.opNo, [...a.ihtiyac]]), [[10, [[1, 2500n]]], [20, [[2, 1000n]]]]);
  });

  test('emre verilen, malzemeyi isteyen adımlara OP sırasıyla sayılır: ikinci adım ilkinden artanı alır', () => {
    const adimlar = [{ opNo: 10, ihtiyac: new Map([[1, 4000n]]) }, { opNo: 20, ihtiyac: new Map([[1, 3000n]]) }];
    assert.equal(adimaVerilen(4000n, adimlar, 10, 1), 4000n);
    assert.equal(adimaVerilen(4000n, adimlar, 20, 1), 0n);
    assert.equal(adimaVerilen(5500n, adimlar, 20, 1), 1500n);
    assert.equal(adimaVerilen(5500n, adimlar, 10, 1), 4000n, 'aşanı sonraki adımındır');
    assert.equal(adimaVerilen(9500n, adimlar, 20, 1), 5500n, 'son adımda aşan görünür');
    assert.equal(adimaVerilen(500n, adimlar, 20, 2), 500n, 'önceki adımın istemediği malzeme düşülmez');
  });

  test('istek, istasyonu tutan adımındır; tutan yoksa malzemeyi isteyen ilk adımın', () => {
    const adimlar = [{ opNo: 10, istasyonId: 4, ihtiyac: new Map([[1, 1n]]) }, { opNo: 20, istasyonId: 5, ihtiyac: new Map([[1, 1n]]) }];
    assert.deepEqual([10, 20].map((op) => istegiAdiminMi({ malzemeId: 1, istasyonId: 5 }, adimlar, op)), [false, true]);
    assert.deepEqual([10, 20].map((op) => istegiAdiminMi({ malzemeId: 1, istasyonId: null }, adimlar, op)), [true, false]);
    assert.deepEqual([10, 20].map((op) => istegiAdiminMi({ malzemeId: 1, istasyonId: 99 }, adimlar, op)), [true, false]);
  });

  test('malzeme engeli yalnız serbest stok yokken ve nedeni bilinince yazılır', () => {
    const g = { serbest: 0n, karantinada: 0n, birim: 'kg', siparis: null };
    const siparis = { no: 'ORN-SA-1', termin: '2099-03-04' };
    assert.equal(malzemeEngeli(g), null, 'nedeni bilinmiyorsa istek açılabilir');
    assert.equal(malzemeEngeli({ ...g, serbest: 1n, karantinada: 5n, siparis }), null, 'serbest stok varsa hazırlanır');
    assert.equal(malzemeEngeli({ ...g, siparis }), 'Depoda yok. Sipariş ORN-SA-1 bekleniyor, termin 04.03.2099.');
    assert.equal(malzemeEngeli({ ...g, karantinada: 2500n }), 'Karantinada 2,5 kg, kalite kararı bekliyor.');
    assert.equal(malzemeEngeli({ ...g, karantinada: 2000n, birim: null, siparis: { no: null, termin: null } }), 'Karantinada 2, kalite kararı bekliyor. Sipariş numarasız bekleniyor.');
  });

  test('engelli malzemede Malzeme hazırla yok; emirde engelsiz bir eksik varsa düğme kalır', () => {
    const engel = 'Depoda yok. Sipariş ORN-SA-1 bekleniyor.';
    assert.deepEqual(adimMalzemesiIsi(emir, malzeme({ engel }), YETKI), { durum: 'Depoda yok', ton: 'pasif', eylem: null, neden: engel });
    assert.deepEqual(emirIsi({ ...emir, malzemeler: [malzeme({ engel }), malzeme({ malzemeId: 2 })] })!.eylemler, [{ anahtar: 'malzeme-hazirla', kayitId: 9 }]);
    assert.deepEqual(emirIsi({ ...emir, malzemeler: [malzeme({ engel }), malzeme({ malzemeId: 2, engel })] })!.eylemler, []);
  });

  test('adımın malzemesi: eksikte Malzeme hazırla, istekte Malzeme teslim et, yetkisizde düğme de neden de yok, verilince satır düşer', () => {
    assert.deepEqual(adimMalzemesiIsi(emir, malzeme(), YETKI), { durum: 'Malzeme bekliyor', ton: 'bilgi', eylem: 'malzeme-hazirla', neden: null });
    const istekli = { ...emir, istek: { id: 3, durum: 'hazirlaniyor' as const, yolda: 0n, kalan: 5000n } };
    assert.equal(adimMalzemesiIsi(istekli, malzeme(), YETKI)!.eylem, 'teslim-et');
    assert.deepEqual([adimMalzemesiIsi(emir, malzeme(), ['stok.istek'])!.eylem, adimMalzemesiIsi(emir, malzeme(), ['stok.istek'])!.neden], [null, null]);
    assert.equal(adimMalzemesiIsi(emir, malzeme({ verilen: 5000n }), YETKI), null);
  });

  test('yapılamayan adım işleri nedeniyle: önceki adım, firma, firmadaki parça; yapılabilen iş ve biten adım yazılmaz', () => {
    const g: AdimEngeliGirdisi = { fason: false, tamam: false, firmaVar: false, onceki: { opNo: 10, hazir: 0 }, fasonda: 0, eylemler: new Set(), dugmesizIs: false, islemler: DEPOCU };
    const metin = (x: Partial<AdimEngeliGirdisi>) => adimEngelleri({ ...g, ...x }).map((e) => [e.eylem, e.neden]);
    assert.deepEqual(metin({}), [['parca-hazirla', 'OP 10 henüz parça bitirmedi.']]);
    assert.deepEqual(metin({ onceki: { opNo: 10, hazir: 3 } }), [['parca-hazirla', 'Depoda bu operasyonu bekleyen parça yok.']]);
    assert.deepEqual(metin({ onceki: { opNo: 10, hazir: 3 }, eylemler: new Set(['parca-hazirla']) }), []);
    assert.deepEqual(metin({ onceki: null }), [], 'ilk adımın işi malzemedir');
    assert.deepEqual(metin({ tamam: true }), []);
    assert.deepEqual(metin({ fason: true }), [['fasona-gonder', 'OP 10 henüz parça bitirmedi.'], ['kabul-et', 'Firmada parça yok.']]);
    assert.deepEqual(metin({ fason: true, onceki: { opNo: 10, hazir: 2 } })[0], ['fasona-gonder', 'Fason firması seçilmedi.']);
    assert.deepEqual(metin({ fason: true, onceki: { opNo: 10, hazir: 2 }, firmaVar: true, fasonda: 2 }), [['fasona-gonder', 'Gidecek parça yok.']]);
    assert.deepEqual(metin({ fason: true, eylemler: new Set(['sevk-et', 'kabul-et']) }), []);
    assert.deepEqual(metin({ dugmesizIs: true }), [], 'işi olan ama düğmesi gelmeyen kişiye iş yok denmez');
    assert.deepEqual(metin({ islemler: ['stok.transfer'] }), [], 'Malzeme hazırla iki yetki ister');
    assert.deepEqual(metin({ fason: true, islemler: ['stok.fason-donus'] }), [['kabul-et', 'Firmada parça yok.']]);
    assert.deepEqual(metin({ fason: true, islemler: ['stok.transfer'] }), [['fasona-gonder', 'OP 10 henüz parça bitirmedi.']]);
  });

  test('ürün sevkinin nedeni: biten yok, emir sürüyor, depodan çıkacak yok; işi olan ya da tamamlanan sevkte yazılmaz', () => {
    const g = { isVar: false, tamamlandi: false, uretilen: 3, emirBitti: false, islemler: DEPOCU };
    const neden = (x: Partial<typeof g> | { uretilen: null }) => sevkEngeli({ ...g, ...x })[0]?.neden ?? null;
    assert.equal(neden({ uretilen: null }), 'Biten ürün yok.');
    assert.equal(neden({}), 'Emir bitince sevk edilir; erken çıkışı planlama bırakır.');
    assert.equal(neden({ emirBitti: true }), 'Depodan çıkacak ürün yok.');
    assert.equal(neden({ isVar: true }), null);
    assert.equal(neden({ tamamlandi: true }), null);
    assert.equal(neden({ islemler: ['stok.transfer'] }), null);
  });

  test('siparişin durumu: kısmi gelen kapanmaz, kalan yazılır; geciken kırmızı; gelen bilinmiyorsa kalan boş', () => {
    const s = { tur: 'malzeme' as const, miktar: 10000n, gelen: 0n, kapali: false, termin: '2099-01-10' };
    const d = (x: object, bugun = '2099-01-10') => { const r = emirSiparisiDurumu({ ...s, ...x }, bugun); return [r.kalan, r.durum, r.ton]; };
    assert.deepEqual(d({}), [10000n, 'Bekleniyor', 'bilgi'], 'termin günü gecikmiş değildir');
    assert.deepEqual(d({}, '2099-01-11'), [10000n, 'Bekleniyor, gecikti', 'hata']);
    assert.deepEqual(d({ gelen: 4000n }), [6000n, 'Kısmi geldi', 'uyari']);
    assert.deepEqual(d({ gelen: 12000n }, '2099-02-01'), [0n, 'Tamamlandı', 'tamam']);
    assert.deepEqual(d({ gelen: 4000n, kapali: true }, '2099-02-01'), [6000n, 'Kapatıldı', 'pasif']);
    assert.deepEqual(d({ tur: 'satis', gelen: 4000n }), [6000n, 'Kısmi gitti', 'uyari']);
    assert.deepEqual(d({ tur: 'satis', gelen: null }), [null, 'Sevk bekliyor', 'bilgi']);
    assert.deepEqual(d({ tur: 'satis', gelen: 10000n }), [0n, 'Sevk edildi', 'tamam']);
  });
});
