// @vitest-environment jsdom
// 4886: Formlar kütüphanesi, klasörden toplu alma ve topluca yayımlama.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SablonListesiCevabi, SablonOzeti } from '#paylasilan/sozlesme/formlar.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { yayimEngeli } from './gorunum.ts';
import { FormListesi } from './Kutuphane.tsx';

const yetki = vi.hoisted(() => ({ liste: [] as string[] }));
vi.mock('../../ortak/veri/yetki.ts', async (asil) => ({
  ...await asil<object>(),
  useYetki: () => ({ hazir: true, var: (i: string) => yetki.liste.includes(i), herhangi: (...l: string[]) => l.some((i) => yetki.liste.includes(i)) }),
}));

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const form = (id: number, ek: Partial<SablonOzeti>): SablonOzeti => ({
  id, kod: `ORN.KAL.FR.00${String(id)}`, ad: `ORN-Form ${String(id)}`, kategori: 'ORN-Kalite', kategoriId: 1, durum: 'taslak', yon: 'dikey', revNo: null, revTarihi: null, guncelleme: null, surum: 1,
  tasarim: { kisisel: false, onaylayanVar: false, bosHucre: 0, asilRevNo: '02', asilRevTarihi: '2024-05-06' }, ...ek,
});
const tasarim = (ek: Partial<NonNullable<SablonOzeti['tasarim']>>) => ({ kisisel: false, onaylayanVar: false, bosHucre: 0, asilRevNo: '02', asilRevTarihi: '2024-05-06', ...ek });
const FORMLAR = [
  form(1, { durum: 'yayinda', revNo: '03', revTarihi: '2026-09-12' }),
  form(2, {}),
  form(3, { kod: 'ORN.IKY.FR.003', kategori: 'ORN-İnsan Kaynakları', kategoriId: 2, tasarim: tasarim({ kisisel: true }) }),
  form(4, { tasarim: tasarim({ bosHucre: 301 }) }),
];
const BOLUMLER = { kategoriler: [{ id: 1, kod: 'KAL', ad: 'ORN-Kalite', sablonSayisi: 3, surum: 1 }, { id: 2, kod: 'IKY', ad: 'ORN-İnsan Kaynakları', sablonSayisi: 1, surum: 1 }] };

type Cevap = (adres: string, govde: Record<string, unknown>, basliklar: Record<string, string>) => Response | Promise<Response> | undefined;
let istekler: { adres: string; govde: Record<string, unknown>; kimlik: string | undefined }[] = [];
function ac(formlar: readonly SablonOzeti[], ozel: Cevap = () => undefined) {
  istekler = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const govde = secenek?.body === undefined ? {} : JSON.parse(String(secenek.body)) as Record<string, unknown>;
    const basliklar = (secenek?.headers ?? {}) as Record<string, string>;
    if (secenek?.method === 'POST') istekler.push({ adres: adres.replace(/^.*\/api/, ''), govde, kimlik: basliklar[ISTEK_KIMLIGI_BASLIGI] });
    const o = await ozel(adres, govde, basliklar);
    if (o !== undefined) return o;
    if (adres.endsWith('/formlar/tasarim') || adres.endsWith('/formlar/sablonlar')) return json(200, { sablonlar: [...formlar] } satisfies SablonListesiCevabi);
    if (adres.endsWith('/formlar/kategoriler')) return json(200, BOLUMLER);
    if (adres.endsWith('/kurum-logosu')) return json(200, { logo: null });
    if (adres.endsWith('/formlar/tasarim/roller')) return json(200, { roller: [{ id: 5, ad: 'ORN-Müdür' }] });
    if (adres.includes('/formlar/ara?')) return json(200, { eslesenler: [] });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
  }));
  const Yer = () => <output data-testid="yer">{useLocation().pathname}</output>;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><MemoryRouter initialEntries={['/formlar']}>
      <Yer /><Routes><Route path="/formlar" element={<FormListesi />} /><Route path="*" element={null} /></Routes>
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
  );
}
const tablo = (ad: string) => screen.findByRole('table', { name: ad });
const YAZAR = ['formlar.oku', 'formlar.sablon-yaz'];

