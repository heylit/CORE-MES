import { useEffect, useRef, useState } from 'react';
import { Dugme, Girdi, Pencere } from '../../../../ortak/arayuz/index.ts';
import type { Is } from './tipler.ts';

const EN_COK = 80;
const ARAMA_EN_AZ = 4;
// Numara i, ı, İ ayrımı olmadan karşılaştırılır.
const sade = (s: string) => s.toUpperCase().replaceAll('İ', 'I').replace(/\s+/g, '');

// Yazılanı iş emri ya da parça numarasında taşıyan bitmemiş işler. İş emri numarası birebir aynıysa iş listededir, yalnız o döner.
export const listedekiIsler = (isler: readonly Is[], yazilan: string): { ayni: boolean; siralar: number[] } => {
  const a = sade(yazilan);
  if (a.length < ARAMA_EN_AZ) return { ayni: false, siralar: [] };
  const uyan = isler.flatMap((x, i) => (!x.empty && x.state !== 'done' && [x.no, x.pkg?.partNo].some((n) => typeof n === 'string' && sade(n).includes(a)) ? [i] : []));
  const ayni = uyan.filter((i) => sade(isler[i]!.no) === a);
  if (ayni.length) return { ayni: true, siralar: ayni };
  // En yakını önce: numarası yazılanla başlayıp orada ayrılan (12 yazılınca 12/1), yazılanla başlayan (120), ötekiler; eşitte kısa olan.
  const sirasi = (i: number): [number, number] => { const no = sade(isler[i]!.no); return [!no.startsWith(a) ? 2 : /^[\p{L}\p{N}]/u.test(no.slice(a.length)) ? 1 : 0, no.length]; };
  return { ayni: false, siralar: uyan.toSorted((x, y) => { const [a1, a2] = sirasi(x), [b1, b2] = sirasi(y); return a1 - b1 || a2 - b2 || x - y; }) };
};
const YAZILAN_IS = 3;
const isAdlari = (isler: readonly Is[], siralar: readonly number[]): string => {
  const kalan = siralar.length - YAZILAN_IS;
  return siralar.slice(0, YAZILAN_IS).map((i) => [isler[i]!.no, isler[i]!.op?.split(' · ')[0]].filter(Boolean).join(' ')).join(', ') + (kalan > 0 ? ` ve ${String(kalan)} iş daha` : '');
};
export const isimYokNotu = (yazilan: string): string => ['İşim listede yok', yazilan.trim().slice(0, EN_COK)].filter(Boolean).join(' · ');

// Listenin her çiziminde (sağ sütun, telefon, İşler penceresi) aynı tuş listenin altındadır.
export const IsimYokTusu = ({ ac }: { ac: () => void }) => <div className="tc-ay1-isim-yok"><Dugme tur="ikincil" simge="help" onClick={ac}>İşim listede yok</Dugme></div>;

// Operatör elindeki işi listede bulamazsa vardiya amirine haber verir. Numara isteğe bağlıdır: elinde kâğıt olmayan da tek dokunuşla bildirir.
export function IsimYokPenceresi({ isler, kapat, ac, bildir }: { isler: readonly Is[]; kapat: () => void; ac: (i: number) => void; bildir: (not: string) => void }) {
  const [no, noYaz] = useState('');
  const { ayni, siralar } = listedekiIsler(isler, no);
  const tek = siralar.length === 1 ? isler[siralar[0]!]! : null;
  const bilgi = tek ? `${ayni ? 'Listede var' : 'Benzer iş'}: ${[tek.no, tek.part].filter(Boolean).join(', ')}` : siralar.length > 1 ? `${ayni ? 'Listede var' : 'Benzer işler'}: ${isAdlari(isler, siralar)}` : null;
  const durum = useRef<HTMLParagraphElement>(null);
  // Yatık telefonda gövdeye alandan başka bir iki satır sığar: bulunan iş görünmezse listede olan iş yok diye bildirilir.
  useEffect(() => { if (bilgi !== null) durum.current?.scrollIntoView?.({ block: 'nearest' }); }, [bilgi]);
  const haber = () => { bildir(isimYokNotu(no)); };
  return (
    <Pencere acik kapat={kapat} baslik="İşim listede yok" alt={<>
      <Dugme tur="ikincil" onClick={kapat}>Vazgeç</Dugme>
      {/* Benzer numara başka iş olabilir; bildirme tuşu her zaman durur. */}
      <Dugme tur={tek && ayni ? 'ikincil' : 'birincil'} simge="bell" onClick={haber}>{tek ? 'Bu değil, amire bildir' : 'Vardiya amirine bildir'}</Dugme>
      {tek ? <Dugme tur={ayni ? 'birincil' : 'ikincil'} simge="chev-right" onClick={() => { ac(siralar[0]!); }}>{`${tek.no} işini aç`}</Dugme> : null}
    </>}>
      <div className="tc-ay1-isim-yok-alan">
        <Girdi etiket="İş emri ya da parça no (biliyorsan)" ipucu={bilgi === null ? 'Vardiya amirinin ekranına ve telefonuna düşer.' : undefined} value={no} onChange={(e) => { noYaz(e.target.value); }} maxLength={EN_COK} autoComplete="off" />
        <p ref={durum} role="status">{bilgi}</p>
      </div>
    </Pencere>
  );
}
