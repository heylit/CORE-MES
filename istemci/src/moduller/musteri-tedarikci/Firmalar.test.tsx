import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { ESKI_SURUM_NEDENI } from '#paylasilan/hata.ts';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type {
  Adres, BenzerFirma, Firma, FirmaAyrintiCevabi, FirmaEkleGovdesi, FirmaListesiCevabi, FirmaSatiri, SiniflandirmaCevabi, SiniflandirmaSecenekleriCevabi,
} from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { komutlariTopla } from '../../ortak/rota/komutlar.ts';
import { komutlar } from './komutlar.ts';
import { rotalar } from './rotalar.tsx';

const YAZAR: Kullanici = { id: 1, ad: 'Deneme Yazar', islemler: ['sayfa.musteri-tedarikci', 'musteri-tedarikci.oku', 'musteri-tedarikci.yaz'] };
const OKUYUCU: Kullanici = { id: 2, ad: 'Deneme Okuyucu', islemler: ['sayfa.musteri-tedarikci', 'musteri-tedarikci.oku'] };

const SATIR_A = {
  id: 10, kod: 'M-001', ad: 'Ornek Musteri Ltd', tur: 'musteri', fason: false, vergiNo: '1111111111', il: 'Ornek Il', aktif: true,
  logoCariKodu: 'LOGO-1', logoKayitNo: 5, adresSayisi: 2, koordinatli: true,
  kategoriOzeti: { ilkler: [{ tur: 'hizmet', kod: 'isil', ad: 'Isıl işlem' }, { tur: 'hammadde', kod: 'metal', ad: 'Metal' }], toplam: 3 },
  iz: { acan: { ad: 'Ornek Acan', zaman: '2026-12-01T10:00:00+03:00' }, duzenleyen: { ad: 'Ornek Duzenleyen', zaman: '2026-12-02T11:30:00+03:00' } },
} satisfies FirmaSatiri;
const SATIR_B = {
  id: 11, kod: null, ad: 'Ornek Fason Atolye', tur: 'tedarikci', fason: true, vergiNo: null, il: null, aktif: true,
  // Cari kodu elle yazılmış, Logo kaydına bağlanmamış: listede bağlı görünmez (3065).
  logoCariKodu: 'ORN-CARI-9', logoKayitNo: null, adresSayisi: 0, koordinatli: false,
} satisfies FirmaSatiri;

const LISTE = { satirlar: [SATIR_A, SATIR_B], toplam: 2, sayfa: 1, sayfaBoyu: 50 } satisfies FirmaListesiCevabi;

const FIRMA_A = {
  id: 10, kod: 'M-001', ad: 'Ornek Musteri Ltd', tur: 'musteri', fason: false, ulkeKodu: 'TR', vergiNo: '1111111111',
  vergiDairesi: 'Ornek Dairesi', paraBirimi: 'TRY', vadeGunu: 30, adres: 'Ornek Mah. 1', ilce: 'Ornek Ilce', il: 'Ornek Il',
  postaKodu: '00000', enlem: 41.0123, boylam: 29.0456, telefon: '0000 000 00 00', ePosta: 'bilgi@ornek.test', aktif: true,
  logoCariKodu: 'LOGO-1', logoKayitNo: 5, logoGonderimDurumu: 'gonderildi', musteriSinifi: 'A', kisaltma: 'ORM',
  olusturma: '2026-01-01T09:00:00+03:00', guncelleme: null, surum: 3,
} satisfies Firma;
const ADRES_1 = {
  id: 100, firmaId: 10, tur: 'teslim', ad: 'Ornek Depo', adres: 'Depo Cad. 2', ilce: null, il: 'Ornek Il', postaKodu: null,
  enlem: 40.5, boylam: 28.5, olusturma: '2026-01-02T09:00:00+03:00', guncelleme: null,
} satisfies Adres;
const AYRINTI = { firma: FIRMA_A, adresler: [ADRES_1] } satisfies FirmaAyrintiCevabi;
// Bağlı olmayan firma: cari kodu elle yazılmış olsa da Logo kaydı yoktur; listede "Bağlı" görünmez (3065).
const AYRINTI_B = {
  firma: { ...FIRMA_A, id: 11, kod: null, ad: 'Ornek Fason Atolye', tur: 'tedarikci', fason: true, logoCariKodu: 'ORN-CARI-9', logoKayitNo: null, logoGonderimDurumu: null, enlem: null, boylam: null, surum: 7 },
  adresler: [],
} satisfies FirmaAyrintiCevabi;

// Logo'da arama cevabı (uydurma cari).
const LOGO_ARAMA = {
  durum: 'tamam', ileti: null,
  cariler: [{
    logoKayitNo: 1, kod: 'LG.001', ad: 'Deneme Logo Cari', aktif: true, vergiNo: '1000000001', il: 'Deneme Il', telefon: null, eslesme: null, alinamaz: null,
    oneri: {
      kod: 'LG.001', ad: 'Deneme Logo Cari', tur: 'tedarikci', ulkeKodu: 'TR', vergiNo: '1000000001', vergiDairesi: null, adres: null, ilce: null,
      il: 'Deneme Il', postaKodu: null, telefon: null, ePosta: null, logoCariKodu: 'LG.001',
    },
  }],
};
// 4466: sınıflandırma seçenekleri ve kartları (uydurma).
const SECENEKLER = {
  agacVar: true,
  kategoriler: [
    { tur: 'hizmet', kod: 'isil', ad: 'Isıl işlem', ustAd: 'Hizmet', aktif: true },
    { tur: 'hizmet', kod: 'kapali', ad: 'Kapalı hizmet', ustAd: 'Hizmet', aktif: false },
    { tur: 'hammadde', kod: 'metal', ad: 'Metal', ustAd: 'Hammadde', aktif: true },
  ],
  sektorler: [{ kod: 'savunma', ad: 'Savunma', aktif: true }, { kod: 'eski', ad: 'Eski sektör', aktif: false }],
} satisfies SiniflandirmaSecenekleriCevabi;
let secenekCevabi: SiniflandirmaSecenekleriCevabi = SECENEKLER;
const SINIF_A = {
  kategoriler: [
    { tur: 'hizmet', kod: 'isil', ad: 'Isıl işlem', aciklama: 'Vakum', aktif: true },
    { tur: 'hammadde', kod: 'silinen', ad: null, aciklama: null, aktif: false },
  ],
  sektorler: [{ kod: 'savunma', ad: 'Savunma', aktif: true }],
  faaliyetTurleri: ['uretim'],
  faaliyetZorunlu: true,
  surum: 3,
} satisfies SiniflandirmaCevabi;
const SINIF_BOS = { kategoriler: [], sektorler: [], faaliyetTurleri: [], faaliyetZorunlu: false, surum: 7 } satisfies SiniflandirmaCevabi;
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
// 3359 a: CRM satış müşterisi durumu (uydurma); test başında değiştirilir.
let crmCevabi: () => Response = () => json(200, { durumlar: [{ firmaId: 10, durum: 'var', neden: null, kodlar: null }] });

