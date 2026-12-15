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

// Teklif istenebilir mi; sipariş verilebilir mi. 'uyari': seçilir, uyarı gösterilir ve kişi ile zaman kaydedilir (4513 b, madde 7:
// onaylı ve onaysız seçilebilir; siparişte Askıda, Uygun değil ve Listeden çıkarıldı reddedilir).
export type TdSecim = 'evet' | 'uyari' | 'hayir';
export const TD_SECILEBILIRLIK: Readonly<Record<TdDurumu, { teklif: TdSecim; siparis: TdSecim }>> = {
  aday: { teklif: 'uyari', siparis: 'uyari' },
  onay_bekliyor: { teklif: 'uyari', siparis: 'uyari' },
  onayli: { teklif: 'evet', siparis: 'evet' },
  sartli_onayli: { teklif: 'uyari', siparis: 'uyari' },
  uygun_degil: { teklif: 'uyari', siparis: 'hayir' },
  askida: { teklif: 'uyari', siparis: 'hayir' },
  listeden_cikarildi: { teklif: 'uyari', siparis: 'hayir' },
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

// 4513 D4: muafiyet türleri (kurum, EYDEP 70 ve üstü, müşteri yönlendirmeli).
export const TD_MUAFIYET_TURLERI = ['kurum', 'eydep', 'musteri'] as const;
export type TdMuafiyetTuru = (typeof TD_MUAFIYET_TURLERI)[number];
export const TD_MUAFIYET_ADLARI: Readonly<Record<TdMuafiyetTuru, string>> = {
  kurum: 'Kurum muafiyeti',
  eydep: 'EYDEP (70 ve üstü)',
  musteri: 'Müşteri yönlendirmeli',
};

// 4513 D5: liste uyarıları. Sonraki değerlendirme 30 gün içinde ya da geçmiş, onaylı değerlendirmede süresi geçmiş belge, açılıp
// 10 iş günüdür hiç cevap girilmemiş form (tedarikçiden dönmedi), şartlı onayda açık DF süresi.
export const TD_UYARILARI = ['degerlendirme_yakin', 'belge_bitti', 'form_donmedi', 'df_acik'] as const;
export type TdUyari = (typeof TD_UYARILARI)[number];
export const TD_UYARI_ADLARI: Readonly<Record<TdUyari, string>> = {
  degerlendirme_yakin: '30 gün içinde değerlendirme',
  belge_bitti: 'Belgesi biten',
  form_donmedi: 'Form 10 iş günüdür dönmedi',
  df_acik: 'DF süresi işliyor',
};
