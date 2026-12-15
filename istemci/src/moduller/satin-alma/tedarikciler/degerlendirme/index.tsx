import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { TD_DURUM_ADLARI, type TdDurumu } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';
import type { TdListeCevabi, TdListeSatiri } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import { DurumKutusu } from '../../../../ortak/arayuz/DurumKutusu.tsx';
import { FiltreCipleri } from '../../../../ortak/arayuz/FiltreCipleri.tsx';
import { Rozet, type RozetTonu } from '../../../../ortak/arayuz/Rozet.tsx';
import { Tablo, type Sutun } from '../../../../ortak/arayuz/Tablo.tsx';
import { api } from '../../../../ortak/veri/api.ts';
import './degerlendirme.css';

// 4513 (karar a, madde 1): tedarikçi değerlendirmesi Satın alma > Tedarikçiler'de; veri ve onay Kalite Merkezi'nde (236 a).
export const TD_LISTE_ANAHTARI = ['kalite-merkezi', 'tedarikci-degerlendirmeleri'] as const;
const DURUM_TONU: Record<TdDurumu, RozetTonu> = {
  aday: 'bilgi', onay_bekliyor: 'uyari', onayli: 'tamam', sartli_onayli: 'uyari', uygun_degil: 'hata', askida: 'hata',
  listeden_cikarildi: 'pasif', kapsam_disi: 'pasif',
};
export const puanMetni = (n: number | null): string => (n === null ? '–' : n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
export const tarihMetni = (t: string | null): string => (t === null ? '–' : `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`);
export function DurumRozeti({ durum }: { durum: TdDurumu | null }) {
  return durum === null ? <Rozet ton="pasif" gorunum="cizgi">Değerlendirme yok</Rozet> : <Rozet ton={DURUM_TONU[durum]}>{TD_DURUM_ADLARI[durum]}</Rozet>;
}

type Suzgec = 'hepsi' | TdDurumu | 'yok';
const SUZGECLER: readonly { deger: Suzgec; baslik: string }[] = [
  { deger: 'hepsi', baslik: 'Hepsi' }, { deger: 'onay_bekliyor', baslik: 'Onay bekliyor' }, { deger: 'aday', baslik: 'Aday' },
  { deger: 'sartli_onayli', baslik: 'Şartlı' }, { deger: 'yok', baslik: 'Değerlendirme yok' },
];

export function TedarikciDegerlendirme() {
  const [suzgec, suzgecYaz] = useState<Suzgec>('hepsi');
  const q = useQuery({ queryKey: TD_LISTE_ANAHTARI, queryFn: () => api.get<TdListeCevabi>('/kalite-merkezi/tedarikci-degerlendirmeleri') });
  const satirlar = useMemo(
    () => (q.data?.firmalar ?? []).filter((f) => suzgec === 'hepsi' || (suzgec === 'yok' ? f.durum === null : f.durum === suzgec)),
    [q.data, suzgec],
  );
  if (q.isError) return <DurumKutusu durum="hata" hata={q.error} yenile={() => void q.refetch()} />;
  const sutunlar: Sutun<TdListeSatiri>[] = [
    { anahtar: 'kod', baslik: 'Sicil', mono: true, hucre: (f) => f.kod ?? '–' },
    { anahtar: 'ad', baslik: 'Unvan', hucre: (f) => f.ad },
    { anahtar: 'ilk', baslik: 'İlk puan', hizala: 'sag', mono: true, hucre: (f) => puanMetni(f.ilkPuan) },
    { anahtar: 'anlik', baslik: 'Anlık puan', hizala: 'sag', mono: true, hucre: (f) => puanMetni(f.anlikPuan) },
    { anahtar: 'durum', baslik: 'Durum', hucre: (f) => <DurumRozeti durum={f.durum} />, csv: (f) => (f.durum === null ? 'Değerlendirme yok' : TD_DURUM_ADLARI[f.durum]) },
    { anahtar: 'sonraki', baslik: 'Sonraki değerlendirme', kirilmaz: true, hucre: (f) => tarihMetni(f.sonrakiDegerlendirme) },
  ];
  return (
    <div className="td-liste">
      <p className="td-not">İlk değerlendirme, durum ve belge süreleri. Satın alma girer, Kalite onaylar.</p>
      <FiltreCipleri etiket="Durum" secenekler={SUZGECLER} secili={suzgec} sec={suzgecYaz} />
      <Tablo etiket="Tedarikçi değerlendirme" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(f) => String(f.id)}
        yukleniyor={q.isLoading} bosMesaj="Bu süzgeçte tedarikçi yok." />
    </div>
  );
}
