import type { ReactElement } from 'react';
import { vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { DepoGonderimBilgisi, Teslim } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { rotalar } from './rotalar.tsx';

// Stok yazan ama tanım ve geri alma yetkisi olmayan kişi (depo rolü kart #1225'ten beri tanım da taşır).
export const DEPOCU: Kullanici = { id: 5, ad: 'Deneme Depocu', islemler: ['sayfa.stok', 'stok.giris', 'stok.cikis', 'stok.transfer', 'stok.sayim', 'stok.toplama'] };
// Teslim açan uçların (gönder, çek, okutarak al, serbest al) cevabı için en küçük geçerli teslim kaydı.
export const ornekTeslim = (ek: Partial<Teslim> = {}): Teslim => ({
  id: 900, no: 'TS-000900', malzemeId: 901, malzemeAd: 'Deneme sac', miktar: '1.000', partiId: null, statuId: null,
  kaynak: { konumId: 5, kod: 'KABUL', ad: 'Mal kabul', istasyonId: null }, hedef: { konumId: 40, kod: 'IST-4', ad: 'Torna 1', istasyonId: 4 },
  uretimEmriId: null, istekId: null, aciklama: null, durum: 'yolda', alinan: null, redNedeni: null, gonderenAd: 'Deneme Depocu', kapatanAd: null, aliciAd: null,
  gonderim: '2026-11-11T08:00:00Z', kapanis: null, surum: 1, ...ek,
});
// Gönderim penceresinin ön bilgisi (5416); işi olmayan, taşıması seçilmemiş kalem.
export const ornekGonderim = (ek: Partial<DepoGonderimBilgisi> = {}): DepoGonderimBilgisi => ({ tasima: null, secen: null, is: null, araclar: [], maddeler: [], teslim: null, ...ek });
export const OKUYUCU: Kullanici = { id: 6, ad: 'Deneme Okuyucu', islemler: ['sayfa.stok'] };
export const MUDUR: Kullanici = { id: 7, ad: 'Deneme Müdür', islemler: ['sayfa.stok', 'stok.giris', 'stok.cikis', 'stok.transfer', 'stok.sayim', 'stok.konum-yaz', 'stok.raf-yaz', 'stok.harita-yaz', 'stok.malzeme-ayari', 'stok.geri-al', 'stok.toplama'] };

export const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
export interface Istek { yontem: string; yol: string; govde: unknown }

// Yol → cevap; bilinmeyen yol 404. Gelen istekler sırasıyla kaydedilir.
export function sunucuKur(kullanici: Kullanici, yollar: Record<string, (govde: unknown) => Response | Promise<Response>>) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    const govde = secenek?.body ? JSON.parse(String(secenek.body)) : undefined;
    istekler.push({ yontem, yol, govde });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    const isle = yollar[`${yontem} ${yol}`] ?? yollar[`${yontem} ${yol.split('?')[0]}`];
    return isle ? isle(govde) : json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}

// Rotası olmayan ekran (Sistem Ayarları'nda açılan modül ayarı gibi) sağlayıcılarla tek başına çizilir.
export function acEkran(ekran: ReactElement) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>{ekran}</MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}

export function ac(adres: string) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[adres]}>
          <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}

// OkutSecici (4593) testte tarayıcı seçimi gibi değerle sürülür: düğme "<etiket>: <seçili>" adını, satırlar data-deger'i taşır.
type Kap = Pick<typeof screen, 'queryAllByRole'>;
const ad = (etiket: string) => new RegExp(`^${etiket}:`);
// "Nereye: QR okut" gibi düğmeler de aynı adla başlar; yalnız seçim düğmesi sayılır.
export const secimYok = (etiket: string, kap: Kap = screen) => {
  const bulunan = kap.queryAllByRole('button', { name: ad(etiket) }).filter((b) => b.classList.contains('tc-stok-tsec-dugme'));
  if (bulunan.length > 1) throw new Error(`Birden çok "${etiket}" seçimi`);
  return bulunan[0] ?? null;
};
export const secimDugmesi = (etiket: string, kap: Kap = screen) => {
  const d = secimYok(etiket, kap);
  if (!d) throw new Error(`"${etiket}" seçimi yok`);
  return d;
};
export const secimDugmesiBekle = (etiket: string, kap: Kap = screen) => waitFor(() => secimDugmesi(etiket, kap));
export const secimDegeri = (etiket: string, kap: Kap = screen) => secimDugmesi(etiket, kap).getAttribute('data-deger') ?? '';
// Liste bir kez açılır ve açık kalır: waitFor içinde aç-kapa her turda DOM'u değiştirip bekleyişi sonsuz döngüye sokar.
function listesi(dugme: HTMLElement) {
  if (dugme.getAttribute('aria-expanded') !== 'true') fireEvent.click(dugme);
  const liste = document.getElementById(dugme.getAttribute('aria-controls') ?? '');
  if (!liste) throw new Error('Seçim listesi açılmadı');
  return liste;
}
const satirlari = (etiket: string, kap: Kap) =>
  within(listesi(secimDugmesi(etiket, kap))).queryAllByRole('button').filter((b) => b.hasAttribute('data-deger'));
