import type { Page, Route } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';
import { durumCevabi, type DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';
import type { DunkuPlanCevabi } from '#paylasilan/sozlesme/plan-dunle.ts';

// Kart 4236 K4: Kokpit "Dünle karşılaştır". Diğer menüsünden açılır, tahtanın üstünde panel; seçilen anı (tesis saati) sunucuya ISO an
// olarak sorar; kayıt yoksa söyler; Kapat kapatır. Çalışma, kaynak ve dünkü plan ağ katmanında uydurmadır (page.route, ORN- veri).
// Sayfa hiçbir adımda yatay taşmaz.
test.use({ hesap: 'ornek.yonetici' });

// Tezgâh kimliği sunucunun makine kimliğidir (onaylı plan yerleri onunla eşlenir).
type Is = { job: string; m: string; S: number; C: number };
// S1 ve S2 aynı siparişin iki kalemi; S3 tek başına; S4 plana alınmamıştır.
const ILK: Record<string, Is> = {
  'S1.a1': { job: 'S1', m: '1', S: 8, C: 16 }, 'S2.a1': { job: 'S2', m: '2', S: 10, C: 18 }, 'S3.a1': { job: 'S3', m: '1', S: 16, C: 22 },
};
const calisma = (ops: Record<string, Is>, w: Record<string, unknown>) => ({
  surum: 2, dataVer: 3, w: { dondurma: 4, ...w }, locks: {}, down: [], ekMesai: [],
  D: {
    meta: { baslangic: '2026-10-19' },
    siparisler: [
      { id: 'S1', urun: 'U1', adet: 8, termin: '2026-10-21 17:00' }, { id: 'S2', urun: 'U1', adet: 8, termin: '2026-10-21 17:00' },
      { id: 'S3', urun: 'U1', adet: 6, termin: '2026-10-20 12:00' }, { id: 'S4', urun: 'U1', adet: 4, termin: '2026-10-28 17:00' },
    ],
    urunler: [{ id: 'U1', ad: 'ORN-Deneme burc', rota: [{ k: 'a1', ad: 'Torna', tezgahlar: [{ id: '1', cevrim: 60 }, { id: '2', cevrim: 60 }] }] }],
    tezgahlar: [{ id: '1', kod: 'ORN-T1', ad: 'Deneme torna 1' }, { id: '2', kod: 'ORN-T2', ad: 'Deneme torna 2' }],
    vardiyalar: [{ id: '1', bas: '08:00', bit: '16:00', molalar: [] }, { id: '2', bas: '16:00', bit: '00:00', molalar: [] }],
    calismaGunleri: { pzt: ['1', '2'], sal: ['1', '2'], car: ['1', '2'], per: ['1', '2'], cum: ['1', '2'], cmt: ['1'], paz: [] },
  },
  plan: { dataVer: 3, ops, warn: [], ozet: { wT: 0, T: 0, late: 0 }, J: { S1: { C: 16, T: 0 }, S2: { C: 18, T: 0 }, S3: { C: 22, T: 0 } } },
});
const json = (r: Route, v: unknown) => r.fulfill({ json: v });
const EMIRLER = [['S1', 'ORN-EM-101'], ['S2', 'ORN-EM-102'], ['S3', 'ORN-EM-103'], ['S4', 'ORN-EM-104']] as const;
const kaynak = (): DurumCevabi => {
  const a = { siparis: '901', no: 'ORN-SP-101', musteri: 'ORN-Musteri A' };
  return durumCevabi.parse({
    items: [], units: [], opdefs: [], wcs: [], stations: [], machines: [], people: [], routes: {}, routeRevs: [], fasonFirms: [],
    cal: { shifts: [{ id: '1', name: 'Örnek Gündüz', start: '08:00', end: '16:00', breaks: [], netDakika: 480 }], holidays: [] },
    emirler: {
      orders: EMIRLER.map(([id, no], i) => ({
        id, kayitNo: i + 1, no, itemId: '1', qty: 1, start: null, due: null, priority: 3, note: null, rev: null,
        parcaRev: null, parcaRevId: null, status: 'serbest', created: 0, doneAt: null, tur: 'seri', parentId: null, kol: null, birlestigiId: null, surum: 1,
      })),
      opStatus: {}, opProg: {}, opYer: {},
    },
    adimAdetleri: {}, maliyet: { yazabilir: true, malzeme: {}, istasyon: {}, kisi: {} }, statuses: [], moves: [], malzemeKesildi: false,
    calisanAdimlar: [], settings: { rule: 'oncelik', dir: 'ileri', buffer: 2, freezeDays: 2, peopleLimit: false, planDrafts: false },
    planCanli: { planSurumu: 1, sonCanliyaAlma: null, kuyruklar: [], planlanacak: [], adetler: {}, yersizBolmeler: [] },
    siparisBaglari: { S1: { ...a, kalem: 1 }, S2: { ...a, kalem: 2 } },
  });
};

async function sunucu(page: Page) {
  const s = { anlar: [] as string[], kayitBasi: '2026-10-19T06:00:00.000Z' as string | null, ek: {} as Partial<DunkuPlanCevabi> };
  await page.route('**/api/plan/planlama-kaynagi', (r) => json(r, kaynak()));
  await page.route('**/api/plan/planlama-calismasi/duzenleyen', (r) => json(r, { kisiId: null, kisi: null, zaman: null, surum: null }));
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: calisma(ILK, {}), surum: 1 }));
  await page.route('**/api/plan/taslagim', (r) => json(r, { taslak: null, calisma: calisma(ILK, {}), surum: 1 }));
  await page.route('**/api/plan/planlama-calismasi/dunku-plan?*', (r) => {
    const an = new URL(r.request().url()).searchParams.get('an') ?? '';
    s.anlar.push(an);
    const kayitVar = s.kayitBasi !== null && Date.parse(an) >= Date.parse(s.kayitBasi);
    const v: DunkuPlanCevabi = { an, kayitVar, kayitBasi: s.kayitBasi, isler: [], canliyaAlmalar: [], defter: [], defterKesildi: false, ...(kayitVar ? s.ek : {}) };
    return json(r, v);
  });
  return s;
}

