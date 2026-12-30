import type { Locator, Page, Route } from '@playwright/test';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5518: "Canlıya al" kısa kontrolü açar, ikinci basış planı canlıya alır. Pencere üç aşamalıdır: kontrol, alınıyor, alındı. Çalışma, fark ve
// cevaplar ağ katmanında uydurmadır (page.route); veritabanına yazılmaz.
test.use({ hesap: 'ornek.yonetici' });

const EMIR = 12, TEZGAH = ['M1', 'M2', 'M3', 'M4'];
type Yer = { job: string; m: string; S: number; C: number };
const iso = (S: number) => new Date(Date.parse('2026-10-19T00:00:00+03:00') + S * 3_600_000).toISOString();
const no = (i: number) => `ORN-EM-26-10-${String(100 + i)}/1`;
const CANLI: Record<string, Yer> = {}, PLAN: Record<string, Yer> = {};
for (let i = 0; i < EMIR; i += 1) {
  for (const a of [1, 2]) {
    const S = 8 + i * 5 + (a - 1) * 9, k = `S${String(i)}.${String(a)}0`;
    CANLI[k] = { job: `S${String(i)}`, m: TEZGAH[(i + a) % 4]!, S, C: S + 4 };
    PLAN[k] = i > 1 ? { ...CANLI[k], S: S + 3, C: S + 7 } : { ...CANLI[k] };
  }
}
// Elle taşınan iki iş: biri tezgâh değiştirdi, öteki emrini geciktirdi.
PLAN['S0.10'] = { job: 'S0', m: 'M3', S: 14, C: 18 };
PLAN['S1.20'] = { job: 'S1', m: 'M4', S: 40, C: 120 };
const isNo = (k: string) => `${no(Number(k.slice(1, k.indexOf('.'))))}|${k.slice(k.indexOf('.') + 1)}`;
const DEGISEN = Object.keys(PLAN).filter((k) => JSON.stringify(PLAN[k]) !== JSON.stringify(CANLI[k])).map((k) => {
  const yer = (y: Yer) => ({ kaynak: { tur: 'makine', id: TEZGAH.indexOf(y.m) + 1 }, baslangic: iso(y.S), bitis: iso(y.C) });
  return { anahtar: isNo(k), k, tur: PLAN[k]!.m === CANLI[k]!.m ? 'saat' : 'tezgah', eski: yer(CANLI[k]!), yeni: yer(PLAN[k]!) };
});
const calisma = () => ({
  surum: 2, dataVer: 3, w: { dondurma: 0 }, locks: {}, down: [], ekMesai: [], kapali: ['ayar', 'tatil', 'personel'], kisitSurum: 2,
  D: {
    meta: { baslangic: '2026-10-19' },
    siparisler: Array.from({ length: EMIR }, (_, i) => ({ id: `S${String(i)}`, no: no(i), urun: 'U1', adet: 6, termin: '2026-10-23 17:00' })),
    urunler: [{ id: 'U1', ad: 'ORN-Deneme burc', rota: ['10', '20'].map((k) => ({ k, ad: k === '10' ? 'Torna' : 'Freze', tezgahlar: TEZGAH.map((id) => ({ id, cevrim: 40 })) })) }],
    tezgahlar: TEZGAH.map((id, i) => ({ id, kod: `ORN-CNC-0${String(i + 1)}`, ad: `Deneme tezgah ${String(i + 1)}` })),
    vardiyalar: [{ id: '1', bas: '00:00', bit: '23:59', molalar: [] }],
    calismaGunleri: { pzt: ['1'], sal: ['1'], car: ['1'], per: ['1'], cum: ['1'], cmt: ['1'], paz: [] },
  },
  plan: {
    dataVer: 3, ops: PLAN, warn: [], mal: {}, fail: ['S5.10', 'S5.20'], failNeden: { 'S5.10': { kod: 'aday' }, 'S5.20': { kod: 'oncul', oncul: 'S5.10' } }, ozet: { wT: 7, T: 7, late: 1 },
    J: Object.fromEntries(Array.from({ length: EMIR }, (_, i) => [`S${String(i)}`, { C: PLAN[`S${String(i)}.20`]!.C, T: i === 1 ? 7 : 0 }])),
  },
});
const TASLAK = { surum: 5, tabanSurum: 1, satirlar: [
  { komut: { tur: 'tasi', isId: 'S0.10', tezgah: 'M3', baslangic: 14 }, ne: 'OP 10 taşındı', t: 1, hata: null }, { komut: { tur: 'tasi', isId: 'S1.20', tezgah: 'M4', baslangic: 40 }, ne: 'OP 20 taşındı', t: 1, hata: null },
  { komut: { tur: 'diz', isler: ['*'] }, ne: 'Plan yeniden dizildi', t: 1, hata: null },
] };
const YAZILAMAZ = [`${no(6)}|10`, `${no(6)}|20`, `${no(7)}|20`];
const CANLI_PLAN = {
  kaynaklar: TEZGAH.map((id, i) => ({ tur: 'makine', id: i + 1, kod: `ORN-CNC-0${String(i + 1)}`, ad: id })), yerlesimler: [], gostergeler: { agirlikliGecikmeSaat: 0 },
  emirler: Array.from({ length: EMIR }, (_, i) => ({ emirNo: no(i), bitis: iso(90), teslim: '2026-10-23' })),
};
const json = (r: Route, v: unknown) => r.fulfill({ json: v });
const bekle = (ms: number) => new Promise<void>((t) => { setTimeout(t, ms); });

