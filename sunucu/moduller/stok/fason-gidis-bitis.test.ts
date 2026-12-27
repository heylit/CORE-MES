import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { emirDurumlari } from '../uretim-emirleri/disari.ts';
import { kararEksisiOrtami } from './karar-eksisi-ortak.test.ts';

// 5273: gidiş kalite kararından sonra düzeltilip dışarıda parça kalmayınca fason adımı kendiliğinden biter. Veriler uydurmadır.
describe('stok: gidişi karardan sonra düzeltilen fason adımı biter (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const s = kararEksisiOrtami('stok_gidis_bitis');
  const { alindi, basla, bitir, denge, dondu, emirAc, fasonFirma, girisKarari, gonder, isEmriNo, istek, o, olur, op10, say, surumu, yeniFreze } = s;
  beforeEach(yeniFreze);
  type Emir = Awaited<ReturnType<typeof emirAc>>;
  const gidis = async (kol: number, adet: number) => {
    const g = await olur(istek<{ tasinamayan: number | null }>('yonetici', 'POST', `/adimli-emirler/${String(kol)}/is-emirleri/${String(await isEmriNo(kol, 20))}/fason-gidis`, { adet, engelOnayi: true }));
    assert.equal(g.tasinamayan, 0);
  };
  const gidisDuzelt = async (kol: number, dogruAdet: number) => {
    const ie = await isEmriNo(kol, 20);
    const h = await s.ekle("SELECT id FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis' AND ters_hareket_id IS NULL ORDER BY id DESC LIMIT 1", [ie]);
    return istek('yonetici', 'POST', `/adimli-emirler/${String(kol)}/is-emirleri/${String(ie)}/fason-gidis/${String(h)}/duzelt`, { dogruAdet, gerekce: 'Deneme düzeltme' });
  };
  const kur = async (adet = 10): Promise<Emir> => {
    const e = await emirAc(adet);
    await op10(e, adet);
    await alindi(await gonder(e, adet), adet);
    return e;
  };
  const dagit = async (e: Emir, adetler: [number, number]): Promise<[number, number]> => {
    const [p1, p2] = (await olur(istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum: await surumu(e.id), partiler: adetler.map((adet) => ({ adet })) }))).altEmirIdleri as [number, number];
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = $2, makine_id = NULL, istasyon_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL WHERE uretim_emri_id = $1 AND op_no = 20', [p2, await fasonFirma()]);
    return [p1, p2];
  };
  // [fason adımının durumu, sağlamı, kalitenin kabulü].
  const fason = async (kol: number): Promise<[string, number | null, number | null]> => {
    const r = await o().sahip.tek<{ durum: string; saglam_adet: number | null; gkk_kabul_adet: number | null }>('SELECT durum, saglam_adet, gkk_kabul_adet FROM uretim_emirleri_is_emri WHERE id = $1', [await isEmriNo(kol, 20)]);
    return [r!.durum, r!.saglam_adet, r!.gkk_kabul_adet];
  };
  const duzelt = async (kol: number, dogru: number): Promise<string[]> => {
    const r = await gidisDuzelt(kol, dogru);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    return (r.govde as { uyarilar: string[] }).uyarilar;
  };
  // Beş adetlik partiden fasona yanlışlıkla dokuz yazılır.
  const parti = async (): Promise<number> => { const [, p2] = await dagit(await kur(), [5, 5]); await gidis(p2, 9); return p2; };
  const isBiter = async (kol: number, adet: number): Promise<void> => {
    await basla(kol); await say(kol, adet); await bitir(kol);
    assert.equal((await emirDurumlari(o().vt, [kol])).get(kol), 'bitti');
  };

  test('karar, sonra düzeltme: adım biter, sonraki adım yapılır; ters sırayla aynı sonuç', async () => {
    const sonuclar = [];
    for (const sira of ['karar', 'duzeltme'] as const) {
      await yeniFreze();
      const p = await parti();
      await dondu(p, 7);
      if (sira === 'duzeltme') await duzelt(p, 7);
      await girisKarari(p, { serbest: 7 });
      if (sira === 'karar') { assert.equal((await fason(p))[0] === 'tamam', false); assert.deepEqual(await duzelt(p, 7), []); }
      assert.deepEqual(await fason(p), ['tamam', 7, 7], sira);
      await isBiter(p, 7);
      sonuclar.push((await denge()).toplam);
    }
    assert.deepEqual(sonuclar[0], sonuclar[1]);
  });
  test('dışarıda parça kaldıkça adım açık durur, son parça da düşülünce biter', async () => {
    const p = await parti();
    await dondu(p, 7);
    await girisKarari(p, { serbest: 7 });
    await duzelt(p, 8);
    assert.notEqual((await fason(p))[0], 'tamam');
    await duzelt(p, 7);
    assert.deepEqual(await fason(p), ['tamam', 7, 7]);
  });
  test('karar bekleyen parça varken adım bitmez, son kararla biter; reddedilen sağlam sayılmaz', async () => {
    const p = await parti();
    await dondu(p, 7);
    await girisKarari(p, { serbest: 4 });
    await duzelt(p, 7);
    const [durum, , kabul] = await fason(p);
    assert.deepEqual([durum === 'tamam', kabul], [false, 4]);
    await girisKarari(p, { serbest: 1, red: 2 });
    assert.deepEqual(await fason(p), ['tamam', 5, 5]);
    const q = await parti();
    await dondu(q, 7);
    await girisKarari(q, { serbest: 5, red: 2 });
    await duzelt(q, 7);
    assert.deepEqual(await fason(q), ['tamam', 5, 5]);
  });
  test('parça dönmeden düzeltilen gidişte kabul adedi yazılmaz, adım açık kalır', async () => {
    const p = await parti();
    await duzelt(p, 7);
    const [durum, , kabul] = await fason(p);
    assert.deepEqual([durum === 'tamam', kabul], [false, null]);
  });
  test('adımın bitişi reddedilirse düzeltme yazılır, adım açık kalır ve nedeni söylenir', async () => {
    const p = await parti();
    await dondu(p, 7);
    await girisKarari(p, { serbest: 7 });
    const ie = String(await isEmriNo(p, 20));
    await o().sahip.sorgu(`CREATE FUNCTION deneme_bitis_reddi() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN
      IF NEW.id = ${ie} AND NEW.durum = 'tamam' THEN RAISE EXCEPTION 'deneme' USING ERRCODE = 'check_violation'; END IF; RETURN NEW; END $f$`);
    await o().sahip.sorgu('CREATE TRIGGER deneme_bitis_reddi BEFORE UPDATE ON uretim_emirleri_is_emri FOR EACH ROW EXECUTE FUNCTION deneme_bitis_reddi()');
    try {
      const uyarilar = await duzelt(p, 7);
      assert.equal(uyarilar.length, 1);
      assert.match(uyarilar[0]!, /^Fason adımı açık kaldı: /);
      assert.notEqual((await fason(p))[0], 'tamam');
    } finally {
      await o().sahip.sorgu('DROP TRIGGER deneme_bitis_reddi ON uretim_emirleri_is_emri');
      await o().sahip.sorgu('DROP FUNCTION deneme_bitis_reddi()');
    }
    await olur(istek('yonetici', 'POST', `/adimli-emirler/${String(p)}/is-emirleri/${ie}/fason-tamamla`));
    assert.deepEqual(await fason(p), ['tamam', 7, 7]);
  });
});
