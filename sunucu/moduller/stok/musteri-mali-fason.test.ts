import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { MalKabulCevabi } from '#paylasilan/sozlesme/stok.ts';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';

// 5459: fason dönüşü operasyonun malzemesini düşürür; mal başka müşterininse dönüş yine yazılır ve söylenir. Veriler uydurmadır (ORN-).
describe('stok: fason dönüşünde müşterinin malı (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const t = fasonOrtami('stok_musteri_mali_fason');
  const { o, verildi, say, isKur, gidis, donus, donen } = t;
  let sira = 0;
  const firma = async (): Promise<number> => (await o().sahip.tek<{ id: number }>(
    "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [`ORN Müşteri ${String(sira += 1)}`, t.yonetici()]))!.id;

  for (const kimin of ['başka müşterinin', 'işin müşterisinin'] as const) test(`operasyonun malzemesi ${kimin} malıysa dönüş yazılır, ${kimin === 'başka müşterinin' ? 'bir kez uyarır' : 'uyarmaz'}`, async () => {
    const [a, b] = [await firma(), await firma()];
    const x = await isKur({ ikinciOp: 20 });
    const proje = (await o().sahip.tek<{ id: number }>('INSERT INTO projeler_proje (kod, ad, firma_id, olusturan_id) VALUES ($1, $1, $2, $3) RETURNING id',
      [`ORN.MF${String(sira)}`, kimin === 'başka müşterinin' ? b : a, t.yonetici()]))!.id;
    await o().sahip.sorgu('UPDATE uretim_emri SET proje_id = $2, siparis_satiri_id = NULL WHERE id = $1', [x.k.id, proje]);
    await o().sahip.sorgu(
      `UPDATE malzeme_katalog_karti SET sahip_firma_id = $2, kayit = jsonb_set(kayit, '{g}', COALESCE(kayit -> 'g', '{}'::jsonb) || '{"tedarik": ["Müşteri malzemesi"]}'::jsonb) WHERE no = $1`, [x.k.ikinci, a]);
    await verildi(x.k, '45');
    await say(x.k.id, 9);
    assert.equal(await gidis(x, 9), 0);
    await o().sahip.sorgu("UPDATE stok_bakiye SET konum_id = (SELECT id FROM stok_konum WHERE kod LIKE '%KABUL' LIMIT 1) WHERE malzeme_id = $1", [x.k.ikinci]);
    const c = await donus(x, 9);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(await donen(x), 9);
    const uyarilar = ((c.govde as unknown as MalKabulCevabi).uyarilar ?? []).filter((u) => /müşterinin/.test(u));
    assert.equal(uyarilar.length, kimin === 'başka müşterinin' ? 1 : 0, uyarilar.join(' | '));
    if (kimin === 'başka müşterinin') assert.match(uyarilar[0]!, /başka müşterinin işi/);
    const dusen = await o().sahip.tek<{ m: number }>("SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_hareketi WHERE malzeme_id = $1 AND cikis_nedeni = 'uretime_sarf'", [x.k.ikinci]);
    assert.equal(dusen!.m, 18, 'malzeme dönüşle düştü');
  });
});
