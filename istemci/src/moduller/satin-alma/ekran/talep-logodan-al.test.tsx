import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LogodanTalepAlmaCevabi, LogodanTalepKaydi } from '#paylasilan/sozlesme/logo.ts';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import { api, ApiHatasi } from '../../../ortak/veri/api.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
import { S, V, bump } from '../merkez/store.ts';
import { TalepAlmaPaneli } from './TalepLogodanAl.tsx';
import { TaleplerimSayfasi } from '../talep/TaleplerimSayfasi.tsx';

// 4268 (karar a) + 4291 (karar a), 4414 tek sayfa: Talepler'de tek "Logo'da ara" penceresi; alabilen pencerede durum, satırın yanında Al ve toplu alma görür.
// Sunucu cevapları sahte (ORN-); alma her fiş için ayrı komut, ardından arama yeniden okunur.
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
  return render(<QueryClientProvider client={istemci}><MemoryRouter><BildirimSaglayici>{ic}</BildirimSaglayici></MemoryRouter></QueryClientProvider>);
}
const panel = (islemler: string[]) => ciz(<TalepAlmaPaneli aranan="ORN-TF" />, islemler);

beforeEach(() => {
  document.body.innerHTML = '<main id="main"></main>';
  S.requests = {}; S.materials = {}; S.suppliers = {}; S.settings = { ...DEFAULT_SETTINGS };
  V.status = 'all'; V.view = 'list'; V.sort = ''; V.dir = 1; V.prio = ''; V.dept = ''; V.q = ''; V.page = 'requests'; V.id = null; V.tab = null;
  bump();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('4268/4291 Talepler > Logo\'da ara ve al', () => {
  it('tek düğme: başlıkta yalnız "Logo\'da ara"; alabilene pencerede alma araması, okuyana belge araması', async () => {
    const get = vi.spyOn(api, 'get').mockImplementation(async (yol: string) => (yol === '/logo/belge-arama-durumu'
      ? { acik: true, neden: null }
      : yol.startsWith('/logo/talep-alma') ? ARAMA
        // 4419 S3: Talepler başlığındaki Logo senkronu düğmesi (4434) kendi ucunu sorar.
        : yol.startsWith('/logo/ayna') ? { durum: 'kapali', sonTur: null, acanKisi: null, durduNedeni: null, bugunAlinan: 0, alinamayanlar: [], sonAlinanlar: [] }
          : { durum: 'tamam', ileti: null, fiyatGorunur: false, belgeler: [] }) as never);
    const pencereAra = async () => {
      fireEvent.click(await screen.findByRole('button', { name: "Logo'da ara" }));
      const p = await screen.findByRole('dialog');
      fireEvent.change(within(p).getByLabelText('Aranan'), { target: { value: 'ORN-TF' } });
      fireEvent.click(within(p).getByRole('button', { name: 'Ara' }));
      return p;
    };
    ciz(<TaleplerimSayfasi />, ['satin-alma.oku', 'satin-alma.yaz']);
    expect(screen.queryByRole('button', { name: "Logo'dan al" })).toBeNull();
    const p = await pencereAra();
    expect(await within(p).findByRole('tab', { name: /Alınabilir/ })).toBeTruthy();
    expect(get).toHaveBeenCalledWith('/logo/talep-alma?q=ORN-TF');
    expect(get).not.toHaveBeenCalledWith(expect.stringMatching(/^\/logo\/belge-ara\?/));
    cleanup();
    get.mockClear();
    ciz(<TaleplerimSayfasi />, ['satin-alma.oku']);
    const p2 = await pencereAra();
    await waitFor(() => expect(get).toHaveBeenCalledWith(expect.stringMatching(/^\/logo\/belge-ara\?tur=talep&q=ORN-TF/)));
    expect(get).not.toHaveBeenCalledWith(expect.stringMatching(/^\/logo\/talep-alma/));
    expect(within(p2).queryByRole('button', { name: 'Al' })).toBeNull();
  });

  it('satırdaki Al yalnız o fişi alır; satır "Alındı" olur, seçimden ve sayaçtan düşer, öteki seçim kalır', async () => {
    vi.spyOn(api, 'get').mockImplementation(async () => ARAMA as never);
    const post = vi.spyOn(api, 'post').mockImplementation(async () => ({ talepId: 't1', talepNo: 'ST-2026-058', kalemSayisi: 1 }) as never);
    panel(['satin-alma.oku', 'satin-alma.yaz']);
    await screen.findByRole('tab', { name: /Alınabilir/ });
    expect(screen.getByRole('button', { name: /Seçilenleri al \(2\)/ })).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Al' })[0]!);
    await screen.findByText('Alma sonucu');
    expect(post.mock.calls.map((c) => c[1])).toEqual([{ logoKayitNo: 1 }]);
    expect(await screen.findByText('Alındı')).toBeTruthy();
    expect((screen.getByRole('checkbox', { name: 'ORN-TF-2 seç' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('checkbox', { name: 'ORN-TF-1 seç' }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByRole('button', { name: /Seçilenleri al \(1\)/ })).toBeTruthy();
  });

  it('boş sekmede toplu alma çubuğu çizilmez', async () => {
    vi.spyOn(api, 'get').mockImplementation(async () => ({ ...ARAMA, kayitlar: ARAMA.kayitlar.filter((k) => k.durum !== 'alinabilir') }) as never);
    panel(['satin-alma.oku', 'satin-alma.yaz']);
    await screen.findByRole('tab', { name: /Alınabilir/ });
    expect(screen.queryByRole('button', { name: /Seçilenleri al/ })).toBeNull();
  });

  it('satırdaki Al yalnız Alınabilir sekmesinde; Eksikli ve CORE\'da sekmelerinde yok', async () => {
    vi.spyOn(api, 'get').mockImplementation(async () => ARAMA as never);
    panel(['satin-alma.oku', 'satin-alma.yaz']);
    await screen.findByRole('tab', { name: /Alınabilir/ });
    expect(screen.getAllByRole('button', { name: 'Al' }).length).toBeGreaterThan(0);
    for (const ad of [/Eksikli/, /CORE'da/]) {
      fireEvent.click(screen.getByRole('tab', { name: ad }));
      expect(screen.queryByRole('button', { name: 'Al' })).toBeNull();
    }
  });

  it('yetkisiz kişi aramaz, nedeni görür', () => {
    const get = vi.spyOn(api, 'get');
    panel(['satin-alma.oku', 'satin-alma.talep-ac']);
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
    panel(['satin-alma.oku', 'satin-alma.yaz']);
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
    panel(['satin-alma.oku', 'satin-alma.yaz']);
    fireEvent.click(await screen.findByRole('tab', { name: /Eksikli/ }));
    expect((await screen.findByRole('link', { name: 'Logo geçişini aç' })).getAttribute('href')).toBe('/logo-gecisi');
    cleanup();
    cevap = { durum: 'kapali', ileti: 'ORN okuma kapalı.', kayitlar: [] };
    panel(['satin-alma.oku', 'satin-alma.yaz']);
    expect((await screen.findByRole('alert')).textContent).toBe('ORN okuma kapalı.');
  });
});
