import type { KmBelgeKipi, KmRaporSatiri } from '#paylasilan/sozlesme/kalite-merkezi-belge-kaydi.ts';
import { eskiRevizyonlar } from '../kurallar.ts';

export const BELGE_ILETILERI = {
  emirYok: 'Üretim emri bulunamadı.',
  belgeYok: 'Belge bulunamadı.',
  olcuYok: 'Bu parçanın balonlanmış resmi yok; ölçüm raporu çıkarılamaz.',
  olcumYok: 'Bu emirde ölçüm yok; ölçüm raporu çıkarılamaz.',
  degisti: 'Rapor açıldıktan sonra ölçümler ya da bekleyenler değişti. Rapor yenilendi, bakıp yeniden çıkarın.',
  neden: 'Karar bekleyen varken belge çıkarmak için neden yazın.',
  durdur: 'Emrin karar bekleyeni varken belge çıkarılamaz.',
} as const;

// Emirde ölçülmüş resimler, ölçüldükleri revizyonla; ölçülmemiş güncel resim de girer (ölçüleri "ölçülmedi" görünsün). Çizimin bir revizyonu
// ölçülmüşse ölçülmemiş öteki revizyonu girmez.
export function raporResimleri<T extends { id: number; merkezBelgeId: number; ozet: string; aktif: boolean; olculdu: boolean }>(resimler: readonly T[]): T[] {
  const eski = eskiRevizyonlar(resimler);
  const olculen = new Set(resimler.filter((r) => r.olculdu).map((r) => r.merkezBelgeId));
  return resimler.filter((r) => r.olculdu || (r.aktif && !eski.has(r.id) && !olculen.has(r.merkezBelgeId)));
}

export const raporSayilari = (satirlar: readonly Pick<KmRaporSatiri, 'son'>[]): { olculmemis: number; sinirDisi: number } => ({
  olculmemis: satirlar.filter((s) => s.son === null).length, sinirDisi: satirlar.filter((s) => s.son?.uygun === false).length,
});

export function cikarmaEngeli(bekleyen: readonly string[], kip: KmBelgeKipi, neden: string | null): 'neden' | 'durdur' | null {
  if (bekleyen.length === 0 || kip === 'gec') return null;
  if (kip === 'durdur') return 'durdur';
  return neden === null ? 'neden' : null;
}
