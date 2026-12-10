import { uc } from '#cekirdek/uc.ts';
import { haftalikRaporCevabi, haftalikRaporSorgusu } from '#paylasilan/sozlesme/uretim-emirleri-haftalik.ts';
import { haftalikRapor } from './rapor.ts';

// 4318: haftalık rapor yöneticiye ve planlamaya açıktır (Arkon yönetici paneliyle aynı); yeni işlem yoktur.
export const HAFTALIK_RAPOR_OKUMA = { biri: ['arkon.yonetici', 'uretim-emirleri.plana-al'] } as const;

export const haftalikRaporUclari = [
  uc({
    yontem: 'GET', yol: '/uretim-emirleri/haftalik-rapor', yetki: HAFTALIK_RAPOR_OKUMA, sorgu: haftalikRaporSorgusu, cevap: haftalikRaporCevabi,
    isle: ({ db, sorgu, kullanici }) => haftalikRapor(db, sorgu, new Date(), kullanici),
  }),
];
