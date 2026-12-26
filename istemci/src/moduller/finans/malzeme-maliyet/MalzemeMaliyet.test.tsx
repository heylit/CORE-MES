import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '../../../ortak/veri/api.ts';
import { MalzemeMaliyet, malzemeSuz } from './MalzemeMaliyet.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
// Kart kodları ve tutarlar uydurmadır.
const maliyet = (anahtar: number, birimMaliyet: string, surum = 2) => ({ anahtar, birimMaliyet, paraBirimi: 'TRY', guncelleme: '2026-11-28T07:12:00.000Z', guncelleyenId: 1, surum });
const SATIRLAR = [
  { anahtar: 1, kod: 'HM-ORN-00001', ad: 'ORNEK Çubuk Ø50', tur: 'hammadde', birim: 'kg', aktif: true, maliyet: maliyet(1, '42.5000'), kullanilanFiyat: null },
  { anahtar: 4, kod: 'SR-ORN-00004', ad: 'ORNEK Kesme yağı', tur: 'sarf', birim: 'lt', aktif: true, maliyet: null, kullanilanFiyat: { birimFiyat: '40', kaynak: 'son-alis' as const, alisGunu: '2026-10-05' } },
  { anahtar: 7, kod: 'HM-ORN-00007', ad: 'ORNEK Eski levha', tur: 'hammadde', birim: 'kg', aktif: false, maliyet: maliyet(7, '38.9000', 1), kullanilanFiyat: null },
];

function sunucuKur(islemler: string[], kesildi = false) {
  const istekler: { yontem: string; yol: string; govde: unknown; kimlik: string | null }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const basliklar = new Headers(secenek?.headers);
    istekler.push({ yontem: secenek?.method ?? 'GET', yol, govde: secenek?.body ? JSON.parse(String(secenek.body)) : undefined, kimlik: basliklar.get(ISTEK_KIMLIGI_BASLIGI) });
    if (yol === '/oturum') return json(200, { kullanici: { id: 9, ad: 'Deneme', islemler } });
    if (yol === '/finans/malzeme-maliyetleri') return json(200, { satirlar: SATIRLAR, kesildi });
    if (yol.endsWith('/yaz')) return json(200, { maliyet: maliyet(1, '45.0000') });
    if (yol.endsWith('/kaldir')) return json(200, { kaldirilan: { tur: 'malzeme', anahtar: 1 } });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}