beforeEach(() => { yetki.liste = YAZAR; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Formlar kütüphanesi', () => {
  it('dolduran yayındaki listeyi okur; yeni form, toplu alma, seçim ve durum süzgeci görmez', async () => {
    yetki.liste = ['formlar.oku'];
    ac([FORMLAR[0] as SablonOzeti]);
    expect(within(await tablo('Formlar')).getByText('ORN-Form 1')).toBeTruthy();
    const adresler = vi.mocked(fetch).mock.calls.map(([a]) => String(a));
    expect(adresler.some((a) => a.endsWith('/formlar/tasarim'))).toBe(false);
    for (const ad of ['Form tasarla', 'Taslak']) expect(screen.queryByRole('button', { name: ad })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /diğer işlemler/ })).toBeNull();
  });

  it('fihrist bölümü ve sayıları gösterir; süzgeç sayıları da daraltır', async () => {
    ac(FORMLAR);
    const t = await tablo('Formlar');
    const fihrist = screen.getByRole('navigation', { name: 'Bölümler' });
    expect(await within(fihrist).findByRole('button', { name: /ORN-Kalite\s*3/ })).toBeTruthy();
    fireEvent.click(within(fihrist).getByRole('button', { name: /ORN-İnsan Kaynakları/ }));
    await waitFor(() => expect(within(t).queryByText('ORN-Form 1')).toBeNull());
    expect(within(t).getByText('ORN-Form 3')).toBeTruthy();
    fireEvent.click(within(fihrist).getByRole('button', { name: /Bütün bölümler/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Yürürlükte' }));
    expect(await within(fihrist).findByRole('button', { name: /ORN-Kalite\s*1/ })).toBeTruthy();
    expect(within(fihrist).getByRole('button', { name: /ORN-İnsan Kaynakları\s*0/ })).toBeTruthy();
  });

  it('formun içindeki yazıyı bulur ve nerede geçtiğini yazar', async () => {
    ac(FORMLAR, (a) => (a.includes('/formlar/ara?q=tork') ? json(200, { eslesenler: [{ id: 2, yazi: 'ORN-Tork değeri' }] }) : undefined));
    await tablo('Formlar');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'tork' } });
    expect(await screen.findByText('İçinde: ORN-Tork değeri')).toBeTruthy();
    expect(screen.queryByText('ORN-Form 1')).toBeNull();
  });

  it('yayındaki form kendi sayfasında, taslak stüdyoda açılır', async () => {
    ac(FORMLAR);
    fireEvent.click(within(await tablo('Formlar')).getByText('ORN-Form 2'));
    await waitFor(() => expect(screen.getByTestId('yer').textContent).toBe('/formlar/tasarim/2'));
  });

  it('topluca yayımlamada formu taslak bırakan nedenler; 300 sınırı', () => {
    const neden = (ek: Partial<NonNullable<SablonOzeti['tasarim']>>, secildi = false) => yayimEngeli(form(9, { tasarim: tasarim(ek) }), secildi);
    expect(neden({})).toBeNull();
    expect(neden({ bosHucre: 300 })).toBeNull();
    expect(neden({ bosHucre: 301 })).toMatch(/Liste olabilir/);
    expect(neden({ asilRevTarihi: null })).toMatch(/revizyon/);
    expect(neden({ asilRevNo: null })).toMatch(/revizyon/);
    expect(neden({ kisisel: true })).toMatch(/Kişisel/);
    expect(neden({ kisisel: true }, true)).toBeNull();
    expect(neden({ kisisel: true, onaylayanVar: true })).toBeNull();
    expect(yayimEngeli(FORMLAR[0] as SablonOzeti, true)).toBe('Taslak değil.');
  });
});

describe('topluca yayımlama', () => {
  const sec = async () => {
    const t = await tablo('Formlar');
    fireEvent.click(within(t).getByRole('checkbox', { name: /Tüm|Hepsini/ }));
    fireEvent.click(screen.getByRole('button', { name: /Taslakları yayımla/ }));
  };
  const yayinlandi = (id: number) => json(200, { ...form(id, {}), revizyonlar: [{ id: 90 + id }] });

  it('uygun taslak kâğıttaki revizyonla yayımlanır, ötekiler nedeniyle kalır; ayar yetkisi yoksa klasöre dosya gönderilmez', async () => {
    ac(FORMLAR, (a) => (a.endsWith('/tasarim/2/yayinla') ? yayinlandi(2) : undefined));
    await sec();
    const p = await screen.findByRole('dialog', { name: 'Taslakları yayımla' });
    fireEvent.click(within(p).getByRole('button', { name: '1 formu yayımla' }));
    expect(await within(p).findByText('Yayımlandı')).toBeTruthy();
    expect(within(p).getByText('Yayımlanan: 1 · Taslak kalan: 2 · Taslak olmayan: 1')).toBeTruthy();
    expect(istekler).toEqual([{ adres: '/formlar/tasarim/2/yayinla', kimlik: undefined, govde: { revNo: '02', revTarihi: '2024-05-06', ozet: 'Kâğıttaki Rev 02 ile yayımlandı.', surum: 1 } }]);
    expect(within(p).getByText(/Liste olabilir/)).toBeTruthy();
    expect(within(p).getByText(/Kişisel bilgi var/)).toBeTruthy();
  });

  it('onaylayan seçilince kişisel bilgili form önce onaylayanıyla kaydedilir, sonra yeni sürümle yayımlanır; biri olmazsa ötekiler sürer', async () => {
    ac(FORMLAR, (a, g) => {
      if (a.endsWith('/tasarim/2/yayinla')) return json(409, {});
      if (a.endsWith('/tasarim/3')) return json(200, { id: 3, bilgi: { kod: 'ORN.IKY.FR.003', onaylayanRoller: [], gorenRoller: [] }, icerik: { ogeler: [] }, surum: 1 });
      if (a.endsWith('/tasarim/3/kaydet')) return json(200, { bilgi: g['bilgi'], surum: 2 });
      return a.endsWith('/tasarim/3/yayinla') ? yayinlandi(3) : undefined;
    });
    await sec();
    const p = await screen.findByRole('dialog', { name: 'Taslakları yayımla' });
    fireEvent.click(await within(p).findByRole('checkbox', { name: 'ORN-Müdür' }));
    fireEvent.click(within(p).getByRole('button', { name: '2 formu yayımla' }));
    expect(await within(p).findByText('Yayımlandı')).toBeTruthy();
    expect(within(p).getByText('Bu arada değişti; yayımlanmadı.')).toBeTruthy();
    expect(istekler.map((i) => [i.adres, i.govde['surum']])).toEqual(expect.arrayContaining([['/formlar/tasarim/3/kaydet', 1], ['/formlar/tasarim/3/yayinla', 2]]));
    expect((istekler.find((i) => i.adres.endsWith('/kaydet'))?.govde['bilgi'] as { onaylayanRoller: number[] }).onaylayanRoller).toEqual([5]);
  });
});

