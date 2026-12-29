import { ESKI_SURUM_ILETISI } from '#paylasilan/hata.ts';
import { KayitHatasi } from '../../../../ortak/arayuz/KayitHatasi.tsx';

export interface ReddedilenDeneme { ileti: string; surum: number }

// PPAP dosyasının tek sürümü vardır, ret iletisi hangi yerin değiştiğini söylemez. Dosya denemeden sonra yenilendiyse ret bundandır: formun yazdığı
// yer değiştiyse "Kaydı yenile", değişmediyse yazılan geçerlidir.
export function DosyaHatasiKutusu({ hata, surum, yenile }: { hata: ReddedilenDeneme | null; surum: number; yenile: (() => void) | undefined }) {
  const eskidi = hata !== null && hata.surum !== surum;
  return <KayitHatasi ileti={eskidi ? ESKI_SURUM_ILETISI : hata?.ileti ?? null} yenile={eskidi ? yenile : undefined} yazilanDurur={eskidi && !yenile} />;
}
