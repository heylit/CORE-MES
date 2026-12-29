import assert from 'node:assert/strict';
import { test } from 'node:test';
import { birimKilidiAyrintisi, kartKullanimAyrintisiKur, kartKullanimIletisi, type KartKullanimOkumasi } from './kurallar.ts';

// 4359: silinemeyen kartın kullanıldığı yerler (saf kural).
const o = (n: number) => ({ etiket: `ORN-${String(n)}`, yol: null });

test('4359: tür başına ilk 3 örnek, fazlası +N; örneksiz tür yalnız sayı; yetkisiz türde örnek yok', () => {
  const a = kartKullanimAyrintisiKur({
    okumalar: [
      { modul: 'Rota', okuma: { kullanim: [{ tur: 'rota', adet: 5, ornekler: [o(1), o(2), o(3), o(4)], okumaIslemleri: ['malzemeler.yaz'] }], kapsananIzler: ['Rota adımı'] } },
      { modul: 'Stok', okuma: { kullanim: [{ tur: 'stok hareketi', adet: 2, ornekler: [], okumaIslemleri: ['malzemeler.yaz'] }, { tur: 'stok bakiyesi', adet: 0, ornekler: [], okumaIslemleri: ['malzemeler.yaz'] }], kapsananIzler: [] } },
      { modul: 'Üretim emirleri', okuma: { kullanim: [{ tur: 'üretim emri', adet: 1, ornekler: [o(9)], okumaIslemleri: ['malzemeler.onayla'] }], kapsananIzler: ['Emir'] } },
    ],
    izler: [{ modul: 'Rota', kayit: 'Rota adımı', tur: 'kesin', adet: 7, ornek: '1' }, { modul: 'Üretim emirleri', kayit: 'Emir', tur: 'kesin', adet: 1, ornek: '9' },
      { modul: 'Rota', kayit: 'Rota girdisi', tur: 'kesin', adet: 1, ornek: '2' }, { modul: 'Finans', kayit: 'Maliyet', tur: 'kesin', adet: 2, ornek: '3' },
      { modul: 'Finans', kayit: 'Not', tur: 'olasi', adet: 4, ornek: null }],
    islemler: ['malzemeler.yaz'],
  });
  assert.deepEqual(a, {
    kullanim: [
      { tur: 'rota', adet: 5, yetkisiz: false, ornekler: [o(1), o(2), o(3)] },
      { tur: 'stok hareketi', adet: 2, yetkisiz: false, ornekler: [] },
      { tur: 'üretim emri', adet: 1, yetkisiz: true, ornekler: [] },
    ],
    // Okuyucunun kapsadığı iz ikinci kez sayılmaz; aynı modülün kapsanmayan izi (Rota girdisi) "diğer"e girer; olası iz sayılmaz.
    diger: { adet: 3, moduller: ['Rota', 'Finans'] },
  });
  assert.equal(kartKullanimIletisi(a),
    'Kart başka kayıtlarda kullanılıyor. Kullanıldığı yerler: 5 rota (ORN-1, ORN-2, ORN-3 +2), 2 stok hareketi, 1 üretim emri (yetkiniz dışında), 3 diğer kayıt (Rota, Finans). Silinemez, pasife alın.');
});

