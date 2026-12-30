// 5494 K5, K6, K9, K10: sayımlar, kararlar, azaltma ve hurda rastgele sırayla. Beklenen ürün, hesaba bakılmadan olayların kendisinden çıkar.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { BasIsi } from './bas-operasyon-ortak.test.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

function zarci(tohum: number): (n: number) => number {
  let x = (tohum * 7919) % 2147483647;
  const at = (): number => (x = (x * 48271) % 2147483647);
  for (let i = 0; i < 6; i += 1) at();
  return (n) => at() % n;
}
const OPLER = [10, 20, 30] as const;
export interface Kip { azaltma?: true; hurda?: true; elle?: true }

export function rastgeleUrun(ad: string, vt: string, kip: Kip, [ilk, son]: readonly [number, number], ayar: BasIsi): void {
  describe(`5494 rastgele sıra: ${ad} (gerçek PostgreSQL)`, { timeout: 300_000 }, () => {
    const t = urunHesabiOrtami(vt);
    test(`tohum ${String(ilk)}-${String(son)}: sonda reddedilen serbest değil, sağlam kırmızı değil`, async () => {
      for (let tohum = ilk; tohum <= son; tohum += 1) {
        const zar = zarci(tohum), n = 6 + zar(6), kararli = zar(2) === 0 ? 10 : 20, e = await t.ac(ayar), olaylar: string[] = [];
        const kalan = new Map<number, number>(OPLER.map((op) => [op, n])), saglam = new Map<number, number>(OPLER.map((op) => [op, 0]));
        let bekleyen = 0, red = 0, hurda = 0, azaltilacak = kip.azaltma === true ? 3 : 0;
        if (kip.elle === true) await t.elleVer(e, 1 + zar(n));
        const degis = (m: Map<number, number>, op: number, adet: number): unknown => m.set(op, m.get(op)! + adet);
        for (;;) {
          const acik = OPLER.filter((op) => kalan.get(op)! > 0), sayilmis = OPLER.filter((op) => saglam.get(op)! > 0);
          if (acik.length === 0 && bekleyen === 0) break;
          let olay: string, geriAl: (() => void) | null = null;
          if (bekleyen > 0 && (acik.length === 0 || zar(4) === 0)) {
            const ret = zar(3) > 0;
            if (ret) red += bekleyen; else degis(saglam, kararli, bekleyen);
            bekleyen = 0;
            olay = `${String(kararli)}${ret ? 'ret' : 'onay'}`;
          } else if (azaltilacak > 0 && sayilmis.length > 0 && zar(5) === 0) {
            const op = sayilmis[zar(sayilmis.length)]!, m = 1 + zar(saglam.get(op)!);
            azaltilacak -= 1;
            degis(saglam, op, -m);
            degis(kalan, op, m);
            geriAl = () => { degis(saglam, op, m); degis(kalan, op, -m); };
            olay = `${String(op)}-${String(m)}`;
          } else {
            const op = acik[zar(acik.length)]!, m = 1 + zar(kalan.get(op)!), hurdaMi = kip.hurda === true && op === 30 && zar(4) === 0, bekler = op === kararli && zar(5) < 3;
            degis(kalan, op, -m);
            if (hurdaMi) hurda += m; else if (bekler) bekleyen += m; else degis(saglam, op, m);
            olay = `${String(op)}${hurdaMi ? 'h' : bekler ? '?' : '+'}${String(m)}`;
          }
          try {
            await t.yurut(e, olay);
            olaylar.push(olay);
          } catch (hata) {
            // Parçası ileri geçmiş operasyonun azaltması bugünkü gibi geri çevrilir.
            if (geriAl === null || !(hata as Error).message.includes('altına düşürülemez')) throw hata;
            geriAl();
          }
        }
        const urun = await t.urunu(e), ileti = `tohum ${String(tohum)}, ${String(n)} adet, ${String(red)} ret: ${olaylar.join(' ')}`;
        if (hurda === 0) assert.deepEqual(urun, [n - red, 0, red], ileti);
        else {
          // Reddedilenin kaçının hurdaya çıktığı bilinmez.
          assert.deepEqual([urun[1], urun[0]! + urun[2]!], [0, n - hurda], ileti);
          assert.ok(urun[2]! >= Math.max(0, red - hurda) && urun[2]! <= red, `${ileti}; kırmızı ${String(urun[2])}`);
        }
      }
      await t.denge();
    });
  });
}
