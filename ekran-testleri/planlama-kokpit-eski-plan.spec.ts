import type { Page, Route } from '@playwright/test';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// Kart 4857: plan kurulduktan sonra beklemişse canlıya alma şeridi kaç işin başlama saatinin geçtiğini söyler, karar düğmeleri kapanır;
// "Planı güncelle" bütün işleri kişinin taslağında yeniden dizer, uyarı kalkar ve karar açılır. 360, 768 ve 1280'de uyarı ve düğme okunur,
// sayfa yatay taşmaz. Çalışma, taslak ve önizleme ağ katmanında uydurmadır (page.route); veritabanına yazılmaz.
test.use({ hesap: 'ornek.yonetici' });

type Yer = { job: string; m: string; S: number; C: number };
const ESKI: Record<string, Yer> = { 'S1.a1': { job: 'S1', m: 'M1', S: 8, C: 14 }, 'S2.a1': { job: 'S2', m: 'M2', S: 9, C: 21 } };
const YENI: Record<string, Yer> = { 'S1.a1': { job: 'S1', m: 'M1', S: 10, C: 16 }, 'S2.a1': { job: 'S2', m: 'M2', S: 10, C: 22 } };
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
// Yazılmış, dizilmemiş komut planı bekletir (sunucu bütün planı '*' ile bekleyene koyar); dizme temizler.
const bekleyen = [{ id: 'ORN-b', ne: 'Yeniden planlama istendi', ayrinti: '', kim: '', t: 0, isler: ['*'], geri: null }];
const json = (r: Route, v: unknown) => r.fulfill({ json: v });
const iso = (S: number) => new Date(Date.parse('2026-10-19T00:00:00+03:00') + S * 3_600_000).toISOString();
async function sunucu(page: Page) {
  const s = { surum: 0, komutlar: [] as unknown[], dizildi: false };
  const ops = () => (s.dizildi ? YENI : ESKI);
  const cevap = () => ({
    taslak: s.komutlar.length === 0 ? null : { surum: s.surum, tabanSurum: 1, satirlar: [...s.komutlar.map((komut) => ({ komut, ne: 'Bütün plan baştan kuruldu', t: 0, hata: null })), ...(s.dizildi ? [{ komut: { tur: 'diz', isler: ['*'] }, ne: 'Plan yeniden dizildi', t: 0, hata: null }] : [])] },
    calisma: { ...calisma(ops()), ...(s.komutlar.length > 0 && !s.dizildi ? { dataVer: 4, bekleyen } : {}) }, surum: 1,
  });
  await page.route('**/api/plan/planlama-calismasi/duzenleyen', (r) => json(r, { kisiId: null, kisi: null, zaman: null, surum: null }));
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: calisma(ESKI), surum: 1 }));
  await page.route('**/api/plan/planlama-calismasi/canli-farki?*', (r) => json(r, {
    planSurumu: 3, ayni: false, yayinda: false, guncel: true, tasinan: 2, tezgah: 0, sira: 2, yeni: 0, eksik: 0, yazilamaz: [],
    isler: Object.entries(ops()).map(([k, x], n) => {
      const yer = (S: number) => ({ kaynak: { tur: 'makine', id: n + 1 }, baslangic: iso(S), bitis: iso(S + 6) });
      return { anahtar: `${x.job}|10`, k, tur: 'sira', eski: yer(30), yeni: yer(x.S) };
    }),
    gonderme: { calismaSurumu: 1, taslakSurumu: s.komutlar.length === 0 ? null : s.surum, komut: s.komutlar.length, bozuk: [], secim: false },
  }));
  await page.route('**/api/plan/planlama-calismasi/gonderme-onizlemesi', (r) => json(r, {
    kapali: [], kilitYetkisi: true, oneri: null, oneriNedeni: null, ihlaller: [], planEskidi: s.dizildi ? null : { adet: 2, baslangic: iso(8), dakika: 120 },
  }));
  await page.route('**/api/plan/taslagim', (r) => json(r, cevap()));
  await page.route('**/api/plan/taslagim/**', (r) => {
    const yol = new URL(r.request().url()).pathname;
    if (yol.endsWith('/degerlendirme')) return json(r, { is: '00000000-0000-4000-8000-0000000000a1' });
    if (yol.endsWith('/komut')) { s.komutlar.push((r.request().postDataJSON() as { komut: unknown }).komut); s.surum += 1; }
    if (yol.endsWith('/diz')) { s.dizildi = true; s.surum += 1; }
    return json(r, cevap());
  });
  await page.route('**/api/plan/planlama-degerlendirmesi/*', (r) => json(r, {
    durum: 'bitti', cevap: { dataVer: 3, baslangic: '2026-10-19', simdi: 10, sonuc: { tur: 'plan-uygula', plan: calisma(YENI).plan } },
  }));
  return s;
}
async function seritAc(page: Page, ac: (yol: string) => Promise<void>) {
  await page.clock.setSystemTime(new Date('2026-10-19T10:00:00+03:00'));
  await ac('/plan?sayfa=onay');
  const serit = page.locator('.tc-pyq').getByRole('region', { name: 'Canlıya alma', exact: true });
  await expect(serit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  await expect(karsilama).toHaveCount(0);
  return serit;
}

test('Kokpit 4857: eskimiş plan şeritte söylenir, karar kapalıdır; Planı güncelle sonrası uyarı kalkar ve karar açılır; taşma yok', async ({ page, ac, ag }, bilgi) => {
  const s = await sunucu(page);
  const serit = await seritAc(page, ac);
  const uyari = serit.getByRole('alert').filter({ hasText: 'Plan eskidi' });
  await expect(uyari).toContainText('başlama saati geçmiş 2 iş başlamadı (en eskisi 19.10 Pzt 08:00)');
  for (const ad of ['Canlıya al', 'Onaya gönder']) await expect(serit.getByRole('button', { name: ad, exact: true })).toBeDisabled();
  await expect(serit.getByText('Plan güncellenince açılır.')).toBeVisible();
  const dugme = uyari.getByRole('button', { name: 'Planı güncelle' });
  await dugme.scrollIntoViewIfNeeded();
  await expect(dugme).toBeInViewport();
  // Düğme metnin yanına takılmaz, altında kendi satırındadır.
  expect(await dugme.evaluate((el) => {
    const m = document.createRange();
    m.selectNodeContents(el.previousSibling!);
    return el.getBoundingClientRect().top - m.getBoundingClientRect().bottom;
  })).toBeGreaterThanOrEqual(0);
  await expect(serit.getByText('Plan güncel veriyle kuruldu')).toHaveCount(0);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4857-uyari-${bilgi.project.name}.png` });
  await dugme.click();
  await expect(uyari).toHaveCount(0);
  await expect(serit.getByRole('button', { name: 'Canlıya al', exact: true })).toBeEnabled();
  expect(s.komutlar).toEqual([{ tur: 'yeniden-planla', isler: ['*'] }]);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4857-guncel-${bilgi.project.name}.png` });
  expect(ag.hatalar).toEqual([]);
});

test('Kokpit 4857: %130 yazıda uyarı ve düğme okunur, taşma yok', async ({ page, ac, ag }) => {
  await yazi130(page);
  await sunucu(page);
  const serit = await seritAc(page, ac);
  const dugme = serit.getByRole('alert').filter({ hasText: 'Plan eskidi' }).getByRole('button', { name: 'Planı güncelle' });
  await dugme.scrollIntoViewIfNeeded();
  await expect(dugme).toBeInViewport();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});
