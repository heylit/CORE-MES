import type { ComponentProps } from 'react';
import { Alan } from './Alan.tsx';
import { AramaliSecim } from './AramaliSecim.tsx';

/** Form içinde aramalı seçim: etiketi, ipucu ve hatası öteki alanlarla aynı yerde durur, hatada odak ona gider. Zorunluyken Enter durağıdır: boşsa listesi açılır, doluysa geçilir. */
export function AramaliAlan({ ipucu, hata, zorunlu, ...secim }: Omit<ComponentProps<typeof AramaliSecim>, 'baglanti'> & { ipucu?: string; hata?: string; zorunlu?: boolean }) {
  return <Alan etiket={secim.etiket} ipucu={ipucu} hata={hata} zorunlu={zorunlu}>{(b) => <AramaliSecim {...secim} baglanti={zorunlu ? { ...b, 'data-durak': secim.deger === '' ? 'bos' : 'dolu' } : b} />}</Alan>;
}
