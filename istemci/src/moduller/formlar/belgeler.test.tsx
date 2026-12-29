// @vitest-environment jsdom
// 4886 D4a: prosedür ve talimatlar kütüphanede, belge sayfasında, klasörden alırken ve topluca yayımlarken.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { YonetimBelgeleriCevabi, YonetimBelgesiAyrintisi, YonetimBelgesiSatiri, YonetimSurumu } from '#paylasilan/sozlesme/yonetim-belgesi.ts';
import { acikFormSinavi, cakismaSunucusu } from '../../ortak/veri/cakisma-test-ortak.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { BelgeSayfasi } from './belgeler/BelgeSayfasi.tsx';
import { topluEngeli } from './belgeler/BelgeTopluIs.tsx';
import { kitleMetni } from './belgeler/KimGorur.tsx';
import { belgeKlasoruOku, dosyaGunu } from './belgeler/belge-klasoru.ts';
import { FormListesi } from './Kutuphane.tsx';

const yetki = vi.hoisted(() => ({ liste: [] as string[] }));
vi.mock('../../ortak/veri/yetki.ts', async (asil) => ({
  ...await asil<object>(),
  useYetki: () => ({ hazir: true, var: (i: string) => yetki.liste.includes(i), herhangi: (...l: string[]) => l.some((i) => yetki.liste.includes(i)) }),
}));

const OKUR = ['formlar.oku', 'belge-merkezi.yonetim-oku'];
const HAZIRLAR = [...OKUR, 'belge-merkezi.yonetim-yaz'];
const OZET = 'a'.repeat(64);
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
type Acik = NonNullable<YonetimBelgesiSatiri['acik']>;
const acik = (ek: Partial<Acik> = {}): Acik => ({ surumId: 70, durum: 'taslak', revNo: '00', revTarihi: '2026-05-06', ilk: true, eksik: null, geriCevrildi: false, ...ek });
const belge = (id: number, ek: Partial<YonetimBelgesiSatiri> = {}): YonetimBelgesiSatiri => ({
  id, numara: `ORN.KAL.PR.00${String(id)}`, ad: `ORN-Prosedür ${String(id)}`, tur: 'prosedur', bolumId: 1, bolum: 'ORN-Kalite', durum: 'yayinda', kisitli: false, revNo: '02', revTarihi: '2026-05-06',
  yayimlandi: '2026-05-07T09:00:00+03:00', gozdenGecirme: null, gozdenGecirmeGecti: false, acik: null, surum: 3, ...ek,
});
const surum = (id: number, ek: Partial<YonetimSurumu> = {}): YonetimSurumu => ({
  id, durum: 'yayinda', revNo: '02', revTarihi: '2026-05-06', neDegisti: 'ORN-Madde 4 yenilendi', ozet: OZET, dosyaAdi: 'ORN.KAL.PR.001.pdf', boyut: 1000, hazirlayan: 'ORN-Kalite', hazirlandi: '2026-05-06T09:00:00+03:00',
  gonderen: null, gonderildi: null, geriCeviren: null, geriNeden: null, yayimlayan: 'ORN-Yayımlayan', adina: null, yayimlandi: '2026-05-07T09:00:00+03:00', ...ek,
});
const ayrinti = (ek: Partial<YonetimBelgesiAyrintisi> = {}): YonetimBelgesiAyrintisi => ({
  belge: belge(1), gizlilik: null, gorenRoller: [], kaldirma: null, surumler: [surum(60), surum(50, { durum: 'eski', revNo: '01', neDegisti: null })], yetki: { hazirlar: false, yayimlar: false }, yayimlayanVar: true, ...ek,
});
const SECENEKLER = { bolumler: [{ id: 1, kod: 'KAL', ad: 'ORN-Kalite' }, { id: 2, kod: 'URT', ad: 'ORN-Üretim' }], roller: [{ id: 5, ad: 'ORN-Müdür', hepGorur: true }, { id: 6, ad: 'ORN-Operatör', hepGorur: false }, { id: 7, ad: 'ORN-Satış', hepGorur: false }] };