for (const buyukYazi of [false, true]) {
  test(`Kokpit 4236 K4: Dünle karşılaştır paneli açılır, seçilen anı sorar, kayıt yoksa söyler, kapanır${buyukYazi ? ' (büyük yazı)' : ''}; yatay taşma yok`, async ({ page, ac }, bilgi) => {
    const proje = bilgi.project.name;
    if (buyukYazi && proje !== 'g360') return;
    test.setTimeout(90_000);
    if (buyukYazi) await page.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = ':root{--yazi-xs:15.6px;--yazi-s:18.2px;--yazi-m:20.8px;--yazi-l:23.4px}'; document.head.append(st); }); });
    const s = await sunucu(page);
    await page.clock.setSystemTime(new Date('2026-10-20T11:20:00+03:00'));
    await ac('/plan/kokpit');
    const kokpit = page.locator('.tc-pyq');
    await expect(kokpit).toBeVisible({ timeout: 20_000 });
    const karsilama = page.getByRole('button', { name: 'Başlayalım' });
    if (await karsilama.isVisible()) await karsilama.click();
    const ad = `${proje}${buyukYazi ? '-yazi130' : ''}`;
    const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };

    await kokpit.getByRole('button', { name: 'Diğer' }).click();
    await page.screenshot({ path: `/tmp/tmiv2-ekran/4236-k4-d1-menu-${ad}.png` });
    await page.getByRole('menuitemcheckbox', { name: /Dünle karşılaştır/ }).click();
    const panel = kokpit.getByRole('region', { name: 'Dünle karşılaştır' });
    await expect(panel).toBeVisible();
    // Açılışta dün akşam seçilidir: dünün en geç biten vardiyası gece yarısı biter (16:00-00:00), yazısı "Dün gece"; sunucuya o an sorulur.
    const secim = panel.getByRole('combobox', { name: 'Karşılaştırılan' });
    await expect(secim).toHaveValue('dunAksam');
    await expect(secim.locator('option:checked')).toHaveText('Dün gece 00:00');
    await expect.poll(() => s.anlar.at(-1)).toBe('2026-10-19T21:00:00.000Z');
    await expect(panel.locator('[data-dunle-kayit]')).toHaveAttribute('data-dunle-kayit', 'var');
    await tasma();
    await page.screenshot({ path: `/tmp/tmiv2-ekran/4236-k4-d1-panel-${ad}.png` });

    // Tarih ve saat seç: kutu seçili anla açılır. Geçmişin başından önceki an: kayıt yok denir, sayı gösterilmez.
    await secim.selectOption('sec');
    const kutu = panel.getByLabel('Karşılaştırılan an');
    await expect(kutu).toHaveValue('2026-10-20T00:00');
    await kutu.fill('2026-10-19T08:00');
    await expect.poll(() => s.anlar.at(-1)).toBe('2026-10-19T05:00:00.000Z');
    await expect(panel.locator('[data-dunle-kayit]')).toHaveAttribute('data-dunle-kayit', 'yok');
    await expect(panel.getByRole('status')).toContainText('Bu saatte kayıtlı onaylı plan yok');
    await expect(panel.locator('[data-dunle-gruplar]')).toHaveCount(0);
    await tasma();

    // Gelecek seçilemez: istek gitmez.
    const sayi = s.anlar.length;
    await kutu.fill('2026-10-21T08:00');
    await page.waitForTimeout(300);
    expect(s.anlar.length).toBe(sayi);

    await panel.getByRole('button', { name: 'Kapat' }).click();
    await expect(panel).toBeHidden();
  });
}

