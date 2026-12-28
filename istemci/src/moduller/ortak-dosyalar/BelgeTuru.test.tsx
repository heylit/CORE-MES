import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type * as CizimDisari from '../belge-merkezi/disari.ts';
import type { BelgeTurleriCevabi, DosyalarCevabi, Klasor, KlasorlerCevabi, OrtakDosya } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import { acikFormSinavi, cakismaSunucusu } from '../../ortak/veri/cakisma-test-ortak.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { BelgeTurleriAyari } from './BelgeTurleriAyari.tsx';
import { OrtakDosyalar } from './OrtakDosyalar.tsx';

// 4179 a: belge türü ve ayrıntı alanları; tablo, yükleme penceresi, dosya paneli ve yönetici tanımları.
vi.mock('../belge-merkezi/disari.ts', async () => {
  const { AyniDosyaPenceresi } = await vi.importActual<typeof CizimDisari>('../belge-merkezi/disari.ts');
  return {
    DosyaHatasi: class extends Error {}, AyniDosyaPenceresi,
    dosyaYukle: vi.fn(async () => 'a'.repeat(64)), sha256: vi.fn(async () => 'a'.repeat(64)),
    ayniDosyaYerleri: vi.fn(async () => []), ikiliOku: vi.fn(async () => new Uint8Array([1])),
  };
});

const TANIM: BelgeTurleriCevabi = {
  alanlar: [
    { id: 1, ad: 'Parça', tur: 'kayit', kayitTuru: 'malzeme', secenekler: [], etkin: true, surum: 1 },
    { id: 2, ad: 'DWG no', tur: 'metin', kayitTuru: null, secenekler: [], etkin: true, surum: 1 },
    { id: 3, ad: 'Revizyon', tur: 'metin', kayitTuru: null, secenekler: [], etkin: true, surum: 1 },
  ],
  turler: [
    { id: 1, ad: 'Müşteri teknik resim', etkin: true, surum: 1, alanlar: [{ alanId: 1, zorunlu: true }, { alanId: 2, zorunlu: false }, { alanId: 3, zorunlu: true }] },
    { id: 2, ad: 'Müşteri STEP', etkin: true, surum: 1, alanlar: [{ alanId: 1, zorunlu: true }] },
  ],
};

const KLASOR: Klasor = { id: 1, ustId: null, ad: 'Ortak', ozelYetki: false, duzey: 'ekler', dosyaSayisi: 2, surum: 1, kaynak: null };
const dosya = (d: Partial<OrtakDosya> & { id: number; ad: string }): OrtakDosya => ({
  klasorId: 1, klasorYolu: ['Ortak'], surumSirasi: 1, boyut: 1000, yukleyenAd: 'Kişi A', zaman: '2026-12-01T08:00:00Z', arsiv: false, surum: 1,
  firma: null, proje: null, silmeIstegi: null, belgeTuru: null, bilgiler: [], ...d,
});
const TURLU = dosya({
  id: 7, ad: 'ORN-flans.pdf', belgeTuru: { id: 1, ad: 'Müşteri teknik resim' },
  bilgiler: [
    { alanId: 1, metin: null, kayit: { tur: 'malzeme', anahtar: '12', baslik: 'ORN-P-1042', aciklama: 'ORN Flanş', yol: '/malzemeler/12' } },
    { alanId: 3, metin: 'B', kayit: null },
  ],
});
const TURSUZ = dosya({ id: 8, ad: 'ORN-not.txt' });

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Cagri { yol: string; yontem: string; govde: unknown }

function sunucuKur(dosyalar: OrtakDosya[] = [TURLU, TURSUZ]) {
  const cagrilar: Cagri[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    cagrilar.push({ yol, yontem, govde: typeof secenek?.body === 'string' ? JSON.parse(secenek.body) : undefined });
    if (yol === '/ortak-dosyalar/belge-turleri') return json(200, TANIM);
    if (yol === '/ortak-dosyalar/klasorler' && yontem === 'GET') return json(200, { klasorler: [KLASOR], yonetici: false, arsivSayisi: 0 } satisfies KlasorlerCevabi);
    if (yol === '/ortak-dosyalar/klasorler/1/dosyalar') {
      return json(200, { klasor: KLASOR, altKlasorler: [], dosyalar, adOnerisi: null, kayitSecimi: null } as unknown as DosyalarCevabi);
    }
    if (yol.endsWith('/yukle') || yol.endsWith('/bilgi')) return json(200, TURLU);
    if (yol.startsWith('/ortak-dosyalar/ayarlar/')) return json(200, TANIM);
    if (yol.endsWith('/surumler')) return json(200, { surumler: [] });
    return json(404, { kod: 'BULUNAMADI', mesaj: yol });
  }));
  return cagrilar;
}

