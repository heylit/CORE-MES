// Eski ilk parça kararlarının izi (5327): karar öteki işin parçasına yazılmış ya da verildiği hâlde parça beklemede kalmış. Yalnız kayıt varsa görünür;
// düzeltme düğmesi bilerek yoktur, parçaya bakılmadan kalitesi değiştirilmez.
import { Link } from 'react-router-dom';
import type { KararIzi } from '#paylasilan/sozlesme/stok.ts';
import { Kart, Rozet, type Sutun } from '../../ortak/arayuz/index.ts';
import { miktarMetni, zamanMetni } from './gorunum.ts';
import { useStatuAdi } from './statu.ts';
import { StokIzgarasi } from './StokIzgarasi.tsx';
import './stok.css';

const KARAR = { onay: 'Onay', ret: 'Ret' } as const;
// Satırın istediği iş: reddedilmiş parça "serbest" görünüyorsa kullanılmamalı, sağlam parça "red" görünüyorsa geri kazanılabilir.
const yapilacak = (i: KararIzi): string => {
  if (i.tur === 'bekleyen') return 'Kararı verildi, beklemede';
  if (i.karar === 'ret') return 'Red görünüyor, sağlam olabilir';
  return Number(i.yerde) === 0 ? 'Serbest sayılıp gitmiş' : 'Serbest görünüyor, ayırın';
};

export function KararIzleri({ izler }: { izler: KararIzi[] }) {
  const statuAdi = useStatuAdi();
  if (izler.length === 0) return null;
  const isler = (l: { emirId: number; emirNo: string }[]) => l.map((e, i) => <span key={e.emirId}>{i > 0 && ', '}<Link to={`/uretim-emirleri/${String(e.emirId)}`}>{e.emirNo}</Link></span>);
  const parcaninIsi = (i: KararIzi) => (i.sahipler.length > 0 ? i.sahipler : [i]);
  const malzeme = (i: KararIzi): string => i.malzemeAd ?? `Kart ${String(i.malzemeId)}`;
  const sutunlar: Sutun<KararIzi>[] = [
    { anahtar: 'is', baslik: 'Parçanın işi', sabit: 'sol', mono: true, kartta: true, hucre: (i) => isler(parcaninIsi(i)), csv: (i) => parcaninIsi(i).map((e) => e.emirNo).join(', ') },
    { anahtar: 'durum', baslik: 'Durum', kartta: true, csv: yapilacak, hucre: (i) => <Rozet ton={i.tur === 'karisan' && i.karar === 'onay' ? 'hata' : 'uyari'}>{yapilacak(i)}</Rozet> },
    { anahtar: 'karar', baslik: 'Yazılan karar', kartta: true, csv: (i) => `${KARAR[i.karar]} ${i.emirNo} ${zamanMetni(i.zaman)}`, hucre: (i) => <div>{KARAR[i.karar]} · {i.tur === 'karisan' ? isler([i]) : i.emirNo}<small className="tc-stok-karsi-alt">{zamanMetni(i.zaman)}</small></div> },
    {
      anahtar: 'malzeme', baslik: 'Malzeme', kes: true, kartta: true, csv: (i) => [i.malzemeKod, malzeme(i), i.statuId === null ? null : statuAdi(i.statuId)].filter(Boolean).join(' '),
      hucre: (i) => <div><Link to={`/stok/malzemeler/${String(i.malzemeId)}`}>{malzeme(i)}</Link><small className="tc-stok-karsi-alt">{[i.malzemeKod, i.statuId === null ? null : statuAdi(i.statuId)].filter(Boolean).join(' · ')}</small></div>,
    },
    { anahtar: 'yer', baslik: 'Yer', kartta: true, csv: (i) => [i.konumKod, i.lotNo].filter(Boolean).join(' '), hucre: (i) => <div><Link to={`/stok/konumlar/${String(i.konumId)}`}>{i.konumKod ?? `Konum ${String(i.konumId)}`}</Link>{i.lotNo !== null && <small className="tc-stok-karsi-alt">{i.lotNo}</small>}</div> },
    { anahtar: 'miktar', baslik: 'Etkilenen adet', hizala: 'sag', kartta: true, siraDegeri: (i) => Number(i.miktar), csv: (i) => i.miktar, hucre: (i) => <strong>{miktarMetni(i.miktar)}</strong> },
    { anahtar: 'yerde', baslik: 'Orada kalan', hizala: 'sag', kartta: true, siraDegeri: (i) => Number(i.yerde), csv: (i) => i.yerde, hucre: (i) => miktarMetni(i.yerde) },
  ];
  return (
    <Kart baslik={`İlk parça kararı kontrolü · ${String(izler.length)} kayıt`}>
      <p className="tc-stok-not tc-stok-karsi-aciklama">Karar öteki işin parçasına yazılmış ya da verildiği hâlde parça beklemede kalmış. Önce parçaya bakın, sonra kalitesini düzeltin.</p>
      <StokIzgarasi anahtar="stok:karar-izleri" etiket="İlk parça kararı kontrolü" sutunlar={sutunlar} satirlar={izler} kip="kayit"
        satirAnahtari={(i) => `${i.tur}-${String(i.emirId)}-${String(i.malzemeId)}-${String(i.statuId ?? 0)}-${String(i.konumId)}-${i.lotNo ?? ''}`} bosMesaj="Kayıt yok." />
    </Kart>
  );
}
