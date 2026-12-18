import { stokDegeriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { expect, test } from './ortak.ts';

// Telefonda liste üstü: görünüm sekmeleri tek satırda yana kayar, sağ kenar solar; yazı alanı iOS'u büyütmez.
test.use({ hesap: 'ornek.depo' });

test('Telefon: görünüm sekmeleri tek satır, yana kayar; arama yazısı 16 px altına inmez', async ({ page, ag, ac }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 768, 'yalnız telefon genişliği');
  await ac('/stok/malzemeler');
  // 3911 b: durum süzgeci Stok Merkezi ızgarasının görünüm sekmesidir.
  const grup = page.getByRole('group', { name: 'Malzeme stokları görünümleri' });
  await expect(grup).toBeVisible();
  const satir = await grup.evaluate((e) => {
    const kutu = e.querySelector('.tc-gorunumler-liste') ?? e;
    const s = getComputedStyle(kutu);
    const ustler = new Set([...kutu.querySelectorAll('button')].map((b) => Math.round(b.getBoundingClientRect().top)));
    return { sarma: s.flexWrap, tasma: s.overflowX, maske: s.maskImage, satirSayisi: ustler.size };
  });
  expect(satir.sarma).toBe('nowrap');
  expect(satir.tasma).toBe('auto');
  expect(satir.maske, 'sağ kenar solmuyor').toContain('linear-gradient');
  expect(satir.satirSayisi, 'sekmeler alt satıra indi').toBe(1);
  const arama = page.getByRole('searchbox').first();
  await expect(arama).toBeVisible();
  expect(await arama.evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

// Yana kayan tablonun yapışık kimlik sütunu telefonda sınırlıdır; uzun kod yandaki hücrelerin üstüne taşmaz, "…" ile de
// kesilmez (aynı emrin kartları yalnız sonda ayrılır): sütun içinde alt satıra kırılır, tamamı görünür.
test('Telefon: yapışık kimlik sütunundaki uzun kod komşu hücreye taşmaz, tamamı görünür', async ({ page, ag, ac }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 768, 'yalnız telefon genişliği');
  const kart = (id: number, sira: number) => ({
    id, qr: `RP:${String(id)}`, etiket: `ORN-04411_2026-ORN-MM-00077-12-P${String(sira)}`, uretimEmriId: 1, emirNo: 'ORN-04411_2026-ORN-MM-00077-12', sira,
    malzemeId: 1, malzemeKod: 'ORN-HM-01', malzemeAd: 'ORNEK Yuvarlak çubuk', birim: 'kg', partiId: null, lotNo: null, tedarikciPartiNo: null, dokumNo: null,
    sertifikaNo: null, lotaBaglanmaZamani: null, verilen: '0', durum: 'acik', surum: 1, kayitZamani: '2026-11-12T06:00:00.000Z',
  });
  await page.route('**/api/stok/lot-bekleyen-kartlar', (r) => r.fulfill({ json: { kartlar: [{ refakat: kart(1, 1), bekleyen: '12.5' }, { refakat: kart(2, 2), bekleyen: '3' }] } }));
  await ac('/stok/hazirlik');
  const tablo = page.getByRole('table', { name: 'Lot bekleyen kartlar' });
  await expect(tablo).toBeVisible();
  const hucreler = await tablo.locator('tbody td.tc-tablo-sabit-sol').evaluateAll((l) => l.map((td) => {
    const r = document.createRange(); r.selectNodeContents(td);
    const yazi = r.getBoundingClientRect(); const kutu = td.getBoundingClientRect();
    return { metin: td.textContent, tasma: td.scrollWidth - td.clientWidth, sagdan: yazi.right - kutu.right, kesik: getComputedStyle(td).textOverflow };
  }));
  expect(hucreler.map((h) => h.metin)).toEqual(['ORN-04411_2026-ORN-MM-00077-12-P1', 'ORN-04411_2026-ORN-MM-00077-12-P2']);
  for (const h of hucreler) {
    expect(h.tasma, 'kod hücreden taşıyor').toBeLessThanOrEqual(0);
    expect(h.sagdan, 'kod yandaki hücrenin üstüne biniyor').toBeLessThanOrEqual(0);
    expect(h.kesik).not.toBe('ellipsis');
  }
  expect(ag.hatalar).toEqual([]);
});

// Raf matrisi telefonda kendi kabında yana kayar; ızgara içeriğe göre büyüyüp başlığı ve matrisi kartın dışına itmez.
test('Telefon: raf matrisi kartın içinde kalır, kendi kabında yana kayar', async ({ page, ag, ac }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 768, 'yalnız telefon genişliği');
  // 4604: raf listesi Depo haritası'na geçti; eski stok rafının matrisi kendi adresinde açılır.
  const raflar = await (await page.request.get('/api/stok/raflar?sayfaBoyu=1')).json() as { satirlar: { id: number }[] };
  expect(raflar.satirlar[0], 'örnek veride stok rafı').toBeDefined();
  await ac(`/stok/depo/raflar/${String(raflar.satirlar[0]!.id)}`);
  const kutu = page.locator('.tc-stok-matris-kutu').first();
  await expect(kutu).toBeVisible();
  const olcu = await kutu.evaluate((e) => {
    const k = e.getBoundingClientRect();
    const tasan = [...e.children].map((c) => c.getBoundingClientRect().right - k.right).filter((f) => f > 1);
    const kap = e.querySelector('.tc-stok-kaydir');
    return { tasan, kapKayar: kap !== null && kap.scrollWidth > kap.clientWidth, sayfa: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  expect(olcu.tasan, 'matris kutusunun çocukları kartın dışına taşıyor').toEqual([]);
  expect(olcu.kapKayar, 'matris kendi kabında kaymıyor').toBe(true);
  expect(olcu.sayfa).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

// 3090 a: Stok tablolarında kesilen malzeme adı telefonda iki satıra kadar kırılır (tek satırda birkaç harf görünüyordu), sonra "…".
test('Telefon: Stok tablosunda malzeme adı iki satıra kadar görünür, ikiden fazla satıra inmez', async ({ page, ag, ac }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 768, 'yalnız telefon genişliği');
  // 4600: Yapılanlar telefonda kart kipinde; kaydırılan hareket tablosu malzemenin Hareketler bölümündedir.
  await ac('/stok/malzemeler');
  await page.getByText(/^ORNEK Yuvarlak/).first().click();
  await page.getByRole('tab', { name: /^Hareketler/ }).click();
  const ad = page.locator('.tc-tablo-kes > strong:only-child').first();
  await expect(ad).toBeVisible();
  const o = await ad.evaluate((e) => {
    const s = getComputedStyle(e); const satir = parseFloat(s.lineHeight);
    const td = e.closest('td')!; const r = document.createRange(); r.selectNodeContents(e);
    return { clamp: s.webkitLineClamp, satir, yukseklik: e.getBoundingClientRect().height, tasma: r.getBoundingClientRect().right - td.getBoundingClientRect().right };
  });
  expect(o.clamp).toBe('2');
  expect(o.yukseklik, 'ad ikiden fazla satıra iniyor').toBeLessThanOrEqual(o.satir * 2 + 1);
  expect(o.tasma, 'ad yandaki hücreye biniyor').toBeLessThanOrEqual(1);
  expect(ag.hatalar).toEqual([]);
});

test.describe('yönetici', () => {
  test.use({ hesap: 'ornek.yonetici' });
  // 3090 a, 4548: Stok değeri Depo işleri'nin "Stok değeri" penceresindedir; telefonda yöntem seçimi kesilmez, sayfa yana kaymaz.
  test('Telefon: Stok değeri penceresinde yöntem seçimi kesilmez', async ({ page, ag, ac }) => {
    test.skip((page.viewportSize()?.width ?? 0) >= 768, 'yalnız telefon genişliği');
    await ac('/stok?pencere=deger');
    const kutu = page.getByRole('dialog', { name: 'Stok değeri' }).locator('.tc-stok-deger');
    await expect(kutu).toBeVisible();
    const o = await kutu.evaluate((e) => ({ secim: e.querySelector('select')!.getBoundingClientRect().width, kutu: e.getBoundingClientRect().width }));
    expect(o.secim, 'yöntem seçimi dar kalıyor').toBeGreaterThan(o.kutu / 2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });

  // 3090 a: değer yoksa "Veri yok" her genişlikte sayı boyunda yazılmaz; değerin sayı boyundan küçüktür.
  test('Stok değeri yoksa "Veri yok" sayı boyundan küçük yazılır', async ({ page, ag, ac }) => {
    // Stok değeri okuması sabit cevaptır: gerçek sunucuya gidilmez (route.fetch yavaş sunucuda zaman aşımına düşüyordu, 3836); fiyatlı kart yoksa değer null, sözleşmeye karşı doğrulanır.
    await page.route('**/api/stok/deger**', (r) => r.fulfill({
      json: stokDegeriCevabi.parse({
        degerGorunur: true, yontem: 'guncel_kg', stokDegeri: null, fiyatsizKart: 0,
        ayri: { kalite: null, hurda: null, fason: null, yolda: null, diger: null, toplam: null },
      }),
    }));
    await ac('/stok?pencere=deger');
    const bos = page.locator('.tc-stok-deger strong[data-bos]');
    await expect(bos).toHaveText('Veri yok');
    // Karşılaştırma: aynı kutuda değer varken kullanılan sayı boyu (--yazi-3xl).
    const o = await bos.evaluate((e) => {
      const sayi = document.createElement('strong'); e.parentElement!.append(sayi);
      const r = { bos: parseFloat(getComputedStyle(e).fontSize), sayi: parseFloat(getComputedStyle(sayi).fontSize) }; sayi.remove(); return r;
    });
    expect(o.bos, '"Veri yok" sayı boyunda').toBeLessThan(o.sayi);
    expect(ag.hatalar).toEqual([]);
  });
});
