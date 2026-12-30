import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { MalzemeSecenekleriCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { TEK_KATEGORI, kategoriGeldi } from './kategori-test-ortak.ts';
import { TalepAc } from './TalepAc.tsx';

// 5441: kod ve ad ayrı alandır. Kodun aynısı tek kartta varsa kart seçilir; benzeri kendiliğinden seçilmez, bulunamayan kod sessiz kalmaz.
type Kart = MalzemeSecenekleriCevabi['malzemeler'][number];
const kart = (no: number, kod: string, ad: string, birim = 'adet'): Kart => ({ no, kod, ad, birim, kategori: null, katalogId: null });
const MALZEMELER = [kart(1, 'ORN-M-1', 'ORN kapak'), kart(12, 'ORN-M-12', 'ORN mil', 'kg'), kart(13, 'ORN-M-13', 'ORN burç'), kart(20, 'ORN-S-2', 'ORN sarf')];
const HIZMETLER = [kart(30, 'ORN-H-30', 'ORN kaplama', 'saat')];
// Sunucunun işareti: ortak eski kod iki kartta.
const ESKI: Record<string, number[]> = { 'orn-eski': [12, 13] };
let ariza = false;
let bekle: Promise<void> | null = null;
afterEach(() => { cleanup(); vi.unstubAllGlobals(); ariza = false; bekle = null; });
const geciktir = () => { let birak = () => {}; bekle = new Promise((r) => { birak = r; }); return () => act(async () => { birak(); await bekle; }); };

const ac = async (tur: 'Malzeme' | 'Hizmet' = 'Malzeme') => {
  const gonderilen: { kalemler: { malzemeNo: number | null; ad: string }[] }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const u = new URL(adres, 'http://ornek');
    if (u.pathname.endsWith('/satin-alma-malzeme-secenekleri')) {
      if (bekle !== null && (u.searchParams.get('ara') ?? '') !== '') await bekle;
      if (ariza) return new Response(JSON.stringify({ kod: 'HATA', mesaj: 'ORN hata' }), { status: 500 });
      const ara = (u.searchParams.get('ara') ?? '').toLowerCase();
      const eski = ESKI[ara] ?? [];
      const malzemeler = (u.searchParams.get('tur') === 'hizmet' ? HIZMETLER : MALZEMELER).filter((k) => k.kod.toLowerCase().includes(ara) || eski.includes(k.no))
        .map((k) => (ara !== '' && (k.kod.toLowerCase() === ara || eski.includes(k.no)) ? { ...k, tamKod: true as const } : k));
      return new Response(JSON.stringify({ malzemeler } satisfies MalzemeSecenekleriCevabi));
    }
    if (u.pathname.endsWith('/kategori-secenekleri')) return new Response(JSON.stringify(TEK_KATEGORI));
    if (u.pathname.endsWith('/satin-alma-acik-emirler')) return new Response(JSON.stringify({ emirler: [] }));
    if (u.pathname.endsWith('/hizli-ac')) gonderilen.push(JSON.parse(String(istek?.body)));
    return new Response(JSON.stringify({ kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' }), { status: 404 });
  }));
  render(
    <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><TalepAc duzenlenen={null} /></BildirimSaglayici>
    </QueryClientProvider></MemoryRouter>,
  );
  await kategoriGeldi();
  if (tur === 'Hizmet') fireEvent.click(await screen.findByRole('button', { name: 'Hizmet' }));
  return { kutu: await screen.findByRole('combobox', { name: `${tur} kodu` }) as HTMLInputElement, gonderilen };
};
const yapistir = (kutu: HTMLElement, metin: string) => fireEvent.paste(kutu, { clipboardData: { getData: () => metin } });
const yaz = (kutu: HTMLElement, value: string) => fireEvent.change(kutu, { target: { value } });
const kod = () => document.querySelector('.sa-talep-kod')?.textContent ?? null;
const ad = () => document.querySelector('.sa-talep-secili-metin')?.textContent ?? null;
// Formun özeti de durum bölgesidir; kod notu özetin dışındadır.
const notlar = () => screen.queryAllByRole('status').filter((x) => x.closest('.tc-ozf-ozet') === null);
const not = () => waitFor(() => { const [ilk] = notlar(); if (ilk === undefined) throw new Error('not yok'); return ilk; });

describe('5441 kod alanı', () => {
  it('yapıştırılan kod boşluk, satır sonu ve küçük harfle de kartı seçer; ad ve birim dolar, imleç miktara geçer, gövdeye kart girer', async () => {
    const { kutu, gonderilen } = await ac();
    yapistir(kutu, '  orn-m-12 \r\n');
    await waitFor(() => { expect([kod(), ad()]).toEqual(['ORN-M-12', 'ORN mil']); });
    const miktar = screen.getByLabelText('Miktar (kg)');
    await waitFor(() => { expect(document.activeElement).toBe(miktar); });
    yaz(miktar, '3');
    fireEvent.click(screen.getByRole('button', { name: /^Talebi gönder/ }));
    await waitFor(() => { expect(gonderilen.map((g) => g.kalemler.map((k) => k.malzemeNo))).toEqual([[12]]); });
  });

  it('hizmette de aynıdır', async () => {
    const { kutu } = await ac('Hizmet');
    yapistir(kutu, 'ORN-H-30');
    await waitFor(() => { expect([kod(), ad()]).toEqual(['ORN-H-30', 'ORN kaplama']); });
  });

  it('yazarken kart seçilmez; Enter ya da alandan çıkınca yazılanın aynısı seçilir, daha uzunu değil', async () => {
    const { kutu } = await ac();
    fireEvent.focus(kutu);
    expect(await screen.findAllByRole('option')).toHaveLength(4);
    yaz(kutu, 'ORN-M-1');
    await waitFor(() => { expect(screen.getAllByRole('option')).toHaveLength(3); });
    expect(kod()).toBeNull();
    expect(kutu.getAttribute('aria-activedescendant')).toBeNull();
    expect(fireEvent.keyDown(kutu, { key: 'Enter' })).toBe(false);
    await waitFor(() => { expect(kod()).toBe('ORN-M-1'); });
    cleanup();
    const ikinci = (await ac()).kutu;
    fireEvent.focus(ikinci);
    yaz(ikinci, 'ORN-M-13');
    fireEvent.blur(ikinci);
    await waitFor(() => { expect(kod()).toBe('ORN-M-13'); });
  });

  it('kod yoksa benzeri seçilmez ve bulunamadığı yazar; kod değişince yazı kalkar', async () => {
    const { kutu } = await ac();
    yapistir(kutu, 'ORN-M');
    expect((await not()).textContent).toBe('Bu kodla malzeme kartı yok.');
    expect(kod()).toBeNull();
    expect(kutu.value).toBe('ORN-M');
    yaz(kutu, 'ORN-M-');
    expect(notlar()).toEqual([]);
  });

  it('aynı kod iki kartta varsa kişi listeden seçer', async () => {
    const { kutu } = await ac();
    yapistir(kutu, 'ORN-ESKI');
    expect((await not()).textContent).toBe('Bu kod 2 kartta var; listeden seçin.');
    expect(kod()).toBeNull();
    fireEvent.click(within(screen.getByRole('listbox', { name: 'Bulunan malzeme kartları' })).getByRole('option', { name: /ORN burç/ }));
    expect([kod(), ad()]).toEqual(['ORN-M-13', 'ORN burç']);
  });

  it('birden çok satır yapıştırılınca ilki sessizce alınmaz; kartlar okunamazsa yazar', async () => {
    const { kutu } = await ac();
    yapistir(kutu, 'ORN-M-1\nORN-M-12');
    expect((await not()).textContent).toBe('Birden çok satır yapıştırıldı; her kaleme bir kod yazın.');
    expect([kod(), kutu.value]).toEqual([null, '']);
    ariza = true;
    yapistir(kutu, 'ORN-M-12\tORN mil');
    await waitFor(() => { expect(notlar()[0]?.textContent).toBe('Kartlar okunamadı; yeniden deneyin.'); });
  });

  it('adla seçilince kod alanı dolar; "Adıyla yazın" kodu ada çevirmez ve kod alanı açık kalır', async () => {
    await ac();
    fireEvent.focus(screen.getByRole('combobox', { name: 'Malzeme' }));
    fireEvent.click(await screen.findByRole('option', { name: /ORN kapak/ }));
    expect([kod(), ad()]).toEqual(['ORN-M-1', 'ORN kapak']);
    fireEvent.click(screen.getByRole('button', { name: 'Kalem 1: kartı değiştir' }));
    const kutu = screen.getByRole('combobox', { name: 'Malzeme kodu' });
    yapistir(kutu, 'ORN-YOK');
    await not();
    fireEvent.click(screen.getByRole('button', { name: 'Adıyla yazın' }));
    expect((screen.getByRole('combobox', { name: 'Kalem adı' }) as HTMLInputElement).value).toBe('');
    yapistir(screen.getByRole('combobox', { name: 'Malzeme kodu' }), 'ORN-M-1');
    await waitFor(() => { expect([kod(), ad()]).toEqual(['ORN-M-1', 'ORN kapak']); });
  });

  it('bulunmayan koddan sonra Tab ve Enter ilgisiz ilk kartı seçmez; yazınca ya da okla işaretlenen seçilir', async () => {
    const { kutu } = await ac();
    yaz(kutu, 'ORN-YOK-9');
    fireEvent.keyDown(kutu, { key: 'Tab' });
    const adla = screen.getByRole('combobox', { name: 'Malzeme' });
    act(() => { adla.focus(); });
    expect(await screen.findAllByRole('option')).toHaveLength(4);
    expect(adla.getAttribute('aria-activedescendant')).toBeNull();
    fireEvent.keyDown(adla, { key: 'Enter' });
    expect([kod(), kutu.value]).toEqual([null, 'ORN-YOK-9']);
    expect(screen.getByText('Bu kodla malzeme kartı yok.')).toBeTruthy();
    fireEvent.keyDown(adla, { key: 'ArrowDown' });
    fireEvent.keyDown(adla, { key: 'Enter' });
    expect(kod()).toBe('ORN-M-1');
  });

  it('kod listesinden "Adıyla yazın" imleci ad alanına götürür; kod talebe adın başında gider ve önceden görünür', async () => {
    const { kutu, gonderilen } = await ac();
    yaz(kutu, 'ORN-TED-7788');
    act(() => { kutu.focus(); });
    fireEvent.click(await screen.findByRole('button', { name: 'Adıyla yazın' }));
    const adla = screen.getByRole('combobox', { name: 'Kalem adı' });
    expect(document.activeElement).toBe(adla);
    yaz(adla, 'Örnek segman');
    expect(screen.getByText('ORN-TED-7788 Örnek segman')).toBeTruthy();
    yaz(screen.getByLabelText('Birim'), 'adet');
    yaz(screen.getByLabelText('Miktar'), '3');
    fireEvent.click(screen.getByRole('button', { name: /^Talebi gönder/ }));
    await waitFor(() => { expect(gonderilen.map((g) => g.kalemler.map((k) => [k.malzemeNo, k.ad]))).toEqual([[[null, 'ORN-TED-7788 Örnek segman']]]); });
  });

  it('adın içinde zaten yazan kod yinelenmez; kod ve ad birlikte 160 karakteri aşarsa gönderilmez', async () => {
    const { kutu, gonderilen } = await ac();
    yaz(kutu, 'ORN-TED-7788');
    act(() => { kutu.focus(); });
    fireEvent.click(await screen.findByRole('button', { name: 'Adıyla yazın' }));
    const adla = screen.getByRole('combobox', { name: 'Kalem adı' });
    yaz(adla, 'Segman orn-ted-7788');
    expect(screen.getByText('Yazdığınız adla gider.')).toBeTruthy();
    yaz(screen.getByLabelText('Birim'), 'adet');
    yaz(screen.getByLabelText('Miktar'), '3');
    yaz(adla, 'x'.repeat(148));
    fireEvent.click(screen.getByRole('button', { name: /^Talebi gönder/ }));
    expect(screen.getAllByText(/^Kod ve ad birlikte en çok 160 karakter/)).not.toHaveLength(0);
    expect(gonderilen).toEqual([]);
    yaz(adla, 'x'.repeat(147));
    fireEvent.click(screen.getByRole('button', { name: /^Talebi gönder/ }));
    await waitFor(() => { expect(gonderilen[0]?.kalemler[0]?.ad).toHaveLength(160); });
  });

  it('kart bırakılınca kod boşalır ve imleç kod alanına geçer', async () => {
    const { kutu } = await ac();
    yapistir(kutu, 'ORN-M-12');
    const birak = await screen.findByRole('button', { name: 'Kalem 1: kartı değiştir' });
    await waitFor(() => { expect(document.activeElement).toBe(screen.getByLabelText('Miktar (kg)')); });
    act(() => { birak.focus(); });
    fireEvent.click(birak);
    const yeni = screen.getByRole('combobox', { name: 'Malzeme kodu' }) as HTMLInputElement;
    await waitFor(() => { expect(document.activeElement).toBe(yeni); });
    expect(yeni.value).toBe('');
  });

  it('duran farenin altında açılan satır işaretlenmez, Enter onu seçmez; fare oynatılınca işaretlenir', async () => {
    const { kutu } = await ac();
    yaz(kutu, 'ORN-M');
    await waitFor(() => { expect(screen.getAllByRole('option')).toHaveLength(3); });
    fireEvent.mouseEnter(screen.getAllByRole('option')[1]!);
    expect(kutu.getAttribute('aria-activedescendant')).toBeNull();
    fireEvent.keyDown(kutu, { key: 'Enter' });
    expect(kod()).toBeNull();
    fireEvent.mouseMove(screen.getAllByRole('option')[1]!);
    fireEvent.keyDown(kutu, { key: 'Enter' });
    expect(kod()).toBe('ORN-M-12');
  });

  it('kart cevabı geç gelince imleç kişinin geçtiği alandan alınmaz', async () => {
    const { kutu } = await ac();
    const birak = geciktir();
    yapistir(kutu, 'ORN-M-12');
    const miktar = screen.getByLabelText('İhtiyaç tarihi');
    act(() => { miktar.focus(); });
    await birak();
    await waitFor(() => { expect(kod()).toBe('ORN-M-12'); });
    await act(async () => { await new Promise((r) => { setTimeout(r, 5); }); });
    expect(document.activeElement).toBe(miktar);
  });

  it('koddan sonra yazılmaya başlanan ad geç gelen kartla silinmez; kutudan geçmek de kartı seçmez, kart olduğu yazar', async () => {
    const { kutu } = await ac();
    const birak = geciktir();
    yapistir(kutu, 'ORN-M-12');
    act(() => { kutu.focus(); });
    fireEvent.click(await screen.findByRole('button', { name: 'Adıyla yazın' }));
    const adla = screen.getByRole('combobox', { name: 'Kalem adı' }) as HTMLInputElement;
    yaz(adla, 'ORN özel conta');
    await birak();
    expect(await screen.findByText('Bu kodla kart var; listeden seçin.')).toBeTruthy();
    act(() => { kutu.focus(); });
    act(() => { adla.focus(); });
    expect([kod(), adla.value]).toEqual([null, 'ORN özel conta']);
    fireEvent.keyDown(kutu, { key: 'ArrowDown' });
    fireEvent.keyDown(kutu, { key: 'Enter' });
    await waitFor(() => { expect(kod()).toBe('ORN-M-12'); });
  });

  it('başı elle yazılan koda yapıştırılan devamı eklenir; bitmiş kodun üstüne yapıştırılan yerine geçer', async () => {
    const { kutu } = await ac();
    yaz(kutu, 'ORN-');
    kutu.setSelectionRange(4, 4);
    yapistir(kutu, 'YOK');
    expect(kutu.value).toBe('ORN-YOK');
    await not();
    yapistir(kutu, 'ORN-M-13');
    await waitFor(() => { expect(kod()).toBe('ORN-M-13'); });
  });
});
