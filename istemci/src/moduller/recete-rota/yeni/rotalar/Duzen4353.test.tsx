import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

// 4353: ana ürünün (mamul) kodu panel başlığında tekrar edilmez. 4631: künye yerine temel satır (operasyon, istasyon, hazırlık, işlem)
// alanların kendisidir; atölye dışı adımda istasyon ve süre yerine yer özeti. Veri uydurmadır.
beforeEach(() => { try { localStorage.setItem('tc-rr1-gorunum', 'dikey'); } catch { /* test ortamında depo yoksa */ } });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

const panelAc = async () => {
  const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
  await waitFor(() => { expect(bolge.querySelector('.tc-rr1-rcol, .tc-rr1-emptycv, .tc-rr1-ftab')).not.toBeNull(); });
  fireEvent.click(await within(bolge).findByRole('button', { name: 'OP 10 Tornalama' }));
  return within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' });
};
const temel = (panel: HTMLElement): HTMLElement => {
  const t = panel.querySelector<HTMLElement>('[data-parca="temel-satir"]');
  if (!t) throw new Error('temel satır yok');
  return t;
};

describe('4353/4631 temel satır ve başlık', () => {
  it('temel satır operasyon, istasyon, hazırlık ve işlemi alan olarak verir; künye yoktur', async () => {
    sunucuKur(YONETICI, { durum: rotaDurumu([revizyonOrnegi('72', 'B', 'taslak', 1, [adimOrnegi({ proc: 5 })])]) });
    rrAc('/recete-rota/schema');
    const panel = await panelAc();
    expect(within(panel).queryByLabelText('Adım künyesi')).toBeNull();
    const t = temel(panel);
    for (const ad of ['İstasyon', 'Hazırlık / parti', 'İşlem / adet']) expect(within(t).getByLabelText(ad)).toBeTruthy();
    expect(t.textContent).toContain('Operasyon');
    expect((within(t).getByLabelText('İşlem / adet') as HTMLInputElement).value).toBe('5');
  }, 30000);

  it('ana ürün adımında panel başlığı mamul kodunu tekrar etmez; miktar notu "ürün başına" der', async () => {
    sunucuKur(YONETICI, { durum: rotaDurumu([revizyonOrnegi('72', 'B', 'taslak', 1)]) });
    rrAc('/recete-rota/schema');
    const panel = await panelAc();
    const bas = panel.querySelector('.tc-rr1-insp-hd');
    expect(bas?.textContent ?? '').not.toContain('MM-0001');
    expect(bas?.querySelector('.tc-rr1-tag')).toBeNull();
    fireEvent.click(within(panel).getByRole('tab', { name: /Malzeme/ }));
    expect(await within(panel).findByText('Miktarlar 1 adet ürün başınadır.')).toBeTruthy();
  }, 30000);

  it('alt parça (YM) adımında panel başlığı hangi parçaya ait olduğunu yazar', async () => {
    const d = rotaDurumu([revizyonOrnegi('72', 'B', 'taslak', 1, [adimOrnegi({ ins: [{ itemId: '13', qty: 1, scrap: 0 }] })])]);
    const ym = { ...revizyonOrnegi('81', 'A', 'yururlukte', 1, [adimOrnegi({ id: 'y10', name: 'Frezeleme', ins: [] })]), itemId: '13' };
    d.items = [...(d.items ?? []), { id: '13', kayitNo: 13, code: 'YM-0013', name: 'Örnek burç', type: 'yari', unit: 'adet', cost: null, stock: null, min: null,
      aktif: true, kategori: null, kategoriAdi: null, girdiOlabilir: true }];
    d.routeRevs = [...(d.routeRevs ?? []), ym];
    d.routes = { ...d.routes, 13: ym.data };
    sunucuKur(YONETICI, { durum: d });
    rrAc('/recete-rota/schema?urun=13');
    const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
    await waitFor(() => { expect(within(bolge).getByRole('button', { name: 'Şemadaki ürün' }).textContent).toContain('YM-0013'); });
    fireEvent.click(await within(bolge).findByRole('button', { name: /^OP 10 (Tornalama|Frezeleme)/ }));
    const panel = within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' });
    expect(panel.querySelector('.tc-rr1-insp-hd .tc-rr1-tag')?.textContent).toBe('YM-0013');
  }, 30000);

  it('temel satır yere göre değişir: fason ve dış kontrolde istasyon ve süre yok, yer özeti var', async () => {
    sunucuKur(YONETICI, { durum: rotaDurumu([revizyonOrnegi('72', 'B', 'taslak', 1, [
      adimOrnegi(),
      adimOrnegi({ id: 'o20', seq: 20, opNo: 20, stationId: null, fasonId: '7', setup: null, proc: null, cycle: null, terminGun: 3, ins: [] }),
      adimOrnegi({ id: 'o30', seq: 30, opNo: 30, stationId: null, kontrolDisi: true, setup: null, proc: null, cycle: null, terminGun: 2, ins: [] }),
    ])]) });
    rrAc('/recete-rota/schema');
    const ic = temel(await panelAc());
    expect(within(ic).getByLabelText('İstasyon')).toBeTruthy();
    const bolge = screen.getByRole('region', { name: 'Ürün ve rotalar' });
    fireEvent.click((await within(bolge).findAllByRole('button', { name: /^OP 20/ }))[0] as HTMLElement);
    const fason = temel(within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' }));
    expect(within(fason).queryByLabelText('İstasyon')).toBeNull();
    expect(within(fason).queryByLabelText('İşlem / adet')).toBeNull();
    expect(fason.textContent).toMatch(/Fason.*termin 3 gün/);
    fireEvent.click((await within(bolge).findAllByRole('button', { name: /^OP 30/ }))[0] as HTMLElement);
    const kontrol = temel(within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' }));
    expect(kontrol.textContent).toMatch(/Dış kontrol.*bekleme 2 gün/);
    expect(within(kontrol).queryByLabelText('İstasyon')).toBeNull();
  }, 30000);
});
