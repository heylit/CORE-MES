// 4214 (KOK-NEDEN Dilim 2): gönderen ekran yazdığı paketi listede yerinde günceller; tam okuma arka planda gelir. Liste Hazırlık'ın
// okuduğu sırayı korur (son değişen üstte).
// 4488: listeye konan kopya hazır çizim verisini (`derived`, büyük 3B model) taşımaz; liste onsuz okunur (4214), açılan paket onu ayrıca
// okur. Dosya baytı arka plandaki tam okumayla işaretli kopyaya döner (store.ts yazilanTaban).
export function paketiYerineKoy<T extends { id: string; updatedAt: number; derived?: unknown }>(liste: readonly T[], n: T): T[] {
  return [listeKopyasi(n), ...liste.filter((x) => x.id !== n.id)].sort((a, b) => b.updatedAt - a.updatedAt);
}

function listeKopyasi<T extends { derived?: unknown }>(n: T): T {
  if (!('derived' in n)) return n;
  const { derived: _, ...k } = n;
  return k as T;
}

// Arka planda üst üste başlayan tam okumalardan yalnız en son başlayanı listeye yazar: önce başlayıp geç dönen okuma, ondan sonra
// yapılmış yerinde güncellemeyi eski veriyle ezmesin (toplu gönderimde her paket bir okuma başlatır).
export function sonOkumaSayaci(): { baslat: () => number; gecerli: (k: number) => boolean } {
  let son = 0;
  return { baslat: () => ++son, gecerli: (k) => k === son };
}
