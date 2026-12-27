import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirArsiveAl, smartesHataliKaydi } from '../uretim-emirleri/disari.ts';
import { hataliLotOrtami, kaliteOrtami, type Karar } from './hatali-lot-ortak.test.ts';

// 5349 H20: SmartES'ten gelen hatalı da payını ayırır; arşivlenen işin hatalısı kaybolmaz ve kararı bir kez düşer.
describe('stok: hatalı lot SmartES kaydında ve arşivdeki işte (gerçek PostgreSQL)', () => {
  const ortam = hataliLotOrtami('stok_hatali_ozel');
  const { basla, bitir, defterTutar, dusen, eskiKayitYap, hatali, ileti, karar, kisi, kisiler, kur, lotStogu, o, say, stok } = ortam;
  const { al, kaliteye, hataliKur } = kaliteOrtami(ortam);

  for (const statulu of [false, true]) {
    test(`SmartES'ten gelen hatalı, ${statulu ? 'hâl veren' : 'hâl vermeyen'} rota: pay kendi lotuna ayrılır, hurdada bir kez düşer; terminalden girilenle aynı`, async () => {
      const kos = async (smartes: boolean) => {
        const x = await kur({ statulu });
        await basla(x.e, x.lot.id);
        await say(x.e, 3, x.lot.id);
        const kayit = smartes
          ? (await o().vt.tx((db) => smartesHataliKaydi(db, kisiler.get('operator')!, x.e, { hurdaNedeniKodu: 'HL-HN', adet: 1, aciklama: null }, 1))).kayitId
          : (await hatali(x.e, 1, x.lot)).kayit;
        const ayrilinca = await stok(x);
        await karar(kayit, 'hurda');
        await say(x.e, 6);
        await bitir(x.e);
        await defterTutar(x);
        return { ayrilinca, son: await stok(x), dusen: await dusen(x) };
      };
      const terminal = await kos(false);
      assert.match(terminal.ayrilinca, /karar_bekliyor=1/);
      assert.deepEqual(await kos(true), terminal);
    });
  }

  const arsivle = async (e: number): Promise<void> => {
    const y = await kisi('yonetici');
    const { surum } = (await o().vt.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e]))!;
    await o().vt.tx((db) => emirArsiveAl(db, y, e, surum));
  };
  for (const k of ['hurda', 'kabul', 'red'] as const satisfies readonly Karar[]) {
    test(`arşivdeki işte ${k}: stok payı ayrılmamış eski kayıttaki gibi değişir, teslim açılmaz`, async () => {
      const kos = async (eski: boolean) => {
        const x = await kur({ statulu: true });
        await basla(x.e, x.lot.id);
        await say(x.e, 3, x.lot.id);
        const h = await hatali(x.e, 1, x.lot);
        if (eski) await eskiKayitYap(x, h);
        await arsivle(x.e);
        await karar(h.kayit, k);
        const yolda = await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM stok_teslim WHERE malzeme_id = $1 AND durum = 'yolda'", [x.hm]);
        assert.equal(yolda!.n, 0);
        await defterTutar(x);
        return { stok: (await stok(x)).replace('/red=', '/serbest='), dusen: await dusen(x) };
      };
      const [yeni, eski] = [await kos(false), await kos(true)];
      assert.deepEqual(yeni.dusen, eski.dusen);
      const toplam = (s: string): number => [...s.matchAll(/=(-?[\d.]+)/g)].reduce((t, m) => t + Number(m[1]), 0);
      assert.equal(toplam(yeni.stok), toplam(eski.stok));
    });
  }

  test('arşivlenen işin hatalısı kaliteye gidebilir, karantinada durur; rework verilmez, hurda bir kez düşer', async () => {
    const { x, h } = await hataliKur();
    const once = await dusen(x);
    await arsivle(x.e);
    const [t] = (await kaliteye(h.kayit)).teslimler;
    await al(t!);
    assert.match(await lotStogu(x, h.hLot!), /^karantina\/hm1\/.*karar_bekliyor=1$/);
    assert.match(String(await ileti(karar(h.kayit, 'rework'))), /rework/i);
    await karar(h.kayit, 'hurda');
    assert.equal(await lotStogu(x, h.hLot!), '');
    assert.equal((await dusen(x))['hm1'], (once['hm1'] ?? 0) + 1);
    await defterTutar(x);
  });
});
