import { expect, test } from './ortak.ts';

// Liste telefonda karta dönünce araç satırına Süzgeç düğmesi geliyor; sekme şeridi daralıp kaydırma okları sekmelerin üstünü örtüyordu.
const SEKMELER = [['Taslak', 'taslak'], ['Onaylı', 'onayli'], ['Tamamlandı', 'kapandi'], ['İptal', 'iptal'], ['Fazla olanlar', 'fazla']] as const;

for (const [ad, genislik, yazi] of [['360', 360, 100], ['%130 yakınlaştırma', 277, 100], ['%130 yazı', 360, 130]] as const) {
  test(`satış siparişleri: her durum sekmesine basılır (${ad})`, async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g360', 'telefon düzeni');
    await page.setViewportSize({ width: genislik, height: 780 });
    await ac('/siparisler');
    await page.addStyleTag({ content: `html { font-size: ${String(yazi)}%; }` });
    const serit = page.getByRole('tablist', { name: 'Sipariş durumu' });
    await expect(page.getByRole('button', { name: 'Süzgeç' })).toBeVisible();
    for (const [baslik, durum] of SEKMELER) {
      const sekme = serit.getByRole('tab', { name: baslik, exact: true });
      // Dokunuşu okun ya da komşu sekmenin almadığını Playwright denetler: örtülü sekmede tıklama zaman aşımına düşer.
      await sekme.click({ timeout: 5_000 });
      await expect(sekme).toHaveAttribute('aria-selected', 'true');
      await expect(page).toHaveURL(new RegExp(`durum=${durum}`));
    }
  });
}
