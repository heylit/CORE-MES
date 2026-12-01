import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { RaciCevabi } from '#paylasilan/sozlesme/kisiler.ts';
import type { IsMerkezleriCevabi, IstasyonlarCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { Raci } from './Raci.tsx';
import { islemMi } from '#paylasilan/islemler.ts';
import { RACI_ONERILEN, ayniMi, eksikMetni, harfsizMetni, islemSecenekleri, raciEksikleri, sonrakiHarf, uyumMetni } from './raci.ts';

const YAZAR: Kullanici = { id: 1, ad: 'Deneme Müdür', islemler: ['kisiler.oku', 'kisiler.raci-yaz', 'sayfa.personel'] };
const OKUYUCU: Kullanici = { id: 2, ad: 'Deneme Okuyucu', islemler: ['kisiler.oku', 'sayfa.personel'] };

const TESIS: RaciCevabi = {
  faaliyetler: [
    { id: 1, surec: 'uretim', ad: 'İlk parça onayı', aciklama: 'Kalite Merkezi', sira: 10, aktif: true, surum: 1, islemler: [] },
    { id: 2, surec: 'kalite', ad: 'Uygunsuz ürün kararı', aciklama: null, sira: 20, aktif: true, surum: 1, islemler: [] },
  ],
  roller: [
    { id: 5, ad: 'Operatör', kisiler: [{ id: 20, ad: 'ORN-Ali K.' }] },
    { id: 6, ad: 'Kalite', kisiler: [{ id: 21, ad: 'ORN-Zeynep S.' }] },
    { id: 7, ad: 'Bakım', kisiler: [] },
  ],
  hucreler: [
    { faaliyetId: 1, rolId: 5, harf: 'R', kaynak: 'tesis' },
    { faaliyetId: 1, rolId: 6, harf: 'A', kaynak: 'tesis' },
    { faaliyetId: 2, rolId: 6, harf: 'C', kaynak: 'tesis' },
  ],
  uyumsuzluklar: [],
};

// 4100 a: İlk parça onayı Kalite Merkezi onayına bağlı; Operatör R almış ama yetkisi yok, Bakım'ın yetkisi var ama harfi yok.
const UYUMSUZ: RaciCevabi = {
  ...TESIS,
  faaliyetler: TESIS.faaliyetler.map((f) => (f.id === 1 ? { ...f, islemler: ['kalite-merkezi.onayla'] } : f)),
  uyumsuzluklar: [{ faaliyetId: 1, rolId: 5, tur: 'yetkisiz' }, { faaliyetId: 1, rolId: 7, tur: 'harfsiz' }],
};

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function sunucuKur(kullanici: Kullanici, raci: RaciCevabi = TESIS) {
  const istekler: { yol: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: { body?: string }) => {
    const yol = adres.replace('/api', '');
    const govde = secenek?.body === undefined ? undefined : JSON.parse(secenek.body);
    istekler.push({ yol, govde });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yol.startsWith('/raci/kaydet')) return json(200, raci);
    if (yol.startsWith('/raci')) return json(200, raci);
    if (yol === '/is-merkezleri') return json(200, { isMerkezleri: [] } satisfies IsMerkezleriCevabi);
    if (yol === '/istasyonlar') return json(200, { istasyonlar: [] } satisfies IstasyonlarCevabi);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}

function ac() {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <MemoryRouter><BildirimSaglayici><Raci /></BildirimSaglayici></MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Sorumluluk matrisi (RACI)', () => {
  it('yalnız harfi olan rolleri sütun yapar, eksik A ya da R olan faaliyeti uyarır, kişileri rolden gösterir', async () => {
    sunucuKur(OKUYUCU);
    ac();
    const tablo = await screen.findByRole('table', { name: 'Sorumluluk matrisi' });
    expect(within(tablo).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Faaliyet', 'Operatör1 kişi', 'Kalite1 kişi']);
    const eksik = screen.getAllByRole('status').find((d) => d.textContent?.includes('Onaylayan (A)'))?.textContent;
    expect(eksik).toContain('Uygunsuz ürün kararı');
    expect(eksik).not.toContain('İlk parça onayı');
    expect(within(tablo).getByText('ORN-Zeynep S.')).toBeTruthy();
  });

  it('okuyan hücreyi değiştiremez ve faaliyet ekleyemez', async () => {
    sunucuKur(OKUYUCU);
    ac();
    await screen.findByRole('table', { name: 'Sorumluluk matrisi' });
    expect(screen.queryByRole('button', { name: /İlk parça onayı, Operatör/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Faaliyet ekle' })).toBeNull();
  });

  it('yazan hücreye dokununca harf döner, Kaydet yalnız değişen hücreleri tesis kapsamıyla gönderir', async () => {
    const istekler = sunucuKur(YAZAR);
    ac();
    const hucre = await screen.findByRole('button', { name: 'İlk parça onayı, Operatör: Yapan' });
    fireEvent.click(hucre);
    expect(screen.getByRole('button', { name: 'İlk parça onayı, Operatör: Onaylayan' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet (1)' }));
    await waitFor(() => { expect(istekler.some((i) => i.yol === '/raci/kaydet')).toBe(true); });
    expect(istekler.find((i) => i.yol === '/raci/kaydet')?.govde).toEqual({ isMerkeziId: null, istasyonId: null, degisiklikler: [{ faaliyetId: 1, rolId: 5, harf: 'A' }] });
  });

  it('hücre kayıtlı harfine dönünce değişiklik sayılmaz, Kaydet kaybolur', async () => {
    sunucuKur(YAZAR);
    ac();
    await screen.findByRole('button', { name: 'İlk parça onayı, Operatör: Yapan' });
    for (let i = 0; i < 5; i += 1) fireEvent.click(screen.getByRole('button', { name: /^İlk parça onayı, Operatör:/ }));
    expect(screen.getByRole('button', { name: 'İlk parça onayı, Operatör: Yapan' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Kaydet/ })).toBeNull();
  });

  it('boş matriste yazan önerilen listeyi tek dokunuşla ekler', async () => {
    const istekler = sunucuKur(YAZAR, { faaliyetler: [], roller: TESIS.roller, hucreler: [], uyumsuzluklar: [] });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /Önerilen listeyi ekle/ }));
    await waitFor(() => { expect(istekler.filter((i) => i.yol === '/raci/faaliyetler').length).toBe(14); });
    // Önerilen faaliyet sistem yetkisine bağlı gelir (4100 a).
    expect(istekler.find((i) => (i.govde as { ad?: string } | undefined)?.ad === 'Satın alma talebi onayı')?.govde).toMatchObject({ islemler: ['satin-alma.onayla'] });
  });

  it('4100 a: yetkisi olmayan R/A hücresini, harfi olmayan yetkili rolü ve bağsız faaliyeti gösterir; taslaktaki hücre işaret almaz', async () => {
    sunucuKur(YAZAR, UYUMSUZ);
    ac();
    expect(await screen.findByRole('button', { name: 'İlk parça onayı, Operatör: Yapan, rolün bu işin sistem yetkisi yok' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'İlk parça onayı, Kalite: Onaylayan' })).toBeTruthy();
    expect(screen.getByText('Yetkisi var, harfi yok: Bakım')).toBeTruthy();
    const ozet = screen.getAllByRole('status').map((d) => d.textContent ?? '').find((m) => m.includes('Sistem yetkileriyle'));
    expect(ozet).toContain('1 hücrede harf var ama rolün bu işin sistem yetkisi yok; 1 yerde rolün sistem yetkisi var ama harfi yok; 1 faaliyet henüz sistem yetkisine bağlı değil.');
    fireEvent.click(screen.getByRole('button', { name: /^İlk parça onayı, Operatör: Yapan/ }));
    expect(screen.getByRole('button', { name: 'İlk parça onayı, Operatör: Onaylayan' })).toBeTruthy();
  });

  it('Risk 4100 D1: rolleri yönetmeyene uyumsuzluk gelmez (null); işaret, lejant ve özet gösterilmez', async () => {
    sunucuKur(YAZAR, { ...UYUMSUZ, uyumsuzluklar: null });
    ac();
    expect(await screen.findByRole('button', { name: 'İlk parça onayı, Operatör: Yapan' })).toBeTruthy();
    expect(screen.queryByText('Sistem yetkisi yok')).toBeNull();
    expect(screen.queryByText(/Sistem yetkileriyle/)).toBeNull();
    expect(screen.queryByText(/Yetkisi var, harfi yok/)).toBeNull();
  });

  it('uyum her şey yerindeyse uyarı göstermez', async () => {
    sunucuKur(OKUYUCU, { ...TESIS, faaliyetler: TESIS.faaliyetler.map((f) => ({ ...f, islemler: ['kalite-merkezi.onayla'] })) });
    ac();
    await screen.findByRole('table', { name: 'Sorumluluk matrisi' });
    expect(screen.queryByText(/Sistem yetkileriyle/)).toBeNull();
    expect(screen.queryByText(/Yetkisi var, harfi yok/)).toBeNull();
  });

  it('4100 a: faaliyet penceresi bağlı yetkileri adıyla gösterir; eklenen ve kaldırılan yetki güncellemeyle gönderilir', async () => {
    const istekler = sunucuKur(YAZAR, UYUMSUZ);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'İlk parça onayı' }));
    const pencere = await screen.findByRole('dialog');
    const secili = within(pencere).getByRole('list', { name: 'Seçili yetkiler' });
    expect(within(secili).getByText('Kalite kaydını onaylama ve kapatma')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Bağlı sistem yetkileri' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Bağlı sistem yetkileri ara' }), { target: { value: 'Rotayı onaylama' } });
    fireEvent.click(screen.getByRole('option', { name: /Rotayı onaylama/ }));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kalite kaydını onaylama ve kapatma bağını kaldır' }));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(istekler.some((i) => i.yol === '/raci/faaliyetler/1/guncelle')).toBe(true); });
    expect(istekler.find((i) => i.yol === '/raci/faaliyetler/1/guncelle')?.govde).toMatchObject({ islemler: ['rota.onayla'] });
  });
});

