import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { LogoAlinamayanDurumu, LogoAynaKalemi, LogoAynaKumesi, LogoOtomatikAlmaTuru } from '#paylasilan/sozlesme/logo.ts';
import type { LogoSiparisFarki } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { LOGODA_YOK_ILETISI, type LogoSatirDurumu } from './kurallar.ts';

// Türün kaydının okuduğu Logo fiş başlığı; ek türe özgü alanlardır (CORE'da açarken kullanılır).
export interface LogoBasligi {
  firma: number; donem: number; logoKayitNo: number; logoNo: string; tarih: string;
  cariKodu: string | null; cariAdi: string | null; net: string | null; paraBirimi: string | null; logoDurumu: number | null; degisme: string | null;
  ek?: Record<string, unknown>;
}
export interface AynaIcerigiYazimi { satirlar: readonly LogoAynaKalemi[]; ek?: Record<string, unknown>; logoDurumu?: number | null }
export interface AynaKaydi extends LogoBasligi {
  id: number; durum: LogoAlinamayanDurumu | 'alindi' | 'bagli'; nedenler: string[]; satirlar: LogoAynaKalemi[]; ek: Record<string, unknown>;
  ilkGorulme: Date; sonDeneme: Date;
  // 4763: beklerken ayrılmış CORE numarası; açılmış siparişe girmemiş satır sayısı; açılmışsa ya da bağlıysa CORE kaydı.
  ayrilanNo: string | null; eksikSatir: number; coreId: number | null;
  // Logo'da değişti, içeriği okunamadı; satırlar eskidir.
  icerikEski: boolean;
  // Sipariş olduktan sonra Logo'da değişenler; kişi çift sayım şüphesini "yeni sipariş" diye kapattı.
  farklar: LogoSiparisFarki[]; ciftSayimOnayli: boolean;
}

export interface AlinamayanSatiri {
  logoKayitNo: number; logoNo: string; tarih: string; cariKodu: string | null; cariAdi: string | null; durum: LogoAlinamayanDurumu;
  nedenler: string[]; sonDeneme: string; net: string | null; paraBirimi: string | null; satirlar: LogoAynaKalemi[];
  // 4540 (1): yalnız sayfalı listede; şeritte yok.
  projeKodu?: string | null; talepEden?: string | null; icerikVar?: boolean;
}
export interface AlinanSatiri { logoNo: string; coreId: number; coreNo: string; zaman: string }
export interface Imlec { sonRef: number; firma: number | null; donem: number | null; sonTamOkuma: Date | null; sonTur: string | null; sonHata: string | null }

export function alinamayanlar(db: Db, tur: LogoOtomatikAlmaTuru): Promise<AlinamayanSatiri[]> {
  return db.sorgu<AlinamayanSatiri>(
    `SELECT logo_kayit_no::int AS "logoKayitNo", logo_no AS "logoNo", tarih, cari_kodu AS "cariKodu", COALESCE(cari_adi, ek->'icerik'->>'cariAdi') AS "cariAdi",
            durum, nedenler, ${zamanMetni('son_deneme')} AS "sonDeneme", net::text AS net, para_birimi AS "paraBirimi", satirlar
       FROM logo_ayna WHERE tur = $1 AND durum NOT IN ('alindi', 'bagli', 'iptal') ORDER BY son_deneme DESC, id DESC LIMIT 200`,
    [tur],
  );
}

// 4515: listelerdeki salt okunur satırlar; tablo sayfalıdır, yeni tarih önce. 4605: arama ve küme süzgeci bütün listeye uygulanır;
// toplam süzülmüş satır sayısı, kumeler aramaya uyanların küme başına sayısıdır. Aranan alanlar aramaKalibi'yle aynı biçime getirilir.
export interface AynaSayfaSuzgeci {
  limit: number; atla: number; kalip: string | null; kume: LogoAynaKumesi | '';
  // Senkron anahtarının açıldığı tesis günü (geçmiş: bundan önceki tarih); kapalıysa null.
  ilkGun: string | null;
  // CORE'da bir firmaya bağlı Logo cari kodları (büyük harf, boşluksuz); bağlı olmayan carili fiş "firma" kümesindedir.
  bagliCariler: readonly string[];
  durdurmayanEksikler: readonly string[];
}
const ARANAN = (alan: string) => `lower(translate(regexp_replace(${alan}, '\\s+', ' ', 'g'), 'İIı', 'iii')) LIKE $2 ESCAPE '\\'`;
const AYNA_KUMESI = `
  WITH k AS (
    SELECT a.*,
           (a.cari_kodu IS NOT NULL AND upper(btrim(a.cari_kodu)) <> ALL($3::text[])) AS k_firma,
           EXISTS (SELECT 1 FROM jsonb_array_elements(a.satirlar) e WHERE e->>'eksik' IS NOT NULL AND NOT (e->>'eksik' = ANY($4::text[]))) AS k_kalem,
           ($5::date IS NOT NULL AND a.tarih < $5::date AND a.ayrilan_no IS NULL) AS k_gecmis
      FROM logo_ayna a
     WHERE a.tur = $1 AND a.durum NOT IN ('alindi', 'bagli')
       AND ($2::text IS NULL
            OR ${ARANAN("concat_ws(' ', a.logo_no, a.cari_kodu, a.cari_adi, a.ek->'icerik'->>'cariAdi', a.ek->'icerik'->>'projeKodu', a.ek->'icerik'->>'olusturan', array_to_string(a.nedenler, ' '))")}
            OR EXISTS (SELECT 1 FROM jsonb_array_elements(a.satirlar) e WHERE ${ARANAN("concat_ws(' ', e->>'kod', e->>'ad', e->>'aciklama')")}))
  )`;
const KUMEDE = `CASE $6::text WHEN '' THEN true WHEN 'firma' THEN k_firma WHEN 'kalem' THEN k_kalem WHEN 'bekliyor' THEN durum = 'bekliyor'
                  WHEN 'hata' THEN durum = 'hata' WHEN 'gecmis' THEN k_gecmis ELSE false END`;

