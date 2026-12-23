import type { Page } from '@playwright/test';
import { EskimisSenaryo, bekleGorunsun, dugme, sayfaAc, sec, tikla, tutarOku, yaz, yazmayiBekle } from './ekran.ts';

// Finans ve Muhasebe: muhasebecinin satış faturasını kaydettiği pencere.
export class Muhasebe {
  readonly sayfa: Page;
  constructor(sayfa: Page) { this.sayfa = sayfa; }

  private async bagliyiSec(ad: string): Promise<void> {
    const l = this.sayfa.getByRole('dialog').getByLabel(ad);
    await bekleGorunsun(ad, l);
    // Seçenekler firma ve sipariş seçilince sunucudan gelir.
    const kacSecenek = (): Promise<number> => l.locator('option').count();
    for (let n = 0; n < 50 && await kacSecenek() < 2; n += 1) await this.sayfa.waitForTimeout(200);
    const deger = await kacSecenek() < 2 ? null : await l.locator('option').nth(1).getAttribute('value');
    if (deger === null) throw new EskimisSenaryo(`"${ad}" listesi boş`);
    await sec(ad, l, deger);
  }

  // Tutar KDV hariç yazılır; ekranın hesapladığı KDV dahil tutar döner. Firma senaryonun kendisinindir, tek siparişi ve tek sevki vardır.
  async satisFaturasi(firmaAd: string, tutar: number): Promise<number> {
    await sayfaAc(this.sayfa, '/finans');
    await tikla('Satış', dugme(this.sayfa, 'Satış'), 30_000);
    const p = await bekleGorunsun('Satış yaptım penceresi', this.sayfa.getByRole('dialog', { name: 'Satış yaptım' }));
    await yaz('Müşteri *', p.getByLabel('Müşteri *'), firmaAd);
    await this.sayfa.keyboard.press('Tab');
    await this.bagliyiSec('Sipariş (isteğe bağlı)');
    await this.bagliyiSec('Sevk (isteğe bağlı)');
    await yaz('Tutar (KDV hariç) *', p.getByLabel(/^Tutar( \(KDV hariç\))? \*/), String(tutar));
    const ozet = await (await bekleGorunsun('KDV dahil tutar', p.getByText(/KDV dahil ₺/))).innerText();
    await yazmayiBekle('Satışı kaydet', this.sayfa, /\/finans\/belgeler\/ekle$/, () => tikla('Satışı kaydet', dugme(p, 'Satışı kaydet')));
    return tutarOku('KDV dahil tutar', /KDV dahil ₺([\d.,]+)/.exec(ozet)?.[1]);
  }
}
