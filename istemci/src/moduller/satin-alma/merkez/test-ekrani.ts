import { createElement } from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import { MerkezEkrani } from '../ekran/MerkezEkrani.tsx';
import { merkeziBagla, type BaglamaSecenegi } from './bagla.ts';
import { S, V } from './store.ts';
import { tekBolumu } from './views.ts';
import { go } from './ui.ts';

// Yalnız testler için: satın almacının ortak parçalı ekranı (2412-2) uygulamada SatinAlma.tsx'in portalıyla #sa-ekran'a çizilir;
// merkezi doğrudan bağlayan testler aynı yeri aynı parçayla doldurur.
// Ekran oturumu (yetkiyi) sorgu önbelleğinden okur; test oturumu önceden yazar ki ağa gidilmesin. Varsayılan oturumsuz: Logo özeti gibi
// yetkiye bağlı parçalar çizilmez.
let testOturumu: Kullanici | null = null;
export function testOturumuYaz(kullanici: Kullanici | null): void { testOturumu = kullanici; }
function ekran() {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, testOturumu);
  return createElement(QueryClientProvider, { client: istemci }, createElement(MemoryRouter, null, createElement(MerkezEkrani)));
}
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
// 4438 b: tek sayfada bölüm açılınca ve adım düğmesiyle sayfa o bölüme kayar; jsdom kaydırma yapmaz.
if (typeof Element !== 'undefined' && !('scrollIntoView' in Element.prototype)) Object.assign(Element.prototype, { scrollIntoView: () => {} });

export function ekranliBagla(kok: HTMLElement, secenek: BaglamaSecenegi): () => void {
  // Önceki testin talebi bellekte kalmasın: tek sayfada adımın içeriği hemen çizildiği için bekleme eski veriyle biterdi.
  for (const id of Object.keys(S.requests)) delete S.requests[id];
  const kapat = merkeziBagla(kok, secenek);
  const yer = kok.querySelector<HTMLElement>('#sa-ekran')!;
  const kokR = createRoot(yer);
  act(() => { kokR.render(ekran()); });
  return () => { act(() => { kokR.unmount(); }); kapat(); };
}

// Merkezin #main'ini çizen testler için: ortak parçalı ekranı ayrı bir kaba çizer ve kabı döner.
let acik: { kok: Root; kap: HTMLElement } | null = null;
export function ekranCiz(): HTMLElement {
  ekranKaldir();
  const kap = document.createElement('div');
  document.body.append(kap);
  const kok = createRoot(kap);
  act(() => { kok.render(ekran()); });
  acik = { kok, kap };
  return kap;
}
export function ekranKaldir(): void {
  if (!acik) return;
  const { kok, kap } = acik;
  acik = null;
  act(() => { kok.unmount(); });
  kap.remove();
}

export const talepSatiri = (kok: ParentNode, id: string) => kok.querySelector<HTMLElement>(`tr[data-satir="${id}"]`);
// 4417: merkezin Talepler listesi kalktı (Talepler tek tablosu talep/ altında). Testler talebi açılış verisi gelince doğrudan açar;
// eski satır tıklaması gibi Kalemler adımıyla.
export const talepYuklendi = (id: string): boolean => S.requests[id] !== undefined;
export function talebiAc(id: string): void { go('request', id, 'items'); }
// Sekme ya da talep ayrıntısının adım şeridindeki düğme (4317 D4): Teklif al ve Teklifler Teklif adımının içinde alt sekmedir; adım
// açık değilse adım düğmesi döner, adım şimdiki bölümüyle açılır.
// 4438 b: talep sayfası tek sayfadır; adımın bölüm başlığı aç/kapadır. Testler "adımı aç" ister (açık bölümde başlığa basmak
// kapatır): ulaşılmış bölümde, sayfadaki adım düğmeleri gibi o adımı açan bağsız düğme döner; ulaşılmamış bölümün başlığı basılmaz.
export const sekme = (kok: ParentNode, anahtar: string): HTMLElement | null => {
  const eski = kok.querySelector<HTMLElement>(`[role="tab"][data-sekme="${anahtar}"]`);
  if (eski) return eski;
  const bas = kok.querySelector<HTMLElement>(`[data-tek-bolum="${tekBolumu(anahtar, V.id ? S.requests[V.id] : undefined)}"] .sa-tek-bas`);
  if (!bas || bas.tagName !== 'BUTTON' || !V.id) return bas;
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
/** 4438: tek sayfada karar teklif tablosunun seçim kartındadır (gerekçe, Onay formu, Onaya gönder); katlı karar tablosunda çubuk yok. */
export const secimKarti = (kok: ParentNode) => kok.querySelector<HTMLElement>('[data-tek-teklif-kok] .sa-tt-karar');
export const kartGerekcesi = (kok: ParentNode) => secimKarti(kok)?.querySelector<HTMLTextAreaElement>('textarea') ?? null;
export const kartGonder = (kok: ParentNode) => secimKarti(kok)?.querySelector<HTMLButtonElement>('.tc-dugme-birincil') ?? null;