export async function alinamayanSayfasi(
  db: Db, tur: LogoOtomatikAlmaTuru, a: AynaSayfaSuzgeci,
): Promise<{ satirlar: AlinamayanSatiri[]; toplam: number; kumeler: { deger: LogoAynaKumesi | ''; sayi: number }[] }> {
  const p = [tur, a.kalip, a.bagliCariler, a.durdurmayanEksikler, a.ilkGun, a.kume];
  const [say] = await db.sorgu<{ hepsi: number; firma: number; kalem: number; bekliyor: number; hata: number; gecmis: number; suzulmus: number }>(
    `${AYNA_KUMESI}
     SELECT count(*)::int AS hepsi, count(*) FILTER (WHERE k_firma)::int AS firma, count(*) FILTER (WHERE k_kalem)::int AS kalem,
            count(*) FILTER (WHERE durum = 'bekliyor')::int AS bekliyor, count(*) FILTER (WHERE durum = 'hata')::int AS hata,
            count(*) FILTER (WHERE k_gecmis)::int AS gecmis, count(*) FILTER (WHERE ${KUMEDE})::int AS suzulmus
       FROM k`,
    p,
  );
  const satirlar = await db.sorgu<AlinamayanSatiri>(
    `${AYNA_KUMESI}
     SELECT logo_kayit_no::int AS "logoKayitNo", logo_no AS "logoNo", tarih, cari_kodu AS "cariKodu", COALESCE(cari_adi, ek->'icerik'->>'cariAdi') AS "cariAdi",
            durum, nedenler, ${zamanMetni('son_deneme')} AS "sonDeneme", net::text AS net, para_birimi AS "paraBirimi", satirlar,
            ek->'icerik'->>'projeKodu' AS "projeKodu", ek->'icerik'->>'olusturan' AS "talepEden", ek ? 'icerik' AS "icerikVar"
       FROM k WHERE ${KUMEDE} ORDER BY tarih DESC, logo_kayit_no DESC, id DESC LIMIT $7 OFFSET $8`,
    [...p, a.limit, a.atla],
  );
  const n = say ?? { hepsi: 0, firma: 0, kalem: 0, bekliyor: 0, hata: 0, gecmis: 0, suzulmus: 0 };
  return {
    satirlar, toplam: n.suzulmus,
    kumeler: [
      { deger: '', sayi: n.hepsi }, { deger: 'firma', sayi: n.firma }, { deger: 'kalem', sayi: n.kalem },
      { deger: 'bekliyor', sayi: n.bekliyor }, { deger: 'hata', sayi: n.hata }, { deger: 'gecmis', sayi: n.gecmis },
    ],
  };
}

// 4605: türün CORE'a alınamayan fişlerindeki Logo cari kodları (firma kümesi için CORE'daki bağ bunlarla okunur).
export async function alinamayanCariKodlari(db: Db, tur: LogoOtomatikAlmaTuru): Promise<string[]> {
  return (await db.sorgu<{ kod: string }>(
    `SELECT DISTINCT cari_kodu AS kod FROM logo_ayna WHERE tur = $1 AND durum NOT IN ('alindi', 'bagli') AND cari_kodu IS NOT NULL`, [tur],
  )).map((r) => r.kod);
}

export async function alinamayanSayisi(db: Db, tur: LogoOtomatikAlmaTuru): Promise<number> {
  const [say] = await db.sorgu<{ n: number }>(`SELECT count(*)::int AS n FROM logo_ayna WHERE tur = $1 AND durum NOT IN ('alindi', 'bagli', 'iptal')`, [tur]);
  return say?.n ?? 0;
}

export function sonAlinanlar(db: Db, tur: LogoOtomatikAlmaTuru): Promise<AlinanSatiri[]> {
  return db.sorgu<AlinanSatiri>(
    `SELECT logo_no AS "logoNo", core_id AS "coreId", core_no AS "coreNo", ${zamanMetni('alinma')} AS zaman
       FROM logo_ayna WHERE tur = $1 AND durum = 'alindi' ORDER BY alinma DESC, id DESC LIMIT 5`,
    [tur],
  );
}

export async function alinanSayisi(db: Db, tur: LogoOtomatikAlmaTuru, baslangic: Date): Promise<number> {
  const r = await db.tek<{ sayi: number }>(
    `SELECT count(*)::int AS sayi FROM logo_ayna WHERE tur = $1 AND durum = 'alindi' AND alinma >= $2`, [tur, baslangic]);
  return r?.sayi ?? 0;
}

// 4428: imlecin firma ve dönemi bu yerse, otomatik almanın o dönemi ilk gördüğü an (dönem dönemsiz türde verilmez); değilse ya da hiç
// görülmediyse null.
// 4430: aynanın CORE kaydına (alınan ya da bağlı) yazdığı Logo numarası. Devirde açık fiş yeni döneme aynı fiş numarasıyla gelir (kullanıcı
// cevabı 13.12); talepte Logo numarası CORE'da ayrı tutulmadığından eşleşme buradan.
export async function aynaLogoNolari(db: Db, tur: LogoOtomatikAlmaTuru, coreIdler: readonly number[]): Promise<Map<number, string>> {
  if (coreIdler.length === 0) return new Map();
  const r = await db.sorgu<{ id: number; no: string }>(
    `SELECT DISTINCT ON (core_id) core_id AS id, logo_no AS no FROM logo_ayna WHERE tur = $1 AND core_id = ANY($2::int[]) ORDER BY core_id, id`,
    [tur, [...coreIdler]]);
  return new Map(r.map((x) => [x.id, x.no]));
}

export async function donemBaslangici(db: Db, tur: LogoOtomatikAlmaTuru, yer: { firma: number; donem: number | null }): Promise<Date | null> {
  const r = await db.tek<{ baslangic: Date | null }>(
    `SELECT donem_baslangic AS baslangic FROM logo_ayna_imlec WHERE tur = $1 AND firma = $2 AND ($3::int IS NULL OR donem = $3)`,
    [tur, yer.firma, yer.donem]);
  return r?.baslangic ?? null;
}

// 4431 D1: Logo dönemlerinin CORE'da ilk görüldüğü anlar (bütün türlerin imleçleri; seçim logodan-alma-kurallari ilkDonemBaslangici).
export function donemBaslangiclari(db: Db): Promise<{ firma: number; donem: number | null; baslangic: Date | null }[]> {
  return db.sorgu('SELECT firma, donem, donem_baslangic AS baslangic FROM logo_ayna_imlec WHERE firma IS NOT NULL');
}

