// 5648: fasondan dönüp kabul edilen, istasyona taşınmadan sayılan parça hatalı ayrılınca payı kabul yerinde bulunur; reddedilen serbest kalmaz.
// Rota OP 10, 20, 30; OP 20 fason ya da içeride. Adetler [serbest, bekleyen, red]. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { HataliKarari } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import type { Emir, Kayit } from './karar-eksisi-ortak.test.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

type Yol = 'olcum' | 'sayimdan' | 'saymadan';
interface Kaynak { malzemeler: { malzemeId: number; satirlar: { konumId: number; partiId: number | null; kaliteDurumu: string; miktar: string }[] }[] }
describe('5648 istasyona taşınmamış hatalı parça (gerçek PostgreSQL)', { timeout: 380_000 }, () => {
  const t = urunHesabiOrtami('stok_hatali_yeri');
  const { ac, denge, dogru, halde, istek, o, olc, olur, urunu, yurut } = t;
  const isEmri = async (e: Emir, op: number): Promise<{ id: number; makine: number }> => (await o().vt.tek<{ id: number; makine: number }>(
    'SELECT id::int AS id, makine_id::int AS makine FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2 ORDER BY sira DESC LIMIT 1', [e.id, op]))!;
  // OP 20 bitmiş 9 parça: fasonsa dönüşü kabul edilmiş, kabul yerinde durur.
  const hazirla = async (fason: boolean, lotlu: boolean): Promise<Emir> => {
    const e = await ac({ es: true, ...(fason ? { fason: await t.fasonFirma() } : { baslat: 10 }), ...(lotlu ? { lotlu } : {}) });
    await yurut(e, '10+9');
    if (fason) {
      await olur(istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(await t.isEmriNo(e.id, 20))}/fason-gidis`, { adet: 9 }));
      const soru = await t.fasondanDondu(e.id, 9) as unknown as { durum: number; govde: { ayrinti?: { fasonMalzemesi?: Kaynak[] } } };
      if (soru.durum !== 200) {
        await olur(t.fasondanDondu(e.id, 9, undefined, soru.govde.ayrinti!.fasonMalzemesi![0]!.malzemeler.map((m) => ({
          malzemeId: m.malzemeId, karar: 'dussun', satirlar: m.satirlar.map(({ konumId, partiId, kaliteDurumu, miktar }) => ({ konumId, partiId, kaliteDurumu, miktar })),
        }))));
      }
      await t.girisKarari(e.id, { serbest: 9 });
    } else {
      await t.adimaBasla(e, 20);
      await yurut(e, '20+9');
    }
    await t.adimaBasla(e, 30);
    return e;
  };
  const ayir = async (e: Emir, yol: Yol, adet: number): Promise<Kayit> => {
    const { id: isEmriId, makine } = await isEmri(e, 30);
    if (yol === 'olcum') {
      const { id } = await dogru(await olc(e, false, { op: 30, makine }));
      await olur(t.karar(id, { karar: 'hatali', adet, hurdaNedeniKodu: 'ORN-HN' }));
      await olc(e, true, { op: 30, makine });
    } else await olur(istek('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet, isEmriId, ...(yol === 'sayimdan' ? { saglamdan: true } : {}) }));
    return (await o().vt.tek<Kayit>('SELECT id::int AS kayit, hedef_emir_id::int AS kol FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1 ORDER BY id DESC LIMIT 1', [e.id]))!;
  };
  const kararVer = async (k: Kayit, karar: HataliKarari): Promise<void> => {
    const kisi = await t.kisi('yonetici');
    await t.tx((db) => hataliKarariVer(db, kisi, k.kayit, { karar, not: 'ORN not', ncrKimlik: null }));
  };
  // Ayrılınca, kararla ve kalan 6 sayılınca: OP 20'nin parçası ve ürün.
  const kos = async (fason: boolean, lotlu: boolean, yol: Yol, karar: HataliKarari): Promise<number[][]> => {
    const e = await hazirla(fason, lotlu), once = await halde(20), iz: number[][] = [];
    const yaz = async (): Promise<void> => { const h = await halde(20); iz.push([...h.map((x, i) => x - once[i]! + (i === 0 ? 9 : 0)), ...await urunu(e)]); };
    if (yol !== 'saymadan') await yurut(e, '30+3');
    const k = await ayir(e, yol, 3);
    await yaz();
    await kararVer(k, karar);
    await yaz();
    await yurut(e, '30+6');
    await yaz();
    await denge();
    return iz;
  };
  for (const yol of ['olcum', 'sayimdan', 'saymadan'] as const) {
    test(`reddedilen 3 parça kırmızı kalır (${yol})`, async () => {
      for (const fason of [true, false]) assert.deepEqual(await kos(fason, true, yol, 'red'), [[6, 3, 0, 0, 0, 0, 0], [6, 0, 3, 0, 0, 0, 0], [0, 0, 3, 0, 6, 0, 0]], fason ? 'fason' : 'içeride');
    });
  }
  test('yanında reddedilen dururken kabul edilen ya da hurdaya ayrılan, hatalı çıkanın kendisidir', async () => {
    // OP 20'de 2 reddedilen durur; ölçümle ayrılan 2 parçanın kararı, sonra kalan 3 parça. Kabul edilen, hatalı kolun lotunda ürüne girer.
    const butunUrun = async (e: Emir): Promise<number[]> => {
      const l = await o().vt.sorgu<{ q: string; m: number }>(`SELECT b.kalite_durumu AS q, sum(b.miktar)::float AS m FROM stok_bakiye b JOIN uretim_emri u ON u.malzeme_no = b.malzeme_id
        WHERE u.id = $1 AND b.statu_id IS NULL AND b.parti_id IN (SELECT COALESCE(h.hedef_parti_id, h.parti_id) FROM stok_hareketi h WHERE h.uretim_emri_id = $1) GROUP BY 1`, [e.id]);
      return ['serbest', 'karar_bekliyor', 'red', 'sartli'].map((q) => l.find((x) => x.q === q)?.m ?? 0);
    };
    for (const [karar, op20, urun] of [['kabul', [0, 0, 2, 0], [5, 0, 0, 0]], ['sartli_kabul', [0, 0, 2, 0], [3, 0, 0, 2]], ['hurda', [0, 0, 2, 0], [3, 0, 0, 0]], ['red', [0, 0, 4, 0], [3, 0, 0, 0]], ['rework', [2, 0, 2, 0], [3, 0, 0, 0]]] as const) {
      const e = await ac({ es: true, baslat: 10, lotlu: true }), once = await halde(20);
      const op20si = async (): Promise<number[]> => (await halde(20)).map((x, i) => x - once[i]!);
      await yurut(e, '10+4');
      await t.adimaBasla(e, 20);
      await yurut(e, '20+2');
      await t.adimaBasla(e, 30);
      await yurut(e, '30+2');
      const { makine } = await isEmri(e, 30), { id } = await dogru(await olc(e, false, { op: 30, makine }));
      await yurut(e, '20?2 20ret');
      await olur(t.karar(id, { karar: 'hatali', adet: 2, hurdaNedeniKodu: 'ORN-HN' }));
      await olc(e, true, { op: 30, makine });
      await kararVer((await o().vt.tek<Kayit>('SELECT id::int AS kayit, hedef_emir_id::int AS kol FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1 ORDER BY id DESC LIMIT 1', [e.id]))!, karar);
      assert.deepEqual(await op20si(), op20, karar);
      await yurut(e, '10+3 20+3 30+3');
      assert.deepEqual([await op20si(), await butunUrun(e)], [op20, urun], `${karar}, kalanlar sayılınca`);
    }
    await denge();
  });
  test('öteki kararlarda da sonuç içeride işlenen işle aynı', async () => {
    for (const karar of ['kabul', 'sartli_kabul', 'hurda'] as const) for (const yol of ['olcum', 'saymadan'] as const) assert.deepEqual(await kos(true, true, yol, karar), await kos(false, true, yol, karar), `${karar} ${yol}`);
  });
});
