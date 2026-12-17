import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { AcilisSatirDurumu, KonumTuru } from '#paylasilan/sozlesme/stok.ts';

// 4596: depo açılış sayımı. Oturum depo başına tektir (kısmi tekil dizin); satır yazımı oturum satırı kilitlenerek sıraya girer: palet
// sırası ve belge satır sırası yarışsız verilir.
export interface AcilisSayimiHam {
  id: number; depoId: number; depoKod: string; depoAd: string; durum: 'acik' | 'bitti'; malKabulId: number | null; belgeNo: string | null;
  acanId: number; acilis: string; bitirenId: number | null; bitis: string | null; surum: number;
}
const SAYIM = `SELECT s.id, s.depo_id AS "depoId", d.kod AS "depoKod", d.ad AS "depoAd", s.durum, s.mal_kabul_id AS "malKabulId", m.no AS "belgeNo",
  s.acan_id AS "acanId", ${zamanMetni('s.acilis')} AS acilis, s.bitiren_id AS "bitirenId", ${zamanMetni('s.bitis')} AS bitis, s.surum
  FROM stok_acilis_sayimi s JOIN stok_depo d ON d.id = s.depo_id LEFT JOIN stok_mal_kabul m ON m.id = s.mal_kabul_id`;

// Aynı depoya eşzamanlı iki "Oturum aç" tek oturum açar; ikincisi ilkini bulur.
export async function acilisDepoKilidi(db: Db, depoId: number): Promise<void> {
  await islemKilidiAl(db, `stok.acilis-sayimi:${depoId}`);
}
export const acikAcilisSayimi = (db: Db, depoId: number): Promise<AcilisSayimiHam | null> =>
  db.tek(`${SAYIM} WHERE s.depo_id = $1 AND s.durum = 'acik'`, [depoId]);
export const acilisSayimiBul = (db: Db, id: number, kilit = false): Promise<AcilisSayimiHam | null> =>
  db.tek(`${SAYIM} WHERE s.id = $1${kilit ? ' FOR UPDATE OF s' : ''}`, [id]);
export const acilisSayimlari = (db: Db, enCok: number): Promise<AcilisSayimiHam[]> =>
  db.sorgu(`${SAYIM} ORDER BY (s.durum = 'acik') DESC, s.id DESC LIMIT $1`, [enCok]);
export const acilisSayimiAc = async (db: Db, a: { depoId: number; kisiId: number }): Promise<number> =>
  (await db.tek<{ id: number }>('INSERT INTO stok_acilis_sayimi (depo_id, acan_id) VALUES ($1, $2) RETURNING id', [a.depoId, a.kisiId]))!.id;
// Açılış anındaki depo bakiyesi; bitirde eski stok yalnız bu kadar sıfırlanır (Risk R-1).
export const acilisGoruntusuAl = async (db: Db, sayimId: number, depoId: number): Promise<number> => (await db.tek<{ n: number }>(
  `WITH y AS (
     INSERT INTO stok_acilis_goruntusu (sayim_id, malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar)
     SELECT $1, b.malzeme_id, b.konum_id, b.parti_id, b.statu_id, b.kalite_durumu, b.miktar
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE k.depo_id = $2 AND b.miktar <> 0
     RETURNING 1)
   SELECT count(*)::int AS n FROM y`, [sayimId, depoId]))!.n;
