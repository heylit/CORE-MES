import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

// 4353: adım künyesi etiketli okunur; ana ürünün (mamul) kodu panel başlığında tekrar edilmez. Veri uydurmadır.
beforeEach(() => { try { localStorage.setItem('tc-rr1-gorunum', 'dikey'); } catch { /* test ortamında depo yoksa */ } });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

const panelAc = async () => {
  const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
  await waitFor(() => { expect(bolge.querySelector('.tc-rr1-rcol, .tc-rr1-emptycv, .tc-rr1-ftab')).not.toBeNull(); });
  fireEvent.click(await within(bolge).findByRole('button', { name: 'OP 10 Tornalama' }));
  return within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' });
};
const kunyeOku = (panel: HTMLElement) => Object.fromEntries([...within(panel).getByLabelText('Adım künyesi').querySelectorAll('div')]
  .map((d) => [d.querySelector('dt')?.textContent ?? '', d.querySelector('dd')?.textContent ?? '']));

describe('4353 adım künyesi ve başlık', () => {
  it('künye her değeri adıyla verir: operasyon, yer, istasyon, hazırlık, işlem', async () => {
    sunucuKur(YONETICI, { durum: rotaDurumu([revizyonOrnegi('72', 'B', 'taslak', 1, [adimOrnegi({ proc: 5 })])]) });
    rrAc('/recete-rota/schema');
    const panel = await panelAc();
    const k = kunyeOku(panel);
    expect(Object.keys(k).slice(0, 3)).toEqual(['Operasyon', 'Yer', 'İstasyon']);
    expect(k['Yer']).toBe('İç üretim');
    expect(k['İşlem']).toBe('5 dk/adet');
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
    await waitFor(() => { expect((within(bolge).getByRole('combobox', { name: 'Şemadaki ürün' }) as HTMLSelectElement).value).toBe('13'); });
    fireEvent.click(await within(bolge).findByRole('button', { name: /^OP 10 / }));
    const panel = within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' });
    expect(panel.querySelector('.tc-rr1-insp-hd .tc-rr1-tag')?.textContent).toBe('YM-0013');
  }, 30000);

  it('künye yere göre değişir: fasonda Firma ve Termin, dış kontrolde Bekleme; iç üretimde bunlar yok', async () => {
    sunucuKur(YONETICI, { durum: rotaDurumu([revizyonOrnegi('72', 'B', 'taslak', 1, [
      adimOrnegi(),
      adimOrnegi({ id: 'o20', seq: 20, opNo: 20, stationId: null, fasonId: '7', setup: null, proc: null, cycle: null, terminGun: 3, ins: [] }),
      adimOrnegi({ id: 'o30', seq: 30, opNo: 30, stationId: null, kontrolDisi: true, setup: null, proc: null, cycle: null, terminGun: 2, ins: [] }),
    ])]) });
    rrAc('/recete-rota/schema');
    const ic = kunyeOku(await panelAc());
    for (const ad of ['Firma', 'Termin', 'Bekleme']) expect(ic[ad]).toBeUndefined();
    const bolge = screen.getByRole('region', { name: 'Ürün ve rotalar' });
    fireEvent.click((await within(bolge).findAllByRole('button', { name: /^OP 20/ }))[0] as HTMLElement);
    const fason = kunyeOku(within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' }));
    expect(fason['Yer']).toBe('Fason');
    expect(fason['Termin']).toBe('3 gün');
    expect(fason['Firma']).toBeDefined();
    expect(fason['İstasyon']).toBeUndefined();
    fireEvent.click((await within(bolge).findAllByRole('button', { name: /^OP 30/ }))[0] as HTMLElement);
    const kontrol = kunyeOku(within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' }));
    expect(kontrol['Yer']).toBe('Dış kontrol');
    expect(kontrol['Bekleme']).toBe('2 gün');
    expect(kontrol['Firma']).toBeUndefined();
  }, 30000);
});
