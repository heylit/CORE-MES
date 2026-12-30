import type { Locator, Page, Route } from '@playwright/test';
import { bakisSec, kipSec } from './kokpit-gorunum.ts';
import { ac5518, sunucu } from './kokpit-sira-sunucusu.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 5518 hemen taşıma: bırakılan iş onay sorulmadan yeni yerinde çizilir, saatini sunucu hesaplayınca alır; ret, düşen hesap, kayıp cevap ve
// Geri al kişinin yaptığını kaybetmez. Çalışma ve taslak ağ katmanında uydurmadır (ORN- veri); veritabanına yazılmaz.
test.use({ hesap: 'ornek.yonetici' });

const RED = (r: Route) => r.fulfill({ status: 422, json: { kod: 'GECERSIZ', mesaj: 'Makine bu işe uygun değil.' } });
// İşi komşusunun soluna bırakır.
async function onune(page: Page, tahta: Locator, id: string, komsu: string): Promise<void> {
  const k = (await tahta.locator(`[data-is="${id}"]`).boundingBox())!, h = (await tahta.locator(`[data-is="${komsu}"]`).boundingBox())!;
  await page.mouse.move(k.x + 6, k.y + k.height / 2);
  await page.mouse.down();
  await page.mouse.move(h.x + h.width * 0.25, h.y + h.height / 2, { steps: 8 });
  await page.mouse.up();
}
const sirasi = (tahta: Locator, m: string) => tahta.locator(`[data-satir="${m}"] [data-is]`).evaluateAll((l) => l.map((x) => [(x as HTMLElement).dataset['is'], x.getBoundingClientRect().x] as const).sort((a, b) => a[1] - b[1]).map(([id]) => id));
const acKapi = () => { let ac: () => void = () => undefined; const bekle = new Promise<void>((t) => { ac = t; }); return { ac: () => { ac(); }, bekle }; };
const resim = async (page: Page, ad: string, proje: string) => { if (process.env['TMIV2_EKRAN_GORUNTU']) await page.screenshot({ path: `${process.env['TMIV2_EKRAN_GORUNTU']}/5518-${ad}-${proje}.png` }); };

test('Kokpit 5518 hemen: üç taşıma beklemeden, ortadaki ret: birincisi yerinde kalır, ötekiler eski yerinde, şerit nedeni yazar; yenileyince aynı', async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name === 'g360', '360: tahta yok');
  const s = await sunucu(page, true), { tahta } = await ac5518(page, ac), serit = page.locator('[data-tasima]'), kapi = acKapi();
  const kapiDugmesi = page.locator('[data-yayin-kapisi] > button').first();
  s.komutKancasi = async (_, r) => { if (s.komutlar.length === 1) { await kapi.bekle; return false; } if (s.komutlar.length === 2) { await RED(r); return true; } return false; };
  const satirlar = () => tahta.locator('[data-satir]').evaluateAll((l) => l.map((x) => (x as HTMLElement).offsetTop)), once = await satirlar();
  await onune(page, tahta, 'D.a1', 'B.a1');
  // Sunucu cevap vermeden yeni yerinde; satırlar oynamaz; saati bilinmeyen iş saat yazmaz.
  expect(await sirasi(tahta, 'M1')).toEqual(['A.a1', 'D.a1', 'B.a1', 'C.a1']);
  await expect(serit).toHaveAttribute('data-tasima', 'hesap');
  await expect(kapiDugmesi).toBeDisabled();
  expect(await satirlar()).toEqual(once);
  await onune(page, tahta, 'C.a1', 'A.a1');
  await onune(page, tahta, 'B.a1', 'D.a1');
  await expect(serit).toContainText('3 taşıma: Saatler hesaplanıyor');
  expect(await sirasi(tahta, 'M1')).toEqual(['C.a1', 'A.a1', 'B.a1', 'D.a1']);
  await resim(page, 'hesap', bilgi.project.name);
  kapi.ac();
  await expect(serit).toHaveAttribute('data-tasima', 'red');
  await expect(serit).toContainText(/eski yerine döndü\. Makine bu işe uygun değil\. Ardından yaptığınız 1 değişiklik de yazılmadı\./);
  await expect.poll(() => sirasi(tahta, 'M1')).toEqual(['A.a1', 'D.a1', 'B.a1', 'C.a1']);
  expect(s.komutlar).toHaveLength(2);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await resim(page, 'red', bilgi.project.name);
  // Reddin nedeni hesap bitince de durur; Tamam kapatır.
  await expect.poll(() => s.satirlar.at(-1)?.komut.tur).toBe('diz');
  await expect(serit).toHaveAttribute('data-tasima', 'red');
  await serit.getByRole('button', { name: 'Tamam' }).click();
  await expect(serit).toHaveCount(0);
  await page.reload();
  await expect.poll(() => sirasi(tahta, 'M1'), { timeout: 20_000 }).toEqual(['A.a1', 'D.a1', 'B.a1', 'C.a1']);
});

