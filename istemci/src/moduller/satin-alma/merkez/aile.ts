import { S } from './store.ts';
import type { PurchaseRequest } from './tipler.ts';

/** Aynı ailenin öteki parçaları, numara sırasıyla. Yetki yüzünden okunamayan parça listede yoktur. */
export function digerParcalar(r: PurchaseRequest): PurchaseRequest[] {
  const bulunan = new Set([r.id]), kuyruk = [r];
  while (kuyruk.length) {
    const a = kuyruk.pop()!.ayrilma;
    for (const id of [a?.ayrildigi?.id, ...(a?.ayrilanlar ?? []).map((x) => x.id)]) {
      const p = id === undefined || bulunan.has(id) ? undefined : S.requests[id];
      if (p) { bulunan.add(p.id); kuyruk.push(p); }
    }
  }
  bulunan.delete(r.id);
  return [...bulunan].map((id) => S.requests[id]!).sort((a, b) => a.no.localeCompare(b.no, 'tr', { numeric: true }));
}
