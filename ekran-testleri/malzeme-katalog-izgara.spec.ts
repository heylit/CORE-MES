import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// 3881 b: Malzeme Kataloğu tablet ve masaüstünde veri ızgarasıdır, telefonda kart listesidir (4715). Malzeme sütunu yana kayarken
// yerinde durur; sütun genişliği, sırası ve sabitlemesi başlıktan değişir ve saklanır; süzgeç satırı ve kayıtlı görünüm vardır.
test.use({ hesap: 'ornek.yonetici' });

const kap = '.tc-mk-ana .tc-tablo-kap';
const baslik = (ad: string) => `${kap} thead tr:first-child th[aria-label="${ad}"]`;
// 4520 a: varsayılanda yalnız Kod, Ad, Kalite, Form, Ölçü, Onay görünür; Tür ve ayrı bilgi sütunlarını sınayan testler
// kayıtlı kişisel sütun tercihi olan kullanıcıyla açılır (tercih korunur).
const eskiSutunlar = (page: Page) => page.addInitScript(() => {
  localStorage.setItem('tmi-malzemeler-katalog-gizli-sutunlar', JSON.stringify(['guncelleme', 'degisiklik']));
});
const KOD = 'Malzeme kodu';
// 4715: görünümler, gruplama, birim, sütunlar ve aktarma "Diğer" düğmesinin panelindedir.
const digeriAc = async (page: Page) => { await page.getByRole('button', { name: 'Diğer', exact: true }).click(); await expect(page.getByRole('dialog', { name: 'Liste ayarları' })).toBeVisible(); };
const TELEFONDA_KART = 'telefonda liste karttır; başlık ve sütun yoktur';

