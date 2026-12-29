import { Dugme } from '../../../../ortak/arayuz/index.ts';
import { PatlamisRota } from './PatlamisRota.tsx';
import { TABLO_TAKIMLARI, type TabloTakimi } from './tabloSutunlari.ts';

// Tablonun sütun takımları; "Patlamış (emir)" yalnız emri açabilene çizilir.
export function TakimSecimi({ takim, sec, emir }: { takim: TabloTakimi; sec: (x: TabloTakimi) => void; emir: boolean }) {
  return (
    <span className="tc-rr1-seg" role="group" aria-label="Sütun takımı">
      {TABLO_TAKIMLARI.filter((x) => x.ad !== 'emir' || emir).map((x) => (
        <button key={x.ad} type="button" aria-pressed={takim === x.ad} aria-label={x.baslik} title={x.ipucu} onClick={() => { sec(x.ad); }}>{x.kisa ? <>{x.kisa}<span className="tc-rr1-rt-uzun"> (emir)</span></> : x.baslik}</button>
      ))}
    </span>
  );
}

export function BuyutDugmesi({ buyuk, buyukYaz }: { buyuk: boolean; buyukYaz: (v: boolean) => void }) {
  return <Dugme className="tc-rr1-kd" tur="ikincil" simge={buyuk ? 'x' : 'expand'} aria-pressed={buyuk} aria-label={buyuk ? 'Küçült' : 'Büyüt'} title={buyuk ? 'Üst bölümü geri getir (Esc)' : 'Tabloyu bütün ekrana aç'} onClick={() => { buyukYaz(!buyuk); }}><span className="tc-rr1-rt-uzun">{buyuk ? 'Küçült' : 'Büyüt'}</span></Dugme>;
}

// Emir yürürlükteki rotalardan açılır: bu takım taslağı değil, sunucunun emir açılışı için hesapladığını gösterir ve yazılmaz.
export function EmirTakimi({ revizyonId, miktar, baz, sec, buyuk, buyukYaz }: {
  revizyonId: number; miktar: number; baz: boolean; sec: (x: TabloTakimi) => void; buyuk: boolean; buyukYaz: (v: boolean) => void;
}) {
  return (
    <PatlamisRota revizyonId={revizyonId} miktar={miktar} baz={baz} ust={<><TakimSecimi takim="emir" sec={sec} emir /><BuyutDugmesi buyuk={buyuk} buyukYaz={buyukYaz} /></>} />
  );
}
