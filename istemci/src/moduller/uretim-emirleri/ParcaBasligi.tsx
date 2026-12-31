import type { ReactNode } from 'react';
import { Rozet, type RozetTonu } from '../../ortak/arayuz/index.ts';
import { parcaOzeti, type ParcaDurumu, type ParcaGrubu } from './dal-gruplari.ts';
import './parca-basligi.css';

const DURUM: Readonly<Record<ParcaDurumu, { ad: string; ton: RozetTonu }>> = {
  bekliyor: { ad: 'Bekliyor', ton: 'pasif' }, calisiyor: { ad: 'Üretimde', ton: 'bilgi' }, tamam: { ad: 'Bitti', ton: 'tamam' }, iptal: { ad: 'İptal', ton: 'pasif' },
};
export const dalRozeti = (dal: string | null): ReactNode => <Rozet ton={dal === null ? 'pasif' : 'bilgi'} gorunum={dal === null ? 'cizgi' : 'dolu'}>{dal ?? 'Mamul'}</Rozet>;
export function parcaDurumu(isler: ParcaGrubu['isler']): ReactNode {
  const o = parcaOzeti(isler);
  return <span className="tc-parca-durum"><Rozet ton={DURUM[o.durum].ton}>{DURUM[o.durum].ad}</Rozet><small>{o.biten}/{o.toplam} işlem bitti</small></span>;
}

// Emir sayfasında parçanın başlığı: hangi parça, kaç adet, ne durumda. Emir listesinde aynı bilgiler alt satırın sütunlarındadır.
export function ParcaBasligi({ grup, urun, adet }: { grup: ParcaGrubu; urun: { kod: string | null; ad: string } | null; adet: number | null }) {
  const m = grup.dal === null ? urun : grup.malzeme;
  return (
    <span className="tc-parca-basligi">
      {dalRozeti(grup.dal)}
      {m?.kod != null && <b className="tc-emir-kod">{m.kod}</b>}
      <span className="tc-parca-ad">{m?.ad}</span>
      {adet !== null && <span className="tc-parca-adet">{adet} adet</span>}
      {parcaDurumu(grup.isler)}
    </span>
  );
}
