import type { Page, Route } from '@playwright/test';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// Kart 4302: yeni çalışma bütün kısıtlar kapalı başlar (3414-4 b); personel ya da yetkinlik kısıtı kapalıyken Kokpit planın üstünde uyarı ve
// kısıtı açma kısayolu gösterir. Kısayol kısıtı taslağa yazar, planı kendiliğinden dizmez; uyarı kalkar. Kısıtlar açık çalışmada uyarı yoktur.
// 360, 768 ve 1280'de uyarı metni kesilmeden okunur, düğme ekrandadır, sayfa yatay taşmaz. Çalışma ve taslak ağ katmanında uydurmadır
// (page.route, ORN- veri); veritabanına yazılmaz. kisitSurum 2: yoksa eski çalışma sayılır ve personel kısıtı kendiliğinden kapalı okunur.
test.use({ hesap: 'ornek.yonetici' });

type Komut = { tur: string } & Record<string, unknown>;
const UYARI = 'Personel kısıtı kapalı: makine başındaki kişi meşgul sayılmaz; aynı saatte ona başka iş de verilebilir.';
const OPS = { 'S1.a1': { job: 'S1', m: 'M1', S: 10, C: 16 }, 'S2.a1': { job: 'S2', m: 'M2', S: 8, C: 20 } };
const calisma = (kapali: string[]) => ({
  surum: 2, dataVer: 3, w: { dondurma: 4 }, locks: {}, down: [], ekMesai: [], kapali, kisitSurum: 2,
  D: {
    meta: { baslangic: '2026-10-19' },
    siparisler: ['S1', 'S2'].map((id) => ({ id, urun: 'U1', adet: 6, termin: '2026-10-23 17:00' })),
    urunler: [{ id: 'U1', ad: 'ORN-Deneme burc', rota: [{ k: 'a1', ad: 'Torna', tezgahlar: [{ id: 'M1', cevrim: 60 }, { id: 'M2', cevrim: 60 }] }] }],
    tezgahlar: [{ id: 'M1', kod: 'ORN-T1', ad: 'Deneme torna 1' }, { id: 'M2', kod: 'ORN-T2', ad: 'Deneme torna 2' }],
    vardiyalar: [{ id: '1', bas: '00:00', bit: '23:59', molalar: [] }],
    calismaGunleri: { pzt: ['1'], sal: ['1'], car: ['1'], per: ['1'], cum: ['1'], cmt: ['1'], paz: [] },
  },
  plan: { dataVer: 3, ops: OPS, warn: [], ozet: { wT: 0, T: 0, late: 0 }, J: { S1: { C: 16, T: 0 }, S2: { C: 20, T: 0 } } },
});
const json = (r: Route, v: unknown) => r.fulfill({ json: v });
async function sunucu(page: Page, kapali: string[]) {
  const s = { surum: 0, satirlar: [] as { komut: Komut; ne: string; t: number; hata: null }[], kapali: [...kapali], yollar: [] as string[] };
  const cevap = () => ({ taslak: s.satirlar.length === 0 ? null : { surum: s.surum, tabanSurum: 1, satirlar: s.satirlar }, calisma: calisma(s.kapali), surum: 1 });
  await page.route('**/api/plan/planlama-calismasi/duzenleyen', (r) => json(r, { kisiId: null, kisi: null, zaman: null, surum: null }));
  await page.route('**/api/plan/planlama-calismasi/gonderme-onizlemesi', (r) => json(r, { kapali: [], kilitYetkisi: true, oneri: null, oneriNedeni: null, ihlaller: [] }));
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: calisma(kapali), surum: 1 }));
  await page.route('**/api/plan/taslagim', (r) => json(r, cevap()));
  await page.route('**/api/plan/taslagim/**', (r) => {
    const yol = new URL(r.request().url()).pathname;
    s.yollar.push(yol);
    if (yol.endsWith('/komut')) {
      const k = (r.request().postDataJSON() as { komut: Komut }).komut;
      const ac = (k['ayar'] as { ac?: string[] } | undefined)?.ac ?? [];
      s.kapali = s.kapali.filter((x) => !ac.includes(x));
      s.satirlar.push({ komut: k, ne: 'Plan ayarı', t: 0, hata: null }); s.surum += 1;
    }
    return json(r, cevap());
  });
  return s;
}
async function kokpitAc(page: Page, ac: (yol: string) => Promise<void>) {
  await page.clock.setSystemTime(new Date('2026-10-19T10:00:00+03:00'));
  await ac('/plan/kokpit');
  await expect(page.locator('.tc-pyq')).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
}

test('Kokpit 4302: personel kısıtı kapalıyken uyarı ve Kısıtları aç; açınca uyarı kalkar, plan dizilmez; okunur, taşma yok', async ({ page, ac, ag }, bilgi) => {
  const s = await sunucu(page, ['personel', 'yetkin', 'tatil']);
  await kokpitAc(page, ac);
  const kutu = page.locator('[data-personel-uyari]');
  await expect(kutu).toBeVisible();
  // 4662: sade düzende araç satırında tek çip; uyarının tam metni ve kapalı kısıtlar ipucundadır.
  await expect(kutu).toContainText('Personel kısıtı kapalı');
  await expect(kutu).toHaveAttribute('title', `${UYARI} Kapalı: Operatör sayısı, Operatör yetkinliği (tezgâh grubu).`);
  const dugme = kutu.getByRole('button', { name: 'Kısıtları aç' });
  await expect(dugme).toBeInViewport();
  // Okunur: başlık kesilmez (kutusundan taşmaz), sayfa yatay taşmaz.
  const baslik = kutu.locator('b');
  expect(await baslik.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4302-uyari-${bilgi.project.name}.png` });

  await dugme.click();
  await expect(kutu).toHaveCount(0);
  expect(s.yollar.filter((y) => y.endsWith('/komut'))).toHaveLength(1);
  expect(s.satirlar[0]?.komut).toMatchObject({ tur: 'ayar', ayar: { ac: ['personel', 'yetkin'], kapat: [] } });
  // Plan kendiliğinden dizilmez: değerlendirme ve dizme istenmez.
  expect(s.yollar.some((y) => y.endsWith('/degerlendirme') || y.endsWith('/diz'))).toBe(false);
  await expect(page.getByText(/Plan bu kısıtla yeniden hesaplanmadı/)).toBeVisible();
  expect(ag.hatalar).toEqual([]);
});

test('Kokpit 4302: %130 yazıda uyarı okunur, taşma yok', async ({ page, ac, ag }) => {
  await yazi130(page);
  await sunucu(page, ['personel']);
  await kokpitAc(page, ac);
  const kutu = page.locator('[data-personel-uyari]');
  await expect(kutu).toContainText('Personel kısıtı kapalı');
  await expect(kutu).toHaveAttribute('title', new RegExp(`^${UYARI.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  const dugme = kutu.getByRole('button', { name: 'Kısıtı aç' });
  await dugme.scrollIntoViewIfNeeded();
  await expect(dugme).toBeInViewport();
  expect(await kutu.locator('b').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

test('Kokpit 4302: kısıtlar açık çalışmada uyarı yok', async ({ page, ac, ag }) => {
  await sunucu(page, ['tatil']);
  await kokpitAc(page, ac);
  await expect(page.locator('.tc-pyq-ust, .tc-pyq-ust-sade').first()).toBeVisible();
  await expect(page.locator('[data-personel-uyari]')).toHaveCount(0);
  expect(ag.hatalar).toEqual([]);
});
