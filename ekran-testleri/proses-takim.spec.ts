import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// Takım önerisi (4409, CAPP K5): ön rota tablosunun çubuğundaki "Takım öner" penceresi; seçilen takım operasyonun takım notuna yazılır ve
// Kaydet ile gider. Öneri 3B modelden gelir, örnek veride model yok: cevap sahtedir (biçim takim-onerisi.test.ts'ten, veri ORN-), gerçek uç bir
// kez ayrıca sorulur. 360, 768 ve 1280'de taşma yok.
test.use({ hesap: 'ornek.yonetici' });

const takim = (kod: string, capMm: number, farkMm: number | null, raf: number, kesme: unknown[]) =>
  ({ kod, ad: `${kod} adı`, capMm, farkMm, raf, grupYazili: true, bilenmisOlabilir: false, kesme });

async function kurulum(page: Page, ad: string): Promise<{ id: number; malzemeNo: number }> {
  const s = await page.request.get(`${ADRES}/api/proses/on-rota-secenekleri`);
  expect(s.ok(), await s.text()).toBe(true);
  const tal = ((await s.json()) as { operasyonTipleri: { id: number; grup: string }[] }).operasyonTipleri.filter((t) => t.grup === 'TAL');
  const kart = ((await (await page.request.get(`${ADRES}/api/siparisler/malzeme-secenekleri`)).json()) as { satirlar: { no: number }[] }).satirlar[0];
  test.skip(tal.length < 2 || kart === undefined, 'örnek veride iki talaşlı tip ya da mamul kartı yok');
  const op = (opNo: number, tip: number, tanim: string, takimNotu: string | null) => ({
    opNo, sinif: 'diger', operasyonTipiId: tip, tanim, disIslem: null, disTur: null, standart: null, istasyonId: null, makineIdleri: [], aparat: null,
    takim: takimNotu === null ? null : 'yeni', takimNotu, olcumAleti: null, ayarDk: null, birimDk: null,
  });
  const c = await page.request.post(`${ADRES}/api/proses/on-rotalar/ekle`, {
    headers: { 'istek-kimligi': randomUUID() },
    data: { tanim: ad, malzemeNo: kart!.no, hamMalzeme: null, hamOlcu: null, sartnameNotu: null, ustId: null, balonNo: null, miktar: null, teminTipi: 'uretim',
      sertifikalar: [], notlar: null, operasyonlar: [op(10, tal[0]!.id, 'ORN delme', null), op(20, tal[1]!.id, 'ORN cep', 'ORN eski not')] },
  });
  expect(c.ok(), await c.text()).toBe(true);
  await page.route('**/api/proses/takim-onerileri*', (r) => {
    const deger = { takimMalzemesi: 'karbur', isleme: 'ayrimsiz', vc: 100, ilerleme: 0.2, kaynak: 'ORN atölye denemesi', devir: 3979, ilerlemeHizi: 796 };
    const kesme = r.request().url().includes('malzemeGrubu=P') ? [deger] : [];
    return r.fulfill({ json: { sekil: 'tamam', olcusuzKart: 1, gereksinimler: [
      { tur: 'matkap', capMm: 8, derinlikMm: 20, gecis: false, ldOrani: 2.5, disAdayi: null, adet: 4, takimlar: [takim('ORN-MTK-8', 8, 0, 2, kesme)], gosterilmeyen: 0 },
      { tur: 'freze', radyusMm: 5, takimlar: [takim('ORN-FRZ-10', 10, null, 0, [])], gosterilmeyen: 0 },
    ] } });
  });
  return { id: ((await c.json()) as { id: number }).id, malzemeNo: kart!.no };
}

test('takım öner: malzeme ve operasyon seçilir, dolu not sorulur; Kaydet takım notunu taşır; taşma yok', async ({ page, ag, ac }, bilgi) => {
  const { id, malzemeNo } = await kurulum(page, `ORN-Takim ${bilgi.project.name} ${randomUUID().slice(0, 6)}`);
  const gercek = await page.request.get(`${ADRES}/api/proses/takim-onerileri?malzemeNo=${String(malzemeNo)}&malzemeGrubu=P`);
  expect(gercek.ok(), await gercek.text()).toBe(true);
  const yazmalar: { url: string; govde: unknown }[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/api/proses/')) yazmalar.push({ url: r.url(), govde: r.postDataJSON() as unknown }); });
  await ac(`/proses/on-rota?id=${String(id)}`);
  const bolum = page.getByRole('region', { name: /operasyonlar ve maddeler$/ });
  await expect(bolum.getByRole('table', { name: 'Operasyonlar ve maddeler' })).toBeVisible();
  const p = page.getByRole('dialog', { name: /^Takım önerisi · / });
  const yaz = p.getByRole('button', { name: 'Takım notuna yaz' });

  await bolum.getByRole('button', { name: 'Takım öner' }).click();
  await expect(p.getByText('Malzeme grubunu seçin').first()).toBeVisible();
  await p.getByLabel('İşlenen malzeme').selectOption('P');
  // Kesme değeri takımın malzemesi seçilince yazılır.
  await p.getByLabel('ORN-MTK-8 takımın malzemesi').selectOption({ index: 1 });
  await expect(p.getByText('Hesap: 3979 dev/dk, 796 mm/dk')).toBeVisible();
  await p.getByRole('checkbox', { name: /ORN-MTK-8 .*seç$/ }).check();
  await expect(yaz).toBeDisabled();
  await expect(p.getByText('Yazılacak operasyonu seçin.')).toBeInViewport();
  await p.getByLabel('Yazılacak operasyon').selectOption({ index: 1 });
  await expect(p.getByText('Takım: Girilmedi → Mevcut')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'pencere açıkken yatay taşma').toBeLessThanOrEqual(0);
  const pk = await p.boundingBox();
  expect((pk?.x ?? 0) + (pk?.width ?? 0), 'pencere ekrana sığar').toBeLessThanOrEqual((page.viewportSize()?.width ?? 0) + 0.5);
  await yaz.click();
  await expect(page.getByText('OP 10 takım notu yazıldı; kaydetmeden saklanmaz.')).toBeVisible();

  // Dolu not sorulmadan değişmez; rafta olmayan takım "Mevcut" yapmaz.
  await bolum.getByRole('button', { name: 'Takım öner' }).click();
  await p.getByLabel('Yazılacak operasyon').selectOption({ index: 2 });
  await p.getByRole('checkbox', { name: /ORN-FRZ-10 .*seç$/ }).check();
  await expect(yaz).toBeDisabled();
  await p.getByLabel('Şimdiki not ne olsun').selectOption('ekle');
  await yaz.click();
  await expect(p).toHaveCount(0);
  expect(yazmalar, 'kaydetmeden yazma isteği yok').toEqual([]);

  await bolum.getByRole('button', { name: /^Kaydet \(\d+ değişiklik\)$/ }).click();
  await expect(bolum.getByRole('button', { name: 'Kaydet', exact: true })).toBeVisible();
  const kayit = yazmalar.find((y) => y.url.endsWith(`/api/proses/on-rotalar/${String(id)}/kaydet`));
  const ops = (kayit?.govde as { operasyonlar: { opNo: number; takim: string | null; takimNotu: string | null }[] }).operasyonlar;
  expect(ops.map((o) => [o.opNo, o.takim, o.takimNotu])).toEqual([
    [10, 'mevcut', 'ORN-MTK-8 Ø8 P Karbür: Vc 100 m/dk, f 0,2 mm/dev, hesap n 3979 (ORN atölye denemesi)'],
    [20, 'yeni', 'ORN eski not; ORN-FRZ-10 Ø10'],
  ]);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});
