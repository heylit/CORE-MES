import { fireEvent, screen } from '@testing-library/react';

// Testlerde Kokpit'in bakış ve kip düğmelerinden seçim (yalnız testler ithal eder).
const sec = (sinif: string, ad: string): void => {
  const dugme = [...document.querySelectorAll<HTMLButtonElement>(`.${sinif} button`)].find((b) => b.textContent === ad);
  if (!dugme) throw new Error(`${sinif}: ${ad} düğmesi yok`);
  fireEvent.click(dugme);
};
export const bakisSec = (ad: 'Emirler' | 'Siparişler' | 'İstasyonlar' | 'Makine ve kişi'): void => { sec('tc-pyq-kg-bakis', ad); };
export const kipSec = (ad: 'Tablo' | 'Kanban' | 'Gantt'): void => { sec('tc-pyq-kg-kip', ad); };
// "Diğer" menüsünü açar (Dikkat süzgeçleri, Matris, 3B, Motor tahtası ve görünüm seçenekleri bu menüdedir).
export const digerMenusu = (): HTMLElement => {
  const dugme = document.querySelector<HTMLButtonElement>('.tc-pyq-kg-diger > button')!;
  if (dugme.getAttribute('aria-expanded') !== 'true') fireEvent.click(dugme);
  return screen.getByRole('menu', { name: 'Diğer görünümler ve süzgeçler' });
};
