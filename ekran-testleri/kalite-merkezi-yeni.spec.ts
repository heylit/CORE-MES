import type { Locator, Page } from '@playwright/test';
import { HESAPLAR, type Hesap } from './hesaplar.ts';
import { expect, tasmaOlc, test } from './ortak.ts';
import { tasmaOlc as govdeTasmasi } from './tasma.ts';

// Kalite Merkezi'nin ekranı. Eski görünümü yoktur (979 a); şeritte sekiz sayfa vardır, birleşen sayfanın eski adresi yeni yerini açar (5365).
// Örnek veri değiştiren akış burada yazılmaz.

const baslikAcildi = async (page: Page, ad?: string | RegExp) => {
  const baslik = page.getByRole('heading', { level: 2, name: ad });
  await expect(baslik.filter({ visible: true }).first()).toBeVisible();
};

test.describe('yönetici', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('menü adresi yeni ekrandır, kabuğun şeridi durur; eski görünüm yoktur', async ({ page, ag, ac }) => {
    await ac('/kalite-merkezi/uygunsuzluklar');
    const serit = page.getByRole('navigation', { name: 'Kalite Merkezi menüsü' });
    await expect(serit).toBeVisible();
    await expect(page.locator('.tc-km-govde')).toBeVisible();
    await expect(page.locator('main iframe')).toHaveCount(0);
    await expect(page.getByRole('tab', { name: /Kaynaklar/ })).toHaveCount(0);
    await expect(serit.getByRole('link')).toHaveCount(8);
    await expect(serit.getByRole('link', { name: 'Uygunsuzluk' })).toHaveAttribute('aria-current', 'page');
    await page.getByRole('button', { name: 'Hesap' }).click();
    await expect(page.getByRole('menuitem', { name: 'Eski görünüm' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await ac('/kalite-merkezi/eski/dof');
    await expect(page.locator('main iframe')).toHaveCount(0);
    await ac('/kalite-merkezi/eski');
    await expect(page).toHaveURL(/\/kalite-merkezi$/);
    await baslikAcildi(page, 'Kalite işleri');
    await expect(page.locator('main iframe')).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
  });

  test('çizim sayfası parça seçilmeden açılmaz, Parçalar listesine gider (5365); hata vermez, taşmaz', async ({ page, ag, ac }) => {
    await ac('/kalite-merkezi/resimler');
    await expect(page).toHaveURL(/\/kalite-merkezi\/parcalar$/);
    await baslikAcildi(page, 'Parçalar');
    await expect(page.getByRole('region', { name: 'Teknik resim' })).toHaveCount(0);
    expect(ag.hatalar, 'konsol ve API hataları').toEqual([]);
    expect((await tasmaOlc(page)).belge, 'sayfa yatay taşması').toBe(0);
  });

  test('şeritte İşler ve Uygunsuzluk bekleyen sayısını yazar; İşler sayısı listeninkiyle aynıdır (4877)', async ({ page, ac }) => {
    await ac('/kalite-merkezi');
    const tumu = page.getByRole('group', { name: 'İş türü' }).getByRole('button', { name: /^Tümü/ });
    await expect(tumu).toHaveText(/^Tümü \d+$/);
    const n = ((await tumu.textContent()) ?? '').replace('Tümü ', '');
    const serit = page.getByRole('navigation', { name: 'Kalite Merkezi menüsü' });
    await expect(serit.getByRole('link', { name: `İşler ${n}` })).toBeVisible();
    await serit.getByRole('link', { name: 'Göstergeler' }).click();
    await baslikAcildi(page, 'Kalite göstergeleri');
    await expect(serit.getByRole('link', { name: `İşler ${n}` })).toBeVisible();
    await expect(serit.getByRole('link', { name: /^Uygunsuzluk \d+$/ })).toBeAttached();
  });

  test('Kalite işleri: alınamayan kaynak söylenir, süzgeçlerin eksik sayısı yazılmaz (4877)', async ({ page, ac }) => {
    await ac('/kalite-merkezi');
    await expect(page.getByRole('heading', { level: 2, name: 'Kalite işleri' })).toBeVisible();
    const tumu = page.getByRole('group', { name: 'İş türü' }).getByRole('button', { name: /^Tümü/ });
    await expect(tumu).toHaveText(/^Tümü \d+$/);
    await page.route('**/api/kalite-merkezi/hatali/bekleyenler*', (r) => r.fulfill({ status: 400, json: { kod: 'ORN', mesaj: 'ORN' } }));
    await page.reload();
    await expect(page.getByRole('alert')).toContainText('Hatalı parçalar');
    await expect(tumu).toHaveText('Tümü');
  });

  // Gövde kendi içinde kaydığı için yana taşma belge genişliğinde görünmez; ana içerik ölçülür. Şeridin her sayfası sırayla açılır.
  test('şeridin hiçbir sayfası yana taşmaz', async ({ page, ac }) => {
    await ac('/kalite-merkezi');
    const maddeler = page.getByRole('navigation', { name: 'Kalite Merkezi menüsü' }).getByRole('link');
    await expect(maddeler).toHaveCount(8);
    for (let i = 0; i < 8; i++) {
      const madde = maddeler.nth(i);
      const ad = (await madde.textContent()) ?? '';
      await madde.click();
      await expect(madde, ad).toHaveAttribute('aria-current', 'page');
      await expect(page.locator('.tc-km-govde').getByRole('heading').or(page.locator('.tc-km-govde').getByRole('table')).first()).toBeVisible();
      expect((await govdeTasmasi(page)).anaFazla, `${ad} yana taşar`).toBe(0);
    }
  });

  // Eski çerçevenin tam boy kuralı yeni köke uyunca üst şerit ile başlık arasında ekran boyu boşluk açılıyordu.
  test('üst şerit ve gövde boşluğa gerilmez', async ({ page, ac }) => {
    await ac('/kalite-merkezi/hatali-parcalar');
    await baslikAcildi(page);
    const [ust, govde] = await Promise.all(['.tc-km-ust', '.tc-km-govde'].map((s) => page.locator(s).first().boundingBox()));
    if (!ust || !govde) throw new Error('kabuk bulunamadı');
    expect(govde.y - (ust.y + ust.height), 'üst şerit ile gövde arası').toBeLessThan(40);
  });

  test.describe('Kalite işleri, Parçalar, işaretler, terimler', () => {
    // Rol ayrımı (muayeneci, mühendis, okuyan) birim testlerindedir; rol başına görünürlük aşağıdaki eşitlik testindedir.
    const K1 = [
      ['/kalite-merkezi', 'Kalite işleri'],
      ['/kalite-merkezi/parcalar', 'Parçalar'],
    ] as const;
    for (const [yol, baslik] of K1) {
      test(`${yol} açılır, başlığı görünür, hata vermez, taşmaz`, async ({ page, ag, ac }) => {
        await ac(yol);
        await baslikAcildi(page, baslik);
        expect(ag.hatalar, 'konsol ve API hataları').toEqual([]);
        expect((await tasmaOlc(page)).belge, 'sayfa yatay taşması').toBe(0);
      });
    }

    test('Terimler ve resim işaretleri listenin menüsünden pencerede açılır; eski adresleri aynı pencereyi açar', async ({ page, ac }) => {
      await ac('/kalite-merkezi');
      await page.locator('.tc-km-govde summary[aria-label="Tablo seçenekleri"]').click();
      await page.getByRole('button', { name: 'Kalite terimleri' }).click();
      const terimler = page.getByRole('dialog', { name: 'Kalite terimleri' });
      await expect(terimler).toBeVisible();
      await ac('/kalite-merkezi/terimler');
      await terimler.getByLabel('Terim ara').fill('Cpk');
      // Arama açıklamada da arar: Cp'nin açıklaması Cpk geçtiği için o da kalır; terim adı tam eşleşmeyle bakılır.
      await expect(terimler.getByText('Cpk', { exact: true })).toBeVisible();
      await expect(terimler.getByText('Cp', { exact: true })).toBeVisible();
      await expect(terimler.getByText('Kabul edilebilir kalite seviyesi', { exact: false })).toHaveCount(0);
      await ac('/kalite-merkezi/kutuphane');
      await expect(page.getByRole('dialog', { name: 'Resim işaretleri ve bayraklar' }).getByRole('heading', { name: 'Geometrik toleranslar (ASME Y14.5 / ISO 1101)' })).toBeVisible();
    });

    test('boş form Kayıtlar sayfasından basılacak biçimiyle açılır: işaret hücresi dar ve ortalıdır', async ({ page, ac }) => {
      await ac('/kalite-merkezi/formlar?form-ara=KF-08');
      await page.getByRole('dialog', { name: 'Boş form yazdır' }).getByRole('button', { name: /KF-08/ }).click();
      const hucre = page.getByRole('dialog', { name: /KF-08 boş form/ }).locator('.tc-km3-belge-isaret').first();
      await expect(hucre).toHaveCSS('text-align', 'center');
    });

    test('İşler sayfasından resim yükleme Parçalar sayfasında önce parçayı sorar, yazma isteği atmaz', async ({ page, ag, ac }) => {
      await ac('/kalite-merkezi');
      ag.sifirla();
      await page.getByRole('button', { name: 'Yeni kayıt' }).click();
      await page.getByRole('menuitem', { name: 'Resim ya da model yükle' }).click();
      await expect(page).toHaveURL(/\/kalite-merkezi\/parcalar$/);
      await expect(page.getByRole('dialog')).toBeVisible();
      expect(ag.yazmalar).toEqual([]);
    });
  });
  test.describe('Emirsiz ölçüm, İş emirleri', () => {
    test('emirsiz ölçüm formu Kayıtlar sayfasında açılır, kaydetmeden kapanır', async ({ page, ac }) => {
      await ac('/kalite-merkezi/muayeneler?yeni=1');
      await expect(page).toHaveURL(/\/kalite-merkezi\/kayitlar/);
      await expect(page.getByRole('dialog')).toBeVisible();
      // Dar ekranda Vazgeç gizlidir (bugünkü gibi); pencerenin kapatma düğmesi her genişlikte vardır.
      await page.getByRole('dialog').getByRole('button', { name: 'Kapat' }).click();
      await expect(page.getByRole('dialog')).toBeHidden();
    });

    test('eski Lot kabul adresi üretim emirlerini açar; sayfası ve "Yeni" seçeneği yoktur', async ({ page, ac }) => {
      await ac('/kalite-merkezi/lot-kabul');
      await expect(page).toHaveURL(/\/kalite-merkezi\/is-emirleri$/);
      await expect(page.getByRole('heading', { name: 'Üretim emirleri', exact: true })).toBeVisible();
      await expect(page.getByRole('tab', { name: /Lot kabul/ }).or(page.getByRole('link', { name: /Lot kabul/ }))).toHaveCount(0);
      await ac('/kalite-merkezi/kayitlar');
      await page.getByRole('button', { name: 'Yeni kayıt' }).click();
      await expect(page.getByRole('menuitem', { name: 'Form doldur' })).toBeVisible();
      await expect(page.getByRole('menuitem', { name: /lot/i })).toHaveCount(0);
    });

    test('iş emirleri açılır', async ({ page, ac }) => {
      await ac('/kalite-merkezi/is-emirleri');
      await expect(page.getByRole('heading', { name: 'Üretim emirleri', exact: true })).toBeVisible();
      // 592 B1 c: liste Üretim emirleri'nden gelir (örnek veride açık emirler var); burada eklenmez, aktarılmaz.
      await page.getByRole('button', { name: /^Bütün açık emirler/ }).click();
      await expect(page.getByText(/^MM-ORN-/).filter({ visible: true }).first()).toBeVisible();
      await expect(page.getByRole('button', { name: /^Ekle$/ })).toHaveCount(0);
    });
  });
  // 5365: birleşen sayfanın eski adresi, yeni yerinde o sayfanın kayıtlarıyla açılır.
  test.describe('Birleşen sayfalar', () => {
    const GORUNUMLER = [
      ['uygunsuzluklar', /^Uygunsuzluk$/, /uygunsuzluklar$/],
      ['dof', /^Uygunsuzluk$/, /uygunsuzluklar\?suzgec=dof$/],
      ['vir', /^Uygunsuzluk$/, /uygunsuzluklar\?suzgec=musteri$/],
      ['formlar', /^Kalite kayıtları$/, /kayitlar\?suzgec=form$/],
      ['belgeler', /^Kalite kayıtları$/, /kayitlar\?suzgec=belge$/],
      ['biten-muayeneler', /^Kalite kayıtları$/, /kayitlar\?suzgec=muayene$/],
      ['muayeneler', /^Kalite işleri$/, /kalite-merkezi\?suzgec=olcum$/],
      ['ppap', /^Parçalar$/, /parcalar\?suzgec=ppap$/],
      ['olcum-analizi', /^Parçalar$/, /parcalar$/],
      ['tedarikciler', /^Kalite göstergeleri$/, /gostergeler$/],
    ] as const;

    for (const [yol, baslik, adres] of GORUNUMLER) {
      for (const genislik of [360, 768, 1280]) {
        test(`${yol} ${genislik} genişlikte açılır, yatay taşmaz`, async ({ page, ac }) => {
          await page.setViewportSize({ width: genislik, height: 800 });
          await ac(`/kalite-merkezi/${yol}`);
          await expect(page).toHaveURL(adres);
          await baslikAcildi(page, baslik);
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        });
      }
    }
  });
  test.describe('Taşınan sayfalar', () => {
    test('Arşiv sayfasının eski adresi Kalite işlerini açar (5364)', async ({ page, ac }) => {
      await ac('/kalite-merkezi/arsiv');
      await expect(page).toHaveURL(/\/kalite-merkezi$/);
    });

    // 5364: iz listesi Denetim Kaydı'ndadır; eski adres aramasıyla birlikte oraya gider.
    for (const genislik of [360, 768, 1280]) {
      test(`Kalite kayıtları ${genislik}: eski Değişiklik izi adresi açar, yatay taşmaz`, async ({ page, ag, ac }) => {
        await page.setViewportSize({ width: genislik, height: 800 });
        await ac('/kalite-merkezi/degisiklik-izi?ara=ORN');
        await expect(page).toHaveURL(/\/denetim\/kalite-kayitlari\?ara=ORN$/);
        await expect(page.getByRole('heading', { name: 'Kalite kayıtları' }).first()).toBeVisible();
        await expect(page.getByRole('searchbox', { name: 'Ara' })).toHaveValue('ORN');
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        expect(ag.hatalar).toEqual([]);
      });
    }

    for (const genislik of [360, 768, 1280]) {
      test(`Kalite ayarları ${genislik}: eski Ayarlar adresi Sistem Ayarları'nda açar, iki konu da kaydedilebilir, yatay taşmaz (5364)`, async ({ page, ag, ac }) => {
        await page.setViewportSize({ width: genislik, height: 800 });
        await ac('/kalite-merkezi/ayarlar');
        await expect(page).toHaveURL(/\/ayarlar\?bolum=kalite&konu=kalite-ortak-baslik$/);
        const baslik = page.getByRole('form', { name: 'Ortak form başlığı' });
        await expect(baslik.getByLabel('Firma adı')).toBeVisible();
        await expect(baslik.getByRole('button', { name: 'Kaydet' })).toBeDisabled();
        await ac('/ayarlar?bolum=kalite&konu=kalite-aql');
        await expect(page.getByRole('form', { name: 'Muayene seviyesi ve AQL' }).getByLabel('Majör AQL').first()).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        expect(ag.hatalar).toEqual([]);
      });
    }

    test('Ölçü aletleri bölümü ve eski kalibrasyon adresi aletleri burada açar, menüde ayrı sayfa yoktur (5679); Kullanıcılar Sistem Yetkileri sayfasını açar (4877)', async ({ page, ag, ac }) => {
      await ac('/kalite-merkezi');
      await page.getByRole('navigation', { name: 'Kalite Merkezi menüsü' }).getByRole('link', { name: 'Ölçü aletleri' }).click();
      await expect(page).toHaveURL(/\/kalite-merkezi\/cihazlar$/);
      await expect(page.getByRole('button', { name: 'Alet ekle' })).toBeVisible();
      await page.getByRole('tab', { name: 'Alet türleri' }).click();
      await expect(page).toHaveURL(/\/kalite-merkezi\/alet-turleri$/);
      await expect(page.getByRole('table', { name: 'Alet türleri' })).toBeVisible();
      await page.goBack();
      await page.goBack();
      await expect(page).toHaveURL(/\/kalite-merkezi$/);
      await expect(page.locator('nav a[href="/kalibrasyon"]')).toHaveCount(0);
      await ac('/kalibrasyon/turler');
      await expect(page).toHaveURL(/\/kalite-merkezi\/alet-turleri$/);
      await ac('/kalite-merkezi/kullanicilar');
      await expect(page).toHaveURL(/\/personel\/sistem-yetkileri$/);
      expect(ag.hatalar).toEqual([]);
    });
  });
});

// Her rolde görünürlük (553 2): açmak, adres değişmeden ekranın gövdesinin açılmasıdır. Çizim sayfası parça ister, denenmez.
// Ölçü tek genişlikte alınır: görünürlük genişliğe bağlı değildir. "Ayarlar" yetkisizde açılmaz ama adres yerinde kalabilir; yetkisizde
// açılmadığı birim testindedir (KaliteMerkeziYeni.test.tsx).
const GORUNUMLER = ['', 'giris-kontrolu', 'hatali-parcalar', 'parcalar', 'kayitlar', 'is-emirleri', 'uygunsuzluklar', 'cihazlar', 'alet-turleri', 'gostergeler', 'kullanicilar', 'degisiklik-izi'] as const;
// Kaydı başka sayfada duran görünüm, o sayfayı açabilen kişide oraya gider (4877).
const TASINAN: Readonly<Record<string, string>> = { '/kalite-merkezi/kullanicilar': '/personel/sistem-yetkileri', '/kalite-merkezi/degisiklik-izi': '/denetim/kalite-kayitlari' };
const kapali = (page: Page) => page.getByRole('heading', { name: 'Yetkiniz yok' })
  .or(page.getByText('Bu sayfa bulunamadı ya da size açık değil.'))
  .or(page.getByText("Kalite Merkezi'ni görme yetkiniz yok."));
const adresi = (g: string, kok: string) => (g === '' ? kok : `${kok}/${g}`);

async function acilir(page: Page, isaret: ReturnType<Page['locator']>, adres: string): Promise<boolean> {
  const tasinan = TASINAN[adres];
  const yer = () => new URL(page.url()).pathname;
  await expect(async () => {
    expect(await isaret.or(kapali(page)).count() > 0 || yer() === tasinan).toBe(true);
  }).toPass({ timeout: 20_000 });
  if (tasinan !== undefined && yer() === tasinan) {
    await expect(page.getByRole('heading', { level: 1 }).or(page.getByRole('heading', { level: 2 })).or(kapali(page)).first()).toBeAttached({ timeout: 20_000 });
    return await kapali(page).count() === 0;
  }
  return await isaret.count() > 0 && yer() === adres;
}

// Liste eski görünümle yapılan eşitlik ölçümünün (582, 681) sonucudur; eski görünüm kalktı (979 a), liste değişirse görünürlük değişmiştir.
const ACILAN: Readonly<Record<Hesap, readonly string[]>> = {
  'ornek.yonetici': GORUNUMLER,
  // Kullanıcılar yalnız yetki sayfasını açabilende vardır (5364).
  'ornek.mudur': GORUNUMLER.filter((g) => g !== 'kullanicilar'),
  'ornek.planlama': [],
  'ornek.operator1': [],
  'ornek.operator2': [],
  'ornek.kalite': GORUNUMLER.filter((g) => g !== 'kullanicilar'),
  'ornek.depo': [],
  'ornek.satis': [],
  'ornek.satinalma': [],
  'ornek.muhasebe': [],
};

for (const hesap of HESAPLAR) {
  test.describe(`582 görünürlük · ${hesap}`, () => {
    test.use({ hesap });
    test('rolün görünümleri açılır, başkaları açılmaz', async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'görünürlük genişliğe bağlı değil');
      test.setTimeout(240_000);
      const acilan: string[] = [];
      for (const g of GORUNUMLER) {
        const y = adresi(g, '/kalite-merkezi');
        await ac(y);
        if (await acilir(page, page.locator('.tc-km-govde'), y)) acilan.push(g);
      }
      expect(acilan, `${hesap}: açılan görünümler`).toEqual(ACILAN[hesap]);
    });
  });
}

