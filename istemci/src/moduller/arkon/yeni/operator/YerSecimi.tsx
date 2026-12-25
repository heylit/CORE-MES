import { useState } from 'react';
import { Dugme, Pencere, Simge } from '../../../../ortak/arayuz/index.ts';

// Cihazın istasyonunu yalnız istasyon yönetimi olan kaydeder. Makine burada seçilmez; her işte operatör seçer.
export interface YerIstasyonu { id: string; ad: string; merkez: string; makineSayisi: number }

export function YerSecimi({ istasyonlar, istasyon, bagla, kapat }: {
  istasyonlar: readonly YerIstasyonu[];
  istasyon: string;
  bagla: (istasyon: string) => void;
  kapat: () => void;
}) {
  const [secili, seciliYaz] = useState(istasyonlar.some((x) => x.id === istasyon) ? istasyon : '');
  return (
    <Pencere acik kapat={kapat} baslik="Cihazın istasyonu" alt={(
      <>
        <Dugme simge="x" onClick={kapat}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="check" disabled={secili === ''} onClick={() => bagla(secili)}>Kaydet</Dugme>
      </>
    )}>
      <div className="tc-ay1-yer-bagla">
        <p className="tc-ay1-soluk">Bu cihaz seçtiğin istasyonun bütün işlerini gösterir. Makineyi operatör her iş için seçer.</p>
        <div className="tc-ay1-yer-liste" role="radiogroup" aria-label="İstasyon">
          {istasyonlar.map((x) => (
            <button key={x.id} type="button" role="radio" aria-checked={x.id === secili} className="tc-ay1-yer-oge" data-secili={x.id === secili ? '' : undefined} onClick={() => seciliYaz(x.id)}>
              <Simge ad="pin" />
              <span><b>{x.id}</b><small>{[x.ad, x.merkez, x.makineSayisi ? `${String(x.makineSayisi)} makine` : 'makinesiz'].filter(Boolean).join(' · ')}</small></span>
              {x.id === secili ? <Simge ad="check" /> : null}
            </button>
          ))}
        </div>
      </div>
    </Pencere>
  );
}
