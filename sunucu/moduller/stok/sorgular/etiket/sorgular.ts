import { NUMARA_ZINCIRI } from '../uretim-lotu/sorgular.ts';
import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';

// Etiket Merkezi'nin bekleyen etiket listesi (2223-1 a) bu iki okumadan türetilir; stok kendi kaydetme akışında etiketi bilmez.
// Liste kısa bir zaman aralığına bakar ve en çok EN_COK satır döner: eski kayıt bekleyen sayılmaz.
const EN_COK = 500;

// etiketSayisi: kabulün bütün lotlarından çıkan malzeme etiketi; lotun dolu bakiye satırı başına bir, dolu satırı yoksa lota bir (malzemeEtiketleri).
export interface EtiketMalKabulu { malKabulId: number; no: string; irsaliyeNo: string | null; zaman: string; partiIdler: number[]; etiketSayisi: number }

// Lotu olan satırlar; düzeltme kabulü de kendi lotlarını açtığı için listeye girer.
export const etiketMalKabulleri = (db: Db, baslangic: string): Promise<EtiketMalKabulu[]> => db.sorgu(
  `SELECT mk.id AS "malKabulId", mk.no, mk.irsaliye_no AS "irsaliyeNo", ${zamanMetni('mk.zaman')} AS zaman,
          array_agg(s.parti_id::int ORDER BY s.sira) AS "partiIdler",
          (SELECT sum(greatest(1, (SELECT count(*) FROM stok_bakiye b WHERE b.parti_id = l.id AND b.miktar > 0)))::int
             FROM unnest(array_agg(DISTINCT s.parti_id)) AS l(id)) AS "etiketSayisi"
     FROM stok_mal_kabul mk JOIN stok_mal_kabul_satiri s ON s.mal_kabul_id = mk.id
    WHERE mk.zaman >= $1::timestamptz AND s.parti_id IS NOT NULL
    GROUP BY mk.id ORDER BY mk.zaman DESC, mk.id DESC LIMIT ${String(EN_COK)}`, [baslangic]);

export interface EtiketKaliteDegisimi {
  bakiyeId: number; lotNo: string; malzemeId: number; konumKod: string; miktar: string; kaliteDurumu: KaliteDurumu; degisim: string;
}

// Kalite durumunu değiştiren yer içi hareket (karantina, karar, şartlı, red, serbest bırakma) ve onun vardığı dolu bakiye satırı.
// Girişte kabulde basılmaz (897 b): yalnız iki konumlu (kaynaklı) hareket sayılır. Aynı durumda yer değiştirme sayılmaz.
export const etiketKaliteDegisimleri = (db: Db, baslangic: string): Promise<EtiketKaliteDegisimi[]> => db.sorgu(
  `WITH d AS (
     SELECT h.parti_id, h.hedef_konum_id, coalesce(h.hedef_kalite_durumu, 'serbest') AS kalite, max(h.zaman) AS z
       FROM stok_hareketi h
      WHERE h.zaman >= $1::timestamptz AND h.parti_id IS NOT NULL AND h.kaynak_konum_id IS NOT NULL AND h.hedef_konum_id IS NOT NULL
        AND coalesce(h.hedef_kalite_durumu, 'serbest') <> coalesce(h.kaynak_kalite_durumu, 'serbest')
      GROUP BY 1, 2, 3
   )
   SELECT b.id::int AS "bakiyeId", p.lot_no AS "lotNo", b.malzeme_id AS "malzemeId", k.kod AS "konumKod", b.miktar::text AS miktar,
          b.kalite_durumu AS "kaliteDurumu", ${zamanMetni('d.z')} AS degisim
     FROM d JOIN stok_bakiye b ON b.parti_id = d.parti_id AND b.konum_id = d.hedef_konum_id AND b.kalite_durumu = d.kalite
     JOIN stok_parti p ON p.id = b.parti_id JOIN stok_konum k ON k.id = b.konum_id
    WHERE b.miktar > 0
    ORDER BY d.z DESC, b.id DESC LIMIT ${String(EN_COK)}`, [baslangic]);

