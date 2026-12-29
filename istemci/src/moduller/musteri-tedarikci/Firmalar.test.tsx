import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ESKI_SURUM_NEDENI } from '#paylasilan/hata.ts';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type {
  Adres, BenzerFirma, Firma, FirmaAyrintiCevabi, FirmaEkleGovdesi, FirmaKaydi, FirmaKayitlariCevabi, FirmaListesiCevabi, FirmaSatiri, SiniflandirmaCevabi, SiniflandirmaSecenekleriCevabi,
} from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { komutlariTopla } from '../../ortak/rota/komutlar.ts';
import { firmaParcalariniKur } from './firma-yuvasi.ts';
import { komutlar } from './komutlar.ts';
import { rotalar } from './rotalar.tsx';

const YAZAR: Kullanici = { id: 1, ad: 'Deneme Yazar', islemler: ['sayfa.musteri-tedarikci', 'musteri-tedarikci.oku', 'musteri-tedarikci.yaz'] };
const OKUYUCU: Kullanici = { id: 2, ad: 'Deneme Okuyucu', islemler: ['sayfa.musteri-tedarikci', 'musteri-tedarikci.oku'] };

const SATIR_A = {
  id: 10, kod: 'M-001', ad: 'Ornek Musteri Ltd', tur: 'musteri', fason: false, vergiNo: '1111111111', il: 'Ornek Il', aktif: true,
  logoCariKodu: 'LOGO-1', logoKayitNo: 5, telefon: '0999 000 00 00', ePosta: 'bilgi@ornek.test', musteriSinifi: 'A', eskiKodlar: ['ESKI-2', 'ESKI-1'],
  kategoriler: [{ tur: 'hizmet', kod: 'isil', ad: 'Isıl işlem' }, { tur: 'hammadde', kod: 'metal', ad: 'Metal' }], sektorler: [{ kod: 'savunma', ad: 'Savunma' }],
  iz: { acan: { ad: 'Ornek Acan', zaman: '2026-12-01T10:00:00+03:00' }, duzenleyen: { ad: 'Ornek Duzenleyen', zaman: '2026-12-02T11:30:00+03:00' } },
} satisfies FirmaKaydi;
const SATIR_B = {
  id: 11, kod: null, ad: 'Ornek Fason Atolye', tur: 'tedarikci', fason: true, vergiNo: null, il: null, aktif: true,
  // Cari kodu elle yazılmış, Logo kaydına bağlanmamış: listede bağlı görünmez (3065).
  logoCariKodu: 'ORN-CARI-9', logoKayitNo: null, telefon: null, ePosta: null, musteriSinifi: null, eskiKodlar: [], kategoriler: [], sektorler: [],
} satisfies FirmaKaydi;
const PASIF = { ...SATIR_B, id: 12, kod: 'M-012', ad: 'Ornek Eski Musteri', tur: 'musteri', fason: false, logoCariKodu: null, aktif: false } satisfies FirmaKaydi;
const uret = (sayi: number, o: Partial<FirmaKaydi> = {}): FirmaKaydi[] => Array.from({ length: sayi }, (_, i) => ({
  ...SATIR_B, id: 100 + i, kod: `ORN-${String(100 + i)}`, ad: `Ornek Firma ${String(100 + i)}`, tur: 'musteri', fason: false, logoCariKodu: null, ...o,
}));

// Yeni firma formundaki aynı ad araması eski liste ucunu kullanır.
const adSatiri = (f: FirmaKaydi): FirmaSatiri => ({
  id: f.id, kod: f.kod, ad: f.ad, tur: f.tur, fason: f.fason, vergiNo: f.vergiNo, il: f.il, aktif: f.aktif, logoCariKodu: f.logoCariKodu, logoKayitNo: f.logoKayitNo, adresSayisi: 0, koordinatli: false,
});
const LISTE = { firmalar: [SATIR_A, SATIR_B, PASIF], toplam: 3 } satisfies FirmaKayitlariCevabi;
let liste: FirmaKayitlariCevabi = LISTE;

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
  firma: { ...FIRMA_A, id: 11, kod: null, ad: 'Ornek Fason Atolye', tur: 'tedarikci', fason: true, vergiNo: null, logoCariKodu: 'ORN-CARI-9', logoKayitNo: null, logoGonderimDurumu: null, enlem: null, boylam: null, surum: 7 },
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
const SINIF_BOS = { kategoriler: [], sektorler: [], faaliyetTurleri: [], faaliyetZorunlu: true, surum: 7 } satisfies SiniflandirmaCevabi;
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
    if (yontem === 'GET' && yol === '/musteri-tedarikci/firma-listesi') return json(200, liste);
    if (yontem === 'GET' && yol.startsWith('/musteri-tedarikci/firmalar?')) {
      return json(200, { satirlar: [SATIR_A, SATIR_B].map(adSatiri), toplam: 2, sayfa: 1, sayfaBoyu: 20 } satisfies FirmaListesiCevabi);
    }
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

// Adres çubuğu ve geri tuşunun yerine.
function AdresCubugu() {
  const y = useLocation();
  const git = useNavigate();
  return <><output data-testid="adres">{`${y.pathname}${y.search}`}</output><button type="button" onClick={() => { void git(-1); }}>geri</button></>;
}

function ac(adres: string, gecisler: readonly number[] = [], onceki?: string) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={onceki === undefined ? [adres] : [onceki, adres]}>
          <AdresCubugu />
          {gecisler.map((id) => <Gecis key={id} id={id} />)}
          <Routes>
            {rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}
          </Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}

const adresim = () => screen.getByTestId('adres').textContent;
const cipGrubu = () => screen.getByRole('group', { name: 'Firma türü' });
const cipler = () => within(cipGrubu()).getAllByRole('button').map((d) => d.textContent);
const secili = () => cipGrubu().querySelector('[aria-pressed="true"]')?.textContent;
const cipeBas = (ad: string) => { fireEvent.click(within(cipGrubu()).getByRole('button', { name: new RegExp(`^${ad}`) })); };
const tablom = () => screen.getByRole('table', { name: 'Firmalar' });
const gorunenler = () => [...tablom().querySelectorAll('.tc-mt-firma')].map((x) => x.textContent);
const satir = (ad: string) => within(within(tablom()).getAllByRole('row').find((s) => s.textContent?.includes(ad))!);
const basliklar = () => within(tablom()).getAllByRole('columnheader').map((b) => b.textContent?.trim());
const yaz = (metin: string) => { fireEvent.change(screen.getByLabelText('Firmalarda ara'), { target: { value: metin } }); };
const sutunSuz = (sutun: string, metin: string) => {
  fireEvent.click(screen.getByRole('button', { name: `${sutun} sütunu` }));
  fireEvent.change(screen.getByRole('searchbox', { name: `${sutun} süzgeci` }), { target: { value: metin } });
};
const kutu = (yer: HTMLElement, ad: string) => within(yer).getByLabelText(ad) as HTMLInputElement;
const firmaAdi = (yer: HTMLElement) => within(yer).getByLabelText(/^Firma adı/) as HTMLInputElement;
const yazilanlar = (istekler: Istek[]) => istekler.filter((i) => i.yontem === 'POST');
// Firma penceresi kart ve form için aynıdır; başlığı değişir.
const duzenle = async (ad: string) => {
  const panel = await screen.findByRole('dialog', { name: ad });
  fireEvent.click(await within(panel).findByRole('button', { name: 'Düzenle' }));
  const form = await screen.findByRole('dialog', { name: `Düzenle: ${ad}` });
  await within(form).findByLabelText(/^Firma adı/);
  return form;
};
const adAramalari = (istekler: Istek[]) => istekler.filter((i) => i.yontem === 'GET' && i.yol.startsWith('/musteri-tedarikci/firmalar?'));
const listeIstekleri = (istekler: Istek[]) => istekler.filter((i) => i.yol === '/musteri-tedarikci/firma-listesi');
const oturumCozuldu = async (istekler: Istek[]) => {
  await waitFor(() => expect(istekler.map((i) => i.yol)).toContain('/oturum'));
  await new Promise((coz) => setTimeout(coz, 20));
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  crmCevabi = () => json(200, { durumlar: [{ firmaId: 10, durum: 'var', neden: null, kodlar: null }] });
  secenekCevabi = SECENEKLER;
  liste = LISTE;
  window.localStorage.clear();
});

