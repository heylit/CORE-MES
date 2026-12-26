import type { Page } from '@playwright/test';
import { expect, test, yazi130 } from './ortak.ts';
import { EMIR, sahteTerminal, type SahteKayit } from './sahte-terminal.ts';
import { tasmaOlc } from './tasma.ts';

// 5148 D3: başlatmadan önceki soruların tek sayfası. İş ve kurallar tarayıcıda uydurulur (ORN- sentetik); kayıt sunucuya yazılmaz.
test.use({ hesap: 'ornek.operator1' });
const DOKUNMA = 44;
const madde = (id: number, ad: string) => ({ id, sira: id, ad, aciklama: null, asama: 'on_hazirlik', zorunlu: true, kontrol: null, tamam: false, tamamlayan: null, tamamlanma: null, kanit: null, gecenNot: null, buNot: null, talimat: null });
const kart = (id: number) => ({ id, uretimEmriId: EMIR, etiket: `ORN-UL-${String(id)}`, lotNo: 'ORN-LT', malzemeKod: 'ORN-MLZ', malzemeAd: 'ORN çubuk Ø50', adet: 10, birim: 'adet', verilen: '20', istasyondaSatirVar: true, sayilan: null, sinir: null });
const ayar = (anahtar: string, deger: string) => ({ ayar: { anahtar: `uretim-emirleri.${anahtar}`, tur: 'secim', deger, baslik: 'B', aciklama: 'A', secenekler: [] }, guncelleyen: null, zaman: null });

async function beslemeKur(page: Page, { kural = 'sor', bozuk = false }: { kural?: string; bozuk?: boolean } = {}): Promise<{ kayit: SahteKayit; gecisler: string[] }> {
  const gecisler: string[] = [];
  const kayit = await sahteTerminal(page, { mc: '', rules: { warns: [{ id: 'w1', t: 'ORN ayna basıncını 20 bara düşür', lvl: 'crit', when: 'start', n: 1, ack: true }] } }, { durum: 'queued', maddeler: [madde(1, 'ORN aparatı bağla'), madde(2, 'ORN soğutma sıvısını ölç')] });
  await page.route(/\/api\/arkon\/belgeler\/kv\/plant(\?.*)?$/, async (r) => {
    const c = await r.fetch();
    const j = await c.json() as { belge: { govde: { v: { mcs: { id: string; name: string; st: string }[] } } } };
    for (const kod of ['ORN-CNC-T8', 'ORN-CNC-T9']) j.belge.govde.v.mcs.push({ id: kod, name: `Örnek ${kod}`, st: 'ORN-TORNA-1' });
    await r.fulfill({ response: c, json: j });
  });
  await page.route(/\/api\/uretim-emirleri\/terminal-kurallari$/, (r) => r.fulfill({ json: { ayarlar: [ayar('terminal-talimat-eksigi', kural), ayar('terminal-kartsiz-baslatma', 'gec')], maddeler: [], yazabilir: false, gevsek: 0, sonYediGunGecis: 0 } }));
  await page.route('**/api/arkon/refakat-kartlari*', (r) => r.fulfill({ json: { kartlar: [kart(1), kart(2)] } }));
  await page.route('**/api/arkon/makine-ayrimlari*', (r) => r.fulfill({ json: { planMakinesi: null, ayrimlar: [] } }));
  for (const yol of ['terminal-gecis', 'talimat-atlama']) await page.route(`**/api/uretim-emirleri/${String(EMIR)}/${yol}`, (r) => {
    if (bozuk) return r.fulfill({ status: 503, json: { hata: { kod: 'HATA', mesaj: 'ORN sunucuya ulaşılamadı.' } } });
    gecisler.push(yol);
    return r.fulfill({ json: { kayitId: 1 } });
  });
  return { kayit, gecisler };
}
async function sayfayiAc(page: Page, git: (yol: string) => Promise<void>) {
  await git('/uretim-terminali');
  await expect(page.getByText('ORN aparatı bağla').first()).toBeVisible({ timeout: 20_000 });
  const buyuk = page.locator('.tc-ie-buyuk:not([data-kilitli], :disabled)');
  await expect(buyuk).toContainText('Başlat');
  await buyuk.click();
  const p = page.getByRole('dialog', { name: 'Başlamadan önce' });
  await expect(p).toBeVisible();
  return p;
}

