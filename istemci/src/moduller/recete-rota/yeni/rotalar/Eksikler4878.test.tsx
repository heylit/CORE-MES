import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, OKUYAN, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { rotaSorunlari, urunAra } from './kurallar.ts';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';
import { tabloHucresi, tabloSatiri } from './test-tablo.ts';

// 4878: eksik alan seçilince adım açılır ve imleç o alana gider; ürün seçimi durum, adım ve eksik sayısıyla süzülür. Veri uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

const uc = adimOrnegi({ id: 'o20', seq: 20, opNo: 20, ins: [], stationId: null, proc: null });
const fason = adimOrnegi({ id: 'o30', seq: 30, opNo: 30, ins: [], stationId: null, proc: null, fason: true } as Parameters<typeof adimOrnegi>[0]);
const talimatli = {
  'GET /rota/urunler/11/talimat-ozeti': () => json(200, { adimlar: [{ opNo: 10, surum: 1 }] }),
  'GET /rota/talimat-sablonlari': () => json(200, { sablonlar: [] }),
};
const ac = async (kisi = YONETICI, ek: Parameters<typeof sunucuKur>[1] = {}) => {
  const istekler = sunucuKur(kisi, { durum: () => json(200, rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3, [adimOrnegi(), uc, fason])])), ...ek });
  rrAc('/recete-rota/schema?urun=11');
  const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
  await waitFor(() => { expect(bolge.querySelector('[data-hk]')).not.toBeNull(); });
  return { bolge, istekler };
};
const eksikSec = async (bolge: HTMLElement, metin: RegExp) => {
  fireEvent.click(await within(bolge).findByRole('button', { name: /^Eksikler: \d+$/ }));
  fireEvent.click(screen.getByRole('menuitem', { name: metin }));
};
const odakAdi = () => document.activeElement?.getAttribute('aria-label');

describe('4878 eksikler', () => {
  it('her alan ayrı satırdır; fason termini sayılır, boş fason firması sayılmaz (5561); talimat satırları sondadır', () => {
    const l = rotaSorunlari([adimOrnegi(), uc, fason] as never, () => true, () => null, (a) => a.id !== 'o10');
    expect(l.map((x) => [x.adimId, x.alan])).toEqual([
      ['o20', 'sure'], ['o20', 'istasyon'], ['o30', 'termin'], ['o20', 'talimat'], ['o30', 'talimat'],
    ]);
  });

  it('listeden seçilen eksikte düzenleme açılır, imleç alandadır; istek yazılmaz', async () => {
    const { bolge, istekler } = await ac();
    await eksikSec(bolge, /OP 20 .*işlem süresi yok/);
    await waitFor(() => { expect(odakAdi()).toMatch(/^İşlem \/ /); });
    expect((document.activeElement as HTMLInputElement).disabled).toBe(false);
    await eksikSec(bolge, /OP 30 .*termini girilmedi/);
    await waitFor(() => { expect(odakAdi()).toBe('Termin (gün)'); });
    expect(istekler.filter((x) => x.yontem !== 'GET')).toEqual([]);
  });

  it('hat kartındaki eksik yazısı aynı alana götürür; karta dokunmak yalnız seçer', async () => {
    const { bolge } = await ac();
    const kart = bolge.querySelector<HTMLElement>('[data-hk="o20"]')!;
    fireEvent.click(kart);
    expect(odakAdi()).not.toBe('İstasyon');
    fireEvent.click(kart.querySelector<HTMLElement>('[data-eksik="istasyon"]')!);
    await waitFor(() => { expect(odakAdi()).toBe('İstasyon'); });
  });

  it('talimatı olmayan adım sayılır; seçilince Belgeler açılır', async () => {
    const { bolge } = await ac(YONETICI, { yazmalar: talimatli });
    await waitFor(() => { expect(within(bolge).getByRole('button', { name: 'Eksikler: 4' })).toBeTruthy(); });
    await eksikSec(bolge, /OP 20 .*talimat yok/);
    await waitFor(() => { expect(document.activeElement?.id).toBe('tc-rr1-sekme-bg'); });
  });

  it('talimat okunamadıysa adım "talimat yok" sayılmaz', async () => {
    const { bolge, istekler } = await ac(YONETICI, { yazmalar: { ...talimatli, 'GET /rota/urunler/11/talimat-ozeti': () => json(500, {}) } });
    await waitFor(() => { expect(istekler.some((x) => x.yol === '/rota/urunler/11/talimat-ozeti')).toBe(true); });
    await waitFor(() => { expect(istekler.some((x) => x.yol === '/rota/talimat-sablonlari')).toBe(true); });
    await new Promise((r) => { setTimeout(r, 300); });
    expect(within(bolge).getByRole('button', { name: 'Eksikler: 3' })).toBeTruthy();
    fireEvent.click(within(bolge).getByRole('button', { name: 'Eksikler: 3' }));
    expect(screen.queryByText(/talimat yok/)).toBeNull();
  });

  it('tabloda imleç satırdaki hücreye gider, panel açılmaz; tabloda sütunu olmayan eksikte ayrıntı alanı açılır', async () => {
    localStorage.setItem('tc-rr1-gorunum', 'rota-tablosu');
    sunucuKur(YONETICI, { durum: () => json(200, rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3, [adimOrnegi(), uc])])), yazmalar: talimatli });
    rrAc('/recete-rota/schema?urun=11');
    const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
    const tablo = await screen.findByRole('grid', { name: 'Rota tablosu' });
    const panel = () => within(bolge).queryByRole('complementary', { name: 'Düzenleme paneli' });
    await eksikSec(bolge, /istasyon yok/);
    await waitFor(() => { expect(tabloHucresi(tablo, tabloSatiri(tablo, 'OP 20'), 'İstasyon / fason firma').dataset.odak).toBe(''); });
    expect(panel()).toBeNull();
    await eksikSec(bolge, /talimat yok/);
    await waitFor(() => { expect(panel()).not.toBeNull(); });
    await waitFor(() => { expect(document.activeElement?.id).toBe('tc-rr1-sekme-bg'); });
  });

  it('reddedilen: yazamayan kişi eksiği görür, alanlar kapalıdır, imleç bölüm başlığındadır', async () => {
    const { bolge } = await ac(OKUYAN);
    await eksikSec(bolge, /işlem süresi yok/);
    await waitFor(() => { expect(document.activeElement?.id).toBe('tc-rr1-sekme-op'); });
    expect((within(bolge).getByLabelText('İstasyon') as HTMLSelectElement).disabled).toBe(true);
  });

  it('yürürlükte revizyonu olmayan taslak "Rev –" yazmaz', async () => {
    const { bolge } = await ac(YONETICI, { durum: rotaDurumu([revizyonOrnegi('71', 'A', 'taslak', 1)]) });
    expect(await within(bolge).findByText(/Rev A taslak: bu rotanın yürürlükte revizyonu henüz yok\./)).toBeTruthy();
    expect(bolge.textContent).not.toContain('Rev –');
  });
});

