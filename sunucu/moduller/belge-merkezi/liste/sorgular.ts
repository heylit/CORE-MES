import type { Db } from '#cekirdek/db.ts';
import type { BelgeAltSecimi, BelgeGrubu, RevizyonGorunumu, SutunSecimi } from '#paylasilan/sozlesme/belge-listesi-sabitleri.ts';
import { DIGER_BELGE_TURLERI } from '#paylasilan/sozlesme/belge-listesi-sabitleri.ts';
import type { BagModulu, BelgeTuru } from '#paylasilan/sozlesme/belge-merkezi.ts';
import { ZAMANDAN_DUZENLEYEN, type ListeKosulu } from '../sorgular.ts';

// Tek listenin (5361) koşulu, sayıları ve sütun süzgeçlerinin değerleri. Süzgeç satırın kendisine uygulanır: yalnız türev uyuyorsa türev
// orijinali olmadan gelir, sayılar da aynı satırları sayar.

export interface BagKosulu { haric: boolean; malzemeler: readonly number[]; istasyonlar: readonly number[]; moduller: readonly BagModulu[]; bagsiz: boolean }
// `duzenledikleri`: bu kişilerin son düzenleyeni olduğu belgeler; defter denetim modülünündür, kimlikler oradan gelir.
export interface KisiKosulu { kisiler: readonly number[]; duzenledikleri: readonly number[] }
export interface TekListeSuzgeci {
  // null: bütün gruplar (sayılar).
  grup: BelgeGrubu | null;
  alt: BelgeAltSecimi | null;
  ara: { desen: string; malzemeler: readonly number[] } | null;
  turler: SutunSecimi | null;
  revizyonlar: SutunSecimi | null;
  // Aynı sütunun değer seçimi ve metni ayrı koşuldur; satır ikisine de uymalıdır.
  baglar: readonly BagKosulu[];
  kisiler: readonly KisiKosulu[];
}

const MAKINEYE_BAGLI = "EXISTS (SELECT 1 FROM belge_merkezi_bag g WHERE g.belge_id = b.id AND g.hedef_modul = 'istasyonlar')";
// Türevin kendi bağı yoksa kaynağının bağı sayılır; listede yazılan da odur.
const BAG_SAHIBI = `CASE WHEN b.kaynak_belge_id IS NULL OR EXISTS (SELECT 1 FROM belge_merkezi_bag h WHERE h.belge_id = b.id) THEN b.id ELSE b.kaynak_belge_id END`;
const TUR_DEGERI = "(b.tur || COALESCE(':' || b.kullanim, ''))";
// Ekrandaki rozetler: yayında revizyon yok; var ve son revizyon o; var ama ondan sonra başka revizyon eklenmiş.
const REVIZYON_DEGERI = `(SELECT CASE WHEN y.sira IS NULL THEN 'taslak' WHEN y.sira <> s.sira THEN 'yayinda-taslak' ELSE 'yayinda' END
     FROM (SELECT max(r.sira) AS sira FROM belge_merkezi_revizyon r WHERE r.belge_id = b.id) s,
          (SELECT max(r.sira) AS sira FROM belge_merkezi_revizyon r WHERE r.belge_id = b.id AND r.durum = 'yayinda') y)`;
// Son revizyon ilk revizyon değilse dosyasını yükleyen; ilk dosyayı yükleyen zaten açandır.
const SON_YUKLEYEN = '(SELECT r.yukleyen_id FROM belge_merkezi_revizyon r WHERE r.belge_id = b.id AND r.sira > 1 ORDER BY r.sira DESC LIMIT 1)';

export function tekListeKosulu(s: TekListeSuzgeci): ListeKosulu {
  const parametreler: unknown[] = [];
  const p = (deger: unknown, tur: string): string => { parametreler.push(deger); return `$${String(parametreler.length)}::${tur}`; };
  const kosullar: string[] = [];
  const secim = (ifade: string, x: SutunSecimi | null): void => {
    if (x !== null) kosullar.push(`${x.haric ? 'NOT ' : ''}${ifade} = ANY(${p(x.degerler, 'text[]')})`);
  };

  if (s.grup !== null) kosullar.push(s.grup === 'arsiv' ? 'NOT b.aktif' : 'b.aktif');
  if (s.grup === 'diger') kosullar.push(`b.tur = ANY(${p([...DIGER_BELGE_TURLERI], 'text[]')})`);
  else if (s.grup !== null && s.grup !== 'tumu' && s.grup !== 'arsiv') kosullar.push(`b.tur = ${p(s.grup, 'text')}`);
  if (s.alt !== null) {
    if (s.grup === '3b-model') kosullar.push(`${s.alt === 'makine' ? '' : 'NOT '}${MAKINEYE_BAGLI}`);
    else kosullar.push(`b.tur = ${p(s.alt, 'text')}`);
  }
  if (s.ara !== null) {
    const desen = p(s.ara.desen, 'text');
    const malzemede = s.ara.malzemeler.length === 0 ? '' : ` OR EXISTS (SELECT 1 FROM belge_merkezi_bag g WHERE g.belge_id = ${BAG_SAHIBI}
       AND g.hedef_modul = 'malzemeler' AND g.hedef_id = ANY(${p([...s.ara.malzemeler], 'int[]')}))`;
    kosullar.push(`(public.arama_sade(b.ad) LIKE ${desen} OR public.arama_sade(b.resim_no) LIKE ${desen}${malzemede})`);
  }
  secim(TUR_DEGERI, s.turler);
  secim(REVIZYON_DEGERI, s.revizyonlar);
  for (const g of s.baglar) {
    const uyar = `((g.hedef_modul = 'malzemeler' AND g.hedef_id = ANY(${p([...g.malzemeler], 'int[]')})) OR (g.hedef_modul = 'istasyonlar' AND g.hedef_id = ANY(${p([...g.istasyonlar], 'int[]')}))
       OR g.hedef_modul = ANY(${p([...g.moduller], 'text[]')}))`;
    const bagi = `EXISTS (SELECT 1 FROM belge_merkezi_bag g WHERE g.belge_id = ${BAG_SAHIBI} AND ${g.haric ? 'NOT ' : ''}${uyar})`;
    kosullar.push(g.bagsiz !== g.haric ? `(${bagi} OR NOT EXISTS (SELECT 1 FROM belge_merkezi_bag g WHERE g.belge_id = ${BAG_SAHIBI}))` : bagi);
  }
  for (const k of s.kisiler) {
    const kisiler = p([...k.kisiler], 'int[]');
    kosullar.push(`(b.olusturan_id = ANY(${kisiler}) OR b.id = ANY(${p([...k.duzenledikleri], 'int[]')}) OR ${SON_YUKLEYEN} = ANY(${kisiler}))`);
  }
  return { sql: kosullar.length === 0 ? '' : `WHERE ${kosullar.join('\n    AND ')}`, parametreler };
}