test('Kokpit 5518 hemen: hesap düşerse taşıma durur, Canlıya al kapalı; Yeniden hesapla bitirir ve geç kalan emir şeritte tıklamadan görünür', async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name === 'g360', '360: tahta yok');
  const s = await sunucu(page, true);
  // B 24. saatte biter; önüne iş girince 30'da biter, termini 25'tir.
  s.termin = { B: '2026-10-20 01:00' };
  const { tahta } = await ac5518(page, ac), serit = page.locator('[data-tasima]');
  const kapiDugmesi = page.locator('[data-yayin-kapisi] > button').first();
  s.hesapKancasi = async (n, r) => { if (n > 1) return false; await r.fulfill({ status: 422, json: { kod: 'GECERSIZ', mesaj: 'Hesap yarıda kaldı.' } }); return true; };
  await onune(page, tahta, 'D.a1', 'B.a1');
  await expect(serit).toHaveAttribute('data-tasima', 'hesaplanamadi');
  await expect(serit).toContainText('Sıra kaydedildi, saatler hesaplanamadı. Hesap yarıda kaldı.');
  expect(await sirasi(tahta, 'M1')).toEqual(['A.a1', 'D.a1', 'B.a1', 'C.a1']);
  await expect(kapiDugmesi).toBeDisabled();
  await expect(serit.getByRole('button', { name: 'Geri al' })).toBeEnabled();
  await resim(page, 'hesaplanamadi', bilgi.project.name);
  await serit.getByRole('button', { name: 'Yeniden hesapla' }).click();
  await expect(serit).toHaveAttribute('data-tasima', 'sonuc');
  await expect(serit).toHaveAttribute('data-ton', 'uyari');
  await expect(serit).toContainText(/Geç kalan: .*B.* \(5 sa\)/);
  await expect(kapiDugmesi).toBeEnabled();
  expect(s.komutlar).toHaveLength(1);
  // Taşınan iş yerinde çerçevelidir, sonra çerçeve kalkar.
  await expect(tahta.locator('[data-is="D.a1"]')).toHaveAttribute('data-tasindi', '');
  await resim(page, 'gec', bilgi.project.name);
  await expect(tahta.locator('[data-is="D.a1"][data-tasindi]')).toHaveCount(0, { timeout: 8_000 });
  // Emri geç bırakan taşımada soru çıkmaz.
  await expect(page.getByText('Yine de taşı')).toHaveCount(0);
});

test('Kokpit 5518 hemen: hesap işi istenen yere koyamazsa şerit gerçek saatini ve tutmadığını sarı yazar', async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name === 'g360', '360: tahta yok');
  const s = await sunucu(page, true), { tahta } = await ac5518(page, ac), serit = page.locator('[data-tasima]');
  s.kayan = { 'D.a1': 44 };
  await onune(page, tahta, 'D.a1', 'B.a1');
  await expect(serit).toHaveAttribute('data-tasima', 'sonuc');
  await expect(serit).toHaveAttribute('data-ton', 'uyari');
  await expect(serit).toContainText(/D .*: ORN-T1, 20\.10 Sal 20:00\./);
  await expect(serit).toContainText(/İstenen yer \(B .* işinin önü\) tutmadı: .+\./);
  expect(await sirasi(tahta, 'M1')).toEqual(['A.a1', 'B.a1', 'C.a1', 'D.a1']);
  // İş görünümün dışına düştüyse tahta ona kayar.
  await expect(tahta.locator('[data-is="D.a1"]')).toBeInViewport({ ratio: 0.9 });
  await page.waitForTimeout(500);
  await resim(page, 'tutmadi', bilgi.project.name);
});

