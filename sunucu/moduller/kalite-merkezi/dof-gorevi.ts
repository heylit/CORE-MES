import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { bildirimGonder, bildirimKapat } from '../bildirim/disari.ts';
import { kisilerinIslemleri } from '../kisiler/disari.ts';
import { ARSIV_ALANI, DOF_KOLEKSIYONU, dofKapanisaHazir, dofSorumlusu, kapanmisDenetimDofuMu, kapanmisKayitMi } from './kurallar.ts';
import { bagliBelgeAdlari, kayitGovdesi } from './sorgular.ts';

type Govde = Record<string, unknown>;
const VERILDI = 'kalite-merkezi.dof-verildi';
const KAPANIS = 'kalite-merkezi.dof-kapanis-bekliyor';
const dofYolu = (kimlik: string): `/${string}` => `/kalite-merkezi/dof?ac=${encodeURIComponent(kimlik)}`;
const KALITE_GOREN = ['kalite-merkezi.oku', 'kalite-merkezi.yaz'] as const;

// Denetim bulgusunun DÖF'ü sorumlusuna görevdir. Kalite sayfasını açamayan sorumluya bağlantı verilmez; ne görüldüğü metindedir.
// Kaydı açan sorumlu kendine görev almaz; duran görev yenilenirken (haric null) yapan sorumlunun görevi de yazılır.
export async function dofVerildiBildir(db: Db, haric: number | null, d: { kimlik: string; no: string; baslik: string; termin: string; sorumluId: number }): Promise<void> {
  const islemler = (await kisilerinIslemleri(db)).get(d.sorumluId);
  const gorur = KALITE_GOREN.some((i) => islemler?.includes(i) === true);
  await bildirimGonder(db, {
    tur: VERILDI, kayitNo: d.no, baslik: `${d.no}: düzeltici faaliyet size verildi`, metin: d.termin === '' ? d.baslik : `Son gün ${d.termin.split('-').reverse().join('.')}. ${d.baslik}`,
    ...(gorur ? { yol: dofYolu(d.kimlik) } : {}), kaynakKimlik: d.kimlik, kisiler: [d.sorumluId], haric,
  });
}

const acikSorumlu = (g: Govde | null): number | null =>
  g === null || kapanmisKayitMi(DOF_KOLEKSIYONU, g) || g[ARSIV_ALANI] === true ? null : dofSorumlusu(g);

// DÖF kapanınca, silinince, arşivlenince ya da başka sorumluya verilince kişinin görevi ve hatırlatması kalkar. yeni null ise silmedir.
// Termin değişince ya da DÖF kişiye geri verilince görev yeni günüyle yeniden düşer: eski görev yanlış günü söylerdi.
async function sorumluGorevi(db: Db, kisiId: number, kimlik: string, onceki: Govde | null, yeni: Govde | null): Promise<void> {
  if (onceki === null) return;
  const simdi = acikSorumlu(yeni);
  const ayni = simdi === acikSorumlu(onceki);
  if (ayni && (simdi === null || String(yeni?.termin ?? '') === String(onceki.termin ?? ''))) return;
  for (const tur of [VERILDI, 'kalite-merkezi.dof-termini'] as const) await bildirimKapat(db, { tur, kaynakKimlik: kimlik });
  if (simdi !== null && yeni !== null) {
    await dofVerildiBildir(db, ayni ? null : kisiId, { kimlik, no: String(yeni.no ?? kimlik), baslik: String(yeni.baslik ?? ''), termin: String(yeni.termin ?? ''), sorumluId: simdi });
  }
}

const ekliDof = (g: Govde | null): string | null => {
  const b = g?.bagli as { col?: unknown; id?: unknown } | null | undefined;
  return b?.col === DOF_KOLEKSIYONU && typeof b.id === 'string' ? b.id : null;
};

export async function kapaliDofEkiMi(db: Db, koleksiyon: string, onceki: Govde | null): Promise<boolean> {
  const dof = koleksiyon === 'belge' ? ekliDof(onceki) : null;
  return dof !== null && kapanmisDenetimDofuMu(await kayitGovdesi(db, DOF_KOLEKSIYONU, dof));
}

// Kapanışı bekleyen denetim DÖF'ü kapatabilenlere görevdir. Kanıt ek de olabildiğinden ekin eklenmesi ve silinmesi de sayılır.
async function kapanisGorevi(db: Db, kullanici: Kullanici, dof: string, onceki: Govde | null, yeni: Govde | null, oncekiEk: number, ek: number): Promise<void> {
  const once = onceki !== null && dofKapanisaHazir(onceki, oncekiEk > 0);
  if (yeni === null || !dofKapanisaHazir(yeni, ek > 0)) {
    if (once) await bildirimKapat(db, { tur: KAPANIS, kaynakKimlik: dof });
  } else if (!once) {
    const no = String(yeni.no ?? dof);
    await bildirimGonder(db, {
      tur: KAPANIS, kayitNo: no, baslik: `${no}: düzeltici faaliyet kapanışını bekliyor`, metin: String(yeni.baslik ?? ''), yol: dofYolu(dof), kaynakKimlik: dof, haric: kullanici.id,
    });
  }
}

export async function dofGorevleri(db: Db, kullanici: Kullanici, koleksiyon: string, kimlik: string, onceki: Govde | null, yeni: Govde | null): Promise<void> {
  if (koleksiyon === DOF_KOLEKSIYONU) {
    await sorumluGorevi(db, kullanici.id, kimlik, onceki, yeni);
    const ek = (await bagliBelgeAdlari(db, DOF_KOLEKSIYONU, kimlik)).length;
    await kapanisGorevi(db, kullanici, kimlik, onceki, yeni, ek, ek);
    return;
  }
  if (koleksiyon !== 'belge') return;
  for (const dof of new Set([ekliDof(onceki), ekliDof(yeni)])) {
    const govde = dof === null ? null : await kayitGovdesi(db, DOF_KOLEKSIYONU, dof);
    if (dof === null || govde === null) continue;
    const ek = (await bagliBelgeAdlari(db, DOF_KOLEKSIYONU, dof)).length;
    await kapanisGorevi(db, kullanici, dof, govde, govde, ek - Number(ekliDof(yeni) === dof) + Number(ekliDof(onceki) === dof), ek);
  }
}
