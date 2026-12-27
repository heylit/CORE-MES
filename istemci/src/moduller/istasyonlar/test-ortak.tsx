import { ISTASYON_YAZMA_ISLEMLERI } from '#paylasilan/islemler.ts';
import { vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type {
  EkiplerCevabi, IptalOnizlemesiCevabi, IstasyonAcikIsleriCevabi, IstasyonKisileriCevabi, KisiSecenekleriCevabi,
  IsMerkezleriCevabi, IstasyonSecimiCevabi, IstasyonlarCevabi, MakineDurumlariCevabi, MakinelerCevabi, PlanAyarlariCevabi, YetkinliklerCevabi,
} from '#paylasilan/sozlesme/istasyonlar.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { rotalar } from './rotalar.tsx';

export const YONETICI: Kullanici = { id: 1, ad: 'Deneme Yönetici', islemler: ['sayfa.istasyonlar', ...ISTASYON_YAZMA_ISLEMLERI] };
export const OKUYUCU: Kullanici = { id: 2, ad: 'Deneme Okuyucu', islemler: ['sayfa.istasyonlar'] };

export const IS_MERKEZLERI = {
  isMerkezleri: [
    { id: 1, kod: 'TORNA', ad: 'Torna Hattı', aciklama: null, aktif: true, surum: 1 },
    { id: 2, kod: 'ESKI', ad: 'Eski Hat', aciklama: 'Kapatıldı', aktif: false, surum: 1 },
  ],
} satisfies IsMerkezleriCevabi;

export const ISTASYONLAR = {
  istasyonlar: [
    { id: 10, kod: 'T-01', ad: 'Torna Bir', isMerkeziId: 1, tip: 'talasli', aktif: true, surum: 1, sorumluKisiId: null, sorumluAd: null, kapasiteKaynagi: 'makine', uretimAlani: false, sayimKaynagi: 'terminal', elleGiris: false },
    { id: 11, kod: 'K-01', ad: 'Kalite Masası', isMerkeziId: 1, tip: 'kalite', aktif: false, surum: 1, sorumluKisiId: null, sorumluAd: null, kapasiteKaynagi: null, uretimAlani: false, sayimKaynagi: 'terminal', elleGiris: false },
  ],
} satisfies IstasyonlarCevabi;

export const MAKINELER = {
  makineler: [
    { id: 20, kod: 'M-01', ad: 'Deneme Tezgahı', tur: null, markaModel: null, seriNo: null, istasyonId: null, baglantiTuru: null, baglantiAdresi: null, aktif: true, surum: 1 },
    { id: 21, kod: 'M-02', ad: 'Arızalı Tezgah', tur: null, markaModel: 'Deneme Model', seriNo: null, istasyonId: 10, baglantiTuru: null, baglantiAdresi: null, aktif: true, surum: 1, uretimKaynagi: 'smartes', uretimElle: null },
  ],
} satisfies MakinelerCevabi;

export const SECIM = {
  gruplar: [
    { isMerkeziId: 1, isMerkeziKod: 'TORNA', isMerkeziAd: 'Torna Hattı', istasyonlar: [{ id: 10, kod: 'T-01', ad: 'Torna Bir', isMerkeziId: 1, tip: 'talasli', aktif: true }] },
  ],
} satisfies IstasyonSecimiCevabi;

export const KISI_SECENEKLERI = {
  kisiler: [
    { id: 5, ad: 'Deneme Usta', aktif: true },
    { id: 6, ad: 'Deneme Ayrılan', aktif: false },
  ],
} satisfies KisiSecenekleriCevabi;

export const ISTASYON_KISILERI = {
  kisiler: [
    { istasyonId: 10, kisiId: 5, kisiAd: 'Deneme Usta', yuzde: '40.00', baslangic: '2026-10-01', baslayacak: false },
    { istasyonId: 10, kisiId: 7, kisiAd: 'Deneme Yeni', yuzde: '20.00', baslangic: '2026-12-01', baslayacak: true },
  ],
} satisfies IstasyonKisileriCevabi;

export const PLAN_AYARLARI = {
  ayarlar: [{ istasyonId: 10, verimYuzde: '85.00', operatorIhtiyaci: '0.50', degistiren: { id: 1, ad: 'Deneme Planlamacı' }, degisme: '2026-10-01T07:30:00Z', surum: 2 }],
} satisfies PlanAyarlariCevabi;

export const MAKINE_DURUMLARI = {
  durumlar: [{ makineId: 21, durum: 'ariza', aciklama: 'Mil arızası', degistiren: { id: 1, ad: 'Deneme Bakımcı' }, degisme: '2026-10-02T08:00:00Z', surum: 3 }],
} satisfies MakineDurumlariCevabi;

export const YETKINLIKLER = {
  yetkinlikler: [{ kisiId: 5, istasyonIdleri: [10], ayrintilar: [{ istasyonId: 10, verenKisiId: 1, verilme: '2026-10-01T07:30:00Z', gecerlilikBitis: null, dayanak: null, gecerli: true, duzey: null, gozetimle: false, surum: 1 }], makineIdleri: [], enCok: null, ayar: [] }],
} satisfies YetkinliklerCevabi;

export const EKIPLER = {
  ekipler: [
    { id: 30, kod: 'EKIP-A', ad: 'Sabah Ekibi', istasyonId: 10, aktif: true, surum: 2, uyeSayisi: 3 },
    { id: 31, kod: 'EKIP-B', ad: 'Eski Ekip', istasyonId: null, aktif: false, surum: 1, uyeSayisi: 0 },
  ],
} satisfies EkiplerCevabi;

export interface Cagri { yontem: string; yol: string; govde: unknown }

// Ekranların ortak okumaları; özel sunucu kuran testler bilmediği yolu buraya bırakır.
export function ortakCevap(kullanici: Kullanici, yol: string, yontem: string): Response {
  const cevap = (govde: unknown) => new Response(JSON.stringify(govde), { status: 200 });
  if (yol === '/oturum') return cevap({ kullanici } satisfies OturumCevabi);
  if (yol.startsWith('/is-merkezleri')) return cevap(isMerkezleriCevabi(yol));
  if (yol === '/istasyonlar/secim') return cevap(SECIM);
  if (yol === '/kisi-secenekleri') return cevap(KISI_SECENEKLERI);
  if (yol.startsWith('/istasyon-kisileri')) return cevap(ISTASYON_KISILERI);
  if (yol.startsWith('/makine-kisileri') || yol.startsWith('/ekip-uyeleri')) return cevap({ kisiler: [] });
  if (yol === '/istasyon-plan-ayarlari') return cevap(PLAN_AYARLARI);
  if (yol === '/makine-durumlari') return cevap(MAKINE_DURUMLARI);
  if (yol === '/kisi-yetkinlikleri') return cevap(YETKINLIKLER);
  if (yol.startsWith('/atama-iptalleri')) return cevap({ satirlar: [] } satisfies IptalOnizlemesiCevabi);
  if (yol.startsWith('/ekipler') && yontem === 'GET') return cevap(EKIPLER);
  if (yol.startsWith('/istasyonlar/acik-isler')) return cevap({ toplam: 0, isler: [] } satisfies IstasyonAcikIsleriCevabi);
  if (yol.startsWith('/istasyonlar') && yontem === 'GET') return cevap(ISTASYONLAR);
  if (yol.startsWith('/makineler') && yontem === 'GET') return cevap(MAKINELER);
  if (yontem === 'POST') return cevap({});
  return new Response('{}', { status: 404 });
}

// Sunucu gibi: pasifler istenmedikçe pasif iş merkezi gelmez.
export const isMerkezleriCevabi = (yol: string): IsMerkezleriCevabi => ({
  isMerkezleri: IS_MERKEZLERI.isMerkezleri.filter((m) => m.aktif || yol.includes('pasifler=true')),
});

export function sunucuKur(kullanici: Kullanici, ek: Record<string, unknown> = {}): Cagri[] {
  const cagrilar: Cagri[] = [];
  const cevap = (govde: unknown) => new Response(JSON.stringify(govde), { status: 200 });
  vi.stubGlobal('fetch', vi.fn((adres: string, secenek: RequestInit = {}) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek.method ?? 'GET';
    cagrilar.push({ yontem, yol, govde: typeof secenek.body === 'string' ? JSON.parse(secenek.body) : undefined });
    if (yol in ek) return Promise.resolve(cevap(ek[yol]));
    return Promise.resolve(ortakCevap(kullanici, yol, yontem));
  }));
  return cagrilar;
}