describe('RACI ekran kuralları', () => {
  it('tesiste R, A, C, I, boş döner; kapsamda boş tesisteki harfi "-" ile boşaltır, tesisle aynı harf farkı siler', () => {
    expect([null, 'R', 'A', 'C', 'I'].map((h) => sonrakiHarf(h as never, false, null))).toEqual(['R', 'A', 'C', 'I', null]);
    expect(sonrakiHarf('I', true, 'A')).toBe('-');
    expect(sonrakiHarf('I', true, null)).toBeNull();
    expect(sonrakiHarf(null, true, 'R')).toBeNull();
    expect(sonrakiHarf('R', true, 'C')).toBe('A');
  });
  it('tam bir A ve en az bir R ister', () => {
    expect([...raciEksikleri([
      { ad: 'tamam', harfler: ['R', 'A', null] }, { ad: 'iki A', harfler: ['R', 'A', 'A'] }, { ad: 'R yok', harfler: ['A', 'C'] }, { ad: 'boş', harfler: [] },
    ])]).toEqual(['iki A', 'R yok', 'boş']);
  });
  it('eksik uyarısı ilk üç adı ve kalan sayıyı yazar; kayıtlı hâline eşit taslak aynıdır', () => {
    expect(eksikMetni(['a', 'b', 'c', 'd', 'e'])).toBe('5 faaliyette Onaylayan (A) tek değil ya da Yapan (R) yok: a, b, c ve 2 faaliyet daha.');
    expect(ayniMi({ faaliyetId: 1, rolId: 1, harf: 'R', kaynak: 'tesis' }, null, true)).toBe(true);
    expect(ayniMi({ faaliyetId: 1, rolId: 1, harf: null, kaynak: 'kapsam' }, '-', true)).toBe(true);
    expect(ayniMi(undefined, null, false)).toBe(true);
    expect(ayniMi({ faaliyetId: 1, rolId: 1, harf: 'R', kaynak: 'tesis' }, 'A', true)).toBe(false);
  });
  it('4100 a: önerilen listenin her faaliyeti kayıtlı işleme bağlıdır; seçicide etkisiz eski anahtar ve seçili işlem yoktur', () => {
    for (const f of RACI_ONERILEN) {
      expect(f.islemler?.length, f.ad).toBeGreaterThan(0);
      for (const i of f.islemler ?? []) expect(islemMi(i), i).toBe(true);
    }
    const secenek = islemSecenekleri(['rota.onayla']).map((s) => s.deger);
    expect(secenek).not.toContain('rota.yaz');
    expect(secenek).not.toContain('rota.onayla');
    expect(secenek).toContain('rota.revizyon-yaz');
    expect(uyumMetni(0, 0, 0)).toBeNull();
    expect(harfsizMetni(['a', 'b', 'c'])).toBe('Yetkisi var, harfi yok: a, b, c');
    expect(harfsizMetni(['a', 'b', 'c', 'd', 'e'])).toBe('Yetkisi var, harfi yok: a, b, c +2 rol');
    expect(uyumMetni(2, 0, 0)).toBe('Sistem yetkileriyle karşılaştırma: 2 hücrede harf var ama rolün bu işin sistem yetkisi yok.');
  });
});
