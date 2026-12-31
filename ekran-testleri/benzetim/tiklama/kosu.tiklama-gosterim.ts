import { randomInt, randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { gosterimler as kaliteGosterimleri } from '../../../istemci/src/moduller/kalite-merkezi/izle.ts';
import { gosterimler as planlamaGosterimleri } from '../../../istemci/src/moduller/plan/izle.ts';
import { gosterimler as malzemeGosterimleri } from '../../../istemci/src/moduller/malzemeler/izle.ts';
import { gosterimler as rotaGosterimleri } from '../../../istemci/src/moduller/recete-rota/izle.ts';
import { gosterimler as talepGosterimleri } from '../../../istemci/src/moduller/satin-alma/izle.ts';
import { gosterimler as malKabulGosterimleri } from '../../../istemci/src/moduller/stok/izle.ts';
import { ILK_GORUNUM } from '../../../istemci/src/moduller/plan/planlama/kokpit/kokpit-gorunum.ts';
import type { GosterimTanimi } from '../../../istemci/src/ortak/gosterim/tipler.ts';
import { gosterimler } from '../../../istemci/src/moduller/arkon/izle.ts';
import { emirAc, firmaAc, kartAc, hammaddeGir, milRotasi, onayaGonder, parcaKur, planlamaKaydiAc, terminaldeEmir, terminaleGonder, tesisGunu, tesisKur, yetkinlikVer, istasyonKonumu, PARCA_BASI_KG, type Kurulum } from './hazirlik.ts';
import { istemciAc, type Istemci } from './istemci.ts';
import { logoTaklidiAc } from '../hata/logo-taklidi.ts';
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

test.describe('malzeme verme ve sayım', () => {
  test.use({ hesap: 'ornek.depo' });
  test('işe malzeme verme ve sayım gösteriminin adımları asıl sunucuda aynı sonucu verir', async ({ page, ac, ag, playwright }) => {
    test.setTimeout(120_000);
    const i = istemciAc(playwright);
    const kurulum = { i, r: rastgeleUret(randomInt(1_000_000)), bugun: tesisGunu() };
    const tesis = await tesisKur(kurulum);
    const parca = await parcaKur(kurulum, tesis);
    const emir = await emirAc(kurulum, parca, 10);
    // Örnekteki gibi: boş bir rafta 40'lık tek lot, tornanın 4'lük isteği. Hazırlığın hammaddesi kilogramla tutulur.
    const raflar = liste(await i.oku('ornek.depo', '/stok/konumlar?tur=raf_gozu&sayfaBoyu=200'), 'satirlar');
    const raf = raflar.find((x) => alan(x, 'satirSayisi') === 0 && alan(x, 'aktif') === true);
    expect(raf, 'boş raf gözü').toBeDefined();
    const [rafId, rafAdi] = [Number(alan(raf, 'id')), `${String(alan(raf, 'depoKod'))} · ${String(alan(raf, 'kod'))}`];
    await i.yaz('ornek.depo', '/stok/mal-kabul', {
      tur: 'diger', irsaliyeNo: kurulum.r.kod('irs').slice(0, 30),
      satirlar: [{ malzemeId: parca.hammaddeNo, miktar: '40', konumId: rafId, parti: { tedarikciPartiNo: kurulum.r.kod('tp').slice(0, 30), dokumNo: null, sertifikaNo: null } }],
    });
    const istek = await i.yaz('ornek.operator1', '/stok/malzeme-istekleri/ac', { malzemeId: parca.hammaddeNo, miktar: '4', istasyonId: tesis.torna.id, not: null, kaynakKimligi: randomUUID(), uretimEmriId: emir.id });
    const istekId = Number(alan(istek, 'istek', 'id'));

    // Turun öteki işleri ve sayım farkları gizlenir: gösterim listedeki ilk satıra dokunur.
    await page.route(/\/api\/stok\/isler(\?|$)/, async (r) => {
      const cevap = await r.fetch();
      const govde = await cevap.json() as { satirlar: { tur: string; malzeme: string | null }[] };
      await r.fulfill({ response: cevap, json: { ...govde, satirlar: govde.satirlar.filter((x) => x.malzeme === parca.hammaddeAd) } });
    });
    await page.route(/\/api\/stok\/sayim-farklari(\?|$)/, async (r) => {
      const cevap = await r.fetch();
      const govde = await cevap.json() as { farklar: { malzemeId: number }[] };
      await r.fulfill({ response: cevap, json: { ...govde, farklar: govde.farklar.filter((x) => x.malzemeId === parca.hammaddeNo) } });
    });
    const gonderim = page.waitForResponse((c) => c.url().endsWith(`/stok/malzeme-istekleri/${String(istekId)}/lotlarla-gonder`) && c.status() === 200, { timeout: 100_000 });
    const tanim = uyarla(malKabulGosterimleri.find((g) => g.ad === 'malzeme-verme')!, [['ORN-DEP · ORN-A-01', rafAdi], ['ORN çubuk Ø50', parca.hammaddeAd]]);
    await ac(tanim.yol);
    await gosterimiYap(page, tanim);
    expect(ag.hatalar).toEqual([]);

    // Stok, operatör teslim alınca geçer; onay bekleyen sayım farkı toplamı değiştirmez.
    const teslim: unknown = alan(await (await gonderim).json(), 'teslim');
    const yerler = async () => {
      const b = liste(await i.oku('ornek.depo', `/stok/malzemeler/${String(parca.hammaddeNo)}`), 'bakiyeler');
      return Object.fromEntries(b.map((x) => [String(alan(x, 'konumId')), Number(alan(x, 'miktar'))]));
    };
    expect(await yerler()).toEqual({ [String(rafId)]: 40 });
    await i.yaz('ornek.operator1', `/stok/teslimler/${String(alan(teslim, 'id'))}/teslim-al`, { surum: alan(teslim, 'surum'), alinan: '4' });
    expect(await yerler()).toEqual({ [String(rafId)]: 36, [String(await istasyonKonumu(i, tesis.torna.id))]: 4 });
    await i.kapat();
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
    const tanim = uyarla(kaliteGosterimleri[0]!, [['Ölçü dışı', String(alan(neden, 'ad'))], ['.tc-km1-bugun .tc-durum-bos', '.tc-km1-bugun']]);
    await ac(tanim.yol);
    await expect(page.locator('.tc-km1-bugun')).toContainText(emir.no);
    await gosterimiYap(page, tanim);
    await expect(page.locator('.tc-km1-bugun')).not.toContainText(emir.no);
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

// 5542: malzeme açmanın beş yolu. Kart asıl katalogda açılır; alanları kaydından okunur.
type KartSatiri = { kimlik: string; no: number; kayit: { tur: string; g: Record<string, unknown>; dims: Record<string, number>; com: { kod: string }; onay: { durum: string } } };
// Bu andan sonra açılanlar: `sonra` sınırdaki kartı da verdiğinden önce açılmış olanlar kimliğinden elenir.
async function acilanKartlar(i: Istemci): Promise<() => Promise<KartSatiri[]>> {
  const sonra = new Date().toISOString();
  const oku = async () => (await i.oku('ornek.planlama', `/malzeme-katalogu-kartlari?sayfaBoyu=200&sonra=${encodeURIComponent(sonra)}`) as { satirlar: KartSatiri[] }).satirlar;
  const onceki = new Set((await oku()).map((k) => k.kimlik));
  return async () => (await oku()).filter((k) => !onceki.has(k.kimlik));
}
const ayarYaz = (i: Istemci, anahtar: string, deger: boolean) => i.yaz('ornek.yonetici', `/ayarlar/${anahtar}/degistir`, { deger });
const MAMUL_ALANLARI = { rev: 'B', yerlilik: 100 };

test.describe('mamul kartı açma', () => {
  test.use({ hesap: 'ornek.planlama' });
  test('mamul açma gösteriminin adımları asıl sunucuda aynı sonucu verir', async ({ page, ac, ag, playwright }) => {
    test.setTimeout(120_000);
    const i = istemciAc(playwright);
    const r = rastgeleUret(randomInt(1_000_000)), acilanlar = await acilanKartlar(i);
    const [ad, resim, musteri] = [r.kod('mil'), r.kod('resim'), r.kod('musteri')];
    const tanim = uyarla(malzemeGosterimleri[0]!, [['ORN mil', ad], ['ORN-R-100', resim], ['ORN-M-7', musteri]]);
    await ac(tanim.yol);
    await gosterimiYap(page, tanim);
    const kart = (await acilanlar()).find((k) => k.kayit.g['resim'] === resim)!;
    expect(kart.kayit).toMatchObject({ tur: 'mamul', g: { ad, resim, musteri, ...MAMUL_ALANLARI }, onay: { durum: 'onayda' } });
    // Dosyalar kaydın ardından gider.
    type Belge = { tur: string; resimNo: string; revizyonlar: { antetRev: string | null; dosyaAdi: string }[] };
    await expect.poll(async () => (await i.oku('ornek.planlama', `/cizimler/malzemeler/${String(kart.no)}/belgeler`) as { belgeler: Belge[] }).belgeler
      .map((b) => [b.tur, b.resimNo, b.revizyonlar[0]?.antetRev, b.revizyonlar[0]?.dosyaAdi]).sort()).toEqual([['3b-model', resim, 'B', `${resim}.step`], ['teknik-resim', resim, 'B', `${resim}.pdf`]]);
    await i.kapat();
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('hammadde kartı açma', () => {
  test.use({ hesap: 'ornek.planlama' });
  test('hammadde açma gösteriminin adımları asıl sunucuda aynı sonucu verir', async ({ page, ac, ag, playwright }) => {
    test.setTimeout(120_000);
    const i = istemciAc(playwright);
    const acilanlar = await acilanKartlar(i), d = randomInt(300, 400), l = randomInt(1000, 6000);
    // Hazır çaplardan biri: aynı ölçünün ikinci kartı açılmaz.
    const cip = ['30', '40', '50', '60', '80', '100'][randomInt(6)]!;
    const tanim = uyarla(malzemeGosterimleri[1]!, [['Çapı seçin: 70', `Çapı seçin: ${cip}`], ['"70"', `"${cip}"`], ['Ø90x3000', `Ø${String(d)}x${String(l)}`]]);
    await ac(tanim.yol);
    await gosterimiYap(page, tanim);
    const kartlar = (await acilanlar()).map((k) => k.kayit).sort((a, b) => Number(a.dims['d']) - Number(b.dims['d']));
    await i.kapat();
    const ortak = { tur: 'hammadde', grade: '6082', form: 'cubuk', opts: { durum: 'T6' }, onay: { durum: 'onayda' } };
    expect(kartlar).toMatchObject([{ ...ortak, dims: { d: Number(cip), l: 3000 } }, { ...ortak, dims: { d, l }, com: { birim: 'adet', sertifika: ['EN 10204 3.1'] } }]);
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('toplu malzeme açma', () => {
  test.use({ hesap: 'ornek.planlama' });
  test('toplu açma gösteriminin adımları asıl sunucuda aynı sonucu verir', async ({ page, ac, ag, playwright }) => {
    test.setTimeout(120_000);
    const i = istemciAc(playwright);
    const r = rastgeleUret(randomInt(1_000_000)), acilanlar = await acilanKartlar(i);
    // Yakın ölçüde kart varsa satır "Aynısı" sayılır: çap hazır listede ve hammadde denemesinde olmayan aralıktandır.
    const d = randomInt(410, 990), l = randomInt(1000, 6000);
    const [flans, burc, resim1, resim2, m1, m2] = ['flans', 'burc', 'resim', 'resim', 'musteri', 'musteri'].map((x) => r.kod(x)) as [string, string, string, string, string, string];
    const tanim = uyarla(malzemeGosterimleri[2]!, [['ORN flanş', flans], ['ORN burç', burc], ['ORN-R-201', resim1], ['ORN-R-202', resim2], ['ORN-M-21', m1], ['ORN-M-22', m2], ['Ø50x3000', `Ø${String(d)}x${String(l)}`]]);
    const kaydedilen: string[] = [];
    page.on('request', (x) => { if (x.method() === 'POST' && x.url().endsWith('/kaydet')) kaydedilen.push((x.postDataJSON() as KartSatiri).kayit.onay.durum); });
    await ac(tanim.yol);
    await gosterimiYap(page, tanim);
    const kartlar = (await acilanlar()).map((k) => k.kayit).sort((a, b) => b.tur.localeCompare(a.tur) || String(a.g['resim']).localeCompare(String(b.g['resim'])));
    await i.kapat();
    expect(kaydedilen).toEqual(['taslak', 'taslak', 'taslak']);
    const mamuller = [{ ad: flans, resim: resim1, rev: 'A', musteri: m1, yerlilik: 100 }, { ad: burc, resim: resim2, rev: 'B', musteri: m2, yerlilik: 100 }].sort((a, b) => a.resim.localeCompare(b.resim));
    expect(kartlar).toMatchObject([...mamuller.map((g) => ({ tur: 'mamul', g, onay: { durum: 'onayda' } })), { tur: 'hammadde', grade: '6082', dims: { d, l }, onay: { durum: 'onayda' } }]);
    expect(new Set(kartlar.map((k) => k.com.kod)).size).toBe(3);
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('Logo’dan malzeme alma', () => {
  test.use({ hesap: 'ornek.planlama' });
  test('Logo’dan alıp doldurma gösteriminin adımları asıl sunucuda, yerel Logo taklidiyle aynı sonucu verir', async ({ page, ac, ag, playwright }) => {
    const adres = process.env['TMIV2_LOGO_KOPRU_ADRESI'];
    // Sunucu bu adresi açılışta okur; yoksa Logo araması hiç açılmaz. Atlanan deneme rapora geçti diye girmez.
    test.skip(adres === undefined || adres === '', 'TMIV2_LOGO_KOPRU_ADRESI yok: denenmedi');
    test.setTimeout(150_000);
    const i = istemciAc(playwright);
    const r = rastgeleUret(randomInt(1_000_000)), acilanlar = await acilanKartlar(i);
    const [kod, ad, resim, musteri] = [r.kod('logo'), r.kod('mil'), r.kod('resim'), r.kod('musteri')], ref = randomInt(1_000_000, 2_000_000_000);
    const taklit = await logoTaklidiAc(Number(new URL(adres!).port), tesisGunu());
    const AYARLAR = ['logo.malzeme-aramasi', 'logo.baglanti'];
    try {
      taklit.malzemeler = [{ ref, kod, ad: `${ad} Logo` }];
      for (const a of AYARLAR) await ayarYaz(i, a, true);
      const tanim = uyarla(malzemeGosterimleri[3]!, [['logo-910001', `logo-${String(ref)}`], ['ORN-LG-100', kod], ['ORN mil', ad], ['ORN-R-300', resim], ['ORN-M-30', musteri]]);
      await ac(tanim.yol);
      await gosterimiYap(page, tanim);
      expect(await acilanlar()).toMatchObject([{ kimlik: `logo-${String(ref)}`, kayit: { tur: 'mamul', g: { ad, resim, musteri, ...MAMUL_ALANLARI }, onay: { durum: 'onayda' } } }]);
      // Logo kodu kartta okunur; aynı kart ikinci kez alınınca yenisi açılmaz.
      await ac(`${tanim.yol}/kart/logo-${String(ref)}`);
      await expect(page.locator('main').first()).toContainText(kod);
      const ikinci = await i.dene('ornek.planlama', `/malzeme-logo-kartlari/${String(ref)}/al`, { tur: 'mamul', birim: 'adet', onek: null });
      expect(ikinci.durum).toBe(409);
      expect(await acilanlar()).toHaveLength(1);
      expect(taklit.yazmalar).toEqual([]);
    } finally {
      for (const a of AYARLAR) await ayarYaz(i, a, false);
      await i.kapat();
      await taklit.kapat();
    }
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('malzeme kartı onaylama', () => {
  test.use({ hesap: 'ornek.mudur' });
  test('onaylama gösteriminin adımları asıl sunucuda aynı sonucu verir; dört göz açıkken gönderen onaylayamaz', async ({ page, ac, ag, playwright }) => {
    test.setTimeout(120_000);
    const i = istemciAc(playwright);
    const kurulum = { i, r: rastgeleUret(randomInt(1_000_000)), bugun: tesisGunu() };
    const acilanlar = await acilanKartlar(i);
    const { dortGoz } = await i.oku('ornek.mudur', '/malzeme-katalogu-ayarlari') as { dortGoz: boolean };
    await ayarYaz(i, 'malzemeler.dort-goz', true);
    try {
      const kendi = await onayaGonder(kurulum, 'mamul', 'ornek.kalite');
      const red = await kendi.onayla('ornek.kalite');
      expect(red.durum, JSON.stringify(red.govde)).toBeGreaterThanOrEqual(400);
      const kart = await onayaGonder(kurulum, 'mamul');
      const tanim = uyarla(malzemeGosterimleri[4]!, [['orn-bekleyen', kart.kimlik], ['ORN mil', kart.ad]]);
      await ac(tanim.yol);
      await gosterimiYap(page, tanim);
      const durumlar = new Map((await acilanlar()).map((k) => [k.kimlik, k.kayit.onay.durum]));
      expect([durumlar.get(kart.kimlik), durumlar.get(kendi.kimlik)]).toEqual(['aktif', 'onayda']);
    } finally {
      await ayarYaz(i, 'malzemeler.dort-goz', dortGoz);
      await i.kapat();
    }
    expect(ag.hatalar).toEqual([]);
  });
});

// 5555: rota asıl ekranda kurulur, onaya gider, başka bir yetkili yürürlüğe alır; kayıt sunucudan okunur.
type RotaKaydi = { revizyonlar: { id: number; harf: string; durum: string }[] };
type RotaAyrintisi = { adimlar: { opNo: number; operasyonTipi: { kod: string }; dal: string | null; kaynak: { tur: string; id: number | null } | null; bilesenler: { malzeme: { id: number }; miktar: string }[] }[] };
const rotaRevizyonu = async (i: Istemci, urunNo: number) => (await i.oku('ornek.planlama', `/rota/urunler/${String(urunNo)}`) as RotaKaydi).revizyonlar[0]!;

test.describe('rota oluşturma ve onaylama', () => {
  test.use({ hesap: 'ornek.planlama' });
  test('rota oluşturma gösteriminin adımları asıl sunucuda aynı sonucu verir', async ({ page, ac, ag, playwright }) => {
    test.setTimeout(180_000);
    const i = istemciAc(playwright);
    const kurulum = { i, r: rastgeleUret(randomInt(1_000_000)), bugun: tesisGunu() };
    const tesis = await tesisKur(kurulum);
    const [urun, kisa, benzer, cubuk] = [await kartAc(kurulum, 'mamul', false), await kartAc(kurulum, 'mamul', false), await kartAc(kurulum, 'mamul'), await kartAc(kurulum, 'hammadde')];
    await milRotasi(kurulum, benzer.no, cubuk.no, tesis);
    const kontrol = (await i.oku('ornek.planlama', '/istasyonlar') as { istasyonlar: { id: number; kod: string; ad: string }[] }).istasyonlar.find((x) => x.id === tesis.kontrol.id)!;
    // Dakikalık tarama gösterimin ortasına denk gelebilir; burada koşturulur ki sonuç saate bağlı kalmasın.
    await i.yaz('ornek.planlama', '/rota/karttan-taslaklar', {});
    await ac('/recete-rota');
    await gosterimiYap(page, uyarla(rotaGosterimleri[0]!, [
      ['MM-ORN-00011', urun.kod], ['MM-ORN-00012', kisa.kod], ['00011', urun.kod], ['00012', kisa.kod], ['HM-ORN-00021 ORN çubuk Ø50×3000 mm', `${cubuk.kod} ${cubuk.ad}`], ['HM-ORN-00021', cubuk.kod],
      ['ORN çubuk', cubuk.ad], ['"deger":"çubuk"', `"deger":"${cubuk.kod}"`], ['ORN kısa kamalı mil', kisa.ad], ['.tc-rr1-sb-satir:first-of-type', `.tc-rr1-sb-satir:has-text('${benzer.kod}')`],
      ['ORN kamalı mil', benzer.ad], ['ORN mil', urun.ad], ['ORN-K1', kontrol.kod], ['ORN kontrol masası', kontrol.ad],
    ]));
    const rev = await rotaRevizyonu(i, urun.no);
    expect(rev).toMatchObject({ harf: 'A', durum: 'onay_bekliyor' });
    const { adimlar } = await i.oku('ornek.planlama', `/rota/revizyonlar/${String(rev.id)}`) as RotaAyrintisi;
    expect(adimlar.map((a) => [a.opNo, a.operasyonTipi.kod])).toEqual([[10, 'TRN'], [20, 'FRZ'], [30, 'ISI'], [40, 'BM']]);
    expect(adimlar[0]!.bilesenler.map((b) => [b.malzeme.id, Number(b.miktar)])).toEqual([[cubuk.no, 3.3]]);
    // Dal birleşince taslak kendiliğinden kaydolur.
    await expect.poll(async () => (await i.oku('ornek.planlama', `/rota/revizyonlar/${String((await rotaRevizyonu(i, kisa.no)).id)}`) as RotaAyrintisi).adimlar.map((a) => [a.operasyonTipi.kod, a.dal]))
      .toEqual([['TRN', null], ['LMK', 'A'], ['ISI', null], ['CPK', null], ['BM', null]]);
    await i.kapat();
    expect(ag.hatalar).toEqual([]);
  });

  test.describe('onaylayan', () => {
    test.use({ hesap: 'ornek.mudur' });
    test('rota onaylama gösteriminin adımları asıl sunucuda aynı sonucu verir', async ({ page, ac, ag, playwright }) => {
      test.setTimeout(120_000);
      const i = istemciAc(playwright);
      const kurulum = { i, r: rastgeleUret(randomInt(1_000_000)), bugun: tesisGunu() };
      const tesis = await tesisKur(kurulum);
      const [urun, cubuk] = [await kartAc(kurulum, 'mamul'), await kartAc(kurulum, 'hammadde')];
      await milRotasi(kurulum, urun.no, cubuk.no, tesis, 'onayda');
      await ac('/recete-rota');
      await gosterimiYap(page, uyarla(rotaGosterimleri[1]!, [['MM-ORN-00011', urun.kod], ['00011', urun.kod], ['ORN kısa kamalı mil', urun.ad]]));
      expect(await rotaRevizyonu(i, urun.no)).toMatchObject({ harf: 'A', durum: 'yururlukte' });
      await i.kapat();
      expect(ag.hatalar).toEqual([]);
    });
  });
});
