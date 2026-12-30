import { TALEP_KAPANIS_ADLARI } from '../siparis-kapanisi.ts';

// 4416 a: kullanıcıya görünen talep statüsü; saklanmaz, durumdan ve kalemlerin sipariş/teslim hâlinden hesaplanır (sunucu, talepStatusu).
// on_talep ayrı kayıttır (plan ve fason ön talepleri); aynı ad listesinden etiket alır.
export const TALEP_STATULERI = ['on_talep', 'planlama_onayinda', 'onay_bekliyor', 'onayi_kaldirildi', 'satin_almada', 'teklifte', 'secim_onayinda', 'teklif_onaylandi', 'kismi_sipariste', 'sipariste', 'kismi_geldi',
  'gelmeden_kapatildi', 'kalani_kapatildi', 'karsilandi', 'iptal'] as const;
export type TalepStatusu = (typeof TALEP_STATULERI)[number];
export const TALEP_STATU_ADLARI: Readonly<Record<TalepStatusu, string>> = {
  on_talep: 'Ön talep', planlama_onayinda: '1. onay bekliyor', onay_bekliyor: '2. onay bekliyor', onayi_kaldirildi: 'Onayı kaldırıldı', satin_almada: 'Satın almada', teklifte: 'Teklifte', secim_onayinda: 'Teklif onayında', teklif_onaylandi: 'Teklif onaylandı',
  kismi_sipariste: 'Kısmi siparişte', sipariste: 'Siparişte', kismi_geldi: 'Kısmi geldi', 
  gelmeden_kapatildi: TALEP_KAPANIS_ADLARI.gelmeden, kalani_kapatildi: TALEP_KAPANIS_ADLARI.kalani, karsilandi: 'Karşılandı', iptal: 'İptal',
};
