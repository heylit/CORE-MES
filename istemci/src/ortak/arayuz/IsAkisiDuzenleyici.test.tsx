import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { IsAkisiTanimi, IsAkislariCevabi, IsAkislariGovdesi } from '#paylasilan/sozlesme/ayarlar.ts';
import { IS_AKISLARI, adimAdaylari, akislariKur, tanimaCevir } from '../rota/is-akislari.ts';
import { anahtarlar } from '../veri/anahtarlar.ts';
import { IsAkisiHaritasi } from './IsAkisiHaritasi.tsx';
import { taslakHatasi } from './IsAkisiDuzenleyici.tsx';

// Yazma isteği mutasyonla bir sonraki turda gider; "istek yok" ancak o tur geçtikten sonra ölçülebilir.
const turBekle = () => act(() => new Promise<void>((bitti) => { setTimeout(bitti, 0); }));

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

const TANIM: IsAkisiTanimi[] = [{ anahtar: 'orn', ad: 'ORN-Akış', simge: 'layers', adimlar: [
  { yol: '/siparisler/teklifler', ad: 'Teklif', simge: 'edit' },
  { yol: '/siparisler', ad: 'Sipariş', simge: 'list' },
] }];

function sunucuKur(baslangic: IsAkisiTanimi[] | null, yazmaDurumu = 200) {
  const yazilanlar: IsAkislariGovdesi[] = [];
  let saklanan = baslangic;
  vi.stubGlobal('fetch', vi.fn((adres: string, secenek: { body?: string } = {}) => {
    const yol = adres.replace('/api', '');
    if (yol === '/is-akislari') return Promise.resolve(json(200, { akislar: saklanan } satisfies IsAkislariCevabi));
    if (yol === '/is-akislari/degistir') {
      const govde = JSON.parse(secenek.body ?? '{}') as IsAkislariGovdesi;
      yazilanlar.push(govde);
      if (yazmaDurumu !== 200) return Promise.resolve(json(yazmaDurumu, { kod: 'ESKI_SURUM', mesaj: 'Kayıt siz açtıktan sonra değişti.' }));
      saklanan = govde.akislar;
      return Promise.resolve(json(200, { akislar: saklanan } satisfies IsAkislariCevabi));
    }
    return Promise.resolve(json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' }));
  }));
  return yazilanlar;
}

function ac(islemler: readonly string[]) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, { id: 1, ad: 'ORN Kişi', islemler });
  render(<QueryClientProvider client={istemci}><MemoryRouter><IsAkisiHaritasi /></MemoryRouter></QueryClientProvider>);
  return istemci;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('akis tanimi (3874 a)', () => {
  it('tanim yoksa koddaki akislar; tanimdaki simge taninmazsa yedek, bilinen sayacli sayfa sayacini alir', () => {
    expect(akislariKur(null)).toBe(IS_AKISLARI);
    const [a] = akislariKur([{ anahtar: 'x', ad: 'X', simge: 'yok-boyle', adimlar: [
      { yol: '/satin-alma/talepler', ad: 'Talep', simge: 'yok-boyle' }, { yol: '/stok', ad: 'Stok', simge: 'pallet' },
    ] }]);
    expect(a?.simge).toBe('layers');
    expect(a?.adimlar.map((d) => [d.simge, d.sayac ?? null])).toEqual([['file', 'talepler'], ['pallet', null]]);
    expect(tanimaCevir(IS_AKISLARI).flatMap((x) => x.adimlar).some((d) => 'sayac' in d)).toBe(false);
  });

  it('eklenebilir sayfalar tekil ve parametresizdir; varsayilan akislarin butun adimlari listededir', () => {
    const yollar = adimAdaylari().map((x) => x.yol);
    expect(new Set(yollar).size).toBe(yollar.length);
    expect(yollar.every((y) => /^\/[a-z0-9/-]*$/.test(y))).toBe(true);
    for (const d of IS_AKISLARI.flatMap((a) => a.adimlar)) expect(yollar, d.yol).toContain(d.yol);
  });

  it('taslak: adsiz, ayni adli ve tek sayfali akis kaydedilmez', () => {
    const [a] = akislariKur(TANIM);
    if (a === undefined) throw new Error('akis yok');
    expect(taslakHatasi([a])).toBeNull();
    expect(taslakHatasi([{ ...a, ad: '  ' }])).toEqual({ ileti: 'Her akışın bir adı olmalı.', anahtar: 'orn' });
    expect(taslakHatasi([a, { ...a, anahtar: 'b', ad: 'orn-akış' }])).toEqual({ ileti: '"orn-akış" adında iki akış var.', anahtar: 'b' });
    expect(taslakHatasi([{ ...a, adimlar: a.adimlar.slice(0, 1) }])?.ileti).toBe('"ORN-Akış" akışında en az iki farklı sayfa olmalı.');
    // 4312 (Risk r3): aynı sayfanın iki adımı tek başına akış değildir; başka sayfa eklenince geçer.
    const ilk = a.adimlar[0];
    if (ilk === undefined) throw new Error('adim yok');
    expect(taslakHatasi([{ ...a, adimlar: [ilk, ilk] }])?.ileti).toBe('"ORN-Akış" akışında en az iki farklı sayfa olmalı.');
    expect(taslakHatasi([{ ...a, adimlar: [ilk, ...a.adimlar] }])).toBeNull();
    expect(taslakHatasi([{ ...a, adimlar: a.adimlar.map((d, i) => (i === 1 ? { ...d, ad: ' ' } : d)) }]))
      .toEqual({ ileti: '"ORN-Akış" akışında 2. sayfanın adı boş.', anahtar: 'orn', adim: 1 });
  });
});

