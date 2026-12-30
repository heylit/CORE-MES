import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Talebim, TaleplerimCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { csvIndir } from '../../../ortak/veri/csv.ts';
import { ekranOlsun } from '../../../ortak/arayuz/kisa-kayit-test-ortak.ts';
import { TaleplerimSayfasi } from './TaleplerimSayfasi.tsx';

vi.mock('../../../ortak/veri/csv.ts', async (asil) => ({ ...await asil<object>(), csvIndir: vi.fn() }));

const json = (govde: unknown, durum = 200) => new Response(JSON.stringify(govde), { status: durum });
const talep = (n: number, ek: Partial<Talebim> = {}): Talebim => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, no: `ST-ORN-${String(n).padStart(3, '0')}`, baslik: `ORN konu ${String(n)}`, durum: 'taslak',
  ihtiyacTarihi: null, olusturma: new Date(Date.UTC(2026, 9, 30) - n * 3_600_000).toISOString(), uretimEmriNo: null, kaynak: 'elle',
  kalemler: [{ ad: `ORN kalem ${String(n)}`, miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null }], ...ek,
});
// Sunucu sahtesi üçer üçer verir (yeniden eskiye); `sonra` listedeki sıradır.
const BOY = 3;
let kayitlar: Talebim[] = [];
let istekler: string[] = [];
let rozetler: number[] = [];
let engel: ((sonra: string) => Promise<Response> | null) | null = null;
const cevapla = (sonra: string | null, boy: number): TaleplerimCevabi => {
  const bas = sonra === null ? 0 : kayitlar.findIndex((t) => t.no > sonra);
  const talepler = bas < 0 ? [] : kayitlar.slice(bas, bas + boy);
  const son = talepler.at(-1);
  return { talepler, toplam: kayitlar.length, ...(son !== undefined && son !== kayitlar.at(-1) ? { sonraki: son.no } : {}) };
};
async function ac({ boy = BOY, adres = '/satin-alma/talepler', islemler = ['satin-alma.talep-ac'] }: { boy?: number; adres?: string; islemler?: string[] } = {}) {
  vi.stubGlobal('fetch', vi.fn(async (a: string) => {
    if (a.includes('/logo/belge-durumlari')) {
      const idler = new URL(a, 'http://orn').searchParams.get('id')!.split(',').map(Number);
      rozetler.push(idler.length);
      return json({ durumlar: idler.map((id) => ({ id, durum: 'sirada', kayitNo: null, neden: null, elle: false })) });
    }
    if (!a.includes('/satin-alma-taleplerim?')) return json({ kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' }, 404);
    const sonra = new URL(a, 'http://orn').searchParams.get('sonra');
    istekler.push(sonra ?? 'ilk');
    return (sonra === null ? null : engel?.(sonra)) ?? json(cevapla(sonra, boy));
  }));
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  q.setQueryData(['oturum'], { id: 5, ad: 'Deneme Kişi', islemler });
  render(<MemoryRouter initialEntries={[adres]}><QueryClientProvider client={q}><BildirimSaglayici><TaleplerimSayfasi /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
  await screen.findByText(kayitlar[0]!.no);
  return q;
}
const nolar = () => [...document.querySelectorAll('table[aria-label="Talepler"] > tbody > tr:not([data-tur~="kalem"]) > td[data-sutun="no"]')].map((x) => x.textContent.slice(-3));
const ara = (d: string) => { fireEvent.change(screen.getByLabelText('Ara'), { target: { value: d } }); };
const not = () => document.querySelector('.sa-tl-eski')?.textContent ?? null;
const bas = (ad: string | RegExp) => { fireEvent.click(screen.getByRole('button', { name: ad })); };

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); kayitlar = []; istekler = []; rozetler = []; engel = null; });

