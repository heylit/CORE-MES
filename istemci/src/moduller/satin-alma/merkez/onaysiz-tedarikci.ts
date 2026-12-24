import type { OnaysizTedarikci } from '#paylasilan/sozlesme/satin-alma.ts';
import { TD_DURUM_ADLARI, TD_SECILEBILIRLIK, type TdDurumu } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';
import { fmtDate, fmtTs, tsDate } from './util.ts';

// 4921 (4872 madde 17 a): onaylı olmayan ya da değerlendirmesi olmayan tedarikçiye sipariş gerekçe ister; kesin karar sunucudadır
// (siparisSecimIzi, kaliteSiparisReddi). Buradaki yalnız sipariş penceresinin uyarısı ve kaydın okunuşudur.
export type SiparisIzni = 'serbest' | 'gerekce' | 'yasak' | 'bilinmiyor';
/** null: değerlendirmesi yok; undefined: durum okunamadı. */
export const siparisIzni = (d: TdDurumu | null | undefined): SiparisIzni =>
  (d === undefined ? 'bilinmiyor' : d === null || TD_SECILEBILIRLIK[d].siparis === 'uyari' ? 'gerekce' : TD_SECILEBILIRLIK[d].siparis === 'hayir' ? 'yasak' : 'serbest');
export function siparisUyarisi(d: TdDurumu | null | undefined): string | null {
  if (d === undefined) return 'Tedarikçinin değerlendirme durumu okunamadı. Onaylı değilse gerekçe yazın.';
  if (d === null) return 'Bu tedarikçinin değerlendirmesi yok. Sipariş verilir, gerekçesi kaydedilir.';
  const izin = siparisIzni(d);
  if (izin === 'yasak') return `Bu tedarikçiye sipariş verilemez (${TD_DURUM_ADLARI[d]}).`;
  return izin === 'gerekce' ? `Bu tedarikçi onaylı değil (${TD_DURUM_ADLARI[d]}). Sipariş verilir, gerekçesi kaydedilir.` : null;
}
export const onaysizDurumAdi = (o: OnaysizTedarikci): string => (o.durum === null ? 'Değerlendirme yok' : TD_DURUM_ADLARI[o.durum]);
export const onaysizYazan = (o: OnaysizTedarikci): string => {
  const ms = Date.parse(o.zaman);
  return `${o.kisiAdi ?? 'Bilinmeyen kişi'}, ${fmtDate(tsDate(ms))} ${fmtTs(ms).slice(-5)}`;
};
/** Listenin dışa aktarılan hücresi: durum, gerekçe, yazan ve zaman tek metinde. */
export const onaysizMetni = (o: OnaysizTedarikci): string => `${[onaysizDurumAdi(o), o.gerekce].filter(Boolean).join(': ')} (${onaysizYazan(o)})`;
