import type { Db } from '#cekirdek/db.ts';
import type { Dilim, SiralamaIstegi } from '#cekirdek/liste.ts';
import { siralamaSql } from '#cekirdek/liste.ts';
import type { SiralamaTanimi } from '#cekirdek/liste.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { DevreyeFisiTuru, DevreyeLogoFisi, KaliteDurumu, MalzemeFisiTuru } from '#paylasilan/sozlesme/stok.ts';
import { FIS_DEGISTI, HAREKET_BAGLARI, HAREKET_SECIMI, MAL_KABUL_SECIMI, etkinAmbarSql, musterininLotu } from '../ortak/sorgular.ts';
import type { HareketHam, MalKabulHam } from '../depo/sorgular.ts';

// Emir açılınca üç fiş boş açılır (294 c); varsa dokunulmaz.
export const emirFisleriniAc = (db: Db, emirId: number): Promise<unknown[]> => db.sorgu(
  `INSERT INTO stok_malzeme_fisi (tur, uretim_emri_id) VALUES ('sarf', $1), ('uretim_girisi', $1), ('fire', $1)
   ON CONFLICT (uretim_emri_id, tur) WHERE uretim_emri_id IS NOT NULL DO NOTHING RETURNING id`, [emirId]);
// Hareketsiz değişiklik (mamul hurda sayımı üretimden girişin "Hurda" satırını değiştirir): fiş yoksa açılır.
export const emirFisiDegisti = (db: Db, emirId: number, tur: 'sarf' | 'uretim_girisi' | 'fire'): Promise<unknown[]> => db.sorgu(
  `INSERT INTO stok_malzeme_fisi AS f (tur, uretim_emri_id, degisiklik) VALUES ($1, $2, 1)
   ON CONFLICT (uretim_emri_id, tur) WHERE uretim_emri_id IS NOT NULL DO UPDATE SET ${FIS_DEGISTI} RETURNING f.id`, [tur, emirId]);

export interface MalzemeFisiHam {
  id: number; tur: MalzemeFisiTuru; uretimEmriId: number | null; acilis: string; degisiklik: number; degisiklikZamani: string;
  gonderimIstegi: string | null; surum: number;
}
const MALZEME_FISI_SECIMI = `SELECT f.id, f.tur, f.uretim_emri_id AS "uretimEmriId", ${zamanMetni('f.acilis')} AS acilis, f.degisiklik,
  ${zamanMetni('f.degisiklik_zamani')} AS "degisiklikZamani", ${zamanMetni('f.gonderim_istegi')} AS "gonderimIstegi", f.surum FROM stok_malzeme_fisi f`;
export const MALZEME_FISI_SIRALAMASI: SiralamaTanimi<'acilis'> = { sutunlar: { acilis: 'f.acilis' }, ikincil: 'f.id', varsayilan: { sutun: 'f.acilis', yon: 'azalan' } };
export interface MalzemeFisiSuzgeci { tur?: MalzemeFisiTuru | undefined; uretimEmriId?: number | undefined; idler?: readonly number[] | undefined; malzemeId?: number | undefined; haric?: readonly number[] | undefined }
// 4760: devreye alma fişi yalnız emrin Fişler sekmesindedir; Belgeler listesi ve kimlikle okuma görmez.
const DEVREYE_DISI = 'f.devreye_alma_id IS NULL';
function malzemeFisiKosulu(s: MalzemeFisiSuzgeci, ilk: number): { sql: string; degerler: unknown[] } {
  const kosullar: string[] = [DEVREYE_DISI];
  const degerler: unknown[] = [];
  const ekle = (sql: (n: number) => string, deger: unknown) => { degerler.push(deger); kosullar.push(sql(ilk + degerler.length - 1)); };
  if (s.tur !== undefined) ekle((n) => `f.tur = $${n}`, s.tur);
  if (s.uretimEmriId !== undefined) ekle((n) => `f.uretim_emri_id = $${n}`, s.uretimEmriId);
  if (s.idler !== undefined) ekle((n) => `f.id = ANY($${n}::int[])`, [...s.idler]);
  if (s.malzemeId !== undefined) ekle((n) => belgeMalzemeKosulu("'fis'", 'f.id', n), s.malzemeId);
  if (s.haric !== undefined) ekle((n) => `f.id <> ALL($${n}::int[])`, [...s.haric]);
  return { sql: `WHERE ${kosullar.join(' AND ')}`, degerler };
}
// 4927: hiç işlenmemiş fiş: açıldığından beri değişmemiş, hareketi ve gönderim isteği yok. Hurda ve Logo izi burada bilinmez, serviste ayrılır.
export const islenmemisFisler = (db: Db): Promise<MalzemeFisiHam[]> =>
  db.sorgu(`${MALZEME_FISI_SECIMI} WHERE ${DEVREYE_DISI} AND f.degisiklik = 0 AND f.gonderim_istegi IS NULL
    AND NOT EXISTS (SELECT 1 FROM stok_malzeme_fisi_hareketi l WHERE l.fis_id = f.id)`);
