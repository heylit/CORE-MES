import type { Page } from '@playwright/test';
import { bekleGorunsun, dugme, tikla } from '../tiklama/ekran.ts';

// Çalışan işi durdurup öteki emre geçiş (Terminal.iseGec çalışanı açık bırakır).
export async function durdurVeGec(s: Page, emirNo: string): Promise<void> {
  await tikla('İşler', dugme(s, /^İşler/));
  const p = await bekleGorunsun('İşler listesi', s.getByRole('dialog'));
  await tikla(emirNo, p.locator('tbody tr').filter({ hasText: emirNo }));
  await tikla('Bu işe geç', dugme(s, /Bu işe geç/));
  await tikla('Durdur ve geç', dugme(s, 'Durdur ve geç'));
  await bekleGorunsun(emirNo, s.getByText(emirNo, { exact: true }));
}
