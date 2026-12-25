import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ellePayiOrtami, type Dizi } from './elle-payi-ortak.test.ts';

// 5162: geri alınan sayımın ham malzemesi, işin henüz isteyeceği kadar ona ayrılı kalır; fazla sayılmış parçanınki serbest kalır, öteki parti
// ve öteki iş onu kullanır. Parça başına 5 kg.
for (const kanal of ['ret', 'terminal'] as const) describe(`geri alınan sayımın ayırması, ${kanal} kanalı (gerçek PostgreSQL)`, { timeout: 180_000 }, () => {
  const { o, tx, kanalSec, kur, dagit, verildi, uyarilar, sayimYaz, basla, stok, toplam } = ellePayiOrtami(`stok_geri_alinan_ayirma_${kanal}`);
  const hamAyrilan = async (k: Dizi): Promise<[number, number][]> => (await o().sahip.sorgu<{ e: number; m: number }>(
    'SELECT uretim_emri_id AS e, miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id IS NULL ORDER BY 1', [k.ham])).map((x) => [x.e, x.m]);
  const ham = async (k: Dizi): Promise<number> => (await stok(k.ham))['null'] ?? 0;
  const dene = (ad: string, is: () => Promise<void>): void => { test(ad, async () => { kanalSec(kanal); uyarilar.splice(0); await is(); }); };

  for (const elle of ['0', '4']) for (const tur of ['saglam', 'hurda'] as const) dene(`bir parti ${tur === 'hurda' ? 'fazla hurda' : 'fazla sağlam'} yazıp geri alınca öteki parti payını sayar${elle === '0' ? '' : ', malzemenin bir kısmı elle verilmiş'}`, async () => {
    const k = await kur({ adet: 2, stok: elle === '0' ? '10' : '14' });
    if (elle !== '0') await verildi(k, elle);
    const [a, b] = await dagit(k.id, [1, 1]) as [number, number];
    await basla(a, 10);
    await sayimYaz(a, 1, tur);
    await sayimYaz(a, -1, tur);
    assert.deepEqual(await hamAyrilan(k), []);
    uyarilar.splice(0);
    await basla(b, 10);
    assert.deepEqual(uyarilar.splice(0), []);
  });
  dene('fazlası geri alınan parçanın malzemesini öteki parti kullandıktan sonra ilk parti yine fazla sayarsa malzeme gerçekten yoktur', async () => {
    const k = await kur({ adet: 2, stok: '10' });
    const [a, b] = await dagit(k.id, [1, 1]) as [number, number];
    await basla(a, 10);
    await sayimYaz(a, 1);
    await sayimYaz(a, -1);
    await basla(b, 10);
    uyarilar.splice(0);
    if (kanal === 'ret') await assert.rejects(sayimYaz(a, 1), /5 eksik/u);
    else {
      await sayimYaz(a, 1);
      assert.match(uyarilar.splice(0).join(), /5 eksik/u);
    }
  });
  dene('haklı sayımı geri alınan parçanın malzemesi işe ayrılı kalır, yeniden sayılınca oradan düşer', async () => {
    const k = await kur({ adet: 3, stok: '15' });
    await basla(k.id, 10);
    await sayimYaz(k.id, 2);
    await sayimYaz(k.id, -2);
    assert.deepEqual([await hamAyrilan(k), await ham(k)], [[[k.id, 10]], 10]);
    await sayimYaz(k.id, 2);
    assert.deepEqual([await hamAyrilan(k), await ham(k), await toplam(k.ham)], [[], 0, 15]);
  });
  dene('bir kısmı fazla olan düzeltmede yalnız işin isteyeceği ayrılı kalır; önceden ayrılmış olana dokunulmaz', async () => {
    const k = await kur({ adet: 3, stok: '40' });
    await basla(k.id, 10);
    await sayimYaz(k.id, 4);
    await sayimYaz(k.id, -3);
    assert.deepEqual(await hamAyrilan(k), [[k.id, 5]], '2 sağlam kaldı, 1 parça daha sayılacak');
    const x = await kur({ adet: 2, stok: '40' });
    await tx((db) => db.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 30)', [x.ham, x.id]));
    await basla(x.id, 10);
    const once = await hamAyrilan(x);
    await sayimYaz(x.id, 1);
    await sayimYaz(x.id, 1);
    await sayimYaz(x.id, -1);
    assert.deepEqual([once, await hamAyrilan(x)], [[[x.id, 25]], [[x.id, 15]]], 'azaltmadan önce ayrılı duran 15 yerinde');
  });
});
