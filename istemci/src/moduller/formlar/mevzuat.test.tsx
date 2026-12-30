// @vitest-environment jsdom
// 4886 D4b: mevzuat ve standart kütüphanede ve kendi sayfasında.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { DisKaynakAyrintisi, DisKaynakSatiri } from '#paylasilan/sozlesme/dis-kaynak.ts';
import type { YonetimBelgesiSatiri } from '#paylasilan/sozlesme/yonetim-belgesi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { acikFormSinavi, cakismaSunucusu } from '../../ortak/veri/cakisma-test-ortak.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { FormListesi } from './Kutuphane.tsx';
import { MevzuatSayfasi } from './mevzuat/MevzuatSayfasi.tsx';

const yetki = vi.hoisted(() => ({ liste: [] as string[] }));
vi.mock('../../ortak/veri/yetki.ts', async (asil) => ({
  ...await asil<object>(),
  useYetki: () => ({ hazir: true, var: (i: string) => yetki.liste.includes(i), herhangi: (...l: string[]) => l.some((i) => yetki.liste.includes(i)) }),
}));

const OKUR = ['formlar.oku', 'belge-merkezi.yonetim-oku'];
const HAZIRLAR = [...OKUR, 'belge-merkezi.yonetim-yaz'];
const BOLUMLER = [{ id: 1, kod: 'KAL', ad: 'ORN-Kalite' }, { id: 2, kod: 'URT', ad: 'ORN-Üretim' }];
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const kaynak = (id: number, ek: Partial<DisKaynakSatiri> = {}): DisKaynakSatiri => ({
  id, tur: 'kanun', numara: `ORN-${String(id)}`, ad: `ORN-Kanun ${String(id)}`, yayin: 'ORN-RG 1', bolumler: [1], durum: 'yururlukte', aralikAy: 12, sonKontrol: '2026-02-03', sonrakiKontrol: '2027-02-03',
  gecti: false, etkiBekliyor: false, surum: 4, ...ek,
});
const ayrinti = (ek: Partial<DisKaynakAyrintisi> = {}): DisKaynakAyrintisi => ({
  kaynak: kaynak(1), yayimlayan: 'ORN-Kurum', baglanti: 'https://ornek.test/metin', bolumAdlari: ['ORN-Kalite'], kaldirma: null,
  kontroller: [{ id: 9, sonuc: 'ayni', tarih: '2026-02-03', aciklama: null, kisi: 'ORN-Kalite Kişisi', zaman: '2026-02-03T09:00:00+03:00' }], hazirlar: true, ...ek,
});
const BELGE: YonetimBelgesiSatiri = {
  id: 5, numara: 'ORN.KAL.PR.005', ad: 'ORN-Prosedür 5', tur: 'prosedur', bolumId: 1, bolum: 'ORN-Kalite', durum: 'yayinda', kisitli: false, revNo: '01', revTarihi: '2026-01-02',
  yayimlandi: '2026-01-02T09:00:00+03:00', gozdenGecirme: null, gozdenGecirmeGecti: false, acik: null, surum: 1, dosya: null, kagittan: false, sistemFormu: null, ozetler: null,
};

