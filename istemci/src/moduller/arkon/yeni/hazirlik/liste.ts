// 4214 (KOK-NEDEN Dilim 2): gönderen ekran yazdığı paketi listede yerinde günceller; tam okuma arka planda gelir. Liste Hazırlık'ın
// okuduğu sırayı korur (son değişen üstte).
export function paketiYerineKoy<T extends { id: string; updatedAt: number }>(liste: readonly T[], n: T): T[] {
  return [n, ...liste.filter((x) => x.id !== n.id)].sort((a, b) => b.updatedAt - a.updatedAt);
}

// Arka planda üst üste başlayan tam okumalardan yalnız en son başlayanı listeye yazar: önce başlayıp geç dönen okuma, ondan sonra
// yapılmış yerinde güncellemeyi eski veriyle ezmesin (toplu gönderimde her paket bir okuma başlatır).
export function sonOkumaSayaci(): { baslat: () => number; gecerli: (k: number) => boolean } {
  let son = 0;
  return { baslat: () => ++son, gecerli: (k) => k === son };
}
