// 4214 (KOK-NEDEN Dilim 2): gönderen ekran yazdığı paketi listede yerinde günceller; tam okuma arka planda gelir. Liste Hazırlık'ın
// okuduğu sırayı korur (son değişen üstte).
export function paketiYerineKoy<T extends { id: string; updatedAt: number }>(liste: readonly T[], n: T): T[] {
  return [n, ...liste.filter((x) => x.id !== n.id)].sort((a, b) => b.updatedAt - a.updatedAt);
}