// 4428: liste zarfındaki firma ya da dönem imleçtekinden farklıysa (ya da imleç boşsa) yer ve başlangıç hemen yazılır; aynı tur içindeki
// eşleşme yeni sınırı görür. İlk görülen dönemin başlangıcı boş kalır (öncesi bilinmez). Döner: dönem değişti mi.
export async function donemYaz(db: Db, tur: LogoOtomatikAlmaTuru, yer: { firma: number; donem: number }, simdi: Date): Promise<boolean> {
  const r = await db.tek<{ degisti: boolean }>(
    `INSERT INTO logo_ayna_imlec AS i (tur, firma, donem, son_ref) VALUES ($1, $2, $3, 0)
     ON CONFLICT (tur) DO UPDATE SET firma = EXCLUDED.firma, donem = EXCLUDED.donem, son_ref = 0, degisme = NULL, degisme_ref = 0,
       donem_baslangic = CASE WHEN i.firma IS NULL THEN NULL ELSE $4::timestamptz END
       WHERE i.firma IS DISTINCT FROM EXCLUDED.firma OR i.donem IS DISTINCT FROM EXCLUDED.donem
     RETURNING (xmax <> 0) AS degisti`,
    [tur, yer.firma, yer.donem, simdi]);
  return r?.degisti ?? false;
}

export function imlecOku(db: Db, tur: LogoOtomatikAlmaTuru): Promise<Imlec | null> {
  return db.tek<Imlec>(
    `SELECT son_ref::float8 AS "sonRef", firma, donem, son_tam_okuma AS "sonTamOkuma", ${zamanMetni('son_tur')} AS "sonTur", son_hata AS "sonHata"
       FROM logo_ayna_imlec WHERE tur = $1`, [tur]);
}

// Tur sonu: başarılıysa imleç ilerler ve hata silinir; başarısızsa yalnız tur zamanı ve hata yazılır (imleç yerinde kalır).
export async function imlecYaz(
  db: Db, tur: LogoOtomatikAlmaTuru, i: { simdi: Date } & ({ hata: string } | { sonRef: number; firma: number | null; donem: number | null; tam: boolean }),
): Promise<void> {
  if ('hata' in i) {
    await db.sorgu(
      `INSERT INTO logo_ayna_imlec (tur, son_tur, son_hata) VALUES ($1, $2, $3)
       ON CONFLICT (tur) DO UPDATE SET son_tur = EXCLUDED.son_tur, son_hata = EXCLUDED.son_hata`, [tur, i.simdi, i.hata.slice(0, 500)]);
    return;
  }
  await db.sorgu(
    `INSERT INTO logo_ayna_imlec (tur, son_ref, firma, donem, son_tam_okuma, son_tur, son_hata) VALUES ($1, $2, $3, $4, CASE WHEN $5 THEN $6::timestamptz END, $6, NULL)
     ON CONFLICT (tur) DO UPDATE SET son_ref = EXCLUDED.son_ref, firma = EXCLUDED.firma, donem = EXCLUDED.donem,
       son_tam_okuma = CASE WHEN $5 THEN $6::timestamptz ELSE logo_ayna_imlec.son_tam_okuma END, son_tur = $6, son_hata = NULL`,
    [tur, i.sonRef, i.firma, i.donem, i.tam, i.simdi]);
}

export async function aynadaVarMi(db: Db, tur: LogoOtomatikAlmaTuru, b: Pick<LogoBasligi, 'firma' | 'donem' | 'logoKayitNo'>): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM logo_ayna WHERE tur = $1 AND firma = $2 AND donem = $3 AND logo_kayit_no = $4', [tur, b.firma, b.donem, b.logoKayitNo])) !== null;
}

// Yeni Logo fişi aynaya girer; aynı anahtar varsa (eşzamanlı tur) dokunulmaz, null döner.
export async function aynaEkle(
  db: Db, tur: LogoOtomatikAlmaTuru, b: LogoBasligi, icerik: AynaIcerigiYazimi, durum: LogoAlinamayanDurumu, nedenler: readonly string[], simdi: Date,
): Promise<number | null> {
  const r = await db.tek<{ id: number }>(
    `INSERT INTO logo_ayna (tur, firma, donem, logo_kayit_no, logo_no, tarih, cari_kodu, cari_adi, net, para_birimi, logo_durumu, satirlar, ek, logo_degisme,
                            durum, nedenler, ilk_gorulme, son_deneme)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14, $15, $16, $17, $17)
     ON CONFLICT ON CONSTRAINT logo_ayna_tekil DO NOTHING RETURNING id`,
    [tur, b.firma, b.donem, b.logoKayitNo, b.logoNo, b.tarih, b.cariKodu, b.cariAdi, b.net, b.paraBirimi,
      icerik.logoDurumu === undefined ? b.logoDurumu : icerik.logoDurumu,
      JSON.stringify(icerik.satirlar), JSON.stringify({ ...b.ek, ...icerik.ek }), b.degisme, durum, nedenler, simdi],
  );
  return r?.id ?? null;
}

// 4428: CORE'a bağlı fiş (CORE'un gönderdiği ya da elle bağlanan) aynaya "bagli" yazılır: atlandığı görünür, bir daha okunmaz.
export async function aynaBagliEkle(
  db: Db, tur: LogoOtomatikAlmaTuru, b: LogoBasligi, core: { coreId: number; coreNo: string }, simdi: Date,
): Promise<void> {
  await db.sorgu(
    `INSERT INTO logo_ayna (tur, firma, donem, logo_kayit_no, logo_no, tarih, cari_kodu, cari_adi, net, para_birimi, logo_durumu, ek, logo_degisme,
                            durum, core_id, core_no, ilk_gorulme, son_deneme)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, 'bagli', $14, $15, $16, $16)
     ON CONFLICT ON CONSTRAINT logo_ayna_tekil DO NOTHING`,
    [tur, b.firma, b.donem, b.logoKayitNo, b.logoNo, b.tarih, b.cariKodu, b.cariAdi, b.net, b.paraBirimi, b.logoDurumu, JSON.stringify(b.ek ?? {}),
      b.degisme, core.coreId, core.coreNo.slice(0, 64), simdi],
  );
}

