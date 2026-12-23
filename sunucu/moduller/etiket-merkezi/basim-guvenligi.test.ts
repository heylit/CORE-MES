import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { azOnceAyrintisi, type BasGovdesi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import type { Gonderici } from './gonderici.ts';
import { bas, cikmadi, indir, yazdir } from './servis.ts';

// 4871 D2: çift basım, kaçıncı basım ve basılmayanın nedeni (gerçek PostgreSQL). Yazıcı yerine sayan gönderici verilir. Veriler ORN-.
describe('etiket-merkezi: basım güvenliği', () => {
  let ortam: TestVeritabani | undefined;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  let kisi: Kullanici;
  let yaziciId = 0;
  let sira = 0;
  let teslimAc: (durum?: 'yolda' | 'iptal') => Promise<number>;
  const gonderilen: string[] = [];
  const say: Gonderici = async (_adres, komut) => { gonderilen.push(komut); };
  const govde = (idler: number[], ek: Partial<BasGovdesi> = {}): BasGovdesi => ({ yaziciId, adet: 1, kayit: { tur: 'teslim', idler }, ...ek });
  const basim = (idler: number[], ek: Partial<BasGovdesi> = {}, gonder: Gonderici = say) => o().vt.tx((db) => bas(db, kisi, 'teslim-100x100', govde(idler, ek), gonder));
  // Defter yalnız eklenir: eski baskı kendi zamanıyla eklenir.
  const eskiBaski = (teslimId: number, dakika: number) => o().sahip.sorgu(
    `WITH b AS (INSERT INTO etiket_merkezi_baski (yazici_id, sablon_anahtar, adet, kisi_id, sonuc, zaman) VALUES ($1, 'teslim-100x100', 1, $2, 'gonderildi', now() - make_interval(mins => $3)) RETURNING id)
     INSERT INTO etiket_merkezi_baski_kaydi (baski_id, kaynak_tur, kaynak_id) SELECT id, 'teslim', $4 FROM b`, [yaziciId, kisi.id, dakika, teslimId]);

  before(async () => {
    process.env['TMIV2_ETIKET_YAZICI_AGI'] = '10.0.0.0/24';
    ortam = await testVeritabaniKur('etiket_merkezi_basim');
    const id = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Örnek Basan', kullaniciAdi: 'ornek.basan', parola: 'dogru-parola-1' }));
    kisi = { id, ad: 'Örnek Basan', islemler: ['etiket-merkezi.bas', 'etiket-merkezi.oku'] } as unknown as Kullanici;
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('etiket-merkezi.dogrudan-baski', 'true', $1)", [id]);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('EBG-', 0)");
    const malzeme = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('ebg-1', 'hammadde', 'EBG-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'ebg-1', com: { ad: 'Örnek çubuk' } }), id]))!.no;
    const kabul = (await ortam.vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const hedef = (await ortam.vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod <> 'KABUL' ORDER BY id LIMIT 1"))!.id;
    teslimAc = async (durum = 'yolda') => {
      sira += 1;
      return (await o().sahip.tek<{ id: number }>(
        `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id, gonderim, durum, kapatan_kisi_id, kapanis)
         VALUES ($1, $2, $3, 4, $4, $5, $6, now(), $7, CASE WHEN $7 = 'iptal' THEN $6::int END, CASE WHEN $7 = 'iptal' THEN now() END) RETURNING id`,
        [`TS-${String(910000 + sira)}`, `orn-${randomUUID()}`, malzeme, kabul, hedef, id, durum]))!.id;
    };
    yaziciId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO etiket_merkezi_yazici (ad, dil, dpi, baglanti, adres, degistiren_kisi_id) VALUES ('ORN-AG', 'zpl', 203, 'ag', '10.0.0.9', $1) RETURNING id", [id]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });
  beforeEach(() => { gonderilen.length = 0; });

  const azOnce = (h: unknown) => {
    assert.ok(h instanceof UygulamaHatasi && h.kod === 'ONAY_GEREKLI', String(h));
    return azOnceAyrintisi.parse(h.ayrinti).azOnce;
  };

  test('az önce basılan kayıt sorulur ve seçilenlerin hiçbiri basılmaz; "yine de bas" basar, 10 dakikadan eski basım sorulmaz', async () => {
    const [a, b] = [await teslimAc(), await teslimAc()];
    await basim([a], { azOnceSor: true });
    assert.equal(gonderilen.length, 1);
    const hata = await basim([a, b], { azOnceSor: true }).then(() => null, (h: unknown) => h);
    assert.deepEqual(azOnce(hata).map((x) => ({ ...x, zaman: '' })), [{ id: a, baslik: 'TS-910001', zaman: '', kisi: 'Örnek Basan', yazici: 'ORN-AG' }]);
    assert.equal(gonderilen.length, 1, 'öteki etiket de basılmadı');
    assert.equal((await basim([a, b])).sonuc, 'gonderildi');
    assert.equal(gonderilen.length, 2);
    const [eski, sinirda] = [await teslimAc(), await teslimAc()];
    await eskiBaski(eski, 11);
    await eskiBaski(sinirda, 9);
    assert.equal((await basim([eski], { azOnceSor: true })).sonuc, 'gonderildi');
    assert.deepEqual(azOnce(await basim([sinirda], { azOnceSor: true }).then(() => null, (h: unknown) => h)).map((x) => x.id), [sinirda]);
    // Tarayıcıdan yazdırma ve dosya indirme de aynı soruyu sorar.
    azOnce(await o().vt.tx((db) => yazdir(db, kisi, 'teslim-100x100', { adet: 1, kayit: { tur: 'teslim', idler: [a] }, azOnceSor: true })).then(() => null, (h: unknown) => h));
    await o().sahip.sorgu("UPDATE etiket_merkezi_yazici SET baglanti = 'dosya', adres = NULL WHERE id = $1", [yaziciId]);
    try {
      azOnce(await o().vt.tx((db) => indir(db, kisi, 'teslim-100x100', govde([a], { azOnceSor: true }))).then(() => null, (h: unknown) => h));
    } finally {
      await o().sahip.sorgu("UPDATE etiket_merkezi_yazici SET baglanti = 'ag', adres = '10.0.0.9' WHERE id = $1", [yaziciId]);
    }
  });

  test('yazıcıya ulaşılamayan ve "Çıkmadı" işaretli basım az önce basılmış sayılmaz', async () => {
    const a = await teslimAc();
    assert.equal((await basim([a], {}, () => Promise.reject(new Error('kapalı')))).sonuc, 'hata');
    const c = await basim([a], { azOnceSor: true });
    assert.equal(c.sonuc, 'gonderildi');
    await o().vt.tx((db) => cikmadi(db, kisi, c.baskiId, { neden: 'cikmadi' }));
    assert.equal((await basim([a], { azOnceSor: true })).sonuc, 'gonderildi');
  });

  test('iki kişi aynı anda basarsa ikinci birincinin cevabını bekler ve soruyu görür: tek kâğıt çıkar', async () => {
    const [a, b] = [await teslimAc(), await teslimAc()];
    let birak = (): void => {};
    const yazici = new Promise<void>((coz) => { birak = coz; });
    let basladi = (): void => {};
    const gonderimde = new Promise<void>((coz) => { basladi = coz; });
    const ilk = basim([a, b], { azOnceSor: true }, async (adres, komut) => { basladi(); await yazici; await say(adres, komut); });
    await gonderimde;
    const ikinci = basim([b, a], { azOnceSor: true }).then(() => null, (h: unknown) => h);
    // Yazıcı cevabı ancak ikinci kişi kilitte beklerken (ya da beklemeden bittiyse) gelir; yoksa sıra şansa kalır.
    let bitti = false;
    void ikinci.then(() => { bitti = true; });
    const kilitte = async () => ((await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())"))?.n ?? 0) > 0;
    while (!bitti && !await kilitte()) await new Promise((coz) => { setTimeout(coz, 10); });
    birak();
    assert.equal((await ilk).sonuc, 'gonderildi');
    assert.deepEqual(azOnce(await ikinci).map((x) => x.id), [a, b]);
    assert.equal(gonderilen.length, 1);
  });

  test('kâğıtta kaçıncı basım yazar; hatalı ve "Çıkmadı" işaretli basım sayılmaz', async () => {
    const a = await teslimAc();
    const iz = () => /(\d+)\. basım \d{2}\.\d{2} \d{2}:\d{2}/.exec(gonderilen.at(-1) ?? '')?.[1] ?? null;
    await basim([a]);
    assert.equal(iz(), null, 'ilk basımda iz yok');
    await basim([a], {}, () => Promise.reject(new Error('kapalı')));
    const c = await basim([a]);
    assert.equal(iz(), '2');
    await o().vt.tx((db) => cikmadi(db, kisi, c.baskiId, { neden: 'cikmadi' }));
    await basim([a]);
    assert.equal(iz(), '2');
    await basim([a]);
    assert.equal(iz(), '3');
  });

  test('basılmayan kayıt numarası ve nedeniyle döner; iptal teslimin etiketi basılmaz', async () => {
    const [a, iptal] = [await teslimAc(), await teslimAc('iptal')];
    const c = await basim([a, iptal, 2147483001]);
    assert.equal(c.sonuc, 'gonderildi');
    assert.equal(c.basilmayanlar?.length, 2);
    assert.match(c.basilmayanlar?.[0]?.baslik ?? '', /^TS-/);
    assert.deepEqual(c.basilmayanlar?.map((x) => [x.id, x.neden]), [[iptal, 'iptal edildi'], [2147483001, 'bulunamadı']]);
    assert.equal((gonderilen[0]!.match(/\^XZ/g) ?? []).length, 1, 'yalnız bir etiket');
    await assert.rejects(basim([iptal]), /bulunamadı/);
  });
});