interface Istek { yontem: string; yol: string; govde: unknown; baslik: Record<string, string> }

function sunucuKur(kullanici: Kullanici, yazma: (yol: string, govde: unknown) => Response = () => json(404, { kod: 'BULUNAMADI', mesaj: 'Yok' })) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    const govde = secenek?.body ? JSON.parse(String(secenek.body)) as unknown : undefined;
    istekler.push({ yontem, yol, govde, baslik: (secenek?.headers ?? {}) as Record<string, string> });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yontem === 'GET' && yol.startsWith('/musteri-tedarikci/firmalar?')) return json(200, LISTE);
    if (yontem === 'GET' && yol === '/musteri-tedarikci/siniflandirma-secenekleri') return json(200, secenekCevabi);
    if (yontem === 'GET' && yol === '/musteri-tedarikci/firmalar/10/siniflandirma') return json(200, SINIF_A);
    if (yontem === 'GET' && yol === '/musteri-tedarikci/firmalar/11/siniflandirma') return json(200, SINIF_BOS);
    if (yontem === 'GET' && yol === '/musteri-tedarikci/firmalar/10') return json(200, AYRINTI);
    if (yontem === 'GET' && yol === '/musteri-tedarikci/firmalar/11') return json(200, AYRINTI_B);
    if (yontem === 'GET' && yol.startsWith('/musteri-tedarikci/logo-cari/ara?')) return json(200, LOGO_ARAMA);
    if (yontem === 'GET' && yol.startsWith('/logo/cari-crm?')) return crmCevabi();
    if (yontem === 'POST') return yazma(yol, govde);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}

// Kart açıkken genel aramadan öteki firmaya geçmenin yerine.
function Gecis({ id }: { id: number }) {
  const git = useNavigate();
  return <button type="button" onClick={() => { void git(`/musteri-tedarikci?firma=${String(id)}`); }}>{`firma ${String(id)}`}</button>;
}

function ac(adres: string, gecisler: readonly number[] = []) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[adres]}>
          {gecisler.map((id) => <Gecis key={id} id={id} />)}
          <Routes>
            {rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}
          </Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}

const listeIstekleri = (istekler: Istek[]) => istekler.filter((i) => i.yontem === 'GET' && i.yol.startsWith('/musteri-tedarikci/firmalar?'));
const oturumCozuldu = async (istekler: Istek[]) => {
  await waitFor(() => expect(istekler.map((i) => i.yol)).toContain('/oturum'));
  await new Promise((coz) => setTimeout(coz, 20));
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  crmCevabi = () => json(200, { durumlar: [{ firmaId: 10, durum: 'var', neden: null, kodlar: null }] });
  secenekCevabi = SECENEKLER;
});

describe('Firma listesi', () => {
  it('liste gelir; kod, ad, tür, fason, il, adres sayısı ve koordinat görünür', async () => {
    const istekler = sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    const satirlar = screen.getAllByRole('row');
    const a = within(satirlar.find((s) => s.textContent?.includes('Ornek Musteri Ltd'))!);
    expect(a.getByText('M-001')).toBeTruthy();
    expect(a.getByText('Müşteri')).toBeTruthy();
    expect(a.getByText('Ornek Il')).toBeTruthy();
    expect(a.getByText('2')).toBeTruthy();
    expect(a.getByText('Koordinatı var')).toBeTruthy();
    const b = within(satirlar.find((s) => s.textContent?.includes('Ornek Fason Atolye'))!);
    expect(b.getByText('Tedarikçi')).toBeTruthy();
    expect(b.getByText('Fason')).toBeTruthy();
    expect(b.queryByText('Koordinatı var')).toBeNull();
    expect(listeIstekleri(istekler)[0]!.yol).toContain('aktif=true');
  });

  it.each([
    ['/musteri-tedarikci/musteriler', 'tur=musteri', 'Müşteriler'],
    ['/musteri-tedarikci/tedarikciler', 'tur=tedarikci', 'Tedarikçiler'],
    ['/musteri-tedarikci/fason', 'fason=true', 'Fason firmalar'],
  ])('%s menü maddesi isteğe %s süzgecini geçirir', async (adres, beklenen, baslik) => {
    const istekler = sunucuKur(OKUYUCU);
    ac(adres);
    await screen.findByText('Ornek Musteri Ltd');
    expect(screen.getByText(baslik)).toBeTruthy();
    expect(listeIstekleri(istekler)[0]!.yol).toContain(beklenen);
  });

  it.each(['/musteri-tedarikci', '/musteri-tedarikci/musteriler', '/musteri-tedarikci/tedarikciler', '/musteri-tedarikci/fason'])('5047: %s firmayı açanı ve son düzenleyeni gösterir', async (adres) => {
    sunucuKur(OKUYUCU);
    ac(adres);
    await screen.findByText('Ornek Musteri Ltd');
    expect(screen.getByRole('columnheader', { name: /Açan \/ düzenleyen/ })).toBeTruthy();
    expect(screen.getByText('Ornek Acan')).toBeTruthy();
    expect(screen.getByText('Ornek Duzenleyen')).toBeTruthy();
  });

  it('5047: geniş ekranda karta dönmez, yana kayar; tablette kart olur', async () => {
    const kayar = async () => (await screen.findByRole('table', { name: 'Firmalar' })).closest('.tc-tablo-kap')?.hasAttribute('data-kaydir');
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    expect(await kayar()).toBe(true);
    cleanup();
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    try {
      ac('/musteri-tedarikci');
      expect(await kayar()).toBe(false);
    } finally { vi.unstubAllGlobals(); }
  });

  it('5047: telefonda kart bütün alanları ve açanı gösterir', async () => {
    vi.stubGlobal('matchMedia', (sorgu: string) => ({ matches: sorgu.includes('max-width'), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    try {
      sunucuKur(OKUYUCU);
      ac('/musteri-tedarikci');
      await screen.findByText('Ornek Musteri Ltd');
      expect(document.querySelector('.tc-tablo-kap[data-kompakt]')).toBeNull();
      expect(document.querySelector('.tc-tablo-kap[data-kaydir]')).toBeNull();
      expect(screen.getByText('Ornek Acan')).toBeTruthy();
    } finally { vi.unstubAllGlobals(); }
  });

  it('ana sayfa tür ve fason süzgeci göndermez', async () => {
    const istekler = sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    const yol = listeIstekleri(istekler)[0]!.yol;
    expect(yol).not.toContain('tur=');
    expect(yol).not.toContain('fason=');
  });

  it('arama kutusu isteğe ara parametresini geçirir', async () => {
    const istekler = sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'ornek' } });
    await waitFor(() => expect(listeIstekleri(istekler).some((i) => i.yol.includes('ara=ornek'))).toBe(true));
  });

  it('arama kutusu yalnız sunucunun aradığı alanları söyler (kod, ad, vergi no)', async () => {
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    expect(screen.getByLabelText('Ara').getAttribute('placeholder')).toBe('Kod, ad ya da vergi no');
  });

  it('Durum süzgeci Tümü seçilince aktif parametresi gitmez', async () => {
    const istekler = sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    fireEvent.change(screen.getByLabelText('Durum'), { target: { value: '' } });
    await waitFor(() => expect(listeIstekleri(istekler).some((i) => !i.yol.includes('aktif='))).toBe(true));
  });
});

