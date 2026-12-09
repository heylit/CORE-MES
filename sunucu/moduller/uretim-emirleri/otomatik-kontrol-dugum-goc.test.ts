import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { OTOMATIK_GKK, OTOMATIK_MUAYENE } from './kurallar.ts';

const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const GOC = '_uretim_emirleri_otomatik_kontrol_dugumu.sql';
// Geri alma: göç dosyasının başındaki ve KURGU 4297 madde 3d'deki metnin aynısı.
const GERI_ALMA = `UPDATE uretim_emirleri_is_emri SET dugum = NULL, dugum_malzeme_id = NULL, kaynak_op_no = NULL, birim_carpani = NULL
 WHERE id IN (SELECT is_emri_id FROM uretim_emirleri_kontrol_dugumu_izi);`;
// Tamamlanmış kapanış onaysız yalnız göç öncesi (eski) olabilir; deneme verisi onu kullanır. Açık kapanış onaysızdır.
const KAPANIS = `INSERT INTO uretim_emirleri_kapanis (uretim_emri_id, durum, tamamlanma, eski)
  VALUES ($1, $2::text, CASE WHEN $2::text = 'tamam' THEN now() END, $2::text = 'tamam')`;
const DUGUM_ALANLARI = ['dugum', 'dugum_malzeme_id', 'kaynak_op_no', 'birim_carpani'];

type Satir = Record<string, unknown>;
type Durum = 'bekliyor' | 'calisiyor' | 'tamam';
const satir = (l: Satir[], id: number): Satir => l.find((r) => r['id'] === id)!;
const dugumu = (l: Satir[], id: number) => DUGUM_ALANLARI.map((k) => satir(l, id)[k]);

