// Depo ve emir karşılaştırması (4967 RT-1): statüde duran parça ile açık emirlerin bir adımı geçip sonrakini bekleyen parçası yan yana.
// Yalnız gösterir. Bölümün hatası sayfanın üstündeki sahipsiz listeyi etkilemez.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { StatuluKarsilastirmaCevabi } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu, Kart, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, ApiHatasi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { miktarMetni, zamanMetni } from './gorunum.ts';
import { farkiYok, karsilastirmaSirala, NEDEN_METNI, statuMetni, type KarsilastirmaSatiri, type KarsilastirmaSiralamasi } from './karsilastirma.ts';
import { hataMetni } from './ortak.tsx';
import { StokIzgarasi } from './StokIzgarasi.tsx';
import './stok.css';

const farkMetni = (fark: string): string => `${Number(fark) > 0 ? '+' : ''}${miktarMetni(fark)}`;
const malzemeAdi = (s: KarsilastirmaSatiri): string => s.malzemeAd ?? `Kart ${String(s.malzemeId)}`;

const SUTUNLAR: readonly Sutun<KarsilastirmaSatiri>[] = [
  {
    anahtar: 'malzeme', baslik: 'Malzeme', sabit: 'sol', kes: true, kartta: true, csv: (s) => [s.malzemeKod, malzemeAdi(s)].filter(Boolean).join(' '),
    hucre: (s) => <div><Link to={`/stok/malzemeler/${String(s.malzemeId)}`}>{malzemeAdi(s)}</Link>{s.malzemeKod !== null && <small className="tc-stok-karsi-alt tc-stok-mono">{s.malzemeKod}</small>}</div>,
  },
  {
    anahtar: 'statu', baslik: 'Statü', kartta: true, csv: statuMetni,
    hucre: (s) => <div>{statuMetni(s)}{s.urunKod !== null && s.urunKod !== s.malzemeKod && <small className="tc-stok-karsi-alt">{s.urunKod} için</small>}</div>,
  },
  {
    anahtar: 'fark', baslik: 'Fark', hizala: 'sag', sirala: true, kartta: true, csv: (s) => s.fark,
    hucre: (s) => (s.fark === null ? '—' : farkiYok(s) ? '0' : <strong className="tc-stok-karsi-fark">{farkMetni(s.fark)}</strong>),
  },
  {
    anahtar: 'depoda', baslik: 'Depoda', hizala: 'sag', kartta: true, csv: (s) => s.depoda,
    hucre: (s) => <div>{miktarMetni(s.depoda)}{Number(s.kararBekleyen ?? 0) > 0 && <small className="tc-stok-karsi-alt">{miktarMetni(s.kararBekleyen)} karar bekliyor</small>}{s.elleVerilen !== null && <small className="tc-stok-karsi-alt">{[miktarMetni(s.elleVerilen), s.birim].filter(Boolean).join(' ')} elle verildi</small>}</div>,
  },
  {
    anahtar: 'emirlere', baslik: 'Emirlere göre', hizala: 'sag', kartta: true, csv: (s) => s.emirlere,
    hucre: (s) => <div>{miktarMetni(s.emirlere)}{s.neden !== null && <small className="tc-stok-karsi-alt">{NEDEN_METNI[s.neden]}</small>}</div>,
  },
  { anahtar: 'birim', baslik: 'Birim', kartta: true, hucre: (s) => s.birim ?? '—' },
  {
    anahtar: 'emirler', baslik: 'Emirler', kartta: true, csv: (s) => s.emirler.map((e) => `${miktarMetni(e.miktar)}: ${e.no}`).join(', '),
    hucre: (s) => (s.emirler.length === 0 ? '—' : (
      <ul className="tc-stok-karsi-emirler">
        {s.emirler.map((e) => <li key={e.id}>{miktarMetni(e.miktar)}: <Link to={`/uretim-emirleri/${String(e.id)}`}>{e.no}</Link></li>)}
      </ul>
    )),
  },
  { anahtar: 'sahipsiz', baslik: 'Sahipsiz', hizala: 'sag', sirala: true, hucre: (s) => miktarMetni(s.sahipsiz) },
  {
    anahtar: 'kaynak', baslik: 'Kaynak emir', csv: (s) => s.kaynakEmir?.no ?? null,
    hucre: (s) => (s.kaynakEmir === null ? '—' : <Link to={`/uretim-emirleri/${String(s.kaynakEmir.id)}`}>{s.kaynakEmir.no ?? `#${String(s.kaynakEmir.id)}`}</Link>),
  },
  { anahtar: 'sonHareket', baslik: 'Son hareket', sirala: true, csv: (s) => (s.sonHareket === null ? null : zamanMetni(s.sonHareket)), hucre: (s) => zamanMetni(s.sonHareket) },
];

