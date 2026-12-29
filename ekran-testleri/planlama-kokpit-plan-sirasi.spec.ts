import type { Page, Route } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';
import { durumCevabi, type DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { bakisSec, digerMenusu, kipSec } from './kokpit-gorunum.ts';

// Kart 4211: Kokpit Emirler görünümünde Plan sırası listesi. Emirler sıra numarasıyla gelir (4361: sipariş satırı yok, sipariş bir sütun); ↑ ↓ (telefonda),
// tutamakta ok tuşu ve sürükle-bırak (geniş ekranda) elle sıra komutunu hemen taslağa yazar ve planı dizer; sonucunu alttaki şerit yazar.
// Çalışma, kaynak ve taslak ağ katmanında uydurmadır (page.route, ORN- veri); veritabanına yazılmaz. Sayfa hiçbir adımda yatay taşmaz.
test.use({ hesap: 'ornek.yonetici' });

type Is = { job: string; m: string; S: number; C: number };
type Komut = { tur: string } & Record<string, unknown>;
// S1 ve S2 aynı siparişin iki kalemi; S3 tek başına; S4 plana alınmamıştır.
const ILK: Record<string, Is> = {
  'S1.a1': { job: 'S1', m: 'M1', S: 8, C: 16 }, 'S2.a1': { job: 'S2', m: 'M2', S: 10, C: 18 }, 'S3.a1': { job: 'S3', m: 'M1', S: 16, C: 22 },
};
const calisma = (ops: Record<string, Is>, w: Record<string, unknown>, s1Termin = '2026-10-21 17:00') => ({
  surum: 2, dataVer: 3, w: { dondurma: 4, ...w }, locks: {}, down: [], ekMesai: [],
  D: {
    meta: { baslangic: '2026-10-19' },
    siparisler: [
      { id: 'S1', urun: 'U1', adet: 8, termin: s1Termin }, { id: 'S2', urun: 'U1', adet: 8, termin: '2026-10-21 17:00' },
      { id: 'S3', urun: 'U1', adet: 6, termin: '2026-10-20 12:00' }, { id: 'S4', urun: 'U1', adet: 4, termin: '2026-10-28 17:00' },
    ],
    urunler: [{ id: 'U1', ad: 'ORN-Deneme burc', rota: [{ k: 'a1', ad: 'Torna', tezgahlar: [{ id: 'M1', cevrim: 60 }, { id: 'M2', cevrim: 60 }] }] }],
    tezgahlar: [{ id: 'M1', kod: 'ORN-T1', ad: 'Deneme torna 1' }, { id: 'M2', kod: 'ORN-T2', ad: 'Deneme torna 2' }],
    vardiyalar: [{ id: '1', bas: '08:00', bit: '16:00', molalar: [] }, { id: '2', bas: '16:00', bit: '00:00', molalar: [] }],
    calismaGunleri: { pzt: ['1', '2'], sal: ['1', '2'], car: ['1', '2'], per: ['1', '2'], cum: ['1', '2'], cmt: ['1'], paz: [] },
  },
  plan: { dataVer: 3, ops, warn: [], ozet: { wT: 0, T: 0, late: 0 }, J: { S1: { C: 16, T: 0 }, S2: { C: 18, T: 0 }, S3: { C: 22, T: 0 } } },
});
const json = (r: Route, v: unknown) => r.fulfill({ json: v });
const EMIRLER = [['S1', 'ORN-EM-101'], ['S2', 'ORN-EM-102'], ['S3', 'ORN-EM-103'], ['S4', 'ORN-EM-104']] as const;
// s3Siparisi: S3 kendi siparişinin emridir (Siparişler bakışı siparişsiz emri göstermez).
const kaynak = (s3Siparisi = false): DurumCevabi => {
  const a = { siparis: '901', no: 'ORN-SP-101', musteri: 'ORN-Musteri A' };
  return durumCevabi.parse({
    items: [], units: [], opdefs: [], wcs: [], stations: [], machines: [], people: [], routes: {}, routeRevs: [], fasonFirms: [],
    cal: { shifts: [{ id: '1', name: 'Örnek Gündüz', start: '08:00', end: '16:00', breaks: [], netDakika: 480 }], holidays: [] },
    emirler: {
      orders: EMIRLER.map(([id, no], i) => ({
        id, kayitNo: i + 1, no, itemId: '1', qty: 1, start: null, due: null, priority: 3, note: null, rev: null,
        parcaRev: null, parcaRevId: null, status: 'serbest', created: 0, doneAt: null, tur: 'seri', parentId: null, kol: null, birlestigiId: null, surum: 1,
      })),
      opStatus: {}, opProg: {}, opYer: {},
    },
    adimAdetleri: {}, maliyet: { yazabilir: true, malzeme: {}, istasyon: {}, kisi: {} }, statuses: [], moves: [], malzemeKesildi: false,
    calisanAdimlar: [], settings: { rule: 'oncelik', dir: 'ileri', buffer: 2, freezeDays: 2, peopleLimit: false, planDrafts: false },
    planCanli: { planSurumu: 1, sonCanliyaAlma: null, kuyruklar: [], planlanacak: [], adetler: {}, yersizBolmeler: [] },
    siparisBaglari: { S1: { ...a, kalem: 1 }, S2: { ...a, kalem: 2 }, ...(s3Siparisi ? { S3: { siparis: '902', no: 'ORN-SP-102', musteri: 'ORN-Musteri B', kalem: 1 } } : {}) },
  });
};

// Taslak uydurmadır: sira komutu w.sira'ya yazar; dizme sıradakileri plan başına çeker (S3 elle önde ise S1 ve S2'den önce başlar).
async function sunucu(page: Page, s1Termin?: string, s3Siparisi = false) {
  const s = { komutlar: [] as Komut[], satirlar: [] as { komut: Komut; ne: string; t: number; hata: null }[], surum: 0, dizme: 0 };
  const sira = (): string[] | null => {
    let l: string[] | null = null;
    for (const { komut: k } of s.satirlar) if (k.tur === 'sira') l = (k['sira'] as string[]).length === 0 ? null : k['sira'] as string[];
    return l;
  };
  // 4288: taşıma komutu adımı komuttaki tezgâha koyar (saat aynı kalır).
  const tasinmis = (o: Record<string, Is>): Record<string, Is> => {
    const y = { ...o };
    for (const { komut: k } of s.satirlar) if (k.tur === 'tasi' && y[k['isId'] as string]) y[k['isId'] as string] = { ...y[k['isId'] as string]!, m: k['tezgah'] as string };
    return y;
  };
  // 4818: istasyon sırası w.istSira'ya yazar; saatler ancak dizince (etki hesabı ve Uygula) değişir: S3 öndeyse M1'de S1'den önce başlar.
  const istSira = (): Record<string, string[]> => {
    let y: Record<string, string[]> = {};
    for (const { komut: k } of s.satirlar) {
      if (k.tur === 'istasyon-sira') y = { ...Object.fromEntries(Object.entries(y).map(([m, l]) => [m, l.filter((x) => x !== k['isId'])])), [k['tezgah'] as string]: k['sira'] as string[] };
      if (k.tur === 'istasyon-sira-kaldir') y = Object.fromEntries(Object.entries(y).filter(([m]) => !(k['tezgahlar'] as string[]).includes(m)));
    }
    return y;
  };
  // 5388: çıkarılan emir w.cikarilan'a yazılır, planda yeri kalmaz; yeniden planlanınca işaret kalkar.
  const cikarilan = (): Record<string, string> => {
    const y = new Set<string>();
    for (const { komut: k } of s.satirlar) {
      if (k.tur === 'plandan-cikar') for (const e of k['emirler'] as string[]) y.add(e);
      if (k.tur === 'yeniden-planla') for (const e of k['isler'] as string[]) y.delete(e);
    }
    return Object.fromEntries([...y].map((e) => [e, 'disarida']));
  };
  const ops = (dizili?: boolean): Record<string, Is> => Object.fromEntries(Object.entries(yerler(dizili)).filter(([, o]) => !(o.job in cikarilan())));
  const yerler = (dizili = s.dizme > 0): Record<string, Is> => {
    const l = sira();
    if (dizili && istSira()['M1']?.[0] === 'S3.a1') return { ...ILK, 'S3.a1': { job: 'S3', m: 'M1', S: 8, C: 14 }, 'S1.a1': { job: 'S1', m: 'M1', S: 14, C: 22 } };
    if (l?.[0] !== 'S3') return tasinmis(ILK);
    return tasinmis({ 'S3.a1': { job: 'S3', m: 'M1', S: 8, C: 14 }, 'S1.a1': { job: 'S1', m: 'M1', S: 14, C: 22 }, 'S2.a1': { job: 'S2', m: 'M2', S: 10, C: 18 } });
  };
  const gorunum = (dizili?: boolean) => calisma(ops(dizili), { ...(sira() === null ? {} : { sira: sira() }), ...(Object.keys(istSira()).length === 0 ? {} : { istSira: istSira() }), ...(Object.keys(cikarilan()).length === 0 ? {} : { cikarilan: cikarilan() }) }, s1Termin);
  // Elle sıra planı dizilene kadar eskitir: ardından dizme istenir.
  const bekler = () => ['sira', 'istasyon-sira', 'istasyon-sira-kaldir'].includes(s.satirlar.at(-1)?.komut.tur ?? '');
  const cevap = () => (s.satirlar.length === 0 ? { taslak: null, calisma: gorunum(), surum: 1 } : { taslak: { surum: s.surum, tabanSurum: 1, satirlar: s.satirlar }, calisma: { ...gorunum(), ...(bekler() ? { dataVer: 4 } : {}) }, surum: 1 });
  await page.route('**/api/plan/planlama-kaynagi', (r) => json(r, kaynak(s3Siparisi)));
  await page.route('**/api/plan/planlama-calismasi/duzenleyen', (r) => json(r, { kisiId: null, kisi: null, zaman: null, surum: null }));
  await page.route('**/api/plan/planlama-calismasi/gonderme-onizlemesi', (r) => json(r, { kapali: [], kilitYetkisi: true, oneri: null, oneriNedeni: null, ihlaller: [] }));
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: calisma(ILK, {}, s1Termin), surum: 1 }));
  await page.route('**/api/plan/taslagim', (r) => json(r, cevap()));
  await page.route('**/api/plan/taslagim/komut', (r) => {
    const k = (r.request().postDataJSON() as { komut: Komut }).komut;
    s.komutlar.push(k); s.satirlar.push({ komut: k, ne: k.tur === 'sira' ? 'Plan sırası değişti' : k.tur, t: 0, hata: null }); s.surum += 1;
    return json(r, cevap());
  });
  await page.route('**/api/plan/taslagim/geri-al', (r) => { s.satirlar.pop(); s.surum += 1; return json(r, cevap()); });
  // Taşıma önizlemesi yoksa Kokpit taşımayı doğrudan taslağa yazar (önizleme ayrı testte).
  await page.route('**/api/plan/planlama-calismasi/is-tasi-onizlemesi*', (r) => json(r, null));
  await page.route('**/api/plan/taslagim/diz', (r) => { s.dizme += 1; s.satirlar.push({ komut: { tur: 'diz', isler: ['*'] }, ne: 'Plan yeniden dizildi', t: 0, hata: null }); s.surum += 1; return json(r, cevap()); });
  await page.route('**/api/plan/taslagim/degerlendirme', (r) => json(r, { is: '00000000-0000-4000-8000-000000004211' }));
  await page.route('**/api/plan/planlama-degerlendirmesi/*', (r) => json(r, {
    durum: 'bitti', cevap: { calismaSurumu: 1, dataVer: 3, baslangic: '2026-10-19', simdi: 7, maliyetGorunur: false, sonuc: { tur: 'plan-uygula', plan: gorunum(true).plan } },
  }));
  return s;
}