// D3: fark, özet, gruplar ve Göster. Plan saati 0 = 19.10 00:00 (tesis); S1 yerinde, S2 dün ORN-T1'de 32-44 idi (hayaleti açılan pencerede, boş yerde), bugün ORN-T2'de 10-18
// (canlıya alındı, taşıma satırıyla); S3 dün yoktu (yeni). Termini kaçan yok.
const iso = (h: number) => new Date(Date.parse('2026-10-19T00:00:00+03:00') + h * 3600_000).toISOString();
const yer = (m: number, S: number, C: number) => ({ kaynak: { tur: 'makine' as const, id: m }, baslangic: iso(S), bitis: iso(C) });
const FARK: Partial<DunkuPlanCevabi> = {
  isler: [
    { k: 'S1.a1', anahtar: 'ORN-EM-101|10', isEmriId: 1, uretimEmriId: 1, once: yer(1, 8, 16), canli: yer(1, 8, 16) },
    { k: 'S2.a1', anahtar: 'ORN-EM-102|10', isEmriId: 2, uretimEmriId: 2, once: yer(1, 32, 44), canli: yer(2, 10, 18) },
    { k: 'S3.a1', anahtar: 'ORN-EM-103|10', isEmriId: 3, uretimEmriId: 3, once: null, canli: yer(1, 16, 22) },
  ],
  canliyaAlmalar: [{
    senaryoId: 5, ad: 'ORN-Pazartesi duzeni', kisi: 'ORN Planlamaci', zaman: '2026-10-20T05:12:00.000Z', isEmriIdleri: [2, 3],
    degisiklikler: [{ tur: 'tasi', ozet: 'ORN-EM-102 ORN-T2 tezgahina tasindi', isEmriIdleri: [2] }],
  }],
};

