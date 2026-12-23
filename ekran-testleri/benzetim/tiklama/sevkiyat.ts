import type { Page } from '@playwright/test';
import { bekleGorunsun, dugme, sayfaAc, tikla, yazmayiBekle } from './ekran.ts';

// Sevk talepleri: biten ürün sevke gönderilir, müşterinin kendi aracıyla alacağı söylenir; iş depoya düşer.
export class Sevkiyat {
  readonly sayfa: Page;
  constructor(sayfa: Page) { this.sayfa = sayfa; }

  async firmaAlacak(emirNo: string): Promise<void> {
    const satir = this.sayfa.locator('tr').filter({ hasText: emirNo });
    await sayfaAc(this.sayfa, '/sevkiyat/tum-isler');
    await tikla('Diğer seçenekler', dugme(satir, 'Diğer seçenekler'), 30_000);
    const p = await bekleGorunsun('Taşıma penceresi', this.sayfa.getByRole('dialog'));
    await yazmayiBekle('Firma alır', this.sayfa, /\/sevkiyat\/.+/, () => tikla('Firma alır', dugme(p, /Firma alır/)));
  }
}
