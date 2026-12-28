import type { StokGrubu } from '#paylasilan/sozlesme/stok.ts';
import type { RozetTonu } from '../../../ortak/arayuz/index.ts';

// Stok'un değer grupları (228 a); ad ve ton ekranda tek yerde.
export const STOK_GRUBU: Readonly<Record<StokGrubu, { ad: string; ton: RozetTonu }>> = {
  kullanilabilir: { ad: 'Depoda', ton: 'tamam' },
  kalite: { ad: 'Kalite bekleyen / red', ton: 'uyari' },
  fason: { ad: 'Fasonda', ton: 'bilgi' },
  yolda: { ad: 'Yolda', ton: 'bilgi' },
  hurda: { ad: 'Hurda', ton: 'hata' },
  diger: { ad: 'Üretimde ve diğer', ton: 'pasif' },
};