export const malzemeFisiSay = async (db: Db, s: MalzemeFisiSuzgeci): Promise<number> => {
  const k = malzemeFisiKosulu(s, 1);
  return (await db.tek<{ toplam: number }>(`SELECT count(*)::int AS toplam FROM stok_malzeme_fisi f ${k.sql}`, k.degerler))?.toplam ?? 0;
};
export const malzemeFisleri = (db: Db, s: MalzemeFisiSuzgeci, sira: SiralamaIstegi<'acilis'>, d: Dilim): Promise<MalzemeFisiHam[]> => {
  const k = malzemeFisiKosulu(s, 3);
  return db.sorgu(`${MALZEME_FISI_SECIMI} ${k.sql} ORDER BY ${siralamaSql(MALZEME_FISI_SIRALAMASI, sira)} LIMIT $1 OFFSET $2`, [d.sinir, d.atla, ...k.degerler]);
};
// Logo durumuyla süzmede aday kimlikler: süzgece uyan en yeni fişler (sınırlı).
export const malzemeFisiKimlikleri = (db: Db, s: MalzemeFisiSuzgeci, sinir: number): Promise<MalzemeFisiHam[]> => {
  const k = malzemeFisiKosulu(s, 2);
  return db.sorgu(`${MALZEME_FISI_SECIMI} ${k.sql} ORDER BY f.acilis DESC, f.id DESC LIMIT $1`, [sinir, ...k.degerler]);
};
export const malzemeFisleriBul = (db: Db, idler: readonly number[]): Promise<MalzemeFisiHam[]> =>
  db.sorgu(`${MALZEME_FISI_SECIMI} WHERE f.id = ANY($1::int[]) AND ${DEVREYE_DISI} ORDER BY f.id`, [[...idler]]);
