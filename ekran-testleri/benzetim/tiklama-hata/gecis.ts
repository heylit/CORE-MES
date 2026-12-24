import type { Page } from '@playwright/test';
import { bekleGorunsun, dugme, listedenSec, tikla } from '../tiklama/ekran.ts';

// Çalışan işi durdurup öteki emre geçiş (Terminal.iseGec çalışanı açık bırakır).
export async function durdurVeGec(s: Page, emirNo: string): Promise<void> {
  await listedenSec(s, emirNo, [emirNo]);
  await tikla('Bu işe geç', dugme(s, /Bu işe geç/));
  await tikla('Durdur ve geç', dugme(s, 'Durdur ve geç'));
  await bekleGorunsun(emirNo, s.getByText(emirNo, { exact: true }));
}
