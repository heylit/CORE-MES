import { fireEvent, screen } from '@testing-library/react';

// 4662: testlerde Kokpit'in açılır Bakış ve Kip menülerinden seçim (yalnız testler ithal eder).
const sec = (sinif: string, ad: string): void => {
  const dugme = document.querySelector<HTMLButtonElement>(`.${sinif} > button`);
  if (!dugme) throw new Error(`${sinif} düğmesi yok`);
  if (dugme.getAttribute('aria-expanded') !== 'true') fireEvent.click(dugme);
  fireEvent.click(screen.getByRole('menuitemradio', { name: new RegExp(`^${ad}`) }));
};
export const bakisSec = (ad: 'Emirler' | 'Siparişler' | 'İstasyonlar' | 'Makine ve kişi'): void => { sec('tc-pyq-kg-bakis', ad); };
export const kipSec = (ad: 'Tablo' | 'Kanban' | 'Gantt'): void => { sec('tc-pyq-kg-kip', ad); };
// Kip menüsünü açar (Matris, 3B, Motor tahtası ve görünüm seçenekleri bu menüdedir).
export const kipMenusu = (): HTMLElement => {
  const dugme = document.querySelector<HTMLButtonElement>('.tc-pyq-kg-kip > button')!;
  if (dugme.getAttribute('aria-expanded') !== 'true') fireEvent.click(dugme);
  return screen.getByRole('menu', { name: 'Kip' });
};
