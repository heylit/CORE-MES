import { expect, tasmaOlc, test } from './ortak.ts';

// 3881 b: Malzeme Kataloğu veri ızgarasıdır. Her genişlikte tablo kalır (telefonda kart yok), Malzeme sütunu yana kayarken
// yerinde durur; sütun genişliği, sırası ve sabitlemesi başlıktan değişir ve saklanır; süzgeç satırı ve kayıtlı görünüm vardır.
test.use({ hesap: 'ornek.yonetici' });

const kap = '.tc-mk-ana .tc-tablo-kap';
const baslik = (ad: string) => `${kap} thead tr:first-child th[aria-label="${ad}"]`;

test('her genişlikte tablo kalır; Malzeme sütunu yana kayarken yerinde, sayfa taşmaz', async ({ page, ag, ac }) => {
  await ac('/malzemeler');
  const k = page.locator(kap);
  await expect(k.locator('tbody tr[data-satir]').first()).toBeVisible();
  await expect(k).toHaveAttribute('data-kaydir', '');
  await expect(k).not.toHaveAttribute('data-kip', 'kart');
  const malzeme = page.locator(baslik('Malzeme'));
  const once = (await malzeme.boundingBox())?.x ?? -1;
  const kayar = await k.evaluate((el) => { el.scrollLeft = 160; return el.scrollLeft; });
  if (kayar > 0) expect(Math.abs(((await malzeme.boundingBox())?.x ?? -999) - once), 'Malzeme başlığı yerinde').toBeLessThanOrEqual(1);
  const tasan = await k.evaluate((el) => [...el.querySelectorAll('tbody td[data-sutun="malzeme"]')].filter((td) => td.scrollWidth > td.clientWidth).length);
  expect(tasan, 'Malzeme hücresi içeriğini taşırmaz').toBe(0);
  // 3934: Grupla seçimi seçili metni kesmez (sığmazsa kendi satırına iner).
  const grupla = await page.locator('.tc-mk-grupla select').evaluate((el: HTMLSelectElement) => {
    const st = getComputedStyle(el);
    const c = document.createElement('canvas').getContext('2d')!;
    c.font = st.font;
    return { yer: el.clientWidth - Number.parseFloat(st.paddingLeft) - Number.parseFloat(st.paddingRight), metin: c.measureText(el.selectedOptions[0]?.text ?? '').width };
  });
  expect(grupla.yer, 'Grupla metni sığar').toBeGreaterThanOrEqual(grupla.metin);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

test('sabit sütunlar kabın %60ını geçmez; aşan sabit satırla kayar; Home sonrası ayırıcı değeri gerçek genişlik', async ({ page, ag, ac }) => {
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
  await expect(page.getByRole('group', { name: 'Kayıtlı görünümler' }).getByRole('button', { name: 'Tümü' })).toHaveAttribute('aria-pressed', 'true');
  expect(ag.hatalar).toEqual([]);
});

test('sütun genişliği sürüklenerek değişir, yeniden açınca kalır; çift tık içeriğe sığdırır', async ({ page, ag, ac }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'fareyle sürükleme masaüstünde sınanır');
  await ac('/malzemeler');
  const tur = page.locator(baslik('Tür'));
  await expect(tur).toBeVisible();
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
  await page.getByRole('separator', { name: 'Tür sütun genişliği' }).dblclick();
  await expect.poll(async () => Math.round((await page.locator(baslik('Tür')).boundingBox())!.width)).toBeLessThan(Math.round(genis - 40));
  expect(await page.evaluate(() => localStorage.getItem('tmi:tablo:duzen:malzeme-katalogu'))).toBeNull();
  expect(ag.hatalar).toEqual([]);
});

test('başlık menüsü sütunu sağa sabitler (dar ekranda öğe pasif); sütun süzgeci başlık menüsünde listeyi süzer (4133)', async ({ page, ag, ac }) => {
  await ac('/malzemeler');
  await page.getByRole('button', { name: 'Onay sütunu' }).click();
  const sag = page.getByRole('menuitem', { name: 'Sağa sabitle' });
  if ((page.viewportSize()?.width ?? 0) < 1024) {
    // Dar ekranda sağa sabit hücre yapışmaz: öğe pasif ve nedenli.
    await expect(sag).toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('Escape');
    // İlk sütun da dar ekranda sağa alınamaz (3927).
    await page.getByRole('button', { name: 'Malzeme sütunu' }).click();
    await expect(page.getByRole('menuitem', { name: 'Sağa sabitle' })).toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('Escape');
  } else {
    await sag.click();
    await expect(page.locator(baslik('Onay'))).toHaveClass(/tc-tablo-sabit-sag/);
  }
  // Ayrı süzgeç satırı ve düğmesi yoktur; süzgeç sütunun 3 nokta menüsünün üstündedir, menü açılınca odak girdidedir.
  await expect(page.getByRole('button', { name: 'Süzgeç satırı' })).toHaveCount(0);
  await expect(page.locator(`${kap} thead tr`)).toHaveCount(1);
  await page.getByRole('button', { name: 'Malzeme sütunu' }).click();
  const girdi = page.getByRole('searchbox', { name: 'Malzeme süzgeci' });
  await expect(girdi).toBeFocused();
  const kutu = (await page.getByRole('dialog', { name: 'Malzeme sütunu' }).boundingBox())!;
  const ekran = page.viewportSize()!;
  expect(kutu.x >= 0 && kutu.x + kutu.width <= ekran.width, 'menü ekrana sığar').toBe(true);
  await page.keyboard.type('ORNEK Yuvarlak');
  const satirlar = page.locator(`${kap} tbody tr[data-satir]`);
  await expect(satirlar.first()).toContainText('ORNEK Yuvarlak');
  for (const metin of await satirlar.allTextContents()) expect(metin).toContain('ORNEK Yuvarlak');
  await page.keyboard.press('Enter');
  await expect(girdi).toHaveCount(0);
  await expect(page.locator(baslik('Malzeme'))).toHaveAttribute('data-suzuluyor');
  // Hiçbir satıra uymayan süzgeçte başlık ve açık menü yerinde kalır, yazmak kesilmez.
  await page.getByRole('button', { name: 'Malzeme sütunu' }).click();
  await page.keyboard.type('zzz-yok');
  await expect(page.getByRole('searchbox', { name: 'Malzeme süzgeci' })).toHaveValue('ORNEK Yuvarlakzzz-yok');
  await expect(page.locator(`${kap} tbody tr.tc-tablo-bos-satir`)).toBeVisible();
  await page.getByRole('menuitem', { name: 'Süzgeci temizle' }).click();
  await expect(page.locator(baslik('Malzeme'))).not.toHaveAttribute('data-suzuluyor');
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

test('kayıtlı görünüm saklanır, sayfa yeniden açılınca seçilip süzgeci geri kurar', async ({ page, ag, ac }) => {
  await ac('/malzemeler');
  const gorunumler = page.getByRole('group', { name: 'Kayıtlı görünümler' });
  await page.getByRole('button', { name: 'Malzeme sütunu' }).click();
  await page.getByRole('searchbox', { name: 'Malzeme süzgeci' }).fill('ORNEK Yuvarlak');
  await page.keyboard.press('Enter');
  await gorunumler.getByRole('button', { name: 'Görünümü kaydet' }).click();
  await page.getByRole('textbox', { name: 'Görünüm adı' }).fill('Yuvarlaklar');
  await page.getByRole('button', { name: 'Kaydet' }).click();
  await page.reload();
  const yeni = page.getByRole('group', { name: 'Kayıtlı görünümler' });
  await yeni.getByRole('button', { name: 'Yuvarlaklar', exact: true }).click();
  await expect(page.locator(baslik('Malzeme'))).toHaveAttribute('data-suzuluyor');
  await page.getByRole('button', { name: 'Malzeme sütunu' }).click();
  await expect(page.getByRole('searchbox', { name: 'Malzeme süzgeci' })).toHaveValue('ORNEK Yuvarlak');
  await page.keyboard.press('Escape');
  await yeni.getByRole('button', { name: 'Tümü' }).click();
  await page.getByRole('button', { name: 'Malzeme sütunu' }).click();
  await expect(page.getByRole('searchbox', { name: 'Malzeme süzgeci' })).toHaveValue('');
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});
