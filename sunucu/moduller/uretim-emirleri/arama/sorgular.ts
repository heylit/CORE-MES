import type { Db } from '#cekirdek/db.ts';
import { aramaSade, basDeseni, icindeDeseni } from '#paylasilan/kayit-aramasi.ts';
import type { EmirDurumu } from '#paylasilan/sozlesme/uretim-emirleri.ts';

export interface EmirAramaSatiri {
  id: number;
  emirNo: string;
  parcaNo: string | null;
  parcaAd: string | null;
  durum: EmirDurumu;
  // Adımlı emirde satır adımlar arasında 'planli' kalır; görünen durum bundan çıkar (kurallar.ts gorunenDurum).
  baslamis: boolean;
}

const BASLAMIS = (e: string): string =>
  `EXISTS (SELECT 1 FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = ${e}.id AND i.durum <> 'bekliyor') AS baslamis`;

// Metin emir no'da, parça no'da ya da parça adında geçer. Eşleşme çekirdeğin sadeleştirme kuralıyladır (`arama_sade`; büyük-küçük ve
// Türkçe harf farkı yok): ILIKE C.UTF-8'de "FLANŞ"ı "flans" ile bulmaz. Emir no'su tam tutan önce, baştan tutan sonra, sonra yeniden eskiye.
export function emirAra(db: Db, metin: string, sinir: number, gizli: readonly number[]): Promise<EmirAramaSatiri[]> {
  return db.sorgu<EmirAramaSatiri>(
    `SELECT id, emir_no AS "emirNo", parca_no AS "parcaNo", parca_ad AS "parcaAd", durum, ${BASLAMIS('uretim_emri')} FROM uretim_emri
      WHERE (public.arama_sade(emir_no) LIKE $1 OR public.arama_sade(parca_no) LIKE $1 OR public.arama_sade(parca_ad) LIKE $1)
        AND NOT (id = ANY($4::int[]))
      ORDER BY (public.arama_sade(emir_no) = $2) DESC, (public.arama_sade(emir_no) LIKE $5) DESC, id DESC LIMIT $3`,
    [icindeDeseni(metin), aramaSade(metin), sinir, [...gizli], basDeseni(metin)],
  );
}

// Operatörün gördüğü emir: istasyonda adımı olan (adımsız emirde emrin istasyonu) planlı ya da başlamış emir.
const ISTASYONDA = (istasyon: string): string => `e.durum IN ('planli', 'basladi') AND NOT e.ust_kayit
        AND (e.istasyon_id = ${istasyon} OR EXISTS (SELECT 1 FROM uretim_emirleri_is_emri a WHERE a.uretim_emri_id = e.id AND a.istasyon_id = ${istasyon}))`;

// Operatörün araması: aynı eşleşme, yalnız istasyonda adımı olan (adımsız emirde emrin istasyonu) planlı ya da başlamış emir. Partilere
// dağıtılmış ana emir (4282 üst kayıt) üretmez, gelmez.
export function istasyondaEmirAra(db: Db, metin: string, istasyonId: number, sinir: number, gizli: readonly number[]): Promise<EmirAramaSatiri[]> {
  return db.sorgu<EmirAramaSatiri>(
    `SELECT e.id, e.emir_no AS "emirNo", e.parca_no AS "parcaNo", e.parca_ad AS "parcaAd", e.durum, ${BASLAMIS('e')} FROM uretim_emri e
      WHERE ${ISTASYONDA('$3')}
        AND (public.arama_sade(e.emir_no) LIKE $1 OR public.arama_sade(e.parca_no) LIKE $1 OR public.arama_sade(e.parca_ad) LIKE $1)
        AND NOT (e.id = ANY($5::int[]))
      ORDER BY (public.arama_sade(e.emir_no) = $2) DESC, (public.arama_sade(e.emir_no) LIKE $6) DESC, e.id DESC LIMIT $4`,
    [icindeDeseni(metin), aramaSade(metin), istasyonId, sinir, [...gizli], basDeseni(metin)],
  );
}

// Verilen emirlerden aramada çıkabilecek olanlar; istasyonId null ise bütün emirler görülür.
export function gorunenleriSec(db: Db, idler: readonly number[], istasyonId: number | null, gizli: readonly number[]): Promise<{ id: number; emirNo: string }[]> {
  return db.sorgu(
    `SELECT e.id, e.emir_no AS "emirNo" FROM uretim_emri e
      WHERE e.id = ANY($1::int[]) AND NOT (e.id = ANY($2::int[])) AND ($3::int IS NULL OR (${ISTASYONDA('$3')})) ORDER BY e.id`,
    [[...idler], [...gizli], istasyonId],
  );
}
