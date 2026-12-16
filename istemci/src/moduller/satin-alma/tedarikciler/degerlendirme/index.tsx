import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { TD_DURUM_ADLARI, TD_UYARILARI, TD_UYARI_ADLARI, type TdDurumu, type TdUyari } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';
import type { TdListeCevabi, TdListeSatiri } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import { DurumKutusu } from '../../../../ortak/arayuz/DurumKutusu.tsx';
import { FiltreCipleri } from '../../../../ortak/arayuz/FiltreCipleri.tsx';
import { Tablo, type Sutun } from '../../../../ortak/arayuz/Tablo.tsx';
import { api } from '../../../../ortak/veri/api.ts';
import { DurumRozeti, TD_LISTE_ANAHTARI, UyariRozetleri, puanMetni, tarihMetni } from './ortak.tsx';
import { SicilKarti } from './Sicil.tsx';
import './degerlendirme.css';

export { TD_LISTE_ANAHTARI } from './ortak.tsx';

// 4513 (karar a, madde 1): tedarikçi değerlendirmesi Satın alma > Tedarikçiler'de; veri ve onay Kalite Merkezi'nde (236 a).

type Suzgec = 'hepsi' | TdDurumu | 'yok';
const SUZGECLER: readonly { deger: Suzgec; baslik: string }[] = [
  { deger: 'hepsi', baslik: 'Hepsi' }, { deger: 'onay_bekliyor', baslik: 'Onay bekliyor' }, { deger: 'aday', baslik: 'Aday' },
  { deger: 'onayli', baslik: 'Onaylı' }, { deger: 'sartli_onayli', baslik: 'Şartlı' }, { deger: 'askida', baslik: 'Askıda' },
  { deger: 'yok', baslik: 'Değerlendirme yok' },
];
// D5: uyarı süzgeci; satır uyarıyı sunucudan hazır alır (bugün tesis gününe göre).
type UyariSuzgeci = 'hepsi' | TdUyari;
const UYARI_SUZGECLERI: readonly { deger: UyariSuzgeci; baslik: string }[] = [
  { deger: 'hepsi', baslik: 'Hepsi' }, ...TD_UYARILARI.map((u) => ({ deger: u, baslik: TD_UYARI_ADLARI[u] })),
];

export function TedarikciDegerlendirme() {
  const [suzgec, suzgecYaz] = useState<Suzgec>('hepsi');
  const [uyari, uyariYaz] = useState<UyariSuzgeci>('hepsi');
  // Seçili firma adreste durur (geri tuşu, paylaşılan bağlantı): ?sekme=degerlendirme&firma=<kimlik>.
  const [adres, adresYaz] = useSearchParams();
  const firmaParam = Number(adres.get('firma'));
  const secili = Number.isInteger(firmaParam) && firmaParam > 0 ? firmaParam : null;
  const seciliYaz = (id: number | null) => {
    adresYaz((a) => { const y = new URLSearchParams(a); if (id === null) y.delete('firma'); else y.set('firma', String(id)); return y; });
  };
  const q = useQuery({ queryKey: TD_LISTE_ANAHTARI, queryFn: () => api.get<TdListeCevabi>('/kalite-merkezi/tedarikci-degerlendirmeleri') });
  const satirlar = useMemo(
    () => (q.data?.firmalar ?? [])
      .filter((f) => suzgec === 'hepsi' || (suzgec === 'yok' ? f.durum === null : f.durum === suzgec))
      .filter((f) => uyari === 'hepsi' || f.uyarilar.includes(uyari)),
    [q.data, suzgec, uyari],
  );
  if (secili !== null) return <SicilKarti firmaId={secili} geri={() => { seciliYaz(null); }} />;
  if (q.isError) return <DurumKutusu durum="hata" hata={q.error} yenile={() => void q.refetch()} />;
  const sutunlar: Sutun<TdListeSatiri>[] = [
    { anahtar: 'kod', baslik: 'Sicil', mono: true, kirilmaz: true, hucre: (f) => f.kod ?? '–' },
    { anahtar: 'ad', baslik: 'Unvan', hucre: (f) => f.ad },
    { anahtar: 'ilk', baslik: 'İlk puan', hizala: 'sag', mono: true, hucre: (f) => puanMetni(f.ilkPuan) },
    { anahtar: 'anlik', baslik: 'Anlık puan', hizala: 'sag', mono: true, hucre: (f) => puanMetni(f.anlikPuan) },
    { anahtar: 'durum', baslik: 'Durum', hucre: (f) => <DurumRozeti durum={f.durum} />, csv: (f) => (f.durum === null ? 'Değerlendirme yok' : TD_DURUM_ADLARI[f.durum]) },
    { anahtar: 'sonraki', baslik: 'Sonraki değerlendirme', kirilmaz: true, hucre: (f) => tarihMetni(f.sonrakiDegerlendirme) },
    {
      anahtar: 'uyari', baslik: 'Uyarı', hucre: (f) => <UyariRozetleri satir={f} />,
      csv: (f) => f.uyarilar.map((u) => TD_UYARI_ADLARI[u]).join('; '),
    },
  ];
  return (
    <div className="td-liste">
      <p className="td-not">İlk değerlendirme, durum ve belge süreleri. Satın alma girer, Kalite onaylar.</p>
      <FiltreCipleri etiket="Durum" secenekler={SUZGECLER} secili={suzgec} sec={suzgecYaz} />
      <div className="td-suzgec-satiri">
        <span className="td-suzgec-etiketi" aria-hidden="true">Uyarı:</span>
        <FiltreCipleri etiket="Uyarı" secenekler={UYARI_SUZGECLERI} secili={uyari} sec={uyariYaz} />
      </div>
      <Tablo etiket="Tedarikçi değerlendirme" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(f) => String(f.id)} satirSec={(f) => { seciliYaz(f.id); }}
        yukleniyor={q.isLoading} bosMesaj="Bu süzgeçte tedarikçi yok." />
    </div>
  );
}
