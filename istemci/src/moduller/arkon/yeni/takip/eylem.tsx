import type { TakipEylemi, TakipIsi } from '#paylasilan/sozlesme/is-takibi.ts';
import { Dugme, Rozet } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { ADIM_STATUSU } from '../../../uretim-emirleri/disari.ts';
import { eylemAdi, isStatusu } from './kurallar.ts';

// Kartın ve ayrıntının ortak parçaları.
export type Yap = (e: TakipEylemi, s: TakipIsi) => void;
export const EYLEM_SIMGELERI: Readonly<Record<TakipEylemi, SimgeAdi>> = { gec: 'next', ac: 'play', 'teslim-al': 'download', iste: 'plus', 'teslim-et': 'upload' };

export const EylemDugmesi = ({ e, s, yap, ana, uzun = false }: { e: TakipEylemi; s: TakipIsi; yap: Yap; ana: boolean; uzun?: boolean }) => (
  <Dugme tur={ana ? 'birincil' : 'ikincil'} simge={EYLEM_SIMGELERI[e]} aria-label={`${s.emirNo} OP ${String(s.opNo)} · ${eylemAdi(e, s)}`} onClick={() => yap(e, s)}>{eylemAdi(e, s, uzun)}</Dugme>
);

export const IsDurumu = ({ s }: { s: TakipIsi }) => {
  const g = ADIM_STATUSU[isStatusu(s)];
  return <Rozet ton={g.ton}>{g.ad}</Rozet>;
};
