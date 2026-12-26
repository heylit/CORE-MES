import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// Planlama, Malzeme ve fason (kart 5121). Çalışma, stok ve talep okuması sentetiktir; kaydedilen gün de karşılanır, veritabanına yazılmaz.
// Her test 360, 768 ve 1280 genişlikte koşar. Değerler uydurmadır.
test.use({ hesap: 'ornek.yonetici' });

const CALISMA = {
  surum: 2, dataVer: 3, simdi: 7,
  D: {
    meta: { baslangic: '2099-03-02' },
    siparisler: [
      { id: '10', urun: 'U1', adet: 10, termin: '2099-03-04 22:00', malzeme: [{ kod: '11', miktar: 2 }] },
      { id: '20', urun: 'U2', adet: 4, termin: '2099-03-20 17:00', malzeme: [{ kod: '12', miktar: 1 }, { kod: '13', miktar: 1 }] },
    ],
    urunler: [
      { id: 'U1', ad: 'ORNEK Mil', rota: [{ k: 'a1', ad: 'Torna', tezgahlar: [{ id: 'M1', ayar: 0, cevrim: 60 }] }, { k: 'a2', ad: 'Kaplama', fason: 'F1', bag: [['a1', 'b']] }] },
      { id: 'U2', ad: 'ORNEK Burç', rota: [{ k: 'b1', ad: 'Freze', tezgahlar: [{ id: 'M1', ayar: 0, cevrim: 60 }] }] },
    ],
    malzemeler: [{ kod: '11', ad: 'ORNEK Çubuk', birim: 'kg', birimFiyat: 10 }, { kod: '12', ad: 'ORNEK Levha', birim: 'kg' }, { kod: '13', ad: 'ORNEK Boru', birim: 'kg' }],
    tezgahlar: [{ id: 'M1', ad: 'ORNEK Torna', kod: 'ORN-T1' }], fasoncular: [{ id: 'F1', ad: 'ORNEK Fason', sureGun: 2, kapasite: 3 }],
  },
  plan: {
    dataVer: 3, ozet: {}, warn: [],
    ops: { '10.a1': { job: '10', m: 'M1', S: 8, C: 20 }, '10.a2': { job: '10', m: '@F1', S: 20, C: 80, fas: 1 }, '20.b1': { job: '20', m: 'M1', S: 20, C: 30 } },
    J: { 10: { C: 80, T: 10 }, 20: { C: 30, T: 0 } },
  },
};
const kart = (malzemeId: number, ad: string, q: string) => ({ malzemeId, ad, stokKodu: `ORN-HM-${String(malzemeId)}`, tur: null, birim: 'kg', toplam: q, serbest: q, statude: '0', rezerve: '0', kritikSeviye: null, durum: 'yeterli', konumSayisi: 1, konumlar: [] });

// İşe henüz verilmemiş malzeme; kalan11 verilmezse hiç malzeme verilmemiştir (10 adet x 2 kg).
const kalani = (kalan11: number) => ({
  emirler: { 10: [{ kod: '11', dugum: null, opNo: 10, kalan: kalan11 }], 20: [{ kod: '12', dugum: null, opNo: 10, kalan: 4 }, { kod: '13', dugum: null, opNo: 10, kalan: 4 }] },
  stok: { 11: { serbest: 5, yolda: 0 }, 12: { serbest: 100, yolda: 0 }, 13: { serbest: 0, yolda: 0 } },
});

async function kur(page: Page, kalan11: number | null = 20): Promise<unknown[]> {
  const yazilan: unknown[] = [];
  await page.route('**/api/plan/planlama-calismasi', (r) => r.fulfill({ json: { calisma: CALISMA, surum: 1 } }));
  await page.route('**/api/plan/planlama-kayitlari/yaz', (r) => {
    const g = r.request().postDataJSON() as { anahtar: string; bicim: string; deger: unknown; beklenenSurum: number | null };
    yazilan.push(g);
    return r.fulfill({ json: { kayit: { anahtar: g.anahtar, bicim: g.bicim, deger: g.deger, surum: (g.beklenenSurum ?? 0) + 1 } } });
  });
  await page.route('**/api/plan/planlama-kaynagi', async (r) => {
    const c = await r.fetch(); const g = (await c.json()) as Record<string, unknown>;
    await r.fulfill({ response: c, json: { ...g, siparisBaglari: {}, emirler: { orders: ['10', '20'].map((id) => ({ id, no: `ORN-${id}`, status: 'serbest' })), opStatus: {} } } });
  });
  await page.route('**/api/stok/malzemeler?*', (r) => r.fulfill({ json: { satirlar: [kart(11, 'ORNEK Çubuk', '5'), kart(12, 'ORNEK Levha', '100'), kart(13, 'ORNEK Boru', '0')], toplam: 3, sayfa: 1, sayfaBoyu: 200 } }));
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: { satirlar: [{ id: 1, siparisNo: 'ORN-SA-1', talepNo: null, tedarikciAdi: 'ORNEK Tedarik', malzemeId: 13, malzemeTur: null, kalemAdi: 'ORNEK', miktar: '4', kalanMiktar: '4', birim: 'kg', beklenenTeslim: '2099-03-03' }] } }));
  await page.route('**/api/plan/malzeme-kalani', (r) => (kalan11 === null ? r.fulfill({ json: { emirler: null, stok: null } }) : r.fulfill({ json: kalani(kalan11) })));
  await page.route('**/api/satin-alma-tedarik-terminleri', (r) => r.fulfill({ json: { takip: [] } }));
  await page.clock.setSystemTime(new Date('2099-03-02T07:00:00+03:00'));
  return yazilan;
}
const tasmaz = async (page: Page) => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };

