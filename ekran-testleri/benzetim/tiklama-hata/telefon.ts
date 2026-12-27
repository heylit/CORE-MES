import type { Page } from '@playwright/test';
import { EskimisSenaryo, bekleGorunsun, dugme, sayfaAc, tikla, varsaTikla, yazmayiBekle } from '../tiklama/ekran.ts';

const SAYIM = /\/api\/arkon\/kayitlar\/counts\/ekle$/;
const OLAY = /\/api\/arkon\/kayitlar\/events\/ekle$/;

export const TELEFON = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } as const;

// Telefonda terminalin düzeni ayrıdır: işler sekmede, düğmeler altta; Durdur dokunuşladır ve neden sorar.
export class TelefonTerminali {
  readonly sayfa: Page;
  constructor(sayfa: Page) { this.sayfa = sayfa; }

  async ac(): Promise<void> {
    await sayfaAc(this.sayfa, '/uretim-terminali');
    await bekleGorunsun('İyi parça sayacı', this.sayfa.locator('.tc-ie-sayi > b'), 30_000);
    await varsaTikla(this.sayfa.getByRole('button', { name: /^(Başlayalım|Şimdi değil)$/ }), 1_000);
  }

  async iyi(): Promise<number> {
    const metin = await (await bekleGorunsun('İyi parça sayacı', this.sayfa.locator('.tc-ie-sayi > b'))).innerText();
    const m = /-?[\d.]+/.exec(metin)?.[0];
    if (m === undefined) throw new EskimisSenaryo(`İyi parça sayacı okunamadı: ${metin.slice(0, 80)}`);
    return Number(m.replace(/\./g, ''));
  }

  async isler(): Promise<void> {
    await tikla('Sıradaki sekmesi', this.sayfa.getByRole('navigation', { name: 'Terminal görünümleri' }).getByRole('button', { name: /^(Sıradaki|İşler)/ }));
  }

  async iseGec(emirNo: string): Promise<void> {
    await this.isler();
    await tikla(emirNo, this.sayfa.locator('.tc-ay1-is').filter({ hasText: emirNo }));
    // Dokunulan iş zaten ekrandaysa önizleme açılmaz.
    if (await varsaTikla(dugme(this.sayfa, 'Bu işe geç'))) await varsaTikla(dugme(this.sayfa, 'Devam etsin, geç'));
  }

  async iyiArti(): Promise<void> {
    await yazmayiBekle('Telefonda İyi +1', this.sayfa, SAYIM, () => tikla('İyi +1', dugme(this.sayfa, /^İyi( parça)? \+1/)));
  }

  async durdur(): Promise<void> {
    await yazmayiBekle('Telefonda Durdur', this.sayfa, OLAY, async () => {
      await tikla('Durdur', dugme(this.sayfa, /^Durdur/));
      const p = await bekleGorunsun('Neden durdu penceresi', this.sayfa.getByRole('dialog', { name: 'Neden durdu?' }));
      // Telefonda sık neden yoksa sayfa gruplarla açılır; nedenler grubun içindedir.
      const neden = p.locator('.tc-dn-karo');
      if (await neden.count() === 0) await tikla('Neden grubu', p.locator('.tc-dn-grup-tusu'));
      await tikla('Duruş nedeni', neden);
    });
  }
}
