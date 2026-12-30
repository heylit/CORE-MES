import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test, YAZI_130 } from './ortak.ts';

// 5365: uygunsuzluğun baştan sona işi tek listede ve tek pencerededir. Kayıtlar ORN- adlıdır, API'den açılır.
test.use({ hesap: 'ornek.yonetici' });

async function kur(page: Page): Promise<string> {
  const ek = randomUUID().slice(0, 8);
  const yaz = async (kol: string, kimlik: string, govde: object) => {
    const c = await page.request.post(`${ADRES}/api/kalite-merkezi/kayitlar/${kol}/${kimlik}/${kol === 'vir' ? 'onayla' : 'yaz'}`, { headers: { 'istek-kimligi': randomUUID() }, data: { govde, surum: null } });
    expect(c.status(), `${kol}: ${await c.text()}`).toBe(200);
  };
  const ortak = { tarih: '2026-10-01', parcaNo: `ORN-PARCA-${ek}`, parcaAdi: 'ORN uzun adlı gövde kapağı montaj parçası' };
  await yaz('ncr', `ncr-${ek}`, {
    ...ortak, no: `ORN-NCR-${ek}`, durum: 'DÖF açıldı', mrb: 'Karar bekliyor', hataTipi: 'Boyutsal', kaynak: 'Müşteri şikâyeti', ciddiyet: 'Majör', miktar: '12', sorumlu: 'ORN Sorumlu Kişi',
    tanim: 'ORN Çap 12,00 ±0,02 istenir, 12,08 ölçüldü; aynı partide altı parçada daha görüldü ve parça ayrıldı.',
  });
  await yaz('capa', `capa-${ek}`, { no: `ORN-DOF-${ek}`, ncrRef: `ncr-${ek}`, baslik: 'ORN çap sapması', acilis: '2026-10-01', termin: '2031-11-30', sorumlu: 'ORN Sorumlu Kişi', durum: 'Açık', adim: 2 });
  await yaz('vir', `vir-${ek}`, { ...ortak, no: `ORN-VIR-${ek}`, ncrRef: `ncr-${ek}`, talep: 'Tamir', gerekce: 'ORN gerekçe', tamirAdimlari: 'ORN adım', etkilenen: 12, durum: 'Müşteride', gonderim: '2026-10-05' });
  return ek;
}
const tasmaz = async (page: Page, ad: string) => {
  expect((await tasmaOlc(page)).belge, ad).toBeLessThanOrEqual(0);
  const p = page.getByRole('dialog').last();
  if (await p.count() > 0) expect(await p.evaluate((e) => Math.max(e.scrollWidth - e.clientWidth, ...[...e.querySelectorAll('*')].filter((x) => getComputedStyle(x).overflowX === 'auto').map((x) => x.scrollWidth - x.clientWidth))), `${ad} penceresi`).toBeLessThanOrEqual(0);
};

for (const yazi of ['', YAZI_130]) {
  test(`liste, kayıt penceresi ve bildirim formu yatay taşmaz${yazi ? ', yazı %130' : ''}`, async ({ page, ac, ag }) => {
    const ek = await kur(page);
    await ac(`/kalite-merkezi/uygunsuzluklar?ara=${ek}`);
    if (yazi) await page.addStyleTag({ content: yazi });
    const no = page.getByText(`ORN-NCR-${ek}`).filter({ visible: true }).first();
    await expect(no).toBeVisible();
    await tasmaz(page, 'liste');
    await no.click();
    const pencere = page.getByRole('dialog', { name: new RegExp(`ORN-NCR-${ek}`) });
    await expect(pencere.getByRole('region', { name: `Müşteri onayı ORN-VIR-${ek}` }).getByRole('button', { name: 'Onayladı' })).toBeVisible();
    await expect(pencere.getByRole('region', { name: `DÖF ORN-DOF-${ek}` }).getByLabel('Kök neden')).toBeVisible();
    await tasmaz(page, 'kayıt');
    await pencere.getByRole('button', { name: 'Kapat', exact: true }).last().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'Uygunsuzluk bildir' }).click();
    await expect(page.getByLabel(/^Ne gördünüz/)).toBeVisible();
    await page.getByText('Ek bilgi', { exact: true }).click();
    await expect(page.getByLabel(/^Parça no/)).toBeVisible();
    await tasmaz(page, 'bildirim');
    expect(ag.hatalar).toEqual([]);
  });
}

test('müşteri reddi kararı yazar, DÖF sürerken kayıt açık kalır; süren iş söylenerek kapatılır', async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name === 'g768', 'iki uç genişlikte denenir');
  const ek = await kur(page);
  await ac(`/kalite-merkezi/uygunsuzluklar?ac=vir-${ek}`);
  const m = page.getByRole('region', { name: `Müşteri onayı ORN-VIR-${ek}` });
  await m.getByLabel(/^Müşteri yetkilisi/).fill('ORN Yetkili');
  await m.getByRole('button', { name: 'Kabul etmedi' }).click();
  await m.getByRole('button', { name: 'Hurda yaz' }).click();
  await expect(page.getByRole('region', { name: 'Verilen karar' }).getByText('Hurda', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: `DÖF ORN-DOF-${ek}` })).toBeVisible();
  await page.getByRole('button', { name: 'Kayıt işlemleri' }).click();
  await page.getByRole('menuitem', { name: 'Uygunsuzluğu kapat' }).click();
  const soru = page.getByRole('dialog', { name: 'Uygunsuzluk kapatılsın mı?' });
  await expect(soru.getByText(new RegExp(`ORN-DOF-${ek} sürüyor`))).toBeVisible();
  await soru.getByRole('button', { name: 'Uygunsuzluğu kapat', exact: true }).click();
  await expect(page.getByText('Kayıt kapalı; değiştirilemez.')).toBeVisible();
});
