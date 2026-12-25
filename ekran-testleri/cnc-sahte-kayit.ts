import type { Page } from '@playwright/test';
import type { KayitlarCevabi } from '../paylasilan/sozlesme/cnc-kurulum.ts';

// CNC kurulum kaydı ortaktır ve seçili iş emri hesaba göredir: aynı hesapla paralel koşan test iş emrini değiştirince açık sayfanın
// yazması 409 alır, seçili tezgâh da değişir. Kaydı sınamayan test kendi kaydıyla açılır; sunucudaki kayıt okunmaz ve yazılmaz.
export async function sahteKayit(page: Page, kayitlar: KayitlarCevabi['kayitlar'] = []): Promise<void> {
  await page.route('**/api/cnc-kurulum/kayitlar', (r) => r.fulfill({ json: { kayitlar } }));
  await page.route('**/api/cnc-kurulum/kayitlar/yaz', (r) => r.fulfill({ json: { kayit: { ...r.request().postDataJSON() as object, surum: 1 }, baskasi: [] } }));
}
