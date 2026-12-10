import type { Db } from '#cekirdek/db.ts';

// 4319: gecikme tablosu (göç bildirim_gecikme). Satır kademeli takipteki (kaynak, kayıt) ile eşleşir; iş kapanınca silinmez.

const ZAMAN = (s: string): string => `to_char(${s} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

export interface GecikmeSatiri {
  kaynak: string; kayit: string; no: string; baslik: string; son_gun: string | null; kok_neden: string | null; aciklama: string; acildi: string;
  kapandi: string | null; kapanis_nedeni: string | null; surum: number; degistiren_id: number | null; degisti: string | null;
}
const GECIKME = `kaynak, kayit, no, baslik, to_char(son_gun, 'YYYY-MM-DD') AS son_gun, kok_neden, aciklama, ${ZAMAN('acildi')} AS acildi,
  ${ZAMAN('kapandi')} AS kapandi, kapanis_nedeni, surum, degistiren_id, ${ZAMAN('degisti')} AS degisti`;

export function gecikme(db: Db, kaynak: string, kayit: string): Promise<GecikmeSatiri | null> {
  return db.tek<GecikmeSatiri>(`SELECT ${GECIKME} FROM bildirim_gecikme WHERE kaynak = $1 AND kayit = $2`, [kaynak, kayit]);
}

export interface AksiyonSatiri {
  id: number; metin: string; sorumlu_id: number; hedef: string | null; yapildi: string | null; yazan_id: number; yazildi: string; surum: number;
}
export function aksiyonlar(db: Db, kaynak: string, kayit: string): Promise<AksiyonSatiri[]> {
  return db.sorgu<AksiyonSatiri>(
    `SELECT id, metin, sorumlu_id, to_char(hedef, 'YYYY-MM-DD') AS hedef, ${ZAMAN('yapildi')} AS yapildi, yazan_id, ${ZAMAN('yazildi')} AS yazildi, surum
       FROM bildirim_gecikme_aksiyonu WHERE kaynak = $1 AND kayit = $2 ORDER BY id`,
    [kaynak, kayit],
  );
}

export interface TakipBilgisi { no: string; baslik: string; son_gun: string | null; kademe: number; gecikme_gun: number | null; yapanlar: number[]; ustler: number[] }
export function takip(db: Db, kaynak: string, kayit: string): Promise<TakipBilgisi | null> {
  return db.tek<TakipBilgisi>(
    `SELECT no, baslik, to_char(son_gun, 'YYYY-MM-DD') AS son_gun, kademe, gecikme_gun, yapanlar, ustler
       FROM bildirim_kademe_takip WHERE kaynak = $1 AND kayit = $2`,
    [kaynak, kayit],
  );
}

// Tablo satırlarının özeti: kök neden, son açık aksiyon ve açık aksiyon sayısı.
export interface OzetSatiri { kaynak: string; kayit: string; kok_neden: string | null; metin: string | null; sorumlu_id: number | null; hedef: string | null; acik_aksiyon: number }
export function ozetler(db: Db, anahtarlar: readonly { kaynak: string; kayit: string }[]): Promise<OzetSatiri[]> {
  if (anahtarlar.length === 0) return Promise.resolve([]);
  return db.sorgu<OzetSatiri>(
    `SELECT g.kaynak, g.kayit, g.kok_neden, a.metin, a.sorumlu_id, to_char(a.hedef, 'YYYY-MM-DD') AS hedef,
            (SELECT count(*)::int FROM bildirim_gecikme_aksiyonu x WHERE x.kaynak = g.kaynak AND x.kayit = g.kayit AND x.yapildi IS NULL) AS acik_aksiyon
       FROM bildirim_gecikme g
       JOIN unnest($1::text[], $2::text[]) AS k(kaynak, kayit) ON k.kaynak = g.kaynak AND k.kayit = g.kayit
       LEFT JOIN LATERAL (
         SELECT metin, sorumlu_id, hedef FROM bildirim_gecikme_aksiyonu x
          WHERE x.kaynak = g.kaynak AND x.kayit = g.kayit AND x.yapildi IS NULL ORDER BY x.id DESC LIMIT 1
       ) a ON true`,
    [anahtarlar.map((a) => a.kaynak), anahtarlar.map((a) => a.kayit)],
  );
}

// Yazmalar (4319 D2). Kilit sırası her yerde aynıdır (Risk g5): önce takip satırı, sonra gecikme satırı. Kullanıcı yazması takibi
// FOR SHARE, motor takip yazarken ya da silerken satır kilidiyle alır; böylece ikisi birbirini bekler, kilitlenmez.
export async function kilitle(db: Db, kaynak: string, kayit: string): Promise<{ surum: number; kapandi: string | null } | null> {
  return db.tek<{ surum: number; kapandi: string | null }>(
    `SELECT surum, ${ZAMAN('kapandi')} AS kapandi FROM bildirim_gecikme WHERE kaynak = $1 AND kayit = $2 FOR UPDATE`, [kaynak, kayit]);
}
export async function takipKilitle(db: Db, kaynak: string, kayit: string): Promise<TakipBilgisi | null> {
  return db.tek<TakipBilgisi>(
    `SELECT no, baslik, to_char(son_gun, 'YYYY-MM-DD') AS son_gun, kademe, gecikme_gun, yapanlar, ustler
       FROM bildirim_kademe_takip WHERE kaynak = $1 AND kayit = $2 FOR SHARE`,
    [kaynak, kayit],
  );
}
export async function ac(db: Db, kaynak: string, kayit: string, t: { no: string; baslik: string; son_gun: string | null }): Promise<void> {
  await db.sorgu(
    `INSERT INTO bildirim_gecikme (kaynak, kayit, no, baslik, son_gun) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT ON CONSTRAINT bildirim_gecikme_tekil DO NOTHING`,
    [kaynak, kayit, t.no, t.baslik.slice(0, 200), t.son_gun],
  );
}
export async function nedenYaz(db: Db, kaynak: string, kayit: string, kokNeden: string | null, aciklama: string, surum: number, kisiId: number): Promise<boolean> {
  return (await db.sorgu(
    `UPDATE bildirim_gecikme SET kok_neden = $3, aciklama = $4, surum = surum + 1, degistiren_id = $6, degisti = now()
      WHERE kaynak = $1 AND kayit = $2 AND surum = $5 RETURNING 1`,
    [kaynak, kayit, kokNeden, aciklama, surum, kisiId],
  )).length === 1;
}
export async function surumArtir(db: Db, kaynak: string, kayit: string, kisiId: number): Promise<void> {
  await db.sorgu('UPDATE bildirim_gecikme SET surum = surum + 1, degistiren_id = $3, degisti = now() WHERE kaynak = $1 AND kayit = $2', [kaynak, kayit, kisiId]);
}
export async function aksiyonEkle(db: Db, kaynak: string, kayit: string, a: { metin: string; sorumluId: number; hedef: string | null }, kisiId: number): Promise<void> {
  await db.sorgu(
    'INSERT INTO bildirim_gecikme_aksiyonu (kaynak, kayit, metin, sorumlu_id, hedef, yazan_id) VALUES ($1, $2, $3, $4, $5, $6)',
    [kaynak, kayit, a.metin, a.sorumluId, a.hedef, kisiId],
  );
}
export function aksiyonKilitle(db: Db, id: number): Promise<{ kaynak: string; kayit: string; sorumlu_id: number; surum: number } | null> {
  return db.tek('SELECT kaynak, kayit, sorumlu_id, surum FROM bildirim_gecikme_aksiyonu WHERE id = $1 FOR UPDATE', [id]);
}
export async function aksiyonYapildi(db: Db, id: number, yapildi: boolean, surum: number): Promise<boolean> {
  return (await db.sorgu(
    `UPDATE bildirim_gecikme_aksiyonu SET yapildi = CASE WHEN $2 THEN coalesce(yapildi, now()) END, surum = surum + 1
      WHERE id = $1 AND surum = $3 RETURNING 1`,
    [id, yapildi, surum],
  )).length === 1;
}

// Motor (4319 D3): takip Gecikti'ye (K3) ulaşınca satır doğar; kapanmış satır yeniden gecikince açılır (önceki neden ve aksiyon kalır,
// ilk kapanış anı silinir). Açık satırda yalnız takipten kopyalanan bilgi değiştiyse yazılır.
export async function dogur(db: Db, kaynak: string, kayit: string, t: { no: string; baslik: string; son_gun: string | null }, an: Date): Promise<void> {
  await db.sorgu(
    `INSERT INTO bildirim_gecikme (kaynak, kayit, no, baslik, son_gun, acildi) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT ON CONSTRAINT bildirim_gecikme_tekil DO UPDATE
       SET no = EXCLUDED.no, baslik = EXCLUDED.baslik, son_gun = EXCLUDED.son_gun, kapandi = NULL, kapanis_nedeni = NULL,
           surum = bildirim_gecikme.surum + CASE WHEN bildirim_gecikme.kapandi IS NULL THEN 0 ELSE 1 END
       WHERE bildirim_gecikme.kapandi IS NOT NULL
          OR (bildirim_gecikme.no, bildirim_gecikme.baslik, bildirim_gecikme.son_gun) IS DISTINCT FROM (EXCLUDED.no, EXCLUDED.baslik, EXCLUDED.son_gun)`,
    [kaynak, kayit, t.no, t.baslik, t.son_gun, an],
  );
}
// Açık satırları kapatır; kayitlar null ise kaynağın bütün açık satırları (kaynak kapatıldı).
export async function kapat(db: Db, kaynak: string, kayitlar: readonly string[] | null, neden: 'is-bitti' | 'kaynak-kapali' | 'termin-ileri', an: Date): Promise<number> {
  if (kayitlar?.length === 0) return 0;
  const r = await db.sorgu<{ kayit: string }>(
    `UPDATE bildirim_gecikme SET kapandi = $4, kapanis_nedeni = $3, surum = surum + 1
      WHERE kaynak = $1 AND kapandi IS NULL AND ($2::text[] IS NULL OR kayit = ANY($2::text[])) RETURNING kayit`,
    [kaynak, kayitlar, neden, an],
  );
  return r.length;
}

// Başka modüle özet (4318 haftalık rapor, 4324 OTD): verilen anda açık olan gecikme satırları; kaynak süzgeci serviste.
export interface OzetKaydi {
  kaynak: string; kayit: string; no: string; baslik: string; son_gun: string | null; kok_neden: string | null; acildi: string; kapandi: string | null;
  kapanis_nedeni: string | null; yol: string | null; gecikme_gun: number | null;
}
export function anindaAcik(db: Db, kaynaklar: readonly string[], an: Date, kayitlar: readonly string[] | null): Promise<OzetKaydi[]> {
  if (kaynaklar.length === 0 || kayitlar?.length === 0) return Promise.resolve([]);
  return db.sorgu<OzetKaydi>(
    `SELECT g.kaynak, g.kayit, g.no, g.baslik, to_char(g.son_gun, 'YYYY-MM-DD') AS son_gun, g.kok_neden, ${ZAMAN('g.acildi')} AS acildi,
            ${ZAMAN('g.kapandi')} AS kapandi, g.kapanis_nedeni, t.yol, t.gecikme_gun
       FROM bildirim_gecikme g
       LEFT JOIN bildirim_kademe_takip t ON t.kaynak = g.kaynak AND t.kayit = g.kayit
      WHERE g.kaynak = ANY($1::text[]) AND g.acildi <= $2 AND (g.kapandi IS NULL OR g.kapandi > $2)
        AND ($3::text[] IS NULL OR g.kayit = ANY($3::text[]))
      ORDER BY g.son_gun NULLS LAST, g.acildi, g.kaynak, g.kayit`,
    [kaynaklar, an, kayitlar],
  );
}
