// Sahipsiz statülü stok (2547 a, B-2482-12): statüde durup açık hiçbir emre ayrılmamış malzeme. Rezervesi kaldırılan ya da emri kapanan
// statülü stok buradadır. Bitmiş işten artanı başka iş yalnız onayla kullanır; onay üstteki karttan verilir (4985). Ayırma ve kaldırma malzeme ayrıntısındadır.
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { SahipsizStatuluCevabi } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu, Kart, Rozet, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { ArtanParcalar } from './ArtanParcalar.tsx';
import { miktarMetni } from './gorunum.ts';
import { hataMetni, KaliteRozeti } from './ortak.tsx';
import { useAraStok, useStatuAdi } from './statu.ts';
import { AraStokRozeti } from './ara-stok.tsx';
import { StatuluKarsilastirma } from './StatuluKarsilastirma.tsx';
import { StokIzgarasi, type StokGorunumleri } from './StokIzgarasi.tsx';
import './stok.css';

type Satir = SahipsizStatuluCevabi['satirlar'][number];

// 4470: ayrı sayfa değil, Malzemeler'in görünümü; görünüm cipleri tablonun araç çubuğundadır.
export function SahipsizStatulu({ gorunumler }: { gorunumler: StokGorunumleri }) {
  return <><SahipsizListe gorunumler={gorunumler} /><StatuluKarsilastirma /></>;
}

function SahipsizListe({ gorunumler }: { gorunumler: StokGorunumleri }) {
  const statuAdi = useStatuAdi();
  const araStok = useAraStok();
  const liste = useQuery({ queryKey: anahtarlar.liste('sahipsiz-statulu', {}), queryFn: () => api.get<SahipsizStatuluCevabi>('/stok/sahipsiz-statulu') });
  if (liste.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (liste.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(liste.error)} yenile={() => void liste.refetch()} />;
  const { satirlar } = liste.data;
  const sutunlar: Sutun<Satir>[] = [
    { anahtar: 'malzeme', baslik: 'Malzeme', sabit: 'sol', kes: true, hucre: (s) => <Link to={`/stok/malzemeler/${s.malzemeId}`}>{s.malzemeAd ?? `Kart ${s.malzemeId}`}</Link>, csv: (s) => s.malzemeAd ?? `Kart ${s.malzemeId}` },
    { anahtar: 'kod', baslik: 'Stok kodu', mono: true, hucre: (s) => s.malzemeKod ?? '—' },
    { anahtar: 'statu', baslik: 'Statü', hucre: (s) => { const a = araStok(s.statuId); return <>{a === null ? <Rozet ton="bilgi">{statuAdi(s.statuId)}</Rozet> : <AraStokRozeti a={a} />} <KaliteRozeti durum={s.kaliteDurumu} /></>; }, csv: (s) => statuAdi(s.statuId) },
    { anahtar: 'konum', baslik: 'Konum', kes: true, hucre: (s) => (s.konumlar.length === 0 ? '—' : s.konumlar.join(', ')) },
    { anahtar: 'miktar', baslik: 'Statüde', hizala: 'sag', hucre: (s) => miktarMetni(s.miktar) },
    { anahtar: 'ayrilan', baslik: 'Emre ayrılan', hizala: 'sag', hucre: (s) => miktarMetni(s.ayrilan) },
    { anahtar: 'sahipsiz', baslik: 'Sahipsiz', hizala: 'sag', hucre: (s) => <strong>{miktarMetni(s.sahipsiz)}</strong> },
  ];
  return (
    <>
      <ArtanParcalar />
      <Kart baslik={satirlar.length === 0 ? 'Sahipsiz statülü stok yok' : `${satirlar.length} satır sahipsiz`}>
        {satirlar.length > 0 && <Rozet ton="uyari">Plan bu stoğu bir emrin zincirinde görmez</Rozet>}
        <StokIzgarasi anahtar="stok:sahipsiz-statulu" etiket="Sahipsiz statülü stok" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(s) => `${s.malzemeId}-${s.statuId}-${s.kaliteDurumu}`}
          bosMesaj="Statüdeki bütün stok açık emirlere ayrılı." gorunumler={gorunumler} />
      </Kart>
    </>
  );
}
