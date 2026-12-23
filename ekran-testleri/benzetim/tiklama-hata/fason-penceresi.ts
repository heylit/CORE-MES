import type { Locator, Page } from '@playwright/test';
import { bekleGorunsun, dugme, sec, tikla, yaz } from '../tiklama/ekran.ts';

// Adımın "nerede yapılsın" penceresi: seçim değişince altındaki alanlar gizlenir.
export async function yerPenceresiAc(s: Page, opNo: number): Promise<Locator> {
  await tikla(`OP ${String(opNo)} işlemleri`, s.getByRole('button', { name: new RegExp(`^OP ${String(opNo)} .*işlemleri$`) }));
  await tikla('Üretim yeri', s.getByRole('menuitem', { name: /^(Fasona al|Nerede yapılır: değiştir)$/ }));
  return bekleGorunsun('Nerede yapılsın penceresi', s.getByRole('dialog', { name: /nerede yapılsın/ }));
}

export async function firmaSec(s: Page, p: Locator, firmaAd: string): Promise<void> {
  await tikla('Fason firma', dugme(p, /^Fason firma/));
  await yaz('Firma araması', s.getByRole('dialog').last().getByRole('textbox').or(s.getByRole('combobox', { expanded: true })).or(s.getByRole('searchbox')).last(), firmaAd);
  const ad = new RegExp(firmaAd.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  await tikla(firmaAd, s.getByRole('option', { name: ad }).or(s.getByRole('button', { name: ad })));
}

export const kismiYaz = async (p: Locator, adet: number): Promise<void> => {
  await sec('Ne kadarı', p.getByLabel('Ne kadarı'), 'kismi');
  await yaz('Fasona gidecek adet', p.getByLabel('Fasona gidecek adet'), String(adet));
};
