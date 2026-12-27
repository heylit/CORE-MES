import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { Soru } from '#paylasilan/sozlesme/denetim-sorulari.ts';
import type { BulguSeviyesi, CevapKaydi, CevapSonucu, IcDenetimDurumu } from '#paylasilan/sozlesme/ic-denetimler.ts';

// İç denetimlerin SQL'i. Bitenin değişmezliği ve cevapla bitirmenin sırası veritabanı tetikleyicisindedir (göç 4881 D2b).

export interface DenetimKaydi {
  id: number; yil: number; sira: number; departmanNo: number; departmanAd: string | null; listeId: number; listeAd: string; soruSurumuId: number | null;
  denetciId: number; planTarihi: string; durum: IcDenetimDurumu; baslama: string | null; bitis: string | null; bitirenId: number | null;
  iptalNedeni: string | null; iptal: string | null; iptalEdenId: number | null; surum: number; soruSayisi: number | null; cevapSayisi: number; uygunDegil: number;
}
const DENETIM = `
  SELECT d.id, d.yil, d.sira, d.departman_no AS "departmanNo", d.departman_ad AS "departmanAd", d.liste_id AS "listeId", l.ad AS "listeAd",
         d.soru_surumu_id AS "soruSurumuId", d.denetci_id AS "denetciId", d.plan_tarihi::text AS "planTarihi", d.durum,
         ${zamanMetni('d.baslama')} AS baslama, ${zamanMetni('d.bitis')} AS bitis, d.bitiren_id AS "bitirenId",
         d.iptal_nedeni AS "iptalNedeni", ${zamanMetni('d.iptal')} AS iptal, d.iptal_eden_id AS "iptalEdenId", d.surum,
         CASE WHEN d.soru_surumu_id IS NOT NULL THEN (SELECT count(*)::int FROM denetim_hazirlik_soru s WHERE s.surum_id = d.soru_surumu_id) END AS "soruSayisi",
         (SELECT count(*)::int FROM denetim_hazirlik_cevap c WHERE c.denetim_id = d.id) AS "cevapSayisi",
         (SELECT count(*)::int FROM denetim_hazirlik_cevap c WHERE c.denetim_id = d.id AND c.sonuc = 'uygun_degil') AS "uygunDegil"
    FROM denetim_hazirlik_denetim d JOIN denetim_hazirlik_soru_listesi l ON l.id = d.liste_id`;

export const denetimKayitlari = (db: Db): Promise<DenetimKaydi[]> => db.sorgu<DenetimKaydi>(`${DENETIM} ORDER BY d.plan_tarihi DESC, d.id DESC`);
export const denetimKaydi = (db: Db, id: number): Promise<DenetimKaydi | null> => db.tek<DenetimKaydi>(`${DENETIM} WHERE d.id = $1`, [id]);

// Cevap ve fotoğraf paylaşımlı, bitir ve iptal tam kilitler: cevapsız soru sayılırken araya cevap girmez. Sayım kilitten sonra okunur.
export async function denetimiKilitle(db: Db, id: number, kip: 'SHARE' | 'UPDATE'): Promise<DenetimKaydi | null> {
  const s = await db.tek<{ id: number }>(`SELECT id FROM denetim_hazirlik_denetim WHERE id = $1 FOR ${kip}`, [id]);
  return s === null ? null : denetimKaydi(db, id);
}

export interface PlanKaydi { departmanNo: number; listeId: number; denetciId: number; planTarihi: string }
export async function denetimEkle(db: Db, yil: number, g: PlanKaydi, kisiId: number): Promise<number> {
  await islemKilidiAl(db, 'denetim_hazirlik_denetim_no');
  const s = await db.tek<{ id: number }>(
    `INSERT INTO denetim_hazirlik_denetim (yil, sira, departman_no, liste_id, denetci_id, plan_tarihi, olusturan_id)
     SELECT $1, coalesce(max(sira), 0) + 1, $2, $3, $4, $5, $6 FROM denetim_hazirlik_denetim WHERE yil = $1 RETURNING id`,
    [yil, g.departmanNo, g.listeId, g.denetciId, g.planTarihi, kisiId],
  );
  if (s === null) throw new Error('Denetim yazılamadı.');
  return s.id;
}
export async function planiGuncelle(db: Db, id: number, g: PlanKaydi): Promise<void> {
  await db.sorgu(
    'UPDATE denetim_hazirlik_denetim SET departman_no = $2, liste_id = $3, denetci_id = $4, plan_tarihi = $5, surum = surum + 1 WHERE id = $1',
    [id, g.departmanNo, g.listeId, g.denetciId, g.planTarihi],
  );
}
export async function denetimiBaslat(db: Db, id: number, soruSurumuId: number, departmanAd: string): Promise<void> {
  await db.sorgu(
    "UPDATE denetim_hazirlik_denetim SET durum = 'suruyor', baslama = now(), soru_surumu_id = $2, departman_ad = $3, surum = surum + 1 WHERE id = $1",
    [id, soruSurumuId, departmanAd],
  );
}
export async function denetimiBitir(db: Db, id: number, kisiId: number): Promise<void> {
  await db.sorgu("UPDATE denetim_hazirlik_denetim SET durum = 'bitti', bitis = now(), bitiren_id = $2, surum = surum + 1 WHERE id = $1", [id, kisiId]);
}
export async function denetimiIptalEt(db: Db, id: number, kisiId: number, neden: string): Promise<void> {
  await db.sorgu(
    "UPDATE denetim_hazirlik_denetim SET durum = 'iptal', iptal = now(), iptal_eden_id = $2, iptal_nedeni = $3, surum = surum + 1 WHERE id = $1", [id, kisiId, neden],
  );
}

