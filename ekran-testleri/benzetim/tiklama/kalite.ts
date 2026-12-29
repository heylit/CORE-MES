import type { Page } from '@playwright/test';
import { bekleGorunsun, dugme, sayfaAc, sec, tikla, yaz, yazmayiBekle } from './ekran.ts';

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

  // Karar hatalı kaydının bütününe verilir; aynı emrin kayıtları adetleriyle ayrılır.
  async hataliyaKarar(emirNo: string, adet: number, karar: 'Hurda' | 'Rework'): Promise<void> {
    await sayfaAc(this.sayfa, '/kalite-merkezi/hatali-parcalar');
    const satir = this.sayfa.locator('tr').filter({ hasText: emirNo }).filter({ has: this.sayfa.getByRole('cell', { name: String(adet), exact: true }) });
    await tikla('İncele', satir.getByRole('button', { name: /İncele/ }), 30_000);
    await tikla(karar, dugme(this.sayfa, new RegExp(`^${karar}`)));
    await sec('Ciddiyet', this.sayfa.getByLabel(/^Ciddiyet/), { label: 'Minör' });
    // Rework planlamaya öneridir; düğmeleri kararınkinden ayrıdır.
    const [yazar, onaylar] = karar === 'Rework' ? ['Planlamaya öner', 'Öner'] : ['Kararı yaz', 'Kararı yaz'];
    await tikla(yazar, dugme(this.sayfa, yazar));
    const p = await bekleGorunsun('Karar onayı', this.sayfa.getByRole('dialog'));
    await yazmayiBekle(onaylar, this.sayfa, /\/hatali\/\d+\/karar$/, () => tikla(onaylar, dugme(p, onaylar)));
  }
}