describe('Firma listesi (5360: tek sayfa, süzgeç adreste)', () => {
  it('Tümü açılır: sayılı süzgeçler, ilişki, ne yaptığı, telefon ve açan görünür; pasif gelmez, liste bir kez okunur', async () => {
    const istekler = sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    expect(cipler()).toEqual(['Tümü 2', 'Müşteri 1', 'Tedarikçi 1', 'Fason 1', 'Pasif 1']);
    expect(secili()).toBe('Tümü 2');
    const a = satir('Ornek Musteri Ltd');
    for (const m of ['M-001', 'Müşteri', 'Isıl işlem, Metal', '0999 000 00 00', 'bilgi@ornek.test', 'Ornek Il', 'Savunma', 'Ornek Acan', 'Ornek Duzenleyen']) expect(a.getByText(m), m).toBeTruthy();
    const b = satir('Ornek Fason Atolye');
    expect(b.getByText('Fason')).toBeTruthy();
    // Fason zaten tedarikçidir; ikisi birden yazılmaz.
    expect(b.queryByText('Tedarikçi')).toBeNull();
    expect(gorunenler()).toEqual(['Ornek Fason Atolye', 'Ornek Musteri Ltd']);
    expect(listeIstekleri(istekler)).toHaveLength(1);
    expect(adAramalari(istekler)).toHaveLength(0);
  });

  it('süzgece basınca satırlar, sütunlar ve adres değişir; yeni istek gitmez', async () => {
    const istekler = sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    cipeBas('Müşteri');
    await waitFor(() => expect(gorunenler()).toEqual(['Ornek Musteri Ltd']));
    expect(adresim()).toBe('/musteri-tedarikci?tur=musteri');
    expect(basliklar()).toEqual(['Firma', 'Kod', 'Sınıf', 'Sektör', 'Telefon', 'E-posta', 'İl', 'Logo', 'Açan / düzenleyen']);
    cipeBas('Tedarikçi');
    await waitFor(() => expect(gorunenler()).toEqual(['Ornek Fason Atolye']));
    expect(basliklar()).toEqual(['Firma', 'Ne yapar, ne satar', 'Telefon', 'Kod', 'İl', 'Logo', 'Sektör', 'Açan / düzenleyen']);
    cipeBas('Pasif');
    await waitFor(() => expect(gorunenler()).toEqual(['Ornek Eski Musteri']));
    expect(adresim()).toBe('/musteri-tedarikci?aktif=false');
    cipeBas('Tümü');
    await waitFor(() => expect(gorunenler()).toHaveLength(2));
    expect(adresim()).toBe('/musteri-tedarikci');
    expect(listeIstekleri(istekler)).toHaveLength(1);
  });

  it.each([
    ['/musteri-tedarikci/musteriler', 'Müşteri 1', '?tur=musteri'],
    ['/musteri-tedarikci/tedarikciler', 'Tedarikçi 1', '?tur=tedarikci'],
    ['/musteri-tedarikci/fason', 'Fason 1', '?tur=fason'],
  ])('T11 eski adres %s tek sayfaya kendi süzgeciyle düşer; arama ve kart parametresi korunur, geri tuşu takılmaz', async (adres, cip, beklenen) => {
    sunucuKur(OKUYUCU);
    ac(adres);
    await waitFor(() => expect(secili()).toBe(cip));
    expect(adresim()).toBe(`/musteri-tedarikci${beklenen}`);
    cleanup();
    ac(`${adres}?ara=ornek&firma=10`, [], '/onceki');
    await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    await waitFor(() => expect(adresim()).toBe(`/musteri-tedarikci?ara=ornek&tur=${beklenen.split('=')[1]!}`));
    expect((screen.getByLabelText('Firmalarda ara') as HTMLInputElement).value).toBe('ornek');
    fireEvent.click(screen.getByText('geri'));
    expect(adresim()).toBe('/onceki');
  });

  it('T10 `?aktif=false` Pasif\'i, `?tur=musteri&aktif=false` Pasif\'te yalnız müşterileri açar', async () => {
    liste = { firmalar: [SATIR_A, PASIF, { ...PASIF, id: 13, ad: 'Ornek Eski Tedarikci', tur: 'tedarikci' }], toplam: 3 };
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci?aktif=false');
    await waitFor(() => expect(gorunenler()).toEqual(['Ornek Eski Musteri', 'Ornek Eski Tedarikci']));
    cleanup();
    ac('/musteri-tedarikci/musteriler?aktif=false');
    await waitFor(() => expect(gorunenler()).toEqual(['Ornek Eski Musteri']));
    expect(secili()).toBe('Pasif 2');
    // Süzgeç görünür ve kaldırılabilir; gizli kalmaz.
    expect(within(screen.getByRole('group', { name: 'Etkin sütun süzgeçleri' })).getByText(/İlişki/)).toBeTruthy();
    cleanup();
    ac('/musteri-tedarikci?aktif=');
    await waitFor(() => expect(secili()).toBe('Tümü 1'));
  });

  it('T4 arama yazarken süzer, sunucuya gitmez; eski kod, yaptığı iş ve telefon da aranır; adrese yazılır', async () => {
    const istekler = sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    for (const [ara, beklenen] of [['eski-1', 1], ['ISIL', 1], ['+90 999 000', 1], ['atolye', 1], ['ornek', 2]] as const) {
      yaz(ara);
      expect(gorunenler(), ara).toHaveLength(beklenen);
    }
    await waitFor(() => expect(adresim()).toBe('/musteri-tedarikci?ara=ornek'));
    expect(listeIstekleri(istekler)).toHaveLength(1);
  });

  it('bulunmayan aramada öteki süzgeçteki sonuç söylenir ve oraya geçilir; yazabilen aranan adla yeni firma açar', async () => {
    sunucuKur(YAZAR);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    yaz('m-012');
    expect(screen.getByText('"m-012" için Tümü süzgecinde firma yok.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Pasif içinde 1 sonuç' }));
    await waitFor(() => expect(gorunenler()).toEqual(['Ornek Eski Musteri']));
    yaz('Ornek Yepyeni');
    fireEvent.click(screen.getByRole('button', { name: 'Yeni firma olarak aç' }));
    const form = await screen.findByRole('dialog', { name: 'Yeni firma' });
    expect((within(form).getByLabelText(/^Firma adı/) as HTMLInputElement).value).toBe('Ornek Yepyeni');
  });

  it('T7 liste sınırda kesildiyse bunu yazar; bulunmayan arama "yok" demez', async () => {
    liste = { firmalar: [SATIR_A, SATIR_B], toplam: 9 };
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    expect(await screen.findByText(/^2 \/ 9 firma gösteriliyor/)).toBeTruthy();
    yaz('hicbir yerde');
    expect(screen.getByText(/Listenin tamamı yüklenmedi/)).toBeTruthy();
    expect(screen.queryByText(/firma yok/)).toBeNull();
  });

  it('T9 bağlantıdan gelen kategori anahtarla süzülür, adı yazar ve kaldırılabilir', async () => {
    const adas = { ...SATIR_B, id: 14, ad: 'Ornek Hammaddeci', kategoriler: [{ tur: 'hammadde', kod: 'isil', ad: 'Isıl işlem' }] } satisfies FirmaKaydi;
    liste = { firmalar: [SATIR_A, SATIR_B, adas], toplam: 3 };
    sunucuKur(YAZAR);
    ac('/musteri-tedarikci?kategori=hizmet%7Cisil&sektor=savunma');
    await waitFor(() => expect(gorunenler()).toEqual(['Ornek Musteri Ltd']));
    expect(await screen.findByText(/^Kategori: .+ › Isıl işlem$/)).toBeTruthy();
    yaz('atolye');
    // Firma kayıtlıdır, yalnız bağlantının süzgecine takılır: yeni kayıt önerilmez.
    expect(screen.getByRole('button', { name: 'Bağlantı süzgeci olmadan 1 sonuç' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeni firma olarak aç' })).toBeNull();
    yaz('');
    fireEvent.click(screen.getByRole('button', { name: /^Kategori: .* süzgecini kaldır$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Sektör: Savunma süzgecini kaldır' }));
    await waitFor(() => expect(gorunenler()).toHaveLength(3));
    expect(adresim()).toBe('/musteri-tedarikci');
  });

  it('T13 gizlenen sütunun süzgeci süzgeç değişince düşer; geri dönünce satır saklamaz', async () => {
    firmaParcalariniKur({ sutunlar: [{ anahtar: 'd', sira: 1, useSutunlar: () => [{ anahtar: 'td-onay', baslik: 'Onay', csv: (f) => (f.id === 11 ? 'Onaylı' : 'Yok'), hucre: (f) => (f.id === 11 ? 'Onaylı' : 'Yok') }] }] });
    try {
      liste = { firmalar: [SATIR_A, SATIR_B, { ...SATIR_B, id: 15, ad: 'Ornek Tedarikci' }], toplam: 3 };
      sunucuKur(OKUYUCU);
      ac('/musteri-tedarikci?tur=tedarikci');
      await waitFor(() => expect(gorunenler()).toHaveLength(2));
      sutunSuz('Onay', 'Onaylı');
      await waitFor(() => expect(gorunenler()).toEqual(['Ornek Fason Atolye']));
      cipeBas('Müşteri');
      await waitFor(() => expect(gorunenler()).toEqual(['Ornek Musteri Ltd']));
      expect(screen.queryByRole('group', { name: 'Etkin sütun süzgeçleri' })).toBeNull();
      cipeBas('Tedarikçi');
      await waitFor(() => expect(gorunenler()).toHaveLength(2));
    } finally { firmaParcalariniKur(); }
  });

  it('5047: masaüstünde ve tablette karta dönmez, yana kayar', async () => {
    const kayar = async () => (await screen.findByRole('table', { name: 'Firmalar' })).closest('.tc-tablo-kap')?.hasAttribute('data-kaydir');
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    expect(await kayar()).toBe(true);
    cleanup();
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    ac('/musteri-tedarikci');
    expect(await kayar()).toBe(true);
  });

  it('telefonda satır kısa kayıttır: ad, ilişki, kod ve basınca arayan telefon', async () => {
    vi.stubGlobal('matchMedia', (sorgu: string) => ({ matches: sorgu.includes('max-width'), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    sunucuKur(YAZAR);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    expect(screen.getByText('Müşteri')).toBeTruthy();
    expect(screen.getByRole('link', { name: '0999 000 00 00' }).getAttribute('href')).toBe('tel:09990000000');
    expect(screen.getByRole('link', { name: 'bilgi@ornek.test' }).getAttribute('href')).toBe('mailto:bilgi@ornek.test');
    fireEvent.click(screen.getByRole('link', { name: '0999 000 00 00' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    // Art arda kayıt masa başı işidir; telefonda düğme yer tutmaz.
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni firma' }));
    const form = await screen.findByRole('dialog', { name: 'Yeni firma' });
    expect(within(form).getByRole('button', { name: 'Kaydet (2 eksik)' })).toBeTruthy();
    expect(within(form).queryByRole('button', { name: 'Kaydet, yenisini aç' })).toBeNull();
  });
});

describe('Sayfa ve kart sırası (5360)', () => {
  it('T8, T27 çizilen yalnız sayfa kadar satırdır; ikinci sayfada CRM yalnız görünenler için sorulur', async () => {
    liste = { firmalar: uret(60, { logoKayitNo: 1, logoCariKodu: 'LOGO-9' }), toplam: 60 };
    crmCevabi = () => json(200, { durumlar: [{ firmaId: 159, durum: 'var', neden: null, kodlar: null }] });
    const istekler = sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Firma 100');
    expect(gorunenler()).toHaveLength(50);
    fireEvent.click(screen.getByRole('button', { name: /Sonraki/ }));
    await waitFor(() => expect(gorunenler()).toHaveLength(10));
    expect(await satir('Ornek Firma 159').findByText('CRM')).toBeTruthy();
    const sorulan = istekler.filter((i) => i.yol.startsWith('/logo/cari-crm?')).map((i) => decodeURIComponent(i.yol).split('=')[1]!.split(',').length);
    expect(sorulan).toEqual([50, 10]);
    yaz('159');
    expect(gorunenler()).toEqual(['Ornek Firma 159']);
  });

  it('T16 oklar görünen sırada gider, sayfa sınırını geçer; uçlarda basılmaz', async () => {
    liste = { firmalar: uret(51), toplam: 51 };
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    fireEvent.click(await screen.findByText('Ornek Firma 149'));
    const panel = await screen.findByRole('dialog');
    expect(within(panel).getByText('50 / 51')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Sonraki firma' }));
    expect(within(panel).getByText('51 / 51')).toBeTruthy();
    expect((within(panel).getByRole('button', { name: 'Sonraki firma' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Ornek Firma 150')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Önceki firma' }));
    expect(within(panel).getByText('50 / 51')).toBeTruthy();
  });

  it('T16 sıralama tersine çevrilince oklar listenin yeni sırasını izler', async () => {
    liste = { firmalar: uret(3), toplam: 3 };
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Firma 100');
    fireEvent.click(within(within(tablom()).getByRole('columnheader', { name: /^Firma/ })).getByRole('button', { name: /^Firma(?! sütunu)/ }));
    await waitFor(() => expect(gorunenler()).toEqual(['Ornek Firma 102', 'Ornek Firma 101', 'Ornek Firma 100']));
    fireEvent.click(screen.getByText('Ornek Firma 102'));
    const panel = await screen.findByRole('dialog');
    fireEvent.click(within(panel).getByRole('button', { name: 'Sonraki firma' }));
    expect(within(panel).getByText('2 / 3')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Sonraki firma' }));
    expect(within(panel).getByText('3 / 3')).toBeTruthy();
  });

  it('T12 bağlantıyla gelen süzgeç dışı firmanın kartı açılır, oklar basılmaz; olmayan firmada ileti', async () => {
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci?tur=tedarikci&firma=10');
    const panel = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    for (const ad of ['Önceki firma', 'Sonraki firma']) expect((within(panel).getByRole('button', { name: ad }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    ac('/musteri-tedarikci?firma=999');
    expect(await within(await screen.findByRole('dialog', { name: 'Firma' })).findByText('Adres bulunamadı.')).toBeTruthy();
  });

  it('T17 yazmadan sonra liste ve sayılar yenilenir', async () => {
    const istekler = sunucuKur(YAZAR, () => json(200, { firma: { ...FIRMA_A, surum: 4 } }));
    ac('/musteri-tedarikci?firma=10');
    const panel = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    fireEvent.click(await within(panel).findByRole('button', { name: 'Düzenle' }));
    const form = await screen.findByRole('dialog', { name: 'Düzenle: Ornek Musteri Ltd' });
    await within(form).findByLabelText(/^Firma adı/);
    await within(form).findByLabelText('Telefon');
    liste = { firmalar: [{ ...SATIR_A, aktif: false }, SATIR_B, PASIF], toplam: 3 };
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(cipler()).toEqual(['Tümü 1', 'Müşteri 0', 'Tedarikçi 1', 'Fason 1', 'Pasif 2']));
    expect(listeIstekleri(istekler)).toHaveLength(2);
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
    ['/musteri-tedarikci?yeni=1', 'Yeni firma', []],
    ['/musteri-tedarikci?tur=musteri&yeni=1', 'Yeni müşteri', ['Müşteri']],
    ['/musteri-tedarikci/tedarikciler?yeni=1', 'Yeni tedarikçi', ['Tedarikçi']],
    ['/musteri-tedarikci/fason?yeni=1', 'Yeni fason firma', ['Tedarikçi', 'Fason']],
  ])('%s yazabilene "%s" formunu ilişkisi seçili açar; istek adresten düşer', async (adres, baslik, isaretli) => {
    sunucuKur(YAZAR);
    ac(adres);
    const form = await screen.findByRole('dialog', { name: baslik });
    expect(['Müşteri', 'Tedarikçi', 'Fason'].filter((k) => kutu(form, k).checked)).toEqual(isaretli);
    await waitFor(() => expect(adresim()).not.toContain('yeni'));
    fireEvent.click(within(form).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('T19 fason işareti tedarikçiyi de işaretler, tedarikçi kalkınca fason da kalkar (MT-20); seçim yoksa kayıt gitmez', async () => {
    const istekler = sunucuKur(YAZAR, () => json(200, { firma: { ...FIRMA_A, id: 12, ad: 'Ornek Yeni', fason: false } }));
    ac('/musteri-tedarikci?yeni=1');
    const form = await screen.findByRole('dialog', { name: 'Yeni firma' });
    fireEvent.change(firmaAdi(form), { target: { value: 'Ornek Yeni' } });
    fireEvent.click(kutu(form, 'Fason'));
    expect(kutu(form, 'Tedarikçi').checked).toBe(true);
    fireEvent.click(kutu(form, 'Tedarikçi'));
    expect(kutu(form, 'Fason').checked).toBe(false);
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet (1 eksik)' }));
    expect(await within(form).findByText('En az birini seçin.')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(kutu(form, 'Müşteri')));
    expect(yazilanlar(istekler)).toHaveLength(0);
    fireEvent.click(kutu(form, 'Müşteri'));
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazilanlar(istekler)).toHaveLength(1));
    const govde = yazilanlar(istekler)[0]!.govde as FirmaEkleGovdesi;
    expect(govde).toMatchObject({ tur: 'musteri', fason: false });
    // Dokunulmayan sınıflandırma gönderilmez.
    expect(govde.siniflandirma).toBeUndefined();
  });

  it('"Logo\'da ara" listedeki aramayı Logo\'da sürdürür; "Forma al" yeni firma formunu Logo bilgisiyle açar', async () => {
    const istekler = sunucuKur(YAZAR);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    yaz('deneme');
    fireEvent.click(screen.getByLabelText('Tablo seçenekleri', { selector: 'summary' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Logo\'da ara' }));
    const pencere = within(await screen.findByRole('dialog', { name: 'Logo\'da cari ara' }));
    expect(await pencere.findByText('Deneme Logo Cari')).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/musteri-tedarikci/logo-cari/ara?q=deneme')).toBe(true);
    fireEvent.click(pencere.getByRole('button', { name: 'Forma al' }));
    const form = within(await screen.findByRole('dialog', { name: 'Yeni firma' }));
    expect((form.getByLabelText(/^Firma adı/) as HTMLInputElement).value).toBe('Deneme Logo Cari');
    expect(screen.queryByRole('dialog', { name: 'Logo\'da cari ara' })).toBeNull();
  });

  it('okuyana "Logo\'da ara" görünmez', async () => {
    const istekler = sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    await oturumCozuldu(istekler);
    fireEvent.click(screen.getByLabelText('Tablo seçenekleri', { selector: 'summary' }));
    expect(screen.queryByRole('button', { name: 'Logo\'da ara' })).toBeNull();
  });

  it('yazamayana form açılmaz, istek gitmez', async () => {
    const istekler = sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci/fason?yeni=1');
    await screen.findByText('Ornek Fason Atolye');
    await oturumCozuldu(istekler);
    expect(screen.queryByRole('dialog')).toBeNull();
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
    await within(form).findByLabelText(/^Firma adı/);
    fireEvent.change(firmaAdi(form), { target: { value: 'Yazılan ad' } });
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
    fireEvent.change(firmaAdi(form), { target: { value: '  ORNEK müşteri ltd ' } });
    expect(await within(form).findByText('Bu adla kayıtlı firma var: M-001', {}, { timeout: 2000 })).toBeTruthy();
    expect(adAramalari(istekler).some((i) => i.yol.includes('ara=ORNEK'))).toBe(true);
    fireEvent.click(kutu(form, 'Müşteri'));
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST')).toBe(true));
  });

  const BENZER = { id: 10, kod: 'M-001', ad: 'Ornek Musteri Ltd', tur: 'musteri', vergiNo: null, il: 'Ornek Il', aktif: true } satisfies BenzerFirma;
  const benzerRet = () => json(409, { kod: 'ONAY_GEREKLI', mesaj: 'Bu adla kayıtlı firma var: M-001 Ornek Musteri Ltd.', ayrinti: { benzerFirmalar: [BENZER] } } satisfies HataGovdesi);
  const benzerliForm = async (kullanici: Kullanici = YAZAR) => {
    const istekler = sunucuKur(kullanici, (_, g) => ((g as FirmaEkleGovdesi).benzerOnayi ? json(200, { firma: { ...AYRINTI_B.firma, tur: 'musteri', enlem: null, boylam: null } }) : benzerRet()));
    ac('/musteri-tedarikci?yeni=1');
    const form = await screen.findByRole('dialog', { name: 'Yeni firma' });
    fireEvent.change(firmaAdi(form), { target: { value: 'Ornek Musteri' } });
    fireEvent.click(kutu(form, 'Müşteri'));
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
    expect(firmaAdi(form).value).toBe('Ornek Musteri');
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
    await within(form).findByLabelText(/^Firma adı/);
    await new Promise((coz) => setTimeout(coz, 600));
    expect(within(form).queryByText(/Bu adla kayıtlı firma var/)).toBeNull();
    fireEvent.change(firmaAdi(form), { target: { value: 'Ornek Fason' } });
    await new Promise((coz) => setTimeout(coz, 600));
    expect(within(form).queryByText(/Bu adla kayıtlı firma var/)).toBeNull();
  });

  it('para birimi (kart 1829): sunucunun reddettiği kod alanın altında gösterilir, form açık kalır', async () => {
    const istekler = sunucuKur(YAZAR, () => json(400, {
      kod: 'DOGRULAMA', mesaj: 'Geçerli bir para birimi kodu girin (TRY, USD, EUR gibi).', alan: 'paraBirimi',
    } satisfies HataGovdesi));
    ac('/musteri-tedarikci?yeni=1');
    const form = await screen.findByRole('dialog', { name: 'Yeni firma' });
    fireEvent.change(firmaAdi(form), { target: { value: 'Ornek Para' } });
    fireEvent.click(kutu(form, 'Müşteri'));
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

    const form = await screen.findByRole('dialog', { name: /^Adres ekle/ });
    fireEvent.change(within(form).getByLabelText(/^Ad( \*)?$/), { target: { value: 'Ornek Sube' } });
    fireEvent.change(within(form).getByLabelText('Konumu yapıştır'), { target: { value: 'https://www.google.com/maps/place/x/@41.0123,29.0456,15z' } });
    expect((within(form).getByLabelText('Enlem') as HTMLInputElement).value).toBe('41.0123');
    expect((within(form).getByLabelText('Boylam') as HTMLInputElement).value).toBe('29.0456');
    fireEvent.click(within(form).getByRole('button', { name: /^Kaydet/ }));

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
    const form = await screen.findByRole('dialog', { name: /^Adres ekle/ });
    fireEvent.change(within(form).getByLabelText(/^Ad( \*)?$/), { target: { value: 'Ornek Sube' } });
    fireEvent.change(within(form).getByLabelText('Enlem'), { target: { value: '41.0' } });
    const konum = within(form).getByLabelText('Enlem').closest('details')!;
    expect(konum.open).toBe(false);
    fireEvent.click(within(form).getByRole('button', { name: /^Kaydet/ }));
    await within(form).findByText('Enlem ile boylam birlikte girilir.');
    expect(konum.open).toBe(true);
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });

  it('5502: yapıştırılan adres kutularına ayrılır, adı önerilir; elle yazılan kutu ve ad ezilmez', async () => {
    const istekler = sunucuKur(YAZAR, () => json(200, { firma: { ...FIRMA_A, surum: 4 }, adresler: [ADRES_1] } satisfies FirmaAyrintiCevabi));
    ac('/musteri-tedarikci');
    fireEvent.click(await screen.findByText('Ornek Musteri Ltd'));
    const panel = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    await within(panel).findByText('Ornek Depo');
    fireEvent.click(within(panel).getByRole('button', { name: 'Adres ekle' }));
    const form = await screen.findByRole('dialog', { name: 'Adres ekle Ornek Musteri Ltd' });
    const kutular = () => [/^Ad( \*)?$/, 'Adres', 'İlçe', 'İl', 'Posta kodu'].map((e) => (within(form).getByLabelText(e) as HTMLInputElement).value);
    const metin = within(form).getByLabelText('Adresin tamamı');
    expect(document.activeElement).toBe(metin);
    fireEvent.change(metin, { target: { value: 'Örnek Mah. 12. Sok. No: 5\n16120 Nilüfer/Bursa' } });
    expect(kutular()).toEqual(['Teslim, Nilüfer', 'Örnek Mah. 12. Sok. No: 5', 'Nilüfer', 'Bursa', '16120']);
    fireEvent.click(within(form).getByRole('radio', { name: 'Fatura' }));
    expect(kutular()[0]).toBe('Fatura, Nilüfer');
    fireEvent.keyDown(metin, { key: 'Enter' });
    expect(document.activeElement).toBe(within(form).getByLabelText(/^Ad( \*)?$/));
    fireEvent.change(within(form).getByLabelText(/^Ad( \*)?$/), { target: { value: 'ORN Şube 2' } });
    fireEvent.change(within(form).getByLabelText('Posta kodu'), { target: { value: '16140' } });
    fireEvent.change(metin, { target: { value: 'Örnek Cad. No: 7 34710 Kadıköy/İstanbul' } });
    expect(kutular()).toEqual(['ORN Şube 2', 'Örnek Cad. No: 7', 'Kadıköy', 'İstanbul', '16140']);
    expect(within(form).getByText('Posta kodu elle yazıldı, metinden alınmadı.')).toBeTruthy();
    // Metnin tamamının yerine yenisi yapıştırılınca eski adresin elle yazılan parçası yenisine karışmaz.
    (metin as HTMLTextAreaElement).select();
    fireEvent.paste(metin);
    fireEvent.change(metin, { target: { value: 'Örnek Bulv. No: 9 35100 Bornova/İzmir' } });
    expect(kutular()).toEqual(['ORN Şube 2', 'Örnek Bulv. No: 9', 'Bornova', 'İzmir', '35100']);
    fireEvent.change(within(form).getByLabelText('İlçe'), { target: { value: 'Osmangazi' } });
    expect(within(form).queryByText(/elle yazıldı/)).toBeNull();
    fireEvent.change(metin, { target: { value: '' } });
    expect(kutular()).toEqual(['ORN Şube 2', 'Örnek Bulv. No: 9', 'Osmangazi', 'İzmir', '35100']);
    // Elle boşaltılan kutu korunmaz, metinden dolar.
    fireEvent.change(metin, { target: { value: 'Örnek Mah. No: 5 16120 Nilüfer/Bursa' } });
    for (const value of ['Örnek', '']) fireEvent.change(within(form).getByLabelText('Adres'), { target: { value } });
    fireEvent.change(metin, { target: { value: 'Örnek Cad. No: 7 34710 Kadıköy/İstanbul' } });
    expect(kutular()).toEqual(['ORN Şube 2', 'Örnek Cad. No: 7', 'Kadıköy', 'İstanbul', '34710']);
    fireEvent.keyDown(metin, { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST')).toBe(true));
    expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({ tur: 'fatura', ad: 'ORN Şube 2', adres: 'Örnek Cad. No: 7', ilce: 'Kadıköy', il: 'İstanbul', postaKodu: '34710', enlem: null, boylam: null, surum: 3 });
  });

  it('müşteri sınıfı (265 a) kartta görünür, düzenlemede seçilir ve gövdeyle gider; tedarikçi seçilince alan kalkar, sınıf boş gider', async () => {
    const istekler = sunucuKur(YAZAR, () => json(200, { firma: { ...FIRMA_A, surum: 4 } }));
    ac('/musteri-tedarikci');
    fireEvent.click(await screen.findByText('Ornek Musteri Ltd'));
    const panel = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    await within(panel).findByText('Ornek Depo');
    expect(within(panel).getByText('A sınıfı')).toBeTruthy();
    const form = await duzenle('Ornek Musteri Ltd');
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
    const form2 = await duzenle('Ornek Musteri Ltd');
    fireEvent.click(kutu(form2, 'Tedarikçi'));
    expect(within(form2).queryByText(/silinir/)).toBeNull();
    fireEvent.click(kutu(form2, 'Müşteri'));
    // T20: sınıfın silineceği kaydetmeden söylenir (MT-21).
    expect(within(form2).getByText('Müşteri işareti kalktı: kaydedince müşteri sınıfı (A sınıfı) silinir.')).toBeTruthy();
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
    const form = await duzenle('Ornek Musteri Ltd');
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
    const form = await duzenle('Ornek Musteri Ltd');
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
  it('bağlı firmada "Bağlı" ve cari kodu, bağlı olmayanda yazabilene "Logo\'ya bağla" düğmesi görünür', async () => {
    sunucuKur(YAZAR);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    const a = satir('Ornek Musteri Ltd');
    expect(a.getByText('Bağlı')).toBeTruthy();
    expect(a.getByTitle('Logo cari kodu LOGO-1')).toBeTruthy();
    expect(a.queryByRole('button', { name: /Logo'ya bağla/ })).toBeNull();
    const b = satir('Ornek Fason Atolye');
    expect(b.queryByText('Bağlı')).toBeNull();
    expect(b.queryByText('ORN-CARI-9')).toBeNull();
    expect(b.getByRole('button', { name: "Ornek Fason Atolye firmasını Logo'ya bağla" })).toBeTruthy();
  });

  it('yazamayan bağlı olmayan firmada düğme görmez, "Bağlı değil" görür', async () => {
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    expect(satir('Ornek Musteri Ltd').getByText('Bağlı')).toBeTruthy();
    const b = satir('Ornek Fason Atolye');
    expect(b.getByText('Bağlı değil')).toBeTruthy();
    expect(b.queryByText('Bağlı')).toBeNull();
    expect(screen.queryByRole('button', { name: /Logo'ya bağla/ })).toBeNull();
  });

  it('satırdaki düğme ayrıntıyı açmadan Logo penceresini o firma için açar', async () => {
    const istekler = sunucuKur(YAZAR);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Musteri Ltd');
    fireEvent.click(satir('Ornek Fason Atolye').getByRole('button', { name: /Logo'ya bağla/ }));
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
    expect(within(pencere).queryByText(/CRM müşterisine bağlı/)).toBeNull();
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
    const uyari = (await within(pencere).findByText(/CRM müşterisine bağlı/)).closest('[role="status"]')!;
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

  it('CRM seçim penceresi açıkken firma değiştiyse seçim açılıştaki sürümle gider; ikinci Kaydet de başkasınınkini ezmez', async () => {
    crmCevabi = kodlu(['ORN-CRM-3002', 'ORN-CRM-3017'], 2, true);
    const istekler = sunucuKur(YAZAR, () => json(409, { kod: 'CAKISMA', mesaj: 'Eski', ayrinti: { neden: ESKI_SURUM_NEDENI } } satisfies HataGovdesi));
    const sunucu = globalThis.fetch;
    let yenilendi = 0;
    vi.stubGlobal('fetch', async (adres: string, secenek?: RequestInit) => {
      if (adres !== '/api/musteri-tedarikci/firmalar/10' || yazilanlar(istekler).length === 0) return sunucu(adres, secenek);
      yenilendi += 1;
      return json(200, { ...AYRINTI, firma: { ...FIRMA_A, logoCrmKodu: 'ORN-CRM-3002', surum: 4 } });
    });
    ac('/musteri-tedarikci?firma=10');
    const pencere = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    fireEvent.click(await within(pencere).findByRole('button', { name: 'CRM müşterisini seç' }));
    const secim = await screen.findByRole('dialog', { name: 'Tekliflerde kullanılacak CRM müşterisi' });
    fireEvent.click(within(secim).getByRole('radio', { name: 'ORN-CRM-3017' }));
    fireEvent.click(within(secim).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yenilendi).toBe(1));
    await within(pencere).findByText('(seçildi, tekliflerde kullanılır)');
    fireEvent.click(within(secim).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazilanlar(istekler)).toHaveLength(2));
    expect(yazilanlar(istekler).map((i) => (i.govde as { surum: number }).surum)).toEqual([3, 3]);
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

describe('Firma sınıflandırması (4466; 5360: firma formunun bölümü, tek kayıt)', () => {
  const bolumu = (form: HTMLElement, ad: string) => within(form).getByText(ad, { selector: 'summary *' }).closest('details')!;

  it('T15 kartta bölüm: sektör, kategori notu, "listede yok"; okuyanda Düzenle yok; boş kartta tek cümle', async () => {
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci?firma=10');
    const bolum = await screen.findByRole('region', { name: 'Sektör' });
    await within(bolum).findByText('Vakum');
    for (const m of ['Savunma', 'Üretim', 'silinen', 'listede yok']) expect(within(bolum).getByText(m), m).toBeTruthy();
    expect(within(bolum).queryByRole('button', { name: 'Sınıflandırmayı düzenle' })).toBeNull();
    cleanup();
    ac('/musteri-tedarikci?firma=11');
    const bos = await screen.findByRole('region', { name: 'Ne yapar, ne satar' });
    expect(await within(bos).findByText('Faaliyet türü, kategori ve sektör yazılmamış.')).toBeTruthy();
  });

  it('T15 karttan düzenle: bölüm açık gelir, kartla tek istekte ve tam listeyle kaydedilir; pasif seçenek yok, "listede yok" kaldırılabilir', async () => {
    const istekler = sunucuKur(YAZAR, () => json(200, { firma: { ...FIRMA_A, surum: 4 } }));
    ac('/musteri-tedarikci?firma=10');
    const kart = await screen.findByRole('region', { name: 'Sektör' });
    fireEvent.click(await within(kart).findByRole('button', { name: 'Sınıflandırmayı düzenle' }));
    const form = await screen.findByRole('dialog', { name: 'Düzenle: Ornek Musteri Ltd' });
    await within(form).findByLabelText('Metal');
    expect(bolumu(form, 'Sektör').open).toBe(true);
    expect(within(form).queryByLabelText('Kapalı hizmet')).toBeNull();
    // Pasif sektör yeni seçimde sunulmaz (Test bakışı I5); kayıtlı aktif sektör işaretli gelir.
    expect(within(form).queryByLabelText('Eski sektör')).toBeNull();
    expect([kutu(form, 'Savunma').checked, kutu(form, 'Üretim').checked]).toEqual([true, true]);
    fireEvent.click(kutu(form, 'Tasarım'));
    fireEvent.click(kutu(form, 'silinen (listede yok)'));
    fireEvent.click(kutu(form, 'Metal'));
    fireEvent.change(kutu(form, 'Metal notu'), { target: { value: ' Alüminyum ' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazilanlar(istekler)).toHaveLength(1));
    const [istek] = yazilanlar(istekler);
    expect(istek!.yol).toBe('/musteri-tedarikci/firmalar/10/guncelle');
    expect(istek!.govde).toMatchObject({
      surum: 3,
      siniflandirma: {
        kategoriler: [{ tur: 'hizmet', kod: 'isil', aciklama: 'Vakum' }, { tur: 'hammadde', kod: 'metal', aciklama: 'Alüminyum' }],
        sektorler: ['savunma'], faaliyetTurleri: ['uretim', 'tasarim'],
      },
    });
  });

  it('4513 D7, T21: tedarikçide kategori seçilip faaliyet türü boşsa kapalı bölüm açılır, imleç alana gider, kayıt gitmez', async () => {
    const istekler = sunucuKur(YAZAR, () => json(200, { firma: { ...AYRINTI_B.firma, surum: 8 } }));
    ac('/musteri-tedarikci?firma=11');
    const form = await duzenle('Ornek Fason Atolye');
    const bolum = bolumu(form, 'Ne yapar, ne satar');
    expect(bolum.open).toBe(false);
    fireEvent.click(await within(form).findByLabelText('Metal'));
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    expect(await within(form).findByText('Tedarikçide en az bir faaliyet türü seçilir.')).toBeTruthy();
    expect(bolum.open).toBe(true);
    await waitFor(() => expect((document.activeElement as HTMLInputElement).name).toBe('faaliyetTurleri'));
    expect(yazilanlar(istekler)).toHaveLength(0);
    fireEvent.click(kutu(form, 'Ham madde'));
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazilanlar(istekler)).toHaveLength(1));
  });

  it('iletişim bilgisi hiç yoksa kartta başlığın altı boş kalmaz', async () => {
    sunucuKur(OKUYUCU);
    const sunucu = globalThis.fetch;
    vi.stubGlobal('fetch', async (adres: string, secenek?: RequestInit) => (adres === '/api/musteri-tedarikci/firmalar/11'
      ? json(200, { ...AYRINTI_B, firma: { ...AYRINTI_B.firma, telefon: null, ePosta: null, adres: null, ilce: null, il: null, postaKodu: null } })
      : sunucu(adres, secenek)));
    ac('/musteri-tedarikci?firma=11');
    expect((await screen.findByRole('region', { name: 'İletişim' })).textContent).toContain('Telefon, e-posta ve adres yazılmamış.');
  });

  it.each([[3, 2, 2], [3, 4, 3]])('kart sürümü %i, sınıflandırma sürümü %i okunduysa kayıt eskisiyle (%i) gider', async (kart, sinif, giden) => {
    const istekler = sunucuKur(YAZAR, () => json(200, { firma: { ...FIRMA_A, surum: 5 } }));
    const sunucu = globalThis.fetch;
    vi.stubGlobal('fetch', async (adres: string, secenek?: RequestInit) => {
      if (adres === '/api/musteri-tedarikci/firmalar/10') return json(200, { ...AYRINTI, firma: { ...FIRMA_A, surum: kart } });
      return adres === '/api/musteri-tedarikci/firmalar/10/siniflandirma' ? json(200, { ...SINIF_A, surum: sinif }) : sunucu(adres, secenek);
    });
    ac('/musteri-tedarikci?firma=10');
    await screen.findByText('Vakum');
    const form = await duzenle('Ornek Musteri Ltd');
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazilanlar(istekler)).toHaveLength(1));
    expect(yazilanlar(istekler)[0]?.govde).toMatchObject({ surum: giden });
  });

  it('dokunulmayan sınıflandırma gönderilmez: faaliyet türü eksik tedarikçinin telefonu düzeltilebilir', async () => {
    const istekler = sunucuKur(YAZAR, () => json(200, { firma: { ...AYRINTI_B.firma, surum: 8 } }));
    ac('/musteri-tedarikci?firma=11');
    const form = await duzenle('Ornek Fason Atolye');
    fireEvent.change(kutu(form, 'Telefon'), { target: { value: '0999 000 00 01' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazilanlar(istekler)).toHaveLength(1));
    const govde = yazilanlar(istekler)[0]!.govde as FirmaEkleGovdesi;
    expect(govde.telefon).toBe('0999 000 00 01');
    expect('siniflandirma' in govde).toBe(false);
    expect(await screen.findByRole('dialog', { name: 'Ornek Fason Atolye' })).toBeTruthy();
  });

  it('T15 409\'dan sonra kart ve sınıflandırma yeniden okunur, yazılan kalır; kategori listesi okunamazsa öteki alanlar yine kaydedilir', async () => {
    let istekler = sunucuKur(YAZAR, () => json(409, { kod: 'CAKISMA', mesaj: 'Eski', ayrinti: { neden: ESKI_SURUM_NEDENI } } satisfies HataGovdesi));
    const okumalar = () => istekler.filter((i) => i.yol === '/musteri-tedarikci/firmalar/10/siniflandirma').length;
    ac('/musteri-tedarikci?firma=10');
    let form = await duzenle('Ornek Musteri Ltd');
    fireEvent.change(kutu(form, 'İl'), { target: { value: 'Ornek Baska Il' } });
    const once = okumalar();
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    expect(await within(form).findByText('Kayıt başkası tarafından değişti, yeniden yükleyin.')).toBeTruthy();
    await waitFor(() => expect(okumalar()).toBeGreaterThan(once));
    expect(kutu(form, 'İl').value).toBe('Ornek Baska Il');
    cleanup();
    secenekCevabi = { ...SECENEKLER, agacVar: false, kategoriler: [] };
    istekler = sunucuKur(YAZAR, () => json(200, { firma: { ...FIRMA_A, surum: 4 } }));
    ac('/musteri-tedarikci?firma=10');
    form = await duzenle('Ornek Musteri Ltd');
    expect(await within(form).findByText(/Kategori listesi okunamadı/)).toBeTruthy();
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazilanlar(istekler)).toHaveLength(1));
    expect('siniflandirma' in (yazilanlar(istekler)[0]!.govde as object)).toBe(false);
  });
});

describe('Kart ve form (5360)', () => {
  it('T25 eksik bilgi satırı: Tamamla eksik alanın bölümünü açar, imleç ilkine gider; okuyanda düğme yok; doluysa satır yok', async () => {
    sunucuKur(YAZAR);
    ac('/musteri-tedarikci?firma=11');
    const panel = await screen.findByRole('dialog', { name: 'Ornek Fason Atolye' });
    expect(await within(panel).findByText(/^Eksik bilgi: vergi no, faaliyet türü\./)).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Tamamla' }));
    const form = await screen.findByRole('dialog', { name: 'Düzenle: Ornek Fason Atolye' });
    await waitFor(() => expect(document.activeElement).toBe(kutu(form, 'Vergi no')));
    expect(within(form).getByText('Ne yapar, ne satar', { selector: 'summary *' }).closest('details')!.open).toBe(true);
    cleanup();
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci?firma=11');
    expect(await screen.findByText(/^Eksik bilgi:/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Tamamla' })).toBeNull();
    cleanup();
    ac('/musteri-tedarikci?firma=10');
    await screen.findByText('Vakum');
    expect(screen.queryByText(/^Eksik bilgi:/)).toBeNull();
  });

  it('T18 yazarken oklar yok; Vazgeç sormadan karta döner ve odak Düzenle\'ye gelir, Esc sorar', async () => {
    const istekler = sunucuKur(YAZAR);
    ac('/musteri-tedarikci?firma=10');
    let form = await duzenle('Ornek Musteri Ltd');
    expect(within(form).queryByRole('button', { name: 'Sonraki firma' })).toBeNull();
    fireEvent.input(firmaAdi(form), { target: { value: 'Yarım kalan' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Vazgeç' }));
    const panel = await screen.findByRole('dialog', { name: 'Ornek Musteri Ltd' });
    await waitFor(() => expect(document.activeElement).toBe(within(panel).getByRole('button', { name: 'Düzenle' })));
    form = await duzenle('Ornek Musteri Ltd');
    expect(firmaAdi(form).value).toBe('Ornek Musteri Ltd');
    fireEvent.input(firmaAdi(form), { target: { value: 'Yarım kalan' } });
    fireEvent.keyDown(firmaAdi(form), { key: 'Escape' });
    expect(await screen.findByText(/Yazdıklarınız kaydedilmedi/)).toBeTruthy();
    expect(firmaAdi(form).value).toBe('Yarım kalan');
    expect(yazilanlar(istekler)).toHaveLength(0);
  });

  it('T22 "Kaydet, yenisini aç": çift basma bir kez yazar; form boşalır, ilişki kalır, ikinci firma yeni istek kimliği alır', async () => {
    let sira = 20;
    const istekler = sunucuKur(YAZAR, (_, g) => json(200, { firma: { ...AYRINTI_B.firma, id: sira++, ad: (g as FirmaEkleGovdesi).ad } }));
    ac('/musteri-tedarikci?tur=fason&yeni=1');
    const form = await screen.findByRole('dialog', { name: 'Yeni fason firma' });
    fireEvent.change(firmaAdi(form), { target: { value: 'Ornek Bir' } });
    fireEvent.change(kutu(form, 'Telefon'), { target: { value: '0999 000 00 02' } });
    const dugme = within(form).getByRole('button', { name: 'Kaydet, yenisini aç' });
    fireEvent.click(dugme);
    fireEvent.click(dugme);
    await waitFor(() => expect(firmaAdi(form).value).toBe(''));
    expect(yazilanlar(istekler)).toHaveLength(1);
    expect(kutu(form, 'Telefon').value).toBe('');
    expect([kutu(form, 'Tedarikçi').checked, kutu(form, 'Fason').checked]).toEqual([true, true]);
    await waitFor(() => expect(document.activeElement).toBe(firmaAdi(form)));
    fireEvent.change(firmaAdi(form), { target: { value: 'Ornek Iki' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazilanlar(istekler)).toHaveLength(2));
    const [bir, iki] = yazilanlar(istekler);
    expect([bir!.govde, iki!.govde]).toMatchObject([{ ad: 'Ornek Bir', fason: true }, { ad: 'Ornek Iki', fason: true, telefon: null }]);
    expect(iki!.baslik[ISTEK_KIMLIGI_BASLIGI]).not.toBe(bir!.baslik[ISTEK_KIMLIGI_BASLIGI]);
  });

  it('5502: Yeni firma özeti neyin eksik olduğunu yazar; satırına basınca bölümü açılır, Enter kaydetmez, adres tek parça yapışır', async () => {
    const istekler = sunucuKur(YAZAR, () => json(200, { firma: { ...FIRMA_A, id: 12 } }));
    ac('/musteri-tedarikci?yeni=1');
    const form = await screen.findByRole('dialog', { name: 'Yeni firma' });
    const ozet = within(within(form).getByRole('complementary', { name: 'Özet' }));
    const satiri = (ad: string) => ozet.getByRole('button', { name: new RegExp(`^${ad}`) });
    const bolum = (ad: string) => within(form).getByText(ad, { selector: 'summary > b' }).closest('details')!;
    fireEvent.change(firmaAdi(form), { target: { value: 'ORN Yapistir' } });
    fireEvent.keyDown(firmaAdi(form), { key: 'Enter' });
    expect(document.activeElement).toBe(kutu(form, 'Müşteri'));
    fireEvent.click(kutu(form, 'Tedarikçi'));
    fireEvent.keyDown(firmaAdi(form), { key: 'Enter' });
    expect(document.activeElement).toBe(kutu(form, 'Vergi no'));
    expect(satiri('İlişki').textContent).toContain('Tedarikçi');
    expect(bolum('Ne yapar, ne satar').open).toBe(false);
    fireEvent.click(satiri('Ne yapar'));
    expect(bolum('Ne yapar, ne satar').open).toBe(true);
    expect(document.activeElement).toBe(await within(form).findByLabelText('Üretim'));
    fireEvent.click(kutu(form, 'Üretim'));
    expect(satiri('Ne yapar').textContent).toContain('Üretim');
    fireEvent.change(kutu(form, 'Adresin tamamı'), { target: { value: 'Örnek Mah. 12. Sok. No: 5\n16120 Nilüfer/Bursa' } });
    expect(satiri('İlçe / il').textContent).toContain('Nilüfer / Bursa');
    expect(yazilanlar(istekler)).toHaveLength(0);
    fireEvent.keyDown(kutu(form, 'İl'), { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(yazilanlar(istekler)).toHaveLength(1));
    expect(yazilanlar(istekler)[0]!.govde).toMatchObject({ ad: 'ORN Yapistir', tur: 'tedarikci', adres: 'Örnek Mah. 12. Sok. No: 5', ilce: 'Nilüfer', il: 'Bursa', postaKodu: '16120', siniflandirma: { faaliyetTurleri: ['uretim'] } });
  });

  it('5502: hatalı bölümü kişi kapatsa da sıradaki denemede yeniden açılır ve imleç oraya gider', async () => {
    const istekler = sunucuKur(YAZAR);
    ac('/musteri-tedarikci?yeni=1');
    const form = await screen.findByRole('dialog', { name: 'Yeni firma' });
    fireEvent.change(firmaAdi(form), { target: { value: 'ORN Konum' } });
    fireEvent.click(kutu(form, 'Müşteri'));
    fireEvent.change(kutu(form, 'Enlem'), { target: { value: '41' } });
    const bolum = within(form).getByText('Adres ve konum', { selector: 'summary > b' }).closest('details')!;
    for (let i = 0; i < 2; i++) {
      bolum.open = false;
      fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
      await waitFor(() => expect(bolum.open).toBe(true));
      expect(bolum.contains(document.activeElement)).toBe(true);
      firmaAdi(form).focus();
    }
    expect(yazilanlar(istekler)).toHaveLength(0);
  });
});
