import { createContext, useContext, useMemo } from 'react';

// İş emri no (Reçete ve Rota kaydı orders[].no). Çalışmadaki sipariş kimliği emrin iç kimliğidir (girdi.betik); kullanıcı emri
// numarasıyla tanır, ekranlar tam no gösterir (2693 a). Parça soneki (/2) korunur; numarası bilinmeyen kimlik olduğu gibi yazılır.
export type EmirNo = (id: string) => string;
// `canli` planlama kaynağının emirleridir (`/plan/planlama-kaynagi` emirler): Reçete ve Rota kaydı yazıldıktan sonra başka sayfadan açılan
// emrin numarası yalnız orada vardır; ikisinde de varsa canlı olan geçer.
export function emirNoOkuyucu(kayit: unknown, canli?: unknown): EmirNo {
  const liste = (k: unknown): unknown[] => {
    const orders = k !== null && typeof k === 'object' ? (k as { orders?: unknown }).orders : undefined;
    return Array.isArray(orders) ? orders as unknown[] : [];
  };
  const m = new Map<string, string>();
  for (const o of [...liste(kayit), ...liste(canli)]) {
    if (o === null || typeof o !== 'object') continue;
    const { id, no } = o as { id?: unknown; no?: unknown };
    if ((typeof id === 'string' || typeof id === 'number') && typeof no === 'string' && no.trim()) m.set(String(id), no.trim());
  }
  return (id) => {
    const p = /^(.*)(\/\d+)$/.exec(id);
    const kok = p?.[1] ?? id;
    const no = m.get(kok);
    return no ? `${no}${p?.[2] ?? ''}` : id;
  };
}

export function useEmirNo(receteRotaKaydi: unknown, canli?: unknown): EmirNo {
  return useMemo(() => emirNoOkuyucu(receteRotaKaydi, canli), [receteRotaKaydi, canli]);
}

// Adım kimliği `<sipariş>.<adım>`: ekranda sipariş kısmı emir no yazılır.
export function isAdi(emirNo: EmirNo, id: string, job: string): string {
  return id.startsWith(`${job}.`) ? `${emirNo(job)}${id.slice(job.length)}` : id;
}

// Dar yerde emir no: ayırt eden kuyruk kalır (MM-ORN-00002-26-11-005 → …11-005). Baştaki ön ek bütün emirlerde aynıdır; sondan kırpmak
// satırları birbirinin aynısı gösterir.
export function emirKuyrugu(no: string): string {
  const p = no.split('-');
  return p.length > 2 ? `…${p.slice(-2).join('-')}` : no;
}

// Emir no baş ve kuyruk olarak ikiye ayrılır (baş + kuyruk = no): kuyruk emirleri ayırt eden son dört parçadır (sıra, yıl, ay, no:
// 00001-26-11-030); ortak ön ek baştadır ve yer yoksa gider. Dört parçası olmayan no tek parçadır.
export function emirNoParcalari(no: string): [string, string] {
  const p = no.split('-');
  if (p.length <= 4) return [no, ''];
  const kuyruk = p.slice(-4).join('-');
  return [no.slice(0, no.length - kuyruk.length), kuyruk];
}

// Kokpit'in dar yerlerinde (çubuk, telefon listesi, Ay, sipariş satırı) emir ve sipariş no tek kısaltmayla yazılır: sondan iki parça
// ("…12-038"). Numara dışarıdan gelir (Reçete ve Rota kaydı, sipariş); son sıranın ay ya da sipariş başına sıfırlanıp sıfırlanmadığı
// bilinmez. Ekrandaki iki farklı numara aynı kısaltmaya düşerse ikisi de ayrılana kadar birer parça uzar ("…00002-26-12-038").
export type EmirKisaltma = (no: string) => string;
export function emirKisaltici(nolar: Iterable<string>): EmirKisaltma {
  const parca = new Map<string, number>(), uzunluk = (n: string) => n.split('-').length;
  let kalan = [...new Set(nolar)].filter((n) => uzunluk(n) > 2);
  for (const n of kalan) parca.set(n, 2);
  while (kalan.length > 0) {
    const grup = new Map<string, string[]>();
    for (const n of kalan) { const t = n.split('-').slice(-(parca.get(n) ?? 2)).join('-'); grup.set(t, [...(grup.get(t) ?? []), n]); }
    kalan = [...grup.values()].filter((l) => l.length > 1).flat().filter((n) => {
      const k = (parca.get(n) ?? 2) + 1;
      parca.set(n, k);
      return k < uzunluk(n);
    });
  }
  return (no) => {
    const k = parca.get(no);
    if (k === undefined) return emirKuyrugu(no);
    return k >= uzunluk(no) ? no : `…${no.split('-').slice(-k).join('-')}`;
  };
}
const EmirKisaBaglami = createContext<EmirKisaltma>(emirKuyrugu);
export const EmirKisaSaglayici = EmirKisaBaglami.Provider;
export const useEmirKisa = (): EmirKisaltma => useContext(EmirKisaBaglami);