test('telefonda kart listesi: ad üstte, stok kodun yanında, sığmayan miktar altında; satır malzeme sayfasını açar; %130 yazıda da taşmaz (4715)', async ({ page, ag, ac }, bilgi) => {
  test.skip(bilgi.project.name !== 'g360', 'telefon görünümü');
  await ac('/malzemeler');
  const k = page.locator(kap);
  const kart = k.locator('tbody tr[data-satir]').first();
  await expect(kart).toBeVisible();
  await expect(k).toHaveAttribute('data-kip', 'kart');
  await digeriAc(page);
  await expect(page.getByRole('group', { name: 'Kayıtlı görünümler' })).toBeVisible();
  await expect(page.locator('.tc-mk-sutunlar')).toHaveCount(0);
  await page.keyboard.press('Escape');
  const olc = () => k.evaluate((el) => {
    const satirlar = [...el.querySelectorAll<HTMLElement>('tbody tr[data-satir]')].slice(0, 8);
    const kutu = (tr: HTMLElement, s: string) => tr.querySelector<HTMLElement>(`td[data-sutun="${s}"]`)!.getBoundingClientRect();
    return satirlar.map((tr) => {
      const [ad, kod, stok] = [kutu(tr, 'ad'), kutu(tr, 'malzeme'), kutu(tr, 'stok')];
      const yanYana = Math.abs(stok.top + stok.height / 2 - kod.top - kod.height / 2) <= 6 && kod.right <= stok.left + 1;
      const satirda = kod.width + stok.width <= tr.clientWidth;
      return { adUstte: ad.bottom <= kod.top + 1, stokYeri: yanYana || (!satirda && stok.top >= kod.bottom - 1), tasma: tr.scrollWidth - tr.clientWidth };
    });
  });
  for (const s of await olc()) expect(s).toEqual({ adUstte: true, stokYeri: true, tasma: 0 });
  await page.evaluate(() => { document.documentElement.style.fontSize = '130%'; });
  for (const s of await olc()) expect(s.tasma, '%130 yazıda kart taşmaz').toBe(0);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await kart.locator('td[data-sutun="ad"]').click();
  await expect(page).toHaveURL(/\/malzemeler\/kart\//);
  expect(ag.hatalar).toEqual([]);
});

test('tablet ve masaüstünde tablo; Malzeme kodu sütunu yana kayarken yerinde, sayfa taşmaz', async ({ page, ag, ac }, bilgi) => {
  test.skip(bilgi.project.name === 'g360', TELEFONDA_KART);
  await ac('/malzemeler');
  const k = page.locator(kap);
  await expect(k.locator('tbody tr[data-satir]').first()).toBeVisible();
  await expect(k).toHaveAttribute('data-kaydir', '');
  await expect(k).not.toHaveAttribute('data-kip', 'kart');
  const malzeme = page.locator(baslik(KOD));
  const once = (await malzeme.boundingBox())?.x ?? -1;
  const kayar = await k.evaluate((el) => { el.scrollLeft = 160; return el.scrollLeft; });
  if (kayar > 0) expect(Math.abs(((await malzeme.boundingBox())?.x ?? -999) - once), 'Malzeme başlığı yerinde').toBeLessThanOrEqual(1);
  const tasan = await k.evaluate((el) => [...el.querySelectorAll('tbody td[data-sutun="malzeme"]')].filter((td) => td.scrollWidth > td.clientWidth).length);
  expect(tasan, 'Malzeme hücresi içeriğini taşırmaz').toBe(0);
  // 5457: eldeki ve boştaki miktar adın yanında, kaydırmadan görünür (ölçüm yana kaydırma geri alınarak).
  const gorunen = await k.evaluate((el) => {
    el.scrollLeft = 0;
    const sag = el.getBoundingClientRect().right;
    return ['stok', 'bosta'].map((s) => el.querySelector(`tbody td[data-sutun="${s}"]`)!.getBoundingClientRect().right <= sag);
  });
  expect(gorunen, 'Elde ve Boşta kaydırmadan görünür').toEqual([true, true]);
  // 3934: Grupla seçimi seçili metni kesmez.
  await digeriAc(page);
  const grupla = await page.getByRole('combobox', { name: 'Grupla' }).evaluate((el: HTMLSelectElement) => {
    const st = getComputedStyle(el);
    const c = document.createElement('canvas').getContext('2d')!;
    c.font = st.font;
    return { yer: el.clientWidth - Number.parseFloat(st.paddingLeft) - Number.parseFloat(st.paddingRight), metin: c.measureText(el.selectedOptions[0]?.text ?? '').width };
  });
  expect(grupla.yer, 'Grupla metni sığar').toBeGreaterThanOrEqual(grupla.metin);
  await page.keyboard.press('Escape');
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

test('sabit sütunlar kabın %60ını geçmez; aşan sabit satırla kayar; Home sonrası ayırıcı değeri gerçek genişlik', async ({ page, ag, ac }, bilgi) => {
  test.skip(bilgi.project.name === 'g360', TELEFONDA_KART);
  await eskiSutunlar(page);
  await ac('/malzemeler');
  // Geniş ekranda saklanmış düzen dar ekranda açılır: iki sütun daha sola sabit.
  await page.evaluate(() => { localStorage.setItem('tmi:tablo:duzen:malzeme-katalogu', JSON.stringify({ sira: [], genislik: {}, sabit: { tur: 'sol', aile: 'sol' } })); });
  await page.reload();
  const k = page.locator(kap);
  await expect(k.locator('tbody tr[data-satir]').first()).toBeVisible();
  await expect(page.locator(baslik('Tür'))).toHaveClass(/tc-tablo-sabit-sol/);
  const olcu = await k.evaluate((el) => {
    const yapisik = [...el.querySelectorAll<HTMLElement>('thead tr:first-child th[data-sutun]')]
      .filter((th) => !th.hasAttribute('data-serbest') && /tc-tablo-sabit-(sol|sag)/.test(th.className));
    return { kap: el.clientWidth, ilk: yapisik[0]?.getBoundingClientRect().width ?? 0, toplam: yapisik.reduce((t, th) => t + th.getBoundingClientRect().width, 0) };
  });
  expect(olcu.toplam, 'yapışık toplam').toBeLessThanOrEqual(Math.max(olcu.kap * 0.6, olcu.ilk) + 1);
  const tutamak = page.getByRole('separator', { name: 'Tür sütun genişliği' });
  await tutamak.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Home');
  const tur = page.locator(baslik('Tür'));
  await expect.poll(async () => Number(await tutamak.getAttribute('aria-valuenow'))).toBe(Math.round((await tur.boundingBox())!.width));
  await digeriAc(page);
  await expect(page.getByRole('group', { name: 'Kayıtlı görünümler' }).getByRole('button', { name: 'Tümü' })).toHaveAttribute('aria-pressed', 'true');
  expect(ag.hatalar).toEqual([]);
});

test('sütun genişliği sürüklenerek değişir, yeniden açınca kalır; çift tık içeriğe sığdırır', async ({ page, ag, ac }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'fareyle sürükleme masaüstünde sınanır');
  await eskiSutunlar(page);
  await ac('/malzemeler');
  const tur = page.locator(baslik('Tür'));
  await expect(tur).toBeVisible();
  // 4350: Tür sütunu ilk ekranın sağındadır; tutamak fareyle tutulabilsin diye tablo onu ortaya kaydırır.
  const ortala = () => page.locator(baslik('Tür')).evaluate((th: HTMLElement) => {
    const k = th.closest<HTMLElement>('.tc-tablo-kap')!;
    k.scrollLeft = th.offsetLeft - k.clientWidth / 2;
  });
  await ortala();
  const ilk = (await tur.boundingBox())!.width;
  const tutamak = page.getByRole('separator', { name: 'Tür sütun genişliği' });
  const t = (await tutamak.boundingBox())!;
  await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2);
  await page.mouse.down();
  await page.mouse.move(t.x + t.width / 2 + 40, t.y + t.height / 2, { steps: 4 });
  await page.mouse.move(t.x + t.width / 2 + 80, t.y + t.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await tur.boundingBox())!.width)).toBeGreaterThanOrEqual(Math.round(ilk + 76));
  const genis = (await tur.boundingBox())!.width;
  await page.reload();
  await expect(page.locator(baslik('Tür'))).toBeVisible();
  expect(Math.abs((await page.locator(baslik('Tür')).boundingBox())!.width - genis), 'saklanan genişlik').toBeLessThanOrEqual(1);
  await ortala();
  await page.getByRole('separator', { name: 'Tür sütun genişliği' }).dblclick();
  await expect.poll(async () => Math.round((await page.locator(baslik('Tür')).boundingBox())!.width)).toBeLessThan(Math.round(genis - 40));
  expect(await page.evaluate(() => localStorage.getItem('tmi:tablo:duzen:malzeme-katalogu'))).toBeNull();
  expect(ag.hatalar).toEqual([]);
});

