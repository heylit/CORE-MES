// Testler için: onay ve kendiliğinden dağıtma şoför ister; şoförün konu olmadığı testte her aktif araca ayrı bir şoför seçilir.
import type { Db } from '#cekirdek/db.ts';
import * as servis from './servis.ts';
import * as sorgu from './sorgular.ts';

export async function soforAc(db: Db, ad: string): Promise<number> {
  return (await db.tek<{ id: number }>('INSERT INTO kisi (ad) VALUES ($1) RETURNING id', [ad]))!.id;
}
export async function eksikSoforleriSec(db: Db, tarih: string): Promise<void> {
  const plan = await sorgu.planKilitle(db, tarih);
  if (plan === null || plan.onaylandi !== null) return;
  const soforlu = new Map((await sorgu.planAraclari(db, plan.id)).map((a) => [a.aracId, a]));
  for (const a of await sorgu.araclariGetir(db)) {
    const s = soforlu.get(a.id);
    if (a.aktif && s?.soforKisiId == null) await sorgu.seferYaz(db, plan.id, a.id, await soforAc(db, `Deneme Şoför ${a.ad}`), s?.cikisSaati ?? null);
  }
}
export const soforluOnayla: typeof servis.onayla = async (db, tarih, ...gerisi) => {
  await eksikSoforleriSec(db, tarih);
  return servis.onayla(db, tarih, ...gerisi);
};
export const soforluDagit: typeof servis.dagit = async (db, tarih, govde, ...gerisi) => {
  const yeni = govde.surum === null ? await sorgu.planOlustur(db, tarih, govde.amac) : null;
  await eksikSoforleriSec(db, tarih);
  return servis.dagit(db, tarih, yeni === null ? govde : { ...govde, surum: yeni.surum }, ...gerisi);
};
// Sonuç yalnız yola çıkmış araçta girilir; yola çıkışın konu olmadığı testte işin aracı önce yola çıkarılır.
export const yoldaSonuc: typeof servis.isDurumuDegistir = async (db, isId, govde, ...gerisi) => {
  if (govde.durum === 'tamamlandi' || govde.durum === 'yapilamadi') {
    await db.sorgu(
      `UPDATE sevkiyat_plan_araci pa SET yola_cikis = now(), yola_cikaran_kisi_id = pa.sofor_kisi_id
        WHERE pa.onaylandi IS NOT NULL AND pa.yola_cikis IS NULL AND EXISTS (
          SELECT 1 FROM sevkiyat_plan_duragi d WHERE d.plan_id = pa.plan_id AND d.arac_id = pa.arac_id AND d.sefer_no = pa.sefer_no AND d.is_id = $1)`, [isId]);
  }
  return servis.isDurumuDegistir(db, isId, govde, ...gerisi);
};