function sar(icerik: React.ReactNode) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici><MemoryRouter initialEntries={['/ortak-dosyalar?klasor=1']}>{icerik}</MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Ortak Dosyalar belge türü (4179 a)', () => {
  it('tabloda Tür ve dolu alan sütunları çıkar, boş alan sütunu çizilmez; bağlı kayıt kaydın sayfasına gider', async () => {
    sunucuKur();
    sar(<OrtakDosyalar gorunum="klasorler" />);
    const tablo = await screen.findByRole('table', { name: 'Dosyalar' });
    await within(tablo).findByRole('columnheader', { name: /^Tür/ });
    expect(within(tablo).getByRole('columnheader', { name: /^Parça/ })).toBeTruthy();
    expect(within(tablo).getByRole('columnheader', { name: /^Revizyon/ })).toBeTruthy();
    expect(within(tablo).queryByRole('columnheader', { name: /^DWG no/ })).toBeNull();
    expect(within(tablo).getByText('Müşteri teknik resim')).toBeTruthy();
    expect(within(tablo).getByRole('link', { name: /ORN-P-1042/ }).getAttribute('href')).toBe('/malzemeler/12');
  });

  it('Belge türü süzgeci: Türsüz yalnız türü verilmemiş dosyayı, tür yalnız o türdekini gösterir', async () => {
    sunucuKur();
    sar(<OrtakDosyalar gorunum="klasorler" />);
    const tablo = await screen.findByRole('table', { name: 'Dosyalar' });
    await within(tablo).findByText('ORN-flans.pdf');
    const suzgec = screen.getByRole('group', { name: 'Belge türü' });
    fireEvent.click(within(suzgec).getByRole('button', { name: 'Türsüz' }));
    await waitFor(() => expect(within(tablo).queryByText('ORN-flans.pdf')).toBeNull());
    expect(within(tablo).getByText('ORN-not.txt')).toBeTruthy();
    fireEvent.click(within(suzgec).getByRole('button', { name: 'Müşteri teknik resim' }));
    await within(tablo).findByText('ORN-flans.pdf');
    expect(within(tablo).queryByText('ORN-not.txt')).toBeNull();
  });

  it('yüklemede tür seçilince zorunlu alanlar dolmadan Yükle kapalı; dolunca bilgiyle tek yükleme gider', async () => {
    const cagrilar = sunucuKur([]);
    sar(<OrtakDosyalar gorunum="klasorler" />);
    await screen.findByRole('button', { name: /Dosya yükle/ });
    const f = Object.assign(new File(['x'], 'ORN-resim.pdf'), { arrayBuffer: async () => new ArrayBuffer(1) });
    fireEvent.change(document.querySelector('input[type="file"][multiple]') as HTMLInputElement, { target: { files: [f] } });
    const pencere = await screen.findByRole('dialog');
    const tur = await within(pencere).findByRole('combobox', { name: 'Belge türü' });
    fireEvent.change(tur, { target: { value: '1' } });
    const yukle = within(pencere).getByRole('button', { name: /^Yükle$/ });
    expect((yukle as HTMLButtonElement).disabled).toBe(true);
    expect(within(pencere).getByText('Zorunlu: Parça, Revizyon')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kayıt yoksa elle yaz' }));
    fireEvent.change(within(pencere).getByRole('textbox', { name: 'Parça' }), { target: { value: ' ORN-P-77 ' } });
    fireEvent.change(within(pencere).getByRole('textbox', { name: 'Revizyon' }), { target: { value: 'A' } });
    expect((yukle as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(yukle);
    await waitFor(() => expect(cagrilar.filter((c) => c.yol.endsWith('/yukle'))).toHaveLength(1));
    expect(cagrilar.find((c) => c.yol.endsWith('/yukle'))?.govde).toEqual({
      ad: 'ORN-resim.pdf', ozet: 'a'.repeat(64), bilgi: { belgeTuruId: 1, degerler: [{ alanId: 1, metin: 'ORN-P-77' }, { alanId: 3, metin: 'A' }] },
    });
  });

  it('türsüz yüklemede gövdeye bilgi yazılmaz', async () => {
    const cagrilar = sunucuKur([]);
    sar(<OrtakDosyalar gorunum="klasorler" />);
    await screen.findByRole('button', { name: /Dosya yükle/ });
    const f = Object.assign(new File(['x'], 'ORN-a.pdf'), { arrayBuffer: async () => new ArrayBuffer(1) });
    fireEvent.change(document.querySelector('input[type="file"][multiple]') as HTMLInputElement, { target: { files: [f] } });
    const pencere = await screen.findByRole('dialog');
    await within(pencere).findByRole('combobox', { name: 'Belge türü' });
    fireEvent.click(within(pencere).getByRole('button', { name: /^Yükle$/ }));
    await waitFor(() => expect(cagrilar.filter((c) => c.yol.endsWith('/yukle'))).toHaveLength(1));
    expect(cagrilar.find((c) => c.yol.endsWith('/yukle'))?.govde).toEqual({ ad: 'ORN-a.pdf', ozet: 'a'.repeat(64) });
  });

  it('dosya panelinde tür ve alanlar görünür; Bilgileri düzenle sürümle kaydeder, bağlı kayıt anahtarıyla gider', async () => {
    const cagrilar = sunucuKur();
    sar(<OrtakDosyalar gorunum="klasorler" />);
    fireEvent.click(await screen.findByText('ORN-flans.pdf'));
    const panel = await screen.findByRole('complementary', { name: 'ORN-flans.pdf önizleme' });
    const bilgi = within(panel).getByRole('region', { name: 'Belge bilgileri' });
    expect(within(bilgi).getByText('Müşteri teknik resim')).toBeTruthy();
    expect(within(bilgi).getByRole('link', { name: /ORN-P-1042/ }).getAttribute('href')).toBe('/malzemeler/12');
    fireEvent.click(within(bilgi).getByRole('button', { name: /Bilgileri düzenle/ }));
    const pencere = await screen.findByRole('dialog', { name: /Belge bilgileri/ });
    fireEvent.change(within(pencere).getByRole('textbox', { name: 'Revizyon' }), { target: { value: 'C' } });
    fireEvent.click(within(pencere).getByRole('button', { name: /Kaydet/ }));
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/ortak-dosyalar/klasorler/1/dosyalar/7/bilgi')).toBe(true));
    expect(cagrilar.find((c) => c.yol.endsWith('/bilgi'))?.govde).toEqual({
      surum: 1, bilgi: { belgeTuruId: 1, degerler: [{ alanId: 1, kayit: { anahtar: 'malzeme#12', baslik: 'ORN-P-1042' } }, { alanId: 3, metin: 'C' }] },
    });
  });

  it('Ayarlar: yönetici tür açar; işaretlenen alanlar sırayla ve zorunluluğuyla gider', async () => {
    const cagrilar = sunucuKur();
    sar(<BelgeTurleriAyari />);
    fireEvent.click(await screen.findByRole('button', { name: /Tür ekle/ }));
    const pencere = await screen.findByRole('dialog', { name: 'Belge türü ekle' });
    fireEvent.change(within(pencere).getByRole('textbox', { name: 'Tür adı' }), { target: { value: ' ORN Kalite raporu ' } });
    fireEvent.click(within(pencere).getByRole('checkbox', { name: 'Revizyon' }));
    fireEvent.click(within(pencere).getByRole('checkbox', { name: 'Parça' }));
    fireEvent.click(within(pencere).getByRole('checkbox', { name: 'Parça zorunlu' }));
    fireEvent.click(within(pencere).getByRole('button', { name: /Kaydet/ }));
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/ortak-dosyalar/ayarlar/belge-turleri' && c.yontem === 'POST')).toBe(true));
    expect(cagrilar.find((c) => c.yol === '/ortak-dosyalar/ayarlar/belge-turleri')?.govde).toEqual({
      ad: 'ORN Kalite raporu', etkin: true, alanlar: [{ alanId: 3, zorunlu: false }, { alanId: 1, zorunlu: true }],
    });
  });
});

acikFormSinavi('Belge bilgileri penceresi', {
  ac: async () => {
    sunucuKur();
    const yeni = { ...TURLU, bilgiler: [...TURLU.bilgiler, { alanId: 2, metin: 'ORN-DWG-9', kayit: null }], surum: 2 };
    const d = cakismaSunucusu({
      oku: (y) => y === '/ortak-dosyalar/klasorler/1/dosyalar', yeni: { klasor: KLASOR, altKlasorler: [], dosyalar: [yeni, TURSUZ], adOnerisi: null, kayitSecimi: null }, yaz: /\/bilgi$/, yeniSurum: 2,
    });
    sar(<OrtakDosyalar gorunum="klasorler" />);
    fireEvent.click(within(await screen.findByRole('table', { name: 'Dosyalar' })).getByText('ORN-flans.pdf'));
    fireEvent.click(await screen.findByRole('button', { name: 'Bilgileri düzenle' }));
    await screen.findByRole('textbox', { name: 'Revizyon' });
    return d;
  },
  yaz: () => { fireEvent.change(within(screen.getByRole('dialog')).getByLabelText(/^Revizyon/), { target: { value: 'C' } }); },
  kaydet: () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Kaydet' })); },
  gorur: () => { expect(within(screen.getByRole('dialog')).getByLabelText<HTMLInputElement>(/^DWG no/).value).toBe('ORN-DWG-9'); },
});
