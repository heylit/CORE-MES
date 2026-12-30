import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { IsSatiri } from '#paylasilan/sozlesme/stok.ts';
import {
  eylemleriPasifYap, FIRMADA_KALMADI, FIRMASIZ_DONECEK, fasonDugmeNedenleri, HAZIR_KALMADI, IPTAL_KAPANISSIZ, isEylemleriniSuz, ONCE_GONDERILIR, SAGLAM_YOK, sevkKaynaklariSec,
  sipariseGoreNot, urunHazirAdedi, type FasonDugmeleri, type IsinEmri, type SevkBakiyesi,
} from './kurallar.ts';

const d = (g: Partial<FasonDugmeleri>): FasonDugmeleri => ({
  donusSatiri: false, emir: 'acik', giden: 0, firmada: 0, hazir: 4, saglamYok: false, firmasiz: false, gonderVar: true, kabulVar: false, ...g,
});

test('5695: açık işte yapılan düğmenin nedeni yoktur; yapılamayanın nedeni adedin hâline göredir', () => {
  assert.deepEqual(fasonDugmeNedenleri(d({})), { gonder: null, kabul: ONCE_GONDERILIR });
  assert.deepEqual(fasonDugmeNedenleri(d({ giden: 4, firmada: 3, kabulVar: true })), { gonder: null, kabul: null });
  assert.deepEqual(fasonDugmeNedenleri(d({ giden: 4, firmada: 0, hazir: 0 })), { gonder: HAZIR_KALMADI, kabul: FIRMADA_KALMADI });
  assert.equal(fasonDugmeNedenleri(d({ hazir: 0, saglamYok: true })).gonder, SAGLAM_YOK, 'parça var ama gönderilemez: "operasyon bitmedi" yanlış olurdu');
  assert.equal(fasonDugmeNedenleri(d({ giden: 4, firmada: 4, firmasiz: true })).kabul, FIRMASIZ_DONECEK);
});
test('5695: adet bilinmiyorsa çalışan düğme kapatılmaz', () => {
  assert.deepEqual(fasonDugmeNedenleri(d({ hazir: null, giden: null, firmada: null, kabulVar: true })), { gonder: null, kabul: null });
});
test('5695: her hâlde düğme ya yapılır ya nedeni yazar; satırda olmayan eylem yapılır görünmez', () => {
  let n = 0;
  for (const donusSatiri of [false, true]) for (const emir of ['acik', 'iptal', 'iptal-kapanissiz', 'devredildi'] satisfies IsinEmri[]) for (const giden of [null, 0, 4]) for (const firmada of [null, 0, 3])
    for (const hazir of [null, 0, 2]) for (const firmasiz of [false, true]) for (const gonderVar of [false, true]) for (const kabulVar of [false, true]) {
      const g = d({ donusSatiri, emir, giden, firmada, hazir, firmasiz, gonderVar, kabulVar }), r = fasonDugmeNedenleri(g);
      n += 1;
      if (!gonderVar) assert.notEqual(r.gonder, null, JSON.stringify(g));
      if (!kabulVar) assert.notEqual(r.kabul, null, JSON.stringify(g));
      if (emir !== 'acik') assert.notEqual(r.gonder, null, JSON.stringify(g));
      if (firmada === 0 && emir !== 'devredildi') assert.notEqual(r.kabul, null, JSON.stringify(g));
      if (emir === 'iptal-kapanissiz' && firmada === 3) assert.equal(r.kabul, IPTAL_KAPANISSIZ);
      for (const m of [r.gonder, r.kabul]) if (m !== null) assert.match(m, /^[A-ZÇĞİÖŞÜ].*\.$/);
    }
  assert.equal(n, 1728);
});

const satir: IsSatiri = {
  anahtar: 'fason:7', tur: 'fason', no: 'ORN-1', ozet: 'ORN', malzeme: null, miktar: '4', birim: 'adet', nereden: null, nereye: null, aciklama: 'ORN.', durum: 'Gidecek', ton: 'bilgi', zaman: null,
  eylemler: [{ anahtar: 'fasona-gonder', kayitId: null }, { anahtar: 'alana-al', kayitId: 7 }], birak: 'fason:7', etiket: null,
};
test('5695: pasife geçen eylem etkinlerden çıkar, satırın kendi nedeni değişmez; birleşmede düşen kabul geri konur', () => {
  const p = eylemleriPasifYap(satir, [{ anahtar: 'fasona-gonder', neden: 'ORN neden.' }, { anahtar: 'kabul-et', neden: 'ORN neden.' }]);
  assert.deepEqual([p.eylemler.map((e) => e.anahtar), 'neden' in p, p.pasifEylemler?.length], [['alana-al'], false, 2]);
  assert.deepEqual(eylemleriPasifYap(satir, [], { anahtar: 'kabul-et', kayitId: 9 }).eylemler.at(-1), { anahtar: 'kabul-et', kayitId: 9 });
  const suzulen = isEylemleriniSuz({ ...satir, ...eylemleriPasifYap(satir, [{ anahtar: 'kabul-et', neden: 'ORN.' }]) }, ['stok.cikis']);
  assert.deepEqual([suzulen.eylemler.map((e) => e.anahtar), suzulen.pasifEylemler], [['fasona-gonder'], undefined], 'yetkisi olmayana pasif düğme de gitmez');
});
test('5695 D5: siparişte kalan firmadakinden çoksa yazar; hiç gitmemişte ve adet olmayan birimde yazmaz', () => {
  assert.equal(sipariseGoreNot({ miktar: '4.0000', birim: 'adet' }, { giden: 7, firmada: 0 }), 'Siparişte 4 kalan, firmada 0.');
  for (const [miktar, birim, giden, firmada] of [['4', 'adet', 0, 0], ['3', 'adet', 7, 3], ['4', 'kg', 7, 0], [null, 'adet', 7, 0]] as const) assert.equal(sipariseGoreNot({ miktar, birim }, { giden, firmada }), null);
});
test('5695: üründe hazır; kırmızı sayılmaz, bekleyen varken bulunan kadar, yalnız stok eksikse tamamı', () => {
  const b = (kaliteDurumu: SevkBakiyesi['kaliteDurumu'], miktar: string): SevkBakiyesi => ({ konumId: 1, konumTuru: 'oda', partiId: 1, statuId: null, kaliteDurumu, miktar, ayrilan: '0' });
  const hazir = (...l: SevkBakiyesi[]) => urunHazirAdedi(10_000n, sevkKaynaklariSec(l, 10_000n));
  assert.deepEqual([hazir(b('serbest', '12')), hazir(b('serbest', '7'), b('karar_bekliyor', '3')), hazir(b('serbest', '6')), hazir(b('serbest', '6'), b('red', '2')), hazir(b('red', '9')), hazir()], [10, 7, 10, 6, 0, 0]);
});
