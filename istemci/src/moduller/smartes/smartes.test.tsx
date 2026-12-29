import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import { MemoryRouter } from 'react-router-dom';
import type {
  SmartesNumaraOnizlemesiCevabi,
  DurumCevabi, EslemelerCevabi, FireHareketleriCevabi, GelenAdlarCevabi, GelenlerCevabi, GidenEmirleriCevabi, HamKayitCevabi, HesaplarCevabi,
  IsEmriDurumlariCevabi, OnerileriOnaylaCevabi,
} from '#paylasilan/sozlesme/smartes.ts';
import type { SmartesEskiAcikCevabi } from '#paylasilan/sozlesme/smartes-eski-acik.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { BaglantiDurumu } from './BaglantiDurumu.tsx';
import { Eslemeler } from './Eslemeler.tsx';
import { Hesaplar } from './Hesaplar.tsx';
import { BAGLANAMAMA, BAGLANAMAYAN_NOTU, BAGLANMADI, FireHareketleri, Giden, UretimSayilari, baglanamayanBasligi } from './Listeler.tsx';
import { SmartesAyarlari, ayarEkranlari } from './ayar-ekranlari.tsx';

const YONETICI: Kullanici = { id: 1, ad: 'Deneme Yönetici', islemler: ['sayfa.smartes', 'smartes.esleme-yaz', 'ayarlar.yaz'] };
const IZLEYICI: Kullanici = { id: 2, ad: 'Deneme İzleyici', islemler: ['sayfa.smartes'] };

const SAYILAR: DurumCevabi['sayilar'] = {
  isEmriDurumu: 12, durus: 3, alarm: 0, gidenGonderilen: 4, gidenHatali: 0,
};

const ESLEMELER: EslemelerCevabi = {
  tur: 'istasyon',
  satirlar: [
    { tmiId: 1, tmiKod: 'IST-01', tmiAd: 'Deneme torna', aktif: true, smartesKod: 'S-01', surum: 2, oneri: null, acikIsEmri: null, altIstasyonlar: null, miras: null },
    { tmiId: 2, tmiKod: 'IST-02', tmiAd: 'Deneme freze', aktif: false, smartesKod: null, surum: null, oneri: null, acikIsEmri: null, altIstasyonlar: null, miras: null },
  ],
  smartesListesi: null,
};

// SmartES listesi okunmuş: karşılık listeden seçilir, adı tutan kayıt öneriyle gelir.
const ONERILI: EslemelerCevabi = {
  tur: 'istasyon',
  satirlar: [
    { tmiId: 1, tmiKod: 'IST-01', tmiAd: 'Deneme torna', aktif: true, smartesKod: 'S-01', surum: 2, oneri: null, acikIsEmri: null, altIstasyonlar: null, miras: null },
    { tmiId: 2, tmiKod: 'IST-02', tmiAd: 'Deneme freze', aktif: true, smartesKod: null, surum: null, oneri: { kod: 'S-02', ad: 'Deneme freze', gerekce: 'ayni-ad' }, acikIsEmri: null, altIstasyonlar: null, miras: null },
    { tmiId: 3, tmiKod: 'IST-03', tmiAd: 'Deneme taşlama', aktif: true, smartesKod: null, surum: null, oneri: { kod: 'IST-03', ad: 'Taşlama', gerekce: 'ayni-kod' }, acikIsEmri: null, altIstasyonlar: null, miras: null },
    { tmiId: 4, tmiKod: 'IST-04', tmiAd: 'Deneme montaj', aktif: true, smartesKod: null, surum: null, oneri: null, acikIsEmri: null, altIstasyonlar: null, miras: null },
  ],
  smartesListesi: [{ kod: 'S-01', ad: 'Torna' }, { kod: 'S-02', ad: 'Deneme freze' }, { kod: 'IST-03', ad: 'Taşlama' }, { kod: 'S-09', ad: null }],
};

const FIRE_ADLARI: GelenAdlarCevabi = {
  tur: 'fire', sonOkuma: '2026-11-13T08:00:00.000Z', sonHata: null, islemeBagli: false,
  satirlar: [
    { anahtar: 'id:7', smartesId: '7', ad: 'Deneme ölçü dışı', grup: 'Deneme grup', operatorKaynakli: true, rework: null, durum: 'eslenmedi', neden: null, sonuc: null,
      bekleyen: 3, oneri: { id: 11, kod: 'H-01', ad: 'Ölçü dışı' }, ilkBekleyen: '2026-11-12T08:00:00.000Z', surum: null },
    { anahtar: 'id:8', smartesId: '8', ad: 'Deneme çapak', grup: null, operatorKaynakli: null, rework: null, durum: 'yok', neden: { id: 12, kod: 'H-06', ad: 'Çapak' }, sonuc: 'hurda',
      bekleyen: 0, oneri: null, ilkBekleyen: null, surum: 4 },
  ],
  nedenler: [{ id: 11, kod: 'H-01', ad: 'Ölçü dışı' }, { id: 12, kod: 'H-06', ad: 'Çapak' }],
};

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Cagri { yol: string; yontem: string; govde: unknown; kimlik?: string }

function sunucuKur(kullanici: Kullanici, ozel: (yol: string, yontem: string) => Response | null = () => null) {
  const cagrilar: Cagri[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    const kimlik = (secenek?.headers as Record<string, string> | undefined)?.['istek-kimligi'];
    cagrilar.push({ yol, yontem, govde: typeof secenek?.body === 'string' ? JSON.parse(secenek.body) : undefined, ...(kimlik === undefined ? {} : { kimlik }) });
    const o = ozel(yol, yontem);
    if (o) return o;
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yol === '/smartes/numara-duzeltme') return json(200, { hazir: true, ileti: null, adimlar: [] } satisfies SmartesNumaraOnizlemesiCevabi);
    if (yol === '/smartes/eski-acik') return json(200, { toplam: 0, calismaOkumasi: null, satirlar: [] } satisfies SmartesEskiAcikCevabi);
    if (yol.startsWith('/smartes/eslemeler?tur=istasyon')) return json(200, ESLEMELER);
    if (yol.startsWith('/smartes/eslemeler?tur=')) return json(200, { tur: yol.split('=')[1], satirlar: [], smartesListesi: null });
    if (yol === '/smartes/gelen-adlar?tur=fire') return json(200, FIRE_ADLARI);
    if (yol.endsWith('/onerileri-onayla')) return json(200, { yazilan: 1, atlanan: 0 } satisfies OnerileriOnaylaCevabi);
    if (yol === '/smartes/gelen-adlar/esle' || yol === '/smartes/gelen-adlar/kaldir') return json(200, FIRE_ADLARI);
    if (yol === '/smartes/eslemeler/ata') return json(200, { tmiId: 2, smartesKod: 'S-02', surum: 1 });
    if (yol === '/smartes/eslemeler/kaldir') return json(200, { tmiId: 1, smartesKod: null, surum: null });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  return cagrilar;
}

