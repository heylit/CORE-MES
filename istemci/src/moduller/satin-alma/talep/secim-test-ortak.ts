import { fireEvent, screen, within } from '@testing-library/react';

// Aramalı seçimde (üretim emri, proje) kişinin yaptığı: kutuyu aç, istenirse yaz, satıra bas.
export async function listedenSec(dugme: HTMLElement, secenek: string | RegExp, ara?: string): Promise<void> {
  fireEvent.click(dugme);
  const etiket = dugme.getAttribute('aria-label') ?? '';
  if (ara !== undefined) fireEvent.change(screen.getByRole('combobox', { name: `${etiket} ara` }), { target: { value: ara } });
  fireEvent.click(await within(screen.getByRole('listbox', { name: etiket })).findByRole('option', { name: secenek }));
}
