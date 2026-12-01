import type { Locator, Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4095: Planlama ekle formları ortak form düzeninde (4088). Etiket alanın üstünde, düğme alanlardan sonra kendi satırında ve sağda (telefonda
// tam genişlik); eksik gönderimde hata alanın hemen altında ve görünür, imleç o alanda. Çalışma okuması uydurma çalışmayla cevaplanır
// (veritabanına yazılmaz); hiçbir adım yazma göndermez.
test.use({ hesap: 'ornek.yonetici' });

const UYDURMA = {
  surum: 2, dataVer: 1, ekMesai: [], down: [],
  D: {
    meta: { baslangic: '2026-01-05' },
    vardiyalar: [{ id: 'V1', bas: '08:00', bit: '16:00', molalar: [] }],
    calismaGunleri: { pzt: ['V1'], sal: ['V1'], car: ['V1'], per: ['V1'], cum: ['V1'], cmt: [], paz: [] },
    tezgahlar: [{ id: 'T1', ad: 'ORN-torna', grup: 'TORNA', ucret: 100, verim: 1 }],
    urunler: [{ id: 'U1', ad: 'ORN-mil', netKg: 1, rota: [{ k: '10', ad: 'Tornalama', tezgahlar: [{ id: 'T1', cevrim: 60 }] }] }],
    siparisler: [{ id: 'S1', urun: 'U1', adet: 2, termin: '2026-01-09 16:00', gelir: 1000 }],
    maliyetSis: { kalemler: [{ id: 'K1', ad: 'ORN-kira', tur: 'kira', aylik: 3000, anahtar: 'esit', kapsam: '' }], tez: { T1: { bedel: 120000, omur: 10, hurda: 0 } } },
  },
  plan: { dataVer: 1, ops: { 'S1.10': { id: 'S1.10', job: 'S1', m: 'T1', S: 8, C: 10, su: 0, run: 2 } }, J: { S1: { C: 10, T: 0 } } },
};

const kutu = async (l: Locator) => { const b = await l.boundingBox(); if (!b) throw new Error('kutu yok'); return b; };

// Düğme alanların altında kendi satırında, sağ kenarı formun sağ kenarında; telefonda formun tamamını kaplar.
async function dugmeDuzeni(page: Page, form: Locator, dugme: string) {
  const f = await kutu(form), d = await kutu(form.getByRole('button', { name: dugme }));
  const sonAlan = await kutu(form.locator('.tc-psf-alanlar'));
  expect(d.y).toBeGreaterThanOrEqual(sonAlan.y + sonAlan.height - 1);
  expect(Math.abs(d.x + d.width - (f.x + f.width))).toBeLessThanOrEqual(1);
  if ((page.viewportSize()?.width ?? 1280) < 768) expect(Math.abs(d.width - f.width)).toBeLessThanOrEqual(1);
}

// Etiket alanın üstünde; ileti alanın hemen altında, ekranda görünür.
async function alanAltindaHata(alan: Locator, etiket: Locator, ileti: Locator) {
  await expect(alan).toHaveAttribute('aria-invalid', 'true');
  await expect(alan).toBeFocused();
  await expect(ileti).toBeInViewport();
  const [a, e, i] = [await kutu(alan), await kutu(etiket), await kutu(ileti)];
  expect(e.y + e.height).toBeLessThanOrEqual(a.y + 1);
  expect(i.y).toBeGreaterThanOrEqual(a.y + a.height - 1);
  expect(i.y - (a.y + a.height)).toBeLessThan(40);
}

test.describe('4095 Planlama formları', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/plan/planlama-calismasi', (r) => r.fulfill({ json: { calisma: UYDURMA, surum: null } }));
    await page.clock.setSystemTime(new Date('2026-01-06T07:00:00+03:00'));
  });

  test('Genel gider: gider kalemi formu etiketli; boş gönderimde hata kalem adının altında', async ({ page, ag, ac }) => {
    await ac('/plan/giderler');
    const kap = page.locator('[data-gorunum="giderler"]');
    await expect(kap.getByRole('heading', { name: 'Genel gider', level: 2 })).toBeVisible({ timeout: 20_000 });
    await kap.getByText('Tüm satırlar').click();
    const form = kap.getByRole('form', { name: 'Gider kalemi ekle' });
    await form.scrollIntoViewIfNeeded();
    await dugmeDuzeni(page, form, 'Ekle');
    await form.getByRole('button', { name: 'Ekle' }).click();
    await alanAltindaHata(form.getByLabel(/^Kalem adı/), form.locator('label', { hasText: 'Kalem adı' }), form.getByText('Kalem adı girin.', { exact: true }));
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });

  test('Takvim: arıza formunda bitiş başlangıçtan önceyse hata bitişin altında; düğme kendi satırında', async ({ page, ag, ac }) => {
    await ac('/plan/veri?bolum=takvim');
    const form = page.getByRole('form', { name: 'Arıza ya da bakım ekle' });
    await expect(form).toBeVisible({ timeout: 20_000 });
    await form.scrollIntoViewIfNeeded();
    await dugmeDuzeni(page, form, 'Arıza ya da bakım ekle');
    const bas = form.getByLabel('Başlangıç'), bit = form.getByLabel('Bitiş');
    await bit.fill(await bas.inputValue());
    await form.getByRole('button', { name: 'Arıza ya da bakım ekle' }).click();
    await alanAltindaHata(bit, form.locator('label', { hasText: 'Bitiş' }), form.getByText('Bitiş başlangıçtan sonra olmalı.', { exact: true }));
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });
});
