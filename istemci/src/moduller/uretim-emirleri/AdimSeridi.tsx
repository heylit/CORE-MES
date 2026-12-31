import type { MouseEvent } from 'react';
import type { HazirlikMaddesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Simge } from '../../ortak/arayuz/index.ts';
import { STATU } from './adim-durumu.ts';
import {
  adimMaddesi, farkMetni, gorunenStatu, hazirlikOzeti, hazirlikOzetMetni, kalemKur, tekHucre, type Kalem, type MatrisAdimi, type MatrisEmri,
} from './adim-matrisi.ts';
import { adimOzeti } from './adim-ozeti.ts';
import { isAdi, kisaIsAdi } from './dal-gruplari.ts';
import { MADDE } from './hazirlik-bilgisi.ts';
import './adim-seridi.css';

export interface SeritKipi { secili: ReadonlySet<string>; madde: HazirlikMaddesi | null }
interface Ozellikler {
  emir: MatrisEmri;
  // null: basınca adımın penceresi açılır. Doluysa toplu yazma açıktır: basınca adım seçilir ya da seçili maddenin hâli değişir.
  kip: SeritKipi | null;
  bas: (k: Kalem, olay: MouseEvent) => void;
}
function gorunum(a: MatrisAdimi, madde: HazirlikMaddesi | null) {
  if (madde !== null) { const g = tekHucre(adimMaddesi(a, madde)); return { ...g, ad: `${MADDE[madde].ad} ${g.ad}` }; }
  const g = STATU[gorunenStatu(a)];
  return { ton: g.ton, simge: g.simge, ad: g.ad, elle: a.elle !== null };
}

// 5655: emrin bütün adımları satırında bir bakışta: adım başına simge ve renk. Anlam renkte değil simgede, düğmenin adında ve altındaki yazıdadır.
export function AdimSeridi({ emir, kip, bas }: Ozellikler) {
  const o = adimOzeti(emir);
  return (
    <span className="tc-as">
      <span className="tc-as-adimlar">
        {emir.adimlar.map((a) => {
          const k = kalemKur(emir, a);
          const g = gorunum(a, kip?.madde ?? null);
          const ad = `${isAdi(a, a.ad)}: ${g.ad}${g.elle ? ', elle yazıldı' : ''}${a.sablondanFark > 0 ? `, ${farkMetni(a.sablondanFark)}` : ''}`;
          return (
            <button key={a.isEmriId} type="button" className="tc-as-adim" data-ton={g.ton} data-elle={g.elle ? '' : undefined} aria-label={`${emir.emirNo}, ${ad}`} title={ad}
              aria-pressed={kip === null ? undefined : kip.secili.has(k.anahtar)} onClick={(e) => { e.stopPropagation(); bas(k, e); }}>
              <Simge ad={g.simge} boyut="k" />
            </button>
          );
        })}
      </span>
      <small className="tc-emir-alt-satir">
        {o.toplam === 0 ? 'Adım yok' : <>{o.biten} / {o.toplam} bitti{o.statu !== null && o.is !== null && `, ${kisaIsAdi(o.is)} ${STATU[o.statu].kisa}`}</>}
      </small>
    </span>
  );
}

const acikAdimlar = (emir: MatrisEmri): MatrisAdimi[] => emir.adimlar.filter((a) => a.sistemStatusu !== 'bitti' && a.sistemStatusu !== 'iptal');
export const eksikSayisi = (emir: MatrisEmri): number => acikAdimlar(emir).reduce((t, a) => t + hazirlikOzeti(a).eksik, 0);
// Emrin hazırlığı: bitmemiş adımların eksik maddesi. Adım başına ayrıntı açılan satırdadır.
export function EmirHazirligi({ emir }: { emir: MatrisEmri }) {
  const acik = acikAdimlar(emir);
  const eksik = eksikSayisi(emir);
  if (acik.length === 0) return null;
  return eksik === 0 ? <span className="tc-emir-alt-satir">Eksik yok</span>
    : <span className="tc-am-hz-eksik" title={acik.filter((a) => hazirlikOzeti(a).eksik > 0).map((a) => `${kisaIsAdi(a)}: ${hazirlikOzetMetni(hazirlikOzeti(a))}`).join('\n')}><Simge ad="x" boyut="k" />{eksik} eksik</span>;
}
