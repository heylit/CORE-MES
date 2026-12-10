import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { revizyonOrnegi, rotaDurumu } from './test-veri.ts';

// 4358: düzenle kipinde palet kapalıyken ızgara iki sütundur (3295 a: paletin şeridi yok); şema ve tablo ilk sütunda kalır,
// panel şeridi tahtanın yerine geçmez. jsdom yerleşim ölçmez; ölçü ekran testindedir (recete-rota-duzen-kipi-tahta). Veri uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

const ac = async (gorunum: 'dikey' | 'tablo') => {
  try { localStorage.setItem('tc-rr1-gorunum', gorunum); } catch { /* test ortamında depo yoksa */ }
  sunucuKur(YONETICI, { durum: () => json(200, rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3), revizyonOrnegi('72', 'B', 'taslak', 1)])) });
  rrAc('/recete-rota/schema');
  const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
  await waitFor(() => { expect(bolge.querySelector('.tc-rr1-body')).not.toBeNull(); });
  const duzenle = await within(bolge).findByRole('button', { name: 'Düzenle' });
  fireEvent.click(duzenle);
  await waitFor(() => { expect(bolge.querySelector('.tc-rr1-body.tc-rr1-adimli')).not.toBeNull(); });
  return bolge;
};

describe('4358 düzenle kipinde tahta görünür kalır', () => {
  beforeEach(() => { vi.restoreAllMocks(); });
  for (const gorunum of ['dikey', 'tablo'] as const) {
    it(`${gorunum === 'dikey' ? 'akış şeması' : 'akış tablosu'}: palet kapalıyken gövde iki parça (tahta, panel) ve iki sütunlu sınıf taşır`, async () => {
      const bolge = await ac(gorunum);
      const govde = bolge.querySelector('.tc-rr1-body') as HTMLElement;
      expect(govde.classList.contains('tc-rr1-palet-dar')).toBe(true);
      expect(govde.children).toHaveLength(2);
      expect(govde.lastElementChild?.classList.contains('tc-rr1-insp-kap')).toBe(true);
      expect(within(bolge).queryByRole('complementary', { name: 'Operasyon paleti' })).toBeNull();
    }, 30000);
  }
});
