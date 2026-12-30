import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { tabloTercihleriniSifirla } from '../../../../ortak/veri/tablo-tercihi.ts';
import { ORNEK_KARTLAR, ornekKayit } from '../ornek-veri.ts';
import { OKUYAN, YAZAN, json, sunucuKur, yeniEkranAc } from '../test-ortak.tsx';

const STOKCU: Kullanici = { ...OKUYAN, id: 31, islemler: [...OKUYAN.islemler, 'sayfa.stok'] };
type Kayit = Record<string, unknown>;
const kart = (no: number, tur: string, ek: Kayit = {}) => ({
  kimlik: `m${String(no)}`, no, surum: 1, kayit: { ...ornekKayit(`m${String(no)}`, `ORN-${String(no)}`, `Örnek ${tur} ${String(no)}`, tur), ...ek },
});
const KARTLAR = [
  kart(1, 'hammadde', { com: { kod: 'ORN-1', ad: 'Örnek hammadde 1', eskiKod: '150.01', ted: 'Örnek tedarikçi' } }),
  kart(2, 'mamul', { onay: { durum: 'onayda' } }), kart(3, 'sarf'),
];
const ekran = (genis: boolean) => {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: genis && q.includes('min-width'), addEventListener: () => undefined, removeEventListener: () => undefined }));
};
const ac = async (k: Kullanici = OKUYAN, adres = '/malzemeler') => {
  const istekler = sunucuKur(k, {
    'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar: KARTLAR, toplam: KARTLAR.length }),
    'GET /stok/malzeme-miktarlari': () => json(200, { satirlar: [{ malzemeId: 1, kullanilabilir: '42', birim: 'KG', statuler: [], elde: { toplam: '60', serbest: '50', ayrilan: '20', gruplar: [{ grup: 'kullanilabilir', miktar: '42' }, { grup: 'diger', miktar: '8' }, { grup: 'fason', miktar: '10' }] } }] }),
  });
  yeniEkranAc(adres);
  return istekler;
};
const tabloAc = async (k?: Kullanici) => { const i = await ac(k); await screen.findByRole('table', { name: 'Malzeme kataloğu' }); return i; };
const satir = (no: number) => document.querySelector<HTMLElement>(`tr[data-satir="m${String(no)}"]`)!;
const ozet = () => screen.queryByRole('complementary', { name: 'Kart özeti' });
const basliklar = () => within(screen.getByRole('table', { name: 'Malzeme kataloğu' })).getAllByRole('columnheader').map((h) => h.getAttribute('aria-label') ?? h.textContent?.trim());
const sayfa = () => screen.findByRole('region', { name: 'Malzeme sayfası' });

