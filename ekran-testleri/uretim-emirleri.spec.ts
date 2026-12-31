import type { Page, Route } from '@playwright/test';
import { malzemeIhtiyaciCevabi } from '#paylasilan/sozlesme/recete-rota.ts';
import { emirOnerileriCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { refakatPartileriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { emirAyrintiCevabi, izlemeEmirSemasi, izlemeListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { expect, test } from './ortak.ts';

// Kaynak: kayit/uretim-emirleri/akislar.md A1 (izleme), A6 (refakat kartları, Soru 586). Emir sayfası 3039, 5660: tek satır künye,
// aşama çubuğu, durumuna göre tek ana düğme, dört sekme (İş emirleri, Malzeme, Kayıtlar, Bilgi); emir Üretim Emirleri'nde yönetilir.
test.use({ hesap: 'ornek.planlama' });

// 5655: açık, bekleyen ve biten emirler ile süzgeçler tek düğmenin panelindedir.
const filtreAc = async (page: Page) => {
  const panel = page.getByRole('group', { name: 'Filtre', exact: true });
  if (!await panel.isVisible()) await page.getByRole('button', { name: /^Filtre( \(\d+\))?$/ }).click();
  await expect(panel).toBeVisible();
  return panel;
};
const sayac = (page: Page) => page.getByRole('status').filter({ hasText: /\d+ açık emir/ });

test('liste: tek tabloda açık emirler, sayılı Filtre paneli, "Şu an" sütunu; Biten aynı panelden seçilir', async ({ page, ag, ac }) => {
  await ac('/uretim-emirleri');
  const tablo = page.getByRole('table', { name: 'Üretim emirleri' });
  await expect(sayac(page)).toBeVisible();
  await expect(tablo.getByRole('link', { name: /^MM-ORN-/ }).first()).toBeVisible();
  // Telefonda satır kısa kayıttır (5238), sütun başlığı yoktur; emrin şu anki işi kapalı kaydın bilgi satırında görünür.
  if ((page.viewportSize()?.width ?? 1280) < 768) await expect(tablo.locator('tr[data-kisa="kapali"] .tc-kisa-satir').filter({ hasText: /OP \d+/ }).first()).toBeVisible();
  else await expect(tablo.getByRole('columnheader', { name: 'Şu an' })).toBeVisible();
  // Emir no hücresinden taşıp yandaki sütunun üstüne binmez (telefonda sabit ilk sütun dardır).
  const no = tablo.getByRole('link', { name: /^MM-ORN-/ }).first();
  const [nk, hk] = await Promise.all([no.boundingBox(), no.locator('xpath=ancestor::td[1]').boundingBox()]);
  expect(nk!.x + nk!.width).toBeLessThanOrEqual(hk!.x + hk!.width + 1);
  // Tablo üstü tek satırdır (4133 B): Filtre, sayı ve "Tablo seçenekleri" aynı araç çubuğunda; ayrı Görünüm ya da CSV düğmesi yok.
  const arac = page.locator('.tc-tablo-arac').first();
  await expect(arac.getByRole('button', { name: 'Filtre', exact: true })).toBeVisible();
  await expect(arac.getByRole('status').filter({ hasText: /\d+ açık emir/ })).toBeVisible();
  const secenek = arac.getByTitle('Tablo seçenekleri');
  await expect(secenek).toBeVisible();
  await expect(page.getByRole('button', { name: /^(CSV|CSV indir|Görünüm)$/ })).toHaveCount(0);
  if ((page.viewportSize()?.width ?? 1280) >= 768) {
    // 4284: "Emirlerde ara" araç çubuğundadır; çiplerin yanına sığmazsa altlarına iner, seçenekler aramanın yanında kalır (ayrı satır yok).
    const [sk, ak] = await Promise.all([secenek.boundingBox(), arac.getByRole('searchbox', { name: 'Emirlerde ara' }).boundingBox()]);
    expect(sk!.y, 'seçenekler aramayla aynı satırda').toBeLessThan(ak!.y + ak!.height);
    expect(sk!.y + sk!.height, 'seçenekler aramayla aynı satırda').toBeGreaterThan(ak!.y);
  }
  await secenek.click();
  await expect(page.getByRole('group', { name: 'Tablo seçenekleri' }).getByRole('button', { name: 'CSV dışa aktar' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('group', { name: 'Tablo seçenekleri' })).toBeHidden();

  // Düğmedeki sayı süzülen satır sayısıdır; süzgeç istemcidedir, sunucuya yeni okuma gitmez.
  const cipler = await filtreAc(page);
  // Panel ekrana sığar ve sayfayı taşırmaz.
  const pk = (await cipler.boundingBox())!;
  expect(pk.x).toBeGreaterThanOrEqual(0);
  expect(pk.x + pk.width).toBeLessThanOrEqual((page.viewportSize()?.width ?? 0) + 1);
  await expect(cipler.getByRole('button', { name: /^Tümü \d+$/ })).toHaveAttribute('aria-pressed', 'true');
  const uretimde = cipler.getByRole('button', { name: /^Üretimde \d+$/ });
  const n = Number(/(\d+)$/.exec((await uretimde.innerText()).trim())?.[1]);
  await uretimde.click();
  await expect(uretimde).toHaveAttribute('aria-pressed', 'true');
  await expect(sayac(page)).toHaveText(new RegExp(`^${String(n)} (/ \\d+ )?açık emir$`));
  const satirlar = tablo.getByRole('row').filter({ has: page.getByRole('link', { name: /^MM-ORN-/ }) });
  await expect(satirlar).toHaveCount(n);
  if (n > 0) {
    await expect(satirlar.first()).toContainText('Başladı');
    await expect(satirlar.first()).not.toContainText('basladi');
  }

  await filtreAc(page);
  await cipler.getByRole('button', { name: /^Biten/ }).click();
  await expect(page).toHaveURL(/gorunum=bitenler/);
  await expect(cipler.getByRole('button', { name: /^Biten/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(cipler.getByRole('group', { name: 'Durum' }).getByRole('button')).toHaveText([/^Tümü/, /^Bitti/, /^İptal/]);
  await page.keyboard.press('Escape');
  await expect(cipler).toBeHidden();
  await expect(page.getByRole('table', { name: 'Biten üretim emirleri' })).toBeVisible();
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'liste yazmaz').toEqual([]);
});

// 4284: ortak tabloda sütun süzgeci değer listesiyle; etkin süzgeç çip olur. Telefonda başlık yoktur, süzgeç araç satırındaki penceredir.
// 5746: uzun durum numaranın yanına sığmayınca altına iner; ikisinin basılan alanı ayrı ve parmak boyunda kalır.
test.describe('dokunmatik telefon', () => {
  test.use({ hasTouch: true, isMobile: true });
  test('liste: telefonda emir numarası ile durum düğmesi üst üste binmez', async ({ page, ac }) => {
    const g = page.viewportSize()!;
    test.skip(g.width >= 768, 'kısa kayıt yalnız telefondadır');
    for (const width of [g.width, 390]) {
      await page.setViewportSize({ width, height: g.height });
      await ac('/uretim-emirleri');
      const kayitlar = page.getByRole('table', { name: 'Üretim emirleri' }).locator('.tc-kisa-alt');
      // Örnek veride en uzun durum budur; numaranın yanına sığmadığı hâl de ölçülsün.
      await expect(kayitlar.filter({ hasText: 'Başladı · Çalışıyor' }).first()).toBeVisible();
      const olculer = await kayitlar.evaluateAll((l) => l.map((k) => {
        const [n, d] = [k.querySelector('a')!.getBoundingClientRect(), k.querySelector('button')!.getBoundingClientRect()];
        return { uste: Math.min(n.right, d.right) - Math.max(n.left, d.left) > 0 && Math.min(n.bottom, d.bottom) - Math.max(n.top, d.top) > 0, boy: Math.round(Math.min(n.height, d.height)) };
      }));
      expect(olculer.filter((o) => o.uste || o.boy < 44), `${String(width)}: üst üste ya da alçak`).toEqual([]);
    }
  });
});

test('süzgeç: Durum değer listesinden seçim, çip ve "Emirlerde ara"; telefonda Süzgeç penceresi', async ({ page, ag, ac }) => {
  await ac('/uretim-emirleri');
  const tablo = page.getByRole('table', { name: 'Üretim emirleri' });
  await expect(tablo.getByRole('link', { name: /^MM-ORN-/ }).first()).toBeVisible();
  const toplam = Number(/^(\d+) açık emir$/.exec((await sayac(page).innerText()).trim())?.[1]);
  const telefon = (page.viewportSize()?.width ?? 1280) < 768;
  let kapsam;
  if (telefon) {
    await expect(page.getByRole('button', { name: 'Durum sütunu', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Sırala ve sütunlar', exact: true }).click();
    kapsam = page.getByRole('dialog', { name: 'Sırala ve sütunlar' });
    await kapsam.locator('summary > span:first-child', { hasText: /^Durum$/ }).click();
  } else {
    await page.getByRole('button', { name: 'Durum sütunu', exact: true }).click();
    kapsam = page.locator('.tc-menu');
  }
  const deger = kapsam.getByRole('group', { name: 'Durum değerleri' }).locator('.tc-tablo-suzgec-deger').nth(1);
  const k = Number(await deger.locator('.tc-tablo-suzgec-sayi').innerText());
  // Liste kendi içinde kayar; tıklama kutunun kendisine verilir.
  await deger.locator('input').evaluate((e) => { (e as HTMLInputElement).click(); });
  if (telefon) {
    await expect(kapsam.getByRole('button', { name: 'Tümünü temizle' })).toBeVisible();
    await kapsam.getByRole('button', { name: 'Sonuçları göster' }).click();
    await expect(page.getByRole('button', { name: 'Sırala ve sütunlar (1)' })).toBeVisible();
  } else await page.keyboard.press('Escape');
  await expect(page.getByRole('status').filter({ hasText: /açık emir/ })).toHaveText(`${String(toplam - k)} / ${String(toplam)} açık emir`);
  const cip = page.getByRole('group', { name: 'Etkin sütun süzgeçleri' }).getByRole('button', { name: /^Durum süzgecini kaldır/ });
  await expect(cip).toBeVisible();
  await cip.click();
  await expect(sayac(page)).toHaveText(`${String(toplam)} açık emir`);

  const ara = page.getByRole('searchbox', { name: 'Emirlerde ara' });
  await ara.fill('MM-ORN');
  await expect(page).toHaveURL(/ara=MM-ORN/);
  await expect(sayac(page)).toHaveText(`${String(toplam)} açık emir`);
  await ara.fill('ORN-YOK-4284');
  await expect(page.getByRole('button', { name: 'Bitenlerde ara' })).toBeVisible();
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'süzgeç ve arama yazmaz').toEqual([]);
});

// 4293: emrin son durum notu künyededir; basınca pencere açılır, kaydet tek istek (sahte cevap); künye sayfayı taşırmaz.
test('emir sayfası: son durum notu künyede; penceresi tek istek gönderir', async ({ page, ag, ac }) => {
  const govdeler: unknown[] = [];
  await page.route(/\/api\/uretim-emirleri\/\d+\/son-durum$/, async (r) => {
    if (r.request().method() !== 'POST') { await r.continue(); return; }
    govdeler.push(r.request().postDataJSON());
    await r.fulfill({ json: { kayitlar: [] } });
  });
  await ac('/uretim-emirleri');
  await page.getByRole('table', { name: 'Üretim emirleri' }).getByRole('link', { name: /^MM-ORN-/ }).first().click();
  const ozet = page.getByRole('group', { name: 'Emrin özeti' });
  const kutu = ozet.locator('dl > div').filter({ hasText: 'Son durum' });
  await expect(kutu).toBeVisible();
  const [kk, gk] = await Promise.all([kutu.boundingBox(), page.locator('body').boundingBox()]);
  expect(kk!.x + kk!.width).toBeLessThanOrEqual(gk!.x + gk!.width + 1);
  await kutu.getByRole('button', { name: /: son durum .*, yaz$/ }).click();
  const pencere = page.getByRole('dialog', { name: /· Son durum$/ });
  await pencere.getByLabel('Not').fill('ORN çizim revizyonu bekleniyor');
  await pencere.getByRole('button', { name: 'Kaydet' }).click();
  await expect(pencere).toBeHidden();
  expect(govdeler).toHaveLength(1);
  expect(govdeler[0]).toMatchObject({ metin: 'ORN çizim revizyonu bekleniyor', etiket: null });
  await page.unrouteAll({ behavior: 'wait' });
  expect(ag.hatalar).toEqual([]);
});

test('emir sayfası: satırdan açılır; aşama çubuğu, künye ve dört sekme; geri düğmesi listeye döner', async ({ page, ag, ac }) => {
  await ac('/uretim-emirleri');
  const bag = page.getByRole('table', { name: 'Üretim emirleri' }).getByRole('link', { name: /^MM-ORN-/ }).first();
  const emirNo = (await bag.innerText()).trim();
  await bag.click();
  await expect(page).toHaveURL(/\/uretim-emirleri\/\d+$/);
  await expect(page.getByRole('heading', { name: emirNo }).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByRole('group', { name: 'Emrin özeti' })).toBeVisible();
  await expect(page.getByRole('img', { name: /^Aşama \d \/ 6: / })).toBeVisible();
  await expect(page.getByRole('tab')).toHaveText(['İş emirleri', 'Malzeme', 'Kayıtlar', 'Bilgi']);
  await expect(page.getByRole('tab', { name: 'İş emirleri' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel', { name: 'İş emirleri' })).toContainText(/OP ?\d+|\b\d{2}\b/);
  // Künye geniş ekranda tek satırdır.
  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    const ustler = await page.locator('.tc-emir-kunye > div').evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(ustler.length).toBeGreaterThanOrEqual(5);
    expect(new Set(ustler).size, 'künyenin satır sayısı').toBe(1);
  }
  await page.getByRole('tab', { name: 'Bilgi' }).click();
  await expect(page.getByRole('region', { name: 'Emir bilgileri' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
  await page.getByRole('tab', { name: 'Kayıtlar' }).click();
  await expect(page).toHaveURL(/sekme=kayitlar/);
  await expect(page.getByRole('table', { name: 'Üretim kayıtları' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Parçayı izle' })).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: 'Üretim emirleri', exact: true }).click();
  await expect(page).toHaveURL(/\/uretim-emirleri(\?.*)?$/);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});

test.describe('yönetici', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('başlıkta en çok bir birincil düğme ve "İşlemler"; adım ekleme kendi penceresini açar', async ({ page, ag, ac }) => {
    await ac('/uretim-emirleri/2');
    const baslik = page.locator('.tc-emir-ust-sag').first();
    await expect(baslik.getByRole('button', { name: /işlemleri$/ })).toBeVisible();
    expect(await page.locator('.tc-dugme-birincil').filter({ visible: true }).count()).toBeLessThanOrEqual(1);
    const panel = page.getByRole('tabpanel', { name: 'İş emirleri' });
    const ekle = panel.getByRole('button', { name: 'Adım ekle' });
    if (await ekle.count() > 0) {
      await ekle.click();
      const pencere = page.getByRole('dialog', { name: 'Ek adım ekle' });
      await expect(pencere.getByLabel(/^Operasyon/)).toBeVisible();
      await expect(page).toHaveURL(/islem=ek&yer=\d+/);
      await pencere.getByRole('button', { name: 'Vazgeç' }).click();
      await expect(pencere).toHaveCount(0);
    }
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar, 'açıp kapatmak yazmaz').toEqual([]);
  });

  // 3496, 3581: durum hücresi uzun olan satırda (örnek veride fason OP 30: dış üretim yeri ve statü nedeni) adım adı sıkışıp harf harf
  // kırılmaz; statü rozeti hücreden taşıp kesilmez.
  test('adım tablosunda uzun durum hücresi adı sıkıştırmaz, rozet kesilmez', async ({ page, ag, ac }) => {
    await ac('/uretim-emirleri/2?sekme=adimlar');
    const panel = page.getByRole('tabpanel', { name: 'İş emirleri' });
    const adlar = panel.locator('td').filter({ has: page.locator('.tc-iet-is'), visible: true });
    await expect(adlar.first()).toBeVisible();
    // Ön koşul: örnek veride uzun durum hücreli satır var; yoksa test hiçbir şeyi sınamaz.
    await expect(panel.locator('tr[data-satir]').filter({ hasText: /Dış üretim/ }).first()).toBeVisible();
    const genislikler = await adlar.evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().width)));
    expect(genislikler.length).toBeGreaterThan(1);
    for (const g of genislikler) expect(g, 'adım adı sütunu').toBeGreaterThanOrEqual(100);
    const tasmalar = await panel.locator('td .tc-iet-durum .tc-rozet').evaluateAll((l) => l.map((e) => e.scrollWidth - e.clientWidth));
    expect(tasmalar.length).toBeGreaterThan(0);
    for (const t of tasmalar) expect(t, 'rozet içeriği kutusuna sığar').toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });

  // Kart depoda lotla açılır (Soru 586); bölüm stok okumasıdır, emir sayfası kart açmaz ve eski emir kartını basmaz. 3039: "Malzeme" sekmesinde.
  test('Malzeme sekmesinde refakat kartları bölümü görünür, eski kart düğmesi yok', async ({ page, ag, ac }) => {
    // Emre lot ayrılmamış durum yolda verilir: ortak veride başka testler (takımhane gönderimi) bu emre lot ayırıp kart açabilir.
    await page.route(/\/api\/stok\/uretim-emirleri\/2\/refakat-partileri$/, (r) => r.fulfill({ json: refakatPartileriCevabi.parse({ partiler: [] }) }));
    await ac('/uretim-emirleri/2?sekme=malzeme');
    const bolum = page.getByRole('region', { name: 'Malzeme refakat kartları' });
    // Lot yokken bölüm tek satırdır, kartın nerede açıldığını söyler; başlık ve tablo yok (2907).
    await expect(bolum.getByText('Malzeme refakat kartı yok · lot emre ayrılınca depoda açılır.')).toBeVisible();
    await expect(bolum.getByRole('heading')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Refakat kartı bas' })).toHaveCount(0);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar, 'kart listesi yazmaz').toEqual([]);
  });
});

// 3050 a: bekletme durum değil işarettir. Sunucu cevabı yolda işaretlenir (ortak veritabanı değişmez): liste, emir sayfası ve pencere
// üç genişlikte çalışır.
const BEKLETME = { neden: 'musteri', not: 'Deneme notu', kisi: { id: 1, ad: 'Deneme Planlamaci' }, zaman: '2026-11-12T08:30:00.000Z' };
// Sabit cevaplar: gerçek sunucuya gidilmez (route.fetch yavaş sunucuda zaman aşımına düşüyordu, 3836); sentetik emirler (ORN-) sözleşmeye karşı doğrulanır.
const emirKaydi = (id: number, emirNo: string, durum: 'planli' | 'basladi', bekletme: typeof BEKLETME | null = null) => izlemeEmirSemasi.parse({
  id, emirNo, parcaNo: 'ORN-MIL-100', parcaAd: 'Örnek mil', adet: 10, istasyon: { id: 1, ad: 'ORN Tezgah 1' }, durum, acan: { id: 1, ad: 'Deneme Planlamaci' },
  acilma: '2026-11-10T08:00:00.000Z', baslama: durum === 'basladi' ? '2026-11-11T08:00:00.000Z' : null, bitis: null, iptal: null, saglamAdet: null, canli: null,
  malzemeNo: null, surum: 1, acikAdimlar: [], baslatilabilirAdimlar: [], kapanisSonucu: null, bekletme, rotaBekliyor: false, parcaRevizyonu: null,
  parcaRevizyonuSecimGerekli: false, birlestigiEmir: null,
});
const emirAyrintisi = (id: number, bekletme: typeof BEKLETME | null) => emirAyrintiCevabi.parse({
  emir: emirKaydi(id, `MM-ORN-${String(id).padStart(4, '0')}`, 'planli', bekletme), kayitlar: [], adimlar: [], kolHurdasi: null, ilerleme: null, bekletmeler: [],
});
test.describe('bekletme (3050 a)', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('liste: "Beklemede" ayrı süzgeç, rozet yanında işaret, "Şu an"da neden', async ({ page, ag, ac }) => {
    // Açık liste: on ikisi planlı, on ikisi başladı (çip sayıları iki rakamlı); ilk planlı emir bekletmelidir.
    const isaretli = 'MM-ORN-0001';
    const emirler = Array.from({ length: 24 }, (_, i) => emirKaydi(i + 1, `MM-ORN-${String(i + 1).padStart(4, '0')}`, i < 12 ? 'planli' : 'basladi', i === 0 ? BEKLETME : null));
    await page.route(/\/api\/uretim-emirleri\?/, (r) => r.fulfill({ json: izlemeListeCevabi.parse({ emirler }) }));
    await ac('/uretim-emirleri');
    const panel = await filtreAc(page);
    await panel.getByRole('button', { name: 'Beklemede 1' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Beklemede süzgecini kaldır' })).toBeVisible();
    const tablo = page.getByRole('table', { name: 'Üretim emirleri' });
    const satir = tablo.getByRole('row').filter({ has: page.getByRole('link', { name: isaretli }) });
    await expect(tablo.getByRole('row').filter({ has: page.getByRole('link', { name: /^MM-ORN-/ }) })).toHaveCount(1);
    await expect(satir).toContainText('Beklemede: Müşteri onayı bekleniyor');
    // Telefonda durum kısa kaydın rozetidir (5238).
    await expect(satir.locator('td[data-baslik="Durum"], .tc-kisa-rozet')).toContainText('Beklemede');
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });

  test('emir sayfası: "İşlemler > Beklet" neden ister; bekleyen emirde şerit ve "Devam ettir"', async ({ page, ag, ac }) => {
    let beklet: unknown = null;
    const idOku = (r: Route) => Number(/\/uretim-emirleri\/(\d+)/.exec(new URL(r.request().url()).pathname)?.[1]);
    await page.route(/\/api\/uretim-emirleri\/\d+$/, (r) => r.fulfill({ json: emirAyrintisi(idOku(r), beklet !== null ? BEKLETME : null) }));
    await page.route(/\/api\/uretim-emirleri\/\d+\/(beklet|bekletme-kaldir)$/, async (r) => {
      beklet = new URL(r.request().url()).pathname.endsWith('/beklet') ? r.request().postDataJSON() : null;
      await r.fulfill({ status: 200, json: emirAyrintisi(idOku(r), beklet === null ? null : BEKLETME) });
    });
    await ac('/uretim-emirleri');
    await (await filtreAc(page)).getByRole('button', { name: /^Planlı \d+$/ }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('table', { name: 'Üretim emirleri' }).getByRole('link', { name: /^MM-ORN-/ }).first().click();
    await expect(page.getByRole('group', { name: 'Emrin özeti' })).toBeVisible();
    await page.locator('.tc-emir-ust-sag').first().getByRole('button', { name: /işlemleri$/ }).click();
    await page.getByRole('menuitem', { name: 'Beklet' }).click();
    const pencere = page.getByRole('dialog', { name: /bekletilsin mi\?$/ });
    await pencere.getByRole('button', { name: 'Beklet' }).click();
    await expect(pencere.getByText('Neden seçin.')).toBeVisible();
    await pencere.getByLabel('Neden').selectOption('musteri');
    await pencere.getByRole('button', { name: 'Beklet' }).click();
    const serit = page.getByRole('status', { name: 'Emir beklemede' });
    await expect(serit).toContainText('Beklemede: Müşteri onayı bekleniyor');
    expect(beklet).toEqual({ neden: 'musteri' });
    await expect(page.getByRole('group', { name: 'Emrin özeti' })).toContainText('Beklemede');
    // Şerit telefonda da taşmaz.
    const [sk, gk] = await Promise.all([serit.boundingBox(), page.locator('body').boundingBox()]);
    expect(sk!.x + sk!.width).toBeLessThanOrEqual(gk!.x + gk!.width + 1);
    const yenilendi = page.waitForResponse((c) => /\/api\/uretim-emirleri\/\d+$/.test(new URL(c.url()).pathname) && c.request().method() === 'GET');
    await serit.getByRole('button', { name: 'Devam ettir' }).click();
    await expect(serit).toHaveCount(0);
    // "Devam ettir" sonrası yeniden çekme sabit cevaptan geçer; test o bitmeden kapanırsa yol kapalı sayfada çözülmeye çalışır.
    await yenilendi;
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    expect(ag.hatalar).toEqual([]);
  });
});

// 3329: eksik uyarısındaki "Satın alma talebi aç" talebi açanın Talepler sayfasına gider (satın alma merkezine değil) ve yeni talep
// formu eksik kalemle dolu gelir. İhtiyaç cevabı yolda bir eksik kalemle işaretlenir (ortak veritabanı değişmez).
// Sabit cevap: gerçek sunucuya gidilmez (route.fetch yavaş sunucuda zaman aşımına düşüyordu, 3836); istenen emir için tek eksik kalemli ihtiyaç döner, sözleşmeye karşı doğrulanır.
// 5442: eksik 10, 3'ünün talebi açık, kalan 7.
const emirSorgusu = (r: { request: () => { url: () => string } }): number => Number(new URL(r.request().url()).searchParams.get('emir') ?? '2');
const eksikliIhtiyac = async (page: Page, talepli = true) => {
  await page.route(/\/api\/satin-alma-talepleri\/emir-onerileri\?/, (r) => r.fulfill({ json: emirOnerileriCevabi.parse({
    emirId: emirSorgusu(r), emirNo: 'MM-ORN-2', hizmet: null, sabitCizim: null,
    malzeme: { durum: 'hesaplandi', gerekenTarih: null, uyarilar: [], listeDisi: [], kartsiz: 0, satirlar: [{
      malzeme: { no: 1, kod: 'ORN-HM-01', ad: 'Örnek çubuk' }, miktar: 7, birim: 'adet', acik: [{ tur: 'talep', no: 'ORN-SA-1', miktar: 3 }], baskaEmir: 0, anaIs: 0, bagsiz: 0, baskaBirim: [],
    }] },
  }) }));
  await page.route(/\/api\/recete-rota\/malzeme-ihtiyaci\?/, (r) => {
    const satir = { malzemeNo: 1, kod: 'ORN-HM-01', ad: 'Örnek çubuk', birim: 'adet', brut: '10', verilen: '0', stoktan: '0', disaridan: '0', alinacak: '10', rezerve: null, satinAlma: talepli ? { asama: 'talep', no: 'ORN-SA-1', talepDurumu: 'taslak', termin: null } : null };
    return r.fulfill({ json: malzemeIhtiyaciCevabi.parse({ stokGorunur: true, satinAlmaGorunur: true, emirler: [{ emirId: emirSorgusu(r), hammadde: [satir], yanUrun: [], eksikler: [satir], uyarilar: [] }] }) });
  });
};

test('Malzeme sekmesi: "Satın alma talebi aç" Talepler yeni talep penceresine eksikle dolu gider (talep açan)', async ({ page, ag, ac }) => {
  await eksikliIhtiyac(page);
  await ac('/uretim-emirleri/2?sekme=malzeme');
  const panel = page.getByRole('tabpanel', { name: 'Malzeme' });
  await expect(panel.getByText(/1 kalem eksik: ORN-HM-01 10 adet \(istenen 3 adet, kalan 7 adet\)/)).toBeVisible();
  const emirNo = (await page.getByRole('heading', { name: /^MM-ORN-/ }).filter({ visible: true }).first().innerText()).trim();
  await panel.getByRole('button', { name: 'Satın alma talebi aç' }).click();
  // 4414: Taleplerim adresi Satın Alma > Talepler'e yönlenir; yeni talep formu orada yan penceredir.
  await expect(page).toHaveURL(/\/satin-alma\/talepler(\?|$)/);
  const form = page.getByRole('dialog', { name: 'Yeni talep' });
  await expect(form).toBeVisible();
  // Kalemin miktarı açık talepten kalandır (10 eksik, 3 istenmiş).
  await expect(form.locator('input[value="7"]:visible').first()).toBeVisible();
  // Talep emirden açılır: emir seçili gelir, yeniden seçtirilmez (3329).
  await expect(form.getByRole('button', { name: 'Üretim emri', exact: true })).toContainText(emirNo);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'yalnız taslak doldurur, talep göndermez').toEqual([]);
});

// Örnek hesaplardan emir malzemesini görüp talep açamayan yok: planlama hesabının oturum cevabından yalnız talep açma işlemi yolda düşer.
// Gösterim yalnız gizler; asıl denetim satın almanın ucundadır.
test('Malzeme sekmesi: talep açma işlemi yoksa eksik uyarısı görünür, "Satın alma talebi aç" düğmesi yok', async ({ page, ag, ac }) => {
  await page.route(/\/api\/oturum$/, async (r) => {
    const c = await r.fetch();
    const g = await c.json() as { kullanici: { islemler: string[] } | null };
    if (g.kullanici) g.kullanici.islemler = g.kullanici.islemler.filter((i) => i !== 'satin-alma.talep-ac');
    await r.fulfill({ response: c, json: g });
  });
  await eksikliIhtiyac(page, false);
  await ac('/uretim-emirleri/2?sekme=malzeme');
  const panel = page.getByRole('tabpanel', { name: 'Malzeme' });
  await expect(panel.getByText(/1 kalem eksik/)).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Satın alma talebi aç' })).toHaveCount(0);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});