describe('Yazma yetkisi', () => {
  it('musteri-tedarikci.yaz yoksa ekle ve düzenle düğmeleri görünmez; okuma ayrıntısı açılır', async () => {
    const istekler = sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    await oturumCozuldu(istekler);
    expect(screen.queryByRole('button', { name: 'Yeni firma' })).toBeNull();

    fireEvent.click(screen.getByText('Ornek Musteri Ltd'));
    const panel = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    await within(panel).findByText('Ornek Depo');
    expect(within(panel).getByText('LOGO-1')).toBeTruthy();
    expect(within(panel).getByText('40.500000, 28.500000')).toBeTruthy();
    expect(within(panel).queryByRole('button', { name: 'Düzenle' })).toBeNull();
    expect(within(panel).queryByRole('button', { name: 'Diğer işlemler' })).toBeNull();
    expect(within(panel).queryByRole('button', { name: 'Adres ekle' })).toBeNull();
    expect(within(panel).queryByRole('button', { name: /adresini düzenle/ })).toBeNull();
    expect(within(panel).queryByRole('button', { name: /adresini kaldır/ })).toBeNull();
  });

  it('musteri-tedarikci.yaz varken yazma düğmeleri görünür', async () => {
    sunucuKur(YAZAR);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    await screen.findByRole('button', { name: 'Yeni firma' });

    fireEvent.click(screen.getByText('Ornek Musteri Ltd'));
    const panel = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    await within(panel).findByText('Ornek Depo');
    expect(within(panel).getByRole('button', { name: 'Düzenle' })).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Diğer işlemler' }));
    // Logo'ya bağlı kartta yeniden bağlama yoktur; Geçmiş yalnız denetim.oku ile gelir.
    expect((await within(panel).findAllByRole('menuitem')).map((o) => o.textContent)).toEqual(['Pasife al']);
    expect(within(panel).getByRole('button', { name: 'Adres ekle' })).toBeTruthy();
    expect(within(panel).getByRole('button', { name: 'Ornek Depo adresini düzenle' })).toBeTruthy();
    expect(within(panel).getByRole('button', { name: 'Ornek Depo adresini kaldır' })).toBeTruthy();
  });
});

