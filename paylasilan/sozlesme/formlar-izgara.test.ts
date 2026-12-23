import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  baslangicSatirlari, basiliSatirlarUyar, doldurulanHucreler, doldurulanSayisi, hucreAdlari, izgaraHatasi, izgaraSatirlari, izgaraSutunPaylari, kisaHucreler, type IzgaraBicimi,
} from './formlar-izgara.ts';
import { paketDosyasiOku } from './formlar-paket.ts';
import { sablonIcerigiSemasi } from './formlar.ts';

const h = (s: number, k: number, rol: 'baslik' | 'metin' | 'doldur' | 'bos', metin: string | null = null, ss = 1, ks = 1) => ({ s, k, ss, ks, rol, metin });
// 3 x 3: üstte iki sütunluk başlık, solda iki satırlık başlık, ortada birleşik doldurulan hücre.
const IZGARA: IzgaraBicimi = { satir: 3, sutun: 3, hucreler: [h(0, 0, 'baslik', 'ORN-Ölçü', 1, 2), h(0, 2, 'bos'), h(1, 0, 'baslik', 'ORN-Delik', 2, 1), h(1, 1, 'doldur', null, 1, 2)] };

describe('form ızgarası (4886)', () => {
  test('satırlar birleşik hücreyi bir kez verir, listede olmayan yer doldurulan hücredir', () => {
    assert.deepEqual(izgaraSatirlari(IZGARA).map((s) => s.map((x) => `${String(x.k)}${x.rol}`)), [['0baslik', '2bos'], ['0baslik', '1doldur'], ['1doldur', '2doldur']]);
    assert.deepEqual([...doldurulanHucreler(IZGARA)], ['1-1', '2-1', '2-2']);
    assert.equal(doldurulanSayisi(IZGARA), 3);
  });

  test('taşan, üst üste binen ve yazısız başlık hücresi reddedilir; sözleşme aynı kuralı uygular', () => {
    assert.equal(izgaraHatasi(IZGARA), null);
    assert.match(izgaraHatasi({ ...IZGARA, hucreler: [h(2, 2, 'doldur', null, 1, 2)] }) ?? '', /dışına taşıyor/);
    assert.match(izgaraHatasi({ ...IZGARA, hucreler: [h(0, 0, 'baslik', 'A', 2, 2), h(1, 1, 'metin', 'B')] }) ?? '', /2\. satır 2\. sütun: .*üstüne biniyor/);
    assert.match(izgaraHatasi({ ...IZGARA, hucreler: [h(0, 0, 'baslik')] }) ?? '', /boş/);
    const icerik = (hucreler: unknown[]) => ({ ogeler: [{ anahtar: 'g', baslik: 'ORN', tur: 'izgara', satir: 2, sutun: 2, hucreler }] });
    assert.equal(sablonIcerigiSemasi.safeParse(icerik([{ s: 0, k: 0, rol: 'metin', metin: 'A' }])).success, true);
    assert.equal(sablonIcerigiSemasi.safeParse(icerik([{ s: 0, k: 0, ks: 3, rol: 'metin', metin: 'A' }])).success, false);
  });

  test('hücre adı soldaki ve üstteki yazıyı, sonra yeri söyler', () => {
    assert.equal(hucreAdlari(IZGARA).get('1-1'), 'ORN-Delik, ORN-Ölçü, 2. satır 2. sütun');
  });

  test('dar sütun payı sözcüğü bölmeyecek kadar genişler', () => {
    const p = izgaraSutunPaylari({ satir: 1, sutun: 2, hucreler: [h(0, 0, 'baslik', 'ORN-Uzunsözcük')] });
    assert.ok((p[0] ?? 0) >= 'ORN-Uzunsözcük'.length);
    assert.equal(p[1], 5);
  });

  test('kısaltılan içerik sözleşmeden geçince aynı içeriktir', () => {
    const icerik = sablonIcerigiSemasi.parse({ ogeler: [{ anahtar: 'g', baslik: 'ORN', tur: 'izgara', ...IZGARA }, { anahtar: 'a', baslik: 'ORN-Ad', tur: 'alan', tip: 'metin' }] });
    const kisa = kisaHucreler(icerik);
    assert.ok(JSON.stringify(kisa).length < JSON.stringify(icerik).length);
    assert.deepEqual(sablonIcerigiSemasi.parse(kisa), icerik);
  });
});

