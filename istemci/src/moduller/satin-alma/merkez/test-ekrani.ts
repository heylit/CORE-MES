import { createElement } from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterAll } from 'vitest';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import { MerkezEkrani } from '../ekran/MerkezEkrani.tsx';
import { merkeziBagla, type BaglamaSecenegi } from './bagla.ts';
import { MERKEZ_YOLU, S, TEKLIF_TOPLAMA_YOLU, V } from './store.ts';
import { taslagiBirak } from './siparis-satirlari.ts';
import { go } from './ui.ts';
import { render } from './views.ts';

// Yalnız testler için: satın almacının ortak parçalı ekranı (2412-2) uygulamada SatinAlma.tsx'in portalıyla #sa-ekran'a çizilir;
// merkezi doğrudan bağlayan testler aynı yeri aynı parçayla doldurur.
// Ekran oturumu (yetkiyi) sorgu önbelleğinden okur; test oturumu önceden yazar ki ağa gidilmesin. Varsayılan oturumsuz: Logo özeti gibi
// yetkiye bağlı parçalar çizilmez.
let testOturumu: Kullanici | null = null;
export function testOturumuYaz(kullanici: Kullanici | null): void { testOturumu = kullanici; }
function ekran(adres = '/') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, testOturumu);
  return createElement(QueryClientProvider, { client: istemci }, createElement(MemoryRouter, { initialEntries: [adres] }, createElement(MerkezEkrani)));
}
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
// 4438 b: tek sayfada bölüm açılınca ve adım düğmesiyle sayfa o bölüme kayar; jsdom kaydırma yapmaz.
if (typeof Element !== 'undefined' && !('scrollIntoView' in Element.prototype)) Object.assign(Element.prototype, { scrollIntoView: () => {} });

// Dosya bitince açık kalan ekran sökülür: gecikmeli işi (BelgePenceresi'nin yazma beklemesi) jsdom kapandıktan sonra çalışıp koşuyu
// "window is not defined" ile düşürüyordu.
const acikKokler = new Set<Root>();
const sok = (kok: Root): void => { if (acikKokler.delete(kok)) act(() => { kok.unmount(); }); };
afterAll(() => { for (const kok of [...acikKokler]) sok(kok); });

// 4467 D4b: satın almacının talebe gidişi adımın sayfasına yönlenir (Teklifler'deki teklif toplama, Talepler'deki talep sayfası).
// Uygulamada yönlendirici o sayfanın merkezini açar; testte aynısı: adres yazılır, merkez o yolla yeniden bağlanır (veri bellekte kalır).
const MERKEZ_SAYFASI: Record<string, BaglamaSecenegi['sayfa']> = { [TEKLIF_TOPLAMA_YOLU]: 'rfqs', '/satin-alma/talepler': 'requests' };
export function ekranliBagla(kok: HTMLElement, secenek: BaglamaSecenegi): () => void {
  // Önceki testin talebi bellekte kalmasın: tek sayfada adımın içeriği hemen çizildiği için bekleme eski veriyle biterdi.
  // Sipariş taslağı da: taslak talebin sürümüyle tutulur, testler aynı kimlik ve sürümle başka içerikte talep açar.
  for (const id of Object.keys(S.requests)) { taslagiBirak(id); delete S.requests[id]; }
  let kapat = (): void => {};
  const bagla = (s: BaglamaSecenegi) => {
    const k = merkeziBagla(kok, s);
    const kokR = createRoot(kok.querySelector<HTMLElement>('#sa-ekran')!);
    acikKokler.add(kokR);
    act(() => { kokR.render(ekran()); });
    kapat = () => { sok(kokR); k(); };
  };
  const git = (adres: string, yerine?: boolean) => {
    secenek.git(adres, yerine);
    const yol = new URL(adres, 'http://yerel').pathname;
    const sayfa = MERKEZ_SAYFASI[yol];
    if (!sayfa || yol === MERKEZ_YOLU.yol) return;
    window.history.replaceState(null, '', adres);
    queueMicrotask(() => { kapat(); bagla({ ...secenek, git, yol, sayfa }); });
  };
  // Uygulamada merkez kendi yolunda bağlanır.
  if (window.location.pathname !== secenek.yol) window.history.replaceState(null, '', secenek.yol);
  bagla({ ...secenek, git });
  return () => { kapat(); };
}

// Merkezin #main'ini çizen testler için: ortak parçalı ekranı ayrı bir kaba çizer ve kabı döner.
let acik: { kok: Root; kap: HTMLElement } | null = null;
export function ekranCiz(adres?: string): HTMLElement {
  ekranKaldir();
  const kap = document.createElement('div');
  document.body.append(kap);
  const kok = createRoot(kap);
  acikKokler.add(kok);
  act(() => { kok.render(ekran(adres)); });
  acik = { kok, kap };
  return kap;
}
export function ekranKaldir(): void {
  if (!acik) return;
  const { kok, kap } = acik;
  acik = null;
  sok(kok);
  kap.remove();
}

