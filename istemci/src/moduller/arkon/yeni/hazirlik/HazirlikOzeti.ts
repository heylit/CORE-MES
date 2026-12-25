import type { HazirlikMaddesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';

// Maddenin düzeltildiği paket sekmesi. Üretim tablosu (4714) paketi `?sekme=` ile açar ve dönüşü adresin yanında taşır.
export const PAKET_SEKMELERI = ['docs', 'steps', 'pub'] as const;
export type PaketSekmesi = (typeof PAKET_SEKMELERI)[number];
export const maddeSekmesi = (m: HazirlikMaddesi | null): PaketSekmesi => (m === 'talimat' ? 'steps' : 'pub');
export const SEKME_PARAMETRESI = 'sekme';
export const sekmeParametresiOku = (deger: string | null): PaketSekmesi | null => PAKET_SEKMELERI.find((x) => x === deger) ?? null;
export const TABLODAN = { tablodan: true } as const;
export const tablodanMi = (durum: unknown): boolean => typeof durum === 'object' && durum !== null && 'tablodan' in durum && durum.tablodan === true;
