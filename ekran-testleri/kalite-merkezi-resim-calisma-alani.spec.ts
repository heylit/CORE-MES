import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4207 C: Resim ve modeller iki kiplidir. Resim sekmesinde (Balonlama kipi) çizim sayfanın tamamı, tablo sekmelerinde (Tablo kipi) çalışma
// alanı tam ekrandır; bölünmüş düzen ve ayırıcı yoktur. 4307 c: Resim ve tablolar resmin üstünde tek sekme sırasıdır; sayfa şeridi parça
// kodunu ve resmi gösterir, resim şeridinde yalnız çizim araçları vardır. Resimde seçilen balonun satırı tabloda işaretlenir; tablo satırına basınca balon seçilir ve
// Balonlama kipine dönülünce resimde seçili görünür. Kip ve sekme değişince taslak kaybolmaz (4087-1). Üç genişlikte yatay taşma yok, yazma yok.
// Cevap sahte veridir (kontrol planı ekran testiyle aynı biçim; örnek veride balonlu resim yoktur).
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
const balon = (no: number, o: Record<string, unknown> = {}) => ({
  id: no, no, nominal: `Ø${String(no)}0`, tolerans: null, alt: '9.98', ust: '10.02', alet: null, siklik: null, kritik: false, yontem: null, olcuAletiGerekir: false,
  tur: null, sayfa: 1, x: 20 * no, y: 20, yaziKutusu: null, yer: null, yerKipi: null, yerKontrol: false, surum: 1, sinif: null, olusturanOperasyonId: null, tepkiPlani: null, ...o,
});
const RESIM = {
  id: 1, malzemeNo: 900001, tur: 'resim', merkezBelgeId: 11, ozet: 'a'.repeat(64), ad: 'ORN- gövde resmi', revizyon: 'C', aktif: true, surum: 3,
  eklendi: '2026-11-20T08:00:00.000Z', gruplarSurum: 2, karakteristikSurum: 2, kontrolAsamasi: 'on_seri', kontrolTablosuSurum: 4,
  balonlar: [
    balon(1, { kritik: true, sinif: 'CC', alet: 'ORN- mikrometre', yontem: 'elle', olusturanOperasyonId: 101, tepkiPlani: 'ORN- tezgâhı durdur, son 50 parçayı ayır, kaliteye haber ver' }),
    balon(2, { tolerans: '±0,05', alt: null, ust: null, sinif: 'SC', yontem: 'cmm', olusturanOperasyonId: 102, siklik: 'Her 20 parça' }),
    balon(3, { nominal: 'Ra 1,6', tur: 'Yüzey', alt: null, ust: '1.6' }),
  ],
  gruplar: [
    { id: 5, ad: 'Çaplar', balonlar: [1, 2], operasyonlar: [{ operasyonId: 101, opNo: 10 }, { operasyonId: 102, opNo: 20 }] },
  ],
};
const PARCA = {
  resimler: [RESIM], alinmamis: 0,
  operasyonlar: [{ operasyonId: 101, opNo: 10, ad: 'Torna ön işleme' }, { operasyonId: 102, opNo: 20, ad: 'Freze son işleme' }],
  numunePlanlari: [
    { opNo: 10, surum: 1, kurallar: [{ kimlik: 'a', ne: 'ilk', kim: ['kalite'], balonlar: 'hepsi', kapi: true }, { kimlik: 'b', ne: 'her', n: 50, kim: ['operator'], balonlar: 'kritik' }] },
  ],
};

async function sahte(page: Page): Promise<void> {
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001/pfmea', (r) => r.fulfill({ json: { pfmea: null, bagli: false } }));
  await page.route('**/api/kalite-merkezi/parca-kaynaklari*', (r) => r.fulfill({ json: { parcalar: [{ malzemeNo: 900001, kod: 'ORN-PRC-1042', ad: 'Deneme gövde flanşı', aktif: true }] } }));
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001', (r) => r.fulfill({ json: PARCA }));
  await page.route('**/api/kalite-merkezi/studyo/resimler/1/dosya*', (r) => r.fulfill({ body: PDF, contentType: 'application/pdf' }));
  await page.route('**/api/kalite-merkezi/msa?*', (r) => r.fulfill({ json: { calismalar: [], esikler: { yeterli: 10, sinir: 30, ndcEnAz: 5 } } }));
  await page.route('**/api/kalite-merkezi/yeterlilik?*', (r) => r.fulfill({ json: { balonlar: [], esikler: { ppkEnAz: 1.67, enAzOlcum: 25 } } }));
}

