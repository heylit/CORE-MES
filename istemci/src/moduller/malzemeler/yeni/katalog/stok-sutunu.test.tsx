import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { tabloTercihleriniSifirla } from '../../../../ortak/veri/tablo-tercihi.ts';
import { ORNEK_KARTLAR, ornekKayit } from '../ornek-veri.ts';
import { GIZLENEBILIR_SUTUNLAR } from './index.tsx';
import { OKUYAN, json, sunucuKur, yeniEkranAc, type Yanit } from '../test-ortak.tsx';

const STOKCU: Kullanici = { ...OKUYAN, id: 31, islemler: [...OKUYAN.islemler, 'sayfa.stok'] };
const MIKTAR_YOLU = '/stok/malzeme-miktarlari';
const satir = (no: number, durum = 'aktif', ek: Record<string, unknown> = {}) => ({
  kimlik: `m${String(no)}`, no, surum: 1,
  kayit: { ...ornekKayit(`m${String(no)}`, `HM-ORN-${String(no).padStart(4, '0')}`, `Örnek kart ${String(no).padStart(3, '0')}`), onay: { durum }, ...ek },
});
const kartlar = (satirlar: ReturnType<typeof satir>[]): Record<string, Yanit> => ({
  'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar, toplam: satirlar.length }),
});
const nolar = (yol: string) => (new URLSearchParams(yol.split('?')[1]).get('idler') ?? '').split(',').map(Number);
// 1: hepsi depoda ve boşta; 2: takip dışı; 4: depoda yok, istasyonda ve fasonda var, bir kısmı ayrılı; 5: eldekinin hepsi ayrılı; 6: eksi; 7: rafta eksi, fasonda o kadar artı;
// ötekiler sıfır.
const elde = (toplam: string, serbest: string, ayrilan: string, gruplar: [string, string][]) => ({ toplam, serbest, ayrilan, gruplar: gruplar.map(([grup, miktar]) => ({ grup, miktar })) });
const ELDE: Record<number, ReturnType<typeof elde> | null> = {
  1: elde('12.5', '12.5', '0', [['kullanilabilir', '12.5']]), 2: null, 4: elde('1180', '900', '240.4', [['fason', '280'], ['diger', '900']]),
  5: elde('40', '40', '55', [['kullanilabilir', '40']]), 6: elde('-3', '-3', '0', [['diger', '-3']]),
  7: elde('0', '-5', '0', [['kullanilabilir', '-5'], ['fason', '5']]),
};
const miktarlar: Yanit = (_g, yol) => json(200, {
  satirlar: nolar(yol).map((malzemeId) => ({ malzemeId, kullanilabilir: malzemeId === 1 ? '12.5' : malzemeId === 2 ? null : '0', birim: 'kg', statuler: [], elde: malzemeId in ELDE ? ELDE[malzemeId]! : elde('0', '0', '0', []) })),
});
const tablo = () => screen.findByRole('table', { name: 'Malzeme kataloğu' });
const basliklar = (t: HTMLElement) => within(t).getAllByRole('columnheader').map((h) => h.getAttribute('aria-label') ?? h.textContent?.trim());
const hucre = (t: HTMLElement, no: number, sutun: 'stok' | 'bosta' | 'depoda') => satirOf(t, `Örnek kart ${String(no).padStart(3, '0')}`).querySelector<HTMLElement>(`td[data-sutun="${sutun}"]`)!;
const satirOf = (t: HTMLElement, ad: string) => within(t).getByText(ad).closest('tr')!;
const telefonda = (telefon: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: telefon && q.includes('max-width'), addEventListener: () => undefined, removeEventListener: () => undefined }));

