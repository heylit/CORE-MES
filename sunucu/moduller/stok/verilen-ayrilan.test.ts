// 5568: işe verilen ham malzemenin ayrılanı sayıma kadar o işte durur; lot akışı açıkken de kapalıykenki gibidir. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { type DalAdimi, type Dizi, ellePayiOrtami } from './elle-payi-ortak.test.ts';
import { emirAcildiYansit } from './servis/rezerve.ts';

interface Is extends Dizi { depo: number; parti: number }

describe('5568 verilen malzemenin ayrılanı (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const t = ellePayiOrtami('verilen_ayrilan');
  const sahip = (): ReturnType<typeof t.o>['sahip'] => t.o().sahip;
  const kimlik = async (sql: string, p: readonly unknown[] = []): Promise<number> => (await sahip().tek<{ id: number }>(sql, [...p]))!.id;
  const yonetici = (): number => t.kim('yonetici').id;
  // Depoda 6 ham malzeme durur, 6'sı işe ayrılmıştır; iş adedi 6, parça başına 1.
  const kur = async (lotlu: boolean, adimlar?: DalAdimi[]): Promise<Is> => {
    if (lotlu) await sahip().sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.uretim-lotu-akisi', 'true', $1) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [yonetici()]);
    else await sahip().sorgu("DELETE FROM ayar WHERE anahtar = 'stok.uretim-lotu-akisi'");
    const k = await t.kur({ adet: 6, birAdet: '1', stok: '0', ...(adimlar === undefined ? {} : { adimlar }) });
    const depo = await kimlik("INSERT INTO stok_konum (depo_id, kod, tur) SELECT min(id), $1, 'depo_zemini' FROM stok_depo RETURNING id::int", [`ORN-DEPO-${String(k.id)}`]);
    const parti = await kimlik('INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) VALUES ($1, $2, $3) RETURNING id::int', [k.ham, `ORN-LT-${String(k.id)}`, yonetici()]);
    await sahip().sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'serbest', 6, now())", [k.ham, depo, parti]);
    await t.tx((db) => emirAcildiYansit(db, { uretimEmriId: k.id, kisiId: yonetici(), stoktanRezerve: true }));
    return { ...k, depo, parti };
  };
  const ver = async (k: Is, miktar: number, lot = k.parti, kaynak = k.depo, malzemeId = k.ham): Promise<void> => {
    const g = await t.istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId, miktar: String(miktar), statuId: null, partiId: lot, kaynak: { konumId: kaynak }, hedef: { konumId: k.konum }, uretimEmriId: k.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const a = await t.istek('yonetici', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: String(miktar) });
    assert.equal(a.durum, 200, JSON.stringify(a.govde));
  };
  // İşin ham ve işlenmiş ayrılanı.
  const ayrilan = async (id: number, ham: number): Promise<{ ham: number; islenmis: number }> => (await sahip().tek<{ ham: number; islenmis: number }>(
    `SELECT COALESCE(sum(miktar) FILTER (WHERE statu_id IS NULL), 0)::float AS ham, COALESCE(sum(miktar) FILTER (WHERE statu_id IS NOT NULL), 0)::float AS islenmis
       FROM stok_rezerve WHERE uretim_emri_id = $1 AND malzeme_id = $2`, [id, ham]))!;
  // Aynı ham malzemeyi isteyen, "Stoktan rezerve et" ile açılan ikinci iş.
  const ikinciIs = async (ham: number): Promise<Dizi> => {
    const b = await t.kur({ adet: 6, birAdet: '1', stok: '0' });
    await sahip().sorgu('ALTER TABLE uretim_emirleri_is_emri_bileseni DISABLE TRIGGER USER');
    await sahip().sorgu('UPDATE uretim_emirleri_is_emri_bileseni c SET malzeme_no = $2 FROM uretim_emirleri_is_emri i WHERE i.id = c.is_emri_id AND i.uretim_emri_id = $1', [b.id, ham]);
    await sahip().sorgu('ALTER TABLE uretim_emirleri_is_emri_bileseni ENABLE TRIGGER USER');
    await t.tx((db) => emirAcildiYansit(db, { uretimEmriId: b.id, kisiId: yonetici(), stoktanRezerve: true }));
    return b;
  };
  for (const lotlu of [true, false]) {
    const ad = `(lot akışı ${lotlu ? 'açık' : 'kapalı'})`;
    test(`4'ü verilip 4 sayılınca depodaki 2 işin kalır, başka işe çıkmaz ${ad}`, async () => {
      const k = await kur(lotlu);
      await ver(k, 4);
      assert.deepEqual(await ayrilan(k.id, k.ham), { ham: 6, islenmis: 0 }, 'veriş');
      await t.basla(k.id, 10);
      await t.sayimYaz(k.id, 3);
      assert.deepEqual(await ayrilan(k.id, k.ham), { ham: 2, islenmis: 4 }, '4 sayıldı');
      const b = await t.kur({ adet: 6, birAdet: '1', stok: '0' });
      const c = await t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: k.ham, konumId: k.depo, partiId: k.parti, miktar: '2', cikisNedeni: 'uretime_sarf', uretimEmriId: b.id });
      assert.equal(c.durum, 400, JSON.stringify(c.govde));
      await ver(k, 2);
      await t.sayimYaz(k.id, 2);
      assert.deepEqual(await ayrilan(k.id, k.ham), { ham: 0, islenmis: 6 }, '6 sayıldı');
      await t.sayimYaz(k.id, -2);
      assert.deepEqual(await ayrilan(k.id, k.ham), { ham: 2, islenmis: 4 }, '2 azaltıldı');
    });
    test(`işin istasyonundaki malzeme yeni açılan işe ayrılmaz ${ad}`, async () => {
      const k = await kur(lotlu);
      await ver(k, 6);
      const b = await ikinciIs(k.ham);
      assert.deepEqual(await ayrilan(b.id, k.ham), { ham: 0, islenmis: 0 }, 'yeni iş');
      assert.deepEqual(await ayrilan(k.id, k.ham), { ham: 6, islenmis: 0 }, 'ilk iş');
    });
  }
  for (const lotlu of [true, false]) {
    const ad = `(lot akışı ${lotlu ? 'açık' : 'kapalı'})`;
    test(`tek operasyonlu işte de ayrılan sayılan kadar düşer, azaltınca döner ${ad}`, async () => {
      const k = await kur(lotlu, [{ op: 10, ham: '1' }]), kalan = async (): Promise<number> => (await ayrilan(k.id, k.ham)).ham;
      await ver(k, 6);
      assert.equal(await kalan(), 6, 'veriş');
      await t.basla(k.id, 10);
      await t.sayimYaz(k.id, 3);
      assert.equal(await kalan(), 2, '4 sayıldı');
      await t.sayimYaz(k.id, 2);
      assert.equal(await kalan(), 0, '6 sayıldı');
      await t.sayimYaz(k.id, -2);
      assert.equal(await kalan(), 2, '2 azaltıldı');
      await t.sayimYaz(k.id, 2);
      await t.bitir(k.id);
      assert.equal(await kalan(), 0, 'bitti');
    });
    test(`ikinci operasyonda giren malzemenin ayrılanı o operasyonda sayılan kadar düşer ${ad}`, async () => {
      const k = await kur(lotlu, [{ op: 10, ham: '1' }, { op: 20, ikinci: '1' }, { op: 30 }]), kalan = async (): Promise<number> => (await ayrilan(k.id, k.ikinci)).ham;
      // İkinci malzeme istasyonda değil depoda, kendi lotundadır.
      await sahip().sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1', [k.ikinci]);
      const lot = await kimlik('INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) VALUES ($1, $2, $3) RETURNING id::int', [k.ikinci, `ORN-L2-${String(k.id)}`, yonetici()]);
      await sahip().sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'serbest', 6, now())", [k.ikinci, k.depo, lot]);
      await sahip().sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 6) ON CONFLICT DO NOTHING', [k.ikinci, k.id]);
      await ver(k, 6);
      await ver(k, 4, lot, k.depo, k.ikinci);
      await t.say(k.id, 6, 0, 10);
      assert.equal(await kalan(), 6, 'ilk operasyon ikinci malzemeye dokunmaz');
      await t.basla(k.id, 20);
      await t.sayimYaz(k.id, 3);
      assert.equal(await kalan(), 2, '4 sayıldı');
      await ver(k, 2, lot, k.depo, k.ikinci);
      await t.sayimYaz(k.id, 2);
      assert.equal(await kalan(), 0, '6 sayıldı');
    });
  }
  test('hazırlık listesinden doğan lotun ayrılanı da sayılınca düşer (lot akışı açık)', async () => {
    const k = await kur(true);
    const hazirlik = await kimlik("INSERT INTO stok_konum (depo_id, kod, tur) SELECT min(id), $1, 'depo_zemini' FROM stok_depo RETURNING id::int", [`ORN-HAZ-${String(k.id)}`]);
    const olur = async <T>(yol: string, govde: unknown): Promise<T> => {
      const c = await t.istek<T>('yonetici', 'POST', yol, govde);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde;
    };
    const { istek } = await olur<{ istek: { id: number } }>('/stok/malzeme-istekleri/ac', { malzemeId: k.ham, miktar: '6', istasyonId: t.istasyon(), uretimEmriId: k.id, not: null, kaynakKimligi: randomUUID() });
    const liste = await olur<{ toplama: { id: number; surum: number }; adimlar: { id: number }[] }>('/stok/toplamalar', { ad: 'ORN hazirlik', kalemler: [], istekIdler: [istek.id], hedef: { konumId: hazirlik } });
    const yol = `/stok/toplamalar/${String(liste.toplama.id)}`;
    const toplandi = await olur<{ toplama: { surum: number } }>(`${yol}/adimlar/${String(liste.adimlar[0]!.id)}/topla`, { surum: liste.toplama.surum });
    await olur(`${yol}/kapat`, { surum: toplandi.toplama.surum, durum: 'bitti' });
    const lot = await kimlik("SELECT parti_id::int AS id FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND miktar = 6", [k.ham, hazirlik]);
    assert.notEqual(lot, k.parti, 'işin lotu doğdu');
    assert.deepEqual(await ayrilan(k.id, k.ham), { ham: 6, islenmis: 0 }, 'hazırlandı');
    await ver(k, 6, lot, hazirlik);
    await t.basla(k.id, 10);
    await t.sayimYaz(k.id, 3);
    assert.deepEqual(await ayrilan(k.id, k.ham), { ham: 2, islenmis: 4 }, '4 sayıldı');
  });
});