let istekler: { adres: string; govde: Record<string, unknown>; kimlik: string | undefined }[] = [];
function kur(ilkAdres: string, s: { kaynaklar?: DisKaynakSatiri[]; ayrinti?: DisKaynakAyrintisi; listeHatasi?: boolean; belgeler?: YonetimBelgesiSatiri[] } = {}) {
  istekler = [];
  vi.stubGlobal('fetch', vi.fn(async (tam: string, secenek?: RequestInit) => {
    const adres = tam.replace(/^.*\/api/, '');
    if (secenek?.method === 'POST') {
      istekler.push({ adres, govde: JSON.parse(String(secenek.body)) as Record<string, unknown>, kimlik: (secenek.headers as Record<string, string>)[ISTEK_KIMLIGI_BASLIGI] });
      return json(200, s.ayrinti ?? ayrinti());
    }
    if (adres === '/dis-kaynaklar') return s.listeHatasi === true ? json(500, { kod: 'SUNUCU', mesaj: 'ORN-Mevzuat okunamadı' }) : json(200, { kaynaklar: s.kaynaklar ?? [], hazirlar: true });
    if (adres.startsWith('/dis-kaynaklar/')) return json(200, s.ayrinti ?? ayrinti());
    if (adres === '/yonetim-belgeleri') return json(200, { belgeler: s.belgeler ?? [], yetki: { hazirlar: false, yayimlar: false }, yayimlayanVar: true, geriCevrilenKodlar: [] });
    if (adres === '/yonetim-belgeleri/secenekler') return json(200, { bolumler: BOLUMLER, roller: [] });
    if (adres === '/formlar/sablonlar') return json(200, { sablonlar: [{ id: 9, kod: 'ORN.KAL.FR.009', ad: 'ORN-Form 9', kategori: 'ORN-Kalite', kategoriId: 1, durum: 'yayinda', yon: 'dikey', revNo: '01', revTarihi: '2026-01-02', guncelleme: null, surum: 1 }] });
    if (adres === '/formlar/kategoriler') return json(200, { kategoriler: BOLUMLER.map((b) => ({ ...b, sablonSayisi: 1, surum: 1 })) });
    if (adres.startsWith('/formlar/ara?')) return json(200, { eslesenler: [] });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
  }));
  const Yer = () => <output data-testid="yer">{useLocation().pathname}</output>;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><MemoryRouter initialEntries={[ilkAdres]}>
      <Yer /><Routes><Route path="/formlar" element={<FormListesi />} /><Route path="/formlar/mevzuat/:id" element={<MevzuatSayfasi />} /></Routes>
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
  );
}
const tablo = () => screen.findByRole('table', { name: 'Formlar' });