let istekler: { adres: string; govde: Record<string, unknown>; kimlik: string | undefined }[] = [];
let dosyaOkumalari: string[] = [];
let okunan: string[] = [];
type Cevap = (adres: string, govde: Record<string, unknown>) => Response | undefined;
function kur(ilkAdres: string, belgeler: readonly YonetimBelgesiSatiri[], ozel: Cevap = () => undefined, yayimlar = false, profil: Kullanici['cihazProfili'] = 'tam') {
  istekler = [];
  dosyaOkumalari = [];
  okunan = [];
  vi.stubGlobal('fetch', vi.fn(async (tam: string, secenek?: RequestInit) => {
    const adres = tam.replace(/^.*\/api/, '');
    const govde = secenek?.body === undefined ? {} : JSON.parse(String(secenek.body)) as Record<string, unknown>;
    if (secenek?.method !== 'POST') okunan.push(adres);
    if (secenek?.method === 'POST') istekler.push({ adres, govde, kimlik: (secenek.headers as Record<string, string>)[ISTEK_KIMLIGI_BASLIGI] });
    const o = ozel(adres, govde);
    if (o !== undefined) return o;
    if (adres === '/yonetim-belgeleri') return json(200, { belgeler: [...belgeler], yetki: { hazirlar: yetki.liste.includes('belge-merkezi.yonetim-yaz'), yayimlar }, yayimlayanVar: true } satisfies YonetimBelgeleriCevabi);
    if (adres === '/yonetim-belgeleri/secenekler') return json(200, SECENEKLER);
    if (adres.endsWith('/dosya')) { dosyaOkumalari.push(adres); return new Response(new Uint8Array([37, 80, 68, 70]), { status: 200 }); }
    if (adres === '/dosyalar/eksikler') return json(200, { eksikler: [] });
    if (adres === '/formlar/sablonlar') return json(200, { sablonlar: [{ id: 9, kod: 'ORN.KAL.FR.009', ad: 'ORN-Form 9', kategori: 'ORN-Kalite', kategoriId: 1, durum: 'yayinda', yon: 'dikey', revNo: '01', revTarihi: '2026-01-02', guncelleme: null, surum: 1 }] });
    if (adres === '/formlar/kategoriler') return json(200, { kategoriler: SECENEKLER.bolumler.map((b) => ({ ...b, sablonSayisi: 1, surum: 1 })) });
    if (adres.startsWith('/formlar/ara?')) return json(200, { eslesenler: [] });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
  }));
  const Yer = () => <output data-testid="yer">{useLocation().pathname}</output>;
  // Uygulama oturumu ekrandan önce okur; önbellekte hazırdır.
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData<Kullanici>(['oturum'], { id: 1, ad: 'ORN-Kişi', islemler: [], cihazProfili: profil });
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[ilkAdres]}>
      <Yer /><Routes><Route path="/formlar" element={<FormListesi />} /><Route path="/formlar/belge/:id" element={<BelgeSayfasi />} /><Route path="*" element={null} /></Routes>
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
  );
}
const tablo = () => screen.findByRole('table', { name: 'Formlar' });
const pdf = (ad: string, yol = '', gun = Date.UTC(2025, 2, 4, 9), icerik = `%PDF ${ad}`) => {
  const d = new File([icerik], ad, { type: 'application/pdf', lastModified: gun });
  Object.defineProperty(d, 'arrayBuffer', { value: () => Promise.resolve(new TextEncoder().encode(icerik).buffer) });
  Object.defineProperty(d, 'webkitRelativePath', { value: `${yol}${ad}` });
  return d;
};

beforeEach(() => {
  yetki.liste = OKUR;
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:orn', revokeObjectURL: () => undefined }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('kütüphanede belgeler', () => {
  it('form ve belge aynı fihristte; tür süzgeci ayırır ve bölüm sayısını daraltır; "tezgah" "Tezgâh"ı bulur', async () => {
    kur('/formlar', [belge(1), belge(2, { ad: 'ORN-Tezgâh bakımı', tur: 'talimat', bolumId: 2, bolum: 'ORN-Üretim' })]);
    const t = await tablo();
    expect(within(t).getByText('ORN-Form 9')).toBeTruthy();
    const kalite = () => within(screen.getByRole('navigation', { name: 'Bölümler' })).getByRole('button', { name: /ORN-Kalite/ }).textContent;
    await waitFor(() => expect(kalite()).toBe('ORN-Kalite2'));
    fireEvent.change(screen.getByRole('combobox', { name: 'Tür' }), { target: { value: 'prosedur' } });
    await waitFor(() => expect(within(t).queryByText('ORN-Form 9')).toBeNull());
    expect(kalite()).toBe('ORN-Kalite1');
    fireEvent.change(screen.getByRole('combobox', { name: 'Tür' }), { target: { value: '' } });
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'tezgah' } });
    await waitFor(() => expect(within(t).queryByText('ORN-Prosedür 1')).toBeNull());
    fireEvent.click(within(t).getByText('ORN-Tezgâh bakımı'));
    await waitFor(() => expect(screen.getByTestId('yer').textContent).toBe('/formlar/belge/2'));
  });

  it('hazırlayan kaldırılmış belgenin durumunu kısa rozetle görür', async () => {
    yetki.liste = HAZIRLAR;
    kur('/formlar', [belge(1, { durum: 'kaldirildi' })]);
    expect(within(await tablo()).getByText('Kaldırıldı')).toBeTruthy();
  });

  it('okuyan hazırlama düğmesi ve seçim görmez; kaldırılmış belgeyi adının altında okur', async () => {
    kur('/formlar', [belge(1, { durum: 'kaldirildi' })]);
    expect(within(await tablo()).getByText('Yürürlükten kaldırıldı')).toBeTruthy();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yeni belge' })).toBeNull();
  });

  it('belgeler alınamazsa formlar yine görünür ve bunu söyler', async () => {
    kur('/formlar', [], (a) => (a === '/yonetim-belgeleri' ? json(500, { kod: 'SUNUCU', mesaj: 'ORN-Belgeler okunamadı' }) : undefined));
    expect(within(await tablo()).getByText('ORN-Form 9')).toBeTruthy();
    expect(screen.getByText(/ORN-Belgeler okunamadı/)).toBeTruthy();
  });

  it('gözden geçirme günü geçen hazırlayanda en üst gruptadır', async () => {
    yetki.liste = HAZIRLAR;
    kur('/formlar', [belge(1, { ad: 'ORN-A' }), belge(2, { ad: 'ORN-Z', gozdenGecirme: '2026-01-02', gozdenGecirmeGecti: true, bolumId: 2, bolum: 'ORN-Üretim' })]);
    const yazi = (await tablo()).textContent;
    expect(yazi.indexOf('Gözden geçirme ya da kontrol günü geçenler')).toBeGreaterThan(-1);
    expect(yazi.indexOf('ORN-Z')).toBeLessThan(yazi.indexOf('ORN-A'));
  });
});

