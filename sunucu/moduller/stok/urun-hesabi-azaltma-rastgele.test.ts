// 5611, K11: azaltma, hurda ve geç karar içeren rastgele sıralar. Tohum sabittir. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

describe('5611 azaltılan sayım, rastgele (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { ac, halde, o, urunu, yurut } = urunHesabiOrtami('urun_hesabi_azaltma_r');
  let x = 5611;
  const zar = (n: number): number => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return Math.floor((x / 2 ** 32) * n); };
  for (const lotlu of [false, true]) test(`K11: dönen azaltılan kadardır, kesir yazılmaz; iş tamamlanınca kırmızı reddedilen kadardır (${lotlu ? 'lot akışı' : 'eski akış'})`, async () => {
    for (let i = 0; i < 20; i += 1) {
      const bekleyen = 2 + zar(4), ret = zar(4) > 0, olaylar = [`10?${String(bekleyen)}`], say = { 10: bekleyen, 20: 0, 30: 0 };
      const ekle = (op: 10 | 20 | 30, n: number): void => { say[op] += n; olaylar.push(`${String(op)}${n > 0 ? '+' : ''}${String(n)}`); };
      const kararSirasi = zar(6);
      for (let k = 0; k < 6; k += 1) {
        if (k === kararSirasi) olaylar.push(ret ? '10ret' : '10onay');
        // Azaltılan son operasyondur: ara operasyonda sonraki adımın kullandığı parça geri alınamaz.
        if (say[30] > Math.max(1, say[20]) && zar(5) < 3) ekle(30, -(1 + zar(say[30] - 1)));
        else ekle(k === 0 ? 20 : ([20, 30, 30, 10] as const)[zar(4)]!, 1 + zar(8));
      }
      const e = await ac(lotlu ? { lotlu } : {}), ad = olaylar.join(' '), topla = (l: number[]): number => l.reduce((t, n) => t + n, 0);
      const bak = async (iz: string): Promise<void> => {
        assert.deepEqual([topla(await halde(10)), topla(await halde(20)), topla(await urunu(e))], [say[10] - say[20], say[20] - say[30], say[30]], iz);
        assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE uretim_emri_id = $1 AND miktar <> round(miktar)', [e.id]))!.n, 0, `kesir: ${iz}`);
      };
      await yurut(e, ad);
      await bak(ad);
      const hepsi = Math.max(say[10], say[20], say[30]);
      olaylar.splice(0);
      for (const op of [10, 20, 30] as const) if (say[op] < hepsi) ekle(op, hepsi - say[op]);
      if (olaylar.length > 0) await yurut(e, olaylar.join(' '));
      await bak(`${ad} | ${olaylar.join(' ')}`);
      const red = ret ? bekleyen : 0;
      assert.deepEqual(await urunu(e), [hepsi - red, 0, red], `${ad} | ${olaylar.join(' ')}`);
    }
  });
});
