import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import type { PanelAyari } from './panel-ayari.ts';

const ICERIK = 'main.tc-kabuk-icerik';
const KENAR = 8;
const PAY = 16;
const ADIM = 24;
const SERIT_BOY = 44;
const ORNEK_ARASI = 24;
const OLCUM_ARASI_MS = 250;
export type Yer = NonNullable<PanelAyari['yer']>;

// Kutu ekranın dışında kalmaz: pencere küçülünce ya da başka ekrana geçince içeri çekilir.
export function iceriCek(yer: Yer, kutu: { en: number; boy: number }, ekran: { en: number; boy: number }): Yer {
  const sinirla = (n: number, enCok: number) => Math.max(KENAR, Math.min(Math.max(KENAR, enCok - KENAR), n));
  return { sol: Math.round(sinirla(yer.sol, ekran.en - kutu.en)), alt: Math.round(sinirla(yer.alt, ekran.boy - kutu.boy)) };
}

const altaYapisikMi = (el: Element): boolean => {
  const s = getComputedStyle(el);
  return s.position === 'fixed' || (s.position === 'sticky' && s.bottom !== 'auto');
};

const BASILAN = 'a[href], button, input, select, textarea, summary, [role="button"], [role="tab"], [role="slider"]';
const kayarMi = (el: Element): boolean => el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY);

// Şerit alt kenarı `alt` olacak biçimde durursa örteceği şeyin üst kenarı; örtmüyorsa null. İki şey örtülmez: sayfanın altına
// yapışan çubuk ("Kaydet") ve kaymayan bir yerde duran düğme (Hazırlık'ın "İleri"si), çünkü o kaydırılarak kurtarılamaz.
// Düğmenin ortası açıktaysa basılabilir, sayılmaz; şeritten geniş satırda ise başı da açık olmalı, çünkü adı oradadır.
// kenar: düğmenin yalnız kenarı örtülüyorsa da sayılır.
function ortulen(icerik: Element, sol: number, en: number, alt: number, sayfaKayar: boolean, kenar = false): number | null {
  let ust: number | null = null;
  const dikey = [0, SERIT_BOY / 2, SERIT_BOY].map((y) => alt - y);
  const yatay = Array.from({ length: Math.ceil(en / ORNEK_ARASI) + 1 }, (_, i) => Math.min(sol + 4 + i * ORNEK_ARASI, sol + en, window.innerWidth - 2));
  const bakilan = new Set<Element>();
  for (const oge of yatay.flatMap((x) => dikey.flatMap((y) => document.elementsFromPoint(x, y)))) {
    if (bakilan.has(oge) || !icerik.contains(oge)) continue;
    bakilan.add(oge);
    let kayan = sayfaKayar, dugme: number | null = null;
    for (let el: Element | null = oge; el !== null && el !== icerik; el = el.parentElement) {
      const r = el.getBoundingClientRect();
      if (r.height < window.innerHeight / 3) {
        if (altaYapisikMi(el)) ust = Math.min(ust ?? r.top, r.top);
        const orta = r.left + r.width / 2, bakilacak = r.width > en ? [orta, r.left + en / 2] : [orta], y = r.top + r.height / 2;
        const ortulur = kenar ? r.left < sol + en && r.right > sol && r.top < alt && r.bottom > alt - SERIT_BOY : bakilacak.some((x) => x >= sol && x <= sol + en) && y <= alt && y >= alt - SERIT_BOY;
        if (el.matches(BASILAN) && ortulur) dugme = Math.min(dugme ?? r.top, r.top);
      }
      kayan ||= kayarMi(el);
    }
    if (!kayan && dugme !== null) ust = Math.min(ust ?? dugme, dugme);
  }
  return ust;
}

const ALTLIK = 'data-widget-altligi';
// Eklenen boşluk sayılmadan kayıyor mu: sayılsaydı boşluk kendi kendini ayakta tutardı.
function boslukKayarMi(el: Element): boolean {
  const boy = el.hasAttribute(ALTLIK) ? parseFloat(getComputedStyle(el, '::after').height) || 0 : 0;
  return el.scrollHeight - boy > el.clientHeight + 1;
}

