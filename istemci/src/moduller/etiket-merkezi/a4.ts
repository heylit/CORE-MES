import type { EtiketOlcusu } from '#paylasilan/etiket-sabitleri.ts';

// Etiket A4 kâğıda gerçek ölçüsünde yan yana dizilir, aralarından kesilir. Yazıcının basamadığı kenar için pay bırakılır.
export const A4 = { en: 210, boy: 297, pay: 4 } as const;
export interface A4Duzeni { sutun: number; satir: number; sayi: number }

// Etiket kâğıda bölünmeden sığmıyorsa null: küçültülmez, o ölçüde A4 basılmaz.
export function a4Duzeni({ genislik, yukseklik }: { genislik: number; yukseklik: number }): A4Duzeni | null {
  const sutun = Math.floor((A4.en - 2 * A4.pay) / genislik);
  const satir = Math.floor((A4.boy - 2 * A4.pay) / yukseklik);
  return sutun < 1 || satir < 1 ? null : { sutun, satir, sayi: sutun * satir };
}

// Refakat kartı parçayla dolaşan tek yapraktır; başka etiketle aynı kâğıda dizilmez.
export const a4OlurMu = (olcu: EtiketOlcusu): boolean => olcu !== '100x150';
