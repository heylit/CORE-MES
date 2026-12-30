import { randomUUID } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { ADRES, expect, test } from './ortak.ts';

// 5377: bildirime dokununca kaydın kendisi açılır. Zilin bilgi listesi bu dosyada kurulur (adresleri sunucunun yazdığı sunucu testlerinde
// ölçülür); açılan sayfalar ve kayıtlar gerçektir. Kayıtlar ORN- adlıdır, API'den açılır, ekran yazmaz.
test.use({ hesap: 'ornek.yonetici' });

const [BAS, SON] = ['2026-12-01', '2031-11-30'];
const oku = async <T>(istek: APIRequestContext, yol: string): Promise<T> => await (await istek.get(`${ADRES}/api${yol}`)).json() as T;
async function yaz<T>(istek: APIRequestContext, yol: string, govde: unknown): Promise<T> {
  const c = await istek.post(`${ADRES}/api${yol}`, { headers: { 'istek-kimligi': randomUUID() }, data: govde });
  expect(c.status(), `${yol}: ${await c.text()}`).toBe(200);
  return await c.json() as T;
}

interface Gelen { ad: string; yol: string }
async function bildirimler(page: Page, liste: readonly Gelen[]): Promise<void> {
  await page.route('**/api/bildirimler/bilgi?*', (r) => r.fulfill({ json: {
    satirlar: liste.map((b, i) => ({
      id: 900_000 + i, tur: `deneme.${String(i)}`, onem: 'bilgi', baslik: b.ad, metin: null, yol: b.yol, kaynakModul: b.yol.split('/')[1], tekrarSayisi: 1, olusturuldu: `2026-12-01T09:00:0${String(i)}+03:00`,
      okundu: '2026-12-01T10:00:00+03:00', arsivlendi: null, onayIstenir: false, onaylandi: null, sinif: 'bilgi', yapildi: null, yayin: null,
    })), toplam: liste.length, sayfa: 1, sayfaBoyu: 40,
  } }));
}
async function dokun(page: Page, ad: string): Promise<void> {
  await page.locator('.tc-bildirim-zil').click();
  const cekmece = page.getByRole('dialog', { name: 'Bildirimler' });
  await cekmece.getByRole('tab', { name: /^Bilgi/ }).click();
  await cekmece.getByRole('button', { name: ad, exact: true }).click();
  await expect(cekmece).toBeHidden();
}
const gorunur = async (l: Locator): Promise<void> => { await expect(l).toBeInViewport(); };

test('makine: işaretli satır ekrandadır; sayfa açıkken öteki makineye ve aynı bildirime ikinci dokunuş da gösterir; geri tek basıştır', async ({ page, ac, ag }) => {
  const { makineler } = await oku<{ makineler: { id: number; aktif: boolean }[] }>(page.request, '/makineler?pasifler=true');
  const [a, b] = [makineler[0]!, makineler.at(-1)!];
  await bildirimler(page, [{ ad: 'ORN makine A', yol: `/istasyonlar?makine=${String(a.id)}` }, { ad: 'ORN makine B', yol: `/istasyonlar?makine=${String(b.id)}` }]);
  const satir = (id: number) => page.locator(`tr[data-satir="mak:${String(id)}"]`);
  await ac('/profil');
  await dokun(page, 'ORN makine A');
  await gorunur(satir(a.id));
  await expect(satir(a.id)).toHaveAttribute('data-tur', /tc-ist-hedef/);
  await page.goBack();
  await expect(page).toHaveURL(/\/profil$/);
  await page.goForward();
  await dokun(page, 'ORN makine B');
  await gorunur(satir(b.id));
  await expect(satir(a.id)).not.toHaveAttribute('data-tur', /tc-ist-hedef/);
  // Kişi arayıp kaydı gizlemişken aynı bildirim onu yeniden gösterir.
  await page.getByLabel('Tesis içinde ara').fill('ORN olmayan kayıt');
  await expect(satir(b.id)).toHaveCount(0);
  await dokun(page, 'ORN makine B');
  await gorunur(satir(b.id));
  expect(ag.yazmalar.filter((x) => !x.includes('/bildirimler/'))).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});

