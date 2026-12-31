import { useState } from 'react';
import { Pencere, Simge, useOkutmaGecmisi } from '../../ortak/arayuz/index.ts';
import { modTanimi, type ModTanimi, type OkutModu } from './okutma-modlari.ts';
import './okut-basligi.css';

const KISA: Record<OkutModu, string> = {
  otomatik: 'Sepete al, bırak', bilgi: 'Yalnız bak', seri: 'Art arda oku', tasi: 'Yer değiştir', yerlestir: 'Rafa diz', say: 'Sayım yap', acilis: 'İlk sayım', topla: 'Listeyi topla', al: 'Başkasından al',
};
// Okutunca ne olacağı ve okutma sesi başlıktaki tek düğmededir. Mod komut kartından da seçilir.
export function OkutmaAyari({ modlar, mod, sec }: { modlar: readonly ModTanimi[]; mod: OkutModu; sec: (m: OkutModu) => void }) {
  const [acik, setAcik] = useState(false);
  const ses = useOkutmaGecmisi();
  const ad = `Mod: ${modTanimi(mod).ad}`;
  // Seçimden sonra el okuyucu yine kod alanına yazsın (fareli cihazda odak alandadır; dokunmatikte pencere düzeyinde dinlenir).
  const kapat = () => { setAcik(false); requestAnimationFrame(() => document.querySelector<HTMLElement>('.tc-stok-teslim-panel input[data-ilk-odak]')?.focus()); };
  return (
    <>
      <button type="button" className="tc-pencere-kapat" aria-label={ad} title="Okutma ayarı" aria-haspopup="dialog" onClick={() => setAcik(true)}><Simge ad="more" /></button>
      <Pencere acik={acik} kapat={kapat} baslik="Okutunca ne olsun?">
        <div className="tc-okb-ayar">
          <div className="tc-okb-modlar" role="radiogroup" aria-label="Mod">
            {modlar.map((m) => (
              <button key={m.mod} type="button" role="radio" aria-checked={m.mod === mod} aria-label={m.ad} title={m.aciklama} onClick={() => { kapat(); sec(m.mod); }}>
                <Simge ad={m.simge} boyut="b" /><strong>{m.ad}</strong><small>{KISA[m.mod]}</small>
              </button>
            ))}
          </div>
          <button type="button" className="tc-okb-ses" aria-pressed={ses.sesAcik} onClick={ses.sesDegistir}><Simge ad="bell" /><strong>Okutma sesi</strong><b>{ses.sesAcik ? 'Açık' : 'Kapalı'}</b></button>
        </div>
      </Pencere>
    </>
  );
}

// Olağan dışı modda okutulduğu her an görünür; tek dokunuşla Otomatik'e dönülür.
export function ModBandi({ mod, birak }: { mod: ModTanimi; birak: () => void }) {
  return (
    <div className="tc-okb-mod" role="status">
      <Simge ad={mod.simge} /><strong>{mod.ad}</strong><small>{mod.adimlar.join(', ')}</small>
      <button type="button" onClick={birak} aria-label={`${mod.ad} modundan çık`}><Simge ad="x" /></button>
    </div>
  );
}
