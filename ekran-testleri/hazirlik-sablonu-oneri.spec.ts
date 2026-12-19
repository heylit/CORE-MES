import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 3948, 4076-2: Adım Durumu › Şablon tek tabloda (satır tür, sütun madde). Grubun "Öneri" düğmesi yalnız işaretleri doldurur (yazma yok);
// grup satırındaki kutu gruptaki bütün türleri birlikte değiştirir. 360, 768 ve 1280'de sayfa yatay taşmaz, düğmeler parmak boyundadır.
// Yönetici müdürdür: durduran madde (CNC) öneriyle kapanır ve uyarısı görünür.
const turKutusu = (page: Page, madde: RegExp) => page.getByRole('checkbox', { name: madde });

test('önerilen liste yüklenir; kalite türünde CNC ve aparat gerekmez olur, ölçü aleti gerekli kalır', async ({ page, ac }) => {
  await ac('/uretim-emirleri/hazirlik-listesi?sekme=sablon');
  const tablo = page.getByRole('region', { name: 'Hazırlık şablonu tablosu' });
  await expect(tablo).toBeVisible();
  await page.getByRole('searchbox', { name: 'Ara' }).fill('Giriş kalite');
  await expect(tablo.getByRole('row', { name: /^Giriş kalite kontrol/ }).first()).toBeVisible();
  const oneri = tablo.getByRole('button', { name: 'Kalite: önerileni yükle' });
  await oneri.click();
  await expect(turKutusu(page, /^Giriş kalite kontrol.*: NC program$/).first()).not.toBeChecked();
  await expect(turKutusu(page, /^Giriş kalite kontrol.*: Aparat/).first()).not.toBeChecked();
  await expect(turKutusu(page, /^Giriş kalite kontrol.*: Ölçü aleti/).first()).toBeChecked();
  // Arayüz 2 bakışı: hücrenin tamamı (44 px) tıklama alanıdır; kutunun dışına, hücre köşesine dokunmak da işareti değiştirir.
  const olcu = turKutusu(page, /^Giriş kalite kontrol.*: Ölçü aleti/).first();
  const alan = page.locator('label.tc-hs-kutu').filter({ has: olcu });
  const a = await alan.boundingBox();
  expect(Math.min(a?.width ?? 0, a?.height ?? 0), 'işaret alanı parmak boyunda').toBeGreaterThanOrEqual(44);
  await alan.click({ position: { x: 3, y: 3 } });
  await expect(olcu).not.toBeChecked();
  await alan.click({ position: { x: 3, y: 3 } });
  await expect(olcu).toBeChecked();
  const cubuk = page.getByRole('region', { name: 'Kaydedilmemiş değişiklikler' });
  await expect(cubuk.getByText(/Durduran madde kapanıyor/)).toBeVisible();
  const yuk = page.viewportSize()?.height ?? 0;
  const cb = await cubuk.boundingBox();
  if ((page.viewportSize()?.width ?? 0) >= 768) expect(cb?.height ?? yuk, 'yapışık kayıt çubuğu ekranın dörtte birini geçmez').toBeLessThanOrEqual(yuk / 4);
  await expect(cubuk.getByLabel(/Gerekçe/)).toHaveValue('Önerilen liste');
  await expect(cubuk.getByRole('button', { name: /türe kaydet$/ })).toBeEnabled();
  for (const d of [oneri, page.getByRole('button', { name: /^Kalite, \d+ tür$/ }), ...await cubuk.getByRole('button').all()]) {
    expect((await d.boundingBox())?.height ?? 0, `düğme parmak boyunda: ${await d.textContent() ?? ''}`).toBeGreaterThanOrEqual(44);
  }
  const en = page.viewportSize()?.width ?? 0;
  const kutu = await cubuk.boundingBox();
  expect((kutu?.x ?? 0) + (kutu?.width ?? 0), 'kayıt çubuğu ekrana sığar').toBeLessThanOrEqual(en + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
});

test('grup kutusu gruptaki bütün türleri birlikte değiştirir; kayıt çubuğu değişen tür sayısını gösterir, Vazgeç geri alır', async ({ page, ac }) => {
  await ac('/uretim-emirleri/hazirlik-listesi?sekme=sablon');
  const tablo = page.getByRole('region', { name: 'Hazırlık şablonu tablosu' });
  await page.getByRole('searchbox', { name: 'Ara' }).fill('Kalite');
  const grupKutusu = tablo.getByRole('checkbox', { name: 'Kalite grubundaki bütün türler: Ölçü aleti (kalibrasyon)' });
  await expect(grupKutusu).toBeVisible();
  const etiketler = await Promise.all((await tablo.getByRole('checkbox', { name: /: Ölçü aleti \(kalibrasyon\)$/ }).all()).map((k) => k.getAttribute('aria-label')));
  const adlar = etiketler.filter((a): a is string => a !== null && !a.includes('grubundaki'));
  expect(adlar.length, 'Kalite grubunda birden çok tür').toBeGreaterThan(1);
  const hedef = !(await grupKutusu.isChecked());
  await grupKutusu.setChecked(hedef);
  for (const a of adlar) await expect(tablo.getByRole('checkbox', { name: a, exact: true })).toBeChecked({ checked: hedef });
  const cubuk = page.getByRole('region', { name: 'Kaydedilmemiş değişiklikler' });
  await expect(cubuk.getByRole('button', { name: /^\d+ türe kaydet$/ })).toBeVisible();
  await cubuk.getByRole('button', { name: 'Vazgeç' }).click();
  await expect(cubuk, 'değişiklik yokken kayıt çubuğu çıkmaz').toBeHidden();
});

// Operasyon türü sütunu sabit genişliktedir: tablo hücresi en az genişliği saymadığından sütun daralıp grup adını harf harf kırmıştı
// (grup satırı 310-542 px). Örnek verideki en uzun grup adları ("Isıl işlem, yüzey, kaplama ve boya") ölçülür.
test('Operasyon türü sütunu sabit genişlikte; grup adı kelimeden kırılır (genişte en çok iki satır), grup satırı alçak kalır', async ({ page, ac }) => {
  await ac('/uretim-emirleri/hazirlik-listesi?sekme=sablon');
  await expect(page.getByRole('region', { name: 'Hazırlık şablonu tablosu' }).locator('.tc-hs-grup').first()).toBeVisible();
  const dar = (page.viewportSize()?.width ?? 0) < 768;
  const olcu = await page.evaluate(() => [...document.querySelectorAll<HTMLTableRowElement>('.tc-hs-grup')].map((tr) => {
    const th = tr.querySelector('th');
    const ad = tr.querySelector('.tc-hs-grup-metin')?.firstChild;
    const aralik = document.createRange();
    if (ad) aralik.selectNodeContents(ad);
    const satir = new Set([...aralik.getClientRects()].map((r) => Math.round(r.top))).size;
    // Her kelime tek satırda durmalı: kelimenin harfleri iki satıra dağılırsa kelime ortasından kırılmıştır.
    const metin = ad?.textContent ?? '';
    const bolunen = [...metin.matchAll(/\S+/g)].filter((k) => {
      if (!ad) return false;
      const r = document.createRange();
      r.setStart(ad, k.index);
      r.setEnd(ad, k.index + k[0].length);
      return new Set([...r.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top))).size > 1;
    }).map((k) => k[0]);
    return { ad: metin, sutun: th?.getBoundingClientRect().width ?? 0, satirBoyu: tr.getBoundingClientRect().height, satir, bolunen };
  }));
  expect(olcu.length, 'örnek veride grup var').toBeGreaterThan(1);
  expect(Math.max(...olcu.map((o) => o.ad.length)), 'uzun grup adı ölçülüyor').toBeGreaterThan(25);
  for (const o of olcu) {
    expect(Math.abs(o.sutun - (dar ? 160 : 256)), `${o.ad}: sütun genişliği`).toBeLessThanOrEqual(1);
    expect(o.bolunen, `${o.ad}: kelime ortasından kırılmaz`).toEqual([]);
    if (!dar) expect(o.satir, `${o.ad}: ad en çok iki satır`).toBeLessThanOrEqual(2);
    expect(o.satirBoyu, `${o.ad}: grup satırı yüksekliği`).toBeLessThanOrEqual(dar ? 160 : 80);
  }
});