describe('5449: 500\'den eski talepler', () => {
  it('K4, K10: liste en yeni taleplerden kurulduğunu söyler; düğmeyle eskiler sayfa sayfa okunur, aynı arama onlarda da bulur, kayıt yinelenmez', async () => {
    kayitlar = Array.from({ length: 8 }, (_, i) => talep(i + 1, i === 7 ? { tedarikciler: ['ORN Tedarik'], musteri: 'ORN Müşteri' } : {}));
    await ac();
    expect(not()).toBe('En yeni 3 talep içinden gösteriliyor; daha eski 5 talep var.Eskileri de getir');
    ara('tedarik');
    expect(not()).toBe('En yeni 3 talepte arandı; daha eski 5 talep var.Eskilerde de ara');
    expect(istekler, 'yazmak istek atmaz').toEqual(['ilk']);
    bas('Eskilerde de ara');
    await waitFor(() => { expect(not()).toBe('Bütün taleplerde arandı.'); });
    expect(istekler).toEqual(['ilk', 'ST-ORN-003', 'ST-ORN-006']);
    expect(nolar()).toEqual(['008']);
    expect(document.activeElement?.className, 'kalkan düğmenin odağı satırda kalır').toBe('sa-tl-eski');
    for (const d of ['orn müşteri', 'kalem 8', 'konu 8 serbest']) { ara(d); expect(nolar(), d).toContain('008'); }
    ara('');
    expect(nolar()).toEqual(['001', '002', '003', '004', '005', '006', '007', '008']);
    expect(istekler).toHaveLength(3);
  });

  it('K14: yazı olmadan durum seçiliyken de not ve düğme çıkar, eskiler süzülür; "Benim"de herkesin sayısı yazılmaz; ön talepte not yoktur', async () => {
    kayitlar = [talep(1), talep(2, { benim: true }), talep(3), talep(4, { durum: 'iptal' }), talep(5, { durum: 'iptal', benim: true })];
    await ac({ islemler: ['satin-alma.talep-ac', 'satin-alma.on-talep'] });
    bas('İptal 0');
    expect(nolar()).toEqual([]);
    expect(not()).toContain('daha eski 2 talep var.');
    bas(/^Benim/);
    expect(not()).toBe('En yeni 3 talep içinden gösteriliyor; daha eski talepler de var.Eskileri de getir');
    bas('Eskileri de getir');
    await waitFor(() => { expect(nolar()).toEqual(['005']); });
    expect(screen.getByRole('button', { name: 'İptal 1' })).toBeTruthy();
    bas(/^Herkes/);
    expect(nolar()).toEqual(['004', '005']);
    bas(/^Ön talep/);
    expect(not()).toBeNull();
  });

  it('okunurken ilerleme yazar ve liste yerinde kalır; sayfa düşerse liste ve okunanlar durur, eksik olduğu yazar, yeniden denenince kaldığı yerden sürer', async () => {
    kayitlar = Array.from({ length: 9 }, (_, i) => talep(i + 1));
    let birak = (_: Response) => { /* sayfa istenince dolar */ };
    engel = (sonra) => (sonra === 'ST-ORN-006' ? new Promise((r) => { birak = r; }) : null);
    await ac();
    bas('Eskileri de getir');
    await waitFor(() => { expect(not()).toBe('Eski talepler okunuyor: 6 / 9'); });
    expect(nolar()).toEqual(['001', '002', '003']);
    await act(async () => { birak(json({ kod: 'SUNUCU', mesaj: 'ORN' }, 500)); });
    await waitFor(() => { expect(not()).toBe('Eski taleplerin bir kısmı okunamadı; liste eksiktir.Yeniden dene'); });
    ara('konu');
    expect(screen.getByText('Eski talepler aranmadı')).toBeTruthy();
    ara('');
    expect(nolar()).toEqual(['001', '002', '003', '004', '005', '006']);
    engel = null;
    bas('Yeniden dene');
    await waitFor(() => { expect(nolar()).toHaveLength(9); });
    expect(istekler).toEqual(['ilk', 'ST-ORN-003', 'ST-ORN-006', 'ST-ORN-006']);
  });

  it('ilk eski sayfa düşerse yeniden denenir', async () => {
    kayitlar = Array.from({ length: 5 }, (_, i) => talep(i + 1));
    engel = () => Promise.resolve(json({ kod: 'SUNUCU', mesaj: 'ORN' }, 500));
    await ac();
    bas('Eskileri de getir');
    await screen.findByRole('button', { name: 'Yeniden dene' });
    expect(nolar()).toHaveLength(3);
    engel = null;
    bas('Yeniden dene');
    await waitFor(() => { expect(nolar()).toHaveLength(5); });
  });

  it('listeyi tazeleyen işlem okunan eskileri de tazeler; sınır kayınca kayıt ne kaybolur ne yinelenir', async () => {
    kayitlar = Array.from({ length: 6 }, (_, i) => talep(i + 1));
    const q = await ac();
    bas('Eskileri de getir');
    await waitFor(() => { expect(nolar()).toHaveLength(6); });
    kayitlar = [talep(0), ...kayitlar.map((t) => (t.no === 'ST-ORN-005' ? { ...t, baslik: 'ORN yeni konu' } : t))];
    await act(async () => { await q.invalidateQueries({ queryKey: ['satin-alma', 'taleplerim'] }); });
    await waitFor(() => { expect(nolar()).toEqual(['000', '001', '002', '003', '004', '005', '006']); });
    expect(screen.getByText('ORN yeni konu')).toBeTruthy();
  });

  it('talep silinince ilk sayfaya kayan eski talep, eskiler yeniden okunurken iki kez yazılmaz', async () => {
    kayitlar = Array.from({ length: 6 }, (_, i) => talep(i + 1));
    const q = await ac();
    bas('Eskileri de getir');
    await waitFor(() => { expect(nolar()).toHaveLength(6); });
    kayitlar = kayitlar.slice(1);
    engel = () => new Promise<Response>(() => undefined);
    act(() => { void q.invalidateQueries({ queryKey: ['satin-alma', 'taleplerim'] }); });
    await waitFor(() => { expect(nolar()).not.toContain('001'); });
    expect(nolar()).toEqual(['002', '003', '004', '005', '006']);
  });

  it('yeni talep açılınca eskilere kayan talep kaybolmaz: açık sayfası kapanmaz, yeniden okunurken not "okunuyor" der', async () => {
    kayitlar = Array.from({ length: 6 }, (_, i) => talep(i + 1));
    const q = await ac();
    bas('Eskileri de getir');
    await waitFor(() => { expect(not()).toBe('Bütün talepler listede.'); });
    fireEvent.click(screen.getByText('ST-ORN-003'));
    await screen.findByRole('button', { name: /Taleplere dön/ });
    kayitlar = [talep(0), ...kayitlar.map((t) => (t.no === 'ST-ORN-003' ? { ...t, baslik: 'ORN yeni konu' } : t))];
    let birak = (): void => { /* eski sayfa istenince dolar */ };
    engel = (sonra) => (sonra === 'ST-ORN-002' ? new Promise((r) => { birak = () => { r(json(cevapla(sonra, BOY))); }; }) : null);
    act(() => { void q.invalidateQueries({ queryKey: ['satin-alma', 'taleplerim'] }); });
    await waitFor(() => { expect(istekler).toContain('ST-ORN-002'); });
    await act(async () => { await new Promise((r) => { setTimeout(r, 50); }); });
    expect(screen.queryByText(/Talep listede bulunamadı/)).toBeNull();
    bas(/Taleplere dön/);
    await waitFor(() => { expect(not()).toMatch(/^Eski talepler okunuyor/); });
    expect(nolar()).toEqual(['000', '001', '002', '003', '004', '005', '006']);
    await act(async () => { birak(); });
    await waitFor(() => { expect(not()).toBe('Bütün talepler listede.'); });
    expect(nolar()).toEqual(['000', '001', '002', '003', '004', '005', '006']);
    expect(screen.getByText('ORN yeni konu')).toBeTruthy();
  });

  it('eski talebin sayfası açılır ve listeye dönünce eskiler yerindedir', async () => {
    kayitlar = Array.from({ length: 5 }, (_, i) => talep(i + 1));
    await ac();
    bas('Eskileri de getir');
    fireEvent.click(await screen.findByText('ST-ORN-005'));
    fireEvent.click(await screen.findByRole('button', { name: /Taleplere dön/ }));
    expect(await screen.findByText('ST-ORN-005')).toBeTruthy();
    expect(istekler.filter((x) => x !== 'ilk')).toEqual(['ST-ORN-003']);
  });

  it('arama varken eskilerin aranmadığı tablonun üstünde de yazar; eskiler okununca kalkar', async () => {
    kayitlar = Array.from({ length: 5 }, (_, i) => talep(i + 1));
    await ac();
    expect(screen.queryByText('Eski talepler aranmadı')).toBeNull();
    ara('konu');
    expect(screen.getByText('Eski talepler aranmadı')).toBeTruthy();
    bas('Eskilerde de ara');
    await waitFor(() => { expect(not()).toBe('Bütün taleplerde arandı.'); });
    expect(screen.queryByText('Eski talepler aranmadı')).toBeNull();
  });

  it('bütün talepler ilk sayfadaysa not yoktur', async () => {
    kayitlar = [talep(1)];
    await ac();
    expect(not()).toBeNull();
  });

  it('K11: 500\'den çok satır sayfalanır, sonuncusuna ulaşılır; arama değişince ilk sayfaya dönülür', async () => {
    kayitlar = Array.from({ length: 552 }, (_, i) => talep(i + 1, { sayi: 600 - i }));
    await ac({ boy: 550, islemler: ['satin-alma.talep-ac', 'satin-alma.oku'] });
    expect(nolar(), 'sınırı biraz aşan liste bölünmez').toHaveLength(550);
    expect(screen.queryByRole('button', { name: /Sonraki/ })).toBeNull();
    bas('Eskileri de getir');
    await waitFor(() => { expect(document.body.textContent).toContain('552 kayıttan 1–500'); });
    expect(nolar()).toHaveLength(500);
    // Rozet çizilen talebe, sunucunun sınırıyla parça parça sorulur; en yeni talep rozetsiz kalmaz.
    await waitFor(() => { expect(rozetler.slice(-3).toSorted((a, b) => a - b)).toEqual([100, 200, 200]); });
    await waitFor(() => { expect(document.querySelector('td[data-sutun="logo"]')?.textContent).toContain('Sırada'); });
    // Dosya bütün sayfaları taşır; sorulmamış rozet boş yazılmaz.
    fireEvent.click(screen.getByRole('button', { name: 'CSV dışa aktar', hidden: true }));
    const [, basliklar, satirlari] = vi.mocked(csvIndir).mock.lastCall!;
    expect([satirlari.length, satirlari[0]![basliklar.indexOf('Logo')], satirlari[551]![basliklar.indexOf('Logo')]]).toEqual([552, 'Sırada', 'Okunmadı']);
    bas(/Sonraki/);
    await waitFor(() => { expect(nolar()[0]).toBe('501'); });
    expect(nolar()).toHaveLength(52);
    // Talebi açıp dönen kişi sayfa numarasını yitirmez.
    fireEvent.click(screen.getByText('ST-ORN-551'));
    fireEvent.click(await screen.findByRole('button', { name: /Taleplere dön/ }));
    await screen.findByText('ST-ORN-551');
    expect(nolar()).toHaveLength(52);
    ara('orn konu');
    expect(nolar()[0]).toBe('001');
  }, 60_000);
});

