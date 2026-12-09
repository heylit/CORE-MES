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
