import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { IstasyonSecimiCevabi, MakinelerCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { CalismaTakvimiCevabi, DuzeltmeListesi, DuzeltmeOzeti, IleriListesi, OfisMesaisiCevabi, TakvimCevabi, VardiyaPersoneliCevabi } from '#paylasilan/sozlesme/vardiya.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { taslakYaz } from './taslak-deposu.ts';
import { PersonelEkrani, TakvimEkrani, VardiyaEkrani } from './Vardiya.tsx';

const PLANLAMA: Kullanici = { id: 1, ad: 'Deneme Planlama', islemler: ['sayfa.vardiya', 'vardiya.yaz'] };
const IK_ACAN: Kullanici = { ...PLANLAMA, islemler: [...PLANLAMA.islemler, 'sayfa.ik'] };
const ISTASYON_OKUR: Kullanici = { ...PLANLAMA, islemler: [...PLANLAMA.islemler, 'sayfa.istasyonlar'] };
const IZLEYEN: Kullanici = { id: 2, ad: 'Deneme İzleyen', islemler: ['sayfa.vardiya'] };
const IK: Kullanici = { id: 3, ad: 'Deneme İK', islemler: ['sayfa.vardiya', 'ik.oku', 'vardiya.tanim-yaz'] };

const TAKVIM: TakvimCevabi = {
  vardiyalar: [
    { id: 1, ad: 'Gündüz', baslangic: '08:00', bitis: '16:00', aktif: true, surum: 4, molalar: [{ baslangic: '12:00', bitis: '12:30' }], netDakika: 450 },
    { id: 2, ad: 'Akşam', baslangic: '16:00', bitis: '00:00', aktif: true, surum: 1, molalar: [], netDakika: 480 },
  ],
  matris: [{ isMerkeziId: 10, gun: 1, vardiyaId: 1 }, { isMerkeziId: 10, gun: 1, vardiyaId: 2 }, { isMerkeziId: 11, gun: 2, vardiyaId: 2 }],
  gunler: [
    { tarih: '2026-01-01', tur: 'tatil', ad: 'Yılbaşı', kaynak: 'ik' }, { tarih: '2026-10-29', tur: 'tatil', ad: 'Cumhuriyet Bayramı', kaynak: 'ik' },
    { tarih: '2026-11-02', tur: 'kapali', ad: 'Bakım' }, { tarih: '2026-11-03', tur: 'tatil', ad: 'Eski' },
  ],
  isMerkezleri: [
    { id: 10, kod: 'IM-A', ad: 'Deneme A', aktif: true, haftalikDakika: 450 },
    { id: 11, kod: 'IM-B', ad: 'Deneme B', aktif: true, haftalikDakika: 480 },
    { id: 12, kod: 'IM-P', ad: 'Deneme pasif', aktif: false, haftalikDakika: 0 },
  ],
  kadro: [
    { isMerkeziId: 10, vardiyaId: 1, kisiIdleri: [7] },
    { isMerkeziId: 11, vardiyaId: null, kisiIdleri: [8] },
    { isMerkeziId: 11, vardiyaId: 2, kisiIdleri: [8] },
  ],
  kisiVardiyalari: [{ kisiId: 7, vardiyaId: 1 }],
  bugun: '2026-10-10',
  vardiyaGunleri: [{ vardiyaId: 1, gun: 1 }, { vardiyaId: 1, gun: 2 }],
  departmanVardiyalari: [{ departmanNo: 5, vardiyaId: 1 }],
  varsayilanVardiyaId: null,
};
const OFIS: OfisMesaisiCevabi = {
  departmanlar: [{ no: 5, ad: 'Deneme muhasebe' }, { no: 6, ad: 'Deneme satış' }],
  personel: [
    { kisiId: 20, ad: 'Deneme Ofis', departmanNo: 5, vardiyaId: null },
    { kisiId: 21, ad: 'Deneme Satışçı', departmanNo: 6, vardiyaId: null },
  ],
  cumartesiIsGunu: false,
};
const PERSONEL: VardiyaPersoneliCevabi = {
  personel: [
    { kisiId: 7, ad: 'Deneme Kişi', istasyonId: 3, isMerkeziId: 10, vardiyaId: 1 },
    { kisiId: 8, ad: 'Deneme Öteki', istasyonId: 4, isMerkeziId: 11, vardiyaId: null },
  ],
};

// Seçilen geçmiş günün düzeni bugünkünden farklıdır.
const GECMIS_GUN: TakvimCevabi = { ...TAKVIM, matris: [{ isMerkeziId: 10, gun: 1, vardiyaId: 2 }], kisiVardiyalari: [{ kisiId: 7, vardiyaId: 2 }] };

const DUZELTME: DuzeltmeListesi['duzeltmeler'][number] = {
  id: 3, ilkGun: '2026-10-01', sonGun: '2026-10-09', bundanSonra: true, gerekce: 'Yanlış girilmiş', yazan: 'Deneme Planlama', yazildi: '2026-10-10T08:00:00Z',
  satirlar: [{ satir: { tur: 'matris', hedefId: 10, gun: 1, deger: [] }, hedefAd: 'Deneme A' }], iptal: null, geriAlinabilir: true,
};
const OZET: DuzeltmeOzeti = { sonGun: '2026-10-09', gunSayisi: 9, kesinlesmisAylar: ['2026-09'], fazlaMesaiSayisi: 2, oncekiDuzeltmeSayisi: 1 };

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

interface Cagri { yol: string; yontem: string; govde: unknown; baslik: Record<string, string> }

function sunucuKur(kullanici: Kullanici, ek: Record<string, () => Response> = {}) {
  const cagrilar: Cagri[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    const baslik = Object.fromEntries(new Headers(secenek?.headers).entries());
    cagrilar.push({ yol, yontem, govde: typeof secenek?.body === 'string' ? JSON.parse(secenek.body) : undefined, baslik });
    const ozel = ek[`${yontem} ${yol.split('?')[0] ?? ''}`];
    if (ozel) return ozel();
    const gunluk = ek[`${yontem} ${yol.split('=')[0] ?? ''}`];
    if (gunluk) return gunluk();
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yol === '/vardiya-takvimi') return json(200, TAKVIM);
    if (yol.startsWith('/vardiya-takvimi?tarih=')) return json(200, GECMIS_GUN);
    if (yol === '/vardiya-personeli') return json(200, PERSONEL);
    if (yol === '/vardiya-ileri-degisiklikleri') return json(200, { degisiklikler: [] } satisfies IleriListesi);
    if (yol === '/vardiya-ofis') return json(200, OFIS);
    if (yontem === 'POST') return json(200, TAKVIM);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  return cagrilar;
}

// Düzen yalnız İK adresinde yazılır (1934 a); öteki ekranlar kendi adreslerinde açılır.
function ac(ekran: 'duzen' | 'personel' | 'takvim' = 'duzen', yol?: string) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const E = ekran === 'duzen' ? VardiyaEkrani : ekran === 'personel' ? PersonelEkrani : TakvimEkrani;
  const adres = yol ?? (ekran === 'duzen' ? '/ik/vardiya' : ekran === 'personel' ? '/vardiya/personel' : '/vardiya/takvim');
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[adres]}><E /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}

const postlar = (c: Cagri[]) => c.filter((x) => x.yontem === 'POST');

// Geçmiş taslağı ekran kapanınca durur; testler birbirinden devralmasın.
afterEach(() => { cleanup(); ['1 /ik/vardiya', '1 /vardiya/personel'].forEach((a) => { taslakYaz(a, null); }); vi.unstubAllGlobals(); });