describe('basılı satırlı tablo (4886)', () => {
  const T = { sutunlar: [1, 2], satirEnCok: 50, sabitSatirlar: [['ORN-1', ''], ['ORN-2', '']], bosSatir: 1 };
  test('basılı satırlar, ardından kâğıttaki boş satırlar; hiçbiri yoksa tek boş satır', () => {
    assert.deepEqual(baslangicSatirlari(T), [['ORN-1', ''], ['ORN-2', ''], ['', '']]);
    assert.deepEqual(baslangicSatirlari({ sutunlar: [1], satirEnCok: 50 }), [['']]);
  });
  test('basılı yazı değişemez ve satır silinemez; boş yeri dolar, sona satır eklenir', () => {
    assert.equal(basiliSatirlarUyar(T, [['ORN-1', '12'], ['ORN-2', ''], ['ek', 'x']]), true);
    assert.equal(basiliSatirlarUyar(T, [['ORN-9', '12'], ['ORN-2', '']]), false);
    assert.equal(basiliSatirlarUyar(T, [['ORN-1', '12']]), false);
    assert.equal(basiliSatirlarUyar(T, []), true);
  });
});

describe('hazır form paketi (4886)', () => {
  const zarf = { bicim: 'core-form-1', no: 'ORN.KAL.FR.001', ad: 'ORN-Form', tur: 'form', bolumKodu: 'KAL', bolumAdi: 'ORN-Kalite', revNo: '03', revTarihi: '2026-01-05', yon: 'yatay', kagit: 'A3' };
  const oku = (ek: object) => paketDosyasiOku(JSON.stringify({ ...zarf, ...ek }));

  test('listede olmayan ızgara yeri boş alan olur, tek doldurulan hücre listeden düşer, yazı kaybolmaz', () => {
    const r = oku({ icerik: { gizlilik: 'sirket-ozel', ogeler: [
      { anahtar: 'g', baslik: 'ORN', tur: 'izgara', satir: 2, sutun: 3, hucreler: [{ s: 0, k: 0, rol: 'baslik', metin: 'ORN-Ad' }, { s: 0, k: 1, rol: 'doldur' }, { s: 1, k: 0, ks: 2, rol: 'doldur' }] },
      { anahtar: 't', baslik: 'ORN', tur: 'tablo', sutunlar: [{ ad: 'A', tur: 'metin' }], bosSatir: 2, sabitSatirlar: [['ORN-1']] },
    ] } });
    assert.equal(r.tur, 'form');
    if (r.tur !== 'form') return;
    assert.deepEqual([r.form.revNo, r.form.yon, r.form.icerik.kagit, r.form.icerik.gizlilik], ['03', 'yatay', 'A3', 'sirket-ozel']);
    const [g, t] = sablonIcerigiSemasi.parse(r.form.icerik).ogeler;
    assert.ok(g?.tur === 'izgara' && t?.tur === 'tablo');
    assert.deepEqual([...doldurulanHucreler(g)], ['0-1', '1-0']);
    assert.deepEqual(izgaraSatirlari(g)[0]?.map((x) => x.rol), ['baslik', 'doldur', 'bos']);
    assert.deepEqual([t.sabitSatirlar, t.bosSatir, t.satirEnCok], [[['ORN-1']], 2, 50]);
  });

  // Çeviri hatayı gizlemez: taşan hücre ve tanınmayan öğe sözleşmeye olduğu gibi gider ve orada reddedilir.
  test('bozuk ızgara ve tanınmayan öğe sözleşmede reddedilir', () => {
    for (const o of [
      { tur: 'izgara', satir: 1, sutun: 2, hucreler: [{ s: 0, k: 1, ks: 2, rol: 'metin', metin: 'A' }] },
      { tur: 'izgara', satir: 1, sutun: 2, hucreler: [{ s: 0, k: 0, ks: 2, rol: 'metin', metin: 'A' }, { s: 0, k: 1, rol: 'metin', metin: 'B' }] },
      { tur: 'izgara', satir: 99999, sutun: 99999, hucreler: [] }, { tur: 'izgara', satir: 1, sutun: 1, hucreler: [{ s: 0, k: 0, rol: 'uzay', metin: 'A' }] }, { tur: 'uzay' },
    ]) {
      const r = oku({ icerik: { ogeler: [{ anahtar: 'x', baslik: 'ORN', ...o }] } });
      assert.ok(r.tur === 'form' && !sablonIcerigiSemasi.safeParse(r.form.icerik).success, JSON.stringify(o));
    }
  });

  test('form olmayan belge sayılır; bozuk ve tanınmayan dosya nedeniyle reddedilir', () => {
    assert.deepEqual(oku({ tur: 'prosedur', dosya: 'x.docx' }), { tur: 'baska-belge', no: 'ORN.KAL.FR.001', ad: 'ORN-Form' });
    assert.equal(paketDosyasiOku('{bozuk').tur, 'uymaz');
    assert.equal(paketDosyasiOku('{"bicim":"baska"}').tur, 'uymaz');
    assert.deepEqual(oku({ no: ' ', bolumAdi: null }), { tur: 'uymaz', neden: 'Eksik bilgi: numara, bölüm adı.' });
    assert.equal(oku({ icerik: null }).tur, 'uymaz');
  });
});