// Şeridin örtmeden duracağı alt kenar. Çubuğun üstünde bir sıra düğme daha olabilir; sayfanın ortasına kadar çıkılmaz.
// bos: orada hiçbir şey örtülmüyor. Altta yalnız kenarı örtülen düğme için yukarı çıkılmaz, sayfaya boşluk eklenir; yukarıda bulunan
// yer ise kenara değse de tutulur, yoksa şerit alttaki düğmenin üstüne geri dönerdi.
function altKenar(icerik: Element, en: number, sayfaKayar: boolean): { sol: number; alt: number; bos: boolean } {
  const r = icerik.getBoundingClientRect();
  const sol = r.left + PAY;
  let alt = r.bottom - PAY;
  if (typeof document.elementsFromPoint !== 'function') return { sol, alt, bos: true };
  for (let i = 0; ; i++) {
    const ust = ortulen(icerik, sol, en, alt, sayfaKayar);
    if (ust === null) return { sol, alt, bos: i > 0 || ortulen(icerik, sol, en, alt, sayfaKayar, true) === null };
    if (i === 3 || ust - KENAR < window.innerHeight / 2) return { sol, alt, bos: false };
    alt = ust - KENAR;
  }
}

// Sayfa kaymıyor ve düğmeler sonuna kadar iniyor: şeride boş yer yok (alt alta gün satırları). O zaman şerit altta durur, sayfaya
// boşluk eklenip kaydırılır yapılır. Boşluk ölçümü değiştirir, bu yüzden ölçerken kalkar; kaydırılan yer korunur.
function yerYokMu(icerik: HTMLElement, en: number): boolean {
  if (boslukKayarMi(icerik)) return false;
  const altlikli = icerik.hasAttribute(ALTLIK), kayma = icerik.scrollTop;
  icerik.removeAttribute(ALTLIK);
  const bos = altKenar(icerik, en, false).bos;
  if (altlikli) {
    icerik.setAttribute(ALTLIK, '');
    icerik.scrollTop = kayma;
  }
  return !bos;
}

function varsayilanYer(en: number, yerYok: boolean): Yer {
  const icerik = document.querySelector(ICERIK);
  if (icerik === null) return { sol: PAY, alt: PAY };
  const { sol, alt } = altKenar(icerik, en, yerYok || boslukKayarMi(icerik));
  return { sol, alt: window.innerHeight - alt };
}

// Şeridin altında kalan iç kaplardan en dıştaki kayanlar. Şeridin üstünde açılan liste sayılmaz.
function alttakiKaplar(icerik: Element, serit: Element): Set<Element> {
  const kaplar = new Set<Element>();
  if (typeof document.elementsFromPoint !== 'function') return kaplar;
  const r = serit.getBoundingClientRect();
  for (let x = r.left + 4; x < r.right; x += ORNEK_ARASI) {
    const yigin = document.elementsFromPoint(x, r.top + r.height / 2);
    for (const oge of yigin.slice(yigin.indexOf(serit) + 1)) {
      let dis: Element | null = null;
      for (let el: Element | null = oge; el !== null && el !== icerik; el = el.parentElement) if (kayarMi(el) && boslukKayarMi(el)) dis = el;
      if (dis !== null && icerik.contains(dis)) kaplar.add(dis);
    }
  }
  return kaplar;
}

// Şerit kayan yerin son satırını örtmesin: sonuna şerit boyu kadar boşluk eklenir (widget.css). Sayfa kayıyorsa sayfaya, kaymıyorsa
// içinde kayan kaba (çalışma alanı, tablo); şeride boş yer yoksa sayfaya da. serit null: boşluk kalkar.
function altlikKur(icerik: Element, serit: Element | null, yerYok: boolean): void {
  const kaplar = serit === null ? new Set<Element>() : boslukKayarMi(icerik) ? new Set([icerik]) : alttakiKaplar(icerik, serit);
  if (serit !== null && yerYok) kaplar.add(icerik);
  for (const el of [icerik, ...icerik.querySelectorAll(`[${ALTLIK}]`)]) if (!kaplar.has(el)) el.removeAttribute(ALTLIK);
  for (const el of kaplar) el.setAttribute(ALTLIK, '');
}

