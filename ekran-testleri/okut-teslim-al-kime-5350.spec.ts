import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { ornekParca, ornekTakip } from '../istemci/src/moduller/stok/takip-ornek.ts';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';
import { oturumDosyasi } from './yollar.ts';

// 5350: istasyona giden teslim yalnız orada çalışanın "Al" işidir; gönderen alınmayı beklediğini görür. İki kişinin ekranı aynı durumu okur;
// veri tarayıcıda uydurulur (ORN-): örnek veritabanına yazılan yoldaki teslim, yan yana koşan testlerde depocunun sayacına düşerdi.
// Kimin işi olduğuna sunucu karar verir; o kural sunucu/moduller/stok/teslim-al-kime.test.ts'te gerçek veritabanıyla sınanır.
test.use({ hesap: 'ornek.operator2' });

const FREZE = { id: 953_501, kod: 'ORN-F1', ad: 'ORN Freze 1' }, TORNA = { id: 953_502, kod: 'ORN-T1', ad: 'ORN Torna 1' };
const uc = (i: typeof FREZE) => ({ konumId: i.id + 100, kod: i.kod, ad: i.ad, istasyonId: i.id });
const teslim = (n: number) => ({
  id: 953_600 + n, no: `ORN-TS-${String(n)}`, malzemeId: 953_700 + n, malzemeAd: `ORN Deneme mil ${String(n)}`, miktar: '10.000', partiId: null, statuId: null, kaynak: uc(FREZE), hedef: uc(TORNA),
  istekId: null, aciklama: null, durum: 'yolda', alinan: null as string | null, redNedeni: null, gonderenAd: 'ORN Frezeci', kapatanAd: null, aliciAd: null,
  gonderim: '2026-12-23T10:30:00+03:00', kapanis: null, surum: 1, uretimEmriId: null, emirNo: null, urunAd: null,
});
type Durum = ReturnType<typeof teslim>[];

async function kur(page: Page, liste: Durum, burada: typeof FREZE, yazilan: string[]): Promise<void> {
  const gonderen = burada === FREZE;
  const yolda = () => liste.filter((t) => t.durum === 'yolda');
  const yanit = (yol: string, json: () => unknown) => page.route((u) => u.pathname === `/api/stok/${yol}`, (r) => (r.request().method() === 'GET' ? r.fulfill({ json: json() }) : r.fallback()));
  await yanit('teslim-kutusu', () => ({
    gelenler: yolda().map((t) => (gonderen ? { ...t, baskasinin: true } : t)), gonderdiklerim: gonderen ? liste : [], isteklerim: [], bendenIstenenler: [], okutarakAlinanlar: [],
    istasyonlar: [burada], hedefIstasyonlar: [FREZE, TORNA], depoKonumlari: [], araAlanlar: [], buradakiIstasyonId: burada.id, atananIstasyonIdler: [burada.id], harita: null, zemin: null,
  }));
  await yanit('teslim-kutusu/sayac', () => ({ gelen: gonderen ? 0 : yolda().length }));
  await yanit('teslim-kutusu/takip', () => ({ sinirda: false, satirlar: yolda().map((t) => ({ istasyonuma: !gonderen, ...ornekTakip({
    anahtar: `t${String(t.id)}`, no: null, malzemeAd: t.malzemeAd, istenen: null, bekleyen: '0', isteyen: null, acilis: null, nereden: FREZE.ad, nereye: TORNA.ad, depodan: false, emirNo: null, urun: null, op: null,
    parcalar: [ornekParca({ id: t.id, no: t.no, miktar: t.miktar, nereden: FREZE.ad, lot: null, partiId: null, surum: t.surum, goturen: { ad: t.gonderenAd, ben: gonderen } })],
  }) })) }));
  await yanit('teslim-kutusu/is-malzemeleri', () => ({ isler: [] }));
  await yanit('teslim-kutusu/sepet/gelecek', () => ({ satirlar: [] }));
  await yanit('teslim-kutusu/sepet', () => ({ istasyon: burada, emirler: [], satirlar: [] }));
  await page.route((u) => /^\/api\/stok\/teslimler\/\d+\/(iptal-et|teslim-al)$/.test(u.pathname), (r) => {
    const [, , , , id, komut] = new URL(r.request().url()).pathname.split('/');
    const t = liste.find((x) => x.id === Number(id))!;
    t.durum = komut === 'iptal-et' ? 'iptal' : 'teslim';
    t.alinan = komut === 'iptal-et' ? null : t.miktar;
    t.surum += 1;
    yazilan.push(`${komut!} ${t.no}`);
    return r.fulfill({ json: { teslim: t } });
  });
}
const okutDugmesi = (page: Page) => page.getByRole('button', { name: /^Okut(, \d+ gelen teslim)?$/ }).filter({ visible: true }).first();
const takipAc = async (page: Page): Promise<void> => {
  await okutDugmesi(page).click();
  await page.getByRole('navigation', { name: 'Okut görünümleri' }).getByRole('button', { name: /^Takip/ }).click();
};
const gelenAc = async (page: Page): Promise<void> => {
  await okutDugmesi(page).click();
  await page.getByRole('navigation', { name: 'Okut görünümleri' }).getByRole('button', { name: /^Bana gelen/ }).click();
};
// Kutuda tek iş varsa kartı açık gelir, düğmesi "Teslim al"dır; kapalı satırda "<iş>: Al".
const alinacak = (page: Page) => page.getByRole('region', { name: 'Bana gelenler' }).getByRole('button', { name: /: Al\b|^Teslim al/ });

