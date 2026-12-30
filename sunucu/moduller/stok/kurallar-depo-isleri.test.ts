import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirsizDonusIsi, isEylemleriniSuz, siparisiGorunenAlimsiz } from './kurallar.ts';

describe('4731: emirsiz fasonun Depo işleri satırı (saf)', () => {
  const d = { kalemId: 7, siparisNo: null, malzemeAd: 'ORN parça', birim: null, firmaAd: 'ORN Fason', adet: '2.5', kalan: '1', islem: 'ORN kaplama', donusTarihi: null, gonderildi: '2026-12-23T08:00:00.000Z', acildi: '2026-12-22T08:00:00.000Z' };
  test('satır siparişsizken kalem numarasını, giden ve kapanan miktarı yazar; gidişi çıkmamışsa eylemi yoktur', () => {
    const s = emirsizDonusIsi(d);
    assert.deepEqual([s.no, s.miktar, s.birim, s.aciklama, s.zaman], ['Kalem 7', '1', 'adet', 'ORN kaplama · 2,5 adet gitti, 1,5 kapandı', d.gonderildi]);
    const b = emirsizDonusIsi({ ...d, gonderildi: null, kalan: '2.5', siparisNo: 'ORN-SIP' });
    assert.deepEqual([b.no, b.aciklama, b.zaman, b.eylemler], ['ORN-SIP', 'ORN kaplama', d.acildi, []]);
  });
  test('kabul olağan mal kabul yetkisi, hurda depo çıkış yetkisi ister; dar fason dönüşü yetkisi yetmez', () => {
    const e = (...y: string[]) => isEylemleriniSuz(emirsizDonusIsi(d), y).eylemler.map((x) => x.anahtar);
    assert.deepEqual([e('stok.fason-donus'), e('stok.giris'), e('stok.cikis')], [[], ['kabul-et'], ['fason-hurda']]);
  });
});

test('5588: alım kalemi ancak beklediği sipariş satırlarının hepsi listedeyken gizlenir', () => {
  const kalan = (...anahtarlar: string[]) => siparisiGorunenAlimsiz([{ anahtar: 'sevk:7', siparisSatirlari: [1, 2] }, { anahtar: 'sevk:8' }, ...anahtarlar.map((anahtar) => ({ anahtar }))]).map((s) => s.anahtar);
  assert.deepEqual(kalan('siparis:1', 'siparis:2'), ['sevk:8', 'siparis:1', 'siparis:2']);
  assert.deepEqual(kalan('siparis:1'), ['sevk:7', 'sevk:8', 'siparis:1'], 'biri okunamadıysa iş kaybolmaz');
});