export async function uyanBelgeler(db: Db, k: ListeKosulu): Promise<number[]> {
  return (await db.sorgu<{ id: number }>(`SELECT b.id FROM belge_merkezi_belge b ${k.sql}`, k.parametreler)).map((s) => s.id);
}
export const kimliklerKosulu = (idler: readonly number[]): ListeKosulu => ({ sql: 'WHERE b.id = ANY($1::int[])', parametreler: [idler] });

export function grupSatirlari(db: Db, k: ListeKosulu): Promise<{ tur: BelgeTuru; aktif: boolean; makine: boolean; n: number }[]> {
  return db.sorgu(
    `SELECT x.tur, x.aktif, x.makine, count(*)::int AS n
       FROM (SELECT b.tur, b.aktif, (b.tur = '3b-model' AND ${MAKINEYE_BAGLI}) AS makine FROM belge_merkezi_belge b ${k.sql}) x
      GROUP BY x.tur, x.aktif, x.makine`,
    k.parametreler,
  );
}

export function turDegerleri(db: Db, k: ListeKosulu): Promise<{ deger: string; sayi: number }[]> {
  return db.sorgu(`SELECT ${TUR_DEGERI} AS deger, count(*)::int AS sayi FROM belge_merkezi_belge b ${k.sql} GROUP BY 1`, k.parametreler);
}

export function revizyonDegerleri(db: Db, k: ListeKosulu): Promise<{ deger: RevizyonGorunumu; sayi: number }[]> {
  return db.sorgu(`SELECT x.deger, count(*)::int AS sayi FROM (SELECT ${REVIZYON_DEGERI} AS deger FROM belge_merkezi_belge b ${k.sql}) x GROUP BY 1`, k.parametreler);
}

// Bağsız belgede modül null; adı listede yazılmayan bağlarda kimlik null (modülüne göre tek değer).
export function bagDegerleri(db: Db, k: ListeKosulu): Promise<{ modul: BagModulu | null; id: number | null; sayi: number }[]> {
  return db.sorgu(
    `SELECT g.hedef_modul AS modul, CASE WHEN g.hedef_modul IN ('malzemeler', 'istasyonlar') THEN g.hedef_id END AS id, count(DISTINCT x.id)::int AS sayi
       FROM (SELECT b.id, ${BAG_SAHIBI} AS sahip FROM belge_merkezi_belge b ${k.sql}) x
       LEFT JOIN belge_merkezi_bag g ON g.belge_id = x.sahip
      GROUP BY 1, 2`,
    k.parametreler,
  );
}

export async function bagliIstasyonlar(db: Db): Promise<number[]> {
  return (await db.sorgu<{ id: number }>("SELECT DISTINCT g.hedef_id AS id FROM belge_merkezi_bag g WHERE g.hedef_modul = 'istasyonlar'")).map((s) => s.id);
}

export interface BelgeKisileri { id: number; acanId: number; yukleyenId: number | null; zamandanDuzenleyenId: number | null }
export function belgeKisileri(db: Db, k: ListeKosulu): Promise<BelgeKisileri[]> {
  return db.sorgu<BelgeKisileri>(
    `SELECT b.id, b.olusturan_id AS "acanId", ${SON_YUKLEYEN} AS "yukleyenId", ${ZAMANDAN_DUZENLEYEN} AS "zamandanDuzenleyenId" FROM belge_merkezi_belge b ${k.sql}`,
    k.parametreler,
  );
}

// Düzenleyeni revizyon zamanından bu kişilerden biri çıkan belgeler; defterde satırı olanlar ayrıca elenir.
export async function zamandanDuzenlenenler(db: Db, kisiler: readonly number[]): Promise<number[]> {
  return (await db.sorgu<{ id: number }>(`SELECT b.id FROM belge_merkezi_belge b WHERE ${ZAMANDAN_DUZENLEYEN} = ANY($1::int[])`, [[...kisiler]])).map((s) => s.id);
}