// Malzeme fişleri listesi (515 a): fiş ve mal kabul belgesi açılış zamanıyla tek sırada sayfalanır; ayrıntı kimlikle ayrıca okunur.
// 2023 b: teslim fişi, toplama listesi ve hareket fişi de aynı sırada. Hareket fişi "Tümü"de yoktur: her mal kabul ve teslim aynı
// komutta bir hareket fişi de açar, Tümü'de aynı iş iki kez görünürdü; hareket fişi yalnız kendi türüyle süzülünce listelenir.
export type BelgeKaynagi = 'fis' | 'mal_kabul' | 'teslim_fisi' | 'toplama' | 'hareket_fisi';
// Belgenin en az bir satırı malzemenin mi (4470): her belge türü malzemeye kendi satır tablosundan bağlanır.
function belgeMalzemeKosulu(kaynak: string, id: string, n: number): string {
  const m = `$${String(n)}`;
  return `CASE ${kaynak}
    WHEN 'fis' THEN EXISTS (SELECT 1 FROM stok_malzeme_fisi_hareketi l JOIN stok_hareketi h ON h.id = l.hareket_id WHERE l.fis_id = ${id} AND h.malzeme_id = ${m})
    WHEN 'mal_kabul' THEN EXISTS (SELECT 1 FROM stok_mal_kabul_satiri s WHERE s.mal_kabul_id = ${id} AND s.malzeme_id = ${m})
    WHEN 'teslim_fisi' THEN EXISTS (SELECT 1 FROM stok_fis_satiri s JOIN stok_hareketi h ON h.id = s.hareket_id WHERE s.fis_id = ${id} AND h.malzeme_id = ${m})
    WHEN 'toplama' THEN EXISTS (SELECT 1 FROM stok_toplama_kalemi k WHERE k.toplama_id = ${id} AND k.malzeme_id = ${m})
    WHEN 'hareket_fisi' THEN EXISTS (SELECT 1 FROM stok_hareket_fisi_satiri s JOIN stok_hareketi h ON h.id = s.hareket_id WHERE s.fis_id = ${id} AND h.malzeme_id = ${m})
    ELSE false END`;
}
export interface ListeFisiAnahtari { kaynak: BelgeKaynagi; id: number }
const LISTE_FISI_BIRLESIMI = `(SELECT 'fis'::text AS kaynak, f.id, f.acilis FROM stok_malzeme_fisi f WHERE ${DEVREYE_DISI}
  UNION ALL SELECT 'mal_kabul'::text, m.id, m.zaman FROM stok_mal_kabul m
  UNION ALL SELECT 'teslim_fisi'::text, t.id, t.zaman FROM stok_fis t
  UNION ALL SELECT 'toplama'::text, l.id, l.acilis FROM stok_toplama l
  UNION ALL SELECT 'hareket_fisi'::text, h.id, h.zaman FROM stok_hareket_fisi h) b
  WHERE (($1::text IS NULL AND b.kaynak <> 'hareket_fisi') OR b.kaynak = $1) AND ($4::int IS NULL OR ${belgeMalzemeKosulu('b.kaynak', 'b.id', 4)})
  AND (b.kaynak <> 'fis' OR b.id <> ALL($5::int[]))`;
export const LISTE_FISI_SIRALAMASI: SiralamaTanimi<'acilis'> = { sutunlar: { acilis: 'b.acilis' }, ikincil: 'b.id', varsayilan: { sutun: 'b.acilis', yon: 'azalan' } };
// Sayımda $2 ve $3 kullanılmaz; malzeme $4 olarak listeyle aynı yerde kalsın diye boş geçilir.
export const listeFisiSay = async (db: Db, kaynak: ListeFisiAnahtari['kaynak'] | null, malzemeId: number | null = null, haric: readonly number[] = []): Promise<number> =>
  (await db.tek<{ toplam: number }>(`SELECT count(*)::int AS toplam FROM ${LISTE_FISI_BIRLESIMI} AND $2::int IS NULL AND $3::int IS NULL`, [kaynak, null, null, malzemeId, [...haric]]))?.toplam ?? 0;
export const listeFisleri = (db: Db, kaynak: ListeFisiAnahtari['kaynak'] | null, sira: SiralamaIstegi<'acilis'>, d: Dilim, malzemeId: number | null = null, haric: readonly number[] = []): Promise<ListeFisiAnahtari[]> =>
  db.sorgu(`SELECT b.kaynak, b.id FROM ${LISTE_FISI_BIRLESIMI} ORDER BY ${siralamaSql(LISTE_FISI_SIRALAMASI, sira)}, b.kaynak LIMIT $2 OFFSET $3`, [kaynak, d.sinir, d.atla, malzemeId, [...haric]]);
