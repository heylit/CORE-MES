import { randomUUID } from 'node:crypto';
import { ADRES, expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5502: siparişten proje penceresi ortak özetli formda. Onay projeyi kendiliğinden açtığı için projesiz sipariş cevapta kurulur;
// pencere yalnız emir açma yetkisi olmayan kişiye çıkar.
test.describe('yönetici', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('proje no yazılmadan istek gitmez, imleç oraya gider; düğme görünür, sayfa taşmaz', async ({ page, ac }) => {
    const telefon = page.viewportSize()!.width === 360;
    if (telefon) await yazi130(page);
    const yaz = async (yol: string, data: unknown) => {
      const c = await page.request.post(`${ADRES}/api${yol}`, { headers: { 'istek-kimligi': randomUUID() }, data });
      expect(c.status(), await c.text()).toBe(200);
      return await c.json() as { id: number; surum: number };
    };
    const firma = (await (await page.request.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`)).json() as { firmalar: { id: number; tur: string }[] }).firmalar.find((f) => f.tur !== 'tedarikci');
    const kart = (await (await page.request.get(`${ADRES}/api/siparisler/malzeme-secenekleri`)).json() as { satirlar: { no: number }[] }).satirlar[0];
    test.skip(firma === undefined || kart === undefined, 'örnek veride müşteri firması ya da satılan kart yok');
    const s = await yaz('/siparisler/ekle', { firmaId: firma?.id, siparisTarihi: '2026-12-01', termin: '2027-02-15', kdvOrani: '20', satirlar: [{ malzemeNo: kart?.no, miktar: '10', birimFiyat: '100.00' }] });
    await yaz(`/siparisler/${String(s.id)}/onayla`, { surum: s.surum });
    await page.route('**/api/oturum', async (r) => {
      const c = await r.fetch(), g = await c.json() as { kullanici: { islemler: string[] } };
      g.kullanici.islemler = g.kullanici.islemler.filter((i) => i !== 'uretim-emirleri.emir-ac' && i !== 'rota.emre-kopyala');
      return r.fulfill({ response: c, json: g });
    });
    await page.route(`**/api/projeler/siparis/${String(s.id)}`, (r) => r.fulfill({ json: { projeler: [] } }));
    await page.route('**/api/uretim-emirleri/siparis-acilisi/*', async (r) => {
      const c = await r.fetch(), g = await c.json() as { proje: { id: number | null } };
      g.proje.id = null;
      return r.fulfill({ response: c, json: g });
    });
    const istekler: string[] = [];
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/api/projeler')) istekler.push(r.url()); });
    await ac(`/siparisler/${String(s.id)}`);
    await page.getByRole('tab', { name: /Proje ve emirler/ }).or(page.getByRole('button', { name: /Proje ve emirler/ })).first().click();
    await page.getByRole('button', { name: 'Proje aç', exact: true }).click();
    const pencere = page.getByRole('dialog', { name: /siparişinden proje/ });
    const no = pencere.getByLabel(/^Proje no/), projeyiAc = pencere.getByRole('button', { name: /^Projeyi aç/ });
    await expect(pencere.getByLabel(/^Bitiş/).first()).toHaveValue('2027-02-15');
    await expect(projeyiAc).toHaveText('Projeyi aç (1 eksik)');
    await projeyiAc.click();
    await expect(no).toBeFocused();
    expect(istekler).toEqual([]);
    if (telefon) await page.setViewportSize({ width: 360, height: 414 });
    await no.fill('ORN-P1');
    await expect(projeyiAc).toHaveText('Projeyi aç');
    await expect(no).toBeInViewport({ ratio: 1 });
    await expect(projeyiAc).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
});
