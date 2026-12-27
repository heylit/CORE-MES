import { useState } from 'react';
import { Dugme, Girdi, Pencere } from '../../../../ortak/arayuz/index.ts';
import { GEREKCE_EN_AZ, type Sonuc } from './kurallar.ts';

interface Ozellikler { sonuc: Sonuc; kapat: () => void; cikar: () => void; yineDeEkle: (gerekce: string) => void }

export function AyniPenceresi({ sonuc, kapat, cikar, yineDeEkle }: Ozellikler) {
  const [gerekce, gerekceYaz] = useState('');
  const kisa = Array.from(gerekce.trim()).length < GEREKCE_EN_AZ;
  return (
    <Pencere
      acik kapat={kapat} yaziSorusu={false} baslik="Bu malzeme zaten var"
      alt={<><Dugme onClick={cikar}>Satırı çıkar</Dugme><Dugme tur="birincil" disabled={kisa} onClick={() => { yineDeEkle(gerekce.trim()); }}>Yine de ekle</Dugme></>}
    >
      <p className="tc-mt-pencere"><b>{sonuc.ad}</b> şurada var: {sonuc.ayni.join(', ')}.</p>
      <Girdi etiket="Yine de ayrı kart açılacaksa nedeni" ipucu={`En az ${String(GEREKCE_EN_AZ)} karakter`} value={gerekce} onChange={(o) => { gerekceYaz(o.target.value); }} placeholder="Örn. müşteri malı, ayrı izlenecek" />
    </Pencere>
  );
}
