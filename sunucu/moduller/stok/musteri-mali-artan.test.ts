import { describe, test } from 'node:test';
import { artanOrtami } from './artan-ortak.test.ts';

// 5459: müşterinin gönderdiği malzemeden artan işlenmiş parça da o müşterinindir. Veriler uydurmadır (ORN-).
describe('stok: müşterinin malından artan parça başka işe geçmez (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { artanli, istek, kisiler, o, olur, reddedildi, statu, ver, yer } = artanOrtami('stok_musteri_artan');
  let sira = 0;
  const musteri = async (...emirler: number[]): Promise<number> => {
    sira += 1;
    const f = (await o().sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [`ORN Müşteri ${String(sira)}`, kisiler.get('yonetici')]))!.id;
    const p = (await o().sahip.tek<{ id: number }>('INSERT INTO projeler_proje (kod, ad, firma_id, olusturan_id) VALUES ($1, $1, $2, $3) RETURNING id', [`ORN.MA${String(sira)}`, f, kisiler.get('yonetici')]))!.id;
    await o().sahip.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
    await o().sahip.sorgu('UPDATE uretim_emri SET proje_id = $2 WHERE id = ANY($1::int[])', [emirler, p]);
    await o().sahip.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
    return f;
  };
  const sahibi = (f: number) => o().sahip.sorgu(
    `UPDATE malzeme_katalog_karti SET sahip_firma_id = $2, kayit = jsonb_set(kayit, '{g}', '{"tedarik": ["Müşteri malzemesi"]}') WHERE no = $1`, [yer.hm, f]);

  test('bitmiş A işinin artanı B müşterisinin işine verilmez ve ayrılmaz; aynı müşterinin işine verilir', async () => {
    const { a, b, ist, l1 } = await artanli();
    const firmaA = await musteri(a.id);
    await musteri(b.id);
    await sahibi(firmaA);
    await reddedildi(ver(a.id, b.id, 1, { konum: ist.konum, parti: l1 }), 409, /başka müşterinin işi/);
    await reddedildi(istek('yonetici', 'POST', '/stok/rezerve-et', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: b.id, miktar: '1' }), 409, /başka müşterinin işi/);
    await sahibi(await musteri(a.id, b.id));
    await olur(ver(a.id, b.id, 1, { konum: ist.konum, parti: l1 }));
  });
});
