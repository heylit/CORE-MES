import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { KayitIzi } from '#paylasilan/kayit-izi.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { Gorev, GorevlerimCevabi, ProjeYonetimiCevabi, SablonListesiCevabi, StatuListesiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { GorevSablonlari } from './GorevSablonlari.tsx';
import { KilometreTaslari } from './KilometreTaslari.tsx';
import { ProjeGorevleri } from './ProjeGorevleri.tsx';
import { ProjeGorevlerim } from './ProjeGorevlerim.tsx';
import { StatuListesi } from './StatuListesi.tsx';

const iz: KayitIzi = {
  acan: { ad: 'Örnek Açan', zaman: '2026-12-20T07:00:00.000Z' }, duzenleyen: { ad: 'Örnek Düzenleyen', zaman: '2026-12-23T10:00:00.000Z' },
};
const gorev: Gorev = {
  id: 7, kilometreTasiId: null, ad: 'ORN görev', aciklama: null, sorumluKisiId: null, sorumluAd: null,
  planBaslangic: '2026-10-01', planBitis: '2026-10-10', gercekBaslangic: null, gercekBitis: null, ilerleme: 0, durum: 'yapilacak',
  oncekiGorevId: null, asama: null, yapanRolId: null, yapanRolAd: null, kontrolKisiId: null, kontrolKisiAd: null, kontrolRolId: null,
  kontrolRolAd: null, yedekKontrolKisiId: null, yedekKontrolKisiAd: null, yedekKontrolRolId: null, yedekKontrolRolAd: null, onaylandi: false,
  hazirlikMaddesi: null, pfmeaMalzemeNo: null, kanitZorunlu: false, kabulSon: null, apqpTeslimat: null, kanitNo: null, kanitRev: null, riskNotu: null,
  adimToplam: 0, adimYapilan: 0, surum: 1, iz,
};
const yonetim: ProjeYonetimiCevabi = {
  statu: null, statuGecmisi: [], ilerleme: null, statuler: [], serbestStatu: false, gizliGorevVar: false, gorevler: [gorev],
  kilometreTaslari: [{ id: 1, ad: 'ORN taş', sira: 1, tabanTarih: '2026-12-20', gercekTarih: null, etkin: true, surum: 1, tabanGecmisi: [], iz }],
};
const kullanici: Kullanici = { id: 4, ad: 'Deneme', islemler: ['projeler.oku', 'projeler.sablon-yaz', 'sayfa.proje-gorevlerim', 'projeler.gorev-isle'] };
const cevaplar: Record<string, unknown> = {
  '/oturum': { kullanici } satisfies OturumCevabi,
  '/projeler/statuler': { statuler: [{ id: 1, ad: 'ORN statü', ton: 'bilgi', sira: 1, etkin: true, surum: 1, iz }], serbestStatu: false, ayarSurum: 1 } satisfies StatuListesiCevabi,
  '/projeler/sablonlar/liste': {
    sablonlar: [{ id: 1, ad: 'ORN şablon', varsayilan: false, etkin: true, guncelleme: null, surum: 1, kalemler: [], iz }], apqpSatirlari: [],
  } satisfies SablonListesiCevabi,
  '/projeler/gorevlerim/liste': { gorevler: [{
    ...gorev, tur: 'bana', projeId: 1, projeKod: 'ORN.1', projeAd: 'ORN proje', kademe: null,
    izinler: { ustlenebilir: false, baslayabilir: true, bitirebilir: false, onaylayabilir: false, geriCevirebilir: false },
  }] } satisfies GorevlerimCevabi,
};

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const cevap = cevaplar[adres.replace('/api', '')];
    return new Response(JSON.stringify(cevap ?? {}), { status: cevap === undefined ? 404 : 200 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function ac(ekran: ReactElement): void {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={istemci}><BildirimSaglayici>{ekran}</BildirimSaglayici></QueryClientProvider></MemoryRouter>);
}

it.each<[string, ReactElement]>([
  ['Statü listesi', <StatuListesi />],
  ['Görev şablonları', <GorevSablonlari />],
  ['Projenin kilometre taşları', <KilometreTaslari projeId={1} yonetim={yonetim} acik />],
  ['Projenin görevleri', <ProjeGorevleri projeId={1} yonetim={yonetim} acik emirleriGorur={false} />],
  ['Görevlerim', <ProjeGorevlerim />],
])('%s: kaydı açan ve son düzenleyen aynı sütunda', async (etiket, ekran) => {
  ac(ekran);
  const tablo = within(await screen.findByRole('table', { name: etiket }));
  expect(await tablo.findByText('Örnek Açan')).toBeTruthy();
  expect(tablo.getByText('Örnek Düzenleyen')).toBeTruthy();
  expect(tablo.getByRole('columnheader', { name: /Açan \/ düzenleyen/ })).toBeTruthy();
});

it.each<[string, ReactElement]>([
  ['Projenin kilometre taşları', <KilometreTaslari projeId={1} yonetim={yonetim} acik />],
  ['Görevlerim', <ProjeGorevlerim />],
])('%s: geniş ekranda karta dönmez, yana kayar; tablet ve telefonda kart kalır', async (etiket, ekran) => {
  const kayar = async () => (await screen.findByRole('table', { name: etiket })).closest('.tc-tablo-kap')?.hasAttribute('data-kaydir');
  ac(ekran);
  expect(await kayar()).toBe(true);
  cleanup();
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
  ac(ekran);
  expect(await kayar()).toBe(false);
});
