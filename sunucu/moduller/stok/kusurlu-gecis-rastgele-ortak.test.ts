// 5612, K16: ara operasyonda elle kırmızıya alınan parça ve karar içeren rastgele sıralar. Tohum sabittir. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

// iki: karar iki operasyonda birden verilir; aynı parça ikisinde de reddedilmiş olabilir. Her birleşimin kendi dosyası vardır: hepsi bir arada yavaş sunucuda süreye sığmaz.
export const rastgeleGecisler = ({ iki, dort, tohum }: { iki: boolean; dort: boolean; tohum: number }): void => void describe(`5612 ara operasyonda eksi ve kırmızı, rastgele, ${dort ? 'dört' : 'üç'} operasyon${iki ? ', iki operasyonda karar' : ''} (gerçek PostgreSQL)`, { timeout: 240_000 }, () => {
  const { ac, defter, elleYurut, halde, urunu } = urunHesabiOrtami(`kusurlu_gecis_r${iki ? '2' : ''}${dort ? 'd' : ''}`);
  let x = tohum;
  const zar = (n: number): number => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return Math.floor((x / 2 ** 32) * n); };
  const karistir = (d: number[]): number[] => { for (let i = d.length - 1; i > 0; i -= 1) { const j = zar(i + 1); [d[i], d[j]] = [d[j]!, d[i]!]; } return d; };
  for (const lotlu of [false, true]) test(`K16: iş tamamlanınca eksi kalmaz, ürünün kırmızısı reddedilen kadardır (${lotlu ? 'lot akışı' : 'eski akış'})`, async () => {
    const opler = dort ? [10, 20, 30, 40] : [10, 20, 30], ara = opler.slice(0, -1);
    for (let i = 0; i < 16; i += 1) {
      const e = await ac({ ...(lotlu ? { lotlu } : {}), ...(dort ? { adimlar: 4 } : {}) }), hepsi = 5 + zar(6), say = new Map(opler.map((op) => [op, 0])), iz: string[] = [];
      const bekleyen = new Map<number, number>(), redler = new Map<number, number>();
      let red = 0, elle = 0;
      const yap = async (olay: string): Promise<void> => {
        const s = await elleYurut(e, olay);
        iz.push(olay);
        red += s.red;
        // Bekleyen ile kırmızının hangisinin geçtiği bilinmiyorsa ekranda söylenir.
        red += s.uyarilar.reduce((t, u) => t + Number(/(\d+) adet (?:ürün|parça) daha kırmızıya alındı/.exec(u)?.[1] ?? 0), 0);
        const ad = iz.join(' ');
        let toplam = (await urunu(e)).reduce((a, b) => a + b, 0);
        for (const op of ara) { const h = await halde(op); toplam += h.reduce((a, b) => a + b, 0); assert.ok(h[0]! >= 0 || h[2]! >= 0, ad); }
        assert.equal(toplam, say.get(10), `${ad}: ilk operasyonda sayılandan çok ya da az parça`);
        assert.ok((await urunu(e))[2]! <= red, `${ad}: kırmızı ürün reddedilenden çok`);
      };
      const ekle = async (op: number, n: number, tur = '+'): Promise<void> => { if (n > 0) { say.set(op, say.get(op)! + n); await yap(`${String(op)}${tur}${String(n)}`); } };
      // Birden çok parti olur, sonuncusu sayımların arasına da sonuna da kalır.
      const tek = zar(3) === 0 ? 20 : 10, birini = (): number => (iki ? 10 * (1 + zar(2)) : tek), bekler = (op: number): number => bekleyen.get(op) ?? 0;
      const beklet = async (op: number, n: number): Promise<void> => { bekleyen.set(op, bekler(op) + Math.max(0, n)); await ekle(op, n, '?'); };
      const kararVer = async (op: number): Promise<void> => {
        const ret = zar(2) === 0;
        if (ret) { red += bekler(op); redler.set(op, (redler.get(op) ?? 0) + bekler(op)); }
        bekleyen.set(op, 0);
        await yap(`${String(op)}${ret ? 'ret' : 'onay'}`);
      };
      if (zar(3) === 0) await beklet(tek, 1 + zar(3)); else await ekle(10, 2 + zar(4));
      for (let k = 0; k < 7; k += 1) {
        const z = zar(7), kararli = z === 1 || z === 2 ? birini() : tek;
        if (z === 0 && elle < 2) { elle += 1; await yap(`E${String(ara[zar(ara.length)])}r${String(1 + zar(3))}`); }
        else if (z === 1 && bekler(kararli) > 0) await kararVer(kararli);
        else if (z === 2 && bekler(kararli) === 0) await beklet(kararli, Math.min(hepsi - say.get(kararli)!, 1 + zar(3)));
        else { const op = [...opler, opler.at(-1)!][zar(opler.length + 1)]!; await ekle(op, Math.min(hepsi - say.get(op)!, 1 + zar(5))); }
      }
      for (const op of karistir([...opler])) {
        for (const op2 of [10, 20]) if (bekler(op2) > 0 && zar(3) === 0) await kararVer(op2);
        await ekle(op, hepsi - say.get(op)!);
      }
      for (const op2 of [10, 20]) if (bekler(op2) > 0) await kararVer(op2);
      const haller: number[][] = [];
      for (const op of ara) haller.push(await halde(op));
      const son = await urunu(e);
      assert.deepEqual([haller, son], [ara.map(() => [0, 0, 0, 0]), iki ? [hepsi - son[2]!, 0, son[2]] : [hepsi - red, 0, red]], iz.join(' '));
      assert.ok(son[2]! >= Math.max(0, ...redler.values()), `${iz.join(' ')}: reddedilen serbest kaldı`);
    }
    await defter();
  });
});
