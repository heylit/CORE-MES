import { siradakiSahte } from './kalite-siradaki-is-sahte.ts';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 4877 D2: hatalı parça, gelen malzeme ve dış işlem dönüşü Kalite işleri listesinde biter; bitince sıradaki açılır. Cevaplar sahte ve
// sentetiktir; gerçek uçlar sunucu testlerindedir (hatali-karar, giris-kontrolu).

test.use({ hesap: 'ornek.yonetici' });

for (const buyuk of [false, true]) {
  test(`Kalite işleri: iş listede biter, sıradaki açılır${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    const kararlar = await siradakiSahte(page);
    await ac('/kalite-merkezi');
    const liste = page.getByRole('region', { name: 'Kalite işleri' });
    await liste.getByRole('row').filter({ hasText: 'ORN-UE-0201' }).getByRole('button', { name: 'Karar ver' }).click();

    const ilk = page.getByRole('dialog', { name: 'Hatalı parça · ORN-UE-0201 · Op 20' });
    await ilk.getByRole('button', { name: /^Hurda/ }).click();
    await ilk.getByRole('button', { name: 'Majör' }).click();
    await expect(ilk.getByRole('button', { name: 'Kurula gönder, Hurda: 5 adet' })).toBeInViewport({ ratio: 1 });
    await expect(ilk.getByText(/Karar, kurul imzaları tamamlanınca uygulanır/)).toBeInViewport({ ratio: 1 });
    await expect(ilk.getByText(/Kurul imzası toplanacak: .*son imza Müdür/)).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBe(0);
    // Hızlı çift dokunuş yalnız bu işe yazar.
    await ilk.getByRole('button', { name: 'Kurula gönder, Hurda: 5 adet' }).dblclick();

    const ikinci = page.getByRole('dialog', { name: 'Hatalı parça · ORN-UE-0202 · Op 20' });
    await expect(ikinci.getByText(/ORN-UE-0201: 5 adet hurda kararı kurula gönderildi; imza bekleyen: Üretim/)).toBeInViewport({ ratio: 1 });
    await ikinci.getByRole('button', { name: /^Rework/ }).click();
    await ikinci.getByRole('button', { name: 'Minör' }).click();
    await ikinci.getByRole('button', { name: 'Planlamaya öner: 3 adet' }).click();

    // Liste öncelik sırasındadır; gelen malzeme ve dış işlem dönüşü sırayla açılır.
    const gkk = page.getByRole('dialog', { name: /^Giriş kontrolü · ORN-MK-0001/ });
    const durum = gkk.getByText(/kontrole bakılmadı; sonucu siz seçin\./);
    const once = Number.parseInt((await durum.textContent())!, 10);
    await expect(durum).toBeInViewport({ ratio: 1 });
    await gkk.getByRole('button', { name: 'Kalanı uygun' }).click();
    // Kart ölçüsü girilmediği için Kabul seçili gelmez.
    await expect.poll(async () => Number.parseInt((await durum.textContent())!, 10)).toBeLessThan(once);
    await expect(durum).toBeInViewport({ ratio: 1 });
    await gkk.getByRole('group', { name: 'GKK sonucu' }).getByRole('button', { name: /^Kabul/ }).click();
    await expect(gkk.getByText('120 kg kabul.')).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
    await gkk.getByRole('button', { name: "GKK'yı kaydet" }).click();
    await page.getByRole('dialog', { name: "GKK'yı kaydet" }).getByRole('button', { name: 'Kaydet' }).click();

    const fason = page.getByRole('dialog', { name: 'Fason dönüşü kararı · ORN-UE-0207 · Op 30' });
    await fason.getByRole('button', { name: 'Tamamı serbest (24)' }).click();
    await expect(fason.getByRole('button', { name: 'Kararı yaz (24 adet)' })).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
    await fason.getByRole('button', { name: 'Kararı yaz (24 adet)' }).click();

    await expect(page.getByText(/Burada bitirilecek başka iş kalmadı/)).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(kararlar).toEqual([
      { is: 'hatali 1', karar: 'hurda', ciddiyet: 'Majör' }, { is: 'hatali 2', karar: 'rework', ciddiyet: 'Minör' },
      { is: 'gkk', kabul: '120', hatali: '0' }, { is: 'fason', serbest: 24, sartli: 0, red: 0 },
    ]);
  });
}

for (const buyuk of [false, true]) {
  test(`Kalite işleri: hatalı partinin bir kısmına karar klavyeyle verilir, kalan aynı yerde açılır${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    const kararlar = await siradakiSahte(page);
    await ac('/kalite-merkezi');
    await page.getByRole('region', { name: 'Kalite işleri' }).getByRole('row').filter({ hasText: 'ORN-UE-0201' }).getByRole('button', { name: 'Karar ver' }).click();
    const panel = page.getByRole('dialog', { name: 'Hatalı parça · ORN-UE-0201 · Op 20' });
    const adet = panel.getByLabel('Karar verilecek adet');
    await adet.focus();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('2');
    await expect(panel.getByText('3 adet karar bekler', { exact: true })).toBeInViewport({ ratio: 1 });
    for (const ad of [/^Hurda/, 'Minör']) {
      await panel.getByRole('button', { name: ad }).focus();
      await page.keyboard.press('Space');
    }
    const yaz = panel.getByRole('button', { name: 'Hurda: 2 adet' });
    await expect(yaz).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
    await yaz.focus();
    await page.keyboard.press('Enter');

    await expect(panel.getByText(/2 adet hurdaya ayrıldı.*3 adet karar bekliyor/)).toBeInViewport({ ratio: 1 });
    await expect(panel.getByText(/^Etiket Basılacaklar'da \(yazıcı seçili değil\)/)).toBeInViewport({ ratio: 1 });
    await expect(adet).toHaveValue('3');
    expect((await tasmaOlc(page)).belge).toBe(0);
    await panel.getByRole('button', { name: /^Rework/ }).click();
    await panel.getByRole('button', { name: 'Minör' }).click();
    await panel.getByRole('button', { name: 'Planlamaya öner: 3 adet' }).click();
    await expect(page.getByRole('dialog', { name: 'Hatalı parça · ORN-UE-0202 · Op 20' })).toBeVisible();
    expect(kararlar).toEqual([
      { is: 'hatali 1', karar: 'hurda', ciddiyet: 'Minör', adet: 2, beklenenAdet: 5 }, { is: 'hatali 1', karar: 'rework', ciddiyet: 'Minör' },
    ]);
  });
}