export const acilisGoruntuSayisi = async (db: Db, sayimId: number): Promise<number> =>
  (await db.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_acilis_goruntusu WHERE sayim_id = $1', [sayimId]))!.n;
export const acilisBelgesiBagla = async (db: Db, sayimId: number, malKabulId: number): Promise<void> => {
  await db.sorgu('UPDATE stok_acilis_sayimi SET mal_kabul_id = $2, surum = surum + 1 WHERE id = $1 AND mal_kabul_id IS NULL', [sayimId, malKabulId]);
};
export const acilisBelgesiMi = async (db: Db, malKabulId: number): Promise<boolean> =>
  (await db.tek('SELECT 1 FROM stok_acilis_sayimi WHERE mal_kabul_id = $1', [malKabulId])) !== null;
// Excel başlangıç yüklemesi açık oturumlu depoya yazmaz (Risk R-4): konumların açık oturumlu depoları.
export const acikAcilisDepolari = (db: Db, konumIdleri: readonly number[]): Promise<{ depoKod: string }[]> => (konumIdleri.length === 0 ? Promise.resolve([]) : db.sorgu(
  `SELECT DISTINCT d.kod AS "depoKod" FROM stok_konum k JOIN stok_depo d ON d.id = k.depo_id
     JOIN stok_acilis_sayimi s ON s.depo_id = d.id AND s.durum = 'acik' WHERE k.id = ANY($1::int[]) ORDER BY 1`, [[...konumIdleri]]));
export const belgeninSonrakiSirasi = async (db: Db, malKabulId: number): Promise<number> =>
  (await db.tek<{ n: number }>('SELECT coalesce(max(sira), 0)::int + 1 AS n FROM stok_mal_kabul_satiri WHERE mal_kabul_id = $1', [malKabulId]))!.n;

export interface AcilisSatiriHam {
  id: number; sayimId: number; kaynakKimligi: string; konumId: number; konumKod: string; malzemeId: number; lotNo: string | null; paletNo: number; miktar: string;
  tedarikciPartiNo: string | null; dokumNo: string | null; sertifikaNo: string | null; sonKullanma: string | null; durum: AcilisSatirDurumu;
  beklemeNedeni: string | null; partiId: number | null; hareketId: number | null; kisiId: number; zaman: string; surum: number;
  tekrarDurumu: 'bekliyor' | 'karar' | null;
}
const SATIR = `SELECT a.id, a.sayim_id AS "sayimId", a.kaynak_kimligi AS "kaynakKimligi", a.konum_id AS "konumId", k.kod AS "konumKod", a.malzeme_id AS "malzemeId",
  a.lot_no AS "lotNo", a.palet_no AS "paletNo", a.miktar::text AS miktar, a.tedarikci_parti_no AS "tedarikciPartiNo", a.dokum_no AS "dokumNo",
  a.sertifika_no AS "sertifikaNo", a.son_kullanma::text AS "sonKullanma", a.durum, a.bekleme_nedeni AS "beklemeNedeni", a.parti_id::int AS "partiId",
  a.hareket_id::int AS "hareketId", a.kisi_id AS "kisiId", ${zamanMetni('a.zaman')} AS zaman, a.surum,
  (SELECT t.durum FROM stok_acilis_tekrar t WHERE t.satir_id = a.id AND t.durum IN ('bekliyor', 'karar')) AS "tekrarDurumu"
  FROM stok_acilis_satiri a JOIN stok_konum k ON k.id = a.konum_id`;
export const acilisSatiriKaynaktan = (db: Db, kaynakKimligi: string): Promise<AcilisSatiriHam | null> =>
  db.tek(`${SATIR} WHERE a.kaynak_kimligi = $1`, [kaynakKimligi]);
export const acilisSatiriBul = (db: Db, id: number, kilit = false): Promise<AcilisSatiriHam | null> =>
  db.tek(`${SATIR} WHERE a.id = $1${kilit ? ' FOR UPDATE OF a' : ''}`, [id]);
export interface AcilisSatirSuzgeci { konumId: number | null; malzemeId: number | null; enCok: number }
// Yeni önce; ekran gözün ya da malzemenin paletlerini gösterir.
export const acilisSatirlari = (db: Db, sayimId: number, s: AcilisSatirSuzgeci): Promise<AcilisSatiriHam[]> => db.sorgu(
  `${SATIR} WHERE a.sayim_id = $1 AND ($2::int IS NULL OR a.konum_id = $2) AND ($3::int IS NULL OR a.malzeme_id = $3) ORDER BY a.id DESC LIMIT $4`,
  [sayimId, s.konumId, s.malzemeId, s.enCok]);
export interface AcilisSayilariHam { satir: number; yazildi: number; bekliyor: number; iptal: number; malzeme: number; konum: number; tekrar: number }
export const acilisSayilari = async (db: Db, sayimId: number): Promise<AcilisSayilariHam> => (await db.tek<AcilisSayilariHam>(
  `SELECT count(*)::int AS satir, count(*) FILTER (WHERE durum = 'yazildi')::int AS yazildi, count(*) FILTER (WHERE durum = 'bekliyor')::int AS bekliyor,
          count(*) FILTER (WHERE durum = 'iptal')::int AS iptal, count(DISTINCT malzeme_id) FILTER (WHERE durum <> 'iptal')::int AS malzeme,
          count(DISTINCT konum_id) FILTER (WHERE durum <> 'iptal')::int AS konum,
          (SELECT count(*)::int FROM stok_acilis_tekrar t JOIN stok_acilis_satiri x ON x.id = t.satir_id WHERE x.sayim_id = $1 AND t.durum IN ('bekliyor', 'karar')) AS tekrar
     FROM stok_acilis_satiri WHERE sayim_id = $1`, [sayimId]))!;
// M10: oturumun iptal dışı paletleri (basılmamış etiket sayımı için).
export const acilisEtiketliSatirIdleri = async (db: Db, sayimId: number): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(`SELECT id FROM stok_acilis_satiri WHERE sayim_id = $1 AND durum <> 'iptal' ORDER BY id`, [sayimId])).map((x) => x.id);
// Palet no oturumda (malzeme, tedarikçi lotu) başına sıradır; iptal edilen satırın numarası yeniden verilmez (etiketi basılmış olabilir).
export const sonrakiPaletNo = async (db: Db, a: { sayimId: number; malzemeId: number; tedarikciPartiNo: string | null }): Promise<number> => (await db.tek<{ n: number }>(
  `SELECT coalesce(max(palet_no), 0)::int + 1 AS n FROM stok_acilis_satiri
    WHERE sayim_id = $1 AND malzeme_id = $2 AND tedarikci_parti_no IS NOT DISTINCT FROM $3::text`, [a.sayimId, a.malzemeId, a.tedarikciPartiNo]))!.n;
