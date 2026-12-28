import { expect } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';

// Depo terminali (mal kabul, yükleme) denemelerinin ortak elleri. Tuşun işi değişince kısa süre kilitlidir; `bas` kilidin açılmasını bekler. Basılı tutulan tuş (Orb) klavye tıklamasını ikincisinde kabul eder: kac = 2.
export const listeHazir = async (ad: string): Promise<HTMLElement> => {
  const r = await screen.findByRole('region', { name: ad });
  await waitFor(() => { expect(within(r).getAllByRole('button').length).toBeGreaterThan(0); });
  return r;
};
export const tus = (ad: string | RegExp): HTMLButtonElement => screen.getByRole('button', { name: ad });
export const tusYok = (ad: string | RegExp): boolean => screen.queryByRole('button', { name: ad }) === null;
export const bas = async (ad: string | RegExp, kac = 1): Promise<void> => {
  await waitFor(() => { const b = tus(ad); expect(b.disabled || b.dataset.kilitli !== undefined).toBe(false); }, { timeout: 3000 });
  for (let i = 0; i < kac; i += 1) fireEvent.click(tus(ad));
};
export const buyukSayi = (): string => document.querySelector('.tc-ie-sayi b')?.textContent ?? '';
export const adet = (ad: string): string | null => [...document.querySelectorAll('.tc-ie-adetler > div')].find((d) => d.querySelector('dt')?.textContent === ad)?.querySelector('dd')?.textContent ?? null;
export const olcu = (ad: string): string | null => [...document.querySelectorAll('.tc-ie-olculer > div')].find((d) => d.querySelector('dt')?.textContent === ad)?.querySelector('dd')?.textContent ?? null;
export const hal = (): string => document.querySelector('.tc-ie-hal b')?.textContent ?? '';
export const ileti = (): string => document.querySelector('.tc-ie-not')?.textContent ?? '';
export const isNo = (): string => document.querySelector('.tc-ie-kimlik h2')?.textContent ?? '';
