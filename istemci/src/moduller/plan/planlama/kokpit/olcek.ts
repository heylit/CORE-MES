import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { SAAT_ENI, YAKIN_EN_AZ, olcekKomsusu, uzakMi, yakinOlcegi, yakinSinirla, type KokpitOlcegi } from './kurallar.ts';
import { inisGorunumu, pencereOlcegi } from './yogunluk.ts';
import { ODAK_PAYI } from './Tahta.tsx';
import { SIGDIRMA_ENI, TEKER_ORANI } from './kokpit-sabitleri.ts';

// Görünen saat alanı: tahtanın genişliği eksi yapışık ad sütunu ve odağın sol payı.
function saatAlani(): number {
  const k = document.querySelector<HTMLElement>('.tc-pyq-tahta'), ad = k?.querySelector<HTMLElement>('.tc-pyq-bas')?.offsetWidth ?? 0;
  const en = (k?.clientWidth ?? 0) - ad - ODAK_PAYI;
  return en > 0 ? en : SIGDIRMA_ENI;
}
// Kokpit tahtasının ölçeği: ölçek, odak saati ve sürekli yakınlaştırmanın saat eni; kademe inişi, pencere sığdırma, yakınlaştırma ve
// Ctrl + tekerlek. bas planın ilk saatidir (yakınlaşırken ortadaki saat yerinde kalsın), kok tekerleğin dinlendiği sayfa kökü.
export function useKokpitOlcegi(bas: number, kok: RefObject<HTMLDivElement | null>) {
  const [olcek, setOlcek] = useState<KokpitOlcegi>('3');
  const [odak, setOdak] = useState<number | null>(null);
  // Sürekli yakınlaştırma (3365): null ise ölçeğin sabit saat enidir.
  const [saatEni, setSaatEni] = useState<number | null>(null);
  const olcekSec = useCallback((x: KokpitOlcegi, saat: number | null = null) => { setOlcek(x); setOdak(saat); setSaatEni(null); }, []);
  // İnilen emir seçilince özet tahtanın yanında açılıp yer kaplar: yerleşimden sonra alan değiştiyse aralık yeni ene bir kez daha sığdırılır.
  const inisSigdir = useCallback((a: { S: number; C: number }) => {
    const yaz = (en: number): void => { const r = inisGorunumu(a, en); setOlcek(r.olcek); setSaatEni(r.saatEni); setOdak(r.odak); };
    const once = saatAlani();
    yaz(once);
    requestAnimationFrame(() => { const en = saatAlani(); if (Math.abs(en - once) >= 1) yaz(en); });
  }, []);
  // Pencere kenarı: aralık görünen ene sığar, başı yerinde kalır (tahta odağı kaydırır: sol kenar = odak - pay).
  const pencereGenislet = useCallback((S: number, C: number) => {
    const k = document.querySelector<HTMLElement>('.tc-pyq-tahta'), ad = k?.querySelector<HTMLElement>('.tc-pyq-bas')?.offsetWidth ?? 0;
    const gorunen = (k?.clientWidth ?? 0) - ad;
    const r = pencereOlcegi(S, C, gorunen > 0 ? gorunen : SIGDIRMA_ENI);
    setOlcek(r.olcek); setSaatEni(r.saatEni); setOdak(S + ODAK_PAYI / r.saatEni);
  }, []);
  const simdikiEn = uzakMi(olcek) ? SAAT_ENI[olcek] : saatEni ?? SAAT_ENI[olcek];
  // Yakınlaşırken görünümün ortasındaki saat yerinde kalır (tahta kaydırması ölçekle yeniden hesaplanır).
  const yakinlas = useCallback((px: number) => {
    const yeni = yakinSinirla(px), k = document.querySelector<HTMLElement>('.tc-pyq-tahta');
    const yarim = (k?.clientWidth ?? 0) / 2, ad = k?.querySelector<HTMLElement>('.tc-pyq-bas')?.offsetWidth ?? 0;
    // Ortadaki saat: içerikte ad sütunundan sonra gelen yer. Yeni ende aynı saat ortada kalsın diye tahtanın kaydırdığı odak buna göre seçilir.
    const orta = k && yarim > 0 ? bas + (k.scrollLeft + yarim - ad) / simdikiEn : null;
    setOdak(orta === null ? null : orta + (ad - yarim + ODAK_PAYI) / yeni);
    setSaatEni(yeni); setOlcek(yakinOlcegi(yeni));
  }, [bas, simdikiEn]);
  const tekerSon = useRef<(ev: WheelEvent) => void>(() => undefined);
  tekerSon.current = (ev: WheelEvent): void => {
    if (uzakMi(olcek)) { setOdak(null); setOlcek((x) => olcekKomsusu(x, ev.deltaY > 0 ? 1 : -1)); return; }
    const yeni = simdikiEn * (ev.deltaY > 0 ? 1 / TEKER_ORANI : TEKER_ORANI);
    // Hafta'nın da altına uzaklaşınca Ay'a geçilir (gün yük hücreleri).
    if (yeni < YAKIN_EN_AZ - 1e-6) { olcekSec('A'); return; }
    yakinlas(yeni);
  };
  useEffect(() => {
    const el = kok.current; if (!el) return undefined;
    const teker = (ev: WheelEvent): void => {
      if (!ev.ctrlKey || !(ev.target as Element).closest('.tc-pyq-tahta')) return;
      ev.preventDefault(); tekerSon.current(ev);
    };
    el.addEventListener('wheel', teker, { passive: false });
    return () => { el.removeEventListener('wheel', teker); };
  }, []);
  return { olcek, setOlcek, odak, setOdak, saatEni, setSaatEni, olcekSec, inisSigdir, pencereGenislet, simdikiEn, yakinlas };
}
