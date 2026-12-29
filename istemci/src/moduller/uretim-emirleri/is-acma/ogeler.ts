import type { MenuOgesi } from '../../../ortak/arayuz/index.ts';
import { useIsAcmaDurumu, type IsAcmaTuru } from './ortak.tsx';

interface EmirOzu { id: number; malzemeNo?: number | null }

// Emir sayfasının "İşlemler" menüsündeki üç iş. Açılamayan madde pasiftir, nedenini sunucu söyler; hatalı kaydı olan emirde Rework hep açılır
// (karar ve adım doldurma penceredendir). Malzemesiz eski emirde adım yoktur, madde çizilmez.
export function useIsAcmaOgeleri(emir: EmirOzu | undefined, turler: readonly IsAcmaTuru[], ac: (t: IsAcmaTuru) => void, telafi: readonly MenuOgesi[]): MenuOgesi[] {
  const malzemeli = emir?.malzemeNo != null;
  const d = useIsAcmaDurumu(malzemeli && turler.some((t) => t === 'rework' || t === 'ek') ? emir.id : null).data;
  if (!malzemeli) return [...telafi];
  const oge = (tur: 'rework' | 'ek', baslik: string, simge: 'wrench' | 'layers', neden: string | null): MenuOgesi[] => (!turler.includes(tur) ? [] : [{
    anahtar: tur, baslik, simge, sec: () => { ac(tur); }, ...(neden === null ? {} : { pasif: true, pasifNedeni: neden }),
  }]);
  return [
    ...oge('rework', 'Rework aç', 'wrench', d?.rework.yol === 'yok' && d.rework.kayitlar.length === 0 ? d.rework.engel : null),
    ...telafi,
    ...oge('ek', 'Ek adım ekle', 'layers', d?.ekAdim.yol === 'yok' ? d.ekAdim.engel : null),
  ];
}