const istemciler: QueryClient[] = [];
function ac(ekran: ReactNode) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemciler.push(istemci);
  render(<QueryClientProvider client={istemci}><BildirimSaglayici>{ekran}</BildirimSaglayici></QueryClientProvider>);
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('SmartES bağlantı durumu', () => {
  it('kapalı bağlantıda nasıl açılacağını söyler; sayılar ve okuma hatası görünür', async () => {
    sunucuKur(YONETICI, (yol) => (yol === '/smartes/durum'
      ? json(200, {
        baglanti: 'kapali', sayilar: SAYILAR,
        okumalar: [{ kaynak: 'durus', sonBitis: null, sonDeneme: '2026-01-05T08:00:00.000Z', sonSonuc: 'hata', sonHata: 'SmartES yanıt vermedi.', okunan: null, kimliksiz: null }],
      } satisfies DurumCevabi)
      : null));
    ac(<MemoryRouter><BaglantiDurumu /></MemoryRouter>);
    expect(await screen.findByText('Kapalı')).toBeTruthy();
    expect(screen.getByText(/SmartES bağlantısı” anahtarıyla açılır/)).toBeTruthy();
    expect(screen.getByText('12')).toBeTruthy();
    expect(screen.getByText('SmartES yanıt vermedi.')).toBeTruthy();
  });

  it('anahtar açık ama adres yoksa kurulum belgesini gösterir', async () => {
    sunucuKur(YONETICI, (yol) => (yol === '/smartes/durum'
      ? json(200, { baglanti: 'ortam-degiskeni-yok', sayilar: SAYILAR, okumalar: [] } satisfies DurumCevabi)
      : null));
    ac(<MemoryRouter><BaglantiDurumu /></MemoryRouter>);
    expect(await screen.findByText('Adres yok')).toBeTruthy();
    expect(screen.getByText(/TMIV2_SMARTES_ADRESI/)).toBeTruthy();
    expect(screen.getByText('Henüz okuma yapılmadı.')).toBeTruthy();
  });
  it('(ret) Sistem Ayarları\'nı göremeyen role açamayacağı anahtar gösterilmez; yöneticiye başvurması söylenir', async () => {
    sunucuKur(IZLEYICI, (yol) => (yol === '/smartes/durum'
      ? json(200, { baglanti: 'kapali', sayilar: SAYILAR, okumalar: [] } satisfies DurumCevabi)
      : null));
    ac(<MemoryRouter><BaglantiDurumu /></MemoryRouter>);
    expect(await screen.findByText(/yöneticiye başvurun/)).toBeTruthy();
    expect(screen.queryByText(/Sistem Ayarları/)).toBeNull();
  });

  it('SmartES’ten gelen bilgiler tek tabloda: okunan bilgi listesine bağlanır, okunmayan bağlantısız ve sayısızdır', async () => {
    const kalemler: GelenlerCevabi['kalemler'] = [
      { anahtar: 'durus', baslik: 'Duruşlar', durum: 'okunuyor', sonOkuma: '2026-11-13T08:00:00.000Z', sayi: 41, kullanim: 'Yalnız gösterilir', yol: '/smartes/duruslar' },
      { anahtar: 'fire', baslik: 'Fire kayıtları', durum: 'kapali', sonOkuma: null, sayi: 0, kullanim: 'Yalnız gösterilir', yol: '/smartes/fire' },
      { anahtar: 'oee', baslik: 'OEE raporu', durum: 'okunmuyor', sonOkuma: null, sayi: null, kullanim: 'Henüz okunmuyor', yol: null },
    ];
    sunucuKur(IZLEYICI, (yol) => {
      if (yol === '/smartes/durum') return json(200, { baglanti: 'acik', sayilar: SAYILAR, okumalar: [] } satisfies DurumCevabi);
      return yol === '/smartes/gelenler' ? json(200, { kalemler } satisfies GelenlerCevabi) : null;
    });
    ac(<MemoryRouter><BaglantiDurumu /></MemoryRouter>);
    const tablo = await screen.findByRole('table', { name: 'SmartES’ten gelen bilgiler' });
    expect(within(tablo).getByRole('link', { name: 'Duruşlar' }).getAttribute('href')).toBe('/smartes/duruslar');
    expect(within(tablo).getByText('41')).toBeTruthy();
    expect(within(tablo).getByText('Okunuyor')).toBeTruthy();
    expect(within(tablo).getByText('Okuması kapalı')).toBeTruthy();
    expect(within(tablo).getByText('Okunmuyor')).toBeTruthy();
    expect(within(tablo).queryByRole('link', { name: 'OEE raporu' })).toBeNull();
  });
});

