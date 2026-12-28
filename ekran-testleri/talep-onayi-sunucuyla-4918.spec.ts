import { randomUUID } from 'node:crypto';
import { request } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';
import { oturumDosyasi } from './yollar.ts';

// 4918: başkasının açtığı talep ekrandan onaylanır ve reddedilir. Cevaplar gerçek sunucudan gelir: talep-onayi.spec.ts talebi uydurduğu için
// sunucunun sürümü göndermediğini görmemişti. Test kendi talebini satın almacının oturumuyla API'den açar.
async function talepAc(baslik: string): Promise<{ id: string; no: string }> {
  const istek = await request.newContext({ baseURL: ADRES, storageState: oturumDosyasi('ornek.satinalma') });
  try {
    const { malzemeler } = await (await istek.get('/api/satin-alma-malzeme-secenekleri?tur=malzeme')).json() as { malzemeler: { no: number }[] };
    const c = await istek.post('/api/satin-alma-talepleri/hizli-ac', { headers: { 'istek-kimligi': randomUUID() }, data: {
      id: randomUUID(), tur: 'malzeme', kategori: 'Üretim', aciklama: baslik, uretimEmriId: null, kalemler: [{ malzemeNo: malzemeler[0]!.no, ad: '', birim: '', miktar: '3', aciklama: '' }],
    } });
    expect(c.status(), await c.text()).toBe(200);
    const t = await c.json() as { id: string; no: string; durum: string };
    expect(t.durum, 'örnek veride talep onayı açık').toBe('talep_onayda');
    return t;
  } finally { await istek.dispose(); }
}

for (const hesap of ['ornek.mudur', 'ornek.yonetici'] as const) {
  test.describe(`4918 ${hesap}`, () => {
    test.use({ hesap });

    test('Onaylar > İncele ve onayla: başkasının talebi onaylanır; ikinci talep notla reddedilir, sahibi yeniden gönderir', async ({ page, ac, browser }) => {
      let reddedilen: { id: string; no: string } | null = null;
      for (const sonuc of ['Onayla', 'Reddet'] as const) {
        const t = await talepAc('ORN deneme');
        await ac('/satin-alma/onaylar');
        const incele = page.getByRole('button', { name: `İncele ve onayla: ${t.no}`, exact: true });
        await incele.scrollIntoViewIfNeeded({ timeout: 20_000 });
        await incele.click();
        const bant = page.getByRole('region', { name: 'Talep onayı' });
        await expect(bant.getByRole('button', { name: sonuc, exact: true })).toBeEnabled({ timeout: 20_000 });
        expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
        if (sonuc === 'Reddet') await bant.getByLabel('Not (ret için zorunlu)').fill('ORN gerekçe');
        await bant.getByRole('button', { name: sonuc, exact: true }).click();
        await expect(page.getByText(sonuc === 'Onayla' ? `${t.no} onaylandı; satın almaya düştü.` : `${t.no} reddedildi; talep sahibine döndü.`)).toBeVisible();
        await expect(bant).toHaveCount(0);
        if (sonuc === 'Reddet') reddedilen = t;
      }
      // Reddedilen talebi sahibi kendi ekranından yeniden gönderir; onaycı ikinci turda onaylar.
      const sahibi = await browser.newContext({ baseURL: ADRES, storageState: oturumDosyasi('ornek.satinalma'), viewport: page.viewportSize() });
      try {
        const s = await sahibi.newPage();
        await s.goto(`/satin-alma/talepler?talep=${reddedilen!.id}`);
        await expect(s.getByText('Ret notu: ORN gerekçe.')).toBeVisible({ timeout: 20_000 });
        await s.getByRole('button', { name: 'Yeniden gönder', exact: true }).click();
        await expect(s.getByText(`${reddedilen!.no} yeniden onaya gönderildi.`)).toBeVisible();
      } finally { await sahibi.close(); }
      await ac(`/satin-alma/talepler?talep=${reddedilen!.id}&donus=onaylar`);
      const bant = page.getByRole('region', { name: 'Talep onayı' });
      await expect(bant.getByRole('button', { name: 'Onayla', exact: true })).toBeEnabled({ timeout: 20_000 });
      await bant.getByRole('button', { name: 'Onayla', exact: true }).click();
      await expect(page.getByText(`${reddedilen!.no} onaylandı; satın almaya düştü.`)).toBeVisible();
    });
  });
}
