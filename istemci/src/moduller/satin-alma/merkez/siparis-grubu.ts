import type { SiparisSatiri } from './calc.ts';

// 4217-2 D3: sunucudaki sipariş grubu koşullarının ekrandaki aynası (kurallar.ts siparisGrubuReddi). Karar sunucudadır;
// burası düğmeyi boşuna basılmaz kılar ve nedenini söyler.
export const SIPARIS_GRUBU_EN_AZ = 2;
export const SIPARIS_GRUBU_EN_COK = 20;
// Grup kartında ve gruplama bildiriminde: grubun tek Logo fişi sonraki dilimdedir (D2b).
export const GRUP_LOGO_NOTU = "Gruptaki sipariş Logo'ya tek başına gitmez; grubun Logo fişi sonraki sürümde. Gerekirse Ayır.";

const ad = (s: Pick<SiparisSatiri, 'orderNo' | 'poNo'>): string => s.orderNo || s.poNo || 'Sipariş';

/** Bu sipariş tek başına gruplanabilir mi: null evet, metin nedeni. */
export function siparisGrupNedeni(s: SiparisSatiri): string | null {
  if (s.siparisId === null) return `${ad(s)} siparişi henüz sunucudan okunmadı; sayfayı yenileyin.`;
  if (s.grup !== null) return `${ad(s)} siparişi zaten ${s.grup.no} grubunda.`;
  if (s.logo?.kayitNo != null || s.logo?.durum === 'gonderildi') return `${ad(s)} siparişi Logo'ya gönderilmiş; gruplanamaz.`;
  if (s.logo?.durum === 'hata') return `${ad(s)} siparişinin Logo gönderimi denenmiş; gruplanamaz.`;
  if (s.teslimVar) return `${ad(s)} siparişinde teslim alınmış mal var; gruplanamaz.`;
  if (s.logo?.kapatmaDurumu != null) return `${ad(s)} siparişi kapatılmış; gruplanamaz.`;
  return null;
}

/** Seçilen siparişler birlikte gruplanabilir mi: null evet, metin nedeni (ilk bulunan). */
export function siparisGrubuNedeni(secilen: readonly SiparisSatiri[]): string | null {
  if (secilen.length < SIPARIS_GRUBU_EN_AZ) return 'En az iki sipariş seçin.';
  if (secilen.length > SIPARIS_GRUBU_EN_COK) return `En çok ${String(SIPARIS_GRUBU_EN_COK)} sipariş gruplanır.`;
  for (const s of secilen) {
    const neden = siparisGrupNedeni(s);
    if (neden !== null) return neden;
  }
  if (new Set(secilen.map((s) => s.supplierId)).size > 1) return 'Siparişler aynı tedarikçinin olmalı.';
  if (new Set(secilen.map((s) => s.paraBirimi)).size > 1) return 'Siparişler aynı para biriminde olmalı.';
  if (new Set(secilen.map((s) => s.projeId)).size > 1) return 'Siparişler aynı projenin olmalı (ya da hiçbiri projeye bağlı olmamalı).';
  return null;
}

/** Grup ayrılabilir mi: null evet. Logo'ya gönderilmiş (kuyrukta ya da kayıtlı) grup yalnız Logo iptal akışıyla kalkar. */
export function grupAyirmaNedeni(g: { durum: 'acik' | 'iptal'; logoDurumu: string | null }): string | null {
  if (g.durum === 'iptal') return 'Bu grup zaten ayrılmış.';
  if (g.logoDurumu !== null) return "Logo'ya gönderilmiş grup buradan ayrılamaz; Logo iptal akışıyla kaldırılır.";
  return null;
}
