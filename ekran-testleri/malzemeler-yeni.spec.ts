import type { Page } from '@playwright/test';
import { HESAPLAR } from './hesaplar.ts';
import { expect, kesilenBasliklar, malzemeKartiAc, tasmaOlc, test } from './ortak.ts';

// Malzemeler'in doğal ekranı menünün adresindedir (572, 527 1 a); eski görünümü yoktur (979 a).
// Her parça kendi `test.describe('M<n> ...')` bloğunu ekler (PARCA-SOZLESMESI.md); M0 yalnız iskeleti sınar.
test.describe('M0 iskelet', () => {
  test('menü adresi yeni ekranı açar; bölümler kabuğun şeridindedir, ekran kendi sekmesini çizmez, sayfa yatay taşmaz', async ({ page, ac }) => {
    await ac('/malzemeler');
    const serit = page.getByRole('navigation', { name: 'Malzeme Kataloğu menüsü' });
    await expect(serit).toBeVisible();
    await expect(serit.locator('[aria-current="page"]')).toHaveText(/^Katalog/);
    await expect(page.getByRole('tablist', { name: 'Malzeme Kataloğu' })).toHaveCount(0);
    await expect(page.locator('main iframe')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });

  test("eski görünüm yoktur: kişi menüsünde geçiş çıkmaz, eski adres Katalog'a döner", async ({ page, ag, ac }) => {
    // 4520 a: Şablonlar kalktı; eski adresi Katalog'a döner.
    await ac('/malzemeler/sablonlar');
    await expect(page).toHaveURL(/\/malzemeler$/);
    await page.getByRole('button', { name: 'Hesap' }).click();
    await expect(page.getByRole('menuitem', { name: 'Eski görünüm' })).toHaveCount(0);
    await ac('/malzemeler/eski');
    await expect(page).toHaveURL(/\/malzemeler$/);
    await expect(page.locator('main iframe')).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
  });
});

// 4715: yeni malzeme tek sayfadır; açık bölümün başlığına basmak onu kapatır, o yüzden açıksa dokunulmaz.
const bolumler = (page: Page) => page.getByRole('group', { name: 'Kart bölümleri' });
async function bolumAc(page: Page, ad: RegExp): Promise<void> {
  const d = bolumler(page).getByRole('button', { name: ad });
  await expect(d).toBeEnabled();
  if (await d.getAttribute('aria-expanded') !== 'true') await d.click();
  await expect(d).toHaveAttribute('aria-expanded', 'true');
}
const kayitKutusu = (page: Page) => page.getByRole('group', { name: 'Kayıt' });

test.describe('M1 yeni kart sihirbazı', () => {
  // Yalnız gezinir; kayıt düğmesine basılmaz (örnek veri değişmez).
  // 4715: ilk açılışta yalnız ilk bölüm; tür seçilince öteki bölümler, kart özeti ve Kaydet gelir ve Kaydet kaydırmadan görünür.
  test('yeni malzeme taşmadan açılır; ilk bölümde arama, aile seçilince bölümler ve Kaydet kaydırmadan görünür', async ({ page, ag, ac }) => {
    await ac('/malzemeler/yeni');
    await expect(page.getByText(/Her kayıt kodlu bir katalog kalemine dönüşür/)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Tür ve aile' })).toBeVisible();
    await expect(bolumler(page).getByRole('heading', { level: 2 })).toHaveCount(1);
    await expect(kayitKutusu(page)).toHaveCount(0);
    await expect(page.getByText('Seçerek süz ve kart bul')).toBeVisible();
    await expect(page.locator('[aria-label="Canlı föy önizlemesi"]')).toHaveCount(0);
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(await kesilenBasliklar(page)).toEqual([]);
    await page.locator('.tc-my-kart[data-aile="metal"]').click();
    await expect(bolumler(page).getByRole('heading', { level: 2 })).toHaveCount(7);
    const kaydet = kayitKutusu(page).getByRole('button', { name: 'Kataloğa kaydet' });
    await expect(kaydet).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });

  test('kopya bildirimi Kaydet düğmesini örtmez', async ({ page, ac }) => {
    await ac('/malzemeler/yeni?kopya=ornek-cubuk');
    const bildirim = page.locator('.tc-bildirim', { hasText: 'Kopya oluşturuldu' });
    const kaydet = kayitKutusu(page).getByRole('button', { name: 'Kataloğa kaydet' });
    await expect(bildirim).toBeVisible();
    await expect(kaydet).toBeInViewport({ ratio: 1 });
    // Geliş hareketi bitince ölçülür.
    await expect.poll(async () => {
      const [a, b] = [await bildirim.boundingBox(), await kaydet.boundingBox()];
      return a !== null && b !== null && (a.y + a.height <= b.y || b.y + b.height <= a.y || a.x >= b.x + b.width);
    }).toBe(true);
    await expect(kaydet).toBeInViewport({ ratio: 1 });
  });

  test('türle açılış (sarf): kategori seçilince "Sonraki bölüm" ekranın içinde, yatay taşma yok', async ({ page, ag, ac }) => {
    await ac('/malzemeler/yeni?tur=sarf');
    await page.locator('.tc-my-kart-kat').first().click();
    const ileri = page.getByRole('button', { name: 'Sonraki bölüm' });
    await ileri.scrollIntoViewIfNeeded();
    const k = await ileri.boundingBox();
    const g = page.viewportSize();
    expect(k && g && k.x + k.width <= g.width, 'Sonraki bölüm düğmesi ekranda').toBeTruthy();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });
  // 306 a: seçim yalnız taslakta kalır; kayıt düğmesine basılmaz, yazma gitmez.
  test('yarı mamulde reçete ve rota var olan üründen seçilir; uyarı çıkar, yatay taşma yok', async ({ page, ag, ac }) => {
    await ac('/malzemeler/yeni?tur=yarimamul');
    await page.getByRole('textbox', { name: 'Parça adı *' }).fill('Deneme mil');
    await page.getByRole('radio', { name: 'Talaşlı işlenmiş parça' }).click();
    await bolumAc(page, /Operasyon/);
    // 3273 a: rotası boş kartta seçici tam genişliktedir; ürün benzer ürün kartından seçilir.
    const benzer = page.getByRole('group', { name: 'Benzer ürün' });
    await benzer.getByRole('button', { name: 'Başka ürün' }).click();
    await expect(page.getByRole('combobox', { name: 'Başka ürün ara' })).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await page.keyboard.press('Escape');
    await benzer.getByRole('button', { name: 'Kopyala' }).click();
    await expect(page.getByText(/ürününden alınacak\./)).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });

  // 4281: ölçülü hızlı aramada Enter kartı Özet'te açar; kayıt düğmesi görünür ve üstünde bildirim yoktur.
  // Kayda basılmaz (örnek veri değişmez); kaydın gidişi bileşen testlerinde ölçülür.
  test('ölçülü hızlı arama Enter ile Özet\'e gider; "Kataloğa kaydet" ekranda ve açık, alt çubuk taşmaz', async ({ page, ag, ac }) => {
    await ac('/malzemeler/yeni');
    const ara = page.getByRole('searchbox', { name: "Katalogda ve Logo'da ara" });
    await ara.fill('42CrMo4 Ø50x1000 ıslah');
    await expect(page.getByRole('button', { name: 'Bu bilgilerle yeni kart aç' })).toBeVisible();
    await ara.press('Enter');
    await expect(page.getByRole('heading', { name: 'Özet ve kayıt' })).toBeVisible();
    const alt = kayitKutusu(page);
    const kaydet = alt.getByRole('button', { name: 'Kataloğa kaydet' });
    await expect(kaydet).toBeEnabled();
    const k = await kaydet.boundingBox();
    const g = page.viewportSize();
    expect(k && g && k.x + k.width <= g.width && k.y + k.height <= g.height, 'kaydet ekranda').toBeTruthy();
    const ustte = await kaydet.evaluate((e) => { const r = e.getBoundingClientRect(); const u = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!u && e.contains(u); });
    expect(ustte, 'kaydetin üstünde başka öğe (bildirim) yok').toBe(true);
    expect(await alt.evaluate((e) => e.scrollWidth - e.clientWidth), 'alt çubuk taşmaz').toBeLessThanOrEqual(0);
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });
});

test.describe('M3 malzeme ayarları', () => {
  // Genişlikler projeden gelir (360, 768, 1280).
  test('bölümler gezilir, sayfa yatay taşmaz', async ({ page, ac }) => {
    await ac('/malzemeler/ayarlar');
    const menu = page.getByRole('navigation', { name: 'Malzeme ayarları bölümleri' });
    await expect(menu.getByRole('button', { name: 'Genel bakış' })).toHaveAttribute('aria-current', 'page');
    for (const bolum of ['Aileler ve sınıflar', 'Kaliteler', 'Ad, açıklama ve zorunlu alanlar', 'Sertifikalar', 'Roller ve yetkiler']) {
      await menu.getByRole('button', { name: bolum, exact: true }).click();
      await expect(page.getByRole('heading', { name: bolum, exact: true, level: 3 })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }
  });

  test('4520 a: Ayarlar sayfası beş bölüm; Onay, kod ve QR bölümü açılır ve taşmaz (eski üst baş penceresi)', async ({ page, ac, ag }) => {
    await ac('/malzemeler/ayarlar');
    await expect(page.getByRole('button', { name: 'Ayarlar', exact: true })).toHaveCount(0);
    const sekmeler = page.getByRole('tablist', { name: 'Ayarlar' });
    await sekmeler.getByRole('tab', { name: /Onay, kod ve QR/ }).click();
    await expect(page).toHaveURL(/\/malzemeler\/ayarlar\?kisim=genel$/);
    await expect(page.getByText('Mükerrer tarama')).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });

  test('Genel bakış özet kartları otomatik ızgarada: 1280\'de 4 + 2 (prototip)', async ({ page, ac }) => {
    await ac('/malzemeler/ayarlar');
    const kartlar = page.locator('.tc-ma-kartlar');
    await expect(kartlar).toBeVisible();
    const satirlar = await kartlar.evaluate((el) => {
      const ustler = [...el.children].map((c) => Math.round(c.getBoundingClientRect().top));
      return [...new Set(ustler)].map((u) => ustler.filter((x) => x === u).length);
    });
    if ((page.viewportSize()?.width ?? 0) >= 1280) expect(satirlar).toEqual([4, 2]);
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  });

  test('bilinmeyen bölüm Genel bakış\'a düşer', async ({ page, ac }) => {
    await ac('/malzemeler/ayarlar?bolum=yok');
    await expect(page.getByRole('navigation', { name: 'Malzeme ayarları bölümleri' }).getByRole('button', { name: 'Genel bakış' }))
      .toHaveAttribute('aria-current', 'page');
  });
});

// Katalog parçası: örnek verideki ORNEK kartlarıyla yalnız okuyan akışlar (yazma testleri birim testlerinde; koşular paralel).
test.describe('M2 katalog', () => {
  const tasmaz = async (page: Parameters<typeof tasmaOlc>[0]) => expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);

  test('liste ve arama: örnek kart bulunur, sayfa yatay taşmaz', async ({ page, ac }) => {
    await ac('/malzemeler');
    // 4520 a: üst kısım tek satırlık panel başlığı; açıklama ve kayıt yeri notu yok.
    await expect(page.getByText(/Her kayıt kodlu bir katalog kalemine dönüşür/)).toHaveCount(0);
    await expect(page.getByRole('tab', { name: /^Tümü \d+$/ })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('searchbox', { name: 'Katalogda ara' }).fill('ORNEK Yuvarlak');
    await expect(page.getByText('ORNEK Yuvarlak çubuk Ø50').first()).toBeVisible();
    await tasmaz(page);
  });

  // 4520 a: tercihi olmayan kullanıcı düz listeyi görür (grup başlığı yok); görünen sütunlar Kod, Ad, Elde, Boşta, Kalite, Ölçü, Açan / düzenleyen, Onay ve Onaylayan
  // (5047 a, 5457; telefonda kartta Kod, Ad, Elde ve Onay; 4715);
  // kod hücresinde seçim kutusu ve tek tür rozeti, renk şeridi yok; 1280'de ilk altısı kaymadan sığar, yalnız kaydın durumu (Açan / düzenleyen, Onay, Onaylayan) sağa taşabilir.
  test('sade tablo: düz liste, dokuz sütun, kod hücresinde seçim kutusu ve tek rozet (4520 a)', async ({ page, ac }) => {
    await ac('/malzemeler');
    const tablo = page.locator('.tc-mk-ana .tc-tablo');
    await expect(tablo.locator('tbody tr[data-satir]').first()).toBeVisible();
    await expect(tablo.locator('tbody tr.tc-tablo-grup')).toHaveCount(0);
    const olcu = await tablo.evaluate((el) => ({
      sutunlar: [...el.querySelector('tbody tr[data-satir]')!.querySelectorAll<HTMLElement>('td[data-sutun]')].filter((td) => getComputedStyle(td).display !== 'none').map((td) => td.dataset['sutun']),
      serit: el.querySelectorAll('.tc-mk-serit').length,
      rozet: [...el.querySelectorAll('tbody tr[data-satir] td[data-sutun="malzeme"]')].every((td) => td.querySelectorAll('.tc-tk-kod').length === 1),
      kutu: el.querySelector('tbody tr[data-satir] .tc-mk-malzeme input[type="checkbox"]') !== null,
    }));
    const telefon = (page.viewportSize()?.width ?? 0) < 768;
    expect(olcu.sutunlar).toEqual(telefon ? ['malzeme', 'ad', 'stok', 'onay'] : ['malzeme', 'ad', 'stok', 'bosta', 'kalite', 'olcu', 'kayitIzi', 'onay', 'onaylayan']);
    expect(olcu.serit).toBe(0);
    expect(olcu.rozet).toBe(true);
    expect(olcu.kutu).toBe(true);
    if ((page.viewportSize()?.width ?? 0) >= 1280) {
      const kap = page.locator('.tc-mk-ana .tc-tablo-kap');
      const tasan = await kap.evaluate((el) => {
        const sag = el.getBoundingClientRect().right;
        return [...el.querySelector('tbody tr[data-satir]')!.querySelectorAll<HTMLElement>('td[data-sutun]')].filter((td) => td.getBoundingClientRect().right > sag + 1).map((td) => td.dataset['sutun']);
      });
      expect(tasan.filter((s) => !['kayitIzi', 'onay', 'onaylayan'].includes(s ?? '')), '1280de yalnız kaydın durumu sağa taşabilir').toEqual([]);
    }
    await tasmaz(page);
  });

  // 4520 a: %130 yazıda 360 (277 px) genişlikte süzgeç, Grupla ve Sütunlar katalog panelinin içinde kalır.
  test('dar ekranda araç satırı katalog panelinden taşmaz (360, %130 yazı)', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g360', 'dar ekran ölçüsü');
    await page.setViewportSize({ width: 277, height: 600 });
    await ac('/malzemeler');
    await expect(page.locator('.tc-mk-ana tbody tr[data-satir]').first()).toBeVisible();
    const tasan = await page.locator('.tc-mk-ana').evaluate((ana) => {
      const sag = ana.getBoundingClientRect().right;
      return [...ana.querySelectorAll<HTMLElement>(':scope > .tc-mk-araclar, :scope > .tc-mk-araclar *')]
        .filter((e) => e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().right > sag + 1).map((e) => e.className);
    });
    expect(tasan, 'panelden taşan araç').toEqual([]);
  });

  // 4520 a: 277 px'te malzeme sayfası Düzenle düğmesi, bölüm başlıkları ve kayıt çubuğu ekrandan taşmaz, yazısı kırpılmaz.
  test('dar ekranda yeni malzeme bölümleri ve kayıt çubuğu ekrana sığar (360, %130 yazı)', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g360', 'dar ekran ölçüsü');
    await page.setViewportSize({ width: 277, height: 600 });
    await ac('/malzemeler');
    await expect(page.locator('.tc-mk-ana tbody tr[data-satir]').first()).toBeVisible();
    await page.getByRole('searchbox', { name: 'Katalogda ara' }).fill('ORNEK Yuvarlak');
    await malzemeKartiAc(page, 'ORNEK Yuvarlak çubuk Ø50');
    await expect(page).toHaveURL(/\/malzemeler\/kart\//);
    const duzenle = await page.getByRole('button', { name: 'Düzenle' }).boundingBox();
    expect(duzenle!.x + duzenle!.width, 'malzeme sayfasında Düzenle ekrandan taşmaz').toBeLessThanOrEqual(277);
    const kimlik = decodeURIComponent(page.url().split('/kart/')[1]!.split('?')[0]!);
    await ac(`/malzemeler/yeni?kart=${encodeURIComponent(kimlik)}`);
    const alt = kayitKutusu(page);
    const aciklama = await page.getByLabel('Açıklama 1').boundingBox();
    expect(aciklama!.width, 'Özette Açıklama 1 kutusu yazılabilir genişlikte').toBeGreaterThanOrEqual(150);
    const kaydet = await alt.getByRole('button', { name: 'Değişiklikleri kaydet' }).boundingBox();
    const cubuk = (await alt.boundingBox())!;
    expect(kaydet!.x + kaydet!.width, 'kaydet düğmesi kayıt çubuğundan taşmaz').toBeLessThanOrEqual(cubuk.x + cubuk.width + 1);
    await bolumAc(page, /Ticari ve sertifika/);
    const tasan = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.tc-my-tek-ad, .tc-my-tek-durum, .tc-my-tek-kaydet .tc-dugme')]
      .filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > window.innerWidth).map((e) => e.textContent));
    expect(tasan, 'kırpılan ya da taşan yazı').toEqual([]);
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  });

  // Eski yoğunluk (kullanıcı, 25.10.2026): fareyle satır 64 px'i, süzgeç satırı 30 px'i geçmez; ad kalın, kod küçük ve soluk.
  test('fareyle eski yoğunluk: satır <= 64 px, süzgeç satırı <= 30 px, ad kalın, kod soluk', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'fare ölçüsü masaüstünde sınanır');
    // 4520 a: Tür sütunu (rozet) varsayılan gizli; kayıtlı sütun tercihiyle açılır.
    await page.addInitScript(() => { localStorage.setItem('tmi-malzemeler-katalog-gizli-sutunlar', JSON.stringify(['guncelleme', 'degisiklik'])); });
    await ac('/malzemeler');
    // 3840 a: süzgeç satırı Aile düğmesinin açtığı panelde ölçülür.
    await page.getByRole('group', { name: 'Süzgeçler' }).getByRole('button', { name: /^Aile/ }).click();
    const satir = page.locator('.tc-mk-ana .tc-tablo tbody tr[data-satir]').first();
    await expect(satir).toBeVisible();
    const olcu = await page.evaluate(() => {
      const tr = document.querySelector('.tc-mk-ana .tc-tablo tbody tr[data-satir]');
      const isaret = document.querySelector('.tc-mk-suz-panel .tc-isaret');
      const ad = document.querySelector('.tc-mk-ana .tc-tablo tbody td[data-sutun="ad"]');
      const kod = document.querySelector('.tc-mk-ana .tc-tablo .tc-tk-metin');
      const rozet = document.querySelector('.tc-mk-ana .tc-tablo .tc-tk-ad');
      return {
        satir: tr?.getBoundingClientRect().height ?? 0,
        isaret: isaret?.getBoundingClientRect().height ?? 0,
        adKalinlik: ad ? Number(getComputedStyle(ad).fontWeight) : 0,
        kodBoyut: kod ? parseFloat(getComputedStyle(kod).fontSize) : 0,
        rozetBuyukHarf: rozet ? getComputedStyle(rozet).textTransform : '',
      };
    });
    expect(olcu.satir).toBeGreaterThan(0);
    expect(olcu.satir).toBeLessThanOrEqual(64);
    expect(olcu.isaret).toBeGreaterThan(0);
    expect(olcu.isaret).toBeLessThanOrEqual(30);
    expect(olcu.adKalinlik).toBeGreaterThanOrEqual(600);
    expect(olcu.kodBoyut).toBeGreaterThan(0);
    expect(olcu.kodBoyut).toBeLessThanOrEqual(12);
    expect(olcu.rozetBuyukHarf).toBe('none');
  });

  // 3839 a: satır malzemenin kendi sayfasını açar; sekmeler kendi modülünün ucundan okur, geri bağlantısı aramayı korur.
  test('malzeme sayfası satırdan açılır, sekmeler ve sayfa taşmaz, geri bağlantısı aramayla kataloga döner', async ({ page, ac }) => {
    await ac('/malzemeler');
    await page.getByRole('searchbox', { name: 'Katalogda ara' }).fill('ORNEK Yuvarlak');
    await malzemeKartiAc(page, 'ORNEK Yuvarlak çubuk Ø50');
    const sayfa = page.getByRole('region', { name: 'Malzeme sayfası' });
    await expect(sayfa).toBeVisible();
    await expect(page).toHaveURL(/\/malzemeler\/kart\/[^/?]+$/);
    await expect(sayfa.getByRole('heading', { level: 2, name: /ORNEK Yuvarlak çubuk/ })).toBeVisible();
    await sayfa.getByRole('button', { name: /diğer işlemler$/ }).click();
    await expect(page.getByRole('menuitem', { name: "Etiket Merkezi'nde bas" })).toBeVisible();
    await page.keyboard.press('Escape');
    await tasmaz(page);
    // İçerik ekran ya da menü kenarına yapışmaz: başlık ve düğmeler sayfa kutusunun içinde, iki yanda boşluk kalır.
    const kenar = await sayfa.evaluate((e) => {
      const s = getComputedStyle(e);
      return { sol: parseFloat(s.paddingLeft), sag: parseFloat(s.paddingRight) };
    });
    expect(kenar.sol, 'sol boşluk').toBeGreaterThan(0);
    expect(kenar.sag, 'sağ boşluk').toBeGreaterThan(0);
    await sayfa.getByRole('tab', { name: 'Stok ve ihtiyaç' }).click();
    await expect(page).toHaveURL(/[?&]sekme=stok/);
    await expect(sayfa.getByRole('tabpanel', { name: 'Stok ve ihtiyaç' })).toBeVisible();
    await tasmaz(page);
    // 3854: Satış sekmesi siparis ve teklif listesini kartla süzer; iki tablo da dar ekranda taşmaz.
    await sayfa.getByRole('tab', { name: 'Satış' }).click();
    await expect(page).toHaveURL(/[?&]sekme=satis/);
    const satis = sayfa.getByRole('tabpanel', { name: 'Satış' });
    await expect(satis.getByRole('heading', { name: 'Satış siparişleri' })).toBeVisible();
    await expect(satis.getByRole('heading', { name: 'Teklifler' })).toBeVisible();
    await expect(satis.getByRole('alert')).toHaveCount(0);
    await tasmaz(page);
    await sayfa.getByRole('button', { name: 'Malzeme Kataloğu' }).click();
    await expect(page.getByRole('searchbox', { name: 'Katalogda ara' })).toHaveValue('ORNEK Yuvarlak');
  });

  test('eski ?kart= bağlantısı malzeme sayfasına yönlenir', async ({ page, ac }) => {
    await ac('/malzemeler');
    await page.getByRole('searchbox', { name: 'Katalogda ara' }).fill('ORNEK Yuvarlak');
    await malzemeKartiAc(page, 'ORNEK Yuvarlak çubuk Ø50');
    const kimlik = new URL(page.url()).pathname.split('/').at(-1) ?? '';
    await ac(`/malzemeler?kart=${kimlik}`);
    await expect(page).toHaveURL(new RegExp(`/malzemeler/kart/${kimlik}$`));
    await expect(page.getByRole('region', { name: 'Malzeme sayfası' })).toBeVisible();
  });

  // 3855: Üretim sekmesi rotaların altında ürünün üretim emirlerini verir; dar ekranda taşmaz.
  test('malzeme sayfasının Üretim sekmesi rotaları ve üretim emirlerini hatasız gösterir', async ({ page, ac }) => {
    await ac('/malzemeler');
    await page.getByRole('searchbox', { name: 'Katalogda ara' }).fill('ORNEK Yuvarlak');
    await malzemeKartiAc(page, 'ORNEK Yuvarlak çubuk Ø50');
    const sayfa = page.getByRole('region', { name: 'Malzeme sayfası' });
    await sayfa.getByRole('tab', { name: 'Üretim' }).click();
    const uretim = sayfa.getByRole('tabpanel', { name: 'Üretim' });
    await expect(uretim.getByRole('heading', { name: 'Rotalar' })).toBeVisible();
    await expect(uretim.getByRole('heading', { name: 'Üretim emirleri' })).toBeVisible();
    await expect(uretim.getByRole('alert')).toHaveCount(0);
    await uretim.getByRole('checkbox', { name: 'Bitenler de' }).check();
    await expect(uretim.getByRole('alert')).toHaveCount(0);
    await tasmaz(page);
  });

  test('süzgeç seçilince liste daralır ve aktif süzgeç çipi çıkar', async ({ page, ac }) => {
    await ac('/malzemeler');
    // 4715: tür, listenin üstündeki sekmeyle seçilir.
    await page.getByRole('tab', { name: /^Hizmet/ }).click();
    await expect(page.getByText('ORNEK Yuvarlak çubuk Ø50')).toHaveCount(0);
    await tasmaz(page);
    await page.getByRole('tab', { name: /^Tümü/ }).click();
    // 3840 a: masaüstünde Aile düğmesi, telefonda tek "Süzgeçler" düğmesi aynı paneli açar.
    await page.getByRole('group', { name: 'Süzgeçler' }).getByRole('button', { name: /^(Aile|Süzgeçler)/ }).click();
    const aile = page.getByRole('dialog', { name: /süzgeci$/ }).getByRole('group', { name: /Aile/ });
    await aile.getByRole('checkbox', { name: /Metal/ }).check();
    await expect(page.getByRole('button', { name: /Metal.*kaldır/ })).toBeVisible();
    await tasmaz(page);
  });

  test('iki kart seçilince karşılaştırma açılır', async ({ page, ac }) => {
    await ac('/malzemeler');
    await page.getByRole('searchbox', { name: 'Katalogda ara' }).fill('ORNEK');
    const kutular = page.getByRole('checkbox', { name: / seç$/ });
    await kutular.nth(0).check();
    await kutular.nth(1).check();
    await page.getByRole('button', { name: /Karşılaştır/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await tasmaz(page);
  });

  test('Diğer panelinden CSV indirilir', async ({ page, ac }) => {
    await ac('/malzemeler');
    await page.getByRole('button', { name: 'Diğer', exact: true }).click();
    const [indirme] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'CSV dışa aktar' }).click()]);
    expect(indirme.suggestedFilename()).toBe('malzeme-katalogu.csv');
  });
});

