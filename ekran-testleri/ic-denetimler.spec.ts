import { randomUUID } from 'node:crypto';
import { expect, tasmaOlc, test } from './ortak.ts';

// İç denetimin yürütülmesi (4881 D2b): planla, başlat, cevapla, fotoğraf ekle, bitir. Her genişlik kendi listesiyle kendi denetimini açar.
test.describe('4881 iç denetimler', () => {
  test.use({ hesap: 'ornek.kalite' });

  test('planlanan denetim başlar, soru soru cevaplanır, bulguya fotoğraf eklenir, biter; hiçbir adımda yatay taşma yok', async ({ page, ag, ac }, bilgi) => {
    const liste = `ORN- Yürütme ${bilgi.project.name} ${randomUUID().slice(0, 6)}`;
    const tasma = async (yer: string) => { expect((await tasmaOlc(page)).belge, `${yer}: yatay taşma`).toBeLessThanOrEqual(0); };
    await ac('/denetim-hazirlik/yeni/ic-denetimler');
    // Yayımlanmış soru listesi uçtan hazırlanır: yazma ekranının kendi testi vardır.
    await page.evaluate(async (ad) => {
      const gonder = async (yol: string, govde: object) => {
        const c = await fetch(`/api/denetim-hazirlik/soru-listeleri${yol}`, { method: 'POST', headers: { 'content-type': 'application/json', 'istek-kimligi': crypto.randomUUID() }, body: JSON.stringify(govde) });
        if (!c.ok) throw new Error(await c.text());
        return await c.json() as { id: number; surum: number };
      };
      const l = await gonder('', { ad, departmanNo: null });
      const sorular = ['ORN- Onaylı tedarikçi listesi güncel mi?', 'ORN- Gelen malzeme etiketli mi?', 'ORN- Ölçü aletleri geçerli mi?'].map((metin) => ({ metin, maddeler: [{ belge: 'iso9001', madde: '8.4' }] }));
      const t = await gonder(`/${String(l.id)}/taslak`, { surum: l.surum, sorular });
      await gonder(`/${String(l.id)}/yayimla`, { surum: t.surum });
    }, liste);
    await ac('/denetim-hazirlik/yeni/ic-denetimler');
    await tasma('liste');

    await page.getByRole('button', { name: 'Denetim planla' }).click();
    const plan = page.getByRole('dialog', { name: 'Denetim planla' });
    // Kişi kendi bölümünün denetimini yürütemez (ornek.kalite Kalite'dedir).
    const bolumler = await plan.getByLabel('Bölüm').getByRole('option').allTextContents();
    await plan.getByLabel('Bölüm').selectOption({ label: bolumler.slice(1).find((b) => !b.includes('Kalite'))! });
    await plan.getByLabel('Soru listesi').selectOption({ label: liste });
    await plan.getByLabel('Denetçi').selectOption({ index: 1 });
    await tasma('plan penceresi');
    const cevap = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/ic-denetimler'));
    await plan.getByRole('button', { name: 'Kaydet' }).click();
    const { id, no } = await (await cevap).json() as { id: number; no: string };
    await page.getByRole('list', { name: 'Sıradaki denetimler' }).getByRole('button').filter({ hasText: `${no} ·` }).click();
    await expect(page).toHaveURL(new RegExp(`denetim=${String(id)}$`));
    await page.getByRole('button', { name: 'Başlat', exact: true }).click();

    await expect(page.getByRole('heading', { name: 'Soru 1 / 3' })).toBeVisible();
    await tasma('soru');
    await page.getByRole('button', { name: 'Uygun', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Soru 2 / 3' })).toBeVisible();
    await page.getByRole('button', { name: 'Uygun değil', exact: true }).click();
    await page.getByLabel('Ne görüldü').fill('ORN- Rafta etiketsiz iki kutu var.');
    await page.getByRole('button', { name: /^Sorumlu/ }).click();
    await page.getByRole('listbox').getByRole('option').first().click();
    await tasma('bulgu formu');
    await page.getByRole('button', { name: 'Kaydet', exact: true }).click();

    // Resim tarayıcıda üretilir: fotoğraf yüklenmeden önce tuvale yeniden çizilir, tek noktalık dosya bunu sınamaz.
    const png = await page.evaluate(() => {
      const t = document.createElement('canvas'); t.width = 320; t.height = 240;
      const c = t.getContext('2d')!; c.fillStyle = 'silver'; c.fillRect(0, 0, 320, 240); c.fillStyle = 'black'; c.fillText('ORN- fotograf', 40, 120);
      return t.toDataURL('image/png').split(',')[1]!;
    });
    await page.getByLabel('Fotoğraf seç').setInputFiles({ name: 'ORN- raf.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    const resim = page.getByRole('list', { name: 'Fotoğraflar' }).getByRole('img', { name: 'Fotoğraf 1' });
    await expect(resim).toBeVisible();
    await expect.poll(() => resim.evaluate((r: HTMLImageElement) => r.naturalWidth)).toBe(320);
    await tasma('fotoğraf');

    // Ara verilir; dönünce ilk cevapsız sorudan sürer.
    await page.getByRole('button', { name: 'Ara ver' }).click();
    const satir = page.getByRole('list', { name: 'Sıradaki denetimler' }).getByRole('listitem').filter({ hasText: `${no} ·` });
    await expect(satir).toContainText('Sürüyor: 2 / 3');
    await satir.getByRole('button', { name: /sürdür$/ }).click();
    await expect(page.getByRole('heading', { name: 'Soru 3 / 3' })).toBeVisible();
    await page.getByRole('button', { name: 'Bakılmadı', exact: true }).click();
    await page.getByLabel('Neden bakılmadı').fill('ORN- Aletler kalibrasyondaydı.');
    await page.getByRole('button', { name: 'Kaydet', exact: true }).click();
    await page.getByRole('button', { name: 'Denetimi bitir' }).click();
    await page.getByRole('dialog', { name: 'Denetimi bitir' }).getByRole('button', { name: 'Bitir' }).click();
    await expect(page.getByRole('list', { name: 'Sorular ve cevaplar' })).toContainText('Neden bakılmadı: ORN- Aletler kalibrasyondaydı.');
    await tasma('biten denetim');
    await page.goBack();
    await expect(page.getByRole('list', { name: 'Biten ve iptal edilenler' })).toContainText(`${no} ·`);
    expect(ag.hatalar).toEqual([]);

    // Kalite bulgunun DÖF'ünü görür ve düzenler ama kapatamaz; yıllık planı görür ama onaylayamaz.
    await ac(`/denetim-hazirlik/yeni/ic-denetimler?denetim=${String(id)}`);
    const dof = page.getByRole('list', { name: 'Sorular ve cevaplar' }).getByRole('link', { name: /^DOF-/ });
    const dofNo = (await dof.textContent())!;
    await dof.click();
    const dofPenceresi = page.getByRole('dialog', { name: new RegExp(dofNo) });
    await expect(dofPenceresi.getByText(`İç denetim ${no}`)).toBeVisible();
    await tasma('DÖF');
    await expect(dofPenceresi.getByRole('button', { name: 'DÖF formunu aç' })).toBeVisible();
    await expect(dofPenceresi.getByRole('button', { name: "DÖF'ü kapat" })).toHaveCount(0);
    await dofPenceresi.getByRole('button', { name: 'Kapat', exact: true }).last().click();
    await expect(page.getByRole('row').filter({ hasText: dofNo })).toBeVisible();
    await ac('/denetim-hazirlik/yeni/ic-denetimler');
    const planlar = page.getByRole('list', { name: 'Yıllık planlar' });
    await expect(planlar).toBeVisible();
    await tasma('yıllık plan');
    await planlar.getByRole('button', { name: /planını gör$/ }).first().click();
    const planPenceresi = page.getByRole('dialog', { name: /iç denetim planı$/ });
    await expect(planPenceresi.getByRole('button', { name: 'Kapat' }).first()).toBeVisible();
    await expect(planPenceresi.getByRole('button', { name: /onayla$/ })).toHaveCount(0);
    await tasma('plan penceresi (onaysız)');
  });
});
