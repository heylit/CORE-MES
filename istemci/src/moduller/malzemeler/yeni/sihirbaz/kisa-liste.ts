// Uzun seçenek listesi ilk bakışta kısa gösterilir: ilk KISA_LISTE seçenek ve her zaman görünmesi gerekenler (seçili,
// yaygın). Yalnız iki seçenek gizlenecekse kısaltılmaz; "2 daha" için tıklatmak listeyi göstermekten pahalıdır.
export const KISA_LISTE = 8;

export function kisaListe<T>(liste: readonly T[], kalir: (x: T) => boolean): readonly T[] {
  if (liste.length <= KISA_LISTE + 2) return liste;
  return liste.filter((x, i) => i < KISA_LISTE || kalir(x));
}
