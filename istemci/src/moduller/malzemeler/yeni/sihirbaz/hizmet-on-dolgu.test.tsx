import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { hizmetKartiYolu } from '../../../satin-alma/disari.ts';
import { json, sunucuKur, YAZAN, yeniEkranAc } from '../test-ortak.tsx';
import { hizmetOnDolgu, type Acilis } from './acilis.ts';

beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

// 4701: talepten ya da Logo hizmet aramasından açılan hizmet kartı dolu gelir; kaydedince talep formuna haber gider. Veriler uydurmadır (ORN-).
const acilis = (tur: string): Acilis => ({ taslak: { tur, g: {}, com: {} } as unknown as Acilis['taslak'], adim: 0, ileti: null });
const istek = { ad: 'ORN kaplama', birim: null, logoKodu: null, kategori: null, kalem: null };

describe('hizmet kartını önden doldurma', () => {
  test('yalnız hizmette ve adı olan istekte dolar', () => {
    const mal = acilis('hammadde');
    hizmetOnDolgu(mal, istek);
    expect(mal.taslak.g).toEqual({});
    const adsiz = acilis('hizmet');
    hizmetOnDolgu(adsiz, { ...istek, ad: '', birim: 'saat' });
    expect([adsiz.taslak.g, adsiz.taslak.com]).toEqual([{}, {}]);
  });

  test('birim kartın listesindeki yazılışıyla yazılır, listede yoksa boş kalır; Logo kodu ERP kodudur', () => {
    const a = acilis('hizmet');
    hizmetOnDolgu(a, { ...istek, birim: ' SAAT ', logoKodu: 'ORN-LGH-5' });
    expect(a.taslak.com).toEqual({ birim: 'saat', eskiKod: 'ORN-LGH-5' });
    const b = acilis('hizmet');
    hizmetOnDolgu(b, { ...istek, birim: 'kutu' });
    expect(b.taslak.com).toEqual({});
  });

  test('talebin kategorisi bir hizmet grubunun adıysa grup seçili gelir ve ilk adım atlanır; değilse grup seçtirilir', () => {
    const a = acilis('hizmet');
    hizmetOnDolgu(a, { ...istek, kategori: 'nakliye' });
    expect([a.taslak.g, a.adim]).toEqual([{ kat: 'nakliye', ad: 'ORN kaplama', yon: 'Alınan' }, 1]);
    const b = acilis('hizmet');
    hizmetOnDolgu(b, { ...istek, kategori: 'ORN başka' });
    expect([b.taslak.g, b.adim]).toEqual([{ ad: 'ORN kaplama', yon: 'Alınan' }, 0]);
  });
});

describe('talepten açılan yeni hizmet kartı', () => {
  const kaydetKur = () => {
    const istekler = sunucuKur(YAZAN);
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      if (/\/malzeme-katalogu-kartlari\/[^/]+\/kaydet$/.test(adres) && secenek?.method === 'POST') {
        istekler.push({ yontem: 'POST', yol: adres.replace('/api', ''), govde: JSON.parse(String(secenek.body)) as unknown });
        return json(200, { id: 'yeni1', stok_kodu: 'HZ-NAK-00001', surum: 1 });
      }
      return asil(adres, secenek);
    }));
    return istekler;
  };
  const dinle = () => {
    const gelen: unknown[] = [];
    const kanal = new BroadcastChannel('tmi-talep-kart-istegi');
    kanal.addEventListener('message', (o: MessageEvent<unknown>) => gelen.push(o.data));
    return { gelen, kapat: () => { kanal.close(); } };
  };
  const adVe = async () => ((await screen.findByLabelText(/^Hizmet adı/)) as HTMLInputElement).value;
  const kaydet = async () => {
    fireEvent.click(await screen.findByRole('radio', { name: 'Yurt içi' }));
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Adımlar' })).getByRole('button', { name: /Özet/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Kataloğa kaydet' }));
  };

  test('hizmet grubu seçilince ad ve yön silinmez', async () => {
    sunucuKur(YAZAN);
    yeniEkranAc(hizmetKartiYolu({ ad: 'ORN taşıma', birim: 'sefer', kalem: 'k1' }));
    expect(await screen.findByText(/"ORN taşıma" kartı için hizmet grubunu seçin/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Nakliye' }));
    expect(await adVe()).toBe('ORN taşıma');
    expect(screen.getByRole('radio', { name: 'Alınan' }).getAttribute('aria-checked')).toBe('true');
  });

  test('kaydedince kart talep formuna bir kez duyurulur', async () => {
    const istekler = kaydetKur();
    const { gelen, kapat } = dinle();
    yeniEkranAc(hizmetKartiYolu({ ad: 'ORN taşıma', birim: 'sefer', logoKodu: 'ORN-LGH-5', kategori: 'Nakliye', kalem: 'k1' }));
    expect(await adVe()).toBe('ORN taşıma');
    await kaydet();
    expect(await screen.findByText(/HZ-NAK-00001 talep formundaki kaleme gönderildi/)).toBeTruthy();
    await waitFor(() => { expect(gelen).toEqual([{ kalem: 'k1', kod: 'HZ-NAK-00001', ad: 'ORN taşıma', birim: 'sefer' }]); });
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Adımlar' })).getByRole('button', { name: /Hizmet tanımı/ }));
    fireEvent.change(await screen.findByLabelText(/^Hizmet adı/), { target: { value: 'ORN başka' } });
    await new Promise((c) => { setTimeout(c, 50); });
    expect(gelen, 'kayıttan sonraki değişiklik yeniden duyurulmaz').toHaveLength(1);
    kapat();
    const kayit = (istekler.find((i) => i.yol.endsWith('/kaydet'))?.govde as { kayit: { tur: string; com: Record<string, unknown> } }).kayit;
    expect([kayit.tur, kayit.com['birim'], kayit.com['eskiKod']]).toEqual(['hizmet', 'sefer', 'ORN-LGH-5']);
  });

  test('talepten gelmeyen hizmet kartı duyurulmaz', async () => {
    kaydetKur();
    const { gelen, kapat } = dinle();
    yeniEkranAc(hizmetKartiYolu({ ad: 'ORN taşıma', kategori: 'Nakliye' }));
    await adVe();
    await kaydet();
    expect(await screen.findByText(/HZ-NAK-00001 kaydedildi/)).toBeTruthy();
    await new Promise((c) => { setTimeout(c, 50); });
    kapat();
    expect(gelen).toEqual([]);
  });
});