for (const buyukYazi of [false, true]) {
  test(`Kokpit 4211: Plan sırası listesi; ↑ ↓, ok tuşu ve sürükle-bırak elle sırayı hemen yazar, sonucunu şerit söyler${buyukYazi ? ' (büyük yazı)' : ''}; yatay taşma yok`, async ({ page, ac, ag }, bilgi) => {
    const proje = bilgi.project.name;
    if (buyukYazi && proje !== 'g360') return;
    test.setTimeout(90_000);
    if (buyukYazi) await page.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = ':root{--yazi-xs:15.6px;--yazi-s:18.2px;--yazi-m:20.8px;--yazi-l:23.4px}'; document.head.append(st); }); });
    // 4233 D2: liste varsayılan katlıdır; bu test açık listeyi ölçer (kişinin "açık" seçimi kurulur).
    await page.addInitScript(() => { try { if (localStorage.getItem('coremes.kokpit-plan-sirasi') === null) localStorage.setItem('coremes.kokpit-plan-sirasi', 'acik'); } catch { /* yok */ } });
    const s = await sunucu(page);
    await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
    await ac('/plan/kokpit');
    const kokpit = page.locator('.tc-pyq');
    await expect(kokpit).toBeVisible({ timeout: 20_000 });
    const karsilama = page.getByRole('button', { name: 'Başlayalım' });
    if (await karsilama.isVisible()) await karsilama.click();
    const ad = `${proje}${buyukYazi ? '-yazi130' : ''}`;
    const cek = async (adim: string) => { await page.waitForTimeout(500); await page.screenshot({ path: `/tmp/tmiv2-ekran/4211-${adim}-${ad}.png`, fullPage: adim === '1-liste' }); };
    const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };

    await bakisSec(kokpit, 'Emirler');
    await kipSec(kokpit, 'Tablo');
    const liste = kokpit.getByRole('region', { name: 'Plan sırası' });
    await expect(liste).toBeVisible();
    // Siparişin iki emri art arda (4361: sipariş satırı yok), tek başına emir, plansız emir; plansız emrin sırası yoktur.
    const satirlar = liste.locator('[data-ps-satir]');
    await expect(satirlar).toHaveCount(4);
    await expect(liste.locator('[data-ps-satir="e:S1"] .tc-pyq-ps-no')).toHaveText('1.1');
    await expect(liste.locator('[data-ps-satir="e:S2"] .tc-pyq-ps-no')).toHaveText('1.2');
    await expect(liste.locator('[data-ps-satir="k:S3"] .tc-pyq-ps-no')).toHaveText('2');
    await expect(liste.locator('[data-ps-satir="k:S4"] .tc-pyq-ps-no')).toHaveText('—');
    // Yön seçimi her satırdadır.
    await expect(liste.getByRole('combobox', { name: 'ORN-EM-101 yönü' })).toBeVisible();
    await liste.scrollIntoViewIfNeeded();
    await tasma();
    await cek('1-liste');

    // Arayüz 4211 D1-D3: seçim kutusunun basılan alanı dokunma ölçüsünde; seçim çubuğu liste kayarken görünür kalır; menüler ekrandan taşmaz.
    const kutu = liste.getByRole('checkbox', { name: 'ORN-EM-104 seç' });
    const kutuYeri = (await kutu.locator('xpath=..').boundingBox())!;
    expect(Math.min(kutuYeri.width, kutuYeri.height)).toBeGreaterThanOrEqual(44);
    await kutu.click();
    const cubuk = liste.getByRole('toolbar', { name: 'Seçilenler' });
    await expect(cubuk).toContainText('1 emir seçili');
    const ekran = page.viewportSize()!;
    await kutu.scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(200);
    const cb = (await cubuk.boundingBox())!;
    expect(cb.y).toBeGreaterThanOrEqual(0);
    expect(cb.y + cb.height).toBeLessThanOrEqual(ekran.height);
    for (const ad of ['Yön', 'Yerleştir']) {
      await cubuk.getByRole('button', { name: ad }).click();
      const menu = cubuk.getByRole('menu').first();
      await expect(menu).toBeVisible();
      const mb = (await menu.boundingBox())!;
      expect(mb.x).toBeGreaterThanOrEqual(0);
      expect(mb.x + mb.width).toBeLessThanOrEqual(ekran.width);
      if (ad === 'Yön') await cek('1b-yon-menusu');
      await cubuk.getByRole('button', { name: ad }).click();
    }
    await tasma();
    await cubuk.getByRole('button', { name: 'Seçimi bırak' }).click();
    await expect(cubuk).toHaveCount(0);
    await page.mouse.wheel(0, -400);
    await page.waitForTimeout(200);

    const s3 = liste.locator('[data-ps-satir="k:S3"]');
    if (proje === 'g360') {
      // Telefonda tutamak yerine ↑ ↓ vardır; dokunma hedefi en az 44 px.
      const yukari = s3.getByRole('button', { name: 'ORN-EM-103 bir sıra yukarı' });
      await expect(yukari).toBeVisible();
      expect((await yukari.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await yukari.click();
    } else if (proje === 'g768') {
      // Tutamakta yukarı ok bir sıra öne alır.
      await s3.getByRole('button', { name: 'ORN-EM-103 sırasını değiştir (yukarı ve aşağı ok)' }).press('ArrowUp');
    } else {
      // Sürükle-bırak: tutamak siparişin ilk emir satırının üst yarısına bırakılır (4361: başka siparişin satırı bütün siparişi taşır).
      const tut = s3.getByRole('button', { name: 'ORN-EM-103 sırasını değiştir (yukarı ve aşağı ok)' });
      // 4662: tam genişlikte tablo kendi kutusunda kayar; ilk satırın üst kenarı yapışkan başlığın altında kalmasın diye kutu başa alınır.
      await liste.evaluate((l) => { for (const e of [l, ...l.querySelectorAll<HTMLElement>('*')]) if (e.scrollTop > 0) e.scrollTop = 0; });
      await tut.dragTo(liste.locator('[data-ps-satir="e:S1"]'), { targetPosition: { x: 40, y: 4 } });
    }
    // Komut hemen yazılır (yalnız hedefe kadarki önek elle sıraya girer), plan dizilir, onay sorulmaz.
    await expect.poll(() => s.komutlar).toEqual([{ tur: 'sira', sira: ['S3', 'S1', 'S2'], isler: ['S1', 'S2', 'S3'] }]);
    const serit = liste.locator('[data-tasima="sonuc"]');
    await expect(serit).toContainText('ORN-EM-103 yeni yerinde.');
    await expect(liste.getByRole('button', { name: 'Uygula' })).toHaveCount(0);
    expect(s.dizme).toBe(1);
    // Arayüz 4211 D4: şeridin düğmeleri dokunma ölçüsünde.
    for (const ad of ['Geri al', 'Tamam']) expect((await serit.getByRole('button', { name: ad }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await tasma();
    await cek('2-serit');
    await expect(liste.locator('[data-ps-satir="k:S3"] .tc-pyq-ps-no')).toHaveText('1');
    await expect(liste.locator('[data-ps-satir="k:S3"] .tc-pyq-ps-elle')).toBeVisible();
    await expect(liste.locator('[data-ps-satir="e:S1"] .tc-pyq-ps-no')).toHaveText(/^2\.\d$/);
    await tasma();
    await cek('3-uygulandi');
    expect(ag.hatalar).toEqual([]);
  });
}

// 4288: emir satırı açılınca adımları görünür; adımın makinesi seçilince taşıma taslağa yazılır, Geri al eski makineye döndürür.
test('Kokpit 4288: Plan sırasında adımın makinesi seçilir, taslağa yazılır; Geri al eski makineye döner; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const proje = bilgi.project.name;
  test.setTimeout(90_000);
  await page.addInitScript(() => { try { localStorage.setItem('coremes.kokpit-plan-sirasi', 'acik'); } catch { /* yok */ } });
  const s = await sunucu(page);
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  await bakisSec(kokpit, 'Emirler');
  await kipSec(kokpit, 'Tablo');
  const liste = kokpit.getByRole('region', { name: 'Plan sırası' });
  await liste.locator('[data-ps-satir="k:S3"] .tc-tablo-ac-dugme').click();
  const makine = liste.getByRole('table', { name: 'ORN-EM-103 adımları' }).getByRole('combobox', { name: '1. adım makine' });
  await expect(makine).toHaveValue('M1');
  await expect(liste.getByRole('combobox', { name: '1. adım kaç parça' })).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4288-1-adimlar-${proje}.png` });
  await makine.selectOption('M2');
  await expect.poll(() => s.komutlar.map((k) => [k.tur, k['isId'], k['tezgah']])).toEqual([['tasi', 'S3.a1', 'M2']]);
  await expect(kokpit.locator('[data-yayin-kapisi] > button').first()).toHaveClass(/tc-dugme-birincil/);
  await expect(makine).toHaveValue('M2');
  await kokpit.getByRole('button', { name: /^Geri al/ }).first().click();
  await expect(makine).toHaveValue('M1');
  expect(ag.hatalar).toEqual([]);
});


// 4361 (karar a), 4385 a: sütun sırası Sıra ve emir, Malzeme, Adet, Termin, Durum, Plan bitiş ...; satırda sıradaki adımın makinesi seçilir (taslağa yazılır);
// telefonda kart başlığı emir no. Üç genişlikte yatay taşma yok.
test('Kokpit 4361: Plan sırası sütunları, Sipariş sütunu ve satırda makine seçimi; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const proje = bilgi.project.name;
  test.setTimeout(90_000);
  await page.addInitScript(() => { try { localStorage.setItem('coremes.kokpit-plan-sirasi', 'acik'); } catch { /* yok */ } });
  const s = await sunucu(page);
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  await bakisSec(kokpit, 'Emirler');
  await kipSec(kokpit, 'Tablo');
  const liste = kokpit.getByRole('region', { name: 'Plan sırası' });
  const s1 = liste.locator('[data-ps-satir="e:S1"]');
  await expect(s1).toContainText('ORN-SP-101');
  if (proje === 'g360') {
    // Telefonda kayıt kartı: başlık emir no, Yön onun altında.
    const no = (await s1.locator('.tc-pyq-ps-emir').boundingBox())!, yon = (await s1.getByRole('combobox', { name: 'ORN-EM-101 yönü' }).boundingBox())!;
    expect(no.y).toBeLessThan(yon.y);
  } else {
    const basliklar = (await liste.locator('thead th').allTextContents()).map((x) => x.trim()).filter((x) => x !== '' && x !== 'Ayrıntı');
    expect(basliklar.slice(0, 5)).toEqual(['Sıra ve emir', 'Malzeme', 'Adet', 'Termin', 'Durum']);
    if (proje === 'g1280') {
      // 4385: ne zaman ve gecikme kaydırmadan okunur; Durum başlığı tablonun görünen alanında biter.
      const kap = (await liste.locator('.tc-tablo-kap').first().boundingBox())!, durum = (await liste.locator('thead th', { hasText: /^Durum/ }).boundingBox())!;
      expect(durum.x + durum.width).toBeLessThanOrEqual(kap.x + kap.width);
    }
  }
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4361-1-liste-${proje}.png` });
  const makine = liste.locator('[data-ps-satir="k:S3"]').getByRole('combobox', { name: '1. adım makine' });
  await expect(makine).toHaveValue('M1');
  await makine.selectOption('M2');
  await expect.poll(() => s.komutlar.map((k) => [k.tur, k['isId'], k['tezgah']])).toEqual([['tasi', 'S3.a1', 'M2']]);
  await expect(makine).toHaveValue('M2');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

// Kart 4568 (4662: seçim üst çubuktaki Bakış ve Kip menülerinde): Plan sırası Emirler, Siparişler ve İstasyonlar bakışıyla, her bakışta Tablo ve
// Kanban kipiyle açılır; Tam sayfa üst bölgeyi gizler, Esc geri getirir. Seçim tarayıcıda kalır. Sayfa hiçbir adımda yatay taşmaz.
test('Kokpit 4568: Plan sırası bakış (emir, sipariş, istasyon) ve kip (tablo, kanban); tam sayfa ve Esc; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const proje = bilgi.project.name;
  test.setTimeout(90_000);
  await sunucu(page);
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  await bakisSec(kokpit, 'Emirler');
  await kipSec(kokpit, 'Tablo');
  const liste = kokpit.getByRole('region', { name: 'Plan sırası' });
  await expect(liste.locator('[data-ps-satir="e:S1"]')).toContainText('ORN-SP-101');
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };

  // Siparişler: S1 ve S2 aynı siparişin iki emri tek satırda; S4 plana alınmamış.
  await bakisSec(kokpit, 'Siparişler');
  await expect(liste).toHaveAttribute('data-ps-bakis', 'siparis');
  // Satırın açma düğmesi (4662 D2: satırda tutamak ve oklar da siparişin adını taşır).
  await liste.locator('tr[data-satir="s:sp:901"]').getByRole('button', { name: /^Aç/ }).click();
  await expect(liste.getByRole('list', { name: 'ORN-SP-101 emirleri' }).getByRole('listitem')).toHaveCount(2);
  await tasma();
  await kipSec(kokpit, 'Kanban');
  await expect(liste).toHaveAttribute('data-ps-kip', 'kanban');
  // 5518: yalnız siparişler, dört aşama; siparişsiz iki emrin (S3, S4) sayısı yukarıdadır.
  await expect(liste.locator('.tc-pyq-psb-sutun')).toHaveCount(4);
  await expect(liste.locator('.tc-pyq-psb-sutun[data-asama="sirada"] .tc-pyq-psb-kart')).toHaveCount(1);
  await expect(liste.locator('.tc-pyq-psb-kart')).toHaveCount(1);
  await expect(liste.getByText('2 siparişsiz emir burada görünmez.')).toBeVisible();
  await tasma();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4568-1-siparis-kanban-${proje}.png` });
  await liste.getByRole('button', { name: "Emirler'de aç" }).click();
  await expect(liste).toHaveAttribute('data-ps-bakis', 'emir');
  await expect(liste.locator('[data-kanban-kart="k:S3"]')).toBeVisible();

  // İstasyonlar: kip korunur; tezgah başına sütun, Plansız ilk sütun.
  await bakisSec(kokpit, 'İstasyonlar');
  await expect(liste).toHaveAttribute('data-ps-kip', 'kanban');
  const sutunlar = liste.locator('.tc-pyq-psb-sutun');
  await expect(sutunlar.first()).toHaveAttribute('aria-label', /^Plansız/);
  await expect(sutunlar).toHaveCount(3);
  await tasma();
  await kipSec(kokpit, 'Tablo');
  await expect(liste.locator('.tc-pyq-psb-tablo')).toBeVisible();
  await tasma();

  // Seçim yeniden yüklemede kalır.
  await page.reload();
  await expect(kokpit.getByRole('region', { name: 'Plan sırası' })).toHaveAttribute('data-ps-bakis', 'istasyon');

  // Tam sayfa (telefonda düğme yok, görünüm zaten tam genişliktir): üst bölge gizlenir, adres sira=tam taşır; Esc döner.
  if (proje !== 'g360') {
    const l2 = kokpit.getByRole('region', { name: 'Plan sırası' });
    await (await digerMenusu(kokpit)).locator('[data-kg-tam]').click();
    await expect(page).toHaveURL(/[?&]sira=tam/);
    await expect(kokpit).toHaveAttribute('data-tam', '');
    await expect(l2).toHaveAttribute('data-ps-tam', '');
    await tasma();
    await page.screenshot({ path: `/tmp/tmiv2-ekran/4568-2-tam-${proje}.png` });
    await page.keyboard.press('Escape');
    await expect(page).not.toHaveURL(/[?&]sira=tam/);
    await expect(kokpit).not.toHaveAttribute('data-tam', '');
    await tasma();
  }
  expect(ag.hatalar).toEqual([]);
});

// Kart 4662 D2: Siparişler ve Emirler kanbanında kart aynı sütunda sürüklenince (telefonda odaktaki kartta ↑) elle sıra yazılır; kural emir
// tablosununki. Sipariş tablosunda tutamak ve ↑ ↓ aynı komutu yazar. Sayfa yatay taşmaz.
test('Kokpit 4662 D2: Siparişler ve Emirler kanbanında sürükleyerek sıra; sipariş tablosunda tutamak; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const proje = bilgi.project.name;
  test.setTimeout(90_000);
  const s = await sunucu(page, undefined, true);
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  const liste = kokpit.getByRole('region', { name: 'Plan sırası' });
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  const beklenen = [{ tur: 'sira', sira: ['S3', 'S1', 'S2'], isler: ['S1', 'S2', 'S3'] }];
  const tasi = async (kaynak: ReturnType<typeof liste.locator>, hedef: ReturnType<typeof liste.locator>) => {
    if (proje === 'g360') { await kaynak.press('ArrowUp'); return; }
    await kaynak.dragTo(hedef, { targetPosition: { x: 20, y: 4 } });
  };

  // Siparişler · Kanban: Başlamadı sütununda ORN-SP-101 (S1, S2) önde, S3 arkada; S3 öne alınır.
  await bakisSec(kokpit, 'Siparişler');
  await kipSec(kokpit, 'Kanban');
  const sirada = liste.locator('.tc-pyq-psb-sutun[data-asama="sirada"]');
  await expect(sirada.locator('[data-kanban-kart]')).toHaveCount(2);
  await tasi(sirada.locator('[data-kanban-kart="s:sp:902"]'), sirada.locator('[data-kanban-kart^="s:"]').first());
  await expect.poll(() => s.komutlar).toEqual(beklenen);
  await tasma();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4662-d2-siparis-kanban-${proje}.png` });
  await liste.locator('[data-tasima="sonuc"]').getByRole('button', { name: 'Geri al' }).click();
  await expect(liste.locator('[data-tasima]')).toHaveCount(0);

  // Emirler · Kanban: aynı kural (S3 kartı siparişin ilk emrinin üstüne).
  s.komutlar.length = 0;
  await bakisSec(kokpit, 'Emirler');
  await expect(liste.locator('.tc-pyq-psb-sutun[data-asama="sirada"] [data-kanban-kart]')).toHaveCount(3);
  await tasi(liste.locator('[data-kanban-kart="e:S3"]'), liste.locator('[data-kanban-kart="e:S1"]'));
  await expect.poll(() => s.komutlar).toEqual(beklenen);
  await tasma();
  await liste.locator('[data-tasima="sonuc"]').getByRole('button', { name: 'Geri al' }).click();
  await expect(liste.locator('[data-tasima]')).toHaveCount(0);

  // Siparişler · Tablo: tutamakta ↑ (telefonda tablo ↑ düğmesi).
  s.komutlar.length = 0;
  await bakisSec(kokpit, 'Siparişler');
  await kipSec(kokpit, 'Tablo');
  const satir = liste.locator('tr[data-satir="s:sp:902"]');
  if (proje === 'g360') await satir.getByRole('button', { name: 'ORN-SP-102 bir sıra yukarı' }).click();
  else await satir.getByRole('button', { name: 'ORN-SP-102 sırasını değiştir (yukarı ve aşağı ok)' }).press('ArrowUp');
  await expect.poll(() => s.komutlar).toEqual(beklenen);
  await tasma();
  expect(ag.hatalar).toEqual([]);
});

