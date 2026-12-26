import type { Page } from '@playwright/test';
import { bekleGorunsun, dugme, sayfaAc, tikla, yazmayiBekle } from './ekran.ts';

// Sevkiyat işleri: biten ürün sevke gönderilir, müşterinin kendi aracıyla alacağı söylenir; iş depoya düşer.
export class Sevkiyat {
  readonly sayfa: Page;
  constructor(sayfa: Page) { this.sayfa = sayfa; }

  async firmaAlacak(emirNo: string): Promise<void> {
    const satir = this.sayfa.locator('tr').filter({ hasText: emirNo });
    // Adres işi gününden bağımsız açar: teslim günü ilerideki hazır iş "Bugün" listesinde değildir.
    await sayfaAc(this.sayfa, `/sevkiyat/tum-isler?ara=${encodeURIComponent(emirNo)}`);
    await tikla('Diğer işlemler', dugme(satir, /: diğer işlemler$/), 30_000);
    await tikla('Firma alır (menü)', this.sayfa.getByRole('menuitem', { name: 'Firma alır' }));
    const p = await bekleGorunsun('Taşıma penceresi', this.sayfa.getByRole('dialog'));
    await yazmayiBekle('Firma alır', this.sayfa, /\/sevkiyat\/.+/, () => tikla('Firma alır', dugme(p, /Firma alır/)));
  }
}