export function StatuluKarsilastirma() {
  const [hepsi, setHepsi] = useState(false);
  const [siralama, setSiralama] = useState<KarsilastirmaSiralamasi | null>(null);
  const okuma = useQuery({
    queryKey: anahtarlar.liste('statulu-karsilastirma', {}), queryFn: () => api.get<StatuluKarsilastirmaCevabi>('/stok/statulu-karsilastirma'),
  });
  return (
    <Kart baslik="Depo ve emir karşılaştırması">
      {okuma.isPending ? <DurumKutusu durum="yukleniyor" />
        : okuma.isError ? (okuma.error instanceof ApiHatasi && okuma.error.durum === 403
          ? <DurumKutusu durum="bos" mesaj="Stok verisine erişiminiz yok." />
          : <DurumKutusu durum="hata" mesaj={hataMetni(okuma.error)} yenile={() => void okuma.refetch()} />)
          : <Tablosu veri={okuma.data} hepsi={hepsi} setHepsi={setHepsi} siralama={siralama} setSiralama={setSiralama} />}
    </Kart>
  );
}

function Tablosu({ veri, hepsi, setHepsi, siralama, setSiralama }: {
  veri: StatuluKarsilastirmaCevabi; hepsi: boolean; setHepsi: (h: boolean) => void;
  siralama: KarsilastirmaSiralamasi | null; setSiralama: (s: KarsilastirmaSiralamasi | null) => void;
}) {
  const farkli = veri.satirlar.filter((s) => !farkiYok(s));
  const gizli = hepsi ? 0 : veri.satirlar.length - farkli.length;
  return (
    <>
      <p className="tc-stok-not tc-stok-karsi-aciklama">
        Statüde duran miktar ile açık emirlerde sonraki adımı bekleyen miktar, malzemenin biriminde.
        Fark varsa emrin sayımına ve malzemenin statüsüne bakın.
      </p>
      {!veri.emirGorunur && <p className="tc-stok-not" role="note">Üretim emirlerine erişiminiz yok; Emirlere göre, Fark ve Emirler boş kalır.</p>}
      {gizli > 0 && <p className="tc-stok-not" role="status">Farkı olmayan {gizli} satır gizli.</p>}
      <StokIzgarasi
        anahtar="stok:statulu-karsilastirma" etiket="Depo ve emir karşılaştırması" sutunlar={SUTUNLAR} satirlar={karsilastirmaSirala(hepsi ? veri.satirlar : farkli, siralama)}
        satirAnahtari={(s) => s.anahtar} kip="kayit" siralama={siralama} siralamaDegistir={setSiralama}
        bosMesaj={gizli > 0 ? 'Depo ile emirler arasında fark yok.' : 'Statüde stok ve süreçte bekleyen parça yok.'}
        gorunumler={{
          hazir: [{ ad: 'Yalnız farkı olanlar', deger: false, etkin: !hepsi, sayi: farkli.length }, { ad: 'Hepsi', deger: true, etkin: hepsi, sayi: veri.satirlar.length }],
          simdiki: () => hepsi, uygula: (d) => { setHepsi(d === true); },
        }}
      />
    </>
  );
}
