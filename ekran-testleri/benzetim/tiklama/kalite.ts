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
    const satir = this.sayfa.locator('tr').filter({ hasText: emirNo }).filter({ hasText: new RegExp(`(^|\\D)${String(adet)} adet`) });
    await tikla('İncele', satir.getByRole('button', { name: /İncele/ }), 30_000);
    await tikla(karar, this.sayfa.getByRole('radio', { name: new RegExp(`^${karar}`) }));
    await sec('Ciddiyet', this.sayfa.getByLabel(/^Ciddiyet/), { label: 'Minör' });
    await tikla('Kararı yaz', dugme(this.sayfa, 'Kararı yaz'));
    const p = await bekleGorunsun('Karar onayı', this.sayfa.getByRole('dialog'));
    await yazmayiBekle('Kararı yaz', this.sayfa, /\/hatali\/\d+\/karar$/, () => tikla('Kararı yaz', dugme(p, /^Kararı yaz/)));
  }
}
