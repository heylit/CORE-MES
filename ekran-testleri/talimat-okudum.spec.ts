import { expect, kartsizBaslatmaDurdurur, test } from './ortak.ts';
import type { Page } from '@playwright/test';

// 3968 a: "Talimat okundu" açık ve iş emrinde okunmamışsa Başlat talimatı tam sayfa açar; büyük "Okudum, anladım" onayı yazılmadan iş başlamaz.
// Paket, hazırlık, talimat ve onay cevabı tarayıcıda uydurulur (sentetik, ORN- veri). 360, 768 ve 1280'de onay düğmesi parmak boyunda ve ekranda,
// sayfa yatay taşmaz. Görüntü TMIV2_EKRAN_GORUNTU klasörüne yazılır.
const paket = {
  id: 'ekran-tok-1', no: 'ORN-UE-118', opType: 'cnc', st: {}, partNo: 'ORN-1', part: 'ORN deneme parça', rev: 'A', op: 'Op 20 · Torna',
  machine: 'ORN-TORNA-1', target: 25, cycle: 30, due: '2026-12-02', priority: 'normal', material: '', note: '', files: [], primary: null,
  plan: [], steps: [{ id: 's1', t: 'Bağla', d: '', r: true }], tmi: { emirId: 9902, isEmriId: 99020 },
  status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
};
const hazirlik = (durum: string) => ({
  maddeler: [{ madde: 'talimat-okundu', durum, muafTutulur: false, isEmriDuzeyi: true }],
  muafiyetler: [],
  isEmirleri: [{ isEmriId: 99020, opNo: 20, ad: 'Torna', bitti: false, maddeler: [{ madde: 'talimat-okundu', durum }] }],
});
const adim = (id: number, ad: string, aciklama: string, asama: string) => ({
  id, sira: id, ad, aciklama, asama, zorunlu: false, kontrol: null, tamam: false, tamamlayan: null, tamamlanma: null, kanit: null,
  gecenNot: null, buNot: null, talimat: null,
});
const adimlar = [
  adim(1, 'Aynayı temizle, yumuşak çene tak', 'ORN çene ölçüsü 60 mm; sıkma basıncı 18 bar.', 'on_hazirlik'),
  adim(2, 'Sıfır noktasını parça alnından al', 'Z0 alın yüzeyi; prob ile iki kez ölç.', 'hazirlik'),
  adim(3, 'İlk parçayı ölçüm odasına götür', 'Onay gelmeden seri başlamaz.', 'uretim'),
];
const tasma = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe('3968 talimat okudum onayı', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('Başlat talimatı tam sayfa açar; büyük onay ekrana sığar; onay yazılınca başlatma sürer', async ({ page, ac }, bilgi) => {
    let durum = 'eksik';
    const onaylar: unknown[] = [];
    await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: paket.id, surum: 1, govde: paket }] } }));
    await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
    await page.route('**/api/adimli-emirler/9902/hazirlik', (r) => r.fulfill({ json: hazirlik(durum) }));
    await page.route('**/api/uretim-emirleri/9902*', (r) => r.fulfill({ json: { adimlar } }));
    await page.route('**/api/uretim-emirleri/9902/talimat-okundu', (r) => { onaylar.push(r.request().postDataJSON()); durum = 'tamam'; return r.fulfill({ json: { isEmriId: 99020, surum: 3 } }); });
    await kartsizBaslatmaDurdurur(page);
    await ac('/uretim-terminali');
    await expect(page.getByText('Başlatılamaz · eksik: Talimat okundu', { exact: true }).first()).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: /^İşi Başlat/ }).first().click();
    // 5148: malzeme de sorulduğu için sorular tek sayfada; talimat bölümü aynı tam sayfayı açar.
    const sayfa = page.getByRole('dialog', { name: 'Başlamadan önce' });
    await sayfa.getByRole('region', { name: 'Talimat' }).getByRole('button', { name: 'Talimatı aç' }).click();
    const pencere = page.getByRole('dialog', { name: 'Talimat · ORN-UE-118' });
    await expect(pencere).toBeVisible();
    await expect(pencere.getByText('Aynayı temizle, yumuşak çene tak')).toBeVisible();
    await expect(pencere.getByText('İlk parçayı ölçüm odasına götür')).toBeVisible();
    const onay = pencere.getByRole('button', { name: /Okudum, anladım/ });
    await expect(onay).toBeVisible();
    const kutu = await onay.boundingBox();
    const en = page.viewportSize()?.width ?? 0;
    expect(kutu?.height ?? 0, 'onay düğmesi büyük').toBeGreaterThanOrEqual(56);
    expect((kutu?.x ?? 0) + (kutu?.width ?? 0), 'onay düğmesi ekrana sığar').toBeLessThanOrEqual(en);
    expect((await pencere.getByRole('button', { name: 'Geri' }).boundingBox())?.height ?? 0, 'Geri parmak boyunda').toBeGreaterThanOrEqual(44);
    expect(await tasma(page)).toBeLessThanOrEqual(0);
    const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
    if (klasor) await page.screenshot({ path: `${klasor}/talimat-okudum-${bilgi.project.name}.png` });
    await onay.click();
    await expect.poll(() => onaylar).toEqual([{ isEmriId: 99020 }]);
    await expect(pencere).toHaveCount(0);
    await expect(sayfa.getByRole('region', { name: 'Talimat' })).toContainText('tamam');
    await expect(sayfa.getByRole('region', { name: 'Malzeme' })).toContainText('bekliyor');
  });
});
