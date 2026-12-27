import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 4877: majör ve kritik kararın kurul imzası. Cevaplar sahte ve sentetiktir; kimin imzalayabildiği ve kararın uygulanması sunucu testlerindedir
// (hatali-kurul).
const zaman = (saat: string) => `2026-12-24T${saat}:00.000Z`;
const imza = (kisi: string, saat: string) => ({ kisi, zaman: zaman(saat), aciklama: null, yerine: false });
const satir = (birim: string, hal: string, im: ReturnType<typeof imza> | null = null, onay = false) => ({ birim, onay, hal, imza: im });
const ORTAK = {
  hal: 'bekliyor', kip: 'uyar', opNo: 20, opAd: 'CNC tornalama', parcaNo: 'ORN-KVN-52', parcaAd: 'Deneme kovan', dosyalar: [], yazan: 'Deneme Kaliteci', geriCekebilir: false, kapanis: null, redKabulu: null,
  redBekliyor: false, redKabulEdebilir: false,
};
const MAJOR = {
  ...ORTAK, id: 1, hataliId: 31, emirNo: 'ORN-UE-0207', adet: 2, neden: 'Takım kırılması', lot: 'ORN-UL-0012-H', inceleme: 'Takım: uç kırığı Ø52 yüzeyi çizdi', karar: 'hurda', ciddiyet: 'Majör', gerekce: 'Ölçü 51,82; alt sınır 52,00', zaman: zaman('11:20'),
  satirlar: [satir('kalite', 'uygun', imza('Deneme Kaliteci', '11:20')), satir('uretim', 'bekliyor'), satir('kalite-yonetim', 'sirada', null, true)], hakkim: { birim: 'uretim', yerine: false },
};
// CAD/CAM'de yetkili kişi yok: sistem yöneticisi gerekçeyle onun yerine imzalar.
const KRITIK = {
  ...ORTAK, id: 2, hataliId: 32, emirNo: 'ORN-UE-0211', adet: 4, neden: 'Malzeme çatlağı', lot: 'ORN-UL-0019-H', inceleme: 'Malzeme: çatlak boydan boya', karar: 'red', ciddiyet: 'Kritik', gerekce: null, zaman: zaman('08:05'),
  satirlar: [
    satir('kalite', 'uygun', imza('Deneme Kaliteci', '08:05')), satir('uretim', 'uygun', imza('Deneme Üretim Müdürü', '08:40')), satir('satin-alma', 'uygun', imza('Deneme Satın Alma', '09:10')), satir('cam', 'yetkilisiz'),
    satir('kalite-yonetim', 'uygun', imza('Deneme Müdür', '10:30')), satir('genel-mudur', 'sirada', null, true),
  ],
  hakkim: { birim: 'cam', yerine: true },
};

async function kurulSahte(page: Page): Promise<Record<string, unknown>[]> {
  const yazilan: Record<string, unknown>[] = [];
  let kurullar = [MAJOR, KRITIK];
  const bos = (yol: string, json: object) => page.route(`**/api/kalite-merkezi/${yol}`, (r) => r.fulfill({ json }));
  await bos('olcum-isleri', { isler: [] });
  await bos('ilk-parca/bekleyenler', { emirler: [] });
  await bos('hatali/bekleyenler', { kayitlar: [] });
  await bos('giris/bekleyenler', { kayitlar: [], fason: [], kaynakta: [] });
  await page.route(/\/api\/kalite-merkezi\/kurullar(\?.*)?$/, (r) => r.fulfill({ json: { kurullar } }));
  await page.route(/\/api\/kalite-merkezi\/kurullar\/\d+$/, (r) => r.fulfill({ json: [MAJOR, KRITIK].find((k) => k.id === Number(r.request().url().split('/').at(-1)))! }));
  await page.route(/\/api\/kalite-merkezi\/kurullar\/\d+\/imza$/, (r) => {
    const id = Number(r.request().url().split('/').at(-2));
    const g = r.request().postDataJSON() as Record<string, unknown>;
    yazilan.push({ id, ...g });
    kurullar = kurullar.filter((k) => k.id !== id);
    return r.fulfill({ json: { hal: g.karar === 'ret' ? 'reddedildi' : 'bekliyor', uyari: null, telafiEmriId: null } });
  });
  return yazilan;
}

