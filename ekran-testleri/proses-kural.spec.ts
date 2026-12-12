import { randomUUID } from 'node:crypto';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// Operasyon kuralları (4406, CAPP K2): atölyenin "özellik → operasyon" tablosu. Ön rotayı yazan kural ekler ve düzenler (pasif yapar,
// silmez); yalnız okuyan listeyi görür, Kural ekle ve Düzenle görmez. Kurallar her koşuda eklenir: satır benzersiz kelimeyle bulunur.
// 360, 768 ve 1280'de sayfa ve form yana taşmaz. Ön rota formunda "Kurallardan öner" (D5): şartname notundaki kelime öneri verir,
// seçilen operasyon forma eklenir; son OP 9990 iken sığmayan eklenmez, pencere önceden söyler.

interface Tip { id: number; kod: string; ad: string }

test.describe('ön rotayı yazan', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('kural ekle ve düzenle: koşula göre alan, canlı cümle; pasif yapılan kural işaretli kalır; taşma yok', async ({ page, ag, ac }, bilgi) => {
    const s = await page.request.get(`${ADRES}/api/proses/on-rota-secenekleri`);
    expect(s.ok(), await s.text()).toBe(true);
    const tip = ((await s.json()) as { operasyonTipleri: Tip[] }).operasyonTipleri[0];
    test.skip(tip === undefined, 'örnek veride aktif operasyon tipi yok');
    const ek = randomUUID().slice(0, 6);
    const eski = `ornek${ek}`;
    const c = await page.request.post(`${ADRES}/api/proses/operasyon-kurallari/ekle`, {
      headers: { 'istek-kimligi': randomUUID() }, data: { sira: 10, kosul: 'metin', esik: null, deger: eski, operasyonTipiId: tip!.id, tanim: null },
    });
    expect(c.ok(), await c.text()).toBe(true);

    await ac('/proses/operasyon-kurallari');
    await expect(page.getByRole('table', { name: 'Operasyon kuralları' })).toBeVisible();
    await page.getByRole('button', { name: 'Kural ekle' }).click();
    const f = page.getByRole('dialog', { name: 'Yeni operasyon kuralı' });
    await expect(f.getByLabel('Parça tipi')).toBeVisible();
    await f.getByLabel('Koşul').selectOption('delik-ld');
    await expect(f.getByLabel('L/D eşiği')).toBeVisible();
    await expect(f.getByLabel('Parça tipi')).toHaveCount(0);
    await f.getByLabel('Koşul').selectOption('metin');
    const yeni = `yeni${ek}`;
    await f.getByLabel('Aranan kelime').fill(yeni);
    await f.getByLabel('Önerilen operasyon tipi').selectOption(String(tip!.id));
    await expect(f.getByText(`Ham malzeme, şartname ya da notlarda "${yeni}"`)).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'form açıkken yatay taşma').toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('kural-form.png') });
    await f.getByRole('button', { name: 'Kaydet' }).click();
    await expect(f).toHaveCount(0);
    await expect(page.getByText(`Ham malzeme, şartname ya da notlarda "${yeni}"`)).toBeVisible();

    await page.getByRole('button', { name: `Ham malzeme, şartname ya da notlarda "${eski}": düzenle` }).click();
    const d = page.getByRole('dialog', { name: 'Operasyon kuralı' });
    await d.getByLabel(/Aktif/).uncheck();
    await d.getByRole('button', { name: 'Kaydet' }).click();
    await expect(d).toHaveCount(0);
    const k = await page.request.get(`${ADRES}/api/proses/operasyon-kurallari`);
    const kurallar = ((await k.json()) as { kurallar: { deger: string | null; aktif: boolean; surum: number }[] }).kurallar;
    expect(kurallar.filter((x) => x.deger === eski).map((x) => [x.aktif, x.surum])).toEqual([[false, 2]]);
    expect(kurallar.filter((x) => x.deger === yeni).map((x) => x.aktif)).toEqual([true]);
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });

  test('form alan hatası: eşiksiz L/D kuralı kaydedilmez, hata alanın altında', async ({ page, ag, ac }, bilgi) => {
    await ac('/proses/operasyon-kurallari');
    await page.getByRole('button', { name: 'Kural ekle' }).click();
    const f = page.getByRole('dialog', { name: 'Yeni operasyon kuralı' });
    await f.getByLabel('Koşul').selectOption('delik-ld');
    await f.getByRole('button', { name: 'Kaydet' }).click();
    await expect(f.getByText('Sıfırdan büyük bir eşik girin.')).toBeVisible();
    await expect(f).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('kural-form-hata.png') });
    expect(ag.hatalar).toEqual([]);
  });

  test('ön rotada kurallardan öner: kelime öneri verir, eklenen OP formda; OP 9999 dolunca sığmayan eklenmez; taşma yok', async ({ page, ag, ac }, bilgi) => {
    const s = await page.request.get(`${ADRES}/api/proses/on-rota-secenekleri`);
    const tip = ((await s.json()) as { operasyonTipleri: Tip[] }).operasyonTipleri[0];
    test.skip(tip === undefined, 'örnek veride aktif operasyon tipi yok');
    const kelime = `oner${randomUUID().slice(0, 6)}`;
    const c = await page.request.post(`${ADRES}/api/proses/operasyon-kurallari/ekle`, {
      headers: { 'istek-kimligi': randomUUID() }, data: { sira: 10, kosul: 'metin', esik: null, deger: kelime, operasyonTipiId: tip!.id, tanim: `ORN ${kelime}` },
    });
    expect(c.ok(), await c.text()).toBe(true);

    await ac('/proses/on-rota');
    await page.getByRole('button', { name: 'Yeni ön rota' }).click();
    const d = page.getByRole('dialog', { name: 'Yeni ön rota' });
    await d.getByLabel('Şartname ve standart notu').fill(`ORN şartname ${kelime.toUpperCase()}`);
    await d.getByRole('button', { name: 'Kurallardan öner' }).click();
    const p = page.getByRole('dialog', { name: 'Önerilen operasyonlar · yeni parça' });
    await expect(p.getByText(`Şartname notunda "${kelime}"`)).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'pencere açıkken yatay taşma').toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('oneri-pencere.png') });
    await p.getByRole('button', { name: /operasyonu ekle$/ }).click();
    await expect(p).toHaveCount(0);
    await expect(d.getByRole('group', { name: 'OP 10' }).getByLabel('Tanım')).toHaveValue(`ORN ${kelime}`);

    await d.getByRole('group', { name: 'OP 10' }).getByLabel('OP', { exact: true }).fill('9990');
    await d.getByRole('button', { name: 'Kurallardan öner' }).click();
    await expect(p.getByText('Zaten var').first()).toBeVisible();
    await p.getByRole('checkbox', { name: `${tip!.kod} · ORN ${kelime} ekle` }).check();
    await expect(p.getByText(/öneri sığmadı: ön rota en çok 60 operasyon ve OP 9999 taşır/)).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'sığmadı uyarısında yatay taşma').toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('oneri-sigmadi.png') });
    await p.getByRole('button', { name: 'Kapat' }).last().click();
    await expect(d.getByRole('group', { name: 'OP 9990' })).toBeVisible();
    await expect(d.getByRole('group', { name: /^OP \d+$/ })).toHaveCount(1);
    expect(ag.hatalar).toEqual([]);
  });
});

// Kalite Proses'i okur ama ön rota yazmaz: liste görünür, yazma düğmeleri yok.
test.describe('yalnız okuyan (kalite)', () => {
  test.use({ hesap: 'ornek.kalite' });

  test('liste görünür; Kural ekle ve Düzenle yok; taşma yok', async ({ page, ag, ac }) => {
    await ac('/proses/operasyon-kurallari');
    await expect(page.getByRole('heading', { name: 'Operasyon kuralları' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Operasyon kuralları' }).or(page.getByText(/Henüz kural yok/))).toBeVisible();
    await expect(page.getByRole('button', { name: 'Kural ekle' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /: düzenle$/ })).toHaveCount(0);
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });
});
