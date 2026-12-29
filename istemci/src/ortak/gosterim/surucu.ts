import { ornekDosya } from './ornek-dosya.ts';
import type { Beklenti, DosyaAdimi, Hedef, YapistirmaAdimi } from './tanim.ts';

// Oynatıcının örnek ekrana bakan ve dokunan eli. Belge gösterim çerçevesinindir.

const yaziHali = (s: string): string => s.replace(/\s+/g, ' ').trim();
const ustPencere = (belge: Document): Element | null => [...belge.querySelectorAll('[role="dialog"]')].filter(gorunurMu).at(-1) ?? null;

function gorunurMu(e: Element): boolean {
  const pencere = e.ownerDocument.defaultView;
  const k = e.getBoundingClientRect();
  return k.width > 0 && k.height > 0 && pencere?.getComputedStyle(e).visibility !== 'hidden';
}

// Ekran okuyucunun okuduğu ad; süs öğeleri sayılmaz.
export function dugmeAdi(e: Element): string {
  const ad = e.getAttribute('aria-label');
  if (ad !== null) return yaziHali(ad);
  const topla = (d: Node): string => {
    if (d.nodeType === Node.TEXT_NODE) return d.textContent ?? '';
    if (d.nodeType !== Node.ELEMENT_NODE || (d as Element).getAttribute('aria-hidden') === 'true') return '';
    return ` ${[...d.childNodes].map(topla).join('')} `;
  };
  return yaziHali(topla(e));
}

export type YaziAlani = HTMLInputElement | HTMLTextAreaElement;
// Zorunlu alanda etiketin sonunda yıldız durur; tam eşleşmede sayılmaz.
const alanlar = (kok: ParentNode, etiket: string, tam = false): (YaziAlani | HTMLSelectElement)[] => [...kok.querySelectorAll<YaziAlani | HTMLSelectElement>('input, textarea, select')].filter((e) =>
  gorunurMu(e) && [e.getAttribute('aria-label') ?? '', ...[...e.labels ?? []].map((l) => l.textContent)].some((ad) => (tam ? yaziHali(ad).replace(/ ?\*$/, '') === etiket : yaziHali(ad).startsWith(etiket))));

const secenek = (liste: Iterable<HTMLOptionElement>, yazi: string): HTMLOptionElement | undefined => [...liste].find((s) => yaziHali(s.text).startsWith(yazi));

export function hedefiBul(belge: Document, h: Hedef): HTMLElement[] {
  const kok: ParentNode | null = h.pencere === true ? ustPencere(belge) : belge.body;
  if (kok === null) return [];
  if ('secici' in h) return [...kok.querySelectorAll<HTMLElement>(h.secici)].filter(gorunurMu);
  if ('alan' in h) return alanlar(kok, h.alan, h.tam).filter((e) => !e.disabled);
  const uyar = (ad: string): boolean => (h.tam === true ? ad === h.dugme : ad === h.dugme || ad.startsWith(h.dugme));
  return [...kok.querySelectorAll('button')].filter((d) => !d.disabled && gorunurMu(d) && uyar(dugmeAdi(d)));
}

export const hedefAdi = (h: Hedef): string => ('dugme' in h ? h.dugme : 'alan' in h ? h.alan : h.secici);

const beklentiYazida = (yazi: string, b: { metin: string } | { icerir: string }): boolean => ('metin' in b ? yazi === b.metin : yazi.includes(b.icerir));
export function beklentiTuttuMu(belge: Document, b: Beklenti): boolean {
  if ('pencere' in b) return [...belge.querySelectorAll('[role="dialog"]')].filter(gorunurMu).length === b.pencere;
  if ('alan' in b) return alanlar(belge, b.alan, b.tam).some((e) => ('selectedOptions' in e ? secenek(e.selectedOptions, b.deger) !== undefined : e.value === b.deger));
  return [...belge.querySelectorAll(b.secici)].filter(gorunurMu).some((e) => beklentiYazida(yaziHali(e.textContent ?? ''), b));
}
export const hepsiTuttuMu = (belge: Document, l: readonly Beklenti[]): boolean => l.every((b) => beklentiTuttuMu(belge, b));

// Kaydırma kutusunun (açılan menü, liste) kenarında yarım kalan hedef: kesik yerinde kutunun ardındaki sayfa durur, nokta yoklaması onu görmez.
function yarimMi(e: HTMLElement): boolean {
  const pencere = e.ownerDocument.defaultView, k = e.getBoundingClientRect();
  if (pencere === null) return false;
  for (let p: HTMLElement | null = e; p !== null && pencere.getComputedStyle(p).position !== 'fixed'; p = p.parentElement) {
    const kutu = p.parentElement;
    if (kutu === null || !/^(auto|scroll)$/.test(pencere.getComputedStyle(kutu).overflowY)) continue;
    const r = kutu.getBoundingClientRect();
    if (k.height <= r.height && (k.top < r.top - 1 || k.bottom > r.bottom + 1)) return true;
  }
  return false;
}

