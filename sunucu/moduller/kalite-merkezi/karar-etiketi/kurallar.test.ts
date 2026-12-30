// 5678: kararın etiket listesi. Veriler uydurmadır.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { girisinSatirlari, kararinEtiketleri } from './kurallar.ts';

const satir = (bakiyeId: number, konumKod: string, reddedilenKayitId: number | null = null) => ({ bakiyeId, lotNo: 'ORN-UL-1', konumKod, reddedilenKayitId });

test('her stok satırı kendi kalite etiketini ister; reddi duran hatalı lot kaç yerde durursa dursun tek hatalı etiketi', () => {
  assert.deepEqual(kararinEtiketleri([satir(1, 'K-01'), satir(2, 'K-02')]), [{ tur: 'kalite-durum', id: 1, ad: 'ORN-UL-1 K-01' }, { tur: 'kalite-durum', id: 2, ad: 'ORN-UL-1 K-02' }]);
  assert.deepEqual(kararinEtiketleri([satir(1, 'K-01', 7), satir(2, 'K-02', 7)]), [{ tur: 'hatali-parca', id: 7, ad: 'ORN-UL-1' }]);
});
test('kararın kendi yazdığı etiket önde durur ve yinelenmez; satır yoksa liste boştur', () => {
  const once = [{ tur: 'hatali-parca' as const, id: 7, ad: 'ORN-UL-1-H' }];
  assert.deepEqual(kararinEtiketleri([satir(1, 'K-01', 7), satir(3, 'K-03')], once).map((e) => [e.tur, e.id]), [['hatali-parca', 7], ['kalite-durum', 3]]);
  assert.deepEqual(kararinEtiketleri([]), []);
});
test('girişte kararını bekleyen hatalının etiketi basılmaz; kabul ve şartlı kabul basılır', () => {
  assert.deepEqual(girisinSatirlari((['serbest', 'red', 'sartli'] as const).map((kaliteDurumu) => ({ kaliteDurumu }))).map((s) => s.kaliteDurumu), ['serbest', 'sartli']);
});
