import { describe, test } from 'node:test';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';
describe('deneme', () => {
  const t = ellePayiOrtami('stok_d5019');
  const { o, kur, say, dagit, kolAyir } = t;
  const durum = async (ad: string, k: { ham: number; ikinci: number; id: number }) => console.log(ad,
    JSON.stringify(await o().sahip.sorgu("SELECT CASE WHEN b.malzeme_id = $1 THEN 'ham' WHEN b.malzeme_id = $2 THEN 'ikinci' ELSE 'urun' END AS mlz, b.statu_id AS s, sum(b.miktar)::float8 AS m FROM stok_bakiye b WHERE b.miktar <> 0 AND b.malzeme_id >= $1 GROUP BY 1, 2 ORDER BY 1, 2", [Math.min(k.ham, k.ikinci), k.ikinci])),
    'ayrılan', JSON.stringify(await o().sahip.sorgu('SELECT malzeme_id AS mlz, statu_id AS s, uretim_emri_id AS e, miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = ANY($1::int[]) AND miktar <> 0', [[k.ham, k.ikinci]])));
  const dene = (ad: string, once: number, bol: 'yok' | 'dagit' | 'kol') => test(ad, async () => {
    t.kanalSec('ret');
    const k = await kur({ dalli: true, ikinciOp: 20 });
    try {
      for (let i = 0; i < once; i += 1) await say(k.id, 9);
      await durum(ad + ' | bölme öncesi', k);
      if (bol === 'yok') for (let i = once; i < 3; i += 1) await say(k.id, 9);
      else if (bol === 'dagit') {
        const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
        for (let i = once; i < 3; i += 1) { await say(a, 5); await say(b, 4); }
      } else {
        const kol = await kolAyir(k.id, once + 1, 4);
        for (let i = once; i < 2; i += 1) await say(kol, 4);
        for (let i = once; i < 3; i += 1) await say(k.id, i < 2 ? 5 : 9);
      }
      await durum(ad + ' | son', k);
      console.log(ad, 'öncül', JSON.stringify(await o().sahip.sorgu('SELECT i.uretim_emri_id AS e, i.op_no AS op, (SELECT array_agg(p.op_no) FROM uretim_emirleri_is_emri_onculu x JOIN uretim_emirleri_is_emri p ON p.id = x.oncul_is_emri_id WHERE x.is_emri_id = i.id) AS onc FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id >= $1 ORDER BY 1, 2', [k.id])));
    } catch (e) { console.log(ad, 'HATA', e instanceof Error ? e.message : e); await durum(ad + ' | hata anı', k); }
  });
  dene('bölünmemiş', 0, 'yok');
  dene('dağıt, hiç sayılmamış', 0, 'dagit');
  dene('dağıt, OP10 sayılmış', 1, 'dagit');
  dene('dağıt, OP10 ve OP20 sayılmış', 2, 'dagit');
  dene('kol OP20den, OP10 sayılmış', 1, 'kol');
});