// Son çizilen ekranın adresi: süzgeç, yönlendirme ve başka modüle geçiş buradan okunur.
let sonAdres = '';
export const adres = (): string => sonAdres;
function AdresYaz() {
  const { pathname, search } = useLocation();
  sonAdres = `${pathname}${search}`;
  return null;
}
export function goster(ekran: React.ReactElement, ilk = '/istasyonlar') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[ilk]}>
          <AdresYaz />
          <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={ekran} />)}</Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}

export const POSTLAR = (cagrilar: Cagri[]) => cagrilar.filter((c) => c.yontem === 'POST');
// Aranabilir seçici: düğme açar, seçenek tıklanır.
export const seciciSec = async (etiket: string, secenek: RegExp | string, kap: HTMLElement = document.body) => {
  fireEvent.click(within(kap).getByRole('button', { name: etiket }));
  // "Son kullanılanlar" aynı seçeneği ikinci kez gösterebilir; ikisi de aynı değeri seçer.
  fireEvent.click((await screen.findAllByRole('option', { name: secenek }))[0] as HTMLElement);
};
export const csvYakala = () => {
  let blob: Blob | undefined;
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: (b: Blob) => { blob = b; return 'blob:deneme'; }, revokeObjectURL: () => {} }));
  const indirme = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  return async () => {
    indirme.mockRestore();
    const baytlar = await new Promise<ArrayBuffer>((coz) => { const o = new FileReader(); o.onload = () => coz(o.result as ArrayBuffer); o.readAsArrayBuffer(blob as Blob); });
    return new TextDecoder('utf-8', { ignoreBOM: true }).decode(baytlar).split('\r\n');
  };
};
