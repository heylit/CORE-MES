import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// Boş kalite formu kâğıtta elle doldurulur: göz A4'te yazılabilecek ende ve boydadır, formun ardından boş sayfa basılmaz.
test.use({ hesap: 'ornek.yonetici', viewport: { width: 1280, height: 800 } });

const KENAR_MM = 10;
const PX_MM = 96 / 25.4;
const EN_DAR_GOZ_MM = 38;
const EN_ALCAK_SATIR_MM = 8;

interface Goz { ad: string; en: number; boy: number }
const bosGozler = (page: Page, kap: string): Promise<{ gozler: Goz[]; satirlar: Goz[]; kenar: number }> => page.evaluate(([secici, pxMm]) => {
  const mm = (v: number) => Math.round((v / pxMm) * 10) / 10;
  const gozler: Goz[] = [];
  const satirlar: Goz[] = [];
  const kok = document.querySelector(secici)!;
  for (const td of kok.querySelectorAll<HTMLTableCellElement>('table:not(.dh, .sig) td')) {
    if (td.textContent.trim() !== '') continue;
    const k = td.getBoundingClientRect();
    const etiket = td.previousElementSibling;
    const goz = { ad: etiket?.textContent ?? '', en: mm(k.width), boy: mm(k.height) };
    if (etiket?.tagName === 'TH') gozler.push(goz);
    else if (td.closest('table')!.tHead !== null) satirlar.push(goz);
  }
  return { gozler, satirlar, kenar: Math.max(...[...kok.querySelectorAll('table')].map((t) => t.getBoundingClientRect().right)) };
}, [kap, PX_MM] as const);

function kontrol(ad: string, o: Awaited<ReturnType<typeof bosGozler>>, enDarSutun: number) {
  expect(o.gozler.length, `${ad}: boş göz`).toBeGreaterThan(2);
  expect(o.satirlar.length, `${ad}: boş tablo satırı`).toBeGreaterThan(5);
  expect(o.gozler.filter((g) => g.en < EN_DAR_GOZ_MM), `${ad}: dar göz`).toEqual([]);
  expect(o.satirlar.filter((g) => g.boy < EN_ALCAK_SATIR_MM), `${ad}: alçak satır`).toEqual([]);
  expect(o.satirlar.filter((g) => g.en < enDarSutun), `${ad}: dar sütun`).toEqual([]);
}

// KF-03 muayene, KF-06 ve KF-12 alan listesi ve tablo, KF-08 tasarım dilindeki form. İkinci değer tablonun en dar
// sütunudur (mm): KF-12'nin n, Ac ve Re sütunlarına yalnız birkaç rakam yazılır.
for (const [kod, enDarSutun] of [['KF-03', 20], ['KF-06', 20], ['KF-08', 20], ['KF-12', 12]] as const) {
  test(`${kod} boş formu A4'te elle doldurulabilir, tek sayfadır; indirilen HTML de`, async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'kâğıt ölçüsü ekran genişliğinden bağımsızdır');
    const en = Math.floor((210 - 2 * KENAR_MM) * PX_MM);
    await page.addInitScript(() => { window.print = () => undefined; });
    await ac(`/kalite-merkezi/kayitlar?form-ara=${kod}`);
    await page.getByRole('dialog', { name: 'Boş form yazdır' }).getByRole('button', { name: new RegExp(kod) }).click();
    const onizleme = page.getByRole('dialog', { name: `${kod} boş form` });

    const indirme = page.waitForEvent('download');
    await onizleme.getByRole('button', { name: 'HTML indir' }).click();
    const html = await readFile(await (await indirme).path(), 'utf8');

    await onizleme.getByRole('button', { name: 'Yazdır' }).click();
    const kenar = `${String(KENAR_MM)}mm`;
    const pdf = await page.pdf({ format: 'A4', margin: { top: kenar, bottom: kenar, left: kenar, right: kenar } });
    await bilgi.attach(`${kod}.pdf`, { body: pdf, contentType: 'application/pdf' });
    expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g), 'boş ikinci sayfa').toHaveLength(1);
    // PDF alınınca uygulama baskı kipinden çıkar; ölçü için yeniden girilir.
    await onizleme.getByRole('button', { name: 'Yazdır' }).click();
    await page.setViewportSize({ width: en, height: 1000 });
    await page.emulateMedia({ media: 'print' });
    const baski = await bosGozler(page, '.tc-km-baski');
    kontrol('baskı', baski, enDarSutun);
    expect(baski.kenar, 'sağ çizgi sayfanın içinde').toBeLessThan(en);

    const dosya = await page.context().newPage();
    await dosya.setViewportSize({ width: en, height: 1000 });
    await dosya.setContent(html);
    kontrol('HTML', await bosGozler(dosya, 'body'), enDarSutun);
    await dosya.close();
  });
}
