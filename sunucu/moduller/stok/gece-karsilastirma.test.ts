import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db, Veritabani } from '#cekirdek/db.ts';
import { defterFarklariCevabi, isKutusuCevabi, type IsStokKarsilastirmasi } from '#paylasilan/sozlesme/stok.ts';
import type { DalAdimi, Dizi } from './elle-payi-ortak.test.ts';
import { aileleriKarsilastir, geceIsKarsilastirmasi, isStokFarkSayisi, isStokKarsilastirmasi, type AileSonucu } from './gece-karsilastirma.ts';
import { karsilastirilacakKokler } from '../uretim-emirleri/disari.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5202: gece karşılaştırması gerçek sayımın yazdığı stok üzerinde. Boş alarm ölçüsü durum-uretici.test.ts'tedir. Veriler uydurmadır.
describe('5202 gece iş ve stok karşılaştırması (gerçek PostgreSQL)', () => {
  const { o, istek, kur, verildi, dagit, basla, sayimYaz, bitir, say, stok, surum, toplam, yonetici, karar, kalaniSay, hataliylaKolsuz } = hataliElleOrtami('stok_gece_karsilastirma');
  const bak = async (...idler: number[]): Promise<AileSonucu[]> => o().vt.okumaTx((db) => aileleriKarsilastir(db, idler));
  const farklar = async (id: number) => (await bak(id))[0]!.farklar.map((f) => [f.malzemeId, f.statuId, Number(f.gereken) / 1000, Number(f.yazilan) / 1000, f.sonradanSayildi]);
  const tetiksiz = (sql: string, p: unknown[]): Promise<void> => o().sahip.tx(async (db) => {
    await db.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER stok_hareketi_degismez');
    await db.sorgu(sql, p);
    await db.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER stok_hareketi_degismez');
  });
  // Hammaddeyi ilk adımın çıktısına çeviren tek hareket: miktarı bozulunca iki yer birden ayrışır.
  const hamHareketi = async (k: Dizi, ek: string): Promise<void> => tetiksiz(
    `UPDATE stok_hareketi SET ${ek} WHERE id = (SELECT max(id) FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND kaynak_statu_id IS NULL AND geri_alinan_id IS NULL)`, [k.id, k.ham]);
  // Adımın hâli ilk sayımında açılır.
  const halleri = async (malzemeId: number): Promise<number[]> => (await o().sahip.sorgu<{ s: number }>(
    'SELECT DISTINCT hedef_statu_id AS s FROM stok_hareketi WHERE malzeme_id = $1 AND hedef_statu_id IS NOT NULL ORDER BY 1', [malzemeId])).map((x) => x.s);
  const ayar = (deger: boolean) => o().sahip.sorgu(
    `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.gece-is-karsilastirmasi', $1, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [JSON.stringify(deger), yonetici()]);
  const uc = async (): Promise<IsStokKarsilastirmasi | null> => {
    const c = await istek('yonetici', 'GET', '/stok/defter-farklari');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return defterFarklariCevabi.parse(c.govde).isler;
  };
  const sayac = async (kim = 'yonetici'): Promise<number | null> => isKutusuCevabi.parse((await istek(kim, 'GET', '/stok/is-kutusu')).govde).isStokFarki ?? null;

  test('uç ve sayaç: ayar kapalı, hesap yok, güncel, eski ve yarıda kalan hesap ayrı görünür', async () => {
    const bozuk = await kur(), saglam = await kur(), adsiz = await kur();
    for (const k of [bozuk, saglam, adsiz]) await say(k.id, 9);
    await hamHareketi(bozuk, 'miktar = miktar + 5');
    // Sayı olmayan bileşen miktarı yalnız bu işin hesabını düşürür.
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri_bileseni SET miktar = 'NaN' WHERE is_emri_id IN (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)", [adsiz.id]);

    assert.equal(await uc(), null, 'ayar kapalı doğar');
    assert.deepEqual(await geceIsKarsilastirmasi(o().vt).then((x) => x !== undefined), true, 'kapalıyken tur bekler');
    assert.equal(await sayac(), null);

    await ayar(true);
    assert.deepEqual(await uc(), { zaman: null, guncel: false, bakilan: 0, farkSayisi: 0, farklar: [], hesaplanamayanSayisi: 0, hesaplanamayanlar: [] });
    assert.equal(await sayac(), null, 'hesap yokken sıfır uydurulmaz');

    assert.equal(await geceIsKarsilastirmasi(o().vt), undefined);
    const ilk = (await uc())!;
    assert.deepEqual([ilk.guncel, ilk.bakilan, ilk.farkSayisi, ilk.hesaplanamayanlar.map((x) => [x.emirId, x.neden])], [true, 3, 2, [[adsiz.id, 'hata']]]);
    assert.deepEqual(ilk.farklar.map((f) => [f.emirId, f.malzemeId, f.yer, f.gereken, f.yazilan, f.fark, f.sonradanSayildi]), [[bozuk.id, bozuk.ham, 'girdi', '-45', '-50', '-5', false], [bozuk.id, bozuk.ham, 'hal', '45', '50', '5', false]]);
    assert.equal(await sayac(), 2);
    assert.equal((await istek('planlama', 'GET', '/stok/defter-farklari')).durum, 403);
    assert.equal(await sayac('planlama'), null);

    // Aynı gece ikinci tur hesaplamaz; ertesi gece günü yeniden hesaplar.
    await hamHareketi(bozuk, 'miktar = miktar - 5');
    await geceIsKarsilastirmasi(o().vt);
    assert.equal((await uc())!.farkSayisi, 2);
    await geceIsKarsilastirmasi(o().vt, 2 - 24);
    const ertesi = await o().vt.okumaTx((db) => isStokKarsilastirmasi(db, 2 - 24));
    assert.deepEqual([ertesi?.guncel, ertesi?.farkSayisi], [true, 0]);

    // Sorgu hatası turu düşürür: yarım liste yazılmaz, son tam sonuç eski diye kalır.
    await hamHareketi(bozuk, 'miktar = miktar + 5');
    await o().sahip.sorgu('ALTER TABLE uretim_sayimi RENAME TO uretim_sayimi_yok');
    try { await assert.rejects(geceIsKarsilastirmasi(o().vt, 2 - 48)); } finally { await o().sahip.sorgu('ALTER TABLE uretim_sayimi_yok RENAME TO uretim_sayimi'); }
    const eski = await o().vt.okumaTx((db) => isStokKarsilastirmasi(db, 2 - 48));
    assert.deepEqual([eski?.guncel, eski?.zaman, eski?.farkSayisi], [false, ertesi?.zaman, 0]);

    // Kapatılınca bellekteki sonuç gösterilmez; yeniden açılınca hesap baştan yapılır.
    await ayar(false);
    assert.deepEqual([await uc(), await sayac(), await o().vt.okumaTx(isStokFarkSayisi)], [null, null, null]);
    await geceIsKarsilastirmasi(o().vt);
    await ayar(true);
    assert.equal((await uc())!.zaman, null);
    await geceIsKarsilastirmasi(o().vt);
    assert.equal((await uc())!.farkSayisi, 2);
  });

  test('bozulan hareket iki yönde, işi, yeri ve miktarıyla çıkar; geri alınınca satır kalkar', async () => {
    const k = await kur();
    await say(k.id, 9); await say(k.id, 4);
    const [s10, s20] = await halleri(k.ham) as [number, number];
    assert.deepEqual(await farklar(k.id), []);
    for (const [ek, fark] of [['miktar = miktar + 5', -5], ['miktar = miktar - 5', 5]] as const) {
      const once = (await bak(k.id))[0]!.farklar.length;
      await hamHareketi(k, ek);
      assert.deepEqual([once, await farklar(k.id)], [0, [[k.ham, null, -45, -45 + fark, false], [k.ham, s10, 25, 25 - fark, false]]]);
      await hamHareketi(k, fark < 0 ? 'miktar = miktar - 5' : 'miktar = miktar + 5');
    }
    // OP 20 kendi yarı mamulü yerine hammaddeden düşülmüş.
    await tetiksiz('UPDATE stok_hareketi SET kaynak_statu_id = NULL WHERE uretim_emri_id = $1 AND kaynak_statu_id = $2 AND hedef_statu_id = $3', [k.id, s10, s20]);
    assert.deepEqual(await farklar(k.id), [[k.ham, null, -45, -65, false], [k.ham, s10, 25, 45, false]]);
  });

  test('tanınmayan hareketi olan iş "fark yok" değil "hesaplanamadı" olur; öteki iş hesaplanır', async () => {
    const k = await kur(), l = await kur();
    await say(k.id, 9); await say(l.id, 9);
    await hamHareketi(k, "aciklama = 'Yeni bir yol'");
    assert.deepEqual((await bak(k.id, l.id)).map((x) => [x.kokId, x.neden, x.farklar.length]), [[k.id, 'taninmayan-hareket', 0], [l.id, null, 0]]);
    // Firmada reddedilip işlenmeden dönen parça hâl değiştirmez, dönüş adedinde görünür.
    await tetiksiz("UPDATE stok_hareketi SET aciklama = 'Fason dönüşü · deneme', kaynak_kalite_durumu = 'red' WHERE uretim_emri_id = $1 AND kaynak_statu_id = hedef_statu_id", [l.id]);
    assert.equal((await bak(l.id))[0]!.neden, 'fason-red');
  });

  // Hesabın bilmediği iş türleri: her biri nedeniyle dışarıda kalır, boş fark göstermez.
  test('sınırlı sayım, alt parça ve çarpanlı kol hesaplanmaz', async () => {
    const k = await kur(), l = await kur(), m = await kur();
    for (const x of [k, l, m]) await say(x.id, 9);
    const [kol] = await dagit(m.id, [5, 4]) as [number, number];
    assert.deepEqual((await bak(k.id, l.id, m.id)).map((x) => x.neden), [null, null, null]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET stoga_yansiyan = 9 WHERE uretim_emri_id = $1 AND op_no = 10', [k.id]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET dugum = '0.1', dugum_malzeme_id = $2, kaynak_op_no = 10, birim_carpani = 1 WHERE uretim_emri_id = $1 AND op_no = 10", [l.id, l.ham]);
    await o().sahip.sorgu('UPDATE uretim_emri SET parca_emir_id = $2, parca_carpani = 2 WHERE id = $1', [kol, m.id]);
    assert.deepEqual((await bak(k.id, l.id, m.id)).map((x) => [x.neden, x.farklar]), [['sinirli-sayim', []], ['alt-parca', []], ['carpanli', []]]);
  });
  test('kapsam: açık iş ve son 30 günde biten; partisi yeni biten eski iş de girer', async () => {
    const acik = await kur(), biten = await kur(), bolunen = await kur();
    for (let i = 0; i < 3; i += 1) await say(biten.id, 9);
    const [a, b] = await dagit(bolunen.id, [5, 4]) as [number, number];
    for (const [e, n] of [[a, 5], [b, 4]] as const) for (let i = 0; i < 3; i += 1) await say(e, n);
    const kapsamda = async (): Promise<boolean[]> => { const l = new Set((await o().vt.okumaTx((db) => karsilastirilacakKokler(db, 30))).map((x) => x.id)); return [acik.id, biten.id, bolunen.id].map((id) => l.has(id)); };
    const bitis = (id: number, gun: number) => o().sahip.sorgu('UPDATE uretim_emri SET bitis = now() - make_interval(days => $2) WHERE id = $1', [id, gun]);
    assert.deepEqual(await kapsamda(), [true, true, true]);
    for (const id of [biten.id, bolunen.id, a]) await bitis(id, 31);
    assert.deepEqual(await kapsamda(), [true, false, true]);
    await bitis(b, 31); await bitis(biten.id, 29);
    assert.deepEqual(await kapsamda(), [true, true, false]);
  });

  test('işe sonradan eklenen adım rotadadır; iptal edilen partinin geri alınan elle malzemesi hesaplanamaz', async () => {
    const l = await kur();
    const m = (await o().sahip.tek<{ makine: number; tip: number }>('SELECT makine_id AS makine, operasyon_tipi_id AS tip FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [l.id]))!;
    await say(l.id, 9);
    const c = await istek('planlama', 'POST', `/adimli-emirler/${String(l.id)}/ek-adim`, {
      surum: await surum(l.id), oncekiOpNo: 30, opNo: 35, tur: 'ek', ad: 'Ek adım', operasyonTipiId: m.tip, kaynak: { tur: 'makine', id: m.makine }, ayarSuresiDk: '1', birimSureDk: '1', terminGun: null,
    });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    for (let i = 0; i < 2; i += 1) await say(l.id, 9);
    assert.deepEqual((await bak(l.id)).map((x) => [x.neden, x.farklar]), [[null, []]], 'ek adım sayılmadan');
    await say(l.id, 9);
    assert.deepEqual((await bak(l.id)).map((x) => [x.neden, x.farklar]), [[null, []]], 'ek adım sayılınca');

    const y = await kur(), h = await verildi(y, '45');
    await say(y.id, 9);
    const [, b] = await dagit(y.id, [5, 4]) as [number, number];
    const iptal = await istek('yonetici', 'POST', `/adimli-emirler/${String(b)}/iptal`, { surum: await surum(b) });
    assert.equal(iptal.durum, 200, JSON.stringify(iptal.govde));
    assert.equal((await bak(y.id))[0]!.neden, null);
    const d = await istek('yonetici', 'POST', `/stok/hareketler/${String(h)}/akis-duzelt`, { eylem: 'miktar', miktar: '25', neden: 'ORN düzeltme' });
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.equal((await bak(y.id))[0]!.neden, 'taninmayan-hareket');
  });

  test('farkı sonradan sayılan yer işaretlenir ve sayaçtan düşer, listede kalır', async () => {
    const k = await kur({ stok: '60' });
    await say(k.id, 9);
    await hamHareketi(k, 'miktar = miktar + 5');
    const [s10] = await halleri(k.ham);
    const satirlar = [[k.ham, null, -45, -50, false], [k.ham, s10, 45, 50, false]];
    assert.deepEqual(await farklar(k.id), satirlar);
    // Eşik altındaki fark onaya gitmeden stoğa yazılır.
    await o().sahip.sorgu('UPDATE stok_depo SET sayim_esik_yuzde = 100');
    // İşin uğramadığı konumdaki sayım aynı hammaddenin olsa da bu farkı kapatmaz.
    const uzak = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT depo_id, 'ORN-UZAK', 'depo_zemini' FROM stok_konum WHERE id = $1 RETURNING id", [k.konum]))!.id;
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'serbest', 4, now())", [k.ham, uzak]);
    const u = await istek('yonetici', 'POST', '/stok/sayim', { konumId: uzak, satirlar: [{ malzemeId: k.ham, partiId: null, beklenenMiktar: '4', sayilanMiktar: '5' }] });
    assert.equal(u.durum, 200, JSON.stringify(u.govde));
    assert.equal(await toplam(k.ham), 65);
    assert.deepEqual(await farklar(k.id), satirlar);
    const c = await istek('yonetici', 'POST', '/stok/sayim', { konumId: k.konum, satirlar: [{ malzemeId: k.ham, partiId: null, beklenenMiktar: '15', sayilanMiktar: '10' }, { malzemeId: k.ham, partiId: null, statuId: s10, beklenenMiktar: '45', sayilanMiktar: '45' }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal((await stok(k.ham))['null'], 15);
    assert.deepEqual(await farklar(k.id), [[k.ham, null, -45, -50, true], [k.ham, s10, 45, 50, false]]);
  });

  test('elle verilen malzemeli bölünmüş iş aile olarak toplanır; biten işte artan pay kalmaz', async () => {
    const k = await kur();
    await verildi(k, '10');
    await say(k.id, 9);
    const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
    await say(a, 5); await say(b, 4); await say(b, 4);
    assert.deepEqual(await farklar(k.id), []);
    await say(a, 5);
    assert.equal(await toplam(k.ham), 0);
    assert.deepEqual((await bak(k.id)).map((x) => [x.neden, x.farklar]), [[null, []]]);
  });

  // Bütün parça ayrılınca ürünün zincirinde adımın yerinde tekrar adımı durur.
  const DALLI: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'A', oncul: [10] }, { op: 40, dal: 'B', oncul: [], ikinci: '2' }, { op: 60, oncul: [20, 40] }];
  for (const [yer, once] of [['dal başında', 0], ['dalın ikinci adımında', 1]] as const) test(`dallı işte bütün parça ${yer} rework'e gider; her ara durumda hesap tutar`, async () => {
    const k = await kur({ adimlar: DALLI });
    if (once > 0) await say(k.id, 9);
    const h = await hataliylaKolsuz(k.id);
    assert.deepEqual((await bak(k.id)).map((x) => [x.neden, x.farklar]), [[null, []]], 'karar beklerken');
    await karar(h, 'rework');
    for (let i = 0; i < 2; i += 1) { await say(k.id, 9); assert.deepEqual((await bak(k.id)).map((x) => [x.neden, x.farklar]), [[null, []]], `rework ${i + 1}`); }
    await kalaniSay(k.id, 9);
    assert.deepEqual((await bak(k.id)).map((x) => [x.neden, x.farklar]), [[null, []]], 'bitti');
    assert.deepEqual([await toplam(k.ham), await toplam(k.ikinci)], [0, 0]);
  });

  test('hesap sürerken yazılan sayım fark göstermez; hesap hiçbir tabloyu değiştirmez ve değiştiremez', async () => {
    const k = await kur();
    await basla(k.id);
    const ozet = async (): Promise<unknown> => o().sahip.sorgu(`SELECT relname, n FROM (SELECT c.relname, (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) || md5(COALESCE(string_agg(t::text, ''|'' ORDER BY t::text), '''')) AS n FROM %I.%I t', s.nspname, c.relname), false, true, '')))[1]::text AS n
      FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace WHERE c.relkind = 'r' AND s.nspname = current_schema()) x ORDER BY 1`);
    await ayar(true);
    const once = await ozet();
    let araya = 0;
    const vt: Pick<Veritabani, 'okumaTx'> = { okumaTx: (is) => o().vt.okumaTx((db) => is({
      ...db,
      sorgu: async <T>(sql: string, p?: readonly unknown[]) => { if (sql.includes('FROM stok_hareketi') && araya++ === 0) await sayimYaz(k.id, 3); return db.sorgu<T>(sql, p); },
    } as Db)) };
    await geceIsKarsilastirmasi(vt, 2 - 72);
    const l = await o().vt.okumaTx((db) => isStokKarsilastirmasi(db, 2 - 72));
    assert.deepEqual([l?.guncel, l?.farklar.filter((f) => f.emirId === k.id), l?.hesaplanamayanlar.filter((h) => h.emirId === k.id)], [true, [], []]);
    assert.ok(araya > 0 && JSON.stringify(await ozet()) !== JSON.stringify(once), 'sayım gerçekten araya girdi');
    const sonra = await ozet();
    await bak(k.id);
    await geceIsKarsilastirmasi(o().vt, 2 - 96);
    assert.deepEqual(await ozet(), sonra);
    await assert.rejects(o().vt.okumaTx((db) => db.sorgu('UPDATE stok_bakiye SET miktar = miktar')), /read-only|salt okunur/);
    await bitir(k.id);
  });
});
