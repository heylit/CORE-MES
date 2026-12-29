import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bekletmeSureleri, kayitSureleri, sureYazisi, sureyiYaz } from './kayit-sureleri.ts';
import type { SureOlayiGirdisi } from './kayit-sureleri.ts';
import { akisSatiri } from './uretim-akisi-kurallar.ts';

// 5425: satır süresi kuralı (plan "Süre kuralı" tablosu). Olay anları gün içi dakikayla yazılır.
const an = (dk: number): string => new Date(Date.UTC(2026, 11, 1, 5, dk)).toISOString();
const AYSE = 1, BORA = 2, TORNA = 10, FREZE = 20;
const o = (id: string, olay: SureOlayiGirdisi['olay'], dk: number, ek: Partial<SureOlayiGirdisi> = {}): SureOlayiGirdisi =>
  ({ id, olay, zaman: an(dk), emirId: 7, isEmriId: 70, kisiId: AYSE, istasyonId: TORNA, geriAlindi: false, ...ek });
const brut = (_i: number | null, bas: string, son: string): number => Date.parse(son) - Date.parse(bas);
const oku = (olaylar: SureOlayiGirdisi[], net = brut) => {
  const s = kayitSureleri(olaylar, net);
  return (id: string) => { const x = s.get(id); return x === undefined ? null : [x.tur, x.sureDk, x.kapananDuraklamaDk]; };
};

