import { randomUUID } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5502 dördüncü dilim: yeni sipariş, düzenleme ve yeni sürüm ortak özetli formda, sayfanın içinde. Veri örnek kartlardan ve ORN-.
const gun = (n: number): string => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10); // saat-serbest: sunucu ve tarayıcı aynı günü kullanır, hazır termin bugünden sayılır
const kaydet = (page: Page) => page.locator('.tc-ozf button[type=submit]');
const miktar = (page: Page, n: number) => page.getByLabel(new RegExp(`^Kalem ${String(n)} miktar`));
const boyla = async (page: Page) => { const w = page.viewportSize()!.width; await page.setViewportSize(w === 1280 ? { width: 1280, height: 800 } : w === 768 ? { width: 768, height: 1024 } : { width: 360, height: 740 }); };
const formBoyu = (page: Page) => page.locator('.tc-ozf').evaluate((e) => Math.round(e.getBoundingClientRect().height));
const yeniForm = async (page: Page, ac: (yol: string) => Promise<unknown>) => { await ac('/siparisler?yeni=1'); await expect(miktar(page, 1)).toBeVisible(); };
// Kutunun ortası başka bir şeyin (yapışkan özet, üst şerit) altında değildir.
const ustuAcik = (kutu: Locator) => kutu.evaluate((e) => {
  const k = e.getBoundingClientRect(), u = document.elementFromPoint(k.left + k.width / 2, k.top + k.height / 2);
  return u !== null && (e.contains(u) || u.closest('.tc-alan') === e.closest('.tc-alan'));
});
const kesilen = (page: Page) => page.locator('.tc-ozf-ozet').evaluate((p) => [...p.querySelectorAll<HTMLElement>('button, b, small, span')]
  .filter((e) => e.getBoundingClientRect().width > 1 && getComputedStyle(e).display !== 'inline' && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
async function taslak(page: Page, kalem: number): Promise<number> {
  const firma = (await (await page.request.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`)).json() as { firmalar: { id: number; tur: string }[] }).firmalar.find((f) => f.tur !== 'tedarikci');
  const k = (await (await page.request.get(`${ADRES}/api/siparisler/malzeme-secenekleri`)).json() as { satirlar: { no: number }[] }).satirlar;
  test.skip(firma === undefined || k.length === 0, 'örnek veride müşteri firması ya da satılan kart yok');
  const c = await page.request.post(`${ADRES}/api/siparisler/ekle`, { headers: { 'istek-kimligi': randomUUID() }, data: {
    firmaId: firma?.id, musteriSiparisNo: `ORN-PO-${randomUUID().slice(0, 8)}`, siparisTarihi: gun(0), termin: gun(45), kdvOrani: '20', odemeKosulu: '30 gün vadeli', aciklama: null,
    satirlar: Array.from({ length: kalem }, (_, i) => ({ malzemeNo: k[i % k.length]?.no, miktar: '120', birimFiyat: '12345.40', termin: null, aciklama: null })) } });
  expect(c.status(), await c.text()).toBe(200);
  return (await c.json() as { id: number }).id;
}

test.describe('5502 sipariş formu', () => {
  test.use({ hesap: 'ornek.yonetici' });

  // Eski formun aynı boydaki yüksekliği (px): bugünkünden uzayan form geçmez.
  const ESKI: Record<number, readonly [bos: number, besKalem: number]> = { 1280: [1033, 1293], 768: [1528, 2639], 360: [2457, 4434] };
  test('form hiçbir ekranda eskisinden uzun değildir; toplam ve kaydetme düğmesi hep ekrandadır', async ({ page, ac }) => {
    await boyla(page);
    const [bos, bes] = ESKI[page.viewportSize()!.width]!;
    await yeniForm(page, ac);
    expect(await formBoyu(page)).toBeLessThan(bos);
    await expect(kaydet(page)).toBeInViewport({ ratio: 1 });
    await ac(`/siparisler/${String(await taslak(page, 5))}/duzenle`);
    await expect(miktar(page, 5)).toBeVisible();
    expect(await formBoyu(page)).toBeLessThan(bes);
    for (const n of [1, 3, 5]) {
      await miktar(page, n).focus();
      expect(await ustuAcik(miktar(page, n)), `kalem ${String(n)}`).toBe(true);
      await expect(kaydet(page)).toBeInViewport({ ratio: 1 });
      await expect(page.locator('.tc-ozf-sonuc > b')).toBeInViewport({ ratio: 1 });
    }
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });

  test('özetin altından satır görünmez; elle yazılan ödeme koşulu kutusunda kesilmez', async ({ page, ac }) => {
    await boyla(page);
    await ac(`/siparisler/${String(await taslak(page, 5))}/duzenle`);
    await miktar(page, 3).focus();
    const bosluk = () => page.locator('.tc-ozf-ozet').evaluate((e) => Math.round(e.closest('main')!.getBoundingClientRect().bottom - e.getBoundingClientRect().bottom));
    await expect.poll(bosluk).toBe(0);
    if (page.viewportSize()!.width === 360) return;
    const metin = page.getByLabel('Ödeme koşulu metni');
    await expect(metin).toHaveValue('30 gün vadeli');
    const kesik = await metin.evaluate((e) => [e, e.closest('.tc-alan')!.querySelector('.tc-alan-etiket')!].filter((x) => x.scrollWidth > x.clientWidth).length);
    expect(kesik).toBe(0);
  });

  test('klavyeyle: hazır termin, kalemden kaleme Enter, Ctrl+Enter kaydeder; yazılanla gider', async ({ page, ac }) => {
    const id = await taslak(page, 1);
    await ac(`/siparisler/${String(id)}/duzenle`);
    await page.getByRole('button', { name: '30', exact: true }).click();
    await expect(page.getByLabel('Termin *', { exact: true })).toHaveValue(gun(30));
    await miktar(page, 1).fill('250');
    await page.keyboard.press('Enter');
    await expect(page.getByLabel(/^Kalem 2 malzeme kodu/)).toBeFocused();
    await expect(kaydet(page)).toHaveText('Kaydet (1 eksik)');
    await page.getByRole('button', { name: 'Kalem 2 sil' }).click();
    await miktar(page, 1).focus();
    const [istek] = await Promise.all([page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/guncelle')), page.keyboard.press('Control+Enter')]);
    expect(istek.postDataJSON()).toMatchObject({ termin: gun(30), satirlar: [{ miktar: '250', birimFiyat: '12345.4' }] });
    await expect(page).toHaveURL(new RegExp(`/siparisler/${String(id)}$`));
  });

  test('eksik formda kaydet ilk eksik kutuya gider; kutu özetin arkasında kalmaz, Enter kaydetmez', async ({ page, ag, ac }) => {
    await boyla(page);
    await yeniForm(page, ac);
    await expect(kaydet(page)).toHaveText('Taslak aç (3 eksik)');
    ag.sifirla();
    await kaydet(page).click();
    const musteri = page.getByRole('combobox', { name: /^Müşteri/ });
    await expect(musteri).toBeFocused();
    await expect(page.getByText('Firma seçin.')).toBeVisible();
    await expect.poll(() => ustuAcik(musteri)).toBe(true);
    await page.getByLabel(/^KDV/).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByLabel(/^KDV/)).not.toBeFocused();
    expect(ag.yazmalar).toEqual([]);
  });

  test('yeni sürümde uzun kaydet adı düğmesinden, düğme özetten taşmaz', async ({ page, ac }) => {
    await boyla(page);
    const id = await taslak(page, 2);
    const { surum } = await (await page.request.get(`${ADRES}/api/siparisler/${String(id)}`)).json() as { surum: number };
    const c = await page.request.post(`${ADRES}/api/siparisler/${String(id)}/onayla`, { headers: { 'istek-kimligi': randomUUID() }, data: { surum } });
    expect(c.status(), await c.text()).toBe(200);
    await ac(`/siparisler/${String(id)}/yeni-surum`);
    await miktar(page, 1).fill('');
    await expect(kaydet(page)).toHaveText('Yeni sürümü kaydet (2 eksik)');
    const boylar = page.viewportSize()!.width === 1280 ? [1280, 1664] : [page.viewportSize()!.width];
    for (const width of boylar) {
      await page.setViewportSize({ width, height: page.viewportSize()!.height });
      const pay = await kaydet(page).evaluate((d) => {
        const y = document.createRange(); y.selectNodeContents(d);
        const yazi = y.getBoundingClientRect(), dugme = d.getBoundingClientRect(), ozet = d.closest('aside')!.getBoundingClientRect();
        return { solda: yazi.left - dugme.left, sagda: dugme.right - yazi.right, altta: dugme.bottom - yazi.bottom, ozette: ozet.right - dugme.right };
      });
      for (const [yer, px] of Object.entries(pay)) expect(px, `${String(width)} ${yer}`).toBeGreaterThanOrEqual(yer === 'altta' ? 0 : 4);
    }
  });

  test('büyük ekranda kalem kutuları 1280 genişliktekinden dar değildir', async ({ page, ac }) => {
    test.skip(page.viewportSize()!.width !== 1280, 'masaüstü boyları');
    await boyla(page);
    await ac(`/siparisler/${String(await taslak(page, 1))}/duzenle`);
    const enler = async () => { const l = []; for (const ad of [/^Kalem 1 malzeme adı/, /^Kalem 1 açıklama/]) l.push(await page.getByLabel(ad).first().evaluate((e) => Math.round(e.getBoundingClientRect().width))); return l; };
    const taban = await enler();
    for (const width of [1440, 1536, 1664, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      for (const [i, en] of (await enler()).entries()) expect(en, `${String(width)} ${String(i)}`).toBeGreaterThanOrEqual(taban[i]!);
    }
  });

  // 5575: menü açıkken dar masaüstünde on sütun tek satıra sığmıyordu; ad, açıklama ve karşılama kutuları birbirinin üstüne biniyordu.
  test('dar masaüstünde sipariş ve teklif kaleminin kutuları üst üste binmez, daralmaz (5575)', async ({ page, ac }) => {
    test.skip(page.viewportSize()!.width !== 1280, 'masaüstü boyları');
    const id = await taslak(page, 2);
    for (const yol of [`/siparisler/${String(id)}/duzenle`, '/siparisler/teklifler?yeni=1']) {
      await ac(yol);
      await expect(miktar(page, 1)).toBeVisible();
      for (const width of [900, 1024, 1100, 1180, 1240, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        const kusur = await page.locator('.tc-kt-kalem').first().evaluate((k) => {
          const l = [...k.querySelectorAll<HTMLElement>('input, select, .tc-kt-eylem button, .tc-kt-satir > [data-sutun="tutar"] > span')].map((e) => ({ ad: e.getAttribute('aria-label') ?? e.className, kutu: e.matches('input, select'), r: e.getBoundingClientRect() }));
          const dar = l.filter((e) => e.kutu && e.r.width < 64).map((e) => `dar: ${e.ad}`);
          const binen = l.flatMap((a, i) => l.slice(i + 1).filter((b) => a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1).map((b) => `biner: ${a.ad} / ${b.ad}`));
          return [...dar, ...binen];
        });
        expect(kusur, `${yol} ${String(width)}`).toEqual([]);
        expect((await tasmaOlc(page)).belge, `${yol} ${String(width)}`).toBeLessThanOrEqual(0);
      }
    }
  });

  test('telefonda uzun kaydet adında tutar bölünmez, düğme en çok iki satırdır, bölüm özeti harf harf kırılmaz', async ({ page, ac }) => {
    test.skip(page.viewportSize()!.width !== 360, 'telefon boyları');
    const id = await taslak(page, 2);
    const { surum } = await (await page.request.get(`${ADRES}/api/siparisler/${String(id)}`)).json() as { surum: number };
    expect((await page.request.post(`${ADRES}/api/siparisler/${String(id)}/onayla`, { headers: { 'istek-kimligi': randomUUID() }, data: { surum } })).status()).toBe(200);
    for (const buyuk of [false, true]) {
      if (buyuk) await yazi130(page);
      await page.setViewportSize({ width: 360, height: 740 });
      await ac(`/siparisler/${String(id)}/yeni-surum`);
      await expect(kaydet(page)).toHaveText('Yeni sürümü kaydet (1 eksik)');
      for (const [width, height] of [[360, 740], [360, 414], ...(buyuk ? [] : [[277, 319]] as const)] as const) {
        await page.setViewportSize({ width, height });
        // Her sözcüğün kaç satıra düştüğü: 1'den çoksa sözcük ortasından bölünmüştür.
        const o = await page.locator('.tc-ozf').evaluate((f) => {
          const satir = (e: Element) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map((k) => Math.round(k.top))).size; };
          const bolunen = (e: Element) => { const y = e.firstChild as Text; let bas = 0; return y.data.split(' ').filter((s) => { const r = document.createRange(); r.setStart(y, bas); r.setEnd(y, bas + s.length); bas += s.length + 1; return new Set([...r.getClientRects()].map((k) => Math.round(k.top))).size > 1; }); };
          return { satir: satir(f.querySelector('.tc-ozf button[type=submit] > span')!), bolunen: [...f.querySelectorAll('.tc-ozf-sonuc > b, .tc-ozf-bolme > summary > small')].flatMap(bolunen) };
        });
        expect(o.bolunen, `${String(width)}x${String(height)} ${String(buyuk)}`).toEqual([]);
        expect(o.satir, `${String(width)}x${String(height)} ${String(buyuk)}`).toBeLessThanOrEqual(2);
      }
    }
  });

  test('telefonda ve %130 yazıda özet kesilmez, klavye açıkken yazılan kutu görünür', async ({ page, ac }) => {
    test.skip(page.viewportSize()!.width !== 360, 'telefon boyları');
    await yazi130(page);
    await boyla(page);
    await ac(`/siparisler/${String(await taslak(page, 2))}/duzenle`);
    await expect(miktar(page, 2)).toBeVisible();
    expect(await kesilen(page)).toEqual([]);
    await expect(page.getByRole('button', { name: 'PDF indir' })).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    for (const [width, height] of [[360, 414], [277, 319]] as const) {
      await page.setViewportSize({ width, height });
      for (const kutu of [page.getByLabel(/^KDV/), miktar(page, 1), miktar(page, 2)]) {
        await kutu.focus();
        await expect.poll(() => ustuAcik(kutu), `${String(width)} ${String(await kutu.getAttribute('id'))}`).toBe(true);
      }
      await expect(kaydet(page)).toBeInViewport({ ratio: 1 });
    }
  });
});
