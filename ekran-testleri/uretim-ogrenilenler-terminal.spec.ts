import { expect, tasmaOlc, test } from './ortak.ts';
import type { Page } from '@playwright/test';

// 4320 D4: Üretim Terminali'nde Talimatlar görünümünün üstünde "Önceki üretimden N not" şeridi; operatör notu okudu diye işaretler.
// Paket, adım durumu ve şerit cevabı tarayıcıda uydurulur (ORN- sentetik). Geniş ekranda İş ayrıntısı > Talimatlar, telefonda rıhtımdaki Talimat.
test.use({ hesap: 'ornek.operator1' });

const EMIR = 9906;
const IS_EMRI = 99601;
const paket = {
  id: 'ekran-ders-1', no: 'ORN-UE-000131', opType: 'cnc', st: {}, partNo: 'ORN-MM-00031', part: 'ORN FLANŞ', proje: 'ORN-P', rev: 'B',
  op: 'Op 20 · Tornalama', machine: 'ORN-TORNA-1', mc: 'ORN-CNC-T1', target: 40, cycle: 30, due: '2026-12-31', priority: 'normal',
  material: '', note: '', files: [], primary: null, plan: [], steps: [], seq: 1, status: 'published', version: 1, dirty: false,
  createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran', tmi: { emirId: EMIR, isEmriId: IS_EMRI, opNo: 20 },
};
const not = (id: number, opNo: number | null, kategori: string, metin: string) => ({
  id, malzemeNo: 31, emirId: 9801, emirNo: 'ORN-UE-000098', opNo, kategori, metin, etki: 'uygulanmali', revizyonKodu: 'Rev B',
  yazan: 'Deneme Planlama', zaman: '2026-12-01T08:00:00.000Z', kaldirabilir: false,
});
const NOTLAR = [
  not(1, 20, 'fikstur', 'ORN fikstürde ikinci pabuç gevşek; bağlamadan önce sık.'),
  not(2, null, 'olcu', 'Ø40 ölçüsü ilk parçada üst sınıra yakın çıktı; ofseti 0,02 düşür.'),
];

async function terminaliAc(page: Page, git: (yol: string) => Promise<void>, onaylar: unknown[], onaylayabilir = true): Promise<void> {
  const onayli = new Set<number>();
  const cevap = () => ({ malzemeNo: 31, bilgiSayisi: 1, onaylayabilir,
    uygulanmali: NOTLAR.map((n) => ({ ...n, onay: onayli.has(n.id) ? { kisi: 'Deneme Operatör', zaman: '2026-12-09T09:30:00.000Z' } : null })) });
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: paket.id, surum: 1, govde: paket }] } }));
  await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
  await page.route(`**/api/adimli-emirler/${String(EMIR)}/hazirlik`, (r) => r.fulfill({ json: { maddeler: [], muafiyetler: [], isEmirleri: [] } }));
  await page.route(`**/api/uretim-emirleri/${String(EMIR)}`, (r) => r.fulfill({ json: { adimlar: [] } }));
  await page.route(`**/api/uretim-emirleri/${String(EMIR)}/is-emirleri/${String(IS_EMRI)}/ders-seridi`, (r) => r.fulfill({ json: cevap() }));
  await page.route(`**/api/uretim-emirleri/${String(EMIR)}/is-emirleri/${String(IS_EMRI)}/ders-onayla`, (r) => {
    const g = r.request().postDataJSON() as { dersIdler: number[] };
    onaylar.push(g);
    for (const id of g.dersIdler) onayli.add(id);
    return r.fulfill({ json: cevap() });
  });
  await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
  await git('/uretim-terminali');
  await expect(page.getByText('Op 20 · Tornalama').first()).toBeVisible({ timeout: 20_000 });
}

async function talimatlaraGec(page: Page, telefon: boolean): Promise<void> {
  if (telefon) {
    const gezinme = page.getByRole('navigation', { name: 'Terminal görünümleri' });
    // 4637 F2: telefonda Talimat alttaki rıhtımda.
    await gezinme.getByRole('button', { name: /^Talimat/ }).click();
  } else {
    // 4637: genişte iş ayrıntısı sağ kenardaki açılır sekmeden pencerede açılır.
    await page.getByRole('navigation', { name: 'Açılır sekmeler' }).getByRole('button', { name: /^Talimatlar/ }).click();
  }
}

test('terminalde Talimatlar üstünde önceki üretimden notlar; operatör okudu diye işaretler; taşmaz', async ({ page, ac }, bilgi) => {
  const onaylar: unknown[] = [];
  await terminaliAc(page, ac, onaylar);
  await talimatlaraGec(page, bilgi.project.name !== 'g1280');
  const serit = page.getByRole('region', { name: 'Önceki üretimden notlar' });
  await expect(serit).toBeVisible({ timeout: 15_000 });
  await expect(serit).toContainText('Önceki üretimden 3 not');
  await expect(serit).toContainText('1 bilgi notu');
  // Terminalde Parça geçmişi düğmesi yok: operatör emir sayfasına gitmez.
  await expect(serit.getByRole('button', { name: 'Parça geçmişi' })).toHaveCount(0);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
  await serit.evaluate((e) => { e.scrollIntoView({ block: 'start' }); });
  if (klasor) await page.screenshot({ path: `${klasor}/terminal-ders-seridi-${bilgi.project.name}.png` });
  await serit.getByRole('button', { name: 'Okudum, uygulanacak' }).click();
  await expect(serit.getByRole('listitem').filter({ hasText: 'fikstürde' })).toContainText('Okudu: Deneme Operatör');
  await expect(serit.getByRole('button', { name: 'Okudum, uygulanacak' })).toHaveCount(0);
  await expect.poll(() => onaylar).toEqual([{ dersIdler: [1, 2] }]);
  if (klasor) await page.screenshot({ path: `${klasor}/terminal-ders-okudu-${bilgi.project.name}.png` });
});

// Onay hakkı olmayan (terminal.uret yok) notları görür, Okudum düğmesini görmez.
test('onaylayamayan kişi notları görür, onay düğmesi yok', async ({ page, ac }, bilgi) => {
  await terminaliAc(page, ac, [], false);
  await talimatlaraGec(page, bilgi.project.name !== 'g1280');
  const serit = page.getByRole('region', { name: 'Önceki üretimden notlar' });
  await expect(serit).toContainText('Okunmadı', { timeout: 15_000 });
  await expect(serit.getByRole('button', { name: 'Okudum, uygulanacak' })).toHaveCount(0);
  const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
  await serit.evaluate((e) => { e.scrollIntoView({ block: 'start' }); });
  if (klasor) await page.screenshot({ path: `${klasor}/terminal-ders-onaylayamaz-${bilgi.project.name}.png` });
});