describe('klasörden toplu alma', () => {
  // jsdom'un dosyasında text() yoktur.
  const yaziDosyasi = (ad: string, yazi: string) => Object.assign(new File([yazi], ad), { text: async () => yazi });
  const dosya = (ad: string, ek: Record<string, unknown> = {}) => yaziDosyasi(`${ad}.json`, JSON.stringify({
    bicim: 'core-form-1', tur: 'form', no: ad, ad: `ORN-${ad}`, bolumKodu: 'KAL', bolumAdi: 'ORN-Kalite', revNo: '01', revTarihi: '2024-01-02', yon: 'dikey', icerik: { ogeler: [] }, ...ek,
  }));
  const ozet = () => screen.getByText(/Alınacak: |Alındı: /).textContent;
  async function klasorSec(dosyalar: File[]) {
    fireEvent.click(await screen.findByRole('button', { name: /diğer işlemler/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Tasarlanmış form al (.json)' }));
    fireEvent.change(await screen.findByLabelText(/Klasör seç/), { target: { files: dosyalar } });
    return tablo('Klasördeki belgeler');
  }

  it('her dosya bir sonuç alır; yalnız yeni formlar tek tek gider', async () => {
    ac(FORMLAR, (a, g) => (a.endsWith('/tasarim/al') ? (g['kod'] === 'YENI-2' ? json(400, { kod: 'DOGRULAMA', mesaj: 'ORN-hücre taşıyor' }) : json(200, { durum: 'alindi', id: 50, not: null })) : undefined));
    const t = await klasorSec([
      dosya('YENI-1'), dosya('YENI-2'), dosya('YENI-1'), dosya('ORN.KAL.FR.001'), dosya('PR-1', { tur: 'prosedur' }), yaziDosyasi('bozuk.json', '{'), yaziDosyasi('resim.pdf', 'x'),
    ]);
    expect(ozet()).toBe('Alınacak: 2 · Atlanır: 1 · Alınamaz: 2 · Bu adımda alınmaz: 1');
    expect(within(t).getByText('bozuk.json')).toBeTruthy();
    expect(within(t).getByText('Aynı numara klasörde ikinci kez.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '2 formu taslak al' }));
    expect(await screen.findByText('ORN-hücre taşıyor')).toBeTruthy();
    expect(ozet()).toBe('Alındı: 1 · Atlanır: 1 · Alınamaz: 3 · Bu adımda alınmaz: 1');
    expect(istekler.map((i) => i.govde['kod'])).toEqual(['YENI-1', 'YENI-2']);
    expect(istekler[0]?.govde).toMatchObject({ revNo: '01', revTarihi: '2024-01-02', bolumKodu: 'KAL', yon: 'dikey' });
  });

  it('bağlantı kesilince durur, kaçta kaldığını yazar; yeniden basınca kalan aynı istek kimliğiyle gider', async () => {
    let kopuk = true;
    ac(FORMLAR, (a, g) => {
      if (!a.endsWith('/tasarim/al')) return undefined;
      if (g['kod'] === 'YENI-2' && kopuk) { kopuk = false; throw new TypeError('ağ'); }
      return json(200, { durum: 'alindi', id: 50, not: null });
    });
    await klasorSec([dosya('YENI-1'), dosya('YENI-2'), dosya('YENI-3')]);
    fireEvent.click(screen.getByRole('button', { name: '3 formu taslak al' }));
    expect(await screen.findByText(/1 form alındı, 2 form kaldı/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '2 formu taslak al' }));
    await waitFor(() => expect(ozet()).toBe('Alındı: 3'));
    const ikinci = istekler.filter((i) => i.govde['kod'] === 'YENI-2');
    expect(ikinci.length).toBeGreaterThanOrEqual(2);
    expect(new Set(ikinci.map((i) => i.kimlik)).size).toBe(1);
    expect(new Set(istekler.map((i) => i.kimlik)).size).toBe(3);
  });
});
