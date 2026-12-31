import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page, TestInfo } from '@playwright/test';
import { kmGirisKayitlariCevabi, kmUygunsuzlukEtiketleriCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { ADRES, ayrintilariAc, expect, tasmaOlc, test, yazi130 } from './ortak.ts';
import { tasmaOlc as darOlcu } from './tasma.ts';

// 5678: fason dönüşü kararları ve uygunsuzluk tablolarında satırın yazıcı simgesi her genişlikte görünür ve kendi etiketini açar. Etiketler sahte ve
// sentetiktir; hangi satırın etiketi olduğu sunucu testlerindedir.
test.use({ hesap: 'ornek.yonetici' });
const KLASOR = process.env['TMIV2_EKRAN_GORUNTU']?.trim() || undefined;
async function cek(page: Page, bilgi: TestInfo, buyuk: boolean, ad: string): Promise<void> {
  const proje = bilgi.project.name;
  if (KLASOR === undefined || (buyuk && proje !== 'g360')) return;
  const boy = page.viewportSize()!;
  for (const [olcu, h] of proje === 'g1280' ? [['1280x800', 800], ['1280x1000', 1000]] as const : [[`${proje.slice(1)}${buyuk ? '-130' : ''}`, boy.height]] as const) {
    await page.setViewportSize({ width: boy.width, height: h });
    await page.screenshot({ path: join(KLASOR, `${olcu}-${ad}.png`) });
    if (proje === 'g360') writeFileSync(join(KLASOR, `${olcu}-${ad}.tasma.json`), JSON.stringify(await darOlcu(page)));
  }
  await page.setViewportSize(boy);
}

const karar = { uretimEmriId: 7, emirNo: 'ORN-UE-0007', opNo: 30, miktar: '6.000', kisiAd: 'ORN Kaliteci', parcaNo: 'ORN-MM-0007', projeKodu: 'ORN.P2', musteriAdi: 'ORN Müşteri', firmaAdi: 'ORN Kaplama' };
const YAPILAN = kmGirisKayitlariCevabi.parse({
  kayitlar: [], sinirda: false, fason: [
    { ...karar, sonuc: 'red', zaman: '2026-12-29T09:00:00.000Z', etiket: { tur: 'kalite-durum', id: 44, ad: 'ORN-L-7 KAR' } }, { ...karar, sonuc: 'serbest', zaman: '2026-12-29T08:00:00.000Z', etiket: null },
  ],
});

for (const buyuk of [false, true]) {
  const son = buyuk ? ' (yazı %130)' : '';
  const simgeGorunur = async (page: Page, ad: string, adres: string) => {
    const simge = page.getByRole('link', { name: `${ad} etiketini bas` });
    await expect(simge).toHaveCount(1);
    await simge.scrollIntoViewIfNeeded();
    await expect(simge).toBeInViewport({ ratio: 1 });
    expect(await simge.getAttribute('href')).toBe(adres);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  };

  test(`Fason dönüşü kararları tablosunda parçası duran satırın yazıcı simgesi vardır${son}`, async ({ page, ac }, bilgi) => {
    if (buyuk) await yazi130(page);
    await page.route('**/api/kalite-merkezi/giris/kayitlar?*', (r) => r.fulfill({ json: YAPILAN }));
    await ac('/kalite-merkezi/giris-kontrolu');
    await page.getByRole('button', { name: /^Yapılan/ }).first().click();
    const tablo = page.getByRole('table', { name: 'Fason dönüşü kararları' });
    await expect(tablo.getByText('Red', { exact: true })).toBeVisible();
    if (page.viewportSize()!.width < 768) await ayrintilariAc(tablo);
    await simgeGorunur(page, 'ORN-L-7 KAR', '/etiket-merkezi?tur=kalite-durum&id=44');
    await cek(page, bilgi, buyuk, 'fason');
  });

  test(`Uygunsuzluklar tablosunda parçası duran satırın yazıcı simgesi vardır${son}`, async ({ page, ac }, bilgi) => {
    if (buyuk) await yazi130(page);
    const ek = randomUUID().slice(0, 8);
    for (const x of ['a', 'b']) {
      const govde = { no: `ORN-NCR-${ek}-${x}`, tarih: '2026-10-01', durum: 'Açık', mrb: 'Karar bekliyor', hataTipi: 'Boyutsal', ciddiyet: 'Majör', miktar: '4', parcaNo: `ORN-PARCA-${ek}`, parcaAdi: 'ORN gövde kapağı', tanim: 'ORN Çap 12,08 ölçüldü.' };
      const c = await page.request.post(`${ADRES}/api/kalite-merkezi/kayitlar/ncr/ncr-${ek}-${x}/yaz`, { headers: { 'istek-kimligi': randomUUID() }, data: { govde, surum: null } });
      expect(c.status(), await c.text()).toBe(200);
    }
    const cevap = kmUygunsuzlukEtiketleriCevabi.parse({ kayitlar: [{ kimlik: `ncr-${ek}-a`, etiketler: [{ tur: 'kalite-durum', id: 4, ad: 'ORN-L-4 KAR' }, { tur: 'kalite-durum', id: 5, ad: 'ORN-L-5 A-01' }] }] });
    await page.route('**/api/kalite-merkezi/uygunsuzluk-etiketleri', (r) => r.fulfill({ json: cevap }));
    await ac(`/kalite-merkezi/uygunsuzluklar?ara=${ek}`);
    await expect(page.getByText(`ORN-NCR-${ek}-b`).filter({ visible: true }).first()).toBeVisible();
    await simgeGorunur(page, 'ORN-L-4 KAR, ORN-L-5 A-01', '/etiket-merkezi?tur=kalite-durum&id=4,5');
    await cek(page, bilgi, buyuk, 'uygunsuzluk');
  });
}
