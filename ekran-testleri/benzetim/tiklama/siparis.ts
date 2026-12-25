import type { Page } from '@playwright/test';
import { EskimisSenaryo, bekleGorunsun, dugme, sayfaAc, tikla, tutarOku, yaz, yazmayiBekle } from './ekran.ts';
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
    await this.listedenSec('Kalem 1 malzeme kodu *', a.malzemeKod);
    await yaz('Kalem 1 miktar', this.sayfa.getByLabel(/^Kalem 1 miktar/), String(a.adet));
    await yaz('Kalem 1 birim fiyat', this.sayfa.getByLabel('Kalem 1 birim fiyat'), String(a.fiyat));
    return kimlik(await yazmayiBekle('Taslak aç', this.sayfa, /\/siparisler\/ekle$/, () => tikla('Taslak aç', dugme(this.sayfa, 'Taslak aç'))), 'Taslak aç');
  }

  async onayla(siparisId: number): Promise<void> {
    await sayfaAc(this.sayfa, `/siparisler/${String(siparisId)}`);
    await tikla('Onayla', dugme(this.sayfa, 'Onayla'), 30_000);
    const p = await bekleGorunsun('Siparişi onayla penceresi', this.sayfa.getByRole('dialog', { name: 'Siparişi onayla' }));
    await yazmayiBekle('Onayla', this.sayfa, /\/siparisler\/\d+\/onayla$/, () => tikla('Onayla ve emri aç', dugme(p, /^Onayla/)));
  }

  async sayfasiniAc(siparisId: number): Promise<void> { await sayfaAc(this.sayfa, `/siparisler/${String(siparisId)}`); }

  // Tek kalemli siparişin ekrandaki sevk durumu ve KDV dahil tutarı. Sevk sayıları sayfadan sonra gelir; gelene dek çizgidir ve null okunur.
  async durum(): Promise<{ sevkEdilen: number | null; kalan: number | null; tutar: number; fatura: string }> {
    const tablo = await bekleGorunsun('Sipariş kalemleri', this.sayfa.locator('table').filter({ has: this.sayfa.getByRole('columnheader', { name: /^Sevk edilen/ }) }), 30_000);
    const hucreler = await tablo.evaluate((t) => {
      const basliklar = [...t.querySelectorAll('thead th')].map((h) => (h.textContent ?? '').trim());
      const ilk = t.querySelector('tbody tr');
      return ['Sevk edilen', 'Kalan'].map((ad) => ilk?.children[basliklar.findIndex((b) => b.startsWith(ad))]?.textContent?.trim() ?? '');
    });
    const [sevkEdilen = null, kalan = null] = hucreler.map((h) => {
      const n = /^-?[\d.]+/.exec(h)?.[0];
      return n === undefined ? null : Number(n.replace(/\./g, ''));
    });
    // Büyük harf ayırt edilir: "Teslimat ve fatura tamam" kapanış önerisi akıştaki "Fatura Tamam" ile karışmaz.
    const metin = (await this.sayfa.locator('main').innerText()).replace(/\s+/g, ' ');
    return {
      sevkEdilen, kalan,
      tutar: tutarOku('Genel toplam', /Genel toplam ([\d.,]+)/.exec(metin)?.[1]), fatura: /Fatura (Tamam|Kesilmedi|\d+ \/ \d+)/.exec(metin)?.[1] ?? 'okunamadı',
    };
  }
}
