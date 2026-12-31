import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ToplantiFormu } from './ToplantiFormu.tsx';
import { sureMetni } from './gosterim.ts';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Yazma { kimlik: string | null; govde: Record<string, unknown> }
let yazmalar: Yazma[] = [];
let yaz: (y: Yazma) => Response = () => json(200, {});
let oku: (yol: URL) => Promise<Response> = () => Promise.resolve(json(200, { sonuclar: [], dahaVar: false, cakismalar: [], maddeler: [] }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2030-01-15T09:00:00Z'));
  yazmalar = []; yaz = () => json(200, {});
  oku = () => Promise.resolve(json(200, { sonuclar: [], dahaVar: false, cakismalar: [], maddeler: [] }));
  vi.stubGlobal('fetch', vi.fn(async (adres: string, init?: RequestInit) => {
    if (init?.method !== 'POST') return oku(new URL(adres, 'http://yerel'));
    const y = { kimlik: new Headers(init.headers).get('istek-kimligi'), govde: JSON.parse(String(init.body)) as Record<string, unknown> };
    yazmalar.push(y);
    return yaz(y);
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const kapat = vi.fn();
function ac(ek: { eposta?: boolean; rfqId?: number; rfqMaddeleri?: string[] } = {}) {
  kapat.mockReset();
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>
    <ToplantiFormu toplanti={null} eposta={false} kapat={kapat} kaydedildi={() => undefined} {...ek} />
  </MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return istemci;
}
const kutu = (ad: RegExp) => screen.getByLabelText<HTMLInputElement>(ad);
const doldur = (ad: RegExp, value: string) => { fireEvent.change(kutu(ad), { target: { value } }); };
const kaydet = () => { fireEvent.click(screen.getByRole('button', { name: /^Kaydet ve davet et/ })); };
const ozet = () => within(screen.getByRole('complementary', { name: 'Özet' }));

describe('Toplantı formu ortak özetli düzende (5502)', () => {
  it('eksikler birlikte, alanında yazar; boş başlangıç gece yarısı sayılmaz', () => {
    ac();
    doldur(/^Tarih/, ''); doldur(/^Başlangıç/, ''); doldur(/^Bitiş/, '');
    fireEvent.change(kutu(/^Konu$/), { target: { value: 'proje' } });
    expect(screen.getByText('Proje', { selector: 'label' }).textContent).toBe('Proje *');
    expect(screen.getByRole('button', { name: 'Sipariş' }).textContent).toContain('Sipariş ara (en az iki harf)');
    kaydet();
    for (const ileti of ['Başlık zorunlu.', 'Tarih zorunlu.', 'Başlangıç saatini seçin.', 'Bitiş saatini seçin.', 'Proje seçin ya da serbest konu seçin.']) expect(screen.getByText(ileti)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Proje' }).getAttribute('aria-invalid')).toBe('true');
    expect(ozet().getByText('Saat seçilmedi')).toBeTruthy();
    expect(yazmalar).toEqual([]);
  });

  it('özet süreyi, katılımcıyı ve gündemi sayar; Enter madde ekler, formu göndermez', () => {
    ac();
    expect(ozet().getByText('Süre 30 dakika')).toBeTruthy();
    doldur(/^Bitiş/, '10:15');
    expect(ozet().getByText('Süre 1 saat 15 dakika')).toBeTruthy();
    doldur(/^Başlık/, 'ORN toplantı'); doldur(/^Yeni madde/, 'ORN madde');
    fireEvent.keyDown(kutu(/^Yeni madde/), { key: 'Enter' });
    expect(kutu(/^Yeni madde/).value).toBe('');
    expect(ozet().getByText('1 madde')).toBeTruthy();
    doldur(/^Bitiş/, '08:00');
    expect(ozet().getByText('Saatleri düzeltin')).toBeTruthy();
    expect(yazmalar).toEqual([]);
  });

  it('eklenmemiş madde kaydı durdurur; eklenince gider', async () => {
    ac();
    doldur(/^Başlık/, 'ORN toplantı'); doldur(/^Yeni madde/, 'ORN unutulan');
    kaydet();
    expect(screen.getByText(/Bu madde gündeme eklenmedi/)).toBeTruthy();
    expect(yazmalar).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Madde ekle' }));
    kaydet();
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    expect(yazmalar[0]!.govde).toMatchObject({ gundem: ['ORN unutulan'], epostaGonder: true });
    expect(yazmalar[0]!.govde).not.toHaveProperty('yeniMadde');
  });

  it('sunucunun reddi kendi kutusunda yazar', async () => {
    yaz = () => json(400, { kod: 'DOGRULAMA', mesaj: 'ORN kişi pasif.', alan: 'katilimcilar.0.kisiId' });
    ac();
    doldur(/^Başlık/, 'ORN toplantı'); kaydet();
    await screen.findByText('ORN kişi pasif.');
    expect(screen.getByRole('button', { name: 'Kişi ekle' }).getAttribute('aria-invalid')).toBe('true');
  });

  it('cevabı kaybolan toplantı aynı kimlikle gider; değiştirilmişse nedeni yazar', async () => {
    let kayip = true;
    yaz = () => (kayip ? json(503, { kod: 'SUNUCU', mesaj: 'ORN' }) : json(409, { kod: 'GECERSIZ', mesaj: 'Bu istek kimliği başka bir istekte kullanılmış.' }));
    ac();
    doldur(/^Başlık/, 'ORN toplantı'); kaydet();
    await screen.findByText(/toplantı yazılmış olabilir/, undefined, { timeout: 8000 });
    kayip = false;
    doldur(/^Başlık/, 'ORN başka'); kaydet();
    await screen.findByText(/yeni toplantı açılmadı/);
    expect(new Set(yazmalar.map((y) => y.kimlik)).size).toBe(1);
    expect(yazmalar[0]!.kimlik).not.toBeNull();
  }, 15_000);

  it('RFQ beklerken yazılan ve seçilen korunur; RFQ\'nun getirdiği yazılmış sayılmaz', async () => {
    let birak: () => void = () => undefined;
    const bekle = new Promise<void>((coz) => { birak = coz; });
    oku = async (yol) => {
      if (yol.pathname.endsWith('/cakismalar')) return json(200, { cakismalar: [] });
      await bekle;
      return yol.pathname.endsWith('/rfq-maddeleri') ? json(200, { maddeler: [{ anahtar: 'rfq:a', etiket: 'ORN RFQ maddesi' }] })
        : json(200, { sonuclar: [{ id: 12, kod: 'ORN-RFQ-12', ad: 'ORN Flanş', aktif: true, ust: null }], dahaVar: false });
    };
    ac({ rfqId: 12, rfqMaddeleri: ['rfq:a'] });
    birak();
    await screen.findByText('ORN RFQ maddesi');
    await screen.findByRole('button', { name: /^RFQ: ORN-RFQ-12/ });
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(kapat).toHaveBeenCalledTimes(1);
    cleanup();
    const bekle2 = new Promise<void>((coz) => { birak = coz; });
    const once = oku;
    oku = async (yol) => { if (!yol.pathname.endsWith('/cakismalar')) await bekle2; return once(yol); };
    ac({ rfqId: 12, rfqMaddeleri: ['rfq:a'] });
    doldur(/^Yeni madde/, 'ORN benim maddem');
    fireEvent.click(screen.getByRole('button', { name: 'Madde ekle' }));
    birak();
    await screen.findByText('ORN RFQ maddesi');
    expect(screen.getByText('ORN benim maddem')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(kapat).not.toHaveBeenCalled();
    expect(screen.getByText('Kaydedilmemiş değişiklikler')).toBeTruthy();
  });

  it('RFQ gelmeden seçilen konu, RFQ gelince değişmez', async () => {
    let birak: () => void = () => undefined;
    const bekle = new Promise<void>((coz) => { birak = coz; });
    oku = async (yol) => {
      if (yol.pathname.endsWith('/cakismalar')) return json(200, { cakismalar: [] });
      await bekle;
      return json(200, { sonuclar: [{ id: 12, kod: 'ORN-RFQ-12', ad: 'ORN Flanş', aktif: true, ust: null }], dahaVar: false });
    };
    ac({ rfqId: 12 });
    fireEvent.change(kutu(/^Konu$/), { target: { value: 'proje' } });
    birak();
    await new Promise((coz) => { setTimeout(coz, 50); });
    expect(screen.getByRole('button', { name: 'Proje' }).textContent).toContain('Proje seçin');
    expect(screen.queryByText(/ORN-RFQ-12/)).toBeNull();
  });

  describe('RFQ 12\'den açılan formda konu değişince', () => {
    let birak: () => void, etiket: string;
    beforeEach(() => {
      const bekle = new Promise<void>((coz) => { birak = coz; });
      etiket = 'ORN RFQ maddesi';
      oku = async (yol) => {
        if (yol.pathname.endsWith('/rfq-maddeleri')) { await bekle; return json(200, { maddeler: [{ anahtar: 'rfq:a', etiket }] }); }
        const kayit = (id: number) => ({ id, kod: `ORN-RFQ-${String(id)}`, ad: 'ORN Flanş', aktif: true, ust: null });
        return json(200, { cakismalar: [], dahaVar: false, sonuclar: yol.searchParams.get('id') === '12' ? [kayit(12)] : [kayit(12), kayit(15)] });
      };
    });
    const rfq15 = async () => {
      fireEvent.click(await screen.findByRole('button', { name: /^RFQ: ORN-RFQ-12/ }));
      fireEvent.click(await screen.findByRole('option', { name: /ORN-RFQ-15/ }));
      await screen.findByRole('button', { name: /^RFQ: ORN-RFQ-15/ });
    };
    const gelsin = async () => { birak(); await act(async () => { await new Promise((coz) => { setTimeout(coz, 50); }); }); };
    const gonder = async () => { kaydet(); await waitFor(() => { expect(yazmalar).toHaveLength(1); }); return yazmalar[0]!.govde; };

    it('sonradan gelen maddeler başka RFQ\'ya ya da başka tür konuya eklenmez', async () => {
      ac({ rfqId: 12, rfqMaddeleri: ['rfq:a'] });
      await rfq15(); await gelsin();
      expect(screen.queryByText('ORN RFQ maddesi')).toBeNull();
      const g = await gonder();
      expect(g.konu).toEqual({ tur: 'rfq', id: 15 });
      expect(JSON.stringify(g.gundem)).not.toContain('rfq:a');
      cleanup();
      ac({ rfqId: 12, rfqMaddeleri: ['rfq:a'] });
      fireEvent.change(kutu(/^Konu$/), { target: { value: 'serbest' } });
      await gelsin();
      expect(screen.queryByText('ORN RFQ maddesi')).toBeNull();
    });

    it('eklenmiş maddenin metni kalır, bağı düşer', async () => {
      birak(); ac({ rfqId: 12, rfqMaddeleri: ['rfq:a'] });
      await screen.findByText('ORN RFQ maddesi');
      await rfq15();
      expect((await gonder()).gundem).toEqual(['ORN RFQ maddesi']);
    });

    it('maddeler yeniden okununca kişinin yazdığı değişmez', async () => {
      birak(); const istemci = ac({ rfqId: 12, rfqMaddeleri: ['rfq:a'] });
      await screen.findByText('ORN RFQ maddesi');
      doldur(/^Yeni madde/, 'ORN benim maddem'); fireEvent.click(screen.getByRole('button', { name: 'Madde ekle' }));
      fireEvent.click(screen.getAllByRole('button', { name: 'Maddeyi kaldır' })[0]!);
      etiket = 'ORN değişmiş madde';
      await act(async () => { await istemci.invalidateQueries(); });
      await gelsin();
      expect((await gonder()).gundem).toEqual(['ORN benim maddem']);
    });
  });

  it('başlangıç boşken seçilen şablon bitişi uydurmaz', () => {
    ac();
    doldur(/^Başlangıç/, '');
    fireEvent.change(kutu(/^Şablon/), { target: { value: 'uretim-gg' } });
    expect(kutu(/^Bitiş/).value).toBe('09:30');
  });

  it('gündem dolunca eklenmemiş yazının kutusu görünür kalır, nedeni yazar', async () => {
    oku = (yol) => Promise.resolve(yol.pathname.endsWith('/rfq-maddeleri')
      ? json(200, { maddeler: Array.from({ length: 30 }, (_, i) => ({ anahtar: `rfq:${String(i)}`, etiket: `ORN ${String(i + 1)}. konu` })) })
      : json(200, { sonuclar: [], dahaVar: false, cakismalar: [] }));
    ac({ rfqId: 12, rfqMaddeleri: ['rfq:0'] });
    doldur(/^Yeni madde/, 'ORN sığmayan');
    await screen.findByText('ORN 30. konu');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Madde ekle' }).disabled).toBe(true);
    kaydet();
    expect(screen.getByText(/en çok 30 madde olur/)).toBeTruthy();
    doldur(/^Yeni madde/, '');
    expect(screen.queryByLabelText(/^Yeni madde/)).toBeNull();
  });

  it('bütün alanlar gider: kişi sırası, zorunlu ya da bilgi için seçimi ve gündem sırası ekrandaki gibi', async () => {
    oku = (yol) => Promise.resolve(json(200, { cakismalar: [], dahaVar: false, sonuclar: yol.pathname.endsWith('/secim-ara') ? [
      { id: 4, kod: 'ORN-4', ad: 'ORN Uzman', aktif: true, ust: null }, { id: 2, kod: 'ORN-2', ad: 'ORN Şef', aktif: true, ust: null },
    ] : [] }));
    ac({ eposta: true });
    doldur(/^Başlık/, 'ORN toplantı'); doldur(/^Tarih/, '2030-02-01'); doldur(/^Başlangıç/, '10:00'); doldur(/^Yer/, 'ORN Salon');
    for (const ad of ['ORN Uzman', 'ORN Şef']) { fireEvent.click(screen.getByRole('button', { name: 'Kişi ekle' })); fireEvent.click(await screen.findByRole('option', { name: new RegExp(ad) })); }
    fireEvent.click(within(screen.getByRole('group', { name: 'ORN Uzman katılımı' })).getByRole('button', { name: 'Bilgi için' }));
    for (const m of ['ORN bir', 'ORN iki']) { doldur(/^Yeni madde/, m); fireEvent.click(screen.getByRole('button', { name: 'Madde ekle' })); }
    fireEvent.click(screen.getAllByRole('button', { name: 'Yukarı' })[1]!);
    fireEvent.click(kutu(/e-posta daveti/));
    kaydet();
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    expect(yazmalar[0]!.govde).toEqual({
      sablon: null, baslik: 'ORN toplantı', tur: 'uretim', baslangic: '2030-02-01T07:00:00.000Z', bitis: '2030-02-01T07:30:00.000Z', yer: 'ORN Salon',
      konu: { tur: 'serbest' }, ilgililer: [], katilimcilar: [{ kisiId: 4, zorunlu: false }, { kisiId: 2, zorunlu: true }], gundem: ['ORN iki', 'ORN bir'], epostaGonder: false,
    });
  });

  it('e-posta kutusu yalnız davet e-postası açıkken; eklenmemiş madde yazısı da kapatırken sorar', () => {
    ac();
    expect(screen.queryByLabelText(/e-posta daveti/)).toBeNull();
    doldur(/^Yeni madde/, 'ORN');
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(kapat).not.toHaveBeenCalled();
    cleanup();
    ac({ eposta: true });
    expect(kutu(/e-posta daveti/).checked).toBe(true);
  });

  it('süre metni', () => {
    expect([sureMetni('09:00', '09:30'), sureMetni('09:00', '11:00'), sureMetni('09:45', '11:00')]).toEqual(['30 dakika', '2 saat', '1 saat 15 dakika']);
  });
});
