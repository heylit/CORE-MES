import type { PurchaseRequest } from './tipler.ts';

// 2414 a: sunucudaki birleştirme koşullarının ekrandaki aynası (kurallar.ts birlestirmeReddi, birlesmeProjesiReddi, ayirmaReddi).
// Karar sunucudadır; burası düğmeyi boşuna basılmaz kılar ve nedenini söyler.
export const BIRLESTIRME_EN_AZ = 2;
export const BIRLESTIRME_EN_COK = 20;
export const BIRLESIK_KALEM_SINIRI = 200;

const kalanKalem = (r: PurchaseRequest): number => (r.items ?? []).length;

/** Bu talep tek başına birleştirilemiyorsa nedeni: `kisa` sütunda görünür, `uzun` bildirimde ve ipucunda. */
export function talepBirlesmeRedi(r: PurchaseRequest): { kisa: string; uzun: string } | null {
  if (r.birlesme) return { kisa: 'Birleştirildi', uzun: `${r.no} talebi ${r.birlesme.no} talebine birleştirildi; yeniden birleştirilmez.` };
  if ((r.kaynaklar ?? []).length > 0) return { kisa: 'Birleşik talep', uzun: `${r.no} birleşik talep; birleşik talep yeniden birleştirilmez.` };
  if (r.ayrilma) return { kisa: 'Bölünmüş talep', uzun: `${r.no} bölünmüş talebin parçası; birleştirilemez.` };
  if (r.status !== 'draft' && r.status !== 'rfq') return { kisa: 'Durumu uygun değil', uzun: `${r.no} taslak ya da teklif isteniyor durumunda değil; birleştirilemez.` };
  if ((r.quotes ?? []).length > 0 || (r.rfqs ?? []).length > 0 || r.award != null) return { kisa: 'Teklifi var', uzun: `${r.no} talebinin teklifi ya da kararı var; birleştirilemez.` };
  if (kalanKalem(r) === 0) return { kisa: 'Kalemi yok', uzun: `${r.no} talebinin kalemi yok; birleştirilemez.` };
  return null;
}

/** Bu talep tek başına birleştirilebilir mi: null evet, metin nedeni. */
export const talepBirlesmeNedeni = (r: PurchaseRequest): string | null => talepBirlesmeRedi(r)?.uzun ?? null;

/** Seçilen talepler birlikte birleştirilebilir mi: null evet, metin nedeni (ilk bulunan). */
export function birlestirmeNedeni(secilen: readonly PurchaseRequest[]): string | null {
  if (secilen.length < BIRLESTIRME_EN_AZ) return 'En az iki talep seçin.';
  if (secilen.length > BIRLESTIRME_EN_COK) return `En çok ${String(BIRLESTIRME_EN_COK)} talep birleştirilir.`;
  for (const r of secilen) {
    const neden = talepBirlesmeNedeni(r);
    if (neden !== null) return neden;
  }
  if (secilen.reduce((n, r) => n + kalanKalem(r), 0) > BIRLESIK_KALEM_SINIRI) return `Birleşik talep en çok ${String(BIRLESIK_KALEM_SINIRI)} kalem taşır.`;
  if (new Set(secilen.map((r) => r.projeId ?? null)).size > 1) return 'Talepler farklı projelere bağlı; aynı projenin talepleri birleştirilir.';
  return null;
}

/** Birleşik talep ayrılabilir mi: null evet, metin nedeni. */
export function ayirmaNedeni(r: PurchaseRequest): string | null {
  if ((r.kaynaklar ?? []).length === 0) return 'Bu talep birleşik talep değil.';
  if ((r.quotes ?? []).length > 0 || r.award != null) return 'Teklifi ya da kararı olan birleşik talep ayrılamaz.';
  return null;
}