test.use({ hesap: 'ornek.yonetici' });

for (const buyuk of [false, true]) {
  const ek = buyuk ? ' (yazı %130)' : '';
  test(`Kurul imzası: listeden imzalanır, sıradaki kurul açılır; yerine imza gerekçe ister${ek}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    const yazilan = await kurulSahte(page);
    await ac('/kalite-merkezi');
    await page.getByRole('region', { name: 'Kalite işleri' }).getByRole('row').filter({ hasText: 'ORN-UE-0207' }).getByRole('button', { name: 'İmzala' }).click();

    const bir = page.getByRole('dialog', { name: 'Kurul imzası · ORN-UE-0207 · Op 20' });
    await expect(bir.getByText('Üretim olarak imzalarsınız; imza geri alınamaz.')).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
    // Hızlı çift dokunuş sıradaki kurula imza atmaz.
    await bir.getByRole('button', { name: 'Uygun', exact: true }).dblclick();

    const iki = page.getByRole('dialog', { name: 'Kurul imzası · ORN-UE-0211 · Op 20' });
    await expect(iki.getByText('ORN-UE-0207: Üretim imzası kaydedildi')).toBeVisible();
    await expect(iki.getByText('CAD/CAM yerine imzalıyorsunuz; gerekçe yazın.')).toBeInViewport({ ratio: 1 });
    await expect(iki.getByRole('button', { name: 'Uygun', exact: true })).toBeDisabled();
    await iki.getByLabel(/^Gerekçe/).fill('ORN birimde yetkili kişi yok');
    expect((await tasmaOlc(page)).belge).toBe(0);
    await iki.getByRole('button', { name: 'Uygun', exact: true }).click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(yazilan).toEqual([{ id: 1, birim: 'uretim', karar: 'onay', aciklama: null }, { id: 2, birim: 'cam', karar: 'onay', aciklama: 'ORN birimde yetkili kişi yok' }]);
  });

  test(`Kurul imzası: Uygun değil gerekçe alanını görünür yere getirir, gerekçesiz gönderilmez${ek}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    const yazilan = await kurulSahte(page);
    await ac('/kalite-merkezi');
    await page.getByRole('region', { name: 'Kalite işleri' }).getByRole('row').filter({ hasText: 'ORN-UE-0207' }).getByRole('button', { name: 'İmzala' }).click();
    const panel = page.getByRole('dialog', { name: 'Kurul imzası · ORN-UE-0207 · Op 20' });
    await panel.getByRole('button', { name: 'Uygun değil' }).click();
    const alan = panel.getByLabel(/^Gerekçe/);
    await expect(alan).toBeInViewport({ ratio: 1 });
    await expect(alan).toBeFocused();
    const reddet = panel.getByRole('button', { name: 'Uygun değil, geri gönder' });
    await expect(reddet).toBeDisabled();
    await alan.fill('ORN ölçü yeniden bakılsın');
    expect((await tasmaOlc(page)).belge).toBe(0);
    await reddet.click();
    await expect(page.getByText(/ORN-UE-0207: karar kaliteye geri döndü/)).toBeVisible();
    expect(yazilan).toEqual([{ id: 1, birim: 'uretim', karar: 'ret', aciklama: 'ORN ölçü yeniden bakılsın' }]);
  });

  test(`Kurul imzası: Onaylar sayfasındaki adresten açılır${ek}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    await kurulSahte(page);
    await ac('/onaylar?kurul=1');
    const panel = page.getByRole('dialog', { name: 'Kurul imzası · ORN-UE-0207 · Op 20' });
    await expect(panel.getByRole('button', { name: 'Uygun', exact: true })).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
  });
}
