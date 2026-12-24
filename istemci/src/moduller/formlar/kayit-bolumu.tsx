import { lazy } from 'react';
import type { KayitBolumu } from '../../ortak/rota/kayit-bolumleri.tsx';

// Formlar'dan alt kattaki modülün (istasyonlar) sayfasına "Formlar" bölümünü kabuk üzerinden verir; üst kattakiler `disari.ts`'ten alır.
export const kayitBolumu: KayitBolumu = {
  anahtar: 'formlar', sira: 10, islem: 'formlar.oku',
  bolum: lazy(async () => ({ default: (await import('./KaydaBagliFormlar.tsx')).KaydaBagliFormlar })),
};
