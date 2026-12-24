import { expect, test } from './ortak.ts';

// 4515 (kullanıcı 15.12 20:11Z, karar a): Talepler başlığında "Logo'da ara" ve ayrı "Logo'dan al" yok; Logo talepleri senkronla gelir,
// eksiği olan talep listede bekler, senkron öncesi talep kendi süzgecindedir (logo-eksik-talep.test.tsx). Eski alma panelinin kuralları istemci
// testinde (talep-logodan-al.test.tsx) kalır.
test.use({ hesap: 'ornek.yonetici' });

test('Talepler başlığında Logo durumu ve yenile tek kutu; "Logo\'da ara" ve "Logo\'dan al" yok, eski adres listeye döner (4291, 4515)', async ({ page, ac }) => {
  await page.route('**/api/logo/belge-arama-durumu', (r) => r.fulfill({ json: { acik: true, neden: null } }));
  await ac('/satin-alma/talepler');
  await expect(page.getByRole('group', { name: 'Logo senkronu ve yenile' })).toBeVisible({ timeout: 25_000 });
  await expect(page.getByRole('button', { name: 'Logo\'da ara' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Logo\'dan al' })).toHaveCount(0);
  await ac('/satin-alma/talepler/logodan-al');
  await expect(page).toHaveURL(/\/satin-alma\/talepler$/);
});
