import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { AyniDosyaYeri } from '#paylasilan/sozlesme/dosya.ts';
import type * as CizimDisari from '../belge-merkezi/disari.ts';
import type { DosyalarCevabi, GecmisCevabi, Klasor, KlasorlerCevabi, OrtakDosya, YetkiCevabi } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '../../ortak/veri/api.ts';
import { OrtakDosyalar, type Gorunum } from './OrtakDosyalar.tsx';

// Aynı dosya uyarısı (3468-1): yer listesi testte verilir, pencere gerçek bileşendir.
const { ayniDosyaYerleri, ikiliOku, dosyaYukle } = vi.hoisted(() => ({
  ayniDosyaYerleri: vi.fn(async (): Promise<AyniDosyaYeri[]> => []),
  ikiliOku: vi.fn(async (): Promise<Uint8Array> => new Uint8Array([37, 80, 68, 70])),
  dosyaYukle: vi.fn(async (_v: Uint8Array, ilerleme: (oran: number) => void) => { ilerleme(0.5); ilerleme(1); return 'a'.repeat(64); }),
}));
vi.mock('../belge-merkezi/disari.ts', async () => {
  const { AyniDosyaPenceresi } = await vi.importActual<typeof CizimDisari>('../belge-merkezi/disari.ts');
  return {
    DosyaHatasi: class extends Error {}, dosyaYukle, sha256: vi.fn(async () => 'a'.repeat(64)), ayniDosyaYerleri, AyniDosyaPenceresi, ikiliOku,
  };
});

const klasor = (k: Partial<Klasor> & { id: number; ad: string }): Klasor => ({ ustId: null, ozelYetki: false, duzey: 'gorur', dosyaSayisi: 0, surum: 1, kaynak: null, ...k });
const ORTAK = klasor({ id: 1, ad: 'Ortak', ozelYetki: true });
const DUYURU = klasor({ id: 2, ustId: 1, ad: 'Duyurular', dosyaSayisi: 1 });
const DOSYA: OrtakDosya = {
  id: 9, klasorId: 2, klasorYolu: ['Ortak', 'Duyurular'], ad: 'Plan.pdf', surumSirasi: 2, boyut: 182000, yukleyenAd: 'Kişi A',
  zaman: '2026-11-03T08:12:00Z', arsiv: false, surum: 1, firma: null, proje: null, silmeIstegi: null, belgeTuru: null, bilgiler: [],
};
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

interface Cagri { yol: string; yontem: string; govde: unknown; kimlik: string | null }

function sunucuKur(yonetici: boolean, duzey: Klasor['duzey']) {
  const cagrilar: Cagri[] = [];
  const kl = [{ ...ORTAK, duzey }, { ...DUYURU, duzey }];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    cagrilar.push({
      yol, yontem, govde: typeof secenek?.body === 'string' ? JSON.parse(secenek.body) : undefined, kimlik: new Headers(secenek?.headers).get(ISTEK_KIMLIGI_BASLIGI),
    });
    if (yol === '/ortak-dosyalar/klasorler' && yontem === 'GET') return json(200, { klasorler: kl, yonetici, arsivSayisi: 0 } satisfies KlasorlerCevabi);
    if (yol === '/ortak-dosyalar/klasorler' && yontem === 'POST') return json(200, klasor({ id: 3, ustId: 1, ad: 'Yeni', duzey }));
    if (yol === '/ortak-dosyalar/klasorler/1/dosyalar') {
      return json(200, { klasor: kl[0], altKlasorler: [kl[1]], dosyalar: [], adOnerisi: null, kayitSecimi: null } as unknown as DosyalarCevabi);
    }
    if (yol === '/ortak-dosyalar/klasorler/2/dosyalar') return json(200, { klasor: kl[1], altKlasorler: [], dosyalar: [DOSYA] } as unknown as DosyalarCevabi);
    if (yol === '/ortak-dosyalar/klasorler/1/yetki') {
      return json(200, {
        klasorId: 1, ozelYetki: true, kaynakId: 1, kaynakAd: 'Ortak', surum: 4,
        roller: [{ id: 1, ad: 'Yönetici', yonetici: true }, { id: 5, ad: 'Kalite', yonetici: false }], satirlar: [{ rolId: 5, duzey: 'gorur' }],
      } satisfies YetkiCevabi);
    }
    if (yol === '/ortak-dosyalar/klasorler/1/gecmis') {
      return json(200, { olaylar: [
        { olay: 'bilgi-degisti', kisiAd: 'Kişi B', zaman: '2026-11-02T08:00:00Z', dosyaAdi: 'ORN-cizim.pdf', surumSirasi: null },
        { olay: 'klasor-acildi', kisiAd: 'Kişi A', zaman: '2026-11-01T08:00:00Z', dosyaAdi: null, surumSirasi: null },
      ] } satisfies GecmisCevabi);
    }
    if (yol === '/ortak-dosyalar/son-eklenenler') return json(200, { dosyalar: [DOSYA] });
    if (yol === '/ortak-dosyalar/klasorler/2/dosyalar/9/surumler') {
      return json(200, { surumler: [{ sira: 2, boyut: 182000, yukleyenAd: 'Kişi A', zaman: '2026-11-03T08:12:00Z' }, { sira: 1, boyut: 90000, yukleyenAd: 'Kişi B', zaman: '2026-11-01T08:12:00Z' }] });
    }
    if (yol.endsWith('/yukle') && yontem === 'POST') return json(200, DOSYA);
    if (yol === '/ortak-dosyalar/arsiv') return json(200, { dosyalar: [] });
    return json(404, { kod: 'BULUNAMADI', mesaj: yol });
  }));
  return cagrilar;
}

