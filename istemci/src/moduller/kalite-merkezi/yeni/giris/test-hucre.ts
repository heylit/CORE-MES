import { within } from '@testing-library/react';

// Tablonun ilk satırında, başlığı verilen sütunun hücre yazısı.
export function huc(tablo: HTMLElement, baslik: string): string {
  const i = within(tablo).getAllByRole('columnheader').findIndex((h) => (h.textContent ?? '').trim() === baslik);
  if (i < 0) throw new Error(`Sütun yok: ${baslik}`);
  return tablo.querySelectorAll('tbody > tr')[0]?.children[i]?.textContent ?? '';
}