export const secimSecenekleri = (etiket: string, kap: Kap = screen) => satirlari(etiket, kap).map((b) => b.getAttribute('data-deger') ?? '');
// Satır metni: grup başlığı, başlık, alt satır ve sağdaki değer " · " ile birleşir.
export const secimMetinleri = (etiket: string, kap: Kap = screen) => satirlari(etiket, kap).map((b) =>
  [b.closest('section')?.querySelector('h4')?.textContent, ...[...b.querySelectorAll('strong, small, b')].map((e) => e.textContent)].filter(Boolean).join(' · '));
export async function sec(etiket: string, deger: string, kap: Kap = screen) {
  const dugme = await secimDugmesiBekle(etiket, kap);
  const liste = listesi(dugme);
  const satir = await waitFor(() => {
    const bulunan = liste.querySelector(`[data-deger="${deger}"]`);
    if (!bulunan) throw new Error(`${etiket}: ${deger} yok`);
    return bulunan as HTMLElement;
  });
  fireEvent.click(satir);
}

// Malzeme verme formunun son durağı: işe verirken yer ayrıca sorulmaz, operasyonun istasyonu yolda yazar.
export const sonDurak = (): string => within(screen.getByRole('list', { name: 'Nerede' })).getAllByRole('listitem').at(-1)!.textContent ?? '';

// Kontrol kutusu (4843): Al, Gönder ve İste düğmeleri önce ne, kaç, nereden nereye gösterir; yazma bu kutunun onayıyla başlar.
export const kontrolKutusu = async (): Promise<HTMLElement> => (await screen.findByRole('list', { name: 'Kontrol et' })).closest<HTMLElement>('[role="dialog"]')!;
export const kontrolSatirlari = (kutu: HTMLElement): (string | null)[][] => within(kutu).getAllByRole('listitem').map((li) =>
  ['.tc-stok-kontrol-ne strong', '.tc-stok-kontrol-ne small', '.tc-stok-kontrol-kac', '.tc-stok-kontrol-yer'].map((c) => li.querySelector(c)?.textContent?.replace(' , gideceği yer ', ' → ') ?? null));
export async function onayla(dugme?: string | RegExp) {
  const kutu = await kontrolKutusu();
  fireEvent.click(dugme === undefined ? within(kutu).getAllByRole('button').at(-1)! : within(kutu).getByRole('button', { name: dugme }));
}
// İş iş liste (4843): kapalı bölüm ve satırlar açılır; büyük kartlar satırın içindedir.
export async function isleriAc(ad: string): Promise<HTMLElement> {
  const bolge = await screen.findByRole('region', { name: ad });
  for (const s of ['.tc-mi-kapali', '.tc-mi-ac[aria-expanded="false"]']) for (const d of bolge.querySelectorAll<HTMLElement>(s)) fireEvent.click(d);
  return bolge;
}
export const kartlari = (bolge: HTMLElement): HTMLElement[] => [...bolge.querySelectorAll<HTMLElement>('.tc-mi-kartlar > li.tc-stok-kart')];
export function kartiBul(bolge: HTMLElement, metin: string): HTMLElement {
  const bulunan = kartlari(bolge).filter((k) => k.querySelector('.tc-stok-kart-ad')?.textContent?.includes(metin));
  if (bulunan.length !== 1) throw new Error(`"${metin}" kartı ${String(bulunan.length)} tane`);
  return bulunan[0]!;
}
