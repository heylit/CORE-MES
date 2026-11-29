// Satış siparişi (soru 144 a): görmek, taslak yazmak, onaylamak (onay, kapatma, iptal). Rol dağılımı soru 139 tablosuyla gelir.
// siparisler.fiyat-oku: sipariş ve teklifte fiyat, tutar ve kârı görür (soru 180); siparisler.oku bunları açmaz.
// siparisler.iskonto-onayla: iskonto sınırını aşan teklif sürümünü onaylar; onaysız sürüm müşteriye gitmez (soru 291 a).
// siparisler.termin-dene: teklifi planın arkasına deneyip termini görür, satış ve deneme taslağı açar (soru 44, 65 a).
// siparisler.maliyet-oku: denemenin maliyet dökümünü (malzeme, işleme, ayar, fason, genel gider) görür; toplam fiyat-oku ile görünür (65 a).
// siparisler.toplu-yukle: Excel'den geçmiş ya da açık satış siparişlerini taslak olarak toplu yükler (3455-S2 a: yalnız yönetici, rol satırı yok).
// siparisler.termin-onayla: başka siparişi geciktiren satış taslağının terminini onaylar (63 b, 237.3); müdür, planlama ve satışta (272 1a).
// 3829 (Soru Merkezi A, 29.11): satış RFQ'sunu açma, düzenleme ve iptal (rfq-yaz); ön teknik değerlendirme (rfq-degerlendir);
// GO / NO-GO kararı ve NO-GO'yu yeniden değerlendirmeye açma (rfq-karar). RFQ okuma siparisler.oku ya da rfq-degerlendir ile
// (CAM siparişleri okumaz, RFQ'yu değerlendirir).
export const SIPARISLER_ISLEMLERI = [
  'siparisler.oku', 'siparisler.yaz', 'siparisler.onayla', 'siparisler.fiyat-oku', 'siparisler.iskonto-onayla', 'siparisler.termin-dene', 'siparisler.maliyet-oku',
  'siparisler.termin-onayla', 'siparisler.toplu-yukle', 'siparisler.rfq-yaz', 'siparisler.rfq-degerlendir', 'siparisler.rfq-karar',
] as const;