test('yapılacaklarla açılır; ayrıntı, süzgeç, 14 gün ve pencereler çalışır; sayfa taşmaz, yazma gitmez', async ({ page, ac, ag }) => {
  await kur(page); await ac('/plan/malzeme');
  const suzgec = page.getByRole('group', { name: 'Süzgeç' }); const tablo = page.locator('main').getByRole('table').first();
  await expect(suzgec.getByRole('button', { name: /^Yapılacak 2/ })).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
  await expect(tablo.getByRole('rowheader')).toHaveCount(2);
  await expect(tablo.getByText('15 kg alınmalı').filter({ visible: true })).toHaveCount(1);
  await tasmaz(page);
  const satir = tablo.getByRole('button', { name: 'ORN-HM-11', exact: true });
  await satir.click();
  await expect(page.getByText('En geç satın alma günü').or(page.getByText('Stoğun yetmediği gün')).first()).toBeVisible();
  await tasmaz(page);
  await page.keyboard.press('Escape');
  await expect(page.getByText('Stoğun yetmediği gün')).toHaveCount(0);
  await expect(satir).toBeFocused();
  await suzgec.getByRole('button', { name: /^Hepsi/ }).click();
  await expect(tablo.getByRole('rowheader')).toHaveCount(4);
  await tasmaz(page);
  await page.getByRole('group', { name: 'Görünüm' }).getByRole('button', { name: '14 gün' }).click();
  await expect(page).toHaveURL(/bakis=takvim/);
  await expect(page.getByRole('button', { name: /^ORN-HM-11, .*15 kg eksik$/ })).toBeVisible();
  await tasmaz(page);
  for (const ad of ['Toplu talep hazırla', 'Öne çekme önerileri', 'Tedarikçi geliş günleri', 'Malzeme bütçesi', 'Fason kararları']) {
    await page.locator('main').getByRole('button', { name: 'Diğer işlemler' }).click();
    await page.getByRole('menuitem', { name: ad }).click();
    await expect(page.getByRole('dialog', { name: ad })).toBeVisible();
    await tasmaz(page);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: ad })).toHaveCount(0);
  }
  expect(ag.yazmalar).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});

test('satırdaki düğme günün kutusunu açar: girilen gün kayda yazılır, plan eskir', async ({ page, ac }) => {
  const yazilan = await kur(page); await ac('/plan/malzeme?liste=fason');
  const satir = page.locator('main').getByRole('table').first().getByRole('row').filter({ hasText: 'ORNEK Fason' });
  await satir.getByRole('button', { name: /fasondan geliş günü gir/ }).click();
  const kutu = page.getByLabel('Fasondan geliş günü', { exact: true });
  await expect(kutu).toBeFocused();
  await kutu.fill('2099-03-03');
  await page.getByRole('button', { name: 'Kaydet' }).click();
  await expect(satir.getByText('Geliş günü yok')).toHaveCount(0);
  await expect.poll(() => JSON.stringify(yazilan)).toContain('"10.a2":"2099-03-03 16:00"');
  // Telefonda ayrıntı pencerededir: plan durumu pencere kapanınca okunur.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Plan eskidi, 1 değişiklik' })).toBeVisible();
});

test('Talep aç, satın almanın formunu malzeme, miktar ve iş emriyle dolu açar', async ({ page, ac }) => {
  await kur(page); await ac('/plan/malzeme');
  await page.getByRole('button', { name: 'ORN-HM-11 için talep aç' }).click();
  const form = page.getByRole('dialog', { name: 'Yeni talep' });
  await expect(form.getByText('ORN-HM-11')).toBeVisible();
  await expect(form.getByText('ORN-10')).toBeVisible();
  await expect(form.getByLabel(/^Miktar/)).toHaveValue('15');
});

test('işe verilen malzeme eksikten düşer; talep formu kalanla açılır', async ({ page, ac }) => {
  await kur(page, 12); await ac('/plan/malzeme');
  await expect(page.locator('main').getByRole('table').first().getByText('7 kg alınmalı').filter({ visible: true })).toHaveCount(1, { timeout: 15_000 });
  await tasmaz(page);
  await page.getByRole('button', { name: 'ORN-HM-11 için talep aç' }).click();
  await expect(page.getByRole('dialog', { name: 'Yeni talep' }).getByLabel(/^Miktar/)).toHaveValue('7');
});

test('işe verilen malzeme okunamazsa ekran bunu yazar ve toplu talep önermez', async ({ page, ac }) => {
  await kur(page, null); await ac('/plan/malzeme');
  await expect(page.getByText('İşe verilen malzeme okunamadı; miktar fazla olabilir.')).toBeVisible({ timeout: 15_000 });
  await tasmaz(page);
  await page.locator('main').getByRole('button', { name: 'Diğer işlemler' }).click();
  await expect(page.getByRole('menuitem', { name: 'Malzeme bütçesi' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /^Toplu talep hazırla/ })).toContainText('İşe verilen malzeme okunamadı.');
});

test.describe('yetki', () => {
  test.use({ hesap: 'ornek.depo' });
  test('planlama okuması olmayan kişi sayfayı görmez, yazma gitmez', async ({ page, ac, ag }) => {
    await ac('/plan/malzeme');
    await expect(page.locator('main')).toBeVisible();
    await expect(page.locator('[data-gorunum="malzeme"]')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Toplu talep' })).toHaveCount(0);
    expect(ag.yazmalar).toEqual([]);
  });
});