// 4428: elle bağı kaldırılan CORE kaydına "bagli" yazılmış fiş yeniden değerlendirilir. İçeriği hiç okunmadığı için "hata" olur (sürücü
// hatalı satırın içeriğini yeniden okur); ilk görülme yenilenir, 30 günlük deneme süresi baştan başlar.
export const BAG_KALKTI = 'CORE\'daki elle bağ kaldırıldı; Logo\'dan yeniden okunacak.';
export async function aynaBaginiCoz(db: Db, tur: LogoOtomatikAlmaTuru, coreId: number, simdi: Date): Promise<void> {
  await db.sorgu(
    `UPDATE logo_ayna SET durum = 'hata', core_id = NULL, core_no = NULL, nedenler = ARRAY[$4], ilk_gorulme = $3, son_deneme = $3
      WHERE tur = $1 AND durum = 'bagli' AND core_id = $2`, [tur, coreId, simdi, BAG_KALKTI]);
}

// Yeniden denenecek adaylar: alınmamış satırlar, en eski deneme önce; süre ve aralık kuralı kurallar.ts'te (denemeSinirlari). Anahtardan
// önceki tarihli ve süresi dolmuş satırlar okunmaz: hiç denenmedikleri için sınırı doldurur, sıradakileri dışarıda bırakırlardı.
export function alinmamislar(
  db: Db, tur: LogoOtomatikAlmaTuru, g: { ilkGun: string; sonDeneme: Date; ilkGorulme: Date; seyrekDeneme: Date | null },
): Promise<AynaKaydi[]> {
  return db.sorgu<AynaKaydi>(
    `SELECT id, firma, donem, logo_kayit_no::float8 AS "logoKayitNo", logo_no AS "logoNo", tarih, cari_kodu AS "cariKodu", cari_adi AS "cariAdi",
            net::text AS net, para_birimi AS "paraBirimi", logo_durumu AS "logoDurumu", logo_degisme AS degisme, durum, nedenler, satirlar, ek,
            ilk_gorulme AS "ilkGorulme", son_deneme AS "sonDeneme", ayrilan_no AS "ayrilanNo", eksik_satir AS "eksikSatir", core_id AS "coreId", icerik_eski AS "icerikEski",
            logo_farklari AS farklar, cift_sayim_onayi IS NOT NULL AS "ciftSayimOnayli"
       FROM logo_ayna
      WHERE tur = $1 AND durum NOT IN ('alindi', 'bagli', 'iptal') AND (tarih >= $2::date OR ayrilan_no IS NOT NULL) AND son_deneme <= $3
        AND (ilk_gorulme >= $4 OR son_deneme <= $5::timestamptz)
      ORDER BY son_deneme, id LIMIT 500`,
    [tur, g.ilkGun, g.sonDeneme, g.ilkGorulme, g.seyrekDeneme],
  );
}

// 4763: açılmış ama Logo satırı eksik kalmış belgeler (yalnız CORE'a bakılarak yeniden değerlendirilir), en eski deneme önce. İçeriği eski
// olan (eksiği olmasa da) aralığı beklemez: tur onu Logo'dan yeniden okur.
export async function eksikliAlinmislar(db: Db, tur: LogoOtomatikAlmaTuru, sonDeneme: Date): Promise<{ id: number; icerikEski: boolean }[]> {
  return db.sorgu<{ id: number; icerikEski: boolean }>(
    `SELECT id, icerik_eski AS "icerikEski" FROM logo_ayna WHERE tur = $1 AND durum = 'alindi' AND ((eksik_satir > 0 AND son_deneme <= $2) OR icerik_eski)
      ORDER BY son_deneme, id LIMIT 500`, [tur, sonDeneme]);
}

// Açılmış belgenin içeriği eskidi. Eksiği olan belgede nedeni öne yazılır, sonraki değerlendirme nedenleri yeniden kurar.
export async function icerikEskidiYaz(db: Db, id: number, neden: string, simdi: Date): Promise<void> {
  await db.sorgu(
    `UPDATE logo_ayna SET nedenler = CASE WHEN eksik_satir = 0 THEN nedenler WHEN icerik_eski THEN ARRAY[$2::text] || nedenler[2:] ELSE ARRAY[$2::text] || nedenler END,
                          icerik_eski = true, son_deneme = $3 WHERE id = $1 AND durum = 'alindi'`, [id, neden, simdi]);
}

// 4763 S5: sipariş olmuş belgenin Logo'daki farkları (boş dizi: fark yok).
// Okuma anı da ilerler: eski farkı gösteren ekranın "Gördüm"ü yenisini kapatamaz (farkGorulduYaz).
export async function farklariYaz(db: Db, id: number, farklar: readonly LogoSiparisFarki[], simdi: Date): Promise<void> {
  await db.sorgu(
    `UPDATE logo_ayna SET logo_farklari = $2::jsonb, logo_durum_okuma = $3
      WHERE id = $1 AND durum = 'alindi'`, [id, JSON.stringify(farklar), simdi]);
}
// Logo'da kalkan belgenin farkı kalmaz. uyari null: CORE siparişi de iptal oldu, eklenecek satırı da kalmaz.
export async function logoIptaliYaz(db: Db, id: number, d: { uyari: string | null; silindi: boolean; simdi: Date }): Promise<void> {
  await db.sorgu(
    `UPDATE logo_ayna SET logo_iptal_uyarisi = $2, logoda_yok = logoda_yok OR $3, logo_farklari = '[]'::jsonb, logo_durum_okuma = $4,
                          eksik_satir = CASE WHEN $2::text IS NULL THEN 0 ELSE eksik_satir END, nedenler = CASE WHEN $2::text IS NULL THEN '{}' ELSE nedenler END
      WHERE id = $1 AND durum = 'alindi'`, [id, d.uyari, d.silindi, d.simdi]);
}
export async function logoIptalUyarisiniKaldir(db: Db, id: number): Promise<void> {
  await db.sorgu('UPDATE logo_ayna SET logo_iptal_uyarisi = NULL WHERE id = $1 AND logo_iptal_uyarisi IS NOT NULL', [id]);
}
// Kişi farkı ve iptal uyarısını gördü. Ekranın okuduğu andan sonra yeniden değiştiyse yazılmaz.
export async function farkGorulduYaz(db: Db, tur: LogoOtomatikAlmaTuru, siparisId: number, okuma: string): Promise<boolean> {
  return (await db.tek(
    `UPDATE logo_ayna SET logo_farklari = '[]'::jsonb, logo_iptal_uyarisi = NULL
      WHERE tur = $1 AND core_id = $2 AND durum = 'alindi' AND ${zamanMetni('logo_durum_okuma')} = $3 RETURNING id`, [tur, siparisId, okuma])) !== null;
}
export async function ciftSayimOnayiYaz(db: Db, id: number, kisiId: number, simdi: Date): Promise<void> {
  await db.sorgu('UPDATE logo_ayna SET cift_sayim_onaylayan = $2, cift_sayim_onayi = $3 WHERE id = $1', [id, kisiId, simdi]);
}

