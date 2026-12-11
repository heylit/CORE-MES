import type { Page, Route } from '@playwright/test';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// Kart 3751: Kokpit'te bölünmüş adımın payları birleşir. 1280 ve 768: Emirler görünümünde pay kardeşinin (çubuğu ya da sol listedeki satırı)
// üstüne bırakılır, sağ tık menüsünde "Şununla birleştir" vardır; bırakınca ya da seçince onay çubuğu açılır, Esc vazgeçer, Uygula taslağa yazar.
// 360: sürükleme ve sağ tık yok; pay kartındaki Birleştir alt sayfası açılır. Çalışma ve taslak ağ katmanında uydurmadır (page.route, ORN- veri);
// veritabanına yazılmaz. Sayfa hiçbir adımda yatay taşmaz.
test.use({ hesap: 'ornek.yonetici' });

type Pay = { no: number; n: number; asil: string; adet: number; elle: 1 };
type Is = { job: string; m: string; S: number; C: number; pay?: Pay };
type Komut = { tur: string } & Record<string, unknown>;
const ADIM = 'S1.a1';
// S1'in tek adımı 40 adet; üç paya elle bölünmüş: M1 20, M2 10, M3 10. S2 bölünmemiştir.
function paylar(l: readonly { adet: number; m: string }[]): Record<string, Is> {
  if (l.length < 2) return { [ADIM]: { job: 'S1', m: l[0]?.m ?? 'M1', S: 8, C: 16 } };
  return Object.fromEntries(l.map((p, i) => [i === 0 ? ADIM : `${ADIM}~${String(i + 1)}`, { job: 'S1', m: p.m, S: 8, C: 8 + p.adet / 5, pay: { no: i + 1, n: l.length, asil: ADIM, adet: p.adet, elle: 1 } }]));
}
const ILK_BOLME = [{ adet: 20, m: 'M1' }, { adet: 10, m: 'M2' }, { adet: 10, m: 'M3' }];
const calisma = (bolme: readonly { adet: number; m: string }[] | null) => {
  const ops: Record<string, Is> = { ...paylar(bolme ?? [{ adet: 40, m: 'M1' }]), 'S2.a1': { job: 'S2', m: 'M1', S: 20, C: 24 } };
  return {
    surum: 2, dataVer: 3, w: { dondurma: 4 }, locks: {}, down: [], ekMesai: [], ...(bolme ? { elleBol: { [ADIM]: bolme } } : {}),
    D: {
      meta: { baslangic: '2026-10-19' },
      siparisler: [{ id: 'S1', urun: 'U1', adet: 40, termin: '2026-10-23 17:00' }, { id: 'S2', urun: 'U1', adet: 8, termin: '2026-10-23 17:00' }],
      urunler: [{ id: 'U1', ad: 'ORN-Deneme burc', rota: [{ k: 'a1', ad: 'Torna', tezgahlar: [{ id: 'M1', cevrim: 6 }, { id: 'M2', cevrim: 6 }, { id: 'M3', cevrim: 6 }] }] }],
      tezgahlar: [{ id: 'M1', kod: 'ORN-T1', ad: 'Deneme torna 1' }, { id: 'M2', kod: 'ORN-T2', ad: 'Deneme torna 2' }, { id: 'M3', kod: 'ORN-T3', ad: 'Deneme torna 3' }],
      vardiyalar: [{ id: '1', bas: '08:00', bit: '16:00', molalar: [] }, { id: '2', bas: '16:00', bit: '00:00', molalar: [] }],
      calismaGunleri: { pzt: ['1', '2'], sal: ['1', '2'], car: ['1', '2'], per: ['1', '2'], cum: ['1', '2'], cmt: ['1'], paz: [] },
    },
    plan: { dataVer: 3, ops, warn: [], ozet: { wT: 0, T: 0, late: 0 }, J: { S1: { C: 16, T: 0 }, S2: { C: 24, T: 0 } } },
  };
};
const json = (r: Route, v: unknown) => r.fulfill({ json: v });

