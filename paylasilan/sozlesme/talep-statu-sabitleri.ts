// 4416 a: kullanıcıya görünen talep statüsü; saklanmaz, durumdan ve kalemlerin sipariş/teslim hâlinden hesaplanır (sunucu, talepStatusu).
// on_talep ayrı kayıttır (plan ve fason ön talepleri); aynı ad listesinden etiket alır.
export const TALEP_STATULERI = ['on_talep', 'onay_bekliyor', 'satin_almada', 'teklifte', 'secim_onayinda', 'kismi_sipariste', 'sipariste', 'kismi_geldi',
  'karsilandi', 'iptal'] as const;
export type TalepStatusu = (typeof TALEP_STATULERI)[number];
export const TALEP_STATU_ADLARI: Readonly<Record<TalepStatusu, string>> = {
  on_talep: 'Ön talep', onay_bekliyor: 'Onay bekliyor', satin_almada: 'Satın almada', teklifte: 'Teklifte', secim_onayinda: 'Seçim onayında',
  kismi_sipariste: 'Kısmi siparişte', sipariste: 'Siparişte', kismi_geldi: 'Kısmi geldi', karsilandi: 'Karşılandı', iptal: 'İptal',
};
