import type { Page, Route } from '@playwright/test';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5184: canlıya alma planı sunucuda yeniden dizer; saati Kokpit'tekinden ayrılacak işler ve termin durumu değişen emirler canlıya almadan önce
// şeritte okunur, karar düğmeleri açık kalır. 360, 768, 1280 ve %130 yazıda sayfa yatay taşmaz. Çalışma ve önizleme ağ katmanında uydurmadır
// (page.route); veritabanına yazılmaz.
test.use({ hesap: 'ornek.yonetici' });

type Yer = { job: string; m: string; S: number; C: number };
const ESKI: Record<string, Yer> = { 'S1.a1': { job: 'S1', m: 'M1', S: 8, C: 14 }, 'S2.a1': { job: 'S2', m: 'M2', S: 9, C: 21 } };
const calisma = (ops: Record<string, Yer>) => ({
  surum: 2, dataVer: 3, w: { dondurma: 0 }, locks: {}, down: [], ekMesai: [], kapali: [], kisitSurum: 2,
  D: {
    meta: { baslangic: '2026-10-19' },
    siparisler: ['S1', 'S2'].map((id) => ({ id, urun: 'U1', adet: 6, termin: '2026-10-23 17:00' })),
    urunler: [{ id: 'U1', ad: 'ORN-Deneme burc', rota: [{ k: 'a1', ad: 'Torna', tezgahlar: [{ id: 'M1', cevrim: 60 }, { id: 'M2', cevrim: 60 }] }] }],
    tezgahlar: [{ id: 'M1', kod: 'ORN-T1', ad: 'Deneme torna 1' }, { id: 'M2', kod: 'ORN-T2', ad: 'Deneme torna 2' }],
    vardiyalar: [{ id: '1', bas: '00:00', bit: '23:59', molalar: [] }],
    calismaGunleri: { pzt: ['1'], sal: ['1'], car: ['1'], per: ['1'], cum: ['1'], cmt: ['1'], paz: [] },
  },
  plan: { dataVer: 3, ops, warn: [], ozet: { wT: 0, T: 0, late: 0 }, J: { S1: { C: ops['S1.a1']!.C, T: 0 }, S2: { C: ops['S2.a1']!.C, T: 0 } } },
});
const json = (r: Route, v: unknown) => r.fulfill({ json: v });
const iso = (S: number) => new Date(Date.parse('2026-10-19T00:00:00+03:00') + S * 3_600_000).toISOString();
const aralik = (S: number, sure: number) => ({ baslangic: iso(S), bitis: iso(S + sure) });
const SAAT_FARKI = {
  isler: [10, 20, 30, 40, 50, 60, 70].map((opNo, n) => ({ emirNo: 'ORN-E-1', opNo, k: null, kokpit: aralik(8 + n * 4, 3), canli: aralik(12 + n * 4, 3) })),
  emirler: [
    { emirNo: 'ORN-E-1', termin: '2026-10-20', gecikir: true, kokpit: iso(35), canli: iso(63) },
    { emirNo: 'ORN-E-2', termin: '2026-10-20', gecikir: false, kokpit: iso(57), canli: iso(38) },
  ],
};
async function seritAc(page: Page, ac: (yol: string) => Promise<void>) {
  await page.route('**/api/plan/planlama-calismasi/duzenleyen', (r) => json(r, { kisiId: null, kisi: null, zaman: null, surum: null }));
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: calisma(ESKI), surum: 1 }));
  await page.route('**/api/plan/planlama-calismasi/canli-farki?*', (r) => json(r, {
    planSurumu: 3, ayni: false, yayinda: false, guncel: true, tasinan: 2, tezgah: 0, sira: 2, yeni: 0, eksik: 0, yazilamaz: [],
    isler: Object.entries(ESKI).map(([k, x], n) => {
      const yer = (S: number) => ({ kaynak: { tur: 'makine', id: n + 1 }, baslangic: iso(S), bitis: iso(S + 6) });
      return { anahtar: `${x.job}|10`, k, tur: 'sira', eski: yer(30), yeni: yer(x.S) };
    }),
    gonderme: { calismaSurumu: 1, taslakSurumu: null, komut: 0, bozuk: [], secim: false },
  }));
  await page.route('**/api/plan/planlama-calismasi/gonderme-onizlemesi', (r) => json(r, {
    kapali: [], kilitYetkisi: true, oneri: null, oneriNedeni: null, ihlaller: [], saatFarki: SAAT_FARKI,
  }));
  await page.route('**/api/plan/taslagim', (r) => json(r, { taslak: null, calisma: calisma(ESKI), surum: 1 }));
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan?sayfa=onay');
  const serit = page.locator('.tc-pyq').getByRole('region', { name: 'Canlıya alma', exact: true });
  await expect(serit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  await expect(karsilama).toHaveCount(0);
  return serit;
}

for (const buyuk of [false, true]) {
  test(`Kokpit 5184: canlıda ayrılacak saatler ve termin durumu değişen emirler okunur, karar açık kalır, taşma yok${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac, ag }, bilgi) => {
    if (buyuk) await yazi130(page);
    const serit = await seritAc(page, ac);
    const kart = serit.getByRole('status', { name: "Kokpit'ten ayrılan saatler" });
    // Gecikecek emir açıkta yazar; ayrılan saatler özetteki sayıya basınca Ayrıntı'da açılır.
    await expect(serit.getByRole('region', { name: 'Yeni geciken emirler' })).toContainText('Canlıda 1 emir gecikir');
    await expect(kart).toBeHidden();
    await serit.getByRole('button', { name: '7 iş canlıda ayrı saatte' }).click();
    await expect(serit.getByText('Canlıda 1 emir artık gecikmez')).toBeVisible();
    await expect(kart.getByRole('listitem')).toHaveCount(5);
    await kart.evaluate((x) => { x.scrollIntoView({ block: 'start' }); });
    const ad = `/tmp/tmiv2-ekran/5184-${bilgi.project.name}${buyuk ? '-130' : ''}`;
    await page.screenshot({ path: `${ad}-saat-farki.png` });
    await kart.getByRole('button', { name: '2 tane daha' }).click();
    await expect(kart.getByRole('listitem')).toHaveCount(7);
    await expect(serit.getByRole('button', { name: 'Canlıya al', exact: true })).toBeEnabled();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${ad}-hepsi.png` });
    expect(ag.hatalar).toEqual([]);
  });
}