test('dört soru tek sayfada cevaplanır; tek başlatma ve kayıtlar Başlat\'ta yazılır', async ({ page, ac }) => {
  const { kayit, gecisler } = await beslemeKur(page);
  const p = await sayfayiAc(page, ac);
  const alt = p.locator('.tc-pencere-alt .tc-dugme').last();
  await expect(alt).toHaveText('Makine seç');
  await p.getByRole('radio', { name: /ORN-CNC-T9/ }).click();
  await expect(alt).toHaveText('Gerekçe yaz');
  await p.getByLabel(/Eksik maddeyle/).fill('ORN aparat serviste');
  await expect(alt).toHaveText('Uyarıyı oku');
  await p.getByRole('button', { name: 'Okudum, anladım' }).click();
  await expect(alt).toHaveText('Malzemeyi seç');
  await p.getByRole('button', { name: /ORN-UL-2/ }).click();
  await expect(alt).toHaveText("ORN-CNC-T9'da başlat");
  expect([gecisler, kayit.olaylar]).toEqual([[], []]);
  await alt.dblclick();
  await expect.poll(() => kayit.olaylar.length, { timeout: 20_000 }).toBe(1);
  await page.waitForTimeout(1200);
  expect(kayit.olaylar).toMatchObject([{ state: 'running', mc: 'ORN-CNC-T9', refakatPartisiId: 2 }]);
  expect(gecisler).toEqual(['terminal-gecis', 'talimat-atlama']);
  await expect(p).toHaveCount(0);
});

test('alttaki tuş ilk eksiğe götürür; gerekçe yazılamazsa hata tuşun üstünde görünür', async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'ölçü testte verilir');
  await page.setViewportSize({ width: 360, height: 640 });
  const { kayit } = await beslemeKur(page, { bozuk: true });
  const p = await sayfayiAc(page, ac);
  const alt = p.locator('.tc-pencere-alt .tc-dugme').last();
  await p.getByRole('radio', { name: /ORN-CNC-T9/ }).click();
  await p.getByLabel(/Eksik maddeyle/).fill('ORN aparat serviste');
  await p.getByRole('button', { name: 'Okudum, anladım' }).click();
  await p.locator('.tc-pencere-govde').evaluate((e) => { e.scrollTop = 0; });
  await expect(alt).toHaveText('Malzemeyi seç');
  await alt.click();
  await expect(p.getByRole('region', { name: 'Malzeme' }).getByRole('heading')).toBeInViewport();
  await p.getByRole('button', { name: /ORN-UL-2/ }).click();
  await alt.click();
  await expect(p.getByRole('alert').filter({ hasText: 'İş başlamadı' })).toBeInViewport({ ratio: 1 });
  await expect(alt).toBeInViewport({ ratio: 1 });
  expect(kayit.olaylar).toEqual([]);
});

for (const [ad, en, boy, buyuk] of [['360x640', 360, 640, false], ['360 %130', 360, 780, true], ['768', 768, 1024, false], ['1280x720', 1280, 720, false]] as const) test(`${ad}: Başlat ve ilk eksik kaydırmadan görünür, taşma yok, tuşlar dokunma ölçüsünde`, async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'ölçü testte verilir');
  await page.setViewportSize({ width: en, height: boy });
  if (buyuk) await yazi130(page);
  await beslemeKur(page);
  const p = await sayfayiAc(page, ac);
  await expect(p.locator('.tc-pencere-alt .tc-dugme').last()).toBeInViewport({ ratio: 1 });
  const olcu = await tasmaOlc(page);
  expect([olcu.belgeFazla, olcu.anaFazla, olcu.kirpilan]).toEqual([0, 0, []]);
  expect(await p.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  expect(await p.locator('button:visible').evaluateAll((l, enAz) => l.filter((e) => e.closest('.tc-pencere-ust') === null).map((e) => [e.textContent, Math.round(e.getBoundingClientRect().height)] as const).filter((x) => x[1] < enAz), DOKUNMA)).toEqual([]);
});