// Kutunun yerini tasarım değişkeniyle yazar. sabit: yer css'indir (telefon). altlik: kapalı şerit ekranda.
export function useYer(kutu: RefObject<HTMLElement | null>, { yer, yerYaz, sabit, altlik, iz }: {
  yer: Yer | null; yerYaz: (y: Yer) => void; sabit: boolean; altlik: boolean;
  // Değişince yeniden ölçülür (sayfa, açık ya da kapalı).
  iz: string;
}) {
  const [suruklenen, suruklenenYaz] = useState<Yer | null>(null);
  const tut = useRef<{ dx: number; dy: number } | null>(null);
  const istenen = suruklenen ?? yer;
  const yerYok = useRef(false);

  const yerlestir = useCallback(() => {
    const el = kutu.current;
    if (el === null || sabit) return;
    const { width: en, height: boy } = el.getBoundingClientRect();
    const son = iceriCek(istenen ?? varsayilanYer(en, yerYok.current), { en, boy }, { en: window.innerWidth, boy: window.innerHeight });
    el.style.setProperty('--tc-wg-sol', `${String(son.sol)}px`);
    el.style.setProperty('--tc-wg-alt', `${String(son.alt)}px`);
  }, [kutu, istenen, sabit]);

  useLayoutEffect(() => {
    const icerik = document.querySelector<HTMLElement>(ICERIK);
    const kur = (olc: boolean) => {
      const el = kutu.current;
      if (olc) yerYok.current = icerik !== null && el !== null && !sabit && istenen === null && yerYokMu(icerik, el.getBoundingClientRect().width);
      yerlestir();
      if (icerik !== null) altlikKur(icerik, altlik ? el : null, yerYok.current);
    };
    kur(true);
    let bekleyen: number | undefined, olculecek = false;
    const sonra = (olc: boolean) => {
      olculecek ||= olc;
      bekleyen ??= window.setTimeout(() => {
        bekleyen = undefined;
        kur(olculecek);
        olculecek = false;
      }, OLCUM_ARASI_MS);
    };
    const degisince = () => { sonra(true); };
    // Kaydırırken boş yer yeniden aranmaz: arama boşluğu kaldırıp koyar, süren kaydırma kesilir.
    const kayinca = () => { sonra(false); };
    window.addEventListener('resize', yerlestir);
    const boyut = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(degisince);
    if (kutu.current !== null) boyut?.observe(kutu.current);
    if (icerik !== null) boyut?.observe(icerik);
    // Alt çubuk sayfa açıldıktan sonra da gelir (form açılınca, kayıt değişince).
    const degisim = new MutationObserver(degisince);
    if (icerik !== null) degisim.observe(icerik, { childList: true, subtree: true });
    // Sayfanın sonunda çubuk kendi yerine yükselir, altında şeride yer açılır. İç kabın kayması yukarı çıkmaz, yakalama evresinde duyulur.
    icerik?.addEventListener('scroll', kayinca, { passive: true, capture: true });
    // Açılır satır (details) ne sayfanın boyutunu ne içeriğini değiştirir; olayı yukarı çıkmaz.
    icerik?.addEventListener('toggle', degisince, { capture: true });
    return () => {
      window.clearTimeout(bekleyen);
      window.removeEventListener('resize', yerlestir);
      icerik?.removeEventListener('scroll', kayinca, { capture: true });
      icerik?.removeEventListener('toggle', degisince, { capture: true });
      boyut?.disconnect();
      degisim.disconnect();
      if (icerik !== null) altlikKur(icerik, null, false);
    };
  }, [kutu, yerlestir, altlik, iz, istenen, sabit]);

  const olc = (sol: number, alt: number): Yer => {
    const r = kutu.current?.getBoundingClientRect();
    return iceriCek({ sol, alt }, { en: r?.width ?? 0, boy: r?.height ?? 0 }, { en: window.innerWidth, boy: window.innerHeight });
  };
  const tutamak = {
    onPointerDown: (o: PointerEvent<HTMLElement>) => {
      const r = kutu.current?.getBoundingClientRect();
      if (sabit || o.button !== 0 || r === undefined || (o.target as Element).closest('a, button:not([data-tutamak])') !== null) return;
      tut.current = { dx: o.clientX - r.left, dy: r.bottom - o.clientY };
      o.currentTarget.setPointerCapture(o.pointerId);
    },
    onPointerMove: (o: PointerEvent<HTMLElement>) => {
      if (tut.current !== null) suruklenenYaz(olc(o.clientX - tut.current.dx, window.innerHeight - o.clientY - tut.current.dy));
    },
    onPointerUp: () => {
      if (tut.current !== null && suruklenen !== null) yerYaz(suruklenen);
      tut.current = null;
      suruklenenYaz(null);
    },
    onPointerCancel: () => { tut.current = null; suruklenenYaz(null); },
  };
  const tus = (o: KeyboardEvent) => {
    const yon = { ArrowLeft: [-ADIM, 0], ArrowRight: [ADIM, 0], ArrowUp: [0, ADIM], ArrowDown: [0, -ADIM] }[o.key];
    const r = kutu.current?.getBoundingClientRect();
    if (yon === undefined || r === undefined || sabit) return;
    o.preventDefault();
    yerYaz(olc(r.left + (yon[0] ?? 0), window.innerHeight - r.bottom + (yon[1] ?? 0)));
  };
  return { tutamak, tus };
}