export const talepSatiri = (kok: ParentNode, id: string) => kok.querySelector<HTMLElement>(`tr[data-satir="${id}"]`);
// 4417: merkezin Talepler listesi kalktı (Talepler tek tablosu talep/ altında). Testler talebi açılış verisi gelince doğrudan açar;
// 4681: talebin kendi sayfası React'tedir (talep/TalepSayfasi.tsx, gömülü merkez); burada merkez talebi o sayfadaki gibi bellekte açar.
export const talepYuklendi = (id: string): boolean => S.requests[id] !== undefined;
export function talebiAc(id: string): void { V.page = 'request'; V.id = id; V.tab = 'items'; V.siparis = null; render(); }
// Sekme ya da talebin adımına giden düğme. 4467 D4b: talep sayfası sadedir; adım, adımın sayfasında açılır (go yönlendirir:
// teklif/karar/onay teklif toplama, sipariş pencere ya da sipariş sayfası). Eski sekme düğmesi varsa o döner.
export const sekme = (kok: ParentNode, anahtar: string): HTMLElement | null => {
  const eski = kok.querySelector<HTMLElement>(`[role="tab"][data-sekme="${anahtar}"]`);
  if (eski || !V.id) return eski;
  const id = V.id;
  const ac = document.createElement('button');
  ac.addEventListener('click', () => { go('request', id, anahtar); });
  return ac;
};

// 4442: talep sayfasının Teklif adımı ortak teklif tablosudur (React); yazma düğmeleri oturumdaki yetkiye bağlıdır.
export const YAZAN_OTURUM = { id: 7, ad: 'Deneme Alıcı', islemler: ['satin-alma.oku', 'satin-alma.yaz'] } as unknown as Kullanici;
/** React kutusuna yazar: değer kutunun kendi ayarlayıcısıyla değil prototipinkiyle konur ki React değişikliği görsün. */
export function reactYaz(el: HTMLInputElement | HTMLSelectElement, deger: string): void {
  const ayarla = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el) as object, 'value')?.set;
  act(() => {
    ayarla?.call(el, deger);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
}
export const etiketli = <T extends HTMLElement = HTMLInputElement>(kok: ParentNode, etiket: string) => kok.querySelector<T>(`[aria-label="${etiket}"]`);
/** Ad ile düğme (tam metin ya da aria-label). */
export const dugmesi = (kok: ParentNode, ad: string) => [...kok.querySelectorAll<HTMLButtonElement>('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === ad) ?? null;
/** 4451: teklif tablosunda tedarikçinin giriş düğmesi (teklifi yoksa "teklif gir", varsa "teklifini düzenle"). */
export const girisDugmesi = (kok: ParentNode, firma: string) => dugmesi(kok, `${firma} teklif gir`) ?? dugmesi(kok, `${firma} teklifini düzenle`);
/** 4451: kapalı "Diğer ayrıntılar" satırını açar (açıksa dokunmaz; açık/kapalı oturum boyunca kalır). */
export function digerAyrintilariAc(kok: ParentNode): void {
  const b = kok.querySelector<HTMLButtonElement>('button.sa-tt-diger');
  if (b && b.getAttribute('aria-expanded') !== 'true') b.click();
}
export function bas(el: HTMLElement): void { act(() => { el.click(); }); }
// 4508 D3: Tedarikçi ekle penceresinde tedarikçi aranarak eklenir; liste body altında açılır. Seçenek: [ad, ikinci satır].
const tedarikciListesi = (pencere: ParentNode) => {
  if (!document.querySelector('[role="listbox"][aria-label="Tedarikçi ara"]')) bas(dugmesi(pencere, 'Tedarikçi ara')!);
  return [...document.querySelectorAll<HTMLElement>('[role="listbox"][aria-label="Tedarikçi ara"] [role="option"]')];
};
export const tedarikciSecenekleri = (pencere: ParentNode): string[][] =>
  tedarikciListesi(pencere).map((o) => [o.querySelector('span')?.textContent ?? '', o.querySelector('small')?.textContent ?? '']);
export function tedarikciSec(pencere: ParentNode, ad: string): void {
  const s = tedarikciListesi(pencere).find((o) => o.querySelector('span')?.textContent === ad);
  if (!s) throw new Error(`Tedarikçi seçeneği yok: ${ad}`);
  bas(s);
}
/** 4438: tek sayfada karar teklif tablosunun seçim kartındadır (gerekçe, Onay formu, Onaya gönder); katlı karar tablosunda çubuk yok. */
export const secimKarti = (kok: ParentNode) => kok.querySelector<HTMLElement>('.sa-teklif-toplama .sa-tt-karar');
export const kartGerekcesi = (kok: ParentNode) => secimKarti(kok)?.querySelector<HTMLTextAreaElement>('textarea') ?? null;
export const kartGonder = (kok: ParentNode) => secimKarti(kok)?.querySelector<HTMLButtonElement>('.tc-dugme-birincil') ?? null;
