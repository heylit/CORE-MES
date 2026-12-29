import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { KategoriAyari, KategoriAyarlariCevabi } from '#paylasilan/sozlesme/satin-alma-kategori.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { KategoriAyarlari } from './KategoriAyarlari.tsx';

const kategori = (onKod: string, ad: string, ek: Partial<KategoriAyari> = {}): KategoriAyari => ({
  onKod, ad, aciklama: '', tur: 'malzeme', kapali: false, planlamaOnayi: true, butceKalemi: null, rolIdleri: [], sorumluKisiId: null, yedekKisiId: null, surum: 1, ...ek,
});
const cevap = (ek: Partial<KategoriAyarlariCevabi> = {}): KategoriAyarlariCevabi => ({
  kategoriler: [kategori('URT', 'Üretim', { rolIdleri: [1, 2], sorumluKisiId: 7, yedekKisiId: 8 }), kategori('SRF', 'Sarf', { rolIdleri: [2] })],
  eskiAdlar: [{ ad: 'Malzeme', butceKalemi: null }], roller: [{ id: 1, ad: 'Planlama Müdürü' }, { id: 2, ad: 'Depo' }], hepsiniAcanRoller: ['Satın Alma'],
  kisiler: [{ id: 7, ad: 'Deneme Alıcı' }, { id: 8, ad: 'Deneme Yedek' }], onKodNumarada: true, ...ek,
});
interface Istek { yol: string; govde: Record<string, unknown> }
// Sunucunun tuttuğu tek kopya: yazma yalnız okunan sürümle geçer.
function sunucu(ilk: KategoriAyarlariCevabi, ret?: (i: Istek) => { status: number; govde: unknown } | null) {
  const durum = { v: ilk };
  const yazilan: Istek[] = [];
  const json = (g: unknown, status = 200) => new Response(JSON.stringify(g), { status, headers: { 'content-type': 'application/json' } });
  vi.stubGlobal('fetch', vi.fn(async (adres: string, init?: RequestInit) => {
    const yol = String(adres).replace('/api', '');
    if (init?.method !== 'POST') return json(durum.v);
    const istek = { yol, govde: JSON.parse(String(init.body)) as Record<string, unknown> };
    yazilan.push(istek);
    const r = ret?.(istek);
    if (r) return json(r.govde, r.status);
    const kod = /kategorileri\/([A-Z]+)\/kaydet/.exec(yol)?.[1];
    const eski = durum.v.kategoriler.find((k) => k.onKod === kod);
    if (eski && eski.surum !== istek.govde['surum']) return json(eskiSurumGovdesi(), 409);
    if (eski) durum.v = { ...durum.v, kategoriler: durum.v.kategoriler.map((k) => (k === eski ? { ...k, ...istek.govde, surum: k.surum + 1 } as KategoriAyari : k)) };
    return json(durum.v);
  }));
  return { yazilan, durum };
}
const eskiSurumGovdesi = () => ({ kod: 'CAKISMA', mesaj: 'Kayıt değişti.', ayrinti: { neden: 'eski-surum' } });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
async function ac() {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><KategoriAyarlari /></BildirimSaglayici></QueryClientProvider>);
  await screen.findByText('Üretim');
}
const satir = (ad: string) => screen.getByText(ad, { selector: 'b' }).closest('tr')!;
const hucreSec = async (ad: RegExp, secenek: string) => {
  fireEvent.click(screen.getByRole('button', { name: ad }), { detail: 1 });
  const kutu = await screen.findByRole('combobox', { name: ad });
  fireEvent.change(kutu, { target: { value: secenek } });
  fireEvent.blur(kutu);
};