export interface AcilisSatiriYeni {
  sayimId: number; kaynakKimligi: string; konumId: number; malzemeId: number; lotNo: string | null; paletNo: number; miktar: string;
  tedarikciPartiNo: string | null; dokumNo: string | null; sertifikaNo: string | null; sonKullanma: string | null;
  durum: 'bekliyor' | 'yazildi'; beklemeNedeni: string | null; partiId: number | null; hareketId: number | null; kisiId: number;
}
export const acilisSatiriYaz = async (db: Db, s: AcilisSatiriYeni): Promise<number> => (await db.tek<{ id: number }>(
  `INSERT INTO stok_acilis_satiri (sayim_id, kaynak_kimligi, konum_id, malzeme_id, lot_no, palet_no, miktar, tedarikci_parti_no, dokum_no, sertifika_no,
     son_kullanma, durum, bekleme_nedeni, parti_id, hareket_id, kisi_id)
   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING id`,
  [s.sayimId, s.kaynakKimligi, s.konumId, s.malzemeId, s.lotNo, s.paletNo, s.miktar, s.tedarikciPartiNo, s.dokumNo, s.sertifikaNo, s.sonKullanma, s.durum,
    s.beklemeNedeni, s.partiId, s.hareketId, s.kisiId]))!.id;
// Koşullu: yalnız hâlâ iptal edilmemiş satır iptal olur; dönen satır yoksa başka istek önce davrandı.
export const acilisSatiriIptal = async (db: Db, a: { id: number; kisiId: number; iptalHareketId: number | null }): Promise<boolean> =>
  (await db.tek(`UPDATE stok_acilis_satiri SET durum = 'iptal', iptal_eden_id = $2, iptal_zamani = now(), iptal_hareket_id = $3, surum = surum + 1
                  WHERE id = $1 AND durum <> 'iptal' RETURNING id`, [a.id, a.kisiId, a.iptalHareketId])) !== null;

// 4596 D2: satırın kart durumunu okuması ile kart onayının bekleyenleri yazması aynı kartta sıraya girer: onaydan hemen önce okunan
// "taslak" satırı onayın taramasından kaçmaz (satır yazımı kilidi bekler, sonra kartı onaylı okur).
export async function acilisKartKilidi(db: Db, malzemeId: number): Promise<void> {
  await islemKilidiAl(db, 'stok.acilis-kart', malzemeId);
}
// Onay, bekleyen satırların oturumlarını satırlardan önce ve kimlik sırasıyla kilitler (kart -> oturum -> satır).
export const kartinBekleyenOturumlari = async (db: Db, malzemeId: number): Promise<number[]> => (await db.sorgu<{ id: number; durum: AcilisSatirDurumu }>(
  `SELECT DISTINCT sayim_id AS id FROM stok_acilis_satiri WHERE malzeme_id = $1 AND durum = 'bekliyor' ORDER BY 1`, [malzemeId])).map((x) => x.id);
