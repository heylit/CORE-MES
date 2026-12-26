import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page, TestInfo } from '@playwright/test';
import { acilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';
import { R1 } from './satin-alma-siparis-degistir.veri.ts';

// 5259: teklifin diğer masrafı iki kutudur (tedarikçiye 50, başkasına 120; mal 120 TRY). Karşılaştırma toplamı 290, siparişinki 170'tir.
// Talep sentetiktir (ORN-); açılış cevabı taklittir, yazma uçları yakalanır.
test.use({ hesap: 'ornek.yonetici' });
const ID = R1['id'] as string;
const GORUNTU = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
type Hal = 'degerlendirme' | 'onayda' | 'siparis_verildi';

const acilis = (durum: Hal, masraf: Record<string, unknown>) => {
  const karar = R1['karar'] as Record<string, unknown>, [a, ...oteki] = R1['teklifler'] as (Record<string, unknown> & { fiyatlar: Record<string, unknown>[] })[];
  const fiyatlar = a!.fiyatlar.map((f, i) => ({ ...f, birimFiyat: i === 0 ? '10' : '5' }));
  const talep = {
    ...R1, durum, teklifler: [{ ...a, fiyatlar, ...masraf }, ...oteki],
    ...(durum === 'degerlendirme' ? { karar: null, onaylar: [] } : { karar: durum === 'siparis_verildi' ? karar : { ...karar, siparisler: [] } }),
  };
  const firma = (id: number, ad: string) => ({ id, ad, vergiNo: '', eposta: '', telefon: '' });
  return acilisCevabi.parse({
    kullanici: { id: 3, ad: 'Deneme Yönetici' }, talepler: [talep], tedarikciler: [], firmaKartlari: [firma(1, 'ORN Tedarik A'), firma(2, 'ORN Tedarik B')], katalog: [],
    ayarlar: {
      sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10', kurTarihi: null,
      kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
    },
  });
};
const AYRI = { digerMasraf: '50', baskaMasraf: '120' }, ESKI = { digerMasraf: '170', baskaMasraf: null };

interface Kayit { teklifler: { firmaId: number; digerMasraf: string; baskaMasraf: string | null }[] }
async function hazirla(page: Page, durum: Hal, masraf: Record<string, unknown>): Promise<Kayit[]> {
  const yazilan: Kayit[] = [];
  await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis(durum, masraf) }));
  await page.route(`**/api/satin-alma-talepleri/${ID}/**`, (r) => {
    if (r.request().method() === 'GET') return r.fulfill({ json: { siparisler: [], cizimler: [], kaldirilanlar: [], kalemler: [], ekler: [] } });
    yazilan.push(r.request().postDataJSON() as Kayit);
    return r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'Deneme' } });
  });
  return yazilan;
}
async function tasmasiz(page: Page, bilgi: TestInfo, ad: string): Promise<void> {
  const t = await tasmaOlc(page);
  expect(t.belge).toBeLessThanOrEqual(0);
  if (!GORUNTU) return;
  const { width, height } = page.viewportSize()!;
  for (const h of width === 1280 ? [800, 1000] : [height]) {
    await page.setViewportSize({ width, height: h });
    const kok = join(GORUNTU, `${width === 1280 ? `1280x${h}` : width}${bilgi.title.includes('%130') ? '-130' : ''}-${ad}`);
    await page.screenshot({ path: `${kok}.png` });
    if (width < 1280) writeFileSync(`${kok}.tasma.json`, JSON.stringify(t));
  }
  await page.setViewportSize({ width, height });
}

