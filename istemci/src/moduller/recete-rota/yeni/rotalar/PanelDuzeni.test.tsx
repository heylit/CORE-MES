import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { rotaDurumu } from './test-veri.ts';
import { hucreyeBas, tabloAc, tabloHucresi, tabloSatiri } from './test-tablo.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

const bolumAc = async () => {
  sunucuKur(YONETICI, { durum: () => json(200, rotaDurumu()) });
  rrAc('/recete-rota/schema');
  const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
  await waitFor(() => { expect(bolge.querySelector('[data-parca="R1"]')).not.toBeNull(); });
  await within(bolge).findByRole('button', { name: 'OP 10 Tornalama' });
  return bolge;
};

it('tabloda ayrıntı alanı kapalı açılır; satır seçmek açmaz, "Ayrıntı" açar, Esc kapatır ve seçim kalır (2558 b/10)', async () => {
  const bolge = await bolumAc();
  const tablo = await tabloAc(bolge);
  const panel = () => within(bolge).queryByRole('complementary', { name: 'Düzenleme paneli' });
  hucreyeBas(tabloHucresi(tablo, tabloSatiri(tablo, 'OP 10'), 'Operasyon'));
  expect(panel()).toBeNull();
  const dugme = within(bolge).getByRole('button', { name: 'Seçili adımın ayrıntısı' });
  expect([dugme.getAttribute('aria-expanded'), dugme.getAttribute('aria-controls')]).toEqual(['false', 'tc-rr1-duzen']);
  fireEvent.click(dugme);
  expect(panel()?.textContent).toMatch(/OP\s10/);
  expect(dugme.getAttribute('aria-expanded')).toBe('true');
  fireEvent.keyDown(panel()!, { key: 'Escape' });
  expect(panel()).toBeNull();
  fireEvent.click(dugme);
  expect(panel()?.textContent).toMatch(/OP\s10/);
});

it("malzeme kartı bağlantısı kataloğa o kartın numarasıyla gider (4967)", async () => {
  const bolge = await bolumAc();
  fireEvent.click(within(bolge).getByRole('button', { name: 'OP 10 Tornalama' }));
  fireEvent.click(await within(bolge).findByRole('tab', { name: /^Malzeme/ }));
  fireEvent.click(within(within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' })).getAllByRole('button', { name: /HM-0012 Örnek çubuk/ })[0]!);
  fireEvent.click(await within(bolge).findByRole('button', { name: 'Malzeme kartını aç' }));
  expect(await screen.findByText(/\/malzemeler\?no=12$/)).toBeTruthy();
});