export async function numaraAyrildiYaz(db: Db, id: number, no: string): Promise<void> {
  await db.sorgu('UPDATE logo_ayna SET ayrilan_no = $2 WHERE id = $1 AND ayrilan_no IS NULL', [id, no.slice(0, 64)]);
}

export async function eksikSatirYaz(db: Db, id: number, d: { eksikSatir: number; nedenler: readonly string[] }, simdi: Date): Promise<void> {
  await db.sorgu("UPDATE logo_ayna SET eksik_satir = $2, nedenler = $3, son_deneme = $4 WHERE id = $1 AND durum = 'alindi'", [id, d.eksikSatir, d.nedenler, simdi]);
}

// 4763: CORE'da eksiği giderilmiş olabilecek belgeler (kart alındı ya da eşlendi, firma bağlandı); iş sonraki uyanışta yeniden değerlendirir.
// İçeriği okunmamış belge işaretlenmez, onu tur okur.
const BAKILIR = `(durum IN ('salt', 'bekliyor', 'hata') OR (durum = 'alindi' AND eksik_satir > 0)) AND jsonb_array_length(satirlar) > 0 AND NOT yeniden_bak`;
export async function kodluBelgeleriIsaretle(db: Db, logoKodu: string): Promise<void> {
  await db.sorgu(`UPDATE logo_ayna SET yeniden_bak = true WHERE ${BAKILIR} AND satirlar @> jsonb_build_array(jsonb_build_object('kod', $1::text))`, [logoKodu]);
}
export async function carininBelgeleriniIsaretle(db: Db, cariKodu: string): Promise<void> {
  await db.sorgu(`UPDATE logo_ayna SET yeniden_bak = true WHERE ${BAKILIR} AND upper(btrim(cari_kodu)) = upper(btrim($1))`, [cariKodu]);
}
export async function isaretliVarMi(db: Db): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM logo_ayna WHERE yeniden_bak LIMIT 1')) !== null;
}
// İşaret okunurken kalkar; değerlendirme sürerken yeniden işaretlenen belge sonraki uyanışta bir daha gelir.
export function isaretlileriAl(db: Db, tur: LogoOtomatikAlmaTuru): Promise<{ id: number; tarih: string; durum: AynaKaydi['durum']; ayrilanNo: string | null }[]> {
  return db.sorgu(
    `UPDATE logo_ayna SET yeniden_bak = false
      WHERE id IN (SELECT id FROM logo_ayna WHERE yeniden_bak AND tur = $1 ORDER BY id LIMIT 200 FOR UPDATE) RETURNING id, tarih, durum, ayrilan_no AS "ayrilanNo"`, [tur]);
}

// Okuma ucu (salt okunur işlem) satırı kilitlemeden okur.
export async function aynaKaydi(db: Db, id: number, kilitle = true): Promise<AynaKaydi | null> {
  return db.tek<AynaKaydi>(
    `SELECT id, firma, donem, logo_kayit_no::float8 AS "logoKayitNo", logo_no AS "logoNo", tarih, cari_kodu AS "cariKodu", cari_adi AS "cariAdi",
            net::text AS net, para_birimi AS "paraBirimi", logo_durumu AS "logoDurumu", logo_degisme AS degisme, durum, nedenler, satirlar, ek,
            ilk_gorulme AS "ilkGorulme", son_deneme AS "sonDeneme", ayrilan_no AS "ayrilanNo", eksik_satir AS "eksikSatir", core_id AS "coreId", icerik_eski AS "icerikEski",
            logo_farklari AS farklar, cift_sayim_onayi IS NOT NULL AS "ciftSayimOnayli"
       FROM logo_ayna WHERE id = $1${kilitle ? ' FOR UPDATE' : ''}`,
    [id],
  );
}

// 4515 "CORE'a al": listedeki satır türün bugünkü Logo yerindedir (firma ve dönem imleçte); imleç yeri yoksa en son görülen.
export async function aynaSatiriBul(db: Db, tur: LogoOtomatikAlmaTuru, logoKayitNo: number): Promise<(AynaKaydi & { coreNo: string | null }) | null> {
  return db.tek<AynaKaydi & { coreNo: string | null }>(
    `SELECT a.id, a.firma, a.donem, a.logo_kayit_no::float8 AS "logoKayitNo", a.logo_no AS "logoNo", a.tarih, a.cari_kodu AS "cariKodu", a.cari_adi AS "cariAdi",
            a.net::text AS net, a.para_birimi AS "paraBirimi", a.logo_durumu AS "logoDurumu", a.logo_degisme AS degisme, a.durum, a.nedenler, a.satirlar, a.ek,
            a.ilk_gorulme AS "ilkGorulme", a.son_deneme AS "sonDeneme", a.ayrilan_no AS "ayrilanNo", a.eksik_satir AS "eksikSatir", a.core_id AS "coreId", a.core_no AS "coreNo", a.icerik_eski AS "icerikEski",
            a.logo_farklari AS farklar, a.cift_sayim_onayi IS NOT NULL AS "ciftSayimOnayli"
       FROM logo_ayna a LEFT JOIN logo_ayna_imlec i ON i.tur = a.tur
      WHERE a.tur = $1 AND a.logo_kayit_no = $2 AND (i.firma IS NULL OR (a.firma = i.firma AND a.donem = i.donem))
      ORDER BY a.id DESC LIMIT 1`,
    [tur, logoKayitNo],
  );
}