// Taslak uydurmadır: elle-bol payları yeniden kurar, elle-bol-sil adımı tek parça yapar; dizme planı olduğu gibi bırakır.
async function sunucu(page: Page) {
  const s = { komutlar: [] as Komut[], satirlar: [] as { komut: Komut; ne: string; t: number; hata: null }[], surum: 0 };
  const bolme = (): readonly { adet: number; m: string }[] | null => {
    let b: readonly { adet: number; m: string }[] | null = ILK_BOLME;
    for (const { komut: k } of s.satirlar) {
      if (k.tur === 'elle-bol') b = (k['paylar'] as { adet: number; tezgah: string }[]).map((p) => ({ adet: p.adet, m: p.tezgah }));
      if (k.tur === 'elle-bol-sil') b = null;
    }
    return b;
  };
  const cevap = () => (s.satirlar.length === 0 ? { taslak: null, calisma: calisma(ILK_BOLME), surum: 1 } : { taslak: { surum: s.surum, tabanSurum: 1, satirlar: s.satirlar }, calisma: calisma(bolme()), surum: 1 });
  await page.route('**/api/plan/planlama-calismasi/duzenleyen', (r) => json(r, { kisiId: null, kisi: null, zaman: null, surum: null }));
  await page.route('**/api/plan/planlama-calismasi/gonderme-onizlemesi', (r) => json(r, { kapali: [], kilitYetkisi: true, oneri: null, oneriNedeni: null, ihlaller: [] }));
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: calisma(ILK_BOLME), surum: 1 }));
  // 3791: taşıma önizlemesi uydurmadır: taşınan pay istenen yerde geçerlidir, başka iş itilmez.
  await page.route('**/api/plan/planlama-calismasi/is-tasi-onizlemesi*', (r) => {
    const q = new URL(r.request().url()).searchParams, S = Number(q.get('baslangic'));
    return json(r, { calismaSurumu: 1, gecerli: true, ileti: null, isler: [{ isId: q.get('isId'), tezgah: q.get('tezgah'), S, C: S + 4, eskiTezgah: 'M1', eskiS: 8, tur: 'tasinan' }] });
  });
  await page.route('**/api/plan/taslagim', (r) => json(r, cevap()));
  await page.route('**/api/plan/taslagim/komut', (r) => {
    const k = (r.request().postDataJSON() as { komut: Komut }).komut;
    s.komutlar.push(k); s.satirlar.push({ komut: k, ne: `${k.tur} ${String(k['isId'] ?? '')}`, t: 0, hata: null }); s.surum += 1;
    return json(r, cevap());
  });
  await page.route('**/api/plan/taslagim/diz', (r) => { s.satirlar.push({ komut: { tur: 'diz', isler: ['*'] }, ne: 'Plan yeniden dizildi', t: 0, hata: null }); s.surum += 1; return json(r, cevap()); });
  await page.route('**/api/plan/taslagim/degerlendirme', (r) => json(r, { is: '00000000-0000-4000-8000-0000000003a1' }));
  await page.route('**/api/plan/planlama-degerlendirmesi/*', (r) => json(r, {
    durum: 'bitti', cevap: { calismaSurumu: 1, dataVer: 3, baslangic: '2026-10-19', simdi: 7, maliyetGorunur: false, sonuc: { tur: 'plan-uygula', plan: calisma(bolme()).plan } },
  }));
  return s;
}

