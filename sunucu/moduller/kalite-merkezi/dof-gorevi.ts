import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { bildirimGonder, bildirimKapat } from '../bildirim/disari.ts';
import { kisilerinIslemleri } from '../kisiler/disari.ts';
import { ARSIV_ALANI, DOF_KOLEKSIYONU, dofSorumlusu, kapanmisKayitMi } from './kurallar.ts';

type Govde = Record<string, unknown>;
const VERILDI = 'kalite-merkezi.dof-verildi';
const KALITE_GOREN = ['kalite-merkezi.oku', 'kalite-merkezi.yaz'] as const;

// Denetim bulgusunun DÖF'ü sorumlusuna görevdir. Kalite sayfasını açamayan sorumluya bağlantı verilmez; ne görüldüğü metindedir.
export async function dofVerildiBildir(db: Db, kullanici: Kullanici, d: { kimlik: string; no: string; baslik: string; termin: string; sorumluId: number }): Promise<void> {
  const islemler = (await kisilerinIslemleri(db)).get(d.sorumluId);
  const gorur = KALITE_GOREN.some((i) => islemler?.includes(i) === true);
  await bildirimGonder(db, {
    tur: VERILDI, kayitNo: d.no, baslik: `${d.no}: düzeltici faaliyet size verildi`, metin: `Son gün ${d.termin.split('-').reverse().join('.')}. ${d.baslik}`,
    ...(gorur ? { yol: '/kalite-merkezi/dof' as const } : {}), kaynakKimlik: d.kimlik, kisiler: [d.sorumluId], haric: kullanici.id,
  });
}

// DÖF kapanınca, silinince, arşivlenince ya da başka sorumluya verilince kişinin görevi ve hatırlatması kalkar. yeni null ise silmedir.
export async function dofGoreviniKapat(db: Db, koleksiyon: string, kimlik: string, onceki: Govde | null, yeni: Govde | null): Promise<void> {
  if (koleksiyon !== DOF_KOLEKSIYONU || onceki === null || dofSorumlusu(onceki) === null) return;
  if (yeni !== null && !kapanmisKayitMi(koleksiyon, yeni) && yeni[ARSIV_ALANI] !== true && dofSorumlusu(yeni) === dofSorumlusu(onceki)) return;
  for (const tur of [VERILDI, 'kalite-merkezi.dof-termini'] as const) await bildirimKapat(db, { tur, kaynakKimlik: kimlik });
}
