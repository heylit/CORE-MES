import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { acilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';
import { R1 } from './satin-alma-siparis-degistir.veri.ts';
import { kalemFormu, karsilastirmaAcik, tedarikciIslemi, teklifKutusu } from './teklif-ekrani.ts';

// 5270: teklif girişi açıkken talep başka yerde onaylanır, siparişe döner ya da iptal edilirse giriş kaydedilmez, nedenini söyler ve
// yazılanlar durur. Talep sentetiktir (ORN-); açılış cevabı taklittir, yazma uçları yakalanır.
test.use({ hesap: 'ornek.yonetici' });
const ID = R1['id'] as string;
const GORUNTU = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
type Hal = 'degerlendirme' | 'onayda' | 'siparis_verildi' | 'iptal';

const acilis = (durum: Hal) => {
  const karar = R1['karar'] as Record<string, unknown>;
  const talep = {
    ...R1, durum, surum: durum === 'degerlendirme' ? 6 : 8, iptalNedeni: durum === 'iptal' ? 'ORN' : '',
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

async function girisAc(page: Page, ac: (yol: string) => Promise<void>): Promise<{ gec: (h: Hal) => Promise<void>; yazilan: string[] }> {
  let hal: Hal = 'degerlendirme';
  const yazilan: string[] = [];
  await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis(hal) }));
  await page.route(`**/api/satin-alma-talepleri/${ID}/**`, (r) => {
    if (r.request().method() === 'GET') return r.fulfill({ json: { siparisler: [], cizimler: [], kaldirilanlar: [] } });
    yazilan.push(r.request().url());
    return r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'Deneme' } });
  });
  await ac(`/satin-alma/talepler?talep=${ID}&bolum=quotes`);
  await karsilastirmaAcik(page);
  // Kutuda yazılırken sayfa yenilenmez; kutudan çıkılıp sekmeye dönülünce talep sunucudan yeniden okunur.
  const gec = async (h: Hal) => {
    hal = h;
    const okuma = page.waitForResponse('**/api/satin-alma-acilis');
    await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); document.dispatchEvent(new Event('visibilitychange')); });
    await okuma;
  };
  return { gec, yazilan };
}

const HALLER = [['onayda', /^Onaylanmış kararın .* Düzenle ile/], ['siparis_verildi', /^Siparişi verilmiş talebin .* "Siparişi düzenle"/], ['iptal', /^İptal edilmiş talebin .* önce iptali geri alın/]] as const;

test.describe('5270 açık teklif girişi', () => {
  for (const [hal, ileti] of HALLER) {
    test(`${hal}: açık kalem formunda ve koşullar penceresinde kaydetme kapanır, neden yazar, yazılanlar durur`, async ({ page, ac }, bilgi) => {
      const { gec, yazilan } = await girisAc(page, ac);
      await teklifKutusu(page, 'ORN-MIL-20', 'ORN Tedarik A').click();
      const form = kalemFormu(page, 'ORN-MIL-20', 'ORN Tedarik A');
      await form.getByRole('textbox', { name: /^Birim fiyat/ }).fill('600');
      await gec(hal);
      await expect(form.getByText(ileti)).toBeVisible();
      await expect(form.getByRole('button', { name: /^Kaydet/ })).toHaveCount(0);
      await expect(form.getByRole('textbox', { name: /^Birim fiyat/ })).toHaveValue('600');
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
      if (GORUNTU) await page.screenshot({ path: join(GORUNTU, `${bilgi.project.name}-${hal}.png`) });

      await gec('degerlendirme');
      await expect(form.getByRole('button', { name: 'Kaydet', exact: true })).toBeEnabled();
      expect(yazilan).toEqual([]);
    });

    test(`${hal}: açık koşullar penceresi yazı %130 iken de taşmaz, yazılan durur`, async ({ page, ac }) => {
      await yazi130(page);
      const { gec, yazilan } = await girisAc(page, ac);
      await tedarikciIslemi(page, 'ORN Tedarik A', 'Teklif koşulları');
      const p = page.getByRole('dialog', { name: 'ORN Tedarik A: teklif koşulları' });
      await p.getByRole('textbox', { name: 'Avans %' }).fill('45');
      await gec(hal);
      await expect(p.getByText(ileti)).toBeVisible();
      await expect(p.getByRole('button', { name: 'Kaydet', exact: true })).toBeDisabled();
      await expect(p.getByRole('textbox', { name: 'Avans %' })).toHaveValue('45');
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
      expect(yazilan).toEqual([]);
    });

    test(`${hal}: açık toplu girişte kaydetme kapanır, yazılan hücre durur, Vazgeç sorar`, async ({ page, ac }) => {
      test.skip(page.viewportSize()!.width < 600, 'Toplu giriş telefonda yok');
      const { gec, yazilan } = await girisAc(page, ac);
      await page.getByRole('button', { name: 'Toplu giriş' }).click();
      const hucre = page.getByRole('grid', { name: 'Toplu teklif girişi' }).locator('td[data-r="1"][data-c="3"]');
      await hucre.click();
      await page.keyboard.type('600');
      await page.keyboard.press('Enter');
      await gec(hal);
      await expect(page.getByText(ileti)).toBeVisible();
      await expect(hucre).toContainText('600');
      await expect(page.getByRole('button', { name: /^Kaydet \(/ })).toBeDisabled();
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
      await page.getByRole('button', { name: 'Vazgeç' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Kaydetmeden çık' }).click();
      await karsilastirmaAcik(page);
      expect(yazilan).toEqual([]);
    });
  }
});
