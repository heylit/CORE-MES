import { before, describe, test } from 'node:test';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5071: dallı işte hammadde emre elle verilmişken hatalı ayrılan parça kabul edilir. 9 mamul; A dalı 5 kg hammadde, B dalı 2 kg ikinci malzeme,
// OP60 birleştirir. Ölçü: kalan adımlar durmadan sayılır, iki malzeme de sıfıra iner, eksi satır kalmaz.
const rota = (n: number): DalAdimi[] => [
  ...[10, 20, 30].slice(0, n).map((op): DalAdimi => ({ op, dal: 'A', oncul: op === 10 ? [] : [op - 10], ...(op === 10 ? { ham: '5' } : {}) })),
  { op: 40, dal: 'B', oncul: [], ikinci: '2' }, { op: 60, oncul: [n * 10, 40] },
];
// Dalın adım sayısı ve hatalı adımdan önce sayılan adım.
export const YERLER = [[1, 0], [2, 0], [2, 1], [3, 1], [3, 2]] as const;
export function dalliElleKabulOrtami(ad: string) {
  const t = hataliElleOrtami(ad);
  const { kur, verildi, denkMi, say, o } = t;
  type Is = Awaited<ReturnType<typeof kur>>;
  const kurVer = async (n: number, elle: string, once: number): Promise<Is> => {
    const x = await kur({ adimlar: rota(n) });
    if (elle !== '0') await verildi(x, elle);
    for (let i = 0; i < once; i++) await say(x.id, 9, 0, (i + 1) * 10);
    return x;
  };
  const kalaniBitir = async (x: Is): Promise<void> => {
    const b = await o().sahip.sorgu<{ op: number }>("SELECT op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor' ORDER BY sira", [x.id]);
    for (const a of b) await say(x.id, 9, 0, a.op);
    await denkMi(x); await denkMi(x, 0, x.ikinci);
  };
  return { ...t, kurVer, kalaniBitir };
}
// Her kanal kendi dosyasında koşar.
export function kanalTestleri(kanal: 'ret' | 'terminal'): void {
  describe(`5071 dallı işte elle verilen hammadde, kola ayrılan parça kabul edilir, ${kanal} (gerçek PostgreSQL)`, () => {
    const { kanalSec, karar, hataliylaBitir, kurVer, kalaniBitir } = dalliElleKabulOrtami(`stok_dalli_elle_kabul_${kanal}`);
    before(() => { kanalSec(kanal); });
    for (const [n, once] of YERLER) for (const elle of ['10', '45'] as const) test(`${String(n)} adımlı dalın OP ${String((once + 1) * 10)} adımında 3 parça, elle ${elle} kg`, async () => {
      const x = await kurVer(n, elle, once);
      const [h] = await hataliylaBitir(x.id, 6, 3) as [Ayrilan];
      await karar(h, 'kabul');
      await kalaniBitir(x);
    });
  });
}