// 4877 D5: firma kartındaki Kalite Merkezi kaydı düğmedir; Kalite Merkezi'ni okuyamayan satın almacı sekmeyi ve düğmeyi görmez.
async function tedarikciKarti(page: Page, ac: (yol: string) => Promise<void>): Promise<Locator> {
  await page.route(/\/api\/kalite-merkezi\/firmalar\/\d+\/kalite-bilgisi$/, (r) => r.fulfill({ json: { bilgi: null, eskiKayitlar: [{ kimlik: 'sup_orn', ad: 'ORN-TED-01' }], yazabilir: false } }));
  await ac('/musteri-tedarikci');
  await page.getByText('ORN-TED-01').filter({ visible: true }).first().click();
  const kart = page.getByRole('dialog');
  await expect(kart.getByRole('tab', { name: 'Genel', exact: true })).toBeVisible();
  return kart;
}
test.describe('firma kartından Kalite Merkezi kaydı · kaliteci', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('düğme tedarikçinin kaydını açar', async ({ page, ac }) => {
    const kart = await tedarikciKarti(page, ac);
    await kart.getByRole('tab', { name: 'Kalite bilgileri' }).click();
    await kart.getByRole('link', { name: 'ORN-TED-01' }).click();
    await expect(page).toHaveURL(/\/kalite-merkezi\/gostergeler/);
  });
});
test.describe('firma kartından Kalite Merkezi kaydı · satın almacı', () => {
  test.use({ hesap: 'ornek.satinalma' });
  test('kalite sekmesi ve düğme yoktur', async ({ page, ac }) => {
    const kart = await tedarikciKarti(page, ac);
    await expect(kart.getByRole('tab', { name: 'Kalite bilgileri' })).toHaveCount(0);
    await expect(kart.getByRole('link', { name: 'ORN-TED-01' })).toHaveCount(0);
  });
});