// Kart 5520: sürüklerken bırakma ipucu kartları kaydırmaz, çizginin göründüğü yere bırakılan kart boşa gitmez; taşımanın sonucu ve "Elle sırayı
// kaldır" alttaki şerittedir, sütunlara binmez (5518).
test('Kokpit 5520: kanbanda sürüklerken kartlar yerinde kalır, ilk sıraya her noktadan bırakılır; alttaki şerit sütunlara binmez', async ({ page, ac, ag }, bilgi) => {
  const proje = bilgi.project.name;
  test.setTimeout(90_000);
  const s = await sunucu(page, undefined, true);
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  const liste = kokpit.getByRole('region', { name: 'Plan sırası' });
  const etki = liste.locator('[data-tasima="sonuc"]');
  await bakisSec(kokpit, 'Siparişler');
  await kipSec(kokpit, 'Kanban');
  const sirada = liste.locator('.tc-pyq-psb-sutun[data-asama="sirada"]');
  const ilk = sirada.locator('[data-kanban-kart]').first(), son = sirada.locator('[data-kanban-kart="s:sp:902"]');
  const yer = async (x: typeof ilk) => { const b = await x.boundingBox(); expect(b).not.toBeNull(); return b!; };
  const beklenen = [{ tur: 'sira', sira: ['S3', 'S1', 'S2'], isler: ['S1', 'S2', 'S3'] }];

  if (proje !== 'g360') {
    const ipucu = page.getByText('1. sıraya geçer', { exact: true });
    type Kutu = { y: number; height: number };
    // Kartın üst kenarı ve üst yarısı, kartın üstündeki aralık, sütun başlığı.
    for (const [i, nokta] of [(k: Kutu) => k.y + 2, (k: Kutu) => k.y + k.height * 0.4, (k: Kutu) => k.y - 2, (_: Kutu, u: Kutu) => u.y + 6].entries()) {
      s.komutlar.length = 0;
      const once = await yer(ilk), k = await yer(son), ust = await yer(sirada.locator('header'));
      const x = once.x + 40, y = nokta(once, ust);
      await page.mouse.move(k.x + 40, k.y + 12);
      await page.mouse.down();
      await page.mouse.move(k.x + 46, k.y + 16, { steps: 3 });
      await page.mouse.move(x, y, { steps: 6 });
      // Gerçek tarayıcı duran imleçte de dragover yollar; burada küçük kıpırtı onun yerini tutar.
      await expect(async () => { await page.mouse.move(x + 1, y); await page.mouse.move(x, y); await expect(ipucu).toBeVisible({ timeout: 300 }); }).toPass({ timeout: 8_000 });
      expect(await yer(ilk), 'kart imlecin altından kaymaz').toEqual(once);
      if (i === 1) await page.screenshot({ path: `/tmp/tmiv2-ekran/5520-surukle-${proje}.png` });
      await page.mouse.up();
      await expect.poll(() => s.komutlar).toEqual(beklenen);
      await expect(ipucu).toHaveCount(0);
      await etki.getByRole('button', { name: 'Geri al' }).click();
      await expect(liste.locator('[data-tasima]')).toHaveCount(0);
    }
  }

  // Aşaması sahadan gelen sütunda imlecin yanında nedeni yazar, kutu pencereden taşmaz; bırakınca bir şey yazılmaz.
  if (proje === 'g1280') {
    s.komutlar.length = 0;
    await bakisSec(kokpit, 'Emirler');
    const kart = await yer(sirada.locator('[data-kanban-kart]').first()), bitti = await yer(liste.locator('.tc-pyq-psb-sutun[data-asama="bitti"]'));
    const x = bitti.x + bitti.width - 4, y = bitti.y + bitti.height - 6, kutu = page.locator('.tc-pyq-imlec-ipucu');
    await page.mouse.move(kart.x + 40, kart.y + 12);
    await page.mouse.down();
    await page.mouse.move(kart.x + 46, kart.y + 16, { steps: 3 });
    await expect(async () => { await page.mouse.move(x - 1, y); await page.mouse.move(x, y); await expect(kutu).toBeVisible({ timeout: 300 }); }).toPass({ timeout: 8_000 });
    await expect(kutu).toHaveText('Bitti aşaması sahadan gelir; sürükleyerek geçilmez.');
    const k = await yer(kutu);
    expect(k.x >= 0 && k.x + k.width <= 1280 && k.y + k.height <= 800, 'ipucu pencerenin içinde').toBe(true);
    await page.mouse.up();
    await expect(kutu).toHaveCount(0);
    expect(s.komutlar).toEqual([]);
    await bakisSec(kokpit, 'Siparişler');
  }

  // Taşımanın şeridi ve "Elle sırayı kaldır" sütunların altındadır: açılınca tahta aşağı kaymaz, şerit sütunlara binmez.
  const serit = liste.locator('[data-ps-serit]'), ustteki = sirada.locator('.tc-pyq-psb-kart').first(), once = await yer(ustteki);
  const ustuste = async (ad: string) => {
    const sutun = await yer(sirada), alt = await yer(serit);
    if (proje !== 'g360') expect(sutun.y + sutun.height, ad).toBeLessThanOrEqual(alt.y + 0.5);
  };
  if (proje === 'g360') await son.press('ArrowUp');
  else await son.dragTo(ilk, { targetPosition: { x: 20, y: 4 } });
  await expect(etki).toBeVisible();
  if (proje !== 'g360') expect((await yer(ustteki)).y, 'şerit açılınca tahta kaymaz').toBe(once.y);
  await ustuste('taşımanın şeridi açıkken');
  await page.screenshot({ path: `/tmp/tmiv2-ekran/5520-serit-${proje}.png` });
  await etki.getByRole('button', { name: 'Tamam' }).click();
  await expect(etki).toHaveCount(0);
  await expect(serit.getByRole('button', { name: 'Elle sırayı kaldır', exact: true })).toBeVisible();
  await ustuste('şerit kapanınca');
  await page.screenshot({ path: `/tmp/tmiv2-ekran/5520-tamam-${proje}.png` });
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

// Kart 4662 D3, 4818: İstasyonlar bakışında iş sürüklenince (telefonda Taşı menüsüyle) istasyon sırası hemen yazılır, sonucunu şerit söyler; iş
// işaretlenir ve kilitlenmez, yeniden taşınır; "Elle sırayı kaldır" sırayı kurala bırakır.
test('Kokpit 4662 D3, 4818: İstasyonlar kanbanında ve tablosunda elle sıra; sonuç şeridi, işaret, kaldırma; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const proje = bilgi.project.name;
  test.setTimeout(90_000);
  const s = await sunucu(page, '2026-10-19 18:00');
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  const liste = kokpit.getByRole('region', { name: 'Plan sırası' });
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  await bakisSec(kokpit, 'İstasyonlar');
  await kipSec(kokpit, 'Kanban');
  const etki = liste.locator('[data-tasima="sonuc"]'), isaret = liste.getByText('Elle sırada').or(liste.getByRole('img', { name: 'Elle sırada' }));
  const kartlar = async () => liste.locator('.tc-pyq-psb-sutun[data-sutun="t:M1"] .tc-pyq-psb-kart-ust .tc-pyq-mono').allTextContents();

  // Kanban: S3, S1'in önüne (telefonda Taşı menüsünde Öne al). Geri al eski sırayı geri getirir.
  const s3 = liste.locator('[data-kanban-kart="S3.a1"]');
  await expect(s3).toBeVisible();
  const oneAl = async () => {
    if (proje !== 'g360') { await s3.dragTo(liste.locator('[data-kanban-kart="S1.a1"]'), { targetPosition: { x: 20, y: 4 } }); return; }
    const menu = s3.getByRole('combobox', { name: /ORN-EM-103 1\. adımı taşı/ });
    await menu.selectOption({ label: 'Öne al' });
  };
  await oneAl();
  await expect.poll(() => s.komutlar).toEqual([{ tur: 'istasyon-sira', tezgah: 'M1', isId: 'S3.a1', sira: ['S3.a1'] }]);
  await expect(etki).toBeVisible();
  await expect(etki).toContainText(/Geç kalan: ORN-EM-101 \(/);
  await expect(etki).toHaveAttribute('data-ton', 'uyari');
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4818-serit-${proje}.png` });
  await tasma();
  await etki.getByRole('button', { name: 'Geri al' }).click();
  await expect(isaret).toHaveCount(0);
  expect((await kartlar())[0]).toMatch(/EM-101$/);

  await oneAl();
  await etki.getByRole('button', { name: 'Tamam' }).click();
  await expect(etki).toHaveCount(0);
  await expect(isaret).toHaveCount(1);
  expect((await kartlar())[0]).toMatch(/EM-103$/);
  await expect(s3).toBeVisible();
  await tasma();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4818-istasyon-kanban-${proje}.png` });

  // Tablo: işaret, kaldırma düğmesi ve Taşı menüsüyle öteki makine; telefon kartında da hangi emrin taşındığı okunur.
  await kipSec(kokpit, 'Tablo');
  await expect(isaret).toHaveCount(1);
  await expect(liste.locator('tr[data-satir="S3.a1"]').getByText('ORN-EM-103', { exact: true })).toBeVisible();
  await tasma();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4818-istasyon-tablo-${proje}.png` });
  s.komutlar.length = 0;
  await liste.locator('tr[data-satir="S3.a1"]').getByRole('combobox', { name: /ORN-EM-103 1\. adımı taşı/ }).selectOption({ label: 'ORN-T2 makinesine' });
  await expect.poll(() => s.komutlar.map((k) => [k.tur, k['isId'], k['tezgah']])).toEqual([['istasyon-sira', 'S3.a1', 'M2']]);
  await etki.getByRole('button', { name: 'Geri al' }).click();
  await expect(liste.locator('[data-tasima]')).toHaveCount(0);
  await expect(isaret).toHaveCount(1);
  s.komutlar.length = 0;
  await liste.getByRole('button', { name: /elle sırayı kaldır/ }).first().click();
  await expect.poll(() => s.komutlar).toEqual([{ tur: 'istasyon-sira-kaldir', tezgahlar: ['M1'] }]);
  await expect(isaret).toHaveCount(0);
  await tasma();
  expect(ag.hatalar).toEqual([]);
});

test('Kokpit 5388: seçilen emir plandan çıkar, "Plandan çıkarıldı" yazar, Plan menüsü seçim çubuğunun üstünde açılır, Geri al getirir; taşma yok', async ({ page, ac }) => {
  await page.addInitScript(() => { try { localStorage.setItem('coremes.kokpit-plan-sirasi', 'acik'); } catch { /* yok */ } });
  const s = await sunucu(page, undefined, true);
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  await bakisSec(kokpit, 'Emirler');
  await kipSec(kokpit, 'Tablo');
  const liste = kokpit.getByRole('region', { name: 'Plan sırası' }), satir = liste.locator('[data-ps-satir="e:S3"]');
  await liste.getByRole('checkbox', { name: 'ORN-EM-103 seç' }).click();
  const dugme = liste.getByRole('toolbar', { name: 'Seçilenler' }).getByRole('button', { name: 'Plandan çıkar' });
  await dugme.scrollIntoViewIfNeeded();
  const kutu = (await dugme.boundingBox())!, ekran = page.viewportSize()!;
  expect(kutu.x).toBeGreaterThanOrEqual(0);
  expect(kutu.x + kutu.width).toBeLessThanOrEqual(ekran.width);
  expect(kutu.height).toBeGreaterThanOrEqual(44);
  await tasma();

  // Menü seçim çubuğunun altında kalırsa satırlarına basılamaz: menünün hiçbir noktasında çubuk üstte olmamalı.
  const planDugmesi = kokpit.getByRole('button', { name: 'Plan', exact: true });
  await planDugmesi.click();
  const menu = kokpit.getByRole('menu', { name: 'Plan' });
  await expect(menu).toBeVisible();
  expect(await menu.evaluate((m) => {
    const k = m.getBoundingClientRect(), ortulen: string[] = [];
    for (let y = Math.max(0, k.top) + 4; y < Math.min(k.bottom, window.innerHeight) - 4; y += 8) {
      const e = document.elementFromPoint(k.left + k.width / 2, y);
      if (e !== null && !m.contains(e) && e.closest('[role="toolbar"]') !== null) ortulen.push(`${String(Math.round(y))}: ${e.className}`);
    }
    return ortulen;
  })).toEqual([]);
  await planDugmesi.click();

  await dugme.click();
  await expect(satir).toContainText('Plandan çıkarıldı');
  await expect(page.getByText('ORN-EM-103 plandan çıktı. Geri al ile alınır.')).toBeVisible();
  expect(s.komutlar).toEqual([{ tur: 'plandan-cikar', emirler: ['S3'] }]);
  await tasma();
  await planDugmesi.click();
  await expect(menu).toContainText('Plandan çıkarılan 1 emir dışarıda kalır');
  await expect(menu.getByRole('menuitem', { name: /Plansızları yerleştir/ })).toContainText('(1)');
  await planDugmesi.click();
  await kokpit.getByRole('button', { name: /^Geri al/ }).first().click();
  await expect(satir).not.toContainText('Plandan çıkarıldı');

  // Siparişler Gantt'ı: özetteki düğme siparişin emirlerini çıkarır; rozet özetin başlığına sığar.
  await bakisSec(kokpit, 'Siparişler');
  await kipSec(kokpit, 'Gantt');
  await kokpit.locator(ekran.width < 768 ? '[data-liste-satir="S3"] > button' : '[data-satir="sp:sp:902"] .tc-pyq-tablo-satir [data-sutun="fark"]').click();
  const ozet = kokpit.locator('[data-ozet-kart="sp:902"]'), cikar = ozet.getByRole('button', { name: 'Plandan çıkar' });
  await expect(ozet.locator('.tc-pyq-ld-eylem').getByRole('button', { name: 'Planla' })).toBeVisible();
  await cikar.scrollIntoViewIfNeeded();
  await tasma();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/5388-siparis-once-${ekran.width}.png` });
  await cikar.click();
  const rozet = ozet.locator('.tc-pyq-ozet-bas').getByText('Plandan çıkarıldı', { exact: true });
  await expect(rozet).toBeVisible();
  expect(await rozet.evaluate((r) => Math.max(0, Math.ceil(r.getBoundingClientRect().right - r.closest('header')!.getBoundingClientRect().right)))).toBe(0);
  await tasma();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/5388-siparis-sonra-${ekran.width}.png` });
});
