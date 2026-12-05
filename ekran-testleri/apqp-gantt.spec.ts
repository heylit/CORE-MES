import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { APIRequestContext, Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';
import { oturumDosyasi } from './yollar.ts';

// 4131 b: APQP Gantt planı ve gerçeği ayrı çizer, geciken görevin taşmasını, önceki görev oklarını ve kritik zinciri gösterir;
// 360'ta liste olur. Örnek veride APQP yoktur; test kendi siparişini, projesini ve görevlerini API'den açar.
const kisiId = (h: string): number => (JSON.parse(readFileSync(oturumDosyasi(h), 'utf8')) as { kisiId: number }).kisiId;
const tarih = (gun: number): string => new Date(Date.now() + gun * 86_400_000).toISOString().slice(0, 10);

async function yaz<T>(istek: APIRequestContext, yol: string, govde: unknown): Promise<T> {
  const c = await istek.post(`${ADRES}/api${yol}`, { headers: { 'istek-kimligi': randomUUID() }, data: govde });
  expect(c.status(), `${yol}: ${await c.text()}`).toBe(200);
  return await c.json() as T;
}

// [aşama, ad, plan başı, plan sonu (bugüne göre gün), durum, önceki görevin sıra no'su]
type Satir = [string, string, number, number, 'bitti' | 'basla' | null, number | null];
const GOREVLER: Satir[] = [
  ['Faz 1 · Planlama', 'ORN gereksinimler', -40, -30, 'bitti', null],
  ['Faz 1 · Planlama', 'ORN fizibilite', -29, -22, 'bitti', 0],
  ['Faz 2 · Resim', 'ORN özel karakteristikler', -20, -8, 'basla', 1],
  ['Faz 2 · Resim', 'ORN çizim onayı', -7, 3, null, 2],
  ['Faz 3 · Proses', 'ORN PFMEA', 4, 14, null, 3],
  ['Faz 3 · Proses', 'ORN akış şeması', -3, 6, 'basla', null],
];

async function apqpProjesi(page: Page): Promise<number> {
  const firma = (await (await page.request.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`)).json() as { firmalar: { id: number; tur: string }[] })
    .firmalar.find((f) => f.tur !== 'tedarikci');
  const kart = (await (await page.request.get(`${ADRES}/api/siparisler/malzeme-secenekleri`)).json() as { satirlar: { no: number }[] }).satirlar[0];
  test.skip(firma === undefined || kart === undefined, 'örnek veride müşteri firması ya da satılan kart yok');
  const s = await yaz<{ id: number; surum: number }>(page.request, '/siparisler/ekle', {
    firmaId: firma?.id, siparisTarihi: tarih(-42), termin: tarih(40), kdvOrani: '20', satirlar: [{ malzemeNo: kart?.no, miktar: '10', birimFiyat: '100.00' }],
  });
  await yaz(page.request, `/siparisler/${String(s.id)}/onayla`, { surum: s.surum });
  const p = await yaz<{ id: number }>(page.request, '/projeler', {
    kod: `ORN_AP.${randomUUID().slice(0, 6).toUpperCase()}`, ad: 'ORN APQP projesi', siparisId: s.id, baslangic: tarih(-42), bitis: tarih(30), sablonId: null,
  });
  const a = await yaz<{ apqp: { surum: number } }>(page.request, `/projeler/${String(p.id)}/apqp/ac`, { seviye: 3 });
  // 4205 D4: SOP ve PPAP sunumu bir gün arayla: eksen etiketleri birleşir, binmez.
  await yaz(page.request, `/projeler/${String(p.id)}/apqp/kunye`, { sopTarihi: tarih(20), ppapSunumTarihi: tarih(19), ekip: [], surum: a.apqp.surum });
  const ben = kisiId('ornek.yonetici');
  const idler: number[] = [];
  for (const [asama, ad, bas, bit, durum, onceki] of GOREVLER) {
    const y = await yaz<{ gorevler: { id: number }[] }>(page.request, `/projeler/${String(p.id)}/gorevler`, {
      ad, asama, planBaslangic: tarih(bas), planBitis: tarih(bit), sorumluKisiId: ben, oncekiGorevId: onceki === null ? null : idler[onceki],
    });
    const id = y.gorevler.at(-1)?.id ?? 0;
    idler.push(id);
    for (const komut of durum === 'bitti' ? ['basla', 'bitir'] : durum === 'basla' ? ['basla'] : []) {
      const g = await (await page.request.get(`${ADRES}/api/projeler/gorevler/${String(id)}/ayrinti`)).json() as { gorev: { surum: number } };
      await yaz(page.request, `/projeler/gorevler/${String(id)}/${komut}`, { surum: g.gorev.surum });
    }
  }
  return p.id;
}

test.describe('yönetici', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('APQP Gantt: plan ve gerçek ayrı, gecikme taşması, kritik zincir, süzgeç; taşmaz, açmak yazmaz', async ({ page, ac, ag }, bilgi) => {
    test.setTimeout(90_000);
    const projeId = await apqpProjesi(page);
    await ac(`/projeler/${String(projeId)}`);
    await page.getByRole('tab', { name: /APQP/ }).or(page.getByRole('button', { name: /^APQP$/ })).first().click();
    ag.sifirla();
    await page.getByRole('button', { name: 'Gantt' }).click();
    const tablo = page.getByRole('table', { name: 'APQP zaman çizelgesi' });
    await expect(tablo).toBeVisible();
    const suzgec = page.getByRole('group', { name: 'Süzgeç' });
    const dar = (page.viewportSize()?.width ?? 1280) < 600;
    // Geciken zincir: özel karakteristikler (plan bitti, hâlâ sürüyor) ve onu bekleyen çizim onayı ile PFMEA.
    await expect(suzgec.getByRole('button', { name: 'Geciken (1)' })).toBeVisible();
    await expect(suzgec.getByRole('button', { name: 'Kritik (3)' })).toBeEnabled();
    if (!dar) {
      await expect(tablo.locator('.tc-apqp-g-plan')).toHaveCount(GOREVLER.length);
      await expect(tablo.locator('.tc-apqp-g-tasma')).toHaveCount(1);
      await expect(tablo.locator('.tc-apqp-g-cubuk[data-kritik]')).toHaveCount(3);
      // Önceki görev okları: dört bağdan ikisi kritik zincirde.
      await expect(tablo.locator('.tc-apqp-g-oklar g[data-kritik]')).toHaveCount(2);
      expect(await tablo.locator('.tc-apqp-g-oklar g:not([data-kritik])').count()).toBeGreaterThanOrEqual(2);
    }
    expect(await tasmaOlc(page)).toMatchObject({ belge: 0 });
    await page.screenshot({ path: test.info().outputPath(`apqp-gantt-${bilgi.project.name}.png`), fullPage: true });
    // Sayfa iç kapta kayar; çizelgenin kendisi ayrıca çekilir.
    await tablo.screenshot({ path: test.info().outputPath(`apqp-gantt-tablo-${bilgi.project.name}.png`) });

    await suzgec.getByRole('button', { name: 'Kritik (3)' }).click();
    await expect(tablo.getByRole('link', { name: 'ORN fizibilite' })).toHaveCount(0);
    await expect(tablo.getByRole('link', { name: 'ORN PFMEA' })).toBeVisible();
    await suzgec.getByRole('button', { name: 'Geciken (1)' }).click();
    await expect(tablo.getByRole('link', { name: 'ORN özel karakteristikler' })).toBeVisible();
    await expect(tablo.getByRole('link', { name: 'ORN PFMEA' })).toHaveCount(0);
    expect(await tasmaOlc(page)).toMatchObject({ belge: 0 });
    await suzgec.getByRole('button', { name: 'Tümü' }).click();
    if (!dar) {
      for (const olcek of ['Gün', 'Ay', 'Hafta']) {
        await page.getByRole('button', { name: olcek, exact: true }).click();
        expect(await tasmaOlc(page), olcek).toMatchObject({ belge: 0 });
        // Eksen yazıları birbirine ve bugün etiketine binmez (görünen kutular kesişmez).
        const kutular = await tablo.locator('.tc-apqp-g-hafta, .tc-apqp-g-bugun-et, .tc-apqp-g-sop-et').evaluateAll((l) => l.map((el) => el.getBoundingClientRect()).map((r) => [r.left, r.right] as const).sort((a, b) => a[0] - b[0]));
        expect(kutular.filter((k, i) => i > 0 && k[0] < (kutular[i - 1]?.[1] ?? 0) - 1), `${olcek}: çakışan eksen yazısı`).toEqual([]);
        // Arayüz 4205 tur 2: eksen etiketleri zaman alanının içinde kalır (kenara yakın günde kesilmez).
        const alan = await tablo.locator('.tc-apqp-g-eksen .tc-apqp-g-zaman').evaluate((el) => { const r = el.getBoundingClientRect(); return [r.left, r.right] as const; });
        const etiketler = await tablo.locator('.tc-apqp-g-bugun-et, .tc-apqp-g-sop-et').evaluateAll((l) => l.map((el) => { const r = el.getBoundingClientRect(); return [r.left, r.right] as const; }));
        expect(etiketler.filter(([sol, sag]) => sol < alan[0] - 1 || sag > alan[1] + 1), `${olcek}: kesilen etiket`).toEqual([]);
      }
    }
    // Arayüz ölçüsü: %130 yazıda da taşmaz.
    await page.addStyleTag({ content: 'html { font-size: 130%; }' });
    expect(await tasmaOlc(page), '%130 yazı').toMatchObject({ belge: 0 });
    expect(ag.yazmalar, 'Gantt salt okunur').toEqual([]);
    expect(ag.hatalar).toEqual([]);

    await tablo.getByRole('link', { name: 'ORN çizim onayı' }).click();
    await expect(page).toHaveURL(/\/proje-gorevlerim\/\d+$/);
  });
});
