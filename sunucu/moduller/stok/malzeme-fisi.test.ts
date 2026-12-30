import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { emirFisleriCevabi, malzemeFisiAyrintiCevabi, malzemeFisiOzeti, malzemeFisleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { EmirFisleriCevabi, LogoFisBilgisi, MalKabulCevabi, MalzemeFisiAyrintiCevabi, MalzemeFisiListeSatiri, MalzemeFisiOzeti, MalzemeFisleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirAcildiYansit, emirIptalYansit, hurdaSayimiYansit, logoIcinMalzemeFisleri, malzemeFisiDegisiklikleri, malzemeFisiLogoCozucusu } from './disari.ts';
import type { LogoDurumuSorusu } from './disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

const PAROLA = 'dogru-parola-1';

// Kart #492 (293 a, 294 c, 295 a): fiş stok hareketinden doğar; emir fişleri emirle açılır, sayım ve ambar fişi komut başına tektir.
describe('stok malzeme fişleri (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  let yoneticiId = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: T }> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  const yon = <T>(y: 'GET' | 'POST', yol: string, g?: unknown) => istek<T>('yonetici', y, yol, g);
  async function giris(ad: string): Promise<void> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  let sira = 0;
  async function kart(tur: 'hammadde' | 'mamul' = 'hammadde'): Promise<number> {
    sira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['MF-DNM-']);
    const r = await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'MF-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`mf-dnm-${sira}`, tur, sira, JSON.stringify({ id: `mf-dnm-${sira}`, com: { ad: `Fiş deneme ${sira}`, birim: 'adet' } }), yoneticiId],
    );
    return r!.no;
  }
  async function emir(): Promise<number> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`MFM${sira}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`MFI${sira}`, `Deneme ${sira}`, im!.id]);
    const e = await o().sahip.tek<{ id: number }>('INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ($1, $2, 10, $3, $4) RETURNING id', [`MF-${sira}`, 'Deneme', ist!.id, yoneticiId]);
    return e!.id;
  }
  const konumId = async (kod: string): Promise<number> => (await o().vt.tek<{ id: number }>('SELECT id FROM stok_konum WHERE kod = $1', [kod]))!.id;
  async function malKabul(malzemeId: number, miktar: string): Promise<void> {
    const c = await yon('POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  }
  const fisler = (sorgu: string) => yon<MalzemeFisleriCevabi>('GET', `/stok/malzeme-fisleri?${sorgu}`);
  const ayrinti = async (id: number): Promise<MalzemeFisiAyrintiCevabi> => {
    const c = await yon<MalzemeFisiAyrintiCevabi>('GET', `/stok/malzeme-fisleri/${id}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return malzemeFisiAyrintiCevabi.parse(c.govde);
  };
  const emirFisi = async (e: number, tur: string): Promise<MalzemeFisiListeSatiri> => {
    const c = await fisler(`uretimEmriId=${e}&tur=${tur}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(c.govde.satirlar.length, 1);
    return c.govde.satirlar[0]!;
  };
  const degisiklik = async (id: number): Promise<number> => (await o().vt.tek<{ d: number }>('SELECT degisiklik AS d FROM stok_malzeme_fisi WHERE id = $1', [id]))!.d;

  before(async () => {
    ortam = await testVeritabaniKur('stokmalzemefisi');
    // 4477: "diğer" girişte GKK kartı karantinaya girer; bu dosya GKK'yı sınamaz, açtığı kartlar GKK'sız olsun.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme fiş yöneticisi', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    // Kalite rolü stok okur ama fiş göndermez (299 a: yalnız yönetici ve depo).
    const rol = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'kalite'");
    const yr = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    await o().vt.tx(async (db) => {
      const k = await yoneticiOlustur(db, { ad: 'Deneme kalite', kullaniciAdi: 'kalite', parola: PAROLA });
      await rolAta(db, yoneticiId, k, rol!.id);
      await rolAl(db, yoneticiId, k, yr!.id);
    });
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'sayfa.stok' FROM rol WHERE kod = 'kalite' ON CONFLICT DO NOTHING");
    await giris('kalite');
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('4470 T11: malzeme süzgeci belgeyi malzemenin satırıyla seçer; başka malzemenin belgesi gelmez, süzgeçsiz liste aynı', async () => {
    const [a, b] = [await kart(), await kart()];
    await malKabul(a, '5');
    await malKabul(b, '7');
    const kabulu = async (m: number) => (await o().vt.tek<{ id: number }>('SELECT mal_kabul_id AS id FROM stok_mal_kabul_satiri WHERE malzeme_id = $1', [m]))!.id;
    const [ka, kb] = [await kabulu(a), await kabulu(b)];
    const kimlikler = async (sorgu: string) => {
      const c = await fisler(sorgu);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.satirlar.map((s) => `${s.tur}:${s.id}`);
    };
    const tumu = await kimlikler('sayfaBoyu=200');
    assert.ok(tumu.includes(`mal_kabul:${ka}`) && tumu.includes(`mal_kabul:${kb}`));
    const sadeceA = await kimlikler(`sayfaBoyu=200&malzemeId=${a}`);
    assert.deepEqual(sadeceA, [`mal_kabul:${ka}`]);
    assert.equal((await fisler(`malzemeId=${a}`)).govde.toplam, 1);
    // Hareket fişi türünde de süzülür; mal kabul türüyle ve numarayla aramada başka malzemenin belgesi boş döner.
    const hfA = await kimlikler(`tur=hareket_fisi&sayfaBoyu=200&malzemeId=${a}`);
    const hfB = await kimlikler(`tur=hareket_fisi&sayfaBoyu=200&malzemeId=${b}`);
    assert.equal(hfA.length, 1);
    assert.ok(!hfB.includes(hfA[0]!));
    assert.deepEqual(await kimlikler(`tur=mal_kabul&malzemeId=${b}`), [`mal_kabul:${kb}`]);
    const noB = (await o().vt.tek<{ no: string }>('SELECT no FROM stok_mal_kabul WHERE id = $1', [kb]))!.no;
    assert.deepEqual(await kimlikler(`metin=${encodeURIComponent(noB)}&malzemeId=${a}`), []);
    assert.deepEqual(await kimlikler(`metin=${encodeURIComponent(noB)}&malzemeId=${b}`), [`mal_kabul:${kb}`]);
  });
  test('4470 T11: malzeme süzgeci emir fişini, teslim fişini ve toplama listesini de satırıyla seçer; numarayla aramada da', async () => {
    const [a, b] = [await kart(), await kart()];
    await malKabul(a, '5');
    await malKabul(b, '7');
    const e = await emir();
    await o().vt.tx((db) => emirAcildiYansit(db, { uretimEmriId: e, kisiId: yoneticiId, stoktanRezerve: false }));
    const sarf = await yon('POST', '/stok/cikis', { malzemeId: a, konumId: await konumId('KABUL'), miktar: '1', cikisNedeni: 'uretime_sarf', uretimEmriId: e });
    assert.equal(sarf.durum, 200, JSON.stringify(sarf.govde));
    const sf = await emirFisi(e, 'sarf');
    const hareketA = (await o().vt.tek<{ id: number }>('SELECT id FROM stok_hareketi WHERE malzeme_id = $1 ORDER BY id LIMIT 1', [a]))!.id;
    const ek = randomUUID().slice(0, 6).toUpperCase();
    const tf = (await o().sahip.tek<{ id: number; no: string }>(
      "INSERT INTO stok_fis (no, cikis_nedeni, kisi_id) VALUES ($1, 'numune', $2) RETURNING id, no", [`TF-T11-${ek}`, yoneticiId]))!;
    await o().sahip.sorgu('INSERT INTO stok_fis_satiri (fis_id, hareket_id) VALUES ($1, $2)', [tf.id, hareketA]);
    const tl = (await o().sahip.tek<{ id: number; no: string }>(
      "INSERT INTO stok_toplama (no, ad, kisi_id) VALUES ($1, 'Deneme listesi', $2) RETURNING id, no", [`TL-T11-${ek}`, yoneticiId]))!;
    await o().sahip.sorgu('INSERT INTO stok_toplama_kalemi (toplama_id, malzeme_id, istenen) VALUES ($1, $2, 1)', [tl.id, a]);
    const kimlikler = async (sorgu: string) => {
      const c = await fisler(`sayfaBoyu=200&${sorgu}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.satirlar.map((s) => `${s.tur}:${s.id}`);
    };
    const [sfK, tfK, tlK] = [`sarf:${sf.id}`, `teslim_fisi:${tf.id}`, `toplama:${tl.id}`];
    // Tümü: üç belge yalnız satırı olan malzemede.
    const tumA = await kimlikler(`malzemeId=${a}`);
    const tumB = await kimlikler(`malzemeId=${b}`);
    for (const k of [sfK, tfK, tlK]) {
      assert.ok(tumA.includes(k), `${k} a'da yok`);
      assert.ok(!tumB.includes(k), `${k} b'de var`);
    }
    // Kendi türünde: emir fişi listesi, teslim fişi ve toplama ayrı yoldan süzülür.
    assert.ok((await kimlikler(`tur=sarf&malzemeId=${a}`)).includes(sfK));
    assert.deepEqual((await kimlikler(`tur=sarf&malzemeId=${b}`)).filter((k) => k === sfK), []);
    assert.deepEqual(await kimlikler(`tur=teslim_fisi&malzemeId=${a}`), [tfK]);
    assert.deepEqual(await kimlikler(`tur=teslim_fisi&malzemeId=${b}`), []);
    assert.deepEqual(await kimlikler(`tur=toplama&malzemeId=${a}`), [tlK]);
    assert.deepEqual(await kimlikler(`tur=toplama&malzemeId=${b}`), []);
    // Mal kabul dışı belge numarasıyla arama: başka malzemede boş.
    assert.deepEqual(await kimlikler(`metin=${encodeURIComponent(tf.no)}&malzemeId=${a}`), [tfK]);
    assert.deepEqual(await kimlikler(`metin=${encodeURIComponent(tf.no)}&malzemeId=${b}`), []);
    assert.deepEqual(await kimlikler(`metin=${encodeURIComponent(tl.no)}&malzemeId=${b}`), []);
    assert.deepEqual(await kimlikler(`metin=${encodeURIComponent(sf.no)}&malzemeId=${a}`), [sfK]);
    assert.deepEqual(await kimlikler(`metin=${encodeURIComponent(sf.no)}&malzemeId=${b}`), []);
  });
  test('emir açılınca sarf, üretimden giriş ve fire fişi boş açılır; ikinci açılış çiftlemez', async () => {
    const e = await emir();
    await o().vt.tx((db) => emirAcildiYansit(db, { uretimEmriId: e, kisiId: yoneticiId, stoktanRezerve: false }));
    await o().vt.tx((db) => emirAcildiYansit(db, { uretimEmriId: e, kisiId: yoneticiId, stoktanRezerve: false }));
    const c = await fisler(`uretimEmriId=${e}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    malzemeFisleriCevabi.parse(c.govde);
    assert.deepEqual(c.govde.satirlar.map((f) => f.tur).sort(), ['fire', 'sarf', 'uretim_girisi']);
    const onek = { sarf: 'SR', uretim_girisi: 'UG', fire: 'FR' } as Record<string, string>;
    assert.ok(c.govde.satirlar.every((f) => f.satirSayisi === 0 && f.emirNo !== null && f.no === `${onek[f.tur]}-${String(f.id).padStart(6, '0')}`));
    // 2948: listedeki fiş numarasıyla arama aynı fişi bulur.
    const sarf = c.govde.satirlar.find((f) => f.tur === 'sarf')!;
    const bulunan = await fisler(`metin=${encodeURIComponent(sarf.no.toLowerCase())}`);
    assert.deepEqual(bulunan.govde.satirlar.map((f) => f.id), [sarf.id]);
    // Logo modülü kablolamayla bağlı (kart #493): sarf ve giriş otomatik türde sıraya girecek, fire kapalı; hiçbiri elle gönderilemez.
    assert.deepEqual(Object.fromEntries(c.govde.satirlar.map((f) => [f.tur, f.logo.durum])), { sarf: 'bekliyor', uretim_girisi: 'bekliyor', fire: 'gonderilmez' });
    assert.ok(c.govde.satirlar.every((f) => !f.gonderilebilir));
  });

  // 3175 a (Risk D1): emrin Fişler sekmesi. Stok okuması şart; kart tür başına, hareket kaynağı sunucudan, fiyat yok.
  test('emrin fişleri: kartlar ve hareketler; geri alma eksi satır; stok okumayan 403, bilinmeyen emir 404', async () => {
    const e = await emir();
    await o().vt.tx((db) => emirAcildiYansit(db, { uretimEmriId: e, kisiId: yoneticiId, stoktanRezerve: false }));
    const bos = await yon<EmirFisleriCevabi>('GET', `/stok/uretim-emirleri/${e}/fisler`);
    assert.equal(bos.durum, 200, JSON.stringify(bos.govde));
    emirFisleriCevabi.parse(bos.govde);
    assert.deepEqual(bos.govde.kartlar.map((k) => [k.tur, k.satirSayisi, k.toplam]), [['uretim_girisi', 0, null], ['fire', 0, null], ['sarf', 0, null], ['ambar', 0, null], ['teslim', 0, null], ['rezerve', 0, null]]);
    assert.ok(['sarf', 'uretim_girisi', 'fire'].every((t) => /^(SR|UG|FR)-\d{6}$/.test(bos.govde.kartlar.find((x) => x.tur === t)!.no ?? '')), '3179 a: boş emir fişi numarasıyla gelir');
    assert.deepEqual(bos.govde.hareketler, []);
    const k = await kart();
    await malKabul(k, '10');
    const kabul = await konumId('KABUL');
    const sarf = await yon<{ hareketIdler: number[] }>('POST', '/stok/cikis', { malzemeId: k, konumId: kabul, miktar: '4', cikisNedeni: 'uretime_sarf', uretimEmriId: e });
    assert.equal(sarf.durum, 200, JSON.stringify(sarf.govde));
    assert.equal((await yon('POST', '/stok/cikis', { malzemeId: k, konumId: kabul, miktar: '1', cikisNedeni: 'fire', uretimEmriId: e })).durum, 200);
    const sarfFisi = await emirFisi(e, 'sarf');
    const c = await yon<EmirFisleriCevabi>('GET', `/stok/uretim-emirleri/${e}/fisler`);
    const kartDe = (t: string) => c.govde.kartlar.find((x) => x.tur === t)!;
    assert.deepEqual([kartDe('sarf').no, kartDe('sarf').satirSayisi, kartDe('sarf').toplam, kartDe('sarf').birim, kartDe('sarf').logo], [sarfFisi.no, 1, '4', 'adet', 'bekliyor']);
    assert.deepEqual([kartDe('fire').satirSayisi, kartDe('fire').toplam, kartDe('fire').logo], [1, '1', 'gonderilmez']);
    assert.equal(kartDe('teslim').logo, null, 'teslim Logo\'ya gitmez');
    assert.deepEqual(c.govde.hareketler.map((h) => [h.tur, h.miktar, h.kaynak, h.geriAlma]).sort(), [['fire', '1', 'elle', false], ['sarf', '4', 'elle', false]]);
    assert.ok(c.govde.hareketler.every((h) => h.malzemeId === k && h.kaynakKonumKod === 'KABUL' && h.kisiAd !== null));
    assert.ok(!JSON.stringify(c.govde).match(/fiyat|tutar/i), 'cevap fiyat taşımaz');
    assert.equal((await yon('POST', `/stok/hareketler/${sarf.govde.hareketIdler[0]!}/geri-al`, {})).durum, 200);
    const g = await yon<EmirFisleriCevabi>('GET', `/stok/uretim-emirleri/${e}/fisler`);
    const sarflar = g.govde.hareketler.filter((h) => h.tur === 'sarf');
    assert.deepEqual(sarflar.map((h) => [h.miktar, h.geriAlma]).sort(), [['-4', true], ['4', false]]);
    assert.equal(g.govde.kartlar.find((x) => x.tur === 'sarf')!.toplam, '0');
    // 3179 a: rezerve kartı ayırma kaydından okunur; emir iptalinde rezerve kalkar ve nedeniyle görünür. Stok miktarı değişmez.
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 3)', [k, e]);
    await o().sahip.sorgu("INSERT INTO stok_rezerve_kaydi (malzeme_id, statu_id, uretim_emri_id, tur, miktar, neden, kisi_id) VALUES ($1, NULL, $2, 'ayir', 3, 'Emir açılışı', $3)", [k, e, yoneticiId]);
    await o().vt.tx((db) => emirIptalYansit(db, { uretimEmriId: e, kisiId: yoneticiId }));
    const r = await yon<EmirFisleriCevabi>('GET', `/stok/uretim-emirleri/${e}/fisler`);
    emirFisleriCevabi.parse(r.govde);
    assert.deepEqual(r.govde.hareketler.filter((h) => h.tur === 'rezerve').map((h) => [h.miktar, h.aciklama, h.kaynak, h.belgeNo]).sort(),
      [['-3', 'Emir iptal edildi', 'emir', null], ['3', 'Emir açılışı', 'emir', null]]);
    const rk = r.govde.kartlar.find((x) => x.tur === 'rezerve')!;
    assert.deepEqual([rk.satirSayisi, rk.toplam, rk.logo, rk.no], [2, '0', null, null]);
    assert.equal((await yon('GET', '/stok/uretim-emirleri/999999/fisler')).durum, 404);
    const rol = (await o().sahip.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('test_emir_goren', 'test_emir_goren') RETURNING id"))!.id;
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'sayfa.uretim-emirleri')", [rol]);
    await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: 'Deneme emir gören', kullaniciAdi: 'emir_goren', parola: PAROLA });
      const kisi = await rolAta(db, yoneticiId, yeni, rol);
      for (const r of kisi.roller) if (r.id !== rol) await rolAl(db, yoneticiId, yeni, r.id);
    });
    await giris('emir_goren');
    assert.equal((await istek('emir_goren', 'GET', `/stok/uretim-emirleri/${e}/fisler`)).durum, 403, 'emir okuma tek başına stok hareketini açmaz');
    assert.equal((await istek('kalite', 'GET', `/stok/uretim-emirleri/${e}/fisler`)).durum, 200, 'stok okuyan görür');
  });

  test('emirli sarf ve fire ayrı fişe yazılır; geri alma satırı düşürür ve değişiklik sayılır', async () => {
    const e = await emir();
    const k = await kart();
    await malKabul(k, '10');
    const kabul = await konumId('KABUL');
    const sarf = await yon<{ hareketIdler: number[] }>('POST', '/stok/cikis', { malzemeId: k, konumId: kabul, miktar: '4', cikisNedeni: 'uretime_sarf', uretimEmriId: e });
    assert.equal(sarf.durum, 200, JSON.stringify(sarf.govde));
    assert.equal((await yon('POST', '/stok/cikis', { malzemeId: k, konumId: kabul, miktar: '1', cikisNedeni: 'fire', uretimEmriId: e })).durum, 200);
    const s = await emirFisi(e, 'sarf');
    const f = await emirFisi(e, 'fire');
    assert.equal(s.satirSayisi, 1);
    assert.equal(f.satirSayisi, 1);
    const a = await ayrinti(s.id);
    assert.deepEqual(a.satirlar.map((x) => [x.malzemeId, x.miktar, x.aciklama]), [[k, '4', null]]);
    assert.equal(a.hareketler.length, 1);
    const once = await degisiklik(s.id);
    assert.equal((await yon('POST', `/stok/hareketler/${sarf.govde.hareketIdler[0]!}/geri-al`, {})).durum, 200);
    assert.equal(await degisiklik(s.id), once + 1);
    const b = await ayrinti(s.id);
    assert.deepEqual(b.satirlar, []);
    assert.equal(b.hareketler.length, 2);
  });

  test('sayım fişi komut başına tektir, fazla ve eksik ayrı fiştir; numara önek ve kimliktir, aranır', async () => {
    // Eşik içindeki fark eskisi gibi hemen yazılır; eşiği aşan farkın onaya gitmesi kor-sayim.test.ts'te (1279 a).
    await o().sahip.sorgu('UPDATE stok_depo SET sayim_esik_yuzde = 100');
    const k1 = await kart();
    const k2 = await kart();
    const k3 = await kart();
    await malKabul(k1, '5');
    await malKabul(k2, '5');
    await malKabul(k3, '5');
    const kabul = await konumId('KABUL');
    const satir = async (k: number) => ({ malzemeId: k, partiId: (await o().vt.tek<{ id: number }>('SELECT id FROM stok_parti WHERE malzeme_id = $1', [k]))?.id ?? null, beklenenMiktar: '5' });
    const c = await yon('POST', '/stok/sayim', { konumId: kabul, satirlar: [{ ...(await satir(k1)), sayilanMiktar: '3' }, { ...(await satir(k2)), sayilanMiktar: '4' }, { ...(await satir(k3)), sayilanMiktar: '7' }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const eksik = (await fisler('tur=sayim_eksigi')).govde.satirlar;
    const fazla = (await fisler('tur=sayim_fazlasi')).govde.satirlar;
    assert.equal(eksik.length, 1);
    assert.equal(fazla.length, 1);
    assert.equal(eksik[0]!.satirSayisi, 2);
    assert.match(eksik[0]!.no, /^SE-\d{6}$/);
    const ara = await fisler(`metin=${encodeURIComponent(eksik[0]!.no)}`);
    assert.deepEqual(ara.govde.satirlar.map((f) => f.id), [eksik[0]!.id]);
    assert.deepEqual((await fisler('metin=yok-boyle')).govde.satirlar, []);
    await yon('POST', '/stok/sayim', { konumId: kabul, satirlar: [{ ...(await satir(k1)), beklenenMiktar: '3', sayilanMiktar: '2' }] });
    assert.equal((await fisler('tur=sayim_eksigi')).govde.satirlar.length, 2);
  });

  test('ambar fişi yalnız Logo ambarı tanımlı ve farklı depolar arası taşımada açılır', async () => {
    const k = await kart();
    await malKabul(k, '6');
    await o().sahip.sorgu("UPDATE stok_depo SET logo_ambar_no = 0 WHERE kod = 'ANA'");
    const d = await o().sahip.tek<{ id: number }>("INSERT INTO stok_depo (kod, ad, logo_ambar_no) VALUES ('MFD', 'Fiş deneme deposu', 3) RETURNING id");
    const ayni = await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT id, 'MF-AYNI', 'depo_zemini', 'Aynı depo' FROM stok_depo WHERE kod = 'ANA' RETURNING id");
    const baska = await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, ad) VALUES ($1, 'MF-BASKA', 'depo_zemini', 'Başka depo') RETURNING id", [d!.id]);
    const kabul = await konumId('KABUL');
    const once = (await fisler('tur=ambar')).govde.satirlar.length;
    assert.equal((await yon('POST', '/stok/tasima', { malzemeId: k, kaynakKonumId: kabul, hedefKonumId: ayni!.id, miktar: '2' })).durum, 200);
    assert.equal((await fisler('tur=ambar')).govde.satirlar.length, once);
    const t = await yon('POST', '/stok/tasima', { malzemeId: k, kaynakKonumId: kabul, hedefKonumId: baska!.id, miktar: '3' });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    const l = (await fisler('tur=ambar')).govde.satirlar;
    assert.equal(l.length, once + 1);
    const a = await ayrinti(l[0]!.id);
    assert.deepEqual(a.satirlar.map((x) => [x.miktar, x.kaynakAmbarNo, x.hedefAmbarNo]), [['3', 0, 3]]);
  });

  test('4604: ambarı atanmamış bölüm deposu ANA ambarını kullanır; ANA ile arasında fiş yok, ambarlı depoya fiş ANA ambarından', async () => {
    const k = await kart();
    await malKabul(k, '5');
    await o().sahip.sorgu("UPDATE stok_depo SET logo_ambar_no = 0 WHERE kod = 'ANA'");
    const ambarli = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'MF-BASKA'"))!.id;
    const b = await o().sahip.tek<{ id: number }>("INSERT INTO stok_depo (kod, ad) VALUES ('MFB', 'Ambarsız bölüm') RETURNING id");
    const bolum = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, ad) VALUES ($1, 'MF-BOLUM', 'depo_zemini', 'Ambarsız') RETURNING id", [b!.id]))!.id;
    const once = (await fisler('tur=ambar')).govde.satirlar.length;
    assert.equal((await yon('POST', '/stok/tasima', { malzemeId: k, kaynakKonumId: await konumId('KABUL'), hedefKonumId: bolum, miktar: '4' })).durum, 200);
    assert.equal((await fisler('tur=ambar')).govde.satirlar.length, once, 'ANA (0) -> ambarsız bölüm (etkin 0): fiş yok');
    const t = await yon('POST', '/stok/tasima', { malzemeId: k, kaynakKonumId: bolum, hedefKonumId: ambarli, miktar: '1' });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    const l = (await fisler('tur=ambar')).govde.satirlar;
    assert.equal(l.length, once + 1);
    assert.deepEqual((await ayrinti(l[0]!.id)).satirlar.map((x) => [x.miktar, x.kaynakAmbarNo, x.hedefAmbarNo]), [['1', 0, 3]]);
  });

  test('mamul hurda sayımı üretimden giriş fişini değiştirir', async () => {
    const e = await emir();
    await o().vt.tx((db) => emirAcildiYansit(db, { uretimEmriId: e, kisiId: yoneticiId, stoktanRezerve: false }));
    const g = await emirFisi(e, 'uretim_girisi');
    const once = await degisiklik(g.id);
    await o().vt.tx((db) => hurdaSayimiYansit(db, { uretimEmriId: e, isEmriId: null, istasyonId: 0, kisiId: yoneticiId, hurdaNedeniId: 0, fark: '2' }));
    assert.equal(await degisiklik(g.id), once + 1);
  });

  test('Logo için: değişiklik akışı sıralıdır, fiş tarih ve saati tesis saatidir', async () => {
    const e = await emir();
    const k = await kart();
    await malKabul(k, '3');
    assert.equal((await yon('POST', '/stok/cikis', { malzemeId: k, konumId: await konumId('KABUL'), miktar: '2', cikisNedeni: 'uretime_sarf', uretimEmriId: e })).durum, 200);
    const tum = await o().vt.tx((db) => malzemeFisiDegisiklikleri(db, { zaman: null, id: 0, sinir: 1000 }));
    const sirali = [...tum].sort((a, b) => (a.degisiklikZamani === b.degisiklikZamani ? a.id - b.id : Date.parse(a.degisiklikZamani) - Date.parse(b.degisiklikZamani)));
    assert.deepEqual(tum.map((x) => x.id), sirali.map((x) => x.id));
    const son = tum.at(-1)!;
    assert.deepEqual(await o().vt.tx((db) => malzemeFisiDegisiklikleri(db, { zaman: son.degisiklikZamani, id: son.id, sinir: 10 })), []);
    const s = tum.find((x) => x.uretimEmriId === e && x.tur === 'sarf')!;
    const l = (await o().vt.tx((db) => logoIcinMalzemeFisleri(db, [s.id]))).get(s.id)!;
    assert.match(l.tarih, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(l.saat, /^\d{2}:\d{2}:\d{2}$/);
    assert.equal(l.no, (await emirFisi(e, 'sarf')).no);
    assert.deepEqual(l.satirlar.map((x) => x.miktar), ['2']);
  });

  test('gönder: otomatik türde 409; elle türde bekleyen fiş gönderilir, istek ve sürüm yazılır; yetkisiz 403, eski sürüm 409', async () => {
    const e = await emir();
    await o().vt.tx((db) => emirAcildiYansit(db, { uretimEmriId: e, kisiId: yoneticiId, stoktanRezerve: false }));
    const k = await kart();
    await malKabul(k, '3');
    assert.equal((await yon('POST', '/stok/cikis', { malzemeId: k, konumId: await konumId('KABUL'), miktar: '1', cikisNedeni: 'uretime_sarf', uretimEmriId: e })).durum, 200);
    const s = await emirFisi(e, 'sarf');
    assert.equal((await yon('POST', `/stok/malzeme-fisleri/${s.id}/gonder`, { surum: s.surum })).durum, 409);

    const sorulan: LogoDurumuSorusu[][] = [];
    const bilgi = (durum: LogoFisBilgisi['durum'], sekil: LogoFisBilgisi['gonderimSekli']): LogoFisBilgisi =>
      ({ durum, gonderimSekli: sekil, neden: null, kayitNo: null, sonDeneme: null, sonrakiDeneme: null, denemeSayisi: 0, ardisikHata: 0 });
    malzemeFisiLogoCozucusu(async (_db, l) => {
      sorulan.push([...l]);
      return new Map(l.map((x) => [x.id, x.gonderimIstegi === null ? bilgi('bekliyor', x.tur === 'sarf' ? 'elle' : 'kapali') : bilgi('gonderildi', 'elle')]));
    });
    const s2 = await emirFisi(e, 'sarf');
    assert.equal(s2.logo.durum, 'bekliyor');
    assert.equal(s2.gonderilebilir, true);
    assert.equal((await emirFisi(e, 'fire')).gonderilebilir, false);
    assert.ok(sorulan.some((l) => l.some((x) => x.id === s.id && x.satirVar)));

    assert.equal((await istek('kalite', 'POST', `/stok/malzeme-fisleri/${s.id}/gonder`, { surum: s2.surum })).durum, 403);
    const once = await degisiklik(s.id);
    const g = await yon<MalzemeFisiOzeti>('POST', `/stok/malzeme-fisleri/${s.id}/gonder`, { surum: s2.surum });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    malzemeFisiOzeti.parse(g.govde);
    assert.notEqual(g.govde.gonderimIstegi, null);
    assert.equal(g.govde.surum, s2.surum + 1);
    assert.equal(await degisiklik(s.id), once + 1);
    assert.equal((await o().vt.tek<{ k: number }>('SELECT gonderim_isteyen_kisi_id AS k FROM stok_malzeme_fisi WHERE id = $1', [s.id]))!.k, yoneticiId);
    // Gönderildi durumundaki fiş yeniden gönderilmez; eski sürüm de reddedilir.
    assert.equal((await yon('POST', `/stok/malzeme-fisleri/${s.id}/gonder`, { surum: g.govde.surum })).durum, 409);
    assert.equal((await yon('POST', `/stok/malzeme-fisleri/${s.id}/gonder`, { surum: s2.surum })).durum, 409);
    const yok = await yon('GET', '/stok/malzeme-fisleri?logoDurumu=gonderildi');
    assert.equal(yok.durum, 200);
    assert.ok((yok.govde as MalzemeFisleriCevabi).satirlar.some((f) => f.id === s.id));
    assert.equal((await yon('GET', '/stok/malzeme-fisleri/2147483000')).durum, 404);
  });

  test('4927 boş fiş süzgeci: hiç işlenmemiş fiş listede ve toplamda yok; hareketi geri alınan, yalnız hurdası olan ve Logo\'da izi olan görünür; aranan fiş saklanmaz', async () => {
    const e = await emir();
    await o().vt.tx((db) => emirAcildiYansit(db, { uretimEmriId: e, kisiId: yoneticiId, stoktanRezerve: false }));
    const [sarf, giris, fire] = [await emirFisi(e, 'sarf'), await emirFisi(e, 'uretim_girisi'), await emirFisi(e, 'fire')];
    const oku = async (sorgu: string) => {
      const c = await fisler(`${sorgu}${sorgu ? '&' : ''}sayfaBoyu=200`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return { idler: c.govde.satirlar.filter((f) => !['mal_kabul', 'teslim_fisi', 'toplama', 'hareket_fisi'].includes(f.tur)).map((f) => f.id), satir: c.govde.satirlar.length, toplam: c.govde.toplam };
    };
    const bizim = [sarf.id, giris.id, fire.id];
    const gorunen = async (sorgu: string) => (await oku(sorgu)).idler.filter((id) => bizim.includes(id)).sort((a, b) => a - b);
    malzemeFisiLogoCozucusu(async () => new Map());
    assert.deepEqual(await gorunen(''), bizim, 'süzgeç istenmeden bugünkü gibi');
    assert.deepEqual(await gorunen('bosHaric=1'), []);
    const [hepsi, dolu] = [await oku(''), await oku('bosHaric=1')];
    assert.equal(hepsi.toplam! - dolu.toplam!, hepsi.satir - dolu.satir, 'toplam da saymaz');
    const [hepsiSarf, doluSarf] = [await oku('tur=sarf'), await oku('tur=sarf&bosHaric=1')];
    assert.equal(doluSarf.idler.includes(sarf.id), false);
    assert.equal(doluSarf.toplam, doluSarf.satir);
    assert.ok(hepsiSarf.toplam! > doluSarf.toplam!);
    for (const aranan of [`uretimEmriId=${e}`, `metin=${sarf.no}&tur=sarf`]) assert.ok((await gorunen(`${aranan}&bosHaric=1`)).includes(sarf.id), aranan);

    // Yalnız hurdası sayılan üretimden giriş: satırı stok hareketinde değil emirdedir; eski kayıtta fişin değişiklik sayacı da 0 kalmıştır.
    const mamul = await kart('mamul');
    await o().sahip.sorgu('UPDATE uretim_emri SET malzeme_no = $2 WHERE id = $1', [e, mamul]);
    await o().sahip.sorgu(
      `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, hurda_nedeni_id)
       VALUES ($1, $2, (SELECT min(id) FROM istasyon), 'hurda', 2, (SELECT min(id) FROM hurda_nedeni))`, [e, yoneticiId]);
    assert.equal((await emirFisi(e, 'uretim_girisi')).satirSayisi, 1, 'ön koşul: hurda satırı');
    assert.equal(await degisiklik(giris.id), 0, 'ön koşul: fiş değişmedi');
    assert.deepEqual(await gorunen('bosHaric=1'), [giris.id]);

    // Logo'ya gitmiş ya da denenmiş boş fiş görünür; sırasını bekleyen boş fiş gizlenir.
    const iz = (ek: Partial<LogoFisBilgisi>): LogoFisBilgisi => ({ durum: 'bekliyor', gonderimSekli: 'otomatik', neden: null, kayitNo: null, sonDeneme: null, sonrakiDeneme: null, denemeSayisi: 0, ardisikHata: 0, ...ek });
    for (const [bilgi, gorunur] of [[iz({}), false], [iz({ durum: 'gonderildi' }), true], [iz({ kayitNo: '55' }), true], [iz({ durum: 'hata' }), true], [iz({ sonDeneme: '2026-11-01T09:00:00+03:00' }), true]] as const) {
      malzemeFisiLogoCozucusu(async (_db, l) => new Map(l.map((x) => [x.id, x.id === fire.id ? bilgi : iz({})])));
      assert.equal((await gorunen('bosHaric=1')).includes(fire.id), gorunur, JSON.stringify(bilgi));
    }
    assert.ok((await gorunen('logoDurumu=bekliyor&bosHaric=1')).includes(sarf.id), 'Logo durumu seçiliyken gizleme yok');
    malzemeFisiLogoCozucusu(async () => new Map());

    // Hareketi geri alınan fişin satırı yoktur ama işlenmiştir.
    const k = await kart();
    await malKabul(k, '3');
    const cikis = await yon<{ hareket: { id: number } }>('POST', '/stok/cikis', { malzemeId: k, konumId: await konumId('KABUL'), miktar: '1', cikisNedeni: 'uretime_sarf', uretimEmriId: e });
    assert.equal(cikis.durum, 200, JSON.stringify(cikis.govde));
    const h = (await o().vt.tek<{ id: number }>('SELECT hareket_id AS id FROM stok_malzeme_fisi_hareketi WHERE fis_id = $1', [sarf.id]))!.id;
    assert.equal((await yon('POST', `/stok/hareketler/${h}/geri-al`, { neden: 'Deneme' })).durum, 200);
    assert.equal((await emirFisi(e, 'sarf')).satirSayisi, 0, 'ön koşul: satırı kalmadı');
    assert.ok((await gorunen('bosHaric=1')).includes(sarf.id));
  });

  // 515 a: mal kabul belgesi listede ayrı türdür; Logo'ya giden fiş açılmaz, yetki listeninkidir.
  test('mal kabul listede görünür: türle süzülür, MK- ile aranır, Logo ve emir süzgecinde çıkmaz, fiş açmaz', async () => {
    malzemeFisiLogoCozucusu(async () => new Map());
    const fisSayisi = async () => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_malzeme_fisi'))!.n;
    const once = await fisSayisi();
    const k = await kart();
    const c = await yon<MalKabulCevabi>('POST', '/stok/mal-kabul', { tur: 'diger', irsaliyeNo: 'IRS-DNM-1', satirlar: [{ malzemeId: k, miktar: '4' }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const mk = c.govde.belge;
    assert.equal(await fisSayisi(), once, 'mal kabul Logo fişi açmaz');

    const tur = await fisler('tur=mal_kabul');
    assert.equal(tur.durum, 200, JSON.stringify(tur.govde));
    malzemeFisleriCevabi.parse(tur.govde);
    assert.ok(tur.govde.satirlar.every((f) => f.tur === 'mal_kabul'));
    const satir = tur.govde.satirlar.find((f) => f.id === mk.id)!;
    assert.equal(satir.no, mk.no);
    assert.equal(satir.irsaliyeNo, 'IRS-DNM-1');
    assert.equal(satir.satirSayisi, 1);
    assert.equal(satir.logo.durum, 'gonderilmez');
    assert.equal(satir.gonderilebilir, false);
    assert.equal(satir.uretimEmriId, null);

    const tumu = await fisler('sayfaBoyu=200');
    const toplam = (await o().vt.tek<{ n: number }>(`SELECT (SELECT count(*) FROM stok_malzeme_fisi) + (SELECT count(*) FROM stok_mal_kabul)
      + (SELECT count(*) FROM stok_fis) + (SELECT count(*) FROM stok_toplama) AS n`))!.n;
    assert.equal(tumu.govde.toplam, Number(toplam));
    assert.ok(tumu.govde.satirlar.some((f) => f.tur === 'mal_kabul' && f.id === mk.id));
    assert.ok(tumu.govde.satirlar.some((f) => f.tur !== 'mal_kabul'), 'tümünde fişler de var');
    const zamanlar = tumu.govde.satirlar.map((f) => Date.parse(f.acilis));
    assert.deepEqual(zamanlar, [...zamanlar].sort((a, b) => b - a), 'açılışa göre en yeni önce');

    assert.deepEqual((await fisler(`metin=${encodeURIComponent(mk.no.toLowerCase())}`)).govde.satirlar.map((f) => [f.tur, f.id]), [['mal_kabul', mk.id]]);
    assert.deepEqual((await fisler(`tur=sayim_eksigi&metin=${mk.no}`)).govde.satirlar, []);
    assert.ok(!(await fisler('logoDurumu=gonderilmez')).govde.satirlar.some((f) => f.tur === 'mal_kabul'));
    assert.deepEqual((await fisler('tur=mal_kabul&logoDurumu=gonderilmez')).govde.satirlar, []);
    const e = await emir();
    await o().vt.tx((db) => emirAcildiYansit(db, { uretimEmriId: e, kisiId: yoneticiId, stoktanRezerve: false }));
    assert.ok((await fisler(`uretimEmriId=${e}`)).govde.satirlar.every((f) => f.tur !== 'mal_kabul'));
    assert.deepEqual((await fisler(`tur=mal_kabul&uretimEmriId=${e}`)).govde.satirlar, []);
  });

  test('belgeler (2023 b): teslim fişi ve toplama listesi Tümü\'de, hareket fişi yalnız kendi türünde; numarayla aranır, Logo ve emir süzgecinde çıkmaz', async () => {
    malzemeFisiLogoCozucusu(async () => new Map());
    const k = await kart();
    const c = await yon<MalKabulCevabi>('POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: k, miktar: '2' }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const tf = (await o().sahip.tek<{ id: number; no: string }>(
      "INSERT INTO stok_fis (no, cikis_nedeni, kisi_id) VALUES ('TF-DNM-1', 'numune', $1) RETURNING id, no", [yoneticiId]))!;
    const tl = (await o().sahip.tek<{ id: number; no: string }>(
      "INSERT INTO stok_toplama (no, ad, kisi_id) VALUES ('TL-DNM-1', 'Deneme listesi', $1) RETURNING id, no", [yoneticiId]))!;
    const hf = (await o().vt.tek<{ id: number; no: string }>('SELECT id, no FROM stok_hareket_fisi ORDER BY id DESC LIMIT 1'))!;

    const tumu = await fisler('sayfaBoyu=200');
    assert.equal(tumu.durum, 200, JSON.stringify(tumu.govde));
    malzemeFisleriCevabi.parse(tumu.govde);
    const tf1 = tumu.govde.satirlar.find((f) => f.tur === 'teslim_fisi' && f.id === tf.id);
    assert.equal(tf1?.no, 'TF-DNM-1');
    assert.equal(tf1?.logo.durum, 'gonderilmez');
    assert.equal(tf1?.gonderilebilir, false);
    assert.ok(tumu.govde.satirlar.some((f) => f.tur === 'toplama' && f.id === tl.id && f.no === 'TL-DNM-1'));
    assert.ok(!tumu.govde.satirlar.some((f) => f.tur === 'hareket_fisi'), 'hareket fişi Tümü\'de yok');

    const hfler = await fisler('tur=hareket_fisi&sayfaBoyu=200');
    assert.ok(hfler.govde.satirlar.length > 0 && hfler.govde.satirlar.every((f) => f.tur === 'hareket_fisi'));
    assert.ok(hfler.govde.satirlar.some((f) => f.id === hf.id && f.no === hf.no));
    assert.deepEqual((await fisler('tur=teslim_fisi&sayfaBoyu=200')).govde.satirlar.map((f) => f.tur).filter((t) => t !== 'teslim_fisi'), []);

    assert.deepEqual((await fisler('metin=tf-dnm-1')).govde.satirlar.map((f) => [f.tur, f.id]), [['teslim_fisi', tf.id]]);
    assert.deepEqual((await fisler(`metin=${encodeURIComponent(hf.no)}`)).govde.satirlar.map((f) => [f.tur, f.id]), [['hareket_fisi', hf.id]]);
    assert.deepEqual((await fisler('tur=toplama&metin=TF-DNM-1')).govde.satirlar, []);
    assert.deepEqual((await fisler('metin=YOK-123')).govde.satirlar, []);
    assert.deepEqual((await fisler('tur=teslim_fisi&logoDurumu=gonderilmez')).govde.satirlar, []);
    assert.deepEqual((await fisler('metin=TF-DNM-1&logoDurumu=gonderilmez')).govde.satirlar, []);
  });

  test('mal kabul listesi: stok okuyan görür; stok yetkisi olmayan 403, oturumsuz 401', async () => {
    // Stok sayfası ve işlemi olmayan rol.
    const bos = await o().sahip.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('mf_stoksuz', 'Stoksuz') RETURNING id");
    const yr = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    await o().vt.tx(async (db) => {
      const k = await yoneticiOlustur(db, { ad: 'Deneme yetkisiz', kullaniciAdi: 'yetkisiz', parola: PAROLA });
      await rolAta(db, yoneticiId, k, bos!.id);
      await rolAl(db, yoneticiId, k, yr!.id);
    });
    await giris('yetkisiz');
    const izinli = await istek<MalzemeFisleriCevabi>('kalite', 'GET', '/stok/malzeme-fisleri?tur=mal_kabul');
    assert.equal(izinli.durum, 200, JSON.stringify(izinli.govde));
    assert.ok(izinli.govde.satirlar.length > 0);
    assert.equal((await istek('yetkisiz', 'GET', '/stok/malzeme-fisleri?tur=mal_kabul')).durum, 403);
    assert.equal((await istek('oturumsuz', 'GET', '/stok/malzeme-fisleri?tur=mal_kabul')).durum, 401);
  });

  test('5459: müşterinin malı fişte görünür, Logo\'ya giden satırlarda yoktur; yalnız onun malı olan fiş gönderilmez', async () => {
    const [e, yalniz] = [await emir(), await emir()];
    const [onun, bizim] = [await kart(), await kart()];
    for (const k of [onun, bizim]) await malKabul(k, '9');
    const firma = (await o().sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme malzeme sahibi', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
    const sarf = async (k: number, uretimEmriId: number) => assert.equal((await yon('POST', '/stok/cikis', { malzemeId: k, konumId: await konumId('KABUL'), miktar: '2', cikisNedeni: 'uretime_sarf', uretimEmriId })).durum, 200);
    await sarf(onun, e);
    await sarf(bizim, e);
    await sarf(onun, yalniz);
    const sahibi = (tedarik: string[]) => o().sahip.sorgu(
      `UPDATE malzeme_katalog_karti SET sahip_firma_id = $2, kayit = jsonb_set(kayit, '{g}', jsonb_build_object('tedarik', $3::jsonb)) WHERE no = $1`, [onun, firma, JSON.stringify(tedarik)]);
    const [f, y] = [await emirFisi(e, 'sarf'), await emirFisi(yalniz, 'sarf')];
    const logo = async () => {
      const l = await o().vt.tx((db) => logoIcinMalzemeFisleri(db, [f.id, y.id]));
      return [f.id, y.id].map((id) => l.get(id)!.satirlar.length);
    };
    await sahibi(['Satın alma', 'Müşteri malzemesi']);
    assert.deepEqual(await logo(), [2, 1], 'birlikte seçilen kart bugünkü gibi gider');
    await sahibi(['Müşteri malzemesi']);
    assert.deepEqual(await logo(), [1, 0]);
    assert.deepEqual((await ayrinti(f.id)).satirlar.map((x) => [x.malzemeId, x.musteriMali]).sort((a, b) => Number(a[0]) - Number(b[0])), [[onun, true], [bizim, undefined]]);
    const sorulan: LogoDurumuSorusu[][] = [];
    malzemeFisiLogoCozucusu(async (_db, l) => {
      sorulan.push([...l]);
      return new Map(l.map((x) => [x.id, { durum: 'bekliyor', gonderimSekli: 'elle', neden: null, kayitNo: null, sonDeneme: null, sonrakiDeneme: null, denemeSayisi: 0, ardisikHata: 0 } satisfies LogoFisBilgisi]));
    });
    assert.deepEqual([(await emirFisi(e, 'sarf')).gonderilebilir, (await emirFisi(yalniz, 'sarf')).gonderilebilir], [true, false]);
    assert.equal(sorulan.flat().find((x) => x.id === y.id)?.satirVar, false);
  });

  test('5459: birlikte seçilen kartta Logo\'ya yalnız bizim partinin miktarı gider; müşterininki fişte ayrı satırdır', async () => {
    const [e, yalniz] = [await emir(), await emir()];
    const k = await kart();
    const firma = (await o().sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme parti sahibi', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
    await o().sahip.sorgu(`UPDATE malzeme_katalog_karti SET sahip_firma_id = $2, kayit = jsonb_set(kayit, '{g}', '{"tedarik": ["Satın alma", "Müşteri malzemesi"]}') WHERE no = $1`, [k, firma]);
    const lot = async (sahipFirmaId: number | null, miktar: string): Promise<number> => {
      const c = await yon('POST', '/stok/mal-kabul', { tur: 'diger', sahipFirmaId, satirlar: [{ malzemeId: k, miktar }] });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return (await o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [k]))!.id;
    };
    const [bizim, onun] = [await lot(null, '40'), await lot(firma, '60')];
    // Müşterinin partisi yalnız onun işine verilir.
    const p = (await o().sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, firma_id, olusturan_id) VALUES ('ORN.FIS', 'ORN', $1, $2) RETURNING id", [firma, yoneticiId]))!.id;
    await o().sahip.sorgu('UPDATE uretim_emri SET proje_id = $2 WHERE id = ANY($1::int[])', [[e, yalniz], p]);
    const sarf = async (partiId: number, miktar: string, uretimEmriId: number): Promise<void> => {
      const c = await yon('POST', '/stok/cikis', { malzemeId: k, partiId, konumId: await konumId('KABUL'), miktar, cikisNedeni: 'uretime_sarf', uretimEmriId });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    await sarf(bizim, '4', e);
    await sarf(onun, '6', e);
    await sarf(onun, '5', yalniz);
    const [f, y] = [await emirFisi(e, 'sarf'), await emirFisi(yalniz, 'sarf')];
    const l = await o().vt.tx((db) => logoIcinMalzemeFisleri(db, [f.id, y.id]));
    assert.deepEqual([f.id, y.id].map((id) => l.get(id)!.satirlar.map((x) => Number(x.miktar))), [[4], []]);
    assert.deepEqual((await ayrinti(f.id)).satirlar.map((x) => [Number(x.miktar), x.musteriMali]).sort((x, z) => Number(x[0]) - Number(z[0])), [[4, undefined], [6, true]]);
  });
});
