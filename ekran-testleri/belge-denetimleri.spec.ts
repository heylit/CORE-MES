import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Browser, Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';
import { oturumDosyasi } from './yollar.ts';

// Belge denetimleri (4881 D2c): tarih eklenir, sonuç yazılır, sonraki planlanır; iki kişi aynı kaydı düzenler; eski kayda yazılamaz.
test.use({ hesap: 'ornek.kalite' });

const SAYFA = '/denetim-hazirlik/yeni/belge-denetimleri';
const ESKI_YOL = 'yerel/kalite-denetim-v4';
const gun = (fark: number): string => new Date(Date.now() + fark * 86_400_000).toISOString().slice(0, 10); // saat-serbest: sunucunun günü gerçek saattir; farklar gün dönümünden uzaktır

async function ikinciKisi(browser: Browser, page: Page): Promise<Page> {
  const dosya = oturumDosyasi('ornek.yonetici');
  const { kisiId } = JSON.parse(readFileSync(dosya, 'utf8')) as { kisiId: number };
  const baglam = await browser.newContext({ storageState: dosya, viewport: page.viewportSize(), locale: 'tr-TR', timezoneId: 'Europe/Istanbul' });
  await baglam.addInitScript((id: number) => {
    localStorage.setItem(`tmi:tanitim:${String(id)}`, '1');
    const bugun = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(Date.now());
    localStorage.setItem('tmi.karsilama', `${String(id)}|${bugun}`);
  }, kisiId);
  return baglam.newPage();
}

test('denetim eklenir, sonucu yazılır, son günü bağlanır, sonraki planlanır; hiçbir adımda yatay taşma yok', async ({ page, ag, ac }, bilgi) => {
  const im = `ORN- ${bilgi.project.name} ${randomUUID().slice(0, 6)}`;
  const tasma = async (yer: string) => { expect((await tasmaOlc(page)).belge, `${yer}: yatay taşma`).toBeLessThanOrEqual(0); };
  await ac(SAYFA);
  await tasma('liste');
  await page.getByRole('button', { name: 'Denetim ekle' }).click();
  const ekle = page.getByRole('dialog', { name: 'Belge denetimi ekle' });
  await ekle.getByRole('combobox', { name: /^Belge/ }).selectOption('iso27001');
  await ekle.getByRole('combobox', { name: /^Denetim/ }).fill(im);
  await ekle.getByLabel('Başlangıç').fill(gun(-3));
  await ekle.getByLabel('Bitiş').fill(gun(-2));
  await ekle.getByLabel('Denetleyen kuruluş').fill('ORN- Kuruluş');
  await tasma('ekleme penceresi');
  await ekle.getByRole('button', { name: 'Kaydet' }).click();
  await expect(ekle).toHaveCount(0);

  const satir = page.getByRole('list', { name: 'Sıradaki denetimler ve son günler' }).getByRole('button').filter({ hasText: im });
  await expect(satir).toContainText('Sonuç girilmedi');
  await satir.click();
  const kayit = page.getByRole('dialog', { name: `ISO 27001 · ${im}` });
  await tasma('kayıt penceresi');
  await kayit.getByRole('button', { name: 'Yapıldı', exact: true }).click();
  const sonuc = page.getByRole('dialog', { name: `ISO 27001 · ${im} yapıldı` });
  await sonuc.getByLabel('Sonuç').fill('ORN- 1 minör');
  await sonuc.getByRole('button', { name: 'Kaydet' }).click();
  await expect(kayit.getByText('ORN- 1 minör')).toBeVisible();

  await kayit.getByRole('button', { name: 'Son gün ekle' }).click();
  const sonGun = page.getByRole('dialog', { name: 'Son gün ekle' });
  await expect(sonGun.getByRole('combobox', { name: /^Teslim edilecek iş/ })).toHaveValue('Düzeltme planının son günü');
  await sonGun.getByRole('button', { name: 'Kaydet' }).click();
  await expect(sonGun).toHaveCount(0);
  await page.goBack();
  await expect(kayit).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Sıradaki denetimler ve son günler' }).getByRole('button').filter({ hasText: `${im} için` })).toContainText('Düzeltme planının son günü');
  await expect(page.getByRole('list', { name: 'Yapılan ve iptal edilenler' }).getByRole('button').filter({ hasText: im })).toBeVisible();
  await tasma('son hâl');
  expect(ag.hatalar).toEqual([]);
});

