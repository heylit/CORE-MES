import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { adetEtkisiSemasi, type AdetEtkisi, type SiparisAyrintisi, type SiparisRevizyonlariCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { adetCozuculeriKaydet, type AdetCozuculeri } from './disari.ts';

// 4895 D1: üretim emri açılmış siparişte adet. Başlıktaki A ve E numaraları kabul maddeleridir. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
interface Hata { kod: string; mesaj: string; alan?: string; ayrinti?: { adetEtkisi?: unknown } }
interface Cevap<T = unknown> { durum: number; govde: T }

describe('UE-SA-12 sipariş adedi değişikliği (4895, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let firmaId = 0;
  let tipId = 0;
  let istasyonId = 0;
  let sayac = 0;
  let gercek: AdetCozuculeri | null = null;
  const cerezler = new Map<string, string>();
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  async function istek<T = unknown>(kisi: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerezler.get(kisi) ?? '', [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  const kisiEkle = async (kullaniciAdi: string, islemler: readonly string[]): Promise<void> => {
    const rol = await tek('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`rol_${kullaniciAdi}`]);
    for (const i of islemler) await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, i]);
    const yoneticiRolu = await tek("SELECT id FROM rol WHERE kod = 'yonetici'");
    await o().vt.tx(async (db) => {
      const k = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, k, rol);
      await rolAl(db, yoneticiId, k, yoneticiRolu);
    });
    await giris(kullaniciAdi);
  };
  const giris = async (kullaniciAdi: string): Promise<void> => {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    cerezler.set(kullaniciAdi, String(g.headers['set-cookie']).split(';')[0] ?? '');
  };
  const malzeme = async (tur = 'mamul', birim = 'adet'): Promise<number> => {
    sayac += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`ornad-${sayac}`, tur, sayac, JSON.stringify({ id: `ornad-${sayac}`, com: { ad: 'Deneme malzeme', birim } }), yoneticiId]))!.no;
  };
  interface Kalem { malzemeNo?: number; miktar?: number; partiler?: [string, number][]; karsilama?: string; takvim?: number[] }
  interface Sip { id: number; no: string; satirlar: number[] }
  // Onaylı sipariş; emirler onayda kendiliğinden açılır (taslak, rota bekler).
  const siparis = async (kalemler: Kalem[] = [{}], ek: { onaylama?: boolean; paraBirimi?: string } = {}): Promise<Sip> => {
    const malzemeler: number[] = [];
    for (const k of kalemler) malzemeler.push(k.malzemeNo ?? await malzeme());
    sayac += 1;
    const no = `ORN-AD-${String(sayac).padStart(4, '0')}`;
    const id = await tek(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, para_birimi, olusturan_id)
       VALUES ($1, 'taslak', $2, current_date, current_date + 30, 20, $3, $4) RETURNING id`, [no, firmaId, ek.paraBirimi ?? 'TRY', yoneticiId]);
    const satirlar: number[] = [];
    for (const [i, k] of kalemler.entries()) {
      const satir = await tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, $2, $3, $4, 100, $5) RETURNING id',
        [id, i + 1, malzemeler[i], k.miktar ?? 20, k.karsilama ?? 'uret']);
      for (const [j, [tur, adet]] of (k.partiler ?? []).entries()) {
        await o().sahip.sorgu('INSERT INTO siparisler_siparis_satiri_parti (satir_id, sira, emir_turu, adet) VALUES ($1, $2, $3, $4)', [satir, j + 1, tur, adet]);
      }
      for (const [j, adet] of (k.takvim ?? []).entries()) {
        await o().sahip.sorgu('INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, $2, $3, current_date + 20 + $2::int)', [satir, j + 1, adet]);
      }
      satirlar.push(satir);
    }
    if (ek.onaylama !== false) await onayla(id);
    return { id, no, satirlar };
  };
  const surum = async (id: number): Promise<number> => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM siparisler_siparis WHERE id = $1', [id]))!.surum;
  const komut = async (id: number, ad: string, ek: Record<string, unknown> = {}) => istek<Hata>('yonetici', 'POST', `/siparisler/${id}/${ad}`, { surum: await surum(id), ...ek });
  const onayla = async (id: number) => { const c = await komut(id, 'onayla'); assert.equal(c.durum, 200, JSON.stringify(c.govde)); };
  const geriAl = async (id: number) => { const c = await komut(id, 'onay-geri-al', { neden: 'Deneme geri alma' }); assert.equal(c.durum, 200, JSON.stringify(c.govde)); };
  const oku = async (id: number): Promise<SiparisAyrintisi> => {
    const c = await istek<SiparisAyrintisi>('yonetici', 'GET', `/siparisler/${id}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  interface Istek { fiyatsiz?: boolean; miktar?: Record<number, string | number>; partiler?: Record<number, number[]>; kisi?: string; adetOnayi?: string; ek?: Record<string, unknown>; kalemEk?: Record<string, unknown> }
  const govde = (s: SiparisAyrintisi, i: Istek) => ({
    firmaId: s.firmaId, musteriSiparisNo: s.musteriSiparisNo, siparisTarihi: s.siparisTarihi, termin: s.termin, paraBirimi: s.paraBirimi, kdvOrani: s.kdvOrani,
    odemeKosulu: s.odemeKosulu, aciklama: s.aciklama, ...(i.fiyatsiz ? { cezaOraniGun: null, cezaTavaniOrani: null, odemeVadesiGun: null } : { cezaOraniGun: s.cezaOraniGun, cezaTavaniOrani: s.cezaTavaniOrani, odemeVadesiGun: s.odemeVadesiGun }),
    satirlar: s.satirlar.map((k, j) => ({
      id: k.id, malzemeNo: k.malzemeNo, miktar: String(i.miktar?.[j] ?? k.siparisBirimi?.miktar ?? k.miktar), birimFiyat: i.fiyatsiz ? null : k.siparisBirimi?.birimFiyat ?? k.birimFiyat, termin: null, aciklama: k.aciklama,
      karsilama: k.karsilama, siparisBirimiId: k.siparisBirimi?.id ?? null, partiler: k.partiler.map((p, n) => ({ emirTuru: p.emirTuru, adet: String(i.partiler?.[j]?.[n] ?? p.adet), rotaId: p.rotaId })),
      ...i.kalemEk,
    })),
    surum: s.surum, gerekce: 'Müşteri adedi değiştirdi', ...(i.adetOnayi === undefined ? {} : { adetOnayi: i.adetOnayi }), ...i.ek,
  });
  const gonder = async (id: number, i: Istek, okunan?: SiparisAyrintisi) => istek<Hata & SiparisAyrintisi>(i.kisi ?? 'yonetici', 'POST', `/siparisler/${id}/yeni-surum`, govde(okunan ?? await oku(id), i));
  const etki = (c: Cevap<Hata>): AdetEtkisi => {
    assert.deepEqual([c.durum, c.govde.kod], [409, 'ONAY_GEREKLI'], JSON.stringify(c.govde));
    return adetEtkisiSemasi.parse(c.govde.ayrinti?.adetEtkisi);
  };
  // Sor, onayla, yaz; pencerede görünen etki döner.
  const degistir = async (id: number, i: Istek): Promise<AdetEtkisi> => {
    const e = etki(await gonder(id, i));
    const c = await gonder(id, { ...i, adetOnayi: e.ozet });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return e;
  };
  const red = (c: Cevap<Hata>, durum: number, mesaj: RegExp, alan?: string): void => {
    assert.equal(c.durum, durum, JSON.stringify(c.govde));
    assert.match(c.govde.mesaj, mesaj);
    if (alan !== undefined) assert.equal(c.govde.alan, alan);
  };
  interface EmirSatiri { id: number; no: string; durum: string; adet: number; parti: number | null; proje: number | null; tur: string; kaynak: string | null; teslim: string | null }
  const emirler = (satirId: number) => o().sahip.sorgu<EmirSatiri>(
    `SELECT id, emir_no AS no, durum, adet, siparis_parti_id AS parti, proje_id AS proje, emir_turu AS tur, acilis_kaynagi AS kaynak, teslim::text AS teslim
       FROM uretim_emri WHERE siparis_satiri_id = $1 ORDER BY id`, [satirId]);
  const ozet = async (satirId: number) => (await emirler(satirId)).map((e) => `${e.durum} ${String(e.adet)}`);
  const miktar = async (satirId: number) => (await o().sahip.tek<{ m: number }>('SELECT miktar::float8 AS m FROM siparisler_siparis_satiri WHERE id = $1', [satirId]))!.m;
  // Emre bir adım yazılır, çalışmaya başlar; sağlam verilirse sayılır.
  const baslat = async (emirId: number, saglam = 0): Promise<number> => {
    const adim = await tek(
      "INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id, durum, baslama) VALUES ($1, 1, 10, $2, 'Adım 1', $3, 'calisiyor', now()) RETURNING id", [emirId, tipId, istasyonId]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'basladi', baslama = now(), istasyon_id = $2, rota_bekliyor = false WHERE id = $1", [emirId, istasyonId]);
    if (saglam > 0) await say(emirId, adim, saglam);
    return adim;
  };
  const say = (emirId: number, adim: number, adet: number) => o().sahip.sorgu(
    "INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, is_emri_id) VALUES ($1, $2, $3, 'saglam', $4, $5)", [emirId, yoneticiId, istasyonId, adet, adim]);
  // Emrin ürününden depodan çıkmış (ya da yalnız işe girmiş) sevk kalemi.
  const sevk = (emirId: number, adet: number, cikti = true) => tek(
    `INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, firma_id, malzeme_no, adet, serbest_zamani, tasima, depo_zamani, depo_kisi_id, son_yazan_kisi_id, son_yazan_yer, son_yazan_zamani)
     SELECT 'urun', 'gidis', id, $2, malzeme_no, $3, now(), 'firma', CASE WHEN $4 THEN now() END, CASE WHEN $4 THEN $5::int END, $5, 'tum-isler', now() FROM uretim_emri WHERE id = $1 RETURNING id`,
    [emirId, firmaId, adet, cikti, yoneticiId]);
  const fatura = (siparisId: number, tutar: number, paraBirimi = 'TRY') => tek(
    `INSERT INTO finans_belge (yon, tur, kategori, firma_id, belge_tarihi, vade, para_birimi, kur, tutar, kdv_orani, siparis_id, olusturan_id)
     VALUES ('gelir', 'fatura', 'urun_satisi', $1, current_date, current_date, $2, 1, $3, 20, $4, $5) RETURNING id`, [firmaId, paraBirimi, tutar, siparisId, yoneticiId]);
  // Adet değişikliğinin dokunabileceği her kayıt; onaysız istekte ve rette biri bile değişmez.
  const izi = (id: number) => o().sahip.tek<Record<string, unknown>>(
    `SELECT (SELECT surum FROM siparisler_siparis WHERE id = $1) AS surum, (SELECT string_agg(miktar::text, ',' ORDER BY id) FROM siparisler_siparis_satiri WHERE siparis_id = $1) AS miktar,
            (SELECT string_agg(id || ':' || adet || ':' || durum || ':' || surum, ',' ORDER BY id) FROM uretim_emri) AS emirler, (SELECT count(*)::int FROM siparisler_siparis_revizyonu) AS surumler,
            (SELECT count(*)::int FROM bildirim_kaydi) AS bildirimler, (SELECT count(*)::int FROM uretim_emirleri_adet_degisimi) AS izler,
            (SELECT string_agg(tutar::text, ',' ORDER BY id) FROM finans_beklenen_tahsilat WHERE siparis_id = $1) AS tahsilat`, [id]);

  before(async () => {
    ortam = await testVeritabaniKur('uretim_siparis_adedi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    firmaId = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri', 'musteri', $1) RETURNING id", [yoneticiId]);
    const im = await tek("INSERT INTO is_merkezi (kod, ad) VALUES ('ADTM', 'Deneme Merkezi') RETURNING id");
    istasyonId = await tek("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('ADTI', 'Deneme İstasyonu', $1) RETURNING id", [im]);
    tipId = await tek("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup, varsayilan_ayar_dk, varsayilan_birim_dk, varsayilan_istasyon_id) VALUES ('ADT-T', 'Deneme tipi', 'TAL', 7, 2, $1) RETURNING id", [istasyonId]);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    await kisiEkle('onayci', ['siparisler.oku', 'siparisler.onayla', 'siparisler.fiyat-oku']);
    await kisiEkle('fiyatsiz', ['siparisler.oku', 'siparisler.onayla', 'uretim-emirleri.emir-ac']);
    await kisiEkle('okuyan', ['siparisler.oku']);
    await kisiEkle('plancilik', ['uretim-emirleri.oku', 'uretim-emirleri.duzenle']);
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, yoneticiId));
    gercek = adetCozuculeriKaydet(null);
    adetCozuculeriKaydet(gercek);
  });
  after(async () => { adetCozuculeriKaydet(gercek); await ortam?.kaldir(); });

  test('A1, A16, A38: istek önce etkiyi döner ve hiçbir şey yazmaz; onayla aynı emir büyür, sürüm geçmişi ve emrin izi kişi ve gerekçeyle yazılır', async () => {
    const s = await siparis();
    const once = await izi(s.id);
    const e = etki(await gonder(s.id, { miktar: { 0: 30 } }));
    assert.deepEqual(await izi(s.id), once, 'onaysız istek hiçbir şey yazmaz');
    const [emir] = await emirler(s.satirlar[0]!);
    assert.deepEqual(e.kalemler.map((k) => [k.sira, k.birim, k.eski, k.yeni, k.sevkEdilen, k.emirler, k.notlar]), [[1, 'adet', 20, 30, 0, [{ no: emir!.no, tur: 'seri', islem: 'buyur', eski: 20, yeni: 30, rota: null }], []]]);
    assert.deepEqual(e.uyarilar, []);
    const c = await gonder(s.id, { miktar: { 0: 30 }, adetOnayi: e.ozet });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([await miktar(s.satirlar[0]!), await ozet(s.satirlar[0]!)], [30, ['taslak 30']]);
    const g = await istek<SiparisRevizyonlariCevabi>('okuyan', 'GET', `/siparisler/${s.id}/surumler`);
    assert.deepEqual(g.govde.revizyonlar.map((r) => [r.revNo, r.gerekce, r.kisi, r.degisiklikler.map((d) => [d.alan, d.kalemSira, d.eski === null ? null : Number(d.eski), d.yeni])]), [
      [1, 'Müşteri adedi değiştirdi', 'Deneme Yönetici', [['miktar', 1, 20, '30'], ['emir', 1, null, `${emir!.no} 20 → 30`]]],
    ]);
    assert.deepEqual(await o().sahip.tek('SELECT eski_adet AS eski, yeni_adet AS yeni, kisi_id AS kisi, neden FROM uretim_emirleri_adet_degisimi WHERE uretim_emri_id = $1', [emir!.id]),
      { eski: 20, yeni: 30, kisi: yoneticiId, neden: `Sipariş ${s.no} yeni sürüm: Müşteri adedi değiştirdi` });
    const t = await o().sahip.tek<{ tutar: number }>('SELECT tutar::float8 AS tutar FROM finans_beklenen_tahsilat WHERE siparis_id = $1', [s.id]);
    assert.equal(t?.tutar, 3600, 'A37: 30 x 100, %20 KDV');
  });

  test('A3, A16: başlamış emir kalır, fark aynı kalem ve projede ikinci taslak emir olur; soru emir numarası harcamaz, onayda yeniden sorulmaz', async () => {
    const s = await siparis();
    const satir = s.satirlar[0]!;
    const ilk = (await emirler(satir))[0]!;
    await baslat(ilk.id, 5);
    const e = etki(await gonder(s.id, { miktar: { 0: 30 } }));
    assert.deepEqual(e.kalemler[0]?.emirler, [{ no: null, tur: 'seri', islem: 'yeni', eski: null, yeni: 10, rota: null }]);
    assert.equal(etki(await gonder(s.id, { miktar: { 0: 30 } })).ozet, e.ozet, 'aynı durum aynı özet');
    assert.equal((await gonder(s.id, { miktar: { 0: 30 }, adetOnayi: e.ozet })).durum, 200);
    const [a, b] = await emirler(satir);
    assert.deepEqual([[a!.durum, a!.adet], [b!.durum, b!.adet, b!.proje, b!.tur, b!.kaynak]], [['basladi', 20], ['taslak', 10, ilk.proje, 'seri', 'siparis_onayi']]);
    const son = await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emri WHERE id > $1 AND id < $2', [ilk.id, b!.id]);
    assert.deepEqual([b!.id - ilk.id - 1, son!.n], [0, 0], 'emir kimliği atlamaz');
    // A8, A9: ikinci emir küçülür, sonra iptal olur; ilk emrin fazlası söylenir.
    await degistir(s.id, { miktar: { 0: 24 } });
    assert.deepEqual(await ozet(satir), ['basladi 20', 'taslak 4']);
    const f = await degistir(s.id, { miktar: { 0: 18 } });
    assert.deepEqual(await ozet(satir), ['basladi 20', 'iptal 4']);
    assert.match(f.kalemler[0]?.notlar.join(' ') ?? '', new RegExp(`2 adet fazla üretilecek: ${ilk.no} 20 kalır`));
    // E3: iptal edilen geri açılmaz, eksik kalan yeni emirdir.
    await degistir(s.id, { miktar: { 0: 30 } });
    assert.deepEqual(await ozet(satir), ['basladi 20', 'iptal 4', 'taslak 10']);
  });

  test('A4, A5, A6: başlamış emirde azalış siparişi değiştirir, emri değiştirmez; alt sınır depodan çıkan adettir', async () => {
    const s = await siparis();
    const satir = s.satirlar[0]!;
    const emir = (await emirler(satir))[0]!;
    await baslat(emir.id, 15);
    const cikis = await sevk(emir.id, 8);
    const e = await degistir(s.id, { miktar: { 0: 12 } });
    assert.equal(e.kalemler[0]?.sevkEdilen, 8);
    assert.match(e.kalemler[0]!.notlar[0]!, /^8 adet fazla üretilecek: /);
    assert.equal(e.kalemler[0]!.notlar[1], '3 adet fazla üretildi, stokta kalır.');
    assert.deepEqual([await miktar(satir), await ozet(satir)], [12, ['basladi 20']]);
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET adet = 12 WHERE id = $1', [cikis]);
    const once = await izi(s.id);
    red(await gonder(s.id, { miktar: { 0: 11 } }), 409, /^En az 12 olabilir: 12 adet sevk edildi\.$/, 'satirlar.0.miktar');
    assert.deepEqual(await izi(s.id), once);
    // E4: azalıp geri çıkan siparişte emir açılmaz, büyümez.
    await degistir(s.id, { miktar: { 0: 20 } });
    assert.deepEqual([await miktar(satir), await ozet(satir)], [20, ['basladi 20']]);
  });

  test('E7: geri alınan çıkış sayılmaz; A29: sevkteki çıkmamış yük durdurmaz, işi yazılır', async () => {
    const s = await siparis();
    const emir = (await emirler(s.satirlar[0]!))[0]!;
    const kalem = await sevk(emir.id, 15);
    red(await gonder(s.id, { miktar: { 0: 12 } }), 409, /En az 15 olabilir/);
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET depo_zamani = NULL, depo_kisi_id = NULL WHERE id = $1', [kalem]);
    const e = await degistir(s.id, { miktar: { 0: 12 } });
    assert.ok(e.kalemler[0]?.notlar.some((n) => n.startsWith('Sevke alınan 15 adet yeni adedi 3 aşıyor')), JSON.stringify(e.kalemler[0]?.notlar));
  });

  test('A2, A7, A9b: planlı emir büyür ve küçülür; terminaldeki, malzemesi çıkmış emirde ikinci emir açılır; planlı emir sıfıra inse de iptal edilmez', async () => {
    const s = await siparis();
    const satir = s.satirlar[0]!;
    const emir = (await emirler(satir))[0]!;
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli', rota_bekliyor = false WHERE id = $1", [emir.id]);
    const e = await degistir(s.id, { miktar: { 0: 30 } });
    assert.ok(e.kalemler[0]?.notlar.some((n) => n.startsWith(`${emir.no}: Plan yeniden yapılana kadar`)), 'K6: 4474 uyarısı pencerede');
    await degistir(s.id, { miktar: { 0: 12 } });
    assert.deepEqual(await ozet(satir), ['planli 12']);
    adetCozuculeriKaydet({ ...gercek!, malzemeCiktiMi: async (_db, id) => id === emir.id });
    try { await degistir(s.id, { miktar: { 0: 20 } }); } finally { adetCozuculeriKaydet(gercek); }
    assert.deepEqual(await ozet(satir), ['planli 12', 'taslak 8']);
    const ikinci = (await emirler(satir))[1]!;
    await baslat(emir.id);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli', rota_bekliyor = false WHERE id = $1", [ikinci.id]);
    const f = await degistir(s.id, { miktar: { 0: 12 } });
    assert.deepEqual([f.kalemler[0]?.emirler, await ozet(satir)], [[], ['basladi 12', 'planli 8']]);
    assert.match(f.kalemler[0]?.notlar.join(' ') ?? '', new RegExp(`8 adet fazla üretilecek: .*${ikinci.no} 8 kalır`));
  });

  test('A13, A14, E6: bitmiş emir vardır sayılır ve ikinci emir açılır; emri iptal edilmiş ya da ayarı kapalı siparişte açılmaz, nedeni yazar', async () => {
    const bitmis = await siparis();
    const emir = (await emirler(bitmis.satirlar[0]!))[0]!;
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = adet, istasyon_id = $2, rota_bekliyor = false WHERE id = $1", [emir.id, istasyonId]);
    await degistir(bitmis.id, { miktar: { 0: 30 } });
    assert.deepEqual(await ozet(bitmis.satirlar[0]!), ['bitti 20', 'taslak 10']);

    const iptal = await siparis();
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE siparis_satiri_id = $1", [iptal.satirlar[0]]);
    const e = await degistir(iptal.id, { miktar: { 0: 30 } });
    assert.match(e.kalemler[0]?.notlar[0] ?? '', /^10 adet için emir yok\. Kalemin açık ya da bitmiş emri yok/);
    assert.deepEqual([await miktar(iptal.satirlar[0]!), await ozet(iptal.satirlar[0]!)], [30, ['iptal 20']]);

    const kapali = await siparis();
    await baslat((await emirler(kapali.satirlar[0]!))[0]!.id);
    await ayarYaz(false);
    try {
      const k = await degistir(kapali.id, { miktar: { 0: 30 } });
      assert.match(k.kalemler[0]?.notlar[0] ?? '', /ayarı kapalı/);
      assert.deepEqual(await ozet(kapali.satirlar[0]!), ['basladi 20']);
    } finally { await ayarYaz(true); }
  });
  const ayarYaz = async (acik: boolean) => {
    if (acik) await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.siparis-onayinda-ac'");
    else await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.siparis-onayinda-ac', 'false', $1)", [yoneticiId]);
  };

  test('A15, A17, A18, E9, E10: SmartES emri değişmez; karar değişince yeniden sorulur, yalnız sayım artınca sorulmaz; eski onay yeni miktarda geçmez', async () => {
    const s = await siparis();
    const satir = s.satirlar[0]!;
    const emir = (await emirler(satir))[0]!;
    const e = etki(await gonder(s.id, { miktar: { 0: 30 } }));
    const adim = await baslat(emir.id, 1);
    const yeni = etki(await gonder(s.id, { miktar: { 0: 30 }, adetOnayi: e.ozet }));
    assert.notEqual(yeni.ozet, e.ozet, 'A17');
    assert.equal(yeni.kalemler[0]?.emirler[0]?.islem, 'yeni');
    assert.equal(etki(await gonder(s.id, { miktar: { 0: 40 }, adetOnayi: yeni.ozet })).kalemler[0]?.yeni, 40, 'E10');
    await say(emir.id, adim, 3);
    assert.equal((await gonder(s.id, { miktar: { 0: 30 }, adetOnayi: yeni.ozet })).durum, 200, 'A18');
    assert.deepEqual(await ozet(satir), ['basladi 20', 'taslak 10']);
  });

  test('onayın özeti sevk edileni, kalem adedini ve dağılımı da taşır: emir kararı aynı kalsa bile değişen istek yeniden sorulur', async () => {
    // Başlamış emirler azalışta olduğu gibi kalır; araya giren sevk emir kararını değiştirmez.
    const s = await siparis([{ partiler: [['fai', 5], ['seri', 15]] }]);
    const [f, r] = await emirler(s.satirlar[0]!);
    for (const e of [f!, r!]) await baslat(e.id);
    const e1 = etki(await gonder(s.id, { miktar: { 0: 18 }, partiler: { 0: [5, 13] } }));
    const cikan = await sevk(r!.id, 4);
    const e2 = etki(await gonder(s.id, { miktar: { 0: 18 }, partiler: { 0: [5, 13] }, adetOnayi: e1.ozet }));
    assert.deepEqual([e2.kalemler[0]?.sevkEdilen, e2.kalemler[0]?.notlar], [4, e1.kalemler[0]?.notlar], 'emir kararı aynı, sevk edilen değişti');
    assert.notEqual(e2.ozet, e1.ozet);
    await o().sahip.sorgu('DELETE FROM sevkiyat_bekleyen WHERE id = $1', [cikan]);

    const t = await siparis([{ karsilama: 'stok', partiler: [['fai', 5], ['seri', 15]] }]);
    const ilk = etki(await gonder(t.id, { miktar: { 0: 18 }, partiler: { 0: [5, 13] } }));
    const kayan = etki(await gonder(t.id, { miktar: { 0: 18 }, partiler: { 0: [3, 15] }, adetOnayi: ilk.ozet }));
    assert.deepEqual([kayan.kalemler[0]?.emirler, kayan.ozet === ilk.ozet], [[], false], 'aynı toplam, başka dağılım');
    etki(await gonder(t.id, { miktar: { 0: 16 }, partiler: { 0: [3, 13] }, adetOnayi: kayan.ozet }));
    assert.equal(await miktar(t.satirlar[0]!), 20);
  });

  test('emri değişmeyen azalış da plancıya ve sürüm geçmişine fazlasıyla yazılır; kartı artık üretilmeyen kalemde ikinci emir açılmaz', async () => {
    const s = await siparis();
    const emir = (await emirler(s.satirlar[0]!))[0]!;
    await baslat(emir.id);
    await degistir(s.id, { miktar: { 0: 12 } });
    const b = await o().sahip.sorgu<{ metin: string }>("SELECT metin FROM bildirim_kaydi WHERE tur = 'uretim-emirleri.siparis-adedi-degisti' AND baslik LIKE '%' || $1", [s.no]);
    assert.ok(b.length > 0 && b.every((x) => x.metin.includes('8 adet fazla üretilecek')), JSON.stringify(b));
    const g = (await istek<{ revizyonlar: { degisiklikler: { alan: string; yeni: string | null }[] }[] }>('yonetici', 'GET', `/siparisler/${String(s.id)}/surumler`)).govde;
    assert.match(g.revizyonlar[0]?.degisiklikler.find((x) => x.alan === 'emir')?.yeni ?? '', /^8 adet fazla üretilecek/);

    const u = await siparis();
    await baslat((await emirler(u.satirlar[0]!))[0]!.id);
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET onay_durumu = 'pasif' WHERE no = (SELECT malzeme_no FROM siparisler_siparis_satiri WHERE id = $1)", [u.satirlar[0]]);
    const e = await degistir(u.id, { miktar: { 0: 30 } });
    assert.match(e.kalemler[0]?.notlar[0] ?? '', /üretilebilir değil/);
    assert.deepEqual(await ozet(u.satirlar[0]!), ['basladi 20']);
  });

  test('A19, E8: başkasının değiştirdiği siparişte etki sorulmadan eski sürüm reddi; çift gönderimde bir sürüm ve bir emir', async () => {
    const s = await siparis();
    await baslat((await emirler(s.satirlar[0]!))[0]!.id);
    const okunan = await oku(s.id);
    const e = etki(await gonder(s.id, { miktar: { 0: 30 } }, okunan));
    const [a, b] = await Promise.all([1, 2].map(() => gonder(s.id, { miktar: { 0: 30 }, adetOnayi: e.ozet }, okunan)));
    assert.deepEqual([a!.durum, b!.durum].sort(), [200, 409]);
    const kaybeden = a!.durum === 409 ? a! : b!;
    assert.notEqual(kaybeden.govde.kod, 'ONAY_GEREKLI');
    assert.deepEqual(await ozet(s.satirlar[0]!), ['basladi 20', 'taslak 10']);
    assert.notEqual((await gonder(s.id, {}, okunan)).govde.kod, 'ONAY_GEREKLI', 'eski gövdedeki 20, 30 olan siparişte değişiklik gibi sorulmaz');
  });

  test('A22, E21: adet faturalanan tutarın altına inmez, iptal edilen fatura sayılmaz; başka para biriminde uyarır; iletide tutar yok', async () => {
    const s = await siparis();
    const f = await fatura(s.id, 1500);
    red(await gonder(s.id, { miktar: { 0: 12 }, kisi: 'fiyatsiz', fiyatsiz: true }), 409, /^Faturalanan tutarın altına inilemez; önce iade faturası kesin ya da faturayı iptal edin\.$/, 'satirlar.0.miktar');
    etki(await gonder(s.id, { miktar: { 0: 15 } }));
    etki(await gonder(s.id, { miktar: { 0: 30 } }));
    await o().sahip.sorgu("UPDATE finans_belge SET durum = 'iptal', iptal_zamani = now(), iptal_eden_id = $2, iptal_nedeni = 'Deneme' WHERE id = $1", [f, yoneticiId]);
    etki(await gonder(s.id, { miktar: { 0: 12 } }));
    await fatura(s.id, 5000, 'EUR');
    const e = etki(await gonder(s.id, { miktar: { 0: 12 }, kisi: 'fiyatsiz', fiyatsiz: true }));
    assert.match(e.uyarilar[0] ?? '', /başka para biriminde faturası var/);
    assert.doesNotMatch(JSON.stringify(e), /TRY|EUR|5000|1500|100\.0/);
  });

  test('A23, E1, E2: partili kalemde her parti kendi emriyle değişir, toplam tutmazsa ret; elle açılmış FAI sayılır ama değişmez', async () => {
    const s = await siparis([{ miktar: 100, partiler: [['fai', 10], ['seri', 90]] }]);
    const satir = s.satirlar[0]!;
    await baslat((await emirler(satir))[0]!.id);
    red(await gonder(s.id, { miktar: { 0: 110 } }), 400, /toplam/i, 'satirlar.0.partiler');
    const e = await degistir(s.id, { miktar: { 0: 110 }, partiler: { 0: [10, 100] } });
    assert.deepEqual(e.kalemler[0]?.emirler.map((x) => [x.tur, x.eski, x.yeni]), [['seri', 90, 100]]);
    assert.deepEqual(await ozet(satir), ['basladi 10', 'taslak 100']);
    assert.deepEqual((await oku(s.id)).satirlar[0]?.partiler.map((p) => Number(p.adet)), [10, 100]);
    const g = await istek<SiparisRevizyonlariCevabi>('yonetici', 'GET', `/siparisler/${s.id}/surumler`);
    assert.ok(g.govde.revizyonlar[0]?.degisiklikler.some((d) => d.alan === 'partiler' && d.eski === '10 FAI, 90 Seri' && d.yeni === '10 FAI, 100 Seri'));

    const d = await siparis();
    const ilk = (await emirler(d.satirlar[0]!))[0]!;
    await baslat(ilk.id);
    await o().sahip.sorgu(
      `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no, siparis_satiri_id, proje_id, emir_turu)
       SELECT 'ORN-FAI-1', parca_no, parca_ad, 1, acan_id, malzeme_no, siparis_satiri_id, proje_id, 'fai' FROM uretim_emri WHERE id = $1`, [ilk.id]);
    const x = await degistir(d.id, { miktar: { 0: 30 } });
    assert.ok(x.kalemler[0]?.notlar.includes('ORN-FAI-1: FAI emrinin 1 adedi toplama dahil, değişmez.'), JSON.stringify(x.kalemler[0]?.notlar));
    assert.deepEqual((await emirler(d.satirlar[0]!)).map((e2) => [e2.tur, e2.adet]), [['seri', 20], ['fai', 1], ['seri', 9]]);
  });

  test('A28: satış birimli kalemde miktar o birimde yazılır, kayıtlı katsayıyla çevrilir', async () => {
    const birim = await tek("INSERT INTO siparisler_siparis_birimi (ad, katsayi, temel_birim, olusturan_id) VALUES ('Deneme paket', 12, 'adet', $1) RETURNING id", [yoneticiId]);
    const s = await siparis([{ miktar: 24 }], { onaylama: false });
    await o().sahip.sorgu('UPDATE siparisler_siparis_satiri SET siparis_birimi_id = $2, birim_miktari = 2, birim_katsayisi = 12, birim_fiyati = 1200 WHERE id = $1', [s.satirlar[0], birim]);
    await onayla(s.id);
    const e = await degistir(s.id, { miktar: { 0: 3 } });
    assert.deepEqual([e.kalemler[0]?.eski, e.kalemler[0]?.yeni, await miktar(s.satirlar[0]!), await ozet(s.satirlar[0]!)], [24, 36, 36, ['taslak 36']]);
    assert.equal(Number((await oku(s.id)).satirlar[0]?.siparisBirimi?.miktar), 3);
    red(await gonder(s.id, { miktar: { 0: '3.1' } }), 400, /tam sayı/, 'satirlar.0.miktar');
  });

  test('A30, A30b, A30c: geri alınan onayda ikinci emir kaleminde kalır, yeniden onayda üçüncü emir açılmaz; duran emir iptalse eksik açılır', async () => {
    const m = await malzeme();
    const s = await siparis([{ malzemeNo: m }, { malzemeNo: m, miktar: 7 }]);
    const [a, b] = s.satirlar as [number, number];
    await baslat((await emirler(a))[0]!.id);
    await degistir(s.id, { miktar: { 0: 30 } });
    await geriAl(s.id);
    assert.deepEqual([await ozet(a), (await emirler(b)).length], [['basladi 20', 'taslak 10'], 0]);
    await onayla(s.id);
    assert.deepEqual([await ozet(a), await ozet(b)], [['basladi 20', 'taslak 10'], ['taslak 7']]);

    const t = await siparis();
    const ilk = (await emirler(t.satirlar[0]!))[0]!;
    await baslat(ilk.id);
    await degistir(t.id, { miktar: { 0: 30 } });
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'iptal', bitis = now() WHERE uretim_emri_id = $1", [ilk.id]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), baslama = NULL WHERE id = $1", [ilk.id]);
    await geriAl(t.id);
    await onayla(t.id);
    const acik = (await emirler(t.satirlar[0]!)).filter((x) => x.durum !== 'iptal').reduce((n, x) => n + x.adet, 0);
    assert.equal(acik, 30);
  });

  test('A31: ikinci emir açılmış siparişin iptali başlamış emir yüzünden reddedilir', async () => {
    const s = await siparis();
    await baslat((await emirler(s.satirlar[0]!))[0]!.id);
    await degistir(s.id, { miktar: { 0: 30 } });
    assert.equal((await komut(s.id, 'iptal', { neden: 'Deneme iptal' })).durum, 409);
  });

  test('A32, A33, E20: onay yetkisi olmayan yazamaz; üretim yetkisi olmayan onaycı büyütür, yeni emir açamaz ve kendi başına emri değiştiremez; fiyat görmeyen onaycı fiyatı bozmaz', async () => {
    const s = await siparis();
    const satir = s.satirlar[0]!;
    assert.equal((await gonder(s.id, { miktar: { 0: 30 }, kisi: 'okuyan' })).durum, 403);
    await degistir(s.id, { miktar: { 0: 30 }, kisi: 'onayci' });
    assert.deepEqual(await ozet(satir), ['taslak 30']);
    const emir = (await emirler(satir))[0]!;
    assert.equal((await istek('onayci', 'POST', `/adimli-emirler/${emir.id}/adet`, { adet: 5, neden: 'Deneme', surum: 1 })).durum, 403);
    await baslat(emir.id);
    const once = await izi(s.id);
    red(await gonder(s.id, { miktar: { 0: 40 }, kisi: 'onayci' }), 403, /üretim emri açma yetkisi/);
    assert.deepEqual(await izi(s.id), once);
    const e = etki(await gonder(s.id, { miktar: { 0: 40 }, kisi: 'fiyatsiz', fiyatsiz: true }));
    const c = await gonder(s.id, { miktar: { 0: 40 }, kisi: 'fiyatsiz', fiyatsiz: true, adetOnayi: e.ozet });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(c.govde.satirlar[0]?.birimFiyat, null);
    assert.deepEqual([Number((await oku(s.id)).satirlar[0]?.birimFiyat), await ozet(satir)], [100, ['basladi 30', 'taslak 10']]);
  });

  test('A34, A35, E18, E25: yalnız termin değişince ve yazılış farkında soru yok; adetle birlikte yeni emrin teslimi yeni termindir', async () => {
    const s = await siparis();
    const gun = (await o().sahip.tek<{ g: string }>("SELECT (current_date + 45)::text AS g"))!.g;
    const c = await gonder(s.id, { miktar: { 0: '20.000' }, ek: { termin: gun } });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    red(await gonder(s.id, { miktar: { 0: '20.0' } }), 422, /Değişiklik yok/);
    await baslat((await emirler(s.satirlar[0]!))[0]!.id);
    const gun2 = (await o().sahip.tek<{ g: string }>("SELECT (current_date + 50)::text AS g"))!.g;
    await degistir(s.id, { miktar: { 0: 30 }, ek: { termin: gun2 } });
    assert.equal((await emirler(s.satirlar[0]!))[1]?.teslim, gun2);
  });

  test('A36: onayı geri alınmış siparişte bağlı kalemin adedi kilitlidir ve ileti yolu söyler', async () => {
    const s = await siparis();
    await baslat((await emirler(s.satirlar[0]!))[0]!.id);
    await geriAl(s.id);
    const okunan = await oku(s.id);
    const { gerekce: _g, ...g } = govde(okunan, { miktar: { 0: 30 } });
    red(await istek<Hata>('yonetici', 'POST', `/siparisler/${s.id}/guncelle`, g), 409, /siparişi onaylayın, sonra Düzenle \(yeni sürüm\)/, 'satirlar.0.miktar');
  });

  test('A39, E11, E12, E22: malzeme, ekleme, silme ve sınır dışı adet reddedilir; kapatılmış siparişte yol söylenir', async () => {
    const s = await siparis([{}, {}]);
    const baska = await malzeme();
    const okunan = await oku(s.id);
    const g = govde(okunan, { miktar: { 0: 30 } });
    const at = (satirlar: unknown[]) => istek<Hata>('yonetici', 'POST', `/siparisler/${s.id}/yeni-surum`, { ...g, satirlar });
    red(await at([{ ...g.satirlar[0]!, malzemeNo: baska }, g.satirlar[1]]), 400, /malzeme değişmez/);
    red(await at([g.satirlar[0]]), 400, /eklenmez, silinmez/);
    red(await at([...g.satirlar, { ...g.satirlar[1]!, id: undefined }]), 400, /eklenmez, silinmez/);
    red(await gonder(s.id, { miktar: { 0: 0 } }), 400, /siparişi iptal edin/, 'satirlar.0.miktar');
    for (const m of ['-5', '', '1000001']) assert.equal((await gonder(s.id, { miktar: { 0: m } })).durum, 400, m);
    red(await gonder(s.id, { miktar: { 0: '20.5' } }), 400, /tam sayı/, 'satirlar.0.miktar');
    assert.equal((await gonder(s.id, { miktar: { 0: 30 }, adetOnayi: 'x' })).durum, 400);
    const k = await komut(s.id, 'kapat', { neden: 'Deneme kapatma' });
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    red(await gonder(s.id, { miktar: { 0: 30 } }), 422, /Ek adet için yeni sipariş açın/);
  });

  test('A40: telafi ve rework emri toplama girmez, değişmez', async () => {
    const s = await siparis();
    const satir = s.satirlar[0]!;
    const ilk = (await emirler(satir))[0]!;
    await o().sahip.sorgu(
      `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no, siparis_satiri_id, proje_id, emir_turu, durum)
       SELECT 'ORN-RW-1', parca_no, parca_ad, 6, acan_id, malzeme_no, siparis_satiri_id, proje_id, 'rework', 'taslak' FROM uretim_emri WHERE id = $1`, [ilk.id]);
    await degistir(s.id, { miktar: { 0: 30 } });
    assert.deepEqual(await ozet(satir), ['taslak 30', 'taslak 6']);
    await degistir(s.id, { miktar: { 0: 12 } });
    assert.deepEqual(await ozet(satir), ['taslak 12', 'taslak 6']);
  });

  test('A41, E13: iki kalem tek soruda; biri reddedilirse hiçbiri yazılmaz; değişmeyen kalemin emri değişmez', async () => {
    const m = await malzeme();
    const s = await siparis([{ malzemeNo: m }, { malzemeNo: m }, { malzemeNo: m }]);
    const [a, b, c] = s.satirlar as [number, number, number];
    const e = await degistir(s.id, { miktar: { 0: 30, 1: 12 } });
    assert.deepEqual(e.kalemler.map((k) => [k.sira, k.eski, k.yeni]), [[1, 20, 30], [2, 20, 12]]);
    assert.deepEqual([await ozet(a), await ozet(b), await ozet(c)], [['taslak 30'], ['taslak 12'], ['taslak 20']]);
    await sevk((await emirler(b))[0]!.id, 10);
    const once = await izi(s.id);
    red(await gonder(s.id, { miktar: { 0: 40, 1: 9 } }), 409, /En az 10/, 'satirlar.1.miktar');
    assert.deepEqual(await izi(s.id), once);
  });

  test('E14, E16: alt parça emri ve kapalı proje söylenir; kapalı projede ikinci emir açılmaz, başlamamış emir büyür', async () => {
    const s = await siparis();
    const satir = s.satirlar[0]!;
    const emir = (await emirler(satir))[0]!;
    const alt = await malzeme('yarimamul');
    await o().sahip.sorgu(
      `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no, proje_id, besledigi_emir_id, besledigi_dugum)
       SELECT 'ORN-ALT-1', 'P', 'Alt', 20, acan_id, $2, proje_id, id, '0.1' FROM uretim_emri WHERE id = $1`, [emir.id, alt]);
    await o().sahip.sorgu("UPDATE projeler_proje SET durum = 'tamamlandi' WHERE id = $1", [emir.proje]);
    const e = await degistir(s.id, { miktar: { 0: 30 } });
    assert.ok(e.kalemler[0]?.notlar.includes('Alt parça emri ORN-ALT-1 20 adette kaldı.'), JSON.stringify(e.kalemler[0]?.notlar));
    assert.deepEqual(await ozet(satir), ['taslak 30']);
    await baslat(emir.id);
    const f = await degistir(s.id, { miktar: { 0: 40 } });
    assert.match(f.kalemler[0]?.notlar[0] ?? '', /^10 adet için emir yok\. Kalemin projesi kapalı/);
    assert.deepEqual([await miktar(satir), await ozet(satir)], [40, ['basladi 30']]);
  });

  test('E19: plancıya kayıt başına tek bildirim gider; emre dokunmayan değişiklikte, soruda ve rette gitmez; metinde fiyat yok', async () => {
    const bildirimler = async (no: string) => o().sahip.sorgu<{ metin: string; kisi: number }>(
      "SELECT metin, kisi_id AS kisi FROM bildirim_kaydi WHERE tur = 'uretim-emirleri.siparis-adedi-degisti' AND baslik LIKE '%' || $1 ORDER BY id", [no]);
    const s = await siparis([{}, {}]);
    etki(await gonder(s.id, { miktar: { 0: 30 } }));
    assert.equal((await bildirimler(s.no)).length, 0);
    await degistir(s.id, { miktar: { 0: 30, 1: 12 } });
    const l = await bildirimler(s.no);
    assert.notEqual(l.length, 0);
    assert.equal(new Set(l.map((x) => x.kisi)).size, l.length, 'kişi başına bir');
    assert.ok(!l.some((x) => x.kisi === yoneticiId), 'değiştiren kendisi almaz');
    assert.match(l[0]!.metin, /Kalem 1, 20 yerine 30 adet: .* 20 → 30\nKalem 2, 20 yerine 12 adet: /);
    assert.doesNotMatch(l[0]!.metin, /TRY|100/);
    const t = await siparis([{}]);
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = 30 WHERE siparis_satiri_id = $1', [t.satirlar[0]]);
    const e = await degistir(t.id, { miktar: { 0: 30 } });
    assert.deepEqual([e.kalemler[0]?.emirler, await ozet(t.satirlar[0]!), (await bildirimler(t.no)).length], [[], ['taslak 30'], 0], 'A10');
  });

  test('A26, E24: stoktan kalemde ayrılmış istek yerinde küçülür ve ayrılmış kalır; artınca yeni kalanla yeniden istenir; pencere ikisini de yazar', async () => {
    const m = await malzeme();
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) SELECT $1, id, 40, now() FROM stok_konum WHERE kod = 'KABUL'", [m]);
    const s = await siparis([{ malzemeNo: m, karsilama: 'stok' }]);
    const istekler = async () => (await o().sahip.sorgu<{ m: number; d: string }>('SELECT miktar::float8 AS m, durum AS d FROM stok_ayirma_istegi WHERE siparis_satiri_id = $1 ORDER BY id', [s.satirlar[0]])).map((x) => `${x.d} ${String(x.m)}`);
    assert.deepEqual(await istekler(), ['bekliyor 20']);
    await o().sahip.sorgu("UPDATE stok_ayirma_istegi SET durum = 'ayrildi', karar_kisi_id = $2, karar_zamani = now() WHERE siparis_satiri_id = $1", [s.satirlar[0], yoneticiId]);
    const e = await degistir(s.id, { miktar: { 0: 12 }, kisi: 'onayci' });
    assert.deepEqual([e.kalemler[0]?.emirler, e.kalemler[0]?.notlar, await istekler()], [[], ['Depodaki ayırma 20 yerine 12 adet olur.'], ['ayrildi 12']]);
    const f = await degistir(s.id, { miktar: { 0: 30 }, kisi: 'onayci' });
    assert.deepEqual([f.kalemler[0]?.notlar, await istekler()], [['Depodan 30 adet istenir; stok yetmezse eldeki kadar ayrılır.'], ['iptal 12', 'bekliyor 30']]);
    assert.deepEqual([await miktar(s.satirlar[0]!), await emirler(s.satirlar[0]!)], [30, []]);
  });

  test('A27, E23: satın alınan kalemin talebi değişmez, numarası pencerededir; aynı siparişteki üretilen kalem birlikte değişir; elle bağlanmış emir de hesaba girer', async () => {
    const s = await siparis([{}, { karsilama: 'satin-al' }]);
    const talep = randomUUID();
    await o().sahip.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2026, 77, 'ORN talep', $2, $2, 'taslak')", [talep, yoneticiId]);
    await o().sahip.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, miktar, satis_siparis_satiri_id) VALUES ($1, $2, 1, 'ORN kalem', 20, $3)", [talep, randomUUID(), s.satirlar[1]]);
    const no = (await o().sahip.tek<{ no: string }>('SELECT no FROM satin_alma_talep WHERE id = $1', [talep]))!.no;
    const e = await degistir(s.id, { miktar: { 0: 30, 1: 12 } });
    assert.deepEqual(e.kalemler.map((k) => k.notlar), [[], [`Satın alma talebi ${no} eski adette kaldı; fazlasını satın alma düşürmeli.`]]);
    assert.deepEqual([await ozet(s.satirlar[0]!), await miktar(s.satirlar[1]!), (await emirler(s.satirlar[1]!)).length], [['taslak 30'], 12, 0]);
    assert.equal((await o().sahip.tek<{ m: number }>('SELECT miktar::float8 AS m FROM satin_alma_talep_kalemi WHERE talep_id = $1', [talep]))?.m, 20);
    const g = (await istek<{ revizyonlar: { degisiklikler: { alan: string; kalemSira: number | null }[] }[] }>('yonetici', 'GET', `/siparisler/${String(s.id)}/surumler`)).govde;
    const siralar = g.revizyonlar[0]!.degisiklikler.map((x) => x.kalemSira ?? 0);
    assert.deepEqual([siralar.length > 2, siralar], [true, siralar.toSorted((a, b) => a - b)], 'geçmiş kalem sırasıyla okunur');
    await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $2 WHERE siparis_satiri_id = $1', [s.satirlar[0], s.satirlar[1]]);
    await degistir(s.id, { miktar: { 1: 35 } });
    assert.deepEqual(await ozet(s.satirlar[1]!), ['taslak 35']);
  });
});
