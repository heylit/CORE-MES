import type { Islem } from '#paylasilan/islemler.ts';
import { IMZA_DUZENLEME_ISLEMI } from '#paylasilan/imza-yetkisi-sabitleri.ts';
import type { ImzaRevizyonuOzeti } from '#paylasilan/sozlesme/imza-yetkileri.ts';

export const duzenleyebilirMi = (islemler: readonly Islem[]): boolean => islemler.includes(IMZA_DUZENLEME_ISLEMI);

// Belge kurul onayından önce kullanılmaz: karar no'suz yayın ve taslak düzenlemeyene hiç görünmez.
export const herkeseAcikMi = (r: Pick<ImzaRevizyonuOzeti, 'durum' | 'kurulKararNo'>): boolean => r.durum === 'yayinda' && r.kurulKararNo !== null;

export interface RevizyonSecimi {
  yururlukte: number | null;
  bekleyen: number | null;
  taslak: number | null;
}

// Gün metinleri YYYY-AA-GG'dir, metin sırası gün sırasıdır.
export function revizyonlariSec(revizyonlar: readonly ImzaRevizyonuOzeti[], bugun: string): RevizyonSecimi {
  const yeniden = [...revizyonlar].sort((a, b) => b.no - a.no);
  const yururlukte = yeniden.find((r) => herkeseAcikMi(r) && r.yururluk !== null && r.yururluk <= bugun);
  const bekleyen = yeniden.find((r) => r.durum === 'yayinda' && r.no > (yururlukte?.no ?? -1));
  return { yururlukte: yururlukte?.id ?? null, bekleyen: bekleyen?.id ?? null, taslak: yeniden.find((r) => r.durum === 'taslak')?.id ?? null };
}