describe('belge sayfası', () => {
  it('yürürlükteki sürüm açılır; eski sürüm seçilince GEÇERSİZ yazar; okuyanda işlem yoktur', async () => {
    kur('/formlar/belge/1', [], (a) => (a === '/yonetim-belgeleri/1' ? json(200, ayrinti()) : undefined));
    expect(await screen.findByTitle('ORN.KAL.PR.001 Rev 02')).toBeTruthy();
    expect(screen.queryByText('GEÇERSİZ')).toBeNull();
    expect(dosyaOkumalari).toEqual(['/yonetim-belgeleri/1/surumler/60/dosya']);
    for (const ad of ['Yeni sürüm', 'Yayımla', 'Onaya gönder']) expect(screen.queryByRole('button', { name: ad })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Rev 01/ }));
    expect(await screen.findByText('GEÇERSİZ')).toBeTruthy();
    expect(screen.getByText('Yürürlükteki sürüm Rev 02.')).toBeTruthy();
    expect(await screen.findByTitle('ORN.KAL.PR.001 Rev 01')).toBeTruthy();
  });

  it('gözden geçirme günü yalnız hazırlayana söylenir', async () => {
    const gecen = belge(1, { gozdenGecirme: '2026-01-02', gozdenGecirmeGecti: true });
    for (const hazirlar of [false, true]) {
      kur('/formlar/belge/1', [], (a) => (a === '/yonetim-belgeleri/1' ? json(200, ayrinti({ belge: gecen, yetki: { hazirlar, yayimlar: false } })) : undefined));
      await screen.findByTitle('ORN.KAL.PR.001 Rev 02');
      expect(screen.queryAllByText(/Gözden geçirme günü geçti/)).toHaveLength(hazirlar ? 1 : 0);
      cleanup();
    }
  });

  it('kaldırılan belge nedeniyle okunur, işlem verilmez', async () => {
    kur('/formlar/belge/1', [], (a) => (a === '/yonetim-belgeleri/1' ? json(200, ayrinti({
      belge: belge(1, { durum: 'kaldirildi' }), kaldirma: { neden: 'ORN-Birleşti', kaldiran: 'ORN-Yayımlayan', zaman: '2026-06-01T09:00:00+03:00' }, yetki: { hazirlar: true, yayimlar: true },
    })) : undefined));
    expect(await screen.findByText(/ORN-Birleşti \(ORN-Yayımlayan/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeni sürüm' })).toBeNull();
  });

  it('yayımlayan onay bekleyeni görür ve gördüğü sürümü yayımlar', async () => {
    const bekleyen = ayrinti({
      belge: belge(1, { acik: acik({ durum: 'onay-bekliyor', revNo: '03', ilk: false }) }), yetki: { hazirlar: true, yayimlar: true },
      surumler: [surum(70, { durum: 'onay-bekliyor', revNo: '03', yayimlayan: null, yayimlandi: null }), surum(60)],
    });
    kur('/formlar/belge/1', [], (a) => (a === '/yonetim-belgeleri/1' ? json(200, bekleyen) : a.endsWith('/yayimla') ? json(200, ayrinti()) : undefined));
    expect(await screen.findByTitle('ORN.KAL.PR.001 Rev 03')).toBeTruthy();
    expect(screen.getByText(/henüz yayımlanmadı/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yayımla' }));
    const p = await screen.findByRole('dialog', { name: 'Yayımlansın mı?' });
    expect(within(p).getByText(/Rev 02 geçersiz olur/)).toBeTruthy();
    fireEvent.change(within(p).getByLabelText(/Sonraki gözden geçirme/), { target: { value: '2027-05-06' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Yayımla' }));
    await waitFor(() => expect(istekler.map((i) => [i.adres, i.govde])).toEqual([['/yonetim-belgeleri/1/yayimla', { surumId: 70, gozdenGecirme: '2027-05-06', surum: 3 }]]));
  });

  it('eksik taslak onaya gönderilemez ve nedenini yazar; geri çevirme nedeni görünür', async () => {
    kur('/formlar/belge/1', [], (a) => (a === '/yonetim-belgeleri/1' ? json(200, ayrinti({
      belge: belge(1, { durum: 'taslak', revNo: null, revTarihi: null, yayimlandi: null, acik: acik({ revTarihi: null, eksik: 'Revizyon tarihi girin.', geriCevrildi: true }) }), yetki: { hazirlar: true, yayimlar: false },
      surumler: [surum(70, { durum: 'taslak', revNo: '00', revTarihi: null, geriCeviren: 'ORN-Yayımlayan', geriNeden: 'ORN-Madde 3 eksik', yayimlayan: null, yayimlandi: null })],
    })) : undefined));
    expect(await screen.findByText('Onaya gönderilemez: Revizyon tarihi girin.')).toBeTruthy();
    expect(screen.getByText(/ORN-Madde 3 eksik/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Onaya gönder' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('yeni belge', () => {
  it('dosya adından numara, ad ve tür gelir, elle yazılan korunur; Word alınmaz', async () => {
    yetki.liste = HAZIRLAR;
    kur('/formlar', [], (a, g) => (a === '/yonetim-belgeleri/7' || g.bilgi !== undefined ? json(200, ayrinti({ belge: belge(7) })) : undefined));
    await tablo();
    fireEvent.click(screen.getByRole('button', { name: 'Yeni belge' }));
    const p = await screen.findByRole('dialog', { name: 'Yeni belge' });
    await within(p).findByRole('option', { name: 'ORN-Üretim' });
    fireEvent.change(within(p).getByLabelText(/^Ad/), { target: { value: 'ORN-Elle yazılan' } });
    const kutu = within(p).getByLabelText(/PDF seç/);
    fireEvent.change(kutu, { target: { files: [new File(['x'], 'ORN.docx')] } });
    expect(within(p).getByText(/PDF olarak kaydedin/)).toBeTruthy();
    fireEvent.change(kutu, { target: { files: [pdf('ORN.URT.TL.004 Dosyadaki ad Rev03.pdf')] } });
    expect((within(p).getByLabelText(/Belge no/) as HTMLInputElement).value).toBe('ORN.URT.TL.004');
    const ekle = within(p).getByRole('button', { name: 'Taslak ekle' }) as HTMLButtonElement;
    expect(ekle.disabled).toBe(true);
    fireEvent.change(within(p).getByLabelText(/Bölüm/), { target: { value: '2' } });
    fireEvent.click(ekle);
    await waitFor(() => expect(screen.getByTestId('yer').textContent).toBe('/formlar/belge/7'));
    const g = istekler.find((i) => i.adres === '/yonetim-belgeleri');
    expect(g?.govde).toMatchObject({ bilgi: { numara: 'ORN.URT.TL.004', ad: 'ORN-Elle yazılan', tur: 'talimat', bolumId: 2, kisitli: false }, revNo: '03', revTarihi: null });
    expect(g?.kimlik).toBeTruthy();
  });
});

describe('klasörden alma', () => {
  it('numara, bölüm ve alınmama nedeni dosyadan okunur; klasörde iki kez geçen numara hiç alınmaz', () => {
    const l = belgeKlasoruOku([
      pdf('ORN.KAL.PR.001 Kalite.pdf'), pdf('ORN.XYZ.TL.002 Kesim.pdf', 'Belgeler/ORN-Üretim/'), pdf('ORN.XYZ.TL.003 Bilinmeyen.pdf', 'Belgeler/'), pdf('Notlar.pdf'),
      pdf('ORN.KAL.LS.005 Liste.pdf', 'a/'), pdf('ORN.KAL.LS.005 Liste kopya.pdf', 'b/'), pdf('ORN.KAL.PR.009.xlsx'), pdf('Thumbs.db'), pdf('ORN.KAL.PR.010.pdf', '', 0, ''),
    ], SECENEKLER.bolumler);
    expect(l.map((s) => [s.numara, s.sonuc, s.bolumId])).toEqual([
      ['ORN.KAL.PR.001', 'alinacak', 1], ['ORN.XYZ.TL.002', 'alinacak', 2], ['ORN.XYZ.TL.003', 'alinacak', null], ['', 'alinamaz', null],
      ['ORN.KAL.LS.005', 'alinamaz', 1], ['ORN.KAL.LS.005', 'alinamaz', 1], ['ORN.KAL.PR.009', 'alinamaz', 1], ['ORN.KAL.PR.010', 'alinamaz', 1],
    ]);
    expect(l[6]?.neden).toMatch(/PDF olarak kaydedin/);
  });

  it('bölümü okunamayan için bölüm seçilmeden başlamaz; her dosya ayrı istektir, biri ötekini durdurmaz; tarih istenirse dosyanın günüdür', async () => {
    yetki.liste = HAZIRLAR;
    const dosyalar = [pdf('ORN.KAL.PR.001 Kalite.pdf'), pdf('ORN.XYZ.TL.003 Bilinmeyen.pdf'), pdf('ORN.KAL.PR.004 Eski.pdf')];
    kur('/formlar', [], (a, g) => (a !== '/yonetim-belgeleri/al' ? undefined
      : g.numara === 'ORN.KAL.PR.001' ? json(200, { durum: 'alinmadi', id: null, not: 'Bu numara bir formda kullanılıyor.' })
        : g.numara === 'ORN.KAL.PR.004' ? json(200, { durum: 'vardi', id: 4, not: null }) : json(200, { durum: 'alindi', id: 3, not: null })));
    await tablo();
    fireEvent.click(screen.getByRole('button', { name: /diğer işlemler/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Klasörden belge al (PDF)' }));
    const p = await screen.findByRole('dialog', { name: 'Klasörden belge al' });
    fireEvent.change(await within(p).findByLabelText(/Klasör seç/), { target: { files: dosyalar } });
    const al = within(p).getByRole('button', { name: '3 belgeyi taslak al' }) as HTMLButtonElement;
    expect(al.disabled).toBe(true);
    fireEvent.change(within(p).getByLabelText(/Bölümü okunamayan 1 belge/), { target: { value: '2' } });
    // Kim göreceği seçilmeden alma başlamaz; ön seçim yoktur.
    expect(al.disabled).toBe(true);
    expect((within(p).getByRole('combobox', { name: /Kim görür/ }) as HTMLSelectElement).value).toBe('');
    fireEvent.change(within(p).getByRole('combobox', { name: /Kim görür/ }), { target: { value: 'secili' } });
    expect(within(p).getByText(/^ORN-Müdür seçilmese de her belgeyi görür. Rol seçmezseniz yalnız onlar görür.$/)).toBeTruthy();
    expect(within(p).queryByRole('checkbox', { name: 'ORN-Müdür' })).toBeNull();
    fireEvent.click(within(p).getByRole('checkbox', { name: 'ORN-Operatör' }));
    fireEvent.click(within(p).getByLabelText(/dosyanın değişiklik gününü yaz/));
    fireEvent.click(al);
    expect(await within(p).findByText('Alındı: 1 · Zaten var: 1 · Alınamaz: 1')).toBeTruthy();
    expect(within(p).getByText('Bu numara bir formda kullanılıyor.')).toBeTruthy();
    const alinan = istekler.filter((i) => i.adres === '/yonetim-belgeleri/al');
    expect(alinan.map((i) => [i.govde.numara, i.govde.bolumId, i.govde.revTarihi])).toEqual([['ORN.KAL.PR.001', 1, dosyaGunu(dosyalar[0] as File)], ['ORN.XYZ.TL.003', 2, '2025-03-04'], ['ORN.KAL.PR.004', 1, '2025-03-04']]);
    expect(new Set(alinan.map((i) => i.kimlik)).size).toBe(3);
    expect(alinan.map((i) => [i.govde.kisitli, i.govde.gorenRoller])).toEqual([[true, [6]], [true, [6]], [true, [6]]]);
    expect(within(p).getByText('Yalnız seçilen roller (1 rol)')).toBeTruthy();
  });

  it('bağlantı kesilince seçim değişmez, kalan belge aynı istek kimliği ve aynı seçimle yinelenir', async () => {
    yetki.liste = HAZIRLAR;
    let kes = true;
    kur('/formlar', [], (a) => {
      if (a !== '/yonetim-belgeleri/al') return undefined;
      if (kes) { kes = false; return json(503, { kod: 'KAPALI', mesaj: 'ORN' }); }
      return json(200, { durum: 'alindi', id: 3, not: null });
    });
    await tablo();
    fireEvent.click(screen.getByRole('button', { name: /diğer işlemler/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Klasörden belge al (PDF)' }));
    const p = await screen.findByRole('dialog', { name: 'Klasörden belge al' });
    fireEvent.change(await within(p).findByLabelText(/Klasör seç/), { target: { files: [pdf('ORN.KAL.PR.001 Kalite.pdf')] } });
    fireEvent.change(within(p).getByRole('combobox', { name: /Kim görür/ }), { target: { value: 'herkes' } });
    fireEvent.click(within(p).getByRole('button', { name: '1 belgeyi taslak al' }));
    expect(await within(p).findByText(/1 belge kaldı/)).toBeTruthy();
    expect(within(p).queryByRole('combobox', { name: /Kim görür/ })).toBeNull();
    expect(within(p).getByText('Bütün roller')).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: '1 belgeyi taslak al' }));
    expect(await within(p).findByText('Alındı: 1')).toBeTruthy();
    const [x, y] = istekler.filter((i) => i.adres === '/yonetim-belgeleri/al');
    expect(y).toEqual(x);
  });
});

it('kitle yazısı: rol seçilmemiş kısıtlı belgede kimin gördüğü yazar', () => {
  expect(kitleMetni({ kisitli: true, gorenRoller: [] })).toBe('Yalnız belge hazırlayan ve yayımlayan roller');
  expect(kitleMetni({ kisitli: true, gorenRoller: [6, 7] })).toBe('Yalnız seçilen roller (2 rol)');
  expect(kitleMetni({ kisitli: false, gorenRoller: [] })).toBe('Bütün roller');
});

describe('topluca yayımlama', () => {
  it('dışarıda kalanın nedeni', () => {
    expect(topluEngeli('gonder', belge(1))).toBe('Açık taslak yok.');
    expect(topluEngeli('gonder', belge(1, { acik: acik() }))).toBeNull();
    expect(topluEngeli('gonder', belge(1, { acik: acik({ eksik: 'Revizyon tarihi girin.' }) }))).toBe('Revizyon tarihi girin.');
    expect(topluEngeli('gonder', belge(1, { acik: acik({ durum: 'onay-bekliyor' }) }))).toBe('Zaten onayda.');
    expect(topluEngeli('yayimla', belge(1, { acik: acik() }))).toBe('Onaya gönderilmemiş.');
    expect(topluEngeli('yayimla', belge(1, { acik: acik({ durum: 'onay-bekliyor' }) }))).toBeNull();
  });

  it('her belge görülen sürümüyle ayrı yayımlanır; arada değişen kalır, öteki geçer', async () => {
    const onayda = (surumId: number) => ({ durum: 'taslak' as const, acik: acik({ surumId, durum: 'onay-bekliyor' }) });
    kur('/formlar', [belge(1, onayda(71)), belge(2, { ...onayda(72), surum: 8 })], (a) => (a === '/yonetim-belgeleri/1/yayimla' ? json(409, { kod: 'ESKI_SURUM', mesaj: 'ORN-Bu arada değişti' }) : a.endsWith('/yayimla') ? json(200, ayrinti()) : undefined), true);
    const t = await tablo();
    fireEvent.click(await within(t).findByRole('checkbox', { name: /Tüm|Hepsini/ }));
    fireEvent.click(screen.getByRole('button', { name: /Belgeleri yayımla/ }));
    const p = await screen.findByRole('dialog', { name: 'Belgeleri yayımla' });
    fireEvent.click(within(p).getByRole('button', { name: '2 belgeyi yayımla' }));
    expect(await within(p).findByText('Yayımlandı: 1 · Yayımlanmadı: 1')).toBeTruthy();
    expect(istekler.filter((i) => i.adres.endsWith('/yayimla')).map((i) => i.govde)).toEqual([{ surumId: 71, surum: 3, gozdenGecirme: null }, { surumId: 72, surum: 8, gozdenGecirme: null }]);
  });
});

describe('kim görür', () => {
  const GORUR = { name: /Kim görür/ } as const;
  const hepsiniSec = async (eylem: RegExp) => {
    fireEvent.click(await within(await tablo()).findByRole('checkbox', { name: /Tüm|Hepsini/ }));
    fireEvent.click(screen.getByRole('button', { name: eylem }));
  };

  it('tekli onaya gönderme penceresi kitleyi yazar ve görülen sürümle gönderir', async () => {
    const taslak = ayrinti({
      belge: belge(1, { durum: 'taslak', kisitli: true, revNo: null, acik: acik() }), gorenRoller: [6, 7], yetki: { hazirlar: true, yayimlar: false },
      surumler: [surum(70, { durum: 'taslak', revNo: '00', yayimlayan: null, yayimlandi: null })],
    });
    kur('/formlar/belge/1', [], (a) => (a === '/yonetim-belgeleri/1' ? json(200, taslak) : a.endsWith('/onaya-gonder') ? json(200, taslak) : undefined));
    fireEvent.click(await screen.findByRole('button', { name: 'Onaya gönder' }));
    const p = await screen.findByRole('dialog', { name: 'Onaya gönderilsin mi?' });
    expect(within(p).getByText('Yalnız seçilen roller (2 rol)')).toBeTruthy();
    expect(istekler).toEqual([]);
    fireEvent.click(within(p).getByRole('button', { name: 'Onaya gönder' }));
    await waitFor(() => expect(istekler.map((i) => [i.adres, i.govde])).toEqual([['/yonetim-belgeleri/1/onaya-gonder', { surumId: 70, surum: 3 }]]));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Onaya gönderilsin mi?' })).toBeNull());
  });

  it('tekli ve toplu yayımlama penceresi kitleyi yazar', async () => {
    const onayda = { acik: acik({ durum: 'onay-bekliyor', revNo: '03', ilk: false }) };
    kur('/formlar/belge/1', [], (a) => (a === '/yonetim-belgeleri/1' ? json(200, ayrinti({ belge: belge(1, onayda), yetki: { hazirlar: false, yayimlar: true }, surumler: [surum(70, { durum: 'onay-bekliyor', revNo: '03' })] })) : undefined));
    fireEvent.click(await screen.findByRole('button', { name: 'Yayımla' }));
    expect(within(await screen.findByRole('dialog', { name: 'Yayımlansın mı?' })).getByText('Bütün roller')).toBeTruthy();
    cleanup();
    kur('/formlar', [belge(1, onayda), belge(2, { ...onayda, kisitli: true })], undefined, true);
    await hepsiniSec(/Belgeleri yayımla/);
    const p = await screen.findByRole('dialog', { name: 'Belgeleri yayımla' });
    const satir = (ad: string) => within(p).getAllByRole('row').find((x) => x.textContent.includes(ad))?.textContent;
    expect(satir('ORN-Prosedür 1')).toContain('Bütün roller');
    expect(satir('ORN-Prosedür 2')).toContain('Yalnız seçilen roller');
  });

  it('süzgeç yalnız hazırlayandadır; seçilince yalnız o kitledeki belgeler kalır ve sayılar daralır', async () => {
    kur('/formlar', [belge(1), belge(2, { kisitli: true })]);
    await tablo();
    expect(screen.queryByRole('combobox', { name: 'Belgeyi kim görür' })).toBeNull();
    cleanup();
    yetki.liste = HAZIRLAR;
    kur('/formlar', [belge(1), belge(2, { kisitli: true })]);
    const t = await tablo();
    fireEvent.change(await screen.findByRole('combobox', { name: 'Belgeyi kim görür' }), { target: { value: 'herkes' } });
    await waitFor(() => expect(within(t).queryByText('ORN-Form 9')).toBeNull());
    expect([within(t).queryByText('ORN-Prosedür 1') !== null, within(t).queryByText('ORN-Prosedür 2') !== null]).toEqual([true, false]);
    expect(within(screen.getByRole('navigation', { name: 'Bölümler' })).getByRole('button', { name: /Bütün bölümler/ }).textContent).toBe('Bütün bölümler1');
    fireEvent.change(screen.getByRole('combobox', { name: 'Belgeyi kim görür' }), { target: { value: 'secili' } });
    await waitFor(() => expect(within(t).queryByText('ORN-Prosedür 2')).toBeTruthy());
    expect(within(t).queryByText('ORN-Prosedür 1')).toBeNull();
  });

  it('dışarıda kalanın nedeni', () => {
    const herkes = { kisitli: false, gorenRoller: [] };
    expect(topluEngeli('kim-gorur', belge(1, { durum: 'kaldirildi' }))).toBe('Yürürlükten kaldırılmış.');
    expect(topluEngeli('kim-gorur', belge(1, { acik: acik({ durum: 'onay-bekliyor' }) }))).toBe('Taslağı onay bekliyor; önce geri çekin.');
    expect(topluEngeli('kim-gorur', belge(1), herkes)).toBe('Zaten bütün roller görüyor.');
    expect([topluEngeli('kim-gorur', belge(1)), topluEngeli('kim-gorur', belge(1, { kisitli: true }), herkes), topluEngeli('kim-gorur', belge(1, { acik: acik() }))]).toEqual([null, null, null]);
  });

  it('toplu değiştirme: seçim yapılmadan başlamaz; her belge kendi sürümüyle gider; reddedilen nedeniyle kalır, onaydaki hiç gitmez', async () => {
    yetki.liste = HAZIRLAR;
    kur('/formlar', [belge(1), belge(2, { surum: 8 }), belge(3, { acik: acik({ durum: 'onay-bekliyor' }) })], (a) => (a === '/yonetim-belgeleri/1/kim-gorur' ? json(403, { kod: 'YETKI_YOK', mesaj: 'ORN-Yalnız yönetici açar' })
      : a.endsWith('/kim-gorur') ? json(200, ayrinti()) : undefined));
    await hepsiniSec(/Belgeleri kim görür/);
    const p = await screen.findByRole('dialog', { name: 'Belgeleri kim görür' });
    const dugme = within(p).getByRole('button', { name: '2 belgede değiştir' }) as HTMLButtonElement;
    expect(dugme.disabled).toBe(true);
    fireEvent.change(await within(p).findByRole('combobox', GORUR), { target: { value: 'secili' } });
    fireEvent.click(await within(p).findByRole('checkbox', { name: 'ORN-Satış' }));
    fireEvent.click(dugme);
    expect(await within(p).findByText('Değişti: 1 · Değişmedi: 1')).toBeTruthy();
    expect(within(p).getByText('ORN-Yalnız yönetici açar')).toBeTruthy();
    expect(within(p).getByText('Taslağı onay bekliyor; önce geri çekin.')).toBeTruthy();
    expect(istekler.filter((i) => i.adres.endsWith('/kim-gorur')).map((i) => [i.adres, i.govde])).toEqual([
      ['/yonetim-belgeleri/1/kim-gorur', { kisitli: true, gorenRoller: [7], surum: 3 }], ['/yonetim-belgeleri/2/kim-gorur', { kisitli: true, gorenRoller: [7], surum: 8 }],
    ]);
  });
});

describe('Telefon profili (4886): yalnız liste ve belge bilgileri', () => {
  // Sunucunun kapattığı uca istek gitmez: reddedilen istekler güvenlik defterine düşer.
  const ACIK = /^\/yonetim-belgeleri(\/\d+)?$/;

  it('kütüphane: hazırlayan da yalnız belgeleri okur; fihrist belgelerden çıkar, ekleme ve seçim yoktur', async () => {
    yetki.liste = [...HAZIRLAR, 'formlar.sablon-yaz'];
    kur('/formlar?ara=orn', [belge(1), belge(2, { bolumId: 2, bolum: 'ORN-Üretim' })], undefined, true, 'telefon');
    const uyari = await screen.findByText(/Telefonda yalnız prosedür ve talimatların listesi/);
    expect(uyari).toBeTruthy();
    const t = await tablo();
    expect(within(t).getByText('ORN-Prosedür 1')).toBeTruthy();
    expect(within(screen.getByRole('navigation', { name: 'Bölümler' })).getAllByRole('button').map((d) => d.textContent)).toEqual(['Bütün bölümler2', 'ORN-Kalite1', 'ORN-Üretim1']);
    expect(screen.queryAllByRole('checkbox')).toEqual([]);
    expect(screen.queryAllByRole('button', { name: /Yeni|işlemler/ }).map((d) => d.getAttribute('aria-label') ?? d.textContent)).toEqual([]);
    expect(okunan.filter((a) => !ACIK.test(a))).toEqual([]);
  });

  it('belge sayfası: bilgiler ve sürümler okunur, dosya istenmez, komut yoktur', async () => {
    yetki.liste = HAZIRLAR;
    kur('/formlar/belge/1', [], (adres) => (adres === '/yonetim-belgeleri/1' ? json(200, ayrinti({ yetki: { hazirlar: true, yayimlar: true } })) : undefined), false, 'telefon');
    expect(await screen.findByText('PDF telefonda açılmaz; bilgisayardan açın.')).toBeTruthy();
    expect(screen.getAllByText('Rev 01').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Yeni sürüm|Rev 0|diğer işlemler|İndir/ })).toBeNull();
    expect(okunan.filter((a) => !ACIK.test(a))).toEqual([]);
  });
});

const belgeSinavi = (dugme: string, eski: YonetimBelgesiAyrintisi, yeni: YonetimBelgesiAyrintisi, yol: RegExp) => async () => {
  yetki.liste = HAZIRLAR;
  kur('/formlar/belge/1', [belge(1)], (adres) => (adres === '/yonetim-belgeleri/1' ? json(200, eski) : undefined));
  const d = cakismaSunucusu({ oku: (y) => y === '/yonetim-belgeleri/1', yeni, yaz: yol, yeniSurum: 4 });
  fireEvent.click(await screen.findByRole('button', { name: /diğer işlemler/i }));
  fireEvent.click(screen.getByRole('menuitem', { name: dugme }));
  await screen.findByRole('dialog');
  return d;
};
const pencerede = (etiket: RegExp) => within(screen.getByRole('dialog')).getByLabelText<HTMLInputElement>(etiket);
const penceredeKaydet = () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Kaydet' })); };
const hazirlar = { hazirlar: true, yayimlar: false };
acikFormSinavi('Belge bilgileri', {
  ac: belgeSinavi('Bilgileri düzenle', ayrinti({ yetki: hazirlar }), ayrinti({ yetki: hazirlar, belge: belge(1, { gozdenGecirme: '2027-08-01', surum: 4 }) }), /\/bilgi$/),
  yaz: () => { fireEvent.change(pencerede(/^Ad/), { target: { value: 'ORN-Yeni ad' } }); },
  kaydet: penceredeKaydet,
  gorur: () => { expect(pencerede(/gözden geçirme/i).value).toBe('2027-08-01'); },
});
acikFormSinavi('Belge taslağı', {
  ac: belgeSinavi('Taslağı düzenle', ayrinti({ yetki: hazirlar, belge: belge(1, { acik: acik() }), surumler: [surum(70, { durum: 'taslak', revNo: '03' }), surum(60)] }),
    ayrinti({ yetki: hazirlar, belge: belge(1, { acik: acik(), surum: 4 }), surumler: [surum(70, { durum: 'taslak', revNo: '03', neDegisti: 'ORN-Başkası yazdı' }), surum(60)] }), /\/taslak-kaydet$/),
  yaz: () => { fireEvent.change(pencerede(/^Rev no/), { target: { value: '04' } }); },
  kaydet: penceredeKaydet,
  gorur: () => { expect(pencerede(/^Ne değişti/).value).toBe('ORN-Başkası yazdı'); },
});