test('4359: hiçbir şey bulunamazsa "diğer kayıtlar"; sayım bağlı değilse ya da okuyucu düştüyse sayı bilinmez', () => {
  assert.deepEqual(kartKullanimAyrintisiKur({ okumalar: [], izler: [], islemler: [] }), { kullanim: [], diger: { adet: null, moduller: [] } });
  assert.deepEqual(kartKullanimAyrintisiKur({ okumalar: [], izler: null, islemler: [] }), { kullanim: [], diger: { adet: null, moduller: [] } });
  // Sayım bağlı değilse adlı kullanım olsa da başka bağ bilinmez: "diğer kayıtlar" satırı kalır.
  const sayimsiz = kartKullanimAyrintisiKur({ okumalar: [{ modul: 'Rota', okuma: { kullanim: [{ tur: 'rota', adet: 1, ornekler: [], okumaIslemleri: ['malzemeler.yaz'] }], kapsananIzler: [] } }], izler: null, islemler: [] });
  assert.deepEqual(sayimsiz.diger, { adet: null, moduller: [] });
  const dusen = kartKullanimAyrintisiKur({ okumalar: [{ modul: 'Stok', okuma: null }], izler: [{ modul: 'Stok', kayit: 'Bakiye', tur: 'kesin', adet: 3, ornek: '1' }], islemler: [] });
  assert.deepEqual(dusen, { kullanim: [], diger: { adet: 3, moduller: ['Stok'] } }, 'düşen okuyucunun izi varsa sayılır');
  const izsiz = kartKullanimAyrintisiKur({ okumalar: [{ modul: 'Stok', okuma: null }], izler: [{ modul: 'Finans', kayit: 'Maliyet', tur: 'kesin', adet: 1, ornek: '1' }], islemler: [] });
  assert.deepEqual(izsiz, { kullanim: [], diger: { adet: null, moduller: ['Finans', 'Stok'] } });
  assert.match(kartKullanimIletisi(izsiz), /Kullanıldığı yerler: diğer kayıtlar \(Finans, Stok\)\./);
  // Adı verilen kullanım varken başka iz yoksa "diğer" yazılmaz.
  const yalniz = kartKullanimAyrintisiKur({ okumalar: [{ modul: 'Rota', okuma: { kullanim: [{ tur: 'rota', adet: 1, ornekler: [o(1)], okumaIslemleri: ['malzemeler.yaz'] }], kapsananIzler: [] } }], izler: [], islemler: ['malzemeler.yaz'], ek: [{ tur: 'aparat kapasitesi', adet: 1 }] });
  assert.equal(kartKullanimIletisi(yalniz), 'Kart başka kayıtlarda kullanılıyor. Kullanıldığı yerler: 1 aparat kapasitesi, 1 rota (ORN-1). Silinemez, pasife alın.');
});

test('4359: okuma işlemlerinden biri yeter (uç yetkisi "biri" listesi)', () => {
  const okuma = { kullanim: [{ tur: 'üretim emri', adet: 1, ornekler: [o(1)], okumaIslemleri: ['plan.oku', 'terminal.uret'] as const }], kapsananIzler: [] };
  const birVar = kartKullanimAyrintisiKur({ okumalar: [{ modul: 'Üretim emirleri', okuma }], izler: [], islemler: ['terminal.uret'] });
  assert.deepEqual(birVar.kullanim, [{ tur: 'üretim emri', adet: 1, yetkisiz: false, ornekler: [o(1)] }]);
  const hicYok = kartKullanimAyrintisiKur({ okumalar: [{ modul: 'Üretim emirleri', okuma }], izler: [], islemler: ['malzemeler.yaz'] });
  assert.deepEqual(hicYok.kullanim, [{ tur: 'üretim emri', adet: 1, yetkisiz: true, ornekler: [] }]);
});

test('5247: parçanın sahibi stok hareketi yazılmışsa birim kilidi iletisinde ikinci kez sayılmaz', () => {
  const okuma = (adet: number): KartKullanimOkumasi => ({ modul: 'Stok', okuma: { kullanim: [{ tur: 'stok hareketi', adet, ornekler: [], okumaIslemleri: ['malzemeler.yaz'] }], kapsananIzler: [] } });
  const bagli = ['stok_hareketi', 'stok_pay', 'stok_pay_devri'].map((tablo) => ({ tablo, sayi: 2, enAz: false }));
  assert.equal(birimKilidiAyrintisi({ okumalar: [okuma(2)], bagli, yerAdi: (t) => t, islemler: [] }).diger, null);
  assert.equal(birimKilidiAyrintisi({ okumalar: [okuma(0)], bagli, yerAdi: (t) => t, islemler: [] }).diger?.adet, 6);
});