// Hücreye basılır, açılan pencerede vardiyanın anahtarı değişir ve pencere kapanır.
const vardiyayiDegistir = async (hucre: string, vardiya: string) => {
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^${hucre}: `) }));
  fireEvent.click(await screen.findByRole('switch', { name: `${hucre} ${vardiya}` }));
  fireEvent.click(screen.getByRole('button', { name: 'Tamam' }));
};

describe('Vardiya', () => {
  it('matris aktif iş merkezlerini gösterir; hücreye dokunmak o gün o vardiyayı açar ya da kapatır', async () => {
    const cagrilar = sunucuKur(PLANLAMA);
    ac();
    const hucre = await screen.findByRole('button', { name: 'IM-A Pzt: Gündüz, Akşam' });
    expect(hucre.textContent).toBe('GA');
    expect(screen.getByRole('button', { name: 'IM-A Sal: vardiya yok' }).textContent).toBe('–');
    expect(screen.queryByText('IM-P')).toBeNull();
    expect(screen.getByText('7,5 sa')).toBeTruthy();
    fireEvent.click(hucre);
    const pencere = within(await screen.findByRole('dialog', { name: 'IM-A Deneme A · Pzt' }));
    expect(pencere.getAllByRole('switch').map((d) => [d.getAttribute('aria-label'), d.getAttribute('aria-checked')])).toEqual([['IM-A Pzt Gündüz', 'true'], ['IM-A Pzt Akşam', 'true']]);
    fireEvent.click(pencere.getByRole('switch', { name: 'IM-A Pzt Gündüz' }));
    await waitFor(() => expect(postlar(cagrilar)).toHaveLength(1));
    fireEvent.click(pencere.getByRole('button', { name: 'Tamam' }));
    fireEvent.click(screen.getByRole('button', { name: 'IM-B Sal: Akşam' }));
    fireEvent.click(await screen.findByRole('switch', { name: 'IM-B Sal Gündüz' }));
    await waitFor(() => expect(postlar(cagrilar)).toHaveLength(2));
    expect(postlar(cagrilar).map((p) => [p.yol, p.govde])).toEqual([
      ['/vardiya-matrisi/degistir', { isMerkeziId: 10, gun: 1, vardiyaId: 1, acik: false }],
      ['/vardiya-matrisi/degistir', { isMerkeziId: 11, gun: 2, vardiyaId: 1, acik: true }],
    ]);
  });

  it('4933: hücre penceresi kullanımdan kaldırılmış vardiyayı listelemez', async () => {
    const eski = { ...TAKVIM.vardiyalar[0]!, id: 3, ad: 'Eski vardiya', aktif: false };
    sunucuKur(PLANLAMA, { 'GET /vardiya-takvimi': () => json(200, { ...TAKVIM, vardiyalar: [...TAKVIM.vardiyalar, eski] }) });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'IM-A Pzt: Gündüz, Akşam' }));
    const pencere = within(await screen.findByRole('dialog', { name: 'IM-A Deneme A · Pzt' }));
    expect(pencere.getAllByRole('switch').map((d) => d.getAttribute('aria-label'))).toEqual(['IM-A Pzt Gündüz', 'IM-A Pzt Akşam']);
  });

  it('4933: hücre penceresinde komut sürerken anahtarlar kapalıdır; reddedilen değişiklikte anahtar eski yerinde kalır, hata yazar', async () => {
    let bitir!: (y: Response) => void;
    const cagrilar = sunucuKur(PLANLAMA, { 'POST /vardiya-matrisi/degistir': () => new Promise<Response>((r) => { bitir = r; }) as unknown as Response });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'IM-A Pzt: Gündüz, Akşam' }));
    const pencere = within(await screen.findByRole('dialog', { name: 'IM-A Deneme A · Pzt' }));
    const anahtarlar = () => pencere.getAllByRole<HTMLButtonElement>('switch');
    fireEvent.click(anahtarlar()[0]!);
    await waitFor(() => expect(anahtarlar().map((d) => d.disabled)).toEqual([true, true]));
    fireEvent.click(anahtarlar()[1]!);
    expect(postlar(cagrilar)).toHaveLength(1);
    bitir(json(403, { kod: 'YETKI_YOK', mesaj: 'Bu iş merkezinde yetkiniz yok.' } satisfies HataGovdesi));
    expect(await screen.findByText(/Bu iş merkezinde yetkiniz yok/)).toBeTruthy();
    await waitFor(() => expect(anahtarlar().map((d) => [d.disabled, d.getAttribute('aria-checked')])).toEqual([[false, 'true'], [false, 'true']]));
  });

  it('haftayı uygula ve kapalı günleri temizle iki adımlıdır: ilk dokunuş sorar, ikincisi gönderir', async () => {
    const cagrilar = sunucuKur(PLANLAMA);
    ac();
    const kopya = (await screen.findAllByRole('button', { name: 'Bu düzeni diğerlerine kopyala' }))[0]!;
    fireEvent.click(kopya);
    expect(postlar(cagrilar)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Emin misin? Tüm iş merkezlerine uygula' }));
    await waitFor(() => expect(postlar(cagrilar)).toHaveLength(1));
    expect(postlar(cagrilar)[0]).toMatchObject({ yol: '/vardiya-matrisi/hafta-uygula', govde: { kaynakIsMerkeziId: 10 } });
    fireEvent.click(screen.getByRole('button', { name: 'Tümünü temizle' }));
    expect(postlar(cagrilar)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Emin misin? Buradaki günlerin hepsini sil' }));
    await waitFor(() => expect(postlar(cagrilar)).toHaveLength(2));
    expect(postlar(cagrilar)[1]!.yol).toBe('/takvim-gunleri/temizle');
  });

  it('soru 142 b, 160 a: resmî tatil İK\'dan gelir, burada silinmez; Vardiya kapalı gün ekler, kendi günlerini (eski tatil dahil) kaldırır', async () => {
    const cagrilar = sunucuKur(PLANLAMA);
    ac();
    await screen.findByText('29.10.2026 · Resmî tatil · Cumhuriyet Bayramı');
    expect(screen.queryByRole('button', { name: 'Resmî tatilleri ekle' })).toBeNull();
    expect(screen.queryByRole('button', { name: '2026-10-29 gününü kaldır' })).toBeNull();
    expect(screen.getByText('03.11.2026 · Tatil · Eski')).toBeTruthy();
    expect(screen.getByRole('button', { name: '2026-11-03 gününü kaldır' })).toBeTruthy();
    expect(screen.getByText('Resmî tatiller İK ayarlarından girilir; burada yalnız kapalı gün eklenir. Geçmiş tarihli günler ayrı yetkiyle değişir.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '2026-11-02 gününü kaldır' }));
    await waitFor(() => expect(postlar(cagrilar)).toHaveLength(1));
    expect(postlar(cagrilar)[0]!.yol).toBe('/takvim-gunleri/2026-11-02/kaldir');
    fireEvent.change(screen.getByLabelText('Kapalı gün tarihi'), { target: { value: '04.11.2026' } });
    fireEvent.blur(screen.getByLabelText('Kapalı gün tarihi'));
    fireEvent.change(screen.getByLabelText('Kapalı gün adı'), { target: { value: 'Sayım' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tarih ekle' }));
    await waitFor(() => expect(postlar(cagrilar)).toHaveLength(2));
    expect(postlar(cagrilar)[1]).toMatchObject({ yol: '/takvim-gunleri', govde: { tarih: '2026-11-04', tur: 'kapali', ad: 'Sayım' } });
  });

  it('yeni vardiya istek kimliğiyle gider; güncelleme okunan sürümü ve bütün alanları taşır', async () => {
    const cagrilar = sunucuKur(PLANLAMA);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Vardiya' }));
    await waitFor(() => expect(postlar(cagrilar)).toHaveLength(1));
    expect(postlar(cagrilar)[0]!.yol).toBe('/vardiyalar');
    expect(postlar(cagrilar)[0]!.baslik['istek-kimligi']).toMatch(/^[0-9a-f-]{36}$/);
    const kart = screen.getByLabelText('Gündüz vardiyası');
    fireEvent.click(within(kart).getByRole('button', { name: 'Gündüz 12:00 molasını kaldır' }));
    await waitFor(() => expect(postlar(cagrilar)).toHaveLength(2));
    expect(postlar(cagrilar)[1]).toMatchObject({
      yol: '/vardiyalar/1/guncelle', govde: { ad: 'Gündüz', baslangic: '08:00', bitis: '16:00', molalar: [], aktif: true, surum: 4 },
    });
    expect(postlar(cagrilar)[1]!.baslik['istek-kimligi']).toBeUndefined();
  });

  it('eski sürüm 409 hatasında takvim yeniden okunur ve kullanıcıya bildirilir', async () => {
    const cagrilar = sunucuKur(PLANLAMA, {
      'POST /vardiyalar/1/guncelle': () => json(409, { kod: 'CAKISMA', mesaj: 'Kayıt değişti.', ayrinti: { neden: 'eski-surum' } } satisfies HataGovdesi),
    });
    ac();
    const kart = await screen.findByLabelText('Gündüz vardiyası');
    const anahtar = within(kart).getByRole('switch', { name: 'Gündüz kullanımda' });
    expect(anahtar.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(anahtar);
    expect(await screen.findByText('Vardiya başka biri tarafından değiştirildi; güncel hali yüklendi.')).toBeTruthy();
    expect(cagrilar.filter((c) => c.yol === '/vardiya-takvimi').length).toBeGreaterThan(1);
  });

  it('yazma yetkisi olmayan kişi düzeni görür, değiştiremez; geçmiş tatil soluk gösterilir', async () => {
    sunucuKur(IZLEYEN);
    ac();
    expect((await screen.findByRole('img', { name: 'IM-A Pzt: Gündüz, Akşam' })).textContent).toBe('GA');
    expect(screen.queryByRole('button', { name: /^IM-A Pzt/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Vardiya' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tümünü temizle' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bu düzeni diğerlerine kopyala' })).toBeNull();
    expect((screen.getByRole('switch', { name: 'Gündüz kullanımda' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('01.01.2026 · Resmî tatil · Yılbaşı').closest('li')?.className).toContain('tc-vr-gecmis');
    expect(screen.getByText('29.10.2026 · Resmî tatil · Cumhuriyet Bayramı').closest('li')?.className).not.toContain('tc-vr-gecmis');
    expect(screen.queryByRole('button', { name: '2026-11-02 gününü kaldır' })).toBeNull();
  });

  it('vardiya başına personel: çalışan ama kimsesiz vardiya işaretlenir, vardiyası seçilmeyen kişi o vardiyada sayılır; kişinin vardiyası yalnız okunur', async () => {
    const cagrilar = sunucuKur(ISTASYON_OKUR);
    ac('personel');
    const tablo = (await screen.findByText('Vardiya başına personel')).closest('section')!;
    const satirA = within(tablo).getByText('IM-A').closest('tr')!;
    expect(within(satirA).getAllByRole('cell')[1]!.className).toBe('tc-vr-eksik');
    const satirB = within(tablo).getByText('IM-B').closest('tr')!;
    expect(within(satirB).getAllByRole('cell')[1]!.className).toBe('');
    expect(within(satirB).getAllByRole('cell')[2]!.textContent).toBe('1');
    const liste = screen.getByRole('table', { name: 'Personel' });
    expect(within(screen.getByText('Deneme Kişi').closest('tr')!).getByText('Gündüz 08:00–16:00')).toBeTruthy();
    expect(within(screen.getByText('Deneme Öteki').closest('tr')!).getByText('Seçilmedi')).toBeTruthy();
    expect(within(liste).queryByRole('combobox')).toBeNull();
    expect(within(liste).queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Toplu vardiya atama' })).toBeNull();
    expect(screen.getByRole('link', { name: 'İstasyonlar > Personel' }).getAttribute('href')).toBe('/istasyonlar/personel');
    expect(postlar(cagrilar)).toHaveLength(0);
  });

  // Tek tanım: aynı veride İstasyonlar sayfası (Istasyonlar.test.tsx) da aynı sayıyı gösterir.
  it('vardiya başına personel: vardiyası seçilmeyen kişi iş merkezinin her açık vardiyasında sayılır', async () => {
    const takvim: TakvimCevabi = {
      ...TAKVIM,
      matris: [{ isMerkeziId: 10, gun: 1, vardiyaId: 1 }, { isMerkeziId: 10, gun: 1, vardiyaId: 2 }],
      kadro: [
        { isMerkeziId: 10, vardiyaId: null, kisiIdleri: [8, 9] },
        { isMerkeziId: 10, vardiyaId: 1, kisiIdleri: [7, 8, 9] },
        { isMerkeziId: 10, vardiyaId: 2, kisiIdleri: [8, 9] },
      ],
    };
    const personel: VardiyaPersoneliCevabi = {
      personel: [
        { kisiId: 7, ad: 'Deneme Kişi', istasyonId: 3, isMerkeziId: 10, vardiyaId: 1 },
        { kisiId: 8, ad: 'Deneme Bir', istasyonId: 3, isMerkeziId: 10, vardiyaId: null },
        { kisiId: 9, ad: 'Deneme İki', istasyonId: 3, isMerkeziId: 10, vardiyaId: null },
      ],
    };
    sunucuKur(PLANLAMA, { 'GET /vardiya-takvimi': () => json(200, takvim), 'GET /vardiya-personeli': () => json(200, personel) });
    ac('personel');
    const tablo = (await screen.findByText('Vardiya başına personel')).closest('section')!;
    const satir = within(tablo).getByText('IM-A').closest('tr')!;
    expect(within(satir).getAllByRole('cell').map((h) => h.textContent)).toEqual(['3', '2', '2']);
    // Sayıya dokununca liste o hücrenin kişilerine süzülür.
    fireEvent.click(within(satir).getByRole('button', { name: 'IM-A Akşam: 2 kişiyi listele' }));
    expect(screen.queryByText('Deneme Kişi')).toBeNull();
    expect(screen.getByText('Deneme Bir')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Süzgeci temizle' }));
    expect(screen.getByText('Deneme Kişi')).toBeTruthy();
  });

  it('toplu matris: seçilen iş merkezlerine seçilen gün ve vardiya tek komutla eklenir; "yalnız bunlar" ve kopyalama iki adımlıdır', async () => {
    const cagrilar = sunucuKur(PLANLAMA);
    ac();
    fireEvent.click(await screen.findByLabelText('IM-A seç'));
    fireEvent.click(screen.getByLabelText('IM-B seç'));
    const cubuk = screen.getByRole('region', { name: 'Toplu düzenleme' });
    expect(within(cubuk).getByText('2 iş merkezi seçili')).toBeTruthy();
    const ekle = within(cubuk).getByRole('button', { name: 'Ekle' }) as HTMLButtonElement;
    expect(ekle.disabled).toBe(true);
    fireEvent.click(within(cubuk).getByRole('button', { name: 'Hafta sonu' }));
    fireEvent.click(within(cubuk).getByRole('button', { name: /^Akşam/ }));
    fireEvent.click(ekle);
    await waitFor(() => expect(postlar(cagrilar)).toHaveLength(1));
    expect(postlar(cagrilar)[0]).toMatchObject({ yol: '/vardiya-matrisi/toplu-yaz', govde: { isMerkeziIdleri: [10, 11], gunler: [6, 7], vardiyaIdleri: [2], kip: 'ekle' } });
    fireEvent.click(within(cubuk).getByRole('button', { name: 'Yalnız bunlar olsun' }));
    expect(postlar(cagrilar)).toHaveLength(1);
    fireEvent.click(within(cubuk).getByRole('button', { name: 'Emin misin? Seçili günler yeniden yazılır' }));
    await waitFor(() => expect(postlar(cagrilar)).toHaveLength(2));
    expect(postlar(cagrilar)[1]!.govde).toMatchObject({ kip: 'ayarla' });
    fireEvent.click(within(cubuk).getByRole('button', { name: 'Seçimi bırak' }));
    expect(screen.queryByRole('region', { name: 'Toplu düzenleme' })).toBeNull();
  });

  it('toplu matris: kapsam dışı iş merkezi satırında yazılır; arama satırları süzer, "hepsini seç" yalnız görünenleri seçer', async () => {
    const cagrilar = sunucuKur(PLANLAMA, {
      'POST /vardiya-matrisi/kopyala': () => json(403, { kod: 'YETKI_YOK', mesaj: 'Bu istasyonun iş merkezinde çalışma yetkiniz yok.', ayrinti: { isMerkeziIdleri: [11] } } satisfies HataGovdesi),
    });
    ac();
    fireEvent.change(await screen.findByLabelText('İş merkezi ara'), { target: { value: 'im-b' } });
    expect(screen.queryByLabelText('IM-A seç')).toBeNull();
    fireEvent.click(screen.getByLabelText('Görünen iş merkezlerinin hepsini seç'));
    const cubuk = screen.getByRole('region', { name: 'Toplu düzenleme' });
    expect(within(cubuk).getByText('1 iş merkezi seçili')).toBeTruthy();
    fireEvent.change(within(cubuk).getByLabelText('Haftasını kopyala'), { target: { value: '10' } });
    fireEvent.click(within(cubuk).getByRole('button', { name: 'Seçilenlere kopyala' }));
    fireEvent.click(within(cubuk).getByRole('button', { name: 'Emin misin? Seçilenlerin haftası değişir' }));
    await waitFor(() => expect(postlar(cagrilar)).toHaveLength(1));
    expect(postlar(cagrilar)[0]).toMatchObject({ yol: '/vardiya-matrisi/kopyala', govde: { kaynakIsMerkeziId: 10, hedefIsMerkeziIdleri: [11] } });
    const satir = (await screen.findByText('Yetkin yok, değişmedi')).closest('tr')!;
    expect(within(satir).getByText('IM-B')).toBeTruthy();
  });

  it('yazma yetkisi olmayan kişide seçim kutusu ve toplu düzenleme yoktur', async () => {
    sunucuKur(IZLEYEN);
    ac();
    await screen.findByRole('img', { name: 'IM-A Pzt: Gündüz, Akşam' });
    expect(screen.queryByLabelText('IM-A seç')).toBeNull();
    cleanup();
    sunucuKur(IZLEYEN);
    ac('personel');
    await screen.findByText('Deneme Kişi');
    expect(screen.queryByRole('link', { name: 'İstasyonlar > Personel' })).toBeNull();
  });

  it('personel: süzgeç ve arama listeyi daraltır; özetteki sayı listeyi süzer', async () => {
    sunucuKur(PLANLAMA);
    ac('personel');
    await screen.findByText('Deneme Kişi');
    fireEvent.change(screen.getByLabelText('Vardiya'), { target: { value: 'yok' } });
    expect(screen.queryByText('Deneme Kişi')).toBeNull();
    expect(screen.getByText('Deneme Öteki')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Süzgeci temizle' }));
    fireEvent.change(screen.getByLabelText('Personel ara'), { target: { value: 'öteki' } });
    expect(screen.queryByText('Deneme Kişi')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Süzgeci temizle' }));
    fireEvent.click(screen.getByRole('button', { name: 'IM-A Gündüz: 1 kişiyi listele' }));
    expect(screen.getByText('Deneme Kişi')).toBeTruthy();
    expect(screen.queryByText('Deneme Öteki')).toBeNull();
  });

  it('4925: İK sayfasını açamayan yetkili kişi düzeni Vardiya ekranında yazar, İK bağlantısı görmez; yetkisiz kişi yazamaz', async () => {
    const cagrilar = sunucuKur(PLANLAMA);
    ac('duzen', '/vardiya');
    const hucre = await screen.findByRole('button', { name: 'IM-A Pzt: Gündüz, Akşam' });
    expect(screen.queryByRole('link', { name: "İK'da düzenle" })).toBeNull();
    fireEvent.click(hucre);
    fireEvent.click(await screen.findByRole('switch', { name: 'IM-A Pzt Gündüz' }));
    await waitFor(() => expect(postlar(cagrilar).at(-1)).toMatchObject({ yol: '/vardiya-matrisi/degistir', govde: { isMerkeziId: 10, gun: 1, vardiyaId: 1, acik: false } }));
    expect((screen.getByLabelText('Gündüz adı') as HTMLInputElement).disabled).toBe(false);
    cleanup();
    // Yalnız tanım yazan kişi matrisi burada da değiştiremez (2452-1 a).
    sunucuKur({ ...PLANLAMA, islemler: ['sayfa.vardiya', 'vardiya.tanim-yaz'] });
    ac('duzen', '/vardiya');
    await screen.findByRole('img', { name: 'IM-A Pzt: Gündüz, Akşam' });
    expect(screen.queryByRole('button', { name: 'IM-A Pzt: Gündüz, Akşam' })).toBeNull();
    expect((screen.getByLabelText('Gündüz adı') as HTMLInputElement).disabled).toBe(false);
  });

  it('1934 a: İK sayfasını açabilen kişi düzeni yalnız İK adresinde yazar; Vardiya ve İstasyonlar adresinde İK bağlantısı çıkar', async () => {
    for (const yol of ['/vardiya', '/istasyonlar/vardiyalar']) {
      const cagrilar = sunucuKur(IK_ACAN);
      ac('duzen', yol);
      const hucre = await screen.findByRole('img', { name: 'IM-A Pzt: Gündüz, Akşam' });
      expect(screen.queryByRole('button', { name: 'Tümünü temizle' })).toBeNull();
      expect(screen.queryByLabelText('IM-A seç')).toBeNull();
      expect(screen.getByRole('link', { name: "İK'da düzenle" }).getAttribute('href')).toBe('/ik/vardiya');
      fireEvent.click(hucre);
      expect(postlar(cagrilar)).toHaveLength(0);
      cleanup();
    }
    sunucuKur(IK_ACAN);
    ac('duzen', '/ik/vardiya');
    expect(await screen.findByRole('button', { name: 'IM-A Pzt: Gündüz, Akşam' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: "İK'da düzenle" })).toBeNull();
    cleanup();
    sunucuKur(IZLEYEN);
    ac('duzen', '/vardiya');
    await screen.findByRole('img', { name: 'IM-A Pzt: Gündüz, Akşam' });
    expect(screen.queryByRole('link', { name: "İK'da düzenle" })).toBeNull();
  });

  it('2452, 4925: İK adresinde vardiya.tanim-yaz taşıyan kişi tanımı ve ofis mesaisini yazar, matrisi yazamaz; geçerli mesai sırayla gösterilir', async () => {
    const cagrilar = sunucuKur(IK);
    ac('duzen', '/ik/vardiya');
    expect(await screen.findByRole('img', { name: 'IM-A Pzt: Gündüz, Akşam' })).toBeTruthy();
    expect(screen.getByText(/Haftalık vardiya düzenini vardiya yazma yetkisi olanlar/)).toBeTruthy();
    const bolum = screen.getByRole('region', { name: 'Ofis ve departman mesaisi' });
    const sali = within(bolum).getByRole('button', { name: 'Gündüz Sal' });
    expect(sali.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(bolum).getByRole('button', { name: 'Gündüz Çar' }));
    await waitFor(() => expect(postlar(cagrilar).at(-1)).toMatchObject({ yol: '/vardiya-gunleri/degistir', govde: { vardiyaId: 1, gunler: [1, 2, 3] } }));
    expect(await within(bolum).findByText('Gündüz (departman)')).toBeTruthy();
    expect(within(bolum).getByText('İK ayarı (pazartesi-cuma)')).toBeTruthy();
    fireEvent.change(within(bolum).getByLabelText('Deneme satış'), { target: { value: '2' } });
    await waitFor(() => expect(postlar(cagrilar).at(-1)).toMatchObject({ yol: '/departman-vardiyalari/6/belirle', govde: { vardiyaId: 2 } }));
    fireEvent.change(within(bolum).getByLabelText('Deneme Ofis vardiyası'), { target: { value: '2' } });
    await waitFor(() => expect(postlar(cagrilar).at(-1)).toMatchObject({ yol: '/kisi-vardiyalari/20/belirle', govde: { vardiyaId: 2 } }));
    fireEvent.change(within(bolum).getByLabelText('Tesis varsayılanı'), { target: { value: '1' } });
    await waitFor(() => expect(postlar(cagrilar).at(-1)).toMatchObject({ yol: '/vardiya-varsayilani/belirle', govde: { vardiyaId: 1 } }));
    expect(postlar(cagrilar).some((c) => c.yol.startsWith('/vardiya-matrisi'))).toBe(false);
    cleanup();
    // Ofis bölümü yalnız İK adresindedir; Vardiya adresinde istek de atılmaz.
    const okuma = sunucuKur(PLANLAMA);
    ac('duzen', '/vardiya');
    await screen.findByRole('button', { name: 'IM-A Pzt: Gündüz, Akşam' });
    expect(screen.queryByRole('region', { name: 'Ofis ve departman mesaisi' })).toBeNull();
    expect(okuma.some((c) => c.yol === '/vardiya-ofis')).toBe(false);
  });

  it('çalışma takvimi seçilen kaynağın günlerini ve aralıklarını gösterir; bağlı olmayan kaynakta takvim yoktur', async () => {
    const tarihler = Array.from({ length: 14 }, (_, i) => `2026-10-${String(10 + i).padStart(2, '0')}`);
    const dolu: CalismaTakvimiCevabi = {
      takvim: {
        isMerkeziId: 10, vardiyaId: null,
        gunler: tarihler.map((tarih) => ({ tarih, dakika: tarih === '2026-10-12' ? 450 : 0, kapali: tarih === '2026-10-13' ? { tur: 'kapali', ad: null } : null })),
        araliklar: [{ baslangic: new Date(2026, 9, 12, 8, 0).toISOString(), bitis: new Date(2026, 9, 12, 12, 0).toISOString() }],
      },
    };
    let cevap: CalismaTakvimiCevabi = dolu;
    const cagrilar = sunucuKur(PLANLAMA, { 'GET /calisma-takvimi': () => json(200, cevap) });
    ac('takvim');
    const secim = await screen.findByLabelText('Kaynak') as HTMLSelectElement;
    expect(secim.value).toBe('is-merkezi:10');
    expect(await screen.findByText('08:00–12:00')).toBeTruthy();
    expect(screen.getByRole('table').closest('.tc-vr-matris-kap')).toBeTruthy();
    expect(screen.getByText('7,5 sa')).toBeTruthy();
    expect(screen.getByText('Kapalı')).toBeTruthy();
    expect(cagrilar.some((c) => c.yol === '/calisma-takvimi?tur=is-merkezi&id=10&baslangic=2026-10-10&bitis=2026-10-23')).toBe(true);
    cevap = { takvim: null };
    fireEvent.change(secim, { target: { value: 'kisi:8' } });
    expect(await screen.findByText('Bu kaynak bir iş merkezine bağlı değil; takvimi yok.')).toBeTruthy();
  });

  it('saat alanı 24 saatlik metindir: odak çıkınca normalleşip kaydedilir, geçersiz metin kaydedilmez ve eski değere döner', async () => {
    const cagrilar = sunucuKur(PLANLAMA);
    ac();
    const alan = await screen.findByLabelText('Gündüz başlangıç') as HTMLInputElement;
    expect(alan.type).toBe('text');
    expect(alan.value).toBe('08:00');
    fireEvent.change(alan, { target: { value: '04:00 PM' } });
    fireEvent.blur(alan);
    expect(alan.value).toBe('08:00');
    expect(postlar(cagrilar)).toHaveLength(0);
    fireEvent.change(alan, { target: { value: '9:30' } });
    expect(postlar(cagrilar)).toHaveLength(0);
    fireEvent.blur(alan);
    await waitFor(() => expect(postlar(cagrilar)).toHaveLength(1));
    expect(postlar(cagrilar)[0]).toMatchObject({ yol: '/vardiyalar/1/guncelle', govde: { baslangic: '09:30', bitis: '16:00', surum: 4 } });
  });

  it('art arda iki saat değişikliği sırayla gider: ikincisi ilkinin yanıtındaki sürüm ve değerle kurulur', async () => {
    const cagrilar = sunucuKur(PLANLAMA, {
      'POST /vardiyalar/1/guncelle': () => {
        const govde = postlar(cagrilar).at(-1)?.govde as { baslangic: string; bitis: string; surum: number };
        const [ilk, ...diger] = TAKVIM.vardiyalar;
        return json(200, { ...TAKVIM, vardiyalar: [{ ...ilk!, baslangic: govde.baslangic, bitis: govde.bitis, surum: govde.surum + 1 }, ...diger] } satisfies TakvimCevabi);
      },
    });
    ac();
    const bas = await screen.findByLabelText('Gündüz başlangıç');
    const bit = screen.getByLabelText('Gündüz bitiş');
    fireEvent.change(bas, { target: { value: '22:00' } });
    fireEvent.blur(bas);
    fireEvent.change(bit, { target: { value: '06:00' } });
    fireEvent.blur(bit);
    await waitFor(() => expect(postlar(cagrilar)).toHaveLength(2));
    expect(postlar(cagrilar)[0]).toMatchObject({ govde: { baslangic: '22:00', bitis: '16:00', surum: 4 } });
    expect(postlar(cagrilar)[1]).toMatchObject({ govde: { baslangic: '22:00', bitis: '06:00', surum: 5 } });
  });

  it('mola satırı düğmeyle açılır; eklenince gövdeye girer, vazgeçilince kapanır', async () => {
    const cagrilar = sunucuKur(PLANLAMA);
    ac();
    const kart = await screen.findByLabelText('Akşam vardiyası');
    expect(within(kart).queryByLabelText('Mola başlangıç')).toBeNull();
    fireEvent.click(within(kart).getByRole('button', { name: 'Mola ekle' }));
    fireEvent.click(within(kart).getByRole('button', { name: 'Vazgeç' }));
    expect(within(kart).queryByLabelText('Mola başlangıç')).toBeNull();
    fireEvent.click(within(kart).getByRole('button', { name: 'Mola ekle' }));
    fireEvent.click(within(kart).getByRole('button', { name: 'Ekle' }));
    expect(postlar(cagrilar)).toHaveLength(0);
    fireEvent.change(within(kart).getByLabelText('Mola başlangıç'), { target: { value: '20:00' } });
    fireEvent.blur(within(kart).getByLabelText('Mola başlangıç'));
    fireEvent.change(within(kart).getByLabelText('Mola bitiş'), { target: { value: '20:30' } });
    fireEvent.blur(within(kart).getByLabelText('Mola bitiş'));
    fireEvent.click(within(kart).getByRole('button', { name: 'Ekle' }));
    await waitFor(() => expect(postlar(cagrilar)).toHaveLength(1));
    expect(postlar(cagrilar)[0]).toMatchObject({ yol: '/vardiyalar/2/guncelle', govde: { molalar: [{ baslangic: '20:00', bitis: '20:30' }], surum: 1 } });
    expect(within(kart).queryByLabelText('Mola başlangıç')).toBeNull();
  });

  it('çalışma takvimi başlangıcı GG.AA.YYYY yazılır ve ISO olarak sorgulanır', async () => {
    const cagrilar = sunucuKur(PLANLAMA, { 'GET /calisma-takvimi': () => json(200, { takvim: null }) });
    ac('takvim');
    const alan = await screen.findByDisplayValue('10.10.2026');
    fireEvent.change(alan, { target: { value: '20.10.2026' } });
    fireEvent.blur(alan);
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/calisma-takvimi?tur=is-merkezi&id=10&baslangic=2026-10-20&bitis=2026-11-02')).toBe(true));
  });

  it('tarih alanı yazarken uygulanmaz; Enter ve odak çıkışı tamamlanmış değeri uygular, boşaltılan alan eski değere döner', async () => {
    const cagrilar = sunucuKur(PLANLAMA, { 'GET /calisma-takvimi': () => json(200, { takvim: null }) });
    ac('takvim');
    const alan = await screen.findByDisplayValue('10.10.2026') as HTMLInputElement;
    const okunan = () => cagrilar.filter((c) => c.yol.startsWith('/calisma-takvimi')).length;
    await waitFor(() => expect(okunan()).toBeGreaterThan(0));
    const once = okunan();
    alan.focus();
    fireEvent.change(alan, { target: { value: '2.1.2026' } });
    expect(okunan()).toBe(once);
    fireEvent.keyDown(alan, { key: 'Enter' });
    await waitFor(() => expect(cagrilar.some((c) => c.yol.includes('baslangic=2026-01-02'))).toBe(true));
    expect(alan.value).toBe('02.01.2026');
    fireEvent.change(alan, { target: { value: '' } });
    fireEvent.blur(alan);
    expect(alan.value).toBe('02.01.2026');
  });

  it('VRD-7: reddedilen saat Enter ve sonraki odak çıkışlarında tek istek gönderir', async () => {
    const cagrilar = sunucuKur(PLANLAMA, {
      'POST /vardiyalar/1/guncelle': () => json(400, { kod: 'GECERSIZ', mesaj: 'Başlangıç ve bitiş aynı olamaz.' } satisfies HataGovdesi),
    });
    ac();
    const alan = await screen.findByLabelText('Gündüz bitiş') as HTMLInputElement;
    alan.focus();
    fireEvent.change(alan, { target: { value: '08:00' } });
    fireEvent.keyDown(alan, { key: 'Enter' });
    expect(document.activeElement).not.toBe(alan);
    fireEvent.blur(alan);
    alan.focus();
    alan.blur();
    expect(await screen.findAllByText('Başlangıç ve bitiş aynı olamaz.')).toHaveLength(1);
    expect(postlar(cagrilar)).toHaveLength(1);
  });

  it('VRD-7: boş mola ve boş kapalı gün tarihi alan iletisi verir, istek gitmez', async () => {
    const cagrilar = sunucuKur(PLANLAMA);
    ac();
    const kart = await screen.findByLabelText('Akşam vardiyası');
    fireEvent.click(within(kart).getByRole('button', { name: 'Mola ekle' }));
    fireEvent.click(within(kart).getByRole('button', { name: 'Ekle' }));
    expect(within(kart).getByRole('alert').textContent).toContain('başlangıç ve bitiş saatini');
    fireEvent.change(within(kart).getByLabelText('Mola başlangıç'), { target: { value: '20:00' } });
    fireEvent.blur(within(kart).getByLabelText('Mola başlangıç'));
    expect(within(kart).queryByRole('alert')).toBeNull();
    const tatil = screen.getByLabelText('Tatiller ve kapalı günler');
    fireEvent.click(within(tatil).getByRole('button', { name: 'Tarih ekle' }));
    expect(within(tatil).getByRole('alert').textContent).toContain('GG.AA.YYYY');
    expect(postlar(cagrilar)).toHaveLength(0);
  });

  it('VRD-7: vardiya kartları başlangıç saatine göre sıralanır', async () => {
    sunucuKur(PLANLAMA, {
      'GET /vardiya-takvimi': () => json(200, { ...TAKVIM, vardiyalar: [
        { ...TAKVIM.vardiyalar[1]!, id: 3, ad: 'Gece', baslangic: '00:00', bitis: '08:00' }, ...TAKVIM.vardiyalar].reverse() } satisfies TakvimCevabi),
    });
    ac();
    await screen.findByLabelText('Gece vardiyası');
    const kartlar = screen.getByLabelText('Vardiya saatleri ve molalar').querySelectorAll('.tc-vr-kart');
    expect([...kartlar].map((k) => k.getAttribute('aria-label'))).toEqual(['Gece vardiyası', 'Gündüz vardiyası', 'Akşam vardiyası']);
  });

  it('vardiya saatinde bir hane silip düzeltmek değeri kaydırmaz; boşaltılan saat eski değere döner', async () => {
    const cagrilar = sunucuKur(PLANLAMA);
    ac();
    const alan = await screen.findByLabelText('Gündüz bitiş') as HTMLInputElement;
    fireEvent.change(alan, { target: { value: '16:0' } });
    fireEvent.change(alan, { target: { value: '16:00' } });
    fireEvent.change(alan, { target: { value: '' } });
    fireEvent.blur(alan);
    expect(alan.value).toBe('16:00');
    expect(postlar(cagrilar)).toHaveLength(0);
  });

  it('makine listesi yalnız istasyon sayfasını görene ya da istasyon yazana istenir', async () => {
    const yetkisiz = sunucuKur(PLANLAMA);
    ac('takvim');
    await screen.findByLabelText('Kaynak');
    await waitFor(() => expect(yetkisiz.some((c) => c.yol === '/istasyonlar/secim')).toBe(true));
    expect(yetkisiz.some((c) => c.yol === '/makineler')).toBe(false);
    cleanup();
    const yetkili = sunucuKur({ ...PLANLAMA, islemler: [...PLANLAMA.islemler, 'sayfa.istasyonlar'] });
    ac('takvim');
    await waitFor(() => expect(yetkili.some((c) => c.yol === '/makineler')).toBe(true));
  });

  describe('çalışma takvimi: istasyon ve makine', () => {
    const SECIM: IstasyonSecimiCevabi = {
      gruplar: [{ isMerkeziId: 10, isMerkeziKod: 'IM-A', isMerkeziAd: 'Deneme A', istasyonlar: [{ id: 3, kod: 'IS-1', ad: 'Deneme istasyon', isMerkeziId: 10, tip: 'talasli', aktif: true }] }],
    };
    const MAKINELER: MakinelerCevabi = {
      makineler: [
        { id: 5, kod: 'MK-1', ad: 'Deneme makine', tur: null, markaModel: null, seriNo: null, istasyonId: 3, baglantiTuru: null, baglantiAdresi: null, aktif: true, surum: 1 },
        { id: 6, kod: 'MK-P', ad: 'Deneme pasif makine', tur: null, markaModel: null, seriNo: null, istasyonId: null, baglantiTuru: null, baglantiAdresi: null, aktif: false, surum: 1 },
      ],
    };
    const takvimCevabi: CalismaTakvimiCevabi = { takvim: null };

    it('istasyonlar ve aktif makineler kaynak listesine girer; seçilince tür ve kimlikle okunur', async () => {
      const cagrilar = sunucuKur(ISTASYON_OKUR, {
        'GET /istasyonlar/secim': () => json(200, SECIM),
        'GET /makineler': () => json(200, MAKINELER),
        'GET /calisma-takvimi': () => json(200, takvimCevabi),
      });
      ac('takvim');
      const secim = await screen.findByLabelText('Kaynak') as HTMLSelectElement;
      await screen.findByRole('option', { name: 'İstasyon: IS-1 Deneme istasyon' });
      await screen.findByRole('option', { name: 'Makine: MK-1 Deneme makine' });
      expect(screen.queryByRole('option', { name: /MK-P/ })).toBeNull();
      fireEvent.change(secim, { target: { value: 'istasyon:3' } });
      await waitFor(() => expect(cagrilar.some((c) => c.yol === '/calisma-takvimi?tur=istasyon&id=3&baslangic=2026-10-10&bitis=2026-10-23')).toBe(true));
      fireEvent.change(secim, { target: { value: 'makine:5' } });
      await waitFor(() => expect(cagrilar.some((c) => c.yol === '/calisma-takvimi?tur=makine&id=5&baslangic=2026-10-10&bitis=2026-10-23')).toBe(true));
      expect(await screen.findByText('Bu kaynak bir iş merkezine bağlı değil; takvimi yok.')).toBeTruthy();
    });

    it('makine listesi okunamazsa (yetki) istasyonlar ve iş merkezleri seçilebilir kalır', async () => {
      sunucuKur(ISTASYON_OKUR, {
        'GET /istasyonlar/secim': () => json(200, SECIM),
        'GET /makineler': () => json(403, { kod: 'YETKI_YOK', mesaj: 'Yetkiniz yok.' } satisfies HataGovdesi),
      });
      ac('takvim');
      await screen.findByRole('option', { name: 'İstasyon: IS-1 Deneme istasyon' });
      expect(screen.getByRole('option', { name: 'İş merkezi: IM-A Deneme A' })).toBeTruthy();
      expect(screen.queryByRole('option', { name: /Makine:/ })).toBeNull();
    });
  });
});

describe('4931: geçmişi düzelt', () => {
  const GECMIS_YAZAN: Kullanici = { ...PLANLAMA, islemler: [...PLANLAMA.islemler, 'vardiya.gecmis-yaz'] };
  const uclar = {
    'GET /vardiya-duzeltmeleri': () => json(200, { duzeltmeler: [DUZELTME] }),
    'POST /vardiya-duzeltmeleri/ozet': () => json(200, OZET),
    'POST /vardiya-duzeltmeleri': () => json(200, { duzeltmeler: [] }),
    'POST /vardiya-duzeltmeleri/3/geri-al': () => json(200, { duzeltmeler: [] }),
  };
  const gecmiseGec = async () => { fireEvent.click(await screen.findByRole('button', { name: 'Geçmişi düzelt' })); };
  const tarihYaz = (ad: string, metin: string) => { const a = screen.getByLabelText(ad); fireEvent.change(a, { target: { value: metin } }); fireEvent.blur(a); };

  it('yetkisi olmayan, düzeni yazamayan ve başka adreste okuyan kişi seçimi görmez', async () => {
    const denenen: [Kullanici, 'duzen' | 'personel', string?][] = [
      [PLANLAMA, 'duzen'], [{ ...IZLEYEN, islemler: ['sayfa.vardiya', 'vardiya.gecmis-yaz'] }, 'duzen'],
      [{ ...GECMIS_YAZAN, islemler: [...GECMIS_YAZAN.islemler, 'sayfa.ik'] }, 'duzen', '/vardiya'], [PLANLAMA, 'personel'],
    ];
    for (const [kim, ekran, yol] of denenen) {
      sunucuKur(kim);
      ac(ekran, yol);
      await screen.findByText(ekran === 'duzen' ? 'Haftalık vardiya matrisi' : 'Personelin vardiyası');
      expect(screen.queryByRole('button', { name: 'Geçmişi düzelt' })).toBeNull();
      cleanup();
    }
  });

  it('seçilen günün düzeni açılır; değişiklik taslakta kalır, özet ve gerekçeden sonra tek istekle yazılır', async () => {
    const cagrilar = sunucuKur(GECMIS_YAZAN, uclar);
    ac();
    await gecmiseGec();
    tarihYaz('İlk gün', '01.10.2026');
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/vardiya-takvimi?tarih=2026-10-01')).toBe(true));
    await screen.findByRole('button', { name: 'IM-A Pzt: Akşam' });
    expect(screen.queryByText('Hafta')).toBeNull();
    expect(screen.queryByText(/Tatiller ve kapalı günler/)).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Değişiklik yok' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'IM-A Pzt: Akşam' }));
    expect((await screen.findByText(/Değişiklik taslağa eklenir, kaydedince geçerli olur/)).textContent).not.toContain('hemen kaydedilir');
    fireEvent.click(screen.getByRole('switch', { name: 'IM-A Pzt Gündüz' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tamam' }));
    await screen.findByRole('button', { name: 'IM-A Pzt: Gündüz, Akşam' });
    expect(postlar(cagrilar)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Düzeltmeyi kaydet (1)' }));
    const pencere = await screen.findByRole('dialog');
    for (const m of ['Deneme A, Pzt: Gündüz, Akşam', /Eylül 2026/, /2 fazla mesai/, /1 düzeltme var/, /günlük hedefler değişmez/]) expect(within(pencere).getByText(m)).toBeTruthy();
    const kaydet = within(pencere).getByRole<HTMLButtonElement>('button', { name: 'Kaydet' });
    expect(kaydet.disabled).toBe(true);
    fireEvent.change(within(pencere).getByLabelText(/Gerekçe/), { target: { value: ' Yanlış girilmiş ' } });
    fireEvent.click(kaydet);
    await screen.findByText('Düzeltme kaydedildi.');
    const satirlar = [{ tur: 'matris', hedefId: 10, gun: 1, deger: [1, 2] }];
    expect(postlar(cagrilar).map((p) => [p.yol, p.govde])).toEqual([
      ['/vardiya-duzeltmeleri/ozet', { ilkGun: '2026-10-01', sonGun: '2026-10-09', satirlar }],
      ['/vardiya-duzeltmeleri', { ilkGun: '2026-10-01', sonGun: '2026-10-09', satirlar, gerekce: 'Yanlış girilmiş' }],
    ]);
    expect(await screen.findByRole('button', { name: 'Değişiklik yok' })).toBeTruthy();
  });

  it('"Bundan sonra da geçerli" son günü boş ve vardiyanın okunan sürümünü yollar; başkası değiştirdiyse taslak kalır', async () => {
    const cagrilar = sunucuKur(GECMIS_YAZAN, {
      ...uclar,
      'POST /vardiya-duzeltmeleri': () => json(409, { kod: 'CAKISMA', mesaj: 'Kayıt değişti.', ayrinti: { neden: 'eski-surum' } }),
    });
    ac();
    await gecmiseGec();
    fireEvent.click(screen.getByLabelText('Bundan sonra da geçerli'));
    expect(screen.queryByLabelText('Son gün')).toBeNull();
    tarihYazSaat(await screen.findByLabelText('Gündüz bitiş'), '17:00');
    fireEvent.click(await screen.findByRole('button', { name: 'Düzeltmeyi kaydet (1)' }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText(/Bugünkü düzen de değişir/)).toBeTruthy();
    fireEvent.change(within(pencere).getByLabelText(/Gerekçe/), { target: { value: 'ORN' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await screen.findByText(/başka biri değiştirdi/);
    expect(postlar(cagrilar).at(-1)!.govde).toMatchObject({ ilkGun: '2026-10-09', sonGun: null, vardiyaSurumleri: { 1: 4 } });
    expect(await screen.findByRole('button', { name: 'Düzeltmeyi kaydet (1)' })).toBeTruthy();
  });
  const tarihYazSaat = (a: HTMLElement, metin: string) => { fireEvent.change(a, { target: { value: metin } }); fireEvent.blur(a); };

  it('yanlış aralıkta neden yazar ve kaydettirmez; kaydedilmemiş değişiklikle "Bugünden"e dönmek sorar', async () => {
    sunucuKur(GECMIS_YAZAN, uclar);
    ac();
    await gecmiseGec();
    await vardiyayiDegistir('IM-A Pzt', 'Gündüz');
    fireEvent.click(await screen.findByRole('button', { name: 'Değişiklikleri sil' }));
    expect(screen.getByRole('button', { name: 'IM-A Pzt: Akşam' })).toBeTruthy();
    await vardiyayiDegistir('IM-A Pzt', 'Gündüz');
    tarihYaz('Son gün', '10.10.2026');
    expect(screen.getByRole('alert').textContent).toContain('Son gün en geç dün olabilir.');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Düzeltmeyi kaydet (1)' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Bugünden' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Kaydetmeden çık' }));
    expect(await screen.findByText('Hafta')).toBeTruthy();
    expect(screen.queryByText('Hangi günler düzeltilecek?')).toBeNull();
  });

  it('vardiya saatleri ve ofis listesi seçilen günün değerlerini gösterir', async () => {
    const [ilkVardiya, ...oteki] = GECMIS_GUN.vardiyalar;
    const eski = { ...GECMIS_GUN, vardiyalar: [{ ...ilkVardiya!, bitis: '14:00' }, ...oteki], kisiVardiyalari: [{ kisiId: 20, vardiyaId: 2 }] };
    sunucuKur({ ...GECMIS_YAZAN, islemler: [...GECMIS_YAZAN.islemler, 'ik.oku', 'vardiya.tanim-yaz'] }, { ...uclar, 'GET /vardiya-takvimi?tarih': () => json(200, eski) });
    ac();
    expect((await screen.findByLabelText<HTMLInputElement>('Gündüz bitiş')).value).toBe('16:00');
    expect((await screen.findByLabelText<HTMLSelectElement>('Deneme Ofis vardiyası')).value).toBe('');
    await gecmiseGec();
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Gündüz bitiş').value).toBe('14:00'));
    expect((await screen.findByLabelText<HTMLSelectElement>('Deneme Ofis vardiyası')).value).toBe('2');
  });

  it('kaydedilmemiş düzeltme başka ekrana gidip dönünce durur, tarayıcı çıkışta sorar; başka kişiye ve boş kipe taşınmaz', async () => {
    const cikisSorar = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
    sunucuKur(GECMIS_YAZAN, uclar);
    ac();
    await gecmiseGec();
    expect(cikisSorar()).toBe(false);
    cleanup();
    ac();
    expect((await screen.findByRole('button', { name: 'Bugünden' })).getAttribute('aria-pressed')).toBe('true');
    await gecmiseGec();
    tarihYaz('İlk gün', '01.10.2026');
    await vardiyayiDegistir('IM-A Pzt', 'Gündüz');
    await screen.findByRole('button', { name: 'Düzeltmeyi kaydet (1)' });
    cleanup();
    expect(cikisSorar()).toBe(true);
    sunucuKur({ ...GECMIS_YAZAN, id: GECMIS_YAZAN.id + 1 }, uclar);
    ac();
    expect((await screen.findByRole('button', { name: 'Bugünden' })).getAttribute('aria-pressed')).toBe('true');
    cleanup();
    sunucuKur(GECMIS_YAZAN, uclar);
    ac();
    await screen.findByRole('button', { name: 'Düzeltmeyi kaydet (1)' });
    expect(screen.getByLabelText<HTMLInputElement>('İlk gün').value).toBe('01.10.2026');
    fireEvent.click(screen.getByRole('button', { name: 'Değişiklikleri sil' }));
    expect(cikisSorar()).toBe(false);
  });

  it('yapılan düzeltme gerekçesiyle listelenir ve gerekçeyle geri alınır', async () => {
    const cagrilar = sunucuKur(GECMIS_YAZAN, uclar);
    ac();
    await gecmiseGec();
    const kayit = await screen.findByRole('listitem', { name: /01\.10\.2026/ });
    expect(kayit.textContent).toContain('Deneme A, Pzt: vardiya yok');
    expect(kayit.textContent).toContain('Yanlış girilmiş · Deneme Planlama, 10.10.2026 11:00');
    fireEvent.click(within(kayit).getByRole('button', { name: 'Geri al' }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText(/Bugünkü düzen değişmez/)).toBeTruthy();
    fireEvent.change(within(pencere).getByLabelText(/Gerekçe/), { target: { value: 'ORN vazgeçildi' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Geri al' }));
    await waitFor(() => expect(postlar(cagrilar).map((p) => [p.yol, p.govde])).toEqual([['/vardiya-duzeltmeleri/3/geri-al', { gerekce: 'ORN vazgeçildi' }]]));
  });

  it('personel ekranında kişinin geçmiş vardiyası seçilir; bugünkü vardiya burada yazılmaz', async () => {
    const cagrilar = sunucuKur({ ...GECMIS_YAZAN, islemler: ['sayfa.vardiya', 'vardiya.tanim-yaz', 'vardiya.gecmis-yaz'] }, uclar);
    ac('personel');
    await gecmiseGec();
    const secim = await screen.findByLabelText<HTMLSelectElement>('Deneme Kişi vardiyası');
    expect(secim.value).toBe('2');
    fireEvent.change(secim, { target: { value: 'yok' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Düzeltmeyi kaydet (1)' }));
    expect(within(await screen.findByRole('dialog')).getByText('Deneme Kişi: vardiya seçilmedi')).toBeTruthy();
    expect(postlar(cagrilar)[0]!.govde).toMatchObject({ satirlar: [{ tur: 'kisi', hedefId: 7, deger: null }] });
  });
});

describe('4931: ileri tarihten değişiklik', () => {
  // 10.10.2026 cumartesidir; önerilen ilk gün sonraki pazartesi.
  const BEKLEYEN: IleriListesi['degisiklikler'][number] = {
    ilkGun: '2026-10-19', yazan: 'Deneme Yazan', yazildi: '2026-10-10T08:00:00Z', durum: 'bekliyor', iptalEdilebilir: true,
    satirlar: [
      { id: 41, surum: 1, satir: { tur: 'matris', hedefId: 10, gun: 1, deger: [2] }, hedefAd: 'Deneme A', uygulanir: true },
      { id: 42, surum: 2, satir: { tur: 'kisi', hedefId: 7, deger: 2 }, hedefAd: 'Deneme Kişi', uygulanir: false },
    ],
  };
  const YOL = '/vardiya-ileri-degisiklikleri';
  const uclar = (...degisiklikler: IleriListesi['degisiklikler']) => ({
    [`GET ${YOL}`]: () => json(200, { degisiklikler }), [`POST ${YOL}`]: () => json(200, { degisiklikler }), [`POST ${YOL}/iptal`]: () => json(200, { degisiklikler: [] }),
  });
  const ileriyeGec = async () => { fireEvent.click(await screen.findByRole('button', { name: 'İleri tarihten' })); };
  const tarihYaz = (metin: string) => { const a = screen.getByLabelText('İlk gün'); fireEvent.change(a, { target: { value: metin } }); fireEvent.blur(a); };

  it('düzeni yazabilen kişi görür; yalnız okuyan ve başka adreste okuyan görmez ama bekleyenleri okur, iptal edemez', async () => {
    const okunan = { ...BEKLEYEN, iptalEdilebilir: false };
    for (const [kim, ekran, yol, gorur] of [[PLANLAMA, 'duzen', undefined, true], [PLANLAMA, 'personel', undefined, true], [IZLEYEN, 'duzen', undefined, false], [IK_ACAN, 'duzen', '/vardiya', false]] as const) {
      sunucuKur(kim, uclar(okunan));
      ac(ekran, yol);
      expect((await screen.findByRole('listitem', { name: /19\.10\.2026/ })).textContent).toContain('Deneme A, Pzt: Akşam');
      expect(screen.queryByRole('button', { name: 'İleri tarihten' }) !== null).toBe(gorur);
      expect(screen.queryByRole('button', { name: 'İptal et' })).toBeNull();
      cleanup();
    }
  });

  it('sonraki pazartesinin düzeni açılır; değişiklik taslakta kalır, onaydan sonra tek istekle ve gerekçesiz yazılır', async () => {
    const cagrilar = sunucuKur(PLANLAMA, uclar());
    ac();
    await ileriyeGec();
    expect(screen.getByLabelText<HTMLInputElement>('İlk gün').value).toBe('12.10.2026');
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/vardiya-takvimi?tarih=2026-10-12')).toBe(true));
    await vardiyayiDegistir('IM-A Pzt', 'Gündüz');
    expect(postlar(cagrilar)).toHaveLength(0);
    fireEvent.click(await screen.findByRole('button', { name: 'Değişikliği kaydet (1)' }));
    const pencere = await screen.findByRole('dialog');
    for (const m of ['Deneme A, Pzt: Gündüz, Akşam', '12.10.2026 Pzt', /Bugünkü düzen o güne kadar değişmez/]) expect(within(pencere).getByText(m)).toBeTruthy();
    expect(within(pencere).queryByText(/yerine geçer|daha sonraki değişikliği/)).toBeNull();
    expect(within(pencere).queryByLabelText(/Gerekçe/)).toBeNull();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await screen.findByText('Kaydedildi. Değişiklik 12.10.2026 Pzt günü başlar.');
    expect(postlar(cagrilar).map((p) => [p.yol, p.govde])).toEqual([[YOL, { ilkGun: '2026-10-12', satirlar: [{ tur: 'matris', hedefId: 10, gun: 1, deger: [1, 2] }] }]]);
    expect(postlar(cagrilar)[0]!.baslik[ISTEK_KIMLIGI_BASLIGI.toLowerCase()]).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Değişiklik yok' })).toBeTruthy();
  });

  it('R11: aynı günden bekleyen kaydın yerine geçeceği ve sonraki değişikliğin üstüne geleceği kaydetmeden yazılır', async () => {
    sunucuKur(PLANLAMA, uclar(BEKLEYEN));
    ac();
    await ileriyeGec();
    await vardiyayiDegistir('IM-A Pzt', 'Gündüz');
    fireEvent.click(await screen.findByRole('button', { name: 'Değişikliği kaydet (1)' }));
    expect(within(await screen.findByRole('dialog')).getByText(/daha sonraki değişikliği var \(19\.10\.2026 Pzt\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    tarihYaz('19.10.2026');
    fireEvent.click(await screen.findByRole('button', { name: 'Değişikliği kaydet (1)' }));
    expect(within(await screen.findByRole('dialog')).getByText('Aynı günden bekleyen 1 kaydın yerine geçer.')).toBeTruthy();
  });

  it('R11: bekleyen değişikliği olan kayıt bugün değişince ekran söyler; başka kayıtta ve uygulanmayacak satırda söylemez', async () => {
    const cagrilar = sunucuKur({ ...PLANLAMA, islemler: [...PLANLAMA.islemler, 'ik.oku'] }, uclar(BEKLEYEN));
    ac();
    await screen.findByRole('listitem', { name: /19\.10\.2026/ });
    await vardiyayiDegistir('IM-B Sal', 'Gündüz');
    await waitFor(() => expect(postlar(cagrilar)).toHaveLength(1));
    expect(screen.queryByText(/o günden itibaren onun değeri geçerli olur/)).toBeNull();
    await vardiyayiDegistir('IM-A Pzt', 'Gündüz');
    await screen.findByText(/bekleyen değişikliği var \(19\.10\.2026 Pzt\); o günden itibaren onun değeri geçerli olur/);
    expect(postlar(cagrilar)[1]).toMatchObject({ yol: '/vardiya-matrisi/degistir', govde: { isMerkeziId: 10, gun: 1, vardiyaId: 1, acik: false } });
  });

  it('R13: bekleyen kayıt yazanıyla ve uygulanmayacak satırıyla görünür; onaydan sonra tamamı iptal edilir', async () => {
    const cagrilar = sunucuKur(PLANLAMA, uclar(BEKLEYEN));
    ac();
    const kayit = await screen.findByRole('listitem', { name: /19\.10\.2026/ });
    expect(kayit.textContent).toContain('Deneme Yazan, 10.10.2026 11:00');
    expect(kayit.textContent).toContain('Deneme Kişi: Akşam (bu hâliyle uygulanmaz)');
    fireEvent.click(within(kayit).getByRole('button', { name: 'İptal et' }));
    expect(postlar(cagrilar)).toHaveLength(0);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'İptal et' }));
    await screen.findByText('Bekleyen değişiklik iptal edildi.');
    expect(postlar(cagrilar).map((p) => [p.yol, p.govde])).toEqual([[`${YOL}/iptal`, { kayitlar: [{ id: 41, surum: 1 }, { id: 42, surum: 2 }] }]]);
  });

  it('uygulanamayan ve okunamayan kayıt görünür, iptal düğmesi yoktur; kayıt yoksa bugünkü ekranda bölüm açılmaz', async () => {
    sunucuKur(PLANLAMA, uclar({ ...BEKLEYEN, durum: 'islenemedi', iptalEdilebilir: false, satirlar: [{ id: 43, surum: 2, satir: null, hedefAd: null, uygulanir: false }] }));
    ac();
    const kayit = await screen.findByRole('listitem', { name: /19\.10\.2026/ });
    expect(kayit.textContent).toMatch(/Uygulanamadı.*Kayıt 43 okunamadı.*eski biçimde.*yeniden gir/);
    expect(within(kayit).queryByRole('button')).toBeNull();
    cleanup();
    const cagrilar = sunucuKur(PLANLAMA, uclar());
    ac();
    await screen.findByText('Haftalık vardiya matrisi');
    await waitFor(() => expect(cagrilar.some((c) => c.yol === YOL)).toBe(true));
    expect(screen.queryByText('Bekleyen değişiklikler')).toBeNull();
  });

  it('birden çok kayıt bugünkü ekranda kapalı başlar, uygulanamayan başlıkta söylenir; ileri kipte hepsi açıktır, vardiya adı hatalı günde de okunur', async () => {
    const eski = { ...BEKLEYEN, ilkGun: '2026-10-09', durum: 'islenemedi' as const, iptalEdilebilir: false, satirlar: [{ ...BEKLEYEN.satirlar[1]!, id: 50 }] };
    sunucuKur(PLANLAMA, uclar(BEKLEYEN, eski));
    ac();
    const bolum = (await screen.findByText('Bekleyen değişiklikler, ilki 19.10.2026 Pzt')).closest('details')!;
    expect(bolum.open).toBe(false);
    expect(screen.getByText('1 değişiklik uygulanamadı; ayrıntısı listede.')).toBeTruthy();
    await ileriyeGec();
    tarihYaz('01.10.2026');
    await screen.findByText('İlk gün en erken yarın olabilir.');
    const kayit = await screen.findByRole('listitem', { name: /19\.10\.2026/ });
    expect(kayit.closest('details')).toBeNull();
    expect(kayit.textContent).toContain('Deneme A, Pzt: Akşam');
  });

  it('yanlış ilk günde neden yazar ve kaydettirmez; kip değiştirmek kaydedilmemiş değişikliği sorar', async () => {
    sunucuKur({ ...PLANLAMA, islemler: [...PLANLAMA.islemler, 'vardiya.gecmis-yaz'] }, { ...uclar(), 'GET /vardiya-duzeltmeleri': () => json(200, { duzeltmeler: [] }) });
    ac();
    await ileriyeGec();
    await vardiyayiDegistir('IM-A Pzt', 'Gündüz');
    for (const [gun, neden] of [['10.10.2026', 'İlk gün en erken yarın olabilir.'], ['12.10.2027', 'İlk gün en çok bir yıl sonrası olabilir.']] as const) {
      tarihYaz(gun);
      expect((await screen.findByText(neden)).getAttribute('role') ?? 'alert').toBe('alert');
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Önce ilk günü düzelt' }).disabled).toBe(true);
    }
    tarihYaz('11.10.2027');
    await screen.findByRole('button', { name: 'Değişikliği kaydet (1)' });
    fireEvent.click(screen.getByRole('button', { name: 'Geçmişi düzelt' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Vazgeç' }));
    expect(screen.getByRole('button', { name: 'İleri tarihten' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Geçmişi düzelt' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Kaydetmeden çık' }));
    expect(await screen.findByText('Hangi günler düzeltilecek?')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Değişiklik yok' })).toBeTruthy();
  });
});
