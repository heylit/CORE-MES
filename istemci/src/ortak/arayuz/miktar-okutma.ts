import { useEffect, useRef } from 'react';
import { okutmaDuzelt } from '#paylasilan/kod-sozlugu.ts';
import { TUS_ARASI_MS } from './okuyucu-komutu.ts';

// Sayı kutusu odaktayken okutulan etiket sayıya yazılmaz: "TS:7002" 15'in sonuna eklenince ekranda 157002 kalır, okuyucunun Enter'ı da
// formu o sayıyla gönderirdi. Harfle başlayan dizi bir tuş aralığı kadar bekletilir: arkası okuyucu hızında gelip Enter ile biterse okutmadır
// ve kod okuyucuya gider; gelmezse insan yazısıdır, bekletilen harfler alana yazılır. Rakam hiç bekletilmez: hızlı yazılan sayı etiket sanılmaz
// (yalnız rakamdan oluşan yabancı barkod bu yüzden ayırt edilemez).
const EN_AZ_KARAKTER = 3;
const HARF = /\p{L}/u;
const DEGISTIRICI = new Set(['Shift', 'CapsLock', 'AltGraph']);

// `data-okutma-ayir`: okutma kutusunun içindeki yazı alanı; etiket oraya da yazılmaz.
function sayiKutusu(hedef: EventTarget | null): HTMLInputElement | null {
  if (!(hedef instanceof HTMLInputElement)) return null;
  return hedef.dataset['okutmaAyir'] !== undefined || hedef.type === 'number' || ['numeric', 'decimal'].includes(hedef.getAttribute('inputmode') ?? '') ? hedef : null;
}

// React kendi değer izleyicisini kullanır; değişikliği görmesi için yerel ayarlayıcı ve input olayı gerekir.
function degerYaz(alan: HTMLInputElement, deger: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(alan, deger);
  alan.dispatchEvent(new Event('input', { bubbles: true }));
}
function metinEkle(alan: HTMLInputElement, metin: string): void {
  if (document.activeElement === alan && typeof document.execCommand === 'function' && document.execCommand('insertText', false, metin)) return;
  degerYaz(alan, alan.value + metin);
}

type Alici = (kod: string) => boolean;
// `geriAlinan`: okutmaya yapışık yazılıp onunla birlikte geri alınan sayı; kullanıcı yazdığını kutuda sanmasın.
export interface MiktarUyarisi { islendi: boolean; geriAlinan: string | null }
type Uyari = (kod: string, u: MiktarUyarisi) => void;
const okuyucular: { current: Alici }[] = [];
let kabuk: { current: Uyari } | null = null;
let birak: (() => void) | null = null;

function dagit(kod: string, geriAlinan: string | null): void {
  const islendi = [...okuyucular].reverse().some((o) => o.current(kod));
  if (!islendi || geriAlinan !== null) kabuk?.current(kod, { islendi, geriAlinan });
}

function dinle(): () => void {
  let alan: HTMLInputElement | null = null;
  // `yazilan`: dizinin alana girmiş başı (harften önceki rakamlar, ekran takılınca süresi dolan harfler); `once` ondan önceki değer.
  let yazilan = '';
  let once = '';
  let bekleyen = '';
  let sonZaman = -Infinity;
  let sayac: number | undefined;
  const sifirla = () => { window.clearTimeout(sayac); yazilan = ''; bekleyen = ''; };
  const yaziyaBirak = () => {
    window.clearTimeout(sayac);
    const m = bekleyen;
    bekleyen = '';
    if (alan === null || m === '' || !alan.isConnected || alan.readOnly || alan.disabled) return;
    if (yazilan === '') once = alan.value;
    yazilan += m;
    metinEkle(alan, m);
  };
  const yut = (o: KeyboardEvent) => { o.preventDefault(); o.stopPropagation(); };
  const tus = (o: KeyboardEvent) => {
    if (DEGISTIRICI.has(o.key)) return;
    const hedef = sayiKutusu(o.target);
    const zaman = o.timeStamp;
    const hizli = hedef === alan && zaman - sonZaman <= TUS_ARASI_MS;
    sonZaman = zaman;
    if (!hizli) { yaziyaBirak(); sifirla(); }
    alan = hedef;
    if (hedef === null || hedef.readOnly || o.defaultPrevented) { sifirla(); return; }
    const dizi = yazilan + bekleyen;
    if (o.key === 'Enter' && HARF.test(dizi) && dizi.length >= EN_AZ_KARAKTER) {
      const geri = yazilan === '' ? null : once;
      sifirla();
      yut(o);
      if (geri !== null) degerYaz(hedef, geri);
      dagit(okutmaDuzelt(dizi.trim()), /^\d+/.exec(dizi)?.[0] ?? null);
      return;
    }
    // Basılı tutulan tuş da hızlı gelir; okuyucu tuşu basılı tutmaz.
    if (o.key.length !== 1 || o.ctrlKey || o.altKey || o.metaKey || o.repeat) { yaziyaBirak(); sifirla(); return; }
    if (bekleyen === '' && !HARF.test(o.key)) {
      if (yazilan === '') once = hedef.value;
      yazilan += o.key;
      return;
    }
    yut(o);
    bekleyen += o.key;
    window.clearTimeout(sayac);
    sayac = window.setTimeout(yaziyaBirak, TUS_ARASI_MS);
  };
  window.addEventListener('keydown', tus, true);
  return () => { sifirla(); window.removeEventListener('keydown', tus, true); };
}

function dinleyiciyiAyarla(): void {
  const gerek = okuyucular.length > 0 || kabuk !== null;
  if (gerek && birak === null) birak = dinle();
  if (!gerek && birak !== null) { birak(); birak = null; }
}

// `isle` okutmayı aldıysa true döner; almazsa (önünde pencere açık) sıra bir önce açılan okuyucuya geçer.
export function useMiktardaOkutma(isle: Alici): void {
  const son = useRef(isle);
  useEffect(() => { son.current = isle; });
  useEffect(() => {
    okuyucular.push(son);
    dinleyiciyiAyarla();
    return () => { okuyucular.splice(okuyucular.indexOf(son), 1); dinleyiciyiAyarla(); };
  }, []);
}

// Uygulama kabuğu bir kez kurar: okuyucusu olmayan ekranda da sayı korunur; işlenmeyen okutma ve geri alınan sayı söylenir.
export function miktarUyarisi(kod: string, u: MiktarUyarisi): string {
  const okutma = u.islendi ? `${kod} okutuldu.` : `${kod} okutuldu ama işlenmedi: sayı kutusu seçiliydi.`;
  return `${okutma} ${u.geriAlinan === null ? 'Sayı değişmedi.' : `Hemen önce yazılan ${u.geriAlinan} silindi, kutudaki sayıyı kontrol et.`}`;
}
export function useMiktarKorumasi(uyar: Uyari): void {
  const son = useRef(uyar);
  useEffect(() => { son.current = uyar; });
  useEffect(() => {
    kabuk = son;
    dinleyiciyiAyarla();
    return () => { kabuk = null; dinleyiciyiAyarla(); };
  }, []);
}
