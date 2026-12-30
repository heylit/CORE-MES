import type { Page } from '@playwright/test';
import { ayrintilariAc, expect, tasmaOlc, test } from './ortak.ts';

// Adım penceresinde "Bu OP'ye özel" (3741): şablon dışı madde ekle/kaldır adim-durumu-yaz ister, şablon maddesini bu OP'de değiştirmek ayrıca
// projeler.sablon-yaz ister; salt okuyan yalnız listeyi görür. Listedeki adımın adı "şablondan N fark" sayar. Akış yazdığını geri alır.
// Projeler aynı veritabanında paralel koşar: her proje kendi hücresine yazar, salt okuyan testi hücrenin içeriğine bağlanmaz.
const HUCRE = /^\S+, OP \d+ .+: (?!hazırlık)/;
// Örnek veride açık iki emir var: 3 (OP 10, OP 20) ve 2 (OP 10 bitti, biten adımın listesi değişmez; OP 20 çalışıyor; OP 30-40).
// Emirler yeniden eskiye sıralanır ve paralel koşan başka testlerin açtığı emirler tabloya üstten girer. Hücre bu yüzden baştan
// sayılan sırayla değil, sondan sayılan emir satırı ve OP numarasıyla seçilir, sonra kendi adına bağlanır.
const HUCRE_YERI: Record<string, { sondanSatir: number; op: number }> = { g360: { sondanSatir: 2, op: 10 }, g768: { sondanSatir: 2, op: 20 }, g1280: { sondanSatir: 1, op: 20 } };
const hucreSec = async (page: Page, proje: string) => {
  const tablo = page.getByRole('table', { name: 'Üretim emirleri' });
  const yer = HUCRE_YERI[proje] ?? { sondanSatir: 2, op: 10 };
  const satir = tablo.getByRole('row').filter({ has: page.getByRole('button', { name: HUCRE }) }).nth(-yer.sondanSatir);
  // Adın durumdan önceki kısmı ("ORN-1, OP 10 Tornalama") adımın kendisidir; fark sayısı değişince bozulmaz.
  const ad = await satir.getByRole('button', { name: new RegExp(`^\\S+, OP ${String(yer.op)} .+: (?!hazırlık)`) }).getAttribute('aria-label');
  const adim = /^\S+, OP \d+ [^:]+:/.exec(ad ?? '')?.[0];
  expect(adim).toBeDefined();
  return tablo.locator(`button.tc-as-adim[aria-label^="${adim ?? ''}"]`);
};
const bolumAc = async (page: Page, ac: (yol: string) => Promise<void>, proje: string) => {
  await ac('/uretim-emirleri');
  const liste = page.getByRole('table', { name: 'Üretim emirleri' });
  await expect(liste).toBeVisible();
  if ((page.viewportSize()?.width ?? 0) < 768) await ayrintilariAc(liste);
  const hucre = await hucreSec(page, proje);
  // Soldaki sabit emir sütunu ve alttaki yapışık şerit hücreyi örtebilir; hücre dikeyde ortaya, yatayda sağ kenara getirilir.
  await hucre.evaluate((e) => { e.scrollIntoView({ block: 'center', inline: 'end' }); });
  await hucre.click();
  const bolum = page.getByRole('dialog', { name: /· OP \d+ / }).getByRole('region', { name: "Bu OP'ye özel" });
  await expect(bolum).toBeVisible({ timeout: 15_000 });
  await expect(bolum.getByText('Yükleniyor…')).toHaveCount(0);
  return { bolum, hucre };
};

test.describe('salt okuyan', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('kalite yalnız listeyi görür, ekleme ve fark formu yok; taşmaz', async ({ page, ac, ag }, bilgi) => {
    const { bolum } = await bolumAc(page, ac, bilgi.project.name);
    await expect(bolum.getByRole('group', { name: 'Şablon dışı madde ekle' })).toHaveCount(0);
    await expect(bolum.getByRole('group', { name: "Şablon maddesini bu OP'de değiştir" })).toHaveCount(0);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });
});

test.describe('planlama', () => {
  test.use({ hesap: 'ornek.planlama' });
  test('madde eklenir ve kaldırılır, şablon maddesi bu OP\'de gerekmez yapılır ve şablona dönülür; hücre farkı sayar; taşmaz', async ({ page, ac, ag }, bilgi) => {
    const { bolum, hucre } = await bolumAc(page, ac, bilgi.project.name);
    const isim = `ORN-Deneme madde ${bilgi.project.name}`;
    const ekle = bolum.getByRole('group', { name: 'Şablon dışı madde ekle' });
    await ekle.getByLabel('Madde adı').fill(isim);
    await ekle.getByRole('button', { name: 'Ekle' }).click();
    await expect(bolum.getByText(isim)).toBeVisible();
    await expect(hucre).toHaveAttribute('aria-label', /şablondan 1 fark/);

    const fark = bolum.getByRole('group', { name: "Şablon maddesini bu OP'de değiştir" });
    await fark.getByLabel('Şablon maddesi').selectOption({ index: 1 });
    const maddeAdi = (await fark.getByLabel('Şablon maddesi').locator('option:checked').textContent()) ?? '';
    await expect(fark.getByRole('button', { name: "Bu OP'de uygula" })).toBeDisabled();
    await fark.getByLabel('Gerekçe').fill('ORN deneme gerekçe');
    await fark.getByRole('button', { name: "Bu OP'de uygula" }).click();
    const farklar = bolum.getByRole('list', { name: 'Şablondan farklar' });
    await expect(farklar.getByText("Bu OP'de gerekmez")).toBeVisible();
    await expect(hucre).toHaveAttribute('aria-label', /şablondan 2 fark/);
    // K1: OP'de gerekmez yazılan madde panelde "Bu OP'de gerekmiyor" olur ve hücredeki hazırlık sayısından düşer; seçim listesi etkisiz maddeyi sunmaz.
    // 4076-1: gerekmeyen madde katlı listededir; açılınca görünür.
    const maddeler = page.getByRole('region', { name: 'Hazırlık maddeleri' });
    await maddeler.getByText(/^Gerekmeyen \d+ madde$/).click();
    await expect(maddeler.getByRole('list', { name: 'Gerekmeyen maddeler' }).getByText("Bu OP'de gerekmiyor").first()).toBeVisible();
    await expect(fark.getByLabel('Şablon maddesi').locator('option', { hasText: maddeAdi })).toHaveCount(0);
    await farklar.scrollIntoViewIfNeeded();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);

    await farklar.getByRole('button', { name: 'Şablona dön' }).click();
    await expect(farklar).toHaveCount(0);
    await bolum.getByRole('button', { name: `Kaldır: ${isim}` }).click();
    await bolum.getByRole('group', { name: `${isim} kaldırılsın mı?` }).getByRole('button', { name: 'Kaldır' }).click();
    await expect(bolum.getByText(isim)).toHaveCount(0);
    await expect(hucre).not.toHaveAttribute('aria-label', /şablondan/);
    expect(ag.hatalar).toEqual([]);
  });
});
