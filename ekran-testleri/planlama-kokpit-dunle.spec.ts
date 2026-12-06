import type { Page, Route } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';
import { durumCevabi, type DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';
import type { DunkuPlanCevabi } from '#paylasilan/sozlesme/plan-dunle.ts';

// Kart 4236 K4: Kokpit "Dünle karşılaştır". Diğer menüsünden açılır, tahtanın üstünde panel; seçilen anı (tesis saati) sunucuya ISO an
// olarak sorar; kayıt yoksa söyler; Kapat kapatır. Çalışma, kaynak ve dünkü plan ağ katmanında uydurmadır (page.route, ORN- veri).
// Sayfa hiçbir adımda yatay taşmaz.
test.use({ hesap: 'ornek.yonetici' });

type Is = { job: string; m: string; S: number; C: number };
// S1 ve S2 aynı siparişin iki kalemi; S3 tek başına; S4 plana alınmamıştır.
const ILK: Record<string, Is> = {
  'S1.a1': { job: 'S1', m: 'M1', S: 8, C: 16 }, 'S2.a1': { job: 'S2', m: 'M2', S: 10, C: 18 }, 'S3.a1': { job: 'S3', m: 'M1', S: 16, C: 22 },
};
const calisma = (ops: Record<string, Is>, w: Record<string, unknown>) => ({
  surum: 2, dataVer: 3, w: { dondurma: 4, ...w }, locks: {}, down: [], ekMesai: [],
  D: {
    meta: { baslangic: '2026-10-19' },
    siparisler: [
      { id: 'S1', urun: 'U1', adet: 8, termin: '2026-10-21 17:00' }, { id: 'S2', urun: 'U1', adet: 8, termin: '2026-10-21 17:00' },
      { id: 'S3', urun: 'U1', adet: 6, termin: '2026-10-20 12:00' }, { id: 'S4', urun: 'U1', adet: 4, termin: '2026-10-28 17:00' },
    ],
    urunler: [{ id: 'U1', ad: 'ORN-Deneme burc', rota: [{ k: 'a1', ad: 'Torna', tezgahlar: [{ id: 'M1', cevrim: 60 }, { id: 'M2', cevrim: 60 }] }] }],
    tezgahlar: [{ id: 'M1', kod: 'ORN-T1', ad: 'Deneme torna 1' }, { id: 'M2', kod: 'ORN-T2', ad: 'Deneme torna 2' }],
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
  const s = { anlar: [] as string[], kayitBasi: '2026-10-19T06:00:00.000Z' as string | null };
  await page.route('**/api/plan/planlama-kaynagi', (r) => json(r, kaynak()));
  await page.route('**/api/plan/planlama-calismasi/duzenleyen', (r) => json(r, { kisiId: null, kisi: null, zaman: null, surum: null }));
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: calisma(ILK, {}), surum: 1 }));
  await page.route('**/api/plan/taslagim', (r) => json(r, { taslak: null, calisma: calisma(ILK, {}), surum: 1 }));
  await page.route('**/api/plan/planlama-calismasi/dunku-plan?*', (r) => {
    const an = new URL(r.request().url()).searchParams.get('an') ?? '';
    s.anlar.push(an);
    const kayitVar = s.kayitBasi !== null && Date.parse(an) >= Date.parse(s.kayitBasi);
    const v: DunkuPlanCevabi = { an, kayitVar, kayitBasi: s.kayitBasi, isler: [], canliyaAlmalar: [], defter: [] };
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
    await page.getByRole('menuitemcheckbox', { name: /Dünle karşılaştır/ }).click();
    const panel = kokpit.getByRole('region', { name: 'Dünle karşılaştır' });
    await expect(panel).toBeVisible();
    // Açılışta dün bu saat (tesis saati) seçilidir ve sunucuya o an sorulur.
    const kutu = panel.getByLabel('Karşılaştırılan an');
    await expect(kutu).toHaveValue('2026-10-19T11:20');
    await expect.poll(() => s.anlar.at(-1)).toBe('2026-10-19T08:20:00.000Z');
    await expect(panel.locator('[data-dunle-kayit]')).toHaveAttribute('data-dunle-kayit', 'var');
    await tasma();
    await page.screenshot({ path: `/tmp/tmiv2-ekran/4236-k4-d1-panel-${ad}.png` });

    // Geçmişin başından önceki an: kayıt yok denir, sayı gösterilmez.
    await kutu.fill('2026-10-19T08:00');
    await expect.poll(() => s.anlar.at(-1)).toBe('2026-10-19T05:00:00.000Z');
    await expect(panel.locator('[data-dunle-kayit]')).toHaveAttribute('data-dunle-kayit', 'yok');
    await expect(panel.getByRole('status')).toContainText('Bu saatte kayıtlı onaylı plan yok');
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
