import type { CizimSeciciCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';
import { hizmetVerisi } from './satin-alma-hizmet-5123.veri.ts';

// 5128: talep açarken çizim önerisi. Kalemler başlığındaki düğme öneri sayısını yazar ve Çizim bölümüne götürür; ORN- sentetik veri, yazma gitmez.
const ONERILER = {
  oneriler: [{ belgeId: 3, revizyonId: 31, ad: 'ORN bağlantı flanşı', revKodu: 'B', pdf: true, malzemeNo: 9, kullanim: null, emirNo: null },
    { belgeId: 4, revizyonId: 41, ad: 'ORN pompa gövdesi', revKodu: 'A', pdf: true, malzemeNo: 20, kullanim: null, emirNo: 'ORN-UE-0031' }],
  projeCizimleri: [{ dosyaId: 9, surumSirasi: 2, ad: 'ORN-pompa-montaj.pdf', klasorYolu: ['Çizim ve model'], projeKodu: 'ORN-PRJ-01', dar: true }],
  bulunan: [],
} satisfies CizimSeciciCevabi;
test.use({ hesap: 'ornek.satinalma' });

test('5128 talep açarken çizim: öneri sayısı kalemlerin başında, düğme bölüme götürür, tek dokunuşla eklenir', async ({ page, ac }) => {
  const sorgular: string[] = [];
  await hizmetVerisi(page);
  await page.route('**/api/satin-alma-cizim-secici/cizimler?*', (r) => { sorgular.push(new URL(r.request().url()).search); return r.fulfill({ json: ONERILER }); });
  await ac('/satin-alma/talepler');
  await page.getByRole('button', { name: 'Talebe çevir' }).first().click();
  await page.getByRole('button', { name: '3 çizim önerisi' }).click();
  // İşlenecek parça ve üretim emri sorguda: hizmet kartı daha seçilmedi.
  expect(sorgular[0]).toBe('?malzeme=9&emir=31');
  const oneriler = page.getByRole('group', { name: 'Önerilen çizimler' });
  await expect(oneriler).toBeInViewport();
  for (const m of ['Rev B · Malzeme kartı', 'Rev A · ORN-UE-0031 parçası', 'Sürüm 2 · Proje ORN-PRJ-01', 'Talebi gören herkes görür']) await expect(oneriler.getByText(m)).toBeVisible();
  await oneriler.getByRole('button', { name: 'ORN bağlantı flanşı: ekle' }).click();
  await expect(page.getByRole('button', { name: '1 çizim eklendi · 2 çizim önerisi' })).toBeAttached();
  await expect(page.getByRole('button', { name: 'ORN bağlantı flanşı.pdf: kaldır' })).toBeVisible();
  // Düğme çubuğu pencerenin dibine oturur; altından formun devamı görünmez.
  const alt = (e: Element) => Math.round(e.getBoundingClientRect().bottom);
  expect(await page.getByRole('dialog').locator('.tc-feylem').evaluate(alt)).toBeGreaterThanOrEqual(await page.getByRole('dialog').locator('.tc-pencere-govde').evaluate(alt) - 1);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});
