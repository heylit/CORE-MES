import type { Islem } from '#paylasilan/islemler.ts';
import { IMZA_DUZENLEME_ISLEMI, IMZA_ROLLERI } from '#paylasilan/imza-yetkisi-sabitleri.ts';
import { isHatalari } from '#paylasilan/imza-yetkisi-denetim.ts';
import type { SablonIsi } from '#paylasilan/imza-yetkisi-sablonu.ts';
import type { ImzaIsiYazimi, ImzaRevizyonu, ImzaRevizyonuOzeti } from '#paylasilan/sozlesme/imza-yetkileri.ts';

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

// Yeni taslağın kaynağı ve fark listesinin karşılaştırdığı revizyon: karar no'su beklese de en son yayımlanan.
export const sonYayin = (revizyonlar: readonly ImzaRevizyonuOzeti[]): ImzaRevizyonuOzeti | null =>
  revizyonlar.filter((r) => r.durum === 'yayinda').reduce<ImzaRevizyonuOzeti | null>((a, b) => (a === null || b.no > a.no ? b : a), null);

export const sablonIsleri = (sablon: readonly { bolum: string; isler: readonly SablonIsi[] }[]): ImzaIsiYazimi[] => sablon.flatMap((b) => b.isler.map((i) => ({
  bolum: b.bolum, ad: i.ad, aciklama: i.aciklama ?? null, gorus: i.gorus ?? null, aramaSozcukleri: i.aramaSozcukleri ?? null,
  olcu: i.olcu ?? 'yok', tur: i.tur ?? 'standart', ciftImzaEsigi: null,
  hucreler: IMZA_ROLLERI.flatMap((rol) => { const h = i.hucreler[rol]; return h === undefined ? [] : [{ rol, ...h }]; }),
})));

const EN_COK_AD = 5;
// Limitleri yazılmamış şablon işi burada durur: istemcinin denetimine güvenilmez.
export function yayimHatasi(taslak: ImzaRevizyonu, farkSayisi: number, kurulKararNo: string | null): string | null {
  if (taslak.isler.length === 0) return 'Taslakta iş yok; boş revizyon yayımlanmaz.';
  const bozuk = taslak.isler.filter((i) => isHatalari(i).length > 0).map((i) => i.ad);
  if (bozuk.length > 0) {
    const kalan = bozuk.length - EN_COK_AD;
    return `${String(bozuk.length)} iş tamamlanmadı: ${bozuk.slice(0, EN_COK_AD).join(', ')}${kalan > 0 ? ` ve ${String(kalan)} iş daha` : ''}.`;
  }
  // Karar no'su sonradan gelen revizyon değişikliksiz yeniden yayımlanabilir.
  if (farkSayisi === 0 && kurulKararNo === null) return 'Son yayına göre değişiklik yok.';
  return null;
}
