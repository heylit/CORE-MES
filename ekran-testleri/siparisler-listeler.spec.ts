import { randomUUID } from 'node:crypto';
import { request } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';
import { satisKaydiAc } from './satis-kayitlari.ts';
import { oturumDosyasi } from './yollar.ts';

// 3903-2: Satış siparişleri, Teklifler ve Satış RFQ listeleri malzeme kataloğu gibi veri ızgarasıdır: her genişlikte tablo
// kalır (telefonda yalnız Satış siparişleri karttır, 4867), ilk sütun yana kayarken yerinde durur, başlıkta sütun menüsü, süzgeç satırı ve kayıtlı görünüm
// vardır; sayfa yatay taşmaz. 360'ta ilk kayıt satırı ilk ekranda görünür (firma süzgeci sütun başlığındadır, 4424).
test.use({ hesap: 'ornek.yonetici' });

const LISTELER = [
  { yol: '/siparisler', tablo: 'Satış siparişleri', ilk: 'Sipariş' },
  { yol: '/siparisler/teklifler', tablo: 'Teklifler', ilk: 'Teklif' },
  { yol: '/siparisler/rfq', tablo: 'Satış RFQ', ilk: 'RFQ' },
] as const;

// RFQ listesi boş açılmasın: yöneticinin oturumuyla bir RFQ açılır (müşteri RFQ no sütunu dolu görünür).
test.beforeEach(async () => {
  const istek = await request.newContext({ baseURL: ADRES, storageState: oturumDosyasi('ornek.yonetici') });
  try {
    const firma = (await (await istek.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`)).json() as { firmalar: { id: number; tur: string }[] })
      .firmalar.find((f) => f.tur !== 'tedarikci');
    if (firma === undefined) return;
    const c = await istek.post(`${ADRES}/api/siparisler/rfq/ekle`, {
      headers: { 'istek-kimligi': randomUUID() },
      data: { firmaId: firma.id, musteriRfqNo: 'ORN-LISTE-1', konu: `Ekran testi liste ${randomUUID().slice(0, 8)}`, kalemler: [{ tanim: 'Ekran testi kalemi', miktar: '1' }] },
    });
    expect(c.status(), await c.text()).toBe(200);
  } finally {
    await istek.dispose();
  }
});

for (const l of LISTELER) {
  test(`${l.tablo}: ızgara tablo (telefonda sipariş kart), ilk sütun yerinde, süzgeç satırı açılır, sayfa taşmaz`, async ({ page, ag, ac }) => {
    // Örnek veride satış siparişi yoktur; telefon kartı kendi kaydıyla ölçülür.
    if (l.yol === '/siparisler') await satisKaydiAc(page, 'siparis');
    await ac(l.yol);
    const kap = page.locator('.tc-tablo-kap').filter({ has: page.getByRole('table', { name: l.tablo }) });
    // Kayıtlı görünüm şeridi görünüm yokken kapalı; "Tablo seçenekleri" menüsünün ilk öğesi açar (4424).
    const serit = page.getByRole('group', { name: `${l.tablo}: kayıtlı görünümler` });
    await expect(serit).toHaveCount(0);
    await page.getByTitle('Tablo seçenekleri').click();
    await page.getByRole('group', { name: 'Tablo seçenekleri' }).getByRole('button', { name: 'Görünümü kaydet' }).click();
    await expect(serit.getByRole('button', { name: 'Varsayılan' })).toHaveAttribute('aria-pressed', 'true');
    const satir = kap.locator('tbody tr[data-satir]').first();
    if (l.yol === '/siparisler' && page.viewportSize()!.width < 768) {
      await expect(satir).toBeVisible();
      await expect(kap).toHaveAttribute('data-kip', 'kart');
      expect(await kap.evaluate((el) => el.scrollWidth - el.clientWidth), 'kart yana kaymaz').toBeLessThanOrEqual(0);
    } else if (await satir.count() > 0 || l.yol === '/siparisler/rfq') {
      await expect(satir).toBeVisible();
      await expect(kap).toHaveAttribute('data-kaydir', '');
      await expect(kap).not.toHaveAttribute('data-kip', 'kart');
      const ilk = kap.locator(`thead tr:first-child th[aria-label="${l.ilk}"]`);
      await expect(ilk).toHaveClass(/tc-tablo-sabit-sol/);
      const once = (await ilk.boundingBox())?.x ?? -1;
      const kayar = await kap.evaluate((el) => { el.scrollLeft = 160; return el.scrollLeft; });
      // Kimlik ile son sütun dar ekrana birlikte sığmazsa Tablo data-sabit-akar koyar ve kimlik bilerek satırla akar; bu,
      // listedeki öteki kayıtların uzunluğuna bağlıdır (aynı koşuda başka testler RFQ ekler). Beklenen kayma kipten okunur.
      const akar = await kap.evaluate((el) => el.hasAttribute('data-sabit-akar'));
      // Akan kip yalnız telefonda beklenir; 768 ve üstünde kimlik sütunu her zaman yapışık kalır.
      if (page.viewportSize()!.width >= 768) expect(akar, `${l.ilk} sütunu 768 ve üstünde akmaz`).toBe(false);
      // Kalemi açan ok sütunu (4457) telefonda satırla akar (ortak acilir-satir.css); kimlik onun genişliği kadar kayıp yapışır.
      const okSutunu = kap.locator('thead th.tc-tablo-ac');
      const ok = page.viewportSize()!.width < 768 && await okSutunu.count() > 0 ? ((await okSutunu.first().boundingBox())?.width ?? 0) : 0;
      if (kayar > 0) {
        const kayma = once - ((await ilk.boundingBox())?.x ?? -999);
        expect(Math.abs(kayma - (akar ? kayar : Math.min(kayar, ok))), `${l.ilk} başlığı ${akar ? 'satırla akar' : 'yerinde'}`).toBeLessThanOrEqual(1);
      }
      await kap.evaluate((el) => { el.scrollLeft = 0; });
      await page.getByRole('button', { name: `${l.ilk} sütunu` }).click();
      await expect(page.getByRole('searchbox', { name: `${l.ilk} süzgeci` })).toBeFocused();
      await page.keyboard.press('Escape');
      if (l.yol === '/siparisler/rfq') await expect(kap.getByText('ORN-LISTE-1').first()).toBeVisible();
    }
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    if (await satir.count() > 0 && page.viewportSize()!.width <= 768) {
      await page.reload();
      await expect(satir).toBeVisible();
      expect((await satir.boundingBox())!.y, 'ilk kayıt ilk ekranda').toBeLessThan(page.viewportSize()!.height);
    }
    expect(ag.hatalar).toEqual([]);
  });
}
