import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LogodanTalepAlmaCevabi, LogodanTalepKaydi } from '#paylasilan/sozlesme/logo.ts';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import { api, ApiHatasi } from '../../../ortak/veri/api.ts';
import '../../../ortak/arayuz/index.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
import { S, V, bump } from '../merkez/store.ts';
import { TalepLogodanAl } from './TalepLogodanAl.tsx';
import { Talepler } from './Talepler.tsx';

// 4268 (karar a): Talepler > Logo'dan al. Sunucu cevapları sahte (ORN-); alma her fiş için ayrı komut, ardından arama yeniden okunur.
const satir = (ref: number, durum: LogodanTalepKaydi['satirlar'][number]['durum'], ek: Partial<LogodanTalepKaydi['satirlar'][number]> = {}) => ({
  logoKayitNo: ref, logoKodu: `ORN-M-${String(ref)}`, logoAdi: null, malzemeNo: durum === 'kart-yok' ? null : ref, malzemeKodu: `ORN-M-${String(ref)}`, malzemeAdi: 'ORN kart',
  miktar: '4', karsilanan: '0', kalan: '4', birim: 'ADET', durum, ...ek,
});
const kayit = (ref: number, durum: LogodanTalepKaydi['durum'], ek: Partial<LogodanTalepKaydi> = {}): LogodanTalepKaydi => ({
  logoKayitNo: ref, no: `ORN-TF-${String(ref)}`, tarih: '2026-12-04', projeKodu: null, proje: null, durum, core: null, eksikler: [], bilgiler: [],
  satirlar: [satir(ref * 10, 'eslesti')], ...ek,
});
const ARAMA: LogodanTalepAlmaCevabi = {
  durum: 'tamam', ileti: null,
  kayitlar: [
    kayit(1, 'alinabilir'), kayit(2, 'alinabilir'),
    kayit(3, 'eksikli', { eksikler: ['Malzeme ORN-M-30 CORE\'da yok. Önce Logo geçişinden alın.'], satirlar: [satir(30, 'kart-yok')] }),
    kayit(4, 'core', { core: { talepId: 'c4', no: 'ST-2026-004' } }),
  ],
};

function ciz(ic: React.ReactNode, islemler: string[]) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, { id: 1, ad: 'ORN Kişi', islemler });
  return render(<QueryClientProvider client={istemci}><MemoryRouter>{ic}</MemoryRouter></QueryClientProvider>);
}
const ara = () => {
  fireEvent.change(screen.getByLabelText('Talep fiş no, proje ya da malzeme kodu'), { target: { value: 'ORN-TF' } });
  fireEvent.click(screen.getByRole('button', { name: "Logo'da ara" }));
};

beforeEach(() => {
  document.body.innerHTML = '<main id="main"></main>';
  S.requests = {}; S.materials = {}; S.suppliers = {}; S.settings = { ...DEFAULT_SETTINGS };
  V.status = 'all'; V.view = 'list'; V.sort = ''; V.dir = 1; V.prio = ''; V.dept = ''; V.q = ''; V.page = 'requests'; V.id = null; V.tab = null;
  bump();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('4268 Talepler > Logo\'dan al', () => {
  it('düğme yalnız satın alma yazana ve Logo araması açıkken görünür', async () => {
    let acik = true;
    vi.spyOn(api, 'get').mockImplementation(async (yol: string) => (yol === '/logo/belge-arama-durumu' ? { acik, neden: null } : {}) as never);
    ciz(<Talepler />, ['satin-alma.oku', 'satin-alma.yaz']);
    expect(await screen.findByRole('button', { name: "Logo'dan al" })).toBeTruthy();
    cleanup();
    ciz(<Talepler />, ['satin-alma.oku']);
    await waitFor(() => expect(screen.queryByRole('button', { name: "Logo'dan al" })).toBeNull());
    cleanup();
    acik = false;
    ciz(<Talepler />, ['satin-alma.oku', 'satin-alma.yaz']);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/logo/belge-arama-durumu'));
    expect(screen.queryByRole('button', { name: "Logo'dan al" })).toBeNull();
  });

  it('yetkisiz kişi aramaz, nedeni görür', () => {
    const get = vi.spyOn(api, 'get');
    ciz(<TalepLogodanAl />, ['satin-alma.oku', 'satin-alma.talep-ac']);
    expect(screen.getByText(/satın alma talebi açma yetkisi gerekir/)).toBeTruthy();
    expect(get).not.toHaveBeenCalled();
  });

  it('sekmeler ve seçim: eksiksizler seçili; alma her fişe ayrı komut, alınamayan nedeniyle, sonra arama yeniden okunur', async () => {
    let alindi = false;
    const get = vi.spyOn(api, 'get').mockImplementation(async () => (alindi
      ? { ...ARAMA, kayitlar: ARAMA.kayitlar.map((k) => (k.logoKayitNo === 1 ? { ...k, durum: 'core', core: { talepId: 't1', no: 'ST-2026-058' } } : k)) }
      : ARAMA) as never);
    const post = vi.spyOn(api, 'post').mockImplementation(async (_yol: string, govde: unknown) => {
      if ((govde as { logoKayitNo: number }).logoKayitNo === 2) throw new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'ORN fiş değişmiş.' });
      alindi = true;
      return { talepId: 't1', talepNo: 'ST-2026-058', kalemSayisi: 1 } as never;
    });
    ciz(<TalepLogodanAl />, ['satin-alma.oku', 'satin-alma.yaz']);
    ara();
    expect(await screen.findByRole('tab', { name: /Alınabilir/ })).toBeTruthy();
    expect(get).toHaveBeenCalledWith('/logo/talep-alma?q=ORN-TF');
    expect((screen.getByRole('checkbox', { name: 'ORN-TF-1 seç' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('checkbox', { name: 'ORN-TF-2 seç' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Seçilenleri al \(2\)/ }));
    await screen.findByText('Alma sonucu');
    await waitFor(() => expect(document.querySelectorAll('.tc-sla-sonuc li')).toHaveLength(2));
    const kart = document.querySelector<HTMLElement>('.tc-sla-sonuc')!;
    await waitFor(() => expect(within(kart).getByRole('link', { name: 'Talebi aç' }).getAttribute('href')).toBe('/satin-alma/talepler?talep=t1'));
    expect(within(kart).getByText('ORN fiş değişmiş.')).toBeTruthy();
    expect(post.mock.calls.map((c) => [c[0], c[1]])).toEqual([['/logo/talep-alma/al', { logoKayitNo: 1 }], ['/logo/talep-alma/al', { logoKayitNo: 2 }]]);
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole('tab', { name: /CORE'da/ }).textContent).toContain('2'));
  });

  it('kart yok eksiği Logo geçişine götürür; Logo kapalıysa neden yazılır', async () => {
    let cevap: LogodanTalepAlmaCevabi = ARAMA;
    vi.spyOn(api, 'get').mockImplementation(async () => cevap as never);
    ciz(<TalepLogodanAl />, ['satin-alma.oku', 'satin-alma.yaz']);
    ara();
    fireEvent.click(await screen.findByRole('tab', { name: /Eksikli/ }));
    expect((await screen.findByRole('link', { name: 'Logo geçişini aç' })).getAttribute('href')).toBe('/logo-gecisi');
    cleanup();
    cevap = { durum: 'kapali', ileti: 'ORN okuma kapalı.', kayitlar: [] };
    ciz(<TalepLogodanAl />, ['satin-alma.oku', 'satin-alma.yaz']);
    ara();
    expect((await screen.findByRole('alert')).textContent).toBe('ORN okuma kapalı.');
  });
});
