import { DurumKutusu, FiltreCipleri, Rozet, Simge, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';
import type { EmirTakimDurumu, EmirTakimOzeti } from '#paylasilan/sozlesme/takimhane.ts';
import { EMIR_DURUMU_ADI, EMIR_DURUMU_TONU } from './gosterim.ts';
import { IkiGorunum, KompaktListe } from './KompaktListe.tsx';
import './takimhane.css';

export type EmirSuzgeci = 'tumu' | 'eksik' | 'toplanacak' | 'hazirlandi' | 'liste-yok';
const SUZGECLER: readonly { deger: EmirSuzgeci; baslik: string; durumlar: readonly EmirTakimDurumu[] | null }[] = [
  { deger: 'tumu', baslik: 'Tümü', durumlar: null },
  { deger: 'eksik', baslik: 'Takımı eksik', durumlar: ['eksik'] },
  { deger: 'toplanacak', baslik: 'Hazırlanacak', durumlar: ['toplanacak'] },
  { deger: 'hazirlandi', baslik: 'Hazırlandı', durumlar: ['hazirlandi'] },
  { deger: 'liste-yok', baslik: 'Listesi yok', durumlar: ['liste-yok'] },
];

const durumRozeti = (e: EmirTakimOzeti) => <Rozet ton={EMIR_DURUMU_TONU[e.durum]}>{EMIR_DURUMU_ADI[e.durum]}</Rozet>;
// Plan yerleştirmediyse saat uydurulmaz.
const baslamaMetni = (e: EmirTakimOzeti) => (e.baslangic === null ? 'Planda yok' : tarihSaatMetni(e.baslangic));

const SUTUNLAR: readonly Sutun<EmirTakimOzeti>[] = [
  { anahtar: 'baslangic', baslik: 'Başlama', mono: true, kirilmaz: true, hucre: baslamaMetni },
  { anahtar: 'emir', baslik: 'Emir', mono: true, kirilmaz: true, hucre: (e) => e.emirNo },
  { anahtar: 'parca', baslik: 'Parça', hucre: (e) => e.parca },
  { anahtar: 'istasyon', baslik: 'İstasyon', hucre: (e) => e.istasyon },
  { anahtar: 'takim', baslik: 'Takım', mono: true, hizala: 'sag', hucre: (e) => (e.durum === 'liste-yok' ? '—' : e.takim) },
  { anahtar: 'durum', baslik: 'Takım durumu', hucre: durumRozeti },
  { anahtar: 'cepler', baslik: 'Eksik cepler', mono: true, hucre: (e) => (e.eksikCepler.length === 0 ? null : e.eksikCepler.join(', ')) },
];

// Açık emirler, planda önce başlayan üstte: hangi emrin takımı eksik tek tek açmadan görünür.
export function EmirListesi({ emirler, sec, suzgec, suzgecYaz }: {
  emirler: readonly EmirTakimOzeti[]; sec: (id: number) => void; suzgec: EmirSuzgeci; suzgecYaz: (s: EmirSuzgeci) => void;
}) {
  const uyan = (s: EmirSuzgeci) => {
    const durumlar = SUZGECLER.find((x) => x.deger === s)!.durumlar;
    return durumlar === null ? emirler : emirler.filter((e) => durumlar.includes(e.durum));
  };
  const liste = uyan(suzgec);
  if (emirler.length === 0) return <DurumKutusu durum="bos" mesaj="Açık üretim emri yok." />;
  return (
    <div className="tc-tkm-yigin">
      <FiltreCipleri etiket="Takım durumu" secili={suzgec} sec={suzgecYaz} secenekler={SUZGECLER.map((s) => ({ deger: s.deger, baslik: `${s.baslik} ${String(uyan(s.deger).length)}` }))} />
      {liste.length === 0 ? <p className="tc-tkm-bos">Bu durumda emir yok.</p> : (
        <IkiGorunum
          tablette
          masa={<Tablo etiket="Emirler" sutunlar={SUTUNLAR} satirlar={liste} satirAnahtari={(e) => e.id} satirSec={(e) => { sec(e.id); }} />}
          kompakt={(
            <KompaktListe
              etiket="Emirler" satirlar={liste} satirAnahtari={(e) => e.id}
              baslik={(e) => <button type="button" className="tc-tkm-kompakt-dugme tc-tkm-satir-boyu mono" onClick={() => { sec(e.id); }}>{e.emirNo}</button>}
              sag={() => <Simge ad="chev-right" boyut="k" />}
              alt={(e) => <><span className="mono">{baslamaMetni(e)}</span> · {e.parca} · {e.istasyon}</>} ek={(e) => <>{durumRozeti(e)}{e.eksikCepler.length > 0 && <span className="tc-tkm-baska-yer">{e.eksikCepler.join(', ')}</span>}</>}
            />
          )}
        />
      )}
    </div>
  );
}