beforeEach(() => { localStorage.clear(); tabloTercihleriniSifirla(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('4715 Katalog: stok sütunu', () => {
  test('stok okumayan kişide istek atılmaz, sütun ve sütun seçeneği yoktur', async () => {
    const istekler = sunucuKur(OKUYAN, { ...kartlar([satir(1)]), [`GET ${MIKTAR_YOLU}`]: miktarlar });
    yeniEkranAc('/malzemeler');
    const t = await tablo();
    expect(within(t).queryByRole('columnheader', { name: /Elde|Boşta/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Diğer' }));
    await screen.findByRole('checkbox', { name: 'Onay' });
    expect(screen.queryByRole('checkbox', { name: /Elde|Boşta/ })).toBeNull();
    expect(istekler.some((i) => i.yol.startsWith(MIKTAR_YOLU))).toBe(false);
  });

  test('miktar birimiyle, takip dışı kart "stok takibinde değil", sıfır "stok yok" yazar', async () => {
    sunucuKur(STOKCU, { ...kartlar([satir(1), satir(2), satir(3)]), [`GET ${MIKTAR_YOLU}`]: miktarlar });
    yeniEkranAc('/malzemeler');
    const t = await tablo();
    await waitFor(() => { expect(hucre(t, 1, 'stok').textContent).toBe('12,5 kg'); });
    expect(hucre(t, 1, 'bosta').textContent).toBe('12,5 kg');
    expect(within(satirOf(t, 'Örnek kart 002')).getByText('stok takibinde değil')).toBeTruthy();
    expect(within(satirOf(t, 'Örnek kart 003')).getByText('stok yok')).toBeTruthy();
    expect([hucre(t, 2, 'bosta').textContent, hucre(t, 3, 'bosta').textContent]).toEqual(['–', '–']);
  });

  test('5457: Elde her yerdeki toplam, Boşta serbestten ayrılan düşülmüş miktardır; dökümü ipucundadır', async () => {
    sunucuKur(STOKCU, { ...kartlar([1, 4, 5, 6, 7].map((n) => satir(n))), [`GET ${MIKTAR_YOLU}`]: miktarlar });
    yeniEkranAc('/malzemeler');
    const t = await tablo();
    await waitFor(() => { expect(hucre(t, 4, 'stok').textContent).toBe('1.180 kg'); });
    expect(hucre(t, 4, 'bosta').textContent).toBe('659,6 kg');
    expect(hucre(t, 4, 'stok').querySelector('[title]')?.getAttribute('title')).toBe('Fasonda: 280 kg\nÜretimde ve diğer: 900 kg\n\nAçık işlere ayrılan: 240,4 kg\nBoşta: 659,6 kg');
    expect(hucre(t, 1, 'stok').querySelector('[title]')).toBeNull();
    expect([hucre(t, 5, 'stok').textContent, hucre(t, 5, 'bosta').textContent]).toEqual(['40 kg', 'yok']);
    expect([hucre(t, 6, 'stok').textContent, hucre(t, 6, 'bosta').textContent]).toEqual(['-3 kg', 'yok']);
    // Fazla ayrılan ve toplamı sıfırlayan eksi bakiye gizlenmez.
    const ipucu = (no: number) => hucre(t, no, 'stok').querySelector('[title]')?.getAttribute('title');
    expect(ipucu(5)).toBe('Depoda: 40 kg\n\nAçık işlere ayrılan: 55 kg\nAyrılan serbestten fazla: 15 kg');
    expect(hucre(t, 7, 'stok').textContent).toBe('0 kg');
    expect(ipucu(7)).toBe('Depoda: -5 kg\nFasonda: 5 kg\n\nBoşta: yok');
  });

  test('5457: telefonda Boşta ayrı sütun değildir, Elde ile aynı satırda adıyla yazar', async () => {
    telefonda(true);
    sunucuKur(STOKCU, { ...kartlar([satir(1), satir(4)]), [`GET ${MIKTAR_YOLU}`]: miktarlar });
    yeniEkranAc('/malzemeler');
    const t = await tablo();
    await waitFor(() => { expect(hucre(t, 4, 'stok').textContent).toBe('Elde1.180 kgboşta 659,6 kg'); });
    expect(hucre(t, 1, 'stok').textContent).toBe('Elde12,5 kg');
    expect(t.querySelector('[data-sutun="bosta"]')).toBeNull();
  });

  test('5457: kişinin kaydettiği sıra ve gizleme bozulmaz; Boşta, Elde\'nin yanında açılır, Elde gizliyse gizli kalır', async () => {
    const ac = async () => {
      sunucuKur(STOKCU, { ...kartlar([satir(1)]), [`GET ${MIKTAR_YOLU}`]: miktarlar });
      yeniEkranAc('/malzemeler');
      return tablo();
    };
    const GIZLI = 'tmi-malzemeler-katalog-gizli-sutunlar';
    const oteki = GIZLENEBILIR_SUTUNLAR.map((x) => x.anahtar).filter((a) => !['ad', 'stok', 'bosta', 'depoda', 'onay', 'olcu'].includes(a));
    localStorage.setItem('tmi:tablo:duzen:malzeme-katalogu', JSON.stringify({ sira: ['onay', 'stok', 'ad', 'olcu'], genislik: {}, sabit: {} }));
    localStorage.setItem(GIZLI, JSON.stringify(oteki));
    const t = await ac();
    await waitFor(() => { expect(basliklar(t)).toEqual(['Malzeme kodu', 'Onay', 'Elde', 'Boşta', 'Malzeme adı', 'Ölçü']); });
    cleanup();

    localStorage.setItem(GIZLI, JSON.stringify([...oteki, 'stok']));
    expect(basliklar(await ac())).toEqual(['Malzeme kodu', 'Onay', 'Malzeme adı', 'Ölçü']);
    fireEvent.click(screen.getByRole('button', { name: 'Diğer' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Boşta' }));
    expect(basliklar(await tablo())).toEqual(['Malzeme kodu', 'Onay', 'Boşta', 'Malzeme adı', 'Ölçü']);
    cleanup();
    expect(basliklar(await ac())).toContain('Boşta');
    fireEvent.click(screen.getByRole('button', { name: 'Diğer' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Elde' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Elde' }));
    expect(basliklar(await tablo())).toEqual(['Malzeme kodu', 'Onay', 'Boşta', 'Malzeme adı', 'Ölçü']);
  });

  test('5457: "Depoda" kapalı gelir, eski tercihi olan kişide de kendiliğinden açılmaz; açılınca Boşta\'nın yanında yalnız depodaki yazar', async () => {
    const ac = async () => {
      sunucuKur(STOKCU, { ...kartlar([satir(1), satir(4)]), [`GET ${MIKTAR_YOLU}`]: miktarlar });
      yeniEkranAc('/malzemeler');
      return tablo();
    };
    expect(basliklar(await ac())).not.toContain('Depoda');
    cleanup();
    tabloTercihleriniSifirla();
    localStorage.setItem('tmi:tablo:duzen:malzeme-katalogu', JSON.stringify({ sira: ['malzeme', 'stok', 'ad'], genislik: {}, sabit: {} }));
    localStorage.setItem('tmi-malzemeler-katalog-gizli-sutunlar', JSON.stringify(GIZLENEBILIR_SUTUNLAR.map((x) => x.anahtar).filter((a) => !['ad', 'stok', 'bosta', 'depoda'].includes(a))));
    expect(basliklar(await ac())).toEqual(['Malzeme kodu', 'Elde', 'Boşta', 'Malzeme adı']);
    fireEvent.click(screen.getByRole('button', { name: 'Diğer' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Depoda' }));
    const t = await tablo();
    expect(basliklar(t)).toEqual(['Malzeme kodu', 'Elde', 'Boşta', 'Depoda', 'Malzeme adı']);
    await waitFor(() => { expect([1, 4].map((n) => hucre(t, n, 'depoda').textContent)).toEqual(['12,5 kg', 'stok yok']); });
    cleanup();
    expect(basliklar(await ac())).toContain('Depoda');
  });

  test('okunamayınca sayı uydurulmaz: hücrede "–", altta tek ileti ve Yenile; Yenile yeniden okur', async () => {
    let bozuk = true;
    sunucuKur(STOKCU, { ...kartlar([satir(1)]), [`GET ${MIKTAR_YOLU}`]: (g, yol) => (bozuk ? json(500, { kod: 'IC_HATA', mesaj: 'Hata' }) : miktarlar(g, yol)) });
    yeniEkranAc('/malzemeler');
    const t = await tablo();
    expect(await screen.findByText('Stok okunamadı.')).toBeTruthy();
    const s = satirOf(t, 'Örnek kart 001');
    expect(s.querySelector('td[data-sutun="stok"]')?.textContent).toBe('–');
    bozuk = false;
    fireEvent.click(screen.getByRole('button', { name: 'Yenile' }));
    await waitFor(() => { expect(hucre(t, 1, 'stok').textContent).toBe('12,5 kg'); });
  });

  test('yalnız görünen sayfanın kartları okunur; sayfa değişince o sayfa için ikinci istek gider', async () => {
    const istekler = sunucuKur(STOKCU, { ...kartlar(Array.from({ length: 60 }, (_, i) => satir(i + 1))), [`GET ${MIKTAR_YOLU}`]: miktarlar });
    yeniEkranAc('/malzemeler');
    await tablo();
    const okunan = () => istekler.filter((i) => i.yol.startsWith(MIKTAR_YOLU)).map((i) => nolar(i.yol).length);
    await waitFor(() => { expect(okunan()).toEqual([50]); });
    fireEvent.click(screen.getByRole('button', { name: /Sonraki/ }));
    await waitFor(() => { expect(okunan()).toEqual([50, 10]); });
  });
});

describe('4715 Katalog: onay rozeti ve telefonda kart listesi', () => {
  const ONAYLI = [satir(1), satir(2, 'onayda'), satir(3, 'aktif', { talep: { durum: 'beklemede', by: 9, yeni: {}, farklar: [] } })];
  const olc = (t: HTMLElement) => ['Örnek kart 001', 'Örnek kart 002', 'Örnek kart 003'].map((ad) => [...satirOf(t, ad).querySelectorAll('td[data-sutun="onay"] .tc-rozet')].map((r) => r.textContent));

  test('rozet yalnız dikkat isteyen kartta çizilir; aktif kartın durumu ekran okuyucuya yazılır; tablo ve kartta aynıdır', async () => {
    sunucuKur(OKUYAN, kartlar(ONAYLI));
    yeniEkranAc('/malzemeler');
    const genis = await tablo();
    const beklenen = olc(genis);
    expect(beklenen).toEqual([[], [expect.stringMatching(/onay/i)], ['Değişiklik talebi']]);
    expect(satirOf(genis, 'Örnek kart 001').querySelector('td[data-sutun="onay"]')?.textContent).toMatch(/aktif/i);
    cleanup();
    telefonda(true);
    sunucuKur(OKUYAN, kartlar(ONAYLI));
    yeniEkranAc('/malzemeler');
    expect(olc(await tablo())).toEqual(beklenen);
  });

  test('telefonda liste karttır ve sütun seçimi yoktur; geniş ekranda tablo ve sütun seçimi durur', async () => {
    telefonda(true);
    sunucuKur(STOKCU, { ...kartlar([satir(1)]), [`GET ${MIKTAR_YOLU}`]: miktarlar });
    yeniEkranAc('/malzemeler');
    const kap = (await tablo()).closest('.tc-tablo-kap')!;
    expect(kap.hasAttribute('data-kompakt')).toBe(true);
    expect(kap.hasAttribute('data-kaydir')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Diğer' }));
    expect(screen.queryByRole('group', { name: 'Görünen sütunlar' })).toBeNull();
    cleanup();
    telefonda(false);
    sunucuKur(STOKCU, { ...kartlar([satir(1)]), [`GET ${MIKTAR_YOLU}`]: miktarlar });
    yeniEkranAc('/malzemeler');
    const genis = (await tablo()).closest('.tc-tablo-kap')!;
    expect(genis.hasAttribute('data-kaydir')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Diğer' }));
    expect(screen.getByRole('group', { name: 'Görünen sütunlar' })).toBeTruthy();
  });
});