interface Sunucu { surum: number; alindi: boolean; istekler: Record<string, unknown>[] }
// almaMs: canlıya alma cevabının, farkMs: alındıktan sonraki fark okumasının süresi. kopar: istek yazıldıktan sonra bağlantı kopar.
async function sunucu(page: Page, a: { almaMs?: number; farkMs?: number; kopar?: 'yazildi' | 'yazilmadi'; ekIs?: number } = {}): Promise<Sunucu> {
  const s: Sunucu = { surum: 3, alindi: false, istekler: [] };
  const isler = [...DEGISEN, ...Array.from({ length: a.ekIs ?? 0 }, (_, i) => ({ ...DEGISEN[4]!, anahtar: `ORN-EM-27-${String(i)}/1|10`, k: null }))];
  const sen = () => ({ canli: { geciken: s.alindi ? 1 : 4 }, canliSurum: s.surum, senaryolar: [] });
  await page.route('**/api/plan', (r) => json(r, CANLI_PLAN));
  await page.route('**/api/plan/senaryolar', (r) => json(r, sen()));
  await page.route('**/api/plan/surum', (r) => json(r, { planSurumu: s.surum, sonCanliyaAlma: null, bayat: null }));
  await page.route('**/api/plan/planlama-calismasi/duzenleyen', (r) => json(r, { kisiId: null, kisi: null, zaman: null, surum: null }));
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: calisma(), surum: 1 }));
  await page.route('**/api/plan/taslagim', (r) => json(r, { taslak: s.alindi ? null : TASLAK, calisma: calisma(), surum: 1 }));
  await page.route('**/api/plan/planlama-calismasi/canli-farki?*', async (r) => {
    if (s.alindi) await bekle(a.farkMs ?? 0);
    await json(r, {
      planSurumu: s.surum, ayni: false, yayinda: false, guncel: true, tasinan: 2, tezgah: 1, sira: 0, yeni: 0, eksik: 0, yazilamaz: YAZILAMAZ, isler: s.alindi ? [] : isler,
      gonderme: { calismaSurumu: s.alindi ? 2 : 1, taslakSurumu: s.alindi ? null : 5, komut: s.alindi ? 0 : 2, bozuk: [], secim: false },
    }).catch(() => undefined);
  });
  await page.route('**/api/plan/planlama-calismasi/gonderme-onizlemesi', (r) => json(r, {
    kapali: ['ayar', 'tatil', 'personel'], kilitYetkisi: true, oneri: null, oneriNedeni: null, ihlaller: [],
    saatFarki: { isler: [{ emirNo: no(4), opNo: 10, k: null, kokpit: { baslangic: iso(31), bitis: iso(35) }, canli: { baslangic: iso(36), bitis: iso(40) } }], emirler: [] },
  }));
  await page.route('**/api/plan/planlama-calismasi/canliya-al', async (r) => {
    s.istekler.push(r.request().postDataJSON() as Record<string, unknown>);
    if (a.kopar !== undefined) { if (a.kopar === 'yazildi') s.surum = 4; return r.abort('connectionreset'); }
    await bekle(a.almaMs ?? 0);
    s.alindi = true; s.surum = 4;
    return json(r, { taslak: { id: 9, surum: 1 }, yazilan: 24, atlanan: 2, yazilamaz: YAZILAMAZ, senaryolar: sen() });
  });
  return s;
}
async function kokpitAc(page: Page, ac: (yol: string) => Promise<void>, yol = '/plan'): Promise<{ kapi: Locator; pencere: Locator }> {
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac(yol);
  const kokpit = page.locator('.tc-pyq'), kapi = kokpit.locator('[data-yayin-kapisi] > button').first();
  await expect(kapi).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  await expect(karsilama).toHaveCount(0);
  return { kapi, pencere: kokpit.getByRole('region', { name: 'Canlıya alma', exact: true }) };
}

