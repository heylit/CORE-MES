import type { FrameLocator, Locator, Page } from '@playwright/test';
import type { Adim, Beklenti, GosterimTanimi, Hedef } from '../istemci/src/ortak/gosterim/tipler.ts';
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
  // Açılan menünün satırı ve sekme de düğmedir, rolleri menuitem ve tab'dır.
  return yer.getByRole('button', ad).or(yer.getByRole('menuitem', ad)).or(yer.getByRole('tab', ad)).filter({ visible: true });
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
    else if ('alan' in b) await expect.poll(() => alanDegeri(alan(k, b.alan), b.deger), ne).toBe(b.deger);
    else if ('metin' in b) await expect(k.locator(b.secici).filter({ visible: true }).first(), ne).toHaveText(b.metin);
    else await expect(k.locator(b.secici).filter({ visible: true }).filter({ hasText: b.icerir }).first(), ne).toBeVisible();
  }
}

export async function adimiYap(k: Kok, a: Adim): Promise<void> {
  await expect(hedef(k, a.hedef), `"${a.metin}" adımının hedefi`).toHaveCount(1);
  if (a.eylem === undefined) return;
  if (a.eylem === 'yaz') {
    const e = hedef(k, a.hedef);
    await e.click({ timeout: BASMA_SINIRI_MS });
    await e.fill('');
    await e.pressSequentially(a.deger);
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
  const yer = a.hedef.pencere === true ? { pencere: true as const } : {};
  const sira: Hedef[] = [...Array.from({ length: a.kez ?? 1 }, () => a.hedef), ...(a.sonraki ?? []).map((dugme) => ({ dugme, tam: true as const, ...yer }))];
  for (const h of sira) await hedef(k, h).click({ timeout: BASMA_SINIRI_MS, ...(a.eylem === 'tut' ? { delay: TUTMA_MS } : {}) });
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
