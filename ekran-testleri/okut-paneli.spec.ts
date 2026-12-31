import type { Page } from '@playwright/test';
import { expect, test, yazi130 } from './ortak.ts';

// 4345: Okut paneli telefonda ve eldivenle. Okuttuktan sonra kamera ince şerittir; sepete düşen satır ve bırakılacak yer
// düğmeleri ilk ekranda görünür; telefonda düğmeler 56 px; mod tek düğmede, ızgarada bütün izinli modlar
// kaydırmadan görünür. Kod çözümü ve taşıma sepeti tarayıcıda uydurulur (ORN- sentetik); sunucuya yazma gitmez.
// 5768: kamera kendiliğinden açılmaz, "Kamerayı aç" ile açılır. Kamera: tuvalden akış (izin penceresi ve gerçek aygıt gerekmez); izin yoksa düşen yol ayrı testte.

const MALZEME = { id: 943450, kod: 'ORN-MLZ-4345', ad: 'ORN deneme mili', birim: 'adet' };
const COZUM: Record<string, unknown> = {
  'LOT:ORN-4345': { tur: 'malzeme', malzeme: MALZEME, parti: { id: 943451, etiket: 'ORN-LT-4345' }, yerler: [
    { konumId: 943452, kod: 'ORN-A-01', ad: null, tur: 'raf_gozu', istasyonId: null, partiId: 943451, partiEtiketi: 'ORN-LT-4345', statuId: null, miktar: '4.000' },
  ] },
  'LOC:ORN-A-02': { tur: 'yer', yer: { konumId: 943453, kod: 'ORN-A-02', ad: null, tur: 'raf_gozu', istasyonId: null }, satirlar: [
    { malzemeId: MALZEME.id, kod: MALZEME.kod, ad: MALZEME.ad, partiId: 943451, partiEtiketi: 'ORN-LT-4345', statuId: null, miktar: '2.000' },
  ] },
};

async function hazirla(page: Page, kamera: 'var' | 'izinYok'): Promise<void> {
  await page.addInitScript((k) => {
    const md = navigator.mediaDevices as MediaDevices | undefined;
    if (!md) return;
    if (k === 'izinYok') { md.getUserMedia = () => Promise.reject(new DOMException('izin yok', 'NotAllowedError')); return; }
    const t = document.createElement('canvas');
    t.width = 640; t.height = 480;
    const c = t.getContext('2d');
    const ciz = () => { if (c) { c.fillStyle = '#3a3f47'; c.fillRect(0, 0, 640, 480); } };
    ciz(); setInterval(ciz, 500);
    const akis = t.captureStream(5);
    md.getUserMedia = () => Promise.resolve(akis);
  }, kamera);
  const sepet: unknown[] = [];
  await page.route((u) => u.pathname === '/api/stok/sepet', (r) => r.fulfill({ json: { satirlar: sepet } }));
  await page.route((u) => u.pathname === '/api/stok/sepet/satir-ekle', (r) => {
    const g = r.request().postDataJSON() as { malzemeId: number; kaynakKonumId?: number; partiId?: number; miktar: string };
    sepet.push({ id: sepet.length + 1, malzemeId: g.malzemeId, malzemeAd: MALZEME.ad, malzemeKod: MALZEME.kod, kaynakKonumId: g.kaynakKonumId ?? null,
      kaynakKonumKod: 'ORN-A-01', partiId: g.partiId ?? null, partiEtiketi: 'ORN-LT-4345', miktar: g.miktar, mevcut: g.miktar, eklenme: '2026-12-10T10:00:00+03:00' });
    return r.fulfill({ json: { satirlar: sepet } });
  });
  await page.route('**/api/stok/teslim-kutusu/kod-coz**', (r) => {
    const kod = new URL(r.request().url()).searchParams.get('kod') ?? '';
    return r.fulfill({ json: COZUM[kod] ?? { tur: 'bilinmiyor', kod } });
  });
}

async function okutaBas(page: Page, ac: (yol: string) => Promise<void>): Promise<void> {
  await ac('/stok');
  await page.getByRole('button', { name: /^Okut(, \d+ gelen teslim)?$/ }).filter({ visible: true }).first().click();
}

async function panelAc(page: Page, ac: (yol: string) => Promise<void>) {
  await okutaBas(page, ac);
  const panel = page.getByRole('dialog', { name: 'Okut' });
  await expect(panel).toBeVisible();
  return panel;
}

