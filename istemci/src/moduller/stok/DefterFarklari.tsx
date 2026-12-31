// Defter farkları (1692 a): gece karşılaştırmasında bakiyesi hareket defteriyle tutmayan eksenler. Ekran düzeltmez, gösterir;
// düzeltme sayım ya da geri almayla, hareketle yapılır.
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { DefterFarki, DefterFarklariCevabi } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu, Kart, Rozet, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { BakilacakIsler } from './BakilacakIsler.tsx';
import { miktarMetni, zamanMetni } from './gorunum.ts';
import { IsStokFarklari } from './IsStokFarklari.tsx';
import { KararIzleri } from './KararIzleri.tsx';
import { LotSayaclariKarti } from './LotSayaclari.tsx';
import { LotSayilariKarti } from './LotSayilari.tsx';
import { ElleVerisKarti } from './ElleVeris.tsx';
import { hataMetni } from './ortak.tsx';
import { ParcaSahibiFarklari } from './ParcaSahibiFarklari.tsx';
import { TutanKaydiKarti } from './TutanKaydi.tsx';
import { SiparissizTeslimler } from './SiparissizTeslimler.tsx';
import { StokIzgarasi, type StokGorunumleri } from './StokIzgarasi.tsx';
import './stok.css';

const farkMetni = (f: DefterFarki): string => {
  const d = Number(f.bakiye) - Number(f.defter);
  return `${d > 0 ? '+' : ''}${miktarMetni(d.toFixed(3))}`;
};

// 4470: ayrı sayfa değil, Malzemeler'in görünümü; görünüm cipleri tablonun araç çubuğundadır.
export function DefterFarklari({ gorunumler }: { gorunumler: StokGorunumleri }) {
  const liste = useQuery({ queryKey: anahtarlar.liste('defter-farklari', {}), queryFn: () => api.get<DefterFarklariCevabi>('/stok/defter-farklari') });
  if (liste.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (liste.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(liste.error)} yenile={() => void liste.refetch()} />;
  const { kararIzleri, isler, parcaSahibi, karsilastirma, farklar, lotSayilari, lotSayaclari, tutanKaydi, siparissizTeslimler = [], elleVeris } = liste.data;
  const sutunlar: Sutun<DefterFarki>[] = [
    { anahtar: 'konum', baslik: 'Konum', mono: true, sabit: 'sol', hucre: (f) => <Link to={`/stok/konumlar/${f.konumId}`}>{f.konumKod ?? `Konum ${f.konumId}`}</Link>, csv: (f) => f.konumKod ?? `Konum ${f.konumId}` },
    { anahtar: 'malzeme', baslik: 'Malzeme', kes: true, hucre: (f) => <Link to={`/stok/malzemeler/${f.malzemeId}`}>{f.malzemeAd ?? `Kart ${f.malzemeId}`}</Link>, csv: (f) => f.malzemeAd ?? `Kart ${f.malzemeId}` },
    { anahtar: 'parti', baslik: 'Parti', hucre: (f) => f.lotNo ?? 'Partisiz' },
    { anahtar: 'durum', baslik: 'Durum', hucre: (f) => f.kaliteDurumu },
    { anahtar: 'statu', baslik: 'Statü', hucre: (f) => (f.statuId === null ? '—' : `Statü ${f.statuId}`) },
    { anahtar: 'bakiye', baslik: 'Bakiye', hizala: 'sag', hucre: (f) => miktarMetni(f.bakiye) },
    { anahtar: 'defter', baslik: 'Defter', hizala: 'sag', hucre: (f) => miktarMetni(f.defter) },
    { anahtar: 'fark', baslik: 'Fark', hizala: 'sag', hucre: (f) => <strong>{farkMetni(f)}</strong> },
  ];
  return (
    <>
      <SiparissizTeslimler teslimler={siparissizTeslimler} />
      <KararIzleri izler={kararIzleri} />
      <Kart baslik={karsilastirma === null ? 'Bakiye ve defter · henüz karşılaştırılmadı' : `Bakiye ve defter · ${zamanMetni(karsilastirma.zaman)}`}>
        {karsilastirma !== null && (karsilastirma.farkSayisi === 0
          ? <Rozet ton="tamam">Bakiye defterle tutuyor</Rozet>
          : <Rozet ton="uyari">{`${karsilastirma.farkSayisi} eksende fark var`}</Rozet>)}
        <StokIzgarasi anahtar="stok:defter-farklari" etiket="Bakiye ve defter farkları" sutunlar={sutunlar} satirlar={farklar} satirAnahtari={(f) => `${f.malzemeId}-${f.konumId}-${f.partiId ?? 0}-${f.statuId ?? 0}-${f.kaliteDurumu}`}
          bosMesaj={karsilastirma === null ? 'İlk karşılaştırma gece yapılacak.' : 'Fark yok.'} gorunumler={gorunumler} />
      </Kart>
      <BakilacakIsler />
      {isler !== null && <IsStokFarklari isler={isler} />}
      {parcaSahibi !== null && <ParcaSahibiFarklari kayit={parcaSahibi} />}
      {lotSayilari !== undefined && <LotSayilariKarti sayilar={lotSayilari} />}
      {lotSayaclari !== undefined && <LotSayaclariKarti kayit={lotSayaclari} />}
      {tutanKaydi !== undefined && <TutanKaydiKarti kayit={tutanKaydi} />}
      {elleVeris !== undefined && <ElleVerisKarti sayilar={elleVeris} />}
    </>
  );
}
