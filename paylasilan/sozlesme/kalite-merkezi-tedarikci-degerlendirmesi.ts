// 4513: tedarikçi değerlendirme durumu (ilk değerlendirme prosedürü). Durumun sahibi Kalite Merkezi'dir (236 a); satın alma teklif ve
// siparişte tedarikçiyi bu durumla süzer. Değer listesi ve seçilebilirlik tek yerdedir: sunucu ve ekran aynı tabloyu okur.
export const TD_DURUMLARI = [
  'aday', 'onay_bekliyor', 'onayli', 'sartli_onayli', 'uygun_degil', 'askida', 'listeden_cikarildi', 'kapsam_disi',
] as const;
export type TdDurumu = (typeof TD_DURUMLARI)[number];

export const TD_DURUM_ADLARI: Readonly<Record<TdDurumu, string>> = {
  aday: 'Aday',
  onay_bekliyor: 'Onay bekliyor',
  onayli: 'Onaylı',
  sartli_onayli: 'Şartlı onaylı',
  uygun_degil: 'Uygun değil',
  askida: 'Askıda',
  listeden_cikarildi: 'Listeden çıkarıldı',
  kapsam_disi: 'Kapsam dışı',
};

// Teklif istenebilir mi; sipariş verilebilir mi. 'uyari': sipariş verilir, uyarı gösterilir ve kişi ile zaman kaydedilir.
export type TdSecim = 'evet' | 'uyari' | 'hayir';
export const TD_SECILEBILIRLIK: Readonly<Record<TdDurumu, { teklif: 'evet' | 'hayir'; siparis: TdSecim }>> = {
  aday: { teklif: 'evet', siparis: 'hayir' },
  onay_bekliyor: { teklif: 'evet', siparis: 'hayir' },
  onayli: { teklif: 'evet', siparis: 'evet' },
  sartli_onayli: { teklif: 'evet', siparis: 'uyari' },
  uygun_degil: { teklif: 'hayir', siparis: 'hayir' },
  askida: { teklif: 'hayir', siparis: 'hayir' },
  listeden_cikarildi: { teklif: 'hayir', siparis: 'hayir' },
  kapsam_disi: { teklif: 'evet', siparis: 'evet' },
};

// 'kalite_kaydi': değerlendirme kaydı henüz yok; durum Kalite Merkezi tedarikçi kaydının "Onay durumu" alanından okunur.
// 'degerlendirme': ilk ya da yeniden değerlendirme kaydından. Puan ve tarih yoksa null; sıfır uydurulmaz.
export const TD_KAYNAKLARI = ['kalite_kaydi', 'degerlendirme'] as const;
export type TdKaynagi = (typeof TD_KAYNAKLARI)[number];

export type TdFirmaDurumu = {
  durum: TdDurumu;
  kaynak: TdKaynagi;
  ilkPuan: number | null;
  anlikPuan: number | null;
  sonrakiDegerlendirme: string | null;
};
