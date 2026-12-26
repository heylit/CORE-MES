import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { acikSiparisSatirlariCevabi, hareketlerCevabi, islerCevabi, type IsSatiri } from '#paylasilan/sozlesme/stok.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import * as servis from './servis.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

// 4615 (kullanıcı 18.12): satın alma talebindeki proje siparişte korunur ve depoya taşınır. Mal kabul aramasında emirsiz talebin projesi
// gelir (önce yalnız emrin projesi geliyordu); Depo işleri satırı ve Yapılanlar satırı projeyi kod ve adıyla taşır. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';

describe('4615: depo işlerinde ve yapılanlarda proje (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  let kisi = 0, ist = 0, tip = 0, firma = 0, talepSira = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  async function emir(projeId: number | null, malzemeNo: number | null = null): Promise<number> {
    return (await o().sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, proje_id, malzeme_no) VALUES ('ASA-P', 'Deneme', 5, $1, $2, $3, $4) RETURNING id",
      [ist, kisi, projeId, malzemeNo]))!.id;
  }
  const emirNo = async (id: number): Promise<string> => (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
  async function proje(kod: string, ad: string): Promise<number> {
    return (await o().sahip.tek<{ id: number }>('INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ($1, $2, $3) RETURNING id', [kod, ad, kisi]))!.id;
  }
  async function fasonIsi(emirId: number): Promise<number> {
    return (await o().sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, fason_firma_id) VALUES ($1, 1, 10, $2, 'Deneme fason', $3) RETURNING id",
      [emirId, tip, firma]))!.id;
  }
  async function talep(emirId: number | null, projeId: number | null = null): Promise<string> {
    talepSira += 1;
    const t = randomUUID();
    await o().sahip.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum, uretim_emri_id, proje_id) VALUES ($1, 2099, $2, $3, $4, $4, 'siparis_verildi', $5, $6)",
      [t, 94000 + talepSira, `Deneme talep ${talepSira}`, kisi, emirId, projeId]);
    return t;
  }
  // Açık sipariş satırı: talebin emri, birleşmiş talepte kalemin kaynak talebinin emri ve sipariş satırının iş emri (fason) ayrı verilir.
  let kartSira = 0;
  async function kart(tur: 'hammadde' | 'yarimamul' | 'hizmet', ek: { birim?: string; birimKg?: number; alisBirimi?: string; katsayi?: string } = {}): Promise<number> {
    kartSira += 1;
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ASA-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, hizmet_yonu, birim_agirlik_kg, alis_birimi, alis_katsayisi)
       VALUES ($1, $2, 'ASA-DNM-', $3, 'aktif', $4, $5, $5, $6, $7, $8, $9) RETURNING no`,
      [`asa-dnm-${kartSira}`, tur, kartSira, JSON.stringify({ id: `asa-dnm-${kartSira}`, com: { ad: `Deneme ${tur} ${kartSira}`, ...(ek.birim ? { birim: ek.birim } : {}) } }), kisi,
        tur === 'hizmet' ? 'alinan' : null, ek.birimKg ?? null, ek.alisBirimi ?? null, ek.katsayi ?? null]))!.no;
  }
  async function siparisSatiri(x: { kalem: string; tedarikci: string; miktar?: string; birim?: string; talepEmri?: number; talepProjesi?: number; kaynakEmri?: number; isEmri?: number; malzemeNo?: number; revizyon?: string; uygulanan?: number }): Promise<number> {
    const [t, kl, tk] = [await talep(x.talepEmri ?? null, x.talepProjesi ?? null), randomUUID(), randomUUID()];
    const kaynak = x.kaynakEmri === undefined ? null : await talep(x.kaynakEmri);
    const s = o().sahip;
    let katalog: string | null = null;
    if (x.malzemeNo !== undefined) {
      katalog = randomUUID();
      await s.sorgu('INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2)', [katalog, x.malzemeNo]);
    }
    await s.sorgu('INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, kaynak_talep_id, kaynak_sira, katalog_id, uygulanan_malzeme_no) VALUES ($1, $2, 1, $3, $4, $5, $6, $7)',
      [t, kl, x.kalem, kaynak, kaynak === null ? null : 1, katalog, x.uygulanan ?? null]);
    await s.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi, tedarikci_adi) VALUES ($1, $2, 'TRY', current_date, $3)", [t, tk, x.tedarikci]);
    await s.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [t]);
    await s.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id) VALUES ($1, $2)', [t, tk]);
    return (await s.tek<{ id: number }>("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim, is_emri_id, parca_revizyonu) VALUES ($1, $2, $3, $6, $7, $4, $5) RETURNING id",
      [t, tk, kl, x.isEmri ?? null, x.revizyon ?? null, x.miktar ?? '4', x.birim ?? 'adet']))!.id;
  }

  before(async () => {
    ortam = await testVeritabaniKur('stok_depo_isi_projesi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const yon = (await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!.id;
    for (const rol of ['depo', 'kalite', 'operator']) {
      const r = (await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]))!.id;
      await ortam.vt.tx(async (db) => {
        const k = await yoneticiOlustur(db, { ad: `Deneme ${rol}`, kullaniciAdi: rol, parola: PAROLA });
        await rolAta(db, kisi, k, r);
        await rolAl(db, kisi, k, yon);
      });
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: rol, parola: PAROLA } });
      assert.equal(g.statusCode, 200);
      cerezler.set(rol, String(g.headers['set-cookie']).split(';')[0] ?? '');
    }
    const s = ortam.sahip;
    const im = (await s.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('ASAM', 'Deneme merkezi') RETURNING id"))!.id;
    ist = (await s.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('ASAI', 'Deneme', $1, true) RETURNING id", [im]))!.id;
    tip = (await s.tek<{ id: number }>('SELECT id FROM istasyonlar_operasyon_tipi ORDER BY id LIMIT 1'))!.id;
    firma = (await s.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Fasoncu', 'tedarikci', $1) RETURNING id", [kisi]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  const al = async <T>(kim: string, url: string, sema: { parse: (x: unknown) => T }): Promise<T> => {
    const c = await app.inject({ method: 'GET', url, headers: { cookie: cerezler.get(kim) ?? '' } });
    assert.equal(c.statusCode, 200, c.body);
    return sema.parse(c.json());
  };

  test('mal kabul aramasında ve Depo işleri satırında proje: emirsiz talepte talebin projesi, emirli talepte emrin projesi, projesizde null', async () => {
    const [p1, p2] = [await proje('ORN.4615A', 'Deneme Proje Talep'), await proje('ORN.4615B', 'Deneme Proje Emir')];
    const fasonAdim = await fasonIsi(await emir(p2));
    const id = {
      talep: await siparisSatiri({ kalem: 'Deneme sac', tedarikci: 'Deneme Celik', talepProjesi: p1 }),
      emir: await siparisSatiri({ kalem: 'Deneme mil', tedarikci: 'Deneme Celik', talepEmri: await emir(p2) }),
      fason: await siparisSatiri({ kalem: 'Deneme kaplama', tedarikci: 'Deneme Fasoncu', isEmri: fasonAdim }),
      bos: await siparisSatiri({ kalem: 'Deneme eldiven', tedarikci: 'Deneme Sarf' }),
    };
    const arama = (await al('depo', '/api/stok/acik-siparis-satirlari', acikSiparisSatirlariCevabi)).satirlar;
    const proj = (x: number) => { const r = arama.find((y) => y.id === x); assert.ok(r, String(x)); return [r.projeId, r.projeAdi]; };
    assert.deepEqual(proj(id.talep), [p1, 'Deneme Proje Talep'], 'emirsiz talebin projesi mal kabulde düşmez');
    assert.deepEqual(proj(id.emir), [p2, 'Deneme Proje Emir']);
    assert.deepEqual(proj(id.bos), [null, null]);
    const isler = (await al('depo', '/api/stok/isler', islerCevabi)).satirlar;
    const isProjesi = (x: number, anahtar = `siparis:${x}`) => { const r = isler.find((y) => y.anahtar === anahtar); assert.ok(r, String(x)); return r.proje; };
    assert.deepEqual(isProjesi(id.talep), { id: p1, kod: 'ORN.4615A', ad: 'Deneme Proje Talep' });
    assert.deepEqual(isProjesi(id.emir), { id: p2, kod: 'ORN.4615B', ad: 'Deneme Proje Emir' });
    assert.deepEqual(isProjesi(id.fason, `fason:${fasonAdim}`), { id: p2, kod: 'ORN.4615B', ad: 'Deneme Proje Emir' }, 'fason gidiş ve dönüşünün tek satırında iş emrinin emrinin projesi (4699)');
    assert.equal(isProjesi(id.bos), null);
    // 5136: siparişin verildiği an ve veren satırda; fason satırı üretim yokken siparişinin anını taşır; son gelen önce.
    assert.ok(isler.every((s) => s.zaman !== null && s.kimden === 'Deneme Yönetici'), JSON.stringify(isler.map((s) => [s.anahtar, s.zaman, s.kimden])));
    const anlar = isler.map((s) => Date.parse(s.zaman!));
    assert.deepEqual(anlar, [...anlar].sort((a, b) => b - a));
    assert.equal(new Set(anlar).size, anlar.length, 'siparişler ayrı anlarda verildi');
    for (const s of isler) assert.ok(!('projeId' in s) && !('emirId' in s) && !('kabulSatirId' in s), 'iç bağ alanları istemciye gitmez');
  });

  test('Yapılanlar: mal kabul girişinde siparişin projesi, emirli harekette emrin projesi, bağsız harekette null', async () => {
    const s = o().sahip;
    const [p1, p2] = [await proje('ORN.4615C', 'Deneme Proje Kabul'), await proje('ORN.4615D', 'Deneme Proje Sarf')];
    const malzeme = await kart('hammadde');
    const konum = (await s.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const ekle = async (h: { tur: 'giris' | 'cikis'; giris?: 'mal_kabul'; emir?: number; neden?: string }): Promise<number> => (await s.tek<{ id: number }>(
      `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ($1, pg_current_xact_id(), $5) RETURNING id),
         h AS (INSERT INTO stok_hareketi (tur, malzeme_id, kaynak_konum_id, hedef_konum_id, miktar, giris_kaynagi, cikis_nedeni, uretim_emri_id, kisi_id, aciklama)
               VALUES ($1, $2, CASE WHEN $1 = 'cikis' THEN $3::int END, CASE WHEN $1 = 'giris' THEN $3::int END, 1, $4, $6, $7, $5, 'ORN 4615') RETURNING id),
         x AS (INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f)
       SELECT id::int FROM h`,
      [h.tur, malzeme, konum, h.giris ?? null, kisi, h.neden ?? null, h.emir ?? null]))!.id;
    const siparis = await siparisSatiri({ kalem: 'Deneme sac', tedarikci: 'Deneme Celik', talepProjesi: p1, malzemeNo: malzeme });
    const kabul = await ekle({ tur: 'giris', giris: 'mal_kabul' });
    const belge = (await s.tek<{ id: number }>("INSERT INTO stok_mal_kabul (no, tur, kisi_id) VALUES ('MK-ORN-4615', 'satin_alma', $1) RETURNING id", [kisi]))!.id;
    await s.sorgu('INSERT INTO stok_mal_kabul_satiri (mal_kabul_id, sira, malzeme_id, sayilan_miktar, konum_id, hareket_id, siparis_satir_id) VALUES ($1, 1, $2, 1, $3, $4, $5)',
      [belge, malzeme, konum, kabul, siparis]);
    const sarf = await ekle({ tur: 'cikis', neden: 'uretime_sarf', emir: await emir(p2) });
    const bagsiz = await ekle({ tur: 'cikis', neden: 'numune' });
    const l = (await al('depo', `/api/stok/hareketler?malzemeId=${malzeme}&sayfaBoyu=50`, hareketlerCevabi)).satirlar;
    const proj = (x: number) => { const r = l.find((y) => y.id === x); assert.ok(r, String(x)); return r.proje; };
    assert.deepEqual(proj(kabul), { id: p1, kod: 'ORN.4615C', ad: 'Deneme Proje Kabul' }, 'talepteki proje mal kabul hareketine taşınır');
    assert.deepEqual(proj(sarf), { id: p2, kod: 'ORN.4615D', ad: 'Deneme Proje Sarf' });
    assert.equal(proj(bagsiz), null);
  });

  // Test 2 tur 1: emirden proje alan üç kaynak (malzeme isteği, yoldaki teslim, ürün sevki) ve rafa işi (kabuldeki lot -> kabul satırı ->
  // sipariş satırı -> talep). Kayıtlar en az alanla doğrudan yazılır; okuyucunun bağı ve projeleriYaz'ın emir dalı ayrı ayrı ölçülür.
  test('Depo işleri: emirli istek, teslim ve sevk emrin projesiyle; rafa işi emirsiz talebin projesiyle gelir', async () => {
    const s = o().sahip;
    const [pe, pr] = [await proje('ORN.4615E', 'Deneme Proje Emirli Is'), await proje('ORN.4615R', 'Deneme Proje Rafa')];
    const e = await emir(pe);
    const bos = await emir(null);
    const malzeme = await kart('hammadde');
    const konum = (await s.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const depo = (await s.tek<{ id: number }>("SELECT id FROM stok_konum WHERE istasyon_id IS NULL AND tur <> 'kabul' AND id <> $1 ORDER BY id LIMIT 1", [konum]))!.id;
    const istek = async (emirId: number, no: string): Promise<number> => (await s.tek<{ id: number }>(
      "INSERT INTO stok_malzeme_istegi (no, kaynak_kimligi, malzeme_id, miktar, kisi_id, uretim_emri_id) VALUES ($1, $1, $2, 1, $3, $4) RETURNING id", [no, malzeme, kisi, emirId]))!.id;
    const [istekE, istekB] = [await istek(e, 'MI-ORN-4615E'), await istek(bos, 'MI-ORN-4615B')];
    const teslim = (await s.tek<{ id: number }>(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id, uretim_emri_id)
       VALUES ('TS-ORN-4615', 'ts-orn-4615', $1, 1, $2, $3, $4, $5) RETURNING id`, [malzeme, konum, depo, kisi, e]))!.id;
    const sevk = (await s.tek<{ id: number }>(
      "INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, adet, serbest_zamani, tasima) VALUES ('urun', 'gidis', $1, 2, now(), 'firma') RETURNING id", [e]))!.id;
    // Rafa: emirsiz, projeli talebin siparişinden kabul edilen lot KABUL'de bekler (hareket ve bakiye tek ifadede: defter eşitliği).
    const siparis = await siparisSatiri({ kalem: 'Deneme lot', tedarikci: 'Deneme Celik', talepProjesi: pr, malzemeNo: malzeme });
    const parti = (await s.tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, acan_kisi_id, lot_no) VALUES ($1, $2, 'LOT-ORN-4615') RETURNING id", [malzeme, kisi]))!.id;
    const hareket = (await s.tek<{ id: number }>(
      `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('giris', pg_current_xact_id(), $4) RETURNING id),
         h AS (INSERT INTO stok_hareketi (tur, malzeme_id, hedef_konum_id, parti_id, parti_secimi, miktar, giris_kaynagi, kisi_id, aciklama)
               VALUES ('giris', $1, $2, $3, 'giris', 3, 'mal_kabul', $4, 'ORN 4615 rafa') RETURNING id),
         x AS (INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f),
         b AS (INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, ilk_giris) VALUES ($1, $2, $3, 3, now()))
       SELECT id::int FROM h`, [malzeme, konum, parti, kisi]))!.id;
    const belge = (await s.tek<{ id: number }>("INSERT INTO stok_mal_kabul (no, tur, kisi_id) VALUES ('MK-ORN-4615R', 'satin_alma', $1) RETURNING id", [kisi]))!.id;
    await s.sorgu('INSERT INTO stok_mal_kabul_satiri (mal_kabul_id, sira, malzeme_id, sayilan_miktar, konum_id, hareket_id, siparis_satir_id, parti_id) VALUES ($1, 1, $2, 3, $3, $4, $5, $6)',
      [belge, malzeme, konum, hareket, siparis, parti]);

    const isler = (await al('depo', '/api/stok/isler', islerCevabi)).satirlar;
    const bul = (anahtar: string) => { const r = isler.find((y) => y.anahtar === anahtar); assert.ok(r, `${anahtar} yok: ${isler.map((y) => y.anahtar).join(', ')}`); return r; };
    const emirli = { id: pe, kod: 'ORN.4615E', ad: 'Deneme Proje Emirli Is' };
    assert.deepEqual(bul(`istek:${istekE}`).proje, emirli, 'malzeme isteği emrin projesiyle');
    assert.equal(bul(`istek:${istekB}`).proje, null, 'projesiz emrin isteği projesiz');
    assert.deepEqual(bul(`teslim:${teslim}`).proje, emirli, 'yoldaki teslim emrin projesiyle');
    assert.deepEqual(bul(`sevk:${sevk}`).proje, emirli, 'ürün sevki emrin projesiyle');
    const rafa = isler.filter((y) => y.tur === 'mal_kabul' && y.anahtar.startsWith('rafa:') && y.no === 'LOT-ORN-4615');
    assert.equal(rafa.length, 1, JSON.stringify(isler.filter((y) => y.anahtar.startsWith('rafa:')).map((y) => [y.anahtar, y.no])));
    assert.deepEqual(rafa[0]!.proje, { id: pr, kod: 'ORN.4615R', ad: 'Deneme Proje Rafa' }, 'rafa işi lotun siparişindeki talebin projesiyle');
  });

  test('5248: istek ve teslim satırının birimi kartın birimidir; kartta birim yoksa null; birimi kaydından gelen satır değişmez', async () => {
    const s = o().sahip;
    const [kg, birimsiz] = [await kart('hammadde', { birim: 'kg' }), await kart('hammadde')];
    const [k1, k2] = (await s.sorgu<{ id: number }>('SELECT id FROM stok_konum ORDER BY id LIMIT 2')).map((x) => x.id);
    const satir = async (no: string, malzeme: number): Promise<string[]> => {
      const istek = await s.tek<{ id: number }>("INSERT INTO stok_malzeme_istegi (no, kaynak_kimligi, malzeme_id, miktar, kisi_id) VALUES ($1, $1, $2, 51, $3) RETURNING id", [`MI-${no}`, malzeme, kisi]);
      const teslim = await s.tek<{ id: number }>(
        `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id)
         VALUES ($1, $1, $2, 51, $3, $4, $5) RETURNING id`, [`TS-${no}`, malzeme, k1, k2, kisi]);
      return [`istek:${istek!.id}`, `teslim:${teslim!.id}`];
    };
    const [dolu, bos] = [await satir('ORN-5248K', kg), await satir('ORN-5248B', birimsiz)];
    const isler = (await al('depo', '/api/stok/isler', islerCevabi)).satirlar;
    const oku = (l: string[]) => l.map((a) => { const r = isler.find((y) => y.anahtar === a); return [Number(r?.miktar), r?.birim]; });
    assert.deepEqual(oku(dolu), [[51, 'kg'], [51, 'kg']]);
    assert.deepEqual(oku(bos), [[51, null], [51, null]]);

    const g = await app.inject({ method: 'GET', url: '/api/oturum', headers: { cookie: cerezler.get('depo') ?? '' } });
    const depocu = (g.json() as { kullanici: Kullanici }).kullanici;
    const rafaOku = async (): Promise<IsSatiri[]> => (['adet', null] as const).map((birim, i) => ({
      anahtar: `rafa:${9050 + i}`, tur: 'mal_kabul', no: 'ORN', ozet: '', malzeme: 'Deneme', miktar: '4', birim, nereden: null, nereye: null,
      aciklama: '', durum: '', ton: 'bilgi', zaman: null, eylemler: [], etiket: null, ...{ malzemeId: kg },
    }));
    const c = await o().vt.tx((db) => servis.isler(db, depocu, { ...servis.IS_OKUYUCULARI, rafa: rafaOku }));
    assert.deepEqual([9050, 9051].map((i) => c.satirlar.find((x) => x.anahtar === `rafa:${i}`)?.birim), ['adet', null]);
  });

  test('5249: sayım farkı satırı kartın birimini ve kodunu yazar; kartta birim yoksa null', async () => {
    const s = o().sahip;
    const konum = (await s.tek<{ id: number }>('SELECT id FROM stok_konum ORDER BY id LIMIT 1'))!.id;
    const fark = async (malzeme: number): Promise<[string, string]> => {
      const f = await s.tek<{ id: number }>('INSERT INTO stok_sayim_farki (konum_id, malzeme_id, sistem_miktar, sayilan_miktar, sayan_kisi_id) VALUES ($1, $2, 51, 48.5, $3) RETURNING id::int AS id', [konum, malzeme, kisi]);
      return [`sayim-farki:${f!.id}`, (await s.tek<{ kod: string }>('SELECT stok_kodu AS kod FROM malzeme_katalog_karti WHERE no = $1', [malzeme]))!.kod];
    };
    const [[dolu, doluKod], [bos, bosKod]] = [await fark(await kart('hammadde', { birim: 'kg' })), await fark(await kart('hammadde'))];
    const isler = (await al('depo', '/api/stok/isler', islerCevabi)).satirlar;
    const oku = (a: string) => { const r = isler.find((y) => y.anahtar === a); return [r?.miktar, r?.birim, r?.malzemeKod, r?.aciklama]; };
    assert.deepEqual(oku(dolu), ['-2.5', 'kg', doluKod, 'Sistem 51, sayılan 48,5; Deneme Yönetici saydı.']);
    assert.deepEqual(oku(bos), ['-2.5', null, bosKod, 'Sistem 51, sayılan 48,5; Deneme Yönetici saydı.']);
  });

  test('yetki: depo işleri ucu stok okuması olmayan role 403 verir, proje sızmaz', async () => {
    await siparisSatiri({ kalem: 'Deneme gizli', tedarikci: 'Deneme Celik', talepProjesi: await proje('ORN.4615Y', 'Gizli Deneme Projesi') });
    const c = await app.inject({ method: 'GET', url: '/api/stok/isler', headers: { cookie: cerezler.get('operator') ?? '' } });
    assert.equal(c.statusCode, 403);
    assert.ok(!c.body.includes('Gizli Deneme Projesi'));
  });

  // 4638 D1-1, D1-6: emre bağlı her işte emir (no, ürün adı, adımın OP'si); emirsiz işte null; iç bağ alanları istemciye gitmez.
  test('4638 D1-1: istek, teslim, ürün sevki, emirli siparişin mal kabulü ve fason dönüşü emirle; emirsiz işte emir null', async () => {
    const s = o().sahip;
    const urun = await kart('yarimamul');
    const e = await emir(null, urun);
    const malzeme = await kart('hammadde');
    const konum = (await s.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const depo = (await s.tek<{ id: number }>("SELECT id FROM stok_konum WHERE istasyon_id IS NULL AND tur <> 'kabul' AND id <> $1 ORDER BY id LIMIT 1", [konum]))!.id;
    const istek = (await s.tek<{ id: number }>(
      "INSERT INTO stok_malzeme_istegi (no, kaynak_kimligi, malzeme_id, miktar, kisi_id, uretim_emri_id) VALUES ('MI-ORN-4638', 'MI-ORN-4638', $1, 1, $2, $3) RETURNING id", [malzeme, kisi, e]))!.id;
    const istekBos = (await s.tek<{ id: number }>(
      "INSERT INTO stok_malzeme_istegi (no, kaynak_kimligi, malzeme_id, miktar, kisi_id) VALUES ('MI-ORN-4638B', 'MI-ORN-4638B', $1, 1, $2) RETURNING id", [malzeme, kisi]))!.id;
    const teslim = (await s.tek<{ id: number }>(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id, uretim_emri_id)
       VALUES ('TS-ORN-4638', 'ts-orn-4638', $1, 1, $2, $3, $4, $5) RETURNING id`, [malzeme, konum, depo, kisi, e]))!.id;
    const sevk = (await s.tek<{ id: number }>(
      "INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, adet, serbest_zamani, tasima) VALUES ('urun', 'gidis', $1, 2, now(), 'firma') RETURNING id", [e]))!.id;
    const talepli = await siparisSatiri({ kalem: 'Deneme çubuk', tedarikci: 'Deneme Celik', talepEmri: e });
    const fasonAdim = await fasonIsi(e);
    const fasonlu = await siparisSatiri({ kalem: 'Deneme kaplama', tedarikci: 'Deneme Fasoncu', isEmri: fasonAdim });
    const bos = await siparisSatiri({ kalem: 'Deneme eldiven', tedarikci: 'Deneme Sarf' });
    const no = await emirNo(e);
    const urunAdi = (await s.tek<{ ad: string }>("SELECT kayit->'com'->>'ad' AS ad FROM malzeme_katalog_karti WHERE no = $1", [urun]))!.ad;
    const c = await app.inject({ method: 'GET', url: '/api/stok/isler', headers: { cookie: cerezler.get('depo') ?? '' } });
    assert.equal(c.statusCode, 200);
    const isler = islerCevabi.parse(c.json()).satirlar;
    const bul = (anahtar: string): IsSatiri => { const r = isler.find((y) => y.anahtar === anahtar); assert.ok(r, `${anahtar} yok`); return r; };
    const beklenen = { id: e, no, urun: urunAdi, opNo: null };
    for (const a of [`istek:${istek}`, `teslim:${teslim}`, `sevk:${sevk}`, `siparis:${talepli}`]) assert.deepEqual(bul(a).emir, beklenen, a);
    // 4699: parça gitmemiş adımın dönüşü gidişiyle tek satırdır; adımın OP'si gidişten gelir.
    assert.deepEqual(bul(`fason:${fasonAdim}`).emir, { ...beklenen, opNo: 10 });
    assert.ok(!isler.some((x) => x.anahtar === `siparis:${fasonlu}`), 'dönüş ayrıca gelmez');
    assert.equal(bul(`istek:${istekBos}`).emir, null);
    assert.equal(bul(`siparis:${bos}`).emir, null);
    for (const x of isler) assert.ok(!('opNo' in x) && !('isEmriId' in x) && !('fasonGidisi' in x), 'iç bağ alanları istemciye gitmez');
    assert.ok(!c.body.includes('fiyat') && !c.body.includes('birimFiyat'), 'satırda fiyat yok');
  });

  // 4638 D1-2 (Risk 5): kaynaklar arası birleşme; gidiş sevk kaynağında, dönüş sipariş kaynağından düşer; eylem gidişin kalem kimliği.
  test('4638 D1-2: aynı iş emrinin sevk gidişi ve fason siparişi tek satır, fason kartında bir kez sayılır; emir ve OP gidişin', async () => {
    const e = await emir(null);
    const is = await fasonIsi(e);
    const donus = await siparisSatiri({ kalem: 'Deneme galvaniz', tedarikci: 'Deneme Fasoncu', isEmri: is });
    const g = await app.inject({ method: 'GET', url: '/api/oturum', headers: { cookie: cerezler.get('depo') ?? '' } });
    const depocu = (g.json() as { kullanici: Kullanici }).kullanici;
    const sevkOku = async (): Promise<IsSatiri[]> => [{
      anahtar: 'sevk:9055', tur: 'sevk', no: 'ORN', ozet: 'Depodan çıkacak', malzeme: 'Deneme', miktar: '4', birim: null, nereden: 'Depo', nereye: 'Deneme Fasoncu',
      aciklama: 'ORN', durum: 'Bekliyor', ton: 'bilgi', zaman: null, eylemler: [{ anahtar: 'sevk-et', kayitId: 9055 }], etiket: null,
      ...{ emirId: e, opNo: 10, isEmriId: is, fasonGidisi: true },
    }];
    // Uydurma sevk satırının kalemi veritabanında yok: aynı adım gidecek işini de açmasın diye o kaynak boş verilir (gerçekte kalem ikisini ayırır).
    const c = await o().vt.tx((db) => servis.isler(db, depocu, { ...servis.IS_OKUYUCULARI, sevk: sevkOku, fasona: () => Promise.resolve([]) }));
    const f = c.satirlar.filter((x) => x.anahtar === `fason:${is}`);
    assert.equal(f.length, 1, c.satirlar.map((x) => x.anahtar).join(', '));
    assert.ok(!c.satirlar.some((x) => x.anahtar === `siparis:${donus}` || x.anahtar === 'sevk:9055'), 'gidiş ve dönüş ayrıca gelmez');
    assert.deepEqual(f[0]!.eylemler, [{ anahtar: 'sevk-et', kayitId: 9055 }]);
    assert.deepEqual(f[0]!.emir, { id: e, no: await emirNo(e), urun: null, opNo: 10 });
    assert.equal(c.sayilar.sevk, 0, 'birleşen satır sevk kartında sayılmaz');
    assert.equal(c.sayilar.fason, c.satirlar.filter((x) => x.tur === 'fason').length, 'fason kartında bir kez sayılır');
  });

  test('4661 D3: fason (hizmet) satırı işlenen malzemenin kodunu ve adını, kalite ve ölçüsünü taşır; hizmetsiz satırda null', async () => {
    const e = await emir(null);
    const is = await fasonIsi(e);
    const hizmet = await kart('hizmet');
    const parca = await kart('hammadde');
    await o().sahip.sorgu(`UPDATE malzeme_katalog_karti SET kalite_adi = 'S235 deneme', kayit = kayit || '{"form":"cubuk","dims":{"d":40,"l":1000}}' WHERE no = $1`, [parca]);
    const donus = await siparisSatiri({ kalem: 'Deneme ısıl işlem', tedarikci: 'Deneme Fasoncu', isEmri: is, malzemeNo: hizmet, uygulanan: parca });
    const duz = await siparisSatiri({ kalem: 'Deneme sac', tedarikci: 'Deneme Tedarikci' });
    const g = await app.inject({ method: 'GET', url: '/api/oturum', headers: { cookie: cerezler.get('depo') ?? '' } });
    const depocu = (g.json() as { kullanici: Kullanici }).kullanici;
    const c = await o().vt.tx((db) => servis.isler(db, depocu));
    assert.ok(!c.satirlar.some((x) => x.anahtar === `siparis:${donus}`), '4699: gidiş ve dönüş tek satır');
    const f = c.satirlar.find((x) => x.anahtar === `fason:${is}`)!;
    assert.match(f.islenen ?? '', /^ASA-DNM-\S+ · Deneme hammadde \d+$/);
    assert.equal(f.malzeme, 'Deneme ısıl işlem');
    assert.deepEqual([f.kalite, f.olcu], ['S235 deneme', 'Ø40×1000 mm']);
    // 4690: kod işlenen malzemenin kartındandır (hizmet kartının değil); kartsız satırda null.
    assert.equal(f.malzemeKod, f.islenen!.split(' · ')[0]);
    const d = c.satirlar.find((x) => x.anahtar === `siparis:${duz}`)!;
    assert.equal(d.islenen ?? null, null);
    assert.equal(d.malzemeKod, null);
  });

  // Risk (D1 bakışı): iki gidiş + bir dönüş ve bir gidiş + iki dönüşte birleşme yok; her kalem kendi satırı, anahtar tekil, sayılar tutarlı.
  test('4638 D1-3: parçalı gidiş ya da bölünmüş dönüşte satırlar olduğu gibi kalır', async () => {
    const g = await app.inject({ method: 'GET', url: '/api/oturum', headers: { cookie: cerezler.get('depo') ?? '' } });
    const depocu = (g.json() as { kullanici: Kullanici }).kullanici;
    const gidis = (e: number, is: number, kalemId: number): IsSatiri => ({
      anahtar: `sevk:${kalemId}`, tur: 'sevk', no: 'ORN', ozet: 'Depodan çıkacak', malzeme: 'Deneme', miktar: '2', birim: null, nereden: 'Depo', nereye: 'Deneme Fasoncu',
      aciklama: 'ORN', durum: 'Bekliyor', ton: 'bilgi', zaman: null, eylemler: [{ anahtar: 'sevk-et', kayitId: kalemId }], etiket: null,
      ...{ emirId: e, opNo: 10, isEmriId: is, fasonGidisi: true },
    });
    // İki gidiş + bir dönüş.
    const e1 = await emir(null);
    const is1 = await fasonIsi(e1);
    const d1 = await siparisSatiri({ kalem: 'Deneme galvaniz', tedarikci: 'Deneme Fasoncu', isEmri: is1 });
    // Bir gidiş + iki dönüş.
    const e2 = await emir(null);
    const is2 = await fasonIsi(e2);
    const d2a = await siparisSatiri({ kalem: 'Deneme galvaniz', tedarikci: 'Deneme Fasoncu', isEmri: is2 });
    const d2b = await siparisSatiri({ kalem: 'Deneme galvaniz', tedarikci: 'Deneme Fasoncu', isEmri: is2 });
    const sevkOku = async (): Promise<IsSatiri[]> => [gidis(e1, is1, 9101), gidis(e1, is1, 9102), gidis(e2, is2, 9201)];
    const c = await o().vt.tx((db) => servis.isler(db, depocu, { ...servis.IS_OKUYUCULARI, sevk: sevkOku }));
    const anahtarlar = c.satirlar.map((x) => x.anahtar);
    assert.equal(new Set(anahtarlar).size, anahtarlar.length, 'anahtar tekil');
    assert.ok(!anahtarlar.includes(`fason:${is1}`) && !anahtarlar.includes(`fason:${is2}`), anahtarlar.join(', '));
    for (const a of ['sevk:9101', 'sevk:9102', 'sevk:9201', `siparis:${d1}`, `siparis:${d2a}`, `siparis:${d2b}`]) assert.ok(anahtarlar.includes(a), `${a} listede`);
    for (const k of [9101, 9102, 9201]) assert.deepEqual(c.satirlar.find((x) => x.anahtar === `sevk:${k}`)!.eylemler, [{ anahtar: 'sevk-et', kayitId: k }]);
    assert.equal(c.sayilar.fason, c.satirlar.filter((x) => x.tur === 'fason').length);
    assert.equal(c.sayilar.sevk, c.satirlar.filter((x) => x.tur === 'sevk').length);
  });
});
