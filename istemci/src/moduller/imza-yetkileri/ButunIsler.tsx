import { useState } from 'react';
import { GOREVLI_ADLARI, hucreYazisi, isAramayaUyarMi } from '#paylasilan/imza-yetkisi-hesap.ts';
import { IMZA_ROLLERI, type ImzaRolu } from '#paylasilan/imza-yetkisi-sabitleri.ts';
import type { ImzaIsi } from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { Dugme, Kart, Secim, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { PdfDugmesi } from './PdfDugmesi.tsx';
import { FINANS_DA, esikYazisi, type ImzaPdfi } from './cikti.ts';

function Hucre({ is, rol }: { is: ImzaIsi; rol: ImzaRolu }) {
  const y = hucreYazisi(is, rol);
  if (y === null) return null;
  // Her zaman çift imzalı işte sıra zaten hücrede yazar (1. imza, 2. imza).
  const birlikte = is.tur === 'standart' ? <small>{FINANS_DA}</small> : null;
  return (
    <span className="iy-hucre">
      <b>{y.ust}</b>{y.ikiImza && birlikte}
      {y.esikUstu !== null && <span className="iy-hucre-cift"><b>{y.esikUstu}</b>{birlikte}</span>}
      {y.alt !== null && <small>{y.alt}</small>}
    </span>
  );
}

const hucreMetni = (is: ImzaIsi, rol: ImzaRolu): string | null => {
  const y = hucreYazisi(is, rol);
  return y === null ? null : [y.ust, y.esikUstu, y.alt].filter((m) => m !== null).join('; ');
};

const SUTUNLAR: readonly Sutun<ImzaIsi>[] = [
  {
    anahtar: 'ad', baslik: 'İş', sabit: 'sol', csv: (is) => is.ad,
    hucre: (is) => <span className="iy-hucre"><b>{is.ad}</b>{is.aciklama !== null && <small>{is.aciklama}</small>}{esikYazisi(is) !== null && <small>{esikYazisi(is)}</small>}</span>,
  },
  ...IMZA_ROLLERI.map((rol): Sutun<ImzaIsi> => ({
    anahtar: rol, baslik: GOREVLI_ADLARI[rol], kartta: true, kartTamSatir: true, csv: (is) => hucreMetni(is, rol), hucre: (is) => <Hucre is={is} rol={rol} />,
  })),
  { anahtar: 'gorus', baslik: 'Önce görüşü alınır', kartta: true, kartTamSatir: true, csv: (is) => is.gorus, hucre: (is) => <>{is.gorus}</> },
];

// `durum`: taslakta işin yanında duran denetim sütunu.
export function ButunIsler({ isler, isAc, durum, belge = null }: { isler: readonly ImzaIsi[]; isAc: (id: number) => void; durum?: Sutun<ImzaIsi>; belge?: ImzaPdfi | null }) {
  const [ara, araYaz] = useAdresAramasi();
  const [bolum, bolumYaz] = useState('');
  const bolumler = [...new Set(isler.map((i) => i.bolum))];
  const sutunlar = durum === undefined ? SUTUNLAR : [...SUTUNLAR.slice(0, 1), durum, ...SUTUNLAR.slice(1)];
  const satirlar = isler.filter((i) => (bolum === '' || i.bolum === bolum) && isAramayaUyarMi(i, ara));
  return (
    <Kart>
      {belge !== null && <div className="iy-pdf"><PdfDugmesi baslik="Bütün tabloyu PDF indir" belge={belge} /></div>}
      <Tablo
        etiket="Bütün işler" kip="kayit" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(i) => i.id} satirSec={(i) => { isAc(i.id); }}
        grup={{ yol: (i) => [i.bolum], baslik: (yol) => yol[0] }}
        arac={{
          sol: <Secim etiket="Bölüm" bosSecenek="Bütün bölümler" value={bolum} secenekler={bolumler.map((b) => ({ deger: b, baslik: b }))} onChange={(o) => { bolumYaz(o.target.value); }} />,
          arama: { deger: ara, degistir: araYaz, etiket: 'İş ara', yerTutucu: 'İş ara' }, csv: { ad: 'imza-yetkileri' },
        }}
        bosMesaj="Bu aramaya uyan iş yok." bosEylem={<Dugme onClick={() => { araYaz(''); bolumYaz(''); }}>Süzgeci temizle</Dugme>}
      />
    </Kart>
  );
}