for (const buyuk of [false, true]) {
  test(`Kokpit 5518: kontrol, alınıyor, alındı; alma öncesi liste sonuçta hiç çizilmez, sonuç bir kez yazar; taşma yok${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac, ag }, bilgi) => {
    if (buyuk) await yazi130(page);
    const s = await sunucu(page, { almaMs: 1500, farkMs: 3000 });
    const { pencere } = await kokpitAc(page, ac, '/plan?sayfa=onay');
    const resim = (ad: string) => page.screenshot({ path: `/tmp/tmiv2-ekran/5518-canli-${ad}-${bilgi.project.name}${buyuk ? '-130' : ''}.png` });
    const canliyaAl = pencere.getByRole('button', { name: 'Canlıya al', exact: true });
    await expect(canliyaAl).toBeEnabled();
    await expect(pencere.getByRole('heading', { name: `${String(DEGISEN.length)} iş değişiyor` })).toBeVisible();
    await expect(pencere.getByText('Geciken sipariş 4 → 1')).toBeVisible();
    // Bakılacaklar ve taşınanlar tıklamadan görünür; "|" hiçbir yazıda yoktur.
    const bak = pencere.getByRole('region', { name: 'Bakmanız gerekenler' });
    await expect(bak.getByRole('listitem')).toHaveCount(3);
    await expect(bak).toContainText(`${no(5)} OP 10 yerleşmedi`);
    await expect(bak).toContainText('1 iş onu bekliyor');
    await expect(bak).toContainText(`${no(6)} OP 10, 20 çıkmayacak`);
    await expect(pencere.getByRole('region', { name: 'Taşıdıklarınız' }).getByRole('listitem')).toHaveCount(2);
    await expect(pencere.getByRole('region', { name: 'Yeni geciken emirler' })).toContainText(no(1));
    await expect(pencere.getByRole('button', { name: '3 kısıt kapalı' })).toBeVisible();
    await expect(pencere.getByRole('button', { name: '1 iş canlıda ayrı saatte' })).toBeVisible();
    expect(await pencere.textContent()).not.toContain('|');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await resim('kontrol');
    await pencere.getByRole('button', { name: `${String(DEGISEN.length - 2)} iş daha geç başlıyor` }).click();
    await expect(pencere.getByRole('region', { name: 'Daha geç başlayan' })).toBeVisible();
    // Kısa süreli de olsa görünen her yazı toplanır.
    await page.evaluate(() => {
      const g = window as unknown as { gorulen: string[] };
      g.gorulen = [];
      const bak5518 = () => { const x = document.querySelector<HTMLElement>('.tc-pyq .ypn'); if (x !== null && g.gorulen.at(-1) !== x.innerText) g.gorulen.push(x.innerText); requestAnimationFrame(bak5518); };
      bak5518();
    });
    await canliyaAl.click();
    await expect(pencere.getByText(`${String(DEGISEN.length)} iş atölyeye yazılıyor`)).toBeVisible();
    await resim('aliniyor');
    await expect(pencere.getByText('Plan canlıda')).toBeVisible();
    await resim('alindi');
    // Fark 3 sn sonra okunur; pencere sonuçta kalır.
    await page.waitForTimeout(3_800);
    await expect(pencere.getByText(new RegExp(`^${String(DEGISEN.filter((x) => !YAZILAMAZ.includes(x.anahtar)).length)} iş değişti · atölyede toplam 24 iş · Sürüm 4 · 07:0\\d$`))).toBeVisible();
    await expect(pencere.getByRole('region', { name: 'Çıkmayanlar' }).getByRole('listitem')).toHaveCount(2);
    const gorulen = await page.evaluate(() => (window as unknown as { gorulen: string[] }).gorulen);
    const ilk = gorulen.findIndex((x) => x.includes('Plan canlıda'));
    expect(ilk).toBeGreaterThan(0);
    expect(gorulen.slice(ilk).filter((x) => /iş değişiyor|Kontrol ediliyor|yenileniyor|eski olabilir|Taşıdığınız/.test(x))).toEqual([]);
    await expect(page.getByText(/Plan canlıda/)).toHaveCount(1);
    expect(s.istekler).toHaveLength(1);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await pencere.getByRole('button', { name: 'Tamam' }).click();
    await expect(pencere).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
  });
}

test('Kokpit 5518: çift tıklama ve basılı Enter planı canlıya almaz; alınırken Esc, kapat ve kapı pencereyi kapatmaz, tek istek gider', async ({ page, ac, ag }) => {
  const s = await sunucu(page, { almaMs: 1500 });
  const { kapi, pencere } = await kokpitAc(page, ac);
  await kapi.dblclick();
  if (await pencere.count() === 0) await kapi.click();
  await expect(pencere).toBeVisible();
  const canliyaAl = pencere.getByRole('button', { name: 'Canlıya al', exact: true });
  await expect(canliyaAl).toBeEnabled();
  await canliyaAl.evaluate((d) => { d.focus(); });
  await canliyaAl.evaluate((d) => { d.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true })); });
  expect(s.istekler).toHaveLength(0);
  await canliyaAl.dblclick();
  await expect(pencere.getByText(/atölyeye yazılıyor/)).toBeVisible();
  await expect(kapi).toBeDisabled();
  await expect(pencere.getByRole('button', { name: 'Kapat' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(pencere.getByText(/atölyeye yazılıyor/)).toBeVisible();
  await expect(pencere.getByText('Plan canlıda')).toBeVisible();
  expect(s.istekler).toHaveLength(1);
  expect(ag.hatalar).toEqual([]);
});

for (const [durum, metin] of [['yazildi', 'canlı plan artık sürüm 4'], ['yazilmadi', 'Canlı plan hâlâ sürüm 3']] as const) {
  test(`Kokpit 5518: cevap gelmezse "alınamadı" denmez, canlı sürüm okunur (${durum})`, async ({ page, ac }) => {
    await sunucu(page, { kopar: durum });
    const { pencere } = await kokpitAc(page, ac, '/plan?sayfa=onay');
    await pencere.getByRole('button', { name: 'Canlıya al', exact: true }).click();
    const uyari = pencere.getByRole('alert').filter({ hasText: 'Sunucudan cevap gelmedi' });
    await expect(uyari).toContainText(metin, { timeout: 20_000 });
    await expect(pencere).not.toContainText('alınamadı');
    await expect(pencere.getByRole('button', { name: 'Kapat' })).toBeEnabled();
    // Basılan düğme kapanıp açılırken odak sayfaya düşmez; klavye ret satırından sürer.
    await expect(uyari).toBeFocused();
  });
}

test('Kokpit 5518: 500 değişen işte pencere hızlı açılır, uzun gruplar 8 satırla gelir', async ({ page, ac }) => {
  await sunucu(page, { ekIs: 500 });
  const { kapi, pencere } = await kokpitAc(page, ac);
  await expect(kapi).toContainText(String(500 + DEGISEN.length));
  const once = Date.now();
  await kapi.click();
  await expect(pencere.getByRole('heading', { name: `${String(500 + DEGISEN.length)} iş değişiyor` })).toBeVisible();
  expect(Date.now() - once).toBeLessThan(2_000);
  await pencere.getByText(`Sizin taşımadığınız ${String(498 + DEGISEN.length)} iş`).click();
  const grup = pencere.getByRole('region', { name: 'Daha geç başlayan' });
  await expect(grup.getByRole('listitem')).toHaveCount(8);
});

// Şerit yerine otururken basılırsa Playwright düğmeyi ekranın altına kaydırıp yeniden dener; orada "Özeti aç" çubuğu üstüne gelir, basış boşa gider.
async function listeyeDon(geri: Locator): Promise<void> {
  await expect(geri).toBeInViewport();
  let once = -1;
  await expect.poll(async () => { const y = (await geri.boundingBox())?.y ?? -1, durdu = y === once; once = y; return durdu; }, { intervals: [500] }).toBe(true);
  await geri.click();
}

test('Kokpit 5518: "Planda göster" Tablo ve Kanban\'da da işi ekrana getirir; dar ekranda özet pencerenin düğmelerini örtmez', async ({ page, ac }, bilgi) => {
  test.setTimeout(90_000);
  await sunucu(page);
  await page.route('**/api/plan/planlama-kaynagi', async (r) => {
    const y = await r.fetch(), v = await y.json() as Record<string, unknown>;
    const emirler = v['emirler'] as Record<string, unknown>;
    const orders = Array.from({ length: EMIR }, (_, i) => ({
      id: `S${String(i)}`, kayitNo: i + 1, no: no(i), itemId: '1', qty: 6, start: null, due: null, priority: 3, note: null, rev: null, parcaRev: null, parcaRevId: null, status: 'serbest', created: 0, doneAt: null,
      tur: 'seri', parentId: null, kol: null, birlestigiId: null, surum: 1,
    }));
    return r.fulfill({ response: y, json: { ...v, emirler: { ...emirler, orders }, siparisBaglari: Object.fromEntries(Array.from({ length: EMIR }, (_, i) => [`S${String(i)}`, { siparis: String(900 + i), no: `ORN-SP-${String(900 + i)}`, musteri: null, kalem: 1 }])) } });
  });
  const { kapi, pencere } = await kokpitAc(page, ac);
  const kokpit = page.locator('.tc-pyq'), geri = page.getByRole('button', { name: 'Listeye dön' }), isaretli = kokpit.locator('[data-gosterilen]');
  for (const [bakis, yazi] of [['emir', String(100 + 11)], ['siparis', 'SP-911']] as const) for (const kip of ['tablo', 'kanban']) {
    await kokpit.locator(`[data-kg-bakis="${bakis}"]`).click();
    await kokpit.locator(`[data-kg-kip="${kip}"]`).click();
    await kapi.click();
    await pencere.locator('summary').filter({ hasText: 'Sizin taşımadığınız' }).click();
    await pencere.getByRole('button', { name: /tane daha/ }).first().click();
    await pencere.locator('.ypn-liste').getByRole('button').filter({ hasText: `${no(11)} OP 10` }).click();
    await expect(isaretli).toHaveCount(1);
    await expect(isaretli).toContainText(yazi);
    // Satır genişse yatayda taşar; numarasının durduğu yer başka bir şeyin altında değildir. Telefonda uzun kartın bir bölümü görünür.
    if (bilgi.project.name === 'g360') await expect(isaretli).toBeInViewport({ ratio: 0.3 });
    else await expect.poll(() => isaretli.evaluate((x, aranan) => {
      const yer = [...x.querySelectorAll('b, button, span')].find((y) => y.textContent?.includes(aranan) === true && y.getBoundingClientRect().width > 0) ?? x, k = yer.getBoundingClientRect();
      return x.contains(document.elementFromPoint(k.left + Math.min(k.width / 2, 20), k.top + Math.min(k.height / 2, 12)));
    }, yazi)).toBe(true);
    await expect(geri).toBeInViewport();
    if (kip === 'tablo') await page.screenshot({ path: `/tmp/tmiv2-ekran/5518-goster-${bakis}-${bilgi.project.name}.png` });
    await listeyeDon(geri);
    await expect(isaretli).toHaveCount(0);
    await pencere.getByRole('button', { name: 'Kapat' }).click();
  }
  if (bilgi.project.name === 'g360') return;
  await kokpit.locator('[data-kg-kip="gantt"]').click();
  await kapi.click();
  await pencere.getByRole('region', { name: 'Taşıdıklarınız' }).getByRole('button').first().click();
  const ozet = kokpit.locator('[data-ozet-kart]');
  await expect(ozet).toBeAttached();
  await listeyeDon(geri);
  // Dar ekranda kapalı özet başlığı pencere açıkken satırları örtmez; pencere kapanınca döner: numara tek satır, rozet ve düğme taşmaz.
  if (bilgi.project.name === 'g768') await expect(ozet).toBeHidden();
  const canliyaAl = pencere.getByRole('button', { name: 'Canlıya al', exact: true });
  await expect(canliyaAl).toBeEnabled();
  await canliyaAl.click({ trial: true });
  await page.screenshot({ path: `/tmp/tmiv2-ekran/5518-goster-don-${bilgi.project.name}.png` });
  if (bilgi.project.name !== 'g768') return;
  await pencere.getByRole('button', { name: 'Kapat' }).click();
  await kokpit.locator('[data-kg-bakis="emir"]').click();
  await expect(ozet).toHaveAttribute('data-daralt', '');
  await expect(ozet).toBeVisible();
  const olcek = () => ozet.locator('header').evaluate((b) => {
    const ad = b.querySelector('b') as HTMLElement, satir = Number.parseFloat(getComputedStyle(ad).lineHeight) || Number.parseFloat(getComputedStyle(ad).fontSize) * 1.6;
    return { adSatiri: Math.round(ad.getBoundingClientRect().height / satir), kesik: ad.scrollWidth > ad.clientWidth, tasan: [...b.children].slice(1).filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => x.textContent) };
  });
  expect(await olcek()).toEqual({ adSatiri: 1, kesik: false, tasan: [] });
  await page.screenshot({ path: '/tmp/tmiv2-ekran/5518-ozet-basligi.png' });
  // Açık özet de aynı düzendedir ve pencere açılınca onun üstünde kalmaz.
  await ozet.getByRole('button', { name: 'Özeti aç' }).click();
  await expect(ozet).not.toHaveAttribute('data-daralt');
  expect(await olcek()).toEqual({ adSatiri: 1, kesik: false, tasan: [] });
  await page.screenshot({ path: '/tmp/tmiv2-ekran/5518-ozet-acik.png' });
  await kapi.click();
  await expect(pencere).toBeVisible();
  await expect(ozet).toBeHidden();
  await pencere.getByRole('button', { name: 'Kapat' }).click();
  await expect(ozet).toBeVisible();
});

test('Kokpit 5518: satıra basınca iş tahtada seçilir ve listeye dönülür; Geçmiş ve Geri yazılan notu silmez', async ({ page, ac }) => {
  await sunucu(page);
  const { pencere } = await kokpitAc(page, ac, '/plan?sayfa=onay');
  await pencere.getByRole('region', { name: 'Taşıdıklarınız' }).getByRole('button').first().click();
  const geri = page.getByRole('button', { name: 'Listeye dön' });
  await expect(geri).toBeInViewport();
  await listeyeDon(geri);
  await expect(pencere).toBeInViewport();
  await pencere.locator('summary').filter({ hasText: /^Ayrıntı$/ }).last().click();
  await pencere.getByRole('button', { name: 'Not ekle' }).click();
  await pencere.getByRole('textbox', { name: /^Not/ }).fill('Deneme notu');
  await pencere.getByRole('button', { name: 'Geçmiş' }).click();
  await expect(pencere.getByRole('heading', { name: 'Geçmiş' })).toBeVisible();
  await expect(pencere.getByRole('textbox')).toHaveCount(0);
  await pencere.getByRole('button', { name: 'Geri', exact: true }).click();
  await expect(pencere.getByRole('textbox', { name: /^Not/ })).toHaveValue('Deneme notu');
});