for (const buyukYazi of [false, true]) {
  test(`Kokpit 3751: bölünmüş adımın payları sürükle-bırak, sağ tık menüsü ve telefonda alt sayfa ile birleşir${buyukYazi ? ' (büyük yazı)' : ''}; yatay taşma yok`, async ({ page, ac, ag }, bilgi) => {
    const proje = bilgi.project.name;
    if (buyukYazi && proje !== 'g360') return;
    // 3912: geniş görünümde üç birleştirme yolu ve 11 ekran görüntüsü tek testte; boşta 15-17 sn sürer, CI'da sekiz eşzamanlı koşuda
    // 45 sn'lik genel sınırı aşabiliyordu. Sınır bu testte uzar; adımlar ve beklenenler değişmez.
    test.setTimeout(120_000);
    if (buyukYazi) await yazi130(page);
    const s = await sunucu(page);
    await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
    await ac('/plan/kokpit');
    const kokpit = page.locator('.tc-pyq');
    await expect(kokpit).toBeVisible({ timeout: 20_000 });
    const karsilama = page.getByRole('button', { name: 'Başlayalım' });
    if (await karsilama.isVisible()) await karsilama.click();
    const ad = `${proje}${buyukYazi ? '-yazi130' : ''}`;
    const cek = async (adim: string) => { await page.waitForTimeout(500); await page.screenshot({ path: `/tmp/tmiv2-ekran/3751-${adim}-${ad}.png` }); };
    const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
    const onay = page.getByRole('group', { name: 'Birleştirmeyi onayla' });
    // Onay çubuğu yan menünün üstüne binmez.
    const tahtaIcinde = async () => {
      const r = await page.getByRole('menu').evaluate((el) => {
        const m = el.getBoundingClientRect(), t = el.closest('.tc-pyq-tahta')!, k = t.getBoundingClientRect();
        return { sol: m.left, sag: m.right, alt: m.bottom, tSol: k.left + t.clientLeft, tSag: k.left + t.clientLeft + t.clientWidth, tAlt: k.top + t.clientTop + t.clientHeight };
      });
      expect(r.sol).toBeGreaterThanOrEqual(r.tSol);
      expect(r.sag).toBeLessThanOrEqual(r.tSag);
      expect(r.alt).toBeLessThanOrEqual(r.tAlt);
    };
    const menudenAyri2 = async (k: ReturnType<Page['locator']>) => {
      const menu = await page.getByRole('navigation', { name: 'Ana menü' }).boundingBox(), kb = await k.boundingBox();
      if (menu && kb && menu.width > 0) expect(kb.x).toBeGreaterThanOrEqual(menu.x + menu.width);
    };
    const menudenAyri = async () => {
      const menu = await page.getByRole('navigation', { name: 'Ana menü' }).boundingBox(), k = await onay.boundingBox();
      if (menu && k && menu.width > 0) expect(k.x).toBeGreaterThanOrEqual(menu.x + menu.width);
    };

    if (proje === 'g360') {
      // Telefon: pay kartından Birleştir alt sayfası; pay ve kardeşi seçilir, onay bölümünde Uygula taslağa yazar.
      // Telefonda tahta yoktur: Tezgâhlar listesinde payın satırına basılır, pay kartı alttan açılır.
      await kokpit.getByRole('group', { name: 'Görünüm' }).getByRole('button', { name: 'Tezgâhlar' }).click();
      await kokpit.locator('[data-liste-satir="S1.a1~2"] button').first().click();
      const kart = page.locator('.tc-pyq-pano[data-kip="sayfa"]');
      await expect(kart).toBeVisible();
      // 3808: alt sayfa 3 satırla başlar; Birleştir "Ayrıntı" ile açılan tam içerikte durur ve dokunma hedefi en az 44 px'tir.
      await expect(kart.getByRole('button', { name: 'Birleştir' })).toHaveCount(0);
      await kart.getByRole('button', { name: 'Ayrıntı' }).click();
      const birlestir = kart.getByRole('button', { name: 'Birleştir' });
      expect((await birlestir.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await birlestir.click();
      const sayfa = page.getByRole('complementary', { name: 'Payları birleştir' });
      await expect(sayfa).toBeVisible();
      await expect(sayfa.getByRole('list', { name: 'Şununla birleştir' }).getByRole('button')).toHaveCount(3);
      await tasma();
      await cek('1-alt-sayfa');
      await sayfa.locator(`[data-birles-ile="${ADIM}"]`).click();
      const sOnay = sayfa.getByRole('group', { name: 'Birleştirmeyi onayla' });
      await expect(sOnay).toContainText('10 + 20 = 30 adet · ORN-T1 tezgâhında kalır · 2 pay kalır');
      await sOnay.scrollIntoViewIfNeeded();
      await tasma();
      await cek('2-alt-sayfa-onay');
      // Esc önce onayı kapatır.
      await page.keyboard.press('Escape');
      await expect(sOnay).toHaveCount(0);
      await sayfa.locator(`[data-birles-ile="${ADIM}"]`).click();
      await sOnay.getByRole('button', { name: 'Uygula' }).click();
      await expect(sayfa).toHaveCount(0);
      expect(s.komutlar).toEqual([{ tur: 'elle-bol', isId: ADIM, paylar: [{ adet: 30, tezgah: 'M1' }, { adet: 10, tezgah: 'M3' }] }]);
      await tasma();
      expect(ag.hatalar).toEqual([]);
      return;
    }

    // Emirler görünümü: S1 açılır, adımın payları satır satır görünür.
    await kokpit.getByRole('group', { name: 'Görünüm' }).getByRole('button', { name: 'Emirler' }).click();
    const bolum = kokpit.getByRole('region', { name: 'Emirler' });
    await bolum.locator('button[data-agac="S1"]').click();
    await bolum.locator(`[data-adim-satiri="${ADIM}"]`).click();
    const p3 = bolum.locator(`.tc-pyq-is[data-is="${ADIM}~3"]`);
    await expect(p3).toBeVisible();
    await expect(p3).toHaveCSS('cursor', 'grab');

    // Adım satırına basmak tahtayı yumuşak kaydırır ve açılan küçük kart kardeş payı örtebilir (3808); sağ tık o zaman karta düşüyordu.
    // Kart boş tıkla kapatılır, pay yerinde durana (iki karede aynı yer) ve ortası başka öğenin altında kalmayana kadar beklenir.
    await page.locator('.tc-pyq-ust').first().click({ position: { x: 4, y: 4 } });
    await expect(page.locator('.tc-pyq-pano[data-kip="kart"]')).toHaveCount(0);
    await expect.poll(() => p3.evaluate((el) => new Promise<boolean>((coz) => {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const once = el.getBoundingClientRect();
      requestAnimationFrame(() => { requestAnimationFrame(() => {
        const r = el.getBoundingClientRect(), ust = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        coz(r.left === once.left && r.top === once.top && ust !== null && el.contains(ust));
      }); });
    }))).toBe(true);
    // Sağ tık menüsü: kardeş paylar sonuç adediyle, "Bütün payları birleştir" birleştirme simgesiyle.
    await p3.click({ button: 'right' });
    const grup = page.getByRole('menu').getByRole('group', { name: 'Şununla birleştir' });
    await expect(grup.getByRole('menuitem')).toHaveText([/Pay 1\/3 · ORN-T1 · 20 adet\s*birleşince 30 adet/, /Pay 2\/3 · ORN-T2 · 10 adet\s*birleşince 20 adet/, /Bütün payları birleştir/]);
    await tahtaIcinde();
    await tasma();
    await cek('1-menu');
    await grup.getByRole('menuitem', { name: /Pay 1\/3/ }).click();
    await expect(onay).toBeVisible();
    await expect(onay.locator('[data-onay-tur="birlestir"]')).toHaveText('Birleştir');
    await expect(onay.getByRole('status')).toContainText('10 + 20 = 30 adet · ORN-T1 tezgâhında kalır · 2 pay kalır');
    await menudenAyri();
    await cek('2-menu-onay');
    // Esc vazgeçer: taslağa yazılmaz.
    await page.keyboard.press('Escape');
    await expect(onay).toHaveCount(0);
    expect(s.komutlar).toEqual([]);

    // Sürükle-bırak: pay tutulunca ipucu birleştirmeyi söyler; hedef sol listedeki kardeş satırının tamamıdır.
    // 3808: açık küçük kart kardeş payı örtebilir; boş tık yalnız kartı kapatır.
    await page.locator('.tc-pyq-ust').first().click({ position: { x: 4, y: 4 } });
    await expect(page.locator('.tc-pyq-pano[data-kip="kart"]')).toHaveCount(0);
    // 4132: sade düzende ölçek şeridi genel bakış satırında; 1280x800'de pay ilk ekranın altında kalabilir, fare görünen yerden tutar.
    await p3.scrollIntoViewIfNeeded();
    const kutu = await p3.boundingBox();
    if (!kutu) throw new Error('pay çubuğu yok');
    // Dar payın sol ucu sol bölmenin altında kalabilir: çubuğun sağ ucundan tutulur.
    const x0 = kutu.x + kutu.width - 4, y0 = kutu.y + kutu.height / 2;
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    await page.mouse.move(x0 + 20, y0, { steps: 4 });
    await expect(kokpit.locator('[data-birles-ipucu]')).toHaveCount(0);
    // 3791: tutulan pay hayalet çubuk olarak imleci izler; ipucu hem birleştirmeyi hem taşımayı söyler.
    await expect(kokpit.locator('.tc-pyq-tahta[data-tasima]')).toHaveCount(1);
    await expect(p3).toHaveAttribute('data-tasinan', '');
    await expect(kokpit.getByRole('status').filter({ hasText: 'Kardeş payın üstüne bırakın: birleşir · başka yere bırakın: iş taşınır' })).toBeVisible();
    await expect(bolum.locator('.tc-pyq-is[data-birles-aday]')).toHaveCount(2);
    const satir2 = bolum.locator(`[data-pay-satir="${ADIM}~2"]`);
    const bas = await satir2.locator('.tc-pyq-bas').boundingBox();
    if (!bas) throw new Error('pay satırı yok');
    await page.mouse.move(bas.x + bas.width / 2, bas.y + bas.height / 2, { steps: 6 });
    await expect(satir2).toHaveAttribute('data-birles-hedef', '');
    await expect(kokpit.locator('[data-birles-ipucu]')).toContainText('Birleştir: 10 + 10 = 20 adet · ORN-T2 tezgâhında kalır · 2 pay kalır');
    await tasma();
    await cek('3-surukle');
    await page.mouse.up();
    await expect(onay).toBeVisible();
    await expect(onay.getByRole('status')).toContainText('10 + 10 = 20 adet · ORN-T2 tezgâhında kalır');
    await menudenAyri();
    await cek('4-birak-onay');
    await onay.getByRole('button', { name: 'Uygula' }).click();
    await expect(onay).toHaveCount(0);
    await expect.poll(() => s.komutlar).toEqual([{ tur: 'elle-bol', isId: ADIM, paylar: [{ adet: 20, tezgah: 'M1' }, { adet: 20, tezgah: 'M2' }] }]);
    // Taslağa yazıldı: plan iki paylı çizilir; Geri ile alınır (taslak çubuğu).
    await expect(bolum.locator(`.tc-pyq-is[data-is="${ADIM}~3"]`)).toHaveCount(0);
    await tasma();
    await cek('5-uygulandi');

    // 3791: pay kendi satırında başka saate sürüklenip bırakılınca birleşme değil taşıma onayı açılır (Uygula taslağa tasi yazar).
    const tasimaOnayi = page.getByRole('group', { name: 'Taşımayı onayla' });
    const p2 = bolum.locator(`.tc-pyq-is[data-is="${ADIM}~2"]`);
    // Bildirim bildirimi çubuğun üstünü örter: kapanması beklenir.
    await expect(page.locator('.tc-bildirim')).toHaveCount(0, { timeout: 20_000 });
    await p2.scrollIntoViewIfNeeded();
    const k2 = await p2.boundingBox();
    if (!k2) throw new Error('pay çubuğu yok');
    await page.mouse.move(k2.x + k2.width - 4, k2.y + k2.height / 2);
    await page.mouse.down();
    await page.mouse.move(k2.x + k2.width + 60, k2.y + k2.height / 2, { steps: 6 });
    await expect(p2).toHaveAttribute('data-tasinan', '');
    await cek('6-pay-surukle');
    await page.mouse.up();
    await expect(onay).toHaveCount(0);
    await expect(tasimaOnayi).toBeVisible();
    await expect(tasimaOnayi.locator('[data-onay-tur="tasi"]')).toHaveText('Taşı');
    await menudenAyri2(tasimaOnayi);
    await cek('7-pay-tasima-onayi');
    await tasimaOnayi.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(tasimaOnayi).toHaveCount(0);
    expect(s.komutlar).toHaveLength(1);

    // Tezgâhlar görünümü: pay başka tezgâh satırına sürüklenir; taşıma onayı açılır, Uygula tasi komutunu yazar.
    await kokpit.getByRole('group', { name: 'Görünüm' }).getByRole('button', { name: 'Tezgâhlar' }).click();
    const tz = kokpit.getByRole('region', { name: 'Tezgâhlar' });
    const t2 = tz.locator(`.tc-pyq-is[data-is="${ADIM}~2"]`);
    await t2.scrollIntoViewIfNeeded();
    await page.mouse.click(2, 2);
    await expect(page.locator('.tc-pyq-pano[data-kip="kart"]')).toHaveCount(0);
    const hedefSatir = tz.locator('[data-satir="M3"] .tc-pyq-alan').first();
    // Araç çubuğu iki satıra sarılınca (Tezgâhlar modu düğmesi) hedef satır ekranın altında kalabilir; pay ortaya alınır, komşu hedef satırla birlikte görünür.
    await t2.evaluate((el) => { el.scrollIntoView({ block: 'center' }); });
    const kt = await t2.boundingBox();
    const ht = await hedefSatir.boundingBox();
    if (!kt || !ht) throw new Error('tezgâh satırı yok');
    await page.mouse.move(kt.x + kt.width / 2, kt.y + kt.height / 2);
    await page.mouse.down();
    await page.mouse.move(kt.x + kt.width / 2 + 10, kt.y + kt.height / 2, { steps: 3 });
    await expect(kokpit.locator('.tc-pyq-tahta[data-tasima]')).toHaveCount(1);
    await page.mouse.move(kt.x + kt.width / 2 + 10, ht.y + ht.height / 2, { steps: 8 });
    await cek('8-tezgah-surukle');
    await page.mouse.up();
    await expect(tasimaOnayi).toBeVisible();
    await expect(tasimaOnayi).toContainText('ORN-T3');
    await cek('9-tezgah-tasima-onayi');
    await tasimaOnayi.getByRole('button', { name: 'Uygula' }).click();
    await expect.poll(() => s.komutlar.at(-1)).toMatchObject({ tur: 'tasi', isId: `${ADIM}~2`, tezgah: 'M3' });
    await tasma();

    // Menüde birleştirme yine vardır.
    await t2.click({ button: 'right' });
    await expect(page.getByRole('menu').getByRole('group', { name: 'Şununla birleştir' }).getByRole('menuitem')).toHaveCount(1);
    await tahtaIcinde();
    await page.keyboard.press('Escape');
    expect(ag.hatalar).toEqual([]);
  });
}

// 3808: telefon alt sayfası 3 satırla başlar (bugün ekranın %70'i değil); kart açılınca seçili satır sayfanın üstünde görünür (örtülmez); "Ayrıntı" bugünkü boya
// genişletir ve Birleştir ile Bölmeyi yönet orada durur; X, Ayrıntı, Böl, Birleştir ve Bölmeyi yönet dokunma hedefleri en az 44 px; büyük yazıda (%130) da
// satırlar yatay taşmaz ve içerik 3 satırda kalır.
for (const buyukYazi of [false, true]) {
  test(`Kokpit 3808: telefonda alt sayfa 3 satırla başlar, seçili satırı örtmez; Ayrıntı ile genişler (Birleştir, Bölmeyi yönet); dokunma hedefleri 44 px${buyukYazi ? ' (büyük yazı)' : ''}`, async ({ page, ac, ag }, bilgi) => {
    const proje = bilgi.project.name;
    if (proje !== 'g360') return;
    if (buyukYazi) await yazi130(page);
    await sunucu(page);
    await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
    await ac('/plan/kokpit');
    const kokpit = page.locator('.tc-pyq');
    await expect(kokpit).toBeVisible({ timeout: 20_000 });
    const karsilama = page.getByRole('button', { name: 'Başlayalım' });
    if (await karsilama.isVisible()) await karsilama.click();
    await kokpit.getByRole('group', { name: 'Görünüm' }).getByRole('button', { name: 'Tezgâhlar' }).click();
    const satir = kokpit.locator('[data-liste-satir="S1.a1~2"]');
    await satir.scrollIntoViewIfNeeded();
    await satir.locator('button').first().click();
    const sayfa = page.locator('.tc-pyq-pano[data-kip="sayfa"]');
    await expect(sayfa).toBeVisible();
    const boy = page.viewportSize()!.height;
    const ad = `${proje}${buyukYazi ? '-yazi130' : ''}`;
    const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
    const resim = async (adim: string): Promise<void> => { if (klasor) { await page.waitForTimeout(500); await page.screenshot({ path: `${klasor}/sayfa-${adim}-${ad}.png` }); } };
    // 3 satır: küçük başlar; içerik sarılmaz ve taşmaz.
    await expect(sayfa.locator('.tc-pyq-pano-sat')).toHaveCount(3);
    await expect(sayfa.locator('dt')).toHaveCount(0);
    const olc = await sayfa.evaluate((el) => {
      const sat = [...el.querySelectorAll<HTMLElement>('.tc-pyq-pano-sat')];
      const kesik = [...el.querySelectorAll<HTMLElement>('.tc-pyq-pano-sat *')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible').length;
      return { tasma: Math.max(...sat.map((r) => r.scrollWidth - r.clientWidth)), sira: new Set(sat.map((r) => Math.round(r.getBoundingClientRect().top))).size, genislik: el.scrollWidth - el.clientWidth, kesik };
    });
    // Normal yazıda hiçbir yazı kesilmez; büyük yazıda 360 px'e sığmayan ikincil yazı (süre · tezgâh · adet) üç noktayla kısalır ama satır taşmaz ve sarılmaz.
    expect({ ...olc, kesik: buyukYazi ? 0 : olc.kesik }).toEqual({ tasma: 0, sira: 3, genislik: 0, kesik: 0 });
    const kutu = (await sayfa.boundingBox())!;
    expect(kutu.height).toBeLessThan(boy * 0.4);
    // Seçili satır sayfanın üstünde görünür: örtülmez (kaydırma bitince).
    await expect.poll(async () => { const r = await satir.boundingBox(), s = await sayfa.boundingBox(); return r !== null && s !== null && r.y + r.height <= s.y + 1 && r.y >= 0; }, { timeout: 5_000 }).toBe(true);
    // Dokunma hedefleri en az 44 px.
    for (const dugme of [sayfa.getByRole('button', { name: 'Adım bilgisini kapat' }), sayfa.getByRole('button', { name: 'Ayrıntı' }), sayfa.getByRole('button', { name: 'Böl', exact: true })]) {
      const k = (await dugme.boundingBox())!;
      expect(k.height).toBeGreaterThanOrEqual(44);
      expect(k.width).toBeGreaterThanOrEqual(44);
    }
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await resim('kucuk');
    await sayfa.getByRole('button', { name: 'Ayrıntı' }).click();
    await expect(sayfa.locator('dt').first()).toBeVisible();
    const genis = (await sayfa.boundingBox())!;
    expect(genis.height).toBeGreaterThan(kutu.height * 2);
    expect(genis.height).toBeLessThanOrEqual(boy * 0.7 + 1);
    for (const dugme of [sayfa.getByRole('button', { name: 'Birleştir' }), sayfa.getByRole('button', { name: 'Bölmeyi yönet' })]) {
      await dugme.scrollIntoViewIfNeeded();
      await expect(dugme).toBeVisible();
      expect((await dugme.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await resim('genis');
    expect(ag.hatalar).toEqual([]);
  });
}
