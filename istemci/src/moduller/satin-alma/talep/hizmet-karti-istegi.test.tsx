import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { MalzemeSecenekleriCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { TalepAc } from './TalepAc.tsx';
import { hizmetKartiIstegi, hizmetKartiYolu, kartAcildiDinle, kartAcildiDuyur, type AcilanKart } from './kart-istegi.ts';
import { TEK_KATEGORI } from './kategori-test-ortak.ts';

// 4701: hizmet kaleminde "Yeni kart aç" yeni hizmet kartını dolu açar; açılan kart istendiği kaleme işlenir. Veriler uydurmadır (ORN-).
type Kartlar = MalzemeSecenekleriCevabi['malzemeler'];
const HIZMET: Kartlar[number] = { no: 11, kod: 'HZ-ORN-00011', ad: 'ORN kaplama', birim: 'saat', kategori: null, katalogId: null };
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
let hizmetler: Kartlar | null = [];
let aramalar: string[] = [];

beforeEach(() => {
  hizmetler = [];
  aramalar = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    if (yol.startsWith('/satin-alma-malzeme-secenekleri?')) {
      aramalar.push(yol);
      return hizmetler === null ? json(500, { kod: 'HATA', mesaj: 'yok' }) : json(200, { malzemeler: hizmetler });
    }
    if (yol === '/satin-alma-acik-emirler') return json(200, { emirler: [] });
    if (yol === '/satin-alma-talepleri/kategori-secenekleri') return json(200, TEK_KATEGORI);
    if (yol.startsWith('/logo/hizmet-ara?')) return json(200, { durum: 'tamam', ileti: null, kartlar: [{ logoKayitNo: 5, kod: 'ORN-LGH-5', ad: 'ORN Logo kaplama', coreda: false }] });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const ac = async () => {
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={q}><BildirimSaglayici><TalepAc /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
  fireEvent.click((await screen.findByRole('button', { name: 'Hizmet' })));
};
const sorgu = (bag: HTMLElement) => { const a = new URL(bag.getAttribute('href')!, 'http://x'); return { yol: a.pathname, ...Object.fromEntries(a.searchParams) } as Record<string, string>; };
const kartIste = () => screen.getByRole('link', { name: 'Yeni kart aç' });
const aramaKutusu = () => screen.getByRole('combobox', { name: 'Hizmet' });
const adiylaYaz = (ad: string, birim: string) => {
  fireEvent.focus(aramaKutusu());
  fireEvent.click(screen.getByRole('button', { name: 'Adıyla yazın' }));
  fireEvent.change(screen.getByLabelText(/Kalem adı/), { target: { value: ad } });
  fireEvent.change(screen.getByLabelText(/^Birim/), { target: { value: birim } });
};
const duyur = async (k: AcilanKart) => { await act(async () => { kartAcildiDuyur(k); await new Promise((c) => { setTimeout(c, 50); }); }); };

describe('istek adresi', () => {
  it('dolu alanlar taşınır, boşlar yazılmaz; okuyan taraf aynısını geri verir', () => {
    expect(hizmetKartiYolu({ ad: ' ', birim: '' })).toBe('/malzemeler/yeni?tur=hizmet');
    const yol = hizmetKartiYolu({ ad: ' ORN ısıl & işlem ', birim: 'saat', logoKodu: 'ORN-1', kategori: 'Nakliye', kalem: 'k1' });
    expect(hizmetKartiIstegi(new URL(yol, 'http://x').searchParams)).toEqual({ ad: 'ORN ısıl & işlem', birim: 'saat', logoKodu: 'ORN-1', kategori: 'Nakliye', kalem: 'k1' });
    expect(hizmetKartiIstegi(new URLSearchParams())).toEqual({ ad: '', birim: null, logoKodu: null, kategori: null, kalem: null });
  });

  it('biçimi bozuk duyuru dinleyene gitmez; bırakılan dinleyici duymaz', async () => {
    const gelen: AcilanKart[] = [];
    const birak = kartAcildiDinle((k) => gelen.push(k));
    const ham = new BroadcastChannel('tmi-talep-kart-istegi');
    ham.postMessage({ kalem: 'k1', kod: 5 });
    ham.postMessage(null);
    const k = { kalem: 'k1', kod: 'HZ-1', ad: 'a', birim: 'saat' };
    ham.postMessage(k);
    await waitFor(() => expect(gelen).toEqual([k]));
    birak();
    ham.postMessage(k);
    await new Promise((c) => { setTimeout(c, 50); });
    ham.close();
    expect(gelen).toHaveLength(1);
  });
});

describe('talepte hizmet kartı isteme', () => {
  it('aranan metin, talebin kategorisi ve kalem adrese yazılır; yeni sekmede açılır', async () => {
    await ac();
    fireEvent.change(aramaKutusu(), { target: { value: 'ORN taşıma' } });
    expect(sorgu(kartIste())).toEqual({ yol: '/malzemeler/yeni', tur: 'hizmet', ad: 'ORN taşıma', kategori: 'Kalite', kalem: expect.stringMatching(/.{8,}/) });
    expect([kartIste().getAttribute('target'), kartIste().getAttribute('rel')]).toEqual(['_blank', 'noopener']);
  });

  it('adıyla yazılan kalemde kart isteme bağlantısı kalemin adı ve birimiyle durur', async () => {
    await ac();
    adiylaYaz('ORN kaplama', 'saat');
    expect(sorgu(kartIste())).toMatchObject({ tur: 'hizmet', ad: 'ORN kaplama', birim: 'saat' });
  });

  it('malzeme kaleminde bağlantı değişmez; adıyla yazılan malzemede bağlantı yok', async () => {
    await ac();
    fireEvent.click((await screen.findByRole('button', { name: 'Malzeme' })));
    fireEvent.change(screen.getByRole('combobox', { name: 'Malzeme' }), { target: { value: 'ORN mil' } });
    expect(kartIste().getAttribute('href')).toBe('/malzemeler/yeni');
    fireEvent.click(screen.getByRole('button', { name: 'Adıyla yazın' }));
    expect(screen.queryByRole('link', { name: 'Yeni kart aç' })).toBeNull();
  });

  it('Logo hizmetinin satırındaki "Yeni kart aç" Logo adını ve kodunu taşır', async () => {
    await ac();
    fireEvent.change(aramaKutusu(), { target: { value: 'kaplama' } });
    const satir = (await screen.findByText('ORN Logo kaplama', {}, { timeout: 3000 })).closest('li')!;
    expect(sorgu(satir.querySelector('a')!)).toMatchObject({ tur: 'hizmet', ad: 'ORN Logo kaplama', logoKodu: 'ORN-LGH-5', kalem: expect.any(String) });
  });
});

describe('açılan kart kaleme işlenir', () => {
  const kalem = () => sorgu(kartIste())['kalem']!;

  it('kullanımdaki kart kaleme seçilir', async () => {
    await ac();
    adiylaYaz('ORN kaplama', 'saat');
    hizmetler = [{ ...HIZMET, no: 12, kod: 'HZ-ORN-000110' }, HIZMET];
    await duyur({ kalem: kalem(), kod: HIZMET.kod, ad: 'ORN kaplama', birim: 'saat' });
    expect(await screen.findByText('HZ-ORN-00011 kaleme seçildi.')).toBeTruthy();
    expect(aramalar.at(-1)).toBe('/satin-alma-malzeme-secenekleri?ara=HZ-ORN-00011&tur=hizmet');
    expect(screen.getAllByText('HZ-ORN-00011').length).toBeGreaterThan(0);
    expect(screen.queryByText('Kart seçilmedi')).toBeNull();
  });

  it('onaydaki kart da kaleme seçilir; satırda ve bildirimde onay beklediği yazar', async () => {
    await ac();
    adiylaYaz('ORN kaplama', 'saat');
    hizmetler = [{ ...HIZMET, onayBekliyor: true }];
    await duyur({ kalem: kalem(), kod: HIZMET.kod, ad: 'ORN kaplama', birim: 'saat' });
    expect(await screen.findByText('HZ-ORN-00011 kaleme seçildi; talebin onayı kartın onayını bekler.')).toBeTruthy();
    expect(screen.getByText('Kart onay bekliyor')).toBeTruthy();
    expect(screen.queryByText('Kart seçilmedi')).toBeNull();
    expect(screen.queryByLabelText(/Kalem adı/)).toBeNull();
  });

  it.each([['onaya gönderilmemiş kart', [] as Kartlar], ['okunamayan liste', null]])('%s: kalem kartın adı ve birimiyle kart bekler', async (_ad, liste) => {
    await ac();
    fireEvent.change(aramaKutusu(), { target: { value: 'ORN' } });
    const k = kalem();
    hizmetler = liste;
    await duyur({ kalem: k, kod: 'HZ-ORN-00020', ad: 'ORN taşıma', birim: 'sefer' });
    expect(await screen.findByText(/HZ-ORN-00020 açıldı ama henüz seçilemiyor/)).toBeTruthy();
    expect((screen.getByLabelText(/Kalem adı/) as HTMLInputElement).value).toBe('ORN taşıma');
    expect((screen.getByLabelText(/^Birim/) as HTMLInputElement).value).toBe('sefer');
    expect(screen.getByText('Kartsız kalem')).toBeTruthy();
    // Aynı kalem için ikinci kart istenmez: bağlantının yerinde açılan kart yazar.
    expect(screen.getByText('HZ-ORN-00020').parentElement?.textContent).toBe('HZ-ORN-00020 açıldı');
    expect(screen.queryByRole('link', { name: 'Yeni kart aç' })).toBeNull();
  });

  it('liste okunurken kaleme başka kart seçildiyse geç gelen cevap onu değiştirmez', async () => {
    await ac();
    adiylaYaz('ORN kaplama', 'saat');
    const k = kalem();
    const asil = globalThis.fetch;
    let birak: (r: Response) => void = () => undefined;
    vi.stubGlobal('fetch', vi.fn((adres: string) => (adres.includes('ara=HZ-ORN-00099') ? new Promise<Response>((r) => { birak = r; }) : asil(adres))));
    await duyur({ kalem: k, kod: 'HZ-ORN-00099', ad: 'ORN geç', birim: 'ay' });
    hizmetler = [HIZMET];
    await duyur({ kalem: k, kod: HIZMET.kod, ad: 'ORN kaplama', birim: 'saat' });
    await screen.findByText('HZ-ORN-00011 kaleme seçildi.');
    await act(async () => { birak(json(200, { malzemeler: [{ ...HIZMET, no: 99, kod: 'HZ-ORN-00099', ad: 'ORN geç' }] })); await new Promise((c) => { setTimeout(c, 50); }); });
    expect(screen.queryByText(/HZ-ORN-00099/)).toBeNull();
  });

  it('başka kalemin kartı ya da kartı seçilmiş kalem değişmez', async () => {
    await ac();
    adiylaYaz('ORN kaplama', 'saat');
    const k = kalem();
    await duyur({ kalem: 'baska', kod: 'HZ-ORN-00099', ad: 'ORN yabancı', birim: 'ay' });
    expect((screen.getByLabelText(/Kalem adı/) as HTMLInputElement).value).toBe('ORN kaplama');
    hizmetler = [HIZMET];
    await duyur({ kalem: k, kod: HIZMET.kod, ad: 'ORN kaplama', birim: 'saat' });
    await screen.findByText('HZ-ORN-00011 kaleme seçildi.');
    const once = aramalar.length;
    await duyur({ kalem: k, kod: 'HZ-ORN-00099', ad: 'ORN yabancı', birim: 'ay' });
    expect(aramalar).toHaveLength(once);
    expect(screen.queryByText(/HZ-ORN-00099/)).toBeNull();
  });
});
