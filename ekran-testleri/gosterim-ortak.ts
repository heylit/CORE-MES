import type { FrameLocator, Locator, Page } from '@playwright/test';
import type { Adim, Beklenti, GosterimTanimi, Hedef } from '../istemci/src/ortak/gosterim/tipler.ts';
import { ornekDosya } from '../istemci/src/ortak/gosterim/ornek-dosya.ts';
import { expect, test } from './ortak.ts';

// Gösterimin adımları burada gerçek tıklamayla koşar: Playwright örtülen, kilitli ya da birden çok eşleşen düğmeye basmaz.
type Kok = Page | FrameLocator;
const TUTMA_MS = 1600;
// Örtülen düğme testin süresini beklemeden adıyla düşsün.
const BASMA_SINIRI_MS = 10_000;
const kacir = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pencereler = (k: Kok): Locator => k.getByRole('dialog').filter({ visible: true });

// Etiketin başı ya da bütünü: zorunlu alanda etiketin sonunda yıldız durur.
const alan = (k: Kok | Locator, etiket: string, tam = false): Locator => k.getByLabel(new RegExp(`^\\s*${kacir(etiket)}${tam ? '\\s*\\*?\\s*$' : ''}`)).filter({ visible: true });

export function hedef(k: Kok, h: Hedef): Locator {
  const yer = h.pencere === true ? pencereler(k).last() : k;
  if ('secici' in h) return yer.locator(h.secici).filter({ visible: true });
  if ('alan' in h) return alan(yer, h.alan, h.tam);
  const ad = { name: new RegExp(`^${kacir(h.dugme)}${h.tam === true ? '$' : ''}`), disabled: false };
  // Açılan menünün satırı, sekme ve tek seçimli çip de düğmedir; rolleri menuitem, tab ve radio'dur.
  return yer.getByRole('button', ad).or(yer.getByRole('menuitem', ad)).or(yer.getByRole('tab', ad)).or(yer.getByRole('radio', ad)).filter({ visible: true });
}

// Açılır listede seçili seçeneğin yazısının başına bakılır, yazı alanında değerin bütününe.
const alanDegeri = (e: Locator, beklenen: string): Promise<string> => e.evaluate((x, b) => {
  if (!('selectedOptions' in x)) return (x as HTMLInputElement).value;
  const yazi = ((x as HTMLSelectElement).selectedOptions[0]?.text ?? '').replace(/\s+/g, ' ').trim();
  return yazi.startsWith(b) ? b : yazi;
}, beklenen);

export async function beklentiler(k: Kok, liste: readonly Beklenti[], ne: string): Promise<void> {
  for (const b of liste) {
    if ('pencere' in b) await expect(pencereler(k), `${ne}: açık pencere`).toHaveCount(b.pencere);
    else if ('alan' in b) await expect.poll(() => alanDegeri(alan(k, b.alan, b.tam), b.deger), ne).toBe(b.deger);
    else if ('metin' in b) await expect(k.locator(b.secici).filter({ visible: true }).first(), ne).toHaveText(b.metin);
    else await expect(k.locator(b.secici).filter({ visible: true }).filter({ hasText: b.icerir }).first(), ne).toBeVisible();
  }
}

// Yalnız ekranda görünen söze bakar; `ardindan` düğmesi olan adımın sonucu böyle yazılır.
const sonucVarMi = async (k: Kok, liste: readonly Beklenti[]): Promise<boolean> => {
  for (const b of liste) if (!('icerir' in b) || await k.locator(b.secici).filter({ visible: true }).filter({ hasText: b.icerir }).count() === 0) return false;
  return true;
};

export async function adimiYap(k: Kok, a: Adim): Promise<void> {
  const menu = a.eylem !== undefined && 'yoksa' in a && a.yoksa !== undefined && !await hedef(k, a.hedef).isVisible() ? hedef(k, a.yoksa) : null;
  await menu?.click({ timeout: BASMA_SINIRI_MS });
  await expect(hedef(k, a.hedef), `"${a.metin}" adımının hedefi`).toHaveCount(1);
  if (a.eylem === undefined) return;
  if (a.eylem === 'yaz') {
    const e = hedef(k, a.hedef);
    await e.click({ timeout: BASMA_SINIRI_MS });
    await e.fill('');
    await e.pressSequentially(a.deger);
    if (a.enter === true) await e.press('Enter');
    await beklentiler(k, a.sonuc, `"${a.metin}" adımının sonucu`);
    return;
  }
  if (a.eylem === 'sec') {
    const e = hedef(k, a.hedef);
    const yazi = await e.locator('option').filter({ hasText: new RegExp(`^\\s*${kacir(a.deger)}`) }).first().textContent();
    await e.selectOption({ label: (yazi ?? '').trim() }, { timeout: BASMA_SINIRI_MS });
    await beklentiler(k, a.sonuc, `"${a.metin}" adımının sonucu`);
    return;
  }
  if (a.eylem === 'dosya') {
    const { icerik, tur } = ornekDosya(a.deger);
    await hedef(k, a.hedef).locator('input[type=file]').setInputFiles({ name: a.deger, mimeType: tur, buffer: Buffer.from(icerik) }, { timeout: BASMA_SINIRI_MS });
    await beklentiler(k, a.sonuc, `"${a.metin}" adımının sonucu`);
    return;
  }
  if (a.eylem === 'yapistir') {
    await hedef(k, a.hedef).evaluate((e, metin) => {
      const pano = new DataTransfer();
      pano.setData('text/plain', metin);
      e.dispatchEvent(new ClipboardEvent('paste', { clipboardData: pano, bubbles: true, cancelable: true }));
    }, a.satirlar.map((s) => s.join('\t')).join('\n'));
    await beklentiler(k, a.sonuc, `"${a.metin}" adımının sonucu`);
    return;
  }
  const yer = a.hedef.pencere === true ? { pencere: true as const } : {};
  const sira: Hedef[] = [...Array.from({ length: a.kez ?? 1 }, () => a.hedef), ...(a.sonraki ?? []).map((dugme) => ({ dugme, tam: true as const, ...yer }))];
  for (const h of sira) await hedef(k, h).click({ timeout: BASMA_SINIRI_MS, ...(a.eylem === 'tut' ? { delay: TUTMA_MS } : {}) });
  // Açılan menü seçimden sonra açık kalıyorsa kapatılır: sonraki adımın yerini örtmesin.
  if (menu !== null && await menu.and(k.locator('[aria-expanded="true"]')).count() === 1) await menu.click({ timeout: BASMA_SINIRI_MS });
  if (a.ardindan !== undefined) {
    const ek = hedef(k, a.ardindan);
    // Geniş ekranda düğme araya girer, dar ekranda sonuç doğrudan gelir.
    await expect.poll(async () => await ek.count() === 1 || await sonucVarMi(k, a.sonuc), `"${a.metin}" adımının ardı`).toBe(true);
    if (!await sonucVarMi(k, a.sonuc)) await ek.click({ timeout: BASMA_SINIRI_MS });
  }
  await beklentiler(k, a.sonuc, `"${a.metin}" adımının sonucu`);
}

export async function gosterimiYap(k: Kok, tanim: GosterimTanimi, bolumAc?: (bolum: number) => Promise<void>): Promise<void> {
  for (const [i, bolum] of tanim.bolumler.entries()) {
    await bolumAc?.(i);
    await beklentiler(k, tanim.hazir, 'ekran hazır');
    for (const a of bolum.adimlar) await test.step(a.metin, () => adimiYap(k, a));
    await beklentiler(k, bolum.son, `"${bolum.baslik}" bölümünün sonu`);
  }
}
