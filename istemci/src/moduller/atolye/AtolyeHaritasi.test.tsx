import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type {
  AramaCevabi, FabrikaKayitGovdesi, GozKalemi, GozKalemleriCevabi, GozlerCevabi, KalemGorunumleriCevabi, KayitCevabi, MerkezModelleriCevabi, SalonlarCevabi, YerlesmemisIstasyonlarCevabi, YerlesimCevabi, YerlesimGovdesi,
} from '#paylasilan/sozlesme/atolye.ts';
import type { IsMerkezleriCevabi, IstasyonlarCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import type { GozOzetleriCevabi, HaritaOzetiCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { EmirlerCevabi, SonOlaylarCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { MakineDurumlariCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import type { SonOlaylarCevabi as ArkonSonOlaylarCevabi } from '#paylasilan/sozlesme/arkon.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { AtolyeHaritasi } from './AtolyeHaritasi.tsx';
import { DepoPaneli } from './DepoPaneli.tsx';

const YAZAN: Kullanici = { id: 1, ad: 'Deneme Yönetici', islemler: ['sayfa.atolye', 'atolye.salon-yaz', 'atolye.fabrika-yaz', 'atolye.kroki-yaz', 'atolye.model-yaz', 'atolye.kalem-yaz'] };
const OKUYAN: Kullanici = { id: 2, ad: 'Deneme Operatör', islemler: ['sayfa.atolye'] };

const SALON = { id: 1, kod: 'S1', ad: 'Deneme salonu', genislik: '40.00', derinlik: '24.00', hucreBoyu: '4.00', surum: 3, fabrika: { x: '0.00', z: '0.00', donus: '0.0' } };
const SALONLAR = { salonlar: [SALON] } satisfies SalonlarCevabi;

const YERLESIM = {
  salon: {
    ...SALON, giris: { x: '1.00', z: '12.00' }, kaydeden: { id: 1, ad: 'Deneme Yönetici' },
    kaydedildi: '2026-10-07T08:00:00Z', sutunlar: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'], satirlar: ['1', '2', '3', '4', '5', '6'],
  },
  makineYerleri: [],
  istasyonYerleri: [
    {
      istasyonId: 5, kod: 'CNC-01', ad: 'Deneme Tezgahı', tip: 'talasli', aktif: true, x: '5.00', z: '5.00', donus: '0.0',
      genislik: '3.00', derinlik: '2.00', hucre: 'B2', makineler: [{ id: 50, kod: 'M-01', ad: 'Deneme Makine', tur: null, markaModel: 'Deneme 500' }], model: null,
      merkezModeli: { belgeId: 40, ad: 'Deneme tezgah modeli', harf: 'B', revKodu: '02', ozet: 'a'.repeat(64), dosyaTuru: 'stl' },
    },
    { istasyonId: 6, kod: 'CNC-02', ad: 'İkinci Tezgah', tip: 'talasli', aktif: true, x: '12.00', z: '5.00', donus: '0.0', genislik: '3.00', derinlik: '2.00', hucre: 'D2', makineler: [], model: null, merkezModeli: null },
  ],
  raflar: [
    { id: 7, kod: 'R1', ad: 'Palet rafı', tur: 'palet', bolmeSayisi: 3, katSayisi: 4, gozSayisi: 2, bolmeGenisligi: '2.70', derinlik: '1.10', yukseklik: '5.00', x: '10.00', z: '18.00', donus: '0.0', aktif: true, genislik: '8.10', hucre: 'C5', katYukseklikleri: null, gozGenisligi: null, gozDerinligi: null },
  ],
  alanlar: [],
  duvarlar: [],
  gecisler: [],
} satisfies YerlesimCevabi;

// İkinci bölüm fabrika planında A'nın sağında, 90° dönük: yerel (x, z) -> fabrika (70 - z, x).
const YERLESIM_B = {
  salon: {
    id: 2, kod: 'S2', ad: 'İkinci bölüm', genislik: '20.00', derinlik: '10.00', hucreBoyu: '5.00', surum: 6, fabrika: { x: '70.00', z: '0.00', donus: '90.0' },
    giris: null, kaydeden: { id: 1, ad: 'Deneme Yönetici' }, kaydedildi: '2026-10-07T08:00:00Z', sutunlar: ['A', 'B', 'C', 'D'], satirlar: ['1', '2'],
  },
  istasyonYerleri: [],
  makineYerleri: [],
  raflar: [
    { id: 8, kod: 'R5', ad: 'Konsol raf', tur: 'konsol', bolmeSayisi: 2, katSayisi: 3, gozSayisi: 1, bolmeGenisligi: '1.60', derinlik: '1.20', yukseklik: '3.50', x: '5.00', z: '5.00', donus: '0.0', aktif: true, genislik: '3.20', hucre: 'B1', katYukseklikleri: null, gozGenisligi: null, gozDerinligi: null },
  ],
  alanlar: [],
  duvarlar: [],
  gecisler: [],
} satisfies YerlesimCevabi;

const EMIRLER = {
  emirler: [{
    id: 30, emirNo: 'UE-000030', parcaNo: 'DENEME-1', parcaAd: 'Deneme kapak', adet: 40, istasyon: { id: 5, ad: 'Deneme Tezgahı' },
    durum: 'basladi', acan: { id: 1, ad: 'Deneme Yönetici' }, acilma: '2026-10-07T08:00:00Z', baslama: '2026-10-07T08:05:00Z',
    bitis: null, iptal: null, saglamAdet: null,
    canli: { calisma: 'durdu', saglam: 12, hurda: 1, durusNedeni: { id: 3, ad: 'Takım değişimi' }, durusBaslangic: '2026-10-07T09:00:00Z' },
  }],
} satisfies EmirlerCevabi;

const ARAMA = {
  sonuclar: [{ tur: 'goz', kimlik: 101, etiket: 'R1-02-3-1', ayrinti: 'Palet rafı · bölme 2, kat 3, göz 1', salon: { id: 1, kod: 'S1', ad: 'Deneme salonu' }, hucre: 'C5', x: '10.00', z: '18.00' }],
} satisfies AramaCevabi;

const GOZLER = {
  raf: { id: 7, kod: 'R1', ad: 'Palet rafı', aktif: true },
  satirlar: [{ id: 100, adres: 'R1-01-1-1', bolme: 1, kat: 1, goz: 1 }, { id: 101, adres: 'R1-02-3-1', bolme: 2, kat: 3, goz: 1 }],
  toplam: 24,
  sayfaBoyu: 200,
} satisfies GozlerCevabi;

const gozKalemi = (id: number, kod: string, doluluk: number, bolme = 1, kat = 1, goz = 1): GozKalemi => ({
  id, gozId: bolme === 1 && kat === 1 && goz === 1 ? 100 : 101, adres: `R1-0${bolme}-${kat}-${goz}`, raf: { id: 7, kod: 'R1', ad: 'Palet rafı' },
  salon: { id: 1, kod: 'S1', ad: 'Deneme salonu' }, bolme, kat, goz, kod, ad: `${kod} adı`, malzeme: null, doluluk,
  kaydeden: { id: 1, ad: 'Deneme Yönetici' }, kaydedildi: '2026-10-07T08:00:00Z',
});
const GOZ_KALEMLERI = { kalemler: [gozKalemi(1, 'DENEME-1', 40), gozKalemi(2, 'DENEME-2', 30), gozKalemi(3, 'DENEME-3', 80, 2, 3, 1)] } satisfies GozKalemleriCevabi;
const GORUNUMLER = { kalemler: [] } satisfies KalemGorunumleriCevabi;

const ISTASYONLAR = {
  istasyonlar: [
    { id: 5, kod: 'CNC-01', ad: 'Deneme Tezgahı', isMerkeziId: 1, tip: 'talasli', aktif: true, surum: 1, sorumluKisiId: null, kapasiteKaynagi: null, uretimAlani: true, sorumluAd: null },
    { id: 8, kod: 'MON-01', ad: 'Montaj Masası', isMerkeziId: 1, tip: 'montaj', aktif: true, surum: 1, sorumluKisiId: null, kapasiteKaynagi: null, uretimAlani: true, sorumluAd: null },
  ],
} satisfies IstasyonlarCevabi;

const MERKEZ_MODELLERI = {
  belgeler: [
    { id: 40, ad: 'Deneme tezgah modeli', harf: 'B', revKodu: '02', ozet: 'a'.repeat(64), dosyaTuru: 'stl' },
    { id: 41, ad: 'Yeni tezgah modeli', harf: 'A', revKodu: null, ozet: 'b'.repeat(64), dosyaTuru: 'step' },
  ],
  istasyonlar: [],
} satisfies MerkezModelleriCevabi;

interface Cagri { yontem: string; yol: string; govde: unknown }
interface Ek {
  gozOzetleri?: { durum: number; govde: unknown };
  bolumler?: YerlesimCevabi[];
  kayit?: { durum: number; govde: unknown };
  emirler?: EmirlerCevabi;
  makineDurumlari?: { durum: number; govde: unknown };
  sonOlaylar?: { durum: number; govde: unknown };
  arkonOlaylari?: { durum: number; govde: unknown };
  merkezModelleri?: MerkezModelleriCevabi;
  istasyonlar?: IstasyonlarCevabi;
  // 4604: harita kaydının cevabındaki kodu değişen konumlar (eşleme kayıtla aynı işlemde).
  koduDegisenler?: { konumId: number; eskiKod: string; yeniKod: string; satirSayisi: number }[];
  haritaOzeti?: HaritaOzetiCevabi;
}
const HARITA_OZETI = (eslenmemis: number): HaritaOzetiCevabi => ({ bolum: 1, goz: 0, alan: 1, eslenmemis, bagsizKonumlar: [], bolumler: [] });

function sunucuKur(kullanici: Kullanici, ek: Ek = {}): Cagri[] {
  const cagrilar: Cagri[] = [];
  const cevap = (govde: unknown, durum = 200) => new Response(JSON.stringify(govde), { status: durum });
  vi.stubGlobal('fetch', vi.fn((adres: string, secenek: RequestInit = {}) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek.method ?? 'GET';
    cagrilar.push({ yontem, yol, govde: typeof secenek.body === 'string' ? JSON.parse(secenek.body) : undefined });
    if (yol === '/oturum') return Promise.resolve(cevap({ kullanici } satisfies OturumCevabi));
    if (yol === '/atolye/salonlar') return Promise.resolve(cevap(SALONLAR));
    if (yol === '/atolye/yerlesmemis-istasyonlar') {
      return Promise.resolve(cevap({ istasyonlar: [
        { istasyonId: 8, kod: 'MON-01', ad: 'Montaj Masası', tip: 'montaj', model: { ad: 'Taslak model', yayinda: false } },
        { istasyonId: 9, kod: 'CNC-09', ad: 'Yeni Tezgah', tip: 'talasli', model: null },
      ] } satisfies YerlesmemisIstasyonlarCevabi));
    }
    if (yol === '/atolye/fabrika') return Promise.resolve(cevap({ bolumler: ek.bolumler ?? [YERLESIM] }));
    if (yol === '/atolye/fabrika/kaydet' && yontem === 'POST') {
      const k = ek.kayit ?? { durum: 200, govde: { bolumler: ek.bolumler ?? [YERLESIM], uyarilar: [], koduDegisenler: ek.koduDegisenler ?? [] } };
      return Promise.resolve(cevap(k.govde, k.durum));
    }
    if (yol.startsWith('/uretim-emirleri/son-olaylar')) {
      const k = ek.sonOlaylar ?? { durum: 200, govde: { olaylar: [] } };
      return Promise.resolve(cevap(k.govde, k.durum));
    }
    if (yol.startsWith('/arkon/son-olaylar')) {
      const k = ek.arkonOlaylari ?? { durum: 200, govde: { olaylar: [] } };
      return Promise.resolve(cevap(k.govde, k.durum));
    }
    if (yol === '/makine-durumlari') {
      const k = ek.makineDurumlari ?? { durum: 403, govde: { kod: 'YETKISIZ', mesaj: 'Yetki yok' } };
      return Promise.resolve(cevap(k.govde, k.durum));
    }
    if (yol.startsWith('/uretim-emirleri')) return Promise.resolve(cevap(ek.emirler ?? EMIRLER));
    if (yol.startsWith('/atolye/arama')) return Promise.resolve(cevap(ARAMA));
    if (yol.startsWith('/stok/goz-ozetleri') && ek.gozOzetleri) return Promise.resolve(cevap(ek.gozOzetleri.govde, ek.gozOzetleri.durum));
    if (yol.startsWith('/stok/goz-ozetleri')) return Promise.resolve(cevap({ gozler: [{ gozId: 100, konumId: 55, malzemeler: [{ malzemeId: 4, stokKodu: 'S2', ad: 'Çelik çubuk', birim: 'kg', miktar: '120.000', ambalaj: null }] }] }));
    if (yol.startsWith('/stok/goz-stoklari')) return Promise.resolve(cevap({ gozler: [{ gozId: 100, konumId: 55, kalemSayisi: 3, ilkMalzemeAd: 'Çelik çubuk' }] }));
    if (yol.startsWith('/stok/malzemeler?')) return Promise.resolve(cevap({ satirlar: [{ malzemeId: 4, ad: 'Çelik çubuk', stokKodu: 'S2', birim: 'kg' }], toplam: 1, sayfa: 1, sayfaBoyu: 50 }));
    if (yol.startsWith('/stok/konum-malzemeleri')) {
      return Promise.resolve(cevap({ satirlar: [{ id: 9, malzemeId: 4, malzemeAd: 'Çelik çubuk', konumId: 55, konumKod: 'R1-02-3-1', partiId: 1, partiEtiketi: 'LT-000001', miktar: '120.000' }], toplam: 1, sayfa: 1, sayfaBoyu: 50 }));
    }
    if (yol.startsWith('/atolye/raflar/7/gozler')) return Promise.resolve(cevap(GOZLER));
    if (yol === '/is-merkezleri') return Promise.resolve(cevap({ isMerkezleri: [{ id: 1, kod: 'ORN-TAL', ad: 'Talaşlı', aciklama: null, aktif: true, surum: 1 }] } satisfies IsMerkezleriCevabi));
    if (yol.startsWith('/istasyonlar')) return Promise.resolve(cevap(ek.istasyonlar ?? ISTASYONLAR));
    if (yol === '/makineler') {
      const makine = { tur: null, markaModel: null, seriNo: null, baglantiTuru: null, baglantiAdresi: null };
      return Promise.resolve(cevap({ makineler: [
        { ...makine, id: 31, kod: 'M-31', ad: 'Dik İşlem', istasyonId: 5, aktif: true, surum: 1 },
        { ...makine, id: 32, kod: 'M-32', ad: 'Eski Tezgah', istasyonId: 5, aktif: false, surum: 1 },
      ] }));
    }
    if (yol.startsWith('/atolye/goz-kalemleri/yaz')) {
      const g = JSON.parse(String(secenek.body)) as { kod: string; doluluk: number };
      return Promise.resolve(cevap({ ...gozKalemi(9, g.kod, g.doluluk) }));
    }
    if (yol.startsWith('/atolye/goz-kalemleri')) return Promise.resolve(cevap(GOZ_KALEMLERI));
    if (yol === '/atolye/kalem-gorunumleri') return Promise.resolve(cevap(GORUNUMLER));
    if (yol.endsWith('/kroki')) return Promise.resolve(cevap({ kroki: null }));
    if (yol === '/atolye/cizim-merkezi/modeller') return Promise.resolve(cevap(ek.merkezModelleri ?? MERKEZ_MODELLERI));
    if (yol === '/atolye/istasyonlar/5/merkez-modeli-bagla' && yontem === 'POST') {
      const g = JSON.parse(String(secenek.body)) as { belgeId: number | null };
      const b = MERKEZ_MODELLERI.belgeler.find((x) => x.id === g.belgeId);
      return Promise.resolve(cevap({ merkezModeli: b ? { belgeId: b.id, ad: b.ad, harf: b.harf, revKodu: b.revKodu, ozet: b.ozet, dosyaTuru: b.dosyaTuru } : null }));
    }
    if (yol === '/stok/harita-ozeti') return Promise.resolve(cevap(ek.haritaOzeti ?? HARITA_OZETI(0)));
    if (yol === '/atolye/salonlar/1/yerlesim-kaydet' && yontem === 'POST') {
      const k = ek.kayit ?? { durum: 200, govde: { ...YERLESIM, salon: { ...YERLESIM.salon, surum: 4 }, uyarilar: [], koduDegisenler: [] } satisfies KayitCevabi };
      return Promise.resolve(cevap(k.govde, k.durum));
    }
    return Promise.resolve(cevap({ kod: 'BULUNAMADI', mesaj: 'yok' }, 404));
  }));
  return cagrilar;
}

function goster(ekran: ReactElement, adres = '/atolye') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter initialEntries={[adres]}><QueryClientProvider client={istemci}><BildirimSaglayici>{ekran}</BildirimSaglayici></QueryClientProvider></MemoryRouter>);
}

// 2142-1 a: makine listesi kapalı gelir; araç sütunundaki düğmeyle açılır.
async function listeyiAc() {
  fireEvent.click(await screen.findByRole('button', { name: 'Makine listesi' }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// 4707: haritanın kendisi TurkiyeHaritasi.test.tsx'te; burada yalnız sayfaya bağlanışı.
describe('Türkiye görünümü', () => {
  const FIRMA_OKUR: Kullanici = { ...OKUYAN, islemler: ['sayfa.atolye', 'musteri-tedarikci.oku'] };
  const turkiyeBasligi = () => screen.queryByRole('heading', { name: 'Türkiye haritası' });

  it('sayfa fabrikada açılır; Türkiye düğmesi haritayı açar, Bölüm listesi fabrikaya döndürür', async () => {
    sunucuKur(FIRMA_OKUR, { bolumler: [YERLESIM, YERLESIM_B] });
    goster(<AtolyeHaritasi />);
    await screen.findByRole('img', { name: 'Fabrika planı' });
    expect(turkiyeBasligi()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Türkiye' }));
    expect(turkiyeBasligi()).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Türkiye' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Bölüm'), { target: { value: 'fabrika' } });
    expect(turkiyeBasligi()).toBeNull();
    expect(await screen.findByRole('img', { name: 'Fabrika planı' })).toBeTruthy();
  });

  it('adresten açılır, fabrikada bölüm yokken de çizilir; öteki sekmelerde fabrika kalır', async () => {
    sunucuKur(FIRMA_OKUR, { bolumler: [] });
    goster(<AtolyeHaritasi />, '/atolye?bolum=turkiye');
    await waitFor(() => { expect(turkiyeBasligi()).toBeTruthy(); });
    cleanup();
    sunucuKur(FIRMA_OKUR);
    // ?ara= haritanın aramasıdır; parça listesi onunla süzülü açılmaz (5237).
    goster(<AtolyeHaritasi />, '/atolye/parcalar?bolum=turkiye&ara=ORN-YOK');
    await screen.findByRole('table', { name: 'Parçalar ve malzemeler' });
    expect((screen.getByPlaceholderText('Kod, ad, göz adresi ya da makine') as HTMLInputElement).value).toBe('');
    expect(turkiyeBasligi()).toBeNull();
  });

  it('ne firma ne stok okuyan Türkiye seçeneğini görmez; adresle de fabrika açılır', async () => {
    sunucuKur(OKUYAN, { bolumler: [YERLESIM, YERLESIM_B] });
    goster(<AtolyeHaritasi />, '/atolye?bolum=turkiye');
    await screen.findByRole('img', { name: 'Fabrika planı' });
    const bolum = screen.getByLabelText('Bölüm');
    expect(within(bolum).getByRole('option', { name: 'Tüm fabrika' })).toBeTruthy();
    expect(within(bolum).queryByRole('option', { name: 'Türkiye haritası' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Türkiye' })).toBeNull();
    expect(turkiyeBasligi()).toBeNull();
  });
});

// 5415: "Haritada göster" bağlantısı.
describe('adresin gösterdiği yer', () => {
  const YERLI: YerlesimCevabi = {
    ...YERLESIM,
    alanlar: [{ id: 15, tur: 'sevkiyat', ad: 'Sevkiyat alanı', x: '20.00', z: '10.00', donus: '0.0', genislik: '4.00', derinlik: '2.00', kapi: null, hucre: 'F3' }],
    istasyonAlanlari: [{ istasyonId: 6, yon: 'cikis', x: '16.00', z: '5.00', genislik: '2.00', derinlik: '2.00' }],
  };
  const cerceve = () => document.querySelector('.tc-plan-isaret')?.getAttribute('points') ?? null;

  it('alan seçili ve çerçeveli açılır; başka öğe seçilince çerçeve kalkar', async () => {
    sunucuKur(OKUYAN, { bolumler: [YERLI] });
    goster(<AtolyeHaritasi />, '/atolye?oge=alan:15');
    await waitFor(() => { expect(cerceve()).toBe('18,9 22,9 22,11 18,11'); });
    expect(document.querySelector('.tc-plan-alan.tc-plan-secili')).toBeTruthy();
    await listeyiAc();
    fireEvent.click(await screen.findByRole('button', { name: /CNC-01/ }));
    expect(cerceve()).toBeNull();
  });

  it('çıkış alanında çerçeve alanın, seçim istasyonundur', async () => {
    sunucuKur(OKUYAN, { bolumler: [YERLI] });
    goster(<AtolyeHaritasi />, '/atolye?oge=cikis:6');
    await waitFor(() => { expect(cerceve()).toBe('15,4 17,4 17,6 15,6'); });
    expect(document.querySelector('.tc-plan-istasyon.tc-plan-secili')).toBeTruthy();
  });

  it('adreste başka bölüm açıkken yerin bölümüne geçer', async () => {
    sunucuKur(OKUYAN, { bolumler: [YERLI, YERLESIM_B] });
    goster(<AtolyeHaritasi />, '/atolye?bolum=S2&oge=alan:15');
    await waitFor(() => { expect(cerceve()).toBe('18,9 22,9 22,11 18,11'); });
    expect(screen.getByRole('img', { name: 'Atölye planı' })).toBeTruthy();
  });

  it('yer haritadan silinmişse söyler, harita açık kalır', async () => {
    sunucuKur(OKUYAN, { bolumler: [YERLI] });
    goster(<AtolyeHaritasi />, '/atolye?oge=alan:99');
    expect(await screen.findByText('Bu yer haritada çizili değil.')).toBeTruthy();
    expect(cerceve()).toBeNull();
  });
});

describe('fabrika haritası', () => {
  it('istasyon listesi canlı durumu, emri ve duruş nedenini gösterir; özet sayılar ve sağlam toplamı gelir', async () => {
    sunucuKur(OKUYAN);
    goster(<AtolyeHaritasi />);
    await screen.findByRole('img', { name: 'Atölye planı' });
    expect(screen.queryByRole('region', { name: 'Makineler' })).toBeNull();
    await listeyiAc();
    const liste = await screen.findByRole('region', { name: 'Makineler' });
    const ilk = await within(liste).findByRole('button', { name: /CNC-01/ });
    expect(within(ilk).getByText('Durdu')).toBeTruthy();
    expect(within(ilk).getByText('Takım değişimi')).toBeTruthy();
    expect(within(ilk).getByText('12 / 40')).toBeTruthy();
    expect(within(within(liste).getByRole('button', { name: /CNC-02/ })).getByText('Boş')).toBeTruthy();
    const ozet = screen.getByLabelText('Özet');
    expect(within(ozet).getByText('Durdu').closest('div')?.textContent).toBe('Durdu1');
    expect(within(ozet).getByText('Boş').closest('div')?.textContent).toBe('Boş1');
    // Sağlam toplamı özet ayrıntısındadır.
    expect(within(ozet).queryByText('12')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Özet ayrıntısı' }));
    expect(within(ozet).getByText('12')).toBeTruthy();
  });

  it('makine başına durum: iş emrinin makinesi kendi durumunu taşır, öbür makine bekler; arıza çalışan emrin üstündedir (K2)', async () => {
    const makine = (makineId: number, kod: string, x: string) => ({
      makineId, kod, ad: `Tezgah ${kod}`, tur: null, markaModel: null, aktif: true,
      istasyon: { id: 5, kod: 'CNC-01', ad: 'Deneme Tezgahı', tip: 'talasli' as const, aktif: true },
      x, z: '5.00', donus: '0.0', genislik: '1.50', derinlik: '2.00', hucre: 'B2', model: null,
    });
    const emirler = {
      emirler: [{
        id: 30, emirNo: 'UE-000030', parcaNo: 'DENEME-1', parcaAd: 'Deneme kapak', adet: 40, istasyon: { id: 5, ad: 'Deneme Tezgahı' },
        durum: 'basladi', acan: { id: 1, ad: 'Deneme Yönetici' }, acilma: '2026-10-07T08:00:00Z', baslama: '2026-10-07T08:05:00Z',
        bitis: null, iptal: null, saglamAdet: null,
        canli: { calisma: 'calisiyor', saglam: 12, hurda: 0, durusNedeni: null, durusBaslangic: null, isEmri: { id: 300, opNo: 20, ad: 'Frezeleme', makineId: 52 } },
      }],
    } satisfies EmirlerCevabi;
    const durumlar = { durumlar: [{ makineId: 52, durum: 'ariza', aciklama: 'Mil rulmanı', degistiren: { id: 1, ad: null }, degisme: '2026-10-13T08:00:00Z', surum: 2 }] } satisfies MakineDurumlariCevabi;
    sunucuKur(OKUYAN, { bolumler: [{ ...YERLESIM, makineYerleri: [makine(51, 'M-51', '4.00'), makine(52, 'M-52', '6.00')] }], emirler, makineDurumlari: { durum: 200, govde: durumlar } });
    goster(<AtolyeHaritasi />);
    const plan = await screen.findByRole('img', { name: 'Atölye planı' });
    const ozet = screen.getByLabelText('Özet');
    expect((await within(ozet).findByText('Arıza, bakım (makine)')).closest('div')?.textContent).toBe('Arıza, bakım (makine)1');
    fireEvent.pointerDown(within(plan).getByText('M-52').closest('g') as Element);
    const kart = await screen.findByRole('region', { name: 'M-52 ayrıntısı' });
    expect(within(kart).getAllByText('Arıza').length).toBeGreaterThan(0);
    expect(within(kart).getByText('Mil rulmanı')).toBeTruthy();
    expect(within(kart).getByText('Op 20 · Frezeleme')).toBeTruthy();
    // Kart kısa açılır; emir no ve geri kalanı Ayrıntı'dadır (2142-1 a).
    expect(within(kart).queryByText('UE-000030')).toBeNull();
    expect(within(kart).queryByText('Ayak izi')).toBeNull();
    fireEvent.click(within(kart).getByRole('button', { name: 'Ayrıntı' }));
    expect(within(kart).getByText('UE-000030')).toBeTruthy();
    expect(within(kart).getByText('Ayak izi')).toBeTruthy();
    fireEvent.pointerDown(within(plan).getByText('M-51').closest('g') as Element);
    const ikinci = await screen.findByRole('region', { name: 'M-51 ayrıntısı' });
    expect(within(ikinci).getByText('Bu makinede başlamış emir yok')).toBeTruthy();
  });

  it('arıza okuma yetkisi yoksa (403) harita arızasız açılır ve arıza göstergesi çıkmaz', async () => {
    const cagrilar = sunucuKur(OKUYAN);
    goster(<AtolyeHaritasi />);
    await screen.findByRole('img', { name: 'Atölye planı' });
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/makine-durumlari')).toBe(true));
    expect(within(screen.getByLabelText('Özet')).queryByText('Arıza, bakım (makine)')).toBeNull();
    expect(within(screen.getByLabelText('Özet')).getByText('Durdu').closest('div')?.textContent).toBe('Durdu1');
  });

  it('son hareketler: olaylar yeniden eskiye listelenir, olaya basınca makinesi seçilir; yetki yoksa söylenir (K3)', async () => {
    const olaylar = {
      olaylar: [
        { id: 's-2', olay: 'saglam', emir: { id: 30, emirNo: 'UE-000030', parcaNo: 'DENEME-1' }, isEmri: { id: 300, opNo: 20, ad: 'Frezeleme' }, makine: null, istasyon: { id: 5, ad: 'Deneme Tezgahı' }, kisi: { id: 2, ad: 'Deneme Operatör' }, adet: 3, durusNedeni: null, zaman: '2026-10-13T09:10:00Z' },
        { id: 'k-1', olay: 'durdur', emir: { id: 30, emirNo: 'UE-000030', parcaNo: 'DENEME-1' }, isEmri: null, makine: null, istasyon: { id: 6, ad: 'İkinci Tezgah' }, kisi: { id: 2, ad: 'Deneme Operatör' }, adet: null, durusNedeni: { id: 3, ad: 'Takım değişimi' }, zaman: '2026-10-13T09:00:00Z' },
      ],
    } satisfies SonOlaylarCevabi;
    sunucuKur(OKUYAN, { sonOlaylar: { durum: 200, govde: olaylar } });
    goster(<AtolyeHaritasi />);
    await listeyiAc();
    await screen.findByRole('region', { name: 'Makineler' });
    fireEvent.click(screen.getByRole('button', { name: 'Son hareketler' }));
    const liste = await screen.findByRole('region', { name: 'Son hareketler' });
    const kartlar = await within(liste).findAllByRole('button', { name: /UE-000030/ });
    expect(kartlar).toHaveLength(2);
    expect(within(kartlar[0] as HTMLElement).getByText('+3 adet')).toBeTruthy();
    expect(within(kartlar[0] as HTMLElement).getByText('Sayım')).toBeTruthy();
    expect(within(kartlar[1] as HTMLElement).getByText('Takım değişimi')).toBeTruthy();
    fireEvent.click(kartlar[1] as HTMLElement);
    expect(await screen.findByRole('region', { name: 'CNC-02 ayrıntısı' })).toBeTruthy();
    cleanup();
    const yetkisiz = { durum: 403, govde: { kod: 'YETKISIZ', mesaj: 'Yetki yok' } };
    sunucuKur(OKUYAN, { sonOlaylar: yetkisiz, arkonOlaylari: yetkisiz });
    goster(<AtolyeHaritasi />);
    await listeyiAc();
    await screen.findByRole('region', { name: 'Makineler' });
    fireEvent.click(screen.getByRole('button', { name: 'Son hareketler' }));
    expect(await screen.findByText(/Son hareketleri görme yetkiniz yok/)).toBeTruthy();
  });

  it('son hareketler Arkon olaylarını da gösterir: ölçüm ve çağrı gelir, sayım ve emre bağlı durum olayı çift yazılmaz; Arkon yetkisizse liste eksik denir (ATL-40)', async () => {
    const arkon = {
      olaylar: [
        { id: 9, tur: 'calls', zaman: '2026-10-13T09:20:00Z', istasyonKodu: 'CNC-02', istasyonId: 6, emirNo: null, kisi: { id: 2, ad: 'Deneme Operatör' } },
        { id: 8, tur: 'counts', zaman: '2026-10-13T09:15:00Z', istasyonKodu: 'CNC-01', istasyonId: 5, emirNo: 'UE-000030', kisi: { id: 2, ad: 'Deneme Operatör' } },
        { id: 7, tur: 'events', zaman: '2026-10-13T09:05:00Z', istasyonKodu: 'CNC-01', istasyonId: 5, emirNo: 'UE-000030', kisi: { id: 2, ad: 'Deneme Operatör' } },
        { id: 6, tur: 'meas', zaman: '2026-10-13T08:50:00Z', istasyonKodu: 'CNC-01', istasyonId: 5, emirNo: 'UE-000030', kisi: { id: 2, ad: 'Deneme Operatör' } },
      ],
    } satisfies ArkonSonOlaylarCevabi;
    sunucuKur(OKUYAN, { sonOlaylar: { durum: 403, govde: { kod: 'YETKISIZ', mesaj: 'Yetki yok' } }, arkonOlaylari: { durum: 200, govde: arkon } });
    goster(<AtolyeHaritasi />);
    await listeyiAc();
    await screen.findByRole('region', { name: 'Makineler' });
    fireEvent.click(screen.getByRole('button', { name: 'Son hareketler' }));
    const liste = await screen.findByRole('region', { name: 'Son hareketler' });
    expect(await within(liste).findByText(/Üretim emri olayları okunamadı \(yetki yok\)/)).toBeTruthy();
    const kartlar = await within(liste).findAllByRole('button', { name: /Terminal/ });
    expect(kartlar).toHaveLength(2);
    expect(within(kartlar[0] as HTMLElement).getByText('Çağrı')).toBeTruthy();
    expect(within(kartlar[1] as HTMLElement).getByText('Ölçüm')).toBeTruthy();
    fireEvent.click(kartlar[0] as HTMLElement);
    expect(await screen.findByRole('region', { name: 'CNC-02 ayrıntısı' })).toBeTruthy();
  });

  it('aynı istasyonda iki başlamış iş: listede "+1 iş", kartta ikisi de; durduran iş öne alınır', async () => {
    const ilk = EMIRLER.emirler[0]!;
    const calisan = { ...ilk, id: 31, emirNo: 'UE-000031', parcaAd: 'Deneme mil', adet: 10, canli: { ...ilk.canli, calisma: 'calisiyor' as const, saglam: 4, durusNedeni: null, durusBaslangic: null } };
    sunucuKur(OKUYAN, { emirler: { emirler: [calisan, ilk] } });
    goster(<AtolyeHaritasi />);
    const plan = await screen.findByRole('img', { name: 'Atölye planı' });
    await listeyiAc();
    const liste = await screen.findByRole('region', { name: 'Makineler' });
    const satir = await within(liste).findByRole('button', { name: /CNC-01/ });
    expect(within(satir).getByText('UE-000030 · Deneme kapak · +1 iş')).toBeTruthy();
    expect(within(satir).getByText('Durdu')).toBeTruthy();
    fireEvent.pointerDown(within(plan).getByText('CNC-01').closest('g') as Element);
    const kart = await screen.findByRole('region', { name: 'CNC-01 ayrıntısı' });
    const obur = within(kart).getByRole('region', { name: 'Bu istasyondaki öbür işler' });
    expect(within(obur).getByText('Bu istasyonda 2 iş')).toBeTruthy();
    expect(within(obur).getByText('UE-000031')).toBeTruthy();
    expect(within(obur).getByText('4 / 10')).toBeTruthy();
    // Sağlam toplamı iki işten.
    fireEvent.click(screen.getByRole('button', { name: 'Özet ayrıntısı' }));
    expect(within(screen.getByLabelText('Özet')).getByText('16')).toBeTruthy();
  });

  it('WebGL yoksa aynı yerleşim iki boyutlu planla gösterilir; plana dokununca öğe kartı açılır', async () => {
    sunucuKur(OKUYAN);
    goster(<AtolyeHaritasi />);
    const plan = await screen.findByRole('img', { name: 'Atölye planı' });
    expect(within(plan).getByText('CNC-01')).toBeTruthy();
    expect(within(plan).getByText('R1')).toBeTruthy();
    fireEvent.pointerDown(within(plan).getByText('CNC-01').closest('g') as Element);
    const kart = await screen.findByRole('region', { name: 'CNC-01 ayrıntısı' });
    expect(within(kart).getByText('UE-000030')).toBeTruthy();
    fireEvent.click(within(kart).getByRole('button', { name: 'Ayrıntı' }));
    expect(within(kart).getByText(/Deneme 500/)).toBeTruthy();
    expect(within(kart).getByText('Deneme tezgah modeli (Çizim Merkezi, Rev 02)')).toBeTruthy();
  });

  it('3012 a: raf kartında göz içeriği Stok\'tan; stok yetkisi yoksa "bilinmiyor"; göze basınca içi açılır, okuyan düzenleyemez', async () => {
    const cagrilar = sunucuKur(OKUYAN);
    goster(<AtolyeHaritasi />);
    const plan = await screen.findByRole('img', { name: 'Atölye planı' });
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/atolye/goz-kalemleri?salonId=1')).toBe(true));
    fireEvent.pointerDown(within(plan).getByText('R1').closest('g') as Element);
    const kart = await screen.findByRole('region', { name: 'Raf R1 ayrıntısı' });
    const satir = (await within(kart).findByText('R1-01-1-1')).closest('tr') as HTMLElement;
    expect(within(satir).getByText('bilinmiyor')).toBeTruthy();
    expect(within(kart).queryByText(/DENEME-1, DENEME-2/)).toBeNull();
    expect(cagrilar.some((c) => c.yol.startsWith('/stok/'))).toBe(false);
    fireEvent.click(within(kart).getByText('R1-01-1-1'));
    const panel = await within(kart).findByRole('region', { name: 'Göz R1-01-1-1' });
    expect(within(panel).getByText('DENEME-1 adı')).toBeTruthy();
    expect(within(panel).queryByRole('button', { name: /Kalem koy/ })).toBeNull();
    expect(within(panel).queryByLabelText('Doluluk %')).toBeNull();
    cleanup();

    sunucuKur({ ...OKUYAN, islemler: ['sayfa.atolye', 'sayfa.stok'] });
    goster(<AtolyeHaritasi />);
    const plan2 = await screen.findByRole('img', { name: 'Atölye planı' });
    fireEvent.pointerDown(within(plan2).getByText('R1').closest('g') as Element);
    const kart2 = await screen.findByRole('region', { name: 'Raf R1 ayrıntısı' });
    const dolu = (await within(kart2).findByText('R1-01-1-1')).closest('tr') as HTMLElement;
    expect(await within(dolu).findByText('3 kalem')).toBeTruthy();
    const bos = within(kart2).getByText('R1-02-3-1').closest('tr') as HTMLElement;
    expect(within(bos).getByText('Boş')).toBeTruthy();
  });

  it('depo: raf cephesinde göze basınca panel açılır; 3012 a: elle kalem koyma yok, eski kayıtlar yalnız görünür', async () => {
    const cagrilar = sunucuKur(YAZAN);
    goster(<AtolyeHaritasi />, '/atolye/depo?raf=7');
    const cephe = await screen.findByRole('group', { name: 'R1 bölme 1 önden' });
    fireEvent.click(within(cephe).getByRole('button', { name: 'Kat 1 göz 1: stok bilgisi yok' }));
    const panel = await screen.findByRole('region', { name: 'Göz R1-01-1-1' });
    expect(cagrilar.some((c) => c.yol === '/atolye/raflar/7/gozler?sayfa=1&bolme=1')).toBe(true);
    expect(within(panel).getByText('Eski elle yazılan kayıtlar (2) · %70')).toBeTruthy();
    expect(within(panel).queryByRole('button', { name: 'Kalem koy' })).toBeNull();
    expect(cagrilar.some((c) => c.yol === '/atolye/goz-kalemleri/yaz')).toBe(false);
  });

  it('3012 a: depoda raf sayacı ve göz durumu Stok\'tan; stok yetkisi yoksa sayaç ve renk yok, göz "—"', async () => {
    sunucuKur({ ...OKUYAN, islemler: ['sayfa.atolye', 'sayfa.stok'] });
    goster(<AtolyeHaritasi />, '/atolye/depo?raf=7');
    const cephe = await screen.findByRole('group', { name: 'R1 bölme 1 önden' });
    expect(await within(cephe).findByRole('button', { name: 'Kat 1 göz 1: stokta 3 kalem' })).toBeTruthy();
    expect(within(cephe).getByRole('button', { name: 'Kat 1 göz 2: boş' })).toBeTruthy();
    expect(screen.getByText('1 / 24 göz stokta')).toBeTruthy();
    cleanup();

    const cagrilar = sunucuKur(OKUYAN);
    goster(<AtolyeHaritasi />, '/atolye/depo?raf=7');
    const cephe2 = await screen.findByRole('group', { name: 'R1 bölme 1 önden' });
    expect(within(cephe2).getByRole('button', { name: 'Kat 1 göz 1: stok bilgisi yok' })).toBeTruthy();
    expect(within(cephe2).queryByText('boş')).toBeNull();
    expect(screen.queryByText(/göz stokta|göz dolu/)).toBeNull();
    expect(screen.getByText("Gözlerin doluluğu Stok'tan gelir; görmek için stok görme yetkisi gerekir.")).toBeTruthy();
    expect(cagrilar.some((c) => c.yol.startsWith('/stok/'))).toBe(false);
  });

  it('3012 a: haritadaki 3B raf yükü Stok\'tan okunur; stok yetkisi yoksa stok isteği atılmaz', async () => {
    const cagrilar = sunucuKur({ ...OKUYAN, islemler: ['sayfa.atolye', 'sayfa.stok'] });
    goster(<AtolyeHaritasi />, '/atolye');
    await waitFor(() => expect(cagrilar.some((c) => c.yol.startsWith('/stok/goz-ozetleri'))).toBe(true));
    cleanup();

    const cagrilar2 = sunucuKur(OKUYAN);
    goster(<AtolyeHaritasi />, '/atolye');
    await waitFor(() => expect(cagrilar2.some((c) => c.yol.startsWith('/atolye/goz-kalemleri'))).toBe(true));
    expect(cagrilar2.some((c) => c.yol.startsWith('/stok/'))).toBe(false);
  });

  const STOK_OKUYAN: Kullanici = { ...OKUYAN, islemler: ['sayfa.atolye', 'sayfa.stok'] };
  const RAFTAKI = { gozler: [{ gozId: 100, konumId: 55, malzemeler: [{ malzemeId: 4, stokKodu: 'DENEME-1', ad: 'Deneme kapak', birim: 'Adet', miktar: '20.000', ambalaj: null }] }] } satisfies GozOzetleriCevabi;

  it('4963: stok okunamazsa ya da görme yetkisi yoksa parça için "bilinmiyor" yazar, eski elle kayıt gösterilmez; rafta yoksa öyle söyler', async () => {
    const ayrintiAc = async (kisi: Kullanici, gozOzetleri: Ek['gozOzetleri']) => {
      cleanup();
      sunucuKur(kisi, gozOzetleri ? { gozOzetleri } : {});
      goster(<AtolyeHaritasi />, '/atolye/parcalar');
      const tablo = await screen.findByRole('table', { name: 'Parçalar ve malzemeler' });
      fireEvent.click((await within(tablo).findAllByText('DENEME-1'))[0] as HTMLElement);
      expect(within(tablo).queryByText(/%40/)).toBeNull();
      expect(within(tablo).queryByText('DENEME-2')).toBeNull();
      return within(await screen.findByRole('region', { name: 'DENEME-1 ayrıntısı' }));
    };
    expect((await ayrintiAc(OKUYAN, undefined)).getByText('Bilinmiyor (stok görme yetkisi gerekir).')).toBeTruthy();
    expect(await (await ayrintiAc(STOK_OKUYAN, { durum: 500, govde: { kod: 'HATA', mesaj: 'x' } })).findByText('Bilinmiyor (Stok okunamadı).')).toBeTruthy();
    expect(await (await ayrintiAc(STOK_OKUYAN, { durum: 200, govde: { gozler: [] } })).findByText('Haritadaki raflarda stoğu yok.')).toBeTruthy();
    // Eksiye düşen bakiye rafta duran parça değildir.
    const eksi = { gozler: RAFTAKI.gozler.map((g) => ({ ...g, malzemeler: g.malzemeler.map((m) => ({ ...m, miktar: '-5.000' })) })) };
    expect(await (await ayrintiAc(STOK_OKUYAN, { durum: 200, govde: eksi })).findByText('Haritadaki raflarda stoğu yok.')).toBeTruthy();
  });

  it('4963: stok daha okunurken parça için "stoğu yok" denmez', async () => {
    sunucuKur(STOK_OKUYAN);
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', (...a: Parameters<typeof fetch>) => (String(a[0]).includes('/stok/goz-ozetleri') ? new Promise<Response>(() => undefined) : asil(...a)));
    goster(<AtolyeHaritasi />, '/atolye/parcalar');
    const tablo = await screen.findByRole('table', { name: 'Parçalar ve malzemeler' });
    fireEvent.click((await within(tablo).findAllByText('DENEME-1'))[0] as HTMLElement);
    const ayrinti = within(await screen.findByRole('region', { name: 'DENEME-1 ayrıntısı' }));
    expect(ayrinti.getByText('Okunuyor…')).toBeTruthy();
    expect(ayrinti.queryByText(/stoğu yok/)).toBeNull();
  });

  it('parçalar: kod başına satır, nerede durduğu (Stok) ve hangi makinede üretildiği; "Rafta göster" depoya götürür', async () => {
    sunucuKur(STOK_OKUYAN, { gozOzetleri: { durum: 200, govde: RAFTAKI } });
    goster(<AtolyeHaritasi />, '/atolye/parcalar');
    const tablo = await screen.findByRole('table', { name: 'Parçalar ve malzemeler' });
    const satir = within(tablo).getAllByText('DENEME-1')[0]?.closest('tr') as HTMLElement;
    expect(await within(satir).findByText('R1-01-1-1 · 20 adet')).toBeTruthy();
    expect(within(satir).getByText('Deneme Tezgahı')).toBeTruthy();
    fireEvent.click(satir);
    const ayrinti = await screen.findByRole('region', { name: 'DENEME-1 ayrıntısı' });
    expect(within(ayrinti).getByText('Üretiliyor')).toBeTruthy();
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Rafta göster' }));
    expect(await screen.findByRole('region', { name: 'Göz R1-01-1-1' })).toBeTruthy();
  });

  it('bölmeye karşıdan bakış: yalnız bölme çizilir, oklar bölme değiştirir, göz seçilir, Escape çıkar', async () => {
    sunucuKur(OKUYAN);
    goster(<AtolyeHaritasi />, '/atolye/depo?raf=7');
    fireEvent.click(await screen.findByRole('button', { name: '3B karşıdan bak' }));
    const cubuk = await screen.findByRole('toolbar', { name: 'Bölme görünümü' });
    expect(screen.queryByRole('img', { name: 'Atölye planı' })).toBeNull();
    expect(within(cubuk).getByText('Bölme 01/03')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(await within(cubuk).findByText('Bölme 02/03')).toBeTruthy();
    const cephe = await screen.findByRole('group', { name: 'R1 bölme 2 önden' });
    fireEvent.click(within(cephe).getByRole('button', { name: 'Kat 3 göz 1: stok bilgisi yok' }));
    expect(await screen.findByRole('region', { name: 'Göz R1-02-3-1' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Göz R1-02-3-1' })).toBeNull());
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(await screen.findByRole('img', { name: 'Atölye planı' })).toBeTruthy();
  });

  it('tam ekran: harita ekranı kaplar, otomatik tur ve liste düğmesi gelir; Escape ile çıkılır', async () => {
    sunucuKur(OKUYAN);
    const { container } = goster(<AtolyeHaritasi />);
    await screen.findByRole('img', { name: 'Atölye planı' });
    expect(screen.queryByRole('button', { name: /Otomatik tur/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Tam ekran/ }));
    expect(container.querySelector('.tc-atolye-tam')).not.toBeNull();
    expect(screen.getByRole('button', { name: /Otomatik tur/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Makine listesi' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Otomatik tur/ }));
    // Tur sorunlu istasyondan başlar: duran CNC-01 seçilir, kartı açılır.
    expect(await screen.findByRole('region', { name: 'CNC-01 ayrıntısı' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(container.querySelector('.tc-atolye-tam')).toBeNull());
  });

  it('hafif görünüm: düğme açar ve kapatır, seçim cihazda saklanır (kart 1588)', async () => {
    // Elle seçim performans modunun önüne geçer.
    localStorage.setItem('tmiv2.atolye.hafif', 'kapali');
    sunucuKur(OKUYAN);
    goster(<AtolyeHaritasi />);
    await screen.findByRole('img', { name: 'Atölye planı' });
    fireEvent.click(screen.getByRole('button', { name: 'Diğer araçlar' }));
    const dugme = screen.getByRole('button', { name: 'Hafif görünüm' });
    expect(dugme.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(dugme);
    const acik = screen.getByRole('button', { name: 'Hafif görünüm' });
    expect(acik.getAttribute('aria-pressed')).toBe('true');
    expect(acik.getAttribute('title')).toMatch(/^Tam görünüm/);
    expect(localStorage.getItem('tmiv2.atolye.hafif')).toBe('acik');
    fireEvent.click(acik);
    expect(screen.getByRole('button', { name: 'Hafif görünüm' }).getAttribute('aria-pressed')).toBe('false');
    expect(localStorage.getItem('tmiv2.atolye.hafif')).toBe('kapali');
    localStorage.removeItem('tmiv2.atolye.hafif');
  });

  it('aç/kapa düğmelerinin adı durumla değişmez, durum aria-pressed ile okunur; ipucu yapılacak işi söyler', async () => {
    localStorage.setItem('tmiv2.atolye.hafif', 'kapali');
    sunucuKur(OKUYAN);
    goster(<AtolyeHaritasi />);
    await screen.findByRole('img', { name: 'Atölye planı' });
    // Seyrek araçlar "Diğer araçlar" menüsündedir, adlarıyla; açık araç menü düğmesinde işaretlenir.
    const diger = screen.getByRole('button', { name: 'Diğer araçlar' });
    expect(diger.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(diger);
    const menu = screen.getByRole('group', { name: 'Diğer araçlar' });
    expect(within(menu).getByRole('button', { name: 'Hücre ızgarası' }).textContent).toBe('Hücre ızgarası');
    expect(diger.getAttribute('data-isaret')).toBeNull();
    fireEvent.click(within(menu).getByRole('button', { name: 'Hücre ızgarası' }));
    expect(screen.getByRole('button', { name: 'Diğer araçlar' }).getAttribute('data-isaret')).toBe('true');
    const yazilar = screen.getByRole('button', { name: 'Yazılar' });
    expect(yazilar.getAttribute('aria-pressed')).toBe('true');
    expect(yazilar.getAttribute('title')).toMatch(/^Yazıları gizle/);
    fireEvent.click(yazilar);
    expect(screen.getByRole('button', { name: 'Yazılar' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Yazılar' }).getAttribute('title')).toBe('Yazıları göster');
    const liste = screen.getByRole('button', { name: 'Makine listesi' });
    expect(liste.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(liste);
    expect(screen.getByRole('button', { name: 'Makine listesi' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Tam ekran' }).getAttribute('aria-pressed')).toBe('false');
    localStorage.removeItem('tmiv2.atolye.hafif');
  });

  it('okuma yetkisiyle düzenleme ve salon ekleme düğmesi görünmez', async () => {
    sunucuKur(OKUYAN);
    goster(<AtolyeHaritasi />);
    await screen.findByRole('img', { name: 'Atölye planı' });
    expect(screen.queryByRole('button', { name: 'Bölümün yerleşimini düzenle' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bölüm' })).toBeNull();
  });

  it('3165 a: yalnız kalem eylemi olan kişi yerleşim düzenleyemez ve bölüm ekleyemez; yalnız kroki eylemi olan düzenleyiciyi açar ama yerleşimi kaydedemez', async () => {
    sunucuKur({ ...OKUYAN, islemler: ['sayfa.atolye', 'atolye.kalem-yaz'] });
    const { unmount } = goster(<AtolyeHaritasi />);
    await screen.findByRole('img', { name: 'Atölye planı' });
    expect(screen.queryByRole('button', { name: 'Bölümün yerleşimini düzenle' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bölüm' })).toBeNull();
    unmount();

    sunucuKur({ ...OKUYAN, islemler: ['sayfa.atolye', 'atolye.kroki-yaz'] });
    goster(<AtolyeHaritasi />);
    await screen.findByRole('img', { name: 'Atölye planı' });
    expect(screen.queryByRole('button', { name: 'Bölüm' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Bölümün yerleşimini düzenle' }));
    expect(await screen.findByRole('button', { name: 'Kroki' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
  });

  // 3165 a: beş eylemi birden taşıyanda eylemler yer değiştirse fark edilmez; burada her kişi tek eylem taşır.
  const EYLEMLER = ['atolye.salon-yaz', 'atolye.fabrika-yaz', 'atolye.kroki-yaz', 'atolye.model-yaz', 'atolye.kalem-yaz'] as const;
  const tekEylemli = (eylem: (typeof EYLEMLER)[number]): Kullanici => ({ ...OKUYAN, islemler: ['sayfa.atolye', eylem] });
  const varMi = (ad: string): boolean => screen.queryByRole('button', { name: ad }) !== null;
  // Düğmenin YOKLUĞU oturum yüklenmeden de doğrudur; önce oturumun ekrana işlemesi beklenir.
  const oturumIslesin = (): Promise<void> => act(async () => { await new Promise((r) => setTimeout(r, 40)); });

  it.each(EYLEMLER)('3165 a: yalnız %s taşıyan kişi bölüm görünümünde yalnız kendi düğmelerini görür', async (eylem) => {
    sunucuKur(tekEylemli(eylem));
    goster(<AtolyeHaritasi />);
    await screen.findByRole('img', { name: 'Atölye planı' });
    await oturumIslesin();
    await waitFor(() => expect(varMi('Bölümün yerleşimini düzenle')).toBe(eylem === 'atolye.salon-yaz' || eylem === 'atolye.kroki-yaz'));
    expect(varMi('Bölüm')).toBe(eylem === 'atolye.salon-yaz');
  });

  it.each(EYLEMLER)('3165 a: yalnız %s taşıyan kişi fabrika görünümünde düzenleyiciyi yalnız fabrika ya da kroki eylemiyle açar', async (eylem) => {
    sunucuKur(tekEylemli(eylem), { bolumler: [YERLESIM, YERLESIM_B] });
    goster(<AtolyeHaritasi />);
    await screen.findByRole('img', { name: 'Fabrika planı' });
    await oturumIslesin();
    await waitFor(() => expect(varMi('Fabrika planını düzenle (bütün bölümler)')).toBe(eylem === 'atolye.fabrika-yaz' || eylem === 'atolye.kroki-yaz'));
    expect(varMi('Bölüm')).toBe(eylem === 'atolye.salon-yaz');
  });

  it.each(EYLEMLER)('3165 a: yalnız %s taşıyan kişide "Görünüm ekle" yalnız kalem eylemiyle görünür', async (eylem) => {
    sunucuKur(tekEylemli(eylem));
    goster(<AtolyeHaritasi />, '/atolye/parcalar');
    await screen.findByRole('table', { name: 'Parçalar ve malzemeler' });
    expect(screen.getByRole('button', { name: '3B modeller' })).toBeTruthy();
    await oturumIslesin();
    await waitFor(() => expect(varMi('Görünüm ekle')).toBe(eylem === 'atolye.kalem-yaz'));
  });

  it('3165 a: düzenleyicide değişiklikten sonra Kaydet yalnız yerleşim eylemiyle açılır; Kroki düğmesi yalnız kroki eylemiyle görünür', async () => {
    for (const [eylem, kaydeder, kroki] of [['atolye.salon-yaz', true, false], ['atolye.kroki-yaz', false, true]] as const) {
      sunucuKur(tekEylemli(eylem));
      const { unmount } = goster(<AtolyeHaritasi />);
      fireEvent.click(await screen.findByRole('button', { name: 'Bölümün yerleşimini düzenle' }));
      const duzen = await screen.findByRole('dialog', { name: 'Yerleşimi düzenle' });
      expect((within(duzen).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
      fireEvent.click(within(duzen).getByRole('button', { name: 'Ekle' }));
      fireEvent.click(within(duzen).getByRole('button', { name: 'Palet rafı' }));
      await oturumIslesin();
      await waitFor(() => expect(within(duzen).queryByRole('button', { name: 'Kroki' }) !== null).toBe(kroki));
      expect((within(duzen).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled, eylem).toBe(!kaydeder);
      unmount();
      cleanup();
    }
  });

  it('3165 a: fabrika düzenleyicisinde değişiklikten sonra Kaydet fabrika eylemiyle açılır, kroki eylemiyle kapalı kalır', async () => {
    for (const [eylem, kaydeder] of [['atolye.fabrika-yaz', true], ['atolye.kroki-yaz', false]] as const) {
      sunucuKur(tekEylemli(eylem), { bolumler: [YERLESIM, YERLESIM_B] });
      const { unmount } = goster(<AtolyeHaritasi />);
      fireEvent.click(await screen.findByRole('button', { name: 'Fabrika planını düzenle (bütün bölümler)' }));
      const duzen = await screen.findByRole('dialog', { name: 'Fabrika planını düzenle' });
      fireEvent.click(within(duzen).getByRole('button', { name: 'Ekle' }));
      fireEvent.click(within(duzen).getByRole('button', { name: 'Palet rafı' }));
      await oturumIslesin();
      await waitFor(() => expect((within(duzen).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled, eylem).toBe(!kaydeder));
      unmount();
      cleanup();
    }
  });

  it('3165 a: depoda eski kaydın rafta görünümü yalnız kalem eylemiyle düzenlenir; öteki eylemlerde salt okunur', async () => {
    for (const eylem of EYLEMLER) {
      const cagrilar = sunucuKur(tekEylemli(eylem));
      const { unmount } = goster(<AtolyeHaritasi />, '/atolye/depo?raf=7');
      const cephe = await screen.findByRole('group', { name: 'R1 bölme 1 önden' });
      fireEvent.click(within(cephe).getByRole('button', { name: 'Kat 1 göz 1: stok bilgisi yok' }));
      const panel = await screen.findByRole('region', { name: 'Göz R1-01-1-1' });
      await oturumIslesin();
      fireEvent.click(within(panel).getAllByTitle('Rafta görünümü (ambalaj ya da 3B model)')[0] as HTMLElement);
      await oturumIslesin();
      // Düzenleme formu model listesini ister; salt okunur metin istemez.
      expect(cagrilar.some((c) => c.yol === '/atolye/modeller'), eylem).toBe(eylem === 'atolye.kalem-yaz');
      unmount();
      cleanup();
    }
  });

  it('3165 a: gömülü depo paneli haritanın uçlarını yalnız salon ve kalem eylemi birlikteyse kullanır; biri eksikse sayfanın yazımına düşer', async () => {
    const dene = async (islemler: Kullanici['islemler']) => {
      const cagrilar = sunucuKur({ ...OKUYAN, islemler });
      const depoYazimi = {
        rafKaydet: vi.fn(() => Promise.resolve({ ...YERLESIM, salon: { ...YERLESIM.salon, surum: 4 }, uyarilar: [], koduDegisenler: [] } satisfies KayitCevabi)),
        kalemYaz: vi.fn(), kalemSil: vi.fn(),
      };
      const { unmount } = goster(<DepoPaneli salonIdler={null} depoYazimi={depoYazimi} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Raf ekle ve düzenle' }));
      const duzen = await screen.findByRole('dialog', { name: 'Yerleşimi düzenle' });
      fireEvent.click(within(duzen).getByRole('button', { name: 'Ekle' }));
      fireEvent.click(within(duzen).getByRole('button', { name: 'Palet rafı' }));
      await oturumIslesin();
      fireEvent.click(within(duzen).getByRole('button', { name: 'Kaydet' }));
      await oturumIslesin();
      const sonuc = { sayfa: depoYazimi.rafKaydet.mock.calls.length, harita: cagrilar.filter((c) => c.yol === '/atolye/salonlar/1/yerlesim-kaydet').length };
      unmount();
      cleanup();
      return sonuc;
    };
    expect(await dene(['sayfa.atolye', 'atolye.salon-yaz'])).toEqual({ sayfa: 1, harita: 0 });
    expect(await dene(['sayfa.atolye', 'atolye.kalem-yaz'])).toEqual({ sayfa: 1, harita: 0 });
    expect(await dene(['sayfa.atolye', 'atolye.salon-yaz', 'atolye.kalem-yaz'])).toEqual({ sayfa: 0, harita: 1 });
  });

  it('3165 a: bölüm yokken "Bölüm ekle" yalnız salon eylemiyle görünür', async () => {
    for (const eylem of EYLEMLER) {
      sunucuKur(tekEylemli(eylem), { bolumler: [] });
      const { unmount } = goster(<AtolyeHaritasi />);
      expect(await screen.findByText('Henüz fabrika bölümü tanımlı değil.')).toBeTruthy();
      await oturumIslesin();
      expect(varMi('Bölüm ekle'), eylem).toBe(eylem === 'atolye.salon-yaz');
      unmount();
      cleanup();
    }
  });

  it('bölüm yoksa boş durum; yazabilen bölüm ekleyebilir', async () => {
    sunucuKur(YAZAN, { bolumler: [] });
    goster(<AtolyeHaritasi />);
    expect(await screen.findByText('Henüz fabrika bölümü tanımlı değil.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Bölüm ekle' }));
    expect(await screen.findByRole('dialog', { name: 'Yeni fabrika bölümü' })).toBeTruthy();
  });

  it('birden çok bölümde tüm fabrika birlikte görünür; bölüm seçilince yalnız o bölüm, bölüm adına basınca o bölüm açılır', async () => {
    const cagrilar = sunucuKur(OKUYAN, { bolumler: [YERLESIM, YERLESIM_B] });
    goster(<AtolyeHaritasi />);
    const plan = await screen.findByRole('img', { name: 'Fabrika planı' });
    expect(within(plan).getByText('CNC-01')).toBeTruthy();
    expect(within(plan).getByText('R5')).toBeTruthy();
    expect(within(plan).getByText('S2 · İkinci bölüm')).toBeTruthy();
    // Fabrikada da yürünür (bölümden bölüme ortak duvardaki geçişten); göz kalemleri bütün bölümlerden.
    expect(screen.getByRole('button', { name: 'Yürüyerek gez' })).toBeTruthy();
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/atolye/goz-kalemleri')).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'Özet ayrıntısı' }));
    expect(within(screen.getByLabelText('Özet')).getByText('Bölüm').closest('div')?.textContent).toBe('Bölüm2');

    fireEvent.change(screen.getByLabelText('Bölüm'), { target: { value: '2' } });
    const tek = await screen.findByRole('img', { name: 'Atölye planı' });
    expect(within(tek).getByText('R5')).toBeTruthy();
    expect(within(tek).queryByText('CNC-01')).toBeNull();
    expect(screen.getByRole('button', { name: 'Yürüyerek gez' })).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Bölüm'), { target: { value: 'fabrika' } });
    const fabrika = await screen.findByRole('img', { name: 'Fabrika planı' });
    fireEvent.pointerDown(within(fabrika).getByText('S1 · Deneme salonu').closest('g') as Element);
    const s1 = await screen.findByRole('img', { name: 'Atölye planı' });
    expect(within(s1).getByText('CNC-01')).toBeTruthy();
    expect(within(s1).queryByText('R5')).toBeNull();
  });

  it('bölüm seçimi adreste bölüm koduyla durur; adresteki bölüm açılır, bilinmeyen kod varsayılana düşer', async () => {
    sunucuKur(OKUYAN, { bolumler: [YERLESIM, YERLESIM_B] });
    let arama = '';
    function AdresGozu() { arama = useLocation().search; return null; }
    goster(<><AtolyeHaritasi /><AdresGozu /></>, '/atolye/depo?bolum=S2');
    await waitFor(() => expect((screen.getByLabelText('Bölüm') as HTMLSelectElement).value).toBe('2'));
    fireEvent.change(screen.getByLabelText('Bölüm'), { target: { value: '1' } });
    await waitFor(() => expect(new URLSearchParams(arama).get('bolum')).toBe('S1'));
    fireEvent.change(screen.getByLabelText('Bölüm'), { target: { value: 'fabrika' } });
    await waitFor(() => expect(new URLSearchParams(arama).get('bolum')).toBe('fabrika'));
    cleanup();
    // İkinci menü bağlantısı sorguyu taşımaz: aynı ekranda kalan seçim adrese geri yazılır.
    sunucuKur(OKUYAN, { bolumler: [YERLESIM, YERLESIM_B] });
    let git: ((yol: string) => void) | null = null;
    function Gezgin() { const n = useNavigate(); git = (y) => { void n(y); }; arama = useLocation().search; return null; }
    goster(<><AtolyeHaritasi /><Gezgin /></>, '/atolye?bolum=S2');
    await waitFor(() => expect((screen.getByLabelText('Bölüm') as HTMLSelectElement).value).toBe('2'));
    act(() => { git?.('/atolye/ikiz'); });
    await waitFor(() => expect(new URLSearchParams(arama).get('bolum')).toBe('S2'));
    expect((screen.getByLabelText('Bölüm') as HTMLSelectElement).value).toBe('2');
    cleanup();
    sunucuKur(OKUYAN, { bolumler: [YERLESIM, YERLESIM_B] });
    goster(<AtolyeHaritasi />, '/atolye?bolum=YOK');
    expect(await screen.findByRole('img', { name: 'Fabrika planı' })).toBeTruthy();
  });

  it('fabrika düzenleyici: bölüm içindekilerle taşınır, istasyon bölümden bölüme geçer; bütün bölümler tek komutla kaydedilir', async () => {
    const cagrilar = sunucuKur(YAZAN, { bolumler: [YERLESIM, YERLESIM_B] });
    goster(<AtolyeHaritasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Fabrika planını düzenle (bütün bölümler)' }));
    const duzen = await screen.findByRole('dialog', { name: 'Fabrika planını düzenle' });
    // Bölüm B'yi seç, 2 m sağa al: rafı birlikte gelir (bölüm metresinde yeri değişmez).
    fireEvent.click(within(duzen).getByRole('button', { name: 'S2 · İkinci bölüm' }));
    expect(within(duzen).getByRole('heading', { name: 'Bölüm S2' })).toBeTruthy();
    fireEvent.change(within(duzen).getByLabelText('X (m)'), { target: { value: '72' } });
    // CNC-02 (A'da) fabrika planında B'nin içine konur.
    const plan = within(duzen).getByRole('img', { name: 'Fabrika planı (düzenleniyor)' });
    fireEvent.pointerDown(within(plan).getByText('CNC-02').closest('g') as Element);
    expect(within(duzen).getByRole('heading', { name: 'CNC-02' })).toBeTruthy();
    fireEvent.change(within(duzen).getByLabelText('X (m)'), { target: { value: '66' } });
    fireEvent.change(within(duzen).getByLabelText('Z (m)'), { target: { value: '12' } });
    fireEvent.click(within(duzen).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Fabrika planını düzenle' })).toBeNull());
    const govde = cagrilar.find((c) => c.yol === '/atolye/fabrika/kaydet')?.govde as FabrikaKayitGovdesi;
    const [a, b] = govde.bolumler;
    expect(a?.salonId).toBe(1);
    expect(a?.yerlesim.surum).toBe(3);
    expect(a?.yerlesim.istasyonYerleri.map((i) => i.istasyonId)).toEqual([5]);
    expect(b?.salonId).toBe(2);
    expect(b?.yerlesim.surum).toBe(6);
    expect(b?.fabrika).toEqual({ x: 72, z: 0, donus: 90 });
    expect(b?.yerlesim.raflar.map((r) => [r.id, r.x, r.z, r.donus])).toEqual([[8, 5, 5, 0]]);
    expect(b?.yerlesim.istasyonYerleri.map((i) => [i.istasyonId, i.x, i.z, i.donus])).toEqual([[6, 12, 6, 270]]);
  });

  // 2884, 4604: eşleme harita kaydıyla aynı işlemdedir; ekran eşleme isteği atmaz. Kayıttan sonra stok okuyana konum olmayan yer
  // söylenir (depo olmayan bölüm); stok okuyamayan kişiye stok isteği atılmaz.
  async function fabrikayiKaydet() {
    goster(<AtolyeHaritasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Fabrika planını düzenle (bütün bölümler)' }));
    const duzen = await screen.findByRole('dialog', { name: 'Fabrika planını düzenle' });
    fireEvent.click(within(duzen).getByRole('button', { name: 'S2 · İkinci bölüm' }));
    fireEvent.change(within(duzen).getByLabelText('X (m)'), { target: { value: '72' } });
    fireEvent.click(within(duzen).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Fabrika planını düzenle' })).toBeNull());
  }
  const yollar = (c: Cagri[]) => c.map((x) => `${x.yontem} ${x.yol}`);
  const STOK_TANIMI = ['sayfa.stok', 'stok.konum-yaz', 'stok.raf-yaz', 'stok.harita-yaz', 'stok.malzeme-ayari'] as const;

  it('4604: harita kaydından sonra eşleme isteği atılmaz; stok özeti okunur, konum olmayan yer yoksa ileti yok', async () => {
    const cagrilar = sunucuKur({ ...YAZAN, islemler: [...YAZAN.islemler, ...STOK_TANIMI] }, { bolumler: [YERLESIM, YERLESIM_B] });
    await fabrikayiKaydet();
    await waitFor(() => expect(yollar(cagrilar)).toContain('GET /stok/harita-ozeti'));
    expect(yollar(cagrilar)).not.toContain('POST /stok/konumlar/haritadan-esle');
    expect(screen.queryByText(/stok konumu değil/)).toBeNull();
  });

  it('4604: kayıttan sonra konum olmayan yer kalırsa stok tanımı olana bölümü depo yapacağı yer söylenir', async () => {
    sunucuKur({ ...YAZAN, islemler: [...YAZAN.islemler, ...STOK_TANIMI] }, { bolumler: [YERLESIM, YERLESIM_B], haritaOzeti: HARITA_OZETI(2) });
    await fabrikayiKaydet();
    expect(await screen.findByText('Stok: 2 yer stok konumu değil. Bölümü Sistem Ayarları > Stok ve malzeme > Raf kodlama ve harita konusunda depo yapın.')).toBeTruthy();
  });

  // 3135 a: düzenleyici kayıttan sonra kapanır; kodu değişen konum listesi (kayıt cevabında) haritaya gelir ve pencere orada açılır.
  it('harita kaydından sonra kodu değişen konum varsa pencere açılır; Etiket Merkezi olmayan listeyi kopyalar (3135 a)', async () => {
    const yaz = vi.fn(() => Promise.resolve());
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: yaz } });
    sunucuKur({ ...YAZAN, islemler: [...YAZAN.islemler, ...STOK_TANIMI] }, {
      bolumler: [YERLESIM, YERLESIM_B], koduDegisenler: [
        { konumId: 55, eskiKod: 'R1-02-3-1', yeniKod: 'R9-02-3-1', satirSayisi: 1 },
        { konumId: 56, eskiKod: 'R1-02-3-2', yeniKod: 'R9-02-3-2', satirSayisi: 0 },
      ],
    });
    await fabrikayiKaydet();
    const p = await screen.findByRole('dialog', { name: 'Konum kodu değişti' });
    expect(within(p).getByText(/2 konumun kodu değişti/)).toBeTruthy();
    expect(within(p).getByText(/Bunlardan 1 konumda stok var/)).toBeTruthy();
    expect(within(p).queryByRole('link', { name: /Etiketleri bas/ })).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: 'Listeyi kopyala' }));
    expect(await screen.findByText('Liste kopyalandı.')).toBeTruthy();
    expect(yaz).toHaveBeenCalledWith('R1-02-3-1 -> R9-02-3-1\nR1-02-3-2 -> R9-02-3-2');
  });

  it('Etiket Merkezi olan kişi harita kaydından sonra kodu değişen konumları Etiket Merkezi\'nde açar (3135 a)', async () => {
    sunucuKur({ ...YAZAN, islemler: [...YAZAN.islemler, ...STOK_TANIMI, 'sayfa.etiket-merkezi'] }, {
      bolumler: [YERLESIM, YERLESIM_B], koduDegisenler: [{ konumId: 55, eskiKod: 'R1-02-3-1', yeniKod: 'R9-02-3-1', satirSayisi: 0 }],
    });
    await fabrikayiKaydet();
    const p = await screen.findByRole('dialog', { name: 'Konum kodu değişti' });
    expect(within(p).getByRole('link', { name: /Etiketleri bas/ }).getAttribute('href')).toBe('/etiket-merkezi?tur=konum&id=55');
  });

  it('stok tanımı olmayan kişide konum olmayan yer stok yetkilisine yönlendirilir (2884)', async () => {
    const cagrilar = sunucuKur({ ...YAZAN, islemler: [...YAZAN.islemler, 'sayfa.stok'] }, { bolumler: [YERLESIM, YERLESIM_B], haritaOzeti: HARITA_OZETI(1) });
    await fabrikayiKaydet();
    expect(await screen.findByText('Stok: 1 yer stok konumu değil. Stok yetkilisi bölümü Sistem Ayarları\'nda depo yapmalı.')).toBeTruthy();
    expect(yollar(cagrilar)).not.toContain('POST /stok/konumlar/haritadan-esle');
  });

  it('4604: bölüm yerleşimi kaydı da eşleme isteği atmaz; stok tanımı olsun olmasın yalnız özet okunur', async () => {
    for (const islemler of [['sayfa.stok', 'stok.konum-yaz'], ['sayfa.stok', 'stok.malzeme-ayari']] as const) {
      const cagrilar = sunucuKur({ ...YAZAN, islemler: [...YAZAN.islemler, ...islemler] });
      goster(<AtolyeHaritasi />);
      fireEvent.click(await screen.findByRole('button', { name: 'Bölümün yerleşimini düzenle' }));
      const duzen = await screen.findByRole('dialog', { name: 'Yerleşimi düzenle' });
      fireEvent.click(within(duzen).getByRole('button', { name: 'Ekle' }));
      fireEvent.click(within(duzen).getByRole('button', { name: 'Palet rafı' }));
      fireEvent.click(within(duzen).getByRole('button', { name: 'Kaydet' }));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Yerleşimi düzenle' })).toBeNull());
      await waitFor(() => expect(yollar(cagrilar)).toContain('GET /stok/harita-ozeti'));
      expect(yollar(cagrilar)).toContain('POST /atolye/salonlar/1/yerlesim-kaydet');
      expect(yollar(cagrilar)).not.toContain('POST /stok/konumlar/haritadan-esle');
      cleanup();
    }
  });

  it('stok okuyamayan kişide kayıttan sonra stok isteği atılmaz (2884)', async () => {
    const cagrilar = sunucuKur(YAZAN, { bolumler: [YERLESIM, YERLESIM_B], haritaOzeti: HARITA_OZETI(3) });
    await fabrikayiKaydet();
    expect(await screen.findByText('Fabrika planı kaydedildi.')).toBeTruthy();
    expect(cagrilar.filter((c) => c.yol.startsWith('/stok/'))).toHaveLength(0);
    expect(screen.queryByText(/stok konumu değil/)).toBeNull();
  });

  it('2902: stok okuyana stok konumu olmayan yer sayısı (eşlenmemiş + deposuz bölüm) ve Sistem Ayarları > Stok bağlantısı kalıcı görünür', async () => {
    sunucuKur({ ...OKUYAN, islemler: [...OKUYAN.islemler, 'sayfa.stok'] }, { bolumler: [YERLESIM, YERLESIM_B], haritaOzeti: { ...HARITA_OZETI(1), deposuzYer: 3 } });
    goster(<AtolyeHaritasi />);
    const satir = await screen.findByText(/4 yer stok konumu değil/);
    expect(within(satir).getByRole('link', { name: 'Sistem Ayarları > Stok ve malzeme' }).getAttribute('href')).toBe('/ayarlar?bolum=stok&konu=raf');
  });

  it('2902: bütün yerler konumsa ya da stok okunmuyorsa bilgi satırı yok', async () => {
    const cagrilar = sunucuKur(OKUYAN, { bolumler: [YERLESIM, YERLESIM_B], haritaOzeti: { ...HARITA_OZETI(1), deposuzYer: 3 } });
    goster(<AtolyeHaritasi />);
    expect(await screen.findAllByText(/Çalışıyor/)).toBeTruthy();
    expect(screen.queryByText(/yer stok konumu değil/)).toBeNull();
    expect(cagrilar.filter((c) => c.yol.startsWith('/stok/'))).toHaveLength(0);
    cleanup();
    sunucuKur({ ...OKUYAN, islemler: [...OKUYAN.islemler, 'sayfa.stok'] }, { bolumler: [YERLESIM, YERLESIM_B], haritaOzeti: { ...HARITA_OZETI(0), deposuzYer: 0 } });
    goster(<AtolyeHaritasi />);
    expect(await screen.findAllByText(/Çalışıyor/)).toBeTruthy();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(/yer stok konumu değil/)).toBeNull();
  });

  it('raf net ölçüleri: kat kat girilir, eksik kat uyarılır, kayıtta gövdeye gider', async () => {
    const cagrilar = sunucuKur(YAZAN, { bolumler: [YERLESIM, YERLESIM_B] });
    goster(<AtolyeHaritasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Fabrika planını düzenle (bütün bölümler)' }));
    const duzen = await screen.findByRole('dialog', { name: 'Fabrika planını düzenle' });
    const plan = within(duzen).getByRole('img', { name: 'Fabrika planı (düzenleniyor)' });
    fireEvent.pointerDown(within(plan).getByText('R5').closest('g') as Element);
    expect(within(duzen).getByRole('heading', { name: 'Raf R5' })).toBeTruthy();
    fireEvent.change(within(duzen).getByLabelText('Göz net genişliği (m)'), { target: { value: '1.4' } });
    fireEvent.change(within(duzen).getByLabelText('1. kat net (m)'), { target: { value: '0.9' } });
    expect(within(duzen).getByText('3 katın hepsi girilmeli ya da hepsi boş kalmalı (1 girildi).')).toBeTruthy();
    fireEvent.change(within(duzen).getByLabelText('2. kat net (m)'), { target: { value: '0.8' } });
    fireEvent.change(within(duzen).getByLabelText('3. kat net (m)'), { target: { value: '0.7' } });
    expect(within(duzen).queryByText(/hepsi girilmeli/)).toBeNull();
    fireEvent.click(within(duzen).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Fabrika planını düzenle' })).toBeNull());
    const govde = cagrilar.find((c) => c.yol === '/atolye/fabrika/kaydet')?.govde as FabrikaKayitGovdesi;
    const raf = govde.bolumler[1]?.yerlesim.raflar[0];
    expect([raf?.katYukseklikleri, raf?.gozGenisligi, raf?.gozDerinligi]).toEqual([[0.9, 0.8, 0.7], 1.4, null]);
  });

  it('fabrika düzenleyici: hiçbir bölümün içinde olmayan öğe kaydı durdurur; sunucu bulgusu bölüm anahtarıyla eşlenir', async () => {
    const cagrilar = sunucuKur(YAZAN, {
      bolumler: [YERLESIM, YERLESIM_B],
      kayit: { durum: 422, govde: { kod: 'GECERSIZ', mesaj: 'Fabrika planı kaydedilemedi.', ayrinti: { ihlaller: [{ kural: 'ATL-31', mesaj: 'S1 ve S2 üst üste.', ogeler: ['bolum:2', 'salon:1/istasyon:5'] }] } } },
    });
    goster(<AtolyeHaritasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Fabrika planını düzenle (bütün bölümler)' }));
    const duzen = await screen.findByRole('dialog', { name: 'Fabrika planını düzenle' });
    const plan = within(duzen).getByRole('img', { name: 'Fabrika planı (düzenleniyor)' });
    fireEvent.pointerDown(within(plan).getByText('CNC-02').closest('g') as Element);
    fireEvent.change(within(duzen).getByLabelText('X (m)'), { target: { value: '50' } });
    fireEvent.click(within(duzen).getByRole('button', { name: 'Kaydet' }));
    expect(within(await within(duzen).findByRole('alert')).getByText(/hiçbir bölümün içinde değil/)).toBeTruthy();
    expect(cagrilar.some((c) => c.yol === '/atolye/fabrika/kaydet')).toBe(false);

    fireEvent.change(within(duzen).getByLabelText('X (m)'), { target: { value: '20' } });
    fireEvent.click(within(duzen).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(within(duzen).getByRole('alert').textContent).toMatch(/ATL-31/));
    expect(duzen.querySelectorAll('.tc-plan-hatali')).toHaveLength(3);
  });

  it('göz adresi aranınca rafı seçilir, kartta gözler sayfalı listelenir ve aranan adres yazılır', async () => {
    const cagrilar = sunucuKur(OKUYAN);
    goster(<AtolyeHaritasi />);
    await screen.findByRole('img', { name: 'Atölye planı' });
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'r1-02-3-1' } });
    fireEvent.click(await screen.findByRole('option', { name: /R1-02-3-1/ }));
    const kart = await screen.findByRole('region', { name: 'Raf R1 ayrıntısı' });
    expect(await within(kart).findByRole('table', { name: 'Raf gözleri' })).toBeTruthy();
    expect(within(kart).getAllByText('R1-02-3-1').length).toBeGreaterThan(0);
    expect(cagrilar.some((c) => c.yol === '/atolye/arama?metin=r1-02-3-1')).toBe(true);
  });

  it('3012 a: stok okuyan kişi aramada malzemenin raf gözlerini miktarıyla görür; seçince göz bulunur', async () => {
    const cagrilar = sunucuKur({ ...OKUYAN, islemler: ['sayfa.atolye', 'sayfa.stok'] });
    goster(<AtolyeHaritasi />);
    await screen.findByRole('img', { name: 'Atölye planı' });
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'celik' } });
    const secenek = await screen.findByRole('option', { name: /R1-02-3-1 Çelik çubuk 120 kg · LT-000001/ });
    expect(cagrilar.some((c) => c.yol === '/stok/konum-malzemeleri?tur=raf_gozu&malzemeId=4&sayfa=1')).toBe(true);
    fireEvent.click(secenek);
    expect(await screen.findByRole('region', { name: 'Raf R1 ayrıntısı' })).toBeTruthy();
    expect(cagrilar.some((c) => c.yol === '/atolye/arama?metin=R1-02-3-1')).toBe(true);
  });

  it('4963: iş numarası, ürün adı ve makine kodu aranınca bulunur; seçince o tezgâhın kartı açılır', async () => {
    const cagrilar = sunucuKur(OKUYAN);
    goster(<AtolyeHaritasi />);
    await screen.findByRole('img', { name: 'Atölye planı' });
    // İstasyonsuz emirleri de getiren istek yalnız arama yazılınca atılır.
    const istasyonsuzIstek = () => cagrilar.some((c) => c.yol === '/uretim-emirleri?istasyonsuz=1');
    expect(istasyonsuzIstek()).toBe(false);
    const ara = (metin: string) => { fireEvent.change(screen.getByLabelText('Ara'), { target: { value: metin } }); };
    ara('ue-000030');
    expect(await screen.findByRole('option', { name: 'UE-000030 Deneme kapak · Deneme Tezgahı Üretimde · S1 · B2' })).toBeTruthy();
    expect(screen.getAllByRole('option')[0]?.textContent).toContain('UE-000030');
    ara('KAPAK');
    fireEvent.click(await screen.findByRole('option', { name: /^UE-000030/ }));
    expect(await screen.findByRole('region', { name: 'CNC-01 ayrıntısı' })).toBeTruthy();
    ara('m-01');
    await waitFor(() => expect(screen.getAllByRole('option')[0]?.textContent).toContain('R1-02-3-1'));
    expect(await screen.findByRole('option', { name: 'M-01 Deneme Makine · Deneme Tezgahı S1 · B2' })).toBeTruthy();
    expect(istasyonsuzIstek()).toBe(true);
  });

  describe('4963: arama sonucunun halleri', () => {
    const EMIR = EMIRLER.emirler[0] as EmirlerCevabi['emirler'][number];
    const aramaCevaplandi = vi.fn();
    // Aramanın kendi emir isteği ayrı cevaplanır; haritanın istasyonlu listesi değişmez.
    const aramayla = (emirler: () => Promise<Response>, gozler: unknown[] = [], bolum: Partial<YerlesimCevabi> = {}) => {
      sunucuKur(OKUYAN, { bolumler: [{ ...YERLESIM, ...bolum }] });
      const asil = globalThis.fetch;
      vi.stubGlobal('fetch', (...a: Parameters<typeof fetch>) => {
        const yol = String(a[0]);
        if (yol.includes('/uretim-emirleri?istasyonsuz=1')) return emirler();
        if (yol.includes('/atolye/arama')) {
          aramaCevaplandi();
          return Promise.resolve(new Response(JSON.stringify({ sonuclar: gozler })));
        }
        return asil(...a);
      });
      goster(<AtolyeHaritasi />);
    };
    const emirlerle = (emirler: unknown[]) => () => Promise.resolve(new Response(JSON.stringify({ emirler })));
    const yaz = async (metin: string) => {
      await screen.findByRole('img', { name: 'Atölye planı' });
      fireEvent.change(screen.getByLabelText('Ara'), { target: { value: metin } });
    };

    it('4963: istasyonu olmayan iş ekranda bulunur, seçilemez, "Sonuç yok" yazmaz', async () => {
      aramayla(emirlerle([{ ...EMIR, id: 31, emirNo: 'UE-000031', istasyon: null, durum: 'planli' }]));
      await yaz('ue-000031');
      const satir = await screen.findByRole('option', { name: 'UE-000031 Deneme kapak · İstasyonu belli değil Haritada gösterilemez' });
      expect((satir as HTMLButtonElement).disabled).toBe(true);
      expect(screen.queryByText(/Sonuç yok/)).toBeNull();
    });

    it('4963: emirler okunurken "okunuyor", okunamazsa hata yazar; ikisinde de "Sonuç yok" denmez', async () => {
      aramayla(() => new Promise<Response>(() => undefined));
      await yaz('ue-000031');
      expect(await screen.findByText('İşler okunuyor…')).toBeTruthy();
      // Göz ve istasyon aramasının boş cevabı da ekrana düşsün: "Sonuç yok" ancak o zaman yazılabilirdi.
      await waitFor(() => expect(aramaCevaplandi).toHaveBeenCalled());
      await act(() => new Promise((tamam) => { setTimeout(tamam, 50); }));
      expect(screen.queryByText(/Sonuç yok/)).toBeNull();
      cleanup();
      aramayla(() => Promise.resolve(new Response(JSON.stringify({ kod: 'HATA', mesaj: 'x' }), { status: 500 })));
      await yaz('ue-000031');
      expect(await screen.findByText('Üretim emirleri okunamadı; iş ve ürün aranamıyor.')).toBeTruthy();
      expect(screen.queryByText(/Sonuç yok/)).toBeNull();
    });

    it('4963: Enter, haritada yeri olan ilk işe gider; yeri olmayanda takılmaz, göz sonucuna kaymaz', async () => {
      aramayla(emirlerle([{ ...EMIR, id: 29, emirNo: 'UE-000029', parcaAd: 'Kapak', istasyon: null }, EMIR]), ARAMA.sonuclar);
      await yaz('kapak');
      const [ilk, ikinci] = await screen.findAllByRole('option');
      expect([ilk?.textContent, ikinci?.textContent].map((m) => m?.slice(0, 9))).toEqual(['UE-000029', 'UE-000030']);
      fireEvent.keyDown(screen.getByLabelText('Ara'), { key: 'Enter' });
      expect(await screen.findByRole('region', { name: 'CNC-01 ayrıntısı' })).toBeTruthy();
    });

    it('4963: makine sonucu, aynı istasyondaki öteki makineyi değil aranan makineyi seçer', async () => {
      const makine = (makineId: number, x: string) => ({
        makineId, kod: `M-${makineId}`, ad: `Deneme Makine ${makineId}`, aktif: true, x, z: '9.00', donus: '0.0', genislik: '2.00', derinlik: '2.00', hucre: 'E2',
        tur: null, markaModel: null, modelTuru: null, renk: null, model: null, merkezModeli: null, istasyon: { id: 6, kod: 'CNC-02', ad: 'İkinci Tezgah' },
      });
      aramayla(emirlerle([]), [], { makineYerleri: [makine(70, '21.00'), makine(71, '25.00')] as unknown as YerlesimCevabi['makineYerleri'] });
      await yaz('m-71');
      fireEvent.click(await screen.findByRole('option', { name: /^M-71/ }));
      expect(await screen.findByRole('region', { name: 'M-71 ayrıntısı' })).toBeTruthy();
    });

    it('4963: gösterilmeyen sonuçların sayısı yazar', async () => {
      aramayla(emirlerle(Array.from({ length: 10 }, (_, i) => ({ ...EMIR, id: 40 + i, emirNo: `UE-0000${40 + i}` }))));
      await yaz('kapak');
      expect(await screen.findByText('2 sonuç daha var; aramayı daraltın.')).toBeTruthy();
      expect(screen.getAllByRole('option')).toHaveLength(8);
    });
  });

  it('3202: /atolye?ara=<kod> aramayı o kodla açar (malzeme kartının "Depoda göster" bağlantısı)', async () => {
    const cagrilar = sunucuKur({ ...OKUYAN, islemler: ['sayfa.atolye', 'sayfa.stok'] });
    goster(<AtolyeHaritasi />, '/atolye?ara=celik');
    expect((await screen.findByLabelText('Ara') as HTMLInputElement).value).toBe('celik');
    expect(await screen.findByRole('option', { name: /R1-02-3-1 Çelik çubuk 120 kg · LT-000001/ })).toBeTruthy();
    expect(cagrilar.some((c) => c.yol.startsWith('/stok/malzemeler?metin=celik'))).toBe(true);
  });

  it('3012 a: stok yetkisi olmayan kişinin aramasında stok isteği atılmaz, yer ve miktar görünmez', async () => {
    const cagrilar = sunucuKur(OKUYAN);
    goster(<AtolyeHaritasi />);
    await screen.findByRole('img', { name: 'Atölye planı' });
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'celik' } });
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/atolye/arama?metin=celik')).toBe(true));
    expect(screen.queryByText('Stokta')).toBeNull();
    expect(screen.queryByText(/120 kg/)).toBeNull();
    expect(cagrilar.some((c) => c.yol.startsWith('/stok/malzemeler') || c.yol.startsWith('/stok/konum-malzemeleri') || c.yol.startsWith('/stok/konumlar'))).toBe(false);
  });

  it('düzenleyici: paletten raf eklenir ve yerleşim tek komutla, açılan sürümle kaydedilir', async () => {
    const cagrilar = sunucuKur(YAZAN, { merkezModelleri: { ...MERKEZ_MODELLERI, taslaklar: [{ istasyonId: 8, belgeId: 77, ad: 'Taslak model' }] } });
    goster(<AtolyeHaritasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Bölümün yerleşimini düzenle' }));
    const duzen = await screen.findByRole('dialog', { name: 'Yerleşimi düzenle' });
    fireEvent.click(within(duzen).getByRole('button', { name: 'Ekle' }));
    fireEvent.click(within(duzen).getByRole('button', { name: 'Palet rafı' }));
    expect(within(duzen).getByRole('heading', { name: 'Raf R2' })).toBeTruthy();
    fireEvent.click(within(duzen).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Yerleşimi düzenle' })).toBeNull());
    const kayit = cagrilar.find((c) => c.yontem === 'POST');
    const govde = kayit?.govde as YerlesimGovdesi;
    expect(govde.surum).toBe(3);
    expect(govde.raflar.map((r) => [r.id, r.kod])).toEqual([[7, 'R1'], [null, 'R2']]);
    expect(govde.istasyonYerleri.map((i) => i.istasyonId)).toEqual([5, 6]);
    // 4604 D5: taslak üretim alanlarını okudu; boş da olsa gönderir (sunucu kayıtlı alanı bununla siler ya da yazar).
    expect([govde.isMerkeziYerleri, govde.istasyonAlanlari]).toEqual([[], []]);
  });

  it('düzenleyici: paletteki yerleşmemiş aktif makine plana eklenir ve kayıtta makine yeri olarak gider (ATL-37)', async () => {
    const cagrilar = sunucuKur(YAZAN);
    goster(<AtolyeHaritasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Bölümün yerleşimini düzenle' }));
    const duzen = await screen.findByRole('dialog', { name: 'Yerleşimi düzenle' });
    fireEvent.click(within(duzen).getByRole('button', { name: 'Ekle' }));
    fireEvent.click(await within(duzen).findByRole('button', { name: /M-31/ }));
    expect(within(duzen).queryByRole('button', { name: /M-32/ })).toBeNull();
    expect(within(duzen).getByRole('heading', { name: 'M-31' })).toBeTruthy();
    fireEvent.click(within(duzen).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Yerleşimi düzenle' })).toBeNull());
    const govde = cagrilar.find((c) => c.yontem === 'POST')?.govde as YerlesimGovdesi;
    expect(govde.makineYerleri?.map((m) => [m.makineId, m.genislik, m.derinlik])).toEqual([[31, 3.5, 2.6]]);
  });

  describe('alan üretici ölçüsünde (3408-3 c)', () => {
    // CNC-01'in tek makinesi DMF 360 (11 x 4,2 m); paletteki M-31 DMU 50 (3,44 x 2,735 m).
    const MODELLI = {
      ...YERLESIM,
      istasyonYerleri: YERLESIM.istasyonYerleri.map((i) => (i.istasyonId === 5 ? { ...i, makineler: i.makineler.map((m) => ({ ...m, modelTuru: 'm_dmgdmf360' })) } : i)),
      makineModelTurleri: { 31: 'm_dmgdmu50', 50: 'm_dmgdmf360' },
    } satisfies YerlesimCevabi;
    const BILDIRIM = /1 makinenin alanı üretici ölçüsüne büyütüldü/;
    const ac = async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Bölümün yerleşimini düzenle' }));
      return screen.findByRole('dialog', { name: 'Yerleşimi düzenle' });
    };
    const kaydedilen = async (cagrilar: Cagri[], duzen: HTMLElement) => {
      fireEvent.click(within(duzen).getByRole('button', { name: 'Kaydet' }));
      await waitFor(() => expect(cagrilar.some((c) => c.yol.endsWith('/yerlesim-kaydet'))).toBe(true));
      return cagrilar.find((c) => c.yol.endsWith('/yerlesim-kaydet'))?.govde as YerlesimGovdesi;
    };

    it('açılışta kısa alan büyür ve bildirilir; paletten eklenen makine üretici ölçüsünde gider', async () => {
      const cagrilar = sunucuKur(YAZAN, { bolumler: [MODELLI] });
      goster(<AtolyeHaritasi />);
      const duzen = await ac();
      expect(await screen.findByText(BILDIRIM)).toBeTruthy();
      fireEvent.click(within(duzen).getByRole('button', { name: 'Ekle' }));
      fireEvent.click(await within(duzen).findByRole('button', { name: /M-31/ }));
      const govde = await kaydedilen(cagrilar, duzen);
      expect(govde.istasyonYerleri.map((i) => [i.istasyonId, i.genislik, i.derinlik])).toEqual([[5, 11, 4.2], [6, 3, 2]]);
      expect(govde.makineYerleri?.map((m) => [m.makineId, m.genislik, m.derinlik])).toEqual([[31, 3.44, 2.735]]);
    });

    it('Geri al açılıştaki büyütmeyi geri alır; kayıtta kayıtlı ölçü gider', async () => {
      const cagrilar = sunucuKur(YAZAN, { bolumler: [MODELLI] });
      goster(<AtolyeHaritasi />);
      const duzen = await ac();
      fireEvent.click(within(duzen).getByRole('button', { name: 'Geri al' }));
      fireEvent.click(within(duzen).getByRole('button', { name: 'Ekle' }));
      fireEvent.click(await within(duzen).findByRole('button', { name: /M-31/ }));
      const govde = await kaydedilen(cagrilar, duzen);
      expect(govde.istasyonYerleri.map((i) => [i.istasyonId, i.genislik, i.derinlik])).toEqual([[5, 3, 2], [6, 3, 2]]);
    });

    it('yalnız kroki yazan kişide ve depo kipinde açılış ölçüsü değişmez, bildirim çıkmaz', async () => {
      sunucuKur({ ...OKUYAN, islemler: ['sayfa.atolye', 'atolye.kroki-yaz'] }, { bolumler: [MODELLI] });
      const { unmount } = goster(<AtolyeHaritasi />);
      const duzen = await ac();
      await act(async () => { await new Promise((r) => setTimeout(r, 40)); });
      expect(screen.queryByText(BILDIRIM)).toBeNull();
      expect((within(duzen).getByRole('button', { name: 'Geri al' }) as HTMLButtonElement).disabled).toBe(true);
      unmount();
      cleanup();
      // Harita eylemi olmayan kişi depo kipinde sayfanın yazımıyla yalnız raf düzenler.
      sunucuKur(OKUYAN, { bolumler: [MODELLI] });
      const depoYazimi = { rafKaydet: vi.fn(), kalemYaz: vi.fn(), kalemSil: vi.fn() };
      goster(<DepoPaneli salonIdler={null} depoYazimi={depoYazimi} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Raf ekle ve düzenle' }));
      const depo = await screen.findByRole('dialog', { name: 'Yerleşimi düzenle' });
      expect(screen.queryByText(BILDIRIM)).toBeNull();
      expect((within(depo).getByRole('button', { name: 'Geri al' }) as HTMLButtonElement).disabled).toBe(true);
    });
  });

  it('4604 D5: Ekle paletinde Üretim alanları; alanı olmayan kayıt seçilince kare aracı açılır, istasyon ayrı makine listesinde değildir', async () => {
    sunucuKur(YAZAN);
    goster(<AtolyeHaritasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Bölümün yerleşimini düzenle' }));
    const duzen = await screen.findByRole('dialog', { name: 'Yerleşimi düzenle' });
    fireEvent.click(within(duzen).getByRole('button', { name: 'Ekle' }));
    const grup = within(duzen).getByRole('region', { name: 'Üretim alanları' });
    // İstasyon artık makine gibi eklenmez; makine listesi yalnız makine kayıtlarıdır (kullanıcı 18.12 madde 5).
    expect(within(duzen).queryByRole('region', { name: 'Eklenecek makineler' })).toBeNull();
    expect(within(duzen).getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(expect.arrayContaining(['Üretim alanları', 'Makineler']));
    fireEvent.click(within(grup).getByRole('button', { name: 'İş merkezi alanı' }));
    expect(await within(grup).findByRole('button', { name: /ORN-TAL/ })).toBeTruthy();
    fireEvent.click(within(grup).getByRole('button', { name: 'İstasyon alanı' }));
    const liste = within(grup).getByRole('list', { name: 'İstasyon alanı: kayıt seçin' });
    // CNC-01 haritada; alanı olmayan MON-01 seçilebilir.
    expect(within(liste).queryByRole('button', { name: /CNC-01/ })).toBeNull();
    fireEvent.click(within(liste).getByRole('button', { name: /MON-01/ }));
    expect(await within(duzen).findByText('MON-01 · İstasyon alanı')).toBeTruthy();
  });

  it('adres ?suzgec=yerlesmemis&istasyon=9 yan listeyi "Yerleşmemiş makineler"de açar; makine modeliyle listelenir, verilen vurgulanır, seçince düzenleyici açılır (kart #1296)', async () => {
    const cagrilar = sunucuKur(YAZAN);
    goster(<AtolyeHaritasi />, '/atolye?suzgec=yerlesmemis&istasyon=9');
    const liste = await screen.findByRole('region', { name: 'Yerleşmemiş makineler' });
    await within(liste).findByText('MON-01');
    expect(within(liste).getByText(/taslak, yayınlanınca görünür/)).toBeTruthy();
    expect(within(liste).getByText('Çizim Merkezi modeli yok')).toBeTruthy();
    expect(within(liste).getByText('2 makine')).toBeTruthy();
    const yeni = within(liste).getByText('CNC-09').closest('button') as HTMLElement;
    expect(yeni.getAttribute('aria-current')).toBe('true');
    fireEvent.click(yeni);
    expect(await screen.findByRole('dialog', { name: 'Yerleşimi düzenle' })).toBeTruthy();
    expect(cagrilar.some((c) => c.yol === '/atolye/yerlesmemis-istasyonlar')).toBe(true);
  });

  it('süzgeç adreste yoksa yerleşmemiş makineler sorulmaz; düğmeyle açılır (kart #1296)', async () => {
    const cagrilar = sunucuKur(OKUYAN);
    goster(<AtolyeHaritasi />);
    await listeyiAc();
    await screen.findByRole('region', { name: 'Makineler' });
    expect(cagrilar.some((c) => c.yol === '/atolye/yerlesmemis-istasyonlar')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Yerleşmemiş makineler' }));
    const liste = await screen.findByRole('region', { name: 'Yerleşmemiş makineler' });
    await within(liste).findByText('MON-01');
    expect(within(liste).getByText(/yetkisi olan kişi/)).toBeTruthy();
  });

  it('düzenleyici: istasyonun Çizim Merkezi modeli seçilince hemen bağlanır; panelin gördüğü model beklenen olarak gider', async () => {
    const cagrilar = sunucuKur(YAZAN);
    goster(<AtolyeHaritasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Bölümün yerleşimini düzenle' }));
    const duzen = await screen.findByRole('dialog', { name: 'Yerleşimi düzenle' });
    const plan = within(duzen).getByRole('img', { name: 'Yerleşim planı (düzenleniyor)' });
    fireEvent.pointerDown(within(plan).getByText('CNC-01').closest('g') as Element);
    const secim = within(duzen).getByLabelText('Çizim Merkezi modeli') as HTMLSelectElement;
    expect(secim.value).toBe('40');
    await waitFor(() => expect(secim.disabled).toBe(false));
    fireEvent.change(secim, { target: { value: '41' } });
    await waitFor(() => expect(secim.value).toBe('41'));
    expect(cagrilar.find((c) => c.yol === '/atolye/istasyonlar/5/merkez-modeli-bagla')?.govde).toEqual({ belgeId: 41, beklenen: 40 });
    fireEvent.change(secim, { target: { value: '' } });
    await waitFor(() => expect(secim.value).toBe(''));
    expect(cagrilar.filter((c) => c.yol === '/atolye/istasyonlar/5/merkez-modeli-bagla').at(-1)?.govde).toEqual({ belgeId: null, beklenen: 41 });
    // Seçim yerleşim kaydına girmez.
    expect(cagrilar.some((c) => c.yol.endsWith('/yerlesim-kaydet'))).toBe(false);
  });

  it('düzenleyici: geçiş türüyle eklenir, türü ve duvarı değişir, kayıtta gövdeye gider', async () => {
    const cagrilar = sunucuKur(YAZAN);
    goster(<AtolyeHaritasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Bölümün yerleşimini düzenle' }));
    const duzen = await screen.findByRole('dialog', { name: 'Yerleşimi düzenle' });
    fireEvent.click(within(duzen).getByRole('button', { name: 'Ekle' }));
    fireEvent.click(within(duzen).getByRole('button', { name: 'Kapı' }));
    expect(within(duzen).getByRole('heading', { name: 'Kapı' })).toBeTruthy();
    fireEvent.change(within(duzen).getByLabelText('Tür'), { target: { value: 'yangin_kapisi' } });
    fireEvent.change(within(duzen).getByLabelText('Duvar'), { target: { value: 'sol' } });
    fireEvent.change(within(duzen).getByLabelText('Duvar ortasından kayma (m)'), { target: { value: '2' } });
    expect(within(duzen).getByRole('heading', { name: 'Yangın kapısı' })).toBeTruthy();
    fireEvent.click(within(duzen).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Yerleşimi düzenle' })).toBeNull());
    const govde = cagrilar.find((c) => c.yontem === 'POST')?.govde as YerlesimGovdesi;
    expect(govde.gecisler).toEqual([{ tur: 'yangin_kapisi', kenar: 'sol', ofset: 2, genislik: 1 }]);
  });

  it('düzenleyici: kroki paneli açılır; kroki yokken PDF seçilir, ölç aracı açılıp Escape ile bırakılır', async () => {
    const cagrilar = sunucuKur(YAZAN);
    goster(<AtolyeHaritasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Bölümün yerleşimini düzenle' }));
    const duzen = await screen.findByRole('dialog', { name: 'Yerleşimi düzenle' });
    fireEvent.click(within(duzen).getByRole('button', { name: 'Kroki' }));
    const panel = within(duzen).getByRole('complementary', { name: 'Kroki' });
    expect(await within(panel).findByRole('button', { name: 'PDF kroki seç' })).toBeTruthy();
    expect(within(panel).getByLabelText('Kroki PDF dosyası')).toBeTruthy();
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/atolye/salonlar/1/kroki')).toBe(true));
    fireEvent.click(within(duzen).getByRole('button', { name: 'Ölç' }));
    expect(within(duzen).getByRole('status').textContent).toMatch(/iki noktaya/);
    fireEvent.keyDown(duzen, { key: 'Escape' });
    expect(within(duzen).queryByRole('status')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Yerleşimi düzenle' })).toBeTruthy();
  });

  it('4963: reddedilen kayıt düzeltilip kaydedilince "kural ihlali" bildirimi kalkar', async () => {
    const ek: Ek = { kayit: { durum: 422, govde: { kod: 'GECERSIZ', mesaj: 'x', ayrinti: { ihlaller: [{ kural: 'ATL-46', mesaj: 'tam üst üste', ogeler: ['istasyon:5', 'istasyon:6'] }] } } } };
    sunucuKur(YAZAN, ek);
    goster(<AtolyeHaritasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Bölümün yerleşimini düzenle' }));
    const duzen = await screen.findByRole('dialog', { name: 'Yerleşimi düzenle' });
    fireEvent.click(within(duzen).getByRole('button', { name: 'Ekle' }));
    fireEvent.click(within(duzen).getByRole('button', { name: 'Bölge' }));
    fireEvent.click(within(duzen).getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText('1 kural ihlali; işaretli öğeleri düzeltin.')).toBeTruthy();
    delete ek.kayit;
    fireEvent.click(within(duzen).getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText('Yerleşim kaydedildi.')).toBeTruthy();
    expect(screen.queryByText('1 kural ihlali; işaretli öğeleri düzeltin.')).toBeNull();
  });

  it('4963: binişen istasyon uyarısı kayıttan sonra uyarı renginde görünür ve okunacak kadar kalır', async () => {
    const mesaj = 'CNC-01 ve CNC-02 istasyon alanları üst üste biniyor.';
    sunucuKur(YAZAN, { kayit: { durum: 200, govde: {
      ...YERLESIM, salon: { ...YERLESIM.salon, surum: 4 }, uyarilar: [{ kural: 'ATL-45', mesaj, ogeler: ['istasyon:5', 'istasyon:6'] }], koduDegisenler: [],
    } satisfies KayitCevabi } });
    goster(<AtolyeHaritasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Bölümün yerleşimini düzenle' }));
    const duzen = await screen.findByRole('dialog', { name: 'Yerleşimi düzenle' });
    fireEvent.click(within(duzen).getByRole('button', { name: 'Ekle' }));
    fireEvent.click(within(duzen).getByRole('button', { name: 'Bölge' }));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      fireEvent.click(within(duzen).getByRole('button', { name: 'Kaydet' }));
      const uyari = await screen.findByText(new RegExp(mesaj));
      expect(uyari.closest('.tc-bildirim')?.classList.contains('tc-bildirim-uyari')).toBe(true);
      await act(() => vi.advanceTimersByTimeAsync(6000));
      expect(screen.queryByText('Yerleşim kaydedildi.')).toBeNull();
      expect(screen.getByText(new RegExp(mesaj))).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('düzenleyici: kural ihlali (422) listelenir ve öğe işaretlenir; sürüm çakışması (409) kimin kaydettiğini söyler', async () => {
    sunucuKur(YAZAN, {
      kayit: { durum: 422, govde: { kod: 'GECERSIZ', mesaj: 'Yerleşim kaydedilemedi.', ayrinti: { ihlaller: [{ kural: 'ATL-07', mesaj: 'CNC-01 ile Raf R1 çakışıyor.', ogeler: ['istasyon:5', 'raf:0'] }] } } },
    });
    goster(<AtolyeHaritasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Bölümün yerleşimini düzenle' }));
    const duzen = await screen.findByRole('dialog', { name: 'Yerleşimi düzenle' });
    fireEvent.click(within(duzen).getByRole('button', { name: 'Ekle' }));
    fireEvent.click(within(duzen).getByRole('button', { name: 'Bölge' }));
    fireEvent.click(within(duzen).getByRole('button', { name: 'Kaydet' }));
    const liste = await within(duzen).findByRole('alert');
    expect(within(liste).getByText(/ATL-07/)).toBeTruthy();
    expect(duzen.querySelectorAll('.tc-plan-hatali')).toHaveLength(2);

    cleanup();
    sunucuKur(YAZAN, {
      kayit: { durum: 409, govde: { kod: 'CAKISMA', mesaj: 'Yerleşimi başkası kaydetti.', ayrinti: { guncelSurum: 4, kaydeden: { id: 9, ad: 'Deneme Planlamacı' }, kaydedildi: '2026-10-07T09:30:00Z' } } },
    });
    goster(<AtolyeHaritasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Bölümün yerleşimini düzenle' }));
    const ikinci = await screen.findByRole('dialog', { name: 'Yerleşimi düzenle' });
    fireEvent.click(within(ikinci).getByRole('button', { name: 'Ekle' }));
    fireEvent.click(within(ikinci).getByRole('button', { name: 'Bölge' }));
    fireEvent.click(within(ikinci).getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText(/Deneme Planlamacı yerleşimi/)).toBeTruthy();
  });

  it('düzenleyicide Escape: araç seçiliyken önce aracı bırakır; değişiklik varsa onay sorar, yoksa kapanır', async () => {
    sunucuKur(YAZAN);
    goster(<AtolyeHaritasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Bölümün yerleşimini düzenle' }));
    const duzen = await screen.findByRole('dialog', { name: 'Yerleşimi düzenle' });
    fireEvent.click(within(duzen).getByRole('button', { name: 'Ölç' }));
    expect(within(duzen).getByText(/Ölçmek için iki noktaya tıklayın/)).toBeTruthy();
    fireEvent.keyDown(duzen, { key: 'Escape' });
    expect(within(duzen).queryByText(/Ölçmek için iki noktaya tıklayın/)).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Yerleşimi düzenle' })).toBeTruthy();

    fireEvent.click(within(duzen).getByRole('button', { name: 'Ekle' }));
    fireEvent.click(within(duzen).getByRole('button', { name: 'Bölge' }));
    fireEvent.keyDown(duzen, { key: 'Escape' });
    expect(await screen.findByRole('dialog', { name: 'Değişiklikler kaydedilmedi' })).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Yerleşimi düzenle' })).toBeTruthy();

    cleanup();
    sunucuKur(YAZAN);
    goster(<AtolyeHaritasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Bölümün yerleşimini düzenle' }));
    const temiz = await screen.findByRole('dialog', { name: 'Yerleşimi düzenle' });
    fireEvent.keyDown(temiz, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Yerleşimi düzenle' })).toBeNull();
  });
});
