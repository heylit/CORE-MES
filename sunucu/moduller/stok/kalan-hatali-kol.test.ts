import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat } from '../uretim-emirleri/disari.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5196: dalda önce bir kısım parça hatalı ayrılıp kola gider, sonra kalanın hepsi hatalıdır (karar işin kendi üstünde). Birleşme adımı ikisini de alır.
describe('5196 kolun katıldığı işte kalan parçanın hepsi hatalı (gerçek PostgreSQL)', () => {
  const t = hataliElleOrtami('stok_kalan_hatali_kol');
  const rota = (carpan: number): DalAdimi[] => [
    { op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 30, dal: 'B', oncul: [], ikinci: '2', carpan }, { op: 50, oncul: [10, 30] },
  ];
  const basla = async (e: number, op?: number): Promise<void> => {
    const is = op === undefined ? null : await t.o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e, op]);
    await t.makineVer(e);
    await t.yolla((db) => emirBaslat(db, t.kim('operator'), e, undefined, undefined, is?.id));
  };
  // Dört mamulün mamul adedince kısmı kola, kalanı işin kendisinde karara gider.
  const kur = async (carpan: number, mamul: number): Promise<{ id: number; ham: number; kol: Ayrilan; kalan: Ayrilan }> => {
    const x = await t.kur({ adet: 4, adimlar: rota(carpan) });
    await t.say(x.id, 4, 0, 10);
    await basla(x.id, 30);
    const kol = await t.hatali(x.id, mamul * carpan), kalan = await t.hatali(x.id, (4 - mamul) * carpan);
    assert.deepEqual([kol.kolAcildi, kalan.kolAcildi], [true, false]);
    return { id: x.id, ham: x.ham, kol, kalan };
  };
  const bitisUyarisi = async (e: number, adet: number): Promise<string | null> => {
    await t.basla(e, 50); await t.sayimYaz(e, adet - 1);
    return (await t.bitir(e) as { uyari?: string | null }).uyari ?? null;
  };
  for (const carpan of [3, 1]) for (const mamul of [1, 3]) for (const karar of ['kabul', 'rework'] as const)
    test(`mamul başına ${String(carpan)} parça, ${String(mamul)} mamullük kol, ${karar}: iş uyarısız biter`, async () => {
      const x = await kur(carpan, mamul);
      await t.karar(x.kol, karar); await t.karar(x.kalan, karar);
      if (karar === 'rework') {
        await t.kalaniSay(x.kol.kol, mamul * carpan);
        for (let i = 0; i < 2; i++) await t.say(x.id, (4 - mamul) * carpan);
      }
      assert.equal(await bitisUyarisi(x.id, 4), null);
      assert.deepEqual(t.uyarilar.splice(0), []);
      assert.deepEqual(await t.stok(x.ham), { null: 25 });
    });
  test('kolun parçası hurdaysa birleşmeye üç mamul gelir, dördüncünün parçası yoktur', async () => {
    const x = await kur(3, 1);
    await t.karar(x.kalan, 'kabul'); await t.karar(x.kol, 'hurda');
    await t.basla(x.id, 50); await t.sayimYaz(x.id, 2);
    await assert.rejects(t.sayimYaz(x.id, 1), /yetmiyor; 2 eksik/);
    assert.equal((await t.bitir(x.id) as { uyari?: string | null }).uyari ?? null, null);
  });
  test('birleşme adımında dört mamulün hepsi elde sayılır', async () => {
    const x = await kur(3, 1);
    await t.karar(x.kol, 'kabul'); await t.karar(x.kalan, 'kabul');
    await basla(x.id, 50);
    assert.equal((await t.hatali(x.id, 4)).kolAcildi, false);
  });
});