describe('5449: tedarikçi ve müşteri', () => {
  const firmalar = () => [...document.querySelectorAll('.sa-tl-firma')].map((x) => x.textContent);
  it('talep yalnız firma adıyla bulunduysa bulan firma başlığın altında yazar; başka yerde de geçen sözcükte ve arama yokken yazmaz', async () => {
    kayitlar = [talep(1, { baslik: 'ORN demir levha', tedarikciler: ['ORN Çelik', 'ORN Demir'], musteri: 'ORN Müşteri' }), talep(2)];
    await ac();
    expect(screen.getByLabelText<HTMLInputElement>('Ara').placeholder).toBe('Talep, proje, kalem, tedarikçi, kişi, emir, sipariş');
    for (const [d, beklenen] of [['çelik', ['ORN Çelik']], ['levha müşteri', ['ORN Müşteri']], ['demir', []], ['orn', []], ['', []]] as const) {
      ara(d);
      expect(firmalar(), d).toEqual(beklenen);
    }
  });
  it('firma alanı gelmeyen kişinin arama kutusu tedarikçi demez', async () => {
    kayitlar = [talep(1)];
    await ac();
    expect(screen.getByLabelText<HTMLInputElement>('Ara').placeholder).toBe('Talep, proje, kalem, kişi, emir, sipariş');
  });

  const menuSutunlari = () => screen.getAllByRole<HTMLInputElement>('checkbox', { hidden: true }).map((x) => [x.closest('label')?.textContent.trim(), x.checked]);
  it('alan gelmişse firma adıyla bulunur; sütunlar kapalı başlar ve yalnız alan gelmişse vardır', async () => {
    kayitlar = [talep(1, { tedarikciler: ['ORN Çelik', 'ORN Demir'], musteri: 'ORN Müşteri' }), talep(2, { tedarikciler: [], musteri: null })];
    await ac();
    for (const d of ['çelik', 'demir', 'müşteri', 'konu 1 çelik']) { ara(d); expect(nolar(), d).toEqual(['001']); }
    ara('');
    expect(document.querySelector('td[data-sutun="tedarikci"], td[data-sutun="musteri"]')).toBeNull();
    const s = menuSutunlari();
    expect(s.filter(([ad]) => ad === 'Tedarikçiler' || ad === 'Müşteri')).toEqual([['Tedarikçiler', false], ['Müşteri', false]]);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tedarikçiler', hidden: true }));
    expect(document.querySelector('td[data-sutun="tedarikci"] [title^="Teklif istenen ve sipariş verilen firmalar"]')?.textContent).toBe('ORN Çelik, ORN Demir');
    // Sütun seçimi sekme boyunca bellekte durur; sonraki test varsayılanla başlasın.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tedarikçiler', hidden: true }));
  });
  it('alan gelmediyse sütun da yoktur', async () => {
    kayitlar = [talep(1)];
    await ac();
    expect(menuSutunlari().filter(([ad]) => ad === 'Tedarikçiler' || ad === 'Müşteri' || ad === 'Kategori')).toEqual([['Kategori', true]]);
  });
});