// 4297: çok katmanlı emirde düğümsüz açılmış otomatik GKK ve muayene adımına arkasındaki fasonun düğümü yazılır. Uçuştaki adım (fasonu gitmiş,
// kontrolü bitmemiş; ya da bitmiş emrin kapanışı açık) beklemeye kalır, işlev sonra yeniden çağrılınca dolar. Veriler uydurmadır.
describe('otomatik kontrol adımı düğüm göçü dolu tabloda (gerçek PostgreSQL, 4297)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';

  before(async () => {
    ortam = await testSemasiAc('okdgoc');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-okd-'));
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('yalnız uygun satırın dört düğüm alanı dolar; uçuştaki sonra dolar; iz ve geri alma yalnız göçün doldurduklarına dokunur', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    const { ayar, sema, sahip } = ortam;
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    const goc = hepsi.find((ad) => ad.endsWith(GOC));
    assert.ok(goc, '4297 göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ayar, klasor, { sema });
    // 4303 işlevi genişletir; bu test 4297 göçünün kendisini sınar.
    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));

    const kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'okd-kisi', kullaniciAdi: 'okd-kisi', parola: 'dogru-parola-1' }));
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('OKD-', 0)");
    const kart = async (n: number, tur: string): Promise<number> => (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'OKD-', $3, 'aktif', $4, $5, $5) RETURNING no`, [`okd-${n}`, tur, n, JSON.stringify({ id: `okd-${n}`, com: { ad: `Deneme ${n}` } }), kisi]))!.no;
    const mamul = await kart(1, 'mamul');
    const yari = await kart(2, 'yarimamul');
    const rev = (await sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [mamul, kisi]))!.id;
    const patlatma = (await sahip.tek<{ id: number }>(
      "INSERT INTO rota_patlatma (kok_malzeme_id, kok_rota_revizyonu_id, ozet, kisi_id) VALUES ($1, $2, 'okd', $3) RETURNING id", [mamul, rev, kisi]))!.id;
    const tip = (await sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('OKD-T', 'Deneme', 'TAL') RETURNING id"))!.id;
    const firma = (await sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fasoncu', 'tedarikci', $1, true) RETURNING id", [kisi]))!.id;

    let emirNo = 0;
    const emir = async (cokKatmanli: boolean, durum: 'planli' | 'bitti' = 'planli', kapanis?: 'acik' | 'tamam'): Promise<number> => {
      emirNo += 1;
      const bitti = durum === 'bitti';
      const id = (await sahip.tek<{ id: number }>(
        `INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, malzeme_no, kaynak_rota_revizyonu_id, patlatma_id, durum, baslama, bitis, saglam_adet)
         VALUES ($1, 'Deneme', 4, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [`P-OKD-${emirNo}`, kisi, mamul, rev, cokKatmanli ? patlatma : null, durum, bitti ? '2026-12-01T08:00:00Z' : null, bitti ? '2026-12-02T08:00:00Z' : null, bitti ? 4 : null]))!.id;
      if (kapanis !== undefined) await sahip.sorgu(KAPANIS, [id, kapanis]);
      return id;
    };
    const adim = async (e: number, op: number, g: { dugum?: string | null; fason?: boolean; ek?: string; durum?: Durum; onculler?: number[] }): Promise<number> => {
      const d = g.dugum ?? null;
      const durum = g.durum ?? 'bekliyor';
      const id = (await sahip.tek<{ id: number }>(
        `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, fason_firma_id, termin_gun, tur, ek_aciklama,
           dugum, dugum_malzeme_id, kaynak_op_no, birim_carpani, durum, baslama, bitis, saglam_adet)
         VALUES ($1, $2, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING id`,
        [e, op, tip, `Adım ${op}`, g.fason === true ? firma : null, g.fason === true ? 3 : null, g.ek === undefined ? 'rota' : 'ek', g.ek ?? null,
          d, d === null ? null : d === '0' ? mamul : yari, d === null ? null : op, d === null ? null : '1.0000',
          durum, durum === 'bekliyor' ? null : '2026-12-01T09:00:00Z', durum === 'tamam' ? '2026-12-01T10:00:00Z' : null, durum === 'tamam' ? 4 : null]))!.id;
      if (g.onculler !== undefined) {
        await sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_dali (is_emri_id) VALUES ($1)', [id]);
        for (const o of g.onculler) await sahip.sorgu("INSERT INTO uretim_emirleri_is_emri_onculu (is_emri_id, oncul_is_emri_id, tur) VALUES ($1, $2, 'bekleyen')", [id, o]);
      }
      return id;
    };
    // Düğüm ortasında fason ve arkasında kontrol: d1 -> fason -> kontrol -> d3 -> kök.
    const zincir = async (e: number, ek: string, g: { fason?: Durum; kontrol?: Durum; dugum?: string; fasonDugumu?: string | null } = {}) => {
      const dugum = g.dugum ?? '0.1';
      const d1 = await adim(e, 1, { dugum, durum: g.fason === undefined || g.fason === 'bekliyor' ? 'bekliyor' : 'tamam', onculler: [] });
      const f = await adim(e, 2, { dugum: g.fasonDugumu === undefined ? dugum : g.fasonDugumu, fason: true, durum: g.fason ?? 'bekliyor', onculler: [d1] });
      const k = await adim(e, 3, { ek, durum: g.kontrol ?? 'bekliyor', onculler: [f] });
      await adim(e, 4, { dugum, onculler: [k] });
      return { d1, f, k };
    };

    const gkk = await zincir(await emir(true), OTOMATIK_GKK);
    const muayene = await zincir(await emir(true), OTOMATIK_MUAYENE);
    const ucus = await zincir(await emir(true), OTOMATIK_GKK, { fason: 'calisiyor' });
    const bittiAcik = await zincir(await emir(true, 'bitti', 'acik'), OTOMATIK_GKK, { fason: 'tamam', kontrol: 'tamam' });
    const kapanmis = await zincir(await emir(true, 'bitti', 'tamam'), OTOMATIK_GKK, { fason: 'tamam', kontrol: 'tamam' });
    const tekKatman = await zincir(await emir(false), OTOMATIK_GKK, { fasonDugumu: null, dugum: '0' });
    const kok = await zincir(await emir(true), OTOMATIK_GKK, { dugum: '0' });
    const onculuDugumsuz = await zincir(await emir(true), OTOMATIK_GKK, { fasonDugumu: null });
    const cokOncul = await zincir(await emir(true), OTOMATIK_GKK);
    await sahip.sorgu("INSERT INTO uretim_emirleri_is_emri_onculu (is_emri_id, oncul_is_emri_id, tur) VALUES ($1, $2, 'bekleyen')", [cokOncul.k, cokOncul.d1]);
    const elleEk = await zincir(await emir(true), 'Elle ek adım');

    const onceki = await sahip.sorgu<Satir>('SELECT * FROM uretim_emirleri_is_emri ORDER BY id');
    const oncekiOncul = await sahip.sorgu<Satir>('SELECT * FROM uretim_emirleri_is_emri_onculu ORDER BY is_emri_id, oncul_is_emri_id');
    await gocleriUygula(ayar, klasor, { sema });
    const sonra = await sahip.sorgu<Satir>('SELECT * FROM uretim_emirleri_is_emri ORDER BY id');

    const dolan = [gkk.k, muayene.k, kapanmis.k, kok.k];
    // Kabul 2: dolan satırda yalnız dört düğüm alanı değişir, düğümü fasonunkidir; öteki her satır her sütunuyla aynıdır.
    for (const r of onceki) {
      const id = r['id'] as number;
      const s = satir(sonra, id);
      const degisen = Object.keys(r).filter((k) => String(r[k]) !== String(s[k]));
      if (dolan.includes(id)) assert.deepEqual(degisen.sort(), [...DUGUM_ALANLARI].sort(), `iş emri ${String(id)} yalnız düğüm alanları`);
      else assert.deepEqual(degisen, [], `iş emri ${String(id)} değişmez`);
    }
    for (const z of [gkk, muayene, kapanmis, kok]) assert.deepEqual(dugumu(sonra, z.k), dugumu(sonra, z.f), 'kontrol fasonun düğümünü alır');
    assert.equal(satir(sonra, kok.k)['dugum'], '0', 'kökteki fasonun kontrolü kök düğümündedir');
    for (const z of [ucus, bittiAcik, tekKatman, onculuDugumsuz, cokOncul, elleEk]) assert.equal(satir(sonra, z.k)['dugum'], null);
    assert.deepEqual(await sahip.sorgu<Satir>('SELECT * FROM uretim_emirleri_is_emri_onculu ORDER BY is_emri_id, oncul_is_emri_id'), oncekiOncul, 'öncül bağı değişmez');
    const iz = async () => (await sahip.sorgu<{ is_emri_id: number }>('SELECT is_emri_id FROM uretim_emirleri_kontrol_dugumu_izi ORDER BY is_emri_id')).map((r) => r.is_emri_id);
    assert.deepEqual(await iz(), [...dolan].sort((a, b) => a - b));

    // İkinci çağrı: dolacak satır kalmadıysa hiçbir şey değişmez; uçuştaki kalan sayılır.
    assert.deepEqual(await sahip.tek('SELECT dolan, kalan FROM uretim_emirleri_kontrol_dugumu_doldur()'), { dolan: 0, kalan: 2 });
    // Uçuştaki adımlar kapanınca (fason döner, kontrol biter; kapanış tamamlanır) işlevin sonraki çağrısı onları da doldurur.
    await sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = '2026-12-01T09:00:00Z', bitis = '2026-12-01T10:00:00Z', saglam_adet = 4 WHERE id = ANY($1::int[])", [[ucus.f, ucus.k]]);
    await sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = '2026-12-01T08:00:00Z', bitis = '2026-12-02T08:00:00Z', saglam_adet = 4 WHERE id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $1)", [ucus.k]);
    await sahip.sorgu("UPDATE uretim_emirleri_kapanis SET durum = 'tamam', tamamlanma = now(), eski = true WHERE uretim_emri_id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $1)", [bittiAcik.k]);
    assert.deepEqual(await sahip.tek('SELECT dolan, kalan FROM uretim_emirleri_kontrol_dugumu_doldur()'), { dolan: 2, kalan: 0 });
    const sonra2 = await sahip.sorgu<Satir>('SELECT * FROM uretim_emirleri_is_emri ORDER BY id');
    for (const z of [ucus, bittiAcik]) assert.deepEqual(dugumu(sonra2, z.k), dugumu(sonra2, z.f));

    // Göçten sonra doğru açılan kontrol (uygulama düğümüyle yazar) izde yoktur; geri alma ona dokunmaz.
    const yeni = await zincir(await emir(true), OTOMATIK_GKK);
    await sahip.sorgu('UPDATE uretim_emirleri_is_emri g SET dugum = f.dugum, dugum_malzeme_id = f.dugum_malzeme_id, kaynak_op_no = f.kaynak_op_no, birim_carpani = f.birim_carpani FROM uretim_emirleri_is_emri f WHERE g.id = $1 AND f.id = $2', [yeni.k, yeni.f]);
    await sahip.sorgu(GERI_ALMA);
    const geri = await sahip.sorgu<Satir>('SELECT * FROM uretim_emirleri_is_emri ORDER BY id');
    for (const id of [...dolan, ucus.k, bittiAcik.k]) assert.deepEqual(dugumu(geri, id), [null, null, null, null], `iş emri ${String(id)} geri alındı`);
    assert.deepEqual(dugumu(geri, yeni.k), dugumu(geri, yeni.f), 'göçten sonra açılan kontrol geri almada değişmez');

    // İz yalnız eklenir.
    await assert.rejects(sahip.sorgu('UPDATE uretim_emirleri_kontrol_dugumu_izi SET zaman = now()'));
  });
});