test('5350: gönderende Takip yolda gösterir, Geri çek; istasyonda çalışanda Al; alınınca ikisinde de kalkar', async ({ page, browser, ac }) => {
  const [alinan, cekilen] = [teslim(1), teslim(2)];
  const liste = [alinan, cekilen], yazilan: string[] = [];
  const baglam = await browser.newContext({ storageState: oturumDosyasi('ornek.operator1'), baseURL: ADRES, locale: 'tr-TR', viewport: page.viewportSize() });
  const { kisiId } = JSON.parse(readFileSync(oturumDosyasi('ornek.operator1'), 'utf8')) as { kisiId: number };
  // Karşılama ve tanıtım ekranı örter; ortak.ts bunu yalnız testin kendi hesabı için kapatır.
  await baglam.addInitScript((id: number) => {
    localStorage.setItem(`tmi:tanitim:${String(id)}`, '1');
    localStorage.setItem('tmi.karsilama', `${String(id)}|${new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(Date.now())}`);
  }, kisiId);
  const tornaci = await baglam.newPage();
  await kur(page, liste, FREZE, yazilan);
  await kur(tornaci, liste, TORNA, yazilan);

  await ac('/uretim-terminali');
  await expect(okutDugmesi(page)).toHaveAccessibleName('Okut');
  await takipAc(page);
  const satir = (t: (typeof liste)[number]) => page.getByRole('region', { name: 'Başkası bekleniyor' }).getByRole('listitem').filter({ has: page.getByRole('button', { name: new RegExp(`^${t.malzemeAd},`) }) });
  await expect(satir(alinan!)).toContainText(TORNA.ad);
  await expect(page.getByRole('region', { name: 'Takip' }).getByRole('button', { name: /^Teslim al/ })).toHaveCount(0);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await satir(cekilen!).getByRole('button', { name: /Ayrıntı$/ }).click();
  const cek = page.getByRole('dialog', { name: `${cekilen!.malzemeAd} ayrıntısı` }).getByRole('button', { name: 'Geri çek' });
  expect((await cek.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await cek.click();
  await expect(satir(cekilen!)).toHaveCount(0);

  await tornaci.goto('/uretim-terminali');
  await expect(okutDugmesi(tornaci)).toHaveAccessibleName('Okut, 1 gelen teslim');
  await gelenAc(tornaci);
  await alinacak(tornaci).click();
  await tornaci.getByRole('dialog', { name: 'Teslim alıyor musunuz?' }).getByRole('button', { name: /^Teslim al/ }).click();
  await expect(alinacak(tornaci)).toHaveCount(0);
  expect(yazilan).toEqual([`iptal-et ${cekilen!.no}`, `teslim-al ${alinan!.no}`]);

  await page.reload();
  await takipAc(page);
  await expect(page.getByText('Açık istek ya da yolda malzeme yok')).toBeVisible();
  await baglam.close();
});