export const denetimSorulari = (db: Db, soruSurumuId: number): Promise<(Soru & { id: number })[]> =>
  db.sorgu<Soru & { id: number }>('SELECT id, metin, maddeler FROM denetim_hazirlik_soru WHERE surum_id = $1 ORDER BY sira', [soruSurumuId]);
export interface CevapSatiri {
  id: number; soruId: number; sonuc: CevapSonucu; gorulen: string | null; bakilmamaNedeni: string | null; sorumluId: number | null; takipTarihi: string | null;
  seviye: BulguSeviyesi | null; dofKimlik: string | null; cevaplayanId: number; zaman: string; surum: number; fotograflar: { ozet: string; ad: string }[];
}
export const cevaplar = (db: Db, denetimId: number): Promise<CevapSatiri[]> =>
  db.sorgu<CevapSatiri>(
    `SELECT c.id, c.soru_id AS "soruId", c.sonuc, c.gorulen, c.bakilmama_nedeni AS "bakilmamaNedeni", c.sorumlu_id AS "sorumluId",
            c.takip_tarihi::text AS "takipTarihi", c.seviye, c.dof_kimlik AS "dofKimlik", c.cevaplayan_id AS "cevaplayanId", ${zamanMetni('c.zaman')} AS zaman, c.surum,
            coalesce((SELECT jsonb_agg(jsonb_build_object('ozet', f.ozet, 'ad', f.ad) ORDER BY f.zaman, f.ozet)
                        FROM denetim_hazirlik_cevap_fotografi f WHERE f.cevap_id = c.id), '[]') AS fotograflar
       FROM denetim_hazirlik_cevap c WHERE c.denetim_id = $1`,
    [denetimId],
  );

// Beklenen sürüm 0 ise ilk cevaptır. Satır dönmezse araya başka cevap girmiştir; üstüne yazılmaz.
export async function cevapYaz(db: Db, denetimId: number, kisiId: number, g: CevapKaydi): Promise<{ id: number } | null> {
  const p = [denetimId, g.soruId, g.sonuc, g.gorulen, g.bakilmamaNedeni, g.sorumluId, g.takipTarihi, g.seviye, kisiId];
  if (g.surum === 0) {
    return db.tek<{ id: number }>(
      `INSERT INTO denetim_hazirlik_cevap (denetim_id, soru_id, sonuc, gorulen, bakilmama_nedeni, sorumlu_id, takip_tarihi, seviye, cevaplayan_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT ON CONSTRAINT denetim_hazirlik_cevap_tek DO NOTHING RETURNING id`, p,
    );
  }
  return db.tek<{ id: number }>(
    `UPDATE denetim_hazirlik_cevap SET sonuc = $3, gorulen = $4, bakilmama_nedeni = $5, sorumlu_id = $6, takip_tarihi = $7, seviye = $8,
            cevaplayan_id = $9, zaman = now(), surum = surum + 1
      WHERE denetim_id = $1 AND soru_id = $2 AND surum = $10 RETURNING id`, [...p, g.surum],
  );
}

// Denetim bitmeden hemen önce yazılır; biten denetimin cevabı değişmez.
export async function cevabaDofYaz(db: Db, cevapId: number, kimlik: string): Promise<void> {
  await db.sorgu('UPDATE denetim_hazirlik_cevap SET dof_kimlik = $2 WHERE id = $1', [cevapId, kimlik]);
}

// Aynı cevaba aynı anda gelen fotoğraflar sınırı birlikte aşmasın diye cevap satırı kilitlenir.
export const cevabiKilitle = (db: Db, denetimId: number, soruId: number): Promise<{ id: number } | null> =>
  db.tek<{ id: number }>('SELECT id FROM denetim_hazirlik_cevap WHERE denetim_id = $1 AND soru_id = $2 FOR UPDATE', [denetimId, soruId]);
export const fotografOzetleri = async (db: Db, cevapId: number): Promise<string[]> =>
  (await db.sorgu<{ ozet: string }>('SELECT ozet FROM denetim_hazirlik_cevap_fotografi WHERE cevap_id = $1', [cevapId])).map((f) => f.ozet);
export async function fotografEkle(db: Db, cevapId: number, ozet: string, ad: string, kisiId: number): Promise<void> {
  await db.sorgu('INSERT INTO denetim_hazirlik_cevap_fotografi (cevap_id, ozet, ad, ekleyen_id) VALUES ($1, $2, $3, $4)', [cevapId, ozet, ad, kisiId]);
}
export async function fotografKaldir(db: Db, cevapId: number, ozet: string): Promise<void> {
  await db.sorgu('DELETE FROM denetim_hazirlik_cevap_fotografi WHERE cevap_id = $1 AND ozet = $2', [cevapId, ozet]);
}
export const cevapKimligi = async (db: Db, denetimId: number, soruId: number): Promise<number | null> =>
  (await db.tek<{ id: number }>('SELECT id FROM denetim_hazirlik_cevap WHERE denetim_id = $1 AND soru_id = $2', [denetimId, soruId]))?.id ?? null;