// Numarayla bulunan belgelerden yalnız malzemenin satırı olanlar (4470 malzeme içi Belgeler).
export const malzemeninBelgeleri = async (db: Db, l: readonly ListeFisiAnahtari[], malzemeId: number): Promise<ListeFisiAnahtari[]> => {
  if (l.length === 0) return [];
  const olan = new Set((await db.sorgu<{ kaynak: string; id: number }>(
    `SELECT b.kaynak, b.id FROM unnest($1::text[], $2::int[]) AS b(kaynak, id) WHERE ${belgeMalzemeKosulu('b.kaynak', 'b.id', 3)}`,
    [l.map((x) => x.kaynak), l.map((x) => x.id), malzemeId])).map((x) => `${x.kaynak}:${String(x.id)}`));
  return l.filter((x) => olan.has(`${x.kaynak}:${String(x.id)}`));
};
// Belgeler listesinde mal kabul ve malzeme fişi dışındaki belgeler: no, zaman, satır sayısı, varsa emir.
export interface BelgeHam { id: number; no: string; zaman: string; satirSayisi: number; uretimEmriId: number | null; altTur: string | null }
export const teslimFisleriBul = (db: Db, idler: readonly number[]): Promise<BelgeHam[]> =>
  db.sorgu(`SELECT f.id, f.no, ${zamanMetni('f.zaman')} AS zaman, (SELECT count(*)::int FROM stok_fis_satiri s WHERE s.fis_id = f.id) AS "satirSayisi",
    f.uretim_emri_id AS "uretimEmriId", f.cikis_nedeni AS "altTur" FROM stok_fis f WHERE f.id = ANY($1::int[]) ORDER BY f.id`, [[...idler]]);
export const toplamalarBul = (db: Db, idler: readonly number[]): Promise<BelgeHam[]> =>
  db.sorgu(`SELECT l.id, l.no, ${zamanMetni('l.acilis')} AS zaman, (SELECT count(*)::int FROM stok_toplama_kalemi k WHERE k.toplama_id = l.id) AS "satirSayisi",
    NULL::int AS "uretimEmriId", l.ad AS "altTur" FROM stok_toplama l WHERE l.id = ANY($1::int[]) ORDER BY l.id`, [[...idler]]);
export const hareketFisleriBul = (db: Db, idler: readonly number[]): Promise<BelgeHam[]> =>
  db.sorgu(`SELECT h.id, h.no, ${zamanMetni('h.zaman')} AS zaman, (SELECT count(*)::int FROM stok_hareket_fisi_satiri s WHERE s.fis_id = h.id) AS "satirSayisi",
    NULL::int AS "uretimEmriId", h.tur AS "altTur" FROM stok_hareket_fisi h WHERE h.id = ANY($1::int[]) ORDER BY h.id`, [[...idler]]);
// Numarası ayar kalıbından gelen belgeler önekten çözülmez; numarayla tam eşleşme aranır (büyük küçük harf ayrılmaz).
export const belgeNoBul = (db: Db, no: string): Promise<ListeFisiAnahtari[]> =>
  db.sorgu(`SELECT 'teslim_fisi'::text AS kaynak, id FROM stok_fis WHERE upper(no) = upper($1)
    UNION ALL SELECT 'toplama'::text, id FROM stok_toplama WHERE upper(no) = upper($1)
    UNION ALL SELECT 'hareket_fisi'::text, id FROM stok_hareket_fisi WHERE upper(no) = upper($1)`, [no.trim()]);
export const malKabullerBul = (db: Db, idler: readonly number[]): Promise<MalKabulHam[]> =>
  db.sorgu(`${MAL_KABUL_SECIMI} FROM stok_mal_kabul m WHERE m.id = ANY($1::int[]) ORDER BY m.id`, [[...idler]]);
export const emirlerinMalzemeFisleri = (db: Db, emirIdler: readonly number[]): Promise<MalzemeFisiHam[]> =>
  db.sorgu(`${MALZEME_FISI_SECIMI} WHERE f.uretim_emri_id = ANY($1::int[]) ORDER BY f.id`, [[...emirIdler]]);