describe('Ctrl K ile gelen istek (kart 1235)', () => {
  it('komutlar kabuğun denetiminden geçer: yol bir menü maddesi, işlem kayıtlı, simge sette', () => {
    expect(komutlariTopla({ './komutlar.ts': { komutlar } }).map((k) => k.anahtar)).toEqual(['musteri-yeni', 'tedarikci-yeni', 'fason-firma-yeni']);
  });

  it.each([
    ['/musteri-tedarikci/musteriler?yeni=1', 'musteri'],
    ['/musteri-tedarikci/tedarikciler?yeni=1', 'tedarikci'],
  ])('%s yazabilene formu %s türü seçili açar', async (adres, tur) => {
    sunucuKur(YAZAR);
    ac(adres);
    const form = await screen.findByRole('dialog', { name: 'Yeni firma' });
    expect((within(form).getByLabelText('Tür') as HTMLSelectElement).value).toBe(tur);
    fireEvent.click(within(form).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Yeni firma' })).toBeNull());
  });

  it('Yeni fason firma formu tedarikçi türüyle ve fason işaretli açar; müşteriye dönünce işaret gizlenir ve fason gitmez (MT-20)', async () => {
    const istekler = sunucuKur(YAZAR, () => json(200, { firma: { ...FIRMA_A, id: 12, ad: 'Ornek Yeni', fason: false } }));
    ac('/musteri-tedarikci/fason?yeni=1');
    const form = await screen.findByRole('dialog', { name: 'Yeni firma' });
    expect((within(form).getByLabelText('Tür') as HTMLSelectElement).value).toBe('tedarikci');
    expect((within(form).getByLabelText('Fason firma') as HTMLInputElement).checked).toBe(true);
    fireEvent.change(within(form).getByLabelText('Tür'), { target: { value: 'musteri' } });
    expect(within(form).queryByLabelText('Fason firma')).toBeNull();
    fireEvent.change(within(form).getByLabelText(/^Ad( \*)?$/), { target: { value: 'Ornek Yeni' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST')).toBe(true));
    expect(istekler.find((i) => i.yontem === 'POST')!.govde).toMatchObject({ tur: 'musteri', fason: false });
  });

  it('"Logo\'da ara" listedeki aramayı Logo\'da sürdürür; "Forma al" yeni firma formunu Logo bilgisiyle açar', async () => {
    const istekler = sunucuKur(YAZAR);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'deneme' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Logo\'da ara' }));
    const pencere = within(await screen.findByRole('dialog', { name: 'Logo\'da cari ara' }));
    expect(await pencere.findByText('Deneme Logo Cari')).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/musteri-tedarikci/logo-cari/ara?q=deneme')).toBe(true);
    fireEvent.click(pencere.getByRole('button', { name: 'Forma al' }));
    const form = within(await screen.findByRole('dialog', { name: 'Yeni firma' }));
    expect((form.getByLabelText(/^Ad( \*)?$/) as HTMLInputElement).value).toBe('Deneme Logo Cari');
    expect(screen.queryByRole('dialog', { name: 'Logo\'da cari ara' })).toBeNull();
  });

  it('okuyana "Logo\'da ara" görünmez', async () => {
    const istekler = sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    await oturumCozuldu(istekler);
    expect(screen.queryByRole('button', { name: 'Logo\'da ara' })).toBeNull();
  });

  it('yazamayana form açılmaz, istek gitmez', async () => {
    const istekler = sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci/fason?yeni=1');
    await screen.findByText('Ornek Musteri Ltd');
    await oturumCozuldu(istekler);
    expect(screen.queryByRole('dialog', { name: 'Yeni firma' })).toBeNull();
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });

  it('firma=<id> kartın ayrıntısını açar', async () => {
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci?firma=10');
    const panel = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    await within(panel).findByText('Ornek Depo');
  });

  it('5295: düzenleme açıkken öteki firmaya geçince açık form ve yazılan ona taşınmaz', async () => {
    sunucuKur(YAZAR);
    ac('/musteri-tedarikci?firma=11', [10, 11]);
    await screen.findByRole('dialog', { name: 'Ornek Fason Atolye' });
    fireEvent.click(screen.getByText('firma 10'));
    const panel = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    fireEvent.click(await within(panel).findByRole('button', { name: 'Düzenle' }));
    const form = await screen.findByRole('dialog', { name: 'Düzenle: Ornek Musteri Ltd' });
    fireEvent.change(within(form).getByLabelText(/^Ad( \*)?$/), { target: { value: 'Yazılan ad' } });
    fireEvent.click(screen.getByText('firma 11'));
    await screen.findByRole('dialog', { name: 'Ornek Fason Atolye' });
    expect(screen.queryByRole('dialog', { name: /^Düzenle/ })).toBeNull();
    expect(screen.queryByDisplayValue('Yazılan ad')).toBeNull();
  });
});

describe('Yazma akışları', () => {
  it('aynı ad uyarısı (kart 1829): Türkçe harf ve büyük/küçük farkı gözetmeden eşleşen kart koduyla gösterilir; kayıt engellenmez', async () => {
    const istekler = sunucuKur(YAZAR, () => json(200, { firma: { ...FIRMA_A, id: 12, kod: null } }));
    ac('/musteri-tedarikci?yeni=1');
    const form = await screen.findByRole('dialog', { name: 'Yeni firma' });
    fireEvent.change(within(form).getByLabelText(/^Ad( \*)?$/), { target: { value: '  ORNEK müşteri ltd ' } });
    expect(await within(form).findByText('Bu adla kayıtlı firma var: M-001', {}, { timeout: 2000 })).toBeTruthy();
    expect(listeIstekleri(istekler).some((i) => i.yol.includes('ara=ORNEK'))).toBe(true);
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST')).toBe(true));
  });

  const BENZER = { id: 10, kod: 'M-001', ad: 'Ornek Musteri Ltd', tur: 'musteri', vergiNo: null, il: 'Ornek Il', aktif: true } satisfies BenzerFirma;
  const benzerRet = () => json(409, { kod: 'ONAY_GEREKLI', mesaj: 'Bu adla kayıtlı firma var: M-001 Ornek Musteri Ltd.', ayrinti: { benzerFirmalar: [BENZER] } } satisfies HataGovdesi);
  const benzerliForm = async (kullanici: Kullanici = YAZAR) => {
    const istekler = sunucuKur(kullanici, (_, g) => ((g as FirmaEkleGovdesi).benzerOnayi ? json(200, { firma: { ...AYRINTI_B.firma, tur: 'musteri', enlem: null, boylam: null } }) : benzerRet()));
    ac('/musteri-tedarikci?yeni=1');
    const form = await screen.findByRole('dialog', { name: 'Yeni firma' });
    fireEvent.change(within(form).getByLabelText(/^Ad( \*)?$/), { target: { value: 'Ornek Musteri' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    return { istekler: () => istekler.filter((i) => i.yontem === 'POST'), form, soru: await screen.findByRole('dialog', { name: 'Bu adla kayıtlı firma var' }) };
  };

  it('4935 MUS-1: sunucu benzer firma bildirince kart gösterilir; Yine de ekle görülen kayıtla yeniden gönderir, konumsuz yeni kart sevk noktasını söyler', async () => {
    const { istekler, soru } = await benzerliForm({ ...YAZAR, islemler: [...YAZAR.islemler, 'sevkiyat.tanim-yaz'] });
    expect(within(soru).getByText('M-001 · Müşteri · Ornek Il')).toBeTruthy();
    expect(istekler()).toHaveLength(1);
    fireEvent.click(within(soru).getByRole('button', { name: 'Yine de ekle' }));
    const panel = await screen.findByRole('dialog', { name: 'Ornek Fason Atolye' });
    expect(istekler().map((i) => (i.govde as FirmaEkleGovdesi).benzerOnayi)).toEqual([undefined, [10]]);
    expect(istekler()[1]!.baslik[ISTEK_KIMLIGI_BASLIGI]).not.toBe(istekler()[0]!.baslik[ISTEK_KIMLIGI_BASLIGI]);
    expect((await within(panel).findByRole('link', { name: 'Sevk noktası ekle' })).getAttribute('href')).toBe('/sevkiyat/noktalar?yeni=1&firma=11');
  });

  it('4935 MUS-1: Vazgeç hiçbir şey göndermez, form yazılanlarla ve sunucunun iletisiyle açık kalır; Kartı aç var olan karta götürür', async () => {
    const { istekler, form, soru } = await benzerliForm();
    fireEvent.click(within(soru).getByRole('button', { name: 'Vazgeç' }));
    expect((await within(form).findByRole('alert')).textContent).toBe('Bu adla kayıtlı firma var: M-001 Ornek Musteri Ltd.');
    expect((within(form).getByLabelText(/^Ad( \*)?$/) as HTMLInputElement).value).toBe('Ornek Musteri');
    expect(istekler()).toHaveLength(1);
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ornek Musteri Ltd: Kartı aç' }));
    const panel = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    await within(panel).findByText('Ornek Depo');
    expect(screen.queryByRole('dialog', { name: 'Yeni firma' })).toBeNull();
    expect(istekler().every((i) => (i.govde as FirmaEkleGovdesi).benzerOnayi === undefined)).toBe(true);
    expect(within(panel).queryByText(/sevk noktası yok/)).toBeNull();
  });

  it('aynı ad uyarısı: düzeltilen kartın kendi adı uyarı vermez; benzeyen ama farklı ad da vermez', async () => {
    sunucuKur(YAZAR);
    ac('/musteri-tedarikci?firma=10');
    const panel = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    fireEvent.click(await within(panel).findByRole('button', { name: 'Düzenle' }));
    const form = await screen.findByRole('dialog', { name: 'Düzenle: Ornek Musteri Ltd' });
    await new Promise((coz) => setTimeout(coz, 600));
    expect(within(form).queryByText(/Bu adla kayıtlı firma var/)).toBeNull();
    fireEvent.change(within(form).getByLabelText(/^Ad( \*)?$/), { target: { value: 'Ornek Fason' } });
    await new Promise((coz) => setTimeout(coz, 600));
    expect(within(form).queryByText(/Bu adla kayıtlı firma var/)).toBeNull();
  });

  it('para birimi (kart 1829): sunucunun reddettiği kod alanın altında gösterilir, form açık kalır', async () => {
    const istekler = sunucuKur(YAZAR, () => json(400, {
      kod: 'DOGRULAMA', mesaj: 'Geçerli bir para birimi kodu girin (TRY, USD, EUR gibi).', alan: 'paraBirimi',
    } satisfies HataGovdesi));
    ac('/musteri-tedarikci?yeni=1');
    const form = await screen.findByRole('dialog', { name: 'Yeni firma' });
    fireEvent.change(within(form).getByLabelText(/^Ad( \*)?$/), { target: { value: 'Ornek Para' } });
    fireEvent.change(within(form).getByLabelText('Para birimi'), { target: { value: 'XYZ' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    expect(await within(form).findByText('Geçerli bir para birimi kodu girin (TRY, USD, EUR gibi).')).toBeTruthy();
    expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ paraBirimi: 'XYZ' });
    expect(screen.getByRole('dialog', { name: 'Yeni firma' })).toBeTruthy();
  });

  it('adres eklerken yapıştırılan konum kutuları doldurur; gövde kartın sürümünü ve koordinatı taşır, istek kimliği gider', async () => {
    const istekler = sunucuKur(YAZAR, () => json(200, { firma: { ...FIRMA_A, surum: 4 }, adresler: [ADRES_1] } satisfies FirmaAyrintiCevabi));
    ac('/musteri-tedarikci');
    fireEvent.click(await screen.findByText('Ornek Musteri Ltd'));
    const panel = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    await within(panel).findByText('Ornek Depo');
    fireEvent.click(within(panel).getByRole('button', { name: 'Adres ekle' }));

    const form = await screen.findByRole('dialog', { name: 'Adres ekle' });
    fireEvent.change(within(form).getByLabelText(/^Ad( \*)?$/), { target: { value: 'Ornek Sube' } });
    fireEvent.change(within(form).getByLabelText('Konumu yapıştır'), { target: { value: 'https://www.google.com/maps/place/x/@41.0123,29.0456,15z' } });
    expect((within(form).getByLabelText('Enlem') as HTMLInputElement).value).toBe('41.0123');
    expect((within(form).getByLabelText('Boylam') as HTMLInputElement).value).toBe('29.0456');
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));

    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST')).toBe(true));
    const istek = istekler.find((i) => i.yontem === 'POST')!;
    expect(istek.yol).toBe('/musteri-tedarikci/firmalar/10/adresler/ekle');
    expect(istek.govde).toMatchObject({ tur: 'teslim', ad: 'Ornek Sube', enlem: 41.0123, boylam: 29.0456, surum: 3 });
    expect(Object.keys(istek.baslik).map((k) => k.toLowerCase())).toContain(ISTEK_KIMLIGI_BASLIGI.toLowerCase());
  });

  it('enlem tek başına girilirse istek gitmez, hata gösterilir', async () => {
    const istekler = sunucuKur(YAZAR);
    ac('/musteri-tedarikci');
    fireEvent.click(await screen.findByText('Ornek Musteri Ltd'));
    const panel = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    await within(panel).findByText('Ornek Depo');
    fireEvent.click(within(panel).getByRole('button', { name: 'Adres ekle' }));
    const form = await screen.findByRole('dialog', { name: 'Adres ekle' });
    fireEvent.change(within(form).getByLabelText(/^Ad( \*)?$/), { target: { value: 'Ornek Sube' } });
    fireEvent.change(within(form).getByLabelText('Enlem'), { target: { value: '41.0' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    await within(form).findByText('Enlem ile boylam birlikte girilir.');
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });

  it('müşteri sınıfı (265 a) kartta görünür, düzenlemede seçilir ve gövdeyle gider; tedarikçi seçilince alan kalkar, sınıf boş gider', async () => {
    const istekler = sunucuKur(YAZAR, () => json(200, { firma: { ...FIRMA_A, surum: 4 } }));
    ac('/musteri-tedarikci');
    fireEvent.click(await screen.findByText('Ornek Musteri Ltd'));
    const panel = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    await within(panel).findByText('Ornek Depo');
    expect(within(panel).getByText('A sınıfı')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Düzenle' }));
    const form = await screen.findByRole('dialog', { name: 'Düzenle: Ornek Musteri Ltd' });
    const sinif = within(form).getByLabelText('Müşteri sınıfı') as HTMLSelectElement;
    expect(sinif.value).toBe('A');
    fireEvent.change(sinif, { target: { value: 'B' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(1));
    expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ musteriSinifi: 'B', surum: 3 });
    cleanup();

    const ikinci = sunucuKur(YAZAR, () => json(200, { firma: { ...FIRMA_A, tur: 'tedarikci', musteriSinifi: null, surum: 4 } }));
    ac('/musteri-tedarikci');
    fireEvent.click(await screen.findByText('Ornek Musteri Ltd'));
    const panel2 = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    await within(panel2).findByText('Ornek Depo');
    fireEvent.click(within(panel2).getByRole('button', { name: 'Düzenle' }));
    const form2 = await screen.findByRole('dialog', { name: 'Düzenle: Ornek Musteri Ltd' });
    fireEvent.change(within(form2).getByLabelText('Tür'), { target: { value: 'tedarikci' } });
    expect(within(form2).queryByLabelText('Müşteri sınıfı')).toBeNull();
    fireEvent.click(within(form2).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(ikinci.filter((i) => i.yontem === 'POST')).toHaveLength(1));
    expect(ikinci.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ tur: 'tedarikci', musteriSinifi: null });
  });

  it('müşteri kısaltması (4612 a) kartta görünür; düzenlemede büyük harfe çevrilir ve gövdeyle gider; boş bırakılırsa null gider', async () => {
    const istekler = sunucuKur(YAZAR, () => json(200, { firma: { ...FIRMA_A, kisaltma: 'ORN', surum: 4 } }));
    ac('/musteri-tedarikci');
    fireEvent.click(await screen.findByText('Ornek Musteri Ltd'));
    const panel = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    await within(panel).findByText('Ornek Depo');
    expect(within(panel).getByText('ORM')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Düzenle' }));
    const form = await screen.findByRole('dialog', { name: 'Düzenle: Ornek Musteri Ltd' });
    const alan = within(form).getByLabelText(/^Kısaltma/) as HTMLInputElement;
    expect(alan.value).toBe('ORM');
    expect(within(form).queryByText(/Kısaltma değişiyor/)).toBeNull();
    fireEvent.change(alan, { target: { value: 'orn' } });
    expect(alan.value).toBe('ORN');
    // Risk D1 notu 1: değişiklik geçer, açılmış projelerin eski önekte kalacağı alanın altında söylenir.
    expect(within(form).getByText('Kısaltma değişiyor: açılmış projeler ORM önekiyle kalır, yeni projeler ORN önekiyle açılır.')).toBeTruthy();
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(1));
    expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ kisaltma: 'ORN', surum: 3 });
  });

  it('sürüm çakışmasında (409) "Kayıt başkası tarafından değişti, yeniden yükleyin" iletisi gösterilir', async () => {
    const cakisma: HataGovdesi = { kod: 'CAKISMA', mesaj: 'Sunucu iletisi', ayrinti: { neden: ESKI_SURUM_NEDENI } };
    sunucuKur(YAZAR, () => json(409, cakisma));
    ac('/musteri-tedarikci');
    fireEvent.click(await screen.findByText('Ornek Musteri Ltd'));
    const panel = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    await within(panel).findByText('Ornek Depo');
    fireEvent.click(within(panel).getByRole('button', { name: 'Düzenle' }));
    const form = await screen.findByRole('dialog', { name: 'Düzenle: Ornek Musteri Ltd' });
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    expect(await within(form).findByText('Kayıt başkası tarafından değişti, yeniden yükleyin.')).toBeTruthy();
  });

  it('pasife alma finans ucuna kartın sürümüyle gider; sunucunun engel iletisi gösterilir', async () => {
    const engel: HataGovdesi = { kod: 'BAGIMLI_KAYIT', mesaj: 'Firmanın açık finans kaydı var.' };
    const istekler = sunucuKur(YAZAR, () => json(409, engel));
    ac('/musteri-tedarikci');
    fireEvent.click(await screen.findByText('Ornek Musteri Ltd'));
    const panel = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    await within(panel).findByText('Ornek Depo');
    fireEvent.click(within(panel).getByRole('button', { name: 'Diğer işlemler' }));
    fireEvent.click(await within(panel).findByRole('menuitem', { name: 'Pasife al' }));
    const onay = await screen.findByRole('dialog', { name: 'Firma pasife alınsın mı?' });
    fireEvent.click(within(onay).getByRole('button', { name: 'Pasife al' }));
    expect(await screen.findByText('Firmanın açık finans kaydı var.')).toBeTruthy();
    const istek = istekler.find((i) => i.yontem === 'POST')!;
    expect(istek.yol).toBe('/finans/firmalar/10/pasif');
    expect(istek.govde).toEqual({ surum: 3 });
  });
});

describe('Listede Logo bağı (3065)', () => {
  const satiri = (ad: string) => within(screen.getAllByRole('row').find((r) => r.textContent?.includes(ad))!);

  it('bağlı firmada "Bağlı" ve cari kodu, bağlı olmayanda yazabilene "Logo\'ya bağla" düğmesi görünür', async () => {
    sunucuKur(YAZAR);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    const a = satiri('Ornek Musteri Ltd');
    expect(a.getByText('Bağlı')).toBeTruthy();
    expect(a.getByText('LOGO-1')).toBeTruthy();
    expect(a.queryByRole('button', { name: /Logo'ya bağla/ })).toBeNull();
    const b = satiri('Ornek Fason Atolye');
    expect(b.queryByText('Bağlı')).toBeNull();
    expect(b.queryByText('ORN-CARI-9')).toBeNull();
    expect(b.getByRole('button', { name: "Ornek Fason Atolye firmasını Logo'ya bağla" })).toBeTruthy();
  });

  it('yazamayan bağlı olmayan firmada düğme görmez, "Bağlı değil" görür', async () => {
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    expect(satiri('Ornek Musteri Ltd').getByText('Bağlı')).toBeTruthy();
    const b = satiri('Ornek Fason Atolye');
    expect(b.getByText('Bağlı değil')).toBeTruthy();
    expect(b.queryByText('Bağlı')).toBeNull();
    expect(screen.queryByRole('button', { name: /Logo'ya bağla/ })).toBeNull();
  });

  it('satırdaki düğme ayrıntıyı açmadan Logo penceresini o firma için açar', async () => {
    const istekler = sunucuKur(YAZAR);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    fireEvent.click(satiri('Ornek Fason Atolye').getByRole('button', { name: /Logo'ya bağla/ }));
    const pencere = await screen.findByRole('dialog', { name: "Logo'ya bağla: Ornek Fason Atolye" });
    expect(await within(pencere).findByLabelText("Logo'da ara")).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Ornek Fason Atolye' })).toBeNull();
    expect(istekler.some((i) => i.yol === '/musteri-tedarikci/firmalar/11')).toBe(true);
    fireEvent.click(within(pencere).getAllByRole('button', { name: 'Kapat' })[0]!);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: "Logo'ya bağla: Ornek Fason Atolye" })).toBeNull());
  });
});

describe('Logo CRM satış müşterisi durumu (3359 a: CRM varsa "CRM", yoksa hiçbir şey)', () => {
  const crmIstekleri = (istekler: Istek[]) => istekler.filter((i) => i.yol.startsWith('/logo/cari-crm?')).map((i) => i.yol);
  const satir = (ad: string) => within(screen.getAllByRole('row').find((s) => s.textContent?.includes(ad))!);

  it('listede yalnız bağlı müşteri sorulur, tek istekle; CRM varsa bağlı rozetinin yanında "CRM"', async () => {
    const istekler = sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    expect(await satir('Ornek Musteri Ltd').findByText('CRM')).toBeTruthy();
    expect(crmIstekleri(istekler)).toEqual(['/logo/cari-crm?id=10']);
    expect(satir('Ornek Fason Atolye').queryByText(/CRM/)).toBeNull();
  });

  it('CRM yoksa ya da okunamadıysa listede CRM yazısı yok', async () => {
    for (const cevap of [{ durum: 'yok', neden: null }, { durum: 'okunamadi', neden: 'Köprüye ulaşılamadı.' }]) {
      crmCevabi = () => json(200, { durumlar: [{ firmaId: 10, ...cevap, kodlar: null }] });
      const istekler = sunucuKur(OKUYUCU);
      ac('/musteri-tedarikci');
      await screen.findByText('Ornek Musteri Ltd');
      await waitFor(() => expect(crmIstekleri(istekler)).toHaveLength(1));
      await waitFor(() => expect(satir('Ornek Musteri Ltd').getByText('Bağlı')).toBeTruthy());
      expect(screen.queryByText(/CRM/)).toBeNull();
      cleanup();
    }
  });

  it('ayrıntıda CRM varsa satır, kod listesi yoksa (eski yardımcı) "CRM" yazar; yoksa satır yok; tedarikçi sorulmaz', async () => {
    let istekler = sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci?firma=10');
    let pencere = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    expect(await within(pencere).findByText('Logo CRM satış müşterisi')).toBeTruthy();
    expect(within(pencere).getByText('CRM')).toBeTruthy();
    cleanup();
    crmCevabi = () => json(200, { durumlar: [{ firmaId: 10, durum: 'yok', neden: null, kodlar: null }] });
    istekler = sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci?firma=10');
    pencere = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    await waitFor(() => expect(crmIstekleri(istekler)).toEqual(['/logo/cari-crm?id=10']));
    expect(within(pencere).queryByText(/CRM/)).toBeNull();
    cleanup();
    istekler = sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci?firma=11');
    const b = await screen.findByRole('dialog', { name: 'Ornek Fason Atolye' });
    expect(within(b).queryByText(/CRM/)).toBeNull();
    expect(crmIstekleri(istekler).some((y) => y.split('=')[1]?.split(',').includes('11'))).toBe(false);
  });

  const kodlu = (kodlar: string[], sayi = kodlar.length, secilebilir = false) => () =>
    json(200, { durumlar: [{ firmaId: 10, durum: 'var', neden: null, kodlar: { kodlar, sayi, secilebilir } }] });

  it('3391 tek kod: ayrıntıda kod yazar, uyarı yok; listede "CRM"', async () => {
    crmCevabi = kodlu(['ORN-CRM-3001']);
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    expect(await satir('Ornek Musteri Ltd').findByText('CRM')).toBeTruthy();
    expect(screen.queryByText('ORN-CRM-3001')).toBeNull();
    cleanup();
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci?firma=10');
    const pencere = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    expect(await within(pencere).findByText('ORN-CRM-3001')).toBeTruthy();
    expect(within(pencere).queryByText('(tekliflerde kullanılır)')).toBeNull();
    expect(within(pencere).queryByRole('status')).toBeNull();
  });

  it('3391 çok kod: listede uyarı tonunda "CRM ×2", ayrıntıda ilki "(tekliflerde kullanılır)" ve hepsini sayan uyarı', async () => {
    crmCevabi = kodlu(['ORN-CRM-3002', 'ORN-CRM-3017']);
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    const rozet = await satir('Ornek Musteri Ltd').findByText('CRM ×2');
    expect(rozet.className).toMatch(/tc-rozet-uyari/);
    cleanup();
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci?firma=10');
    const pencere = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    const satirKutusu = (await within(pencere).findByText('Logo CRM satış müşterisi')).closest('div')!;
    expect(within(satirKutusu).getByText('(tekliflerde kullanılır)').previousElementSibling?.textContent).toBe('ORN-CRM-3002');
    const uyari = within(satirKutusu).getByRole('status');
    expect(uyari.textContent).toBe("Bu cari Logo'da 2 CRM müşterisine bağlı. Teklif ilkiyle gider; yanlışsa Logo'da fazla bağı kaldırın. ORN-CRM-3002, ORN-CRM-3017");
  });

  it('3391 20\'den fazla bağ: 20 kod ve "+N kod daha"; listede toplam sayı', async () => {
    const yirmi = Array.from({ length: 20 }, (_, i) => `ORN-CRM-${String(4000 + i)}`);
    crmCevabi = kodlu(yirmi, 23);
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    expect(await satir('Ornek Musteri Ltd').findByText('CRM ×23')).toBeTruthy();
    cleanup();
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci?firma=10');
    const pencere = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    const uyari = await within(pencere).findByRole('status');
    expect(uyari.textContent).toMatch(/^Bu cari Logo'da 23 CRM müşterisine bağlı\. Teklif ilkiyle gider; .* ORN-CRM-4000, .*ORN-CRM-4019, \+3 kod daha$/);
  });

  it('3391-2 yazan çok bağlı caride Logo\'daki kodlardan birini seçer; teklif o kodla gider yazar, uyarı kalkar', async () => {
    crmCevabi = kodlu(['ORN-CRM-3002', 'ORN-CRM-3017'], 2, true);
    const istekler = sunucuKur(YAZAR, (yol, govde) => (yol === '/musteri-tedarikci/firmalar/10/logo-crm-sec'
      ? json(200, { firma: { ...FIRMA_A, logoCrmKodu: (govde as { kod: string }).kod, surum: 4 } })
      : json(404, { kod: 'BULUNAMADI', mesaj: 'Yok' })));
    ac('/musteri-tedarikci?firma=10');
    const pencere = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    expect(await within(pencere).findByText(/Teklif Logo'nun seçtiği bağla gider \(varsayılan işaretli, yoksa en eski\); doğrusu başkaysa seçin/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'CRM müşterisini seç' }));
    const secim = await screen.findByRole('dialog', { name: 'Tekliflerde kullanılacak CRM müşterisi' });
    const grup = within(secim).getByRole('radiogroup', { name: 'CRM satış müşterisi' });
    expect(within(grup).getAllByRole('radio')).toHaveLength(3);
    fireEvent.click(within(grup).getByRole('radio', { name: 'ORN-CRM-3017' }));
    fireEvent.click(within(secim).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Tekliflerde kullanılacak CRM müşterisi' })).toBeNull());
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => [i.yol, i.govde])).toEqual([['/musteri-tedarikci/firmalar/10/logo-crm-sec', { kod: 'ORN-CRM-3017', surum: 3 }]]);
    expect(await within(pencere).findByText('(seçildi, tekliflerde kullanılır)')).toBeTruthy();
    expect(within(pencere).getByText('ORN-CRM-3017')).toBeTruthy();
    expect(within(pencere).queryByText(/doğrusu başkaysa seçin/)).toBeNull();
    expect(within(pencere).getByRole('button', { name: 'Değiştir' })).toBeTruthy();
  });

  it('3391-2 seçim düğmesi okuyana ve seçimi desteklemeyen yardımcıda yok; seçili kod Logo\'da bağlı değilse uyarı', async () => {
    crmCevabi = kodlu(['ORN-CRM-3002', 'ORN-CRM-3017'], 2, true);
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci?firma=10');
    let pencere = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    await within(pencere).findByText('Logo CRM satış müşterisi');
    expect(within(pencere).queryByRole('button', { name: 'CRM müşterisini seç' })).toBeNull();
    cleanup();
    crmCevabi = kodlu(['ORN-CRM-3002', 'ORN-CRM-3017'], 2, false);
    sunucuKur(YAZAR);
    ac('/musteri-tedarikci?firma=10');
    pencere = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    expect(await within(pencere).findByText(/yanlışsa Logo'da fazla bağı kaldırın/)).toBeTruthy();
    expect(within(pencere).queryByRole('button', { name: 'CRM müşterisini seç' })).toBeNull();
    cleanup();
    crmCevabi = kodlu(['ORN-CRM-3002', 'ORN-CRM-3017'], 2, true);
    const ayrinti = { ...AYRINTI, firma: { ...FIRMA_A, logoCrmKodu: 'ORN-CRM-9999' } };
    vi.unstubAllGlobals();
    sunucuKur(YAZAR);
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => (adres === '/api/musteri-tedarikci/firmalar/10'
      ? json(200, ayrinti) : asil(adres, secenek))));
    ac('/musteri-tedarikci?firma=10');
    pencere = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    const uyari = await within(pencere).findByRole('alert');
    expect(uyari.textContent).toBe("Seçili ORN-CRM-9999 Logo'da artık bu cariye bağlı değil; teklif gitmez. Yeniden seçin ya da seçimi kaldırın.");
    expect(within(pencere).getByRole('button', { name: 'Değiştir' })).toBeTruthy();
  });
});

describe('Firma sınıflandırması (4466)', () => {
  const satir = (ad: string) => within(screen.getAllByRole('row').find((r) => r.textContent?.includes(ad))!);

  it('T19 liste sütunu ilk iki kategori ve "+N"; kategorisiz satırda "yok"', async () => {
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    const a = satir('Ornek Musteri Ltd');
    expect(a.getByText('Isıl işlem')).toBeTruthy();
    expect(a.getByText('Metal')).toBeTruthy();
    expect(a.getByText('+1')).toBeTruthy();
    expect(satir('Ornek Fason Atolye').getAllByText('yok').length).toBeGreaterThan(0);
  });

  it('T19 süzgeç isteğe ve adrese yazılır; adresten gelen süzgeç ilk isteğe gider; pasif seçenek sunulmaz', async () => {
    const istekler = sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci?kategori=hizmet%7Cisil&sektor=savunma');
    await screen.findByText('Ornek Musteri Ltd');
    const ilk = decodeURIComponent(listeIstekleri(istekler)[0]!.yol);
    expect(ilk).toContain('kategori=hizmet|isil');
    expect(ilk).toContain('sektor=savunma');
    const kategori = await screen.findByLabelText('Kategori');
    await waitFor(() => expect(within(kategori).queryByText('Hizmet › Isıl işlem')).toBeTruthy());
    expect(within(kategori).queryByText('Hizmet › Kapalı hizmet')).toBeNull();
    expect(within(screen.getByLabelText('Sektör')).queryByText('Eski sektör')).toBeNull();
    fireEvent.change(kategori, { target: { value: 'hammadde|metal' } });
    await waitFor(() => expect(decodeURIComponent(listeIstekleri(istekler).at(-1)!.yol)).toContain('kategori=hammadde|metal'));
  });

  it('T15 kartta bölüm: sektör, kategori notu, "listede yok"; okuyanda Düzenle yok; boş kartta "yok"', async () => {
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci?firma=10');
    const bolum = await screen.findByRole('region', { name: 'Ne yapar, ne satar' });
    await within(bolum).findByText('Vakum');
    expect(within(bolum).getByText('Savunma')).toBeTruthy();
    expect(within(bolum).getByText('Üretim')).toBeTruthy();
    expect(within(bolum).getByText('silinen')).toBeTruthy();
    expect(within(bolum).getByText('listede yok')).toBeTruthy();
    expect(within(bolum).queryByRole('button', { name: 'Sınıflandırmayı düzenle' })).toBeNull();
    cleanup();
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci?firma=11');
    const bos = await screen.findByRole('region', { name: 'Ne yapar, ne satar' });
    await waitFor(() => expect(within(bos).getAllByText('yok').length).toBe(3));
  });

  it('T15 pencere: tam liste ve kart sürümüyle kaydeder; pasif seçenek yok, kayıtlı "listede yok" kaldırılabilir; istek kimliği gider', async () => {
    const istekler = sunucuKur(YAZAR, (yol) => (yol === '/musteri-tedarikci/firmalar/10/siniflandirma/kaydet' ? json(200, { ...SINIF_A, surum: 4 }) : json(404, {})));
    ac('/musteri-tedarikci?firma=10');
    const bolum = await screen.findByRole('region', { name: 'Ne yapar, ne satar' });
    fireEvent.click(await within(bolum).findByRole('button', { name: 'Sınıflandırmayı düzenle' }));
    const p = await screen.findByRole('dialog', { name: 'Ne yapar, ne satar' });
    await within(p).findByLabelText('Metal');
    expect(within(p).queryByLabelText('Kapalı hizmet')).toBeNull();
    // Pasif sektör yeni seçimde sunulmaz (Test bakışı I5); kayıtlı aktif sektör işaretli gelir.
    expect(within(p).queryByLabelText('Eski sektör')).toBeNull();
    expect((within(p).getByLabelText('Savunma') as HTMLInputElement).checked).toBe(true);
    expect((within(p).getByLabelText('Üretim') as HTMLInputElement).checked).toBe(true);
    fireEvent.click(within(p).getByLabelText('Tasarım'));
    fireEvent.click(within(p).getByLabelText('silinen (listede yok)'));
    fireEvent.click(within(p).getByLabelText('Metal'));
    fireEvent.change(within(p).getByLabelText('Metal notu'), { target: { value: ' Alüminyum ' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(istekler.some((i) => i.yol.endsWith('/siniflandirma/kaydet'))).toBe(true));
    const k = istekler.find((i) => i.yol.endsWith('/siniflandirma/kaydet'))!;
    expect(k.govde).toEqual({
      kategoriler: [{ tur: 'hizmet', kod: 'isil', aciklama: 'Vakum' }, { tur: 'hammadde', kod: 'metal', aciklama: 'Alüminyum' }],
      sektorler: ['savunma'], faaliyetTurleri: ['uretim', 'tasarim'], surum: 3,
    });
    expect(k.baslik[ISTEK_KIMLIGI_BASLIGI]).toBeTruthy();
  });

  it('4513 D7: tedarikçide faaliyet türü zorunlu; hepsi kalkınca Kaydet kapalı, kartta "yok, tedarikçide zorunlu"', async () => {
    sunucuKur(YAZAR);
    ac('/musteri-tedarikci?firma=10');
    const bolum = await screen.findByRole('region', { name: 'Ne yapar, ne satar' });
    fireEvent.click(await within(bolum).findByRole('button', { name: 'Sınıflandırmayı düzenle' }));
    const p = await screen.findByRole('dialog', { name: 'Ne yapar, ne satar' });
    await within(p).findByLabelText('Metal');
    expect(within(p).getByText('Faaliyet türü *')).toBeTruthy();
    fireEvent.click(within(p).getByLabelText('Üretim'));
    expect((within(p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(p).getByLabelText('Ham madde'));
    expect((within(p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('T15 409 iletisi ve ağaç okunamadığında Kaydet kapalı', async () => {
    const istekler = sunucuKur(YAZAR, () => json(409, { kod: 'CAKISMA', mesaj: 'Eski', ayrinti: { neden: ESKI_SURUM_NEDENI } } satisfies HataGovdesi));
    const okumalar = () => istekler.filter((i) => i.yol === '/musteri-tedarikci/firmalar/10/siniflandirma').length;
    ac('/musteri-tedarikci?firma=10');
    const bolum = await screen.findByRole('region', { name: 'Ne yapar, ne satar' });
    fireEvent.click(await within(bolum).findByRole('button', { name: 'Sınıflandırmayı düzenle' }));
    const p = await screen.findByRole('dialog', { name: 'Ne yapar, ne satar' });
    await within(p).findByLabelText('Metal');
    const once = okumalar();
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText('Kayıt başkası tarafından değişti, yeniden yükleyin.')).toBeTruthy();
    // 409'dan sonra kartın sınıflandırması yeniden okunur (Test bakışı I15).
    await waitFor(() => expect(okumalar()).toBeGreaterThan(once));
    cleanup();
    secenekCevabi = { ...SECENEKLER, agacVar: false, kategoriler: [] };
    sunucuKur(YAZAR);
    ac('/musteri-tedarikci?firma=10');
    const b2 = await screen.findByRole('region', { name: 'Ne yapar, ne satar' });
    fireEvent.click(await within(b2).findByRole('button', { name: 'Sınıflandırmayı düzenle' }));
    const p2 = await screen.findByRole('dialog', { name: 'Ne yapar, ne satar' });
    expect(await within(p2).findByText('Kategori listesi okunamadı; sınıflandırma şimdi kaydedilemez.')).toBeTruthy();
    expect((within(p2).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