// 4763 S2: sipariş listesinde görünen bekleyen belgeler, yeni tarih önce: senkron açıldıktan sonraki tarihli ya da numara ayrılmış olanlar.
export interface BekleyenKaydi {
  logoKayitNo: number; logoNo: string; tarih: string; cariKodu: string | null; cariAdi: string | null; net: string | null; paraBirimi: string | null;
  logoDurumu: number | null; durum: LogoAlinamayanDurumu; nedenler: string[]; satirlar: LogoAynaKalemi[]; ayrilanNo: string | null; musteriSiparisNo: string | null;
  // Belgenin Logo'dan okunan içeriği; hiç okunamadıysa null.
  icerik: unknown;
  // Satın alma siparişinde satır terminleri (Logo satır kaydı -> gün).
  terminler: unknown;
}
const BEKLEYEN_SECIMI = `SELECT a.logo_kayit_no::float8 AS "logoKayitNo", a.logo_no AS "logoNo", a.tarih, a.cari_kodu AS "cariKodu",
            COALESCE(a.cari_adi, a.ek->'icerik'->>'cariAdi') AS "cariAdi", a.net::text AS net, a.para_birimi AS "paraBirimi", a.logo_durumu AS "logoDurumu",
            a.durum, a.nedenler, a.satirlar, a.ayrilan_no AS "ayrilanNo", a.ek->'icerik'->>'musteriSiparisNo' AS "musteriSiparisNo",
            a.ek->'icerik' AS icerik, a.ek->'terminler' AS terminler FROM logo_ayna a`;
export function bekleyenler(db: Db, tur: LogoOtomatikAlmaTuru, g: { kalip: string | null; ilkGun: string | null }): Promise<BekleyenKaydi[]> {
  return db.sorgu<BekleyenKaydi>(
    `${BEKLEYEN_SECIMI}
      WHERE a.tur = $1 AND a.durum NOT IN ('alindi', 'bagli') AND (a.ayrilan_no IS NOT NULL OR a.tarih >= $3::date)
        AND ($2::text IS NULL
             OR ${ARANAN("concat_ws(' ', a.ayrilan_no, a.logo_no, a.cari_kodu, a.cari_adi, a.ek->'icerik'->>'cariAdi', a.ek->'icerik'->>'musteriSiparisNo')")}
             OR EXISTS (SELECT 1 FROM jsonb_array_elements(a.satirlar) e WHERE ${ARANAN("concat_ws(' ', e->>'kod', e->>'ad')")}))
      ORDER BY a.tarih DESC, a.logo_kayit_no DESC`, [tur, g.kalip, g.ilkGun]);
}
export function bekleyenBul(db: Db, id: number): Promise<BekleyenKaydi | null> {
  return db.tek<BekleyenKaydi>(`${BEKLEYEN_SECIMI} WHERE a.id = $1`, [id]);
}
export async function senkronOncesiSayisi(db: Db, tur: LogoOtomatikAlmaTuru, ilkGun: string): Promise<number> {
  return (await db.tek<{ n: number }>(
    `SELECT count(*)::int AS n FROM logo_ayna WHERE tur = $1 AND durum NOT IN ('alindi', 'bagli') AND tarih < $2::date AND ayrilan_no IS NULL`, [tur, ilkGun]))?.n ?? 0;
}
// Açılmış ama Logo satırı eksik kalmış ya da Logo'da sonradan değişmiş siparişler (core_id verilirse yalnız o).
export function eksikliSiparisler(db: Db, tur: LogoOtomatikAlmaTuru, coreId: number | null): Promise<{
  coreId: number; logoKayitNo: number; logoNo: string; paraBirimi: string | null; nedenler: string[]; satirlar: LogoAynaKalemi[]; icerik: unknown; terminler: unknown;
  eksikSatir: number; farklar: LogoSiparisFarki[]; iptalUyarisi: string | null; okuma: string | null;
}[]> {
  return db.sorgu(
    `SELECT core_id AS "coreId", logo_kayit_no::float8 AS "logoKayitNo", logo_no AS "logoNo", para_birimi AS "paraBirimi", nedenler, satirlar, ek->'icerik' AS icerik, ek->'terminler' AS terminler,
            eksik_satir AS "eksikSatir", logo_farklari AS farklar, logo_iptal_uyarisi AS "iptalUyarisi", ${zamanMetni('logo_durum_okuma')} AS okuma
       FROM logo_ayna WHERE tur = $1 AND durum = 'alindi' AND (eksik_satir > 0 OR logo_farklari <> '[]'::jsonb OR logo_iptal_uyarisi IS NOT NULL)
        AND ($2::int IS NULL OR core_id = $2)`, [tur, coreId]);
}

// Yeniden okunan içerik: kalemler yenilenir, ek birleşir, içerikte Logo durumu geldiyse o da yazılır. Yalnız kalem eksikleri yazılıyorsa
// (ek verilmez) içerik Logo'dan gelmemiştir, eskiyse eski kalır.
export async function icerikYaz(db: Db, id: number, icerik: AynaIcerigiYazimi): Promise<void> {
  await db.sorgu(
    `UPDATE logo_ayna SET satirlar = $2::jsonb, ek = ek || $3::jsonb, logo_durumu = CASE WHEN $4 THEN $5::smallint ELSE logo_durumu END,
                          icerik_eski = icerik_eski AND NOT $6 WHERE id = $1`,
    [id, JSON.stringify(icerik.satirlar), JSON.stringify(icerik.ek ?? {}), icerik.logoDurumu !== undefined, icerik.logoDurumu ?? null, icerik.ek !== undefined]);
}

// Talebe bir kez girmiş Logo satırları: kişi taslaktan silse de sonraki tur geri getirmez. Yeniden okunan içerik bu anahtarı ezmez.
export async function alinanSatirYaz(db: Db, id: number, satirRefleri: readonly number[]): Promise<void> {
  await db.sorgu("UPDATE logo_ayna SET ek = ek || jsonb_build_object('alinanSatirlar', $2::jsonb) WHERE id = $1", [id, JSON.stringify(satirRefleri)]);
}