describe('akis haritasi duzenleme (3874 a)', () => {
  it('ayar yetkisi olmayan duzenle dugmesini gormez', async () => {
    sunucuKur(null);
    ac(['siparisler.oku']);
    await waitFor(() => expect(screen.getByText('Size açık bir iş akışı yok.')).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Akışları düzenle' })).toBeNull();
  });

  it('yonetici akisa ad verir, sayfa ekler, sirayi degistirir ve kaydeder; beklenen okunan tanimdir; kayit ortak anahtara yazilir', async () => {
    const yazilanlar = sunucuKur(TANIM);
    const istemci = ac(['ayarlar.yaz']);
    fireEvent.click(await screen.findByRole('button', { name: 'Akışları düzenle' }));
    const akis = within(await screen.findByRole('region', { name: 'ORN-Akış akışı' }));
    fireEvent.change(akis.getByRole('textbox', { name: 'Akış adı' }), { target: { value: 'ORN-Satış' } });
    fireEvent.click(akis.getByRole('button', { name: 'Sayfa ekle' }));
    const secici = within(screen.getByRole('group', { name: 'Sayfa ekle' }));
    fireEvent.change(secici.getByRole('searchbox', { name: 'Sayfa ara' }), { target: { value: 'sevkiyat' } });
    fireEvent.click(secici.getAllByRole('button', { name: /Sevkiyat işleri/ })[0] as HTMLElement);
    fireEvent.change(secici.getByRole('textbox', { name: 'Haritada görünecek ad' }), { target: { value: 'Sevk' } });
    fireEvent.click(secici.getByRole('button', { name: 'Ekle' }));
    fireEvent.click(screen.getByRole('button', { name: '1. Teklif: sona al' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazilanlar).toHaveLength(1));
    expect(yazilanlar[0]).toEqual({ beklenen: TANIM, akislar: [{ anahtar: 'orn', ad: 'ORN-Satış', simge: 'layers', adimlar: [
      { yol: '/siparisler', ad: 'Sipariş', simge: 'list' },
      { yol: '/siparisler/teklifler', ad: 'Teklif', simge: 'edit' },
      { yol: '/sevkiyat/tum-isler', ad: 'Sevk', simge: 'layers' },
    ] }] });
    expect(await screen.findByText('Akışlar kaydedildi. Herkesin haritası değişti.')).toBeTruthy();
    expect(istemci.getQueryData<IsAkislariCevabi>(anahtarlar.isAkislari)?.akislar?.[0]?.ad).toBe('ORN-Satış');
  });

  it('tek sayfali akis kaydedilmez ve ad girdisine odaklanir; varsayilana don yalniz taslagi degistirir, Kaydet null yazar; sunucu reddederse ileti kalir', async () => {
    const yazilanlar = sunucuKur(TANIM, 409);
    ac(['ayarlar.yaz']);
    fireEvent.click(await screen.findByRole('button', { name: 'Akışları düzenle' }));
    await screen.findByRole('region', { name: 'ORN-Akış akışı' });
    fireEvent.click(screen.getByRole('button', { name: '1. Teklif: çıkar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(screen.getByRole('alert').textContent).toBe('"ORN-Akış" akışında en az iki farklı sayfa olmalı.');
    expect(yazilanlar).toHaveLength(0);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Akış adı');
    fireEvent.click(screen.getByRole('button', { name: 'Varsayılana dön' }));
    await turBekle();
    expect(yazilanlar).toHaveLength(0);
    expect(screen.getByRole('region', { name: 'Satış akışı' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'ORN-Akış akışı' })).toBeNull();
    expect((screen.getByRole('button', { name: 'Varsayılana dön' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Kayıt siz açtıktan sonra değişti.'));
    expect(yazilanlar).toEqual([{ akislar: null, beklenen: TANIM }]);
    expect(screen.getByRole('region', { name: 'Düzenleme' })).toBeTruthy();
  });

  it('eklenmis sayfanin haritadaki adi sonradan degisir; bos ad kaydedilmez ve o sayfanin ad girdisine odaklanir (4311)', async () => {
    const yazilanlar = sunucuKur(TANIM);
    ac(['ayarlar.yaz']);
    fireEvent.click(await screen.findByRole('button', { name: 'Akışları düzenle' }));
    const akis = within(await screen.findByRole('region', { name: 'ORN-Akış akışı' }));
    const ikinci = akis.getByRole('textbox', { name: '2. sayfanın haritadaki adı' }) as HTMLInputElement;
    expect(ikinci.value).toBe('Sipariş');
    fireEvent.change(ikinci, { target: { value: ' ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(screen.getByRole('alert').textContent).toBe('"ORN-Akış" akışında 2. sayfanın adı boş.');
    expect(document.activeElement).toBe(ikinci);
    expect(yazilanlar).toHaveLength(0);
    fireEvent.change(ikinci, { target: { value: ' ORN-Sipariş ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazilanlar).toHaveLength(1));
    expect(yazilanlar[0]?.akislar?.[0]?.adimlar).toEqual([
      { yol: '/siparisler/teklifler', ad: 'Teklif', simge: 'edit' },
      { yol: '/siparisler', ad: 'ORN-Sipariş', simge: 'list' },
    ]);
  });

  it('sayfa ekle sinirsiz gruplu liste: alt sayfa ana sayfasinin altinda, sayi ipucu, aranan isaretli, bulunamazsa bilgi (4312)', async () => {
    sunucuKur(TANIM);
    ac(['ayarlar.yaz']);
    fireEvent.click(await screen.findByRole('button', { name: 'Akışları düzenle' }));
    const akis = within(await screen.findByRole('region', { name: 'ORN-Akış akışı' }));
    fireEvent.click(akis.getByRole('button', { name: 'Sayfa ekle' }));
    const secici = within(screen.getByRole('group', { name: 'Sayfa ekle' }));
    expect(secici.getAllByRole('button', { pressed: false }).length).toBe(adimAdaylari().length);
    expect(secici.getByText(`${String(adimAdaylari().length)} sayfa ve alt sayfa`)).toBeTruthy();
    const siparis = within(secici.getByRole('list', { name: 'Satış siparişleri ve alt sayfaları' }));
    expect(siparis.getByRole('button', { name: /^Teklifler/ })).toBeTruthy();
    fireEvent.change(secici.getByRole('searchbox', { name: 'Sayfa ara' }), { target: { value: 'teklif' } });
    expect(secici.getAllByRole('list', { name: / ve alt sayfaları$/ }).map((x) => x.getAttribute('aria-label'))).toEqual(['Satış siparişleri ve alt sayfaları', 'Satın Alma ve alt sayfaları']);
    expect(secici.getAllByText('Teklif', { selector: 'mark' }).length).toBeGreaterThan(0);
    fireEvent.change(secici.getByRole('searchbox', { name: 'Sayfa ara' }), { target: { value: 'ORN-yok' } });
    expect(secici.getByText('Bu adla sayfa yok')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Yeni akış' }).getAttribute('title')).toBe('Yeni akış');
    expect(screen.getByRole('button', { name: 'Varsayılana dön' }).getAttribute('title')).toBe('Varsayılana dön');
  });

  it('akista olan sayfa uyariyla yine eklenir; iki adim ayri tasinir, cikarilir ve kaydedilir (4312)', async () => {
    const yazilanlar = sunucuKur(TANIM);
    ac(['ayarlar.yaz']);
    fireEvent.click(await screen.findByRole('button', { name: 'Akışları düzenle' }));
    const akis = within(await screen.findByRole('region', { name: 'ORN-Akış akışı' }));
    fireEvent.click(akis.getByRole('button', { name: 'Sayfa ekle' }));
    const secici = within(screen.getByRole('group', { name: 'Sayfa ekle' }));
    fireEvent.change(secici.getByRole('searchbox', { name: 'Sayfa ara' }), { target: { value: 'teklif' } });
    // Aranan metin <mark> ile bölündüğünden düğme metin içeriğiyle bulunur.
    const teklif = secici.getAllByRole('button').find((x) => x.textContent.startsWith('Teklifler'));
    if (teklif === undefined) throw new Error('Teklifler satiri yok');
    expect(teklif.textContent).toContain('Akışta 1. adım');
    expect(secici.queryByRole('status')).toBeNull();
    fireEvent.click(teklif);
    expect(secici.getByRole('status').textContent).toContain('Bu sayfa akışta zaten 1. adımda. Yine de eklenebilir');
    fireEvent.change(secici.getByRole('textbox', { name: 'Haritada görünecek ad' }), { target: { value: 'ORN-Teklif 2' } });
    fireEvent.click(secici.getByRole('button', { name: 'Ekle' }));
    expect(akis.getAllByText('Aynı sayfa 1 ve 3. adımda')).toHaveLength(2);
    fireEvent.click(akis.getByRole('button', { name: '3. ORN-Teklif 2: öne al' }));
    expect(akis.getAllByText('Aynı sayfa 1 ve 2. adımda')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazilanlar).toHaveLength(1));
    expect(yazilanlar[0]?.akislar?.[0]?.adimlar).toEqual([
      { yol: '/siparisler/teklifler', ad: 'Teklif', simge: 'edit' },
      { yol: '/siparisler/teklifler', ad: 'ORN-Teklif 2', simge: 'edit' },
      { yol: '/siparisler', ad: 'Sipariş', simge: 'list' },
    ]);
    fireEvent.click(await screen.findByRole('button', { name: 'Akışları düzenle' }));
    const yeni = within(await screen.findByRole('region', { name: 'ORN-Akış akışı' }));
    fireEvent.click(yeni.getByRole('button', { name: '1. Teklif: çıkar' }));
    expect((yeni.getByRole('textbox', { name: '1. sayfanın haritadaki adı' }) as HTMLInputElement).value).toBe('ORN-Teklif 2');
    expect(yeni.queryByText(/^Aynı sayfa/)).toBeNull();
  });

  it('Vazgec yazmaz, taslagi atar ve kaydedildi iletisi gostermez', async () => {
    const yazilanlar = sunucuKur(TANIM);
    ac(['ayarlar.yaz']);
    fireEvent.click(await screen.findByRole('button', { name: 'Akışları düzenle' }));
    const akis = within(await screen.findByRole('region', { name: 'ORN-Akış akışı' }));
    fireEvent.change(akis.getByRole('textbox', { name: 'Akış adı' }), { target: { value: 'ORN-Değişen' } });
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    await screen.findByRole('button', { name: 'Akışları düzenle' });
    await turBekle();
    expect(yazilanlar).toHaveLength(0);
    expect(screen.queryByText('Akışlar kaydedildi. Herkesin haritası değişti.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Akışları düzenle' }));
    expect(await screen.findByRole('region', { name: 'ORN-Akış akışı' })).toBeTruthy();
  });
});