describe('talep kategorileri ayarı', () => {
  it('tek tabloda ön kod, tür, kim açar, sorumlu, yedek, 1. onay ve bütçe kalemi görünür; eski adın yalnız bütçe kalemi seçilir', async () => {
    sunucu(cevap());
    await ac();
    const urt = within(satir('Üretim'));
    for (const x of ['URT', 'Malzeme', 'Planlama Müdürü, Depo', 'Deneme Alıcı', 'Deneme Yedek', 'İster', 'Seçilmedi']) expect(urt.getByText(x)).toBeTruthy();
    const eski = within(satir('Malzeme'));
    expect(eski.getByText('Yeni talepte seçilmez')).toBeTruthy();
    expect(eski.getAllByRole('button')).toHaveLength(1);
    expect(eski.getByRole('button', { name: /^Malzeme Bütçe kalemi/ })).toBeTruthy();
    expect(screen.getByText(/Her kategoriyi açanlar: Satın Alma\./)).toBeTruthy();
    expect(screen.queryByText(/Ön kod kullanılmıyor/)).toBeNull();
  });

  it('art arda iki hücre: ikincisi yeni sürümle gider, ikisi de kalır', async () => {
    const s = sunucu(cevap());
    await ac();
    await hucreSec(/^Sarf Sorumlu/, 'Deneme Alıcı');
    await hucreSec(/^Sarf 1\. onay/, 'İstemez');
    await waitFor(() => { expect(s.yazilan).toHaveLength(2); });
    expect(s.yazilan.map((i) => [i.yol, i.govde['surum'], i.govde['sorumluKisiId'], i.govde['planlamaOnayi'], i.govde['rolIdleri']])).toEqual([
      ['/satin-alma-kategorileri/SRF/kaydet', 1, 7, true, [2]], ['/satin-alma-kategorileri/SRF/kaydet', 2, 7, false, [2]],
    ]);
    await waitFor(() => { expect(within(satir('Sarf')).getByText('İstemez')).toBeTruthy(); });
  });

  it('1. onayda boş seçim vazgeçmektir: hiçbir şey yazılmaz, onay kalkmaz', async () => {
    const s = sunucu(cevap());
    await ac();
    await hucreSec(/^Sarf 1\. onay/, '');
    await hucreSec(/^Sarf Sorumlu/, 'Deneme Alıcı');
    await waitFor(() => { expect(s.yazilan).toHaveLength(1); });
    expect(s.yazilan[0]!.govde).toMatchObject({ sorumluKisiId: 7, planlamaOnayi: true });
    expect(within(satir('Sarf')).getByText('İster')).toBeTruthy();
  });

  it('sorumlu kalkınca yedek de kalkar; yedek sorumlu yapılınca yedek boşalır', async () => {
    const s = sunucu(cevap());
    await ac();
    await hucreSec(/^Üretim Sorumlu/, 'Deneme Yedek');
    await waitFor(() => { expect(s.durum.v.kategoriler[0]).toMatchObject({ sorumluKisiId: 8, yedekKisiId: null }); });
    await waitFor(() => { expect(within(satir('Üretim')).getByRole('button', { name: /Yedek: boş/ })).toBeTruthy(); });
    await hucreSec(/^Üretim Yedek/, 'Deneme Alıcı');
    await waitFor(() => { expect(s.durum.v.kategoriler[0]).toMatchObject({ sorumluKisiId: 8, yedekKisiId: 7 }); });
    await hucreSec(/^Üretim Sorumlu/, '');
    await waitFor(() => { expect(s.durum.v.kategoriler[0]).toMatchObject({ sorumluKisiId: null, yedekKisiId: null }); });
  });

  it('başkası değiştirdiyse hücre nedenini yazar, yeni değer gelir ve kişinin seçimi üstüne yazılmaz', async () => {
    const s = sunucu(cevap());
    await ac();
    s.durum.v = { ...s.durum.v, kategoriler: s.durum.v.kategoriler.map((k) => ({ ...k, surum: 2, butceKalemi: 'egitim' as const })) };
    await hucreSec(/^Sarf Sorumlu/, 'Deneme Alıcı');
    expect(await screen.findByText(/başkası değiştirdi/)).toBeTruthy();
    await waitFor(() => { expect(within(satir('Sarf')).getByText('Eğitim')).toBeTruthy(); });
    expect(s.durum.v.kategoriler[1]!.sorumluKisiId).toBeNull();
  });

  it('eski adın bütçe kalemi kendi ucuna gider', async () => {
    const s = sunucu(cevap());
    await ac();
    await hucreSec(/^Malzeme Bütçe kalemi/, 'Eğitim');
    await waitFor(() => { expect(s.yazilan).toEqual([{ yol: '/satin-alma-kategorileri/eski-ad', govde: { ad: 'Malzeme', butceKalemi: 'egitim' } }]); });
  });

  it('yeni kategori: eksik alanlar yanında yazar ve istek gitmez; ön kod büyük harfe çevrilir', async () => {
    const s = sunucu(cevap());
    await ac();
    fireEvent.click(screen.getByRole('button', { name: 'Yeni kategori' }));
    const p = within(await screen.findByRole('dialog'));
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    expect(p.getByText(/Ön kod 2 ile 4 büyük harf/)).toBeTruthy();
    expect(p.getByText('Kategori adı yazın.')).toBeTruthy();
    expect(p.getByText('Talep türünü seçin.')).toBeTruthy();
    expect(s.yazilan).toHaveLength(0);
    fireEvent.change(p.getByLabelText(/Ön kod/), { target: { value: 'orn' } });
    fireEvent.change(p.getByLabelText(/Kategori adı/), { target: { value: ' ORN Kategori ' } });
    fireEvent.change(p.getByLabelText(/Talep türü/), { target: { value: 'ikisi' } });
    fireEvent.click(p.getByLabelText('Depo'));
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(s.yazilan).toHaveLength(1); });
    expect(s.yazilan[0]).toEqual({ yol: '/satin-alma-kategorileri/ekle', govde: {
      onKod: 'ORN', ad: 'ORN Kategori', aciklama: '', tur: 'ikisi', kapali: false, planlamaOnayi: true, butceKalemi: null, rolIdleri: [2], sorumluKisiId: null, yedekKisiId: null,
    } });
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
  });

  it('düzenleme: ön kod değişmez; sunucunun reddi alanın yanında kalır, yazılan durur', async () => {
    const s = sunucu(cevap(), () => ({ status: 400, govde: { kod: 'DOGRULAMA', mesaj: '"Sarf" adı başka bir kategoride kullanılıyor.', alan: 'ad' } }));
    await ac();
    fireEvent.click(screen.getByRole('button', { name: 'Üretim kategorisini düzenle' }));
    const p = within(await screen.findByRole('dialog'));
    expect(p.queryByLabelText(/Ön kod/)).toBeNull();
    fireEvent.change(p.getByLabelText(/Kategori adı/), { target: { value: 'Sarf' } });
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    expect(await p.findByText('"Sarf" adı başka bir kategoride kullanılıyor.')).toBeTruthy();
    expect(p.getByLabelText<HTMLInputElement>(/Kategori adı/).value).toBe('Sarf');
    expect(s.yazilan[0]!.yol).toBe('/satin-alma-kategorileri/URT/kaydet');
  });

  it('numara kalıbında ön kod yoksa uyarır', async () => {
    sunucu(cevap({ onKodNumarada: false }));
    await ac();
    expect(screen.getByText(/Ön kod kullanılmıyor/)).toBeTruthy();
  });
});