// 4868: depocunun paneli Götürülecek ile açılır; okuyucu ve modlar "Okut"tadır.
async function depocuPaneliAc(page: Page, ac: (yol: string) => Promise<void>) {
  await okutaBas(page, ac);
  await page.getByRole('navigation', { name: 'Okut görünümleri' }).getByRole('button', { name: /^Okut/ }).click();
  const panel = page.getByRole('dialog', { name: 'Okut' });
  await expect(panel).toBeVisible();
  return panel;
}

async function okut(page: Page, kod: string): Promise<void> {
  const alan = page.getByRole('dialog', { name: 'Okut' }).getByRole('textbox', { name: /Kod/ }).first();
  await alan.fill(kod);
  await alan.press('Enter');
}

// Öğe görünür alanın içinde mi: üstte pencere başlığının, altta (varsa) Sepetim çubuğunun örtmediği yerde.
async function ilkEkranda(page: Page, ad: string, kutu: { y: number; height: number } | null): Promise<void> {
  expect(kutu, `${ad} çizilmedi`).not.toBeNull();
  if (kutu === null) return;
  const boy = page.viewportSize()?.height ?? 0;
  const cubuk = await page.locator('.tc-stok-teslim-panel [aria-label="Sepetim"]').evaluateAll((l) => {
    const c = l.find((e) => ['fixed', 'sticky'].includes(getComputedStyle(e).position) && e.getBoundingClientRect().height > 0);
    return c ? c.getBoundingClientRect().top : null;
  });
  expect(kutu.y, `${ad} ekranın üstünde kaldı`).toBeGreaterThanOrEqual(0);
  expect(kutu.y + kutu.height, `${ad} ilk ekranda değil`).toBeLessThanOrEqual(cubuk ?? boy);
}

async function dokunmaAna(page: Page): Promise<number> {
  return page.locator('.tc-stok-teslim-panel').evaluate((e) => {
    const s = document.createElement('div');
    s.style.blockSize = 'var(--dokunma-ana)';
    e.append(s);
    const b = s.getBoundingClientRect().height;
    s.remove();
    return b;
  });
}

