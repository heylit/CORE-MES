import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { UretimAkisiImleci, UretimAkisiPenceresi } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { gidenKosulu } from '../sorgular.ts';

// 4248 G4: Üretim akışının SmartES satırları: CORE'a yazılmamış ya da duruş nedeni eşlenmeden yazılmış hareketler. Yazılan hareket akışta
// zaten Üretim satırıdır; burada yalnız kişinin bakması gerekenler. Hata metni dönmez: CORE komutunun ham iletisidir (kısıt ve tablo adı
// taşıyabilir); akış sabit metin gösterir (Risk G4 madde 1). İş emri SmartES numarasından giden kutusuyla bulunur (bulunamazsa boş).
export interface SmartesAkisSatiri extends UretimAkisiImleci {
  smartesId: number;
  sira: number;
  tur: string;
  durum: 'bekliyor' | 'kisi-bekliyor' | 'yazildi' | 'hata' | 'inceleme';
  durusEslenmemis: boolean;
  aktiviteAdi: string | null;
  smartesKullanici: string | null;
  kisiId: number | null;
  isEmriId: number | null;
  isEmriNo: string | null;
  makineKodu: string | null;
  zaman: string;
}

// 4276: üretim akışı kolu: pencere ($1 bas dahil, $2 bit hariç), imleçten sonrası ($3 an, $4 kimlik), en yeni $5 satır; sıra kolda ve
// birleşimde aynı (an, kimlik metni bayt sırasıyla, azalan). Kalıp uretim-emirleri AKIS_KOLU ile aynıdır (akış parti testleri ikisini de sınar).
// $6 emir kapsamıdır (5425): kayıt emri değil adımı bildiği için emrin adımlarıyla süzülür; adımsız emirde satır gelmez.
const AKIS_KOLU = (an: string, kimlik: string): string =>
  `${an} IS NOT NULL AND ($6::int[] IS NULL OR g.is_emri_id = ANY($6::int[])) AND ($1::timestamptz IS NULL OR ${an} >= $1::timestamptz) AND ($2::timestamptz IS NULL OR ${an} < $2::timestamptz)
   AND ($3::timestamptz IS NULL OR ${an} < $3::timestamptz OR (${an} = $3::timestamptz AND (${kimlik}) COLLATE "C" < $4::text))
   ORDER BY ${an} DESC, (${kimlik}) COLLATE "C" DESC LIMIT $5`;
