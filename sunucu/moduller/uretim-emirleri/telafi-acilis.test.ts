import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { AdimGirdisi, KomutCevabi, SeceneklerCevabi } from '#paylasilan/sozlesme/rota.ts';
import type { TelafiAcCevabi, TelafiDurumuCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat } from './disari.ts';
import { hataliKarariVer, hataliKaydet } from './hatali-parca.ts';
import { TELAFI_IPTAL, TELAFI_KAYNAK_DEGISTI, TELAFI_SMARTES, TUR_TELAFI, telafiFazlaIletisi } from './kurallar.ts';
import { yonetimiYaz } from './sorgular.ts';

// 4322 a (D1): telafi emri açılışı uçtan (UE-TF-1..4). Tarihler sabittir (now() yok); veriler uydurmadır (ORN- kodlu).
const PAROLA = 'dogru-parola-1';
interface Emir { id: number; tur: string; kaynak: number | null; adet: number; teslim: string | null; oncelik: number; revizyon: number | null; proje: number | null; ust: number | null }

describe('4322 telafi emri açılışı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let makine = 0;
  let tipId = 0;
  let hammadde = 0;
  let neden = 0;
  let sayac = 0;
  const c = { yazan: '', onayci: '', okur: '' };
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const istek = (cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown, kimlik = randomUUID()) =>
    app.inject({ method: yontem, url: `/api${url}`, payload: payload as object | undefined, headers: { cookie: cerez, ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: kimlik } : {}) } });
  async function tamam<T>(cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<T> {
    const r = await istek(cerez, yontem, url, payload);
    assert.equal(r.statusCode, 200, `${yontem} ${url}: ${r.body}`);
    return r.json();
  }
  async function giris(kullaniciAdi: string): Promise<string> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    return String(g.headers['set-cookie']).split(';')[0] ?? '';
  }
  const kart = async (tur: 'mamul' | 'hammadde'): Promise<number> => {
    sayac += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`orntf-${sayac}`, tur, sayac, JSON.stringify({ id: `orntf-${sayac}`, com: { ad: 'Deneme malzeme' } }), yoneticiId]))!.no;
  };
  const adim = (): AdimGirdisi => ({
    opNo: null, operasyonTipiId: tipId, ad: 'Deneme adım', kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: 30, birimSureDk: 2,
    bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0, makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true,
    adaylar: [], bilesenler: [{ malzemeId: hammadde, miktar: 1, fireYuzde: 0 }], yanUrunler: [],
  });
  // Rotalı ürüne stok emri (projesiz açılabilen tür): kaynak emir.
  async function kaynakEmir(oncelik = 3): Promise<number> {
    const urun = await kart('mamul');
    const { id } = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/urunler/${urun}/taslak-ac`, { kaynak: { tur: 'bos' } });
    const k = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/revizyonlar/${id}/kaydet`, { surum: 1, aciklama: null, adimlar: [adim(), adim(), adim(), adim()] });
    const g = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/revizyonlar/${id}/onaya-gonder`, { surum: k.surum });
    await tamam(c.onayci, 'POST', `/rota/revizyonlar/${id}/onayla`, { surum: g.surum, yururlugeAl: true });
    const e = await tamam<{ uretimEmriId: number }>(c.yazan, 'POST', `/rota/revizyonlar/${id}/emre-kopyala`,
      { adet: 20, teslim: '2027-03-10', oncelik, emirTuru: 'stok', projeId: null });
    return e.uretimEmriId;
  }
  // Hatalı parça kaydı doğrudan yazılır (kararlı ya da kararsız); kalite adımı olarak emrin adımları kullanılır (tekil bağ). Hurda ve red kararı
  // üründeki gibi sayımı da yazar (hataliKarariVer).
  async function hatali(emirId: number, adet: number, karar: 'hurda' | 'red' | 'rework' | null): Promise<void> {
    const adimlar = await o().sahip.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [emirId]);
    const bos = await o().sahip.tek<{ id: number }>(
      `SELECT i.id FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = $1
         AND NOT EXISTS (SELECT FROM uretim_emirleri_hatali_kaydi h WHERE h.kalite_is_emri_id = i.id OR h.rework_is_emri_id = i.id) ORDER BY i.sira LIMIT 1`, [emirId]);
    const kararli = karar !== null;
    await o().sahip.sorgu(
      `INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, rework_is_emri_id, hurda_nedeni_id, adet, kisi_id,
         karar, karar_kisi_id, karar_zamani)
       VALUES ($1, $2, $1, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [emirId, adimlar[0]!.id, bos!.id, karar === 'rework' ? bos!.id : null, neden, adet, yoneticiId, karar, kararli ? yoneticiId : null, kararli ? '2026-12-01T08:00:00Z' : null]);
    if (karar === 'hurda' || karar === 'red') await sayim(emirId, karar, adet);
  }
  const sayim = (emirId: number, tur: 'hurda' | 'red', adet: number) => o().sahip.sorgu(
    `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, hurda_nedeni_id, duzeltme, zaman, is_emri_id)
     SELECT $1, $2, coalesce(i.istasyon_id, (SELECT min(id) FROM istasyon)), $3, $4, $5, $4 < 0, '2026-12-01T08:00:00Z', i.id FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = $1 ORDER BY i.sira LIMIT 1`,
    [emirId, yoneticiId, tur, adet, tur === 'hurda' ? neden : null]);
  const emir = async (id: number): Promise<Emir> => (await o().sahip.tek<Emir>(
    `SELECT id, emir_turu AS tur, telafi_kaynak_emir_id AS kaynak, adet, to_char(teslim, 'YYYY-MM-DD') AS teslim, oncelik::int AS oncelik,
            kaynak_rota_revizyonu_id AS revizyon, proje_id AS proje, ust_emir_id AS ust FROM uretim_emri WHERE id = $1`, [id]))!;
  const durum = (cerez: string, id: number) => tamam<TelafiDurumuCevabi>(cerez, 'GET', `/adimli-emirler/${id}/telafi`);

  before(async () => {
    ortam = await testVeritabaniKur('uretim_telafi_acilis');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Onaycı', kullaniciAdi: 'onayci', parola: PAROLA }));
    // Emri okuyan, açamayan kişi: yalnız okuma işlemi olan rol.
    const yoneticiRolu = (await ortam.sahip.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!;
    const rol = (await ortam.sahip.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('orn_okur', 'Deneme okur') RETURNING id"))!;
    await ortam.sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'sayfa.uretim-emirleri')", [rol.id]);
    await ortam.vt.tx(async (db) => {
      const okur = await yoneticiOlustur(db, { ad: 'Deneme Okur', kullaniciAdi: 'okur', parola: PAROLA });
      await rolAta(db, yoneticiId, okur, rol.id);
      await rolAl(db, yoneticiId, okur, yoneticiRolu.id);
    });
    c.yazan = await giris('yonetici');
    c.onayci = await giris('onayci');
    c.okur = await giris('okur');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    const merkez = await tamam<{ id: number }>(c.yazan, 'POST', '/is-merkezleri', { kod: 'ORN-IM', ad: 'Deneme merkez', aciklama: null });
    const istasyon = (await tamam<{ id: number }>(c.yazan, 'POST', '/istasyonlar', { kod: 'ORN-I', ad: 'Deneme istasyon', isMerkeziId: merkez.id })).id;
    makine = (await tamam<{ id: number }>(c.yazan, 'POST', '/makineler', { kod: 'ORN-M', ad: 'Deneme makine', istasyonId: istasyon })).id;
    const tipler = (await tamam<SeceneklerCevabi>(c.yazan, 'GET', '/rota/secenekler')).operasyonTipleri;
    tipId = (tipler.find((t) => t.kod === 'TRN') ?? tipler[0])!.id;
    hammadde = await kart('hammadde');
    neden = (await ortam.sahip.tek<{ id: number }>('SELECT id FROM hurda_nedeni WHERE aktif ORDER BY id LIMIT 1'))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('5453: vazgeçilen adedin telafisi yine de açılırsa sonraki hurda örtülmez; emir-ac yetkisi olmayan telafi satırı görmez', async () => {
    const k = await kaynakEmir();
    const eksik = async () => (await tamam<{ isler: { tur: string; adet: number; emir: { id: number } }[] }>(c.yazan, 'GET', '/adimli-emirler/bekleyen-isler')).isler.filter((i) => i.emir.id === k).map((i) => [i.tur, i.adet]);
    await sayim(k, 'hurda', 5);
    assert.deepEqual(await eksik(), [['telafi', 5]]);
    await tamam(c.yazan, 'POST', `/adimli-emirler/${k}/telafi-gerekmiyor`, { adet: 5, neden: 'ORN stoktan' });
    assert.deepEqual(await eksik(), []);
    await tamam(c.yazan, 'POST', `/adimli-emirler/${k}/telafi-ac`, { adet: 3, teslim: null });
    assert.deepEqual(await eksik(), []);
    await sayim(k, 'hurda', 2);
    assert.deepEqual(await eksik(), [['telafi', 2]]);
    const rol = (await o().sahip.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('orn_adim', 'Deneme adım') RETURNING id"))!;
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'sayfa.uretim-emirleri'), ($1, 'uretim-emirleri.adim-yaz')", [rol.id]);
    await o().vt.tx(async (db) => {
      const kisi = await yoneticiOlustur(db, { ad: 'Deneme Adım', kullaniciAdi: 'adimci', parola: PAROLA });
      await rolAta(db, yoneticiId, kisi, rol.id);
      await rolAl(db, yoneticiId, kisi, (await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!.id);
    });
    assert.deepEqual((await tamam<{ isler: unknown[] }>(await giris('adimci'), 'GET', '/adimli-emirler/bekleyen-isler')).isler, []);
  });

  test('UE-TF-1: 3 hurda + 2 red kararı (kararsız ve rework sayılmaz) önerilen 5; açılan emir telafi, kaynağa bağlı, rota, teslim ve öncelik devralınır; ikinci açılışta önerilen 0', async () => {
    const k = await kaynakEmir(3);
    await hatali(k, 3, 'hurda');
    await hatali(k, 2, 'red');
    await hatali(k, 4, null);
    await hatali(k, 1, 'rework');
    const d = await durum(c.okur, k);
    assert.deepEqual([d.kaynak.id, d.hurda, d.red, d.onceki, d.onerilen, d.teslim, d.engel, d.telafiler], [k, 3, 2, 0, 5, '2027-03-10', null, []]);
    const a = await tamam<TelafiAcCevabi>(c.yazan, 'POST', `/adimli-emirler/${k}/telafi-ac`, { adet: 5, teslim: '2027-03-05' });
    const [t, kay] = [await emir(a.uretimEmriId), await emir(k)];
    assert.deepEqual([t.tur, t.kaynak, t.adet, t.teslim, t.oncelik, t.revizyon, t.proje, t.ust], ['telafi', k, 5, '2027-03-05', 2, kay.revizyon, null, null]);
    const sonra = await durum(c.okur, k);
    assert.deepEqual([sonra.onceki, sonra.onerilen, sonra.telafiler.map((x) => [x.id, x.adet]), sonra.telafiKaynagi], [5, 0, [[a.uretimEmriId, 5]], null]);
    // Telafi emrinin sayfası kaynağını okur; telafinin kendi hurdası kendi telafisine sayılır.
    const td = await durum(c.okur, a.uretimEmriId);
    assert.deepEqual([td.kaynak.id, td.telafiKaynagi?.id, td.onerilen], [a.uretimEmriId, k, 0]);
  });

  test('UE-TF-2: önerilenden fazla adet onaysız 409 (alan fazlaOnay), onayla geçer; aynı istek kimliği tek emir açar', async () => {
    const k = await kaynakEmir(1);
    await hatali(k, 2, 'hurda');
    const r = await istek(c.yazan, 'POST', `/adimli-emirler/${k}/telafi-ac`, { adet: 3, teslim: null });
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(r.json<{ mesaj: string }>().mesaj, telafiFazlaIletisi(2));
    assert.equal((await durum(c.okur, k)).telafiler.length, 0);
    const kimlik = randomUUID();
    const bir = await istek(c.yazan, 'POST', `/adimli-emirler/${k}/telafi-ac`, { adet: 3, teslim: null, fazlaOnay: true }, kimlik);
    const iki = await istek(c.yazan, 'POST', `/adimli-emirler/${k}/telafi-ac`, { adet: 3, teslim: null, fazlaOnay: true }, kimlik);
    assert.equal(bir.statusCode, 200, bir.body);
    assert.deepEqual(iki.json(), bir.json());
    assert.equal((await durum(c.okur, k)).telafiler.length, 1);
    // Öncelik 1'deki kaynağın telafisi 1'de kalır.
    assert.equal((await emir(bir.json<TelafiAcCevabi>().uretimEmriId)).oncelik, 1);
  });

  test('5326: bütün parçası hurda olan emir kapatılır; kapanış onayları verildikten sonra da telafisi önerilen adetle açılır, adet iki kez önerilmez', async () => {
    const k = await kaynakEmir();
    const surum = await o().vt.tx(async (db) => {
      const kisi = (await kullaniciYukle(db, yoneticiId))!;
      await emirBaslat(db, kisi, k);
      const h = await hataliKaydet(db, yoneticiId, k, { hurdaNedeniKodu: (await db.tek<{ kod: string }>('SELECT kod FROM hurda_nedeni WHERE id = $1', [neden]))!.kod, adet: 20, aciklama: null });
      await hataliKarariVer(db, kisi, h.kayitId, { karar: 'hurda', not: null, ncrKimlik: null });
      return (await db.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [k]))!.surum;
    });
    await tamam(c.yazan, 'POST', `/adimli-emirler/${k}/kapat`, { surum: surum });
    assert.deepEqual([(await durum(c.okur, k)).onerilen, (await durum(c.okur, k)).engel], [20, null]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_kapanis SET durum = 'tamam', eski = true, tamamlanma = now() WHERE uretim_emri_id = $1", [k]);
    assert.equal((await durum(c.okur, k)).onerilen, 20);
    const a = await tamam<TelafiAcCevabi>(c.yazan, 'POST', `/adimli-emirler/${k}/telafi-ac`, { adet: 20, teslim: null });
    assert.deepEqual([(await emir(a.uretimEmriId)).kaynak, (await durum(c.okur, k)).onerilen], [k, 0]);
  });

  test('UE-TF-8 (Test 1): eşzamanlı iki telafi açılışı kaynak kilidiyle sıralanır; ikisi önerilen kadar onaysız: biri açılır, öteki 409, toplam önerilen', async () => {
    const k = await kaynakEmir();
    await hatali(k, 5, 'hurda');
    const [a, b] = await Promise.all([
      istek(c.yazan, 'POST', `/adimli-emirler/${k}/telafi-ac`, { adet: 5, teslim: null }),
      istek(c.yazan, 'POST', `/adimli-emirler/${k}/telafi-ac`, { adet: 5, teslim: null }),
    ]);
    assert.deepEqual([a.statusCode, b.statusCode].sort(), [200, 409], `${a.body} ${b.body}`);
    const t = (await durum(c.okur, k)).telafiler;
    assert.deepEqual([t.length, t.reduce((x, y) => x + y.adet, 0)], [1, 5]);
  });

  test('4923: ofisten girilen hurda telafi açtırır; hurda düzeltilince telafi kalır, önerilen eksiye inmez; yeni hurda yeniden önerilir', async () => {
    const k = await kaynakEmir();
    const isEmriId = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira LIMIT 1', [k]))!.id;
    await tamam(c.yazan, 'POST', `/adimli-emirler/${k}/elle-hareket`, {
      isEmriId, baslangic: '2026-12-01T06:00:00.000Z', bitis: '2026-12-01T07:00:00.000Z', saglam: 19, hurda: 1, hurdaNedeniId: neden, operatorId: yoneticiId,
      makineId: makine, not: null, engelOnayi: true,
    });
    const d = await durum(c.okur, k);
    assert.deepEqual([d.hurda, d.red, d.onceki, d.onerilen, d.engel], [1, 0, 0, 1, null]);
    await tamam(c.yazan, 'POST', `/adimli-emirler/${k}/telafi-ac`, { adet: 1, teslim: null });
    assert.equal((await durum(c.okur, k)).onerilen, 0);
    const ikinci = await istek(c.yazan, 'POST', `/adimli-emirler/${k}/telafi-ac`, { adet: 1, teslim: null });
    assert.deepEqual([ikinci.statusCode, ikinci.json<{ alan: string }>().alan], [409, 'fazlaOnay']);
    await sayim(k, 'hurda', -1);
    const sonra = await durum(c.okur, k);
    assert.deepEqual([sonra.hurda, sonra.onceki, sonra.onerilen, sonra.telafiler.length], [0, 1, 0, 1]);
    await sayim(k, 'hurda', 3);
    assert.equal((await durum(c.okur, k)).onerilen, 2);
  });

  test('4923 (Risk koşul 1): kilit beklerken parti başka emirle birleşirse eski köke göre açılmaz (409); yeni kaynaktan yeniden hesaplanır', async () => {
    const [k, hedef] = [await kaynakEmir(), await kaynakEmir()];
    await sayim(k, 'hurda', 2);
    let bekleyen: ReturnType<typeof istek> | undefined;
    await o().vt.tx(async (db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [k]);
      bekleyen = istek(c.yazan, 'POST', `/adimli-emirler/${k}/telafi-ac`, { adet: 2, teslim: null });
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      for (let n = 0; (await o().sahip.sorgu('SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [pid])).length === 0; n += 1) {
        assert.ok(n < 500, 'telafi açma kilidi beklemedi');
        await new Promise((r) => { setTimeout(r, 10); });
      }
      await db.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), birlestigi_emir_id = $2 WHERE id = $1", [k, hedef]);
    });
    const r = await bekleyen!;
    assert.deepEqual([r.statusCode, r.json<{ mesaj: string }>().mesaj], [409, TELAFI_KAYNAK_DEGISTI]);
    const d = await durum(c.okur, k);
    assert.deepEqual([d.kaynak.id, d.onerilen, d.telafiler.length], [hedef, 2, 0]);
  });

  test('UE-TF-9 (Test 2, Risk x5): telafi emrinin türü uçtan başka türe çevrilemez (409), tür telafi kalır', async () => {
    const k = await kaynakEmir();
    await hatali(k, 2, 'hurda');
    const a = await tamam<TelafiAcCevabi>(c.yazan, 'POST', `/adimli-emirler/${k}/telafi-ac`, { adet: 2, teslim: null });
    const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [a.uretimEmriId]))!.surum;
    const r = await istek(c.yazan, 'POST', `/adimli-emirler/${a.uretimEmriId}/emir-turu`, { emirTuru: 'seri', surum });
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(r.json<{ mesaj: string }>().mesaj, TUR_TELAFI);
    assert.equal((await emir(a.uretimEmriId)).tur, 'telafi');
  });

  test('UE-TF-3 (Risk x4): koldaki karar köke sayılır; koldan açılan telafinin kaynağı köktür', async () => {
    const k = await kaynakEmir();
    const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [k]))!.surum;
    const kol = (await tamam<{ altEmirId: number }>(c.yazan, 'POST', `/adimli-emirler/${k}/bol`, { adimSira: 1, adet: 4, surum, birlesmeOpNo: 30 })).altEmirId;
    await hatali(kol, 2, 'hurda');
    await hatali(k, 1, 'red');
    const d = await durum(c.okur, kol);
    assert.deepEqual([d.kaynak.id, d.hurda, d.red, d.onerilen], [k, 2, 1, 3]);
    const a = await tamam<TelafiAcCevabi>(c.yazan, 'POST', `/adimli-emirler/${kol}/telafi-ac`, { adet: 3, teslim: null });
    assert.equal((await emir(a.uretimEmriId)).kaynak, k);
  });

  test('UE-TF-4: iptal kaynağa telafi açılmaz (409, okumada engel); emir açma yetkisi olmayan 403, okuma 200', async () => {
    const k = await kaynakEmir();
    await hatali(k, 1, 'hurda');
    const y = await istek(c.okur, 'POST', `/adimli-emirler/${k}/telafi-ac`, { adet: 1, teslim: null });
    assert.equal(y.statusCode, 403, y.body);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = '2026-12-01T08:00:00Z' WHERE id = $1", [k]);
    assert.equal((await durum(c.okur, k)).engel, TELAFI_IPTAL);
    const r = await istek(c.yazan, 'POST', `/adimli-emirler/${k}/telafi-ac`, { adet: 1, teslim: null });
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(r.json<{ mesaj: string }>().mesaj, TELAFI_IPTAL);
  });

  test('4850, UE-TF-4: SmartES\'in yönettiği emre telafi açılmaz; CORE\'a devralınınca açılır', async () => {
    const k = await kaynakEmir();
    await hatali(k, 2, 'hurda');
    // Kaynak yalnız açılışta yazılır; emir burada CORE'da açıldığından tetikleyiciler bu yazım için kapatılır.
    await o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
      await db.sorgu("UPDATE uretim_emri SET acilis_kaynagi = 'smartes', smartes_no = 'ORN-TF' WHERE id = $1", [k]);
      await db.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
    });
    assert.equal((await durum(c.yazan, k)).engel, TELAFI_SMARTES);
    await o().sahip.tx((db) => yonetimiYaz(db, { emirId: k, sayim: 'al', sinir: null, esitlemeAni: new Date('2026-12-01T08:00:00Z') }));
    const d = await durum(c.yazan, k);
    assert.deepEqual([d.engel, d.onerilen], [null, 2]);
    const a = await tamam<TelafiAcCevabi>(c.yazan, 'POST', `/adimli-emirler/${k}/telafi-ac`, { adet: 2, teslim: null });
    assert.deepEqual([(await emir(a.uretimEmriId)).kaynak, (await emir(a.uretimEmriId)).adet], [k, 2]);
  });

  test('Risk x2: siparişe bağlı kaynağın telafisi aynı kalemin emri olur; kalem miktarı ve parti listesi değişmez', async () => {
    const k = await kaynakEmir();
    const urun = (await o().sahip.tek<{ no: number }>('SELECT malzeme_no AS no FROM uretim_emri WHERE id = $1', [k]))!.no;
    const tek = async (sql: string, p: unknown[]): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
    const firma = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Firma', 'musteri', $1) RETURNING id", [yoneticiId]);
    const siparis = await tek(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
       VALUES ('ORN-SS-TF', 'onayli', $1, '2026-12-01', '2027-03-10', 20, $2, $2, '2026-12-01T08:00:00Z') RETURNING id`, [firma, yoneticiId]);
    const satir = await tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 20, 5) RETURNING id', [siparis, urun]);
    // Siparişe bağlı emir o siparişin projesindedir (SIPARIS_SATIRI_PROJESIZ); telafi ikisini de devralır.
    const proje = await tek("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.TF', 'Deneme proje', $1) RETURNING id", [yoneticiId]);
    await o().sahip.sorgu('INSERT INTO projeler_proje_siparis (proje_id, siparis_id, ana, ekleyen_id) VALUES ($1, $2, true, $3)', [proje, siparis, yoneticiId]);
    await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $2, proje_id = $3 WHERE id = $1', [k, satir, proje]);
    await hatali(k, 5, 'hurda');
    await o().sahip.sorgu("INSERT INTO siparisler_siparis_satiri_parti (satir_id, sira, emir_turu, adet) VALUES ($1, 1, 'stok', 20)", [satir]);
    const partiler = () => o().sahip.sorgu('SELECT * FROM siparisler_siparis_satiri_parti WHERE satir_id = $1 ORDER BY id', [satir]);
    const once = await partiler();
    const a = await tamam<TelafiAcCevabi>(c.yazan, 'POST', `/adimli-emirler/${k}/telafi-ac`, { adet: 5, teslim: null });
    const akis = await tamam<{ kalemler: { id: number; miktar: number; emirler: { id: number; adet: number }[] }[] }>(c.yazan, 'GET', `/akis/siparisler/${siparis}`);
    const kalem = akis.kalemler.find((x) => x.id === satir)!;
    assert.deepEqual([kalem.miktar, kalem.emirler.map((e) => [e.id, e.adet])], [20, [[k, 20], [a.uretimEmriId, 5]]]);
    assert.equal(once.length, 1);
    assert.deepEqual([(await emir(a.uretimEmriId)).proje], [proje]);
    assert.deepEqual(await partiler(), once);
    assert.equal((await o().sahip.tek<{ miktar: string }>('SELECT miktar FROM siparisler_siparis_satiri WHERE id = $1', [satir]))!.miktar, '20.000');
  });

  test('Risk n2: deneme işaretli kaynağın telafisi işaretli doğar; kaynağın temizlik etkisi işaretsiz emir kilidi taşımaz', async () => {
    const k = await kaynakEmir();
    await hatali(k, 2, 'red');
    await o().sahip.sorgu("INSERT INTO ayarlar_deneme_isareti (tur, kimlik, isaretleyen_id) VALUES ('uretim_emri', $1, $2)", [k, yoneticiId]);
    const a = await tamam<TelafiAcCevabi>(c.yazan, 'POST', `/adimli-emirler/${k}/telafi-ac`, { adet: 2, teslim: null });
    const isaretli = await o().sahip.sorgu<{ kimlik: string }>("SELECT kimlik FROM ayarlar_deneme_isareti WHERE tur = 'uretim_emri' AND kimlik IN ($1, $2) ORDER BY kimlik", [k, a.uretimEmriId]);
    assert.deepEqual(isaretli.map((x) => Number(x.kimlik)), [k, a.uretimEmriId]);
    const etki = await tamam<{ kokler: { kimlik: number; kilitler: string[]; tablolar: Record<string, number> }[] }>(
      c.yazan, 'GET', `/veri-temizleme/etki?secim=uretim_emri:${k}`);
    const kok = etki.kokler.find((x) => x.kimlik === k)!;
    assert.ok(!kok.kilitler.some((x) => x.startsWith('İşaretsiz üretim emri')), JSON.stringify(kok.kilitler));
    assert.equal(kok.tablolar['uretim_emri'], 2, JSON.stringify(kok.tablolar));
    // İşaretsiz kaynağın telafisi işaretsiz kalır.
    const g = await kaynakEmir();
    await hatali(g, 1, 'hurda');
    const t = await tamam<TelafiAcCevabi>(c.yazan, 'POST', `/adimli-emirler/${g}/telafi-ac`, { adet: 1, teslim: null });
    assert.equal((await o().sahip.sorgu("SELECT 1 FROM ayarlar_deneme_isareti WHERE tur = 'uretim_emri' AND kimlik = $1", [t.uretimEmriId])).length, 0);
  });

  test('Risk n1: telafi bölünürse kol telafi türünde ve aynı kaynakla açılır', async () => {
    const k = await kaynakEmir();
    await hatali(k, 6, 'hurda');
    const a = await tamam<TelafiAcCevabi>(c.yazan, 'POST', `/adimli-emirler/${k}/telafi-ac`, { adet: 6, teslim: null });
    const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [a.uretimEmriId]))!.surum;
    await tamam(c.yazan, 'POST', `/adimli-emirler/${a.uretimEmriId}/bol`, { adimSira: 1, adet: 2, surum, birlesmeOpNo: 30 });
    const kollar = await o().sahip.sorgu<{ tur: string; kaynak: number | null }>(
      'SELECT emir_turu AS tur, telafi_kaynak_emir_id AS kaynak FROM uretim_emri WHERE ust_emir_id = $1', [a.uretimEmriId]);
    assert.deepEqual(kollar, [{ tur: 'telafi', kaynak: k }]);
  });

  // Telafi emri (6 adet, 4 adım, hiçbiri başlamamış) ve kaynağı.
  async function telafiEmri(): Promise<{ k: number; t: number; surum: number }> {
    const k = await kaynakEmir();
    await hatali(k, 6, 'hurda');
    const a = await tamam<TelafiAcCevabi>(c.yazan, 'POST', `/adimli-emirler/${k}/telafi-ac`, { adet: 6, teslim: null });
    const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [a.uretimEmriId]))!.surum;
    return { k, t: a.uretimEmriId, surum };
  }
  const altlar = (ust: number) => o().sahip.sorgu<{ tur: string; kaynak: number | null; adet: number }>(
    'SELECT emir_turu AS tur, telafi_kaynak_emir_id AS kaynak, adet FROM uretim_emri WHERE ust_emir_id = $1 ORDER BY id', [ust]);

  test('Risk n3: telafinin partisi ve kolu başka türe ayrılamaz (409 TUR_TELAFI, emir değişmez); türsüz dağıtımda partiler telafi ve kaynaklı', async () => {
    const { k, t, surum } = await telafiEmri();
    const dagit = await istek(c.yazan, 'POST', `/adimli-emirler/${t}/partilere-dagit`, { surum, partiler: [{ adet: 2, emirTuru: 'seri' }, { adet: 4 }] });
    assert.equal(dagit.statusCode, 409, dagit.body);
    assert.equal(dagit.json<{ mesaj: string }>().mesaj, TUR_TELAFI);
    const bol = await istek(c.yazan, 'POST', `/adimli-emirler/${t}/bol`, { adimSira: 1, adet: 2, surum, birlesmeOpNo: 30, emirTuru: 'seri' });
    assert.equal(bol.statusCode, 409, bol.body);
    assert.equal(bol.json<{ mesaj: string }>().mesaj, TUR_TELAFI);
    assert.deepEqual([(await emir(t)).adet, (await altlar(t)).length], [6, 0]);
    await tamam(c.yazan, 'POST', `/adimli-emirler/${t}/partilere-dagit`, { surum, partiler: [{ adet: 2 }, { adet: 4 }] });
    assert.deepEqual(await altlar(t), [{ tur: 'telafi', kaynak: k, adet: 2 }, { tur: 'telafi', kaynak: k, adet: 4 }]);
    // Dağıtım telafi toplamını değiştirmez: önerilen 0 kalır (üst kayıt 0 adet, partiler 6).
    assert.equal((await durum(c.yazan, k)).onerilen, 0);
  });

  test('Risk n4: başka rota seçilen telafi partisi ayrı telafi emri olur, aynı kaynakla (CHECK 500 değil); önerilen değişmez', async () => {
    const { k, t, surum } = await telafiEmri();
    const urun = (await o().sahip.tek<{ no: number }>('SELECT malzeme_no AS no FROM uretim_emri WHERE id = $1', [k]))!.no;
    const r = await tamam<{ rotalar: { id: number; standart: boolean }[] }>(c.yazan, 'POST', `/rota/urunler/${urun}/rotalar`, { emirTuru: 'fai' });
    const ikinci = r.rotalar.find((x) => !x.standart)!.id;
    const { id: rev } = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/urunler/${urun}/taslak-ac`, { kaynak: { tur: 'bos' }, rotaId: ikinci });
    const kd = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/revizyonlar/${rev}/kaydet`, { surum: 1, aciklama: null, adimlar: [adim(), adim()] });
    const g = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/revizyonlar/${rev}/onaya-gonder`, { surum: kd.surum });
    await tamam(c.onayci, 'POST', `/rota/revizyonlar/${rev}/onayla`, { surum: g.surum, yururlugeAl: true });
    const d = await tamam<{ altEmirIdleri: number[]; ayriEmirIdleri: number[] }>(c.yazan, 'POST', `/adimli-emirler/${t}/partilere-dagit`,
      { surum, partiler: [{ adet: 2, rotaId: ikinci }, { adet: 4 }] });
    assert.equal(d.ayriEmirIdleri.length, 1);
    const ayri = await emir(d.ayriEmirIdleri[0]!);
    assert.deepEqual([ayri.tur, ayri.kaynak, ayri.adet, ayri.revizyon, ayri.ust], ['telafi', k, 2, rev, null]);
    assert.equal((await durum(c.yazan, k)).onerilen, 0);
  });
});
