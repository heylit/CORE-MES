import { fireEvent, screen, within } from '@testing-library/react';

// Rota tablosunu deneyen testlerin ortak yardımcıları: satır içindeki yazıyla, sütun başlığıyla bulunur.
export const tabloAc = async (bolge: HTMLElement): Promise<HTMLElement> => {
  fireEvent.click(await within(bolge).findByRole('button', { name: 'Tablo' }));
  return screen.findByRole('grid', { name: 'Rota tablosu' });
};
export const tabloSatiri = (tablo: HTMLElement, metin: string, parca?: string): HTMLElement => {
  const l = [...tablo.querySelectorAll<HTMLElement>('tbody tr[data-r]')];
  const bas = parca === undefined ? 0 : l.findIndex((x) => x.classList.contains('tc-ht-ara') && x.textContent.includes(parca)) + 1;
  const x = l.slice(bas).find((y) => y.textContent.includes(metin));
  if (!x) throw new Error(`Satır yok: ${metin}`);
  return x;
};
export const tabloHucresi = (tablo: HTMLElement, satir: HTMLElement, sutun: string): HTMLElement => {
  const no = within(tablo).getByRole('columnheader', { name: sutun }).dataset.c ?? '';
  const h = satir.querySelector<HTMLElement>(`td[data-c="${no}"]`);
  if (!h) throw new Error(`Hücre yok: ${sutun}`);
  return h;
};
export const hucreyeBas = (h: HTMLElement): void => { fireEvent.pointerDown(h, { button: 0, pointerType: 'mouse' }); fireEvent.pointerUp(h); };