test.use({ hesap: 'ornek.yonetici' });
test('iki kip: Resim sekmesi resmi, Tablo çalışma alanını tam ekran gösterir; balon ile tablo satırı iki yönde bağlı; taslak kaybolmaz', async ({ page, ag, ac }, bilgi) => {
  await sahte(page);
  await ac('/kalite-merkezi/resimler?parca=900001');
  // Kip bölümü dıştaki "Teknik resim" bölgesidir (görüntüleyicinin kendi bölgesi içindedir; ilk eşleşen dıştakidir).
  const resim = page.getByRole('region', { name: 'Teknik resim', includeHidden: true }).first();
  const alan = page.getByRole('region', { name: 'Çalışma alanı' });
  const boy = page.viewportSize()?.height ?? 0;
  const sira = page.getByRole('tablist', { name: 'Çalışma alanı' });
  // Balonlama kipi (Resim sekmesi): resim sayfanın tamamı, çalışma alanı, ayırıcı ve kip düğmesi yok.
  await expect(sira.getByRole('tab', { name: 'Resim' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Balonlama' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Tablo', exact: true })).toHaveCount(0);
  await expect(resim).toBeVisible();
  await expect(alan).toBeHidden();
  await expect(page.getByRole('separator')).toHaveCount(0);
  const rk = await resim.boundingBox();
  expect(rk ? rk.y + rk.height <= boy + 1 : false, 'resim ekrana sığar').toBe(true);
  expect(rk ? rk.height >= boy * 0.6 : false, 'resim sayfanın çoğunu kaplar').toBe(true);
  const balon2 = resim.getByRole('button', { name: /^Kontrol 2 / });
  await expect(balon2).toBeVisible({ timeout: 20_000 });
  expect((await tasmaOlc(page)).belge, 'yatay taşma (Balonlama)').toBeLessThanOrEqual(0);
  // 4307 c: sayfa şeridi parça kodunu ve seçili resmi gösterir; resim şeridinde sayfa düğmesi yok, araçlar tek satır, Sığdır ekranda.
  const serit = page.getByRole('toolbar', { name: 'Parça ve görünüm' });
  await expect(serit.getByRole('button', { name: 'Parça ve resimler', exact: true })).toContainText('ORN-PRC-1042');
  await expect(serit.getByRole('button', { name: 'Resim ve modeller' })).toContainText('ORN- gövde resmi');
  await expect(serit.getByRole('button', { name: 'Daha fazla' })).toBeVisible();
  const araclar = resim.getByRole('toolbar', { name: 'Teknik resim araçları' });
  await expect(araclar.getByRole('button', { name: 'Daha fazla' })).toHaveCount(0);
  await expect(araclar.getByRole('button', { name: 'Yeni kayıt' })).toHaveCount(0);
  await expect(araclar.getByRole('button', { name: 'Resim ve modeller' })).toHaveCount(0);
  const sigdir = araclar.getByRole('button', { name: 'Sığdır' });
  await expect(sigdir).toBeInViewport({ ratio: 1 });
  const aracKutusu = await araclar.boundingBox();
  const sigdirKutusu = await sigdir.boundingBox();
  expect(aracKutusu && sigdirKutusu ? aracKutusu.height < sigdirKutusu.height * 2 : false, 'araçlar tek satır').toBe(true);
  expect(rk ? rk.height >= boy * 0.5 : false, 'resim ekranın en az yarısı').toBe(true);
  await page.screenshot({ path: bilgi.outputPath('kip-balonlama.png') });

  // Balon -> satır: resimde 2 numaralı balon seçilir, Tablo kipinde kontrol planında satırı işaretlidir.
  await balon2.click();
  await sira.getByRole('tab', { name: 'Kontrol planı' }).click();
  await expect(alan).toBeVisible();
  await expect(resim).toBeHidden();
  await expect(page).toHaveURL(/kip=tabl/);
  await expect(sira.getByRole('tab')).toHaveText(['Resim', 'Kontrol planı', 'Karakteristik matrisi', 'Gruplar', 'Numune', 'MSA / GRR', 'Cp / Cpk']);
  await expect(sira.getByRole('tab', { name: 'Kontrol planı' })).toHaveAttribute('aria-selected', 'true');
  const ak = await alan.boundingBox();
  expect(ak ? ak.y + ak.height <= boy + 1 : false, 'çalışma alanı ekrana sığar').toBe(true);
  expect(ak ? ak.height >= boy * 0.6 : false, 'çalışma alanı sayfanın çoğunu kaplar').toBe(true);
  const panel = alan.getByRole('tabpanel', { name: 'Kontrol planı' });
  await expect(panel.getByText('ORN- tezgâhı durdur, son 50 parçayı ayır, kaliteye haber ver').first()).toBeVisible();
  await expect(panel.locator('tbody tr[data-balon-secili]')).toHaveCount(1);
  await expect(panel.locator('tbody tr[data-balon-secili]')).toHaveAttribute('data-satir', /^b2-/);
  // Arayüz bakışı: işaretli satır açık zeminde okunur (zemin koyu değil).
  const zemin = await panel.locator('tbody tr[data-balon-secili] > td').first().evaluate((e) => getComputedStyle(e).backgroundColor);
  const [r, g, b] = (zemin.match(/\d+/g) ?? ['0', '0', '0']).map(Number);
  expect(((r ?? 0) + (g ?? 0) + (b ?? 0)) / 3, 'işaretli satır zemini açık').toBeGreaterThan(180);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await tasmaOlc(page)).belge, 'yatay taşma (Tablo)').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('kip-tablo.png') });

  // Satır -> balon: matristeki 1 numaralı satıra basınca balon 1 seçilir; Balonlama kipinde resimde seçili görünür.
  await sira.getByRole('tab', { name: 'Karakteristik matrisi' }).click();
  const matris = alan.getByRole('tabpanel', { name: 'Karakteristik matrisi' });
  // Seçilen balon 3 özel değil: "Hepsi" süzgecinde satırı işaretli görünür.
  await matris.getByRole('button', { name: /^Hepsi/ }).click();
  await matris.locator('tbody tr[data-satir="3"] td').first().click();
  await expect(matris.locator('tbody tr[data-satir="3"][data-balon-secili]')).toHaveCount(1);
  await matris.locator('tbody tr[data-satir="1"] td').first().click();
  await expect(matris.locator('tbody tr[data-balon-secili]')).toHaveAttribute('data-satir', '1');
  expect((await tasmaOlc(page)).belge, 'yatay taşma (matris)').toBeLessThanOrEqual(0);

  // 4087-1: kaydedilmemiş matris taslağı sekme ve kip değişince yerinde kalır (panel kapanmaz, gizlenir).
  await matris.getByRole('button', { name: 'Sınıf ve oluşturanı düzenle' }).click();
  // 4207 dilim 6a: sınıf hücre içinde yazılır (hücreye bas, yaz, Tab; sağdaki açılan hücre Esc ile kapanır).
  const sinifYaz = async (deger: string): Promise<void> => {
    await matris.getByRole('button', { name: /^Balon 3 Sınıf:/ }).click();
    await matris.getByLabel('Balon 3 Sınıf', { exact: true }).fill(deger);
    await matris.getByLabel('Balon 3 Sınıf', { exact: true }).press('Tab');
    if (await matris.locator('.tc-dt-girdi').count() > 0) await matris.locator('.tc-dt-girdi').first().press('Escape');
    await expect(matris.locator('.tc-dt-girdi')).toHaveCount(0);
  };
  // Listede olmayan sınıf hücre hatasıdır: neden satırda yazılı, Kaydet kapalı.
  await sinifYaz('XX');
  await expect(matris.locator('.km-st-matris-hata')).toContainText('Balon 3 Sınıf');
  await expect(matris.getByRole('button', { name: 'Kaydet' })).toBeDisabled();
  // Düzenlemede alt çubuk yapışık (IsCercevesi yapiskan, dilim 4 ile aynı): telefonda uzun kart listesinde Kaydet ekranda kalır.
  const kaydetKutusu = await matris.getByRole('button', { name: 'Kaydet' }).boundingBox();
  expect((kaydetKutusu?.y ?? Infinity) + (kaydetKutusu?.height ?? 0), 'Kaydet ekranda').toBeLessThanOrEqual(page.viewportSize()?.height ?? 0);
  await sinifYaz('SC');
  await expect(matris.locator('.km-st-matris-hata')).toBeEmpty();
  await sira.getByRole('tab', { name: 'Kontrol planı' }).click();
  await expect(panel).toBeVisible();
  await sira.getByRole('tab', { name: 'Resim' }).click();
  await expect(resim).toBeVisible();
  await expect(resim.locator('.tc-ay5-balon.tc-ay5-secili')).toHaveCount(1);
  await expect(resim.getByRole('button', { name: /^Kontrol 1 / })).toHaveClass(/tc-ay5-secili/);
  // Klavye: balona odaklanıp Enter seçimi değiştirir; Tablo kipinde satırı işaretlidir.
  await resim.getByRole('button', { name: /^Kontrol 3 / }).focus();
  await page.keyboard.press('Enter');
  await sira.getByRole('tab', { name: 'Kontrol planı' }).click();
  await expect(panel.locator('tbody tr[data-balon-secili]')).toHaveAttribute('data-satir', /^b3-/);
  await sira.getByRole('tab', { name: 'Karakteristik matrisi' }).click();
  await expect(matris.getByRole('button', { name: /^Balon 3 Sınıf:/ })).toHaveAccessibleName(/SC · önemli/);
  await expect(matris.getByRole('button', { name: 'Kaydet' })).toBeEnabled();

  // Arayüz 2 bakışı: klavyeyle kip değişince odak gizlenen bölümde kalmaz; sekme sırası iki kipte görünür, odak basılan sekmede kalır.
  await sira.getByRole('tab', { name: 'Resim' }).focus();
  await page.keyboard.press('Enter');
  await expect(resim).toBeVisible();
  await expect(sira.getByRole('tab', { name: 'Resim' })).toBeFocused();
  await sira.getByRole('tab', { name: 'Kontrol planı' }).focus();
  await page.keyboard.press('Enter');
  await expect(alan).toBeVisible();
  await expect(sira.getByRole('tab', { name: 'Kontrol planı' })).toBeFocused();

  // Tablo kipinde şeritteki parça düğmesi Resim sekmesine geçip çekmeceyi açar.
  await serit.getByRole('button', { name: 'Parça ve resimler', exact: true }).click();
  await expect(page.getByRole('complementary', { name: 'Parça ve resimler' })).toBeVisible();
  await expect(alan).toBeHidden();
  await expect(sira.getByRole('tab', { name: 'Resim' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await sira.getByRole('tab', { name: 'Kontrol planı' }).click();

  for (const ad of ['Gruplar', 'Numune', 'MSA / GRR', 'Cp / Cpk']) {
    await sira.getByRole('tab', { name: ad, exact: true }).click();
    await expect(alan.getByRole('tabpanel', { name: ad, exact: true })).toBeVisible();
    expect((await tasmaOlc(page)).belge, `yatay taşma (${ad})`).toBeLessThanOrEqual(0);
  }
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'yazma yok').toEqual([]);
});

