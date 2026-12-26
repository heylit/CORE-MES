import type { ReactNode } from 'react';
import { kisaParca, type KisaTarif } from '../../../../ortak/arayuz/index.ts';
import { trd, YOK } from '../bicim.ts';
import type { Muayene } from '../tipler.ts';

// Muayeneler, telefonda kısa kayıt (5238): hangi parça ve lot, sonucu ne, kaç ölçümde kaç ret. `sag`: kapalı kayıttaki düğmeler; hepsi
// "Ayrıntı"daki işlem sütunundadır.
export const kisaMuayene = (sag: (i: Muayene) => ReactNode): KisaTarif<Muayene> => (i, sutun) => {
  const olcum = i.chars ?? [];
  const nok = olcum.filter((c) => c.sonuc === 'NOK').length;
  const parca = kisaParca(`${i.parcaNo ?? ''} rev ${i.rev || YOK}`, 'parca');
  return {
    baslik: i.parcaAdi ? kisaParca(i.parcaAdi, 'parca') : parca,
    rozet: sutun('sonuc'),
    // İlk parça muayenesinin nedeni Tür sütunundadır; nedeni olanda sütun "Ayrıntı"da kalır.
    alt: [kisaParca(i.no, 'no'), i.tur === 'FAI' && i.faiNeden ? kisaParca(i.tur) : kisaParca(i.tur, 'tur'), kisaParca(trd(i.tarih), 'no')],
    satirlar: [
      [i.parcaAdi ? parca : null, kisaParca(i.lot ? `Lot ${i.lot}` : null, 'lot')],
      [kisaParca(`${String(olcum.length)} ölçüm`, 'kar'), nok > 0 ? kisaParca(<b className="tc-km2-ret">{`${String(nok)} ret`}</b>) : null],
    ],
    sag: sag(i),
  };
};
