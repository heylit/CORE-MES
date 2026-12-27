import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Ayar } from '#paylasilan/sozlesme/ayarlar.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { SistemAyarlari } from './SistemAyarlari.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type VarsayilanliAyar = Ayar & { varsayilan?: Ayar['deger'] };
const sayi = (x: { anahtar: string; baslik: string; deger: number | null; varsayilan?: number | null }): VarsayilanliAyar =>
  ({ aciklama: 'Deneme açıklaması.', tur: 'sayi', enAz: 0, enCok: 100, ...x }) as VarsayilanliAyar;
const KDV = sayi({ anahtar: 'logo.kdv-orani', baslik: 'Deneme KDV', deger: 18, varsayilan: 20 });
const HIZMET = sayi({ anahtar: 'logo.hizmet-kdv-orani', baslik: 'Deneme hizmet KDV', deger: 10, varsayilan: null });
const AYNI = sayi({ anahtar: 'plan.motor-ufuk-gun', baslik: 'Deneme ufuk', deger: 30, varsayilan: 30 });
const BILINMEYEN = sayi({ anahtar: 'plan.bakim-girdisi', baslik: 'Deneme bakım', deger: 5 });
const EPOSTA = { anahtar: 'bildirim.eposta', baslik: 'Deneme e-posta gönderimi', aciklama: 'Deneme açıklaması.', tur: 'boolean', deger: false, varsayilan: true } as VarsayilanliAyar;

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
function kur(ilk: readonly VarsayilanliAyar[], adres = '/ayarlar?bolum=logo&konu=logo-genel', red?: () => Response) {
  let liste = [...ilk];
  const yazilan: { yol: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (tam: string, secenek: { method?: string; body?: string } = {}) => {
    const yol = tam.replace('/api', '');
    if (yol === '/ayarlar') return json(200, { ayarlar: liste });
    if (yol === '/bildirimler/eposta/durum') return json(200, { ortam: 'hazir', ayarAcik: false, kip: 'dis-servis', adres: 'smtp.ornek-servis.com:587', guvenlik: 'starttls', alanAdlari: [], gonderen: 'mes@ornek.local', kuyrukta: 3, son24Gonderilen: 0, son24Hata: 0, epostasizKisi: 0, sonGonderim: null });
    if (secenek.method === 'POST') {
      const govde = JSON.parse(secenek.body ?? 'null') as { deger: Ayar['deger'] };
      yazilan.push({ yol, govde });
      if (red) return red();
      const yeni = { ...liste.find((a) => yol === `/ayarlar/${a.anahtar}/degistir`)!, deger: govde.deger } as VarsayilanliAyar;
      liste = liste.map((a) => (a.anahtar === yeni.anahtar ? yeni : a));
      return json(200, yeni);
    }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData<Kullanici>(ortakAnahtarlar.oturum, { id: 1, ad: 'Deneme', islemler: ['ayarlar.yaz', 'bildirim.eposta-yonet'] });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[adres]}><SistemAyarlari ekranlar={[]} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return yazilan;
}
const sonuclar = () => screen.getByRole('region', { name: 'Arama sonuçları' });
const ara = (yazi: string) => { fireEvent.change(screen.getByRole('searchbox', { name: 'Ayar ara' }), { target: { value: yazi } }); };
const satirlar = () => [...document.querySelectorAll<HTMLElement>('.tc-ayd-satir')].map((s) => s.dataset['ayar']);

describe('Değiştirilenler ve varsayılana dönüş', () => {
  it('yalnız varsayılanından farklı ayarlar sayılır ve listelenir; varsayılanı bilinmeyen ayar değiştirilmiş sayılmaz', async () => {
    kur([KDV, HIZMET, AYNI, BILINMEYEN]);
    fireEvent.click(await screen.findByRole('button', { name: 'Değiştirilenler (2)' }));
    expect(satirlar()).toEqual(['logo.kdv-orani', 'logo.hizmet-kdv-orani']);
    expect(within(sonuclar()).getByText(/varsayılanı: % ?20|varsayılanı: 20/)).toBeTruthy();
    ara('hizmet');
    await waitFor(() => { expect(satirlar()).toEqual(['logo.hizmet-kdv-orani']); });
  });

  it('terminal kuralı kurulum varsayılanındaysa sapma gibi anlatılmaz; ondan farklıysa varsayılanı yazılır', async () => {
    const kural = (anahtar: string, baslik: string, deger: string, varsayilan: string) => ({
      anahtar, baslik, aciklama: 'Deneme açıklaması.', tur: 'secim', deger, varsayilan, secenekler: [{ deger: 'gec', etiket: 'Uyarır' }, { deger: 'durdur', etiket: 'Durdurur' }],
    }) as VarsayilanliAyar;
    kur([
      kural('uretim-emirleri.terminal-kapsam-disi', 'Deneme kapsam', 'durdur', 'gec'),
      kural('uretim-emirleri.terminal-atama-disi', 'Deneme atama', 'durdur', 'gec'),
    ]);
    fireEvent.click(await screen.findByRole('button', { name: 'Değiştirilenler (2)' }));
    const yazi = (ad: string) => sonuclar().querySelector(`[data-ayar="uretim-emirleri.terminal-${ad}"] .tc-ayd-varsayilan`)?.textContent;
    expect(yazi('kapsam-disi')).toMatch(/^Kurulum varsayılanında, ilk hâli: Uyarır( İlk hâline dön)?$/);
    expect(yazi('atama-disi')).toMatch(/^Değiştirilmiş, varsayılanı: Uyarır( Varsayılana dön)?$/);
  });

  it('başka ekranda değişen ayar listede durur, varsayılana buradan döndürülmez', async () => {
    kur([KDV, { ...HIZMET, degistirenEkran: 'Deneme ekranı' }]);
    fireEvent.click(await screen.findByRole('button', { name: 'Değiştirilenler (2)' }));
    expect(satirlar()).toEqual(['logo.kdv-orani', 'logo.hizmet-kdv-orani']);
    expect(within(sonuclar()).getAllByRole('button', { name: /varsayılana dön$/ }).map((d) => d.getAttribute('aria-label'))).toEqual(['Deneme KDV: varsayılana dön']);
  });

  it('değer boşken boşun anlamı açıklama açılmadan okunur', async () => {
    const aciklama = `${'Uzun deneme açıklaması. '.repeat(8)}Boş bırakılırsa genel oran geçer.`;
    kur([KDV, { ...HIZMET, deger: null, aciklama }], '/ayarlar?ayar=logo.hizmet-kdv-orani');
    await waitFor(() => { expect(satirlar()).toContain('logo.hizmet-kdv-orani'); });
    expect(document.querySelector('[data-ayar="logo.hizmet-kdv-orani"] .tc-ayd-aciklama b')?.textContent?.trim()).toBe('Boş bırakılırsa genel oran geçer.');
  });

  it('hiçbiri değişmemişse düğme çıkmaz', async () => {
    kur([AYNI, BILINMEYEN], '/ayarlar?bolum=uretim');
    await screen.findByRole('region', { name: 'Üretim ve plan' });
    expect(screen.queryByRole('button', { name: /^Değiştirilenler/ })).toBeNull();
  });

  it('dönüş eski ve yeni değeri sorar, vazgeçilince yazılmaz; onaylanınca satırın kendi komutuna gördüğü değerle gider, odak sonraki satıra geçer', async () => {
    const yazilan = kur([KDV, HIZMET]);
    fireEvent.click(await screen.findByRole('button', { name: 'Değiştirilenler (2)' }));
    const don = () => { fireEvent.click(screen.getByRole('button', { name: 'Deneme KDV: varsayılana dön' })); };
    don();
    const pencere = await screen.findByRole('dialog');
    expect(pencere.textContent).toMatch(/Şimdiki değer: .*18.*Yazılacak değer: .*20/);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    expect(yazilan).toEqual([]);
    don();
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Varsayılana dön' }));
    await waitFor(() => { expect(yazilan).toEqual([{ yol: '/ayarlar/logo.kdv-orani/degistir', govde: { deger: 20, beklenen: 18 } }]); });
    await waitFor(() => { expect(satirlar()).toEqual(['logo.hizmet-kdv-orani']); });
    await waitFor(() => { expect(document.activeElement?.closest('.tc-ayd-satir')?.getAttribute('data-ayar')).toBe('logo.hizmet-kdv-orani'); });
  });

  it('sunucu dönüşü reddederse iletisi çıkar, satır yerinde kalır', async () => {
    kur([KDV], undefined, () => json(422, { kod: 'KURAL', mesaj: 'Deneme reddi.' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Deneme KDV: varsayılana dön' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Varsayılana dön' }));
    expect((await screen.findAllByText(/Deneme reddi/)).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Deneme KDV: varsayılana dön' })).toBeTruthy();
  });
});

describe('e-posta gönderimi nereden açılırsa açılsın onay ister', () => {
  const AC = async (): Promise<void> => {
    const pencere = await screen.findByRole('dialog');
    expect(pencere.textContent).toContain('kuyruktaki 3 e-posta');
  };
  it('konudaki satırdan', async () => {
    const yazilan = kur([EPOSTA], '/ayarlar?ayar=bildirim.eposta');
    fireEvent.click(await screen.findByRole('switch', { name: EPOSTA.baslik }));
    await AC();
    expect(yazilan).toEqual([]);
  });
  it('aramadan', async () => {
    const yazilan = kur([EPOSTA]);
    await screen.findByRole('searchbox', { name: 'Ayar ara' });
    ara('e-posta gönderimi');
    fireEvent.click(await within(sonuclar()).findByRole('switch', { name: EPOSTA.baslik }));
    await AC();
    expect(yazilan).toEqual([]);
  });
  it('varsayılana dönerken: önce değerler, sonra ayarın kendi onayı', async () => {
    const yazilan = kur([EPOSTA]);
    fireEvent.click(await screen.findByRole('button', { name: 'Değiştirilenler (1)' }));
    fireEvent.click(screen.getByRole('button', { name: `${EPOSTA.baslik}: varsayılana dön` }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Varsayılana dön' }));
    await waitFor(AC);
    expect(yazilan).toEqual([]);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Onayla' }));
    await waitFor(() => { expect(yazilan).toEqual([{ yol: '/ayarlar/bildirim.eposta/degistir', govde: { deger: true, beklenen: false } }]); });
  });
});

describe('uzun sonuç listesi', () => {
  it('ilk 25 ayar çizilir, gerisi düğmeyle gelir', async () => {
    kur(Array.from({ length: 30 }, (_, i) => sayi({ anahtar: `deneme.ayar-${String(i)}`, baslik: `Kırmızıbalık ${String(i)}`, deger: 1 })));
    await screen.findByRole('searchbox', { name: 'Ayar ara' });
    ara('kırmızıbalık');
    await waitFor(() => { expect(satirlar()).toHaveLength(25); });
    fireEvent.click(screen.getByRole('button', { name: 'Kalan 5 ayarı göster' }));
    expect(satirlar()).toHaveLength(30);
  });
});