test.describe('depocu', () => {
  test.use({ hesap: 'ornek.depo' });

  for (const buyuk of [false, true]) {
    test(`Okut paneli 4345: lot okutunca kamera şerit, sepet satırı ve bırakılacak yer ilk ekranda; telefonda 56 px${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }) => {
      const genislik = page.viewportSize()?.width ?? 0;
      test.skip(buyuk && genislik !== 360, 'yazı %130 yalnız telefonda');
      if (buyuk) await yazi130(page);
      await hazirla(page, 'var');
      const panel = await depocuPaneliAc(page, ac);
      const kutusu = panel.locator('.tc-stok-okuyucu-kutusu');
      await expect(panel.locator('.tc-kod-okuyucu-kamera')).toBeHidden();
      await panel.getByRole('button', { name: 'Kamerayı aç' }).click();
      await expect(panel.locator('.tc-kod-okuyucu-kamera[data-acik]')).toBeVisible();
      await okut(page, 'LOT:ORN-4345');
      // Okutma ışığı (D2): 1,5 sn yeşil, kaydırılsa da pencerenin üstünde görünür. Sönmeden yetişsin diye yazısı ve yeri tek seferde okunur.
      const isik = await panel.locator('.tc-stok-okut-isik[data-ton="tamam"]').evaluate((e) => {
        const { y, height } = e.getBoundingClientRect();
        return { yazi: e.textContent, y, height };
      });
      expect(isik.yazi).toBe('Sepete eklendi');
      expect(isik.height, 'okutma ışığı görünür').toBeGreaterThan(0);
      await ilkEkranda(page, 'okutma ışığı', isik);
      const satir = panel.getByRole('list', { name: 'Sepetteki kalemler' }).getByRole('listitem');
      await expect(satir).toHaveCount(1);
      await expect(kutusu).toHaveAttribute('data-okuttu', '');
      const kamera = panel.locator('.tc-kod-okuyucu-kamera[data-acik]');
      await expect(kamera).toBeVisible();
      const serit = await kamera.boundingBox();
      expect(serit === null ? Infinity : serit.height, 'kamera şerit').toBeLessThanOrEqual((page.viewportSize()?.height ?? 0) / 3);
      // 4593: sepet doluyken üç hedef (Depoya, İstasyona, Kişiye); ilki ilk ekranda olmalı.
      const depoya = panel.getByRole('group', { name: 'Nereye' }).getByRole('button', { name: 'Depoya' });
      await expect(depoya).toBeVisible();
      // Yeni satır kendiliğinden görünür alana kaydırılır; kaydırma bitene kadar beklenir.
      await expect(async () => { await ilkEkranda(page, 'Depoya', await depoya.boundingBox()); }).toPass({ timeout: 5_000 });
      await ilkEkranda(page, 'sepet satırı', await satir.boundingBox());
      if (genislik < 768) {
        await expect(panel.locator('.tc-kod-okuyucu-serit'), 'telefonda boş "Son okutmalar" gizli').toBeHidden();
        const ana = await dokunmaAna(page);
        expect(ana).toBeGreaterThanOrEqual(56);
        // 5768: okuyucu tek sıraya indi; asıl iş düğmesi büyük kalır, okuyucunun parçaları dokunma boyundadır.
        for (const [ad, l, enAz] of [
          ['Depoya', depoya, ana - 1],
          ['Kod alanı', panel.getByRole('textbox', { name: /Kod/ }).first(), 44],
          ['Kamerayı kapat', panel.getByRole('button', { name: 'Kamerayı kapat' }), 44],
          ['Mod düğmesi', panel.getByRole('button', { name: /^Mod: / }), 44],
        ] as const) {
          const k = await l.boundingBox();
          expect(k === null ? 0 : k.height, `${ad} yüksekliği`).toBeGreaterThanOrEqual(enAz);
        }
      }
      // Büyüt tam boy yapar, sonraki okutma şeride döndürür.
      await panel.getByRole('button', { name: 'Kamerayı büyüt' }).click();
      await expect(kutusu).toHaveAttribute('data-buyuk', '');
      const tam = await kamera.boundingBox();
      expect(tam === null || serit === null ? 0 : tam.height, 'büyütünce kamera büyür').toBeGreaterThan(serit?.height ?? 0);
      await panel.getByRole('button', { name: 'Kamerayı küçült' }).click();
      await okut(page, 'LOC:ORN-A-02');
      await expect(kutusu).not.toHaveAttribute('data-buyuk', '');
      await expect(kamera).toBeVisible();
      expect(await panel.evaluate((e) => e.scrollWidth - e.clientWidth), 'panel yana taşmaz').toBeLessThanOrEqual(0);
    });
  }

  test('Okut paneli 4345: mod tek düğmede; ızgarada 9 mod kaydırmadan görünür, seçince kapanır', async ({ page, ac }) => {
    await hazirla(page, 'izinYok');
    const panel = await depocuPaneliAc(page, ac);
    const dugme = panel.getByRole('button', { name: /^Mod: / });
    await dugme.click();
    const izgara = panel.getByRole('radiogroup', { name: 'Mod' });
    await expect(izgara.getByRole('radio')).toHaveCount(9);
    for (const r of await izgara.getByRole('radio').all()) await ilkEkranda(page, `mod ${await r.getAttribute('aria-label') ?? ''}`, await r.boundingBox());
    await izgara.getByRole('radio', { name: 'Bilgi' }).click();
    await expect(izgara).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Mod: Bilgi' })).toBeVisible();
    await panel.getByRole('button', { name: 'Mod: Bilgi' }).click();
    await panel.getByRole('radiogroup', { name: 'Mod' }).getByRole('radio', { name: 'Otomatik' }).click();
  });

  test('Okut paneli 4345: kamera izni yoksa ileti görünür, şerit ve Büyüt çıkmaz, elle okutma çalışır', async ({ page, ac }) => {
    await hazirla(page, 'izinYok');
    const panel = await depocuPaneliAc(page, ac);
    await panel.getByRole('button', { name: 'Kamerayı aç' }).click();
    await expect(panel.getByText(/Kamera açılamadı/)).toBeVisible();
    await okut(page, 'LOT:ORN-4345');
    await expect(panel.getByRole('list', { name: 'Sepetteki kalemler' }).getByRole('listitem')).toHaveCount(1);
    await expect(panel.locator('.tc-kod-okuyucu-kamera')).toBeHidden();
    await expect(panel.getByRole('button', { name: 'Kamerayı büyüt' })).toBeHidden();
  });
});

test.describe('operatör', () => {
  test.use({ hesap: 'ornek.operator1' });

  test('Okut paneli 4345: operatör ızgarasında 4 mod kaydırmadan görünür', async ({ page, ac }) => {
    await hazirla(page, 'izinYok');
    const panel = await panelAc(page, ac);
    await panel.getByRole('button', { name: /^Mod: / }).click();
    const radyolar = panel.getByRole('radiogroup', { name: 'Mod' }).getByRole('radio');
    await expect(radyolar).toHaveCount(4);
    for (const r of await radyolar.all()) await ilkEkranda(page, `mod ${await r.getAttribute('aria-label') ?? ''}`, await r.boundingBox());
  });
});
