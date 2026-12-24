import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { AparatKapasitesi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { AparatKapasitesiBolumu } from './Kapasite.tsx';

// 4107: aparat kapasitesi ve kesinti takvimi Takımhane > Aparat'ta. Kayıt İstasyonlar'ın aparat kapasitesi uçlarıyla okunur ve yazılır.
// Veriler uydurmadır (ORN-).
const KAYNAK: AparatKapasitesi = {
  id: 7, aparatKartiId: 11, istasyonId: null, adet: 2, tur: 'aparat', kisit: 'sert', omur: null, omurBirimi: null, degisimDk: null,
  kesintiler: [{ id: 1, neden: 'bakim', baslangic: '2099-01-05T08:00:00.000Z', bitis: '2099-01-05T11:00:00.000Z', adet: 1, aciklama: null }],
  degistiren: { id: 1, ad: null }, degisme: '2026-11-13T08:00:00.000Z', surum: 3,
};
const TAKIM: AparatKapasitesi = { ...KAYNAK, id: 8, aparatKartiId: 12, tur: 'ozel_takim', istasyonId: 31, adet: 1, omur: 600, omurBirimi: 'dk', degisimDk: 20, kesintiler: [], surum: 1 };
const OKUR = ['sayfa.takimhane', 'sayfa.istasyonlar'];
const YAZAR = [...OKUR, 'istasyonlar.aparat-yaz'];

interface Istek { yontem: string; yol: string; govde: unknown }
const json = (govde: unknown) => new Response(JSON.stringify(govde), { status: 200, headers: { 'content-type': 'application/json' } });
const CEVAPLAR: Record<string, unknown> = {
  'GET /istasyonlar/aparat-kapasiteleri': { kapasiteler: [KAYNAK, TAKIM] },
  'GET /istasyonlar': { istasyonlar: [{ id: 31, kod: 'ORN-TZ1', ad: 'ORN Tezgah 1', isMerkeziId: 1, tip: 'cnc', aktif: true }] },
  'GET /rota/aparat-kullanimi': { kullanim: [{ malzemeId: 11, adim: 3 }] },
  'GET /plan/takim-omurleri': { takimlar: [{ kapasiteId: 8, kalan: 120 }] },
  'GET /takimhane/takimlar': { takimlar: [] },
  'GET /takimhane/aparat': {
    konumlar: { raf: 2, tezgah: null, kisi: null, bekler: null, bileme: null, ara: null }, bekleyenIade: 0, karsilastirma: [],
    satirlar: [{ kartKimlik: 11, kod: 'ORN-APR-011', ad: 'ORN Fikstür', konumlar: { raf: 2, tezgah: null, kisi: null, bekler: null, bileme: null, ara: null }, toplam: 2, ayrilan: 0, serbest: 2, bekleyenIade: 0, rafKodu: null }],
  },
  'POST /istasyonlar/aparat-kapasiteleri/7/guncelle': KAYNAK,
};

function kur(islemler: string[]): Istek[] {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yontem = secenek?.method ?? 'GET';
    const yol = adres.replace(/^\/api/, '').split('?')[0]!;
    istekler.push({ yontem, yol, govde: secenek?.body ? JSON.parse(String(secenek.body)) as unknown : null });
    const cevap = CEVAPLAR[`${yontem} ${yol}`];
    return cevap === undefined ? new Response('{}', { status: 404 }) : json(cevap);
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(ortakAnahtarlar.oturum, { id: 1, ad: 'ORN Kişi', islemler });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><AparatKapasitesiBolumu /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return istekler;
}
function genisEkran(genis: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: genis, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
}
const yazmalar = (l: readonly Istek[]) => l.filter((i) => i.yontem !== 'GET');
beforeEach(() => { genisEkran(true); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Aparat kapasitesi (4107)', () => {
  it('liste: kart, tür, adet, nerede, takvim, kısıt, ömür ve kullanan adım; kesinti takvimi ayrı tabloda', async () => {
    kur(YAZAR);
    const tablo = await screen.findByRole('table', { name: 'Aparat kapasitesi' });
    await waitFor(() => expect(within(tablo).getAllByRole('row')[1]!.textContent).toMatch(/ORN-APR-011.*ORN Fikstür.*Aparat.*Ortak.*Bakım · .*Sert.*3/));
    expect((within(tablo).getByRole('textbox', { name: 'ORN-APR-011 adet' }) as HTMLInputElement).value).toBe('2');
    await waitFor(() => expect(within(tablo).getAllByRole('row')[2]!.textContent).toMatch(/Kart 12.*Özel takım.*ORN-TZ1.*Açık.*600 dk · kalan 120/));
    expect(screen.getByRole('table', { name: 'Kesinti takvimi' }).textContent).toMatch(/ORN-APR-011.*Bakım/);
    expect(screen.getByText(/“İzle”: plan sınırlamaz, aşımı uyarır/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Kaynak ekle' })).toBeTruthy();
  });

  it('adet satırda yazılır; satırı açmaz; öteki alanlar okunan kayıttaki gibi gider', async () => {
    const istekler = kur(YAZAR);
    const adet = await screen.findByRole('textbox', { name: 'ORN-APR-011 adet' });
    fireEvent.click(adet);
    expect(screen.queryByRole('dialog', { name: 'Aparat kapasitesi' })).toBeNull();
    fireEvent.change(adet, { target: { value: '3' } });
    fireEvent.blur(adet);
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]!.govde).toMatchObject({ surum: 3, adet: 3, kisit: 'sert', istasyonId: null, kesintiler: [{ neden: 'bakim', adet: 1 }] });
  });

  it('düzenleme satıra basınca panelde: kısıt İzle yapılır; gövde sürümle ve kesinti listesiyle gider', async () => {
    const istekler = kur(YAZAR);
    const tablo = await screen.findByRole('table', { name: 'Aparat kapasitesi' });
    fireEvent.click(within(tablo).getAllByRole('row')[1]!);
    const pencere = await screen.findByRole('dialog', { name: 'Aparat kapasitesi' });
    fireEvent.change(within(pencere).getByRole('combobox', { name: 'Kısıt' }), { target: { value: 'izle' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    const g = yazmalar(istekler)[0]!;
    expect(g.yol).toBe('/istasyonlar/aparat-kapasiteleri/7/guncelle');
    expect(g.govde).toMatchObject({ surum: 3, kisit: 'izle', adet: 2, istasyonId: null, tur: 'aparat', omur: null, kesintiler: [{ neden: 'bakim', adet: 1 }] });
  });

  it('telefonda kompakt listede düzenleme düğmesi paneli açar', async () => {
    genisEkran(false);
    kur(YAZAR);
    const liste = await screen.findByRole('list', { name: 'Aparat kapasitesi' });
    fireEvent.click(within(liste).getAllByRole('button', { name: 'Düzenle' })[0]!);
    expect(await screen.findByRole('dialog', { name: 'Aparat kapasitesi' })).toBeTruthy();
  });

  it('reddedilen: aparat yazma işlemi olmayan ekleme düğmesi ve form görmez; istasyon okuması yoksa liste istenmez', async () => {
    let istekler = kur(OKUR);
    const tablo = await screen.findByRole('table', { name: 'Aparat kapasitesi' });
    expect(screen.queryByRole('button', { name: 'Kaynak ekle' })).toBeNull();
    fireEvent.click(within(tablo).getAllByRole('row')[1]!);
    expect(screen.queryByRole('dialog', { name: 'Aparat kapasitesi' })).toBeNull();
    expect(within(tablo).queryAllByRole('textbox')).toEqual([]);
    expect(yazmalar(istekler)).toEqual([]);
    cleanup();
    istekler = kur(['sayfa.takimhane']);
    expect(await screen.findByText(/İstasyonlar okuma yetkisi gerekir/)).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/istasyonlar/aparat-kapasiteleri')).toBe(false);
  });
});