function ciz(gorunum: Gorunum = 'klasorler') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={['/ortak-dosyalar?klasor=1']}><OrtakDosyalar gorunum={gorunum} /></MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); ayniDosyaYerleri.mockReset(); ayniDosyaYerleri.mockResolvedValue([]); ikiliOku.mockClear(); });

describe('Ortak Dosyalar ekranı', () => {
  it('ağaç sunucunun verdiği klasörleri çizer; Yetkiler sekmesi yalnız yöneticide', async () => {
    sunucuKur(false, 'gorur');
    ciz();
    expect(await screen.findByRole('button', { name: /Duyurular/ })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: /Yetkiler/ })).toBeNull();
    expect(screen.getByRole('tab', { name: /Geçmiş/ })).toBeTruthy();
  });

  it('görür düzeyinde yükleme düğmesi pasif, alt klasör düğmesi ve kök klasör düğmesi yok', async () => {
    sunucuKur(false, 'gorur');
    ciz();
    const yukle = await screen.findByRole('button', { name: /Dosya yükle/ });
    expect((yukle as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: /Alt klasör/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Üst düzeyde klasör aç/ })).toBeNull();
  });

  it('yönetici alt klasör açar: istek kimliğiyle tek POST, gövde üst klasör ve ad', async () => {
    const cagrilar = sunucuKur(true, 'yonetir');
    ciz();
    fireEvent.click(await screen.findByRole('button', { name: /Alt klasör/ }));
    fireEvent.change(screen.getByLabelText(/Klasör adı/), { target: { value: '  Yeni  ' } });
    fireEvent.click(screen.getByRole('button', { name: /^Aç$/ }));
    await waitFor(() => expect(cagrilar.filter((c) => c.yontem === 'POST')).toHaveLength(1));
    const post = cagrilar.find((c) => c.yontem === 'POST');
    expect(post?.govde).toEqual({ ustId: 1, ad: 'Yeni' });
    expect(post?.kimlik).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('yetki sekmesi: yönetici satırı sabit; düzey değişince Kaydet sürümle gider', async () => {
    const cagrilar = sunucuKur(true, 'yonetir');
    ciz();
    fireEvent.click(await screen.findByRole('tab', { name: /Yetkiler/ }));
    expect(await screen.findByText('Her klasörü yönetir')).toBeTruthy();
    const grup = screen.getByRole('group', { name: /Kalite yetki düzeyi/ });
    fireEvent.click(within(grup).getByRole('button', { name: 'Ekler' }));
    fireEvent.click(screen.getByRole('button', { name: /Kaydet/ }));
    await waitFor(() => expect(cagrilar.some((c) => c.yontem === 'POST' && c.yol === '/ortak-dosyalar/klasorler/1/yetki')).toBe(true));
    const post = cagrilar.find((c) => c.yontem === 'POST' && c.yol === '/ortak-dosyalar/klasorler/1/yetki');
    expect(post?.govde).toEqual({ surum: 4, ozelYetki: true, satirlar: [{ rolId: 5, duzey: 'ekler' }] });
  });

  it('Son eklenenler klasör yolunu gösterir; satıra basınca önizleme sürümleri listeler', async () => {
    sunucuKur(false, 'gorur');
    ciz('son');
    expect(await screen.findByText('Ortak / Duyurular')).toBeTruthy();
    fireEvent.click(screen.getByText('Plan.pdf'));
    const panel = await screen.findByRole('complementary', { name: 'Plan.pdf önizleme' });
    expect(await within(panel).findByRole('button', { name: 's1 indir' })).toBeTruthy();
    expect(within(panel).getByText('Ortak / Duyurular')).toBeTruthy();
  });

  describe('4096 a: gezgin ve önizleme', () => {
    it('satıra basınca yanda PDF önizlemesi indirme ucundan okunur; satırdaki İndir önizlemeyi açmaz; Kapat kapatır', async () => {
      sunucuKur(false, 'gorur');
      ciz();
      fireEvent.click(await screen.findByRole('button', { name: /Duyurular/ }));
      fireEvent.click(await screen.findByRole('button', { name: 'Plan.pdf indir' }));
      expect(screen.queryByRole('complementary', { name: 'Plan.pdf önizleme' })).toBeNull();
      fireEvent.click(screen.getByText('Plan.pdf'));
      const panel = await screen.findByRole('complementary', { name: 'Plan.pdf önizleme' });
      await waitFor(() => expect(ikiliOku).toHaveBeenCalledWith('/ortak-dosyalar/klasorler/2/dosyalar/9/surumler/2/dosya', expect.anything()));
      expect(within(panel).queryByRole('button', { name: /Yeni sürüm/ })).toBeNull();
      fireEvent.click(within(panel).getByRole('button', { name: 'Önizlemeyi kapat' }));
      expect(screen.queryByRole('complementary', { name: 'Plan.pdf önizleme' })).toBeNull();
    });

    it('önizlenemeyen türde içerik okunmaz, indirme önerilir', async () => {
      sunucuKur(false, 'gorur');
      const eski = DOSYA.ad;
      DOSYA.ad = 'ORN-govde.step';
      try {
        ciz('son');
        fireEvent.click(await screen.findByText('ORN-govde.step'));
        const panel = await screen.findByRole('complementary', { name: 'ORN-govde.step önizleme' });
        expect(within(panel).getByText(/tarayıcıda gösterilmez/)).toBeTruthy();
        expect(ikiliOku).not.toHaveBeenCalled();
      } finally { DOSYA.ad = eski; }
    });

    it('ağaç katlanır: dal kapanınca alt klasör gizlenir, açınca döner; dosya sayısı görünür', async () => {
      sunucuKur(false, 'gorur');
      ciz();
      const duyuru = await screen.findByRole('button', { name: /Duyurular/ });
      expect(within(duyuru).getByText('1')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Dalı kapat' }));
      expect(screen.queryByRole('button', { name: /Duyurular/ })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Dalı aç' }));
      expect(screen.getByRole('button', { name: /Duyurular/ })).toBeTruthy();
    });

    it('sürükle-bırakılan dosyalar yükleme penceresinden geçer, yüklenir ve ilerlemesi Bitti olur', async () => {
      const cagrilar = sunucuKur(false, 'ekler');
      ciz();
      await screen.findByText(/Dosyaları buraya bırakın/);
      const alan = document.querySelector('.tc-od-birakma') as HTMLElement;
      const dosya = Object.assign(new File(['x'], 'ORN-c.pdf'), { arrayBuffer: async () => new ArrayBuffer(1) });
      fireEvent.drop(alan, { dataTransfer: { files: [dosya], types: ['Files'] } });
      fireEvent.click(await screen.findByRole('button', { name: /^Yükle$/ }));
      await waitFor(() => expect(cagrilar.filter((c) => c.yol.endsWith('/yukle'))).toHaveLength(1));
      expect(cagrilar.find((c) => c.yol.endsWith('/yukle'))?.yol).toBe('/ortak-dosyalar/klasorler/1/yukle');
      const durum = await screen.findByRole('status', { name: 'Yükleme durumu' });
      expect(await within(durum).findByText('Bitti')).toBeTruthy();
    });

    it('dosya olmayan sürükleme (yazı) yükleme başlatmaz', async () => {
      const cagrilar = sunucuKur(false, 'ekler');
      ciz();
      await screen.findByText(/Dosyaları buraya bırakın/);
      const alan = document.querySelector('.tc-od-birakma') as HTMLElement;
      fireEvent.dragOver(alan, { dataTransfer: { files: [], types: ['text/plain'] } });
      expect(alan.hasAttribute('data-ustunde')).toBe(false);
      fireEvent.drop(alan, { dataTransfer: { files: [], types: ['text/plain'] } });
      expect(screen.queryByRole('button', { name: /^Yükle$/ })).toBeNull();
      expect(cagrilar.filter((c) => c.yol.endsWith('/yukle'))).toHaveLength(0);
    });

    it('yüklenemeyen dosyanın satırı süre dolunca da kalır', async () => {
      sunucuKur(false, 'ekler');
      dosyaYukle.mockRejectedValueOnce(new Error('ORN ağ hatası'));
      const zamanlayici = vi.spyOn(globalThis, 'setTimeout');
      ciz();
      await screen.findByText(/Dosyaları buraya bırakın/);
      const alan = document.querySelector('.tc-od-birakma') as HTMLElement;
      const dosya = Object.assign(new File(['x'], 'ORN-e.pdf'), { arrayBuffer: async () => new ArrayBuffer(1) });
      fireEvent.drop(alan, { dataTransfer: { files: [dosya], types: ['Files'] } });
      fireEvent.click(await screen.findByRole('button', { name: /^Yükle$/ }));
      const durum = await screen.findByRole('status', { name: 'Yükleme durumu' });
      expect(await within(durum).findByText('Yüklenemedi')).toBeTruthy();
      const sil = zamanlayici.mock.calls.find((c) => c[1] === 4000)?.[0];
      expect(sil).toBeTypeOf('function');
      act(() => { (sil as () => void)(); });
      expect(within(screen.getByRole('status', { name: 'Yükleme durumu' })).getByText('Yüklenemedi')).toBeTruthy();
      zamanlayici.mockRestore();
    });

    it('Görür düzeyinde bırakma alanı yok: bırakılan dosya yüklenmez', async () => {
      const cagrilar = sunucuKur(false, 'gorur');
      ciz();
      await screen.findByRole('button', { name: /Dosya yükle/ });
      expect(screen.queryByText(/Dosyaları buraya bırakın/)).toBeNull();
      const alan = document.querySelector('.tc-od-birakma') as HTMLElement;
      fireEvent.drop(alan, { dataTransfer: { files: [new File(['x'], 'ORN-d.pdf')], types: ['Files'] } });
      expect(screen.queryByRole('button', { name: /^Yükle$/ })).toBeNull();
      expect(cagrilar.filter((c) => c.yol.endsWith('/yukle'))).toHaveLength(0);
    });
  });

  it('Geçmiş sekmesi olayları kişisiyle listeler; belge bilgisi değişikliği de görünür (4189)', async () => {
    sunucuKur(false, 'gorur');
    ciz();
    fireEvent.click(await screen.findByRole('tab', { name: /Geçmiş/ }));
    expect(await screen.findByText(/Kişi A: Klasör açtı/)).toBeTruthy();
    expect(screen.getByText(/Kişi B: Belge türünü ve bilgilerini değiştirdi ORN-cizim\.pdf/)).toBeTruthy();
  });

  describe('aynı dosya uyarısı (3468-1)', () => {
    const YER: AyniDosyaYeri = { kaynak: 'cizimler', baslik: 'ORN-Flanş 120', ayrinti: 'Çizim merkezi · Rev A', yol: '/cizimler/belge/5', durum: 'Yayında' };
    const f = (ad: string) => Object.assign(new File(['x'], ad), { arrayBuffer: async () => new ArrayBuffer(1) });
    async function sec(dosyalar: File[]) {
      fireEvent.change(document.querySelector('input[type="file"][multiple]') as HTMLInputElement, { target: { files: dosyalar } });
      fireEvent.click(await screen.findByRole('button', { name: /^Yükle$/ }));
    }

    it('aynı içerik varsa o dosyada durur, yerleri Aç düğmesiyle gösterir; Vazgeç o dosyayı atlar, sıradaki yüklenir', async () => {
      const cagrilar = sunucuKur(false, 'ekler');
      ayniDosyaYerleri.mockResolvedValueOnce([YER]).mockResolvedValueOnce([]);
      ciz();
      await screen.findByRole('button', { name: /Dosya yükle/ });
      await sec([f('ORN-a.pdf'), f('ORN-b.pdf')]);
      const pencere = await screen.findByRole('dialog', { name: 'Bu dosya zaten yüklü' });
      expect(within(pencere).getByText('ORN-Flanş 120')).toBeTruthy();
      expect(within(pencere).getByRole('button', { name: 'ORN-Flanş 120 aç' })).toBeTruthy();
      expect(within(pencere).getByText(/Yalnız görmeye yetkiniz olan yerler/)).toBeTruthy();
      expect(cagrilar.filter((c) => c.yol.endsWith('/yukle'))).toHaveLength(0);
      fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
      await waitFor(() => expect(cagrilar.filter((c) => c.yol.endsWith('/yukle'))).toHaveLength(1));
      expect(cagrilar.find((c) => c.yol.endsWith('/yukle'))?.govde).toEqual({ ad: 'ORN-b.pdf', ozet: 'a'.repeat(64) });
      expect(ayniDosyaYerleri).toHaveBeenCalledWith('/ortak-dosyalar/ayni-dosya', 'a'.repeat(64));
    });

    it('Yine de yükle aynı içeriği yükler: uyarı engel değildir', async () => {
      const cagrilar = sunucuKur(false, 'ekler');
      ayniDosyaYerleri.mockResolvedValueOnce([YER]);
      ciz();
      await screen.findByRole('button', { name: /Dosya yükle/ });
      await sec([f('ORN-a.pdf')]);
      fireEvent.click(await screen.findByRole('button', { name: 'Yine de yükle' }));
      await waitFor(() => expect(cagrilar.filter((c) => c.yol.endsWith('/yukle'))).toHaveLength(1));
      expect(screen.queryByRole('dialog', { name: 'Bu dosya zaten yüklü' })).toBeNull();
    });
  });
});
