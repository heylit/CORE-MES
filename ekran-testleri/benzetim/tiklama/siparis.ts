import type { Page } from '@playwright/test';
import { EskimisSenaryo, bekleGorunsun, dugme, sayfaAc, tikla, yaz, yazmayiBekle } from './ekran.ts';
import { alan } from '../senaryolar/uretim.ts';

const kimlik = (g: unknown, ne: string): number => {
  const id = alan(g, 'id');
  if (typeof id !== 'number') throw new EskimisSenaryo(`"${ne}" cevabında kayıt kimliği yok`);
  return id;
};

// Satış siparişi: satış açar, müdür onaylar. Onay üretim emrini de açar.
export class Siparis {
  readonly sayfa: Page;
  constructor(sayfa: Page) { this.sayfa = sayfa; }

  private async listedenSec(ad: string, metin: string): Promise<void> {
    await yaz(ad, this.sayfa.getByLabel(ad), metin);
    await tikla(`${ad}: ${metin}`, this.sayfa.getByRole('option').filter({ hasText: metin }));
  }

  async ac(a: { firmaAd: string; malzemeKod: string; adet: number; fiyat: number; termin: string }): Promise<number> {
    await sayfaAc(this.sayfa, '/siparisler?yeni=1');
    await bekleGorunsun('Yeni satış siparişi', this.sayfa.getByLabel('Müşteri *'), 30_000);
    await this.listedenSec('Müşteri *', a.firmaAd);
    await yaz('Termin *', this.sayfa.getByLabel('Termin *'), a.termin);
    await this.listedenSec('Kalem 1 malzeme kartı *', a.malzemeKod);
    await yaz('Kalem 1 miktar *', this.sayfa.getByLabel('Kalem 1 miktar *'), String(a.adet));
    await yaz('Kalem 1 birim fiyat', this.sayfa.getByLabel('Kalem 1 birim fiyat'), String(a.fiyat));
    return kimlik(await yazmayiBekle('Taslak aç', this.sayfa, /\/siparisler\/ekle$/, () => tikla('Taslak aç', dugme(this.sayfa, 'Taslak aç'))), 'Taslak aç');
  }

  async onayla(siparisId: number): Promise<void> {
    await sayfaAc(this.sayfa, `/siparisler/${String(siparisId)}`);
    await tikla('Onayla', dugme(this.sayfa, 'Onayla'), 30_000);
    const p = await bekleGorunsun('Siparişi onayla penceresi', this.sayfa.getByRole('dialog', { name: 'Siparişi onayla' }));
    await yazmayiBekle('Onayla', this.sayfa, /\/siparisler\/\d+\/onayla$/, () => tikla('Onayla ve emri aç', dugme(p, /^Onayla/)));
  }
}