// Işığın çerçevesi hedeften bu kadar taşar.
const PAY = 8;
function ustteki(kosul: (p: HTMLElement) => boolean, p: Element | null): HTMLElement | null {
  for (let x = p as HTMLElement | null; x !== null; x = x.parentElement) if (kosul(x)) return x;
  return null;
}
// Dar ekranda ortaya kayan hedefin solu tablonun yapışık sütununun altında kalabilir: tablo o kadar geri kaydırılır.
function yapisikSutundanCikar(e: HTMLElement): void {
  const pencere = e.ownerDocument.defaultView, k = e.getBoundingClientRect();
  if (pencere === null) return;
  const yapisik = ustteki((p) => pencere.getComputedStyle(p).position === 'sticky', e.ownerDocument.elementFromPoint(k.left + 6, k.y + k.height / 2));
  if (yapisik === null || yapisik.contains(e)) return;
  const tasan = yapisik.getBoundingClientRect().right - k.left;
  const kutu = ustteki((p) => p.scrollWidth > p.clientWidth && /^(auto|scroll)$/.test(pencere.getComputedStyle(p).overflowX), e.parentElement);
  if (tasan > 0 && kutu !== null) kutu.scrollLeft -= tasan + PAY;
}

// Hedefin dört kenarından birini örten öğe.
function ortenOge(e: HTMLElement): Element | null {
  const k = e.getBoundingClientRect(), [ortaX, ortaY] = [k.x + k.width / 2, k.y + k.height / 2];
  for (const [x, y] of [[ortaX, k.top + 1], [ortaX, k.bottom - 1], [k.left + 6, ortaY], [k.right - 6, ortaY]] as const) {
    const ust = e.ownerDocument.elementFromPoint(x, y);
    if (ust !== null && !e.contains(ust) && !ust.contains(e)) return ust;
  }
  return null;
}

// Enter'la eklenen kayıt görünsün diye ekran kendisi kayar ve yazılan kutu dar ekranda gözden çıkar.
export function gozdenCikti(e: HTMLElement): boolean {
  const k = e.getBoundingClientRect(), boy = e.ownerDocument.defaultView?.innerHeight ?? 0;
  return !e.isConnected || k.top < 0 || k.bottom > boy || ortenOge(e) !== null;
}
// Beklenen sonucun ekrandaki yeri: sözün göründüğü ilk öğe.
export function sonucYeri(belge: Document, l: readonly Beklenti[]): HTMLElement | null {
  for (const b of l) {
    if (!('secici' in b)) continue;
    const e = [...belge.querySelectorAll<HTMLElement>(b.secici)].find((x) => gorunurMu(x) && beklentiYazida(yaziHali(x.textContent ?? ''), b));
    if (e !== undefined) return e;
  }
  return null;
}

// Hedefi üst yapışık şeridin hemen altına alır: kısa telefonda bildirim ekranın ortasında durur, ortaya kaydırmak hedefi onun altına koyar.
function usteAl(e: HTMLElement): void {
  e.scrollIntoView({ block: 'start', inline: 'center' });
  const k = e.getBoundingClientRect(), x = k.x + k.width / 2;
  let alt = 0;
  for (let y = 1; y < k.bottom; y = alt + 1) {
    const ust = e.ownerDocument.elementFromPoint(x, y);
    if (ust === null || e.contains(ust)) break;
    const yapisik = ustteki((p) => /^(sticky|fixed)$/.test(getComputedStyle(p).position), ust);
    if (yapisik === null || yapisik.contains(e)) break;
    alt = yapisik.getBoundingClientRect().bottom;
  }
  const onceki = e.style.scrollMarginTop;
  e.style.scrollMarginTop = `${String(Math.max(0, alt - k.top) + PAY)}px`;
  e.scrollIntoView({ block: 'start', inline: 'center' });
  e.style.scrollMarginTop = onceki;
}

// Kaymayan sayfada bildirim hedefin üstünde kalır: kişinin yapacağı gibi çarpısından kapatılır.
export function bildirimiKapat(e: HTMLElement): void {
  ortenOge(e)?.closest('.tc-bildirim:not(.tc-bildirim-hata)')?.querySelector<HTMLElement>('.tc-bildirim-kapat')?.click();
}