// Değişiklik akışı: (zaman, kimlik) sırasıyla verilen noktadan sonra değişen fişler. Devreye alma fişi yalnız kişi göndermişse akışa girer (4760).
export const degisenMalzemeFisleri = (db: Db, a: { zaman: string | null; id: number; sinir: number }): Promise<(Omit<MalzemeFisiHam, 'tur'> & { tur: MalzemeFisiTuru | DevreyeLogoFisi })[]> =>
  db.sorgu(`${MALZEME_FISI_SECIMI} WHERE (${DEVREYE_DISI} OR (f.tur <> 'devreye_ara' AND f.gonderim_istegi IS NOT NULL)) AND ($1::timestamptz IS NULL OR (f.degisiklik_zamani, f.id) > ($1::timestamptz, $2::int))
    ORDER BY f.degisiklik_zamani, f.id LIMIT $3`, [a.zaman, a.id, a.sinir]);

// Fişin net satırları: hareketler geri almalarıyla birlikte toplanır, sıfır satır düşer. Ambar fişinde satır depo çiftine göre ayrılır
// (ambar numarası bugünkü depo tanımından okunur); aynı fişte geri dönen miktar gidenden düşer, çünkü Logo ambar fişi tek yön taşır.
export interface MalzemeFisiSatirHam { fisId: number; malzemeId: number; kaynakAmbarNo: number | null; hedefAmbarNo: number | null; sahipli: boolean; miktar: string }
export const malzemeFisiSatirlari = (db: Db, fisIdler: readonly number[]): Promise<MalzemeFisiSatirHam[]> => db.sorgu(
  `WITH s AS (
     SELECT l.fis_id AS fis, a.malzeme_id AS malzeme, CASE WHEN f.tur = 'ambar' THEN ${etkinAmbarSql('kd')} END AS kaynak, CASE WHEN f.tur = 'ambar' THEN ${etkinAmbarSql('hd')} END AS hedef,
       ${musterininLotu('a.parti_id')} AS sahipli,
       sum(CASE WHEN h.tur = 'geri_alma' THEN -h.miktar ELSE h.miktar END) AS miktar
     FROM stok_malzeme_fisi_hareketi l
     JOIN stok_malzeme_fisi f ON f.id = l.fis_id
     JOIN stok_hareketi h ON h.id = l.hareket_id
     JOIN stok_hareketi a ON a.id = COALESCE(h.geri_alinan_id, h.id)
     LEFT JOIN stok_konum kk ON kk.id = a.kaynak_konum_id LEFT JOIN stok_depo kd ON kd.id = kk.depo_id
     LEFT JOIN stok_konum hk ON hk.id = a.hedef_konum_id LEFT JOIN stok_depo hd ON hd.id = hk.depo_id
     WHERE l.fis_id = ANY($1::int[])
     GROUP BY 1, 2, 3, 4, 5)
   SELECT s.fis AS "fisId", s.malzeme AS "malzemeId", s.kaynak AS "kaynakAmbarNo", s.hedef AS "hedefAmbarNo", s.sahipli, (s.miktar - COALESCE(d.miktar, 0))::text AS miktar
     FROM s LEFT JOIN s d ON d.fis = s.fis AND d.malzeme = s.malzeme AND d.sahipli = s.sahipli AND d.kaynak = s.hedef AND d.hedef = s.kaynak AND s.kaynak <> s.hedef
    WHERE CASE WHEN d.fis IS NULL THEN s.miktar <> 0 ELSE s.miktar > d.miktar END
    ORDER BY 1, 2, 3, 4, 5`, [[...fisIdler]]);
export const malzemeFisininHareketleri = (db: Db, fisId: number): Promise<HareketHam[]> =>
  db.sorgu(`${HAREKET_SECIMI} ${HAREKET_BAGLARI} WHERE h.id IN (SELECT hareket_id FROM stok_malzeme_fisi_hareketi WHERE fis_id = $1) ORDER BY h.id`, [fisId]);
// Elle gönderim ve yeniden gönderim isteği: zaman ve kişi sunucudan; değişiklik sayılır ki Logo giden kutusu fişi yeniden görsün.
export const gonderimIstegiYaz = (db: Db, id: number, surum: number, kisiId: number): Promise<{ id: number } | null> => db.tek(
  `UPDATE stok_malzeme_fisi f SET gonderim_istegi = now(), gonderim_isteyen_kisi_id = $3, ${FIS_DEGISTI}, surum = f.surum + 1
   WHERE f.id = $1 AND f.surum = $2 RETURNING f.id`, [id, surum, kisiId]);
