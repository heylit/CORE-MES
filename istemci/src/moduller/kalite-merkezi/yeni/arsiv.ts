import { ayEkle, bugun } from './kurallar.ts';
import { KAPALI } from './sabitler.ts';
import type { KmKayit, KmKoleksiyonTipleri } from './tipler.ts';

export const ARSIV_AYI = 24;
export type ArsivKolu = 'ncr' | 'capa' | 'vir' | 'insp' | 'lot' | 'frm';

const KAPANDI: { [K in ArsivKolu]: (r: KmKoleksiyonTipleri[K]) => boolean } = {
  ncr: (r) => r.durum === KAPALI,
  capa: (r) => r.durum === KAPALI,
  vir: (r) => r.durum === KAPALI,
  insp: (r) => r.sonuc === 'Kabul' || r.sonuc === 'Ret',
  lot: (r) => r.tip !== 'reset' && !!r.karar,
  frm: (r) => r.durum === 'Onaylandı',
};

// Listenin Arşiv süzgeci (5364): kapanışından, kapanış günü yazılı değilse son yazılışından 24 ay geçmiş kayıt ile eskiden elle arşivlenmiş
// kapalı kayıt. Açılış gününe bakılmaz: iki yıl açık kalan iş kapandığı gün listeden düşmesin. Açık ya da günü bilinmeyen kayıt arşivlik değildir.
export function arsivlikMi<K extends ArsivKolu>(kol: K, r: KmKoleksiyonTipleri[K], simdi: string = bugun()): boolean {
  if (!KAPANDI[kol](r)) return false;
  const { arsiv, kapanis, _degisti } = r as KmKayit;
  if (arsiv === true) return true;
  const kapandi = (typeof kapanis === 'string' && kapanis) || _degisti;
  return !!kapandi && kapandi.slice(0, 10) < ayEkle(simdi, -ARSIV_AYI);
}
