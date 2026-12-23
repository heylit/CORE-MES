import type { Page } from '@playwright/test';
import { bekleGorunsun, dugme, sayfaAc, tikla, yaz, yazmayiBekle } from './ekran.ts';

// Kalite Merkezi: kalitecinin karar verdiği yer.
export class Kalite {
  readonly sayfa: Page;
  constructor(sayfa: Page) { this.sayfa = sayfa; }

  async fasonDonusunuSerbestBirak(emirNo: string, adet: number): Promise<void> {
    await sayfaAc(this.sayfa, '/kalite-merkezi/giris-kontrolu');
    await tikla('Karar ver', this.sayfa.locator('tr').filter({ hasText: emirNo }).getByRole('button', { name: 'Karar ver' }), 30_000);
    const p = await bekleGorunsun('Fason dönüşü kararı', this.sayfa.getByRole('dialog', { name: /^Fason dönüşü kararı/ }));
    await yaz('Serbest', p.getByLabel('Serbest'), String(adet));
    await yazmayiBekle('Kararı yaz', this.sayfa, /\/giris\/fason\/\d+\/karar$/, () => tikla('Kararı yaz', dugme(p, /^Kararı yaz/)));
  }
}