export const kartinBekleyenAcilisSatirlari = (db: Db, malzemeId: number): Promise<AcilisSatiriHam[]> =>
  db.sorgu(`${SATIR} WHERE a.malzeme_id = $1 AND a.durum = 'bekliyor' ORDER BY a.id FOR UPDATE OF a`, [malzemeId]);
// Koşullu (Risk R-3): yalnız hâlâ bekleyen satır yazılır; dönen yoksa başka istek önce yazdı ya da iptal etti.
export const acilisSatiriYazildi = async (db: Db, a: { id: number; partiId: number | null; hareketId: number }): Promise<boolean> =>
  (await db.tek(`UPDATE stok_acilis_satiri SET durum = 'yazildi', parti_id = $2, hareket_id = $3, bekleme_nedeni = NULL, surum = surum + 1
                  WHERE id = $1 AND durum = 'bekliyor' RETURNING id`, [a.id, a.partiId, a.hareketId])) !== null;
export const acilisSatiriNedeni = async (db: Db, id: number, neden: string): Promise<void> => {
  await db.sorgu(`UPDATE stok_acilis_satiri SET bekleme_nedeni = $2, surum = surum + 1 WHERE id = $1 AND durum = 'bekliyor' AND bekleme_nedeni IS DISTINCT FROM $2`,
    [id, neden.slice(0, 300)]);
};