test('iki kişi aynı kaydı düzenler: ikincisi ilkini ezmez, yenileyip kendi değişikliğini yazar', async ({ page, browser, ac }, bilgi) => {
  const im = `ORN- cift ${bilgi.project.name} ${randomUUID().slice(0, 6)}`;
  await ac(SAYFA);
  const id = await page.evaluate(async ([tur, tarih]) => {
    const c = await fetch('/api/denetim-hazirlik/belge-denetimleri', {
      method: 'POST', headers: { 'content-type': 'application/json', 'istek-kimligi': crypto.randomUUID() },
      body: JSON.stringify({ belge: 'as9100', tur, sonGun: false, ustId: null, baslangic: tarih, bitis: tarih, kurulus: null, aciklama: null, sonGunler: [] }),
    });
    const l = await c.json() as { denetimler: { id: number; tur: string }[] };
    return l.denetimler.find((d) => d.tur === tur)!.id;
  }, [im, gun(60)] as const);
  const b = await ikinciKisi(browser, page);
  for (const p of [page, b]) {
    await p.goto(`${ADRES}${SAYFA}?kayit=${String(id)}`, { waitUntil: 'domcontentloaded' });
    await p.getByRole('dialog', { name: `AS9100 · ${im}` }).getByRole('button', { name: 'Düzenle' }).click();
  }
  const [pa, pb] = [page, b].map((p) => p.getByRole('dialog', { name: 'Kaydı düzenle' })) as [ReturnType<Page['getByRole']>, ReturnType<Page['getByRole']>];
  await pa.getByLabel('Denetleyen kuruluş').fill('ORN- Kuruluş');
  await pa.getByRole('button', { name: 'Kaydet' }).click();
  await expect(pa).toHaveCount(0);
  await pb.getByLabel('Açıklama').fill('ORN- ikinci');
  await pb.getByRole('button', { name: 'Kaydet' }).click();
  await pb.getByRole('button', { name: 'Kaydı yenile' }).click();
  await expect(pb.getByLabel('Denetleyen kuruluş')).toHaveValue('ORN- Kuruluş');
  await pb.getByLabel('Açıklama').fill('ORN- ikinci');
  await pb.getByRole('button', { name: 'Kaydet' }).click();
  await expect(pb).toHaveCount(0);
  const kayit = b.getByRole('dialog', { name: `AS9100 · ${im}` });
  await expect(kayit.getByText('ORN- Kuruluş')).toBeVisible();
  await expect(kayit.getByText('ORN- ikinci')).toBeVisible();
  await b.context().close();
});

test('eski kayıttaki tarihler bir kez kopyalanır; eski kayda yazma reddedilir ve kayıt aynı kalır', async ({ page, ac }) => {
  await ac(SAYFA);
  const sonuc = await page.evaluate(async (yol) => {
    const json = { 'content-type': 'application/json', 'istek-kimligi': crypto.randomUUID() };
    const oku = async () => await (await fetch(`/api/denetim-hazirlik/belge?yol=${encodeURIComponent(yol)}`)).json() as { belge: { surum: number; veri: object } };
    const once = await oku();
    const aktar = async () => await (await fetch('/api/denetim-hazirlik/belge-denetimleri/aktar', { method: 'POST', headers: { ...json, 'istek-kimligi': crypto.randomUUID() }, body: '{}' })).json() as { aktarilan: number; liste: { eski: { bekleyen: string[] } } };
    await aktar();
    const ikinci = await aktar();
    const yaz = await fetch('/api/denetim-hazirlik/belge/yaz', { method: 'POST', headers: json, body: JSON.stringify({ yol, kip: 'tam', veri: { deger: '{}' }, beklenenSurum: once.belge.surum }) });
    return { once, sonra: await oku(), ikinci, durum: yaz.status, ileti: await yaz.text() };
  }, ESKI_YOL);
  expect(sonuc.ikinci.aktarilan).toBe(0);
  expect(sonuc.ikinci.liste.eski.bekleyen).toEqual([]);
  expect(sonuc.durum).toBe(403);
  expect(sonuc.ileti).toContain('salt okunur');
  expect(sonuc.sonra).toEqual(sonuc.once);
  await ac(SAYFA);
  await expect(page.getByRole('button', { name: 'Tarihleri kopyala' })).toHaveCount(0);
  // Örnek verideki planlı gözetim denetimi yeni listededir.
  await expect(page.getByRole('list', { name: 'Sıradaki denetimler ve son günler' }).getByRole('button').filter({ hasText: '1. gözetim' }).first()).toBeVisible();
});

test.describe('okuyan kişi', () => {
  test.use({ hesap: 'ornek.planlama' });
  test('tarihleri görür, yazma düğmesi görmez', async ({ page, ag, ac }) => {
    await ac(SAYFA);
    await expect(page.getByRole('heading', { name: 'Sıradaki denetimler ve son günler' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^(Denetim ekle|Tarihleri kopyala)$/ })).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
  });
});