// 4207 C: kip adreste kalır; yenilenince Tablo kipi açılır.
test('kip=tablo adresiyle Tablo kipi açılır', async ({ page, ac }) => {
  await sahte(page);
  await ac('/kalite-merkezi/resimler?parca=900001&kip=tablo');
  await expect(page.getByRole('region', { name: 'Çalışma alanı' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Teknik resim', includeHidden: true }).first()).toBeHidden();
  await expect(page.getByRole('tablist', { name: 'Çalışma alanı' }).getByRole('tab', { name: 'Kontrol planı' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('toolbar', { name: 'Tablo araçları' })).toHaveCount(0);
});

// 4207 3b: yalnız üst sınırı olan balon (Ra 1,6, ust 1.6) mastar değildir: seçilince tolerans çubuğu görünür, Geçer/Geçmez düğmesi yoktur;
// alt uç boş kalır. İki tarafı boş balon (2) mastar kalır.
test('tek taraflı sınır: yalnız üstü olan balon sayısal, alt uç boş; iki tarafı boş balon mastar', async ({ page, ag, ac }, bilgi) => {
  await sahte(page);
  await ac('/kalite-merkezi/resimler?parca=900001');
  const resim = page.getByRole('region', { name: 'Teknik resim', includeHidden: true }).first();
  const balon3 = resim.getByRole('button', { name: /^Kontrol 3 / });
  await expect(balon3).toBeVisible({ timeout: 20_000 });
  await balon3.click();
  const panel = page.locator('.tc-ay5-tolcubugu');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.tc-ay5-ust-sinir')).toHaveText('1.6');
  await expect(panel.locator('.tc-ay5-alt-sinir')).toHaveText('');
  await expect(panel).toHaveAttribute('data-tek', 'ust');
  await expect(page.getByRole('button', { name: 'Geçmez' })).toHaveCount(0);
  await page.screenshot({ path: bilgi.outputPath('tek-tarafli-balon.png') });
  await page.getByRole('dialog', { name: 'Kontrol 3' }).getByRole('button', { name: 'Kapat' }).click();
  await resim.getByRole('button', { name: /^Kontrol 2 / }).click();
  await expect(page.getByRole('dialog', { name: 'Kontrol 2' })).toBeVisible();
  await expect(page.locator('.tc-ay5-tolcubugu')).toHaveCount(0);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'yazma yok').toEqual([]);
});

// 4308: seçili balonun kılavuz ucu (elmas) yazısız boş yere sürüklenince oraya taşınır; önceden yalnız başka bir yazıya bağlanabiliyor,
// boş yere bırakılınca geri dönüyordu. Sahte resimde yazı yoktur: her bırakış serbesttir.
test('kılavuz ucu boş yere sürüklenince orada kalır', async ({ page, ac }, bilgi) => {
  // Telefonda seçili balonun ayrıntı çekmecesi sahnenin çoğunu kaplar; uç sürükleme masaüstü ve tablet işidir.
  test.skip((page.viewportSize()?.width ?? 0) < 600, 'telefonda ayrıntı çekmecesi sahneyi kaplar');
  await sahte(page);
  // Uç taşınınca balon bulunduğu yerde sabitlenir (yalnız uç kayar); yer yazımı sahte cevapla döner.
  const yerler: unknown[] = [];
  await page.route('**/api/kalite-merkezi/studyo/balonlar/2/yer', async (r) => {
    const g = r.request().postDataJSON() as { yer: [number, number] | null; yerKipi: string | null };
    yerler.push(g.yer);
    await r.fulfill({ json: { balon: { ...RESIM.balonlar[1], yer: g.yer, yerKipi: g.yerKipi, surum: 2 } } });
  });
  await ac('/kalite-merkezi/resimler?parca=900001');
  const resim = page.getByRole('region', { name: 'Teknik resim', includeHidden: true }).first();
  const balon2 = resim.getByRole('button', { name: /^Kontrol 2 / });
  await expect(balon2).toBeVisible({ timeout: 20_000 });
  await balon2.click();
  const uc = resim.getByRole('button', { name: /^Balon 2 kılavuz ucu/ });
  await expect(uc).toBeVisible();
  await page.screenshot({ path: bilgi.outputPath('uc-once.png') });
  const once = await uc.boundingBox();
  // Taslak şeridi açılınca sahne kayar ve yüksekliği sınırlı sığdırmada küçülür (4307 c); uç yeri resmin kendi koordinatında ölçülür.
  const cizim = resim.locator('.tc-ay5-tuval svg').first();
  const cevir = (p: { x: number; y: number }, yon: 'resme' | 'ekrana') => cizim.evaluate((e, [q, y]) => {
    const m = (e as SVGSVGElement).getScreenCTM();
    if (!m) throw new Error('çizim dönüşümü yok');
    const n = new DOMPoint(q.x, q.y).matrixTransform(y === 'resme' ? m.inverse() : m);
    return { x: n.x, y: n.y };
  }, [p, yon] as const);
  const sahne = await resim.locator('.tc-ay5-sahne').boundingBox();
  if (!once || !sahne) throw new Error('uç ya da sahne yok');
  // Hedef ayrıntı çekmecesinin dışında, sahnenin sol üst yarısında boş bir yer.
  const hedef = { x: sahne.x + sahne.width * 0.4, y: sahne.y + sahne.height * 0.35 };
  const hedefResimde = await cevir(hedef, 'resme');
  await page.mouse.move(once.x + once.width / 2, once.y + once.height / 2);
  await page.mouse.down();
  await page.mouse.move(hedef.x, hedef.y, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByText('Kılavuz ucu taşındı').first()).toBeVisible();
  const sonra = await uc.boundingBox();
  if (!sonra) throw new Error('uç kayboldu');
  const beklenen = await cevir(hedefResimde, 'ekrana');
  expect(Math.hypot(sonra.x + sonra.width / 2 - beklenen.x, sonra.y + sonra.height / 2 - beklenen.y), 'uç bırakılan yerde').toBeLessThan(6);
  expect(yerler, 'balon yerinde sabitlendi').toHaveLength(1);
  await expect(page.getByText('Balon bulunamadı')).toHaveCount(0);
  await page.screenshot({ path: bilgi.outputPath('uc-sonra.png') });
});