// Ekranın ya da kendi kaydırma kutusunun dışında kalan, yapışık bir kutunun altında duran hedef ortaya kaydırılır.
export function goster(e: HTMLElement): void {
  const k = e.getBoundingClientRect();
  const ekran = e.ownerDocument.defaultView;
  const disarida = ekran !== null && (k.top < 0 || k.left < 0 || k.bottom > ekran.innerHeight || k.right > ekran.innerWidth);
  if (disarida || ortenOge(e) !== null) {
    e.scrollIntoView({ block: 'center', inline: 'center' });
    yapisikSutundanCikar(e);
    if (ekran !== null && k.height < ekran.innerHeight && ortenOge(e) !== null) {
      usteAl(e);
      yapisikSutundanCikar(e);
    }
  }
  if (yarimMi(e)) e.scrollIntoView({ block: 'center', inline: 'nearest' });
  bildirimiKapat(e);
}

// Dokunuş gerçek parmak gibi gelir: ekran basma, bırakma ve tıklamayı ayrı ayrı dinler.
export function bas(e: HTMLElement, basili: boolean): void {
  const pencere = e.ownerDocument.defaultView as (Window & typeof globalThis) | null;
  if (pencere === null) return;
  const k = e.getBoundingClientRect();
  const olay = { bubbles: true, cancelable: true, composed: true, button: 0, buttons: basili ? 1 : 0, clientX: k.x + k.width / 2, clientY: k.y + k.height / 2 };
  e.dispatchEvent(new pencere.PointerEvent(basili ? 'pointerdown' : 'pointerup', { ...olay, pointerId: 1, isPrimary: true, pointerType: 'touch' }));
  e.dispatchEvent(new pencere.MouseEvent(basili ? 'mousedown' : 'mouseup', olay));
}
export function dokun(e: HTMLElement): void {
  bas(e, true);
  bas(e, false);
  e.click();
}

// React alanın değerini kendi izler; değer yazılınca değişikliği görsün diye tarayıcının asıl yazıcısı kullanılır.
export function yaz(e: YaziAlani, deger: string): void {
  const pencere = e.ownerDocument.defaultView as (Window & typeof globalThis) | null;
  if (pencere === null) return;
  const tur = e.tagName === 'TEXTAREA' ? pencere.HTMLTextAreaElement : pencere.HTMLInputElement;
  Object.getOwnPropertyDescriptor(tur.prototype, 'value')?.set?.call(e, deger);
  e.dispatchEvent(new pencere.Event('input', { bubbles: true }));
}

// Yazan kişinin imleci kutudadır ve bazı ekranlar buna bakarak yeni satıra kaymaz. Asıl odak verilmez: oynatıcının tuşlarını ve telefonun klavyesini
// örnek ekrana taşırdı. Kutu, Enter'ın işi bitene kadar odaktaymış gibi görünür.
const ODAK_MS = 400;
export function enterBas(e: YaziAlani): void {
  const belge = e.ownerDocument, pencere = belge.defaultView as (Window & typeof globalThis) | null;
  if (pencere === null) return;
  Object.defineProperty(belge, 'activeElement', { configurable: true, value: e });
  setTimeout(() => { Reflect.deleteProperty(belge, 'activeElement'); }, ODAK_MS);
  e.dispatchEvent(new pencere.KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
}

export function sec(e: HTMLSelectElement, yazi: string): void {
  const pencere = e.ownerDocument.defaultView as (Window & typeof globalThis) | null;
  const s = secenek(e.options, yazi);
  if (pencere === null || s === undefined) return;
  Object.getOwnPropertyDescriptor(pencere.HTMLSelectElement.prototype, 'value')?.set?.call(e, s.value);
  e.dispatchEvent(new pencere.Event('change', { bubbles: true }));
}

// Tarayıcı dosya penceresini betiğe açtırmaz: dosya, seçilmiş gibi girişe konur.
export function dosyaKoy(e: HTMLElement, ad: DosyaAdimi['deger']): void {
  const pencere = e.ownerDocument.defaultView as (Window & typeof globalThis) | null;
  const giris = e.querySelector<HTMLInputElement>('input[type=file]');
  if (pencere === null || giris === null) return;
  const { icerik, tur } = ornekDosya(ad);
  const secilen = new pencere.DataTransfer();
  secilen.items.add(new pencere.File([icerik], ad, { type: tur }));
  giris.files = secilen.files;
  giris.dispatchEvent(new pencere.Event('change', { bubbles: true }));
}

export const panoMetni = (satirlar: YapistirmaAdimi['satirlar']): string => satirlar.map((s) => s.join('\t')).join('\n');
export function yapistir(e: HTMLElement, metin: string): void {
  const pencere = e.ownerDocument.defaultView as (Window & typeof globalThis) | null;
  if (pencere === null) return;
  const pano = new pencere.DataTransfer();
  pano.setData('text/plain', metin);
  e.dispatchEvent(new pencere.ClipboardEvent('paste', { clipboardData: pano, bubbles: true, cancelable: true }));
}
