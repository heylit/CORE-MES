import type { FasonParcaHali } from './sozlesme/fason-parca-hali.ts';

// Stoktaki ara stok rozetiyle aynı söz ("OP 10 ✓ Torna (CNC) bitti", 4660).
export function parcaStatusuMetni(h: Pick<FasonParcaHali, 'adim' | 'gectigi' | 'cikti' | 'durum'>): string {
  const bitti = (o: FasonParcaHali['adim']): string => `OP ${String(o.opNo)} ✓ ${o.ad} bitti`;
  if (h.durum === 'dondu') return bitti(h.adim);
  if (h.gectigi.length === 0) return 'Operasyon görmedi';
  return h.gectigi.map((o) => (h.cikti ? bitti(o) : `OP ${String(o.opNo)} ${o.ad} sonrası`)).join(' + ');
}
export function parcaDurumuMetni(h: Pick<FasonParcaHali, 'durum' | 'adet'>): string | null {
  if (h.durum === null) return null;
  if (h.durum === 'hurda') return 'Firmada hurda';
  return h.durum === 'gidecek' ? 'Gidecek' : h.durum === 'dondu' ? 'Döndü' : h.adet === null ? 'Fasonda' : `Fasonda ${h.adet.toLocaleString('tr-TR')} adet`;
}
export const parcaHaliMetni = (h: FasonParcaHali): string => [parcaStatusuMetni(h), parcaDurumuMetni(h)].filter((x) => x !== null).join(' · ');
