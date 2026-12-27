// Uygunsuzluğun stoktaki etkisini ölçen testlerin ortak kurulumu; her dosya kendi veritabanını açar. Emir tek adımlıdır: sayılan parça emrin lotuyla
// istasyona girer. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { kmKarantinaSorusu, type KmKarantinaPartileriCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { lotlarinRedPaylari } from '../stok/disari.ts';
import { emirBaslat, emirNolari, emirSayim, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import * as servis from './servis.ts';

const PAROLA = 'dogru-parola-1';
export const TAMIR = 'Tamir (müşteri onaylı)';
export interface OrnEmir { id: number; no: string }
export type Lotlar = KmKarantinaPartileriCevabi['partiler'];
type Kayit = { govde: Record<string, unknown>; surum: number };

// describe içinde bir kez çağrılır: before ve after'ı kendisi kurar.
export function uygunsuzlukOrtami(ad: string) {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let sira = 0;
  let yonetici: Kullanici;
  let operator: Kullanici;
  let planlama: Kullanici;
  let kurulan: { proje: number; urun: number; revizyon: number; tip: number };
  const kayitlar = new Map<string, Kayit>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).'); return ortam; };
  const tx = <T>(f: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(f);
  const ekle = async (sql: string, p: readonly unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, [...p]))!.id;

  const kart = (no: number): Promise<number> => ekle(
    `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
     VALUES ('orn-unc-' || $1::int, 'mamul', 'ORN-UNC-', $1::int, 'aktif', $2, $3, $3) RETURNING no AS id`, [no, JSON.stringify({ id: `orn-unc-${no}`, com: { ad: `ORN mamul ${no}` } }), yonetici.id]);
  const rotaRevizyonu = (urun: number): Promise<number> => ekle(
    "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id", [urun, yonetici.id]);

  before(async () => {
    ortam = await testVeritabaniKur(ad);
    const id = await tx((db) => yoneticiOlustur(db, { ad: 'ORN Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const kisi = async (kullaniciAdi: string): Promise<Kullanici> => {
      const [rol, yoneticiRolu] = [await ekle('SELECT id FROM rol WHERE kod = $1', [kullaniciAdi]), await ekle("SELECT id FROM rol WHERE kod = 'yonetici'")];
      return (await tx(async (db) => {
        const yeni = await yoneticiOlustur(db, { ad: `ORN ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
        await rolAta(db, id, yeni, rol);
        await rolAl(db, id, yeni, yoneticiRolu);
        return kullaniciYukle(db, yeni);
      }))!;
    };
    yonetici = (await tx((db) => kullaniciYukle(db, id)))!;
    operator = await kisi('operator');
    planlama = await kisi('planlama_proje');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerez = String(giris.headers['set-cookie']).split(';')[0]!;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-UNC-', 0) ON CONFLICT (onek) DO NOTHING");
    const urun = await kart(1);
    kurulan = {
      proje: await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.UNC', 'ORN proje', $1) RETURNING id", [id]), urun, revizyon: await rotaRevizyonu(urun),
      tip: await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ORN-T', 'ORN tipi', 'TAL') RETURNING id"),
    };
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  const istek = async <T = Record<string, unknown>>(yol: string, govde: object = {}): Promise<{ durum: number; govde: T }> => {
    const c = await app.inject({ method: 'POST', url: `/api/${yol}`, payload: govde, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } });
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as T };
  };

  // Başlamış emir. urun verilirse o malzemeden (rotası da onundur).
  const emirAc = async (g: { urun?: { no: number; revizyon: number } } = {}): Promise<OrnEmir> => {
    sira += 1;
    const im = await ekle('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`ORN${sira}`, 'ORN merkez']);
    const ist = await ekle('INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`ORNI${sira}`, `ORN istasyon ${sira}`, im]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist]);
    const makine = await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`ORNM${sira}`, 'Tezgah', ist]);
    const { uretimEmriId: id } = await tx((db) => uretimEmriAc(db, planlama, {
      projeId: kurulan.proje, malzemeNo: g.urun?.no ?? kurulan.urun, adet: 30, teslim: null, kaynakRotaRevizyonId: g.urun?.revizyon ?? kurulan.revizyon,
      isEmirleri: [{
        sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: kurulan.tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      }],
    }));
    await tx((db) => emirBaslat(db, operator, id));
    return { id, no: (await tx((db) => emirNolari(db, [id]))).get(id)! };
  };
  // bekler: adımın ilk parçası onaylı olsa da sayılan karar bekler. Adet eksiyse sayım düzeltilir.
  const say = (e: OrnEmir, adet: number, bekler = false): Promise<unknown> => tx((db) => emirSayim(db, operator, e.id, { tur: 'saglam', adet }, bekler ? { kararBekliyor: true } : {}));
  const karar = (e: OrnEmir, ne: 'onay' | 'ret'): Promise<{ adet: number; uyari?: string }> => tx((db) => servis.ilkParcaKarari(db, yonetici.id, e.id, ne, null, 'ORN gerekçe'));
  // Kararı bekleyen `bekleyen` parça, yanında onaylanmış `serbest` parça.
  const bekleyenEmir = async (bekleyen: number, serbest = 0): Promise<OrnEmir> => {
    const e = await emirAc();
    if (serbest > 0) { await say(e, serbest); await karar(e, 'onay'); }
    if (bekleyen > 0) await say(e, bekleyen, serbest > 0);
    return e;
  };

  // Uygunsuzluk açar; miktar etkilenen adettir. Lot verilirse emirsiz, lot numarasıyla açılır.
  const ac = async (kimlik: string, e: OrnEmir | { lot: string }, miktar?: number): Promise<void> => {
    const govde = { no: kimlik, durum: 'Açık', ...('lot' in e ? { lot: e.lot, emir: '' } : { emir: e.no, lot: '' }), ...(miktar === undefined ? {} : { miktar }) };
    kayitlar.set(kimlik, { govde, surum: (await tx((db) => servis.yaz(db, yonetici, 'ncr', kimlik, govde, null))).surum });
  };
  const liste = async (kimlik: string): Promise<Lotlar> => (await tx((db) => servis.karantinaPartileri(db, kimlik))).partiler;
  const kapanisi = (kimlik: string, mrb: string, miktarlar: { partiId: number; miktar: string }[], hedefKonumId?: number) => {
    const { govde, surum } = kayitlar.get(kimlik)!;
    return (db: Db) => servis.onayla(db, yonetici, 'ncr', kimlik, { ...govde, durum: 'Kapalı', mrb, mrbGerekce: 'ORN-VIR-1' }, surum, hedefKonumId ?? null, miktarlar);
  };
  // Pencerede lot başına yazılan adet: 'en-cok' bırakılabilenin bütünü, 'hazir' pencerede hazır yazan; sayı bütün lotlara, dizi sırayla. Uyarısı döner.
  const tamir = async (kimlik: string, adet: 'en-cok' | 'hazir' | number | readonly number[] = 'en-cok', hedefKonumId?: number): Promise<string> => {
    const miktarlar = (await liste(kimlik)).map((p, i) => ({
      partiId: p.partiId, miktar: adet === 'en-cok' ? p.redMiktar : adet === 'hazir' ? p.onerilen ?? p.redMiktar : String(typeof adet === 'number' ? adet : adet[i]),
    }));
    return (await tx(kapanisi(kimlik, TAMIR, miktarlar, hedefKonumId))).uyari ?? '';
  };
  const kapat = async (kimlik: string, mrb: 'Hurda' | 'Yeniden işle' | 'Tedarikçiye iade'): Promise<string> => (await tx(kapanisi(kimlik, mrb, []))).uyari ?? '';
  // Kapanış yazılmadan sorulan lotlar ve iletisi.
  const sorulan = async (kapanis: Promise<unknown>): Promise<{ mesaj: string; lotlar: Lotlar }> => {
    const hata = await kapanis.then(() => assert.fail('adet sorulmadan kapandı'), (e: unknown) => e);
    if (!(hata instanceof UygulamaHatasi) || hata.kod !== 'ONAY_GEREKLI') throw hata;
    return { mesaj: hata.message, lotlar: kmKarantinaSorusu.parse(hata.ayrinti).karantinaPartileri };
  };

  const lotlari = async (e: OrnEmir): Promise<{ id: number; lot: string }[]> => o().vt.sorgu<{ id: number; lot: string }>('SELECT id, lot_no AS lot FROM stok_parti WHERE uretim_emri_id = $1 ORDER BY id', [e.id]);
  const parti = async (e: OrnEmir): Promise<number> => (await lotlari(e))[0]!.id;
  // Emrin lotlarının bakiyesi, kaliteye göre: { serbest: 5, red: 2 }.
  const stok = async (e: OrnEmir): Promise<Partial<Record<KaliteDurumu, number>>> => Object.fromEntries((await o().vt.sorgu<{ q: string; m: number }>(
    `SELECT b.kalite_durumu AS q, sum(b.miktar)::float AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
      WHERE p.uretim_emri_id = $1 AND b.miktar > 0 GROUP BY 1 ORDER BY 1`, [e.id])).map((r) => [r.q, r.m]));
  // Adımın sayımı: [sağlam, karar bekleyen, red].
  const sayac = async (e: OrnEmir): Promise<number[]> => {
    const s = (await o().vt.tek<Record<'s' | 'b' | 'r', number>>(
      `SELECT COALESCE(sum(adet) FILTER (WHERE tur = 'saglam'), 0)::int AS s, COALESCE(sum(adet) FILTER (WHERE tur = 'karar_bekliyor'), 0)::int AS b,
              COALESCE(sum(adet) FILTER (WHERE tur = 'red'), 0)::int AS r FROM uretim_sayimi WHERE emir_id = $1`, [e.id]))!;
    return [s.s, s.b, s.r];
  };
  const satirlar = (e: OrnEmir) => o().vt.sorgu<{ id: number; konum: number; statu: number | null; kalite: KaliteDurumu; miktar: number; malzeme: number; parti: number }>(
    `SELECT b.id, b.konum_id AS konum, b.statu_id AS statu, b.kalite_durumu AS kalite, b.miktar::float AS miktar, b.malzeme_id AS malzeme, b.parti_id AS parti
       FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.uretim_emri_id = $1 AND b.miktar > 0 ORDER BY b.id`, [e.id]);
  const fire = async (e: OrnEmir, adet: number, kalite: KaliteDurumu = 'red'): Promise<number> => {
    const s = (await satirlar(e)).find((x) => x.kalite === kalite)!;
    const c = await istek<{ hareketIdler: number[] }>('stok/cikis', {
      malzemeId: s.malzeme, konumId: s.konum, partiId: s.parti, miktar: String(adet), cikisNedeni: 'fire', kaliteDurumu: kalite, aciklama: 'ORN fire',
    });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.hareketIdler[0]!;
  };
  // Parça kalitesi değişmeden yer (ya da işlem hâli) değiştirir; kırmızı ve bekleyen parça elle taşınamadığı için hareketi doğrudan yazılır.
  const tasi = async (e: OrnEmir, kalite: KaliteDurumu, adet: number, hedef: { konum?: number; statu?: number }): Promise<void> => {
    const s = (await satirlar(e)).find((x) => x.kalite === kalite)!;
    const yeni = [s.malzeme, hedef.konum ?? s.konum, s.parti, hedef.statu ?? s.statu, kalite, adet];
    await tx(async (db) => {
      await db.sorgu(
        `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('transfer', pg_current_xact_id(), $9) RETURNING id),
              h AS (INSERT INTO stok_hareketi (zaman, tur, malzeme_id, hedef_konum_id, parti_id, hedef_statu_id, hedef_kalite_durumu, miktar, kaynak_konum_id, kaynak_statu_id, kaynak_kalite_durumu, parti_secimi, kisi_id, aciklama)
                    VALUES (now(), 'transfer', $1, $2, $3, $4, $5, $6, $7, $8, $5, 'kisi', $9, 'ORN taşıma') RETURNING id)
         INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [...yeni, s.konum, s.statu, yonetici.id]);
      if (s.miktar === adet) await db.sorgu('DELETE FROM stok_bakiye WHERE id = $1', [s.id]);
      else await db.sorgu('UPDATE stok_bakiye SET miktar = miktar - $2 WHERE id = $1', [s.id, adet]);
      await db.sorgu(
        `INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, $5, $6, now())
         ON CONFLICT ON CONSTRAINT stok_bakiye_tek DO UPDATE SET miktar = stok_bakiye.miktar + EXCLUDED.miktar`, yeni);
    });
  };
  // Lotun durduğu depoda yeni konum.
  const konumAc = async (e: OrnEmir, tur: 'karantina' | 'depo_zemini'): Promise<number> => {
    sira += 1;
    return ekle('INSERT INTO stok_konum (depo_id, kod, tur) SELECT depo_id, $2, $3 FROM stok_konum WHERE id = $1 RETURNING id', [(await satirlar(e))[0]!.konum, `ORN-K${sira}`, tur]);
  };
  const geriAl = async (hareketId: number): Promise<void> => { const c = await istek('stok/hareketler/geri-al', { hareketIdler: [hareketId] }); assert.equal(c.durum, 200, JSON.stringify(c.govde)); };
  const yazilanlar = async (): Promise<{ hareket: number; defter: number }> => (await o().vt.tek<{ hareket: number; defter: number }>(
    'SELECT (SELECT count(*) FROM stok_hareketi)::int AS hareket, (SELECT count(*) FROM kalite_merkezi_karantina)::int AS defter'))!;
  const durumu = async (kimlik: string): Promise<string | null> => (await o().vt.tek<{ d: string }>("SELECT govde->>'durum' AS d FROM kalite_merkezi_belge WHERE kimlik = $1", [kimlik]))?.d ?? null;
  // İşler verilen sırayla ürünün stok satırlarında beklemeye başlar; hepsi beklerken kilit bırakılır, ilk gelen önce biter. Reddedilen işin kodu döner.
  const kilitteBulustur = async (...isler: (() => Promise<unknown>)[]): Promise<string[]> => {
    const baslayan: Promise<unknown>[] = [];
    await tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 FOR UPDATE', [kurulan.urun]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      for (const [n, is] of isler.entries()) {
        const p = is();
        p.catch(() => undefined);
        baslayan.push(p);
        await kilitteBekleyenler(o().sahip, pid, n + 1);
      }
    });
    return (await Promise.allSettled(baslayan)).map((x) => (x.status === 'fulfilled' ? 'tamam' : x.reason instanceof UygulamaHatasi ? x.reason.kod : String(x.reason)));
  };
  // Bakiye hareketlerin toplamıdır; lotun payları kırmızı bakiyeye eşittir ve eksi olmaz.
  const denk = async (e?: OrnEmir): Promise<void> => {
    assert.deepEqual(await o().vt.sorgu(
      `SELECT malzeme_id, konum, parti, statu, kalite, sum(m)::float AS fark FROM (
         SELECT malzeme_id, konum_id AS konum, parti_id AS parti, statu_id AS statu, kalite_durumu AS kalite, miktar AS m FROM stok_bakiye
         UNION ALL SELECT malzeme_id, hedef_konum_id, COALESCE(hedef_parti_id, parti_id), hedef_statu_id, COALESCE(hedef_kalite_durumu, 'serbest'), -miktar FROM stok_hareketi WHERE hedef_konum_id IS NOT NULL
         UNION ALL SELECT malzeme_id, kaynak_konum_id, parti_id, kaynak_statu_id, COALESCE(kaynak_kalite_durumu, 'serbest'), miktar FROM stok_hareketi WHERE kaynak_konum_id IS NOT NULL) x
        GROUP BY 1, 2, 3, 4, 5 HAVING sum(m) <> 0`), [], 'bakiye ve hareketler');
    if (e === undefined) return;
    const lotlar = await tx(async (db) => lotlarinRedPaylari(db, (await lotlari(e)).map((l) => l.id)));
    const paylar = [...lotlar.values()].flatMap((l) => l.paylar);
    assert.ok(paylar.every((p) => p.miktar > 0n));
    assert.equal(Number(paylar.reduce((t, p) => t + p.miktar, 0n)) / 1000, (await stok(e)).red ?? 0, 'paylar ve kırmızı bakiye');
  };

  return {
    ac, bekleyenEmir, denk, durumu, konumAc, tasi, ekle, emirAc, fire, geriAl, istek, kapanisi, kapat, karar, kart, kilitteBulustur, kisiler: () => ({ yonetici, operator, planlama }), kurulan: () => kurulan, liste, lotlari, o, parti, rotaRevizyonu,
    satirlar, say, sayac, sorulan, stok, tamir, tx, yazilanlar,
  };
}
