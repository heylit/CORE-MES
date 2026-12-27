import { useState } from 'react';
import { Dugme, Girdi, IsaretKutusu, Pencere } from '../../../../ortak/arayuz/index.ts';
import { GEREKCE_EN_AZ, yerler, type Sonuc } from './kurallar.ts';

// `oteki`: aynı soruyu bekleyen, adı farklı öteki satır sayısı; neden onlara da yazılabilir.
interface Ozellikler { sonuc: Sonuc; oteki: number; kapat: () => void; cikar: () => void; yineDeEkle: (gerekce: string, otekilere: boolean) => void }

export function AyniPenceresi({ sonuc, oteki, kapat, cikar, yineDeEkle }: Ozellikler) {
  const [gerekce, gerekceYaz] = useState('');
  const [otekilere, otekilereYaz] = useState(false);
  const kisa = Array.from(gerekce.trim()).length < GEREKCE_EN_AZ;
  return (
    <Pencere
      acik kapat={kapat} yaziSorusu={false} baslik={sonuc.adFarkli ? 'Kategorisi ve çeşidi aynı malzeme var' : 'Bu malzeme zaten var'}
      alt={<><Dugme onClick={cikar}>Satırı çıkar</Dugme><Dugme tur="birincil" disabled={kisa} onClick={() => { yineDeEkle(gerekce.trim(), oteki > 0 && otekilere); }}>Yine de ekle</Dugme></>}
    >
      <p className="tc-mt-pencere"><b>{sonuc.ad}</b> {sonuc.adFarkli ? 'ile kategorisi ve çeşidi aynı, adı farklı' : 'şurada var'}: {yerler(sonuc.ayni)}.</p>
      <Girdi etiket="Yine de ayrı kart açılacaksa nedeni" ipucu={`En az ${String(GEREKCE_EN_AZ)} karakter`} value={gerekce} onChange={(o) => { gerekceYaz(o.target.value); }} placeholder={sonuc.adFarkli ? 'Örn. çapı farklı' : 'Örn. müşteri malı, ayrı izlenecek'} />
      {oteki > 0 && <IsaretKutusu etiket={`Adı farklı öteki ${String(oteki)} satıra da yaz`} checked={otekilere} onChange={(o) => { otekilereYaz(o.target.checked); }} />}
    </Pencere>
  );
}
