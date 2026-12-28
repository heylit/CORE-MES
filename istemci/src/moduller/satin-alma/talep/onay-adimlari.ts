// Talebin 1. onayı (planlama) ile 2. onayının ekrandaki hâli: sütun metni, ipucu ve kişinin hangi onayı verebildiği (saf).
import type { Talebim, TalepOnayAdimi } from '#paylasilan/sozlesme/satin-alma.ts';
import { tarihSaatMetni } from '../../../ortak/veri/zaman-metni.ts';

type Hal = TalepOnayAdimi['hal'];
export const ONAY_HALI: Record<Hal, { metin: string; ton: 'uyari' | 'pasif' | 'tamam' | 'hata' }> = {
  gerekmedi: { metin: 'Gerekmedi', ton: 'pasif' }, bekliyor: { metin: 'Bekliyor', ton: 'uyari' }, sirada: { metin: 'Sırada', ton: 'pasif' }, verildi: { metin: 'Onaylandı', ton: 'tamam' },
  beklenmedi: { metin: 'Beklenmedi', ton: 'uyari' }, ret: { metin: 'Ret', ton: 'hata' }, kaldirildi: { metin: 'Kaldırıldı', ton: 'uyari' },
};
const kisi = (a: TalepOnayAdimi): string | null => (a.kisiAdi === null ? null : a.vekaletenAdi === null ? a.kisiAdi : `${a.kisiAdi} (${a.vekaletenAdi} adına)`);
// Beklenmeyen 1. onayda ad 2. onayı verenindir; onay sanılmasın diye yazılmaz.
export const onayAyrintisi = (a: TalepOnayAdimi): string =>
  [a.acan ? 'Talebi açan onaylamış sayılır' : ONAY_HALI[a.hal].metin, ...(a.hal === 'beklenmedi' ? [] : [kisi(a), a.zaman === null ? null : tarihSaatMetni(a.zaman)])].filter(Boolean).join(', ');
// Talebin sayfasındaki şeritte adımın altı: kim, ne zaman; karar yoksa hâli.
export const seritBilgisi = (a: TalepOnayAdimi): string | null =>
  (a.acan ? 'Talebi açan' : a.hal === 'verildi' || a.hal === 'ret' ? [a.hal === 'ret' ? 'Ret' : null, kisi(a), a.zaman === null ? null : tarihSaatMetni(a.zaman)].filter(Boolean).join(', ')
    : a.hal === 'sirada' ? null : ONAY_HALI[a.hal].metin);
export const onaylarMetni = (l: Talebim['onayAdimlari']): string | null =>
  (l == null ? null : `1. onay: ${onayAyrintisi(l.planlama)}; 2. onay: ${onayAyrintisi(l.onay)}`);

export type VerilecekOnay = 'planlama' | 'beklemeden' | 'onay';
// Bekleyen onayı kişi hangi sıfatla verir: 1. onayı planlama; 2. onaycı 1. onay beklerken yalnız "beklemeden" (gerekçeyle) verir.
export function verilecekOnay(t: Pick<Talebim, 'durum' | 'talepOnayiReddi' | 'onayiKaldirildi' | 'onayAdimlari'>, islemler: readonly string[]): VerilecekOnay | null {
  if (t.durum !== 'talep_onayda' || t.talepOnayiReddi != null || t.onayiKaldirildi !== undefined) return null;
  const planlamada = t.onayAdimlari?.planlama.hal === 'bekliyor';
  if (planlamada && islemler.includes('satin-alma.planlama-onayi')) return 'planlama';
  return !islemler.includes('satin-alma.onayla') ? null : planlamada ? 'beklemeden' : 'onay';
}
