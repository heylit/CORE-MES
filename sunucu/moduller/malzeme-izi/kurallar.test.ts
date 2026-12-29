import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { HalGirdisi } from '#paylasilan/sozlesme/malzeme-izi.ts';
import { gidecekSatirlari, grupDagilimi, hal, ihtiyacOzeti, type IhtiyacSatiri } from './kurallar.ts';

const satir = (g: Partial<HalGirdisi>): HalGirdisi => ({ konumTuru: 'raf_gozu', statuId: null, kaliteDurumu: 'serbest', rezerveMi: false, ...g });

describe('MIZ-1 malzemenin hâli', () => {
  test('raftaki serbest satır serbest; emre ayrılmışsa rezerve', () => {
    assert.equal(hal(satir({})), 'serbest');
    assert.equal(hal(satir({ rezerveMi: true })), 'rezerve');
  });
  test('kalite kararı konumdan önce gelir: karantinada karar bekleyen kalite bekliyor, kabulde red red', () => {
    assert.equal(hal(satir({ konumTuru: 'karantina', kaliteDurumu: 'karar_bekliyor' })), 'kalite_bekliyor');
    assert.equal(hal(satir({ konumTuru: 'kabul', kaliteDurumu: 'karar_bekliyor' })), 'kalite_bekliyor');
    assert.equal(hal(satir({ konumTuru: 'kabul', kaliteDurumu: 'red' })), 'red');
    assert.equal(hal(satir({ konumTuru: 'karantina' })), 'red');
    assert.equal(hal(satir({ kaliteDurumu: 'sartli', rezerveMi: true })), 'sartli');
  });
  test('hurda konumu her şeyden önce; kabul, fason ve yolda konumları', () => {
    assert.equal(hal(satir({ konumTuru: 'hurda', kaliteDurumu: 'red' })), 'hurda');
    assert.equal(hal(satir({ konumTuru: 'kabul' })), 'kabul');
    assert.equal(hal(satir({ konumTuru: 'fason', statuId: 4 })), 'fason');
    assert.equal(hal(satir({ konumTuru: 'yolda' })), 'fason');
    assert.equal(hal(satir({ konumTuru: 'sevkiyat' })), 'fason');
  });
  test('statülü ya da istasyondaki parça üretimde, rezerveden önce', () => {
    assert.equal(hal(satir({ statuId: 7, rezerveMi: true })), 'uretimde');
    assert.equal(hal(satir({ konumTuru: 'istasyon' })), 'uretimde');
    assert.equal(hal(satir({ konumTuru: 'uretim_cikisi' })), 'uretimde');
  });
});

describe('MIZ-2 stok grup dağılımı', () => {
  test('sabit sırayla, sıfır grup yazılmaz, aynı grup toplanır', () => {
    assert.deepEqual(grupDagilimi([
      { grup: 'hurda', toplam: '2.500' }, { grup: 'kullanilabilir', toplam: '10.100' }, { grup: 'kullanilabilir', toplam: '0.200' }, { grup: 'fason', toplam: '0' },
    ]), [{ grup: 'kullanilabilir', miktar: '10.3' }, { grup: 'hurda', miktar: '2.5' }]);
    assert.deepEqual(grupDagilimi([]), []);
  });
});

const ihtiyac = (g: Partial<IhtiyacSatiri>): IhtiyacSatiri => ({ brut: 10, serbest: 4, disarida: 0, acikSiparis: 1, net: 5, emniyetPayi: null, eksikTarihi: '2026-12-10', isler: [], ...g });
const isi = (emirId: number, gun: string | null, miktar: number, acilanKod: string | null = null) => ({ emirId, emirNo: `ORN-${String(emirId)}`, gun, miktar, acilanKod });

describe('MIZ-3 ihtiyaç özeti', () => {
  test('ihtiyaç yoksa özet yok; bilinmeyen eksik ve kritik seviye payı null, sıfır yazılmaz', () => {
    assert.equal(ihtiyacOzeti([]), null);
    assert.deepEqual(ihtiyacOzeti([ihtiyac({ serbest: null, disarida: null, acikSiparis: null, net: null, eksikTarihi: null })]),
      { verilecek: '10', serbest: null, siparis: null, fasonda: null, eksik: null, kritikPayi: null, eksikTarihi: null });
  });
  test('iki satırda ihtiyaç, eksik ve kritik seviye payı toplanır, serbest ile sipariş bir kez; yetmediği ilk gün', () => {
    assert.deepEqual(ihtiyacOzeti([ihtiyac({ emniyetPayi: 2 }), ihtiyac({ brut: 0.1, net: 0.2, emniyetPayi: 1, eksikTarihi: '2026-12-03' })]),
      { verilecek: '10.1', serbest: '4', siparis: '1', fasonda: '0', eksik: '5.2', kritikPayi: '3', eksikTarihi: '2026-12-03' });
    assert.equal(ihtiyacOzeti([ihtiyac({}), ihtiyac({ net: null })])!.eksik, null, 'biri bilinmiyorsa toplam bilinmez');
  });
});

describe('MIZ-4 malzemenin gideceği işler', () => {
  test('iş başına tek satır: miktar toplanır, ilk gün ve açılan ürünler kalır', () => {
    assert.deepEqual(gidecekSatirlari([ihtiyac({ isler: [isi(1, '2026-12-09', 2, 'YM-1'), isi(1, '2026-12-05', 3), isi(1, null, 1, 'YM-1')] })], [{ emirId: 1, emirNo: 'ORN-1', miktar: '4.000' }]),
      [{ emirId: 1, emirNo: 'ORN-1', gun: '2026-12-05', verilecek: '6', ayrilan: '4', urunler: ['YM-1'] }]);
  });
  test('sıra: günü belli olan, planda olmayan, yalnız ayrılanı olan; ayrılanı olanın verileceği null', () => {
    const l = gidecekSatirlari([ihtiyac({ isler: [isi(3, null, 1), isi(2, '2026-12-09', 1), isi(4, '2026-12-01', 1)] })], [{ emirId: 9, emirNo: null, miktar: '2' }]);
    assert.deepEqual(l.map((x) => [x.emirId, x.verilecek, x.ayrilan]), [[4, '1', null], [2, '1', null], [3, '1', null], [9, null, '2']]);
  });
});
