import { ISTASYON_YAZMA_ISLEMLERI } from '#paylasilan/islemler.ts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ESKI_SURUM_ILETISI, ESKI_SURUM_NEDENI } from '#paylasilan/hata.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type {
  EkiplerCevabi, IptalOnizlemesiCevabi, IstasyonAcikIsleriCevabi, IstasyonKisileriCevabi, KisiSecenekleriCevabi,
  IsMerkezleriCevabi, IstasyonSecimiCevabi, IstasyonlarCevabi, KisiIsMerkezleriCevabi, MakineDurumlariCevabi, MakinelerCevabi,
  OperasyonTipleriCevabi, PlanAyarlariCevabi, YetkinliklerCevabi,
} from '#paylasilan/sozlesme/istasyonlar.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { TakvimCevabi } from '#paylasilan/sozlesme/vardiya.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { IstasyonSecimi, TANIMSIZ_ISTASYON } from './IstasyonSecimi.tsx';
import { Istasyonlar } from './Istasyonlar.tsx';
import { kodDizisi } from './tesis.ts';
import { ESKI_SURUM_UYARISI } from './tesisVerisi.ts';
import { rotalar } from './rotalar.tsx';

// Excel dosyasını okuyan pencerenin kendi testi ortaktadır; burada yalnız bölümün yazma işlevi çağrılır.
vi.mock('../../ortak/excel/ExcelPenceresi.tsx', () => ({
  ExcelPenceresi: ({ yaz }: { yaz: (satirlar: [], kimlik: string) => Promise<unknown> }) => <button type="button" onClick={() => { void yaz([], 'k'); }}>Dosyayı yaz</button>,
}));

const YONETICI: Kullanici = { id: 1, ad: 'Deneme Yönetici', islemler: ['sayfa.istasyonlar', ...ISTASYON_YAZMA_ISLEMLERI] };
const OKUYUCU: Kullanici = { id: 2, ad: 'Deneme Okuyucu', islemler: ['sayfa.istasyonlar'] };

const IS_MERKEZLERI = {
  isMerkezleri: [
    { id: 1, kod: 'TORNA', ad: 'Torna Hattı', aciklama: null, aktif: true, surum: 1 },
    { id: 2, kod: 'ESKI', ad: 'Eski Hat', aciklama: 'Kapatıldı', aktif: false, surum: 1 },
  ],
} satisfies IsMerkezleriCevabi;

const ISTASYONLAR = {
  istasyonlar: [
    { id: 10, kod: 'T-01', ad: 'Torna Bir', isMerkeziId: 1, tip: 'talasli', aktif: true, surum: 1, sorumluKisiId: null, sorumluAd: null, kapasiteKaynagi: 'makine', uretimAlani: false, sayimKaynagi: 'terminal', elleGiris: false },
    { id: 11, kod: 'K-01', ad: 'Kalite Masası', isMerkeziId: 1, tip: 'kalite', aktif: false, surum: 1, sorumluKisiId: null, sorumluAd: null, kapasiteKaynagi: null, uretimAlani: false, sayimKaynagi: 'terminal', elleGiris: false },
  ],
} satisfies IstasyonlarCevabi;

const MAKINELER = {
  makineler: [
    { id: 20, kod: 'M-01', ad: 'Deneme Tezgahı', tur: null, markaModel: null, seriNo: null, istasyonId: null, baglantiTuru: null, baglantiAdresi: null, aktif: true, surum: 1 },
    { id: 21, kod: 'M-02', ad: 'Arızalı Tezgah', tur: null, markaModel: 'Deneme Model', seriNo: null, istasyonId: 10, baglantiTuru: null, baglantiAdresi: null, aktif: true, surum: 1, uretimKaynagi: 'smartes', uretimElle: null },
  ],
} satisfies MakinelerCevabi;

const SECIM = {
  gruplar: [
    { isMerkeziId: 1, isMerkeziKod: 'TORNA', isMerkeziAd: 'Torna Hattı', istasyonlar: [{ id: 10, kod: 'T-01', ad: 'Torna Bir', isMerkeziId: 1, tip: 'talasli', aktif: true }] },
  ],
} satisfies IstasyonSecimiCevabi;

const KISI_SECENEKLERI = {
  kisiler: [
    { id: 5, ad: 'Deneme Usta', aktif: true },
    { id: 6, ad: 'Deneme Ayrılan', aktif: false },
  ],
} satisfies KisiSecenekleriCevabi;

const ISTASYON_KISILERI = {
  kisiler: [
    { istasyonId: 10, kisiId: 5, kisiAd: 'Deneme Usta', yuzde: '40.00', baslangic: '2026-10-01', baslayacak: false },
    { istasyonId: 10, kisiId: 7, kisiAd: 'Deneme Yeni', yuzde: '20.00', baslangic: '2026-12-01', baslayacak: true },
  ],
} satisfies IstasyonKisileriCevabi;

const PLAN_AYARLARI = {
  ayarlar: [{ istasyonId: 10, verimYuzde: '85.00', operatorIhtiyaci: '0.50', degistiren: { id: 1, ad: 'Deneme Planlamacı' }, degisme: '2026-10-01T07:30:00Z', surum: 2 }],
} satisfies PlanAyarlariCevabi;

const MAKINE_DURUMLARI = {
  durumlar: [{ makineId: 21, durum: 'ariza', aciklama: 'Mil arızası', degistiren: { id: 1, ad: 'Deneme Bakımcı' }, degisme: '2026-10-02T08:00:00Z', surum: 3 }],
} satisfies MakineDurumlariCevabi;

const YETKINLIKLER = {
  yetkinlikler: [{ kisiId: 5, istasyonIdleri: [10], ayrintilar: [{ istasyonId: 10, verenKisiId: 1, verilme: '2026-10-01T07:30:00Z', gecerlilikBitis: null, dayanak: null, gecerli: true, duzey: null, gozetimle: false, surum: 1 }], makineIdleri: [], enCok: null, ayar: [] }],
} satisfies YetkinliklerCevabi;

const EKIPLER = {
  ekipler: [
    { id: 30, kod: 'EKIP-A', ad: 'Sabah Ekibi', istasyonId: 10, aktif: true, surum: 2, uyeSayisi: 3 },
    { id: 31, kod: 'EKIP-B', ad: 'Eski Ekip', istasyonId: null, aktif: false, surum: 1, uyeSayisi: 0 },
  ],
} satisfies EkiplerCevabi;

interface Cagri { yontem: string; yol: string; govde: unknown }

// Ekranların ortak okumaları; özel sunucu kuran testler bilmediği yolu buraya bırakır.
function ortakCevap(kullanici: Kullanici, yol: string, yontem: string): Response {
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
const isMerkezleriCevabi = (yol: string): IsMerkezleriCevabi => ({
  isMerkezleri: IS_MERKEZLERI.isMerkezleri.filter((m) => m.aktif || yol.includes('pasifler=true')),
});

function sunucuKur(kullanici: Kullanici, ek: Record<string, unknown> = {}): Cagri[] {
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

// Varsayılan bölüm iş merkezleri ve istasyonlardır; öteki bölümlerin testleri adresi açıkça verir.
const MERKEZ_SEKMESI = '/istasyonlar/is-merkezleri?sekme=is-merkezleri';
function goster(ekran: React.ReactElement, adres = '/istasyonlar/is-merkezleri') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[adres]}>
          <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={ekran} />)}</Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('istasyon seçimi', () => {
  it('istasyonlar iş merkezine göre gruplu gelir; seçim kimliği döner', async () => {
    sunucuKur(OKUYUCU);
    const secilen: (number | null)[] = [];
    goster(<IstasyonSecimi deger={null} degistir={(id) => secilen.push(id)} />);
    const kutu = await screen.findByLabelText('İstasyon');
    await waitFor(() => { expect(document.querySelector('optgroup')).not.toBeNull(); });
    expect(document.querySelector('optgroup')?.getAttribute('label')).toBe('TORNA - Torna Hattı');
    fireEvent.change(kutu, { target: { value: '10' } });
    expect(secilen).toEqual([10]);
  });

  it('işte istasyon tanımsızsa "Tanımsız istasyon" gösterilir', async () => {
    sunucuKur(OKUYUCU);
    goster(<IstasyonSecimi deger={null} degistir={() => undefined} tanimsizGoster />);
    await waitFor(() => { expect(document.querySelector('optgroup')).not.toBeNull(); });
    expect(screen.getByRole('option', { name: TANIMSIZ_ISTASYON })).toBeTruthy();
  });
});

describe('operasyon tipleri bölümü (IS13)', () => {
  const TIPLER = {
    operasyonTipleri: [
      {
        id: 1, kod: 'TRN', ad: 'Torna (CNC)', grup: 'TAL', aktif: true, surum: 3,
        kisaltma: 'TOR', varsayilanAyarDk: '30.00', varsayilanBirimDk: '2.5000', varsayilanIstasyonId: 10,
      },
      {
        id: 2, kod: 'ESK', ad: 'Eski İşlem', grup: 'KAL', aktif: false, surum: 1,
        kisaltma: null, varsayilanAyarDk: null, varsayilanBirimDk: null, varsayilanIstasyonId: null,
      },
    ],
  } satisfies OperasyonTipleriCevabi;
  const ek = { '/operasyon-tipleri?pasifler=true': TIPLER };

  it('liste kod, ad, grup adı ve durumla gelir; yazma yetkisi yoksa ekleme yok, satır açılmaz', async () => {
    sunucuKur(OKUYUCU, ek);
    goster(<Istasyonlar />, '/istasyonlar/operasyon-tipleri');
    const tablo = await screen.findByRole('table', { name: 'Operasyon tipleri' });
    expect(within(tablo).getByText('Talaşlı imalat')).toBeTruthy();
    expect(within(tablo).getByText('Kalite kontrol')).toBeTruthy();
    expect(within(tablo).getByText('Pasif')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeni operasyon tipi' })).toBeNull();
    expect(document.querySelector('.tc-tablo-secilir')).toBeNull();
  });

  it('yeni tip kod, ad ve grupla gönderilir', async () => {
    const cagrilar = sunucuKur(YONETICI, ek);
    goster(<Istasyonlar />, '/istasyonlar/operasyon-tipleri');
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni operasyon tipi' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText(/Kod/), { target: { value: 'tsl' } });
    fireEvent.change(within(pencere).getByLabelText(/^Ad/), { target: { value: 'Taşlama' } });
    fireEvent.change(within(pencere).getByLabelText(/Grup/), { target: { value: 'YZY' } });
    // Varsayılanlar boş bırakılabilir; doldurulanlar gider, boş süre null gider.
    // Kısaltma alanı yok (kod zaten kısaltmadır); gövdede de gitmez.
    expect(within(pencere).queryByLabelText(/Kısaltma/)).toBeNull();
    fireEvent.change(within(pencere).getByLabelText(/Varsayılan hazırlık/), { target: { value: '12,5' } });
    await waitFor(() => { expect(within(pencere).getByRole('option', { name: 'T-01 - Torna Bir' })).toBeTruthy(); });
    expect(within(pencere).queryByRole('option', { name: /K-01/ })).toBeNull();
    fireEvent.change(within(pencere).getByLabelText('Varsayılan istasyon'), { target: { value: '10' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')).toEqual({
      yontem: 'POST',
      yol: '/operasyon-tipleri',
      govde: {
        kod: 'tsl', ad: 'Taşlama', grup: 'YZY', aktif: true,
        varsayilanAyarDk: '12.5', varsayilanBirimDk: null, varsayilanIstasyonId: 10,
      },
    });
    expect(cagrilar.find((c) => c.yontem === 'POST')?.govde).not.toHaveProperty('kisaltma');
  });

  it('düzenleme değişmeyen kodu göndermez, gövdeyi okunan sürümle gönderir; pasife alma aktif alanıyla gider; sil düğmesi yok', async () => {
    const cagrilar = sunucuKur(YONETICI, ek);
    goster(<Istasyonlar />, '/istasyonlar/operasyon-tipleri');
    fireEvent.click(await screen.findByText('Torna (CNC)'));
    const pencere = await screen.findByRole('dialog');
    expect((within(pencere).getByLabelText(/Kod/) as HTMLInputElement).disabled).toBe(false);
    expect(within(pencere).queryByRole('button', { name: 'Sil' })).toBeNull();
    fireEvent.click(within(pencere).getByLabelText('Aktif'));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')).toEqual({
      yontem: 'POST',
      yol: '/operasyon-tipleri/1/guncelle',
      govde: {
        ad: 'Torna (CNC)', grup: 'TAL', aktif: false, surum: 3,
        varsayilanAyarDk: '30.00', varsayilanBirimDk: '2.5000', varsayilanIstasyonId: 10,
      },
    });
    // Gönderilmeyen kısaltma sunucuda değişmez: girilmiş değer silinmez.
    expect(cagrilar.find((c) => c.yontem === 'POST')?.govde).not.toHaveProperty('kisaltma');
    // 3708: talaşlı tipte zorunlu belge alanı yoktur ve gönderilmez (sunucudaki liste değişmez).
    expect(within(pencere).queryByLabelText(/Zorunlu belgeler/)).toBeNull();
    expect(cagrilar.find((c) => c.yontem === 'POST')?.govde).not.toHaveProperty('zorunluBelgeler');
  });

  it('3708: kalite tipinde zorunlu belgeler satır satır girilir ve liste olarak gider; 10 addan fazlası alanın altında yazılır, gönderilmez', async () => {
    const cagrilar = sunucuKur(YONETICI, ek);
    goster(<Istasyonlar />, '/istasyonlar/operasyon-tipleri');
    fireEvent.click(await screen.findByText('Eski İşlem'));
    const pencere = await screen.findByRole('dialog');
    const alan = within(pencere).getByLabelText(/Zorunlu belgeler/);
    expect(alan.tagName).toBe('TEXTAREA');
    fireEvent.change(alan, { target: { value: Array.from({ length: 11 }, (_, i) => `Belge ${String(i + 1)}`).join('\n') } });
    expect(within(pencere).getByText('Zorunlu belgeler: en çok 10 ad (11 yazıldı).')).toBeTruthy();
    expect(alan.getAttribute('aria-invalid')).toBe('true');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);
    fireEvent.change(alan, { target: { value: 'Malzeme sertifikası\n Test raporu \n\nTest raporu' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')?.govde).toMatchObject({ zorunluBelgeler: ['Malzeme sertifikası', 'Test raporu'], surum: 1 });
  });
});

describe('operasyon tipleri eklentileri (#544)', () => {
  const tip = (id: number, kod: string, ad: string, grup: OperasyonTipleriCevabi['operasyonTipleri'][number]['grup'], aktif = true) => ({
    id, kod, ad, grup, aktif, surum: 2, kisaltma: kod.slice(0, 3), varsayilanAyarDk: '10.00', varsayilanBirimDk: '1.5000', varsayilanIstasyonId: null,
  });
  const TIPLER = {
    operasyonTipleri: [tip(1, 'TRN', 'Torna', 'TAL'), tip(2, 'FRZ', 'Freze', 'TAL'), tip(3, 'OLC', 'Ölçüm', 'KAL'), tip(4, 'ESK', 'Eski İşlem', 'KAL', false)],
  } satisfies OperasyonTipleriCevabi;
  // Rota yalnız aktif tipleri ve kullanımını verir: pasif tipin kullanımı bilinmez.
  const ROTA = { operasyonTipleri: [{ id: 1, kullanim: 4 }, { id: 2, kullanim: 0 }, { id: 3, kullanim: 0 }] };
  const ek = { '/operasyon-tipleri?pasifler=true': TIPLER, '/rota/secenekler': ROTA };
  const satirlar = () => within(screen.getByRole('table', { name: 'Operasyon tipleri' })).getAllByRole('row').slice(1).map((r) => r.textContent);

  it('arama kod, ad ve kısaltmada büyük-küçük harf gözetmeden, grup süzgeciyle birlikte süzer; uyan yoksa ileti çıkar', async () => {
    sunucuKur(OKUYUCU, ek);
    goster(<Istasyonlar />, '/istasyonlar/operasyon-tipleri');
    await screen.findByText('Torna');
    expect(satirlar()).toHaveLength(4);
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'ölç' } });
    expect(satirlar()).toEqual([expect.stringContaining('Ölçüm')]);
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Grup'), { target: { value: 'KAL' } });
    expect(satirlar()).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'trn' } });
    expect(screen.getByText('Aramaya uyan operasyon tipi yok.')).toBeTruthy();
  });

  it('rotadaki kullanım adım sayısıyla gösterilir; bilinmeyen kullanım sıfır değil "Bilinmiyor" yazılır; rota okunamazsa hepsi bilinmiyor', async () => {
    sunucuKur(OKUYUCU, ek);
    goster(<Istasyonlar />, '/istasyonlar/operasyon-tipleri');
    await waitFor(() => { expect(screen.getByText('4 adım')).toBeTruthy(); });
    expect(satirlar().find((r) => r?.includes('Eski İşlem'))).toContain('Bilinmiyor');
    cleanup();
    sunucuKur(OKUYUCU, { '/operasyon-tipleri?pasifler=true': TIPLER });
    goster(<Istasyonlar />, '/istasyonlar/operasyon-tipleri');
    await screen.findByText('Torna');
    expect(screen.queryByText(/adım$/)).toBeNull();
  });

  it('CSV görünen satırları aktarır: noktalı virgül, ondalık virgül, kullanım ve durum', async () => {
    sunucuKur(OKUYUCU, ek);
    let blob: Blob | undefined;
    vi.stubGlobal('URL', Object.assign(Object.create(URL) as typeof URL, { createObjectURL: (b: Blob) => { blob = b; return 'blob:deneme'; }, revokeObjectURL: () => {} }));
    const indirme = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    goster(<Istasyonlar />, '/istasyonlar/operasyon-tipleri');
    await waitFor(() => { expect(screen.getByText('4 adım')).toBeTruthy(); });
    fireEvent.change(screen.getByLabelText('Grup'), { target: { value: 'TAL' } });
    fireEvent.click(screen.getByRole('button', { name: 'CSV indir' }));
    expect(indirme).toHaveBeenCalledOnce();
    indirme.mockRestore();
    // BOM Excel'in Türkçe açması içindir; metin okuyucu onu yuttuğundan baytlar ham çözülür.
    const baytlar = await new Promise<ArrayBuffer>((coz) => { const o = new FileReader(); o.onload = () => coz(o.result as ArrayBuffer); o.readAsArrayBuffer(blob as Blob); });
    const metin = new TextDecoder('utf-8', { ignoreBOM: true }).decode(baytlar);
    expect(metin?.split('\r\n')).toEqual([
      '\uFEFF"Kod";"Ad";"Grup";"Hazırlık dk";"Birim dk";"Rotada kullanım (adım)";"Durum"',
      '"TRN";"Torna";"Talaşlı imalat";"10";"1,5";"4";"Aktif"',
      '"FRZ";"Freze";"Talaşlı imalat";"10";"1,5";"0";"Aktif"',
    ]);
  });

  it('satır içi durum düğmesi yalnız aktif ve sürümü gönderir, pencere açmaz; okuyucuda düğme yoktur', async () => {
    const cagrilar = sunucuKur(YONETICI, ek);
    goster(<Istasyonlar />, '/istasyonlar/operasyon-tipleri');
    fireEvent.click(await screen.findByRole('button', { name: 'FRZ pasife al' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')).toEqual({ yontem: 'POST', yol: '/operasyon-tipleri/2/guncelle', govde: { ad: 'Freze', grup: 'TAL', aktif: false, surum: 2 } });
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();
    sunucuKur(OKUYUCU, ek);
    goster(<Istasyonlar />, '/istasyonlar/operasyon-tipleri');
    await screen.findByText('Torna');
    expect(screen.queryByRole('button', { name: /pasife al|aktif yap/ })).toBeNull();
  });

  it('rotada kullanılan tipin kodu kilitlidir; kullanılmayanın değişen kodu gider; sunucunun kilit iletisi gösterilir', async () => {
    const cagrilar = sunucuKur(YONETICI, ek);
    goster(<Istasyonlar />, '/istasyonlar/operasyon-tipleri');
    await waitFor(() => { expect(screen.getByText('4 adım')).toBeTruthy(); });
    fireEvent.click(screen.getByText('Torna'));
    let pencere = await screen.findByRole('dialog');
    expect((within(pencere).getByLabelText(/Kod/) as HTMLInputElement).disabled).toBe(true);
    expect(within(pencere).getByText('Rotada kullanıldığı için kod değiştirilemez.')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));

    const ileti = 'Bu operasyon rotada ya da iş emrinde kullanıldığı için kodu değiştirilemez.';
    const ortak = vi.mocked(fetch).getMockImplementation();
    vi.mocked(fetch).mockImplementation((adres, secenek) => (String(adres).endsWith('/operasyon-tipleri/2/guncelle')
      ? (cagrilar.push({ yontem: 'POST', yol: '/operasyon-tipleri/2/guncelle', govde: JSON.parse(String(secenek?.body)) }),
        Promise.resolve(new Response(JSON.stringify({ hata: { kod: 'CAKISMA', mesaj: ileti }, kod: 'CAKISMA', mesaj: ileti }), { status: 409 })))
      : ortak!(adres, secenek)));
    fireEvent.click(screen.getByText('Freze'));
    pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText(/Kod/), { target: { value: 'frz2' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(within(pencere).getByText(ileti)).toBeTruthy(); });
    expect(cagrilar.find((c) => c.yol === '/operasyon-tipleri/2/guncelle')?.govde).toMatchObject({ kod: 'frz2', surum: 2 });
  });
});