test('Kokpit 5518 hemen: dolu tahtada iş seçiliyken sipariş paneli şeridin düğmelerini örtmez', async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name === 'g360', '360: tahta yok');
  const s = await sunucu(page, true), { tahta } = await ac5518(page, ac), serit = page.locator('[data-tasima]');
  // İki makineli örnek tahta uzun satırla ekranı doldurur.
  await page.addStyleTag({ content: '.tc-pyq-tahta .tc-pyq-satir { min-height: 190px; }' });
  s.komutKancasi = async (_, r) => { await RED(r); return true; };
  await tahta.locator('[data-is="D.a1"]').click();
  await onune(page, tahta, 'D.a1', 'B.a1');
  await expect(serit).toHaveAttribute('data-tasima', 'red');
  await expect(page.locator('.tc-pyq-ozet-pano')).toBeVisible();
  const kutu = (await serit.boundingBox())!, panel = (await page.locator('.tc-pyq-ozet-pano').boundingBox())!;
  if (bilgi.project.name === 'g768') expect(panel.y + panel.height).toBeLessThanOrEqual(kutu.y);
  await resim(page, 'panel-serit', bilgi.project.name);
  await serit.getByRole('button', { name: 'Tamam' }).click({ timeout: 5_000 });
  await expect(serit).toHaveCount(0);
});

test('Kokpit 5518 hemen: komut yazılıp cevap kaybolunca iş yeni yerinde kalır, "döndü" yazmaz, komut bir kez yazılır', async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name === 'g360', '360: tahta yok');
  test.setTimeout(60_000);
  const s = await sunucu(page, true), { tahta } = await ac5518(page, ac), serit = page.locator('[data-tasima]'), gorulen: string[] = [];
  s.komutKancasi = async (k, r) => { if (s.komutlar.length === 1) s.yaz(k, 'istasyon-sira'); gorulen.push(r.request().headers()['istek-kimligi'] ?? ''); await r.abort('connectionreset'); return true; };
  await onune(page, tahta, 'D.a1', 'B.a1');
  await expect(serit).toHaveAttribute('data-tasima', 'sonuc', { timeout: 20_000 });
  await expect(serit).not.toContainText('döndü');
  expect(await sirasi(tahta, 'M1')).toEqual(['A.a1', 'D.a1', 'B.a1', 'C.a1']);
  expect(s.satirlar.filter((x) => x.komut.tur !== 'diz')).toHaveLength(1);
  // Yeniden denemeler aynı istektir: sunucu ikinci kez yazmaz.
  expect(new Set(gorulen).size).toBe(1);
});

test('Kokpit 5518 hemen: sırada bekleyen taşıma Geri al ile düşer, yenileyince de dönmez; hesap uzun sürerken tahta ve Geri al çalışır', async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name === 'g360', '360: tahta yok');
  const s = await sunucu(page, true), { tahta } = await ac5518(page, ac), serit = page.locator('[data-tasima]'), kapi = acKapi(), hesap = acKapi();
  s.komutKancasi = async () => { if (s.komutlar.length === 1) await kapi.bekle; return false; };
  s.hesapKancasi = async () => { await hesap.bekle; return false; };
  await onune(page, tahta, 'D.a1', 'B.a1');
  await onune(page, tahta, 'C.a1', 'A.a1');
  await serit.getByRole('button', { name: 'Geri al' }).click();
  expect(await sirasi(tahta, 'M1')).toEqual(['A.a1', 'D.a1', 'B.a1', 'C.a1']);
  kapi.ac();
  await expect.poll(() => s.hesap).toBeGreaterThan(0);
  expect(s.komutlar.map((k) => k['isId'])).toEqual(['D.a1']);
  // Hesap sürerken yeni taşıma da Geri al da kabul edilir, kişi ret görmez.
  await onune(page, tahta, 'B.a1', 'A.a1');
  await expect.poll(() => s.komutlar.map((k) => k['isId'])).toEqual(['D.a1', 'B.a1']);
  expect(await sirasi(tahta, 'M1')).toEqual(['B.a1', 'A.a1', 'D.a1', 'C.a1']);
  await serit.getByRole('button', { name: 'Geri al' }).click();
  await expect.poll(() => sirasi(tahta, 'M1')).toEqual(['A.a1', 'D.a1', 'B.a1', 'C.a1']);
  hesap.ac();
  await expect(page.locator('[data-yayin-kapisi] > button').first()).toBeEnabled();
  await expect(page.locator('[data-tasima="red"]')).toHaveCount(0);
  await page.reload();
  await expect.poll(() => sirasi(tahta, 'M1'), { timeout: 20_000 }).toEqual(['A.a1', 'D.a1', 'B.a1', 'C.a1']);
  expect(s.satirlar.filter((x) => x.komut.tur !== 'diz').map((x) => x.komut['isId'])).toEqual(['D.a1']);
});