test('ölçü aleti ve malzeme kartı: kayıt açılır, öteki kayda geçilir, kapatılınca aynı bildirim yeniden açar', async ({ page, ac }) => {
  const { aletler } = await oku<{ aletler: { id: number; no: string }[] }>(page.request, '/olcu-aletleri');
  const [a, b] = [aletler[0]!, aletler[1]!];
  // Kart kimlikleri örnek verinindir.
  const kartlar = ['ornek-dolgu-04', 'ornek-dolgu-08'];
  await bildirimler(page, [
    { ad: 'ORN alet A', yol: `/kalibrasyon?alet=${String(a.id)}` }, { ad: 'ORN alet B', yol: `/kalibrasyon?alet=${String(b.id)}` },
    ...kartlar.map((k) => ({ ad: `ORN ${k}`, yol: `/malzemeler?kart=${k}` })),
  ]);
  await ac('/kalite-merkezi/cihazlar');
  const pencere = page.getByRole('dialog');
  await dokun(page, 'ORN alet A');
  await expect(pencere.filter({ hasText: a.no })).toBeVisible();
  await pencere.getByRole('button', { name: 'Kapat', exact: true }).first().click();
  await expect(pencere).toHaveCount(0);
  await dokun(page, 'ORN alet A');
  await expect(pencere.filter({ hasText: a.no })).toBeVisible();
  await pencere.getByRole('button', { name: 'Kapat', exact: true }).first().click();
  await page.getByRole('searchbox', { name: 'Ara', exact: true }).fill('ORN olmayan kayıt');
  await dokun(page, 'ORN alet B');
  await expect(pencere.filter({ hasText: b.no })).toBeVisible();
  await ac('/malzemeler');
  for (const k of kartlar) {
    await dokun(page, `ORN ${k}`);
    await expect(page).toHaveURL(new RegExp(`/malzemeler/kart/${k}$`));
  }
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/malzemeler/kart/${kartlar[0]!}$`));
});

test('DÖF ve hatalı parça: sayfa açıkken kayıt açılır ve öteki kayda geçilir; silinmiş kayıtta liste kalır', async ({ page, ac }) => {
  const ek = randomUUID().slice(0, 8);
  for (const [koleksiyon, no] of [['capa', 'DOF'], ['ncr', 'NCR']] as const) {
    for (const x of ['A', 'B']) {
      await yaz(page.request, `/kalite-merkezi/kayitlar/${koleksiyon}/orn-${koleksiyon}-${ek}-${x}/yaz`, {
        govde: { no: `ORN-${no}-${ek}-${x}`, baslik: `ORN kayıt ${x}`, tanim: `ORN kayıt ${x}`, tarih: BAS, acilis: BAS, termin: SON, durum: 'Açık', adim: 0 }, surum: null,
      });
    }
  }
  const yol = (g: 'dof' | 'uygunsuzluklar', x: string) => `/kalite-merkezi/${g}?ac=orn-${g === 'dof' ? 'capa' : 'ncr'}-${ek}-${x}`;
  await bildirimler(page, [
    { ad: 'ORN DÖF A', yol: yol('dof', 'A') }, { ad: 'ORN DÖF B', yol: yol('dof', 'B') }, { ad: 'ORN DÖF silinmiş', yol: yol('dof', 'yok') },
    { ad: 'ORN NCR A', yol: yol('uygunsuzluklar', 'A') }, { ad: 'ORN NCR B', yol: yol('uygunsuzluklar', 'B') },
  ]);
  await ac('/kalite-merkezi/uygunsuzluklar');
  for (const [ad, no] of [['DÖF', 'DOF'], ['NCR', 'NCR']] as const) {
    for (const x of ['A', 'B', 'B']) {
      await dokun(page, `ORN ${ad} ${x}`);
      const pencere = page.getByRole('dialog').filter({ hasText: `ORN-${no}-${ek}-${x}` });
      await expect(pencere).toBeVisible();
      await pencere.getByRole('button', { name: 'Kapat', exact: true }).first().click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
  }
  await dokun(page, 'ORN DÖF silinmiş');
  await expect(page.getByText(`ORN-DOF-${ek}-A`).first()).toBeVisible();
});

test('satın alma talebi: iki adres de talebi açar, öteki talebe geçilir; silinmiş talepte ileti çıkar, liste kalır', async ({ page, ac }) => {
  const ek = randomUUID().slice(0, 8);
  const ids: string[] = [];
  for (const x of ['A', 'B']) {
    const id = randomUUID();
    await yaz(page.request, '/satin-alma-talepleri/ac', {
      id, baslik: `ORN talep ${ek} ${x}`, kategori: 'Üretim', birim: null, talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'taslak', iptalNedeni: '', agirliklar: null,
      kalemler: [{ id: randomUUID(), katalogId: null, ad: `ORN kalem ${x}`, ozellik: '', miktar: '1', birim: 'adet', kategori: '' }],
      teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [],
    });
    ids.push(id);
  }
  await bildirimler(page, [
    { ad: 'ORN talep A', yol: `/satin-alma/talepler?talep=${ids[0]!}` }, { ad: 'ORN talep B', yol: `/taleplerim?talep=${ids[1]!}` },
    { ad: 'ORN onay A', yol: `/satin-alma/onaylar?talep=${ids[0]!}` }, { ad: 'ORN talep silinmiş', yol: `/satin-alma/talepler?talep=${randomUUID()}` },
  ]);
  await ac('/satin-alma/talepler');
  // Onay adresi de talebin sayfasına varır; geri düğmesi onay bekleyen talepte Onaylar'a döner.
  for (const [ad, x] of [['ORN talep A', 'A'], ['ORN talep B', 'B'], ['ORN onay A', 'A'], ['ORN talep B', 'B']] as const) {
    await dokun(page, ad);
    await expect(page.getByRole('button', { name: /^(Taleplere|Onaylara) dön$/ })).toBeVisible();
    await expect(page.getByText(`ORN talep ${ek} ${x}`).first()).toBeVisible();
  }
  await dokun(page, 'ORN talep silinmiş');
  await expect(page.getByText('Talep listede bulunamadı; silinmiş ya da eski olabilir.')).toBeVisible();
});

test('sipariş, üretim emri ve proje görevi: kendi sayfası açılır, öteki kayda geçilir; bulunamayanda ileti çıkar', async ({ page, ac }) => {
  const { firmalar } = await oku<{ firmalar: { id: number; tur: string }[] }>(page.request, '/musteri-tedarikci/firmalar/secim');
  const malzemeNo = (await oku<{ satirlar: { no: number }[] }>(page.request, '/siparisler/malzeme-secenekleri')).satirlar[0]!.no;
  const siparisler = [];
  for (let i = 0; i < 2; i += 1) {
    siparisler.push(await yaz<{ id: number; no: string }>(page.request, '/siparisler/ekle', {
      firmaId: firmalar.find((f) => f.tur !== 'tedarikci')!.id, siparisTarihi: BAS, termin: SON, kdvOrani: '20', satirlar: [{ malzemeNo, miktar: '10', birimFiyat: '100.00' }],
    }));
  }
  const ek = randomUUID().slice(0, 8);
  const proje = await yaz<{ id: number }>(page.request, '/projeler', { ad: `ORN proje ${ek}`, kategori: 'PRJ', firmaId: firmalar.find((f) => f.tur !== 'tedarikci')!.id });
  const ben = (await oku<{ kullanici: { id: number } }>(page.request, '/oturum')).kullanici.id;
  const gorevler = [];
  for (const x of ['A', 'B']) {
    const y = await yaz<{ gorevler: { id: number; ad: string }[] }>(page.request, `/projeler/${String(proje.id)}/gorevler`, { ad: `ORN görev ${ek} ${x}`, planBaslangic: BAS, planBitis: SON, sorumluKisiId: ben });
    gorevler.push(y.gorevler.find((g) => g.ad === `ORN görev ${ek} ${x}`)!);
  }
  const { emirler } = await oku<{ emirler: { id: number; emirNo: string }[] }>(page.request, '/uretim-emirleri');
  const gelenler = [
    ...siparisler.map((s, i) => ({ ad: `ORN sipariş ${String(i)}`, yol: `/siparisler/${String(s.id)}`, metin: s.no })),
    ...emirler.slice(0, 2).map((e, i) => ({ ad: `ORN emir ${String(i)}`, yol: `/uretim-emirleri/${String(e.id)}`, metin: e.emirNo })),
    ...gorevler.map((g, i) => ({ ad: `ORN görev ${String(i)}`, yol: `/proje-gorevlerim/${String(g.id)}`, metin: g.ad })),
    { ad: 'ORN görev yok', yol: '/proje-gorevlerim/2147483000', metin: 'Görev bulunamadı ya da sana görünmüyor.' },
  ];
  expect(gelenler.length).toBeGreaterThanOrEqual(6);
  await bildirimler(page, gelenler);
  await ac('/profil');
  for (const g of gelenler) {
    await dokun(page, g.ad);
    await expect(page).toHaveURL(new RegExp(`${g.yol}$`));
    await gorunur(page.locator('#kok').getByText(g.metin).filter({ visible: true }).first());
  }
  await page.getByRole('button', { name: 'Görevlerime dön' }).click();
  await expect(page).toHaveURL(/\/proje-gorevlerim$/);
});
