import { randomInt, randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { gosterimler as kaliteGosterimleri } from '../../../istemci/src/moduller/kalite-merkezi/izle.ts';
import { gosterimler as planlamaGosterimleri } from '../../../istemci/src/moduller/plan/izle.ts';
import { gosterimler as talepGosterimleri } from '../../../istemci/src/moduller/satin-alma/izle.ts';
import { gosterimler as malKabulGosterimleri } from '../../../istemci/src/moduller/stok/izle.ts';
import { ILK_GORUNUM } from '../../../istemci/src/moduller/plan/planlama/kokpit/kokpit-gorunum.ts';
import type { GosterimTanimi } from '../../../istemci/src/ortak/gosterim/tipler.ts';
import { gosterimler } from '../../../istemci/src/moduller/arkon/izle.ts';
import { emirAc, firmaAc, kartAc, hammaddeGir, parcaKur, planlamaKaydiAc, terminaldeEmir, terminaleGonder, tesisGunu, tesisKur, yetkinlikVer, istasyonKonumu, PARCA_BASI_KG, type Kurulum } from './hazirlik.ts';
import { istemciAc } from './istemci.ts';
import { kararKur, kayitGovdesi, onayEkle, siparisKomutu, talepBul, talepOku, teklifKur } from '../senaryolar/tedarik.ts';
import { alan, liste } from '../senaryolar/uretim.ts';
import { rastgeleUret } from '../tohum.ts';
import { gosterimiYap } from '../../gosterim-ortak.ts';
import { TD_SORULAR } from '#paylasilan/tedarikci-degerlendirme-sorulari.ts';
import { expect, test } from '../../ortak.ts';
import type { Ag } from '../../ortak.ts';

// 5207: gösterimin adımları asıl sunucuda ve asıl kayıtlarla da yürür. Ekran ya da kural değişip gösterim eskirse burada düşer.
// İstasyon, emir ve teslim açar; ekran testlerinin ortak örnek verisinde değil, tıklama turunun kendi veritabanında koşar.
test.use({ viewport: { width: 1280, height: 800 } });
const TANIM = gosterimler[0]!;

test.describe('terminal', () => {
test.use({ hesap: 'ornek.operator1' });
test('Üretim Terminali gösteriminin adımları asıl sunucuda aynı sonucu verir', async ({ page, ac, ag, playwright }) => {
  test.setTimeout(120_000);
  const i = istemciAc(playwright);
  const kurulum = { i, r: rastgeleUret(randomInt(1_000_000)), bugun: tesisGunu() };
  const tesis = await tesisKur(kurulum);
  await yetkinlikVer(i, [tesis]);
  const parca = await parcaKur(kurulum, tesis);
  // Örnekteki gibi: 30 adetlik iş, malzemesi yolda; ardında sıradaki iş.
  const [adet, siradaki] = [30, 12];
  const emir = await emirAc(kurulum, parca, adet);
  await terminaleGonder(i, emir.isEmirleri);
  const sonraki = await emirAc(kurulum, parca, siradaki);
  await terminaleGonder(i, sonraki.isEmirleri);
  await hammaddeGir(kurulum, parca, adet * PARCA_BASI_KG, tesis.freze.id);
  await i.yaz('ornek.depo', '/stok/teslimler/gonder', {
    malzemeId: parca.hammaddeNo, miktar: String(adet * PARCA_BASI_KG), statuId: null, uretimEmriId: emir.id, kartOnayi: true,
    kaynak: { konumId: await istasyonKonumu(i, tesis.freze.id) }, hedef: { istasyonId: tesis.torna.id }, kaynakKimligi: kurulum.r.kod('teslim'),
  });
  await i.kapat();

  await page.addInitScript((kod) => { localStorage.setItem('arkon:station', JSON.stringify(kod)); }, tesis.torna.kod);
  await ac('/uretim-terminali');
  await expect(page.getByRole('heading', { name: emir.no })).toBeVisible({ timeout: 30_000 });
  await gosterimiYap(page, TANIM);
  expect(ag.hatalar).toEqual([]);
});
});

// Örnekte adı geçen kaydın yerine asıl kaydınki konur; adımlar aynı kalır.
const uyarla = (tanim: GosterimTanimi, adlar: readonly (readonly [string, string])[]): GosterimTanimi =>
  JSON.parse(adlar.reduce((t, [ornek, asil]) => t.replaceAll(ornek, asil), JSON.stringify(tanim))) as GosterimTanimi;

type Tedarikci = { id: number; ad: string };
const tedarikciKaydet = ({ i }: Kurulum, t: Tedarikci) => i.yaz('ornek.satinalma', '/satin-alma-tedarikcileri/kaydet', { firmaId: t.id, puan: null, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null });

// Depodan açılan ve onaylanan talep: satın almada, teklif bekler.
async function talepVer({ i, r }: Kurulum, malzemeNo: number, miktar: number) {
  const id = randomUUID();
  await i.yaz('ornek.depo', '/satin-alma-talepleri/hizli-ac', { id, tur: 'malzeme', kategori: 'Sarf', ihtiyacTarihi: null, aciklama: r.kod('talep'), kalemler: [{ malzemeNo, ad: '', birim: '', miktar: String(miktar), aciklama: '' }] });
  const t = talepBul(await i.oku('ornek.satinalma', '/satin-alma-acilis'), id);
  return t.durum === 'talep_onayda' ? talepOku(await i.yaz('ornek.mudur', `/satin-alma-talepleri/${id}/talep-onayi`, { sonuc: 'onay', asama: 'onay', notlar: 'ORN planlama izinde', surum: t.surum })) : t;
}

async function teklifiOnaylat(kurulum: Kurulum, malzemeNo: number, miktar: number, tedarikci: Tedarikci) {
  const { i, r, bugun } = kurulum;
  let t = await talepVer(kurulum, malzemeNo, miktar);
  const yol = `/satin-alma-talepleri/${t.id}/kaydet`;
  const { kullanici } = await i.oku('ornek.satinalma', '/satin-alma-acilis') as { kullanici: { id: number } };
  const teklif = teklifKur(t, { firmaId: tedarikci.id, ad: tedarikci.ad }, r, bugun);
  t = talepOku(await i.yaz('ornek.satinalma', yol, kayitGovdesi(t, { durum: 'degerlendirme', teklifler: [teklif] })));
  t = talepOku(await i.yaz('ornek.satinalma', yol, kayitGovdesi(t, { durum: 'onayda', karar: kararKur(String(teklif['id']), kullanici.id, bugun) })));
  return talepOku(await i.yaz('ornek.mudur', yol, onayEkle(t, 'onay', '')));
}

// Mal kabulde açık bir sipariş satırı bırakır.
async function siparisVer(kurulum: Kurulum, malzemeNo: number, miktar: number, tedarikci: Tedarikci): Promise<void> {
  const t = await teklifiOnaylat(kurulum, malzemeNo, miktar, tedarikci);
  await kurulum.i.yaz('ornek.satinalma', `/satin-alma-talepleri/${t.id}/siparis-ver`, siparisKomutu(t, kurulum.r.kod('siparis'), kurulum.bugun));
}

// Değerlendirmesi onaylı olmayan firmaya sipariş verirken pencere gerekçe ister; örnekteki firmalar onaylıdır.
async function tedarikciOnayla({ i }: Kurulum, t: Tedarikci): Promise<void> {
  const yol = '/kalite-merkezi/tedarikci-degerlendirmeleri';
  type Degerlendirme = { id: number; surum: number };
  const acilan = await i.yaz('ornek.satinalma', `${yol}/firma/${String(t.id)}/ac`, {}) as Degerlendirme;
  const cevaplar = TD_SORULAR.map((s) => ({ soruNo: s.no, cevap: s.ters === true || s.belge === true ? 'hayir' : 'evet', gerekce: null, belgeKimligi: null, gecerlilikBitis: null }));
  const { surum } = await i.yaz('ornek.satinalma', `${yol}/${String(acilan.id)}/cevaplar`, { surum: acilan.surum, cevaplar }) as Degerlendirme;
  const giden = await i.yaz('ornek.satinalma', `${yol}/${String(acilan.id)}/gonder`, { surum }) as Degerlendirme;
  await i.yaz('ornek.kalite', `${yol}/${String(acilan.id)}/onayla`, { surum: giden.surum });
}

test.describe('sipariş verme', () => {
  test.use({ hesap: 'ornek.satinalma' });
  test('sipariş verme gösteriminin adımları asıl sunucuda aynı sonucu verir', async ({ page, ac, ag, playwright }) => {
    test.setTimeout(120_000);
    const i = istemciAc(playwright);
    const kurulum = { i, r: rastgeleUret(randomInt(1_000_000)), bugun: tesisGunu() };
    const [takim, kesici] = [await firmaAc(kurulum, 'tedarikci'), await firmaAc(kurulum, 'tedarikci')];
    for (const t of [takim, kesici]) { await tedarikciKaydet(kurulum, t); await tedarikciOnayla(kurulum, t); }
    const [uc, eldiven] = [await kartAc(kurulum, 'hammadde'), await kartAc(kurulum, 'hammadde')];
    const bekleyen = await talepVer(kurulum, uc.no, 10), onayli = await teklifiOnaylat(kurulum, eldiven.no, 20, kesici);
    const { no } = talepBul(await i.oku('ornek.satinalma', '/satin-alma-acilis'), onayli.id) as unknown as { no: string };
    await i.kapat();
    // Turun öteki senaryolarının talepleri de aynı düğmeleri taşır.
    await page.route('**/api/satin-alma-taleplerim*', async (r) => {
      const cevap = await r.fetch();
      const govde = await cevap.json() as { talepler: { id: string }[] };
      const talepler = govde.talepler.filter((t) => t.id === bekleyen.id || t.id === onayli.id);
      await r.fulfill({ response: cevap, json: { ...govde, talepler, toplam: talepler.length } });
    });
    const tanim = uyarla(talepGosterimleri[1]!, [['ORN kesici uç', uc.ad], ['ORN iş eldiveni', eldiven.ad], ['ORN-ST-002', no], ['ORN Takım', takim.ad], ['ORN Kesici', kesici.ad]]);
    await ac(tanim.yol);
    await gosterimiYap(page, tanim);
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('mal kabul', () => {
  test.use({ hesap: 'ornek.depo' });
  test('mal kabul gösteriminin adımları asıl sunucuda aynı sonucu verir', async ({ page, ac, ag, playwright }) => {
    test.setTimeout(120_000);
    const i = istemciAc(playwright);
    const kurulum = { i, r: rastgeleUret(randomInt(1_000_000)), bugun: tesisGunu() };
    const tedarikci = await firmaAc(kurulum, 'tedarikci');
    await tedarikciKaydet(kurulum, tedarikci);
    // Örnekteki gibi: 30'luk iki açık sipariş. Hazırlığın hammaddesi kilogramla tutulur.
    const [ilk, ikinci] = [await kartAc(kurulum, 'hammadde'), await kartAc(kurulum, 'hammadde')];
    for (const kart of [ilk, ikinci]) await siparisVer(kurulum, kart.no, 30, tedarikci);
    // Numarayı sunucu verir.
    const acik = await i.oku('ornek.depo', '/stok/acik-siparis-satirlari') as { satirlar: { malzemeId: number; siparisNo: string }[] };
    const siparisNo = acik.satirlar.find((s) => s.malzemeId === ilk.no)?.siparisNo ?? '';
    await i.kapat();

    const tanim = uyarla(malKabulGosterimleri[0]!, [['ORN-SIP-101', siparisNo], ['ORN çubuk Ø50', ilk.ad], ['ORN levha', ikinci.ad], ['levha', ikinci.ad], ['30 adet', '30 kg'], ['ORN-IRS-', kurulum.r.kod('irs')]]);
    await ac(tanim.yol);
    await gosterimiYap(page, tanim);
    // Tek beklenen ret siparişten fazla sorusudur; tarayıcının konsol satırı ucun adını taşımaz.
    expect(ag.hatalar.filter((h) => !/^409 POST .*\/stok\/mal-kabul|^konsol: .* 409 /.test(h))).toEqual([]);
  });
});

test.describe('talep açma', () => {
  test.use({ hesap: 'ornek.depo' });
  test('talep açma gösteriminin adımları asıl sunucuda aynı sonucu verir', async ({ page, ac, ag, playwright }) => {
    test.setTimeout(120_000);
    const i = istemciAc(playwright);
    const kurulum = { i, r: rastgeleUret(randomInt(1_000_000)), bugun: tesisGunu() };
    const kart = await kartAc(kurulum, 'hammadde');
    await i.kapat();
    const tanim = uyarla(talepGosterimleri[0]!, [['ORN kesici uç', kart.ad], ['kesici', kart.ad], ['ORN aparat', kurulum.r.kod('aparat')]]);
    await ac(tanim.yol);
    await gosterimiYap(page, tanim);
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('kalite kararı', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('kalite kararı gösteriminin adımları asıl sunucuda aynı sonucu verir', async ({ page, ac, ag, playwright }) => {
    test.setTimeout(120_000);
    const i = istemciAc(playwright);
    const kurulum = { i, r: rastgeleUret(randomInt(1_000_000)), bugun: tesisGunu() };
    const tesis = await tesisKur(kurulum);
    await yetkinlikVer(i, [tesis]);
    const { emir } = await terminaldeEmir(kurulum, tesis, 10);
    const op10 = emir.isEmirleri.find((x) => x.opNo === 10)!;
    const terminalden = (tur: 'events' | 'counts', satir: Record<string, unknown>) => i.yaz('ornek.operator1', `/arkon/kayitlar/${tur}/ekle`, { satirlar: [{ cid: kurulum.r.kod('cid'), pkgId: op10.paket, machine: tesis.torna.kod, ...satir }], kaynak: 'y1' });
    await terminalden('events', { state: 'running' });
    // Örnekteki gibi: operatör beş parçayı hatalı ayırır.
    const neden = liste(await i.oku('ornek.operator1', '/hurda-nedenleri'), 'nedenler').find((n) => alan(n, 'aktif') !== false);
    const kayit = await i.yaz('ornek.operator1', `/uretim-emirleri/${String(emir.id)}/hatali`, { isEmriId: op10.id, hurdaNedeniKodu: alan(neden, 'kod'), adet: 5, aciklama: null });
    await i.kapat();

    // Turun öteki senaryolarının bekleyen işleri gizlenir: karar bitince ekran sıradaki işi kendisi açar.
    for (const [yol, ad] of [['hatali', 'kayitlar'], ['ilk-parca', 'emirler'], ['giris', 'kayitlar']] as const) {
      await page.route(`**/api/kalite-merkezi/${yol}/bekleyenler`, async (r) => {
        const cevap = await r.fetch();
        const govde = await cevap.json() as Record<string, { id: number }[]>;
        await r.fulfill({ response: cevap, json: { ...govde, [ad]: (govde[ad] ?? []).filter((x) => yol === 'hatali' && x.id === alan(kayit, 'kayitId')) } });
      });
    }
    await page.route('**/api/kalite-merkezi/ayirmalar', async (r) => {
      const cevap = await r.fetch();
      await r.fulfill({ response: cevap, json: { ...await cevap.json() as object, ayirmalar: [] } });
    });
    // Örnek veride kalibrasyon işleri de bekler: liste boşalmaz, yalnız bu emrin satırı düşer.
    const tanim = uyarla(kaliteGosterimleri[0]!, [['Ölçü dışı', String(alan(neden, 'ad'))], ['.tc-km1-bos', '.tc-km1-grup']]);
    await ac(tanim.yol);
    await expect(page.locator('.tc-km1-grup')).toContainText(emir.no);
    await gosterimiYap(page, tanim);
    await expect(page.locator('.tc-km1-grup')).not.toContainText(emir.no);
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('planlama', () => {
  test.use({ hesap: 'ornek.planlama' });
  // Önceki işler örnekteki gibi canlı planda durur: plan yoksa kurulur, varsa plansız emirler yerleştirilir.
  async function planiCanliyaAl(page: Page, ac: (yol: string) => Promise<void>, ag: Ag, planVar: boolean): Promise<void> {
    if (!planVar) {
      await ac('/plan/plan');
      await page.getByRole('button', { name: 'Planı kur' }).first().click();
      await expect(page.getByText('Plan kuruldu.').first()).toBeVisible({ timeout: 60_000 });
    }
    await ac('/plan');
    if (planVar) {
      await page.locator('.tc-pyq-planla > button').filter({ visible: true }).click();
      await page.getByRole('menuitem', { name: /^Plansızları yerleştir/ }).click();
    }
    await expect(page.locator('.ypn-kapi > button')).toContainText('Canlıya al', { timeout: 30_000 });
    await page.locator('.ypn-kapi > button').click();
    const canliyaAl = page.locator('.ypn-karar .tc-dugme-birincil');
    await canliyaAl.click({ timeout: 30_000 });
    // Mesai içinde önceki gösterimlerin işi 4 saatten yakındır; canlıya alma gerekçe ister.
    const gerekce = page.getByLabel(/^Gerekçe \(zorunlu: 4 saat kuralı/);
    await expect(page.locator('.ypn-sonuc').or(gerekce).first()).toBeVisible({ timeout: 30_000 });
    if (await gerekce.isVisible()) {
      await gerekce.fill('Gösterim öncesi hazırlık.');
      expect(ag.hatalar.filter((h) => !/^(?:409 POST|konsol: .* 409 )/.test(h))).toEqual([]);
      ag.sifirla();
      await canliyaAl.click();
    }
    await expect(page.locator('.ypn-sonuc')).toContainText('Plan canlıda', { timeout: 30_000 });
  }

  test('planlama gösteriminin adımları asıl sunucuda aynı sonucu verir', async ({ page, ac, ag, playwright }) => {
    test.setTimeout(180_000);
    const i = istemciAc(playwright);
    const kurulum = { i, r: rastgeleUret(randomInt(1_000_000)), bugun: tesisGunu() };
    const tesis = await tesisKur(kurulum);
    await yetkinlikVer(i, [tesis]);
    const parca = await parcaKur(kurulum, tesis);
    await emirAc(kurulum, parca, 20);
    await planlamaKaydiAc(i, kurulum.bugun);
    const kayit = await i.oku('ornek.planlama', '/plan/planlama-calismasi') as { calisma: { plan: unknown } | null };
    // Kokpit kişinin ilk açılışındaki gibi emir tablosuyla açılır; ekran testlerinin ortak kurulumu onu Gantt'ta açar.
    await page.addInitScript((g) => { localStorage.setItem('coremes.kokpit-gorunum', g); }, JSON.stringify(ILK_GORUNUM));
    await planiCanliyaAl(page, ac, ag, (kayit.calisma?.plan ?? null) !== null);

    // Yeni emir plan canlıdayken gelir: sayfa açılınca "başka sayfada değişti" satırı bekler, gönderme ilk basışta yine gitmelidir (5277).
    const yeni = await emirAc(kurulum, parca, 10);
    const { planSurumu } = await i.oku('ornek.planlama', '/plan/surum') as { planSurumu: number };
    await i.kapat();
    await ac('/plan');
    // Satırda emrin yalnız sonu yazar.
    await gosterimiYap(page, uyarla(planlamaGosterimleri[0]!, [['e:404', `e:${String(yeni.id)}`], ['UE-ORN-404', yeni.no.slice(-9)], ['sürüm 8', `sürüm ${String(planSurumu + 1)}`]]));
    expect(ag.hatalar).toEqual([]);
  });
});