for (const buyukYazi of [false, true]) {
  test(`Kokpit 4236 K4 D3: özet sayıları, canlıya alma grubu, Göster tahtada işi seçer ve gösterir${buyukYazi ? ' (büyük yazı)' : ''}; yatay taşma yok`, async ({ page, ac }, bilgi) => {
    const proje = bilgi.project.name;
    if (buyukYazi && proje !== 'g360') return;
    test.setTimeout(90_000);
    if (buyukYazi) await page.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = ':root{--yazi-xs:15.6px;--yazi-s:18.2px;--yazi-m:20.8px;--yazi-l:23.4px}'; document.head.append(st); }); });
    const ad = `${proje}${buyukYazi ? '-yazi130' : ''}`;
    const s = await sunucu(page);
    s.ek = FARK;
    await page.clock.setSystemTime(new Date('2026-10-20T11:20:00+03:00'));
    await ac('/plan/kokpit');
    const kokpit = page.locator('.tc-pyq');
    await expect(kokpit).toBeVisible({ timeout: 20_000 });
    const karsilama = page.getByRole('button', { name: 'Başlayalım' });
    if (await karsilama.isVisible()) await karsilama.click();
    await kokpit.getByRole('button', { name: 'Diğer' }).click();
    await page.getByRole('menuitemcheckbox', { name: /Dünle karşılaştır/ }).click();
    const panel = kokpit.getByRole('region', { name: 'Dünle karşılaştır' });

    await expect(panel.locator('[data-dunle-kayan]')).toHaveText('1 iş yer değiştirdi');
    await expect(panel.getByRole('status')).toContainText('En çok −22 sa (ORN-EM-102) · 1 yeni iş');
    await expect(panel.getByRole('status')).toContainText('1 iş yerinde kaldı');
    const grup = panel.locator('[data-dunle-grup="canli"]');
    await expect(grup).toHaveAttribute('open', '');
    await expect(grup.locator('summary')).toContainText('Canlıya alındı');
    await expect(grup.locator('summary')).toContainText('ORN Planlamaci');
    await expect(grup.locator('summary')).toContainText('2 iş');
    await expect(grup).toContainText('Elle taşıma: ORN-EM-102 ORN-T2 tezgahina tasindi');
    await expect(grup).toContainText('ORN-EM-102 ORN-T1 → ORN-T2 −22 sa');
    await expect(grup).toContainText('ORN-EM-103 yeni');
    await expect(panel.locator('[data-dunle-grup="bekleyen"]')).toHaveCount(0);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    // Arayüz 1 ve D3 2: 768'de panel ekranın en çok %35'i; 1280'de kısa (tahta kıvrımın altına inmesin).
    const boy = (await panel.boundingBox())?.height ?? 0;
    if (proje === 'g768') expect(boy).toBeLessThanOrEqual(1024 * 0.35 + 1);
    if (proje === 'g1280') expect(boy).toBeLessThanOrEqual(180);
    await page.screenshot({ path: `/tmp/tmiv2-ekran/4236-k4-d3-panel-${ad}.png` });
    if (proje === 'g360') {
      // Telefonda panel kıvrımın altında: özet ve açık grup iki kesitte.
      await panel.locator('[data-dunle-kayan]').scrollIntoViewIfNeeded();
      await page.screenshot({ path: `/tmp/tmiv2-ekran/4236-k4-d3-ozet-${ad}.png` });
      await grup.getByRole('button', { name: 'Göster: ORN-EM-102' }).first().scrollIntoViewIfNeeded();
      await page.screenshot({ path: `/tmp/tmiv2-ekran/4236-k4-d3-grup-${ad}.png` });
    }
    if (proje === 'g1280') {
      await page.setViewportSize({ width: 1280, height: 1000 });
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
      await page.screenshot({ path: '/tmp/tmiv2-ekran/4236-k4-d3-panel-g1280x1000.png' });
      await page.setViewportSize({ width: 1280, height: 800 });
    }

    await grup.getByRole('button', { name: 'Göster: ORN-EM-102' }).first().click();
    if (proje !== 'g360') {
      const is = kokpit.locator('.tc-pyq-is[data-is="S2.a1"]');
      await expect(is).toHaveAttribute('aria-pressed', 'true');
      await expect(is).toBeInViewport();
      await page.screenshot({ path: `/tmp/tmiv2-ekran/4236-k4-d3-goster-${ad}.png` });
    }
    await expect(panel).toBeAttached();

    // D4: tahtada yeri değişen işin seçilen andaki onaylı yeri kesik hayalettir ("dünkü yer"); yerinde kalan ve yeni işte hayalet yok.
    // Tezgâhlar gözünde Göster'den sonra hayalet (ORN-T1) ve işin bugünkü çubuğu (ORN-T2) aynı görünümdedir (Arayüz D4 2).
    await kokpit.getByRole('button', { name: 'Tezgâhlar' }).first().click();
    const hayalet = kokpit.locator('[data-eski-is="S2.a1"]');
    await expect(hayalet).toHaveCount(1);
    await expect(hayalet).toHaveAttribute('title', /itibarıyla onaylı yeri/);
    await expect(hayalet).toContainText('EM-102 · dünkü yer');
    await expect(kokpit.locator('[data-eski-is="S1.a1"], [data-eski-is="S3.a1"]')).toHaveCount(0);
    const cubuk = kokpit.locator('.tc-pyq-is[data-is="S2.a1"]');
    if (proje === 'g360') {
      // Telefonda Tezgâhlar gözü saat ekseni olmayan listedir: hayalet çizilmez, eski yer paneldeki satırda okunur.
      await page.getByRole('button', { name: 'Adım bilgisini kapat' }).click();
      await expect(hayalet).toBeHidden();
      await kokpit.getByRole('heading', { name: /ORN-T2/ }).scrollIntoViewIfNeeded();
    } else {
      await grup.getByRole('button', { name: 'Göster: ORN-EM-102' }).first().click();
      await expect(cubuk).toBeInViewport();
      await hayalet.scrollIntoViewIfNeeded();
      await expect(cubuk).toBeInViewport();
      await expect(hayalet).toBeInViewport();
    }
    await page.screenshot({ path: `/tmp/tmiv2-ekran/4236-k4-d4-hayalet-${ad}.png` });
    if (proje === 'g1280') {
      await page.setViewportSize({ width: 1280, height: 1000 });
      await page.screenshot({ path: '/tmp/tmiv2-ekran/4236-k4-d4-hayalet-g1280x1000.png' });
      await page.setViewportSize({ width: 1280, height: 800 });
    }
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);

    // Panel kapanınca hayalet kalkar.
    await panel.getByRole('button', { name: 'Kapat' }).click();
    await expect(kokpit.locator('[data-eski-is]')).toHaveCount(0);
  });
}
