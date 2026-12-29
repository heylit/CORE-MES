// Talep açmak ayrı işlemdir: talep eden satın almacı değildir. Teslim alma bu modülde yoktur: mal kabul stokta, kalite GKK'da.
// ayar: satın almanın kendi ayarları (kurlar, ağırlıklar, birimler, onay limitleri, kategoriler).
// fatura-bagla: alış faturasını siparişe bağlar, satın alma kaydı yazmaz (muhasebe, 2077-3 a).
// planlama-onayi: talebin 1. onayı (Planlama Müdürü); 2. onay ve satın almanın öteki onayları onayla'dadır.
// fiyat-oku: alış fiyatını, teklif ve sipariş tutarını, kg fiyatını ve alış analizini görür (3401-1 a); oku bunları açmaz.
export const SATIN_ALMA_ISLEMLERI = [
  'satin-alma.oku', 'satin-alma.talep-ac', 'satin-alma.yaz', 'satin-alma.planlama-onayi', 'satin-alma.onayla', 'satin-alma.oneri-gonder', 'satin-alma.ayar', 'satin-alma.fatura-bagla', 'satin-alma.fiyat-oku',
  'satin-alma.on-talep',
] as const;