export async function durumYaz(db: Db, id: number, durum: LogoAlinamayanDurumu, nedenler: readonly string[], simdi: Date): Promise<void> {
  await db.sorgu('UPDATE logo_ayna SET durum = $2, nedenler = $3, son_deneme = $4 WHERE id = $1 AND durum NOT IN (\'alindi\', \'bagli\')', [id, durum, nedenler, simdi]);
}

// eksik: siparişe girmemiş Logo satırları ve nedenleri (4763); tam alınan belgede boş.
export async function alindiYaz(
  db: Db, id: number, core: { coreId: number; coreNo: string }, simdi: Date, eksik: { satir: number; nedenler: readonly string[] } = { satir: 0, nedenler: [] },
): Promise<void> {
  await db.sorgu(
    `UPDATE logo_ayna SET durum = 'alindi', nedenler = $5, core_id = $2, core_no = $3, alinma = $4, son_deneme = $4, eksik_satir = $6 WHERE id = $1`,
    [id, core.coreId, core.coreNo, simdi, eksik.nedenler, eksik.satir]);
}

// 4431 D2: devir bağı kurulan fiş CORE kaydına bağlıdır (alınmadı; alinma boş).
export async function bagliYaz(db: Db, id: number, core: { coreId: number; coreNo: string }, simdi: Date): Promise<void> {
  await db.sorgu(`UPDATE logo_ayna SET durum = 'bagli', nedenler = '{}', core_id = $2, core_no = $3, son_deneme = $4 WHERE id = $1 AND durum NOT IN ('alindi', 'bagli')`,
    [id, core.coreId, core.coreNo.slice(0, 64), simdi]);
}

// Sonucu bilinmeyen CORE gönderimleri (Logo'ya gitti mi bilinmiyor): bu belgelerin firmasından Logo'da yeni görünen fiş CORE'un kendisi olabilir.
export async function sonucuBilinmeyenGidenler(db: Db, belgeTuru: 'siparisler-siparisi' | 'siparisler-teklifi' | 'siparis' | 'siparis-grubu' | 'talep'): Promise<number[]> {
  return (await db.sorgu<{ no: number }>(
    `SELECT belge_no AS no FROM logo_giden WHERE belge_turu = $1 AND islem = 'gonder' AND logo_kayit_no IS NULL AND son_sonuc = 'belirsiz'`,
    [belgeTuru])).map((r) => r.no);
}

// Rozet: CORE kimliklerinden otomatik alınmış olanlar.
export async function otomatikAlinanlar(db: Db, tur: LogoOtomatikAlmaTuru, coreIdler: readonly number[]): Promise<Set<number>> {
  if (coreIdler.length === 0) return new Set();
  return new Set((await db.sorgu<{ id: number }>(
    "SELECT core_id AS id FROM logo_ayna WHERE tur = $1 AND durum = 'alindi' AND core_id = ANY($2::int[])", [tur, coreIdler])).map((r) => r.id));
}

// 4515 madde 4: değişenler imleci (UTC, dilimsiz) ve son kayıt no. Dönem değişince donemYaz sıfırlar.
export function degisenImleciOku(db: Db, tur: LogoOtomatikAlmaTuru): Promise<{ degisme: string | null; ref: number } | null> {
  return db.tek<{ degisme: string | null; ref: number }>('SELECT degisme, degisme_ref::float8 AS ref FROM logo_ayna_imlec WHERE tur = $1', [tur]);
}
export async function degisenImleciYaz(db: Db, tur: LogoOtomatikAlmaTuru, degisme: string, ref: number): Promise<void> {
  await db.sorgu(
    `INSERT INTO logo_ayna_imlec (tur, degisme, degisme_ref) VALUES ($1, $2, $3)
     ON CONFLICT (tur) DO UPDATE SET degisme = EXCLUDED.degisme, degisme_ref = EXCLUDED.degisme_ref`, [tur, degisme, ref]);
}

// Değişen Logo fişinin aynadaki satırı; alınmış ve bağlı satıra dokunulmaz (alınmış fiş yeniden alınmaz).
export function degisenAynaSatiri(db: Db, tur: LogoOtomatikAlmaTuru, b: Pick<LogoBasligi, 'firma' | 'donem' | 'logoKayitNo'>): Promise<{ id: number; ayrilanNo: string | null } | null> {
  return db.tek<{ id: number; ayrilanNo: string | null }>(
    `SELECT id, ayrilan_no AS "ayrilanNo" FROM logo_ayna WHERE tur = $1 AND firma = $2 AND donem = $3 AND logo_kayit_no = $4 AND durum NOT IN ('alindi', 'bagli')`,
    [tur, b.firma, b.donem, b.logoKayitNo]);
}

// 4635: alınmış ya da bağlı fişin aynadaki satırı (Logo durumu güncellenir; değerlendirme ve alma yeniden koşmaz).
export function alinmisAynaSatiri(
  db: Db, tur: LogoOtomatikAlmaTuru, b: Pick<LogoBasligi, 'firma' | 'donem' | 'logoKayitNo'>,
): Promise<{ id: number; durum: 'alindi' | 'bagli' } | null> {
  return db.tek<{ id: number; durum: 'alindi' | 'bagli' }>(
    `SELECT id, durum FROM logo_ayna WHERE tur = $1 AND firma = $2 AND donem = $3 AND logo_kayit_no = $4 AND durum IN ('alindi', 'bagli')`,
    [tur, b.firma, b.donem, b.logoKayitNo]);
}

// 4635 (Risk 1-3): yalnız Logo durum alanları yazılır; durum, CORE bağı, nedenler, satırlar ve ek değişmez. Eski değişme zamanlı okuma
// yenisini ezmez (eşitte son okuma yazılır). Satır durumları verilmezse (satırı okunmayan tür ya da okunamadı) eskisi kalır.
export async function logoDurumuYaz(
  db: Db, id: number, d: { logoDurumu: number | null; iptal: boolean | null; satirlar: readonly LogoSatirDurumu[] | null; degisme: string | null; simdi: Date },
): Promise<boolean> {
  const r = await db.tek<{ id: number }>(
    `UPDATE logo_ayna SET logo_durumu = $2, logo_iptal = $3, logo_satir_durumlari = COALESCE($4::jsonb, logo_satir_durumlari),
                          logo_durum_degisme = COALESCE($5, logo_durum_degisme), logo_durum_okuma = $6
      WHERE id = $1 AND durum IN ('alindi', 'bagli')
        AND ($5::text IS NULL OR COALESCE(logo_durum_degisme, logo_degisme) IS NULL OR $5::text >= COALESCE(logo_durum_degisme, logo_degisme))
      RETURNING id`,
    [id, d.logoDurumu, d.iptal, d.satirlar === null ? null : JSON.stringify(d.satirlar), d.degisme, d.simdi]);
  return r !== null;
}

