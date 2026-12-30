import { islemKilidiAl } from '#cekirdek/kilit.ts';
import type { Db } from '#cekirdek/db.ts';
import type { KatilimKapanisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { CALISMA_SAHIBI, CANLI_SAYIM, CIKIS_ADIMI, ISLENEN_SAYIM, ISO, NULLU_ISO, TARIH, TERMINAL_IS_EMRI } from '../ortak/sorgular.ts';

export interface ArsivSatiri {
  eskiDurum: string;
  istasyonId: number;
  baslama: string | null;
  bitis: string | null;
  saglamAdet: number | null;
}

export function arsivSatiri(db: Db, emirId: number): Promise<ArsivSatiri | null> {
  return db.tek<ArsivSatiri>(
    `SELECT eski_durum AS "eskiDurum", istasyon_id AS "istasyonId", ${NULLU_ISO('baslama')} AS baslama, ${NULLU_ISO('bitis')} AS bitis,
            saglam_adet AS "saglamAdet"
       FROM uretim_emirleri_arsiv WHERE emir_id = $1`,
    [emirId],
  );
}

export interface OzetSatiri {
  planlanacak: number;
  acik: number;
  kuyrugum: number;
  bugunSaglam: number | null;
  planda: number;
  uretimde: number;
  duraklatilmis: number;
  buHaftaBiten: number;
}

// Emir sayıları iş emirli listeyle aynı kümedir (arşivde olmayan, malzemeli). Kuyruk: kişiye atanmış, bitmemiş iş emirleri
// (açık emirde). Bugün: veritabanı oturumu tesis saat dilimindedir (#cekirdek/db.ts), current_date tesis günüdür.
// Deneme işaretli emir (gizli) sayılmaz, sayımı da bugünkü toplama girmez (3395 madde 2). Partilere dağıtılmış ana emir (4282 üst kayıt)
// sayılmaz: işi partilerdedir, iki kez sayılmasın.
export async function ozetGetir(db: Db, kisiId: number, gizli: readonly number[]): Promise<OzetSatiri> {
  const satir = await db.tek<OzetSatiri>(
    `SELECT
       (SELECT count(*)::int FROM uretim_emri e WHERE NOT e.arsiv AND NOT e.ust_kayit AND e.malzeme_no IS NOT NULL AND e.durum = 'taslak' AND NOT (e.id = ANY($2::int[]))) AS planlanacak,
       (SELECT count(*)::int FROM uretim_emri e WHERE NOT e.arsiv AND NOT e.ust_kayit AND e.malzeme_no IS NOT NULL AND e.durum IN ('planli', 'basladi') AND NOT (e.id = ANY($2::int[]))) AS acik,
       (SELECT count(*)::int FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id
         WHERE i.kisi_id = $1 AND i.durum <> 'tamam' AND NOT e.arsiv AND NOT e.ust_kayit AND e.durum IN ('planli', 'basladi') AND NOT (e.id = ANY($2::int[]))) AS kuyrugum,
       (SELECT sum(s.adet)::int FROM ${ISLENEN_SAYIM(false)} s
         WHERE s.kisi_id = $1 AND s.tur = 'saglam' AND s.zaman >= current_date::timestamptz AND s.zaman < (current_date + 1)::timestamptz
           AND NOT (s.emir_id = ANY($2::int[]))) AS "bugunSaglam",
       count(*) FILTER (WHERE a.durum = 'planli' AND NOT a.baslamis)::int AS planda,
       count(*) FILTER (WHERE (a.durum = 'basladi' AND a.calisma = 'calisiyor') OR (a.durum = 'planli' AND a.baslamis))::int AS uretimde,
       count(*) FILTER (WHERE a.durum = 'basladi' AND a.calisma <> 'calisiyor')::int AS duraklatilmis,
       count(*) FILTER (WHERE a.durum = 'bitti' AND a.bitis >= date_trunc('week', current_date)::timestamptz)::int AS "buHaftaBiten"
       FROM (SELECT e.durum, e.calisma, e.bitis,
                    EXISTS (SELECT 1 FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = e.id AND i.durum <> 'bekliyor') AS baslamis
               FROM uretim_emri e WHERE NOT e.arsiv AND NOT e.ust_kayit AND e.malzeme_no IS NOT NULL AND NOT (e.id = ANY($2::int[]))) a`,
    [kisiId, [...gizli]],
  );
  if (satir === null) throw new Error('Özet okunamadı.');
  return satir;
}

// Gün sınırı veritabanı oturumunun dilimindedir (tesis saati); düzeltme satırları da sayılır, gün toplamı nettir.
// biten: çıkış adımının sağlamı (parça); islenen: her adımın sağlamı (operasyon). Fason ve kontrol adımının sayım satırı yoktur; çıkış
// adımı oysa bittiği gün kapanış sağlamıyla girer.
export function gunlukUretimGetir(db: Db, gun: number, gizli: readonly number[]): Promise<{ gun: string; biten: number; islenen: number; hurda: number }[]> {
  return db.sorgu(
    `SELECT g.gun, sum(g.biten)::int AS biten, sum(g.islenen)::int AS islenen, sum(g.hurda)::int AS hurda
       FROM (SELECT ${TARIH('s.zaman')} AS gun,
                    CASE WHEN s.tur = 'saglam' AND ${CIKIS_ADIMI('s.emir_id', 's.is_emri_id')} THEN s.adet ELSE 0 END AS biten,
                    CASE WHEN s.tur = 'saglam' THEN s.adet ELSE 0 END AS islenen,
                    CASE WHEN s.tur = 'hurda' THEN s.adet ELSE 0 END AS hurda
               FROM ${CANLI_SAYIM} s WHERE s.zaman >= (current_date - ($1::int - 1))::timestamptz AND NOT (s.emir_id = ANY($2::int[]))
             UNION ALL
             SELECT ${TARIH('i.bitis')}, i.saglam_adet, 0, 0
               FROM uretim_emirleri_is_emri i
              WHERE i.durum = 'tamam' AND i.saglam_adet > 0 AND i.bitis >= (current_date - ($1::int - 1))::timestamptz
                AND NOT (i.uretim_emri_id = ANY($2::int[])) AND ${CIKIS_ADIMI('i.uretim_emri_id', 'i.id')}
                AND NOT EXISTS (SELECT 1 FROM uretim_sayimi s WHERE s.is_emri_id = i.id)) g
      GROUP BY 1 ORDER BY 1`,
    [gun, [...gizli]],
  );
}

// Durdurma, aynı emrin aynı adımındaki zamanca sonraki olayına (devam) ya da bitirme kaydına kadar sürer; ikisi de yoksa şimdiye
// kadar. Paralel adımda (639) öteki adımın olayı bu adımın duruşunu kesmez.
// Sıra kimlikle değil zamanla bulunur: sonradan eklenmiş geçmiş tarihli satır öncekini kısaltamaz.
const DURUS_SONU = `LEAST(
                      COALESCE((SELECT min(n.zaman) FROM uretim_olayi n WHERE n.emir_id = o.emir_id AND n.is_emri_id IS NOT DISTINCT FROM o.is_emri_id
                                     AND (n.zaman, n.id) > (o.zaman, o.id) AND n.olay <> 'ayar'), 'infinity'),
                      COALESCE((SELECT min(k.zaman) FROM uretim_kaydi k WHERE k.emir_id = o.emir_id AND k.is_emri_id IS NOT DISTINCT FROM o.is_emri_id
                                     AND k.olay = 'bitir' AND k.zaman >= o.zaman), 'infinity'),
                      clock_timestamp())`;
// Üretim olayı olmayan duruşlar: hazırlıkta (5344) ve bölünmüş işte duran makinenin (5445). Nedenleri, istasyonları ve süreleri vardır: duruş
// süresi okuyan sorgulara aynı sütunlarla eklenir. Süreni şimdiye kadardır; işin hazırlıktan ya da çalışmaktan çıkışı onu veritabanında kapatır.
// Adıma da yazılmış pay duruşunun nedeni olayın düzeltmesiyle okunur.
const AYRI_DURUS = `(SELECT id, uretim_emri_id, istasyon_id, makine_id, durus_nedeni_id, baslangic, bitis FROM uretim_emirleri_hazirlik_durusu
               UNION ALL
              SELECT p.id, p.uretim_emri_id, p.istasyon_id, p.makine_id, COALESCE(g.durus_nedeni_id, p.durus_nedeni_id), p.baslangic, p.bitis
                FROM uretim_emirleri_pay_durusu p LEFT JOIN uretim_olayi_gecerli g ON g.id = p.olay_id)`;
// Pay duruşu olarak da yazılmış olay sayılmaz: süresi makinelerin satırlarındadır, öteki payın sürmesi onu bitirmez.
const PAYDA_SAYILMAYAN = 'NOT EXISTS (SELECT 1 FROM uretim_emirleri_pay_durusu p WHERE p.olay_id = o.id)';
const ayriDuruslar = (kosul: string): string => `UNION ALL
             SELECT h.istasyon_id, h.id, h.durus_nedeni_id, h.baslangic AS zaman, COALESCE(h.bitis, GREATEST(h.baslangic, clock_timestamp())) AS son
               FROM ${AYRI_DURUS} h WHERE ${kosul}`;
export function durusSureleriGetir(db: Db, gun: number): Promise<{ nedenId: number; adet: number; dakika: string }[]> {
  return db.sorgu(
    `SELECT d.durus_nedeni_id AS "nedenId", count(*)::int AS adet,
            round(sum(extract(epoch FROM (d.son - d.zaman)) / 60)::numeric, 2)::text AS dakika
       FROM (SELECT o.istasyon_id, o.id, o.durus_nedeni_id, o.zaman, ${DURUS_SONU} AS son
               FROM uretim_olayi_gecerli o
              WHERE o.olay = 'durdur' AND o.zaman >= (current_date - ($1::int - 1))::timestamptz AND ${PAYDA_SAYILMAYAN}
             ${ayriDuruslar('h.baslangic >= (current_date - ($1::int - 1))::timestamptz')}) d
      GROUP BY d.durus_nedeni_id`,
    [gun],
  );
}

// Hurda nedeni başına son `gun` günde ayrılan net parça (düzeltme dahil); net sıfır olan neden yoktur.
export function hurdaNedeniAdetleriGetir(db: Db, gun: number): Promise<{ nedenId: number; adet: number }[]> {
  return db.sorgu(
    `SELECT s.hurda_nedeni_id AS "nedenId", sum(s.adet)::int AS adet
       FROM ${ISLENEN_SAYIM(false)} s
      WHERE s.tur = 'hurda' AND s.hurda_nedeni_id IS NOT NULL AND s.zaman >= (current_date - ($1::int - 1))::timestamptz
      GROUP BY s.hurda_nedeni_id HAVING sum(s.adet) > 0`,
    [gun],
  );
}

// İstasyonda bekleyen ya da süren iş: iş emirli emirde adım, adımsız emirde emrin kendisi (opNo null). Üst kaydın işi partilerindedir.
// Kalite kararını bekleyen gizli adım da sayılır: karardan sonra iş bu istasyona gelir.
export interface IstasyonAcikIsi { istasyonId: number; emirNo: string; opNo: number | null; ad: string | null; suruyor: boolean }
export function istasyonlarinAcikIsleriGetir(db: Db, istasyonIdleri: readonly number[]): Promise<IstasyonAcikIsi[]> {
  return db.sorgu(
    `SELECT COALESCE(i.istasyon_id, e.istasyon_id) AS "istasyonId", e.emir_no AS "emirNo", i.op_no AS "opNo", i.ad,
            (CASE WHEN i.id IS NULL THEN e.durum = 'basladi' ELSE i.durum = 'calisiyor' AND i.muayene_yeri IS DISTINCT FROM 'bizde' END) AS suruyor
       FROM uretim_emri e LEFT JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id
      WHERE NOT e.arsiv AND NOT e.ust_kayit AND e.durum IN ('planli', 'basladi')
        AND CASE WHEN i.id IS NULL THEN e.istasyon_id = ANY($1::int[]) ELSE i.durum <> 'tamam' AND i.istasyon_id = ANY($1::int[]) END
      ORDER BY suruyor DESC, e.id, i.sira`,
    [[...istasyonIdleri]],
  );
}

/* ---------------- Saat (pano) okumaları ---------------- */

// Bitmiş emrin istasyonu bitişte boşalır (emir artık sırada değil); istasyon emrin son bitirme kaydından alınır. Fasonla biten
// emrin terminal kaydı yoktur, istasyonu da yoktur.
export function bitenEmirler(
  db: Db, istasyonIdleri: readonly number[], baslangic: string, bitis: string,
): Promise<{ id: number; emirNo: string; istasyonId: number; bitis: string }[]> {
  return db.sorgu(
    `SELECT e.id, e.emir_no AS "emirNo", k.istasyon_id AS "istasyonId", ${ISO('e.bitis')} AS bitis
       FROM uretim_emri e
       JOIN LATERAL (SELECT istasyon_id FROM uretim_kaydi k WHERE k.emir_id = e.id AND k.olay = 'bitir' ORDER BY k.zaman DESC, k.id DESC LIMIT 1) k ON true
      WHERE e.durum = 'bitti' AND e.bitis >= $2::timestamptz AND e.bitis < $3::timestamptz AND k.istasyon_id = ANY($1::int[])
      ORDER BY e.bitis, e.id`,
    [[...istasyonIdleri], baslangic, bitis],
  );
}

// Toplantı girdisi (3863): istasyonlarda şu an süren duruşlar. Durdur olayından sonra aynı iş için başka olay (ayar dışı) ya da bitiş
// yoksa ve emir başlamış durumdaysa duruş sürüyordur (istasyonDurusSureleri ile aynı bitiş tanımı); açık hazırlık ve pay duruşu da sürer. En eski önce.
export interface AcikDurusSatiri { istasyonId: number; emirNo: string; baslangic: string; neden: string | null }
export function acikDuruslar(db: Db, istasyonIdleri: readonly number[]): Promise<AcikDurusSatiri[]> {
  return db.sorgu<AcikDurusSatiri>(
    `SELECT o.istasyon_id AS "istasyonId", e.emir_no AS "emirNo", o.zaman AS baslangic, dn.ad AS neden
       FROM uretim_olayi o
       JOIN uretim_emri e ON e.id = o.emir_id
       LEFT JOIN durus_nedeni dn ON dn.id = o.durus_nedeni_id
      WHERE o.olay = 'durdur' AND o.istasyon_id = ANY($1::int[]) AND e.durum = 'basladi' AND ${PAYDA_SAYILMAYAN}
        AND NOT EXISTS (SELECT 1 FROM uretim_olayi n WHERE n.emir_id = o.emir_id AND n.is_emri_id IS NOT DISTINCT FROM o.is_emri_id
                          AND (n.zaman, n.id) > (o.zaman, o.id) AND n.olay <> 'ayar')
        AND NOT EXISTS (SELECT 1 FROM uretim_kaydi k WHERE k.emir_id = o.emir_id AND k.is_emri_id IS NOT DISTINCT FROM o.is_emri_id
                          AND k.olay = 'bitir' AND k.zaman >= o.zaman)
      UNION ALL
     SELECT h.istasyon_id, e.emir_no, h.baslangic, dn.ad
       FROM ${AYRI_DURUS} h
       JOIN uretim_emri e ON e.id = h.uretim_emri_id
       JOIN durus_nedeni dn ON dn.id = h.durus_nedeni_id
      WHERE h.bitis IS NULL AND h.istasyon_id = ANY($1::int[])
      ORDER BY baslangic, "emirNo"`,
    [[...istasyonIdleri]],
  );
}

// Yalnız duruş (durdur) sayılır; duraklatma operatörün iş arasıdır, makine kaybı değildir. Duruşun sonu durusSureleriGetir'deki
// gibidir; süre pencereyle kesişen kısmıdır (saniye).
export function istasyonDurusSureleri(
  db: Db, istasyonIdleri: readonly number[], baslangic: string, bitis: string,
): Promise<{ istasyonId: number; saniye: number }[]> {
  return db.sorgu(
    `SELECT d.istasyon_id AS "istasyonId",
            round(sum(extract(epoch FROM (LEAST(d.son, $3::timestamptz) - GREATEST(d.zaman, $2::timestamptz)))))::int AS saniye
       FROM (SELECT o.istasyon_id, o.id, o.durus_nedeni_id, o.zaman, ${DURUS_SONU} AS son
               FROM uretim_olayi o
              WHERE o.olay = 'durdur' AND o.istasyon_id = ANY($1::int[]) AND o.zaman < $3::timestamptz AND ${PAYDA_SAYILMAYAN}
             ${ayriDuruslar('h.istasyon_id = ANY($1::int[]) AND h.baslangic < $3::timestamptz')}) d
      WHERE d.son > $2::timestamptz
      GROUP BY d.istasyon_id`,
    [[...istasyonIdleri], baslangic, bitis],
  );
}

// Makinelerin [baslangic, bitis) ile kesişen duruşları (4924): duruş, durdurmanın kapattığı kullanımın makinelerine yazılır; makinesi
// bilinmeyen duruş satır vermez. İşin kendi olayından, bitişinden ya da iptalinden önce makinede başka kullanım başlarsa duruş orada
// biter: makine artık durmuyordur (devralınan makine hiç durmamıştır). Süren duruş pencerenin sonuna kadardır; çağıran pencereyi şimdide
// bitirir. Neden düzeltmeleriyle okunur. LEAST boş değeri saymaz.
// Süren duruşta suruyor true'dur; ilkBaslangic duruşun pencereye kırpılmamış başıdır. olay 'duraklat': duraklatmaların aralıkları, aynı
// kuralla; duraklatmanın nedeni yoktur (durusNedeniId null). Hazırlık duruşu terminalde seçili makineye, bölünmüş
// işin duruşu duran makineye yazılır; 'durdur' ile dönerler.
export interface MakineAraSatiri { id: number; durusNedeniId: number | null; baslangic: string; bitis: string; ilkBaslangic: string; suruyor: boolean }
export type MakineDurusSatiri = MakineAraSatiri & { durusNedeniId: number };
export function makineAralariniGetir(db: Db, olay: 'durdur', makineIdleri: readonly number[], baslangic: string, bitis: string): Promise<MakineDurusSatiri[]>;
export function makineAralariniGetir(db: Db, olay: 'duraklat', makineIdleri: readonly number[], baslangic: string, bitis: string): Promise<MakineAraSatiri[]>;
export function makineAralariniGetir(db: Db, olay: 'durdur' | 'duraklat', makineIdleri: readonly number[], baslangic: string, bitis: string): Promise<MakineAraSatiri[]> {
  return db.sorgu<MakineAraSatiri>(
    `SELECT d.makine_id AS id, d.durus_nedeni_id AS "durusNedeniId", ${ISO('GREATEST(d.zaman, $2::timestamptz)')} AS baslangic, ${ISO('LEAST($3::timestamptz, d.kapanis)')} AS bitis,
            ${ISO('d.zaman')} AS "ilkBaslangic", d.kapanis IS NULL OR d.kapanis > $3::timestamptz AS suruyor
       FROM (SELECT DISTINCT k.makine_id, o.id, o.durus_nedeni_id, o.zaman,
                    LEAST(e.iptal, CASE WHEN i.bitis >= o.zaman THEN i.bitis END,
                      (SELECT min(n.zaman) FROM uretim_olayi n WHERE n.emir_id = o.emir_id AND n.is_emri_id IS NOT DISTINCT FROM o.is_emri_id
                          AND (n.zaman, n.id) > (o.zaman, o.id) AND n.olay <> 'ayar'),
                      (SELECT min(b.zaman) FROM uretim_kaydi b WHERE b.emir_id = o.emir_id AND b.is_emri_id IS NOT DISTINCT FROM o.is_emri_id
                          AND b.olay = 'bitir' AND b.zaman >= o.zaman),
                      (SELECT min(y.baslama) FROM uretim_emirleri_makine_kullanimi y
                        WHERE y.makine_id = k.makine_id AND y.baslama >= k.bitis AND y.id <> k.id)) AS kapanis
               FROM uretim_olayi_gecerli o
               JOIN uretim_emri e ON e.id = o.emir_id
               LEFT JOIN uretim_emirleri_is_emri i ON i.id = o.is_emri_id
               JOIN uretim_emirleri_makine_kullanimi k ON k.emir_id = o.emir_id AND k.is_emri_id IS NOT DISTINCT FROM o.is_emri_id
                AND k.makine_id IS NOT NULL AND k.bitis = (
                  SELECT max(x.bitis) FROM uretim_emirleri_makine_kullanimi x
                   WHERE x.emir_id = o.emir_id AND x.is_emri_id IS NOT DISTINCT FROM o.is_emri_id AND x.bitis <= o.zaman)
              WHERE o.olay = $4 AND o.zaman < $3::timestamptz AND k.makine_id = ANY($1::int[]) AND ${PAYDA_SAYILMAYAN}
             UNION ALL
             SELECT h.makine_id, h.id, h.durus_nedeni_id, h.baslangic,
                    LEAST(h.bitis, (SELECT min(y.baslama) FROM uretim_emirleri_makine_kullanimi y WHERE y.makine_id = h.makine_id AND y.baslama >= h.baslangic))
               FROM ${AYRI_DURUS} h
              WHERE $4 = 'durdur' AND h.baslangic < $3::timestamptz AND h.makine_id = ANY($1::int[])) d
      WHERE LEAST($3::timestamptz, d.kapanis) > GREATEST(d.zaman, $2::timestamptz)
      ORDER BY d.makine_id, d.zaman, d.id`,
    [[...makineIdleri], baslangic, bitis, olay],
  );
}

// Üretim panosu (4714): pencereyle kesişen plansız duruşlar, süreyle değil aralıkla (vardiya dışı kısmı çağıran düşer). Neden düzeltilmişse
// düzeltilmiş nedenin türüne bakılır.
export function plansizDurusAraliklari(db: Db, istasyonIdleri: readonly number[], baslangic: string, bitis: string): Promise<{ istasyonId: number; baslangic: string; bitis: string }[]> {
  return db.sorgu(
    `SELECT d.istasyon_id AS "istasyonId", ${ISO('GREATEST(d.zaman, $2::timestamptz)')} AS baslangic, ${ISO('LEAST(d.son, $3::timestamptz)')} AS bitis
       FROM (SELECT o.istasyon_id, o.id, o.durus_nedeni_id, o.zaman, ${DURUS_SONU} AS son
               FROM uretim_olayi_gecerli o
              WHERE o.olay = 'durdur' AND o.istasyon_id = ANY($1::int[]) AND o.zaman < $3::timestamptz AND ${PAYDA_SAYILMAYAN}
             ${ayriDuruslar('h.istasyon_id = ANY($1::int[]) AND h.baslangic < $3::timestamptz')}) d
       LEFT JOIN durus_nedeni dn ON dn.id = d.durus_nedeni_id
      WHERE d.son > $2::timestamptz AND dn.kategori IS DISTINCT FROM 'planli'
      ORDER BY d.zaman, d.id`,
    [[...istasyonIdleri], baslangic, bitis],
  );
}

// Emrin sıradaki işinin çalışmaya son geçişi: son başlatma ya da duraklatma/duruş sonrası son devam. Emir şu an duruyor olsa da
// döner; çalışıp çalışmadığı son olaydan okunur.
export function calismayaGecisAnlari(db: Db, emirIdleri: readonly number[]): Promise<{ emirId: number; an: string }[]> {
  return db.sorgu(
    `SELECT g.emir_id AS "emirId", ${ISO('max(g.zaman)')} AS an
       FROM (SELECT k.emir_id, k.zaman FROM uretim_kaydi k
              WHERE k.emir_id = ANY($1::int[]) AND k.olay = 'baslat' AND k.is_emri_id IS NOT DISTINCT FROM ${TERMINAL_IS_EMRI('k.emir_id')}
             UNION ALL
             SELECT o.emir_id, o.zaman FROM uretim_olayi o
              WHERE o.emir_id = ANY($1::int[]) AND o.olay = 'devam' AND o.is_emri_id IS NOT DISTINCT FROM ${TERMINAL_IS_EMRI('o.emir_id')}) g
      GROUP BY g.emir_id`,
    [[...emirIdleri]],
  );
}

// Örnek veri "yüklü mü" sorusu: ürünün arşiv dahil emir sayısı.
export async function malzemeninEmirSayisi(db: Db, malzemeNo: number): Promise<number> {
  return (await db.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emri WHERE malzeme_no = $1', [malzemeNo]))?.n ?? 0;
}

export interface KullanimSatiri {
  id: number;
  emirId: number;
  emirNo: string;
  isEmriId: number | null;
  istasyonId: number;
  // null: makinesiz işin tuttuğu istasyon yeri.
  makineId: number | null;
  kisiId: number;
  baslama: string;
}

const KULLANIM = `k.id, k.emir_id AS "emirId", e.emir_no AS "emirNo", k.is_emri_id AS "isEmriId", k.istasyon_id AS "istasyonId",
  k.makine_id AS "makineId", k.kisi_id AS "kisiId", ${ISO('k.baslama')} AS baslama`;

// Yerin açık kullanımları: makineler verilirse o makineler, verilmezse istasyonun makinesiz yeri. `kilit` verilirse satırlar
// kilitlenir (devralma aynı satırı iki kez kapatmasın).
export function acikKullanimlar(db: Db, istasyonId: number, makineIdleri: readonly number[], kilit = false): Promise<KullanimSatiri[]> {
  const makineli = makineIdleri.length > 0;
  return db.sorgu<KullanimSatiri>(
    `SELECT ${KULLANIM} FROM uretim_emirleri_makine_kullanimi k JOIN uretim_emri e ON e.id = k.emir_id
      WHERE ${makineli ? 'k.makine_id = ANY($1::int[])' : 'k.istasyon_id = $1 AND k.makine_id IS NULL AND NOT k.havuz'} AND k.bitis IS NULL
      ORDER BY k.makine_id${kilit ? ' FOR UPDATE OF k' : ''}`,
    [makineli ? [...makineIdleri] : istasyonId],
  );
}

// 4274: elle girişte yerin [bas, bit) aralığıyla kesişen başka kullanımları; açık kullanım şimdiye kadar sürüyor sayılır.
export function araliktakiKullanimlar(db: Db, istasyonId: number, makineIdleri: readonly number[], bas: string, bit: string): Promise<KullanimSatiri[]> {
  const makineli = makineIdleri.length > 0;
  return db.sorgu<KullanimSatiri>(
    `SELECT ${KULLANIM} FROM uretim_emirleri_makine_kullanimi k JOIN uretim_emri e ON e.id = k.emir_id
      WHERE ${makineli ? 'k.makine_id = ANY($1::int[])' : 'k.istasyon_id = $1 AND k.makine_id IS NULL AND NOT k.havuz'}
        AND k.baslama < $3::timestamptz AND COALESCE(k.bitis, now()) > $2::timestamptz
        -- 4401 D2: sıfır süreli kullanım (nötrlenen girişinki) yeri doldurmaz.
        AND (k.bitis IS NULL OR k.bitis > k.baslama)
      ORDER BY k.baslama, k.id`,
    [makineli ? [...makineIdleri] : istasyonId, bas, bit],
  );
}

// 4274: elle aralık denetimi ile yazma arasında aynı yere ikinci elle giriş girmesin; kilit işlem sonunda bırakılır, sıra kimlikle.
export async function yeriKilitle(db: Db, istasyonId: number, makineIdleri: readonly number[]): Promise<void> {
  if (makineIdleri.length === 0) { await islemKilidiAl(db, 'uretim-emirleri.elle-istasyon', istasyonId); return; }
  for (const m of [...makineIdleri].sort((a, b) => a - b)) await islemKilidiAl(db, 'uretim-emirleri.elle-makine', m);
}

// Çalışan iş emirlerinin açık kullanımdaki makineleri, açılış sırasıyla (plan çalışan işi fiili makinede gösterir, 393 d).
export function acikMakineleriGetir(db: Db, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; makineId: number }[]> {
  if (isEmriIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<{ isEmriId: number; makineId: number }>(
    `SELECT is_emri_id AS "isEmriId", makine_id AS "makineId" FROM uretim_emirleri_makine_kullanimi
      WHERE is_emri_id = ANY($1::int[]) AND makine_id IS NOT NULL AND bitis IS NULL ORDER BY baslama, id`,
    [[...isEmriIdleri]],
  );
}

// İş emri başına kullanımlarda geçen farklı makineler (rota terminal ölçümünün makinesi, 4493); makinesiz (havuz) kullanım sayılmaz.
export function isEmriMakineleriGetir(db: Db, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; makineId: number }[]> {
  if (isEmriIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<{ isEmriId: number; makineId: number }>(
    `SELECT DISTINCT is_emri_id AS "isEmriId", makine_id AS "makineId" FROM uretim_emirleri_makine_kullanimi
      WHERE is_emri_id = ANY($1::int[]) AND makine_id IS NOT NULL ORDER BY 1, 2`,
    [[...isEmriIdleri]],
  );
}

export function kullanimBul(db: Db, id: number): Promise<KullanimSatiri | null> {
  return db.tek<KullanimSatiri>(
    `SELECT ${KULLANIM} FROM uretim_emirleri_makine_kullanimi k JOIN uretim_emri e ON e.id = k.emir_id
      WHERE k.id = $1 AND k.bitis IS NULL FOR UPDATE OF k`,
    [id],
  );
}

export async function emrinAcikKullanimSayisi(db: Db, emirId: number, isEmriId: number | null = null): Promise<number> {
  const satir = await db.tek<{ n: number }>(
    'SELECT count(*)::int AS n FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1 AND bitis IS NULL AND ($2::int IS NULL OR is_emri_id = $2)',
    [emirId, isEmriId],
  );
  return satir?.n ?? 0;
}

// havuz: insanlı istasyondaki makinesiz kullanım istasyonu kilitlemez (1891); dizin yalnız havuz olmayan makinesiz yeri tekil tutar.
// kapanis (4274 elle giriş): geçmiş aralık kapalı yazılır; açık kullanımın tekil dizinine (makinede/istasyonda tek) girmez.
export function kullanimAc(
  db: Db, emirId: number, isEmriId: number | null, istasyonId: number, makineId: number | null, kisiId: number, an: string, havuz = false,
  kapanis: string | null = null,
): Promise<unknown> {
  return db.sorgu(
    `INSERT INTO uretim_emirleri_makine_kullanimi (emir_id, is_emri_id, istasyon_id, makine_id, kisi_id, baslama, havuz, bitis, kapatan_id)
     VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7, $8::timestamptz, CASE WHEN $8::timestamptz IS NULL THEN NULL ELSE $5::int END)`,
    [emirId, isEmriId, istasyonId, makineId, kisiId, an, havuz, kapanis],
  );
}

// Adım verilirse yalnız o adımın kullanımları kapanır: emrin öteki adımı kendi makinesinde sürer (639, 642). Adımsız eski satır her
// kapanışta kapanır (eski kural).
export function emrinKullanimlariniKapat(db: Db, emirId: number, kapatanId: number, an: string, isEmriId: number | null = null): Promise<unknown> {
  return db.sorgu(
    `UPDATE uretim_emirleri_makine_kullanimi SET bitis = GREATEST($3::timestamptz, baslama), kapatan_id = $2
      WHERE emir_id = $1 AND bitis IS NULL AND ($4::int IS NULL OR is_emri_id = $4 OR is_emri_id IS NULL)`,
    [emirId, kapatanId, an, isEmriId],
  );
}

export function kullanimKapat(db: Db, id: number, kapatanId: number, an: string): Promise<unknown> {
  return db.sorgu(
    `UPDATE uretim_emirleri_makine_kullanimi SET bitis = GREATEST($3::timestamptz, baslama), kapatan_id = $2 WHERE id = $1 AND bitis IS NULL`,
    [id, kapatanId, an],
  );
}

// 4851: adımın açık makine kullanımları, kimliğiyle.
export const adiminAcikKullanimlari = (db: Db, isEmriId: number): Promise<{ id: number; makineId: number | null; kisiId: number }[]> =>
  db.sorgu('SELECT id, makine_id AS "makineId", kisi_id AS "kisiId" FROM uretim_emirleri_makine_kullanimi WHERE is_emri_id = $1 AND bitis IS NULL ORDER BY id', [isEmriId]);

// 4851: makinelerin, adımı son olarak SmartES'in başlattığı açık kullanımları.
// 4851: SmartES'in başlattığı adımların hiçbir makinede açık olmadığı aralıklar: bir kullanımın bitişinden sonrakinin başlamasına, son kullanımdan
// sonra bitiş boş. Makine kullanımı hiç açılmamış adım gelmez (makinesiz ya da eşlenmemiş makine).
export function tezgahsizAraliklarGetir(db: Db, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; bas: string; bitis: string | null }[]> {
  if (isEmriIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT x."isEmriId", ${ISO('x.bas')} AS bas, ${NULLU_ISO('x.sonraki')} AS bitis
       FROM (SELECT k.is_emri_id AS "isEmriId", max(COALESCE(k.bitis, 'infinity')) OVER (PARTITION BY k.is_emri_id ORDER BY k.baslama, k.id) AS bas,
                    lead(k.baslama) OVER (PARTITION BY k.is_emri_id ORDER BY k.baslama, k.id) AS sonraki
               FROM uretim_emirleri_makine_kullanimi k
              WHERE k.is_emri_id = ANY($1::int[]) AND k.makine_id IS NOT NULL
                AND (SELECT u.baslatan_kaynak FROM uretim_kaydi u WHERE u.is_emri_id = k.is_emri_id AND u.olay = 'baslat'
                      ORDER BY u.zaman DESC, u.id DESC LIMIT 1) = 'smartes') x
      WHERE x.bas < 'infinity' AND (x.sonraki IS NULL OR x.sonraki > x.bas) ORDER BY x."isEmriId", x.bas`,
    [[...isEmriIdleri]],
  );
}

export interface SmartesKullanimi { emirId: number; isEmriId: number; makineId: number; kisiId: number; baslama: Date }
export function smartesKullanimlari(db: Db, makineIdleri: readonly number[]): Promise<SmartesKullanimi[]> {
  if (makineIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<SmartesKullanimi>(
    `SELECT k.emir_id AS "emirId", k.is_emri_id AS "isEmriId", k.makine_id AS "makineId", k.kisi_id AS "kisiId", k.baslama
       FROM uretim_emirleri_makine_kullanimi k
       JOIN LATERAL (SELECT ${CALISMA_SAHIBI('u')} AS sahip FROM uretim_kaydi u WHERE u.is_emri_id = k.is_emri_id AND u.olay = 'baslat'
                      ORDER BY u.zaman DESC, u.id DESC LIMIT 1) b ON b.sahip = 'smartes'
      WHERE k.makine_id = ANY($1::int[]) AND k.bitis IS NULL ORDER BY k.emir_id, k.id`,
    [[...makineIdleri]],
  );
}

// 4851 D6: boş makinelere dönebilecek SmartES işleri: SmartES'in başlattığı, süren (duruşta olmayan) ve bu makineden ayrılmış adımlar.
// sonKapanis: makinenin boşaldığı an. Makineyi son bırakan terminal işi bitmemiş ve başka makinede de çalışmıyorsa (mola, duruş) makine
// boş sayılmaz: iş kaldığı yerden sürecektir.
export interface DonebilecekIs { emirId: number; isEmriId: number; makineId: number; istasyonId: number; kisiId: number; sonKapanis: Date }
export function donebilecekIsler(db: Db, makineIdleri: readonly number[]): Promise<DonebilecekIs[]> {
  if (makineIdleri.length === 0) return Promise.resolve([]);
  const sahip = (adim: string) => `(SELECT ${CALISMA_SAHIBI('u')} FROM uretim_kaydi u WHERE u.is_emri_id = ${adim} AND u.olay = 'baslat' ORDER BY u.zaman DESC, u.id DESC LIMIT 1)`;
  return db.sorgu<DonebilecekIs>(
    `SELECT k.emir_id AS "emirId", k.is_emri_id AS "isEmriId", m.id AS "makineId", k.istasyon_id AS "istasyonId", k.kisi_id AS "kisiId", b.bitis AS "sonKapanis"
       FROM unnest($1::int[]) m (id)
       JOIN LATERAL (SELECT x.is_emri_id, x.bitis FROM uretim_emirleri_makine_kullanimi x WHERE x.makine_id = m.id
                      ORDER BY COALESCE(x.bitis, 'infinity') DESC, x.id DESC LIMIT 1) b ON b.bitis IS NOT NULL
       JOIN LATERAL (SELECT DISTINCT ON (x.is_emri_id) x.emir_id, x.is_emri_id, x.istasyon_id, x.kisi_id
                       FROM uretim_emirleri_makine_kullanimi x JOIN uretim_emirleri_is_emri i ON i.id = x.is_emri_id AND i.durum = 'calisiyor'
                      WHERE x.makine_id = m.id ORDER BY x.is_emri_id, x.id DESC) k ON ${sahip('k.is_emri_id')} = 'smartes'
      WHERE COALESCE((SELECT o.olay FROM uretim_olayi o WHERE o.is_emri_id = k.is_emri_id AND o.olay <> 'ayar' ORDER BY o.zaman DESC, o.id DESC LIMIT 1), 'devam') = 'devam'
        AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_is_emri s WHERE s.id = b.is_emri_id AND s.durum = 'calisiyor' AND ${sahip('s.id')} IS DISTINCT FROM 'smartes'
                           AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_makine_kullanimi y WHERE y.is_emri_id = s.id AND y.bitis IS NULL))
      ORDER BY k.emir_id, k.is_emri_id`,
    [[...makineIdleri]],
  );
}

// 4851: adım bu makineden ayrılmış (kullanımı kapanmış) mı.
export async function makinedenAyrilmisMi(db: Db, isEmriId: number, makineId: number): Promise<boolean> {
  const r = await db.tek<{ var: boolean }>(
    'SELECT EXISTS (SELECT 1 FROM uretim_emirleri_makine_kullanimi WHERE is_emri_id = $1 AND makine_id = $2 AND bitis IS NOT NULL) AS var', [isEmriId, makineId]);
  return r?.var === true;
}

// 4851 D4: verilen aralıkta makinede çalışmış, SmartES'in başlatmadığı başka adım (en son başlayan); yoksa null. Uçta bitişen iş kesişmez.
export async function araliktakiTerminalIsi(db: Db, g: { isEmriId: number; makineId: number; bas: Date; bit: Date }): Promise<number | null> {
  const r = await db.tek<{ id: number }>(
    `SELECT x.is_emri_id AS id FROM uretim_emirleri_makine_kullanimi x
      WHERE x.makine_id = $2 AND x.is_emri_id <> $1 AND x.baslama < $4 AND COALESCE(x.bitis, 'infinity') > $3
        AND (SELECT ${CALISMA_SAHIBI('u', 'x.baslama')} FROM uretim_kaydi u WHERE u.is_emri_id = x.is_emri_id AND u.olay = 'baslat' AND u.zaman <= x.baslama
              ORDER BY u.zaman DESC, u.id DESC LIMIT 1) IS DISTINCT FROM 'smartes'
      ORDER BY x.baslama DESC, x.id DESC LIMIT 1`,
    [g.isEmriId, g.makineId, g.bas, g.bit]);
  return r?.id ?? null;
}

// Devamda iş, son kapanan makinelerinde sürer: aynı anda kapanan (son duraklatma ya da durdurmanın kapattığı) satırlar.
export async function sonKapananMakineler(db: Db, emirId: number, isEmriId: number | null): Promise<number[]> {
  const satirlar = await db.sorgu<{ makineId: number }>(
    `SELECT k.makine_id AS "makineId" FROM uretim_emirleri_makine_kullanimi k
      WHERE k.emir_id = $1 AND k.is_emri_id IS NOT DISTINCT FROM $2 AND k.makine_id IS NOT NULL AND k.bitis = (
        SELECT max(bitis) FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1 AND is_emri_id IS NOT DISTINCT FROM $2)
      ORDER BY k.makine_id`,
    [emirId, isEmriId],
  );
  return satirlar.map((s) => s.makineId);
}

// Adımların açık, yoksa son kapanan çalışmasının makineleri (sonKapananMakineler ile aynı tanım, toplu okuma); makinesiz çalışma satır vermez.
export interface CalisilanMakine { isEmriId: number; makineId: number; acik: boolean }
export function calisilanMakineleriGetir(db: Db, isEmriIdleri: readonly number[]): Promise<CalisilanMakine[]> {
  return db.sorgu<CalisilanMakine>(
    `SELECT DISTINCT k.is_emri_id AS "isEmriId", k.makine_id AS "makineId", k.bitis IS NULL AS acik
       FROM uretim_emirleri_makine_kullanimi k
       JOIN (SELECT is_emri_id, max(COALESCE(bitis, 'infinity')) AS son FROM uretim_emirleri_makine_kullanimi
              WHERE is_emri_id = ANY($1::int[]) GROUP BY is_emri_id) s
         ON s.is_emri_id = k.is_emri_id AND COALESCE(k.bitis, 'infinity') = s.son
      WHERE k.makine_id IS NOT NULL ORDER BY 1, 2`,
    [[...isEmriIdleri]],
  );
}

export interface KatilimSatiri {
  id: number;
  kisiId: number;
  isEmriId: number | null;
  giris: string;
  cikis: string | null;
  kapanis: KatilimKapanisi | null;
}

const KATILIM = `k.id, k.kisi_id AS "kisiId", k.is_emri_id AS "isEmriId", ${ISO('k.giris')} AS giris, ${NULLU_ISO('k.cikis')} AS cikis, k.kapanis`;

export function katilimlarGetir(db: Db, emirId: number): Promise<KatilimSatiri[]> {
  return db.sorgu<KatilimSatiri>(`SELECT ${KATILIM} FROM uretim_emirleri_katilim k WHERE k.emir_id = $1 ORDER BY k.giris, k.id`, [emirId]);
}

// Kişinin bu emirdeki (adım verilirse o adımdaki) son aralığı (açık ya da kapalı), kilitli.
export function sonKatilim(db: Db, emirId: number, kisiId: number, isEmriId: number | null = null): Promise<KatilimSatiri | null> {
  return db.tek<KatilimSatiri>(
    `SELECT ${KATILIM} FROM uretim_emirleri_katilim k WHERE k.emir_id = $1 AND k.kisi_id = $2 AND ($3::int IS NULL OR k.is_emri_id = $3)
      ORDER BY k.giris DESC, k.id DESC LIMIT 1 FOR UPDATE`,
    [emirId, kisiId, isEmriId],
  );
}

export function katilimAc(db: Db, emirId: number, isEmriId: number | null, kisiId: number, istasyonId: number, an: string): Promise<unknown> {
  return db.sorgu(
    `INSERT INTO uretim_emirleri_katilim (emir_id, is_emri_id, kisi_id, istasyon_id, giris) VALUES ($1, $2, $3, $4, $5::timestamptz)`,
    [emirId, isEmriId, kisiId, istasyonId, an],
  );
}

export async function adimdaAcikKatilimVar(db: Db, isEmriId: number, kisiId: number): Promise<boolean> {
  return (await db.tek<{ var: boolean }>(
    'SELECT EXISTS (SELECT 1 FROM uretim_emirleri_katilim WHERE is_emri_id = $1 AND kisi_id = $2 AND cikis IS NULL) AS var', [isEmriId, kisiId]))?.var ?? false;
}

// Kişinin emrin çalışan adımında (iş emirsiz emirde emrin kendisinde) başlatma ya da katılma aralığı var mı; aralık kapanmış olabilir.
export async function adimaKatildiMi(db: Db, emirId: number, kisiId: number, isEmriId: number | null = null): Promise<boolean> {
  const satir = await db.tek<{ var: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM uretim_emirleri_katilim k
        WHERE k.emir_id = $1 AND k.kisi_id = $2
          AND (k.is_emri_id IN (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'calisiyor' AND ($3::int IS NULL OR id = $3))
               OR (k.is_emri_id IS NULL AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)))
     ) AS var`,
    [emirId, kisiId, isEmriId],
  );
  return satir?.var === true;
}

export function katilimKapat(db: Db, id: number, kapanis: KatilimKapanisi, an: string): Promise<unknown> {
  return db.sorgu(
    'UPDATE uretim_emirleri_katilim SET cikis = GREATEST($3::timestamptz, giris), kapanis = $2 WHERE id = $1 AND cikis IS NULL', [id, kapanis, an],
  );
}

// Duraklatılmış aralık kişi ayrılınca ayrılmış sayılır; yeni aralık açılmaz.
// 4275: elle girişin açtığı katılım girişin aralığıyla (saatsiz girişte sıfır süreyle) kapanır; kişinin terminaldeki katılımı açık kalır
// çünkü elle giriş yalnız başlamamış adımı başlatırken katılım açar (adım başına kişinin tek açık katılımı vardır). Duraklatılmış kapanır:
// operatör terminalde kendi çalışmasına döner gibi katılır (ekip denetimine girmez).
export function elleKatiliminiKapat(db: Db, isEmriId: number, kisiId: number, giris: string, an: string): Promise<unknown> {
  return db.sorgu(
    `UPDATE uretim_emirleri_katilim SET cikis = GREATEST($4::timestamptz, giris), kapanis = 'duraklat'
      WHERE is_emri_id = $1 AND kisi_id = $2 AND giris = $3::timestamptz AND cikis IS NULL`,
    [isEmriId, kisiId, giris, an],
  );
}

// 4275 risk 1: elle giriş adımı kendiliğinden bitirmeden önce adımda başkasının açık çalışması (katılım ya da kullanım) var mı.
export async function adimdaAcikCalismaVarMi(db: Db, isEmriId: number): Promise<boolean> {
  const r = await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM uretim_emirleri_katilim WHERE is_emri_id = $1 AND cikis IS NULL)
         OR EXISTS (SELECT 1 FROM uretim_emirleri_makine_kullanimi WHERE is_emri_id = $1 AND bitis IS NULL) AS var`,
    [isEmriId],
  );
  return r?.var === true;
}

export function katilimAyrildi(db: Db, id: number): Promise<unknown> {
  return db.sorgu("UPDATE uretim_emirleri_katilim SET kapanis = 'ayril' WHERE id = $1 AND kapanis = 'duraklat'", [id]);
}

export function emrinKatilimlariniKapat(db: Db, emirId: number, an: string, isEmriId: number | null = null): Promise<unknown> {
  return db.sorgu(
    `UPDATE uretim_emirleri_katilim SET cikis = GREATEST($2::timestamptz, giris), kapanis = 'emir'
      WHERE emir_id = $1 AND cikis IS NULL AND ($3::int IS NULL OR is_emri_id = $3 OR is_emri_id IS NULL)`,
    [emirId, an, isEmriId],
  );
}

// 4401 D2: elle girişin yazdığı kapalı kullanımlar (aynı emir, adım, kişi ve aralık). Nötrlenen girişin süresi sıfırlanır: makine süresi
// ve OEE düzeltilen kayıtla ikinci kez sayılmaz; satır silinmez (bitiş başlamaya çekilir, kapatan düzelten kişidir).
export function girisKullanimlari(db: Db, emirId: number, isEmriId: number, kisiId: number, bas: string, bit: string): Promise<{ id: number }[]> {
  return db.sorgu<{ id: number }>(
    `SELECT id FROM uretim_emirleri_makine_kullanimi
      WHERE emir_id = $1 AND is_emri_id = $2 AND kisi_id = $3 AND baslama = $4::timestamptz AND bitis = $5::timestamptz ORDER BY id FOR UPDATE`,
    [emirId, isEmriId, kisiId, bas, bit],
  );
}
export function kullanimlariSifirla(db: Db, idler: readonly number[], kapatanId: number): Promise<unknown> {
  if (idler.length === 0) return Promise.resolve();
  return db.sorgu('UPDATE uretim_emirleri_makine_kullanimi SET bitis = baslama, kapatan_id = $2 WHERE id = ANY($1::int[])', [[...idler], kapatanId]);
}
