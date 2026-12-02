import { randomUUID } from 'node:crypto';
import { request } from '@playwright/test';
import { ADRES, expect, test } from './ortak.ts';
import { oturumDosyasi } from './yollar.ts';

// 4129-2-2: toplantı çizimleri ucu Çizim Merkezi okuma işlemi ister. İşlemi olmayan katılımcı (satış) toplantıyı açar; ekran çizim
// ucuna istek atmaz, yetki cümlesini gösterir.
test.use({ hesap: 'ornek.satis' });

const CIZIM_ISLEMLERI = ['sayfa.cizimler', 'belge-merkezi.oku'];

test('çizim işlemi olmayan katılımcı çizim ucuna istek atmaz, yetki cümlesini görür', async ({ page }) => {
  const ben = await (await page.request.get(`${ADRES}/api/oturum`)).json() as { kullanici: { id: number; islemler: string[] } };
  expect(ben.kullanici.islemler.filter((i) => CIZIM_ISLEMLERI.includes(i)), 'ön koşul: satış hesabında çizim işlemi yok').toEqual([]);
  const yonetici = await request.newContext({ baseURL: ADRES, storageState: oturumDosyasi('ornek.yonetici') });
  const baslangic = new Date(Date.now() + 3_600_000);
  const c = await yonetici.post(`${ADRES}/api/toplantilar`, {
    headers: { 'istek-kimligi': randomUUID() },
    data: {
      baslik: `ORN-Ekran testi çizim yetkisi ${randomUUID().slice(0, 8)}`, tur: 'uretim', baslangic: baslangic.toISOString(),
      bitis: new Date(baslangic.getTime() + 3_600_000).toISOString(), yer: null, konu: { tur: 'serbest' },
      katilimcilar: [{ kisiId: ben.kullanici.id, zorunlu: true }], gundem: [], sablon: null, epostaGonder: false,
    },
  });
  expect(c.status(), await c.text()).toBe(200);
  const t = await c.json() as { id: number };
  await yonetici.dispose();
  const cizimIstekleri: string[] = [];
  page.on('request', (r) => { if (r.url().includes(`/api/toplantilar/${String(t.id)}/cizimler`)) cizimIstekleri.push(r.url()); });
  // Satış rolünde Toplantılar sayfası yok; katılımcı kendi toplantısını Profilim > Toplantılarım altında açar (3448-2 a).
  await page.goto(`${ADRES}/profil/toplantilarim/${String(t.id)}`);
  await expect(page.getByText('Toplantının çizimlerini görmek için Çizim Merkezi okuma yetkisi gerekir.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Çizim ekle' })).toHaveCount(0);
  expect(cizimIstekleri).toEqual([]);
});