const POSTLAR = (cagrilar: Cagri[]) => cagrilar.filter((c) => c.yontem === 'POST');
const ayrintiAc = async (kod: string) => {
  fireEvent.click(await screen.findByRole('button', { name: `${kod} ayrıntı` }));
  return screen.findByRole('dialog');
};
// Hücre değeri yazılır ve alandan çıkılır: kayıt çıkışta gider (kullanıcı kararı, kart #1109).
const hucreYaz = (etiket: string, deger: string) => {
  const alan = screen.getByLabelText(etiket);
  fireEvent.focus(alan);
  fireEvent.change(alan, { target: { value: deger } });
  fireEvent.blur(alan);
};
// Satır okuma kipindedir; "Düzenle" hücreleri açar (kart #1296).
const duzenle = async (kod: string) => { fireEvent.click(await screen.findByRole('button', { name: `${kod} düzenle` })); };
// Aranabilir seçici: düğme açar, seçenek tıklanır.
const seciciSec = async (etiket: string, secenek: RegExp | string, kap: HTMLElement = document.body) => {
  fireEvent.click(within(kap).getByRole('button', { name: etiket }));
  // "Son kullanılanlar" aynı seçeneği ikinci kez gösterebilir; ikisi de aynı değeri seçer.
  fireEvent.click((await screen.findAllByRole('option', { name: secenek }))[0] as HTMLElement);
};
const csvYakala = () => {
  let blob: Blob | undefined;
  vi.stubGlobal('URL', Object.assign(Object.create(URL) as typeof URL, { createObjectURL: (b: Blob) => { blob = b; return 'blob:deneme'; }, revokeObjectURL: () => {} }));
  const indirme = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  return async () => {
    indirme.mockRestore();
    const baytlar = await new Promise<ArrayBuffer>((coz) => { const o = new FileReader(); o.onload = () => coz(o.result as ArrayBuffer); o.readAsArrayBuffer(blob as Blob); });
    return new TextDecoder('utf-8', { ignoreBOM: true }).decode(baytlar).split('\r\n');
  };
};

