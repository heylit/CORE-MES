import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// Planlama, Satış siparişleri (kart 5121). Çalışma ve bağ okuması sentetiktir (örnek veride çözülmüş plan yoktur); kaydedilen günün cevabı
// da karşılanır, veritabanına yazılmaz. Her test 360, 768 ve 1280 genişlikte koşar. Değerler uydurmadır.
test.use({ hesap: 'ornek.yonetici' });

const CALISMA = {
  surum: 2, dataVer: 3, simdi: 7,
  D: {
    meta: { baslangic: '2099-03-02' },
    siparisler: [{ id: '10', urun: 'U1', adet: 10, termin: '2099-03-04 22:00', gelir: 1_250_000 }, { id: '20', urun: 'U2', adet: 4, termin: '2099-03-20 17:00' }, { id: '30', urun: 'U2', adet: 4, termin: '2099-03-21 17:00', havuz: true }],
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
  sevkIz: { 10: [{ C: 56, t: Date.UTC(2099, 2, 1, 8), kaynak: 'plan', kim: 'ORNEK Kişi' }, { C: 80, t: Date.UTC(2099, 2, 1, 9), kaynak: 'plan', kim: 'ORNEK Kişi' }] },
};

// ek: listeyi uzatan, zamanında biten sipariş sayısı.
async function kur(page: Page, ek = 0): Promise<unknown[]> {
  const yazilan: unknown[] = []; const ekler = Array.from({ length: ek }, (_, i) => String(100 + i));
  const calisma = {
    ...CALISMA, D: { ...CALISMA.D, siparisler: [...CALISMA.D.siparisler, ...ekler.map((id) => ({ id, urun: 'U2', adet: 4, termin: '2099-03-25 17:00' }))] },
    plan: { ...CALISMA.plan, ops: { ...CALISMA.plan.ops, ...Object.fromEntries(ekler.map((id) => [`${id}.b1`, { job: id, m: 'M1', S: 30, C: 40 }])) }, J: { ...CALISMA.plan.J, ...Object.fromEntries(ekler.map((id) => [id, { C: 40, T: 0 }])) } },
  };
  const idler = ['10', '20', '30', ...ekler];
  const bag = Object.fromEntries(idler.map((id, i) => [id, { siparis: String(i + 7), no: `ORN-SS-${String(i + 7)}`, musteri: 'ORNEK Müşteri', kalem: 1 }]));
  await page.route('**/api/plan/planlama-calismasi', (r) => r.fulfill({ json: { calisma, surum: 1 } }));
  await page.route('**/api/plan/planlama-kayitlari/yaz', (r) => {
    const g = r.request().postDataJSON() as { anahtar: string; bicim: string; deger: unknown; beklenenSurum: number | null };
    yazilan.push(g);
    return r.fulfill({ json: { kayit: { anahtar: g.anahtar, bicim: g.bicim, deger: g.deger, surum: (g.beklenenSurum ?? 0) + 1 } } });
  });
  // Sahte emirlerin numarası veritabanındaki gerçek bir emre denk gelirse onun malzemesi karışmasın.
  await page.route('**/api/plan/malzeme-kalani', (r) => r.fulfill({ json: { emirler: {}, stok: {} } }));
  await page.route('**/api/plan/planlama-kaynagi', async (r) => {
    const c = await r.fetch(); const g = (await c.json()) as Record<string, unknown>;
    await r.fulfill({ response: c, json: { ...g, siparisBaglari: bag, emirler: { orders: idler.map((id) => ({ id, no: `ORN-${id}`, status: 'serbest' })), opStatus: {} } } });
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

test('uzun liste kabuğun içinde kayar: sonda üst çubuk, ikinci menü ve telefonun alt menüsü yerinde ve basılabilir', async ({ page, ac }) => {
  await kur(page, 30); await ac('/plan/siparisler?liste=hepsi');
  const satirlar = page.locator('main').getByRole('table').first().getByRole('rowheader');
  await expect(satirlar).toHaveCount(33, { timeout: 15_000 });
  await satirlar.last().getByRole('button').click();
  await page.keyboard.press('Escape');
  // trial: basılmaz, yalnız o noktada gerçekten bu öğenin durduğu sınanır.
  await page.getByRole('navigation', { name: 'Planlama menüsü' }).getByRole('link', { name: /^Kokpit/ }).click({ trial: true });
  if ((page.viewportSize()?.width ?? 0) < 768) await page.getByRole('button', { name: 'Tümü' }).click({ trial: true });
  await expect(satirlar.last()).toBeInViewport();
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

test('Maliyet görünümü: tutar, eksik yazısı ve ayrıntıda Maliyet ve kâr görünür; adımlar ve pencereler açılır; sayfa taşmaz, yazma gitmez', async ({ page, ac, ag }) => {
  await kur(page); await ac('/plan/siparisler?liste=hepsi');
  await page.getByRole('group', { name: 'Görünüm' }).getByRole('button', { name: 'Maliyet' }).click();
  await expect(page).toHaveURL(/bakis=maliyet/);
  const satir = page.locator('main').getByRole('table').first().getByRole('row');
  const gec = satir.filter({ hasText: 'ORN-SS-7' });
  await expect(gec.getByText('1.250.000 TL')).toBeVisible();
  await expect(satir.filter({ hasText: 'ORN-SS-8' }).getByText('Fiyat eksik')).toBeVisible();
  await expect(satir.filter({ hasText: 'ORN-SS-9' }).getByText('Plan dışı iş var')).toBeVisible();
  await tasmaz(page);
  await gec.getByRole('button', { name: 'ORN-SS-7' }).click();
  await expect(page.getByLabel(/ödeme vadesi$/)).toBeVisible();
  await tasmaz(page);
  await page.locator('summary').filter({ hasText: 'ORN-10' }).click();
  await page.getByText(/^Adımlar \(2\)/).click();
  await expect(page.getByText('Kaplama', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Partiye bölmeyi dene' }).click();
  await expect(page.getByRole('button', { name: 'Etkisini hesapla' })).toBeVisible();
  await tasmaz(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Etkisini hesapla' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Diğer işlemler' }).click();
  await page.getByRole('menuitem', { name: 'Plan seçenekleri' }).click();
  await expect(page.getByRole('button', { name: 'Seçenekleri hesapla' })).toBeVisible();
  await tasmaz(page);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Diğer işlemler' }).click();
  await page.getByRole('menuitem', { name: 'Bitiş günleri nasıl değişti' }).click();
  const gecmis = page.getByRole('dialog', { name: 'Bitiş günleri nasıl değişti' });
  await expect(gecmis.getByText('ORN-10').filter({ visible: true })).toHaveCount(1);
  await expect(gecmis.getByText('05.03 Per 08:00').filter({ visible: true })).toBeVisible();
  await tasmaz(page);
  expect(ag.yazmalar).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});
