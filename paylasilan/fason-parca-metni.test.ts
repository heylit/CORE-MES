import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parcaDurumuMetni, parcaHaliMetni, parcaStatusuMetni } from './fason-parca-metni.ts';
import type { FasonParcaHali } from './sozlesme/fason-parca-hali.ts';

const hal = (ek: Partial<FasonParcaHali> = {}): FasonParcaHali => ({ adim: { opNo: 20, ad: 'Kaplama' }, gectigi: [{ opNo: 10, ad: 'Torna' }], cikti: true, durum: 'gidecek', adet: null, ...ek });

test('5455 statü: parçanın son çıktığı operasyon; dönünce hizmetin kendisi', () => {
  assert.equal(parcaStatusuMetni(hal()), 'OP 10 ✓ Torna bitti');
  assert.equal(parcaStatusuMetni(hal({ cikti: false })), 'OP 10 Torna sonrası', 'önceki operasyon sürüyor: bitti denmez');
  assert.equal(parcaStatusuMetni(hal({ gectigi: [] })), 'Operasyon görmedi');
  assert.equal(parcaStatusuMetni(hal({ gectigi: [{ opNo: 10, ad: 'Torna' }, { opNo: 20, ad: 'Freze' }], adim: { opNo: 30, ad: 'Kaynak' } })), 'OP 10 ✓ Torna bitti + OP 20 ✓ Freze bitti');
  assert.equal(parcaStatusuMetni(hal({ durum: 'dondu' })), 'OP 20 ✓ Kaplama bitti');
  assert.equal(parcaStatusuMetni(hal({ durum: 'dondu', gectigi: [] })), 'OP 20 ✓ Kaplama bitti');
});

test('5455 durum: gidecek, firmada adediyle, döndü; bilinmiyorsa yazılmaz', () => {
  assert.equal(parcaDurumuMetni(hal()), 'Gidecek');
  assert.equal(parcaDurumuMetni(hal({ durum: 'firmada', adet: 1250 })), 'Fasonda 1.250 adet');
  assert.equal(parcaDurumuMetni(hal({ durum: 'firmada' })), 'Fasonda');
  assert.equal(parcaHaliMetni(hal({ durum: 'hurda' })), 'OP 10 ✓ Torna bitti · Firmada hurda', 'firmada hurda olan parça fason adımından çıkmış sayılmaz');
  assert.equal(parcaDurumuMetni(hal({ durum: 'dondu' })), 'Döndü');
  assert.equal(parcaHaliMetni(hal({ durum: null })), 'OP 10 ✓ Torna bitti');
  assert.equal(parcaHaliMetni(hal({ gectigi: [], durum: 'firmada', adet: 9 })), 'Operasyon görmedi · Fasonda 9 adet', 'ham malzeme de firmada görünür');
});
