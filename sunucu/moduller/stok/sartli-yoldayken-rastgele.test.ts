import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { BasIsi } from './bas-operasyon-ortak.test.ts';
import { sartliYoldaOrtami } from './sartli-yolda-ortak.test.ts';

// 5744: sabit tohumlu karışık sıra. Aynı olaylar bir kez şartlı lotlarla, bir kez hepsi serbest koşar: yer ve adet aynı kalır, tek fark şarttır.
const rastgele = (tohum: number) => (n: number): number => { tohum = (tohum * 48271) % 2147483647; return tohum % n; };
interface Dizi { olaylar: string; sartli: number; hurda: number; adet: number }
function dizi(tohum: number): Dizi {
  const r = rastgele(tohum * 7919 + 13), adet = 3 + r(4), sartli = 1 + r(adet), serbest = adet - sartli;
  const gonderilen = [...(sartli > 1 && r(2) === 0 ? [`Gs${String(sartli - 1)}`, 'Gs1'] : [`Gs${String(sartli)}`]), ...(serbest > 0 ? [`G${String(serbest)}`] : [])].sort(() => r(3) - 1);
  const olaylar = [`10+${String(adet)}`, `S${String(sartli)}`, ...gonderilen];
  let alinmayan = gonderilen.length, op20 = 0, op30 = 0, h20 = 0, h30 = 0;
  for (let i = 0; i < 40 && (alinmayan > 0 || op20 + h20 < adet || op30 + h30 < op20); i++) {
    const sec = r(8), sayilmamis = adet - op20 - h20, bekleyen = op20 - op30 - h30;
    if (sec <= 1 && alinmayan > 0) { olaylar.push('A'); alinmayan--; }
    else if (sec <= 4 && sayilmamis > 0) { const n = 1 + r(sayilmamis); olaylar.push(`20+${String(n)}`); op20 += n; }
    else if (sec === 5 && sayilmamis > 1) { olaylar.push('20h1'); h20++; }
    else if (sec === 6 && bekleyen > 1 && h30 === 0) { olaylar.push('30h1'); h30++; }
    else if (bekleyen > 0) { const n = 1 + r(bekleyen); olaylar.push(`30+${String(n)}`); op30 += n; }
  }
  olaylar.push(...Array<string>(alinmayan).fill('A'));
  return { olaylar: olaylar.join(' '), sartli, hurda: h20 + h30, adet };
}
const TOHUMLAR = Array.from({ length: 24 }, (_, i) => i + 1);
// "OP20 sartli 2, OP20 serbest 1" -> "OP20 3"; şartlı adet ayrı döner.
function ozet(son: string): { yer: string; sartli: number } {
  const yerler = new Map<string, number>();
  let sartli = 0;
  for (const p of son.split(', ').filter((x) => x !== '')) {
    const m = /^(\S+)( lotsuz)? (\S+) (-?[\d.]+)$/.exec(p)!;
    yerler.set(`${m[1]!}${m[2] ?? ''}`, (yerler.get(`${m[1]!}${m[2] ?? ''}`) ?? 0) + Number(m[4]));
    if (m[3] === 'sartli') sartli += Number(m[4]);
  }
  return { yer: [...yerler].map(([a, n]) => `${a} ${String(n)}`).sort().join(', '), sartli };
}
describe('şartlı parça yoldayken, karışık sıra', { timeout: 600_000 }, () => {
  const t = sartliYoldaOrtami('stok_sartli_rastgele');
  for (const tohum of TOHUMLAR) {
    const g: BasIsi = tohum % 3 === 0 ? { adimlar: 4 } : {}, d = dizi(tohum);
    test(`tohum ${String(tohum)}: ${d.olaylar}`, async () => {
      const r = await t.kos(d.olaylar, g), kontrol = await t.kos(d.olaylar.replace(/ S\d+/, '').replaceAll('Gs', 'G'), g);
      const sonuc = ozet(r.son), iz = [...r.iz, '--', ...kontrol.iz].join('\n');
      assert.equal(sonuc.yer, ozet(kontrol.son).yer, iz);
      assert.ok(!r.son.includes('lotsuz'), iz);
      // Şartlı adet verilen kadardır; en çok hurda kadarı eksilir.
      assert.ok(sonuc.sartli <= d.sartli && sonuc.sartli >= d.sartli - d.hurda, `şartlı ${String(sonuc.sartli)}, verilen ${String(d.sartli)}, hurda ${String(d.hurda)}\n${iz}`);
      await t.defter();
      await t.gecisler();
    });
  }
});