export interface EtiketRefakatVerilisi {
  // 4620 D2b: üretim lotunun numarası (eski kartta null); lotsuz hammaddeden doğan lotun kaynak lotu boştur.
  refakatPartisiId: number; uretimEmriId: number; sira: number; lotNo: string | null; uretimLotNo: string | null; malzemeId: number; verilis: string;
  // 4706: lotun verilişten sonraki geçerli teslimleri; birinin etiketi lotun kâğıdı yerine geçer.
  sonrakiTeslimler: number[];
}

// Depodan emre lot verilişi (2223-2 a): depo lotu emre ayırınca refakat partisi doğar ve kartı basılır. Lotsuz açılan kart lota
// bağlanınca basılabilir olur; olay zamanı bağlanma anıdır. Üretim lotu (4620) lotsuz kaynakla da doğduğu an basılır. İptal ve başka karta birleşen kart sayılmaz.
// 4694: lottan parça ayrılınca (bölme, hatalı) ya da ayrılan hatalı geri dönünce (kabul, iptal; numarası değişen lotta eski numaranın
// hatalısı da) kâğıttaki adet eskir; olay zamanı o ana kayar, kart yeniden basılacaklara düşer.
export const etiketRefakatVerilisleri = (db: Db, baslangic: string): Promise<EtiketRefakatVerilisi[]> => db.sorgu(
  `WITH RECURSIVE ${NUMARA_ZINCIRI(`SELECT r.id, r.id, 0 FROM stok_refakat_partisi r WHERE r.durum = 'acik' AND r.birlestigi_refakat_partisi_id IS NULL
          AND EXISTS (SELECT 1 FROM stok_uretim_lotu_soyu b WHERE b.alt_refakat_partisi_id = r.id AND b.tur = 'birlesme')`)}
   SELECT r.id AS "refakatPartisiId", r.uretim_emri_id AS "uretimEmriId", r.sira, p.lot_no AS "lotNo", r.lot_no AS "uretimLotNo", r.malzeme_id AS "malzemeId",
          ${zamanMetni('o.zaman')} AS verilis,
          ARRAY(SELECT t.id::int FROM stok_teslim t JOIN stok_parti tp ON tp.id = t.parti_id
                 WHERE r.lot_no IS NOT NULL AND tp.refakat_partisi_id = r.id AND t.gonderim >= o.zaman AND t.durum IN ('yolda', 'teslim') ORDER BY t.id) AS "sonrakiTeslimler"
     FROM stok_refakat_partisi r LEFT JOIN stok_parti p ON p.id = r.parti_id
     CROSS JOIN LATERAL (
       SELECT greatest(coalesce(r.lota_baglanma_zamani, r.kayit_zamani), max(s.zaman),
                max(CASE WHEN c.kalite_karari IN ('kabul', 'sartli_kabul') THEN c.kalite_karari_zamani END), max(c.iptal_zamani) FILTER (WHERE s.tur = 'karantina')) AS zaman
         FROM stok_uretim_lotu_soyu s JOIN stok_refakat_partisi c ON c.id = s.alt_refakat_partisi_id
        WHERE s.ust_refakat_partisi_id IN (SELECT r.id UNION SELECT z.ata FROM z WHERE z.id = r.id) AND s.tur IN ('bolme', 'karantina')) o
    WHERE r.durum = 'acik' AND r.birlestigi_refakat_partisi_id IS NULL AND (p.id IS NOT NULL OR r.lot_no IS NOT NULL)
      AND o.zaman >= $1::timestamptz
    ORDER BY o.zaman DESC, r.id DESC LIMIT ${String(EN_COK)}`, [baslangic]);

