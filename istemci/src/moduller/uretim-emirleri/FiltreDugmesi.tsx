import { useEffect, useId, useRef, useState } from 'react';
import type { AdimStatusu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Dugme, IsaretKutusu, Secim, Simge } from '../../ortak/arayuz/index.ts';
import { STATU } from './adim-durumu.ts';
import {
  ACIK_DURUMLAR, ADIM_ISARETLERI, BITEN_DURUMLAR, FILTRESIZ, GOSTER_ADI, ISARETLER, filtreCipleri, gosterSec,
  type AcikDurum, type BitenDurum, type EmirFiltresi, type Goster, type Isaret,
} from './filtre.ts';
import './filtre-dugmesi.css';

export interface FiltreSayilari {
  goster: Partial<Record<Goster, number>>;
  // '' "Tümü" sayısıdır.
  durum: Partial<Record<AcikDurum | BitenDurum | '', number>>;
  isaret: Partial<Record<Isaret, number>>;
}
interface Ozellikler {
  filtre: EmirFiltresi;
  yaz: (f: EmirFiltresi) => void;
  sayilar: FiltreSayilari;
  gosterimler: readonly Goster[];
  // Adım Durumu'nu okumayanda adım süzgeci yoktur; listede geçen statüler seçilebilir.
  adimStatuleri: readonly AdimStatusu[] | null;
  // Biten sayıları sunucudan panel açılınca istenir.
  acildi: () => void;
}
const say = (ad: string, n: number | undefined): string => (n === undefined ? ad : `${ad} ${String(n)}`);

// 5655: tek düğme bütün süzgeçleri taşır; seçim hemen listeye uygulanır, panel açık kalır. Seçilenler düğmenin yanında çiptir.
export function FiltreDugmesi({ filtre, yaz, sayilar, gosterimler, adimStatuleri, acildi }: Ozellikler) {
  const [acik, acikYaz] = useState(false);
  const kok = useRef<HTMLDivElement>(null);
  const kimlik = useId();
  useEffect(() => {
    if (!acik) return undefined;
    const kapat = () => { acikYaz(false); };
    const dis = (o: Event) => { if (kok.current && !kok.current.contains(o.target as Node)) kapat(); };
    const tus = (o: KeyboardEvent) => { if (o.key === 'Escape') { kapat(); kok.current?.querySelector('button')?.focus(); } };
    document.addEventListener('pointerdown', dis);
    document.addEventListener('keydown', tus);
    return () => { document.removeEventListener('pointerdown', dis); document.removeEventListener('keydown', tus); };
  }, [acik]);
  const cipler = filtreCipleri(filtre);
  const durumlar: readonly { deger: AcikDurum | BitenDurum; baslik: string }[] = filtre.goster === 'bitenler' ? BITEN_DURUMLAR : ACIK_DURUMLAR;
  // Böyle emir yokken işaret görünmez; seçiliyken son emir düzelirse kullanıcı görünmeyen süzgeçle boş listede kalmaz.
  const isaretler = filtre.goster === 'bitenler' ? [] : ISARETLER.filter((i) => filtre.isaretler.includes(i.deger) || (sayilar.isaret[i.deger] ?? 0) > 0);
  const isaretSec = (d: Isaret) => { yaz({ ...filtre, isaretler: filtre.isaretler.includes(d) ? filtre.isaretler.filter((x) => x !== d) : [...filtre.isaretler, d] }); };
  const statuler = adimStatuleri === null || filtre.adim.statu === '' || adimStatuleri.includes(filtre.adim.statu) ? adimStatuleri : [...adimStatuleri, filtre.adim.statu];
  return (
    <div className="tc-ef" ref={kok}>
      <Dugme simge="suzgec" aria-expanded={acik} aria-controls={kimlik} onClick={() => { if (!acik) acildi(); acikYaz(!acik); }}>{cipler.length > 0 ? `Filtre (${String(cipler.length)})` : 'Filtre'}</Dugme>
      {acik && (
        <div className="tc-ef-panel" id={kimlik} role="group" aria-label="Filtre">
          <fieldset>
            <legend>Göster</legend>
            {gosterimler.map((g) => <Dugme key={g} aria-pressed={filtre.goster === g} onClick={() => { yaz(gosterSec(filtre, g)); }}>{say(GOSTER_ADI[g], sayilar.goster[g])}</Dugme>)}
          </fieldset>
          <fieldset>
            <legend>Durum</legend>
            <Dugme aria-pressed={filtre.durum === ''} onClick={() => { yaz({ ...filtre, durum: '' }); }}>{say('Tümü', sayilar.durum[''])}</Dugme>
            {durumlar.map((d) => <Dugme key={d.deger} aria-pressed={filtre.durum === d.deger} onClick={() => { yaz({ ...filtre, durum: d.deger }); }}>{say(d.baslik, sayilar.durum[d.deger])}</Dugme>)}
          </fieldset>
          {isaretler.length > 0 && (
            <fieldset>
              <legend>İşaret</legend>
              {isaretler.map((i) => (
                <Dugme key={i.deger} simge={i.simge} aria-pressed={filtre.isaretler.includes(i.deger)} onClick={() => { isaretSec(i.deger); }}>{say(i.baslik, sayilar.isaret[i.deger])}</Dugme>
              ))}
            </fieldset>
          )}
          {statuler !== null && filtre.goster !== 'bitenler' && (
            <fieldset className="tc-ef-adim">
              <legend>Adım</legend>
              <Secim etiket="Adım durumu" bosSecenek="Hepsi" value={filtre.adim.statu} data-yazi-degil="" secenekler={statuler.map((x) => ({ deger: x, baslik: STATU[x].ad }))}
                onChange={(o) => { yaz({ ...filtre, adim: { ...filtre.adim, statu: o.target.value as AdimStatusu | '' } }); }} />
              {ADIM_ISARETLERI.map((i) => (
                <IsaretKutusu key={i.kod} etiket={i.baslik} checked={filtre.adim[i.alan]} onChange={(o) => { yaz({ ...filtre, adim: { ...filtre.adim, [i.alan]: o.target.checked } }); }} />
              ))}
            </fieldset>
          )}
          <div className="tc-ef-alt">
            <Dugme simge="x" disabled={cipler.length === 0} onClick={() => { yaz(FILTRESIZ); }}>Tümünü temizle</Dugme>
            <Dugme tur="birincil" onClick={() => { acikYaz(false); }}>Kapat</Dugme>
          </div>
        </div>
      )}
      {cipler.map((c) => (
        <button key={c.anahtar} type="button" className="tc-tablo-suzgec-cip" aria-label={`${c.baslik} süzgecini kaldır`} onClick={() => { yaz(c.kalan); }}>
          <span>{c.baslik}</span><Simge ad="x" boyut="k" />
        </button>
      ))}
    </div>
  );
}