test.describe('M4 Logo gönderimi ve kılavuz', () => {
  test('Logo gönderimi Ayarlar sayfasının bölümüdür; eski adres oraya yönlenir, yazma yok, sayfa yatay taşmaz (497/6 a, 4520 a)', async ({ page, ac, ag }) => {
    await ac('/malzemeler/logo');
    await expect(page).toHaveURL(/\/malzemeler\/ayarlar\?kisim=logo$/);
    const serit = page.getByRole('navigation', { name: 'Malzeme Kataloğu menüsü' });
    await expect(serit.locator('[aria-current="page"]')).toHaveText(/^Ayarlar/);
    await expect(page.getByRole('table', { name: 'Logo gönderim durumu' })).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });

  test('Kılavuz: bölümler ve tablolar çizilir, sayfa yatay taşmaz', async ({ page, ac, ag }) => {
    await ac('/malzemeler/kilavuz');
    await expect(page.getByRole('heading', { name: 'Kart nasıl açılır?' })).toBeVisible();
    // Telefonda bölümler kapalı başlar (4927); tablolar bölüm açılınca görünür.
    const kapali = page.locator('details.tc-ml-acilir');
    if ((page.viewportSize()?.width ?? 0) < 768) {
      await expect(kapali).toHaveCount(9);
      await expect(page.getByRole('table')).toHaveCount(0);
      for (const ad of ['Arama kutusuna nasıl yazmalıyım?', 'Roller']) await kapali.locator('summary').filter({ hasText: ad }).click();
    } else await expect(kapali).toHaveCount(0);
    await expect(page.getByRole('table', { name: 'Arama örnekleri' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Roller ve yetkiler' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });
});

// Her rolde görünürlük eşitliği (572, 553 2 ile aynı ölçüt): şeritte görülen bölümü ekran açar, görülmeyeni açmaz. Şeritte görmek
// maddedir (işlem); açmak, adres değişmeden bölümün yetki engeli olmadan açılmasıdır. Sayfa işlemi olmayan "Yetkiniz yok" görür. Ölçü tek genişlikte: görünürlük genişliğe bağlı değildir.
const BOLUMLER = [['/malzemeler', 'Katalog'], ['/malzemeler/alternatifler', 'İkame ve alternatifler'], ['/malzemeler/ayarlar', 'Ayarlar']] as const;

async function seritMaddeleri(page: Page): Promise<string[]> {
  const serit = page.getByRole('navigation', { name: 'Malzeme Kataloğu menüsü' });
  await expect(serit.or(page.getByRole('heading', { name: 'Yetkiniz yok' })).first()).toBeVisible({ timeout: 15_000 });
  if (await serit.count() === 0) return [];
  return serit.getByRole('link').evaluateAll((l) => l.map((a) => a.getAttribute('href') ?? ''));
}

for (const hesap of HESAPLAR) {
  test.describe(`572 görünürlük eşitliği · ${hesap}`, () => {
    test.use({ hesap });
    test('şeritte görünen bölümler açılır, görünmeyenler açılmaz', async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'görünürlük genişliğe bağlı değil');
      test.setTimeout(120_000);
      await ac('/malzemeler');
      const serit = new Set(await seritMaddeleri(page));
      const beklenen = BOLUMLER.filter(([yol]) => serit.has(yol)).map(([, ad]) => ad);
      const acilan: string[] = [];
      for (const [yol, ad] of BOLUMLER) {
        await ac(yol);
        const govde = page.locator('main .tc-myeni-govde');
        await expect(govde.or(page.getByRole('heading', { name: 'Yetkiniz yok' })).first()).toBeVisible({ timeout: 15_000 });
        if (await govde.count() === 0 || new URL(page.url()).pathname !== yol) continue;
        await expect(govde.locator(':scope > *').first()).toBeVisible();
        const engel = await govde.getByText('Bu bölümü görme yetkin yok.').count();
        if (engel === 0 && (await seritMaddeleri(page)).includes(yol)) acilan.push(ad);
      }
      bilgi.annotations.push({ type: 'şeritte görülen', description: beklenen.join(', ') });
      expect(acilan, `${hesap}: şeritte görülen bölümler`).toEqual(beklenen);
    });
  });
}

// Hiza (1937): düzen ve akış değişmez; yalnız kayan, oynayan ve dağılan parçalar sınanır.
test.describe('1937 hiza', () => {
  // 4715: Excel, CSV ve JSON "Diğer" panelindedir.
  // 4350: alt yazı yoktur; kalite, sınıf, form, ölçü, ağırlık, birim ve tedarikçi kendi sütununda tek parça değerdir.
  test('katalog: dışa aktarma Diğer panelinde; her bilgi kendi hücresinde tek parça, alt yazı yok', async ({ page, ac }, bilgi) => {
    // 4520 a: sınıf, ağırlık, birim ve tedarikçi varsayılan gizli; kayıtlı sütun tercihiyle açılır.
    await page.addInitScript(() => { localStorage.setItem('tmi-malzemeler-katalog-gizli-sutunlar', JSON.stringify(['guncelleme', 'degisiklik'])); });
    await ac('/malzemeler');
    await page.getByRole('button', { name: 'Diğer', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Liste ayarları' }).getByRole('button', { name: /dışa (ve içe )?aktar$/ })).toHaveText(['Excel: şablon, dışa ve içe aktar', 'CSV dışa aktar', 'JSON dışa aktar']);
    await page.keyboard.press('Escape');
    if (bilgi.project.name === 'g360') return; // telefonda liste karttır; sütun hücreleri yoktur (4715)
    await expect(page.locator('.tc-mk-ana tbody tr[data-satir]').first()).toBeVisible();
    const satir = page.locator('.tc-mk-ana tbody tr[data-satir]').first();
    const olcu = await satir.evaluate((tr) => ['kalite', 'sinif', 'form', 'olcu', 'agirlik', 'birim', 'tedarikci']
      .map((a) => tr.querySelector<HTMLElement>(`td[data-sutun="${a}"]`))
      .filter((td): td is HTMLElement => td !== null)
      .map((td) => ({ sutun: td.dataset.sutun ?? '', alt: td.querySelector('small, .tc-mk-alt') !== null, metin: td.innerText.trim() })));
    expect(olcu.map((h) => h.sutun)).toEqual(['kalite', 'sinif', 'form', 'olcu', 'agirlik', 'birim', 'tedarikci']);
    for (const h of olcu) {
      expect(h.alt, `${h.sutun} alt yazısız`).toBe(false);
      expect(h.metin, `${h.sutun} tek satır`).not.toContain('\n');
      expect(h.metin.length, `${h.sutun} değer ya da "—"`).toBeGreaterThan(0);
    }
  });

  test('sihirbaz: tür kartlarının adı aynı satırda aynı yükseklikte; özette açıklama kutuları ve föy değerleri hizalı', async ({ page, ag, ac }) => {
    await ac('/malzemeler/yeni?tur=hizmet');
    await expect(page.getByRole('heading', { name: 'Malzeme türü' })).toBeVisible();
    const adlar = await page.locator('.tc-my-turler .tc-my-kart').evaluateAll((l) => l.map((k) => ({
      kart: Math.round(k.getBoundingClientRect().top), ad: Math.round(k.querySelector('.tc-my-kart-ad')!.getBoundingClientRect().top - k.getBoundingClientRect().top),
    })));
    const satirlar = new Map<number, Set<number>>();
    for (const a of adlar) satirlar.set(a.kart, (satirlar.get(a.kart) ?? new Set()).add(a.ad));
    for (const [, farklar] of satirlar) expect(farklar.size, 'aynı satırdaki kartlarda ad aynı yükseklikte').toBe(1);

    const sonraki = page.getByRole('button', { name: 'Sonraki bölüm' });
    await page.getByRole('button', { name: /Yüzey işlem ve kaplama/ }).click();
    await expect(page.getByRole('heading', { name: 'Hizmet tanımı' })).toBeVisible();
    await page.getByText('Alınan', { exact: true }).first().click();
    await page.getByText('Eloksal', { exact: true }).first().click();
    await sonraki.click();
    await expect(page.getByRole('heading', { name: 'Ticari bilgiler' })).toBeVisible();
    await sonraki.click();
    await expect(page.getByRole('heading', { name: 'Özet ve kayıt' })).toBeVisible();
    const kutular = await page.getByRole('textbox', { name: /^Açıklama [123]$/ }).evaluateAll((l) => l.map((g) => Math.round(g.getBoundingClientRect().right)));
    expect(kutular.length).toBe(3);
    expect(new Set(kutular).size, 'açıklama kutularının sağ kenarı aynı').toBe(1);
    const degerler = await page.locator('.tc-my-tek-govde .tc-foy:not(.tc-foy-kisa) dd').evaluateAll((l) => l.map((d) => Math.round(d.getBoundingClientRect().left)));
    expect(degerler.length).toBeGreaterThan(3);
    // 480 altında etiket ve değer alt alta; değerler yine aynı soldan başlar.
    expect(new Set(degerler).size, 'föy değerleri bölümden bölüme aynı soldan başlar').toBe(1);
    expect(ag.yazmalar).toEqual([]);
  });
});

// 4158 a: kompakt şerit düzeni ve tıklama akışı.
test.describe('M-4158 sihirbaz düzeni ve akışı', () => {
  test('aile ve kalite seçince sonraki adım açılır, form seçince ilk ölçü odak alır; seçili kart sarı işaretli, kapalı bölümde değeri', async ({ page, ag, ac }, bilgi) => {
    await ac('/malzemeler/yeni');
    const g = page.viewportSize()?.width ?? 0;
    await page.locator('.tc-my-kart[data-aile="metal"]').click();
    await expect(page.getByRole('heading', { name: 'Kalite ve standart', level: 2 })).toBeVisible();
    await page.locator('.tc-my-kaliteler .tc-my-kalite:not(.tc-my-kalite-ozel)').first().click();
    await expect(page.getByRole('heading', { name: 'Form, ölçü, tolerans', level: 2 })).toBeVisible();
    const form = page.locator('.tc-my-form').first();
    await form.click();
    await expect(form).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#tc-my-ilk-olcu')).toBeFocused();
    const renk = await form.evaluate((e) => {
      const ol = document.createElement('span');
      ol.style.color = 'var(--hazard)';
      e.appendChild(ol);
      const sari = getComputedStyle(ol).color;
      ol.remove();
      return { cizgi: getComputedStyle(e).outlineColor, sari, tik: getComputedStyle(e, '::after').content };
    });
    expect(renk.cizgi, 'seçili form sarı çizgili').toBe(renk.sari);
    expect(renk.tik).toContain('✓');
    // 4715: kapalı bölüm değerini başlığında yazar; özet genişte bölümlerin sağında, darda altındadır.
    await expect(page.getByRole('group', { name: 'Seçimler' })).toHaveCount(0);
    await expect(bolumler(page).getByRole('button', { name: /Tür ve aile/ })).toContainText('Metal');
    const yer = await page.evaluate(() => {
      const a = document.querySelector('.tc-my-tek-sol')!.getBoundingClientRect();
      const b = document.querySelector('.tc-my-tek-ozet')!.getBoundingClientRect();
      return { sagda: b.left >= a.right - 1, altta: b.top >= a.bottom - 1 };
    });
    expect(yer).toEqual(g >= 1280 ? { sagda: true, altta: false } : { sagda: false, altta: true });
    await expect(kayitKutusu(page).getByRole('button', { name: 'Kataloğa kaydet' })).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    // Bölüm açılınca başlığı görünür kalır: üstteki uzun bölüm kapanınca sayfa kısalır.
    await bolumAc(page, /Özet ve kayıt/);
    await expect(bolumler(page).getByRole('button', { name: /Özet ve kayıt/ })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('heading', { name: 'Özet ve kayıt', level: 2 })).toBeVisible();
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });

  // 4158-3: sağ panel kalkınca ölçüden çizilen model sayfa genişliğinde 4:3 çizilip ekranı kaplıyordu; boyu ekranın %40'ında kalır.
  test('ölçüden çizilen 3B model ekranı kaplamaz: form adımında ve özette boyu ekranın %40ını geçmez', async ({ page, ag, ac }, bilgi) => {
    await ac('/malzemeler/yeni');
    const g = page.viewportSize() ?? { width: 0, height: 0 };
    await page.locator('.tc-my-kart[data-aile="metal"]').click();
    await page.locator('.tc-my-kaliteler .tc-my-kalite:not(.tc-my-kalite-ozel)').first().click();
    await page.locator('.tc-my-form').first().click();
    const olculer = page.locator('.tc-my-tek-govde input[inputmode="decimal"]').filter({ visible: true });
    const n = await olculer.count();
    expect(n).toBeGreaterThan(0);
    for (let i = 0; i < n; i += 1) await olculer.nth(i).fill(String(40 + i * 10));
    const boyKontrol = async (yer: string) => {
      const model = page.locator('.tc-om-model').filter({ visible: true }).first();
      await expect(model, `${yer}: model görünür`).toBeVisible();
      const k = await model.boundingBox();
      expect(k, `${yer}: model ölçüsü`).not.toBeNull();
      expect(k!.height, `${yer}: model boyu ekranın %40'ı içinde`).toBeLessThanOrEqual(g.height * 0.4 + 1);
      expect(k!.width, `${yer}: model genişliği sayfayı aşmaz`).toBeLessThanOrEqual(g.width);
    };
    // Form adımında model yalnız dar alanda (780 altı) kesitin altında çizilir; genişte yalnız özette.
    if (g.width < 780) await boyKontrol('form');
    await bolumAc(page, /Özet ve kayıt/);
    await expect(page.getByRole('heading', { name: 'Özet ve kayıt', level: 2 })).toBeVisible();
    await boyKontrol('özet');
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await page.locator('.tc-om-model').filter({ visible: true }).first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: bilgi.outputPath(`4158-3-model-${String(g.width)}.png`) });
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });
});

// 3321-1: "3B modelden öner" ham hesabını geometri sunucusundan okur; uçlar sabit cevapla (hesabın kendisi geometri testlerinde).
test.describe('M-3321 3B modelden öner', () => {
  test('dönel milde öneriler "dönel parça" rozetiyle, şerit taşmadan görünür', async ({ page, ac, ag }, bilgi) => {
    const json = (govde: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(govde) });
    const formu = (form: string, olcu: Record<string, number> | null, kesimBoyuMm: number | null, neden: string | null = null) =>
      ({ form, neden, olcu, kesimBoyuMm, kesimEnMm: null, hamHacimMm3: olcu === null ? null : 1, enYakinKart: null });
    await page.route('**/api/geometri/**', async (r) => {
      const yol = new URL(r.request().url()).pathname.replace('/api', '');
      if (yol === '/geometri/modeller') {
        return r.fulfill(json({ satirlar: [{ malzemeNo: 1, malzemeKodu: 'MM-ORN-00001', malzemeAdi: 'Örnek mil', belgeId: 1, belgeAdi: 'orn-mil.step', revizyonId: 7, harf: 'A', revKodu: 'B', dosyaTuru: 'step', durum: 'bitti', hataMetni: null }], toplam: 1, sayfa: 1, sayfaBoyu: 50 }));
      }
      if (yol === '/geometri/analizler/7') return r.fulfill(json({ revizyonId: 7, analiz: { obb: { a: 118, b: 46, c: 46, cap: 46, yon: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] }, hacimMm3: 142000 } }));
      if (yol === '/geometri/ham-onerisi/7') {
        return r.fulfill(json({
          revizyonId: 7, payMm: 2, payKaynagi: 'istek', kesmeMm: 3, enAz: { a: 122, b: 50, c: 50 }, kaliteler: [], neden: 'stok-listesi-yok', oneriler: [],
          donel: { kenar: 'a', capMm: 46, boyMm: 118, icCapMm: null },
          formlar: [formu('cubuk', { d: 50 }, 125), formu('altigen', { s: 50 }, 125), formu('lama', { a: 50, b: 50 }, 125), formu('levha', null, null, 'plaka-degil'),
            formu('blok', { a: 122, b: 50, h: 50 }, null), formu('boru', null, null, 'delik-yok'), formu('disk', null, null, 'donel-degil')],
        }));
      }
      return r.fulfill({ status: 404, contentType: 'application/json', body: '{"kod":"BULUNAMADI","mesaj":"Yok."}' });
    });
    await ac('/malzemeler/yeni?kopya=ornek-cubuk');
    const serit = page.getByRole('region', { name: '3B modelden öner' });
    await expect(serit).toBeVisible();
    // 4158 a: kutu katlı gelir; başlığa basınca açılır.
    await expect(serit.getByRole('combobox', { name: 'Parçanın 3B modeli' })).toBeHidden();
    await serit.getByText('3B modelden öner').click();
    await serit.getByRole('combobox', { name: 'Parçanın 3B modeli' }).selectOption('7');
    const oneriler = serit.getByRole('group', { name: 'Ham önerileri' });
    await expect(oneriler.getByRole('button').first()).toBeVisible();
    await expect(oneriler.getByText('dönel parça').first()).toBeVisible();
    await expect(serit.getByText(/dönel parça.*dış çap Ø46/)).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await serit.screenshot({ path: bilgi.outputPath(`3321-1-sihirbaz-${String(page.viewportSize()?.width ?? 0)}.png`) });
    expect(ag.hatalar.filter((h) => !h.includes('404'))).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });
});

// 3319 a, 4463 B, 4520 a, 4654: katalogda ve yeni malzemede Logo araması. Köprü ekran ortamında yoktur; Logo uçları sahte cevapla döner.
test.describe('M-3319 katalogda Logo araması', () => {
  const satir = (no: number, kod: string, ad: string, durum: 'yeni' | 'bagli' | 'bagsiz', aktif: boolean, kartTuru: string, tmi: unknown = null) => ({
    logoKayitNo: no, kod, ad, birimSeti: 'ADET', kartTuru, aktif, stok: null, sonHareket: null, kullanimNedenleri: null, durum, koduUyar: true,
    topluBaglanir: false, topluAlinir: false, kararNedeni: null, tmi, farklar: [],
  });
  const kartlar = [
    satir(40, 'ORN-LG-1040', 'Deneme mil celigi 40', 'yeni', true, '10'),
    satir(41, 'ORN-LG-1041', 'Deneme mil celigi 41', 'bagli', true, '10',
      { kimlik: 'orn-41', stokKodu: 'HM-ORN-00412', ad: 'Deneme', birim: 'adet', onayDurumu: 'aktif', surum: 1, logoKayitli: true }),
    satir(42, 'ORN-LG-2210', 'Deneme flans on islenmis', 'yeni', false, '11'),
    satir(43, 'ORN-LG-3001', 'Deneme kaplama', 'yeni', true, '13'),
  ];
  async function sahteLogo(page: Page) {
    await page.route('**/api/logo-gecisi/malzeme-arama-durumu', (r) => r.fulfill({ json: { acik: true, neden: null } }));
    await page.route('**/api/logo-gecisi/malzeme-ara?*', (r) => r.fulfill({ json: { durum: 'tamam', ileti: null, kartlar: kartlar.map((k) => ({ logoKayitNo: k.logoKayitNo, kod: k.kod, ad: k.ad })) } }));
    await page.route('**/api/logo-gecisi/malzeme-ekle', (r) => r.fulfill({ json: { eklenen: kartlar.length } }));
    await page.route('**/api/malzeme-logo-gecisi?kayitlar=*', (r) => r.fulfill({
      json: {
        baglanti: true, okuma: { acik: false, suruyor: false, okunan: 4, sonTamam: null },
        sayilar: { toplam: 4, stoklu: 0, yeni: 3, bagsiz: 0, bagli: 1, kullanimDisi: 1, kullanilan: null, kararBekleyen: 0 },
        suzgec: 'tumu', kullanim: false, canliArama: true, uyan: 4, kartlar, sayfa: 0, sonrakiSayfa: null,
      },
    }));
  }

  // 4654: katalogdaki arama metni Logo'da da kendiliğinden aranır; katalogda kart varsa şerit tek satır, yoksa açık.
  test('katalogda kart yoksa Logo sonuçları açık gelir, liste "katalogda yok" der; sayfa taşmaz', async ({ page, ag, ac }, bilgi) => {
    await sahteLogo(page);
    await ac('/malzemeler');
    await page.getByRole('searchbox', { name: 'Katalogda ara' }).fill('ORN-YOK-4654');
    await expect(page.getByText('"ORN-YOK-4654" katalogda yok.')).toBeVisible();
    const serit = page.getByRole('region', { name: "Logo'da bulunanlar" });
    await expect(serit.getByRole('button', { name: /CORE'a al$/ }).first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('button', { name: "Logo'da da ara" })).toHaveCount(0);
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath(`4654-katalogda-yok-${String(page.viewportSize()?.width ?? 0)}.png`) });
    expect(ag.hatalar).toEqual([]);
  });

  // 4701: Logo'nun hizmet kartları aynı listede; CORE'da olmayan hizmetin kartı dolu açılır, kayıt gitmez.
  test('katalog aramasında Logo hizmeti görünür; "Hizmet kartı aç" dolu hizmet kartına gider', async ({ page, ag, ac }) => {
    await sahteLogo(page);
    await page.route('**/api/logo/hizmet-ara?*', (r) => r.fulfill({ json: { durum: 'tamam', ileti: null, kartlar: [{ logoKayitNo: 90, kod: 'ORN-LGH-4701', ad: 'ORNEK fason kaplama hizmeti', coreda: false }] } }));
    await ac('/malzemeler');
    await page.getByRole('searchbox', { name: 'Katalogda ara' }).fill('ORN-YOK-4701');
    const satir4701 = page.getByRole('region', { name: "Logo'da bulunanlar" }).getByRole('listitem').filter({ hasText: 'ORN-LGH-4701' });
    await expect(satir4701.getByText('Hizmet', { exact: true })).toBeVisible({ timeout: 10_000 });
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await satir4701.getByRole('button', { name: 'ORN-LGH-4701 için hizmet kartı aç' }).click();
    await page.getByRole('button', { name: 'Yüzey işlem ve kaplama' }).click();
    await expect(page.getByLabel(/^Hizmet adı/)).toHaveValue('ORNEK fason kaplama hizmeti');
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
    // Arama bulunan malzeme kartlarını aynaya yazar (4654); hizmet kartı yalnız kaydedilince yazılır.
    expect(ag.yazmalar.filter((y) => y !== 'POST /api/logo-gecisi/malzeme-ekle')).toEqual([]);
  });

  test('katalogda kart varsa Logo sonucu tek satırdır, liste yerinde kalır; Göster açar; sayfa taşmaz', async ({ page, ag, ac }, bilgi) => {
    await sahteLogo(page);
    await ac('/malzemeler');
    await page.getByRole('searchbox', { name: 'Katalogda ara' }).fill('ORNEK Yuvarlak');
    const goster = page.getByRole('button', { name: /^Logo'da bulunanları göster/ });
    await expect(goster).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('region', { name: "Logo'da bulunanlar" })).toHaveCount(0);
    await expect(page.getByRole('table', { name: 'Malzeme kataloğu' })).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath(`4654-katalogda-var-${String(page.viewportSize()?.width ?? 0)}.png`) });
    await goster.click();
    await expect(page.getByRole('region', { name: "Logo'da bulunanlar" }).getByRole('button', { name: /CORE'a al$/ }).first()).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });

  test('yeni malzeme ilk adımı katalogda ve Logo\'da birlikte arar; iki grup, Logo satırında "CORE\'a al"; sayfa taşmaz', async ({ page, ag, ac }) => {
    await sahteLogo(page);
    await ac('/malzemeler/yeni');
    await page.getByRole('searchbox', { name: "Katalogda ve Logo'da ara" }).fill('ORNEK mil');
    await expect(page.getByRole('region', { name: 'Katalogda' })).toBeVisible();
    const logo = page.getByRole('region', { name: "Logo'da" });
    await expect(logo.getByRole('region', { name: "Logo'da bulunanlar" })).toBeVisible({ timeout: 10_000 });
    await expect(logo.getByRole('button', { name: /CORE'a al$/ }).first()).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });
});

// 3343, 3474-1: Logo geçişi cariler sekmesi, eşleştirme listesi. Liste Logo cari aynasından gelir; ekran ortamında ayna ve köprü
// yoktur, liste, ön kontrol okuması, toplu komut ve son işlem sahte cevapla döner.
test.describe('M-3343 Logo geçişi cariler', () => {
  const aday = (firmaId: number, ek: Record<string, unknown> = {}) => ({
    firmaId, kod: `ORN-F-${firmaId}`, ad: `ORN Deneme Firma ${firmaId}`, aktif: true, neden: 'kod', logoyaBagli: false, baglanabilir: true, surum: 2, ...ek,
  });
  const satir = (kod: string, durum: string, adaylar: unknown[] = [], alinamaz: string | null = null) =>
    ({ kod, ad: `ORN Deneme Cari ${kod}`, durum, alinamaz, adaylar });
  const satirlar = [
    satir('ORN-C-1001', 'bagli', [aday(11, { neden: 'cari-kodu', logoyaBagli: true, baglanabilir: false })]),
    satir('ORN-C-1002', 'baglanabilir', [aday(12)]),
    satir('ORN-C-1003', 'yeni'),
    satir('ORN-C-1004', 'yeni'),
    satir('ORN-C-1005', 'eslesik', [aday(15), aday(16, { neden: 'vergi-no' })]),
    satir(`ORN-C-1006-${'X'.repeat(36)}`, 'alinamaz', [], 'Logo cari kodu 1-40 karakter olmalı; bu cari TMI\'ye alınamaz.'),
  ];
  const liste = {
    baglanti: true, okuma: { acik: true, sonOkuma: '2026-11-20T06:00:00Z' },
    sayilar: { tumu: 6, yeni: 2, baglanabilir: 1, bagli: 1, eslesik: 1, alinamaz: 1 },
    suzgec: 'tumu', uyan: 6, sayfa: 0, sonrakiSayfa: null, satirlar,
    secilebilir: [
      { kod: 'ORN-C-1002', islem: 'bagla', firmaId: 12, surum: 2 }, { kod: 'ORN-C-1003', islem: 'al', firmaId: null, surum: null },
      { kod: 'ORN-C-1004', islem: 'al', firmaId: null, surum: null },
    ],
  };
  const kart = (no: number, kod: string, eslesme: unknown = null) => ({
    logoKayitNo: no, kod, ad: `ORN Deneme Cari ${kod}`, aktif: true, vergiNo: null, il: 'Deneme Il', telefon: null, eslesme, alinamaz: null,
    oneri: {
      kod, ad: `ORN Deneme Cari ${kod}`, tur: 'musteri', ulkeKodu: 'TR', vergiNo: null, vergiDairesi: null, adres: null, ilce: null, il: 'Deneme Il',
      postaKodu: null, telefon: null, ePosta: null, logoCariKodu: kod,
    },
  });
  const okunan = [
    kart(2, 'ORN-C-1002', { firmaId: 12, kod: 'ORN-F-12', ad: 'ORN Deneme Firma 12', neden: 'kod', baglanabilir: true, surum: 2 }),
    kart(3, 'ORN-C-1003'), kart(4, 'ORN-C-1004'),
  ];
  const toplu = {
    islem: '00000000-0000-4000-8000-000000003343',
    sonuclar: [
      { logoKodu: 'ORN-C-1002', islem: 'bagla', tamam: true, firma: { id: 12, kod: 'ORN-C-1002', ad: 'ORN Deneme Firma 12' }, ileti: null },
      { logoKodu: 'ORN-C-1003', islem: 'al', tamam: true, firma: { id: 30, kod: 'ORN-C-1003', ad: 'ORN Deneme Cari ORN-C-1003' }, ileti: null },
      { logoKodu: 'ORN-C-1004', islem: 'al', tamam: false, firma: null, ileti: 'Bu cari TMI\'de var: ORN-F-40. Yeni kart açılmaz; firmayı Logo\'ya bağlayın.' },
    ],
  };

  test('liste, önerileri kabul et, ön kontrol, toplu işlem, sonuç ve son işlem şeridi; sayfa yatay taşmaz', async ({ page, ag, ac }) => {
    let son: unknown = { islem: null };
    await page.route('**/api/musteri-tedarikci/logo-cari/liste?*', (r) => r.fulfill({ json: liste }));
    await page.route('**/api/musteri-tedarikci/logo-cari/son-islem', (r) => r.fulfill({ json: son }));
    await page.route('**/api/logo/cari-crm?*', (r) => r.fulfill({ json: { durumlar: [] } }));
    await page.route('**/api/musteri-tedarikci/logo-cari/kartlar?*', (r) => {
      const kodlar = decodeURIComponent(new URL(r.request().url()).searchParams.get('kodlar') ?? '').split(',');
      return r.fulfill({ json: { durum: 'tamam', ileti: null, cariler: okunan.filter((k) => kodlar.includes(k.kod)), okunamayan: [] } });
    });
    await page.route('**/api/musteri-tedarikci/logo-cari/toplu', (r) => {
      son = {
        islem: {
          islem: toplu.islem, zaman: '2026-11-20T07:00:00Z', geriAlinabilir: true,
          satirlar: toplu.sonuclar.map((x) => ({ ...x, geriAlindi: false, geriIleti: null })),
        },
      };
      return r.fulfill({ json: toplu });
    });
    await ac('/logo-gecisi');
    await page.getByRole('tab', { name: 'Cariler' }).click();
    const tablo = page.getByRole('table', { name: 'Logo carileri' });
    await expect(tablo.getByText('ORN-C-1002').first()).toBeVisible();
    await expect(tablo.getByText('Bağlanabilir').first()).toBeVisible();
    await expect(tablo.getByText('Elle bakılmalı').first()).toBeVisible();
    await expect(tablo.getByText('Alınamaz').first()).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath('cariler.png'), fullPage: true });
    await page.getByRole('button', { name: 'Önerileri kabul et' }).click();
    await expect(page.getByText('3 seçili: 1 bağla, 2 yeni firma')).toBeVisible();
    await page.getByRole('button', { name: 'Ön kontrol' }).click();
    const pencere = page.getByRole('dialog', { name: 'Ön kontrol' });
    const isle = pencere.getByRole('button', { name: '1 bağla, 2 al' });
    await expect(isle).toBeEnabled();
    expect((await tasmaOlc(page)).belge, 'pencerede yatay taşma').toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath('cariler-pencere.png') });
    await isle.click();
    const sonuc = page.getByRole('dialog', { name: 'Sonuç' });
    await expect(sonuc.getByText('1 bağlandı, 1 firma açıldı, 1 işlenemedi.')).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('cariler-sonuc.png') });
    await sonuc.getByRole('button', { name: 'Tamam' }).click();
    const serit = page.getByRole('region', { name: 'Son toplu işlem' });
    await expect(serit.getByRole('button', { name: 'Geri al' })).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'şeritte yatay taşma').toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });
});

// 3839 a: yönetici olmayan rollerde malzeme sayfasının her sekmesi kendi modülünün okumasıyla görünür; görünen sekme uçtan yetki hatası
// almaz (ekran gizler, uç denetler; görünen = açılan). Düzenle yalnız malzemeler.yaz olanda.
for (const kullanim of [{ hesap: 'ornek.depo' }, { hesap: 'ornek.satis' }, { hesap: 'ornek.planlama' }] as const) {
  const { hesap } = kullanim;
  test.describe(`3839 malzeme sayfası · ${hesap}`, () => {
    test.use(kullanim);
    test('görünen her sekme hatasız açılır', async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'görünürlük genişliğe bağlı değil');
      await ac('/malzemeler');
      const ara = page.getByRole('searchbox', { name: 'Katalogda ara' });
      await expect(ara.or(page.getByRole('heading', { name: 'Yetkiniz yok' })).first()).toBeVisible({ timeout: 15_000 });
      test.skip(await ara.count() === 0, `${hesap} katalogu görmüyor`);
      await ara.fill('ORNEK Yuvarlak');
      await malzemeKartiAc(page, 'ORNEK Yuvarlak çubuk Ø50');
      const sayfa = page.getByRole('region', { name: 'Malzeme sayfası' });
      await expect(sayfa).toBeVisible();
      const sekmeler = await sayfa.getByRole('tab').allTextContents();
      bilgi.annotations.push({ type: 'sekmeler', description: sekmeler.join(', ') || 'yalnız Kart' });
      for (const ad of sekmeler) {
        await sayfa.getByRole('tab', { name: ad.trim() }).click();
        const govde = sayfa.getByRole('tabpanel', { name: ad.trim() });
        await expect(govde).toBeVisible();
        await expect(govde.getByRole('status').filter({ hasText: /Yükleniyor/ })).toHaveCount(0, { timeout: 15_000 });
        await expect(govde.getByRole('alert'), `${hesap}: ${ad} sekmesi`).toHaveCount(0);
      }
    });
  });
}
