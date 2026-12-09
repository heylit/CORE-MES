import type { Page } from '@playwright/test';
import type { PatlatmaOnizlemeCevabi } from '#paylasilan/sozlesme/rota.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4309: Patlamış rotada "Patlat: Seviye N | Tüm katlar" seçimi her genişlikte taşmadan görünür; seviye seçilince bilgi satırı ve açılmayan
// parçanın "tek kalem" rozeti okunur. Önizleme cevabı ORN- örnek ağaçtır (kök > K1 > K1.1); seviye=1 isteğine K1.1 açılmamış cevap döner.
test.use({ hesap: 'ornek.yonetici' });

type Cevap = PatlatmaOnizlemeCevabi;
type Dugum = Cevap['dugumler'][number];
type Giren = Dugum['adimlar'][number]['girenler'][number];
const kart = (id: number, stokKodu: string, ad: string, tur: string) => ({ id, stokKodu, ad, tur, stokBirimi: 'adet', onayDurumu: 'onayli' });
const sayi = (x: string) => ({ kokBasina: x, siparis: x });
const HM = kart(990101, 'ORN-HM-0001', 'ORN çubuk', 'hammadde');
const K1 = kart(990102, 'ORN-YM-0013', 'ORN mil', 'yari');
const K11 = kart(990103, 'ORN-YM-0014', 'ORN burç', 'yari');
const KOK = kart(990104, 'ORN-MM-0011', 'ORN gövde', 'mamul');
const giren = (malzeme: Giren['malzeme'], altDugum: string | null, kesildi: boolean, miktar: string, toplam: string): Giren =>
  ({ malzeme, altDugum, kesildi, miktar, fireYuzde: '0', toplam: sayi(toplam) });
const adim = (opNo: number, emirOpNo: number, ad: string, adet: string, girenler: Giren[], son: boolean): Dugum['adimlar'][number] => ({
  kaynakOpNo: opNo, emirOpNo, ad, yer: 'ORN tezgah', hedef: sayi(adet), adet: sayi(adet), cikanAdet: sayi(adet),
  cikti: son ? 'urun' : 'ara-hal', araHal: null, girenler, yanUrunler: [], ayrinti: null,
});

function cevap(revizyonId: number, seviye: number | null): Cevap {
  const kesik = seviye === 1;
  const k11: Dugum = {
    dugum: '0.1.1', dal: 'K1.1', katman: 2, malzeme: K11, revizyon: { id: 990203, harf: 'A' }, kokBasina: '6',
    tuketen: { dugum: '0.1', dal: 'K1', kaynakOpNo: 10, emirOpNo: 1020 }, adimlar: [adim(10, 1010, 'Tornalama', '6', [giren(HM, null, false, '1', '6')], true)],
  };
  const k1: Dugum = {
    dugum: '0.1', dal: 'K1', katman: 1, malzeme: K1, revizyon: { id: 990202, harf: 'B' }, kokBasina: '2',
    tuketen: { dugum: '0', dal: null, kaynakOpNo: 20, emirOpNo: 20 },
    adimlar: [
      adim(10, 1020, 'Frezeleme', '2', [kesik ? giren(K11, null, true, '3', '6') : giren(K11, '0.1.1', false, '3', '6')], false),
      adim(20, 1030, 'Taşlama', '2', [], true),
    ],
  };
  const kok: Dugum = {
    dugum: '0', dal: null, katman: 0, malzeme: KOK, revizyon: { id: revizyonId, harf: 'A' }, kokBasina: '1', tuketen: null,
    adimlar: [adim(10, 10, 'Tornalama', '1', [giren(HM, null, false, '1', '1')], false), adim(20, 20, 'Montaj', '1', [giren(K1, '0.1', false, '2', '2')], true)],
  };
  return {
    kokRevizyon: { id: revizyonId, harf: 'A' }, miktar: '1', ileti: null, engel: null, derinlik: 2, seviye: kesik ? 1 : null,
    dugumler: kesik ? [k1, kok] : [k11, k1, kok],
    hammaddeToplami: kesik ? [{ malzeme: HM, toplam: sayi('1') }, { malzeme: K11, toplam: sayi('6') }] : [{ malzeme: HM, toplam: sayi('7') }],
  };
}

async function patlamisAc(page: Page, ac: (yol: string) => Promise<unknown>) {
  await page.addInitScript(() => { localStorage.setItem('tc-rr1-gorunum', 'patlamis'); localStorage.setItem('tc-rr1-miktar-kipi', 'baz'); });
  await page.route('**/api/rota/revizyonlar/*/patlatma-onizleme*', async (r) => {
    const adres = new URL(r.request().url());
    const id = Number(/revizyonlar\/(\d+)\//.exec(adres.pathname)?.[1] ?? 0);
    const seviye = adres.searchParams.get('seviye');
    await r.fulfill({ json: cevap(id, seviye === null ? null : Number(seviye)) });
  });
  await ac('/recete-rota/schema');
  await expect(page.getByRole('table', { name: 'Patlamış rota' }).first()).toBeVisible({ timeout: 30_000 });
}

test('patlatma seviyesi seçimi taşmadan görünür; Seviye 1 bilgi satırı ve tek kalem rozeti okunur', async ({ page, ac, ag }, bilgi) => {
  await patlamisAc(page, ac);
  const grup = page.getByRole('group', { name: 'Patlatma seviyesi' });
  await expect(grup).toBeVisible();
  await expect(grup.getByRole('button', { name: 'Tüm katlar' })).toHaveAttribute('aria-pressed', 'true');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await grup.getByRole('button', { name: 'Seviye 1' }).click();
  const durum = page.getByRole('status').filter({ hasText: 'Seviye 1:' });
  await expect(durum).toContainText('ORN-YM-0014');
  await expect(grup.getByRole('button', { name: 'Seviye 1' })).toHaveAttribute('aria-pressed', 'true');
  // Düğmeler tek satırdadır (360'ta etiket üstte, düğmeler altta eşit genişlikte).
  const ustler = await grup.getByRole('button').evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(new Set(ustler).size).toBe(1);
  const rozet = page.locator('.tc-rr1-pr-girdi .tc-rozet', { hasText: 'tek kalem' }).first();
  await rozet.scrollIntoViewIfNeeded();
  await expect(rozet).toBeVisible();
  // Girdiler Emir OP'nin hemen yanındadır: rozet ilk ekranda, tablo kaydırılmadan görünür.
  const kap = await page.locator('.tc-tablo-kap').first().boundingBox();
  const rk = await rozet.boundingBox();
  expect(kap !== null && rk !== null && rk.x + rk.width <= kap.x + kap.width).toBe(true);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('patlatma-seviye-1.png') });
  expect(ag.hatalar).toEqual([]);
});