describe('4878 geniş ürün seçimi', () => {
  const kart = (id: string, code: string, name: string) => ({ ...rotaDurumu().items![0]!, id, kayitNo: Number(id), code, name });
  const urunlu = () => {
    const d = rotaDurumu();
    return { ...d, items: [...d.items!, kart('13', 'ORN-0013', 'Örnek kapak'), kart('14', 'ORN-0014', 'Örnek pim')],
      routeRevs: [...d.routeRevs!, { ...revizyonOrnegi('73', 'B', 'taslak', 1, [{ ...uc, ins: [{ itemId: '12', qty: 1, scrap: 0 }] }]), itemId: '13' }] };
  };

  it('sözcük sırası ve büyük küçük harf önemsizdir', () => {
    const m = { code: 'ORN-EKIP-7', name: 'Isıtma kapağı' };
    expect(urunAra(m, 'kapa ekip')).toBe(true);
    expect(urunAra(m, 'ISITMA')).toBe(true);
    expect(urunAra(m, 'ekip pim')).toBe(false);
    expect(urunAra(m, ' ')).toBe(true);
  });

  it('"/" açar; satır adım ve eksik sayısını yazar, süzgeç daraltır, seçilen ürün sonra "Son kullanılan" altındadır', async () => {
    const { bolge } = await ac(YONETICI, { durum: urunlu() });
    fireEvent.keyDown(bolge, { key: '/' });
    const liste = await screen.findByRole('listbox', { name: 'Gösterilen ürün' });
    expect(within(liste).getByRole('option', { name: /ORN-0013/ }).textContent).toMatch(/1 adım2 rota eksiği/);
    fireEvent.click(screen.getByRole('button', { name: 'Eksiği olan' }));
    expect(within(liste).getAllByRole('option')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Taslak ve onayda' }));
    fireEvent.click(within(liste).getByRole('option', { name: /ORN-0013/ }));
    await waitFor(() => { expect(within(bolge).getByRole('button', { name: 'Gösterilen ürün' }).textContent).toContain('ORN-0013'); });
    fireEvent.click(within(bolge).getByRole('button', { name: 'Gösterilen ürün' }));
    const yeni = await screen.findByRole('listbox', { name: 'Gösterilen ürün' });
    // Bırakılan ürün de son kullanılandır; dönmek iki dokunuştur.
    expect([...yeni.children].map((x) => /Son kullanılan|Bütün ürünler|MM-0001|ORN-00\d\d/.exec(x.textContent ?? '')?.[0]))
      .toEqual(['Son kullanılan', 'ORN-0013', 'MM-0001', 'Bütün ürünler', 'ORN-0014']);
    expect(within(yeni).getAllByRole('option')).toHaveLength(3);
  });

  it('yazı alanındayken "/" seçiciyi açmaz', async () => {
    const { bolge } = await ac(YONETICI, { durum: urunlu() });
    fireEvent.keyDown(within(bolge).getByRole('textbox', { name: 'Sipariş miktarı' }), { key: '/' });
    expect(screen.queryByRole('listbox', { name: 'Gösterilen ürün' })).toBeNull();
  });
});
