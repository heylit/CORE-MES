// 5416: gönderim penceresinin kararları. Neyin yazılabileceğine sunucu karar verir (sevkiyat/depo-gonderimi.ts); burada seçimin sonucu önceden söylenir.
import type { Tasima } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { DepoGonderimBilgisi, DepoGonderimGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { tarihMetni } from '../sevkiyat/disari.ts';

export interface GonderimSecimi { tasima: Tasima | null; aracId: number | null; soforKisiId: number | null }
type Bilgi = Pick<DepoGonderimBilgisi, 'tasima' | 'is'>;

// Önceden seçilen taşıma ve plandaki araç dolu gelir; seçilmemişse boştur.
export const ilkSecim = (b: Bilgi): GonderimSecimi => ({ tasima: b.tasima, aracId: b.is?.arac?.id ?? null, soforKisiId: b.is?.arac ? b.is.sofor?.id ?? null : null });

const baskaArac = (b: Bilgi, s: GonderimSecimi): boolean => b.is?.arac != null && s.aracId !== null && s.aracId !== b.is.arac.id;
// Kalem plandaki aracıyla gider: işinde kalır, yüklenmiş sayılır.
export const aracindaKalir = (b: Bilgi, s: GonderimSecimi): boolean => s.tasima === 'biz' && b.is?.arac != null && b.is.bizdeKalir && !baskaArac(b, s);
const istenAyrilir = (b: Bilgi, s: GonderimSecimi): boolean => b.is !== null && s.tasima !== null && (s.tasima === 'firma' || !b.is.bizdeKalir || baskaArac(b, s));

export const gonderimEngeli = (b: Bilgi, s: GonderimSecimi): string | null =>
  s.tasima === null ? 'Önce kimin götürdüğünü seçin.' : istenAyrilir(b, s) ? b.is!.firmaEngeli : null;

// kalan: yazılan adetten sonra kalemde kalan, birimiyle; hepsi çıkıyorsa null.
export function gonderimUyarilari(b: Bilgi, s: GonderimSecimi, kalan: string | null): string[] {
  const is = b.is;
  if (is === null || gonderimEngeli(b, s) !== null) return [];
  const gun = tarihMetni(is.tarih);
  if (aracindaKalir(b, s)) return [`${is.onayli ? '' : 'Araç onayı beklenmeden gider. '}${is.arac!.ad} aracının ${gun} planında yüklenmiş sayılır.`];
  if (!istenAyrilir(b, s)) return [];
  return [
    is.arac === null ? 'Araca verilmemiş sevkiyat işi kapanır.' : `${is.arac.ad} aracının ${gun} planından düşer.`,
    ...(kalan !== null && is.arac !== null ? [`Kalan ${kalan} de araçtan düşer; yeniden planlanır.`] : []),
    ...(is.belgeNo === null ? [] : [`Bu işin irsaliye numarası (${is.belgeNo}) işle birlikte kapanır.`]),
  ];
}
// Plandaki araç ve şoför yeniden yazılmaz; yalnız kişinin değiştirdiği gider.
export function secilenArac(b: Bilgi, s: GonderimSecimi): Pick<DepoGonderimGovdesi, 'aracId' | 'soforKisiId'> {
  if (s.tasima !== 'biz') return {};
  const kalir = aracindaKalir(b, s);
  return {
    ...(s.aracId === null || kalir ? {} : { aracId: s.aracId }),
    ...(s.soforKisiId === null || (kalir && s.soforKisiId === b.is!.sofor?.id) ? {} : { soforKisiId: s.soforKisiId }),
  };
}
// Araç bekleyen kalem yeniden plana bırakılmaz.
export const planaBirakilir = (b: Bilgi, s: GonderimSecimi): boolean => s.tasima === 'biz' && b.tasima !== 'biz';
