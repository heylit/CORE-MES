import { sayi } from '../bicim.ts';
import { hizliAdim, type HizliYazi, type Operasyon } from './kurallar.ts';
import { sayiAlaniHatasi, SURE_EN_COK, TERMIN_EN_COK_GUN } from './ortak.tsx';

// Tek satırda yazılan adımın ("FRZ 30 5", "ISI fason 5") neden eklenemediği; eklenebiliyorsa null. Boş yazı hata değildir.
export function hizliHata(metin: string, c: HizliYazi, oneriSayisi: number): string | null {
  if (c.aranan === '') return metin.trim() === '' ? null : 'Önce operasyonu yaz: FRZ 30 5.';
  if (oneriSayisi === 0) return 'Katalogda uyan operasyon yok.';
  if (c.sayilar.length > (c.fason ? 1 : 2)) return c.fason ? 'Fasonda tek sayı yazılır: termin gün.' : 'En çok iki sayı yazılır: hazırlık dk ve işlem dk.';
  for (const [i, x] of c.sayilar.entries()) {
    // İşlem süresi sıfır olan adımı sunucu almaz; hazırlık sıfır olabilir.
    const h = sayiAlaniHatasi(x, c.fason ? TERMIN_EN_COK_GUN : SURE_EN_COK, !c.fason && i === 1, c.fason);
    if (h !== null) return `${c.fason ? 'Termin gün' : i === 0 ? 'Hazırlık dk' : 'İşlem dk'}: ${h}`;
  }
  return null;
}

// Eklenmeden önce okunan özet; yazılmayan süre katalogdan gelir.
export function hizliOzet(op: Operasyon, c: HizliYazi): string {
  const a = hizliAdim(op, c, '');
  if (c.fason) return `${op.name}, dış üretim, termin ${a.terminGun === null ? 'boş' : `${sayi(a.terminGun)} gün`}`;
  const sure = (ad: string, v: number | null, yazildi: boolean) => `${ad} ${v === null ? 'boş' : `${sayi(v)} dk${yazildi ? '' : ' (katalog)'}`}`;
  return `${op.name}, ${sure('hazırlık', a.setup, c.sayilar.length > 0)}, ${sure('işlem', a.proc, c.sayilar.length > 1)}`;
}
