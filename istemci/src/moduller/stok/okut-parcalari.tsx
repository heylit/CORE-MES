import type { ReactNode } from 'react';
import { Simge } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { miktarGirdisi, miktarMetni } from './gorunum.ts';
import type { Durak } from './malzeme-takibi.ts';
import './okut-parcalari.css';

// Okut'un ortak parçaları (5768): simge kutusu, malzeme satırı, artı eksi, tek satır söz ve okutma durağı.
export function Kutucuk({ simge, ad, alt, secili, tikla }: { simge: SimgeAdi; ad: string; alt?: ReactNode; secili?: boolean; tikla: () => void }) {
  return (
    <button type="button" className="tc-okp-kutu" aria-pressed={secili} onClick={tikla}>
      <Simge ad={simge} boyut="b" /><strong>{ad}</strong>{alt !== undefined && <small>{alt}</small>}
    </button>
  );
}
// Kutuya binlik ayırıcısız yazılır; ayırıcılı metin geri okunurken ondalık sanılırdı.
export const kutuyaMiktar = (m: string | number): string => miktarMetni(String(m)).replace(/\./g, '');
// Eldivenle basılan artı ve eksi; sayı elle de yazılır.
export function Adet({ etiket, deger, yaz, birim, enCok }: { etiket: string; deger: string; yaz: (d: string) => void; birim?: string | null | undefined; enCok?: number | undefined }) {
  const n = Number(miktarGirdisi(deger)) || 0;
  const git = (y: number) => yaz(kutuyaMiktar(Math.round(Math.max(1, enCok === undefined ? y : Math.min(enCok, y)) * 1000) / 1000));
  return (
    <span className="tc-okp-adet">
      <button type="button" aria-label={`Azalt: ${etiket.toLocaleLowerCase('tr')}`} disabled={n <= 1} onClick={() => git(n - 1)}><Simge ad="minus" /></button>
      <label><input aria-label={etiket} inputMode="decimal" value={deger} onChange={(o) => yaz(o.target.value)} />{birim && <small>{birim}</small>}</label>
      <button type="button" aria-label={`Artır: ${etiket.toLocaleLowerCase('tr')}`} disabled={enCok !== undefined && n >= enCok} onClick={() => git(n + 1)}><Simge ad="plus" /></button>
    </span>
  );
}
export function Soz({ simge, ton, children }: { simge: SimgeAdi; ton?: 'hata' | 'tamam' | 'uyari'; children: ReactNode }) {
  return <p className="tc-okp-soz" data-ton={ton} role={ton === 'hata' || ton === 'uyari' ? 'alert' : 'status'}><Simge ad={simge} /><span>{children}</span></p>;
}
// `ac`: ad düğmedir, ayrıntıyı açar.
export function Kalem({ simge, ad, alt, sag, ac }: { simge: SimgeAdi; ad: string; alt?: ReactNode; sag?: ReactNode; ac?: (() => void) | undefined }) {
  return (
    <div className="tc-okp-kalem">
      <span className="tc-mty-tur"><Simge ad={simge} /></span>
      <span className="tc-okp-ne">{ac ? <button type="button" aria-haspopup="dialog" aria-label={`${ad} ayrıntısı`} onClick={ac}>{ad}<Simge ad="chev-right" boyut="k" /></button> : <strong>{ad}</strong>}{alt && <small>{alt}</small>}</span>
      {sag && <span className="tc-okp-sag">{sag}</span>}
    </div>
  );
}
export const durak = (ad: string, simge: SimgeAdi, hal: Durak['hal'], miktar: string | null = null): Durak => ({ ad, simge, hal, miktar });
