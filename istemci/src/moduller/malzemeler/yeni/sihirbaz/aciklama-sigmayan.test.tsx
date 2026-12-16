import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { ornekKayit } from '../ornek-veri.ts';
import { YAZAN, sunucuKur, yeniEkranAc } from '../test-ortak.tsx';

beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('3476-2 açıklamaya sığmayan seçimler', () => {
  test('özet adımı sınıra sığmayan seçimleri satır satır söyler', async () => {
    // Yarım kalmış yeni kart: 7075-T651 levha, açıklamaya sığmayan sertifika ve UT seçimiyle (eski hazır şablonun değerleri; 4520 a şablonsuz).
    const { onay: _onay, ...kayit } = ornekKayit('yarim', '', '');
    const d = {
      ...kayit, id: undefined, cls: 'aluminyum', grade: '7075', stds: ['AMS 4045', 'ASTM B209'], form: 'levha', dims: { t: 20, w: 1250, l: 2500 }, tol: 'EN 485-4 (alüminyum)',
      opts: { durum: 'T651', yuzey: 'Hadde (doğal)', ut: 'ASTM E2375 Sınıf A', koruma: ['Koruyucu folyo (PE)'] },
      com: { kod: '', ad: '', std: '', ted: '', sertifika: ['EN 10204 3.1', 'AS9100'], fe: 'kg', not: '' },
    };
    localStorage.setItem('tmi-malzemeler-yarim-taslak', JSON.stringify({ d, adim: 2 }));
    sunucuKur(YAZAN);
    yeniEkranAc('/malzemeler/yeni');
    await screen.findAllByRole('heading', { name: /Form|Özet ve kayıt/ });
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Adımlar' })).getByRole('button', { name: /Özet ve kayıt/ }));
    const uyari = (await screen.findByText('Açıklamaya sığmayan seçimler')).parentElement!;
    const maddeler = [...uyari.querySelectorAll('li')].map((x) => x.textContent);
    expect(maddeler).toEqual(['Açıklama 3: EN 10204 3.1 AS9100, UT ASTM E2375 Sınıf A']);
    expect(uyari.textContent).toMatch(/Malzeme ayarları > Ad, açıklama ve zorunlu alanlar/);
  });
});
