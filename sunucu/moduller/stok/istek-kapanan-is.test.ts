// 5245: iş kapanırken aynı anda açılan malzeme isteği, kapanmış işte açık kalmaz. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { kararEksisiOrtami } from './karar-eksisi-ortak.test.ts';
import { kullaniciYukle } from '../kisiler/disari.ts';
import { emirBitir, emirIptalEt } from '../uretim-emirleri/disari.ts';
import { malzemeIstegiAc } from './disari.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';

describe('stok: kapanan işin malzeme isteği (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { yer, alindi, basla, emirAc, gonder, istek, kisiler, o, op10, say, tx, yeniFreze } = kararEksisiOrtami('stok_istek_kapanan');
  beforeEach(yeniFreze);
  const yonetici = async (): Promise<Kullanici> => (await tx((db) => kullaniciYukle(db, kisiler.get('yonetici')!)))!;
  type Is = { id: number; ist: number };
  const uc = (yol: string, g: object) => async (): Promise<number> => (await istek('yonetici', 'POST', yol, g)).durum;
  const yollar: Record<string, (e: Is) => () => Promise<number>> = {
    'istek ekranı': (e) => uc('/stok/malzeme-istekleri/ac', { malzemeId: yer.hm, miktar: '1', istasyonId: e.ist, uretimEmriId: e.id, not: null, kaynakKimligi: randomUUID() }),
    'işin malzemesi': (e) => uc('/stok/teslim-kutusu/is-malzemeleri/iste', { istasyonId: e.ist, uretimEmriId: e.id, opNo: 10, malzemeId: yer.hm, kaynakKonumId: null, buEmrin: null, kaynakKimligi: randomUUID() }),
    'terminal hazırlığı': (e) => uc('/stok/uretim-hazirligi', { uretimEmriId: e.id, istasyonId: e.ist }),
    'malzeme hazırla': (e) => uc(`/stok/uretim-emirleri/${String(e.id)}/malzeme-hazirla`, { kaynakKimligi: randomUUID() }),
    'terminal isteği': (e) => async () => {
      const k = await yonetici();
      try {
        await tx((db: Db) => malzemeIstegiAc(db, k, { malzemeId: yer.hm, miktar: '1', istasyonId: e.ist, uretimEmriId: e.id, not: null, kaynakKimligi: `ORN-${randomUUID()}` } as never));
        return 200;
      } catch (h) { if (h instanceof UygulamaHatasi) return h.durum; throw h; }
    },
  };
  const acik = async (id: number): Promise<string[]> => (await o().sahip.sorgu<{ d: string }>("SELECT durum AS d FROM stok_malzeme_istegi WHERE uretim_emri_id = $1 AND durum NOT IN ('iptal', 'karsilandi', 'red')", [id])).map((x) => x.d);
  const pid = async (db: Db): Promise<number> => (await db.tek<{ p: number }>('SELECT pg_backend_pid() AS p'))!.p;
  const kur = async (): Promise<Is> => { const e = await emirAc(2, { hamYeri: yer.depo }); return { id: e.id, ist: e.ist.id }; };

  for (const [ad, yap] of Object.entries(yollar)) {
    test(`${ad}: açık işte istek açar, iptal onu kapatır`, async () => {
      const e = await kur();
      assert.equal(await yap(e)(), 200);
      assert.equal((await acik(e.id)).length, 1);
      const k = await yonetici();
      await tx((db) => emirIptalEt(db, k, e.id));
      assert.deepEqual(await acik(e.id), []);
    });
    test(`${ad}: iptal önce gelince istek açılmaz`, async () => {
      const e = await kur();
      const k = await yonetici();
      const is = yap(e);
      let c: Promise<number> | undefined;
      await o().vt.tx(async (db) => {
        await emirIptalEt(db, k, e.id);
        c = is();
        await kilitteBekleyenler(o().sahip, await pid(db), 1);
      });
      // Terminal hazırlığı ret vermez: başlatmayı işin durumu reddeder.
      assert.equal(await c! === 200, ad === 'terminal hazırlığı');
      assert.deepEqual(await acik(e.id), []);
    });
    test(`${ad}: iş o anda bitince istek açılmaz`, async () => {
      const e = await emirAc(1, { adimlar: 2 });
      await op10(e, 1);
      await alindi(await gonder(e, 1), 1);
      await basla(e.id);
      await say(e.id, 1);
      const op = (await tx((db) => kullaniciYukle(db, kisiler.get('operator')!)))!;
      const is = yap({ id: e.id, ist: e.ist.id });
      let c: Promise<number> | undefined;
      await o().vt.tx(async (db) => {
        await emirBitir(db, op, e.id);
        c = is();
        await kilitteBekleyenler(o().sahip, await pid(db), 1);
      });
      await c!;
      assert.equal((await o().sahip.tek<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = $1', [e.id]))!.d, 'bitti');
      assert.deepEqual(await acik(e.id), []);
    });
    test(`${ad}: istek önce gelince iptal onu bekler`, async () => {
      const e = await kur();
      const k = await yonetici();
      // İstek, malzeme isteği numarasının kilidinde bekletilir; iptal o sırada gelir.
      const c: Promise<unknown>[] = [];
      await o().sahip.tx(async (db) => {
        await db.sorgu('LOCK TABLE stok_malzeme_istegi IN SHARE ROW EXCLUSIVE MODE');
        const p = await pid(db);
        c.push(yap(e)());
        await kilitteBekleyenler(o().sahip, p, 1);
        c.push(tx((d) => emirIptalEt(d, k, e.id)));
        await kilitteBekleyenler(o().sahip, p, 2);
      });
      assert.equal((await Promise.all(c))[0], 200);
      assert.deepEqual(await acik(e.id), []);
    });
  }
});