beforeEach(() => { localStorage.clear(); tabloTercihleriniSifirla(); window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('4715 Katalog: satıra basınca yanda özet', () => {
  test('tık özeti açar, liste yerinde kalır ve daralır; Kartı aç sayfaya gider', async () => {
    ekran(true);
    await tabloAc(STOKCU);
    fireEvent.click(satir(1));
    const o = ozet()!;
    expect(within(o).getByRole('heading', { name: 'Örnek hammadde 1' })).toBeTruthy();
    for (const m of ['150.01', 'Örnek tedarikçi']) expect(within(o).getByText(m)).toBeTruthy();
    await waitFor(() => { expect(within(o).getByText('60 KG')).toBeTruthy(); });
    expect(within(o).getByText(/^boşta/).textContent).toBe('boşta 30 KG');
    for (const [ad, miktar] of [['Depoda', '42 KG'], ['Üretimde ve diğer', '8 KG'], ['Fasonda', '10 KG'], ['Açık işlere ayrılan', '20 KG'], ['Boşta', '30 KG']] as const) expect(within(o).getByText(ad).nextElementSibling?.textContent).toBe(miktar);
    // Yerler ile hesap ayrı listelerdir; tek listede toplam eldekinden büyük çıkardı.
    expect(within(within(o).getByLabelText('Eldeki miktarın yerleri')).queryByText('Açık işlere ayrılan')).toBeNull();
    expect(basliklar()).toEqual(['Malzeme kodu', 'Malzeme adı', 'Elde', 'Boşta']);
    expect(satir(1).dataset['tur']).toBe('ozet');
    fireEvent.click(satir(3));
    expect(within(ozet()!).getByRole('heading', { name: 'Örnek sarf 3' })).toBeTruthy();
    fireEvent.click(within(ozet()!).getByRole('button', { name: 'Kartı aç' }));
    expect(await sayfa()).toBeTruthy();
  });

  test('Enter sayfayı açar; Esc özeti kapatır ve sütunlar geri gelir', async () => {
    ekran(true);
    await tabloAc();
    const once = basliklar();
    satir(1).focus();
    fireEvent.keyDown(satir(1), { key: ' ' });
    expect(ozet()).not.toBeNull();
    fireEvent.keyDown(satir(1), { key: 'Escape' });
    expect(ozet()).toBeNull();
    expect(basliklar()).toEqual(once);
    fireEvent.click(satir(1));
    const kapat = within(ozet()!).getByRole('button', { name: 'Özeti kapat' });
    kapat.focus();
    fireEvent.keyDown(kapat, { key: 'Escape' });
    expect(ozet()).toBeNull();
    expect(document.activeElement).toBe(satir(1));
    fireEvent.keyDown(satir(1), { key: 'Enter' });
    expect(await sayfa()).toBeTruthy();
  });

  test('ok tuşları satır gezer, açık özet satırı izler; kapalıyken oklar özet açmaz', async () => {
    ekran(true);
    await tabloAc();
    const [ilk, ikinci] = [...document.querySelectorAll<HTMLElement>('tr[data-satir]')];
    ilk!.focus();
    fireEvent.keyDown(ilk!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(ikinci);
    expect(ozet()).toBeNull();
    fireEvent.click(ikinci!);
    fireEvent.keyDown(ikinci!, { key: 'ArrowUp' });
    expect(document.activeElement?.getAttribute('data-satir')).toBe(ilk!.dataset['satir']);
    expect(ozet()!.textContent).toContain(`ORN-${ilk!.dataset['satir']!.slice(1)}`);
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
    expect(document.activeElement?.getAttribute('data-satir')).toBe(ilk!.dataset['satir']);
  });

  test('kart süzgeçle listeden çıkınca özet kapanır', async () => {
    ekran(true);
    await tabloAc();
    fireEvent.click(satir(1));
    fireEvent.click(screen.getByRole('tab', { name: /^Mamul/ }));
    expect(ozet()).toBeNull();
  });

  test('aktif olmayan kartın rozeti özettedir; daralan tabloda onay sütunu yoktur, yeri ada kalır', async () => {
    ekran(true);
    await tabloAc();
    fireEvent.click(satir(2));
    expect(within(ozet()!).getByText('Onay bekliyor')).toBeTruthy();
    expect(within(satir(2)).queryByText('Onay bekliyor')).toBeNull();
  });

  test('Düzenle ve Kopyala yalnız yazana; stok yalnız okuyana', async () => {
    ekran(true);
    const istekler = await tabloAc(OKUYAN);
    fireEvent.click(satir(1));
    expect(within(ozet()!).queryByRole('button', { name: 'Düzenle' })).toBeNull();
    expect(within(ozet()!).queryByRole('button', { name: 'Kopyala' })).toBeNull();
    expect(within(ozet()!).queryByText('Elde')).toBeNull();
    expect(istekler.some((i) => i.yol.includes('malzeme-miktarlari'))).toBe(false);
    cleanup();
    await tabloAc(YAZAN);
    fireEvent.click(satir(1));
    fireEvent.click(within(ozet()!).getByRole('button', { name: 'Düzenle' }));
    expect(await screen.findByRole('heading', { name: 'Özet ve kayıt' })).toBeTruthy();
  });

  test('dar ekranda satır kartı doğrudan açar; e-postadaki ?kart= bağlantısı geniş ekranda da sayfaya gider', async () => {
    ekran(false);
    await tabloAc();
    fireEvent.click(satir(1));
    expect(await sayfa()).toBeTruthy();
    cleanup();
    ekran(true);
    await ac(OKUYAN, '/malzemeler?kart=m2');
    expect(await sayfa()).toBeTruthy();
    expect(ozet()).toBeNull();
  });
});

describe('5459 yan özette malzemenin sahibi', () => {
  const g = (ek: Kayit) => kart(1, 'hammadde', { g: ek });
  const sahipSatiri = () => within(ozet()!).queryByText('Kimin malzemesi')?.nextElementSibling?.textContent ?? null;
  const gor = async (k: Kullanici, ek: Kayit) => {
    ekran(true);
    const istekler = sunucuKur(k, {
      'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar: [g(ek)], toplam: 1 }),
      'GET /malzeme-musterileri': () => json(200, { musteriler: [{ id: 41, ad: 'ORN Müşteri A', kod: null }] }),
    });
    yeniEkranAc('/malzemeler');
    await screen.findByRole('table', { name: 'Malzeme kataloğu' });
    fireEvent.click(satir(1));
    return istekler;
  };
  test('kartı yazan sahibin adını görür; müşterileri görmeyen yalnız müşterinin malı olduğunu görür ve listeyi istemez', async () => {
    await gor(YAZAN, { tedarik: ['Müşteri malzemesi'], sahipId: 41 });
    await waitFor(() => { expect(sahipSatiri()).toBe('ORN Müşteri A'); });
    cleanup();
    const istekler = await gor(OKUYAN, { tedarik: ['Müşteri malzemesi'], sahipId: 41 });
    expect(sahipSatiri()).toBe('Müşterinin malı');
    expect(istekler.some((i) => i.yol === '/malzeme-musterileri')).toBe(false);
  });
  test('değişiklik talebinde onaycı eski ve yeni sahibi adıyla okur; müşterileri görmeyen numara görmez', async () => {
    const talep = { durum: 'beklemede', by: 9, byAd: 'Örnek Yazan', yeni: {}, farklar: [{ f: 'g.sahipId', a: '42', b: '41' }, { f: 'com.not', a: '—', b: '41' }] };
    const degerler = async (k: Kullanici, a: string) => {
      const x = kart(1, 'hammadde', { g: { tedarik: ['Müşteri malzemesi'], sahipId: 42 }, talep: { ...talep, farklar: [{ ...talep.farklar[0]!, a }, talep.farklar[1]!] } });
      sunucuKur(k, {
        'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar: [x], toplam: 1 }),
        'GET /malzeme-musterileri': () => json(200, { musteriler: [{ id: 41, ad: 'ORN Müşteri A', kod: null }, { id: 42, ad: 'ORN Müşteri B', kod: null }] }),
      });
      yeniEkranAc(`/malzemeler/kart/${x.kimlik}`);
      const panel = await screen.findByRole('region', { name: 'Değişiklik talebi' });
      const oku = () => within(panel).getAllByRole('row').slice(1).map((r) => [...r.querySelectorAll('td')].slice(1).map((h) => h.textContent));
      await waitFor(() => { expect(oku().flat()).not.toContain('Müşteri okunuyor'); });
      return oku();
    };
    expect(await degerler(YAZAN, '42')).toEqual([['ORN Müşteri B', 'ORN Müşteri A'], ['—', '41']]);
    cleanup();
    expect((await degerler(YAZAN, '—'))[0]).toEqual(['—', 'ORN Müşteri A']);
    cleanup();
    expect((await degerler(OKUYAN, '—'))[0]).toEqual(['—', 'Müşteri (adı yetkinizde değil)']);
  });
  test('sahibi yazılmamış kart ve birlikte seçilen kart söylenir; seçim yoksa satır yoktur', async () => {
    await gor(OKUYAN, { tedarik: ['Müşteri malzemesi'] });
    expect(sahipSatiri()).toBe('Sahibi yazılmamış');
    cleanup();
    await gor(OKUYAN, { tedarik: ['Satın alma', 'Müşteri malzemesi'], sahipId: 41 });
    expect(sahipSatiri()).toMatch(/^Müşterinin malı.*müşterinin lotu yalnız onun işine verilir/);
    cleanup();
    await gor(OKUYAN, { tedarik: ['Satın alma'], sahipId: 41 });
    expect(sahipSatiri()).toBeNull();
  });
});