for (const buyuk of [false, true]) {
  test.describe(buyuk ? '5259 iki masraf, yazı %130' : '5259 iki masraf', () => {
    const ek = buyuk ? ' (yazı %130)' : '';
    test.beforeEach(async ({ page }) => {
      test.skip(buyuk && page.viewportSize()!.width !== 360, 'Büyük yazı en dar ekranda sınanır');
      if (buyuk) await yazi130(page);
    });

    test(`teklif girişinde iki kutu ayrı yazılır, para birimi yanlarındadır${ek}`, async ({ page, ac }, bilgi) => {
      const yazilan = await hazirla(page, 'degerlendirme', ESKI);
      await ac(`/satin-alma/talepler?talep=${ID}&bolum=quotes`);
      await page.getByRole('button', { name: 'ORN Tedarik A teklifini düzenle' }).click();
      await page.getByRole('button', { name: /^Diğer ayrıntılar/ }).click();
      const tedarikciye = page.getByRole('textbox', { name: 'ORN Tedarik A: Tedarikçiye ödenen masraf' });
      const baskasina = page.getByRole('textbox', { name: 'ORN Tedarik A: Başkasına ödenen masraf' });
      await expect(tedarikciye).toHaveValue('170');
      await expect(baskasina).toHaveValue('');
      await tedarikciye.fill('50');
      await baskasina.fill('120');
      await baskasina.evaluate((e) => { e.scrollIntoView({ block: 'center' }); });
      await tasmasiz(page, bilgi, 'teklif-girisi');
      await page.getByRole('region', { name: 'Teklif girişi' }).getByRole('button', { name: 'Teklifi kaydet' }).click();
      await expect.poll(() => yazilan[0]?.teklifler.find((t) => t.firmaId === 1)).toMatchObject(AYRI);
    });

    test(`tek teklif formunda iki kutu yan yana, dar ekranda alt alta${ek}`, async ({ page, ac }, bilgi) => {
      await hazirla(page, 'degerlendirme', AYRI);
      await ac(`/satin-alma/talepler?talep=${ID}&bolum=quotes`);
      await page.getByRole('button', { name: 'ORN Tedarik A teklifini düzenle' }).click();
      await page.getByRole('button', { name: 'Kademe ve alternatif' }).click();
      const [t, b] = [page.getByLabel(/^Tedarikçiye ödenen masraf/), page.getByLabel(/^Başkasına ödenen masraf/)];
      await expect(t).toHaveValue('50');
      await expect(b).toHaveValue('120');
      await b.scrollIntoViewIfNeeded();
      const [tk, bk] = [(await t.boundingBox())!, (await b.boundingBox())!];
      expect(tk.x + tk.width <= bk.x || tk.y + tk.height <= bk.y).toBe(true);
      await tasmasiz(page, bilgi, 'tek-teklif');
    });

    test(`sipariş penceresi yalnız tedarikçiye ödeneni toplar${ek}`, async ({ page, ac }, bilgi) => {
      await hazirla(page, 'onayda', AYRI);
      await ac(`/satin-alma/siparisler?talep=${ID}&bolum=order`);
      const p = page.getByRole('dialog', { name: /^Satın alma siparişi/ });
      const masraf = p.locator('dt', { hasText: /^Diğer masraf$/ });
      await expect(masraf.locator('+ dd')).toContainText('50');
      // KDV %20 ile 204; onay tutarı bütün maliyettir, 290.
      await expect(p.locator('.sa-sv-genel').last()).toContainText('204');
      await expect(p.locator('.sa-sv-ozet')).toContainText(/290.*290.*başkasına ödenen masraf dahil/);
      await masraf.scrollIntoViewIfNeeded();
      await tasmasiz(page, bilgi, 'siparis-ver');
    });

    test(`onay formunda avans ve vadeli yalnız tedarikçiye ödenenden${ek}`, async ({ page, ac }, bilgi) => {
      await hazirla(page, 'degerlendirme', { ...AYRI, avansYuzdesi: '30' });
      await ac(`/satin-alma/talepler?talep=${ID}&bolum=quotes`);
      for (const kalem of ['ORN-MIL-20', 'ORN-PUL-8']) await page.getByRole('button', { name: `${kalem}: ORN Tedarik A teklifini seç` }).click();
      const plan = page.locator('.doc-onay-formu .ekf-sec td').last();
      await expect(async () => {
        await page.getByRole('button', { name: 'Onay formu', exact: true }).click();
        await expect(plan).toBeVisible({ timeout: 2000 });
      }).toPass();
      // Karar 290; tedarikçiye ödenen 170'in %30'u 51.
      await expect(plan).toContainText(/avans 51 .*vadeli 119 .*başkasına ödenen 120 /);
      await expect(page.getByText('Onay formu için önce karar verin.')).toHaveCount(0);
      await plan.scrollIntoViewIfNeeded();
      await tasmasiz(page, bilgi, 'onay-formu');
    });

    test(`hesap dökümünde masraf kime ödendiğine göre iki satırdır${ek}`, async ({ page, ac }, bilgi) => {
      test.skip(page.viewportSize()!.width === 360, 'Dar listede "Hesabı göster" düğmesi yoktur');
      await hazirla(page, 'degerlendirme', { ...AYRI, avansYuzdesi: '30' });
      await ac(`/satin-alma/talepler?talep=${ID}&bolum=quotes`);
      await page.getByText('Ayrıntılı karşılaştırma ve kalem bölme').click();
      await page.locator(`[data-act="calc"][data-qid="${(R1['teklifler'] as { id: string }[])[0]!.id}"]:visible`).click();
      const satir = page.locator('table.calc tr', { hasText: /^\s*Başkasına ödenen masraf/ });
      await expect(satir).toContainText('120');
      await satir.scrollIntoViewIfNeeded();
      await tasmasiz(page, bilgi, 'hesap-dokumu');
    });
  });
}