const AKIS_IMLEC_ANI = (an: string): string => `to_char(${an} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const akisParametreleri = (p: UretimAkisiPenceresi): unknown[] => [p.bas, p.bit, p.imlec?.an ?? null, p.imlec?.id ?? null, p.sinir, p.emir == null ? null : [...p.emir.isEmriIdleri]];
// Hareketin kimliği (smartes_id, sira) metindir; sira sabit genişlikte (sözlük sırası sayı sırası).
const KIMLIK = "h.smartes_id::text || ':' || lpad(h.sira::text, 10, '0')";

export function uretimAkisiHareketleri(db: Db, p: UretimAkisiPenceresi): Promise<SmartesAkisSatiri[]> {
  return db.sorgu<SmartesAkisSatiri>(
    `SELECT h.smartes_id::float8 AS "smartesId", h.sira, h.tur, h.durum, h.durus_eslenmemis AS "durusEslenmemis",
            h.aktivite_adi AS "aktiviteAdi", coalesce(h.smartes_kullanici_adi, h.smartes_kullanici) AS "smartesKullanici", h.kisi_id AS "kisiId",
            g.is_emri_id AS "isEmriId", d.is_emri_no AS "isEmriNo", d.makine_kodu AS "makineKodu", ${zamanMetni('h.an')} AS zaman,
            ${AKIS_IMLEC_ANI('h.an')} AS "imlecAni", ${KIMLIK} AS "imlecId"
       FROM smartes_hareket h
       JOIN smartes_is_emri_durumu d USING (smartes_id)
       LEFT JOIN LATERAL (SELECT x.is_emri_id FROM smartes_giden x WHERE ${gidenKosulu('d.is_emri_no', 'd.operasyon_kodu')} ORDER BY x.is_emri_id LIMIT 1) g ON true
      WHERE (h.durum NOT IN ('yazildi', 'kapandi') OR h.durus_eslenmemis) AND ${AKIS_KOLU('h.an', KIMLIK)}`,
    akisParametreleri(p),
  );
}

// 4277 D4: yazılamayan doğrudan sayım ve fire (CORE reddi, kişi ya da fire eşlemesi bekleyen); yazılan sayım akışta zaten Üretim satırıdır.
// An: sağlamda farkın okunduğu an, firede red kaydının zamanı (LOG_DATETIME). Ham hata yalnız türü tanımak için döner, akışa çıkmaz.
export interface SmartesSayimAkisSatiri extends UretimAkisiImleci {
  id: number;
  tur: string;
  adet: number;
  durum: string;
  bekleme: string | null;
  hata: string | null;
  smartesKullanici: string | null;
  fireAdi: string | null;
  isEmriId: number | null;
  makineKodu: string | null;
  zaman: string;
}

const SAYIM_ANI = 'CASE WHEN o.red_id IS NULL THEN o.olusma ELSE coalesce(r.zaman, o.olusma) END';
const SAYIM_KIMLIGI = "lpad(o.id::text, 12, '0')";

export function uretimAkisiSayimlari(db: Db, p: UretimAkisiPenceresi): Promise<SmartesSayimAkisSatiri[]> {
  return db.sorgu<SmartesSayimAkisSatiri>(
    `SELECT o.id::int AS id, o.tur, o.adet, o.durum, o.bekleme, o.hata, coalesce(o.smartes_kullanici_adi, o.smartes_kullanici) AS "smartesKullanici",
            coalesce(r.neden, r.neden_kodu) AS "fireAdi", g.is_emri_id AS "isEmriId", coalesce(d.makine_kodu, r.makine_kodu) AS "makineKodu",
            ${zamanMetni(SAYIM_ANI)} AS zaman, ${AKIS_IMLEC_ANI(SAYIM_ANI)} AS "imlecAni", ${SAYIM_KIMLIGI} AS "imlecId"
       FROM smartes_adet_onayi o
       LEFT JOIN smartes_is_emri_durumu d ON d.smartes_id = o.smartes_id
       LEFT JOIN smartes_red r ON r.smartes_id = o.red_id
       LEFT JOIN LATERAL (SELECT CASE WHEN count(*) = 1 THEN min(x.is_emri_id) END AS is_emri_id FROM smartes_giden x
                           WHERE ${gidenKosulu('coalesce(d.is_emri_no, r.is_emri_no)', 'd.operasyon_kodu')}) g ON true
      WHERE o.dogrudan AND (o.durum = 'hata' OR o.bekleme IN ('kisi-eslenmedi', 'fire-eslenmedi'))
        AND ${AKIS_KOLU(SAYIM_ANI, SAYIM_KIMLIGI)}`,
    akisParametreleri(p),
  );
}

// 4676: ayardaki yedek kişiyle yazılmış sayımların SmartES kullanıcı adı (onay kimliği -> ad; adı gelmeyen kullanıcı null). Yazılan sayım
// akışta Üretim satırıdır ve onay kimliğini kaynak kimliği olarak taşır.
export async function yedekliSayimlar(db: Db, onayKimlikleri: readonly number[]): Promise<Map<number, string | null>> {
  if (onayKimlikleri.length === 0) return new Map();
  const r = await db.sorgu<{ id: number; ad: string | null }>(
    `SELECT id::int AS id, coalesce(smartes_kullanici_adi, smartes_kullanici) AS ad FROM smartes_adet_onayi
      WHERE yedek_kisi AND id = ANY($1::int[])`, [onayKimlikleri]);
  return new Map(r.map((x) => [x.id, x.ad]));
}

// 4676: yedek kişiyle yazılmış hareketler. CORE defteri hareketin SmartES kimliğini taşımaz; akış satırı iş emri, tür ve anla bulunur (aynı
// adımda aynı türden iki hareket aynı anda olamaz).
export interface YedekliHareket { isEmriId: number; tur: string; an: Date; ad: string | null }
export function yedekliHareketler(db: Db, isEmriIdleri: readonly number[], anlar: readonly string[]): Promise<YedekliHareket[]> {
  if (isEmriIdleri.length === 0 || anlar.length === 0) return Promise.resolve([]);
  return db.sorgu<YedekliHareket>(
    `SELECT h.is_emri_id AS "isEmriId", h.tur, h.an, coalesce(h.smartes_kullanici_adi, h.smartes_kullanici) AS ad
       FROM smartes_hareket h
      WHERE h.yedek_kisi AND h.an = ANY($2::timestamptz[]) AND h.is_emri_id = ANY($1::int[])`,
    [isEmriIdleri, anlar],
  );
}
