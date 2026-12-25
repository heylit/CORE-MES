import { OZEL_OLCU_SINIRI } from '#paylasilan/etiket-sabitleri.ts';
import type { OzelOlcu } from '#paylasilan/sozlesme/etiket-merkezi.ts';

// Virgül de ondalık ayırıcıdır; en çok bir ondalık. Geçersizse hata metni döner.
export function olcuCoz(en: string, boy: string): { olcu: OzelOlcu | null; enHatasi?: string; boyHatasi?: string } {
  const sayi = (d: string) => (d.trim() === '' ? Number.NaN : Number(d.trim().replace(',', '.')));
  const denetle = (ad: string, v: number, enCok: number) => {
    if (!Number.isFinite(v)) return `${ad} mm olarak yazılır.`;
    if (v < OZEL_OLCU_SINIRI.enAz || v > enCok) return `${ad} ${OZEL_OLCU_SINIRI.enAz} ile ${enCok} mm arasında olur.`;
    if (Math.round(v * 10) !== v * 10) return `${ad} en çok bir ondalıkla yazılır.`;
    return undefined;
  };
  const g = sayi(en);
  const y = sayi(boy);
  const enHatasi = denetle('En', g, OZEL_OLCU_SINIRI.enCokEn);
  const boyHatasi = denetle('Boy', y, OZEL_OLCU_SINIRI.enCokBoy);
  return { olcu: enHatasi || boyHatasi ? null : { genislik: g, yukseklik: y }, ...(enHatasi ? { enHatasi } : {}), ...(boyHatasi ? { boyHatasi } : {}) };
}

export const olcuYazisi = (o: { genislik: number; yukseklik: number }): string =>
  `${String(o.genislik).replace('.', ',')}x${String(o.yukseklik).replace('.', ',')} mm`;