// 4596 D3: etiket için satırlar ve oturumun belge no'su; olmayan kimlik dönmez.
export const acilisSatirlariIdlerle = (db: Db, idler: readonly number[]): Promise<(AcilisSatiriHam & { belgeNo: string | null })[]> =>
  (idler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT x.*, m.no AS "belgeNo" FROM (${SATIR} WHERE a.id = ANY($1::int[])) x JOIN stok_acilis_sayimi s ON s.id = x."sayimId"
       LEFT JOIN stok_mal_kabul m ON m.id = s.mal_kabul_id ORDER BY x.id`, [[...idler]]));

// Logo farkı: oturumda sayılan miktar malzeme başına (stoğa yazılan ve kart onayı bekleyen; iptal hariç).
export function acilisSayilanToplamlari(db: Db, sayimId: number): Promise<{ malzemeId: number; miktar: string }[]> {
  return db.sorgu(
    `SELECT malzeme_id AS "malzemeId", sum(miktar)::text AS miktar FROM stok_acilis_satiri
      WHERE sayim_id = $1 AND durum <> 'iptal' GROUP BY malzeme_id ORDER BY malzeme_id`,
    [sayimId],
  );
}

// 4596 D5: açılış görüntüsünün anahtarları ve aynı anahtarın bugünkü bakiyesi (yoksa 0). Sıra kilit sırasıdır (malzeme, konum, parti).
export interface AcilisBitirAnahtariHam {
  malzemeId: number; konumId: number; konumKod: string; konumTuru: KonumTuru; partiId: number | null; lotNo: string | null; statuId: number | null;
  kaliteDurumu: 'serbest' | 'karar_bekliyor' | 'sartli' | 'red'; acilis: string; simdiki: string;
}
export const acilisBitirAnahtarlari = (db: Db, sayimId: number): Promise<AcilisBitirAnahtariHam[]> => db.sorgu(
  `SELECT g.malzeme_id AS "malzemeId", g.konum_id AS "konumId", k.kod AS "konumKod", k.tur AS "konumTuru", g.parti_id AS "partiId", p.lot_no AS "lotNo",
          g.statu_id AS "statuId", g.kalite_durumu AS "kaliteDurumu", g.miktar::text AS acilis, COALESCE(b.miktar, 0)::text AS simdiki
     FROM stok_acilis_goruntusu g JOIN stok_konum k ON k.id = g.konum_id LEFT JOIN stok_parti p ON p.id = g.parti_id
     LEFT JOIN stok_bakiye b ON b.malzeme_id = g.malzeme_id AND b.konum_id = g.konum_id AND b.parti_id IS NOT DISTINCT FROM g.parti_id
          AND b.statu_id IS NOT DISTINCT FROM g.statu_id AND b.kalite_durumu = g.kalite_durumu
    WHERE g.sayim_id = $1
    ORDER BY g.malzeme_id, g.konum_id, g.parti_id NULLS FIRST, g.statu_id NULLS FIRST, g.kalite_durumu`, [sayimId]);
export const acilisSayimiBitir = async (db: Db, a: { id: number; kisiId: number }): Promise<boolean> =>
  (await db.tek(`UPDATE stok_acilis_sayimi SET durum = 'bitti', bitis = now(), bitiren_id = $2, surum = surum + 1 WHERE id = $1 AND durum = 'acik' RETURNING id`,
    [a.id, a.kisiId])) !== null;
// 4596 D5: verilen kartlardan serbest stoğu emre ayrılmış (statüsüz rezerve) ya da açık "stoktan karşıla" isteği olanlar (tek sorgu).
export const acilisAyrilmisKartlar = async (db: Db, malzemeIdler: readonly number[]): Promise<number[]> => (malzemeIdler.length === 0 ? [] : (await db.sorgu<{ id: number }>(
  `SELECT malzeme_id AS id FROM stok_rezerve WHERE malzeme_id = ANY($1::int[]) AND statu_id IS NULL
   UNION SELECT malzeme_id FROM stok_ayirma_istegi WHERE malzeme_id = ANY($1::int[]) AND durum IN ('bekliyor', 'ayrildi')`, [malzemeIdler])).map((r) => r.id));

// 4596 M7: bekleyen paleti olan kartlar (bütün oturumlar), palet sayısı ve toplamıyla; kart durumu çağıranda süzülür.
export const acilisBekleyenKartlari = (db: Db, enCok: number): Promise<{ malzemeId: number; palet: number; miktar: string }[]> => db.sorgu(
  `SELECT malzeme_id AS "malzemeId", count(*)::int AS palet, sum(miktar)::text AS miktar FROM stok_acilis_satiri
    WHERE durum = 'bekliyor' GROUP BY malzeme_id ORDER BY max(id) DESC LIMIT $1`, [enCok]);
export const kartinYazilmisAcilisSatiri = async (db: Db, malzemeId: number): Promise<number> => (await db.tek<{ n: number }>(
  `SELECT count(*)::int AS n FROM stok_acilis_satiri WHERE malzeme_id = $1 AND durum = 'yazildi'`, [malzemeId]))!.n;
// Taslak kartın bütün satırları hedef karta geçer (iptal satırı da: taslak kart iptal edilirken satır yabancı anahtarla tutmasın); bekleyenin
// miktarı çarpanla hedefin birimine çevrilir, eski bekleme nedeni silinir (hedef kartla yeniden denetlenir). Lot no değişmez.
export const acilisSatirlariniTasi = async (db: Db, a: { taslakId: number; hedefId: number; carpan: string }): Promise<number[]> => (await db.sorgu<{ id: number; durum: AcilisSatirDurumu }>(
  `UPDATE stok_acilis_satiri SET malzeme_id = $2,
          miktar = CASE WHEN durum = 'bekliyor' THEN round(miktar * $3::numeric, 3) ELSE miktar END,
          bekleme_nedeni = CASE WHEN durum = 'bekliyor' THEN NULL ELSE bekleme_nedeni END, surum = surum + 1
    WHERE malzeme_id = $1 AND durum IN ('bekliyor', 'iptal') RETURNING id, durum`, [a.taslakId, a.hedefId, a.carpan]))
  .filter((x) => x.durum === 'bekliyor').map((x) => x.id);
export const acilisSatirDurumlari = (db: Db, idler: readonly number[]): Promise<{ id: number; durum: AcilisSatirDurumu }[]> =>
  (idler.length === 0 ? Promise.resolve([]) : db.sorgu('SELECT id, durum FROM stok_acilis_satiri WHERE id = ANY($1::int[])', [[...idler]]));

// 4596 M8: tekrar sayım görevleri. Açık görev satır başına tektir (kısmi tekil dizin); durum geçişleri koşullu yazılır.
export interface AcilisTekrarHam {
  id: number; satirId: number; sayimId: number; durum: 'bekliyor' | 'karar' | 'esit' | 'secildi' | 'iptal'; isteyenId: number; sayanId: number | null;
  ikinciMiktar: string | null; ilkSayanId: number; satirMiktar: string; satirDurumu: AcilisSatirDurumu; lotNo: string | null; paletNo: number;
  konumKod: string; malzemeId: number; surum: number;
}
const TEKRAR = `SELECT t.id, t.satir_id AS "satirId", a.sayim_id AS "sayimId", t.durum, t.isteyen_id AS "isteyenId", t.sayan_id AS "sayanId",
  t.ikinci_miktar::text AS "ikinciMiktar", a.kisi_id AS "ilkSayanId", a.miktar::text AS "satirMiktar", a.durum AS "satirDurumu", a.lot_no AS "lotNo",
  a.palet_no AS "paletNo", k.kod AS "konumKod", a.malzeme_id AS "malzemeId", t.surum
  FROM stok_acilis_tekrar t JOIN stok_acilis_satiri a ON a.id = t.satir_id JOIN stok_konum k ON k.id = a.konum_id`;
export const acilisTekrarlari = (db: Db, sayimId: number): Promise<AcilisTekrarHam[]> =>
  db.sorgu(`${TEKRAR} WHERE a.sayim_id = $1 AND t.durum IN ('bekliyor', 'karar') ORDER BY t.id`, [sayimId]);
export const acilisTekrarBul = (db: Db, id: number, kilit = false): Promise<AcilisTekrarHam | null> =>
  db.tek(`${TEKRAR} WHERE t.id = $1${kilit ? ' FOR UPDATE OF t' : ''}`, [id]);
export const acilisTekrarAc = async (db: Db, a: { satirId: number; kisiId: number }): Promise<number | null> => (await db.tek<{ id: number }>(
  `INSERT INTO stok_acilis_tekrar (satir_id, isteyen_id) VALUES ($1, $2) ON CONFLICT (satir_id) WHERE durum IN ('bekliyor', 'karar') DO NOTHING RETURNING id`,
  [a.satirId, a.kisiId]))?.id ?? null;
export const acilisTekrarSayildi = async (db: Db, a: { id: number; kisiId: number; miktar: string; esit: boolean }): Promise<boolean> => (await db.tek(
  `UPDATE stok_acilis_tekrar SET sayan_id = $2, ikinci_miktar = $3, sayim_zamani = now(), durum = CASE WHEN $4 THEN 'esit' ELSE 'karar' END, surum = surum + 1
    WHERE id = $1 AND durum = 'bekliyor' RETURNING id`, [a.id, a.kisiId, a.miktar, a.esit])) !== null;
export const acilisTekrarSecildi = async (db: Db, a: { id: number; kisiId: number; taban: string; secilen: string; hareketId: number | null }): Promise<boolean> => (await db.tek(
  `UPDATE stok_acilis_tekrar SET durum = 'secildi', taban_miktar = $3, secilen_miktar = $4, fark_hareket_id = $5, karar_veren_id = $2, karar_zamani = now(), surum = surum + 1
    WHERE id = $1 AND durum = 'karar' RETURNING id`, [a.id, a.kisiId, a.taban, a.secilen, a.hareketId])) !== null;
// İptal açık görevi kapatır; satır iptalinde satırın açık görevi de kapanır.
export const acilisTekrarIptal = async (db: Db, a: { id?: number; satirId?: number; kisiId: number }): Promise<number> => (await db.sorgu(
  `UPDATE stok_acilis_tekrar SET durum = 'iptal', karar_veren_id = $3, karar_zamani = now(), surum = surum + 1
    WHERE (id = $1 OR satir_id = $2) AND durum IN ('bekliyor', 'karar') RETURNING id`, [a.id ?? null, a.satirId ?? null, a.kisiId])).length;
export const acilisSatirMiktari = async (db: Db, a: { id: number; miktar: string }): Promise<void> => {
  await db.sorgu('UPDATE stok_acilis_satiri SET miktar = $2, surum = surum + 1 WHERE id = $1', [a.id, a.miktar]);
};
