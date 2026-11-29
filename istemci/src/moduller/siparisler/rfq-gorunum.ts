import type { BaslikDurumu, DegerlendirmeBasligi, NoGoNedeni, RfqDurumu } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import type { RozetTonu, Sekme } from '../../ortak/arayuz/index.ts';

// 3829: RFQ durumlarının ekran adı ve rengi; aşama şeridindeki yeri.
export const RFQ_DURUMU: Record<RfqDurumu, { etiket: string; ton: RozetTonu }> = {
  taslak: { etiket: 'Taslak', ton: 'pasif' },
  degerlendirmede: { etiket: 'Değerlendirmede', ton: 'bilgi' },
  'karar-bekliyor': { etiket: 'Karar bekliyor', ton: 'uyari' },
  go: { etiket: 'GO', ton: 'tamam' },
  'teklife-dondu': { etiket: 'Teklife döndü', ton: 'tamam' },
  'no-go': { etiket: 'NO-GO', ton: 'hata' },
  beklemede: { etiket: 'Beklemede', ton: 'uyari' },
  iptal: { etiket: 'İptal', ton: 'pasif' },
};

export type RfqSekmesi = RfqDurumu | 'tumu';
export const RFQ_SEKMELERI: readonly Sekme<RfqSekmesi>[] = [
  { anahtar: 'tumu', baslik: 'Tümü' },
  ...(['taslak', 'degerlendirmede', 'karar-bekliyor', 'beklemede', 'go', 'teklife-dondu', 'no-go', 'iptal'] as const)
    .map((d) => ({ anahtar: d, baslik: RFQ_DURUMU[d].etiket })),
];

export const RFQ_ASAMALARI = ['RFQ', 'Ön teknik', 'GO/NO-GO', 'Teklif'] as const;

// Şeritte sıradaki aşama; NO-GO karar aşamasında durur. Bekleyen ve iptal edilen RFQ durduğu aşamada gösterilir (önceki durum);
// önceki durumu bilinmeyen eski iptal kaydı ilk aşamada.
const ASAMA_SIRASI: Record<RfqDurumu, number> = {
  taslak: 0, degerlendirmede: 1, 'karar-bekliyor': 2, go: 3, 'teklife-dondu': 4, 'no-go': 2, beklemede: 1, iptal: 0,
};
export function rfqSeridi(durum: RfqDurumu, oncekiDurum: RfqDurumu | null = null): { sira: number; durdu: number | null } {
  if (durum === 'no-go') return { sira: 2, durdu: 2 };
  if (durum === 'iptal') { const s = oncekiDurum === null ? 0 : ASAMA_SIRASI[oncekiDurum]; return { sira: s, durdu: s }; }
  if (durum === 'beklemede' && oncekiDurum !== null) return { sira: ASAMA_SIRASI[oncekiDurum], durdu: null };
  return { sira: ASAMA_SIRASI[durum], durdu: null };
}

// 3902 madde 1 a: RFQ ayrıntısı aşama başına bir sekme. Açılışta RFQ'nun bulunduğu aşamanın sekmesi seçilir (şeritle aynı sıra).
export type RfqAsamaSekmesi = 'rfq' | 'on-teknik' | 'go-no-go' | 'teklif';
export const RFQ_ASAMA_SEKMELERI: readonly Sekme<RfqAsamaSekmesi>[] = [
  { anahtar: 'rfq', baslik: 'RFQ', simge: 'file' },
  { anahtar: 'on-teknik', baslik: 'Ön teknik', simge: 'wrench' },
  { anahtar: 'go-no-go', baslik: 'GO/NO-GO', simge: 'flag' },
  { anahtar: 'teklif', baslik: 'Teklif', simge: 'lira' },
];
const SIRADAKI_SEKME: readonly RfqAsamaSekmesi[] = ['rfq', 'on-teknik', 'go-no-go', 'teklif', 'teklif'];
export const rfqAcilisSekmesi = (durum: RfqDurumu, oncekiDurum: RfqDurumu | null = null): RfqAsamaSekmesi =>
  SIRADAKI_SEKME[rfqSeridi(durum, oncekiDurum).sira] ?? 'rfq';
export const rfqAsamaSekmesiMi = (s: string | null): s is RfqAsamaSekmesi => RFQ_ASAMA_SEKMELERI.some((k) => k.anahtar === s);

export const BASLIK_ETIKETLERI: Record<DegerlendirmeBasligi, { baslik: string; ipucu: string }> = {
  geometri: { baslik: 'Geometri ve tolerans', ipucu: 'En dar tolerans, yüzey, özel ölçü' },
  tezgah: { baslik: 'Tezgah ve kapasite', ipucu: 'Hangi istasyon, eksen; kaba termin' },
  malzeme: { baslik: 'Malzeme ve temin', ipucu: 'Malzeme, sertifika, tedarik süresi' },
  fason: { baslik: 'Fason ve özel işlem', ipucu: 'Kaplama, ısıl işlem, NDT' },
  kalite: { baslik: 'Kalite isterleri', ipucu: 'İlk numune, ölçüm cihazı, sertifika' },
  takim: { baslik: 'Takım ve aparat', ipucu: 'Özel takım, fikstür' },
};
// Sıra sözleşmedekiyle aynı (Record her başlığı ister; istemci sözleşmeyi yalnız tip olarak ithal eder).
export const DEGERLENDIRME_BASLIKLARI = Object.keys(BASLIK_ETIKETLERI) as DegerlendirmeBasligi[];
export const BASLIK_DURUMU: Record<BaslikDurumu, { etiket: string; ton: RozetTonu }> = {
  uygun: { etiket: 'Uygun', ton: 'tamam' }, risk: { etiket: 'Risk', ton: 'uyari' }, engel: { etiket: 'Engel', ton: 'hata' },
};
export const YAPILABILIRLIK: Record<'yapilabilir' | 'sartli' | 'yapilamaz', { etiket: string; ton: RozetTonu }> = {
  yapilabilir: { etiket: 'Yapılabilir', ton: 'tamam' }, sartli: { etiket: 'Şartlı', ton: 'uyari' }, yapilamaz: { etiket: 'Yapılamaz', ton: 'hata' },
};
export const ONERI: Record<'go' | 'sartli' | 'no-go', string> = { go: 'GO', sartli: 'Şartlı GO', 'no-go': 'NO-GO' };
export const NO_GO_NEDENI: Record<NoGoNedeni, string> = {
  teknik: 'Teknik olarak yapılamaz', kapasite: 'Kapasite yok', termin: 'Termin tutmaz', malzeme: 'Malzeme ya da temin',
  ticari: 'Ticari olarak uygun değil', 'musteri-riski': 'Müşteri riski', diger: 'Diğer',
};
export const NO_GO_NEDENLERI = Object.keys(NO_GO_NEDENI) as NoGoNedeni[];
