import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

// 4366 a: süre alanlarında dk/sa birimi (değer dakika yazılır) ve adımdan sonra bekleme (dk/sa/gün). Veri uydurmadır.
beforeEach(() => { try { localStorage.setItem('tc-rr1-gorunum', 'dikey'); } catch { /* test ortamında depo yoksa */ } });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

const BEKLE = { timeout: 4000 };
const bolumAc = async () => {
  const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
  await waitFor(() => { expect(bolge.querySelector('.tc-rr1-rcol, .tc-rr1-emptycv, .tc-rr1-ftab')).not.toBeNull(); });
  const duzenle = within(bolge).queryByRole('button', { name: 'Düzenle' });
  if (duzenle) fireEvent.click(duzenle);
  return bolge;
};
const yaz = (alan: HTMLElement, deger: string) => { fireEvent.change(alan, { target: { value: deger } }); fireEvent.blur(alan); };
const deger = (alan: HTMLElement) => (alan as HTMLInputElement | HTMLSelectElement).value;
type Govde = { adimlar: { hazirlikDk?: number | null; beklemeDk?: number | null; islemSuresiDk: number | null }[] };

async function panelAc(adim = adimOrnegi()) {
  const istekler = sunucuKur(YONETICI, { durum: rotaDurumu([revizyonOrnegi('72', 'B', 'taslak', 1, [adim])]) });
  rrAc('/recete-rota/schema');
  const bolge = await bolumAc();
  fireEvent.click(await within(bolge).findByRole('button', { name: 'OP 10 Tornalama' }));
  const panel = within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' });
  const son = () => (istekler.filter((i) => i.yol === '/rota/revizyonlar/72/kaydet').at(-1)?.govde as Govde | undefined)?.adimlar[0];
  return { panel, istekler, son };
}

describe('4366 süre birimi ve bekleme', () => {
  it('hazırlık saat biriminde 1,5 yazılınca 90 dk kaydedilir; kayıtlı 480 dk açılışta 8 sa görünür', async () => {
    const { panel, son } = await panelAc(adimOrnegi({ setup: 480, ayarli: false, hazirlik: 480, ayarDk: null }));
    const hazirlik = within(panel).getByLabelText('Hazırlık / parti');
    expect([deger(hazirlik), deger(within(panel).getByLabelText('Hazırlık / parti birimi'))]).toEqual(['8', 'sa']);
    expect(deger(within(panel).getByLabelText('İşlem / adet birimi'))).toBe('dk');
    yaz(hazirlik, '1,5');
    await waitFor(() => { expect(son()).toMatchObject({ hazirlikDk: 90 }); }, BEKLE);
    fireEvent.change(within(panel).getByLabelText('Hazırlık / parti birimi'), { target: { value: 'dk' } });
    expect(deger(within(panel).getByLabelText('Hazırlık / parti'))).toBe('90');
  }, 30000);

  it('bekleme gün biriminde 2 yazılınca 2880 dk kaydedilir, satır notunda görünür; boşaltılınca bekleme kalkar', async () => {
    const { panel, son } = await panelAc();
    const bekleme = within(panel).getByLabelText('Sonra bekleme');
    expect([deger(bekleme), (bekleme as HTMLInputElement).placeholder]).toEqual(['', '']);
    expect([...(within(panel).getByLabelText('Sonra bekleme birimi') as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(['dk', 'sa', 'gün']);
    fireEvent.change(within(panel).getByLabelText('Sonra bekleme birimi'), { target: { value: 'gun' } });
    yaz(bekleme, '2');
    await waitFor(() => { expect(son()).toMatchObject({ beklemeDk: 2880 }); }, BEKLE);
    expect(within(panel).getByText(/sonra 2 gün bekleme \(tezgâh boş\)/)).toBeTruthy();
    yaz(within(panel).getByLabelText('Sonra bekleme'), '');
    await waitFor(() => { expect(son()).toMatchObject({ beklemeDk: null }); }, BEKLE);
    expect(within(panel).queryByText(/bekleme \(tezgâh boş\)/)).toBeNull();
  }, 30000);

  it('kayıtlı bekleme 360 dk açılışta 6 sa; başka alan değişince bekleme korunur', async () => {
    const { panel, son } = await panelAc(adimOrnegi({ beklemeDk: 360 }));
    expect([deger(within(panel).getByLabelText('Sonra bekleme')), deger(within(panel).getByLabelText('Sonra bekleme birimi'))]).toEqual(['6', 'sa']);
    yaz(within(panel).getByLabelText('İşlem / adet'), '7');
    await waitFor(() => { expect(son()).toMatchObject({ islemSuresiDk: 7, beklemeDk: 360 }); }, BEKLE);
  }, 30000);

  it('eksi bekleme metinle reddedilir, kayıt gitmez', async () => {
    const { panel, istekler } = await panelAc();
    yaz(within(panel).getByLabelText('Sonra bekleme'), '-3');
    expect(await within(panel).findByRole('alert')).toBeTruthy();
    await new Promise((r) => { setTimeout(r, 1000); });
    expect(istekler.filter((i) => i.yol === '/rota/revizyonlar/72/kaydet')).toEqual([]);
  }, 30000);
  it('4631: ayarcı işaretlenince eksik bandı hemen çıkmaz; ayar alanı süresiz terk edilince çıkar', async () => {
    const { panel } = await panelAc(adimOrnegi({ ayarli: false, ayarDk: null }));
    fireEvent.click(within(panel).getByRole('checkbox', { name: 'Ayarcı gerekir' }));
    const ayar = await within(panel).findByLabelText('Ayar / parti');
    expect(within(panel).queryByText(/ayar süresi girilmeli/)).toBeNull();
    expect(within(panel).getByText('Ayar süresini yazın.')).toBeTruthy();
    fireEvent.blur(ayar);
    expect(await within(panel).findByText(/ayar süresi girilmeli/)).toBeTruthy();
  }, 30000);

  it('4631: katalog bağlantısı ne yaptığını söyler', async () => {
    const { panel } = await panelAc(adimOrnegi({ chg: 2 }));
    expect(within(panel).getByRole('button', { name: 'İstasyon ve süreleri katalogdan al' }).getAttribute('title')).toMatch(/istasyon, hazırlık ve işlem süresi/);
  }, 30000);
});
