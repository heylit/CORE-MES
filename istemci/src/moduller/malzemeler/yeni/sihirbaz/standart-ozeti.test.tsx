import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { YAZAN, sunucuKur, yeniEkranAc } from '../test-ortak.tsx';

beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const durumAdimi = async (sorgu: string) => {
  yeniEkranAc(`/malzemeler/yeni${sorgu}`);
  await screen.findAllByRole('heading', { name: /Form, ölçü, tolerans|Özet ve kayıt/ });
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Adımlar' })).getByRole('button', { name: /Kondisyon, üretim, yüzey/ }));
  return (await screen.findByRole('heading', { name: 'Standartlar', level: 4 })).closest('section')!;
};
const adim = (ad: RegExp) => { fireEvent.click(within(screen.getByRole('navigation', { name: 'Adımlar' })).getByRole('button', { name: ad })); };
const secili = (bolum: HTMLElement, ad: string) =>
  within(within(bolum).getByRole('radiogroup', { name: ad })).queryAllByRole('radio').find((r) => r.getAttribute('aria-checked') === 'true')?.textContent ?? null;

describe('Kondisyon, üretim, yüzey adımı: standartlar (3436)', () => {
  test('yeni kartta (kopya) kimyasal ve mekanik standart sınıf, kalite ve forma göre seçilir; eski EN 10083-2 adı yeni adıyla', async () => {
    sunucuKur(YAZAN);
    const bolum = await durumAdimi('?kopya=mornek1');
    expect(secili(bolum, 'Kimyasal kompozisyon')).toBe('EN ISO 683-1');
    expect(secili(bolum, 'Mekanik dayanım')).toBe('EN ISO 683-1');
  });

  test('standart bölümü adımın en üstünde ve açık gelir; aramadan etkilenmez', async () => {
    sunucuKur(YAZAN);
    const bolum = await durumAdimi('?kopya=mornek1');
    const ilk = document.querySelector('.tc-my-adim-govde section, section')!;
    expect(bolum.compareDocumentPosition(screen.getByRole('searchbox', { name: 'Durum ve işlemde ara' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(ilk === bolum || Boolean(bolum.compareDocumentPosition(screen.getByRole('region', { name: 'Kondisyon' })) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Durum ve işlemde ara' }), { target: { value: 'zzz-yok' } });
    const mek = within(bolum).getByRole('radiogroup', { name: 'Mekanik dayanım' });
    expect(within(mek).getByRole('radio', { name: 'EN 10277' }).getAttribute('aria-checked')).toBe('false');
    expect(secili(bolum, 'Mekanik dayanım')).toBe('EN ISO 683-1');
    expect(within(within(bolum).getByRole('radiogroup', { name: 'Kimyasal kompozisyon' })).getAllByRole('radio').length).toBeGreaterThan(1);
  });

  test('standart listeleri kısaltılmaz: "Tümünü göster" yoktur (4281 kısa liste yalnız Kondisyon seçeneklerinde)', async () => {
    sunucuKur(YAZAN);
    const bolum = await durumAdimi('?kopya=mornek1');
    expect(within(bolum).queryByRole('button', { name: /^Tümünü göster/ })).toBeNull();
  });

  test('kimyasal ve mekanik standart listesi adımda yalnız bir kez çizilir (Kondisyon bölümünde tekrar yok)', async () => {
    sunucuKur(YAZAN);
    await durumAdimi('?kopya=mornek1');
    expect(screen.getAllByRole('radiogroup', { name: 'Kimyasal kompozisyon' })).toHaveLength(1);
    expect(screen.getAllByRole('radiogroup', { name: 'Mekanik dayanım' })).toHaveLength(1);
  });

  test('alüminyumda durum seçilince Standartlar bölümünde durum adının standardı yazar (EN 515)', async () => {
    sunucuKur(YAZAN);
    yeniEkranAc('/malzemeler/yeni');
    await screen.findByRole('heading', { name: 'Tür ve aile' });
    fireEvent.click(document.querySelector('[data-aile="metal"]')!);
    adim(/Kalite ve standart/);
    fireEvent.click(await screen.findByRole('button', { name: /^Alüminyum \(dövme \/ hadde\)/ }));
    fireEvent.click(screen.getAllByRole('button').find((b) => b.textContent?.trim().startsWith('EN AW-6082'))!);
    adim(/Form, ölçü, tolerans/);
    fireEvent.click(screen.getAllByRole('button').find((b) => b.textContent?.trim().startsWith('Yuvarlak çubuk'))!);
    adim(/Kondisyon, üretim, yüzey/);
    const bolum = (await screen.findByRole('heading', { name: 'Standartlar', level: 4 })).closest('section')!;
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Isıl işlem / temper durumu' })).getByRole('radio', { name: 'T6' }));
    expect(within(bolum).getByText(/^Durum adı:/).textContent).toBe('Durum adı: EN 515 · T6');
  });

  test('mekanik listede yalnız çubuğa uyan standartlar görünür; elle seçim işaretlenir', async () => {
    sunucuKur(YAZAN);
    const bolum = await durumAdimi('?kopya=mornek1');
    const mek = within(bolum).getByRole('radiogroup', { name: 'Mekanik dayanım' });
    expect(within(mek).getByRole('radio', { name: 'EN 10277' })).toBeTruthy();
    expect(within(mek).queryByRole('radio', { name: 'EN 10297-1' })).toBeNull();
    fireEvent.click(within(mek).getByRole('radio', { name: 'EN 10277' }));
    expect(within(mek).getByRole('radio', { name: 'EN 10277' }).getAttribute('aria-checked')).toBe('true');
  });

  test('kayıtlı kart açılınca standart kendiliğinden yazılmaz (değişiklik talebi doğmaz)', async () => {
    sunucuKur(YAZAN);
    const bolum = await durumAdimi('?kart=mornek1');
    expect(secili(bolum, 'Kimyasal kompozisyon')).toBeNull();
    expect(secili(bolum, 'Mekanik dayanım')).toBeNull();
  });
});