describe('istasyonlar ekranı (#1109, IS25)', () => {
  it('EM-6 (kart 1842): Etiket Merkezi\'ni gören kullanımdaki istasyonların etiketini oradan açar; görmeyen bağlantıyı görmez', async () => {
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.etiket-merkezi'] });
    goster(<Istasyonlar />);
    const baglanti = await screen.findByRole('link', { name: 'İstasyon etiketleri (1)' });
    // Pasif istasyon (11) gitmez; konumu olmayan istasyonu Etiket Merkezi "bulunamadı" sayar.
    expect(baglanti.getAttribute('href')).toBe('/etiket-merkezi?tur=istasyon&id=10');
    cleanup();
    sunucuKur(OKUYUCU);
    goster(<Istasyonlar />);
    await screen.findAllByText('Torna Bir');
    expect(screen.queryByRole('link', { name: /İstasyon etiketleri/ })).toBeNull();
  });

  it('kök adres genel bakıştır: iş merkezi kartında istasyon, makine, kişi ve ekip; bağsızlar ayrı; pasifler istenince; sekme yok', async () => {
    sunucuKur(OKUYUCU);
    goster(<Istasyonlar />, '/istasyonlar');
    const kart = await screen.findByRole('region', { name: 'TORNA Torna Hattı' });
    await waitFor(() => { expect(kart.textContent).toContain('Deneme Usta %40'); });
    expect(kart.textContent).toContain('Torna Bir');
    expect(kart.textContent).toContain('M-02Arıza');
    expect(kart.textContent).toContain('Deneme Yeni %20 (başlayacak)');
    expect(kart.textContent).toContain('Sabah Ekibi, 3 üye');
    expect(kart.textContent).toContain('verim %85, 1 operatör 2 tezgâha bakar');
    expect(kart.textContent).not.toContain('Kalite Masası');
    expect(screen.getByRole('region', { name: 'İstasyona bağlı olmayanlar' }).textContent).toContain('M-01');
    expect(screen.queryByRole('region', { name: 'ESKI Eski Hat' })).toBeNull();
    fireEvent.click(screen.getByLabelText('Pasifleri göster'));
    expect(kart.textContent).toContain('Kalite Masası (pasif)');
    expect(screen.getByRole('region', { name: 'ESKI Eski Hat' })).toBeTruthy();
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('bilinmeyen ya da yinelenen bölüm adresi açılmaz, iletiyle reddedilir', async () => {
    const cagrilar = sunucuKur(YONETICI);
    for (const adres of ['/istasyonlar/olmayan', '/istasyonlar/istasyonlar', '/istasyonlar/constructor', '/istasyonlar/genel']) {
      goster(<Istasyonlar />, adres);
      expect((await screen.findByRole('alert')).textContent).toBe('İstasyonlarda böyle bir bölüm yok.');
      cleanup();
    }
    expect(cagrilar.filter((c) => c.yol !== '/oturum' && !c.yol.startsWith('/is-merkezleri') && !c.yol.startsWith('/istasyon')
      && !c.yol.startsWith('/makine') && !c.yol.startsWith('/ekip') && !c.yol.startsWith('/kisi') && c.yol !== '/vardiya-takvimi')).toEqual([]);
    expect(POSTLAR(cagrilar)).toEqual([]);
  });

  it('eski ekipler ve kişi kısıtları adresi Personel bölümünü açar', async () => {
    sunucuKur(YONETICI);
    for (const adres of ['/istasyonlar/ekipler', '/istasyonlar/kisi-kisitlari']) {
      goster(<Istasyonlar />, adres);
      expect(await screen.findByRole('region', { name: 'Personel' })).toBeTruthy();
      cleanup();
    }
  });

  it('okuyucu satırları görür, hücreleri kapalıdır; ekleme ve ayrıntı yoktur', async () => {
    const cagrilar = sunucuKur(OKUYUCU);
    goster(<Istasyonlar />);
    const tablo = await screen.findByRole('table', { name: 'TORNA istasyonları' });
    expect(within(tablo).getByRole('row', { name: 'T-01' })).toBeTruthy();
    expect(within(tablo).queryByRole('row', { name: 'K-01' })).toBeNull();
    // Okuyucuda satır yalnız okunur: düzenle, seçim ve aktif düğmesi yoktur (kart #1296).
    expect(screen.queryByLabelText('T-01 adı')).toBeNull();
    expect(screen.queryByRole('button', { name: 'T-01 düzenle' })).toBeNull();
    expect(screen.queryByLabelText('T-01 seç')).toBeNull();
    expect(screen.queryByRole('button', { name: 'T-01 aktif' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'T-01 ayrıntı' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'İş merkezi' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'İstasyon' })).toBeNull();
    expect(cagrilar.map((c) => c.yol)).not.toContain('/kisi-secenekleri');
    fireEvent.click(screen.getByLabelText('Pasifleri göster'));
    expect(within(tablo).getByRole('row', { name: 'K-01' })).toBeTruthy();
    expect(screen.getByRole('table', { name: 'ESKI istasyonları' })).toBeTruthy();
  });

  it('hücreden çıkınca değişen alan tam kayıt ve okunan sürümle gider; değişmeyen ve boş değer gitmez, Escape vazgeçer', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />);
    await screen.findByRole('table', { name: 'TORNA istasyonları' });
    expect(screen.queryByLabelText('T-01 adı')).toBeNull();
    await duzenle('T-01');
    hucreYaz('T-01 adı', 'Torna Bir');
    hucreYaz('T-01 adı', '   ');
    expect((screen.getByLabelText('T-01 adı') as HTMLInputElement).value).toBe('Torna Bir');
    const alan = screen.getByLabelText('T-01 kodu') as HTMLInputElement;
    fireEvent.change(alan, { target: { value: 'T-99' } });
    fireEvent.keyDown(alan, { key: 'Escape' });
    expect(alan.value).toBe('T-01');
    fireEvent.blur(alan);
    expect(POSTLAR(cagrilar)).toEqual([]);
    hucreYaz('T-01 adı', ' Torna Bir Yeni ');
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({
      yontem: 'POST',
      yol: '/istasyonlar/10/guncelle',
      govde: {
        kod: 'T-01', ad: 'Torna Bir Yeni', isMerkeziId: 1, tip: 'talasli', aktif: true, kapasiteKaynagi: 'makine', uretimAlani: false, sorumluKisiId: null, surum: 1,
      },
    });
    await waitFor(() => { expect((screen.getByRole('button', { name: 'T-01 sorumlusu' }) as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(screen.getByRole('button', { name: 'T-01 sorumlusu' }));
    // Pasif kişi sorumlu olarak sunulmaz.
    expect(screen.queryByRole('option', { name: /Ayrılan/ })).toBeNull();
    fireEvent.change(screen.getByLabelText('T-01 sorumlusu ara'), { target: { value: 'usta' } });
    fireEvent.click(screen.getByRole('option', { name: 'Deneme Usta' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]?.govde).toMatchObject({ ad: 'Torna Bir', sorumluKisiId: 5, surum: 1 });
  });

  it('istasyon iş merkezi seçimiyle başka merkeze taşınır; pasif merkez seçenekte yoktur', async () => {
    const cagrilar = sunucuKur(YONETICI, {
      '/is-merkezleri?pasifler=true': { isMerkezleri: [...IS_MERKEZLERI.isMerkezleri, { id: 3, kod: 'FREZE', ad: 'Freze Hattı', aciklama: null, aktif: true, surum: 4 }] },
    });
    goster(<Istasyonlar />);
    await duzenle('T-01');
    const secim = await screen.findByLabelText('T-01 iş merkezi');
    expect(within(secim).queryByRole('option', { name: /ESKI/ })).toBeNull();
    fireEvent.change(secim, { target: { value: '3' } });
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toMatchObject({ yol: '/istasyonlar/10/guncelle', govde: { kod: 'T-01', isMerkeziId: 3, surum: 1 } });
    fireEvent.click(screen.getByRole('tab', { name: 'İş merkezleri' }));
    await duzenle('FREZE iş merkezi');
    hucreYaz('FREZE iş merkezi adı', 'Freze Hattı Yeni');
    await waitFor(() => { expect(POSTLAR(cagrilar).length).toBeGreaterThan(1); });
  });

  it('IS9: sunucu eski sürüm derse satır uyarır, güncel kayıt yüklenir ve hücre yazılanı bırakır; üstüne yazılmaz', async () => {
    const cagrilar = sunucuKur(YONETICI);
    let reddedildi = false;
    const ortak = vi.mocked(fetch).getMockImplementation();
    vi.mocked(fetch).mockImplementation((adres, secenek) => {
      if (String(adres).endsWith('/guncelle')) {
        reddedildi = true;
        return Promise.resolve(new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: ESKI_SURUM_ILETISI, ayrinti: { neden: ESKI_SURUM_NEDENI } }), { status: 409 }));
      }
      // Başkası aynı satırın başka alanını değiştirmiş: ad aynı, sürüm ilerlemiş.
      if (reddedildi && String(adres).endsWith('/istasyonlar?pasifler=true')) {
        return Promise.resolve(new Response(JSON.stringify({ istasyonlar: [{ ...ISTASYONLAR.istasyonlar[0]!, surum: 2, sorumluAd: 'Deneme Şef' }] })));
      }
      return ortak!(adres, secenek);
    });
    goster(<Istasyonlar />);
    await screen.findByRole('table', { name: 'TORNA istasyonları' });
    await duzenle('T-01');
    hucreYaz('T-01 adı', 'Torna Bir Yeni');
    expect((await screen.findByRole('alert')).textContent).toBe(ESKI_SURUM_UYARISI);
    await waitFor(() => { expect((screen.getByLabelText('T-01 adı') as HTMLInputElement).value).toBe('Torna Bir'); });
    expect(POSTLAR(cagrilar)).toHaveLength(0);
  });

  it('plan ayarı hücrede: ondalık virgül, operatör seçimi ve okunan sürüm; ayarı olmayanda varsayılan ve sürüm 0; sınır dışı gitmez', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />);
    await duzenle('T-01');
    const verim = await screen.findByLabelText('T-01 verim') as HTMLInputElement;
    await waitFor(() => { expect(verim.value).toBe('85'); });
    expect((screen.getByLabelText('T-01 operatör ihtiyacı') as HTMLSelectElement).value).toBe('0.5');
    // 561 1 b: "bir operatör en çok N tezgâh" 1/N yazar, aşağı yuvarlanır (3 tezgâh 0,33)
    expect(within(screen.getByLabelText('T-01 operatör ihtiyacı')).getAllByRole('option').map((o) => o.textContent).slice(0, 4))
      .toEqual(['Operatör gerekmez', '1 operatör 10 tezgâha bakar', '1 operatör 9 tezgâha bakar', '1 operatör 8 tezgâha bakar']);
    hucreYaz('T-01 verim', '300');
    expect(verim.value).toBe('85');
    expect(POSTLAR(cagrilar)).toEqual([]);
    hucreYaz('T-01 verim', '90,5');
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/istasyonlar/10/plan-ayari', govde: { verimYuzde: 90.5, operatorIhtiyaci: 0.5, surum: 2 } });
    fireEvent.click(screen.getByLabelText('Pasifleri göster'));
    await duzenle('K-01');
    await waitFor(() => { expect((screen.getByLabelText('K-01 operatör ihtiyacı') as HTMLInputElement).disabled).toBe(false); });
    expect((screen.getByLabelText('K-01 verim') as HTMLInputElement).value).toBe('100');
    hucreYaz('K-01 operatör ihtiyacı', '0.33');
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]).toEqual({ yontem: 'POST', yol: '/istasyonlar/11/plan-ayari', govde: { verimYuzde: 100, operatorIhtiyaci: 0.33, surum: 0 } });
  });

  it('2686 2/2 a: istasyonlar ve iş merkezleri ayrı sekmelerdir; istasyon adresi İstasyonlar sekmesini açar', async () => {
    sunucuKur(YONETICI);
    goster(<Istasyonlar />);
    expect((await screen.findByRole('tab', { name: 'İstasyonlar' })).getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByRole('row', { name: 'T-01' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'İş merkezi' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'TORNA iş merkezi düzenle' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'İş merkezleri' }));
    expect(await screen.findByRole('button', { name: 'İş merkezi' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'TORNA iş merkezi düzenle' })).toBeTruthy();
    expect(screen.queryByRole('row', { name: 'T-01' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'CSV indir' })).toBeNull();
    cleanup();
    sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar/is-merkezleri?sekme=is-merkezleri&istasyon=10');
    expect((await screen.findByRole('tab', { name: 'İstasyonlar' })).getAttribute('aria-selected')).toBe('true');
  });

  it('yeni iş merkezi ve istasyon tek tıkla boş kodla açılır', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />);
    const panel = await screen.findByRole('region', { name: 'TORNA iş merkezi' });
    fireEvent.click(within(panel).getByRole('button', { name: 'İstasyon' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({
      yontem: 'POST', yol: '/istasyonlar', govde: { kod: 'TORNA-1', ad: 'Yeni istasyon', isMerkeziId: 1, tip: 'talasli', kapasiteKaynagi: 'makine' },
    });
    fireEvent.click(screen.getByRole('tab', { name: 'İş merkezleri' }));
    await waitFor(() => { expect((screen.getByRole('button', { name: 'İş merkezi' }) as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(screen.getByRole('button', { name: 'İş merkezi' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]).toEqual({ yontem: 'POST', yol: '/is-merkezleri', govde: { kod: 'IM-1', ad: 'Yeni iş merkezi', aciklama: null } });
  });

  it('3165 a: düğmeler kendi eylemine bağlıdır; yalnız istasyon eylemi olan iş merkezi ve şablon düğmesini görmez', async () => {
    sunucuKur({ id: 4, ad: 'Deneme İstasyoncu', islemler: ['sayfa.istasyonlar', 'istasyonlar.istasyon-yaz'] });
    goster(<Istasyonlar />);
    const panel = await screen.findByRole('region', { name: 'TORNA iş merkezi' });
    expect(within(panel).getByRole('button', { name: 'İstasyon' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'İş merkezleri' }));
    expect(screen.queryByRole('button', { name: 'İş merkezi' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Şablonu uygula' })).toBeNull();
    cleanup();
    sunucuKur({ id: 5, ad: 'Deneme Merkezci', islemler: ['sayfa.istasyonlar', 'istasyonlar.is-merkezi-yaz'] });
    goster(<Istasyonlar />);
    const panel2 = await screen.findByRole('region', { name: 'TORNA iş merkezi' });
    expect(within(panel2).queryByRole('button', { name: 'İstasyon' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'İş merkezleri' }));
    await waitFor(() => { expect(screen.getByRole('button', { name: 'İş merkezi' })).toBeTruthy(); });
    expect(screen.queryByRole('button', { name: 'Şablonu uygula' })).toBeNull();
  });

  it('IST-5: tek istasyon adresi (?istasyon=<id>) satırı işaretler; pasif istasyonda pasifler açılır; bilinmeyen kimlik bir şey işaretlemez', async () => {
    sunucuKur(OKUYUCU);
    goster(<Istasyonlar />, '/istasyonlar/is-merkezleri?istasyon=11');
    const satir = await screen.findByRole('row', { name: 'K-01' });
    await waitFor(() => { expect(satir.getAttribute('aria-current')).toBe('true'); });
    expect((screen.getByLabelText('Pasifleri göster') as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole('row', { name: 'T-01' }).getAttribute('aria-current')).toBeNull();
    cleanup();
    sunucuKur(OKUYUCU);
    goster(<Istasyonlar />, '/istasyonlar/is-merkezleri?istasyon=999');
    await screen.findByRole('row', { name: 'T-01' });
    expect(document.querySelector('[aria-current="true"]')).toBeNull();
  });

  it('IST-5: tek tıkla açılan iş merkezi düzenleme kipinde gelir, adı seçili olur', async () => {
    const yeni = { id: 9, kod: 'IM-1', ad: 'Yeni iş merkezi', aciklama: null, aktif: true, surum: 1 };
    sunucuKur(YONETICI, { '/is-merkezleri': yeni, '/is-merkezleri?pasifler=true': { isMerkezleri: [...IS_MERKEZLERI.isMerkezleri, yeni] } });
    goster(<Istasyonlar />, MERKEZ_SEKMESI);
    await screen.findByRole('region', { name: 'TORNA iş merkezi' });
    fireEvent.click(screen.getByRole('button', { name: 'İş merkezi' }));
    const ad = await screen.findByLabelText('IM-1 iş merkezi adı');
    await waitFor(() => { expect(document.activeElement).toBe(ad); });
    expect((ad as HTMLInputElement).selectionEnd).toBe('Yeni iş merkezi'.length);
  });

  it('istasyon satırı açanı ve son düzenleyeni İşlem\'den önceki sütunda yazar; izi olmayan satırda çizgi kalır (5047)', async () => {
    const iz = { acan: { ad: 'Deneme Açan', zaman: '2026-12-01T09:00:00+03:00' }, duzenleyen: { ad: 'Deneme Düzenleyen', zaman: '2026-12-02T10:30:00+03:00' } };
    sunucuKur(OKUYUCU, {
      '/istasyonlar?pasifler=true': { istasyonlar: [{ ...ISTASYONLAR.istasyonlar[0]!, iz }, { ...ISTASYONLAR.istasyonlar[0]!, id: 12, kod: 'F-01', ad: 'Freze' }] },
    });
    goster(<Istasyonlar />);
    const satir = await screen.findByRole('row', { name: 'T-01' });
    const basliklar = within(satir.closest<HTMLElement>('[role="table"]')!).getAllByRole('columnheader').map((b) => b.textContent);
    expect(basliklar.slice(-2)).toEqual(['Açan / düzenleyen', 'İşlem']);
    const hucre = (s: HTMLElement) => within(s).getAllByRole('cell').at(-2)!;
    expect(within(hucre(satir)).getByTitle('Açan: Deneme Açan, 01.12.2026 09:00')).toBeTruthy();
    expect(within(hucre(satir)).getByTitle('Düzenleyen: Deneme Düzenleyen, 02.12.2026 10:30')).toBeTruthy();
    expect(hucre(screen.getByRole('row', { name: 'F-01' })).textContent).toBe('Açan / düzenleyen—');
  });

  it('iş merkezi, makine, ekip ve operasyon tipi listesi de açanı ve son düzenleyeni yazar (5047)', async () => {
    const iz = { acan: { ad: 'Deneme Açan', zaman: '2026-12-01T09:00:00+03:00' }, duzenleyen: { ad: 'Deneme Düzenleyen', zaman: '2026-12-02T10:30:00+03:00' } };
    const tip = { id: 1, kod: 'TRN', ad: 'Torna', grup: 'TAL', aktif: true, surum: 1, kisaltma: null, varsayilanAyarDk: null, varsayilanBirimDk: null, varsayilanIstasyonId: null, iz } as const;
    const izli = <T extends object>(kayitlar: readonly T[]) => kayitlar.map((k) => ({ ...k, iz }));
    const ekranlar = [
      [MERKEZ_SEKMESI, { '/is-merkezleri?pasifler=true': { isMerkezleri: izli(IS_MERKEZLERI.isMerkezleri) } }],
      ['/istasyonlar/makineler', { '/makineler?pasifler=true': { makineler: izli(MAKINELER.makineler) } }],
      ['/istasyonlar/personel', { '/ekipler?pasifler=true': { ekipler: izli(EKIPLER.ekipler) } }],
      ['/istasyonlar/operasyon-tipleri', { '/operasyon-tipleri?pasifler=true': { operasyonTipleri: [tip] } }],
    ] as const;
    for (const [adres, cevaplar] of ekranlar) {
      sunucuKur(OKUYUCU, cevaplar);
      goster(<Istasyonlar />, adres);
      expect((await screen.findAllByTitle('Açan: Deneme Açan, 01.12.2026 09:00')).length, adres).toBeGreaterThan(0);
      expect(screen.getAllByTitle('Düzenleyen: Deneme Düzenleyen, 02.12.2026 10:30').length, adres).toBeGreaterThan(0);
      cleanup();
    }
  });

  it('arama kod, ad ya da sorumluda bulur; CSV görünen satırları plan ayarı ve makine sayısıyla aktarır', async () => {
    sunucuKur(OKUYUCU, {
      '/istasyonlar?pasifler=true': { istasyonlar: [...ISTASYONLAR.istasyonlar, { ...ISTASYONLAR.istasyonlar[0]!, id: 12, kod: 'F-01', ad: 'Freze', sorumluAd: 'Deneme Şef' }] },
    });
    goster(<Istasyonlar />);
    await waitFor(() => { expect(screen.getByLabelText('T-01 verim').textContent).toBe('%85'); });
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'ŞEF' } });
    expect(screen.queryByRole('row', { name: 'T-01' })).toBeNull();
    expect(screen.getByRole('row', { name: 'F-01' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: '' } });
    const oku = csvYakala();
    fireEvent.click(screen.getByRole('button', { name: 'CSV indir' }));
    expect(await oku()).toEqual([
      '﻿"İş merkezi";"Kod";"Ad";"Tip";"Kapasite";"Sorumlu";"Verim %";"Operatör / makine";"Aktif makine";"Durum"',
      '"TORNA Torna Hattı";"T-01";"Torna Bir";"Talaşlı imalat";"Makine saati";"";"85";"0,5";"1";"Aktif"',
      '"TORNA Torna Hattı";"F-01";"Freze";"Talaşlı imalat";"Makine saati";"Deneme Şef";"100";"1";"0";"Aktif"',
    ]);
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'yok böyle' } });
    expect(screen.getByText('Aramaya uyan kayıt yok.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'CSV indir' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('Ayrıntı: kapasite kaynağı seçilmeden kayıt gitmez (IK4); pasif kişi sorumlu olamaz; üretim alanı gövdeye girer', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />);
    fireEvent.click(await screen.findByLabelText('Pasifleri göster'));
    const pencere = await ayrintiAc('K-01');
    expect(within(pencere).getByText('İstasyon düzenle')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect(POSTLAR(cagrilar)).toEqual([]);
    fireEvent.change(within(pencere).getByLabelText(/Kapasite kaynağı/), { target: { value: 'insan' } });
    const sorumlu = within(pencere).getByLabelText('Sorumlu');
    await waitFor(() => { expect(within(sorumlu).getByRole('option', { name: 'Deneme Usta' })).toBeTruthy(); });
    expect(within(sorumlu).queryByRole('option', { name: /Deneme Ayrılan/ })).toBeNull();
    fireEvent.change(sorumlu, { target: { value: '5' } });
    fireEvent.click(within(pencere).getByRole('checkbox', { name: 'Üretim alanı' }));
    // 4248 K: üretim kaynağı formda kendi Değiştir penceresiyle yazılır (geçiş komutu); istasyon gövdesine girmez.
    expect(within(pencere).getByText('Üretim kaynağı').closest('.tc-ist-kaynak')?.textContent).toBe('Üretim kaynağıTerminal');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toMatchObject({
      yol: '/istasyonlar/11/guncelle', govde: { kod: 'K-01', kapasiteKaynagi: 'insan', uretimAlani: true, sorumluKisiId: 5, aktif: false, surum: 1 },
    });
    expect((POSTLAR(cagrilar)[0]?.govde as Record<string, unknown>)['sayimKaynagi']).toBeUndefined();
  });

  it('Ayrıntı kişi paneli: atamalar yüzde ve tarihle listelenir; atama sözleşme gövdesiyle gider, aşım iletisi gösterilir', async () => {
    const cagrilar = sunucuKur(YONETICI);
    const asim = "Kişinin toplam yüzdesi 100'ü geçemez; bu atama için en çok %30 verilebilir.";
    const ortak = vi.mocked(fetch).getMockImplementation();
    vi.mocked(fetch).mockImplementation((adres, secenek) => {
      if (String(adres).endsWith('/istasyonlar/10/kisiler/ata')) {
        cagrilar.push({ yontem: 'POST', yol: '/istasyonlar/10/kisiler/ata', govde: JSON.parse(String(secenek?.body)) });
        return Promise.resolve(new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: asim }), { status: 409 }));
      }
      return ortak!(adres, secenek);
    });
    goster(<Istasyonlar />);
    await ayrintiAc('T-01');
    const panel = await screen.findByRole('region', { name: 'Kişiler' });
    const liste = await within(panel).findByRole('list', { name: 'Kişiler' });
    const satirlar = within(liste).getAllByRole('listitem');
    const satir = (ad: string) => satirlar.find((r) => within(r).queryByText(ad))!;
    expect(satir('Deneme Usta').textContent).toContain('%40 · 01.10.2026');
    expect(within(satir('Deneme Usta')).queryByText('Başlayacak')).toBeNull();
    // IS20: ileri tarihli atama "Başlayacak" diye görünür ve çıkarılabilir.
    expect(within(satir('Deneme Yeni')).getByText('Başlayacak')).toBeTruthy();
    expect(satir('Deneme Yeni').textContent).toContain('%20 · 01.12.2026');
    expect(within(liste).getByRole('button', { name: 'Deneme Yeni çıkar' })).toBeTruthy();
    const ata = within(panel).getByRole('button', { name: 'Ata' }) as HTMLButtonElement;
    expect(ata.disabled).toBe(true);
    expect(within(panel).queryByRole('option', { name: /Deneme Ayrılan/ })).toBeNull();
    fireEvent.change(within(panel).getByLabelText('Kişi'), { target: { value: '5' } });
    fireEvent.change(within(panel).getByLabelText('Yüzde'), { target: { value: '12,5' } });
    fireEvent.change(within(panel).getByLabelText(/Başlangıç/), { target: { value: '2026-11-01' } });
    fireEvent.click(ata);
    expect((await within(panel).findByRole('alert')).textContent).toBe(asim);
    expect(POSTLAR(cagrilar)[0]).toEqual({
      yontem: 'POST', yol: '/istasyonlar/10/kisiler/ata', govde: { kisiId: 5, yuzde: '12.5', baslangic: '2026-11-01' },
    });
  });

  it('E3k: çıkarmadan önce kaç ileri tarihli atamanın iptal olacağı gösterilir; onayla çıkış tarihi gider', async () => {
    const cagrilar = sunucuKur(YONETICI, {
      '/atama-iptalleri?tur=istasyon&hedefId=10&kisiId=5&baslangic=2026-10-20': {
        satirlar: [{ baslangic: '2026-11-01', yuzde: '30.00' }, { baslangic: '2026-12-01', yuzde: null }],
      } satisfies IptalOnizlemesiCevabi,
    });
    goster(<Istasyonlar />);
    await ayrintiAc('T-01');
    const panel = await screen.findByRole('region', { name: 'Kişiler' });
    fireEvent.click(await within(panel).findByRole('button', { name: 'Deneme Usta çıkar' }));
    const onay = await screen.findByRole('dialog', { name: 'Deneme Usta çıkarılsın mı?' });
    expect(await within(onay).findByText('İleri tarihli planlı atama yok.')).toBeTruthy();
    fireEvent.change(within(onay).getByLabelText(/Çıkış tarihi/), { target: { value: '2026-10-20' } });
    expect(await within(onay).findByText('2 ileri tarihli planlı atama iptal edilecek.')).toBeTruthy();
    fireEvent.click(within(onay).getByRole('button', { name: 'Çıkar' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/istasyonlar/10/kisiler/5/cikar', govde: { baslangic: '2026-10-20' } });
  });

  it('Ayrıntı plan ayarını salt okunur gösterir; ayarı olmayan istasyonda varsayılan yazar', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />);
    await ayrintiAc('T-01');
    const plan = await screen.findByRole('region', { name: 'Plan ayarı' });
    expect(plan.textContent).toContain('%85');
    expect(plan.textContent).toContain('01.10.2026 10:30, Deneme Planlamacı');
    expect(within(plan).queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(screen.getByLabelText('Pasifleri göster'));
    await ayrintiAc('K-01');
    const ikinci = await screen.findByRole('region', { name: 'Plan ayarı' });
    expect(ikinci.textContent).toContain('%100 (varsayılan)');
    expect(POSTLAR(cagrilar)).toEqual([]);
  });

  it('kullanımdaki kaydın silinmesi sunucu iletisiyle reddedilir ve pencerede gösterilir', async () => {
    sunucuKur(YONETICI);
    const ortak = vi.mocked(fetch).getMockImplementation();
    vi.mocked(fetch).mockImplementation((adres, secenek) => (String(adres).endsWith('/sil')
      ? Promise.resolve(new Response(JSON.stringify({ kod: 'BAGIMLI_KAYIT', mesaj: 'Kullanımdaki kayıt silinemez; pasife alın.' }), { status: 409 }))
      : ortak!(adres, secenek)));
    goster(<Istasyonlar />);
    await ayrintiAc('T-01');
    fireEvent.click(await screen.findByRole('button', { name: 'Sil' }));
    const onay = await screen.findByRole('dialog', { name: 'İstasyon silinsin mi?' });
    fireEvent.click(within(onay).getByRole('button', { name: 'Sil' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Kullanımdaki kayıt silinemez; pasife alın.');
  });
});

describe('toplu işlem, çoklu ekle ve süzgeç (#1296)', () => {
  it('kodDizisi son sayıyı basamağını koruyarak artırır; sayısız koda sıra ekler; 24 karakteri aşan ya da geçersiz adet üretmez', () => {
    expect(kodDizisi('cnc-08', 3)).toEqual(['CNC-08', 'CNC-09', 'CNC-10']);
    expect(kodDizisi('TORNA', 2)).toEqual(['TORNA-1', 'TORNA-2']);
    expect(kodDizisi('A'.repeat(23) + '9', 2)).toBeNull();
    expect(kodDizisi('CNC-01', 0)).toBeNull();
    expect(kodDizisi(' ', 2)).toBeNull();
  });

  it('istasyon tablosu iş merkezini yinelemez; operatör hücresi kısa yazar; aç ve kapat tek düğmedir (670)', async () => {
    sunucuKur(OKUYUCU);
    goster(<Istasyonlar />);
    const satir = await screen.findByRole('row', { name: 'T-01' });
    const tablo = satir.closest('[role="table"]') as HTMLElement;
    expect(within(tablo).getAllByRole('columnheader').map((h) => h.textContent)).not.toContain('İş merkezi');
    const operator = within(satir).getByLabelText('T-01 operatör ihtiyacı');
    expect(operator.textContent).toBe('1 / 2 tezgâh');
    expect(operator.getAttribute('title')).toBe('1 operatör 2 tezgâha bakar');
    expect(screen.queryByRole('button', { name: 'Hepsini aç' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Hepsini kapat' }));
    expect(screen.queryByRole('row', { name: 'T-01' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Hepsini aç' }));
    expect(screen.getByRole('row', { name: 'T-01' })).toBeTruthy();
  });

  it('istasyon süzgeci sorumlusuz olanları ayırır; sayısı sıfır olan süzgeç görünmez (670)', async () => {
    sunucuKur(OKUYUCU);
    goster(<Istasyonlar />);
    await screen.findByRole('row', { name: 'T-01' });
    const suzgecler = screen.getByRole('group', { name: 'Süzgeçler' });
    // Örnekte her aktif istasyonun aktif makinesi ve kapasite kaynağı var: o iki süzgeç sıfırdır, gösterilmez.
    expect(within(suzgecler).queryByRole('button', { name: /Makinesi yok/ })).toBeNull();
    expect(within(suzgecler).queryByRole('button', { name: /Kapasite seçilmemiş/ })).toBeNull();
    fireEvent.click(within(suzgecler).getByRole('button', { name: /Sorumlusu yok 1/ }));
    expect(screen.getByRole('row', { name: 'T-01' })).toBeTruthy();
    expect(within(suzgecler).getByRole('button', { name: /Sorumlusu yok/ }).getAttribute('aria-pressed')).toBe('true');
  });

  it('seçilen istasyonlar tek komutla iş merkezine taşınır ve pasife alınır; okuyucuda seçim yoktur', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'T-01 seç' }));
    const cubuk = screen.getByRole('region', { name: 'Toplu işlem' });
    await seciciSec('Seçilenleri iş merkezine taşı', /TORNA/, cubuk);
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/istasyonlar/toplu-tasi', govde: { isMerkeziId: 1, kayitlar: [{ id: 10, surum: 1 }] } });
    fireEvent.click(await screen.findByRole('checkbox', { name: 'T-01 seç' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pasife al' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]).toEqual({ yontem: 'POST', yol: '/istasyonlar/toplu-aktiflik', govde: { aktif: false, kayitlar: [{ id: 10, surum: 1 }] } });
    cleanup();
    sunucuKur(OKUYUCU);
    goster(<Istasyonlar />);
    await screen.findByRole('row', { name: 'T-01' });
    expect(screen.queryByRole('checkbox', { name: 'T-01 seç' })).toBeNull();
  });

  const ACIK_ISLER = {
    toplam: 6,
    isler: [
      { istasyonId: 10, emirNo: 'ORN-UE-1', opNo: 20, ad: 'Tornalama', suruyor: true },
      { istasyonId: 10, emirNo: 'ORN-UE-2', opNo: null, ad: null, suruyor: false },
    ],
  } satisfies IstasyonAcikIsleriCevabi;

  it('4967: açık işi olan istasyon kapatılırken işler gösterilir; vazgeçince yazılmaz, onaylayınca kapanır', async () => {
    const cagrilar = sunucuKur(YONETICI, { '/istasyonlar/acik-isler?idler=10': ACIK_ISLER });
    goster(<Istasyonlar />);
    fireEvent.click(await screen.findByRole('button', { name: 'T-01 düzenle' }));
    fireEvent.click(screen.getByRole('button', { name: 'T-01 aktif' }));
    const pencere = await screen.findByRole('dialog', { name: 'T-01 pasife alınsın mı?' });
    expect(within(pencere).getByText('6 açık iş var.')).toBeTruthy();
    expect(within(pencere).getAllByRole('listitem').map((x) => x.textContent)).toEqual(['ORN-UE-1OP 20 TornalamaSürüyor', 'ORN-UE-2Tek adım']);
    expect(within(pencere).getByText('İlk 2 iş gösteriliyor.')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    expect(POSTLAR(cagrilar)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'T-01 aktif' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'T-01 pasife alınsın mı?' })).getByRole('button', { name: 'Pasife al' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toMatchObject({ yol: '/istasyonlar/10/guncelle', govde: { aktif: false } });
  });

  it('4967: açık işler okunamazsa sessizce kapanmaz; toplu kapatmada da sorulur', async () => {
    const cagrilar = sunucuKur(YONETICI, { '/istasyonlar/acik-isler?idler=10': ACIK_ISLER });
    goster(<Istasyonlar />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'T-01 seç' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pasife al' }));
    expect(await screen.findByRole('dialog', { name: 'T-01 pasife alınsın mı?' })).toBeTruthy();
    expect(POSTLAR(cagrilar)).toHaveLength(0);
    cleanup();
    const asil = sunucuKur(YONETICI);
    const oku = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn((adres: string, secenek: RequestInit = {}) => (adres.includes('/acik-isler')
      ? Promise.resolve(new Response(JSON.stringify({ kod: 'SUNUCU', mesaj: 'Hata' }), { status: 500 })) : oku(adres, secenek))));
    goster(<Istasyonlar />);
    fireEvent.click(await screen.findByRole('button', { name: 'T-01 ayrıntı' }));
    const form = await screen.findByRole('dialog', { name: 'İstasyon düzenle' });
    fireEvent.click(within(form).getByRole('checkbox', { name: 'Aktif' }));
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText(/Açık işler okunamadı/)).toBeTruthy();
    expect(POSTLAR(asil)).toHaveLength(0);
  });

  it('4967: yalnız pasif istasyon seçiliyken "Pasife al" kapalıdır', async () => {
    const liste = structuredClone(ISTASYONLAR);
    liste.istasyonlar[0]!.aktif = false;
    sunucuKur(YONETICI, { '/istasyonlar?pasifler=true': liste });
    goster(<Istasyonlar />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Pasifleri göster' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'T-01 seç' }));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Pasife al' }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Aktif yap' }).disabled).toBe(false);
  });

  it('4967: kapatılan istasyon "Pasifleri göster" kapalıyken de Pasif rozetiyle yerinde kalır', async () => {
    const liste = structuredClone(ISTASYONLAR);
    const asil = sunucuKur(YONETICI, { '/istasyonlar?pasifler=true': liste });
    goster(<Istasyonlar />);
    fireEvent.click(await screen.findByRole('button', { name: 'T-01 düzenle' }));
    liste.istasyonlar[0]!.aktif = false;
    fireEvent.click(screen.getByRole('button', { name: 'T-01 aktif' }));
    await waitFor(() => { expect(POSTLAR(asil)).toHaveLength(1); });
    fireEvent.click(screen.getByRole('button', { name: 'T-01 düzenlemeyi bitir' }));
    expect(await within(screen.getByRole('row', { name: 'T-01' })).findByText('Pasif')).toBeTruthy();
    expect((screen.getByLabelText('Pasifleri göster') as HTMLInputElement).checked).toBe(false);
    expect(screen.queryByRole('row', { name: 'K-01' })).toBeNull();
  });

  it('çoklu istasyon ekle iş merkezi ve kapasite kaynağıyla tek komut gönderir; kapasite seçilmeden gitmez; sunucu reddi pencerede kalır', async () => {
    const neden = 'TORNA-02: Bu kod kullanılıyor.';
    const cagrilar = sunucuKur(YONETICI);
    const ortak = vi.mocked(fetch).getMockImplementation();
    let ilk = true;
    vi.mocked(fetch).mockImplementation((adres, secenek) => {
      if (String(adres).endsWith('/istasyonlar/coklu-ekle') && ilk) {
        ilk = false;
        void ortak!(adres, secenek);
        return Promise.resolve(new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: neden }), { status: 409 }));
      }
      return ortak!(adres, secenek);
    });
    goster(<Istasyonlar />);
    fireEvent.click(await screen.findByRole('button', { name: 'TORNA için çoklu istasyon ekle' }));
    const pencere = await screen.findByRole('dialog', { name: 'TORNA için çoklu istasyon ekle' });
    fireEvent.change(within(pencere).getByLabelText('Adet'), { target: { value: '2' } });
    fireEvent.change(within(pencere).getByLabelText(/Kapasite kaynağı/), { target: { value: '' } });
    expect((within(pencere).getByRole('button', { name: '2 kayıt ekle' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(pencere).getByLabelText(/Kapasite kaynağı/), { target: { value: 'insan' } });
    fireEvent.click(within(pencere).getByRole('button', { name: '2 kayıt ekle' }));
    expect((await within(pencere).findByRole('alert')).textContent).toBe(neden);
    expect(POSTLAR(cagrilar)[0]).toEqual({
      yontem: 'POST',
      yol: '/istasyonlar/coklu-ekle',
      govde: { kayitlar: [{ kod: 'TORNA-01', ad: 'Torna Hattı hücresi 1' }, { kod: 'TORNA-02', ad: 'Torna Hattı hücresi 2' }], isMerkeziId: 1, kapasiteKaynagi: 'insan' },
    });
    fireEvent.click(within(pencere).getByRole('button', { name: '2 kayıt ekle' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'TORNA için çoklu istasyon ekle' })).toBeNull(); });
  });
});

describe('makineler bölümü (#1109, IS25)', () => {
  it('makineler tek listede, ağaç istasyona ya da istasyonsuza daraltır; girilmemiş durum uydurulmaz; durum okunamazsa "Alınamadı"', async () => {
    sunucuKur(OKUYUCU);
    goster(<Istasyonlar />, '/istasyonlar/makineler');
    const tablo = await screen.findByRole('table', { name: 'Makineler' });
    expect(within(tablo).getByRole('row', { name: 'M-02' })).toBeTruthy();
    await waitFor(() => { expect(within(within(tablo).getByRole('row', { name: 'M-02' })).getByText('Arıza')).toBeTruthy(); });
    expect(within(within(tablo).getByRole('row', { name: 'M-02' })).getByText('Mil arızası')).toBeTruthy();
    expect(within(within(tablo).getByRole('row', { name: 'M-01' })).getByText('Girilmemiş')).toBeTruthy();
    // Okuyucuda düzenleme, seçim ve ekleme yoktur.
    expect(screen.queryByRole('button', { name: 'M-01 düzenle' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'M-01 seç' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yeni makine' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Çoklu ekle' })).toBeNull();
    const agac = screen.getByRole('navigation', { name: 'İş merkezleri ve istasyonlar' });
    fireEvent.click(within(agac).getByRole('button', { name: 'İstasyonsuz' }));
    expect(screen.queryByRole('row', { name: 'M-02' })).toBeNull();
    expect(screen.getByRole('row', { name: 'M-01' })).toBeTruthy();
    fireEvent.click(within(agac).getByRole('button', { name: 'TORNA istasyonlarını göster' }));
    fireEvent.click(within(agac).getByRole('button', { name: 'T-01 Torna Bir' }));
    expect(screen.queryByRole('row', { name: 'M-01' })).toBeNull();
    fireEvent.click(within(agac).getByRole('button', { name: 'Tümü' }));
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'arızalı' } });
    expect(screen.queryByRole('row', { name: 'M-01' })).toBeNull();
    cleanup();
    sunucuKur(OKUYUCU);
    const ortak = vi.mocked(fetch).getMockImplementation();
    vi.mocked(fetch).mockImplementation((adres, secenek) => (String(adres).endsWith('/makine-durumlari')
      ? Promise.resolve(new Response('{}', { status: 500 })) : ortak!(adres, secenek)));
    goster(<Istasyonlar />, '/istasyonlar/makineler');
    await screen.findByRole('table', { name: 'Makineler' });
    await waitFor(() => { expect(screen.getAllByText('Alınamadı')).toHaveLength(2); });
  });

  it('IST-2: pasif iş merkezinde ya da pasif istasyonda kalmış aktif makine ağaçta soluk dalına düşer; "Tümü" listedeki sayıdır', async () => {
    const eskiIstasyon = { ...ISTASYONLAR.istasyonlar[0], id: 12, kod: 'E-01', ad: 'Eski Tezgah Yeri', isMerkeziId: 2 };
    const makine = (id: number, kod: string, istasyonId: number) => ({ ...MAKINELER.makineler[0], id, kod, ad: `Deneme ${kod}`, istasyonId });
    sunucuKur(OKUYUCU, {
      '/istasyonlar?pasifler=true': { istasyonlar: [...ISTASYONLAR.istasyonlar, eskiIstasyon] },
      '/makineler?pasifler=true': { makineler: [...MAKINELER.makineler, makine(22, 'M-03', 12), makine(23, 'M-04', 11)] },
    });
    goster(<Istasyonlar />, '/istasyonlar/makineler');
    const tablo = await screen.findByRole('table', { name: 'Makineler' });
    await waitFor(() => { expect(within(tablo).getByRole('row', { name: 'M-03' })).toBeTruthy(); });
    const agac = screen.getByRole('navigation', { name: 'İş merkezleri ve istasyonlar' });
    const sayi = (etiket: string) => within(agac).getByRole('button', { name: etiket }).querySelector('.tc-ist-calc')?.textContent;
    expect(sayi('Tümü')).toBe('4');
    expect(sayi('ESKI Eski Hat')).toBe('1');
    expect(sayi('TORNA Torna Hattı')).toBe('2');
    expect(within(agac).getByRole('button', { name: 'ESKI Eski Hat' }).className).toContain('tc-ist-soluk');
    fireEvent.click(within(agac).getByRole('button', { name: 'ESKI Eski Hat' }));
    expect(screen.getByRole('row', { name: 'M-03' })).toBeTruthy();
    expect(screen.queryByRole('row', { name: 'M-04' })).toBeNull();
    fireEvent.click(within(agac).getByRole('button', { name: 'TORNA istasyonlarını göster' }));
    fireEvent.click(within(agac).getByRole('button', { name: 'K-01 Kalite Masası' }));
    expect(screen.getByRole('row', { name: 'M-04' })).toBeTruthy();
  });

  it('süzgeç durumları ayırır, ağaçta arızalı sayısı görünür; okuma kipindeki satır "Düzenle" ile açılır', async () => {
    sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar/makineler');
    await screen.findByRole('table', { name: 'Makineler' });
    const suzgecler = screen.getByRole('group', { name: 'Süzgeçler' });
    await waitFor(() => { expect((within(suzgecler).getByRole('button', { name: /Arızalı/ }) as HTMLButtonElement).disabled).toBe(false); });
    expect(screen.getAllByTitle('1 arızalı').length).toBeGreaterThan(0);
    fireEvent.click(within(suzgecler).getByRole('button', { name: /Durumu girilmemiş/ }));
    expect(screen.queryByRole('row', { name: 'M-02' })).toBeNull();
    expect(screen.getByRole('row', { name: 'M-01' })).toBeTruthy();
    fireEvent.click(within(suzgecler).getByRole('button', { name: /Durumu girilmemiş/ }));
    expect(screen.queryByLabelText('M-01 adı')).toBeNull();
    await duzenle('M-01');
    expect((screen.getByLabelText('M-01 adı') as HTMLInputElement).value).toBe('Deneme Tezgahı');
    fireEvent.click(screen.getByRole('button', { name: 'M-01 düzenlemeyi bitir' }));
    expect(screen.queryByLabelText('M-01 adı')).toBeNull();
  });

  it('çalışma durumu satırda ayrı komutla, not ve okunan sürümle gider; girilmemişte sürüm 0; not durumsuz yazılamaz', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar/makineler');
    await screen.findByRole('table', { name: 'Makineler' });
    await waitFor(() => { expect(screen.getAllByText('Arıza').length).toBeGreaterThan(0); });
    await duzenle('M-01');
    await duzenle('M-02');
    const durum = screen.getByLabelText('M-02 çalışma durumu');
    expect((durum as HTMLSelectElement).value).toBe('ariza');
    expect((screen.getByLabelText('M-01 notu') as HTMLInputElement).disabled).toBe(true);
    fireEvent.change(durum, { target: { value: 'bakim' } });
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/makineler/21/durum', govde: { durum: 'bakim', aciklama: 'Mil arızası', surum: 3 } });
    await waitFor(() => { expect((screen.getByLabelText('M-02 notu') as HTMLInputElement).disabled).toBe(false); });
    hucreYaz('M-02 notu', 'Periyodik bakım');
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]?.govde).toEqual({ durum: 'ariza', aciklama: 'Periyodik bakım', surum: 3 });
    await waitFor(() => { expect((screen.getByLabelText('M-01 çalışma durumu') as HTMLSelectElement).disabled).toBe(false); });
    fireEvent.change(screen.getByLabelText('M-01 çalışma durumu'), { target: { value: 'calisir' } });
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(3); });
    expect(POSTLAR(cagrilar)[2]).toEqual({ yontem: 'POST', yol: '/makineler/20/durum', govde: { durum: 'calisir', aciklama: null, surum: 0 } });
  });

  it('263 a: yalnız durum yazabilen satırı açmadan durum ve not değiştirir; tanım düzenleme, seçim ve ekleme ona yok', async () => {
    const cagrilar = sunucuKur({ id: 3, ad: 'Deneme Bakımcı', islemler: ['sayfa.istasyonlar', 'istasyonlar.makine-durumu'] });
    goster(<Istasyonlar />, '/istasyonlar/makineler');
    await screen.findByRole('table', { name: 'Makineler' });
    await waitFor(() => { expect((screen.getByLabelText('M-02 çalışma durumu') as HTMLSelectElement).disabled).toBe(false); });
    expect(screen.queryByRole('button', { name: /Düzenle/ })).toBeNull();
    expect(screen.queryByLabelText('M-02 kodu')).toBeNull();
    expect(screen.queryByLabelText('M-02 seç')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yeni makine' })).toBeNull();
    fireEvent.change(screen.getByLabelText('M-02 çalışma durumu'), { target: { value: 'calisir' } });
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/makineler/21/durum', govde: { durum: 'calisir', aciklama: 'Mil arızası', surum: 3 } });
  });

  it('makine aranabilir istasyon seçimiyle taşınır (tam kayıt, okunan sürüm); pasif istasyon seçenekte yok; yeni makine ağaçtaki istasyonun altında açılır', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar/makineler');
    await duzenle('M-01');
    fireEvent.click(screen.getByRole('button', { name: 'M-01 istasyonu' }));
    expect(screen.queryByRole('option', { name: /K-01/ })).toBeNull();
    fireEvent.change(screen.getByLabelText('M-01 istasyonu ara'), { target: { value: 'torna bir' } });
    fireEvent.click((await screen.findAllByRole('option', { name: /T-01/ }))[0] as HTMLElement);
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({
      yontem: 'POST',
      yol: '/makineler/20/guncelle',
      govde: {
        kod: 'M-01', ad: 'Deneme Tezgahı', tur: null, markaModel: null, seriNo: null, baglantiTuru: null, baglantiAdresi: null, aktif: true, surum: 1, istasyonId: 10,
      },
    });
    const agac = screen.getByRole('navigation', { name: 'İş merkezleri ve istasyonlar' });
    fireEvent.click(within(agac).getByRole('button', { name: 'TORNA istasyonlarını göster' }));
    fireEvent.click(within(agac).getByRole('button', { name: 'T-01 Torna Bir' }));
    await waitFor(() => { expect((screen.getByRole('button', { name: 'T-01 için yeni makine' }) as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(screen.getByRole('button', { name: 'T-01 için yeni makine' }));
    // Düğme doğrudan kayıt açmaz: form ağaçtaki istasyonla dolu gelir.
    const pencere = await screen.findByRole('dialog', { name: 'Yeni makine' });
    expect(POSTLAR(cagrilar)).toHaveLength(1);
    expect((within(pencere).getByRole('button', { name: 'Yeni makinenin istasyonu' })).textContent).toContain('T-01');
    fireEvent.change(within(pencere).getByLabelText(/Makine adı/), { target: { value: 'Torna Tezgahı' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]).toEqual({ yontem: 'POST', yol: '/makineler', govde: { kod: 'T-01-M-1', ad: 'Torna Tezgahı', tur: null, istasyonId: 10 } });
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Yeni makine' })).toBeNull(); });
  });

  it('yeni makine formu istasyonsuz kaydetmez; istasyon seçilince tek komut gider', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar/makineler');
    await screen.findByRole('table', { name: 'Makineler' });
    fireEvent.click(screen.getByRole('button', { name: 'Yeni makine' }));
    const pencere = await screen.findByRole('dialog', { name: 'Yeni makine' });
    fireEvent.change(within(pencere).getByLabelText(/Makine adı/), { target: { value: 'Freze Tezgahı' } });
    fireEvent.click(within(pencere).getByRole('checkbox', { name: 'Bu makine için yeni istasyon aç' }));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect(await within(pencere).findByText(/İstasyon seçin; istasyonsuz makine plana iş almaz/)).toBeTruthy();
    expect(POSTLAR(cagrilar)).toHaveLength(0);
    await seciciSec('Yeni makinenin istasyonu', /T-01/, pencere);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/makineler', govde: { kod: 'MK-1', ad: 'Freze Tezgahı', tur: null, istasyonId: 10 } });
  });

  it('2902 madde 6: istasyonu seçili olmayan yeni makine varsayılan olarak kendi istasyonuyla açılır; iş merkezi tekse seçili gelir', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar/makineler');
    await screen.findByRole('table', { name: 'Makineler' });
    fireEvent.click(screen.getByRole('button', { name: 'Yeni makine' }));
    const pencere = await screen.findByRole('dialog', { name: 'Yeni makine' });
    expect((within(pencere).getByRole('checkbox', { name: 'Bu makine için yeni istasyon aç' }) as HTMLInputElement).checked).toBe(true);
    expect(within(pencere).queryByRole('button', { name: 'Yeni makinenin istasyonu' })).toBeNull();
    const merkez = within(pencere).getByLabelText(/Yeni istasyonun iş merkezi/) as HTMLSelectElement;
    expect(merkez.value).toBe('1');
    fireEvent.change(merkez, { target: { value: '' } });
    fireEvent.change(within(pencere).getByLabelText(/Makine adı/), { target: { value: 'Freze Tezgahı' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    // Zorunlu seçim boşken kayıt gitmez.
    expect(merkez.validity.valid).toBe(false);
    expect(POSTLAR(cagrilar)).toHaveLength(0);
    fireEvent.change(merkez, { target: { value: '1' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({
      yontem: 'POST', yol: '/makineler', govde: { kod: 'MK-1', ad: 'Freze Tezgahı', tur: null, istasyonId: null, yeniIstasyonIsMerkeziId: 1 },
    });
  });

  it('2902 madde 6: çoklu ekle varsayılan olarak her makineye kendi istasyonunu açtırır', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar/makineler');
    await screen.findByRole('table', { name: 'Makineler' });
    fireEvent.click(screen.getByRole('button', { name: 'Çoklu ekle' }));
    const pencere = await screen.findByRole('dialog', { name: 'Çoklu makine ekle' });
    fireEvent.change(within(pencere).getByLabelText('İlk kod'), { target: { value: 'CNC-09' } });
    fireEvent.change(within(pencere).getByLabelText('Adet'), { target: { value: '2' } });
    fireEvent.change(within(pencere).getByLabelText('Ad'), { target: { value: 'Dik işleme' } });
    fireEvent.click(within(pencere).getByRole('button', { name: '2 kayıt ekle' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({
      yontem: 'POST', yol: '/makineler/coklu-ekle',
      govde: { kayitlar: [{ kod: 'CNC-09', ad: 'Dik işleme 1' }, { kod: 'CNC-10', ad: 'Dik işleme 2' }], tur: null, istasyonId: null, yeniIstasyonIsMerkeziId: 1 },
    });
  });

  it('toplu taşıma, durum ve pasife alma seçilenleri tek komutla okunan sürümlerle gönderir; durum sürümü durum satırından, girilmemişte 0', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar/makineler');
    await screen.findByRole('table', { name: 'Makineler' });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Görünenlerin hepsini seç' }));
    const cubuk = screen.getByRole('region', { name: 'Toplu işlem' });
    expect(within(cubuk).getByText('2 seçili')).toBeTruthy();
    await seciciSec('Seçilenleri istasyona taşı', /T-01/, cubuk);
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({
      yontem: 'POST', yol: '/makineler/toplu-tasi', govde: { istasyonId: 10, kayitlar: [{ id: 20, surum: 1 }, { id: 21, surum: 1 }] },
    });
    // Başarılı komut seçimi boşaltır.
    await waitFor(() => { expect(screen.queryByRole('region', { name: 'Toplu işlem' })).toBeNull(); });
    fireEvent.click(screen.getByRole('checkbox', { name: 'M-01 seç' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'M-02 seç' }));
    await waitFor(() => { expect((screen.getByLabelText('Seçilenlere durum ver') as HTMLSelectElement).disabled).toBe(false); });
    fireEvent.change(screen.getByLabelText('Seçilenlere durum ver'), { target: { value: 'bakim' } });
    fireEvent.click(screen.getByRole('button', { name: 'Durumu uygula' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]).toEqual({
      yontem: 'POST', yol: '/makineler/toplu-durum', govde: { durum: 'bakim', kayitlar: [{ id: 20, surum: 0 }, { id: 21, surum: 3 }] },
    });
    fireEvent.click(await screen.findByRole('checkbox', { name: 'M-02 seç' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pasife al' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(3); });
    expect(POSTLAR(cagrilar)[2]).toEqual({ yontem: 'POST', yol: '/makineler/toplu-aktiflik', govde: { aktif: false, kayitlar: [{ id: 21, surum: 1 }] } });
  });

  it('toplu komutun reddi hiçbir kaydın değişmediğini söyler, nedenini reddedilen satırda gösterir; seçim kalır', async () => {
    const neden = 'M-02: Kayıt başkası tarafından değiştirildi.';
    sunucuKur(YONETICI);
    const ortak = vi.mocked(fetch).getMockImplementation();
    vi.mocked(fetch).mockImplementation((adres, secenek) => (String(adres).endsWith('/makineler/toplu-aktiflik')
      ? Promise.resolve(new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: neden, ayrinti: { kayitId: 21 } }), { status: 409 })) : ortak!(adres, secenek)));
    goster(<Istasyonlar />, '/istasyonlar/makineler');
    await screen.findByRole('table', { name: 'Makineler' });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Görünenlerin hepsini seç' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pasife al' }));
    const cubuk = screen.getByRole('region', { name: 'Toplu işlem' });
    expect((await within(cubuk).findByRole('alert')).textContent).toContain('Hiçbir kayıt değişmedi.');
    const satir = screen.getByRole('row', { name: 'M-02' }).parentElement as HTMLElement;
    expect(satir.className).toContain('tc-ist-satir-red');
    expect(within(satir).getByText(neden)).toBeTruthy();
    expect(within(cubuk).getByText('2 seçili')).toBeTruthy();
  });

  it('çoklu ekle kodları ilk koddan üretir, kullanılan kodu işaretler ve göndermez; geçerli dizi tek komutla gider', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar/makineler');
    await screen.findByRole('table', { name: 'Makineler' });
    fireEvent.click(screen.getByRole('button', { name: 'Çoklu ekle' }));
    const pencere = await screen.findByRole('dialog', { name: 'Çoklu makine ekle' });
    fireEvent.change(within(pencere).getByLabelText('İlk kod'), { target: { value: 'M-01' } });
    fireEvent.change(within(pencere).getByLabelText('Adet'), { target: { value: '3' } });
    expect(within(pencere).getByText('2 kod kullanılıyor; ilk kodu değiştirin.')).toBeTruthy();
    expect((within(pencere).getByRole('button', { name: '3 kayıt ekle' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(pencere).getByLabelText('İlk kod'), { target: { value: 'CNC-09' } });
    fireEvent.change(within(pencere).getByLabelText('Ad'), { target: { value: 'Dik işleme' } });
    fireEvent.change(within(pencere).getByLabelText('Tür'), { target: { value: 'CNC dik' } });
    fireEvent.click(within(pencere).getByRole('checkbox', { name: 'Bu makine için yeni istasyon aç' }));
    await seciciSec('Eklenecek makinelerin istasyonu', /T-01/, pencere);
    expect(within(pencere).getByText('CNC-11')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: '3 kayıt ekle' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({
      yontem: 'POST',
      yol: '/makineler/coklu-ekle',
      govde: {
        kayitlar: [{ kod: 'CNC-09', ad: 'Dik işleme 1' }, { kod: 'CNC-10', ad: 'Dik işleme 2' }, { kod: 'CNC-11', ad: 'Dik işleme 3' }],
        tur: 'CNC dik', istasyonId: 10,
      },
    });
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Çoklu makine ekle' })).toBeNull(); });
  });

  it('"Haritada göster" yalnız Fabrika Haritası yetkisiyle görünür; adres yerleşmemişleri ve seçili istasyonu taşır', async () => {
    sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar/makineler');
    await screen.findByRole('table', { name: 'Makineler' });
    expect(screen.queryByRole('link', { name: 'Haritada göster' })).toBeNull();
    cleanup();
    sunucuKur({ ...YONETICI, islemler: [...YONETICI.islemler, 'sayfa.atolye'] });
    goster(<Istasyonlar />, '/istasyonlar/makineler');
    const baglanti = await screen.findByRole('link', { name: 'Haritada göster' });
    expect(baglanti.getAttribute('href')).toBe('/atolye?suzgec=yerlesmemis');
    const agac = screen.getByRole('navigation', { name: 'İş merkezleri ve istasyonlar' });
    fireEvent.click(within(agac).getByRole('button', { name: 'TORNA istasyonlarını göster' }));
    fireEvent.click(within(agac).getByRole('button', { name: 'T-01 Torna Bir' }));
    expect(screen.getByRole('link', { name: 'Haritada göster' }).getAttribute('href')).toBe('/atolye?suzgec=yerlesmemis&istasyon=10');
  });

  it('4248 K: makine formu kendi kaynağını ve elle seçimini, boş elle seçiminde istasyonun elle seçimini gösterir', async () => {
    sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar/makineler');
    const alan = async (kod: string) => (await ayrintiAc(kod)).querySelector('.tc-ist-kaynak')?.textContent;
    expect(await alan('M-02')).toBe('Üretim kaynağıSmartES');
    cleanup();
    const m02 = MAKINELER.makineler[1] as { uretimElle?: boolean | null };
    m02.uretimElle = true;
    try {
      sunucuKur(YONETICI);
      goster(<Istasyonlar />, '/istasyonlar/makineler');
      expect(await alan('M-02')).toBe('Üretim kaynağıSmartES + Elle');
    } finally {
      m02.uretimElle = null;
    }
  });

  it('Ayrıntı: bağlantı türü seçilmeden adres girilemez; tür kalkınca adres temizlenir', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar/makineler');
    const pencere = await ayrintiAc('M-01');
    const adres = within(pencere).getByLabelText('Bağlantı adresi') as HTMLInputElement;
    expect(adres.disabled).toBe(true);
    fireEvent.change(within(pencere).getByLabelText('Bağlantı türü'), { target: { value: 'opcua' } });
    expect(adres.disabled).toBe(false);
    fireEvent.change(adres, { target: { value: 'opc.tcp://sunucu:4840' } });
    fireEvent.change(within(pencere).getByLabelText('Bağlantı türü'), { target: { value: '' } });
    expect(adres.value).toBe('');
    fireEvent.change(within(pencere).getByLabelText('Bağlantı türü'), { target: { value: 'focas' } });
    fireEvent.change(adres, { target: { value: '192.0.2.5' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toMatchObject({
      yol: '/makineler/20/guncelle', govde: { kod: 'M-01', istasyonId: null, baglantiTuru: 'focas', baglantiAdresi: '192.0.2.5', surum: 1 },
    });
  });

  it('Ayrıntı penceresinde durum değiştireni ve zamanıyla görünür', async () => {
    sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar/makineler');
    await ayrintiAc('M-02');
    const panel = await screen.findByRole('region', { name: 'Çalışma durumu' });
    expect(within(panel).getByText('Şu an').nextElementSibling?.textContent).toBe('Arıza');
    expect(within(panel).getByText('02.10.2026 11:00, Deneme Bakımcı')).toBeTruthy();
  });
});

describe('personel bölümü (#1109, IS25)', () => {
  const KISI_YAZAN: Kullanici = { ...YONETICI, islemler: [...YONETICI.islemler, 'ik.personel-yaz'] };
  const kisitlar = {
    '/kisi-is-merkezleri/5': { isMerkeziIdleri: [] } satisfies KisiIsMerkezleriCevabi,
    '/kisi-is-merkezleri/7': { isMerkeziIdleri: [1] } satisfies KisiIsMerkezleriCevabi,
  };
  const kart = (ad: string) => screen.findByRole('article', { name: ad });

  it('kişiler iş merkezine göre gruplu, atama ve yetkinlik kartta; okuyucu yalnız görür, kişi listesi istenmez', async () => {
    const cagrilar = sunucuKur(OKUYUCU);
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const grup = await screen.findByRole('region', { name: 'TORNA Torna Hattı' });
    const usta = within(grup).getByRole('article', { name: 'Deneme Usta' });
    expect(usta.textContent).toContain('T-01 istasyonu %40');
    // Yalnız ileri tarihli ataması olan kişi bugün bir iş merkezinde sayılmaz.
    const atanmamis = screen.getByRole('region', { name: 'İş merkezi atanmamış' });
    expect(within(atanmamis).getByRole('article', { name: 'Deneme Yeni' }).textContent).toContain('T-01 istasyonu %20 (başlayacak)');
    expect(within(within(usta).getByRole('group', { name: 'Deneme Usta yetkinliği' })).getByText('T-01')).toBeTruthy();
    expect(within(usta).queryByRole('button', { name: /yetkinliğini kaldır/ })).toBeNull();
    expect(within(usta).queryByRole('button', { name: 'Deneme Usta için yetkinlik ekle' })).toBeNull();
    expect(within(usta).queryByRole('button', { name: /atamasını kaldır/ })).toBeNull();
    expect(within(usta).queryByLabelText('Deneme Usta için atanacak yer')).toBeNull();
    expect(within(usta).queryByRole('group', { name: 'Deneme Usta iş merkezi kısıtı' })).toBeNull();
    expect(screen.queryByRole('article', { name: 'Deneme Ayrılan' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Kişi' })).toBeNull();
    expect(cagrilar.map((c) => c.yol)).not.toContain('/kisi-secenekleri');
    expect(cagrilar.some((c) => c.yol.startsWith('/kisi-is-merkezleri'))).toBe(false);
    fireEvent.change(screen.getByLabelText('Kişi ara'), { target: { value: 'yeni' } });
    expect(screen.queryByRole('article', { name: 'Deneme Usta' })).toBeNull();
  });

  it('amir (252 a) başkasının iş merkezi kısıtını karttan değiştirir; kendi kısıtını görür ama değiştiremez (245 a)', async () => {
    const AMIR: Kullanici = { id: 7, ad: 'Deneme Yeni', islemler: ['sayfa.istasyonlar', 'arkon.amir'] };
    const cagrilar = sunucuKur(AMIR, kisitlar);
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const usta = await kart('Deneme Usta');
    const baskasi = within(usta).getByRole('group', { name: 'Deneme Usta iş merkezi kısıtı' });
    await waitFor(() => { expect((within(baskasi).getByRole('button', { name: 'TORNA Torna Hattı' }) as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(within(baskasi).getByRole('button', { name: 'TORNA Torna Hattı' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toEqual([{ yontem: 'POST', yol: '/kisi-is-merkezleri/5/belirle', govde: { isMerkeziIdleri: [1] } }]); });
    const kendi = within(await kart('Deneme Yeni')).getByRole('group', { name: 'Deneme Yeni iş merkezi kısıtı' });
    await waitFor(() => { expect(within(kendi).getByRole('button', { name: 'TORNA Torna Hattı' }).getAttribute('aria-pressed')).toBe('true'); });
    expect((within(kendi).getByRole('button', { name: 'TORNA Torna Hattı' }) as HTMLButtonElement).disabled).toBe(true);
    // Amir atama ve yetkinlik yazamaz: yalnız kısıt açılır.
    expect(within(usta).queryByRole('button', { name: 'Ata' })).toBeNull();
  });

  it('yazan kişiyi atar, önizlemeli onayla çıkarır, yetkinliğini ve iş merkezi kısıtını karttan değiştirir', async () => {
    const cagrilar = sunucuKur(YONETICI, kisitlar);
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const usta = await kart('Deneme Usta');
    const bos = () => waitFor(() => { expect((within(usta).getByRole('button', { name: 'Deneme Usta: T-01 yetkinliğini kaldır' }) as HTMLButtonElement).disabled).toBe(false); });
    await bos();
    // Pasif iş merkezi kısıt seçeneği olarak sunulmaz.
    const kisit = within(usta).getByRole('group', { name: 'Deneme Usta iş merkezi kısıtı' });
    expect(within(kisit).queryByRole('button', { name: 'ESKI Eski Hat' })).toBeNull();
    await seciciSec('Deneme Usta için atanacak yer', /Makine M-02/, usta);
    fireEvent.change(within(usta).getByLabelText('Deneme Usta iş payı (%)'), { target: { value: '30' } });
    fireEvent.click(within(usta).getByRole('button', { name: 'Ata' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/makineler/21/kisiler/ata', govde: { kisiId: 5, yuzde: '30' } });
    await bos();
    fireEvent.click(within(usta).getByRole('button', { name: 'Deneme Usta: T-01 yetkinliğini kaldır' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/belirle', govde: { istasyonIdleri: [] } });
    await bos();
    fireEvent.click(within(kisit).getByRole('button', { name: 'TORNA Torna Hattı' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(3); });
    expect(POSTLAR(cagrilar)[2]).toEqual({ yontem: 'POST', yol: '/kisi-is-merkezleri/5/belirle', govde: { isMerkeziIdleri: [1] } });
    await bos();
    fireEvent.click(within(usta).getByRole('button', { name: 'Deneme Usta: T-01 istasyonu atamasını kaldır' }));
    const onay = await screen.findByRole('dialog', { name: 'Deneme Usta: T-01 istasyonu çıkarılsın mı?' });
    expect(await within(onay).findByText('İleri tarihli planlı atama yok.')).toBeTruthy();
    fireEvent.click(within(onay).getByRole('button', { name: 'Çıkar' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(4); });
    expect(POSTLAR(cagrilar)[3]).toEqual({ yontem: 'POST', yol: '/istasyonlar/10/kisiler/5/cikar', govde: {} });
    expect(cagrilar.some((c) => c.yol === '/atama-iptalleri?tur=istasyon&hedefId=10&kisiId=5')).toBe(true);
  });

  // 3616: atama listesi yalnız kişinin geçerli yetkinliği olan istasyon ve makineleri sunar; yetkinlik yoksa yönlendirme yazar.
  it('3616: atama seçicisi yalnız yetkin istasyon ve makineyi listeler; yetkinliksiz ve istasyonsuz makine yok', async () => {
    sunucuKur(YONETICI, kisitlar);
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const usta = await kart('Deneme Usta');
    await waitFor(() => { expect(within(usta).getByRole('button', { name: 'Deneme Usta: T-01 yetkinliğini kaldır' })).toBeTruthy(); });
    fireEvent.click(within(usta).getByRole('button', { name: 'Deneme Usta için atanacak yer' }));
    const secenekler = (await screen.findAllByRole('option')).map((o) => o.textContent ?? '');
    expect(secenekler.some((t) => /İstasyon T-01/.test(t))).toBe(true);
    expect(secenekler.some((t) => /Makine M-02/.test(t))).toBe(true);
    expect(secenekler.some((t) => /^Makine M-01/.test(t))).toBe(false);
    expect(secenekler.some((t) => /^İstasyon K-01/.test(t))).toBe(false);
  });

  it('3616: yetkinliği süresi dolmuş ya da hiç olmayan kişiye istasyon ve makine sunulmaz, önce yetkinlik ekleyin denir', async () => {
    const dolmus = { yetkinlikler: [{ ...YETKINLIKLER.yetkinlikler[0]!, ayrintilar: [{ ...YETKINLIKLER.yetkinlikler[0]!.ayrintilar[0]!, gecerlilikBitis: '2020-01-31', gecerli: false, surum: 3 }] }] };
    sunucuKur(YONETICI, { ...kisitlar, ...{ '/kisi-yetkinlikleri': dolmus } });
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const usta = await kart('Deneme Usta');
    expect(await within(usta).findByText(/Atamak için önce yetkinlik ekleyin/)).toBeTruthy();
    fireEvent.click(within(usta).getByRole('button', { name: 'Deneme Usta için atanacak yer' }));
    const secenekler = (await screen.findAllByRole('option')).map((o) => o.textContent ?? '');
    expect(secenekler.some((t) => /İstasyon T-01|Makine M-02/.test(t))).toBe(false);
  });

  it('3616: ?kisi=<id> adresi Personel bölümünü o kişiyle açar', async () => {
    sunucuKur(YONETICI, kisitlar);
    goster(<Istasyonlar />, '/istasyonlar/personel?kisi=5');
    expect(await screen.findByRole('article', { name: 'Deneme Usta' })).toBeTruthy();
    expect((screen.getByLabelText('Kişi ara') as HTMLInputElement).value).toBe('Deneme Usta');
  });

  it('563 c, 563 2 a: yetkin olunan istasyonun makinesi karttan eklenir ve kaldırılır; aynı anda en çok tezgâh seçilir', async () => {
    const cagrilar = sunucuKur(YONETICI, kisitlar);
    const ortak = vi.mocked(fetch).getMockImplementation();
    const makineli = { yetkinlikler: [{ ...YETKINLIKLER.yetkinlikler[0]!, makineIdleri: [21], enCok: 2 }] };
    vi.mocked(fetch).mockImplementation((adres, secenek) => (String(adres).endsWith('/kisi-yetkinlikleri')
      ? Promise.resolve(new Response(JSON.stringify(makineli), { status: 200 })) : ortak!(adres, secenek)));
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const usta = await kart('Deneme Usta');
    const grup = await within(usta).findByRole('group', { name: 'Deneme Usta makine yetkinliği' });
    expect(within(grup).getByText('M-02')).toBeTruthy();
    // İstasyonsuz M-01 seçenek değildir; M-02 zaten seçili, eklenecek makine kalmaz.
    expect(within(usta).queryByRole('button', { name: 'Deneme Usta için makine ekle' })).toBeNull();
    const sinir = within(usta).getByLabelText('Deneme Usta aynı anda en çok tezgâh') as HTMLSelectElement;
    await waitFor(() => { expect(sinir.disabled).toBe(false); });
    expect(sinir.value).toBe('2');
    fireEvent.change(sinir, { target: { value: '3' } });
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/tezgah-siniri', govde: { enCok: 3 } });
    const kaldir = within(usta).getByRole('button', { name: 'Deneme Usta: M-02 makine yetkinliğini kaldır' }) as HTMLButtonElement;
    await waitFor(() => { expect(kaldir.disabled).toBe(false); });
    fireEvent.click(kaldir);
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/makineler/belirle', govde: { makineIdleri: [] } });
  });

  it('563 c: makinesi seçilmemiş kişide yetkin istasyonun makinesi eklenebilir; istasyon yetkinliği olmayan kişide satır görünmez', async () => {
    const cagrilar = sunucuKur(YONETICI, kisitlar);
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const usta = await kart('Deneme Usta');
    expect(await within(usta).findByText('Makine seçilmemiş: plan istasyon yetkinliğine bakar')).toBeTruthy();
    await seciciSec('Deneme Usta için makine ekle', /M-02/, usta);
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/makineler/belirle', govde: { makineIdleri: [21] } });
    expect(within(await kart('Deneme Yeni')).queryByRole('group', { name: 'Deneme Yeni makine yetkinliği' })).toBeNull();
  });

  it('1303 a: ayar yetkinliği makine ya da istasyonun bütün makineleriyle eklenir; çalışma yetkinliği olmayan kişide de satır vardır', async () => {
    const cagrilar = sunucuKur(YONETICI, kisitlar);
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const usta = await kart('Deneme Usta');
    expect(await within(usta).findByText('Ayar yetkinliği girilmemiş')).toBeTruthy();
    await seciciSec('Deneme Usta için ayar yetkinliği ekle', /bütün makineleri/, usta);
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/ayar/belirle', govde: { makineIdleri: [], istasyonIdleri: [10] } });
    expect(within(await kart('Deneme Yeni')).getByRole('group', { name: 'Deneme Yeni ayar yetkinliği' })).toBeTruthy();
  });

  it('1303 a: ayar yetkinliğinin bitişi ve dayanağı çipten girilir, çip kaldırılır', async () => {
    const cagrilar = sunucuKur(YONETICI, kisitlar);
    const ortak = vi.mocked(fetch).getMockImplementation();
    const ayarli = { yetkinlikler: [{ ...YETKINLIKLER.yetkinlikler[0]!, ayar: [{ makineId: 21, verenKisiId: 1, verilme: '2026-10-01T07:30:00Z', gecerlilikBitis: '2020-01-31', dayanak: null, gecerli: false, surum: 2 }] }] };
    vi.mocked(fetch).mockImplementation((adres, secenek) => (String(adres).endsWith('/kisi-yetkinlikleri')
      ? Promise.resolve(new Response(JSON.stringify(ayarli), { status: 200 })) : ortak!(adres, secenek)));
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const usta = await kart('Deneme Usta');
    const grup = await within(usta).findByRole('group', { name: 'Deneme Usta ayar yetkinliği' });
    expect(within(grup).getByText('M-02')).toBeTruthy();
    expect(within(grup).getByText(/süresi doldu/)).toBeTruthy();
    const duzenle = within(usta).getByRole('button', { name: 'Deneme Usta: M-02 ayar yetkinliğinin bitişi ve dayanağı' }) as HTMLButtonElement;
    await waitFor(() => { expect(duzenle.disabled).toBe(false); });
    fireEvent.click(duzenle);
    const ayrinti = within(usta).getByRole('group', { name: 'Deneme Usta yetkinlik ayrıntısı' });
    fireEvent.change(within(ayrinti).getByLabelText('Geçerlilik bitişi'), { target: { value: '2027-06-30' } });
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/ayar/21/ayrinti', govde: { gecerlilikBitis: '2027-06-30', dayanak: null, surum: 2 } });
    const kaldir = within(usta).getByRole('button', { name: 'Deneme Usta: M-02 ayar yetkinliğini kaldır' }) as HTMLButtonElement;
    await waitFor(() => { expect(kaldir.disabled).toBe(false); });
    fireEvent.click(kaldir);
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/ayar/belirle', govde: { makineIdleri: [] } });
  });

  it('IS29: yetkinliğin bitişi ve dayanağı çipten girilir; süresi dolan yetkinlik işaretlenir', async () => {
    const cagrilar = sunucuKur(YONETICI, kisitlar);
    const ortak = vi.mocked(fetch).getMockImplementation();
    const dolmus = { yetkinlikler: [{ ...YETKINLIKLER.yetkinlikler[0]!, ayrintilar: [{ ...YETKINLIKLER.yetkinlikler[0]!.ayrintilar[0]!, gecerlilikBitis: '2020-01-31', gecerli: false, surum: 3 }] }] };
    vi.mocked(fetch).mockImplementation((adres, secenek) => (String(adres).endsWith('/kisi-yetkinlikleri')
      ? Promise.resolve(new Response(JSON.stringify(dolmus), { status: 200 })) : ortak!(adres, secenek)));
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const usta = await kart('Deneme Usta');
    expect(await within(usta).findByText(/süresi doldu \(2020-01-31\)/)).toBeTruthy();
    const duzenle = await within(usta).findByRole('button', { name: 'Deneme Usta: T-01 yetkinliğinin düzeyi, bitişi ve dayanağı' });
    await waitFor(() => { expect((duzenle as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(duzenle);
    const ayrinti = within(usta).getByRole('group', { name: 'Deneme Usta yetkinlik ayrıntısı' });
    // Geçmiş bitiş girilebilir ama yazan uyarılır (IST-5); ileri tarihte uyarı yoktur.
    fireEvent.change(within(ayrinti).getByLabelText('Geçerlilik bitişi'), { target: { value: '2020-01-01' } });
    expect(within(ayrinti).getByText(/Tarih geçmişte/)).toBeTruthy();
    fireEvent.change(within(ayrinti).getByLabelText('Geçerlilik bitişi'), { target: { value: '2027-12-31' } });
    expect(within(ayrinti).queryByText(/Tarih geçmişte/)).toBeNull();
    fireEvent.change(within(ayrinti).getByLabelText('Dayanak'), { target: { value: 'Torna eğitimi' } });
    fireEvent.change(within(ayrinti).getByLabelText('Yetkinlik düzeyi'), { target: { value: '4' } });
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({
      yontem: 'POST', yol: '/kisi-yetkinlikleri/5/istasyonlar/10/ayrinti', govde: { gecerlilikBitis: '2027-12-31', dayanak: 'Torna eğitimi', surum: 3, duzey: 4 },
    });
  });

  it('sunucunun reddi kişinin kartında yazar', async () => {
    const asim = "Kişinin toplam yüzdesi 100'ü geçemez; bu atama için en çok %60 verilebilir.";
    sunucuKur(YONETICI, kisitlar);
    const ortak = vi.mocked(fetch).getMockImplementation();
    vi.mocked(fetch).mockImplementation((adres, secenek) => (String(adres).endsWith('/kisiler/ata')
      ? Promise.resolve(new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: asim }), { status: 409 })) : ortak!(adres, secenek)));
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const usta = await kart('Deneme Usta');
    await within(usta).findByRole('button', { name: 'Deneme Usta için atanacak yer' });
    await seciciSec('Deneme Usta için atanacak yer', /Makine M-02/, usta);
    fireEvent.click(within(usta).getByRole('button', { name: 'Ata' }));
    expect((await within(usta).findByRole('alert')).textContent).toBe(asim);
  });

  it('"Kişi" bağlantısı yalnız ik.personel-yaz ile görünür ve İK\'da yeni kişi formunu açar; burada kişi açılmaz', async () => {
    sunucuKur({ ...YONETICI, islemler: [...YONETICI.islemler, 'kisiler.yaz'] }, kisitlar);
    goster(<Istasyonlar />, '/istasyonlar/personel');
    await kart('Deneme Usta');
    expect(screen.queryByRole('link', { name: 'Kişi' })).toBeNull();
    cleanup();
    const cagrilar = sunucuKur(KISI_YAZAN, kisitlar);
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const baglanti = await screen.findByRole('link', { name: 'Kişi' });
    expect(baglanti.getAttribute('href')).toBe('/ik/personel?yeni=1');
    expect(screen.queryByRole('dialog', { name: 'Kişi ekle' })).toBeNull();
    expect(POSTLAR(cagrilar)).toHaveLength(0);
  });

  it('ekipler Personel içinde: istasyon, üye sayısı ve durumla listelenir, arar; yeni ekip istasyonsuz gidebilir', async () => {
    const cagrilar = sunucuKur(YONETICI, kisitlar);
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const bolum = await screen.findByRole('region', { name: 'Ekipler' });
    const tablo = await within(bolum).findByRole('table', { name: 'Ekipler' });
    expect(within(tablo).getByText('T-01 - Torna Bir')).toBeTruthy();
    expect(within(tablo).getByText('Pasif')).toBeTruthy();
    // Kod ASCII "EKIP-B": Türkçe küçük "i" ile aranınca da bulunur.
    fireEvent.change(within(bolum).getByLabelText('Ara'), { target: { value: 'ekip-b' } });
    expect(within(bolum).queryByText('Sabah Ekibi')).toBeNull();
    expect(within(bolum).getByText('Eski Ekip')).toBeTruthy();
    fireEvent.click(within(bolum).getByRole('button', { name: 'Yeni ekip' }));
    const yeni = await screen.findByRole('dialog', { name: 'Yeni ekip' });
    fireEvent.change(within(yeni).getByLabelText(/Kod/), { target: { value: 'ekip-c' } });
    fireEvent.change(within(yeni).getByLabelText(/^Ad/), { target: { value: 'Gece Ekibi' } });
    fireEvent.click(within(yeni).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/ekipler', govde: { kod: 'ekip-c', ad: 'Gece Ekibi', aktif: true, istasyonId: null } });
  });
});

describe('vardiyalar bölümü (#1109)', () => {
  const TAKVIM = {
    vardiyalar: [
      { id: 1, ad: 'Gündüz', baslangic: '08:00', bitis: '16:00', aktif: true, surum: 1, molalar: [], netDakika: 450 },
      { id: 2, ad: 'Eski Gece', baslangic: '00:00', bitis: '08:00', aktif: false, surum: 1, molalar: [], netDakika: 480 },
    ],
    matris: [],
    gunler: [],
    isMerkezleri: [{ id: 1, kod: 'TORNA', ad: 'Torna Hattı', aktif: true, haftalikDakika: 2250 }],
    kadro: [], kisiVardiyalari: [{ kisiId: 5, vardiyaId: 1 }],
    bugun: '2026-10-13',
  } satisfies TakvimCevabi;

  it('takvim özeti ve Vardiya sayfasına bağlantı; okunamazsa ileti, sıfır uydurulmaz', async () => {
    sunucuKur({ ...YONETICI, islemler: [...YONETICI.islemler, 'sayfa.vardiya'] }, { '/vardiya-takvimi': TAKVIM });
    goster(<Istasyonlar />, '/istasyonlar/vardiyalar');
    const vardiyalar = await screen.findByRole('region', { name: 'Vardiya tanımları' });
    expect(vardiyalar.textContent).toContain('Gündüz 08:00-16:00, net 7,5 sa');
    expect(screen.getByRole('region', { name: 'Haftalık çalışma' }).textContent).toContain('TORNA Torna Hattı: 37,5 sa');
    expect(screen.getByRole('link', { name: 'Vardiya düzenini aç' }).getAttribute('href')).toBe('/vardiya');
    cleanup();
    sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar/vardiyalar');
    expect(await screen.findByText('Vardiya bilgisi alınamadı; Vardiya sayfasını görme yetkiniz olmayabilir.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Vardiya düzenini aç' })).toBeNull();
  });

  // Tek tanım: aynı veride Vardiya sayfası (Vardiya.test.tsx) da aynı sayıyı gösterir.
  it('vardiya başına personel: vardiyası seçilmeyen kişi iş merkezinin her açık vardiyasında sayılır', async () => {
    const takvim = {
      ...TAKVIM,
      vardiyalar: [TAKVIM.vardiyalar[0]!, { id: 3, ad: 'Akşam', baslangic: '16:00', bitis: '00:00', aktif: true, surum: 1, molalar: [], netDakika: 480 }],
      matris: [{ isMerkeziId: 1, gun: 1, vardiyaId: 1 }, { isMerkeziId: 1, gun: 1, vardiyaId: 3 }],
      kadro: [
        { isMerkeziId: 1, vardiyaId: null, kisiIdleri: [8, 9] },
        { isMerkeziId: 1, vardiyaId: 1, kisiIdleri: [5, 8, 9] },
        { isMerkeziId: 1, vardiyaId: 3, kisiIdleri: [8, 9] },
      ],
    } satisfies TakvimCevabi;
    const kisiler = {
      kisiler: [
        ISTASYON_KISILERI.kisiler[0]!,
        { istasyonId: 10, kisiId: 8, kisiAd: 'Deneme Bir', yuzde: '100.00', baslangic: '2026-10-01', baslayacak: false },
        { istasyonId: 10, kisiId: 9, kisiAd: 'Deneme İki', yuzde: '100.00', baslangic: '2026-10-01', baslayacak: false },
      ],
    } satisfies IstasyonKisileriCevabi;
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.vardiya'] }, { '/vardiya-takvimi': takvim, '/istasyon-kisileri': kisiler });
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const ozet = await screen.findByRole('region', { name: 'Vardiya başına personel' });
    const satir = within(ozet).getByText('TORNA Torna Hattı').closest('tr')!;
    expect(within(satir).getAllByRole('cell').map((h) => h.textContent)).toEqual(['3', '2', '3']);
  });

  it('1950: iş merkezinde birden çok açık vardiya varken vardiyası seçilmeyen kişi uyarılır; tek vardiyada ve seçilmişte uyarı yok', async () => {
    const ikiVardiya = {
      ...TAKVIM,
      vardiyalar: [TAKVIM.vardiyalar[0]!, TAKVIM.vardiyalar[1]!, { id: 3, ad: 'Akşam', baslangic: '16:00', bitis: '00:00', aktif: true, surum: 1, molalar: [], netDakika: 480 }],
      matris: [{ isMerkeziId: 1, gun: 1, vardiyaId: 1 }, { isMerkeziId: 1, gun: 2, vardiyaId: 3 }],
    } satisfies TakvimCevabi;
    const kisiler = {
      kisiler: [ISTASYON_KISILERI.kisiler[0]!, { istasyonId: 10, kisiId: 8, kisiAd: 'Deneme Bir', yuzde: '100.00', baslangic: '2026-10-01', baslayacak: false }],
    } satisfies IstasyonKisileriCevabi;
    const uyari = 'Her vardiyada sayılıyor, vardiya seçin';
    sunucuKur(OKUYUCU, { '/vardiya-takvimi': ikiVardiya, '/istasyon-kisileri': kisiler });
    goster(<Istasyonlar />, '/istasyonlar/personel');
    expect(await within(await screen.findByRole('article', { name: 'Deneme Bir' })).findByText(uyari)).toBeTruthy();
    expect(within(screen.getByRole('article', { name: 'Deneme Usta' })).queryByText(uyari)).toBeNull();
    cleanup();
    // Pasif vardiya açık sayılmaz: iş merkezinde tek aktif vardiya kalır.
    const tekAktif = { ...ikiVardiya, matris: [{ isMerkeziId: 1, gun: 1, vardiyaId: 1 }, { isMerkeziId: 1, gun: 2, vardiyaId: 2 }] } satisfies TakvimCevabi;
    sunucuKur(OKUYUCU, { '/vardiya-takvimi': tekAktif, '/istasyon-kisileri': kisiler });
    goster(<Istasyonlar />, '/istasyonlar/personel');
    await screen.findByRole('article', { name: 'Deneme Bir' });
    expect(screen.queryByText(uyari)).toBeNull();
  });

  it('kişinin vardiyası kartta yalnız vardiya.yaz ile seçilir ve vardiya ucuna gider', async () => {
    const kisit = { '/kisi-is-merkezleri/5': { isMerkeziIdleri: [] }, '/kisi-is-merkezleri/7': { isMerkeziIdleri: [] }, '/vardiya-takvimi': TAKVIM };
    sunucuKur(YONETICI, kisit);
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const secim = await screen.findByLabelText('Deneme Usta vardiyası') as HTMLSelectElement;
    expect(secim.value).toBe('1');
    expect(secim.disabled).toBe(true);
    expect(within(secim).queryByRole('option', { name: /Eski Gece/ })).toBeNull();
    cleanup();
    const cagrilar = sunucuKur({ ...YONETICI, islemler: [...YONETICI.islemler, 'vardiya.yaz'] }, { ...kisit, '/kisi-vardiyalari/5/belirle': TAKVIM });
    goster(<Istasyonlar />, '/istasyonlar/personel');
    fireEvent.change(await screen.findByLabelText('Deneme Usta vardiyası'), { target: { value: '' } });
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-vardiyalari/5/belirle', govde: { vardiyaId: null } });
  });

  it('1951: seçilen kişilere toplu vardiya tek komutla gider; yalnız vardiya.yaz ile seçim vardır; kapsam dışı kişi kartında yazar, seçim kalır', async () => {
    const kisit = { '/kisi-is-merkezleri/5': { isMerkeziIdleri: [] }, '/kisi-is-merkezleri/7': { isMerkeziIdleri: [] }, '/vardiya-takvimi': TAKVIM };
    sunucuKur(YONETICI, kisit);
    goster(<Istasyonlar />, '/istasyonlar/personel');
    await screen.findByLabelText('Deneme Usta vardiyası');
    expect(screen.queryByLabelText('Deneme Usta seç')).toBeNull();
    expect(screen.queryByLabelText('Görünen kişilerin hepsini seç')).toBeNull();
    cleanup();
    const VARDIYACI: Kullanici = { ...YONETICI, islemler: [...YONETICI.islemler, 'vardiya.yaz'] };
    const cagrilar = sunucuKur(VARDIYACI, { ...kisit, '/kisi-vardiyalari/toplu-belirle': TAKVIM });
    goster(<Istasyonlar />, '/istasyonlar/personel');
    fireEvent.click(await screen.findByLabelText('Görünen kişilerin hepsini seç'));
    const cubuk = screen.getByRole('region', { name: 'Toplu işlem' });
    expect(within(cubuk).getByText('2 seçili')).toBeTruthy();
    const uygula = within(cubuk).getByRole('button', { name: 'Vardiyayı uygula' }) as HTMLButtonElement;
    expect(uygula.disabled).toBe(true);
    expect(within(within(cubuk).getByLabelText('Seçilenlerin vardiyası')).queryByRole('option', { name: /Eski Gece/ })).toBeNull();
    fireEvent.change(within(cubuk).getByLabelText('Seçilenlerin vardiyası'), { target: { value: '1' } });
    fireEvent.click(uygula);
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-vardiyalari/toplu-belirle', govde: { kisiIdleri: [5, 7], vardiyaId: 1 } });
    await waitFor(() => { expect(screen.queryByRole('region', { name: 'Toplu işlem' })).toBeNull(); });
    cleanup();
    sunucuKur(VARDIYACI, kisit);
    const ortak = vi.mocked(fetch).getMockImplementation();
    const ret = { kod: 'YETKI_YOK', mesaj: 'Bu istasyonun iş merkezinde çalışma yetkiniz yok.', ayrinti: { kisiIdleri: [7] } };
    vi.mocked(fetch).mockImplementation((adres, secenek) => (String(adres).endsWith('/kisi-vardiyalari/toplu-belirle')
      ? Promise.resolve(new Response(JSON.stringify(ret), { status: 403 })) : ortak!(adres, secenek)));
    goster(<Istasyonlar />, '/istasyonlar/personel');
    fireEvent.click(await screen.findByLabelText('Deneme Usta seç'));
    fireEvent.click(screen.getByLabelText('Deneme Yeni seç'));
    const cubuk2 = screen.getByRole('region', { name: 'Toplu işlem' });
    fireEvent.change(within(cubuk2).getByLabelText('Seçilenlerin vardiyası'), { target: { value: 'yok' } });
    fireEvent.click(within(cubuk2).getByRole('button', { name: 'Vardiyayı uygula' }));
    expect(await within(screen.getByRole('article', { name: 'Deneme Yeni' })).findByText('Yetkin yok, vardiyası değişmedi')).toBeTruthy();
    expect(within(screen.getByRole('article', { name: 'Deneme Usta' })).queryByText('Yetkin yok, vardiyası değişmedi')).toBeNull();
    expect(within(cubuk2).getByText('2 seçili')).toBeTruthy();
    expect(within(cubuk2).getByRole('alert').textContent).toContain('Hiçbir kayıt değişmedi.');
  });
});

// 565 a: yetkinlik matrisi; hücre, satır ve sütun tek toplu uçtan yazılır, okuyan yalnız görür.
describe('yetkinlik matrisi', () => {
  it('yazan hücreyi ve sütunu açar; değişmeyen gitmez, istek toplu uca gider', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar/yetkinlik');
    const tablo = await screen.findByRole('table', { name: 'Yetkinlik matrisi' });
    expect((within(tablo).getByLabelText('Deneme Usta T-01 yetkinliği') as HTMLInputElement).checked).toBe(true);
    expect((within(tablo).getByLabelText('Deneme Yeni T-01 yetkinliği') as HTMLInputElement).checked).toBe(false);
    expect(within(tablo).queryByText('K-01')).toBeNull();
    // 2692: başlık adı yazar, kod altında küçük; tam metin title'da.
    const sutun = within(tablo).getByRole('columnheader', { name: /Torna Bir/ });
    expect(within(sutun).getByText('T-01')).toBeTruthy();
    expect(sutun.getAttribute('title')).toBe('T-01 Torna Bir');
    expect(within(tablo).getByRole('columnheader', { name: /Torna Hattı/ }).getAttribute('title')).toBe('TORNA Torna Hattı');
    fireEvent.click(within(tablo).getByLabelText('T-01 sütununun hepsi'));
    const soru = await screen.findByRole('dialog', { name: 'T-01 Torna Bir: 1 kişiye yetkinlik verilsin mi?' });
    expect(within(soru).getByText('Deneme Yeni')).toBeTruthy();
    expect(POSTLAR(cagrilar)).toHaveLength(0);
    fireEvent.click(within(soru).getByRole('button', { name: 'Yetkinlik ver' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/toplu', govde: { degisiklikler: [{ kisiId: 7, istasyonId: 10, yetkin: true }] } });
    await waitFor(() => { expect(screen.getByRole('table', { name: 'Yetkinlik matrisi' }).getAttribute('aria-busy')).toBe('false'); });
    fireEvent.click(within(tablo).getByLabelText('Deneme Usta T-01 yetkinliği'));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]?.govde).toEqual({ degisiklikler: [{ kisiId: 5, istasyonId: 10, yetkin: false }] });
  });

  it('4964: vazgeçilen toplu değişiklik yazılmaz; yapılan "Geri al" ile döner, arada hücre değişince geri alma kalkar', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar/yetkinlik');
    const tablo = await screen.findByRole('table', { name: 'Yetkinlik matrisi' });
    const sutun = async (dugme: string) => {
      fireEvent.click(within(tablo).getByLabelText('T-01 sütununun hepsi'));
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: dugme }));
    };
    await sutun('Vazgeç');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(POSTLAR(cagrilar)).toHaveLength(0);
    await sutun('Yetkinlik ver');
    expect(await screen.findByText('T-01 Torna Bir: 1 kişiye yetkinlik verildi.')).toBeTruthy();
    await waitFor(() => { expect(tablo.getAttribute('aria-busy')).toBe('false'); });
    fireEvent.click(screen.getByRole('button', { name: 'Geri al' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]?.govde).toEqual({ degisiklikler: [{ kisiId: 7, istasyonId: 10, yetkin: false }], makineler: [] });
    await waitFor(() => { expect(screen.queryByRole('button', { name: 'Geri al' })).toBeNull(); });
    expect(await screen.findByText('Geri alındı.')).toBeTruthy();

    await sutun('Yetkinlik ver');
    expect(await screen.findByRole('button', { name: 'Geri al' })).toBeTruthy();
    await waitFor(() => { expect(tablo.getAttribute('aria-busy')).toBe('false'); });
    fireEvent.click(within(tablo).getByLabelText('Deneme Usta T-01 yetkinliği'));
    await waitFor(() => { expect(screen.queryByRole('button', { name: 'Geri al' })).toBeNull(); });

    await waitFor(() => { expect(tablo.getAttribute('aria-busy')).toBe('false'); });
    await sutun('Yetkinlik ver');
    expect(await screen.findByRole('button', { name: 'Geri al' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yetkinlik: diğer işlemler' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Excel ile toplu giriş' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Dosyayı yaz' }));
    await waitFor(() => { expect(screen.queryByRole('button', { name: 'Geri al' })).toBeNull(); });
  });

  it('IS-5: düzey yalnız yetkin hücrede seçilir, okunan sürümle bitişi ve dayanağı koruyarak yazılır; 3 ve altı "gözetimle", girilmemiş düzey boş (4967)', async () => {
    const [satir] = YETKINLIKLER.yetkinlikler;
    const ayrinti = { ...satir!.ayrintilar[0]!, gecerlilikBitis: '2027-12-31', dayanak: 'ORN eğitim', surum: 6 };
    const ile = (duzey: number | null, gozetimle: boolean) => ({ yetkinlikler: [{ ...satir!, ayrintilar: [{ ...ayrinti, duzey, gozetimle }] }] });
    const cagrilar = sunucuKur(YONETICI, { '/kisi-yetkinlikleri': ile(null, false) });
    goster(<Istasyonlar />, '/istasyonlar/yetkinlik');
    const tablo = await screen.findByRole('table', { name: 'Yetkinlik matrisi' });
    const secim = within(tablo).getByLabelText('Deneme Usta T-01 düzeyi') as HTMLSelectElement;
    expect([secim.value, [...secim.options].map((x) => x.textContent)]).toEqual(['', ['–', '1', '2', '3', '4', '5']]);
    expect(within(tablo).queryByLabelText('Deneme Yeni T-01 düzeyi')).toBeNull();
    expect(within(tablo).queryByText('gözetimle')).toBeNull();
    fireEvent.change(secim, { target: { value: '3' } });
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/istasyonlar/10/ayrinti', govde: { gecerlilikBitis: '2027-12-31', dayanak: 'ORN eğitim', duzey: 3, surum: 6 } });
    cleanup();

    sunucuKur(OKUYUCU, { '/kisi-yetkinlikleri': ile(3, true) });
    goster(<Istasyonlar />, '/istasyonlar/yetkinlik');
    const okunan = await screen.findByRole('table', { name: 'Yetkinlik matrisi' });
    expect(within(okunan).queryByLabelText('Deneme Usta T-01 düzeyi')).toBeNull();
    expect(within(okunan).getByTitle('Düzey 3, gözetimle çalışır').textContent).toBe('3');
    expect(within(okunan).getByText('gözetimle')).toBeTruthy();
  });

  it('IS-5: hücreden düzey yazılınca toplu değişikliğin "Geri al"ı kalkar; yoksa sonradan girilen düzeyi silerdi (4967)', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar/yetkinlik');
    const tablo = await screen.findByRole('table', { name: 'Yetkinlik matrisi' });
    fireEvent.click(within(tablo).getByLabelText('T-01 sütununun hepsi'));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Yetkinlik ver' }));
    expect(await screen.findByRole('button', { name: 'Geri al' })).toBeTruthy();
    await waitFor(() => { expect(tablo.getAttribute('aria-busy')).toBe('false'); });
    const once = POSTLAR(cagrilar).length;
    fireEvent.change(within(screen.getByRole('table', { name: 'Yetkinlik matrisi' })).getByLabelText('Deneme Usta T-01 düzeyi'), { target: { value: '4' } });
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(once + 1); });
    await waitFor(() => { expect(screen.queryByRole('button', { name: 'Geri al' })).toBeNull(); });
  });

  it('IS-5: kişi kartında yetkinlik çipi düzeyi yazar; girilmemişse "Düzey girilmemiş" (4967)', async () => {
    const [satir] = YETKINLIKLER.yetkinlikler;
    for (const [duzey, gozetimle, metin] of [[3, true, /Düzey 3, gözetimle çalışır/], [5, false, /Düzey 5$/], [null, false, /Düzey girilmemiş/]] as const) {
      sunucuKur(OKUYUCU, { '/kisi-yetkinlikleri': { yetkinlikler: [{ ...satir!, ayrintilar: [{ ...satir!.ayrintilar[0]!, duzey, gozetimle }] }] } });
      goster(<Istasyonlar />, '/istasyonlar/personel');
      expect(within(await screen.findByRole('group', { name: 'Deneme Usta yetkinliği' })).getByText(metin)).toBeTruthy();
      cleanup();
    }
  });

  it('563 c: makine düzeyinde yalnız istasyonda yetkin kişinin makine hücresi açılır; değişiklik toplu uca makine olarak gider', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar/yetkinlik');
    await screen.findByRole('table', { name: 'Yetkinlik matrisi' });
    fireEvent.change(screen.getByLabelText('Yetkinlik sütunları'), { target: { value: 'makine' } });
    const tablo = await screen.findByRole('table', { name: 'Makine yetkinliği matrisi' });
    expect(within(tablo).queryByText('M-01')).toBeNull();
    expect(within(tablo).queryByLabelText('Deneme Yeni M-02 makine yetkinliği')).toBeNull();
    const kutu = within(tablo).getByLabelText('Deneme Usta M-02 makine yetkinliği') as HTMLInputElement;
    expect(kutu.checked).toBe(false);
    fireEvent.click(kutu);
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/toplu', govde: { makineler: [{ kisiId: 5, makineId: 21, yetkin: true }] } });
  });

  it('okuyan kutu görmez, yetkinliği işaretle görür', async () => {
    sunucuKur(OKUYUCU);
    goster(<Istasyonlar />, '/istasyonlar/yetkinlik');
    const tablo = await screen.findByRole('table', { name: 'Yetkinlik matrisi' });
    expect(within(tablo).queryAllByRole('checkbox')).toHaveLength(0);
    expect(within(tablo).getByLabelText('Deneme Usta T-01 yetkin')).toBeTruthy();
    expect(within(tablo).queryByLabelText('Deneme Yeni T-01 yetkin')).toBeNull();
  });
});

describe('2166: tesis şablonu ve bağlı sayfa', () => {
  it('yazabilen "Şablonu uygula" ile komutu gönderir ve sonucu yazar; okuyucu düğmeyi görmez', async () => {
    const cagrilar = sunucuKur(YONETICI, {
      '/tesis-sablonu/uygula': { acilanMerkezler: ['KALITE'], acilanIstasyonlar: ['KAL-GKK', 'KAL-SON'], atlananlar: [{ kod: 'DEPO', neden: 'var' }] },
    });
    goster(<Istasyonlar />, MERKEZ_SEKMESI);
    fireEvent.click(await screen.findByRole('button', { name: 'Şablonu uygula' }));
    expect((await screen.findByRole('status')).textContent).toBe('1 iş merkezi ve 2 istasyon açıldı. 1 kayıt zaten vardı ya da pasif merkezdeydi, dokunulmadı.');
    expect(cagrilar.filter((c) => c.yontem === 'POST').map((c) => c.yol)).toEqual(['/tesis-sablonu/uygula']);
    cleanup();
    sunucuKur(OKUYUCU);
    goster(<Istasyonlar />, MERKEZ_SEKMESI);
    await screen.findByRole('region', { name: 'TORNA iş merkezi' });
    expect(screen.queryByRole('button', { name: 'Şablonu uygula' })).toBeNull();
  });

  it('bağlı sayfa bağlantısı istasyon tipinden gelir ve yalnız o sayfayı açabilene görünür', async () => {
    sunucuKur({ ...YONETICI, islemler: [...YONETICI.islemler, 'sayfa.cnc-kurulum'] });
    goster(<Istasyonlar />);
    expect((await screen.findByRole('link', { name: 'T-01 bağlı sayfa: CNC Kurulum' })).getAttribute('href')).toBe('/cnc-kurulum');
    cleanup();
    sunucuKur(YONETICI);
    goster(<Istasyonlar />);
    await screen.findByText('Torna Bir');
    expect(screen.queryByRole('link', { name: /bağlı sayfa/ })).toBeNull();
  });
});