// 4871: Etiket Merkezi'nin tek arama kutusu. Numarası metne uyan ya da verilen emirlere ait, etiketi basılabilen kayıtlar. Kartı lot
// numarası taşıyan üretim lotunun kâğıdı malzeme kartıdır, lot etiketi değil; kartı numarasız partinin kâğıdı kendi lot etiketidir. İptal
// ve birleşmiş kart, iptal teslim gelmez. Tür başına en çok `sinir` satır.
export interface EtiketAdayi {
  tur: 'lot' | 'malzeme-karti' | 'refakat-partisi' | 'teslim' | 'uretim-etiketi' | 'konum' | 'istasyon';
  id: number; no: string | null; ad: string | null; malzemeId: number | null; uretimEmriId: number | null; sira: number | null;
}
const ADAY = (tur: EtiketAdayi['tur'], id: string, no: string, alanlar: { ad?: string; malzeme?: string; emir?: string; sira?: string }, kaynak: string, kosul: string, zaman: string, emirKosulu = ''): string => {
  const uyar = `(public.arama_sade(${no}) LIKE $2${alanlar.ad ? ` OR public.arama_sade(${alanlar.ad}) LIKE $2` : ''}${alanlar.emir ? ` OR (${alanlar.emir} = ANY($4::int[])${emirKosulu})` : ''})`;
  return `(SELECT '${tur}'::text AS tur, ${id}::int AS id, ${no} AS no, ${alanlar.ad ?? 'NULL::text'} AS ad, ${alanlar.malzeme ?? 'NULL::int'} AS "malzemeId", ${alanlar.emir ?? 'NULL::int'} AS "uretimEmriId",
     ${alanlar.sira ?? 'NULL::int'} AS sira, (public.arama_sade(${no}) = $1) AS tam
     FROM ${kaynak} WHERE ${kosul} AND ${uyar} ORDER BY (public.arama_sade(${no}) = $1) DESC NULLS LAST, ${zaman} LIMIT $3)`;
};
const ADAYLAR = [
  ADAY('malzeme-karti', 'r.id', 'r.lot_no', { malzeme: 'r.malzeme_id', emir: 'r.uretim_emri_id', sira: 'r.sira' }, 'stok_refakat_partisi r', "r.durum = 'acik' AND r.birlestigi_refakat_partisi_id IS NULL AND r.lot_no IS NOT NULL", 'r.id DESC'),
  ADAY('refakat-partisi', 'r.id', 'p.lot_no', { malzeme: 'r.malzeme_id', emir: 'r.uretim_emri_id', sira: 'r.sira' }, 'stok_refakat_partisi r JOIN stok_parti p ON p.id = r.parti_id', "r.durum = 'acik' AND r.birlestigi_refakat_partisi_id IS NULL AND r.lot_no IS NULL", 'r.id DESC'),
  ADAY('teslim', 't.id', 't.no', { malzeme: 't.malzeme_id', emir: 't.uretim_emri_id' }, 'stok_teslim t', "t.durum <> 'iptal'", 't.id DESC', " AND t.durum = 'yolda'"),
  ADAY('uretim-etiketi', 'e.id', 'e.no', { malzeme: 'e.malzeme_id', emir: 'e.uretim_emri_id' }, 'stok_uretim_etiketi e', 'true', 'e.id DESC'),
  ADAY('lot', 'p.id', 'p.lot_no', { malzeme: 'p.malzeme_id' }, 'stok_parti p LEFT JOIN stok_refakat_partisi k ON k.id = p.refakat_partisi_id', 'p.lot_no IS NOT NULL AND k.lot_no IS NULL', 'p.id DESC'),
  ADAY('istasyon', 'k.istasyon_id', 'k.kod', { ad: 'k.ad' }, 'stok_konum k', 'k.aktif AND k.istasyon_id IS NOT NULL', 'k.kod'),
  ADAY('konum', 'k.id', 'k.kod', { ad: 'k.ad' }, 'stok_konum k', 'k.aktif AND k.istasyon_id IS NULL', 'k.kod'),
];
export const etiketAdaylari = (db: Db, a: { sade: string; desen: string; emirIdler: readonly number[]; sinir: number }): Promise<EtiketAdayi[]> =>
  db.sorgu(`SELECT tur, id, no, ad, "malzemeId", "uretimEmriId", sira FROM (${ADAYLAR.join(' UNION ALL ')}) x ORDER BY tam DESC NULLS LAST`, [a.sade, a.desen, a.sinir, [...a.emirIdler]]);
// Üretim lotuna bağlı partinin kartı; bağlı değilse ya da lot yoksa null.
export const partininKarti = async (db: Db, lotNo: string): Promise<number | null> =>
  (await db.tek<{ id: number }>('SELECT r.id FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id WHERE p.lot_no = $1', [lotNo]))?.id ?? null;
