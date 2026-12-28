import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { donenKaliteOrtami } from './donen-kalite-ortak.test.ts';
import type { Kol } from './donen-parca-ortak.test.ts';
import type { Emir } from './sartli-fason-ortak.test.ts';
import { adimStatusuCozucusuKaydet } from './servis.ts';

// 5423: karar beklerken sayılıp istasyondan gönderilmiş dönen parçanın sayımı silinmez; silinseydi parça kararı verilemeden beklerdi. Veriler uydurmadır (ORN-).
describe('stok: karar bekleyen dönen parça gönderilmişken sayım azaltılır (gerçek PostgreSQL)', { timeout: 200_000 }, () => {
  const { o, istek, olur, oda, denge, sonIstasyon, baslat, bolunmus, ayriTezgah, statu, hal, say, karar, donmus } = donenKaliteOrtami('stok_donen_yolda');
  const sayilan = async (e: Pick<Emir, 'id'>): Promise<number> => (await o().sahip.tek<{ n: number }>("SELECT COALESCE(sum(adet), 0)::int AS n FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'karar_bekliyor'", [e.id]))!.n;
  type Teslim = { al: () => Promise<void>; geriCek: () => Promise<void> };
  const yolla = async (e: Emir, adet: number, kaliteDurumu: KaliteDurumu, kaynakId: number, hedef: { konumId: number } | { istasyonId: number }, statuId: number | null = null): Promise<Teslim> => {
    const g = await istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: e.malzeme, miktar: String(adet), statuId, partiId: e.parti, kaliteDurumu, kaynak: { konumId: kaynakId }, hedef,
      uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const yol = `/stok/teslimler/${String(g.govde.teslim.id)}`, { surum } = g.govde.teslim;
    return {
      al: () => olur(istek('alan', 'POST', `${yol}/teslim-al`, { surum, alinan: String(adet) })),
      geriCek: () => olur(istek('yonetici', 'POST', `${yol}/iptal-et`, { surum })),
    };
  };
  const gonder = async (e: Emir, adet: number, kaliteDurumu: KaliteDurumu = 'karar_bekliyor', statuId: number | null = null): Promise<Teslim> => yolla(e, adet, kaliteDurumu, (await sonIstasyon(e)).konum, { konumId: await oda() }, statuId);
  for (const yer of ['istasyon', 'kabul'] as const) for (const parti of [false, true]) {
    const kur = async (): Promise<{ ust: Emir; e: Emir }> => {
      const ust = await donmus({ sartli: 10 }, yer);
      const e = parti ? (await bolunmus(ust, [6, 4]) as [Kol, Kol])[0] : ust;
      if (parti) await ayriTezgah(e as Kol);
      await baslat(e);
      await say(e, 6, true);
      return { ust, e };
    };
    const ad = `parça ${yer === 'istasyon' ? 'istasyonda' : 'kabulde'}, ${parti ? 'partinin sayımı' : 'bölünmemiş iş'}`;
    test(`yoldayken yalnız kalan kadarı azalır; teslim geri çekilince hepsi: ${ad}`, async () => {
      const { ust, e } = await kur();
      const t = await gonder(e, 4);
      await assert.rejects(say(e, -6, true), /4 adet yolda; sayıyı azaltmak için önce teslimi geri çekin|4 adet teslim edildi|bu istasyondan ayrıldı/);
      assert.equal(await sayilan(e), 6);
      await say(e, -2, true);
      assert.deepEqual(await hal(ust), { 'istasyon karar_bekliyor': 4, [`${yer} sartli`]: 6 });
      await assert.rejects(say(e, -1, true));
      await t.geriCek();
      await say(e, -4, true);
      assert.deepEqual(await hal(ust), { [`${yer} sartli`]: 10 });
      await denge();
    });
    test(`teslim alındıktan sonra sayı gönderilenin altına inmez, kararı verilir: ${ad}`, async () => {
      const { ust, e } = await kur();
      await (await gonder(e, 4)).al();
      await assert.rejects(say(e, -3, true), /ayrıldı|adet teslim edildi/);
      await say(e, -2, true);
      await karar(e, 'ret');
      assert.deepEqual(await hal(ust), { 'oda red': 4, [`${yer} sartli`]: 6 });
      await denge();
    });
  }
  // Kardeşin de istasyonda bekleyen sayımı varken partinin gönderdiği parça kardeşinkinden düşmez.
  for (const yer of ['istasyon', 'kabul'] as const) for (const alindi of [false, true]) {
    for (const statulu of [false, true]) test(`gönderilen sayım kardeş partinin saydığından azaltılmaz: parça ${yer === 'istasyon' ? 'istasyonda' : 'kabulde'}, ${alindi ? 'teslim alındı' : 'yolda'}${statulu ? ', son adımın kendi statüsü var' : ''}`, async () => {
      const son = statulu ? statu.get(20)! : null, x = statulu ? '*' : '';
      adimStatusuCozucusuKaydet(async (_db, g) => (g.opNo >= 30 ? son : null));
      const ust = await donmus({ sartli: 10 }, yer);
      const [a, b] = await bolunmus(ust, [6, 4]) as [Kol, Kol];
      for (const k of [a, b]) {
        await ayriTezgah(k);
        await baslat(k);
      }
      await say(a, 4, true);
      await say(b, 3, true);
      const t = await gonder(b, 3, 'karar_bekliyor', son);
      if (alindi) await t.al();
      await assert.rejects(say(b, -3, true), /yolda|ayrıldı|adet teslim edildi/);
      assert.equal(await sayilan(b), 3);
      await karar(a, 'ret');
      if (!alindi) await t.al();
      await karar(b, 'ret');
      assert.deepEqual(await hal(ust), { [`istasyon${x} red`]: 4, [`oda${x} red`]: 3, [`${yer} sartli`]: 3 });
      await denge();
      adimStatusuCozucusuKaydet(async () => null);
    });
  }
  test('iki lottan bekleyen sayılıp üst işin lotundan gönderilen: kendi lotundaki kadarı azalır, kardeşin saydığına dokunulmaz', async () => {
    const ust = await donmus({ sartli: 10 }, 'istasyon');
    const [a, b] = await bolunmus(ust, [6, 4]) as [Kol, Kol];
    for (const k of [a, b]) {
      await ayriTezgah(k);
      await baslat(k);
    }
    await say(a, 10, true);
    await say(b, 2, true);
    await say(a, -2, true);
    await say(b, 2, true);
    await (await gonder(b, 2)).al();
    await assert.rejects(say(b, -4, true), /ayrıldı|adet teslim edildi/);
    await say(b, -2, true);
    await karar(a, 'ret');
    await karar(b, 'onay');
    assert.deepEqual(await hal(ust), { 'istasyon red': 8, 'oda serbest': 2 });
    await denge();
  });
  test('şartlı ve serbest parçadan karışık sayılıp bir kısmı gönderilen: yalnız istasyonda kalan kadarı azalır', async () => {
    const ust = await donmus({ sartli: 5, serbest: 5 }, 'kabul');
    const [a, b] = await bolunmus(ust, [6, 4]) as [Kol, Kol];
    for (const k of [a, b]) {
      await ayriTezgah(k);
      await baslat(k);
    }
    await say(b, 4, true);
    await say(a, 3, true);
    await (await gonder(a, 1)).al();
    await assert.rejects(say(a, -3, true), /ayrıldı|adet teslim edildi/);
    await say(a, -2, true);
    await karar(a, 'ret');
    const h = await hal(ust);
    assert.deepEqual([h['istasyon karar_bekliyor'], h['oda red'], (h['kabul sartli'] ?? 0) + (h['kabul serbest'] ?? 0)], [4, 1, 5]);
    await denge();
  });
  for (const kalite of ['sartli', 'serbest'] as const) test(`karar beklemeyen parça yoldayken sayım bugünkü gibi azalır, parça kalitesiyle teslim alınır: ${kalite}`, async () => {
    const e = await donmus({ [kalite]: 10 }, 'istasyon');
    await baslat(e);
    await say(e, 6);
    const t = await gonder(e, 6, kalite);
    await say(e, -6);
    await t.al();
    assert.deepEqual(await hal(e), { [`istasyon ${kalite}`]: 4, [`oda ${kalite}`]: 6 });
    await denge();
  });
  // Parça istasyondan çıkmamış, daha gelmemiştir: sayımı geri alınabilir.
  test('istasyona gelmekte olan parçanın bekleyen sayımı geri alınır', async () => {
    const e = await donmus({ sartli: 10 }, 'kabul');
    await baslat(e);
    const { n } = (await o().vt.tek<{ n: number }>("SELECT b.konum_id AS n FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE k.tur = 'kabul' AND b.parti_id = $1 AND b.miktar > 0", [e.parti]))!;
    const g = await yolla(e, 10, 'sartli', n, { istasyonId: (await sonIstasyon(e)).istasyon });
    await say(e, 6, true);
    await say(e, -6, true);
    assert.equal(await sayilan(e), 0);
    await g.al();
    assert.deepEqual(await hal(e), { 'istasyon sartli': 10 });
    await denge();
  });
});