function ac() {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><MalzemeMaliyet /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Malzeme maliyetleri (4106 a)', () => {
  it('finans.maliyet-oku listeyi görür: tür ve birim yazılır, girilmemiş "Girilmedi", pasif rozetli; düzenleme düğmesi yok', async () => {
    const istekler = sunucuKur(['finans.maliyet-oku']);
    ac();
    const tablo = await screen.findByRole('table', { name: 'Malzeme maliyetleri' });
    expect(within(tablo).getByText('42,50 ₺')).toBeTruthy();
    expect(within(tablo).getByText('Girilmedi')).toBeTruthy();
    expect(within(tablo).getByText('Pasif')).toBeTruthy();
    expect(within(tablo).getByText('Sarf')).toBeTruthy();
    expect(within(tablo).getByText('lt')).toBeTruthy();
    expect(within(tablo).queryByText('0,00 ₺')).toBeNull();
    expect(screen.getByText(/Rotası olan mamul ve yarı mamul burada yok/)).toBeTruthy();
    expect(screen.queryByText(/ilk 2000 aktif kartı/)).toBeNull();
    expect(screen.queryByRole('button', { name: /maliyetini (düzenle|gir|kaldır)/ })).toBeNull();
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });

  it('4897: girilmemiş maliyetin yerine kullanılan fiyat kaynağı ve günüyle yazar; girilmişte "Girilen maliyet"', async () => {
    sunucuKur(['finans.maliyet-oku']);
    ac();
    const tablo = await screen.findByRole('table', { name: 'Malzeme maliyetleri' });
    const satir = (kod: string) => within(tablo).getByText(kod).closest('tr')!;
    expect(satir('SR-ORN-00004').textContent).toContain('40,00 ₺ Son alış, 05.10.2026');
    expect(within(satir('SR-ORN-00004')).getByText('Girilmedi')).toBeTruthy();
    expect(within(satir('HM-ORN-00001')).getByText('Girilen maliyet')).toBeTruthy();
    expect(screen.getByText(/Satın Alma kg fiyatı, o da yoksa son alış/)).toBeTruthy();
  });

  it('finans.maliyet-yaz tutarı sürümle yazar; girilmemiş satır sürümsüz ilk giriş olur; etikette birim yazar', async () => {
    const istekler = sunucuKur(['finans.maliyet-oku', 'finans.maliyet-yaz']);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'HM-ORN-00001 maliyetini düzenle' }));
    fireEvent.change(screen.getByLabelText(/Birim maliyet \(₺ \/ kg\)/), { target: { value: '45' } });
    fireEvent.submit(screen.getByRole('form', { name: 'HM-ORN-00001 birim maliyeti' }));
    await vi.waitFor(() => expect(istekler.some((i) => i.yol === '/finans/maliyetler/malzeme/yaz')).toBe(true));
    expect(istekler.find((i) => i.yol === '/finans/maliyetler/malzeme/yaz')?.govde).toEqual({ anahtar: 1, birimMaliyet: 45, paraBirimi: 'TRY', surum: 2 });
    fireEvent.click(await screen.findByRole('button', { name: 'SR-ORN-00004 maliyetini gir' }));
    fireEvent.change(screen.getByLabelText(/Birim maliyet \(₺ \/ lt\)/), { target: { value: '12,75' } });
    fireEvent.submit(screen.getByRole('form', { name: 'SR-ORN-00004 birim maliyeti' }));
    await vi.waitFor(() => expect(istekler.filter((i) => i.yol === '/finans/maliyetler/malzeme/yaz').length).toBe(2));
    expect(istekler.filter((i) => i.yol === '/finans/maliyetler/malzeme/yaz')[1]?.govde).toEqual({ anahtar: 4, birimMaliyet: 12.75, paraBirimi: 'TRY', surum: null });
  });

  it('boş tutar gönderilmez, kaldırmaya yönlendirir', async () => {
    const istekler = sunucuKur(['finans.maliyet-oku', 'finans.maliyet-yaz']);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'HM-ORN-00001 maliyetini düzenle' }));
    fireEvent.change(screen.getByLabelText(/Birim maliyet/), { target: { value: ' ' } });
    fireEvent.submit(screen.getByRole('form', { name: 'HM-ORN-00001 birim maliyeti' }));
    expect((await screen.findAllByText(/maliyeti bilinmiyorsa "Kaldır"/)).length).toBeGreaterThan(0);
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });

  it('pasif kartın maliyeti de kaldırılır: onayla gider, sürüm gövdede, istek kimliği başlıkta', async () => {
    const istekler = sunucuKur(['finans.maliyet-oku', 'finans.maliyet-yaz']);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'HM-ORN-00007 maliyetini kaldır' }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText(/38,90 ₺ \/ kg kaldırılacak/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaldır' }));
    await vi.waitFor(() => expect(istekler.some((i) => i.yol === '/finans/maliyetler/malzeme/7/kaldir')).toBe(true));
    const k = istekler.find((i) => i.yol === '/finans/maliyetler/malzeme/7/kaldir');
    expect(k?.govde).toEqual({ surum: 1 });
    expect(k?.kimlik).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('malzemeSuz: kod ya da ad (Türkçe harf farkı yok sayılır), tür ve girilmemiş birlikte süzer', () => {
    expect(malzemeSuz(SATIRLAR, { arama: 'çubuk', tur: '', girilmemis: false }).map((x) => x.anahtar)).toEqual([1]);
    expect(malzemeSuz(SATIRLAR, { arama: 'orn-0000', tur: 'hammadde', girilmemis: false }).map((x) => x.anahtar)).toEqual([1, 7]);
    expect(malzemeSuz(SATIRLAR, { arama: '', tur: '', girilmemis: true }).map((x) => x.anahtar)).toEqual([4]);
    expect(malzemeSuz(SATIRLAR, { arama: '', tur: 'sarf', girilmemis: true }).map((x) => x.anahtar)).toEqual([4]);
  });

  it('arama ve süzgeçler tabloyu daraltır; uyan yoksa ayrı ileti', async () => {
    sunucuKur(['finans.maliyet-oku']);
    ac();
    const tablo = await screen.findByRole('table', { name: 'Malzeme maliyetleri' });
    const tur = screen.getByRole('group', { name: 'Tür' });
    expect(within(tur).getByRole('button', { name: 'Hammadde 2' })).toBeTruthy();
    fireEvent.click(within(tur).getByRole('button', { name: 'Girilmedi 1' }));
    expect(within(tablo).queryByText('HM-ORN-00001')).toBeNull();
    expect(within(tablo).getByText('SR-ORN-00004')).toBeTruthy();
    fireEvent.click(within(tur).getByRole('button', { name: 'Girilmedi 1' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Malzeme ara' }), { target: { value: 'levha' } });
    expect(within(screen.getByRole('table', { name: 'Malzeme maliyetleri' })).getByText('HM-ORN-00007')).toBeTruthy();
    expect(screen.queryByText('HM-ORN-00001')).toBeNull();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Malzeme ara' }), { target: { value: 'yok-boyle' } });
    expect(await screen.findByText('Aramaya uyan malzeme yok.')).toBeTruthy();
  });

  it('düzenleme formu pencerede açılır, Vazgeç kapatır', async () => {
    sunucuKur(['finans.maliyet-oku', 'finans.maliyet-yaz']);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'HM-ORN-00001 maliyetini düzenle' }));
    const pencere = await screen.findByRole('dialog', { name: 'HM-ORN-00001: birim maliyet' });
    expect(within(pencere).getByRole('form', { name: 'HM-ORN-00001 birim maliyeti' })).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog', { name: 'HM-ORN-00001: birim maliyet' })).toBeNull());
  });

  it('liste kesildiyse söylenir', async () => {
    sunucuKur(['finans.maliyet-oku'], true);
    ac();
    expect(await screen.findByText(/ilk 2000 aktif kartı/)).toBeTruthy();
  });

  it('finans.maliyet-oku yoksa liste istenmez, yetki iletisi görünür', async () => {
    const istekler = sunucuKur(['finans.oku', 'finans.maliyet-yaz']);
    ac();
    await screen.findByText('Malzeme maliyetlerini görme yetkiniz yok.');
    expect(istekler.some((i) => i.yol.startsWith('/finans/malzeme-maliyetleri'))).toBe(false);
  });
});
