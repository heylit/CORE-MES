import { useEffect, useRef, type RefObject } from 'react';

const ODAKLANIR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const KAPAT_DUGMESI = '.tc-pencere-kapat';

// Açılışta odağın yeri: `data-ilk-odak`, yoksa katmanın içinde zaten odaklanmış öğe (`autoFocus` alanı), yoksa ilk öğe. İlk öğe
// pencerenin Kapat düğmesiyse odak kutuda kalır: el okuyucunun ya da kişinin Enter'ı pencereyi sessizce kapatmasın.
function ilkOdak(el: HTMLElement, icOdak: HTMLElement | null): HTMLElement {
  const istenen = el.querySelector<HTMLElement>('[data-ilk-odak]');
  if (istenen) return istenen;
  if (icOdak !== null && el.contains(icOdak)) return icOdak;
  const ilk = el.querySelector<HTMLElement>(ODAKLANIR);
  return ilk === null || ilk.matches(KAPAT_DUGMESI) ? el : ilk;
}

// Katmanın kutusu ve onu açan öğe. Yükleniyor penceresi yerini asıl pencereye bırakınca yenisini açan, kaldırılmış kutudur; odak onun
// açanına döner.
const acanlar = new WeakMap<Element, HTMLElement>();
function duranAcan(oge: Element | null): HTMLElement | null {
  let o = oge;
  while (o !== null && !o.isConnected) {
    let k: Element | null = o;
    while (k !== null && !acanlar.has(k)) k = k.parentElement;
    o = k === null ? null : acanlar.get(k) ?? null;
  }
  return o instanceof HTMLElement ? o : null;
}

// Açık katman odağı içinde tutar, Esc ile kapanır, kapanınca odağı açan öğeye geri verir.
// Odak kapanmadan önce katmanın dışında başka bir öğeye geçmişse geri çekilmez.
export function useKatman<T extends HTMLElement>(acik: boolean, kapat: () => void): RefObject<T> {
  const kutu = useRef<T>(null);
  const kapatRef = useRef(kapat);
  kapatRef.current = kapat;
  // `autoFocus` alanı etkiden önce odaklanır; açan öğe bu yüzden çizim sırasında alınır.
  const acan = useRef<Element | null>(null);
  // Sıkı kipte etki iki kez koşar ve arada odak açana döner; alanın kendi odağı bu yüzden saklanır.
  const icOdak = useRef<HTMLElement | null>(null);
  if (!acik) { acan.current = null; icOdak.current = null; }
  else acan.current ??= document.activeElement;

  useEffect(() => {
    if (!acik) return;
    const el = kutu.current;
    if (!el) return;
    const onceki = duranAcan(acan.current);
    if (onceki !== null) acanlar.set(el, onceki);
    const ogeler = () => [...el.querySelectorAll<HTMLElement>(ODAKLANIR)];
    const acilista = document.activeElement;
    if (acilista instanceof HTMLElement && acilista !== el && el.contains(acilista)) icOdak.current = acilista;
    ilkOdak(el, icOdak.current).focus();

    const tus = (o: KeyboardEvent) => {
      if (o.key === 'Escape') {
        // Açık öneri listesi olan alanda Escape önce listeyi kapatır (alanın kendi işi); katman açık kalır.
        if (o.target instanceof HTMLElement && o.target.getAttribute('role') === 'combobox' && o.target.getAttribute('aria-expanded') === 'true') return;
        o.stopPropagation();
        kapatRef.current();
        return;
      }
      // İçteki katman (pencere içindeki menü) Tab'ı kendi işlediyse dıştaki odağı ayrıca taşımaz.
      if (o.key !== 'Tab' || o.defaultPrevented) return;
      const liste = ogeler();
      const ilk = liste[0];
      const son = liste[liste.length - 1];
      if (!ilk || !son) { o.preventDefault(); return; }
      const simdi = document.activeElement;
      if (o.shiftKey && (simdi === ilk || simdi === el || !el.contains(simdi))) { o.preventDefault(); son.focus(); }
      else if (!o.shiftKey && (simdi === son || !el.contains(simdi))) { o.preventDefault(); ilk.focus(); }
    };
    el.addEventListener('keydown', tus);
    return () => {
      el.removeEventListener('keydown', tus);
      const simdi = document.activeElement;
      if (simdi === null || simdi === document.body || el.contains(simdi)) onceki?.focus();
    };
  }, [acik]);

  return kutu;
}
