import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { acilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';
import { R1 } from './satin-alma-siparis-degistir.veri.ts';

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
  await page.getByRole('button', { name: 'ORN Tedarik A teklifini düzenle' }).click();
  await expect(page.getByRole('region', { name: 'Teklif girişi' })).toBeVisible();
  // Kutuda yazılırken sayfa yenilenmez; kutudan çıkılıp sekmeye dönülünce talep sunucudan yeniden okunur.
  const gec = async (h: Hal) => {
    hal = h;
    const okuma = page.waitForResponse('**/api/satin-alma-acilis');
    await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); document.dispatchEvent(new Event('visibilitychange')); });
    await okuma;
  };
  return { gec, yazilan };
}

test.describe('5270 açık teklif girişi', () => {
  for (const [hal, ileti] of [['onayda', /^Onaylanmış kararın .* Düzenle ile/], ['siparis_verildi', /^Siparişi verilmiş talebin .* "Siparişi düzenle"/], ['iptal', /^İptal edilmiş talebin .* önce iptali geri alın/]] as const) {
    test(`${hal}: kaydetme kapanır, neden yazar, yazılanlar durur, Vazgeç kapatır`, async ({ page, ac }, bilgi) => {
      const { gec, yazilan } = await girisAc(page, ac);
      const cubuk = page.getByRole('region', { name: 'Teklif girişi' });
      const kutu = page.getByRole('textbox', { name: 'ORN-MIL-20: ORN Tedarik A birim fiyat' });
      await kutu.fill('600');
      await expect(cubuk.getByRole('button', { name: 'Teklifi kaydet' })).toBeEnabled();
      await gec(hal);
      await expect(cubuk.getByText(ileti)).toBeVisible();
      await expect(cubuk.getByRole('button', { name: 'Teklifi kaydet' })).toBeDisabled();
      await expect(kutu).toHaveValue('600');
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
      if (GORUNTU) await page.screenshot({ path: join(GORUNTU, `${bilgi.project.name}-${hal}.png`) });
      await cubuk.getByRole('button', { name: 'Vazgeç' }).click();
      await cubuk.getByRole('button', { name: 'Kaydetmeden kapat' }).click();
      await expect(cubuk).toHaveCount(0);
      expect(yazilan).toEqual([]);
    });
  }

  test('dokunulmamış girişte "Kademe ve alternatif" de kapanır; yazı %130 iken taşmaz', async ({ page, ac }) => {
    await yazi130(page);
    const { gec } = await girisAc(page, ac);
    const kademe = page.getByRole('button', { name: 'Kademe ve alternatif' });
    await expect(kademe).toBeEnabled();
    await gec('onayda');
    await expect(kademe).toBeDisabled();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
});