test('başlık menüsü sütunu sağa sabitler (dar ekranda öğe pasif); sütun süzgeci başlık menüsünde listeyi süzer (4133)', async ({ page, ag, ac }, bilgi) => {
  test.skip(bilgi.project.name === 'g360', TELEFONDA_KART);
  await ac('/malzemeler');
  await page.getByRole('button', { name: 'Onay sütunu' }).click();
  const sag = page.getByRole('menuitem', { name: 'Sağa sabitle' });
  if ((page.viewportSize()?.width ?? 0) < 1024) {
    // Dar ekranda sağa sabit hücre yapışmaz: öğe pasif ve nedenli.
    await expect(sag).toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('Escape');
    // İlk sütun da dar ekranda sağa alınamaz (3927).
    await page.getByRole('button', { name: `${KOD} sütunu` }).click();
    await expect(page.getByRole('menuitem', { name: 'Sağa sabitle' })).toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('Escape');
  } else {
    await sag.click();
    await expect(page.locator(baslik('Onay'))).toHaveClass(/tc-tablo-sabit-sag/);
  }
  // Ayrı süzgeç satırı ve düğmesi yoktur; süzgeç sütunun 3 nokta menüsünün üstündedir, menü açılınca odak girdidedir.
  await expect(page.getByRole('button', { name: 'Süzgeç satırı' })).toHaveCount(0);
  await expect(page.locator(`${kap} thead tr`)).toHaveCount(1);
  await page.getByRole('button', { name: `${KOD} sütunu` }).click();
  const girdi = page.getByRole('searchbox', { name: `${KOD} süzgeci` });
  await expect(girdi).toBeFocused();
  const kutu = (await page.getByRole('dialog', { name: `${KOD} sütunu` }).boundingBox())!;
  const ekran = page.viewportSize()!;
  expect(kutu.x >= 0 && kutu.x + kutu.width <= ekran.width, 'menü ekrana sığar').toBe(true);
  await page.keyboard.type('ORNEK Yuvarlak');
  const satirlar = page.locator(`${kap} tbody tr[data-satir]`);
  await expect(satirlar.first()).toContainText('ORNEK Yuvarlak');
  for (const metin of await satirlar.allTextContents()) expect(metin).toContain('ORNEK Yuvarlak');
  await page.keyboard.press('Enter');
  await expect(girdi).toHaveCount(0);
  await expect(page.locator(baslik(KOD))).toHaveAttribute('data-suzuluyor');
  // Hiçbir satıra uymayan süzgeçte başlık ve açık menü yerinde kalır, yazmak kesilmez.
  await page.getByRole('button', { name: `${KOD} sütunu` }).click();
  await page.keyboard.type('zzz-yok');
  await expect(page.getByRole('searchbox', { name: `${KOD} süzgeci` })).toHaveValue('ORNEK Yuvarlakzzz-yok');
  await expect(page.locator(`${kap} tbody tr.tc-tablo-bos-satir`)).toBeVisible();
  await page.getByRole('menuitem', { name: 'Süzgeci temizle' }).click();
  await expect(page.locator(baslik(KOD))).not.toHaveAttribute('data-suzuluyor');
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

test('kayıtlı görünüm saklanır, sayfa yeniden açılınca seçilip süzgeci geri kurar', async ({ page, ag, ac }, bilgi) => {
  test.skip(bilgi.project.name === 'g360', TELEFONDA_KART);
  await ac('/malzemeler');
  const gorunumler = page.getByRole('group', { name: 'Kayıtlı görünümler' });
  await page.getByRole('button', { name: `${KOD} sütunu` }).click();
  await page.getByRole('searchbox', { name: `${KOD} süzgeci` }).fill('ORNEK Yuvarlak');
  await page.keyboard.press('Enter');
  await digeriAc(page);
  await gorunumler.getByRole('button', { name: 'Görünümü kaydet' }).click();
  await page.getByRole('textbox', { name: 'Görünüm adı' }).fill('Yuvarlaklar');
  await page.getByRole('button', { name: 'Kaydet' }).click();
  await page.reload();
  const yeni = page.getByRole('group', { name: 'Kayıtlı görünümler' });
  await digeriAc(page);
  await yeni.getByRole('button', { name: 'Yuvarlaklar', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator(baslik(KOD))).toHaveAttribute('data-suzuluyor');
  await page.getByRole('button', { name: `${KOD} sütunu` }).click();
  await expect(page.getByRole('searchbox', { name: `${KOD} süzgeci` })).toHaveValue('ORNEK Yuvarlak');
  await page.keyboard.press('Escape');
  await digeriAc(page);
  await yeni.getByRole('button', { name: 'Tümü' }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: `${KOD} sütunu` }).click();
  await expect(page.getByRole('searchbox', { name: `${KOD} süzgeci` })).toHaveValue('');
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

test('4350: her malzeme tek satırdır, bilgiler ayrı sütunlardadır; %130 yazıda da satır tek satır kalır', async ({ page, ag, ac }, bilgi) => {
  test.skip(bilgi.project.name === 'g360', TELEFONDA_KART);
  await eskiSutunlar(page);
  await ac('/malzemeler');
  const k = page.locator(kap);
  await expect(k.locator('tbody tr[data-satir]').first()).toBeVisible();
  for (const ad of ['Malzeme adı', 'Teknik resim', 'Revizyon', 'Müşteri parça no', 'ERP kodu', 'Kalite', 'Sınıf', 'Form', 'Ölçü']) {
    await expect(page.locator(baslik(ad)), ad).toHaveCount(1);
  }
  // Hücredeki metin parçalarının satır üstleri sayılır: tek satırda hepsi aynı satırdadır.
  const olc = () => k.evaluate((el) => [...el.querySelectorAll<HTMLElement>('tbody tr[data-satir]')].slice(0, 8)
    .flatMap((tr) => [...tr.querySelectorAll<HTMLElement>('td[data-sutun="malzeme"], td[data-sutun="ad"], td[data-sutun="resim"], td[data-sutun="onay"]')])
    .map((td) => {
      const ustler = new Set<number>();
      const yuruyucu = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
      for (let n = yuruyucu.nextNode(); n; n = yuruyucu.nextNode()) {
        if (!n.textContent?.trim() || (n.parentElement && n.parentElement.closest('.tc-gizli-etiket'))) continue;
        const r = document.createRange();
        r.selectNodeContents(n);
        for (const d of r.getClientRects()) if (d.width > 0) ustler.add(Math.round(d.top + d.height / 2));
      }
      const sirali = [...ustler].sort((a, b) => a - b);
      const satir = sirali.length === 0 ? 0 : sirali.reduce((n, u, i) => (i > 0 && u - sirali[i - 1]! > 6 ? n + 1 : n), 1);
      return { sutun: td.dataset.sutun, tek: satir <= 1 };
    }));
  for (const h of await olc()) expect(h.tek, `${h.sutun ?? ''} tek satır`).toBe(true);
  // Sütunlar menüsü tablonun yapışkan başlığının (sabit sütun başlığı dahil) üstündedir: menü başlığın üstüne açılır,
  // her öğesi, başlığın üstüne binenler de, tıklanır (4350 öncesi sabit başlık hücresi menüyü örtüyordu).
  await digeriAc(page);
  const ogeler = page.locator('.tc-mk-sutunlar label');
  const panel = page.getByRole('dialog', { name: 'Liste ayarları' });
  await expect(ogeler.first()).toBeVisible();
  const ortulen: string[] = [];
  for (let i = 0; i < await ogeler.count(); i++) {
    const oge = ogeler.nth(i);
    await oge.scrollIntoViewIfNeeded();
    const ustte = await oge.evaluate((el) => {
      const k = el.getBoundingClientRect();
      const ust = document.elementFromPoint(k.left + Math.min(12, k.width / 2), k.top + k.height / 2);
      return ust !== null && el.contains(ust);
    });
    if (!ustte) ortulen.push((await oge.innerText()).trim());
  }
  expect(ortulen, 'örtülen Sütunlar öğesi yok').toEqual([]);
  const acik = (await panel.boundingBox())!;
  expect(acik.x >= 0 && acik.x + acik.width <= page.viewportSize()!.width + 1, 'Sütunlar menüsü ekrana sığar (%100)').toBe(true);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await page.evaluate(() => { document.documentElement.style.fontSize = '130%'; });
  for (const h of await olc()) expect(h.tek, `${h.sutun ?? ''} tek satır (%130)`).toBe(true);
  await digeriAc(page);
  const kutu = (await panel.boundingBox())!;
  expect(kutu.x >= 0 && kutu.x + kutu.width <= page.viewportSize()!.width + 1, 'Sütunlar menüsü ekrana sığar').toBe(true);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

// 4715: ağaç istenince açılır ve açık kalır; özet yalnız tablonun yanında açılır, basılan satır yerinden oynamaz.
test('ağaç kapalı başlar, tercih yenilemede korunur; satıra basınca özet yanda, sütunlar sığar, Esc kapatır', async ({ page, ag, ac }, bilgi) => {
  await ac('/malzemeler');
  const agac = page.getByRole('navigation', { name: 'Malzeme ağacı' });
  const satir = page.locator('.tc-mk-ana tbody tr[data-satir]').first();
  await expect(satir).toBeVisible();
  await expect(agac).toHaveCount(0);
  await page.getByRole('button', { name: 'Ağaç', exact: true }).click();
  await agac.getByRole('button', { name: /^Hammadde \d+$/ }).click();
  await expect(page.getByRole('tab', { name: /^Hammadde/ })).toHaveAttribute('aria-selected', 'true');
  expect((await tasmaOlc(page)).belge, 'ağaç açıkken yatay taşma').toBeLessThanOrEqual(0);
  if (bilgi.project.name !== 'g1280') {
    await page.keyboard.press('Escape');
    await expect(agac).toHaveCount(0);
    await satir.locator('td[data-sutun="stok"], td[data-sutun="kalite"], td[data-sutun="ad"]').first().click();
    await expect(page.getByRole('region', { name: 'Malzeme sayfası' })).toBeVisible();
    return;
  }
  await page.reload();
  await expect(agac).toBeVisible();
  await page.getByRole('button', { name: 'Ağaç', exact: true }).click();
  await expect(agac).toHaveCount(0);
  const once = (await satir.boundingBox())!;
  await satir.locator('td[data-sutun="ad"]').click();
  const ozet = page.getByRole('complementary', { name: 'Kart özeti' });
  await expect(ozet).toBeVisible();
  expect((await satir.boundingBox())!.y, 'basılan satır yerinde').toBe(once.y);
  const k = (await ozet.boundingBox())!;
  expect(k.x + k.width <= page.viewportSize()!.width, 'özet ekrana sığar').toBe(true);
  const kap = await page.locator('.tc-mk-ana .tc-tablo-kap').first().evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(kap, 'dar tablo yana kaymadan sığar').toBeLessThanOrEqual(1);
  await page.keyboard.press('Escape');
  await expect(ozet).toHaveCount(0);
  expect(ag.hatalar).toEqual([]);
});