describe('5449: D2\'den kalan biçim', () => {
  it('"Kalemleri aç" sınırı sütun süzgecinden kalan talepleri sayar', async () => {
    kayitlar = Array.from({ length: 101 }, (_, i) => talep(i + 1, i < 2 ? { talepEdenAdi: 'ORN Kişi' } : { talepEdenAdi: 'ORN Başka' }));
    await ac({ boy: 101 });
    const kalemler = () => document.querySelectorAll('tr[data-tur~="kalem"]').length;
    fireEvent.click(screen.getByRole('button', { name: 'Kalemleri aç', hidden: true }));
    expect(kalemler()).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Talep eden sütunu' }));
    const suzgec = await screen.findByRole('searchbox', { name: 'Talep eden süzgeci' });
    fireEvent.change(suzgec, { target: { value: 'ORN Kişi' } });
    fireEvent.keyDown(suzgec, { key: 'Enter' });
    await waitFor(() => { expect(nolar()).toEqual(['001', '002']); });
    fireEvent.click(screen.getByRole('button', { name: 'Kalemleri aç', hidden: true }));
    expect(kalemler()).toBe(2);
  });
  it('"Hepsinde göster"e basınca odak arama kutusuna döner', async () => {
    kayitlar = [talep(1), talep(2, { durum: 'iptal' })];
    await ac();
    ara('konu 2');
    bas('Hepsinde göster');
    expect(nolar()).toEqual(['002']);
    expect(document.activeElement).toBe(screen.getByLabelText('Ara'));
  });
  it('telefonda siparişteki kalemin termini yoksa kısa kayıtta da yazar', async () => {
    ekranOlsun(true);
    const k = { miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null };
    kayitlar = [talep(1, { durum: 'siparis_verildi', kalemler: [{ ...k, ad: 'ORN mil', siparisTermini: '2027-01-10' }, { ...k, ad: 'ORN burç' }] })];
    await ac();
    expect(document.querySelector('.sa-tl-termin')?.textContent).toBe('Termin 10.01.20271 kalemin termini yok');
  });
});
