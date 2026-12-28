import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { smartesHareketi, smartesSayimi } from '../uretim-emirleri/disari.ts';
import { kararBekleyenOrtami } from './karar-bekleyen-ortak.test.ts';

const BASLAMAZ = /2 parça kalite kararı bekliyor; karar gelmeden OP 20 başlamaz/;
const SAYILMAZ = /2 parça kalite kararı bekliyor; karar gelmeden OP 20 sayılmaz/;
describe('5458 öteki giriş yolları: SmartES, çevrimdışı terminal, üretim girişi (gerçek PostgreSQL)', () => {
  const t = kararBekleyenOrtami('stok_karar_bekleyen_kanal');
  const { o, kim, yolla } = t;
  const reworkuBitir = async (kol: number) => { const r = await t.adim(kol, (a) => a.op === 16); await t.makineliBaslat(kol, r.id); await t.sayAdim(kol, r.id, 2); await t.bitirAdim(kol, r.id); };

  test('K12: SmartES hareketi ve sayımı reddedilir, aynı kayıtlar karardan sonra bir kez yazılır', async () => {
    const { k, h, tekrar } = await t.kismi();
    const baslat = () => yolla((db) => smartesHareketi(db, t.yonetici(), h.kol, tekrar.id, { tur: 'baslat', an: new Date().toISOString() }, 991)); // saat-serbest: hareket sunucu saatiyle aynı ana yazılır, takvim değeri ölçülmez
    const say = () => yolla((db) => smartesSayimi(db, t.yonetici(), h.kol, { tur: 'saglam', adet: 2 }, { onayKimligi: 992, isEmriId: tekrar.id }));
    await t.reddeder(k, baslat, BASLAMAZ);
    await t.eskiden(h, baslat);
    await t.reddeder(k, say, SAYILMAZ);
    await t.karar(h, 'rework');
    await reworkuBitir(h.kol);
    await say();
    await assert.rejects(say);
    await t.sonunaKadar(h.kol, 2);
    await t.sonunaKadar(k.id, 9);
    await t.bitti(k, 9);
  });

  test('K22: çevrimdışı terminalin karardan önceki saatle gelen başlatması karardan önce reddedilir, rework kararından sonra yazılır', async () => {
    const { k, h, tekrar } = await t.kismi();
    const an = Date.now();
    await t.reddeder(k, () => t.terminaldenBaslat(tekrar.id, an), BASLAMAZ);
    await t.karar(h, 'rework');
    const c = await t.terminaldenBaslat(tekrar.id, an);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal((await t.adim(h.kol, (a) => a.id === tekrar.id)).durum, 'calisiyor');
  });

  test('K24: üretim girişi tablosunda yalnız kararı bekleyen satır reddedilir, ana işin satırı yazılır', async () => {
    const { k, h, tekrar } = await t.kismi();
    const sonraki = await t.adim(k.id, (a) => a.op === 30);
    const gir = async (e: number, isEmriId: number, saglam: number) => {
      const makineId = (await o().sahip.tek<{ m: number | null }>('SELECT makine_id AS m FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriId]))!.m;
      return t.istek<{ mesaj?: string }>('yonetici', 'POST', `/adimli-emirler/${e}/elle-hareket`, {
        isEmriId, baslangic: null, bitis: null, saglam, hurda: 0, hurdaNedeniId: null, operatorId: kim('operator').id, makineId, not: null, engelOnayi: true,
      });
    };
    await t.reddeder(k, () => gir(h.kol, tekrar.id, 2), /2 parça kalite kararı bekliyor; karar gelmeden OP 20/);
    const c = await gir(k.id, sonraki.id, 7);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(await t.urun(k), 7);
  });

  test('üretim girişindeki düzeltme sayımı azaltır, artırmaz', async () => {
    const { k, h, tekrar } = await t.kismi();
    await t.eskiden(h, async () => { await t.makineliBaslat(h.kol, tekrar.id); await t.sayAdim(h.kol, tekrar.id, 1); });
    const sayimId = (await o().sahip.tek<{ id: number }>("SELECT id FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'saglam' ORDER BY id DESC LIMIT 1", [tekrar.id]))!.id;
    const duzelt = (adet: number) => t.istek<{ mesaj?: string }>('yonetici', 'POST', `/adimli-emirler/${h.kol}/elle-duzeltme`, { sayimId, adet, hurdaNedeniId: null, neden: 'ORN düzeltme' });
    await t.reddeder(k, () => duzelt(2), SAYILMAZ);
    const c = await duzelt(0);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.karar(h, 'hurda');
    await t.bitirAdim(h.kol, tekrar.id);
    await t.sonunaKadar(k.id, 7);
    await t.bitti(k, 7);
  });
});