test('Kokpit 5518 hemen: Geri al cevabı gecikirken şerit "Geri alınıyor" yazar, düğmesi yoktur ve sayı düşer; cevap gelince iş eski yerinde', async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name === 'g360', '360: tahta yok');
  const s = await sunucu(page, true), { kokpit, tahta } = await ac5518(page, ac), serit = page.locator('[data-tasima]'), kapi = acKapi();
  await onune(page, tahta, 'D.a1', 'B.a1');
  await expect(serit).toHaveAttribute('data-tasima', 'sonuc');
  s.geriKancasi = () => kapi.bekle;
  await serit.getByRole('button', { name: 'Geri al' }).click();
  await expect(serit).toHaveText('Geri alınıyor');
  await expect(serit.getByRole('button')).toHaveCount(0);
  await expect(kokpit.locator('.tc-pyq-geri-dugme')).toHaveCount(0);
  await resim(page, 'geri', bilgi.project.name);
  kapi.ac();
  await expect(serit).toHaveCount(0);
  expect(await sirasi(tahta, 'M1')).toEqual(['A.a1', 'B.a1', 'C.a1']);
  expect(s.satirlar).toEqual([]);
});

test('Kokpit 5518 hemen: kanbanda art arda ok tek komut ve tek Geri al, odak kartta kalır; telefonda tabloda ↑ ↓ aynıdır', async ({ page, ac }, bilgi) => {
  const s = await sunucu(page, true), telefon = bilgi.project.name === 'g360', serit = page.locator('[data-tasima]');
  await page.clock.setSystemTime(new Date('2026-10-19T10:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  await bakisSec(kokpit, 'Emirler'); await kipSec(kokpit, telefon ? 'Tablo' : 'Kanban');
  const liste = kokpit.getByRole('region', { name: 'Plan sırası' });
  if (telefon) {
    const yukari = liste.locator('[data-ps-satir="k:C"]').getByRole('button', { name: /bir sıra yukarı/ });
    await yukari.click(); await yukari.click();
  } else {
    const kart = liste.locator('[data-kanban-kart="k:C"], [data-kanban-kart="e:C"]').first();
    await kart.focus();
    await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp');
    await expect(kart).toBeFocused();
  }
  expect(s.komutlar).toEqual([]);
  await expect(serit).toHaveAttribute('data-tasima', 'hesap');
  await expect.poll(() => s.komutlar.length).toBe(1);
  await expect(serit).toHaveAttribute('data-tasima', 'sonuc');
  expect(s.komutlar).toHaveLength(1);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await resim(page, 'ok', bilgi.project.name);
  await serit.getByRole('button', { name: 'Geri al' }).click();
  await expect.poll(() => s.satirlar.length).toBe(0);
});

test('Kokpit 5518 hemen: başkası planı değiştirip seçim beklerken tahta taşımaz, nedeni şeritte; sahada başlayan işin uyarısı şeritte, taşıma açık', async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name === 'g360', '360: tahta yok');
  const s = await sunucu(page), serit = page.locator('[data-tasima]');
  let secim = true;
  await page.route('**/api/plan/planlama-calismasi/canli-farki?*', (r) => r.fulfill({ json: {
    planSurumu: 3, ayni: false, yayinda: false, guncel: true, tasinan: 1, tezgah: 1, sira: 0, yeni: 0, eksik: 0, yazilamaz: { sayi: 0, liste: [] }, isler: [],
    gonderme: { calismaSurumu: 1, taslakSurumu: s.surum, komut: 1, bozuk: [], secim },
  } }));
  s.yaz({ tur: 'istasyon-sira', tezgah: 'M1', isId: 'D.a1', sira: ['A.a1', 'D.a1'] }, 'Taşıma');
  s.satirlar[0]!.uyari = 'ORN-D OP 1 sahada başladı; sahadaki yerinde kalır.';
  const { tahta } = await ac5518(page, ac);
  await expect(serit).toHaveAttribute('data-tasima', 'kapali');
  await expect(serit).toContainText('Başkası planı değiştirdi');
  await onune(page, tahta, 'C.a1', 'A.a1');
  await page.waitForTimeout(400);
  expect(s.komutlar).toEqual([]);
  await resim(page, 'secim', bilgi.project.name);
  secim = false;
  await ac5518(page, ac);
  await expect(serit).toHaveAttribute('data-tasima', 'uyari', { timeout: 20_000 });
  await expect(serit).toContainText('sahada başladı');
  await onune(page, tahta, 'C.a1', 'A.a1');
  await expect.poll(() => s.komutlar.map((k) => k['isId'])).toEqual(['C.a1']);
});
