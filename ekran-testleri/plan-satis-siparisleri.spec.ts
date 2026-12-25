import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// Planlama, Satış siparişleri (kart 5121). Çalışma ve bağ okuması sentetiktir (örnek veride çözülmüş plan yoktur); kaydedilen günün cevabı
// da karşılanır, veritabanına yazılmaz. Her test 360, 768 ve 1280 genişlikte koşar. Değerler uydurmadır.
test.use({ hesap: 'ornek.yonetici' });

const CALISMA = {
  surum: 2, dataVer: 3, simdi: 7,
  D: {
    meta: { baslangic: '2099-03-02' },
    siparisler: [{ id: '10', urun: 'U1', adet: 10, termin: '2099-03-04 22:00' }, { id: '20', urun: 'U2', adet: 4, termin: '2099-03-20 17:00' }, { id: '30', urun: 'U2', adet: 4, termin: '2099-03-21 17:00', havuz: true }],
    urunler: [
      { id: 'U1', ad: 'ORNEK Mil', rota: [{ k: 'a1', ad: 'Torna', tezgahlar: [{ id: 'M1', ayar: 0, cevrim: 60 }] }, { k: 'a2', ad: 'Kaplama', fason: 'F1', bag: [['a1', 'b']] }] },
      { id: 'U2', ad: 'ORNEK Burç', rota: [{ k: 'b1', ad: 'Freze', tezgahlar: [{ id: 'M1', ayar: 0, cevrim: 60 }] }] },
    ],
    tezgahlar: [{ id: 'M1', ad: 'ORNEK Torna', kod: 'ORN-T1' }], fasoncular: [{ id: 'F1', ad: 'ORNEK Fason', sureGun: 2 }],
  },
  plan: {
    dataVer: 3, ozet: {}, warn: [],
    ops: { '10.a1': { job: '10', m: 'M1', S: 8, C: 20 }, '10.a2': { job: '10', m: '@F1', S: 20, C: 80, fas: 1 }, '20.b1': { job: '20', m: 'M1', S: 20, C: 30 } },
    J: { 10: { C: 80, T: 10 }, 20: { C: 30, T: 0 } },
  },
};
const BAG = Object.fromEntries(['10', '20', '30'].map((id, i) => [id, { siparis: String(i + 7), no: `ORN-SS-${String(i + 7)}`, musteri: 'ORNEK Müşteri', kalem: 1 }]));

async function kur(page: Page): Promise<unknown[]> {
  const yazilan: unknown[] = [];
  await page.route('**/api/plan/planlama-calismasi', (r) => r.fulfill({ json: { calisma: CALISMA, surum: 1 } }));
  await page.route('**/api/plan/planlama-kayitlari/yaz', (r) => {
    const g = r.request().postDataJSON() as { anahtar: string; bicim: string; deger: unknown; beklenenSurum: number | null };
    yazilan.push(g);
    return r.fulfill({ json: { kayit: { anahtar: g.anahtar, bicim: g.bicim, deger: g.deger, surum: (g.beklenenSurum ?? 0) + 1 } } });
  });
  await page.route('**/api/plan/planlama-kaynagi', async (r) => {
    const c = await r.fetch(); const g = (await c.json()) as Record<string, unknown>;
    await r.fulfill({ response: c, json: { ...g, siparisBaglari: BAG, emirler: { orders: ['10', '20', '30'].map((id) => ({ id, no: `ORN-${id}`, status: 'serbest' })), opStatus: {} } } });
  });
  await page.clock.setSystemTime(new Date('2099-03-02T07:00:00+03:00'));
  return yazilan;
}
const tasmaz = async (page: Page) => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };

test('liste geç siparişle açılır, nedeni yazar; ayrıntı, süzgeç ve takvim çalışır; sayfa taşmaz, yazma gitmez', async ({ page, ac, ag }) => {
  await kur(page); await ac('/plan/siparisler');
  const suzgec = page.getByRole('group', { name: 'Süzgeç' }); const tablo = page.locator('main').getByRole('table').first();
  await expect(suzgec.getByRole('button', { name: /^Geç/ })).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
  await expect(tablo.getByRole('rowheader')).toHaveCount(1);
  await expect(tablo.getByText('Fasona gidecek, geliş günü girilmemiş').filter({ visible: true })).toHaveCount(1);
  await tasmaz(page);
  const satir = tablo.getByRole('button', { name: 'ORN-SS-7' });
  await satir.click();
  await expect(page.getByLabel('Fasondan geliş günü')).toBeVisible();
  await tasmaz(page);
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Fasondan geliş günü')).toHaveCount(0);
  await expect(satir).toBeFocused();
  await suzgec.getByRole('button', { name: /^Hepsi/ }).click();
  await expect(tablo.getByRole('rowheader')).toHaveCount(3);
  await expect(tablo.getByRole('link', { name: 'Emri aç, plana al' })).toHaveAttribute('href', '/uretim-emirleri/30');
  await tasmaz(page);
  await page.getByRole('group', { name: 'Görünüm' }).getByRole('button', { name: 'Takvim' }).click();
  await expect(page).toHaveURL(/bakis=takvim/);
  await expect(page.getByRole('button', { name: /^ORN-SS-7/ })).toBeVisible();
  await tasmaz(page);
  expect(ag.yazmalar).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});

test('ayrıntıda fasondan geliş günü girilir: neden kalkar, plan eskir, kayda yazılır', async ({ page, ac }) => {
  const yazilan = await kur(page); await ac('/plan/siparisler');
  const satir = page.locator('main').getByRole('table').first().getByRole('row').filter({ hasText: 'ORN-SS-7' });
  await satir.getByRole('button', { name: 'ORN-SS-7' }).click();
  await page.getByLabel('Fasondan geliş günü').fill('2099-03-03');
  await page.getByRole('button', { name: 'Kaydet' }).click();
  await expect(satir.getByText('girilmemiş')).toHaveCount(0);
  await expect.poll(() => JSON.stringify(yazilan)).toContain('"10.a2":"2099-03-03 16:00"');
  // Telefonda ayrıntı pencerededir: plan durumu pencere kapanınca okunur.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Plan eskidi, 1 değişiklik' })).toBeVisible();
});