beforeEach(() => { yetki.liste = OKUR; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('kütüphanede mevzuat', () => {
  it('formlarla aynı fihristte; tür süzgeci ayırır; iki bölümlü kayıt iki bölümde de çıkar', async () => {
    kur('/formlar', { kaynaklar: [kaynak(1, { bolumler: [1, 2] }), kaynak(2, { tur: 'standart', bolumler: [] })] });
    const t = await tablo();
    expect(within(t).getByText('Birden çok bölüm')).toBeTruthy();
    expect(within(t).getByText('Bütün şirket')).toBeTruthy();
    const bolumler = within(screen.getByRole('navigation', { name: 'Bölümler' }));
    await waitFor(() => expect(bolumler.getByRole('button', { name: /ORN-Kalite/ }).textContent).toBe('ORN-Kalite2'));
    expect(bolumler.getByRole('button', { name: /ORN-Üretim/ }).textContent).toBe('ORN-Üretim1');
    fireEvent.change(screen.getByRole('combobox', { name: 'Tür' }), { target: { value: 'standart' } });
    await waitFor(() => expect(within(t).queryByText('ORN-Form 9')).toBeNull());
    expect(within(t).queryByText('ORN-Kanun 1')).toBeNull();
    fireEvent.click(within(t).getByText('ORN-Kanun 2'));
    await waitFor(() => expect(screen.getByTestId('yer').textContent).toBe('/formlar/mevzuat/2'));
  });

  it('başlıktaki sayı ve tür seçenekleri yalnız gelen kayıtlardandır', async () => {
    kur('/formlar', { kaynaklar: [kaynak(1), kaynak(2, { tur: 'standart' })] });
    await tablo();
    expect(screen.getByText(/2 mevzuat ve standart/)).toBeTruthy();
    expect(within(screen.getByRole('combobox', { name: 'Tür' })).queryByRole('option', { name: 'Müşteri şartnamesi' })).toBeNull();
  });

  it('kontrol günü geçen hazırlayanda en üst gruptadır, okuyana söylenmez', async () => {
    const kaynaklar = [kaynak(1, { ad: 'ORN-A' }), kaynak(2, { ad: 'ORN-Z', bolumler: [2], gecti: true, sonrakiKontrol: '2026-01-05' })];
    kur('/formlar', { kaynaklar });
    expect((await tablo()).textContent).not.toMatch(/günü geç/);
    cleanup();
    yetki.liste = HAZIRLAR;
    kur('/formlar', { kaynaklar });
    const yazi = (await tablo()).textContent;
    expect(yazi).toMatch(/Kontrol günü geçti: 05\.01\.2026/);
    expect(yazi.indexOf('ORN-Z')).toBeLessThan(yazi.indexOf('ORN-A'));
  });

  it('yalnız mevzuat seçilip belge işi açılınca pencere boş kalmaz, nedenini yazar', async () => {
    yetki.liste = HAZIRLAR;
    kur('/formlar', { kaynaklar: [kaynak(1)], belgeler: [BELGE] });
    const satir = within(await tablo()).getByText('ORN-Kanun 1').closest('tr');
    if (satir === null) throw new Error('satır yok');
    fireEvent.click(within(satir).getByRole('checkbox'));
    fireEvent.click(await screen.findByRole('button', { name: /Belgeleri onaya gönder/ }));
    const p = await screen.findByRole('dialog', { name: 'Belgeleri onaya gönder' });
    expect(within(p).getByText(/Seçilenlerde belge yok/)).toBeTruthy();
    expect(within(p).queryByRole('table')).toBeNull();
  });

  it('mevzuat alınamazsa formlar görünür ve bunu söyler', async () => {
    kur('/formlar', { listeHatasi: true });
    expect(within(await tablo()).getByText('ORN-Form 9')).toBeTruthy();
    expect(screen.getByText(/ORN-Mevzuat okunamadı/)).toBeTruthy();
  });

  it('yeni kayıt: çalıştırılabilir bağlantı ve bozuk aralık eklenmez; tamamlanınca sayfası açılır', async () => {
    yetki.liste = HAZIRLAR;
    kur('/formlar');
    await tablo();
    fireEvent.click(screen.getByRole('button', { name: /diğer işlemler/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Yeni mevzuat, standart' }));
    const p = await screen.findByRole('dialog', { name: 'Yeni mevzuat ya da standart' });
    const ekle = () => within(p).getByRole('button', { name: 'Ekle' }) as HTMLButtonElement;
    const doldur = (ad: RegExp, value: string) => fireEvent.change(within(p).getByLabelText(ad), { target: { value } });
    doldur(/^Tür/, 'standart');
    doldur(/^Ad/, 'ORN-Standart');
    expect(ekle().disabled).toBe(false);
    doldur(/bağlantısı/, 'javascript:alert(1)');
    expect(within(p).getByText(/ile başlayan bir adres yazın/)).toBeTruthy();
    expect(ekle().disabled).toBe(true);
    doldur(/bağlantısı/, 'https://ornek.test/s');
    doldur(/Kaç ayda bir/, '0');
    expect(ekle().disabled).toBe(true);
    doldur(/Kaç ayda bir/, '');
    fireEvent.click(await within(p).findByRole('checkbox', { name: 'ORN-Üretim' }));
    fireEvent.click(ekle());
    await waitFor(() => expect(screen.getByTestId('yer').textContent).toBe('/formlar/mevzuat/1'));
    expect(istekler[0]?.govde).toMatchObject({ bilgi: { tur: 'standart', ad: 'ORN-Standart', baglanti: 'https://ornek.test/s', bolumler: [2], aralikAy: null } });
    expect(istekler[0]?.kimlik).toBeTruthy();
  });
});

describe('mevzuat sayfası', () => {
  it('bağlantı yeni sekmede, geldiği sayfayı bildirmeden açılır; aralık yoksa öyle yazar; okuyanda işlem yoktur', async () => {
    kur('/formlar/mevzuat/1', { ayrinti: ayrinti({ hazirlar: false, kaynak: kaynak(1, { aralikAy: null, sonrakiKontrol: null }) }) });
    const bag = await screen.findByRole('link', { name: /Resmî sayfayı aç/ });
    expect([bag.getAttribute('href'), bag.getAttribute('target'), bag.getAttribute('rel'), bag.getAttribute('referrerpolicy')]).toEqual(['https://ornek.test/metin', '_blank', 'noopener noreferrer', 'no-referrer']);
    expect(screen.getByText('Aralık yok')).toBeTruthy();
    expect(screen.queryByText(/günü geçti/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Kontrol ettim' })).toBeNull();
  });

  it('kontrol: sonuç seçilmeden ve değişmişse not yazılmadan kaydedilmez; görülen sürüm ve istek kimliği gider', async () => {
    kur('/formlar/mevzuat/1');
    fireEvent.click(await screen.findByRole('button', { name: 'Kontrol ettim' }));
    const p = await screen.findByRole('dialog', { name: 'Kontrol ettim' });
    const kaydet = within(p).getByRole('button', { name: 'Kontrolü kaydet' }) as HTMLButtonElement;
    expect(kaydet.disabled).toBe(true);
    fireEvent.change(within(p).getByLabelText(/Sonuç/), { target: { value: 'degismis' } });
    expect(kaydet.disabled).toBe(true);
    fireEvent.change(within(p).getByLabelText(/Ne değişmiş/), { target: { value: 'ORN-Madde 5' } });
    fireEvent.click(kaydet);
    await waitFor(() => expect(istekler.map((i) => [i.adres, i.govde])).toEqual([['/dis-kaynaklar/1/kontrol', { sonuc: 'degismis', tarih: tesisGunu(new Date()), aciklama: 'ORN-Madde 5', surum: 4 }]])); // saat-serbest: pencere bugünü önerir
    expect(istekler[0]?.kimlik).toBeTruthy();
  });

  it('değişmiş kayıtta etki yazılır; kaldırılan kayıt nedeniyle okunur, işlem verilmez', async () => {
    const degisen = { id: 10, sonuc: 'degismis' as const, tarih: '2026-03-04', aciklama: 'ORN-Madde 5', kisi: null, zaman: '2026-03-04T09:00:00+03:00' };
    kur('/formlar/mevzuat/1', { ayrinti: ayrinti({ kaynak: kaynak(1, { etkiBekliyor: true }), kontroller: [degisen] }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Etkisini yaz' }));
    const p = await screen.findByRole('dialog', { name: 'Etkisini yaz' });
    fireEvent.change(within(p).getByLabelText(/Şirkette ne değişecek/), { target: { value: 'ORN-Talimat yenilenecek' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(istekler[0]).toMatchObject({ adres: '/dis-kaynaklar/1/etki', govde: { aciklama: 'ORN-Talimat yenilenecek', surum: 4 } }));
    cleanup();
    kur('/formlar/mevzuat/1', { ayrinti: ayrinti({ kaynak: kaynak(1, { durum: 'kaldirildi' }), kaldirma: { neden: 'ORN-Yürürlükten kalktı', kaldiran: null, zaman: '2026-04-01T09:00:00+03:00' } }) });
    expect(await screen.findByText(/ORN-Yürürlükten kalktı/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Kontrol ettim' })).toBeNull();
  });
});

acikFormSinavi('Mevzuat bilgisi', {
  ac: async () => {
    yetki.liste = HAZIRLAR;
    kur('/formlar/mevzuat/1');
    const d = cakismaSunucusu({ oku: (y) => y === '/dis-kaynaklar/1', yeni: ayrinti({ kaynak: kaynak(1, { yayin: 'ORN-RG 9', surum: 5 }) }), yaz: /\/bilgi$/, yeniSurum: 5 });
    fireEvent.click(await screen.findByRole('button', { name: /diğer işlemler/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Bilgileri düzenle' }));
    await screen.findByRole('dialog');
    return d;
  },
  yaz: () => { fireEvent.change(within(screen.getByRole('dialog')).getByLabelText(/^Ad/), { target: { value: 'ORN-Yeni ad' } }); },
  kaydet: () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Kaydet' })); },
  gorur: () => { expect(within(screen.getByRole('dialog')).getByLabelText<HTMLInputElement>(/^Yayın bilgisi/).value).toBe('ORN-RG 9'); },
});
