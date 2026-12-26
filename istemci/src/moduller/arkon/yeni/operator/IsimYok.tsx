import { useState } from 'react';
import { Dugme, Girdi, Pencere } from '../../../../ortak/arayuz/index.ts';
import type { Is } from './tipler.ts';

const EN_COK = 80;
const ARAMA_EN_AZ = 4;
const sade = (s: string) => s.toLocaleUpperCase('tr').replace(/\s+/g, '');

// Yazılan numara listede varsa çağrı gereksizdir: iş gözden kaçmıştır.
export const listedekiIs = (isler: readonly Is[], yazilan: string): number => {
  const a = sade(yazilan);
  if (a.length < ARAMA_EN_AZ) return -1;
  const uyan = isler.flatMap((x, i) => (!x.empty && x.state !== 'done' && [x.no, x.pkg?.partNo].some((n) => typeof n === 'string' && sade(n).includes(a)) ? [i] : []));
  return uyan.length === 1 ? uyan[0]! : -1;
};
export const isimYokNotu = (yazilan: string): string => ['İşim listede yok', yazilan.trim().slice(0, EN_COK)].filter(Boolean).join(' · ');

// Listenin her çiziminde (sağ sütun, telefon, İşler penceresi) aynı tuş listenin altındadır.
export const IsimYokTusu = ({ ac }: { ac: () => void }) => <div className="tc-ay1-isim-yok"><Dugme tur="ikincil" simge="help" onClick={ac}>İşim listede yok</Dugme></div>;

// Operatör elindeki işi listede bulamazsa vardiya amirine haber verir. Numara isteğe bağlıdır: elinde kâğıt olmayan da tek dokunuşla bildirir.
export function IsimYokPenceresi({ isler, kapat, ac, bildir }: { isler: readonly Is[]; kapat: () => void; ac: (i: number) => void; bildir: (not: string) => void }) {
  const [no, noYaz] = useState('');
  const i = listedekiIs(isler, no);
  return (
    <Pencere acik kapat={kapat} baslik="İşim listede yok" alt={<>
      <Dugme tur="ikincil" onClick={kapat}>Vazgeç</Dugme>
      {i >= 0 ? <Dugme tur="birincil" simge="chev-right" onClick={() => { ac(i); }}>{`${isler[i]!.no} işini aç`}</Dugme>
        : <Dugme tur="birincil" simge="bell" onClick={() => { bildir(isimYokNotu(no)); }}>Vardiya amirine bildir</Dugme>}
    </>}>
      <Girdi etiket="İş emri ya da parça no (biliyorsan)" ipucu={i >= 0 ? 'Bu iş listede var.' : 'Vardiya amirinin ekranına ve telefonuna düşer.'} value={no} onChange={(e) => { noYaz(e.target.value); }} maxLength={EN_COK} autoComplete="off" />
    </Pencere>
  );
}