// Bekleyen istek geri çekilir; satırlar değişmediği için değişiklik sayılmaz.
export const gonderimIstegiKapat = (db: Db, id: number, surum: number): Promise<{ id: number } | null> => db.tek(
  'UPDATE stok_malzeme_fisi SET gonderim_istegi = NULL, gonderim_isteyen_kisi_id = NULL, surum = surum + 1 WHERE id = $1 AND surum = $2 RETURNING id', [id, surum]);

// 4760 D4: devreye alma fişleri. Fiş emre değil devreye almaya bağlıdır; emir fişin hareketlerinden okunur.
export type DevreyeFisiHam = Omit<MalzemeFisiHam, 'tur'> & { tur: DevreyeFisiTuru };
const DEVREYE_FISI_SECIMI = MALZEME_FISI_SECIMI.replace('f.uretim_emri_id AS',
  '(SELECT h.uretim_emri_id FROM stok_malzeme_fisi_hareketi l JOIN stok_hareketi h ON h.id = l.hareket_id WHERE l.fis_id = f.id AND h.uretim_emri_id IS NOT NULL LIMIT 1) AS');
export const devreyeFisleriBul = (db: Db, idler: readonly number[]): Promise<DevreyeFisiHam[]> =>
  db.sorgu(`${DEVREYE_FISI_SECIMI} WHERE f.devreye_alma_id IS NOT NULL AND f.id = ANY($1::int[]) ORDER BY f.id`, [[...idler]]);
export const devreyeFisleriKilitle = (db: Db, idler: readonly number[]): Promise<DevreyeFisiHam[]> =>
  db.sorgu(`${DEVREYE_FISI_SECIMI} WHERE f.devreye_alma_id IS NOT NULL AND f.id = ANY($1::int[]) ORDER BY f.id FOR UPDATE OF f`, [[...idler]]);
export const almaninDevreyeFisleri = (db: Db, devreyeAlmaId: number): Promise<DevreyeFisiHam[]> =>
  db.sorgu(`${DEVREYE_FISI_SECIMI} WHERE f.devreye_alma_id = $1 ORDER BY f.id`, [devreyeAlmaId]);
export const emrinDevreyeFisleri = (db: Db, emirId: number): Promise<DevreyeFisiHam[]> =>
  db.sorgu(`${DEVREYE_FISI_SECIMI} WHERE f.devreye_alma_id IS NOT NULL AND EXISTS (SELECT 1 FROM stok_malzeme_fisi_hareketi l JOIN stok_hareketi h ON h.id = l.hareket_id
    WHERE l.fis_id = f.id AND h.uretim_emri_id = $1) ORDER BY f.id`, [emirId]);
export const malzemeFisiVarMi = async (db: Db, id: number): Promise<boolean> =>
  (await db.tek('SELECT 1 AS var FROM stok_malzeme_fisi WHERE id = $1', [id])) !== null;

// Kalite durum etiketi (kart 1525, 1286 a): kalite durumu bakiye satırındadır (lotun değil); etiket o satırın lotunu, miktarını ve
// durumunu basar. Lotsuz ve boş satır etiket vermez.
export interface KaliteEtiketiHam { bakiyeId: number; lotNo: string; malzemeId: number; konumKod: string; miktar: string; kaliteDurumu: KaliteDurumu }
export const kaliteEtiketleri = (db: Db, bakiyeIdler: readonly number[]): Promise<KaliteEtiketiHam[]> => db.sorgu(
  `SELECT b.id AS "bakiyeId", p.lot_no AS "lotNo", b.malzeme_id AS "malzemeId", k.kod AS "konumKod", b.miktar::text AS miktar, b.kalite_durumu AS "kaliteDurumu"
     FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_konum k ON k.id = b.konum_id
    WHERE b.id = ANY($1::int[]) AND b.miktar > 0`, [bakiyeIdler]);