const GOC_4303 = '_uretim_emirleri_ek_adim_dugumu.sql';
// Geri alma: göç dosyasının başındaki ve KURGU 4303 madde 4'teki metnin aynısı.
const GERI_ALMA_4303 = `UPDATE uretim_emirleri_is_emri SET dugum = NULL, dugum_malzeme_id = NULL, kaynak_op_no = NULL, birim_carpani = NULL
 WHERE id IN (SELECT is_emri_id FROM uretim_emirleri_kontrol_dugumu_izi WHERE kaynak = '4303');`;

// 4303: çok katmanlı emre sonradan girmiş düğümsüz rework, tamir ve ek adıma öncülünün düğümü yazılır (öncül: öncül satırı varsa tek öncül,
// yoksa sırası bir küçük adım). Zincir tek çağrıda dolar. Başlamış adım ve başlamış öncüle bağlı adım beklemeye kalır. Veriler uydurmadır.
describe('ek adım düğüm göçü dolu tabloda (gerçek PostgreSQL, 4303)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';

  before(async () => {
    ortam = await testSemasiAc('ekdgoc');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-ekd-'));
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('hatalı parça zincirinde kalite, rework ve tekrar (zincirli düğümsüz adımlar) tek çağrıda dolar; uçuştaki kalır; iz kaynağı satır türüne göre, geri alma yalnız 4303', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    const { ayar, sema, sahip } = ortam;
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    const goc = hepsi.find((ad) => ad.endsWith(GOC_4303));
    assert.ok(goc, '4303 göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));

    const kisi = { id: 0 };
    let emirNo = 0;
    let mamul = 0, yari = 0, rev = 0, patlatma = 0, tip = 0, firma = 0;
    const kur = async () => {
      kisi.id = await ortam!.vt.tx((db) => yoneticiOlustur(db, { ad: 'ekd-kisi', kullaniciAdi: 'ekd-kisi', parola: 'dogru-parola-1' }));
      await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('EKD-', 0)");
      const kart = async (n: number, tur: string): Promise<number> => (await sahip.tek<{ no: number }>(
        `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
         VALUES ($1, $2, 'EKD-', $3, 'aktif', $4, $5, $5) RETURNING no`, [`ekd-${n}`, tur, n, JSON.stringify({ id: `ekd-${n}`, com: { ad: `Deneme ${n}` } }), kisi.id]))!.no;
      mamul = await kart(1, 'mamul');
      yari = await kart(2, 'yarimamul');
      rev = (await sahip.tek<{ id: number }>(
        "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
        [mamul, kisi.id]))!.id;
      patlatma = (await sahip.tek<{ id: number }>(
        "INSERT INTO rota_patlatma (kok_malzeme_id, kok_rota_revizyonu_id, ozet, kisi_id) VALUES ($1, $2, 'ekd', $3) RETURNING id", [mamul, rev, kisi.id]))!.id;
      tip = (await sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('EKD-T', 'Deneme', 'TAL') RETURNING id"))!.id;
      firma = (await sahip.tek<{ id: number }>(
        "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fasoncu', 'tedarikci', $1, true) RETURNING id", [kisi.id]))!.id;
    };
    const emir = async (cokKatmanli = true): Promise<number> => {
      emirNo += 1;
      return (await sahip.tek<{ id: number }>(
        `INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, malzeme_no, kaynak_rota_revizyonu_id, patlatma_id, durum)
         VALUES ($1, 'Deneme', 4, $2, $3, $4, $5, 'planli') RETURNING id`, [`P-EKD-${emirNo}`, kisi.id, mamul, rev, cokKatmanli ? patlatma : null]))!.id;
    };
    type Tur = 'rota' | 'ek' | 'rework' | 'tamir';
    const adim = async (e: number, op: number, g: { tur?: Tur; dugum?: string | null; fason?: boolean; ek?: string; durum?: Durum; onculler?: number[] }): Promise<number> => {
      const d = g.dugum ?? null;
      const durum = g.durum ?? 'bekliyor';
      const tur = g.tur ?? (g.ek === undefined ? 'rota' : 'ek');
      const id = (await sahip.tek<{ id: number }>(
        `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, fason_firma_id, termin_gun, tur, ek_aciklama,
           dugum, dugum_malzeme_id, kaynak_op_no, birim_carpani, durum, baslama, bitis, saglam_adet)
         VALUES ($1, $2, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING id`,
        [e, op, tip, `Adım ${op}`, g.fason === true ? firma : null, g.fason === true ? 3 : null, tur, tur === 'ek' ? g.ek ?? 'Deneme ek' : null,
          d, d === null ? null : d === '0' ? mamul : yari, d === null ? null : op, d === null ? null : '1.0000',
          durum, durum === 'bekliyor' ? null : '2026-12-01T09:00:00Z', durum === 'tamam' ? '2026-12-01T10:00:00Z' : null, durum === 'tamam' ? 0 : null]))!.id;
      if (g.onculler !== undefined) {
        await sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_dali (is_emri_id) VALUES ($1)', [id]);
        for (const o of g.onculler) await sahip.sorgu("INSERT INTO uretim_emirleri_is_emri_onculu (is_emri_id, oncul_is_emri_id, tur) VALUES ($1, $2, 'bekleyen')", [id, o]);
      }
      return id;
    };
    // Hatalı parçanın kök yolu: X kapanmış; kalite bağımsız (öncülsüz dal satırı), rework kaliteyi, tekrar reworkü bekler; ardıl tekrarı.
    const hatali = async (e: number, dugum = '0.1') => {
      const x = await adim(e, 10, { dugum, durum: 'tamam', onculler: [] });
      const kalite = await adim(e, 15, { tur: 'ek', onculler: [] });
      const rework = await adim(e, 16, { tur: 'rework', onculler: [kalite] });
      const tekrar = await adim(e, 17, { tur: 'rework', onculler: [rework] });
      await adim(e, 20, { dugum, onculler: [tekrar] });
      return { x, kalite, rework, tekrar };
    };

    await gocleriUygula(ayar, klasor, { sema });
    await kur();
    const zincir = await hatali(await emir());
    const kok = await hatali(await emir(), '0');
    const e2 = await emir();
    const tamirOncul = await adim(e2, 10, { dugum: '0.1', onculler: [] });
    const tamir = await adim(e2, 15, { tur: 'tamir', onculler: [tamirOncul] });
    const e3 = await emir();
    const dalsizX = await adim(e3, 10, { dugum: '0.1' });
    const dalsiz = await adim(e3, 15, { tur: 'ek' });
    // Uçuş: öncülü başlamış bağlı adım; kendisi başlamış adım.
    const e4 = await emir();
    const ucusOncul = await adim(e4, 10, { dugum: '0.1', durum: 'calisiyor', onculler: [] });
    const ucusBagli = await adim(e4, 15, { tur: 'rework', onculler: [ucusOncul] });
    const e5 = await emir();
    await adim(e5, 10, { dugum: '0.1', durum: 'tamam', onculler: [] });
    const baslamis = await adim(e5, 15, { tur: 'rework', durum: 'calisiyor', onculler: [] });
    // Dolmayan: iki öncüllü adım ve onu bekleyen (öncülü düğümsüz); tek katmanlı emir.
    const e6 = await emir();
    const a1 = await adim(e6, 10, { dugum: '0.1', onculler: [] });
    const a2 = await adim(e6, 11, { dugum: '0.1', onculler: [] });
    const ikiOncul = await adim(e6, 15, { tur: 'ek', onculler: [a1, a2] });
    const ikiOnculArdili = await adim(e6, 16, { tur: 'rework', onculler: [ikiOncul] });
    const e7 = await emir(false);
    const tekX = await adim(e7, 10, { onculler: [] });
    const tek = await adim(e7, 15, { tur: 'rework', onculler: [tekX] });
    // 4297'den uçuşta kalmış otomatik GKK (fason gitmiş) ve 4297'nin doldurduğu satır (izi kaynaksız eski satır).
    const e8 = await emir();
    const f8a = await adim(e8, 10, { dugum: '0.1', durum: 'tamam', onculler: [] });
    const f8 = await adim(e8, 20, { dugum: '0.1', fason: true, durum: 'calisiyor', onculler: [f8a] });
    const gkkUcus = await adim(e8, 25, { ek: OTOMATIK_GKK, onculler: [f8] });
    const e9 = await emir();
    const f9 = await adim(e9, 20, { dugum: '0.1', fason: true, onculler: [] });
    const gkkEski = await adim(e9, 25, { ek: OTOMATIK_GKK, onculler: [f9] });
    assert.deepEqual(await sahip.tek('SELECT dolan, kalan FROM uretim_emirleri_kontrol_dugumu_doldur()'), { dolan: 1, kalan: 1 }, '4297 işlevi kendi satırlarını doldurur');

    const onceki = await sahip.sorgu<Satir>('SELECT * FROM uretim_emirleri_is_emri ORDER BY id');
    const oncekiOncul = await sahip.sorgu<Satir>('SELECT * FROM uretim_emirleri_is_emri_onculu ORDER BY is_emri_id, oncul_is_emri_id');
    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    await gocleriUygula(ayar, klasor, { sema });
    const sonra = await sahip.sorgu<Satir>('SELECT * FROM uretim_emirleri_is_emri ORDER BY id');

    const dolan = [zincir.kalite, zincir.rework, zincir.tekrar, kok.kalite, kok.rework, kok.tekrar, tamir, dalsiz];
    for (const r of onceki) {
      const id = r['id'] as number;
      const degisen = Object.keys(r).filter((k) => String(r[k]) !== String(satir(sonra, id)[k]));
      if (dolan.includes(id)) assert.deepEqual(degisen.sort(), [...DUGUM_ALANLARI].sort(), `iş emri ${String(id)} yalnız düğüm alanları`);
      else assert.deepEqual(degisen, [], `iş emri ${String(id)} değişmez`);
    }
    for (const z of [zincir, kok]) for (const id of [z.kalite, z.rework, z.tekrar]) assert.deepEqual(dugumu(sonra, id), dugumu(sonra, z.x), 'hatalı adımın düğümü');
    assert.equal(satir(sonra, kok.tekrar)['dugum'], '0', 'kökteki hatalı adımın eklenenleri kök düğümündedir');
    assert.deepEqual(dugumu(sonra, tamir), dugumu(sonra, tamirOncul));
    assert.deepEqual(dugumu(sonra, dalsiz), dugumu(sonra, dalsizX), 'öncülsüz adımda öncül sırası bir küçük adımdır');
    for (const id of [ucusBagli, baslamis, ikiOncul, ikiOnculArdili, tek, gkkUcus]) assert.equal(satir(sonra, id)['dugum'], null);
    assert.deepEqual(await sahip.sorgu<Satir>('SELECT * FROM uretim_emirleri_is_emri_onculu ORDER BY is_emri_id, oncul_is_emri_id'), oncekiOncul, 'öncül bağı değişmez');
    const iz = async () => sahip.sorgu<{ is_emri_id: number; kaynak: string }>('SELECT is_emri_id, kaynak FROM uretim_emirleri_kontrol_dugumu_izi ORDER BY is_emri_id');
    assert.deepEqual(await iz(), [{ is_emri_id: gkkEski, kaynak: '4297' }, ...dolan.map((id) => ({ is_emri_id: id, kaynak: '4303' }))].sort((a, b) => a.is_emri_id - b.is_emri_id));

    assert.deepEqual(await sahip.tek('SELECT dolan, kalan FROM uretim_emirleri_kontrol_dugumu_doldur()'), { dolan: 0, kalan: 3 }, 'ikinci çağrı bir şey değiştirmez');
    // 4297'nin uçuştaki satırı sonraki pencerede genişleyen işlevle dolar; izi satır türüne göre '4297'dir.
    await sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = '2026-12-01T08:00:00Z', bitis = '2026-12-02T08:00:00Z', saglam_adet = 4 WHERE id = $1", [e8]);
    assert.deepEqual(await sahip.tek('SELECT dolan, kalan FROM uretim_emirleri_kontrol_dugumu_doldur()'), { dolan: 1, kalan: 2 });
    assert.deepEqual((await iz()).find((r) => r.is_emri_id === gkkUcus), { is_emri_id: gkkUcus, kaynak: '4297' });

    await sahip.sorgu(GERI_ALMA_4303);
    const geri = await sahip.sorgu<Satir>('SELECT * FROM uretim_emirleri_is_emri ORDER BY id');
    for (const id of dolan) assert.deepEqual(dugumu(geri, id), [null, null, null, null], `iş emri ${String(id)} geri alındı`);
    for (const [id, f] of [[gkkEski, f9], [gkkUcus, f8]] as const) assert.deepEqual(dugumu(geri, id), dugumu(geri, f), '4297 satırı geri almada değişmez');
    await assert.rejects(sahip.sorgu("INSERT INTO uretim_emirleri_kontrol_dugumu_izi (is_emri_id, kaynak) VALUES ($1, 'baska')", [tek]), /kontrol_dugumu_izi_kaynak/);
  });
});
