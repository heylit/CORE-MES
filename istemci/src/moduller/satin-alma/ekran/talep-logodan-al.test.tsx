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
import { TalepAlmaPaneli, TalepOnizlemesi } from './TalepLogodanAl.tsx';
import { TaleplerimSayfasi } from '../talep/TaleplerimSayfasi.tsx';

// 4268 (karar a) + 4291 (karar a): Logo talep alma paneli (Logo'dan al sayfası); alabilen durum, satırın yanında Al ve toplu alma görür.
// 4515: Talepler başlığındaki "Logo'da ara" kalktı (talepler senkronla gelir, geçmiş talep "Logo'da eksik" sekmesinden alınır).
// Sunucu cevapları sahte (ORN-); alma her fiş için ayrı komut, ardından arama yeniden okunur.
const satir = (ref: number, durum: LogodanTalepKaydi['satirlar'][number]['durum'], ek: Partial<LogodanTalepKaydi['satirlar'][number]> = {}) => ({
  logoKayitNo: ref, logoKodu: `ORN-M-${String(ref)}`, logoAdi: null, malzemeNo: durum === 'kart-yok' ? null : ref, malzemeKodu: `ORN-M-${String(ref)}`, malzemeAdi: 'ORN kart',
  miktar: '4', karsilanan: '0', kalan: '4', birim: 'ADET', durum, satirTuru: 0, ...ek,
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
  it('4515: Talepler başlığında "Logo\'da ara" yok (talepler senkronla gelir); arama sorulmaz', async () => {
    const get = vi.spyOn(api, 'get').mockImplementation(async (yol: string) => (yol === '/logo/ayna/satin-alma-talebi/bekleyenler' ? { belgeler: [], eksikler: [], senkronOncesi: 0 } : yol.startsWith('/logo/ayna')
      ? { durum: 'kapali', sonTur: null, acanKisi: null, durduNedeni: null, bugunAlinan: 0, alinamayanlar: [], sonAlinanlar: [] }
      : { durum: 'tamam', ileti: null, fiyatGorunur: false, belgeler: [] }) as never);
    for (const islemler of [['satin-alma.oku', 'satin-alma.yaz'], ['satin-alma.oku']]) {
      ciz(<TaleplerimSayfasi />, islemler);
      await screen.findByRole('button', { name: /^Logo senkronu/ });
      expect(screen.queryByRole('button', { name: "Logo'da ara" })).toBeNull();
      cleanup();
    }
    expect(get).not.toHaveBeenCalledWith('/logo/belge-arama-durumu');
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

  // 4667: hizmet satırı "Hizmet" rozetiyle; türü okunmamış ve malzeme/hizmet olmayan satır kendi durumuyla.
  it('önizlemede satır türü: Hizmet rozeti, "Yardımcı güncellenmeli", tür numarası', () => {
    ciz(<TalepOnizlemesi k={kayit(5, 'eksikli', {
      eksikler: ['1. satırın Logo satır türü okunamadı; Logo yardımcısı güncellenmeli.'],
      satirlar: [satir(51, 'eslesti', { satirTuru: 4 }), satir(52, 'tur-okunamadi', { satirTuru: null }), satir(53, 'tur-disi', { satirTuru: 3, logoKodu: null })],
    })} />, ['satin-alma.oku', 'satin-alma.yaz']);
    const tablo = screen.getByRole('table', { name: 'ORN-TF-5 satırları' });
    const satirlar = within(tablo).getAllByRole('row').slice(1);
    expect(satirlar.map((r) => within(r).getAllByRole('cell')[0]!.textContent)).toEqual(['ORN-M-51 Hizmet', 'ORN-M-52', '— Tür 3']);
    expect(within(satirlar[1]!).getByText('Yardımcı güncellenmeli')).toBeTruthy();
    expect(within(satirlar[2]!).getByText('Malzeme ya da hizmet değil')).toBeTruthy();
  });
});