describe('5425 satır süreleri', () => {
  test('ayar başlatmayla kapanır; başlamamış ayarda süre yok; duruş düşülür; bütünü duruş olan ayar ölçülmez; son ayar ölçülür', () => {
    assert.deepEqual(oku([o('o1', 'ayar', 0), o('k1', 'baslat', 25)])('o1'), ['ayar', 25, null]);
    assert.equal(oku([o('o1', 'ayar', 0)])('o1'), null);
    const goren: (number | null)[] = [];
    assert.deepEqual(oku([o('o1', 'ayar', 0), o('k1', 'baslat', 25)], (i, b, s) => { goren.push(i); return brut(i, b, s) - 10 * 60_000; })('o1'), ['ayar', 15, null]);
    assert.deepEqual(goren, [70], 'duruş adımın kendi kaydından düşülür');
    assert.equal(oku([o('o1', 'ayar', 0), o('k1', 'baslat', 25)], () => 0)('o1'), null);
    const iki = oku([o('o1', 'ayar', 0), o('o2', 'ayar', 10), o('k1', 'baslat', 25)]);
    assert.deepEqual([iki('o1'), iki('o2')], [null, ['ayar', 15, null]]);
  });

  test('çalışma başlangıçtan bitişedir; başka kişi bitirince de dolar; süren işte yok', () => {
    assert.deepEqual(oku([o('k1', 'baslat', 0), o('k2', 'bitir', 90)])('k2'), ['calisma', 90, null]);
    assert.deepEqual(oku([o('k1', 'baslat', 0), o('k2', 'bitir', 90, { kisiId: BORA })])('k2'), ['calisma', 90, null]);
    assert.equal(oku([o('k1', 'baslat', 0)])('k1'), null);
    assert.deepEqual(oku([o('k2', 'bitir', 90)])('k2'), [null, null, null], 'başlatması olmayan bitişte süre uydurulmaz');
  });

  test('aynı adımda iki kişi ya da iki makine: her satır kendi aralığı, birinin duraklaması ötekine karışmaz', () => {
    const s = oku([
      o('k1', 'baslat', 0), o('k2', 'baslat', 10, { kisiId: BORA, istasyonId: FREZE }), o('o1', 'duraklat', 20),
      o('o2', 'duraklat', 25, { kisiId: BORA, istasyonId: FREZE }), o('o3', 'devam', 30, { kisiId: BORA, istasyonId: FREZE }), o('o4', 'devam', 50),
      o('k3', 'bitir', 60), o('k4', 'bitir', 100, { kisiId: BORA, istasyonId: FREZE }),
    ]);
    assert.deepEqual([s('o3'), s('o4'), s('k3'), s('k4')], [['duraklama', 5, null], ['duraklama', 30, null], ['calisma', 60, null], ['calisma', 90, null]]);
    const ayri = kayitSureleri([o('k1', 'baslat', 0), o('k2', 'baslat', 5, { isEmriId: 71 }), o('k3', 'bitir', 30, { kisiId: BORA })], brut);
    assert.equal(ayri.get('k3')?.baslatmaId, 'k1', 'başka adımın başlatması alınmaz');
  });

  test('duraklama: devam satırında; neden değişince ilki kapanır ve süreler binmez; bitirince süre bitirme satırının notunda', () => {
    const s = oku([o('k1', 'baslat', 0), o('o1', 'duraklat', 10), o('o2', 'durdur', 35), o('o3', 'devam', 40), o('k2', 'bitir', 60)]);
    assert.deepEqual([s('o1'), s('o2'), s('o3'), s('k2')], [null, [null, null, 25], ['duraklama', 5, null], ['calisma', 60, null]]);
    assert.deepEqual(oku([o('k1', 'baslat', 0), o('o1', 'duraklat', 10), o('k2', 'bitir', 60)])('k2'), ['calisma', 60, 50]);
    assert.equal(oku([o('k1', 'baslat', 0), o('o1', 'duraklat', 10)])('o1'), null, 'süren duraklamada süre yok');
    const bitmis = oku([o('k1', 'baslat', 0), o('o1', 'duraklat', 10), o('k2', 'bitir', 60), o('k3', 'baslat', 70), o('o2', 'devam', 80)]);
    assert.equal(bitmis('o2'), null, 'biten işin duraklaması sonraki başlatmaya taşınmaz');
  });

  test('geri alınan bitiş başlatmayı kapatmaz: yeniden biten iş aynı başlangıçtan ölçülür', () => {
    const s = oku([o('k1', 'baslat', 0), o('k2', 'bitir', 60, { geriAlindi: true }), o('k3', 'bitir', 90)]);
    assert.deepEqual([s('k2'), s('k3')], [['calisma', 60, null], ['calisma', 90, null]]);
    const yeniden = oku([o('k1', 'baslat', 0), o('k2', 'bitir', 60), o('k3', 'baslat', 100), o('k4', 'bitir', 130)]);
    assert.deepEqual(yeniden('k4'), ['calisma', 30, null]);
  });

  test('bekletme devam satırında ilk bekletmeden ölçülür; emirler karışmaz; süren bekletmede yok', () => {
    const s = bekletmeSureleri([
      { id: 'eb1', emirId: 1, olay: 'beklet', zaman: an(0) }, { id: 'eb2', emirId: 2, olay: 'beklet', zaman: an(5) }, { id: 'eb3', emirId: 1, olay: 'beklet', zaman: an(20) },
      { id: 'eb4', emirId: 1, olay: 'devam', zaman: an(60) }, { id: 'eb5', emirId: 1, olay: 'devam', zaman: an(70) },
    ]);
    assert.deepEqual([...s].map(([id, x]) => [id, x.tur, x.sureDk]), [['eb4', 'bekletme', 60]]);
  });

  test('satıra yazma: süre türüyle gelir, kapanan duraklama nedene eklenir, süresi olmayan satır değişmez', () => {
    const satir = akisSatiri({
      id: 'k2', tur: 'bitir', zaman: an(60), emir: null, parca: null, adim: null, makine: null, istasyon: null, ureten: null, adet: 5, kaynak: null, nedenAdi: null, ret: null,
    }, { smartes: 'a', terminal: 'b' });
    const s = kayitSureleri([o('k1', 'baslat', 0), o('o1', 'duraklat', 10), o('k2', 'bitir', 75)], brut);
    const y = sureyiYaz(satir, s.get('k2'));
    assert.deepEqual([y.baslangic, y.sureDk, y.sureTuru, y.neden], [an(0), 75, 'calisma', 'Duraklama 1 sa 5 dk sürdü']);
    assert.equal(sureyiYaz(satir, undefined), satir);
    assert.deepEqual([sureYazisi(0), sureYazisi(59), sureYazisi(120)], ['0 dk', '59 dk', '2 sa']);
  });
});
