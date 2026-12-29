import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { KmHataliKararCevabi, KmHataliKararGovdesi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { malzemeIstegiCevabi, toplamaAyrintiCevabi, uretimLotlariCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { ToplamaAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { HataliKarari } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirSayim, isEmriKaynagiYaz, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { kilitteBekleyenler, malKabulAlaniCiz, reworkuOnayla } from '../../test-ortak.ts';

// 4877 D2b: kararı bekleyen hatalı partinin bir kısmına karar. Ölçü, operatörün aynı parçaları baştan ayrı ayrı girmiş olmasıdır: referans
// test içinde gerçekten koşar, sayı elle yazılmaz.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = {
  depo: ['stok.giris', 'stok.transfer', 'stok.istek', 'stok.toplama', 'etiket-merkezi.oku'],
  operator: ['stok.istek'],
};
const KARARLAR: readonly HataliKarari[] = ['hurda', 'red', 'rework', 'kabul', 'sartli_kabul'];
interface Cevap<T = unknown> { durum: number; govde: T }
interface Hata { kod: string; mesaj: string }

describe('kısmi kalite kararı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sira = 0;
  let hazirlikKonumu = 0;
  let projeId = 0;
  let tip = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function kisiEkle(ad: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [ad]);
    const yonetici = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    kisiler.set(ad, await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, kisiler.get('yonetici')!, y, rol!.id);
      await rolAl(db, kisiler.get('yonetici')!, y, yonetici!.id);
      return y;
    }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function kart(tur: 'hammadde' | 'mamul'): Promise<number> {
    sira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['KSM-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'KSM-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`ksm-dnm-${sira}`, tur, sira, JSON.stringify({ id: `ksm-dnm-${sira}`, com: { ad: `ORN kalite ${sira}` } }), kisiler.get('yonetici')]))!.no;
  }
  async function istasyon(): Promise<{ id: number; makine: number }> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`KIM${sira}`, 'ORN merkez']);
    const ist = (await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`KIS${sira}`, `ORN istasyon ${sira}`, im!.id]))!.id;
    await o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator'", [ist]);
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`KMK${sira}`, 'Tezgah', ist]))!.id;
    return { id: ist, makine };
  }
  const revizyonlar = new Map<number, number>();
  async function emirAc(mm: number, hm: number | number[] | null, makine: number, adimSayisi: number, adet: number): Promise<number> {
    const bilesenler = (hm === null ? [] : Array.isArray(hm) ? hm : [hm]).map((no) => ({ malzemeNo: no, miktar: '1' }));
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const revizyon = revizyonlar.get(mm) ?? (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [mm, kisiler.get('yonetici')]))!.id;
    revizyonlar.set(mm, revizyon);
    return (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: mm, adet, teslim: null, kaynakRotaRevizyonId: revizyon, isEmirleri: Array.from({ length: adimSayisi }, (_, i) => ({
        sira: i + 1, opNo: (i + 1) * 10, ad: `Adım ${String(i + 1)}`, operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: i === 0 ? bilesenler : [],
      })),
    }))).uretimEmriId;
  }
  const malKabul = async (malzemeId: number, miktar: string): Promise<number> => {
    const c = await istek<Hata>('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return (await o().vt.tek<{ id: number }>('SELECT id::int FROM stok_parti WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 1', [malzemeId]))!.id;
  };
  async function toplaVeBitir(t: ToplamaAyrintiCevabi): Promise<void> {
    let surum = t.toplama.surum;
    for (const a of t.adimlar) {
      const c = await istek<ToplamaAyrintiCevabi>('depo', 'POST', `/stok/toplamalar/${t.toplama.id}/adimlar/${a.id}/topla`, { surum });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      surum = c.govde.toplama.surum;
    }
    const k = await istek('depo', 'POST', `/stok/toplamalar/${t.toplama.id}/kapat`, { surum, durum: 'bitti' });
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
  }
  // Lotlu emir: HM kabulde, istek emre bağlı, hazırlıkta UL doğar, lot istasyona gider ve operatör alır.
  async function istasyondaLot(miktar: string, adet: number, adimSayisi: number) {
    const mm = await kart('mamul');
    const hm = await kart('hammadde');
    const a = await istasyon();
    const e = await emirAc(mm, hm, a.makine, adimSayisi, adet);
    const lt = await malKabul(hm, '40');
    const i = await istek<Hata>('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: hm, miktar, istasyonId: a.id, uretimEmriId: e, not: null, kaynakKimligi: randomUUID() });
    assert.equal(i.durum, 200, JSON.stringify(i.govde));
    const t = await istek('depo', 'POST', '/stok/toplamalar', { ad: 'ORN hazirlik', kalemler: [], istekIdler: [malzemeIstegiCevabi.parse(i.govde).istek.id], hedef: { konumId: hazirlikKonumu } });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    await toplaVeBitir(toplamaAyrintiCevabi.parse(t.govde));
    const ul = uretimLotlariCevabi.parse((await istek('depo', 'GET', '/stok/uretim-lotlari')).govde).lotlar.filter((x) => x.uretimEmriId === e && x.malzemeId === hm).sort((p, q) => p.id - q.id).at(-1)!;
    const g = await istek<{ teslim: { id: number; surum: number } } & Hata>('depo', 'POST', '/stok/teslimler/gonder', {
      malzemeId: hm, miktar, statuId: null, kaynak: { konumId: hazirlikKonumu }, hedef: { istasyonId: a.id }, refakatPartisiId: ul.id, kaynakKimligi: randomUUID(),
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const al = await istek('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: miktar });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    const ulParti = (await o().vt.tek<{ id: number }>('SELECT id::int FROM stok_parti WHERE refakat_partisi_id = $1 AND malzeme_id = $2', [ul.id, hm]))!.id;
    const adim = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no LIMIT 1', [e]))!.id;
    return { mm, hm, a, e, lt, ul, ulParti, adim };
  }
  before(async () => {
    ortam = await testVeritabaniKur('stok_kismi_karar');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.KISMI', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    tip = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('KSM-TIP', 'ORN tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('KSM-KAL', 'ORN kalite', 'KAL')");
    await ortam.sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('KSM-HN', 'ORN neden', 995)");
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    for (const rol of ['depo', 'operator', 'planlama_proje', 'kalite']) await kisiEkle(rol);
    await malKabulAlaniCiz(ortam.vt);
    hazirlikKonumu = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT depo_id, 'ORN-HZR', 'ORN hazirlik', 'depo_zemini' FROM stok_konum WHERE kod = 'KABUL' RETURNING id"))!.id;
    await o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'stok.uretim-lotu-akisi', 'true'::jsonb, min(id) FROM kisi
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  const kullanici = async (ad: string) => (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get(ad)!)))!;
  // Yol: 'kol' emrin 10 parçasından 5'i, 'kok' emrin 5 parçasının tamamı hatalıdır. Hatalı adım OP10 ya da (son) tek adımdır.
  type Yol = 'kol' | 'kok';
  async function calisan(yol: Yol, adimSayisi = 2) {
    const adet = yol === 'kol' ? 10 : 5;
    const x = await istasyondaLot(String(adet), adet, adimSayisi);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, $3)', [x.hm, x.e, adet]);
    const k = await kullanici('operator');
    await o().vt.tx((db) => emirBaslat(db, k, x.e, undefined, undefined, undefined, { refakatPartisiId: x.ul.id, gerekce: null }));
    return x;
  }
  type Kurulum = Awaited<ReturnType<typeof calisan>>;
  async function hatali(x: Kurulum, adet: number, emirId = x.e): Promise<number> {
    const c = await istek<{ kayitId: number } & Hata>('operator', 'POST', `/uretim-emirleri/${emirId}/hatali`, { hurdaNedeniKodu: 'KSM-HN', adet, aciklama: 'ORN aciklama' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.kayitId;
  }
  const kararIste = (kayit: number, karar: HataliKarari, ek: Pick<Partial<KmHataliKararGovdesi>, 'adet' | 'beklenenAdet' | 'inceleme'> = {}) =>
    istek<KmHataliKararCevabi & Hata>('kalite', 'POST', `/kalite-merkezi/hatali/${kayit}/karar`, {
      karar, ncrKimlik: randomUUID(), ciddiyet: 'Minör', not: karar === 'sartli_kabul' ? 'ORN sart' : null, ...ek,
    });
  async function kararVer(kayit: number, karar: HataliKarari, ek: Pick<Partial<KmHataliKararGovdesi>, 'adet' | 'beklenenAdet' | 'inceleme'> = {}): Promise<KmHataliKararCevabi> {
    const c = await kararIste(kayit, karar, ek);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    if (karar !== 'rework') return c.govde;
    const p = await reworkuOnayla(o().vt, c.govde.kayit.id, (yol, govde) => istek('planlama_proje', 'POST', yol, govde));
    assert.equal(p.durum, 200, JSON.stringify(p.govde));
    return c.govde;
  }
  const kayitlar = (e: number) => o().vt.sorgu<{ id: number; adet: number; karar: string | null; bolunen: number | null; ilk: number | null; hedef: number }>(
    `SELECT id, adet, karar, bolunen_kayit_id AS bolunen, ilk_adet AS ilk, hedef_emir_id AS hedef FROM uretim_emirleri_hatali_kaydi
      WHERE uretim_emri_id = $1 AND iptal_zamani IS NULL ORDER BY id`, [e]);

  // Ayrı girilen her hatalıda çalışılan lotun numarası bir kez daha değişir, stok yeni numaraya taşınır; bölmede değişmez (KB-8). Bu yüzden
  // kapanmış numaralar ve numara taşıması karşılaştırılmaz. Karşılaştırılan sayılar. Kimlik, numara ve zaman yoktur; kollar adet ve yerine göre dizilir.
  async function sonuc(x: Kurulum) {
    const emirler = (await o().vt.sorgu<{ id: number }>(
      `WITH RECURSIVE z(id) AS (SELECT $1::int UNION SELECT e.id FROM z JOIN uretim_emri e ON e.ust_emir_id = z.id) SELECT id FROM z`, [x.e])).map((r) => r.id);
    const kollar = await o().vt.sorgu<{ kok: boolean; adet: number }>(
      `SELECT e.id = $2 AS kok, e.ust_emir_id = $2 AS "koku", e.adet, e.durum, e.bolunme_sira AS "bolunmeSira", e.birlesme_op_no AS "birlesmeOpNo", e.birlestigi_emir_id IS NOT NULL AS katildi,
              (SELECT json_agg(json_build_array(i.sira, i.op_no, i.ad, i.tur, i.durum, i.saglam_adet, i.istasyon_id IS NOT NULL,
                 (SELECT json_agg(json_build_array(s.tur, s.adet) ORDER BY s.tur, s.adet) FROM (SELECT tur, sum(adet)::int AS adet FROM uretim_sayimi y WHERE y.is_emri_id = i.id GROUP BY tur) s)) ORDER BY i.sira)
                 FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = e.id) AS adimlar
         FROM uretim_emri e WHERE e.id = ANY($1::int[]) ORDER BY e.id <> $2, e.adet, e.durum, e.bolunme_sira`, [emirler, x.e]);
    const stok = await o().vt.sorgu(
      `SELECT CASE b.malzeme_id WHEN $1 THEN 'hm' ELSE 'mm' END AS malzeme, k.tur, b.statu_id AS statu, b.kalite_durumu AS kalite, sum(b.miktar)::text AS miktar
         FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id IN ($1, $2) GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4`, [x.hm, x.mm]);
    const hareket = await o().vt.sorgu(
      `SELECT CASE malzeme_id WHEN $1 THEN 'hm' ELSE 'mm' END AS malzeme, tur, cikis_nedeni AS neden, sum(miktar)::text AS miktar
         FROM stok_hareketi WHERE malzeme_id IN ($1, $2) AND tur <> 'transfer' GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`, [x.hm, x.mm]);
    const rezerve = await o().vt.sorgu(
      `SELECT CASE r.malzeme_id WHEN $1 THEN 'hm' ELSE 'mm' END AS malzeme, r.uretim_emri_id = $3 AS kok, sum(r.miktar)::text AS miktar
         FROM stok_rezerve r WHERE r.malzeme_id IN ($1, $2) GROUP BY 1, 2 ORDER BY 1, 2`, [x.hm, x.mm, x.e]);
    const lotlar = (await istek<{ lotlar: { uretimEmriId: number; adet: number | null; lotNo: string; durum: string }[] }>('depo', 'GET', '/stok/uretim-lotlari')).govde.lotlar
      .filter((l) => emirler.includes(l.uretimEmriId) && l.durum !== 'birlesti' && !/-[HK]\d*$/.test(l.lotNo)).map((l) => [l.adet, l.durum]).sort((p, q) => String(p).localeCompare(String(q)));
    const karantina = await o().vt.sorgu(
      `SELECT r.adet, r.kalite_karari AS karar FROM stok_refakat_partisi r WHERE r.hatali_kaydi_id = ANY($1::int[]) AND r.durum = 'acik' ORDER BY r.adet`, [(await kayitlar(x.e)).map((k) => k.id)]);
    const telafi = (await istek<Record<string, unknown>>('planlama_proje', 'GET', `/adimli-emirler/${x.e}/telafi`)).govde;
    const ncr = (await o().vt.tek<{ adet: number }>(
      `SELECT COALESCE(sum((b.govde->>'miktar')::int), 0)::int AS adet FROM kalite_merkezi_belge b
        WHERE b.koleksiyon = 'ncr' AND b.kimlik IN (SELECT ncr_kimlik FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = ANY($1::int[]))`, [emirler]))!.adet;
    return { kollar, stok, hareket, rezerve, lotlar, karantina, telafi: { ...telafi, kaynak: null }, ncr };
  }
  // Emir numarasının sonu kolun açılış sırasıdır; bölünmüşte ayrılan kol sonra açılır.
  const sade = (s: Awaited<ReturnType<typeof sonuc>>): unknown => JSON.parse(JSON.stringify(s).replace(/ORN istasyon \d+/g, 'ORN istasyon'));

  for (const yol of ['kol', 'kok'] as const) {
    for (const ilk of KARARLAR) {
      test(`KB-4 ${yol}: önce 2 ${ilk}, sonra 3 her karar; her sayı baştan ayrı girilmiş 2 ve 3 ile aynı`, async () => {
        for (const sonra of KARARLAR) {
          const r = await calisan(yol);
          const [iki, uc] = [await hatali(r, 2), await hatali(r, 3)];
          await kararVer(iki, ilk);
          const ara = await sonuc(r);
          await kararVer(uc, sonra);
          const beklenen = await sonuc(r);

          const x = await calisan(yol);
          const bes = await hatali(x, 5);
          const c = await kararVer(bes, ilk, { adet: 2, beklenenAdet: 5 });
          assert.deepEqual([c.kayit.adet, c.kayit.karar ?? c.oneri?.durum, c.kayit.bolunenKayitId, c.kalan], [2, ilk === 'rework' ? 'bekliyor' : ilk, bes, { kayitId: bes, adet: 3 }]);
          assert.deepEqual(sade(await sonuc(x)), sade(ara), `${ilk}, 3 adet bekler`);
          await kararVer(bes, sonra, { beklenenAdet: 3 });
          const olan = await sonuc(x);
          assert.deepEqual(sade(olan), sade(beklenen), `${ilk}, ${sonra}`);
          assert.ok(olan.ncr === 5 && olan.stok.length > 0 && olan.kollar.length > 1, 'boş sonuç karşılaştırılmaz');
        }
      });
    }
  }

  const emirDurumu = async (e: number) =>
    (await o().vt.tek<{ durum: string; adet: number; saglam: number | null }>('SELECT durum, adet, saglam_adet AS saglam FROM uretim_emri WHERE id = $1', [e]))!;
  // Aynı karar bölünerek ya da tek seferde: kol sayısı ayrıdır, parça ve stok sayıları aynıdır.
  const toplam = async (x: Kurulum) => {
    const { stok, hareket, lotlar, telafi, ncr } = await sonuc(x);
    const adimlar = await o().vt.sorgu(
      `SELECT y.tur, sum(y.adet)::int AS adet FROM uretim_sayimi y JOIN uretim_emri e ON e.id = y.emir_id WHERE e.id = $1 OR e.ust_emir_id = $1 GROUP BY 1 ORDER BY 1`, [x.e]);
    const parca = (await o().vt.tek<{ adet: number }>(
      'SELECT sum(adet)::int AS adet FROM uretim_emri WHERE (id = $1 OR ust_emir_id = $1) AND birlestigi_emir_id IS NULL', [x.e]))!.adet;
    // Her rework kendi lotunu açar; lotların sayısı değil toplam adedi karşılaştırılır.
    const lotAdedi = lotlar.reduce((t, l) => t + Number(l[0] ?? 0), 0);
    return JSON.parse(JSON.stringify({ stok, hareket, lotAdedi, telafi, ncr, adimlar, parca, durum: (await emirDurumu(x.e)).durum })) as unknown;
  };
  for (const yol of ['kol', 'kok'] as const) {
    test(`KB-2 ${yol}: 2 ve 3 aynı kararı alınca parça ve stok sayıları tek seferde 5 ile aynı`, async () => {
      for (const karar of KARARLAR) {
        const [tek, x] = [await calisan(yol), await calisan(yol)];
        await kararVer(await hatali(tek, 5), karar);
        const bes = await hatali(x, 5);
        await kararVer(bes, karar, { adet: 2, beklenenAdet: 5 });
        await kararVer(bes, karar, { adet: 3, beklenenAdet: 3 });
        assert.deepEqual(await toplam(x), await toplam(tek), karar);
      }
    });

    test(`KB-3 ${yol}: peş peşe üç bölme; dört karar, toplam 5, kollar aynı yerde açılır ve katılır, hepsi ilk kaydı gösterir`, async () => {
      const x = await calisan(yol);
      const kok = await hatali(x, 5);
      for (const [n, karar] of (['kabul', 'hurda', 'rework'] as const).entries()) {
        const c = await kararVer(kok, karar, { adet: 1, beklenenAdet: 5 - n });
        assert.deepEqual(c.kalan, { kayitId: kok, adet: 4 - n });
      }
      assert.equal((await kararVer(kok, 'red', { beklenenAdet: 2 })).kalan, null);
      const l = await kayitlar(x.e);
      assert.deepEqual(l.map((k) => [k.adet, k.karar, k.bolunen, k.ilk]), [[2, 'red', null, 5], [1, 'kabul', kok, null], [1, 'hurda', kok, null], [1, 'rework', kok, null]]);
      const yerler = await o().vt.sorgu<{ ust: number; sira: number; op: number }>(
        `SELECT e.ust_emir_id AS ust, e.bolunme_sira AS sira, e.birlesme_op_no AS op FROM uretim_emri e WHERE e.id = ANY($1::int[])`, [l.slice(1).map((k) => k.hedef)]);
      assert.deepEqual(yerler, Array.from({ length: 3 }, () => ({ ust: x.e, sira: 1, op: 20 })));
      assert.equal((await sonuc(x)).ncr, 5);
    });

    test(`KB-5 ${yol}: hatalı adım rotanın sonundaysa kabul edilen parça mamul olarak girer; sayılar baştan ayrı girilmişle aynı`, async () => {
      for (const [ilk, sonra] of [['kabul', 'hurda'], ['hurda', 'sartli_kabul'], ['rework', 'kabul']] as const) {
        const r = await calisan(yol, 1);
        const [iki, uc] = [await hatali(r, 2), await hatali(r, 3)];
        await kararVer(iki, ilk);
        await kararVer(uc, sonra);
        const x = await calisan(yol, 1);
        const bes = await hatali(x, 5);
        await kararVer(bes, ilk, { adet: 2, beklenenAdet: 5 });
        await kararVer(bes, sonra, { beklenenAdet: 3 });
        const olan = await sonuc(x);
        assert.deepEqual(sade(olan), sade(await sonuc(r)), `${ilk}, ${sonra}`);
        const mamul = (await o().vt.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::int::text AS m FROM stok_bakiye WHERE malzeme_id = $1', [x.mm]))!.m;
        assert.equal(Number(mamul), (ilk === 'kabul' ? 2 : 0) + (sonra === 'hurda' ? 0 : 3), 'kabul edilen parça mamuldür');
      }
    });
  }

  // Rework kolu biter gibi olurken bütün parçası yeniden hatalı çıkar: kayıt kolun kendisindedir ve kolda ardıl adım yoktur (Risk K10).
  async function kolYenidenHatali(): Promise<{ x: Kurulum; kol: number }> {
    const x = await calisan('kol');
    await kararVer(await hatali(x, 5), 'rework');
    const kol = (await kayitlar(x.e))[0]!.hedef;
    const y = await kullanici('yonetici');
    const b = await istasyon();
    for (const a of await o().vt.sorgu<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor'", [kol])) {
      await o().vt.tx((db) => isEmriKaynagiYaz(db, y, a.id, { tur: 'makine', id: b.makine }));
    }
    const baslat = () => o().vt.tx((db) => emirBaslat(db, y, kol, undefined, undefined, undefined, { refakatPartisiId: null, gerekce: 'ORN gerekce' }));
    await baslat();
    await o().vt.tx((db) => emirBitir(db, y, kol, 5));
    await baslat();
    return { x, kol };
  }
  test('K10: rework kolunun bütün parçası yeniden hatalıysa ayrılan parça kardeş kola geçer; iki sırayla baştan ayrı girilmişle aynı', async () => {
    for (const [ilk, sonra] of [['kabul', 'hurda'], ['hurda', 'kabul'], ['rework', 'hurda'], ['hurda', 'rework']] as const) {
      const r = await kolYenidenHatali();
      const [iki, uc] = [await hatali(r.x, 2, r.kol), await hatali(r.x, 3, r.kol)];
      await kararVer(iki, ilk);
      await kararVer(uc, sonra);
      const { x, kol } = await kolYenidenHatali();
      const bes = await hatali(x, 5, kol);
      const c = await kararVer(bes, ilk, { adet: 2, beklenenAdet: 5 });
      const yeni = (await o().vt.tek<{ ust: number; op: number | null }>('SELECT ust_emir_id AS ust, birlesme_op_no AS op FROM uretim_emri WHERE id = $1', [c.kayit.hedefEmir.id]))!;
      assert.deepEqual(yeni, { ust: x.e, op: 20 }, 'kolun kolu değil, kardeşi');
      await kararVer(bes, sonra, { beklenenAdet: 3 });
      assert.deepEqual(sade(await sonuc(x)), sade(await sonuc(r.x)), `${ilk}, ${sonra}`);
    }
  });

  test('K12: sayılmış parçadan ayrılan kayıt bölününce sayılar baştan ayrı girilmişle ve tek seferle aynı', async () => {
    const sayilmis = async (adetler: number[]) => {
      const x = await calisan('kol');
      const y = await kullanici('yonetici');
      await o().vt.tx((db) => emirSayim(db, y, x.e, { tur: 'saglam', adet: 6, refakatPartisiId: x.ul.id }, { ilkParca: 'gerekmez' }));
      const idler: number[] = [];
      for (const adet of adetler) {
        const c = await istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${x.e}/hatali`, { hurdaNedeniKodu: 'KSM-HN', adet, saglamdan: true });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        idler.push(c.govde.kayitId);
      }
      return { x, idler };
    };
    const [ayri, tek, bol] = [await sayilmis([2, 3]), await sayilmis([5]), await sayilmis([5])];
    await kararVer(ayri.idler[0]!, 'hurda');
    await kararVer(ayri.idler[1]!, 'hurda');
    await kararVer(tek.idler[0]!, 'hurda');
    await kararVer(bol.idler[0]!, 'hurda', { adet: 2, beklenenAdet: 5 });
    await kararVer(bol.idler[0]!, 'hurda', { beklenenAdet: 3 });
    assert.deepEqual(sade(await sonuc(bol.x)), sade(await sonuc(ayri.x)));
    assert.deepEqual(await toplam(bol.x), await toplam(tek.x));
  });

  test('emir bölünmüş kayıtla sürer: 2 kabul, 3 hurda sonrası OP20 iki parçayla biter; 2 rework sürerken 3 hurda emri durdurmaz', async () => {
    const x = await calisan('kok');
    const bes = await hatali(x, 5);
    await kararVer(bes, 'kabul', { adet: 2, beklenenAdet: 5 });
    assert.equal((await kararVer(bes, 'hurda', { beklenenAdet: 3 })).uyari?.includes('Emir durdu') ?? false, false);
    const y = await kullanici('yonetici');
    await o().vt.tx((db) => emirBaslat(db, y, x.e, undefined, undefined, undefined, { refakatPartisiId: null, gerekce: 'ORN gerekce' }));
    await o().vt.tx((db) => emirBitir(db, y, x.e, 2));
    const e = await emirDurumu(x.e);
    assert.deepEqual([e.durum, e.saglam], ['bitti', 2]);
    const z = await calisan('kok');
    const diger = await hatali(z, 5);
    await kararVer(diger, 'rework', { adet: 2, beklenenAdet: 5 });
    assert.doesNotMatch((await kararVer(diger, 'hurda', { beklenenAdet: 3 })).uyari ?? '', /Emir durdu/);
  });

  const satirSayisi = async (x: Kurulum) => (await o().vt.tek<Record<string, number>>(
    `SELECT (SELECT count(*)::int FROM uretim_emirleri_hatali_kaydi h WHERE h.uretim_emri_id = $1) AS kayit,
            (SELECT count(*)::int FROM uretim_emri e WHERE e.ust_emir_id = $1) AS kol,
            (SELECT adet FROM uretim_emri WHERE id = $1) AS adet,
            (SELECT count(*)::int FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id WHERE e.id = $1 OR e.ust_emir_id = $1) AS adim,
            (SELECT count(*)::int FROM stok_hareketi WHERE malzeme_id = $2) AS hareket,
            (SELECT count(*)::int FROM stok_refakat_partisi WHERE uretim_emri_id = $1) AS lot,
            (SELECT count(*)::int FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr') AS ncr`, [x.e, x.hm]))!;

  test('reddedilen: görülen adet eskiyse, adet sınır dışıysa ya da yalnız gelirse hiçbir şey yazılmaz', async () => {
    const x = await calisan('kol');
    const bes = await hatali(x, 5);
    const once = await satirSayisi(x);
    const dene = async (ek: Record<string, number>) => { const c = await kararIste(bes, 'hurda', ek); return [c.durum, c.govde.mesaj]; };
    assert.deepEqual(await dene({ adet: 2 }), [400, 'Kısmi kararda ekranda görülen adet de gönderilir.']);
    for (const adet of [0, -1, 2.5]) assert.equal((await dene({ adet, beklenenAdet: 5 }))[0], 400);
    assert.deepEqual(await dene({ adet: 6, beklenenAdet: 5 }), [400, 'Adet 1 ile kayıttaki adet arasında tam sayı olmalı.']);
    assert.equal((await dene({ adet: 2, beklenenAdet: 4 }))[0], 409);
    assert.deepEqual(await satirSayisi(x), once);
    await kararVer(bes, 'hurda', { adet: 2, beklenenAdet: 5 });
    const sonra = await satirSayisi(x);
    const kaldi = '3 adet kaldı; ekran yenilendi, kararı kalan adede göre yazın.';
    assert.deepEqual(await dene({ beklenenAdet: 5 }), [409, kaldi], 'eski ekrandan bütün adede karar');
    assert.deepEqual(await dene({}), [409, kaldi], 'adedi bilmeyen istek bölünmüş kayda yazmaz');
    assert.deepEqual(await satirSayisi(x), sonra);
  });

  test('rotasız ve kapalı emirde kısmi karar yok, bütün adede karar sürer', async () => {
    const x = await calisan('kok');
    const bes = await hatali(x, 5);
    await o().sahip.sorgu('UPDATE uretim_emri SET kaynak_rota_revizyonu_id = NULL WHERE id = $1', [x.e]);
    const c = await kararIste(bes, 'hurda', { adet: 2, beklenenAdet: 5 });
    assert.deepEqual([c.durum, c.govde.mesaj], [409, 'Rotasız emirde bütün adede tek karar verilir.']);
    await kararVer(bes, 'hurda', { adet: 5, beklenenAdet: 5 });
  });

  test('karar bölmeden sonra reddedilirse bölme de geri döner: kayıt 5, eski lot geçerli, kol yok', async () => {
    const x = await calisan('kok');
    const bes = await hatali(x, 5);
    const once = await satirSayisi(x);
    const c = await istek<Hata>('kalite', 'POST', `/kalite-merkezi/hatali/${bes}/karar`, {
      karar: 'hurda', ncrKimlik: randomUUID(), ciddiyet: 'Minör', adet: 2, beklenenAdet: 5, inceleme: { kokNeden: null, bulgu: 'ORN bulgu', olcumler: [], beklenenSira: 7 },
    });
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.deepEqual(await satirSayisi(x), once);
    assert.deepEqual((await kayitlar(x.e)).map((k) => [k.adet, k.karar, k.ilk]), [[5, null, null]]);
  });

  test('KB-7: aynı istek ikinci kez gelince ilk cevap döner; bir bölme, bir karar', async () => {
    const x = await calisan('kol');
    const bes = await hatali(x, 5);
    const govde = { karar: 'hurda', ncrKimlik: randomUUID(), ciddiyet: 'Minör', adet: 2, beklenenAdet: 5 };
    const kimlik = randomUUID();
    const gonder = () => app.inject({ method: 'POST', url: `/api/kalite-merkezi/hatali/${bes}/karar`, headers: { cookie: cerezler.get('kalite')!, [ISTEK_KIMLIGI_BASLIGI]: kimlik }, payload: govde });
    const [bir, iki] = [await gonder(), await gonder()];
    assert.deepEqual([bir.statusCode, iki.statusCode], [200, 200], iki.body);
    assert.deepEqual(iki.json(), bir.json());
    assert.deepEqual((await kayitlar(x.e)).map((k) => [k.adet, k.karar]), [[3, null], [2, 'hurda']]);
  });

  const lotlari = (x: Kurulum) => o().vt.sorgu<{ id: number; lotNo: string; adet: number; durum: string; kayit: number | null; bolunen: number | null; ust: number }>(
    `SELECT r.id, r.lot_no AS "lotNo", r.adet, r.durum, r.hatali_kaydi_id AS kayit, r.bolunen_refakat_partisi_id AS bolunen, s.ust_refakat_partisi_id AS ust
       FROM stok_refakat_partisi r JOIN stok_uretim_lotu_soyu s ON s.alt_refakat_partisi_id = r.id AND s.tur = 'karantina' WHERE r.uretim_emri_id = $1 ORDER BY r.id`, [x.e]);

  test('KB-8, KB-9: hatalı lotu bölünür, payı ikisine bölünür, üst lot ve toplam stok değişmez; eski etiket okutulunca bugün geçerli etiketler söylenir, iş başlamaz', async () => {
    const x = await calisan('kol');
    const bes = await hatali(x, 5);
    const eski = (await lotlari(x))[0]!;
    const saglam = async () => (await istek<{ lotlar: { uretimEmriId: number; adet: number | null; lotNo: string; durum: string }[] }>('depo', 'GET', '/stok/uretim-lotlari')).govde.lotlar
      .filter((l) => l.uretimEmriId === x.e && l.durum === 'acik' && !/-H\d*$/.test(l.lotNo)).map((l) => [l.lotNo, l.adet]);
    const [once, sayi] = [await saglam(), await satirSayisi(x)];
    await kararVer(bes, 'red', { adet: 2, beklenenAdet: 5 });
    const l = await lotlari(x);
    const [a, b] = [l[1]!, l[2]!];
    assert.deepEqual(l.map((r) => [r.adet, r.durum, r.kayit === bes, r.bolunen, r.ust]), [
      [5, 'iptal', false, null, eski.ust], [2, 'acik', false, eski.id, eski.ust], [3, 'acik', true, eski.id, eski.ust]]);
    assert.deepEqual(await saglam(), once);
    const paylar = async () => (await o().vt.sorgu<{ lot: number; kalite: string; m: string }>(
      `SELECT p.refakat_partisi_id::int AS lot, b.kalite_durumu AS kalite, b.miktar::text AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
        WHERE p.refakat_partisi_id = ANY($1::int[]) AND b.miktar <> 0 ORDER BY 1`, [l.map((r) => r.id)])).map((r) => [r.lot, r.kalite, r.m]);
    assert.deepEqual(await paylar(), [[a.id, 'red', '2.000'], [b.id, 'karar_bekliyor', '3.000']]);
    assert.equal((await satirSayisi(x))['hareket'], sayi['hareket']! + 3, 'iki pay taşıması ve red kararı; üst lota hareket yazılmaz');

    const okut = async (kod: string) => { const c = await istek<Hata>('operator', 'GET', `/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(kod)}`); return [c.durum, c.govde.mesaj]; };
    assert.deepEqual(await okut(eski.lotNo), [400, `Bu etiket bölündü: ${a.lotNo} 2 adet, ${b.lotNo} 3 adet. Yeni etiketi basın.`]);
    const y = await kullanici('operator');
    await assert.rejects(o().vt.tx((db) => emirSayim(db, y, x.e, { tur: 'saglam', adet: 1, refakatPartisiId: eski.id }, { ilkParca: 'gerekmez' })), /Bu etiket bölündü/);
    await kararVer(bes, 'hurda', { adet: 1, beklenenAdet: 3 });
    const son = await lotlari(x);
    assert.deepEqual(await okut(eski.lotNo), [400, `Bu etiket bölündü: ${a.lotNo} 2 adet, ${son[3]!.lotNo} 1 adet, ${son[4]!.lotNo} 2 adet. Yeni etiketi basın.`]);
  });

  test('KB-8: hatalı lotunda iz varsa kısmi karar reddedilir ve hiçbir şey yazılmaz; lotsuz kayıt lotsuz bölünür', async () => {
    const x = await calisan('kol');
    const bes = await hatali(x, 5);
    const k = (await lotlari(x))[0]!;
    await o().sahip.sorgu("INSERT INTO stok_uretim_lotu_soyu (ust_refakat_partisi_id, alt_refakat_partisi_id, tur, miktar, kisi_id) VALUES ($1, $2, 'bolme', 1, $3)", [k.id, x.ul.id, kisiler.get('yonetici')]);
    const once = await satirSayisi(x);
    const c = await kararIste(bes, 'hurda', { adet: 2, beklenenAdet: 5 });
    assert.deepEqual([c.durum, c.govde.mesaj], [409, `${k.lotNo} lotunda karar ya da hareket var; bütün adede tek karar verilir.`]);
    assert.deepEqual(await satirSayisi(x), once);

    const z = await calisan('kol');
    const lotsuz = await hatali(z, 5);
    await o().sahip.sorgu("UPDATE stok_refakat_partisi SET durum = 'iptal', iptal_eden_kisi_id = acan_kisi_id, iptal_zamani = now(), hatali_kaydi_id = NULL WHERE hatali_kaydi_id = $1", [lotsuz]);
    await kararVer(lotsuz, 'hurda', { adet: 2, beklenenAdet: 5 });
    assert.equal((await lotlari(z)).length, 1);
  });

  test('KB-10: kalan parça bekleyenlerde adediyle durur, inceleme iki kayıttan da açılır, benzer hatada bir kez sayılır; operatör bölünmüş kaydı geri alamaz', async () => {
    const x = await calisan('kol');
    const bes = await hatali(x, 5);
    const inc = await istek('kalite', 'POST', `/kalite-merkezi/hatali/${bes}/inceleme`, { kokNeden: null, bulgu: 'ORN bulgu', olcumler: [], beklenenSira: 0 });
    assert.equal(inc.durum, 200, JSON.stringify(inc.govde));
    const c = await kararVer(bes, 'hurda', { adet: 2, beklenenAdet: 5 });
    const l = (await istek<{ kayitlar: { id: number; adet: number; inceleniyor?: boolean }[] }>('kalite', 'GET', '/kalite-merkezi/hatali/bekleyenler')).govde.kayitlar
      .filter((k) => k.id === bes || k.id === c.kayit.id);
    assert.deepEqual(l.map((k) => [k.id, k.adet, k.inceleniyor]), [[bes, 3, true]]);
    interface Inceleme { incelemeler: { bulgu: string | null }[]; benzer: { parcaOperasyon: { kayit: number } } }
    for (const id of [bes, c.kayit.id]) {
      const okunan = await istek<Inceleme>('kalite', 'GET', `/kalite-merkezi/hatali/${id}`);
      assert.equal(okunan.durum, 200, JSON.stringify(okunan.govde));
      const i = okunan.govde;
      assert.deepEqual([i.incelemeler.map((s) => s.bulgu), i.benzer.parcaOperasyon.kayit], [['ORN bulgu'], 0], 'kendi parçası benzer hata değildir');
    }
    // Kalan parçanın sonraki incelemesi, kararı verilmiş kaydın formunu ve PDF'ini değiştirmez.
    const sonraki = await istek('kalite', 'POST', `/kalite-merkezi/hatali/${bes}/inceleme`, { kokNeden: null, bulgu: 'ORN kalan bulgusu', olcumler: [], beklenenSira: 1 });
    assert.equal(sonraki.durum, 200, JSON.stringify(sonraki.govde));
    const bulgular = async (id: number) => (await istek<Inceleme>('kalite', 'GET', `/kalite-merkezi/hatali/${id}`)).govde.incelemeler.map((s) => s.bulgu);
    assert.deepEqual([await bulgular(c.kayit.id), await bulgular(bes)], [['ORN bulgu'], ['ORN bulgu', 'ORN kalan bulgusu']]);
    const yeni = await hatali(x, 1);
    assert.equal((await istek<Inceleme>('kalite', 'GET', `/kalite-merkezi/hatali/${yeni}`)).govde.benzer.parcaOperasyon.kayit, 1, 'bölünmüş hata bir kez sayılır');
    const g = await istek<Hata>('operator', 'POST', `/uretim-emirleri/${x.e}/hatali-kayitlari/${bes}/iptal`, {});
    assert.deepEqual([g.durum, g.govde.mesaj], [409, 'Bu hatalı kaydı kaliteden düzeltilir.']);
  });

  test('KB-10: karardan sonra yazılan inceleme ayrılan kaydı incelenmiş göstermez; kararla birlikte yazılan gösterir', async () => {
    const x = await calisan('kol');
    const bes = await hatali(x, 5);
    const ilk = await kararVer(bes, 'hurda', { adet: 1, beklenenAdet: 5 });
    const ikinci = await kararVer(bes, 'hurda', { adet: 1, beklenenAdet: 4, inceleme: { kokNeden: null, bulgu: 'ORN karar bulgusu', olcumler: [], beklenenSira: 0 } });
    const l = (await istek<{ kayitlar: { id: number; inceleniyor?: boolean }[] }>('kalite', 'GET', '/kalite-merkezi/hatali/kararlilar')).govde.kayitlar;
    assert.deepEqual([ilk, ikinci].map((c) => l.find((k) => k.id === c.kayit.id)?.inceleniyor), [false, true]);
  });

  test('KB-6: aynı anda gelen iki karar ya da geri alma: biri yazılır, öteki 409; toplam 5 kalır, kilitlenme yok', async () => {
    const yarislar: [string, (x: Kurulum, id: number) => Promise<Cevap<unknown>>][] = [
      ['5 hurda', (_x, id) => kararIste(id, 'hurda', { beklenenAdet: 5 })],
      ['2 hurda', (_x, id) => kararIste(id, 'hurda', { adet: 2, beklenenAdet: 5 })],
      ['Hatalı −1', (x, id) => istek('operator', 'POST', `/uretim-emirleri/${x.e}/hatali-kayitlari/${id}/iptal`, {})],
    ];
    for (const [ad, oteki] of yarislar) {
      for (const once of [true, false]) {
        const x = await calisan('kol');
        const bes = await hatali(x, 5);
        const kismi = () => kararIste(bes, 'hurda', { adet: 2, beklenenAdet: 5 });
        let ikisi: Promise<[Cevap<unknown>, Cevap<unknown>]> | undefined;
        await o().vt.tx(async (db) => {
          await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [x.e]);
          const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
          const bir = once ? kismi() : oteki(x, bes);
          await kilitteBekleyenler(o().sahip, pid, 1);
          const iki = once ? oteki(x, bes) : kismi();
          await kilitteBekleyenler(o().sahip, pid, 2);
          ikisi = Promise.all([bir, iki]);
        });
        const c = await ikisi!;
        assert.deepEqual(c.map((r) => r.durum).sort(), [200, 409], `${ad}: ${JSON.stringify(c.map((r) => r.govde))}`);
        const l = await o().vt.sorgu<{ adet: number }>('SELECT adet FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1', [x.e]);
        assert.equal(l.reduce((t, k) => t + k.adet, 0), 5, ad);
      }
    }
  });

  // Emrin kendi kaydının kararı stoktan sonra kolları kilitler, son adımda ayrılan kolun kararı kolu kilitleyip stoğu ister. Stok satırları
  // tutulurken ikisi de sıraya girer; bırakılınca birbirini beklerler ve veritabanı birini düşürür.
  test('5269: son adımda emrin ve kolun hatalı kararı aynı anda kilitlenince kendiliğinden yeniden denenir; sonuç sırayla verilmişle aynı', async () => {
    const sonAdimda = async () => {
      const x = await calisan('kol');
      const op = await kullanici('operator');
      await o().vt.tx((db) => emirSayim(db, op, x.e, { tur: 'saglam', adet: 10 }, { ilkParca: 'gerekmez' }));
      await o().vt.tx((db) => emirBitir(db, op, x.e, undefined));
      await o().vt.tx((db) => emirBaslat(db, op, x.e, undefined, undefined, undefined, { refakatPartisiId: null, gerekce: 'ORN gerekce' }));
      const kolun = await hatali(x, 3);
      const emrin = await hatali(x, 7);
      assert.equal((await kayitlar(x.e)).at(-1)!.hedef, x.e, 'kalan bütün parça emrin kendisinde ayrılır');
      return { x, kolun, emrin };
    };
    const beklenen = await sonAdimda();
    await kararVer(beklenen.emrin, 'hurda');
    await kararVer(beklenen.kolun, 'kabul');
    const y = await sonAdimda();
    let ikisi: Promise<Cevap<KmHataliKararCevabi & Hata>[]> | undefined;
    await o().vt.tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id IN ($1, $2) ORDER BY id FOR UPDATE', [y.x.hm, y.x.mm]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      const emrin = kararIste(y.emrin, 'hurda');
      await kilitteBekleyenler(o().sahip, pid, 1);
      const kolun = kararIste(y.kolun, 'kabul');
      await kilitteBekleyenler(o().sahip, pid, 2);
      ikisi = Promise.all([emrin, kolun]);
    });
    for (const c of await ikisi!) assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(sade(await sonuc(y.x)), sade(await sonuc(beklenen.x)));
  });
  test('KB-6: kısmi karar ile emrin arşive alınması aynı anda: kilitlenme yok, yalnız önce giren yazılır', async () => {
    for (const once of [true, false]) {
      const x = await calisan('kol');
      const bes = await hatali(x, 5);
      const surum = (await o().vt.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [x.e]))!.surum;
      const kismi = () => kararIste(bes, 'hurda', { adet: 2, beklenenAdet: 5 });
      const arsiv = () => istek<Hata>('planlama_proje', 'POST', `/adimli-emirler/${x.e}/arsive-al`, { surum, onay: true });
      let ikisi: Promise<[Cevap<unknown>, Cevap<unknown>]> | undefined;
      await o().vt.tx(async (db) => {
        await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [x.e]);
        const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
        const bir = once ? kismi() : arsiv();
        await kilitteBekleyenler(o().sahip, pid, 1);
        const iki = once ? arsiv() : kismi();
        await kilitteBekleyenler(o().sahip, pid, 2);
        ikisi = Promise.all([bir, iki]);
      });
      assert.deepEqual((await ikisi!).map((r) => r.durum), [200, 409]);
      assert.deepEqual((await kayitlar(x.e)).map((k) => [k.adet, k.karar]), once ? [[3, null], [2, 'hurda']] : [[5, null]]);
      assert.equal((await emirDurumu(x.e)).durum === 'iptal', !once);
    }
  });

  test('KB-10: son operasyonda 2 kabul edilince kalan 3 karar beklerken emir bitmez; kararı verilince biter', async () => {
    const x = await calisan('kok', 1);
    const bes = await hatali(x, 5);
    await kararVer(bes, 'kabul', { adet: 2, beklenenAdet: 5 });
    assert.equal((await emirDurumu(x.e)).durum, 'planli');
    await kararVer(bes, 'hurda', { beklenenAdet: 3 });
    assert.equal((await emirDurumu(x.e)).durum, 'bitti');
  });

  test('KB-12: veritabanı adedi artırmaz, sıfırlamaz, karşılıksız ya da kararlı satırda azaltmaz; bölünme bağı sonradan yazılmaz', async () => {
    const x = await calisan('kol');
    const bes = await hatali(x, 5);
    const yaz = (sql: string, ...p: unknown[]) => o().sahip.sorgu(sql, p);
    await assert.rejects(yaz('UPDATE uretim_emirleri_hatali_kaydi SET adet = 6 WHERE id = $1', bes), /adet yalnız kararsız satırda/);
    await assert.rejects(yaz('UPDATE uretim_emirleri_hatali_kaydi SET adet = 0, ilk_adet = 5 WHERE id = $1', bes), /adet/);
    await assert.rejects(yaz('UPDATE uretim_emirleri_hatali_kaydi SET adet = 3 WHERE id = $1', bes), /adet yalnız kararsız satırda/);
    await assert.rejects(yaz('UPDATE uretim_emirleri_hatali_kaydi SET adet = 3, ilk_adet = 5 WHERE id = $1', bes), /toplamı ilk adede eşit değil/);
    await assert.rejects(yaz('UPDATE uretim_emirleri_hatali_kaydi SET ilk_adet = 9 WHERE id = $1', bes), /bölünme bağı/);
    await kararVer(bes, 'hurda', { adet: 2, beklenenAdet: 5 });
    await kararVer(bes, 'hurda', { beklenenAdet: 3 });
    await assert.rejects(yaz('UPDATE uretim_emirleri_hatali_kaydi SET adet = 2 WHERE id = $1', bes), /adet yalnız kararsız satırda/);
    assert.deepEqual((await kayitlar(x.e)).map((k) => k.adet), [3, 2]);
  });
});