describe('4599: Aynayı baştan oku', () => {
  const durumAcik = (yol: string, yontem: string) => {
    if (yol === '/smartes/durum') return json(200, { baglanti: 'acik', sayilar: SAYILAR, okumalar: [] } satisfies DurumCevabi);
    if (yol.startsWith('/smartes/eksik-emirler')) return json(200, { durum: 'acik', toplam: 3, yokSayilan: 0, kumeler: [], sayfa: 1, sayfaBoyu: 100, gruplar: [] });
    if (yol === '/smartes/yonetim/ayna/bastan-oku' && yontem === 'POST') return json(200, { sonuc: 'tamam', ileti: 'İş emri aynası baştan okunacak.' });
    return null;
  };
  it('Sistem Ayarları yazma yetkisiyle görünür; onay penceresi Vazgeç ile istek atmaz, onayla baştan okuma ucunu çağırır', async () => {
    const cagrilar = sunucuKur(YONETICI, durumAcik);
    ac(<MemoryRouter><BaglantiDurumu /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Aynayı baştan oku' }));
    const pencere = await screen.findByRole('dialog', { name: 'Aynayı baştan oku' });
    expect(within(pencere).getByText(/SmartES’e yalnız okuma gider/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(cagrilar.some((c) => c.yol === '/smartes/yonetim/ayna/bastan-oku')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Aynayı baştan oku' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Baştan oku' }));
    expect(await screen.findByText('İş emri aynası baştan okunacak.')).toBeTruthy();
    expect(cagrilar.filter((c) => c.yol === '/smartes/yonetim/ayna/bastan-oku' && c.yontem === 'POST')).toHaveLength(1);
  });
  it('(ret) yetkisiz kullanıcı ya da senkron kapalıyken düğme görünmez', async () => {
    sunucuKur(IZLEYICI, durumAcik);
    ac(<MemoryRouter><BaglantiDurumu /></MemoryRouter>);
    expect(await screen.findByText('CORE’a alınamayan SmartES emri')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Aynayı baştan oku' })).toBeNull();
    cleanup();
    sunucuKur(YONETICI, (yol, yontem) => (yol.startsWith('/smartes/eksik-emirler')
      ? json(200, { durum: 'kapali', toplam: 0, yokSayilan: 0, kumeler: [], sayfa: 1, sayfaBoyu: 100, gruplar: [] }) : durumAcik(yol, yontem)));
    ac(<MemoryRouter><BaglantiDurumu /></MemoryRouter>);
    expect(await screen.findByText('Okunan üretim kaydı')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Aynayı baştan oku' })).toBeNull();
  });
  it('(ret) bağlantı kapalıyken (uç 409 verirdi) düğme görünmez', async () => {
    sunucuKur(YONETICI, (yol, yontem) => (yol === '/smartes/durum'
      ? json(200, { baglanti: 'kapali', sayilar: SAYILAR, okumalar: [] } satisfies DurumCevabi) : durumAcik(yol, yontem)));
    ac(<MemoryRouter><BaglantiDurumu /></MemoryRouter>);
    expect(await screen.findByText('CORE’a alınamayan SmartES emri')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Aynayı baştan oku' })).toBeNull();
  });
});

describe('SmartES kod eşlemeleri', () => {
  it('3655: iş merkezi sekmesi vardır; operasyon tipinde karşılık "önek" olarak anılır ve değişimin açık emirleri etkileyeceği yazılır', async () => {
    sunucuKur(YONETICI, (yol) => (yol.startsWith('/smartes/eslemeler?tur=operasyon-tipi')
      ? json(200, { tur: 'operasyon-tipi', satirlar: [{ tmiId: 5, tmiKod: 'TRN', tmiAd: 'Tornalama', aktif: true, smartesKod: null, surum: null, oneri: null, acikIsEmri: 3, altIstasyonlar: null, miras: null }], smartesListesi: null })
      : null));
    ac(<Eslemeler />);
    expect(await screen.findByRole('tab', { name: 'İş merkezi' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Operasyon tipi' }));
    expect(await screen.findByText('SmartES öneki')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Eşle' }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).queryByText(/açık iş emrinin SmartES operasyon kodu değişir/)).toBeNull();
    fireEvent.change(within(pencere).getByLabelText(/SmartES öneki/), { target: { value: 'TRN' } });
    expect(within(pencere).getByText(/3 açık iş emrinin SmartES operasyon kodu değişir/)).toBeTruthy();
  });

  it('yazma işlemi olmayan listeyi görür, düzenleme düğmesi görmez', async () => {
    sunucuKur(IZLEYICI);
    ac(<Eslemeler />);
    expect(await screen.findByText('Deneme torna')).toBeTruthy();
    expect(screen.getByText('S-01')).toBeTruthy();
    expect(screen.getByText('Pasif')).toBeTruthy();
    expect(screen.getByText('1 / 2 eşli')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Eşle|Değiştir/ })).toBeNull();
  });

  it('yönetici eşlenmemiş kayda kod verir: gövde null sürümle ve kırpılmamış kodla gider, sunucu kırpar', async () => {
    const cagrilar = sunucuKur(YONETICI);
    ac(<Eslemeler />);
    fireEvent.click(await screen.findByRole('button', { name: 'Eşle' }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).queryByRole('button', { name: 'Eşlemeyi kaldır' })).toBeNull();
    fireEvent.change(within(pencere).getByLabelText(/SmartES kodu/), { target: { value: 'S-02' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(cagrilar.find((c) => c.yontem === 'POST')).toEqual({
      yol: '/smartes/eslemeler/ata', yontem: 'POST', govde: { tur: 'istasyon', tmiId: 2, smartesKod: 'S-02', surum: null },
    });
  });

  it('çakışan kodda sunucunun iletisi pencerede kalır', async () => {
    sunucuKur(YONETICI, (yol) => (yol === '/smartes/eslemeler/ata'
      ? json(409, { kod: 'CAKISMA', mesaj: 'Bu SmartES kodu başka kayda verilmiş.' } satisfies HataGovdesi)
      : null));
    ac(<Eslemeler />);
    fireEvent.click(await screen.findByRole('button', { name: 'Değiştir' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect(await within(pencere).findByRole('alert')).toBeTruthy();
    expect(within(pencere).getByText('Bu SmartES kodu başka kayda verilmiş.')).toBeTruthy();
  });

  it('eşlemeyi kaldırma onay ister: Vazgeç istek atmaz, onayla kaldırma ucu çağrılır', async () => {
    const cagrilar = sunucuKur(YONETICI);
    ac(<Eslemeler />);
    fireEvent.click(await screen.findByRole('button', { name: 'Değiştir' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Eşlemeyi kaldır' }));
    expect(within(pencere).getByText(/“S-01” eşlemesi kaldırılsın mı/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Eşlemeyi kaldır' }));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Evet, kaldır' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(cagrilar.filter((c) => c.yontem === 'POST')).toEqual([
      { yol: '/smartes/eslemeler/kaldir', yontem: 'POST', govde: { tur: 'istasyon', tmiId: 1, surum: 2 } },
    ]);
  });

  it('tür sekmesi değişince o türün listesi istenir', async () => {
    const cagrilar = sunucuKur(YONETICI);
    ac(<Eslemeler />);
    await screen.findByText('Deneme torna');
    fireEvent.click(screen.getByRole('tab', { name: 'Makine' }));
    expect(await screen.findByText('Bu türde CORE kaydı yok.')).toBeTruthy();
    expect(cagrilar.some((c) => c.yol === '/smartes/eslemeler?tur=makine')).toBe(true);
  });

  it('SmartES listesi okunmuşsa karşılık listeden seçilir; istasyonda başka kayda verilmiş kod da seçilebilir (atölyenin tek istasyonu)', async () => {
    const cagrilar = sunucuKur(YONETICI, (yol) => (yol === '/smartes/eslemeler?tur=istasyon' ? json(200, ONERILI) : null));
    ac(<Eslemeler />);
    const dugmeler = await screen.findAllByRole('button', { name: 'Eşle' });
    fireEvent.click(dugmeler[2] as HTMLElement);
    const pencere = await screen.findByRole('dialog');
    const secim = within(pencere).getByLabelText(/SmartES’teki karşılığı/) as HTMLSelectElement;
    expect([...secim.options].map((o) => o.value)).toEqual(['', 'S-01', 'S-02', 'IST-03', 'S-09']);
    fireEvent.change(secim, { target: { value: 'S-09' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(cagrilar.find((c) => c.yontem === 'POST')?.govde).toEqual({ tur: 'istasyon', tmiId: 4, smartesKod: 'S-09', surum: null });
  });

  it('öneri onaysız yazılmaz: Kabul tek satırı, toplu eşleme yazılacakları gösterip onaydan sonra hepsini gönderir', async () => {
    const cagrilar = sunucuKur(YONETICI, (yol) => (yol === '/smartes/eslemeler?tur=istasyon' ? json(200, ONERILI) : null));
    ac(<Eslemeler />);
    expect(await screen.findByText(/2 kayıt için SmartES’te aynı ya da benzer adlı karşılık bulundu/)).toBeTruthy();
    expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);
    fireEvent.click(screen.getAllByRole('button', { name: 'Kabul' })[0] as HTMLElement);
    await waitFor(() => { expect(cagrilar.filter((c) => c.yontem === 'POST')).toHaveLength(1); });
    expect(cagrilar.find((c) => c.yontem === 'POST')).toEqual({
      yol: '/smartes/eslemeler/onerileri-onayla', yontem: 'POST', govde: { tur: 'istasyon', satirlar: [{ tmiId: 2, smartesKod: 'S-02' }] },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Önerilerin hepsini eşle (2)' }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText(/iş emirleri SmartES’e gönderilmeye başlar/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(cagrilar.filter((c) => c.yontem === 'POST')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Önerilerin hepsini eşle (2)' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '2 eşlemeyi kaydet' }));
    await waitFor(() => { expect(cagrilar.filter((c) => c.yontem === 'POST')).toHaveLength(2); });
    expect(cagrilar.filter((c) => c.yontem === 'POST')[1]?.govde).toEqual({
      tur: 'istasyon', satirlar: [{ tmiId: 2, smartesKod: 'S-02' }, { tmiId: 3, smartesKod: 'IST-03' }],
    });
  });

  it('(ret) yazma işlemi olmayan öneriyi görür ama Kabul ve toplu eşleme düğmesi görmez', async () => {
    sunucuKur(IZLEYICI, (yol) => (yol === '/smartes/eslemeler?tur=istasyon' ? json(200, ONERILI) : null));
    ac(<Eslemeler />);
    expect((await screen.findAllByText('Öneri')).length).toBe(2);
    expect(screen.queryByRole('button', { name: /Kabul|Önerilerin hepsini eşle/ })).toBeNull();
  });
});

describe('SmartES fire ve duruş adı eşlemesi', () => {
  const fireSekmesi = async () => {
    ac(<Eslemeler />);
    await screen.findByText('Deneme torna');
    fireEvent.click(screen.getByRole('tab', { name: 'Fire' }));
    await screen.findByText('Deneme ölçü dışı');
  };

  it('bekleyen kayıt, SmartES’te artık olmayan ad ve işlemenin açık olmadığı görünür; izleyici düğme görmez', async () => {
    sunucuKur(IZLEYICI);
    await fireSekmesi();
    expect(screen.getByText('3 kayıt bekliyor')).toBeTruthy();
    expect(screen.getByText('SmartES’te artık yok')).toBeTruthy();
    expect(screen.getByText(/1 SmartES adı değişti ya da eklendi/)).toBeTruthy();
    expect(screen.getByText(/işlenmesi henüz açık değil/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Eşle|Kabul|Kaldır|Şimdi oku/ })).toBeNull();
  });

  it('eşleme önerilen nedenle ve "Hatalı" seçili açılır; kaydedince ad anahtarıyla gider', async () => {
    const cagrilar = sunucuKur(YONETICI);
    await fireSekmesi();
    fireEvent.click(screen.getByRole('button', { name: 'Eşle' }));
    const pencere = await screen.findByRole('dialog');
    expect((within(pencere).getByLabelText(/hurda nedeni/) as HTMLSelectElement).value).toBe('11');
    expect((within(pencere).getByLabelText('Bu adla gelen fire ne olsun') as HTMLSelectElement).value).toBe('hatali');
    expect(within(pencere).getByText(/Bu adla 3 kayıt bekliyor/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(cagrilar.find((c) => c.yontem === 'POST')).toEqual({
      yol: '/smartes/gelen-adlar/esle', yontem: 'POST', govde: { tur: 'fire', anahtar: 'id:7', nedenId: 11, sonuc: 'hatali', surum: null },
    });
  });

  it('SmartES’te artık olmayan adın eşlemesi sürümüyle kaldırılır; "Şimdi oku" listeleri yeniden okutur', async () => {
    const cagrilar = sunucuKur(YONETICI, (yol) => (yol === '/smartes/listeler/oku' ? json(200, { okunan: ['fire'], hatali: [] }) : null));
    await fireSekmesi();
    fireEvent.click(screen.getByRole('button', { name: 'Kaldır' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yol === '/smartes/gelen-adlar/kaldir')).toBe(true); });
    expect(cagrilar.find((c) => c.yol === '/smartes/gelen-adlar/kaldir')?.govde).toEqual({ tur: 'fire', anahtar: 'id:8', surum: 4 });
    fireEvent.click(screen.getByRole('button', { name: 'Şimdi oku' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yol === '/smartes/listeler/oku' && c.yontem === 'GET')).toBe(true); });
  });
});

describe('SmartES listeleri', () => {
  it('üretim sayılarında veri yoksa sıfır değil boşluk işareti; SmartES işareti sütunu yoktur', async () => {
    sunucuKur(IZLEYICI, (yol) => (yol.startsWith('/smartes/is-emri-durumlari')
      ? json(200, {
        toplam: 1, sayfa: 1, sayfaBoyu: 50, sayimIslenisi: 'ORN işleniş cümlesi.',
        satirlar: [{
          smartesId: 9, isEmriNo: 'E-1-10', erpId: '1', istasyonKodu: null, operasyonKodu: '10', makineKodu: 'M-1', stokNo: null,
          saglam: 5, red: null, makineSaglam: null, makineRed: null, baslangic: null, bitis: null,
          sonOkuma: '2026-01-05T08:00:00.000Z',
        }, {
          smartesId: 10, isEmriNo: 'E-2-10', erpId: '2', istasyonKodu: null, operasyonKodu: '10', makineKodu: 'M-1', stokNo: null,
          saglam: 7, red: null, makineSaglam: null, makineRed: null, baslangic: null, bitis: null,
          sonOkuma: '2026-01-05T08:00:00.000Z', onay: 'bekliyor',
        }],
      } satisfies IsEmriDurumlariCevabi)
      : null));
    ac(<UretimSayilari />);
    expect(await screen.findByText('E-1-10')).toBeTruthy();
    expect(screen.getByText('5')).toBeTruthy();
    expect(screen.queryByText('0')).toBeNull();
    expect(screen.queryByText('SmartES işareti')).toBeNull();
    // 4969: sayımın nasıl yazıldığını sunucu bugünkü ayarla söyler, ekran kendi cümlesini kurmaz.
    expect(screen.getByText(/gerçekleşenleri\. ORN işleniş cümlesi\. Terminalden sayılan/)).toBeTruthy();
    // Onaya girmemiş satır "Aktarılmaz", girmiş satır onay durumuyla görünür.
    expect(within(screen.getByText('E-1-10').closest('tr')!).getByText('Aktarılmaz')).toBeTruthy();
    expect(within(screen.getByText('E-2-10').closest('tr')!).getByText('Onay bekliyor')).toBeTruthy();
  });

  it('4622 D2: adıma bağlanamayan satır rozet ve nedenle; üstte bütün listedeki sayı; sayı sıfırsa bant yok', async () => {
    const satir = (id: number, no: string, baglanamadi: IsEmriDurumlariCevabi['satirlar'][number]['baglanamadi']) => ({
      smartesId: id, isEmriNo: no, erpId: null, istasyonKodu: null, operasyonKodu: 'ORN30', makineKodu: 'ORN-M-1', stokNo: null,
      saglam: 5, red: null, makineSaglam: null, makineRed: null, baslangic: null, bitis: null, sonOkuma: '2026-01-05T08:00:00.000Z', onay: null, baglanamadi,
    });
    sunucuKur(IZLEYICI, (yol) => (yol.startsWith('/smartes/is-emri-durumlari')
      ? json(200, { toplam: 3, sayfa: 1, sayfaBoyu: 50, baglanamayan: 7, satirlar: [satir(1, 'ORN-E-1', 'kod-yok'), satir(2, 'ORN-E-2', 'kod-tutmuyor'), satir(3, 'ORN-E-3', null)] } satisfies IsEmriDurumlariCevabi)
      : null));
    ac(<UretimSayilari />);
    expect(await screen.findByText(baglanamayanBasligi(7))).toBeTruthy();
    expect(screen.getByText(BAGLANAMAYAN_NOTU)).toBeTruthy();
    const e1 = within(screen.getByText('ORN-E-1').closest('tr')!);
    expect(e1.getByText(BAGLANMADI)).toBeTruthy();
    expect(e1.getByText(BAGLANAMAMA['kod-yok'])).toBeTruthy();
    expect(within(screen.getByText('ORN-E-2').closest('tr')!).getByText(BAGLANAMAMA['kod-tutmuyor'])).toBeTruthy();
    expect(within(screen.getByText('ORN-E-3').closest('tr')!).getByText('Aktarılmaz')).toBeTruthy();
  });

  it('4622 D2: bağlanamayan yoksa bant çizilmez', async () => {
    sunucuKur(IZLEYICI, (yol) => (yol.startsWith('/smartes/is-emri-durumlari') ? json(200, { toplam: 0, sayfa: 1, sayfaBoyu: 50, baglanamayan: 0, satirlar: [] } satisfies IsEmriDurumlariCevabi) : null));
    ac(<UretimSayilari />);
    expect(await screen.findByText('Henüz okunan kayıt yok.')).toBeTruthy();
    expect(screen.queryByText(/okuma adıma bağlanmadı/)).toBeNull();
  });

  it('3658: giden emirler üretim emri başına gruplu gelir; sorunlu emir açık, öteki kapalı; durmuş adımda yeniden gönder, gönderilen alanlar penceresi', async () => {
    const adim = (ek: Partial<GidenEmirleriCevabi['emirler'][number]['adimlar'][number]>): GidenEmirleriCevabi['emirler'][number]['adimlar'][number] => ({
      isEmriId: 1, opNo: 10, ad: 'ORN Tornalama', durum: 'gonderildi', gonderilmez: null, kapandi: false, smartesIsEmriNo: 'E-1-10', coreIstasyonKodu: 'IST-01',
      smartesIstasyonKodu: 'S-01', istasyonEslemesi: 'istasyon', operasyonTipi: 'TRN', operasyonOneki: 'TRN', operasyonKodu: 'TRN10', kodKaynagi: 'onek', makineKodu: 'M-1',
      adet: 5, denemeSayisi: 1, sonDeneme: '2026-11-24T08:00:00.000Z', sonrakiDeneme: null, neden: null, alanlar: [{ ad: 'OperationCode', deger: 'TRN10' }],
      gidecekKod: 'TRN10', gidecekNedenKodu: null, gidecekNeden: null, eskiKural: false, ...ek,
    });
    const cevap: GidenEmirleriCevabi = {
      toplam: 2, sayfa: 1, sayfaBoyu: 20, sorunlu: 1,
      emirler: [
        { emirId: 7, emirNo: 'E-1', sorunlu: true, gonderilen: 1, adimSayisi: 4, adimlar: [
          adim({}),
          adim({ isEmriId: 2, opNo: 20, durum: 'durdu', operasyonKodu: '20', gidecekKod: 'TRN20', eskiKural: true, neden: 'SmartES reddetti: Operasyon kodu tanımsız', smartesIstasyonKodu: 'FRZ-ORN', istasyonEslemesi: 'is-merkezi' }),
          adim({ isEmriId: 4, opNo: 30, durum: 'yeniden-denenecek', operasyonKodu: null, operasyonTipi: 'TRN30', operasyonOneki: null, kodKaynagi: 'tip-kodu', gidecekKod: null,
            gidecekNedenKodu: 'onek-yok', gidecekNeden: 'Operasyon tipi TRN30’nin SmartES öneki yok; Eşlemeler > Operasyon tipi’nden önek verin', neden: 'Operasyon tipi TRN30’nin SmartES öneki yok' }),
          adim({ isEmriId: 5, opNo: 40, durum: 'durdu', operasyonKodu: '40', gidecekKod: null, gidecekNedenKodu: 'liste-disi', gidecekNeden: 'Adım gönderim listesinde değil', neden: 'x' }),
          adim({ isEmriId: 6, opNo: 50, durum: 'proje-bekliyor', denemeSayisi: 0, neden: 'SmartES’te ORN projesinin açılması bekleniyor' }),
        ] },
        { emirId: 8, emirNo: 'E-2', sorunlu: false, gonderilen: 1, adimSayisi: 1, adimlar: [adim({ isEmriId: 3 })] },
      ],
    };
    const cagrilar = sunucuKur(YONETICI, (yol) => (yol.startsWith('/smartes/giden/emirler') ? json(200, cevap)
      : yol === '/smartes/giden/yeniden-gonder' ? json(200, { sirada: 1, durmayan: 0 }) : null));
    ac(<MemoryRouter><Giden /></MemoryRouter>);
    expect(await screen.findByText('E-1')).toBeTruthy();
    // Sorunlu emir açık: adım ayrıntıları görünür; ikinci emir kapalı.
    // Durmuş adımda eski gönderilen kod ve bugünkü kuralla gidecek kod iki satırdır; eski kuralla alınan hata için ipucu çıkar.
    expect(screen.getByText('TRN20')).toBeTruthy();
    expect(screen.getByText('20')).toBeTruthy();
    expect(screen.getByText('(eski)', { exact: false })).toBeTruthy();
    expect(screen.getAllByText('Bu hata eski kod kuralıyla alındı; yeniden gönderince bugünkü kodla denenir.')).toHaveLength(1);
    // Gidecek kod kurulamıyorsa "yok" ve nedeni yazar; bağlantı doğrudan Operasyon tipi sekmesine gider; liste dışı adımda yeniden gönder yoktur.
    expect(screen.getAllByText('yok', { selector: '.mono' }).length).toBe(2);
    expect(screen.getByText('Operasyon tipi TRN30’nin SmartES öneki yok; Eşlemeler > Operasyon tipi’nden önek verin', { selector: '.tc-sm-not' })).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Eşlemeyi aç' }).map((a) => a.getAttribute('href'))).toEqual(['/smartes/eslemeler?tur=operasyon-tipi']);
    // 4651: duran ve yeniden denenecek adımda düğme var (liste dışı ve proje bekleyen adımda yok); emir başlığında takılan bütün adımlar.
    expect(screen.getAllByRole('button', { name: 'Yeniden gönder' })).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Takılan 2 adımı gönder' })).toBeTruthy();
    expect(screen.getByText('Proje açılıyor')).toBeTruthy();
    expect(screen.queryByText(/^0\. deneme/)).toBeNull();
    expect(screen.getByText('IST-01 → FRZ-ORN')).toBeTruthy();
    expect(screen.getByText('iş merkezinden')).toBeTruthy();
    expect(screen.getByText('SmartES reddetti: Operasyon kodu tanımsız')).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'E-2 adımları' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /E-2/ }));
    expect(await screen.findByRole('table', { name: 'E-2 adımları' })).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Eşlemeyi aç' }).length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole('button', { name: 'Alanlar' })[0]!);
    expect(await screen.findByText('SmartES’e giden alanlar', { exact: false })).toBeTruthy();
    // İki hızlı basış tek istektir.
    const dugme = screen.getAllByRole('button', { name: 'Yeniden gönder' })[0]!;
    fireEvent.click(dugme);
    fireEvent.click(dugme);
    await waitFor(() => { expect(cagrilar.find((c) => c.yol === '/smartes/giden/yeniden-gonder')?.govde).toEqual({ isEmirleri: [2] }); });
    expect(cagrilar.filter((c) => c.yol === '/smartes/giden/yeniden-gonder')).toHaveLength(1);
    // 3700: tekrar korumalı komut istek kimliğiyle gider.
    expect(cagrilar.find((c) => c.yol === '/smartes/giden/yeniden-gonder')?.kimlik).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    fireEvent.click(screen.getByRole('button', { name: 'Takılan 2 adımı gönder' }));
    await waitFor(() => { expect(cagrilar.filter((c) => c.yol === '/smartes/giden/yeniden-gonder').map((c) => c.govde)).toEqual([{ isEmirleri: [2] }, { isEmirleri: [2, 4] }]); });
  });

  it('4664: gönderilmiş iş emrinin gidemeyen güncellemesi "Güncelleme bekliyor"; açıklama SmartES\'te olduğunu söyler, yeniden gönder var', async () => {
    const neden = 'İş emri SmartES’te var, son değişiklik gitmedi: SmartES yanıt vermedi';
    const cevap: GidenEmirleriCevabi = {
      toplam: 1, sayfa: 1, sayfaBoyu: 20, sorunlu: 1,
      emirler: [{ emirId: 9, emirNo: 'E-9', sorunlu: true, gonderilen: 0, adimSayisi: 1, adimlar: [{
        isEmriId: 91, opNo: 10, ad: 'ORN Tornalama', durum: 'guncelleme-bekliyor', gonderilmez: null, kapandi: false, smartesIsEmriNo: 'E-9-10', coreIstasyonKodu: 'IST-01',
        smartesIstasyonKodu: 'S-01', istasyonEslemesi: 'istasyon', operasyonTipi: 'TRN', operasyonOneki: 'TRN', operasyonKodu: 'TRN10', kodKaynagi: 'onek', makineKodu: 'M-1',
        adet: 5, denemeSayisi: 2, sonDeneme: '2026-11-24T08:00:00.000Z', sonrakiDeneme: '2026-11-24T09:00:00.000Z', neden, alanlar: [],
        gidecekKod: 'TRN10', gidecekNedenKodu: null, gidecekNeden: null, eskiKural: false,
      }] }],
    };
    sunucuKur(YONETICI, (yol) => (yol.startsWith('/smartes/giden/emirler') ? json(200, cevap) : null));
    // Sistem Ayarları'nın başka sekmesinde kalan arama bu listeyi süzmez (5237).
    ac(<MemoryRouter initialEntries={['/ayarlar?ara=STOK']}><Giden /></MemoryRouter>);
    expect(await screen.findByText('E-9')).toBeTruthy();
    expect(screen.getAllByText('Güncelleme bekliyor').length).toBeGreaterThan(0);
    expect(screen.getByText(neden)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Yeniden gönder' })).toHaveLength(1);
  });

  it('4529 D2: numarası çevrilecek adımlar giden sayfasının üstünde; Çevir yalnız tek kayıtla eşleşenleri, görülen SmartES numarasıyla gönderir', async () => {
    const onizleme: SmartesNumaraOnizlemesiCevabi = {
      hazir: true, ileti: null,
      adimlar: [
        { isEmriId: 11, hedefNo: 'ORN-1-10', smartesNo: 'SMRT00000000165', durum: 'cevrilecek', neden: null, sirada: false, sonDeneme: null },
        { isEmriId: 12, hedefNo: 'ORN-1-20', smartesNo: null, durum: 'coklu', neden: 'SmartES’te 2 iş emri var', sirada: false, sonDeneme: null },
      ],
    };
    const cagrilar = sunucuKur(YONETICI, (yol) => (yol === '/smartes/numara-duzeltme' ? json(200, onizleme)
      : yol === '/smartes/numara-duzeltme/cevir' ? json(200, { sirada: 1, atlanan: 0 })
        : yol.startsWith('/smartes/giden/emirler') ? json(200, { toplam: 0, sayfa: 1, sayfaBoyu: 20, sorunlu: 0, emirler: [] } satisfies GidenEmirleriCevabi) : null));
    ac(<MemoryRouter><Giden /></MemoryRouter>);
    expect(await screen.findByText('SmartES numara düzeltmesi')).toBeTruthy();
    expect(screen.getByText('SMRT00000000165')).toBeTruthy();
    expect(screen.getByText('Birden çok kayıt')).toBeTruthy();
    const dugme = screen.getByRole('button', { name: 'Çevir (1)' });
    fireEvent.click(dugme);
    fireEvent.click(dugme);
    await waitFor(() => { expect(cagrilar.find((c) => c.yol === '/smartes/numara-duzeltme/cevir')?.govde).toEqual({ adimlar: [{ isEmriId: 11, smartesNo: 'SMRT00000000165' }] }); });
    expect(cagrilar.filter((c) => c.yol === '/smartes/numara-duzeltme/cevir')).toHaveLength(1);
  });

  const eskiIs = (ek: Partial<SmartesEskiAcikCevabi['satirlar'][number]> = {}): SmartesEskiAcikCevabi['satirlar'][number] => ({
    isEmriId: 21, smartesNo: 'ORN-9-10', emirId: 9, emirNo: 'ORN-9', opNo: 10, ad: 'ORN Tornalama', neden: 'bitti', planli: '2026-11-01T21:00:00.000Z', smartesAcik: true, calisiyor: false, durum: 'bekliyor', hata: null, sonrakiDeneme: null, ...ek,
  });
  const bosEmirler = { toplam: 0, sayfa: 1, sayfaBoyu: 20, sorunlu: 0, emirler: [] } satisfies GidenEmirleriCevabi;

  it('5424: açık kalan eski işlerden seçilenler onaydan sonra tek istekle kapatılır; kapatılan yeniden seçilemez, çalışması süren onayda yazar', async () => {
    const cevap: SmartesEskiAcikCevabi = { toplam: 3, calismaOkumasi: '2026-11-24T08:00:00.000Z', satirlar: [
      eskiIs(), eskiIs({ isEmriId: 22, smartesNo: 'ORN-9-20', opNo: 20, neden: 'liste-disi', calisiyor: true }), eskiIs({ isEmriId: 23, smartesNo: 'ORN-8-10', emirId: null, emirNo: null, opNo: null, ad: null, neden: 'silindi', smartesAcik: null, durum: 'sirada' }),
    ] };
    const cagrilar = sunucuKur({ ...YONETICI, islemler: [...YONETICI.islemler, 'uretim-emirleri.emir-ac'] }, (yol) => (yol === '/smartes/eski-acik' ? json(200, cevap) : yol === '/smartes/eski-acik/kapat' ? json(200, { istenen: 2 }) : yol.startsWith('/smartes/giden/emirler') ? json(200, bosEmirler) : null));
    ac(<MemoryRouter><Giden /></MemoryRouter>);
    expect(await screen.findByText('SmartES’te açık kalan eski işler (3)')).toBeTruthy();
    expect(screen.getByText('Çalışma sürüyor')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tümünü seç' }));
    fireEvent.click(screen.getByRole('button', { name: 'SmartES’te kapat' }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText('2 iş SmartES’te kapatılsın mı?')).toBeTruthy();
    expect(within(pencere).getByText('1 işte çalışma sürüyor görünüyor.')).toBeTruthy();
    expect(within(pencere).getByText('1 iş CORE’da kapanmadı, yalnız gönderilmiyor.')).toBeTruthy();
    expect(cagrilar.some((c) => c.yol === '/smartes/eski-acik/kapat')).toBe(false);
    const onay = within(pencere).getByRole('button', { name: 'SmartES’te kapat' });
    fireEvent.click(onay);
    fireEvent.click(onay);
    await waitFor(() => { expect(cagrilar.filter((c) => c.yol === '/smartes/eski-acik/kapat').map((c) => c.govde)).toEqual([{ isEmirleri: [21, 22] }]); });
  });

  it('5424: yetkisi olmayan eski işleri görür, seçemez; iş yoksa bölüm çizilmez', async () => {
    let cevap: SmartesEskiAcikCevabi = { toplam: 250, calismaOkumasi: null, satirlar: [eskiIs({ durum: 'olmadi', hata: 'SmartES\'te bulunamadı: ORN', sonrakiDeneme: '2026-11-24T09:00:00.000Z' })] };
    let dustu = false;
    sunucuKur(IZLEYICI, (yol) => (yol === '/smartes/eski-acik' ? (dustu ? json(500, { kod: 'ic', ileti: 'okunamadı ORN' }) : json(200, cevap)) : yol.startsWith('/smartes/giden/emirler') ? json(200, bosEmirler) : null));
    ac(<MemoryRouter><Giden /></MemoryRouter>);
    // 10'dan çok iş kapalı gelir.
    const baslik = await screen.findByRole('button', { name: 'SmartES’te açık kalan eski işler (250)' });
    expect(screen.queryByText('SmartES\'te bulunamadı: ORN')).toBeNull();
    fireEvent.click(baslik);
    expect(screen.getByText('SmartES\'te bulunamadı: ORN')).toBeTruthy();
    expect(screen.getByText(/İlk 1 iş gösteriliyor/)).toBeTruthy();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    // Sonraki okuma düşerse liste durur.
    dustu = true;
    await act(async () => { await istemciler.at(-1)!.refetchQueries({ queryKey: ['smartes', 'eski-acik'] }); });
    expect(await screen.findByText(/okunamadı/)).toBeTruthy();
    expect(screen.getByText('SmartES\'te bulunamadı: ORN')).toBeTruthy();
    dustu = false;
    cleanup();
    cevap = { toplam: 0, calismaOkumasi: null, satirlar: [] };
    ac(<MemoryRouter><Giden /></MemoryRouter>);
    expect(await screen.findByText('Henüz gönderilen iş emri yok.')).toBeTruthy();
    expect(screen.queryByText(/açık kalan eski işler/)).toBeNull();
  });

  it('4529 D2: bekleyen adım yoksa ya da kullanıcı gönderemiyorsa numara düzeltmesi görünmez', async () => {
    const cagrilar = sunucuKur(IZLEYICI, (yol) => (yol.startsWith('/smartes/giden/emirler')
      ? json(200, { toplam: 0, sayfa: 1, sayfaBoyu: 20, sorunlu: 0, emirler: [] } satisfies GidenEmirleriCevabi) : null));
    ac(<MemoryRouter><Giden /></MemoryRouter>);
    expect(await screen.findByText('Henüz gönderilen iş emri yok.')).toBeTruthy();
    expect(screen.queryByText('SmartES numara düzeltmesi')).toBeNull();
    expect(cagrilar.some((c) => c.yol === '/smartes/numara-duzeltme')).toBe(false);
  });

  it('giden emirler boşsa boş iletisi gösterir; yeniden gönder yetkisiz kullanıcıda görünmez', async () => {
    sunucuKur(IZLEYICI, (yol) => (yol.startsWith('/smartes/giden/emirler')
      ? json(200, { toplam: 0, sayfa: 1, sayfaBoyu: 20, sorunlu: 0, emirler: [] } satisfies GidenEmirleriCevabi)
      : null));
    ac(<MemoryRouter><Giden /></MemoryRouter>);
    expect(await screen.findByText('Henüz gönderilen iş emri yok.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeniden gönder' })).toBeNull();
  });

  it('fire listesinde "Tüm alanlar" satırın SmartES’ten geldiği haliyle bütün alanlarını açar; boş alan boşluk işaretiyle', async () => {
    const cagrilar = sunucuKur(IZLEYICI, (yol) => {
      if (yol.startsWith('/smartes/fire')) {
        return json(200, {
          toplam: 1, sayfa: 1, sayfaBoyu: 50,
          satirlar: [{ smartesId: 3, isEmriNo: 'E-1-10', stokNo: null, istasyonKodu: 'IST-01', makineKodu: null, adet: null, neden: 'Deneme çapak', zaman: null }],
        } satisfies FireHareketleriCevabi);
      }
      return yol === '/smartes/ham/fire/3'
        ? json(200, { alanlar: [{ ad: 'REJECT_NAME', deger: 'Deneme çapak' }, { ad: 'SHIFT_NAME', deger: null }] } satisfies HamKayitCevabi)
        : null;
    });
    ac(<FireHareketleri />);
    expect(await screen.findByText('Deneme çapak')).toBeTruthy();
    expect(screen.queryByText('0')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'SmartES’ten gelen tüm alanları göster' }));
    const pencere = await screen.findByRole('dialog');
    expect(await within(pencere).findByText('REJECT_NAME')).toBeTruthy();
    expect(within(pencere).getByText('SHIFT_NAME')).toBeTruthy();
    expect(cagrilar.some((c) => c.yol === '/smartes/ham/fire/3')).toBe(true);
  });

  it('4814: sütun başlığı sırayı sunucuya sorar; ikinci sayfadan birinciye döner, ikinci basış yönü çevirir', async () => {
    const cagrilar = sunucuKur(IZLEYICI, (yol) => (yol.startsWith('/smartes/fire')
      ? json(200, {
        toplam: 120, sayfa: Number(new URL(yol, 'http://x').searchParams.get('sayfa')), sayfaBoyu: 50,
        satirlar: [{ smartesId: 3, isEmriNo: 'E-1-10', stokNo: null, istasyonKodu: 'IST-01', makineKodu: null, adet: 4, neden: 'Deneme çapak', zaman: null }],
      } satisfies FireHareketleriCevabi)
      : null));
    ac(<FireHareketleri />);
    const yollar = () => cagrilar.map((c) => c.yol);
    await screen.findByText('Deneme çapak');
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki sayfa' }));
    await waitFor(() => { expect(yollar().at(-1)).toBe('/smartes/fire?sayfa=2'); });
    const baslik = () => screen.getByRole('table').querySelector('[data-sutun="adet"] .tc-tablo-sirala')!;
    fireEvent.click(baslik());
    await waitFor(() => { expect(yollar().at(-1)).toBe('/smartes/fire?sayfa=1&sirala=adet&yon=artan'); });
    fireEvent.click(baslik());
    await waitFor(() => { expect(yollar().at(-1)).toBe('/smartes/fire?sayfa=1&sirala=adet&yon=azalan'); });
  });
});

describe('SmartES hesapları', () => {
  it('OEE farkı puanla, çevrim farkı saniyeyle gösterilir; CORE hesabı ya da birimi belli süre yoksa fark yazılmaz', async () => {
    sunucuKur(IZLEYICI, (yol) => (yol === '/smartes/hesaplar'
      ? json(200, {
        oee: [
          { vardiyaTarihi: '2026-11-12', vardiya: 1, makineKodu: 'M-1', kullanilabilirlik: 85, performans: 90, kalite: 100, oee: 76.5, coreOee: 70 },
          { vardiyaTarihi: '2026-11-12', vardiya: 2, makineKodu: 'M-2', kullanilabilirlik: null, performans: null, kalite: null, oee: 60, coreOee: null },
        ],
        cevrim: [
          { stokNo: 'STK-1', operasyonKodu: '10', makineKodu: 'M-1', gercekMetni: '00:01:40', gercekSaniye: 100, tanimliSaniye: 90, parcaSayisi: 120, gunSayisi: 7 },
          { stokNo: 'STK-2', operasyonKodu: '20', makineKodu: null, gercekMetni: '45', gercekSaniye: null, tanimliSaniye: 30, parcaSayisi: null, gunSayisi: null },
        ],
      } satisfies HesaplarCevabi)
      : null));
    ac(<Hesaplar />);
    const oee = await screen.findByRole('table', { name: 'OEE karşılaştırması' });
    expect(within(oee).getByText('12.11.2026 · 1. vardiya')).toBeTruthy();
    expect(within(oee).getByText('%77')).toBeTruthy();
    expect(within(oee).getByText('+6,5 puan')).toBeTruthy();
    expect(within(oee).queryByText(/NaN/)).toBeNull();
    const cevrim = screen.getByRole('table', { name: 'Çevrim süresi farkları' });
    expect(within(cevrim).getByText('+10 sn')).toBeTruthy();
    expect(within(cevrim).getByText('M-1').className).toBe('tc-sm-kirilmaz');
    expect(within(cevrim).getByText('45')).toBeTruthy();
    expect(within(cevrim).getByText('30 sn')).toBeTruthy();
  });
});

describe('SmartES, Sistem Ayarları ekranı', () => {
  it('sayfa işlemiyle görünür; bölüm sekmesi değişince o bölümün ucu okunur', async () => {
    expect(ayarEkranlari.map((e) => [e.anahtar, e.islem, e.bolum])).toEqual([['smartes', 'sayfa.smartes', 'baglanti']]);
    const cagrilar = sunucuKur(IZLEYICI, (yol) => (yol === '/smartes/durum'
      ? json(200, { baglanti: 'kapali', sayilar: SAYILAR, okumalar: [] } satisfies DurumCevabi)
      : null));
    ac(<MemoryRouter><SmartesAyarlari /></MemoryRouter>);
    expect(await screen.findByText('Kapalı')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Kod eşlemeleri' }));
    expect(await screen.findByText('Deneme torna')).toBeTruthy();
    expect(cagrilar.some((c) => c.yol === '/smartes/eslemeler?tur=istasyon')).toBe(true);
  });
});

describe('SmartES eşleme ekranı: önek, iş merkezi, miras (3655)', () => {
  const satir = (ek: Record<string, unknown>) => ({ tmiId: 5, tmiKod: 'TRN', tmiAd: 'Tornalama', aktif: true, smartesKod: null, surum: null, oneri: null, acikIsEmri: null, altIstasyonlar: null, miras: null, ...ek });
  it('operasyon tipinde örnek kod görünür; öneriyi kabul etmek açık emir sayısıyla onay penceresi açar, sayı yoksa söyler', async () => {
    const cagrilar = sunucuKur(YONETICI, (yol) => (yol.startsWith('/smartes/eslemeler?tur=operasyon-tipi')
      ? json(200, { tur: 'operasyon-tipi', satirlar: [satir({ oneri: { kod: 'TRN', ad: null, gerekce: 'ayni-kod' }, acikIsEmri: 4 })], smartesListesi: null })
      : null));
    ac(<Eslemeler />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Operasyon tipi' }));
    expect(await screen.findByText('TRN10, TRN20 …')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Kabul' }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText(/4 açık iş emrinin SmartES operasyon kodu değişir/)).toBeTruthy();
    expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);
  });

  it('iş merkezinde altındaki istasyonlar ve kendi eşlemesi görünür; istasyon kendi eşlemesi yokken merkezden miras aldığını söyler', async () => {
    sunucuKur(YONETICI, (yol) => {
      if (yol.startsWith('/smartes/eslemeler?tur=is-merkezi')) {
        return json(200, { tur: 'is-merkezi', smartesListesi: null, satirlar: [satir({ tmiKod: 'FRZ', smartesKod: 'ORN-FRZ', surum: 1, altIstasyonlar: [{ kod: 'IST-A', ad: 'A', kendiKodu: null }, { kod: 'IST-B', ad: 'B', kendiKodu: 'ORN-FRZ-ST' }] })] });
      }
      if (yol.startsWith('/smartes/eslemeler?tur=istasyon')) {
        return json(200, { tur: 'istasyon', smartesListesi: null, satirlar: [satir({ tmiKod: 'IST-A', miras: { merkezKodu: 'FRZ', smartesKod: 'ORN-FRZ' } })] });
      }
      return null;
    });
    ac(<Eslemeler />);
    expect(await screen.findByText('iş merkezinden: FRZ')).toBeTruthy();
    // Miras alan istasyon da eşli sayılır.
    expect(screen.getByText('1 / 1 eşli')).toBeTruthy();
    expect(screen.getByText('1 istasyon iş merkezinin koduyla bağlı.')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'İş merkezi' }));
    expect(await screen.findByText('kendi eşlemesi: ORN-FRZ-ST')).toBeTruthy();
    expect(screen.getByText('SmartES istasyon kodu')).toBeTruthy();
  });
});

describe('SmartES adlarını CORE nedenine aktarma (3655)', () => {
  it('önizleme sayıları ve satırları gösterir; aktar düğmesi ekle ve esle sayısını taşır, sonuç bildirilir', async () => {
    const onizleme = {
      tur: 'fire', listeVar: true, eklenecek: 1, eslenecek: 1, zatenEslenmis: 0, adFarkli: 0, atlanan: 0,
      satirlar: [
        { anahtar: 'id:1', ad: 'Ölçü dışı', eylem: 'esle', kod: 'H-01', kategori: null, aktif: true, coreAdi: 'Ölçü dışı', not: null },
        { anahtar: 'id:9', ad: 'ORN Yeni fire', eylem: 'ekle', kod: 'SME-9', kategori: null, aktif: true, coreAdi: 'ORN Yeni fire', not: null },
      ],
    };
    const cagrilar = sunucuKur(YONETICI, (yol) => (yol === '/smartes/gelen-adlar/aktarim?tur=fire' ? json(200, onizleme)
      : yol === '/smartes/gelen-adlar/aktar' ? json(200, { eklenen: 1, eslenen: 1, atlanan: 0 }) : null));
    ac(<Eslemeler />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Fire' }));
    fireEvent.click(await screen.findByRole('button', { name: 'SmartES listesini CORE’a aktar' }));
    const pencere = await screen.findByRole('dialog');
    expect(await within(pencere).findByText('SME-9')).toBeTruthy();
    expect(within(pencere).getByText('1 eklenecek')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: '1 neden ekle, 1 ad eşle' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(cagrilar.find((c) => c.yol === '/smartes/gelen-adlar/aktar')).toEqual({ yol: '/smartes/gelen-adlar/aktar', yontem: 'POST', govde: { tur: 'fire' } });
  });
});
