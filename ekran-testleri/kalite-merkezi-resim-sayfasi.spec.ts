import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// Resim ve modeller (3907): ölçü önerileri paneli araç şeridinin altından açılır ve Parça çekmecesiyle aynı anda açık kalmaz; geniş ekranda
// çekmece düğmesinin adı görünür. Gruplar 4061 d ile resmin altındaki çalışma alanında sekmedir. Cevap sahte veridir: balonsuz resimde PDF metninden ölçü önerisi çıkar (yazılar ORN- değil, ölçü metnidir).
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 400]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>endobj 4 0 obj<</Length 120>>stream\nBT /F1 14 Tf 100 300 Td (20 \\261 0.1) Tj 200 0 Td (M8x1.25) Tj 0 -150 Td (R5) Tj -200 0 Td (45.5 \\261 0.05) Tj ET\nendstream endobj 5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n', 'latin1');
const RESIM = {
  id: 1, malzemeNo: 900001, tur: 'resim', merkezBelgeId: 11, ozet: 'a'.repeat(64), ad: 'ORN- gövde resmi', revizyon: 'C', aktif: true, surum: 1,
  eklendi: '2026-11-20T08:00:00.000Z', gruplarSurum: 1, balonlar: [], gruplar: [{ id: 5, ad: 'Çaplar', balonlar: [], operasyonlar: [] }],
};
const PARCA = { resimler: [RESIM], alinmamis: 0, operasyonlar: [{ operasyonId: 101, opNo: 10, ad: 'Torna ön işleme' }], numunePlanlari: [] };

async function sahte(page: Page): Promise<void> {
  // 4061 d: kontrol planı sekmesi açılışta açıktır, PFMEA bağını okur.
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001/pfmea', (r) => r.fulfill({ json: { pfmea: null, bagli: false } }));
  await page.route('**/api/kalite-merkezi/parca-kaynaklari*', (r) => r.fulfill({ json: { parcalar: [{ malzemeNo: 900001, kod: 'ORN-PRC-1042', ad: 'Deneme gövde flanşı', aktif: true }] } }));
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001', (r) => r.fulfill({ json: PARCA }));
  await page.route('**/api/kalite-merkezi/studyo/resimler/1/dosya*', (r) => r.fulfill({ body: PDF, contentType: 'application/pdf' }));
}

test.describe('yönetici', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('ölçü önerileri şeridin altında, Parça çekmecesiyle birlikte açık kalmaz; yatay taşma yok', async ({ page, ag, ac }, bilgi) => {
    await sahte(page);
    await ac('/kalite-merkezi/resimler?parca=900001');
    const oneri = page.getByRole('dialog', { name: 'Ölçü önerileri' });
    await expect(oneri).toBeVisible({ timeout: 20_000 });
    const serit = await page.locator('.tc-ay5-ust').boundingBox();
    const panel = await oneri.boundingBox();
    expect(serit && panel ? panel.y >= serit.y + serit.height : false, 'öneri paneli şeridin altından başlar').toBe(true);
    // "Daha fazla" önerinin altında kalmaz: tıklama menüyü açar.
    await page.getByRole('button', { name: 'Daha fazla' }).click();
    await expect(page.getByRole('menuitem', { name: 'CMM ölçüm planı' })).toBeVisible();
    await page.keyboard.press('Escape');
    // 4307 c: parça düğmesi sayfa şeridinde parça kodunu gösterir (üç genişlikte).
    await expect(page.getByRole('button', { name: 'Parça ve resimler', exact: true })).toContainText('ORN-');
    await page.getByRole('button', { name: 'Parça ve resimler', exact: true }).click();
    await expect(page.getByRole('complementary', { name: 'Parça ve resimler' })).toBeVisible();
    await expect(oneri).toHaveCount(0);
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: 'Parça ve resimler kapat' }).click();
    await expect(oneri).toBeVisible();
    // 4207 C, 4307 c: gruplar Tablo kipindeki çalışma alanında sekmedir; sekme resmin üstündeki tek sıradadır.
    await page.getByRole('tablist', { name: 'Çalışma alanı' }).getByRole('tab', { name: 'Gruplar', exact: true }).click();
    const alan = page.getByRole('region', { name: 'Çalışma alanı' });
    await expect(alan.getByRole('tabpanel', { name: 'Gruplar' }).getByLabel('Grup adı')).toHaveValue('Çaplar');
    expect(ag.hatalar).toEqual([]);
  });
});