// 4635 D3: CORE kayıtlarının Logo'daki son okunan hali. Logo kayıt no dönem başına tekildir; aynı kayda bağlı birden çok fişte yeni dönem önce.
export interface LogodakiKayit {
  coreId: number; logoKayitNo: string; logoDurumu: number | null; iptal: boolean | null; yok: boolean; satirlar: LogoSatirDurumu[] | null; okuma: string | null;
}
export function logodakiKayitlar(db: Db, tur: LogoOtomatikAlmaTuru, coreIdler: readonly number[]): Promise<LogodakiKayit[]> {
  if (coreIdler.length === 0) return Promise.resolve([]);
  return db.sorgu<LogodakiKayit>(
    `SELECT core_id AS "coreId", logo_kayit_no::text AS "logoKayitNo", logo_durumu AS "logoDurumu", logo_iptal AS iptal, logoda_yok AS yok,
            logo_satir_durumlari AS satirlar, ${zamanMetni('COALESCE(logo_durum_okuma, son_deneme)')} AS okuma
       FROM logo_ayna WHERE tur = $1 AND durum IN ('alindi', 'bagli') AND core_id = ANY($2::int[]) ORDER BY core_id, firma DESC, donem DESC, id DESC`,
    [tur, coreIdler]);
}

// Değiştiği tur satırları okunamamış fişin satır durumları sonradan okundu; başlık durumu o tur yazılmıştır.
export async function logoSatirDurumuYaz(db: Db, id: number, satirlar: readonly LogoSatirDurumu[], simdi: Date): Promise<void> {
  await db.sorgu("UPDATE logo_ayna SET logo_satir_durumlari = $2::jsonb, logo_durum_okuma = $3 WHERE id = $1 AND durum IN ('alindi', 'bagli')", [id, JSON.stringify(satirlar), simdi]);
}

// Başlık Logo'daki son haliyle; ek (türe özgü başlık alanları) birleşir, içerik ve durum değişmez.
export async function baslikGuncelle(db: Db, id: number, b: LogoBasligi): Promise<void> {
  await db.sorgu(
    `UPDATE logo_ayna SET logo_no = $2, tarih = $3, cari_kodu = $4, cari_adi = COALESCE($5, cari_adi), net = $6, para_birimi = COALESCE($7, para_birimi),
                          logo_durumu = $8, logo_degisme = $9, ek = ek || $10::jsonb
      WHERE id = $1 AND durum NOT IN ('alindi', 'bagli')`,
    [id, b.logoNo, b.tarih, b.cariKodu, b.cariAdi, b.net, b.paraBirimi, b.logoDurumu, b.degisme, JSON.stringify(b.ek ?? {})]);
}

// Tam okumada Logo listesinde olmayan (Logo'da silinmiş) alınmamış satırlar aynadan kalkar; alınmış ve bağlı satıra dokunulmaz. 4763: CORE
// numarası ayrılmış satır silinmez, "iptal" olur (numaranın neye verildiği izlenebilir kalır); o da dönenler arasındadır.
// Yalnız okunan tarih aralığı (from sonrası) ve aynı firma ve dönem.
export async function logodaOlmayanlariSil(
  db: Db, tur: LogoOtomatikAlmaTuru, yer: { firma: number; donem: number }, from: string, refler: readonly number[],
): Promise<{ logoKayitNo: number; logoNo: string }[]> {
  const iptal = await db.sorgu<{ logoKayitNo: number; logoNo: string }>(
    `UPDATE logo_ayna SET durum = 'iptal', nedenler = ARRAY[$6], yeniden_bak = false
      WHERE tur = $1 AND firma = $2 AND donem = $3 AND tarih >= $4::date AND durum NOT IN ('alindi', 'bagli', 'iptal') AND ayrilan_no IS NOT NULL
        AND logo_kayit_no <> ALL($5::bigint[]) RETURNING logo_kayit_no::int AS "logoKayitNo", logo_no AS "logoNo"`,
    [tur, yer.firma, yer.donem, from, refler, LOGODA_YOK_ILETISI]);
  const silinen = await db.sorgu<{ logoKayitNo: number; logoNo: string }>(
    `DELETE FROM logo_ayna WHERE tur = $1 AND firma = $2 AND donem = $3 AND tarih >= $4::date AND durum NOT IN ('alindi', 'bagli') AND ayrilan_no IS NULL
        AND logo_kayit_no <> ALL($5::bigint[]) RETURNING logo_kayit_no::int AS "logoKayitNo", logo_no AS "logoNo"`,
    [tur, yer.firma, yer.donem, from, refler]);
  return [...iptal, ...silinen];
}

// 4763 S5: tam okumada Logo listesinde olmayan sipariş olmuş belgeler; silindiği bir kez yazılan yeniden sorulmaz. Tur başına sınırlıdır.
export function logodaOlmayanAlinmislar(
  db: Db, tur: LogoOtomatikAlmaTuru, yer: { firma: number; donem: number }, from: string, refler: readonly number[],
): Promise<(LogoBasligi & { id: number })[]> {
  return db.sorgu<LogoBasligi & { id: number }>(
    `SELECT id, firma, donem, logo_kayit_no::float8 AS "logoKayitNo", logo_no AS "logoNo", tarih, cari_kodu AS "cariKodu", cari_adi AS "cariAdi", net::text AS net,
            para_birimi AS "paraBirimi", logo_durumu AS "logoDurumu", logo_degisme AS degisme, ek
       FROM logo_ayna WHERE tur = $1 AND firma = $2 AND donem = $3 AND tarih >= $4::date AND durum = 'alindi' AND NOT logoda_yok AND logo_kayit_no <> ALL($5::bigint[])
      ORDER BY id LIMIT 50`, [tur, yer.firma, yer.donem, from, refler]);
}
