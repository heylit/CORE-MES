import type { Locator, Page } from '@playwright/test';
import { expect } from './ortak.ts';
import { kmEmirKalitesi, kmEmirKaliteListesi, kmEmirPlani, kmEmirPlaniGovdesi, kmParcaOlcumleriCevabi } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import type { KmEmirKaliteListesi, KmEmirKalitesi, KmEmirPlani } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import { kontrolLotlariCevabi, kontrolLotuBolmeGovdesi, kontrolLotuKararCevabi, kontrolLotuKararGovdesi, type KontrolLotu, type KontrolLotuKarari } from '#paylasilan/sozlesme/kontrol-lotu.ts';
import { emirKaliteCevabi, ornekAdim, ornekEmir, ornekListe, ornekParti, ornekSatir } from '../istemci/src/moduller/kalite-merkezi/yeni/emirler/emir-ornek.ts';

// Üretim emrinin kalite sayfası (5682) için sahte cevaplar; gerçek uçlar sunucu testindedir (kalite-merkezi/emir-kalitesi). Veri uydurmadır.
interface SahteEmir { kimlik: string; no: string; acik: boolean; malzemeNo: number | null; parcaNo: string | null; parcaAdi: string | null; miktar: number | null }

// Yalnız künyesi olan emir: raporları ve ekleri sınayan testler bunu açar.
export async function emirKaliteSahte(page: Page, emirler: readonly SahteEmir[]): Promise<void> {
  await page.route('**/api/kalite-merkezi/uretim-emirleri**', (r) => {
    const { pathname, search } = new URL(r.request().url());
    const cevap = emirKaliteCevabi(pathname.replace('/api', '') + search, emirler as Parameters<typeof emirKaliteCevabi>[1]);
    return cevap === null ? r.fulfill({ status: 404, json: { kod: 'BULUNAMADI', mesaj: 'Üretim emri bulunamadı.' } }) : r.fulfill({ json: cevap });
  });
}

// Emrin raporları ve öteki eylemleri başlığın menüsündedir; açılan menüdeki satır döner.
export async function emirMenusu(page: Page, oge: string): Promise<Locator> {
  await page.getByRole('button', { name: /kalite kontrolü: diğer işlemler$/ }).click();
  return page.getByRole('menuitem', { name: oge });
}

const MALZEME_NO = 900001;
export const EMIR = { id: 7, no: 'ORN-UE-0207', parcaNo: 'ORN-KVN-52', parcaAdi: 'Deneme kovan', malzemeNo: MALZEME_NO };
const OLCULER = ['Ø52 H7', '38', 'Ø20 H7', '12.5', 'M6', 'Ra 0.8', 'Ø8 H7', '64', 'R3', '0.02', 'Ø31', '5'];
// Ölçülerin resimdeki yeri: sayfa 1600 x 800 noktadır.
const YERLER = [[330, 380], [800, 700], [800, 330], [470, 130], [1180, 250], [620, 250], [1000, 460], [560, 620], [1290, 520], [1010, 140], [1330, 380], [260, 590]] as const;
const balon = (no: number, nominal: string) => ({
  id: no, no, nominal, tolerans: null, alt: nominal === 'M6' ? null : '9.95', ust: nominal === 'M6' ? null : '10.05', alet: 'Mikrometre', siklik: null, kritik: no <= 2, yontem: null, olcuAletiGerekir: false,
  tur: null, sayfa: 1, x: YERLER[no - 1]![0], y: YERLER[no - 1]![1], yaziKutusu: null, yer: null, yerKipi: null, yerKontrol: false, surum: 1, sinif: null, olusturanOperasyonId: null, tepkiPlani: null,
});
const HEPSI = OLCULER.map((_x, i) => i + 1);
const AQL = { seviye: 'II' as const, kr: '%100' as const, mj: '1.0' as const, mn: '2.5' as const };
const kural = (ne: 'ilk' | 'her' | 'aql', n?: number) => ({ kimlik: ne, ne, ...(n === undefined ? {} : { n }), kim: ['operator' as const], balonlar: 'hepsi' as const, ...(ne === 'ilk' ? { kapi: true } : {}), ...(ne === 'aql' ? { aql: AQL } : {}) });
export const PARCA = {
  resimler: [{
    id: 1, malzemeNo: MALZEME_NO, tur: 'resim', merkezBelgeId: 11, ozet: 'a'.repeat(64), ad: 'ORN kovan resmi', revizyon: 'B', aktif: true, surum: 1, eklendi: '2026-12-01T08:00:00.000Z',
    gruplarSurum: 1, karakteristikSurum: 1, kontrolAsamasi: 'on_seri', kontrolTablosuSurum: 1, balonlar: OLCULER.map((ad, i) => balon(i + 1, ad)), gruplar: [],
  }],
  alinmamis: 0, operasyonlar: [{ operasyonId: 501, opNo: 10, ad: 'Tornalama' }, { operasyonId: 502, opNo: 40, ad: 'Son kontrol' }], numunePlanlari: [{ opNo: 10, surum: 1, kurallar: [kural('ilk'), kural('her', 10)] }],
};
// Uydurma kovan kesiti; yer PDF noktasıdır, kökeni sol alttır.
const CIZGILER = '0.6 w 40 30 m 160 30 l 160 75 l 125 75 l 125 85 l 60 85 l 60 75 l 40 75 l h S 40 45 m 160 45 l S 40 60 m 160 60 l S 80 60 m 80 45 l S 120 60 m 120 45 l S 0.2 w [4 1.5 1 1.5] 0 d 30 52.5 m 170 52.5 l S [] 0 d 40 18 m 160 18 l S 40 28 m 40 15 l S 160 28 m 160 15 l S';
export const CIZIM = Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]/Contents 4 0 R/Resources<<>>>>endobj 4 0 obj<</Length ${String(CIZGILER.length)}>>stream\n${CIZGILER}\nendstream endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n`);

const lotNumuneleri = Array.from({ length: 40 }, (_x, i) => ({ sira: i + 1, kume: i < 13 ? 0 : 1, hal: 'tamam' as const, eksik: 0 }));
const EMIR_CEVABI: KmEmirKalitesi = ornekEmir({
  id: EMIR.id, emirNo: EMIR.no, malzemeNo: MALZEME_NO, parcaNo: EMIR.parcaNo, parcaAdi: EMIR.parcaAdi, adet: 40, termin: '2027-01-08', olcu: 12, malzemeLotlari: ['ORN-LOT-0031'],
  resimler: [{ id: 1, ad: 'ORN kovan resmi', revizyon: 'B' }], is: { kod: 'olculecek', opNo: 10, adet: 2 },
  adimlar: [
    ornekAdim({ isEmriId: 71, opNo: 10, ad: 'Tornalama', istasyon: 'ORN Torna', adet: 40, sayilan: 24, balonlar: HEPSI, kritik: 2, plan: { kaynak: 'parca', kurallar: [kural('ilk'), kural('her', 10)], aql: null, siddet: null, tabanGecti: false }, partiler: [ornekParti({
      adet: 40, sayilan: 24, kumeler: [HEPSI], yapilan: 1, sinirDisi: 1, olculecek: 2, numuneler: [
        { sira: 1, kume: 0, hal: 'bozuk', eksik: 0 }, { sira: 10, kume: 0, hal: 'eksik', eksik: 11 }, { sira: 20, kume: 0, hal: 'bos', eksik: 12 }, { sira: 30, kume: 0, hal: 'bos', eksik: 12 }, { sira: 40, kume: 0, hal: 'bos', eksik: 12 },
      ],
    })] }),
    ornekAdim({ isEmriId: 72, opNo: 20, ad: 'Frezeleme', istasyon: 'ORN Freze', durum: 'bekliyor', adet: 40, sayilan: 0, balonlar: [3, 4], kritik: 0, plan: null, hal: 'plan-yok', halAdedi: null, partiler: [] }),
    ornekAdim({ isEmriId: 73, opNo: 30, ad: 'Eloksal kaplama', istasyon: null, tur: 'fason', durum: 'bekliyor', adet: 40, sayilan: null, balonlar: [], kritik: 0, plan: null, hal: 'gkk', halAdedi: null, partiler: [] }),
    ornekAdim({ isEmriId: 74, opNo: 40, ad: 'Son kontrol', istasyon: 'ORN Kalite istasyonu', tur: 'kalite', adet: 40, sayilan: 0, balonlar: HEPSI, kritik: 2, hal: 'karar', halAdedi: null,
      plan: { kaynak: 'parca', kurallar: [kural('aql')], aql: AQL, siddet: 'normal', tabanGecti: false }, partiler: [ornekParti({
        adet: 40, sayilan: 0, kumeler: [HEPSI, [1, 2]], numuneler: lotNumuneleri, yapilan: 40, sinirDisi: 0, olculecek: 0,
        siniflar: [{ sinif: 'Kritik', n: 40, ac: 0, bulunan: 0 }, { sinif: 'Majör', n: 13, ac: 0, bulunan: 0 }, { sinif: 'Minör', n: 8, ac: 1, bulunan: 0 }],
      })] }),
  ],
});
// Emre özel planın hâlleri: planı emirde yazılmış operasyon, sıkılaştırılmış muayenede gevşek kalan lot kuralı, adımı kalkmış plan.
export const OZEL_EMIR: KmEmirKalitesi = {
  ...EMIR_CEVABI, bostaPlanlar: [{ opNo: 25 }], adimlar: EMIR_CEVABI.adimlar.map((a) => (a.plan === null ? a
    : { ...a, terminalEski: a.tur === 'uretim', planKilidi: a.tur === 'kalite' ? 'ret' : null, plan: { ...a.plan, kaynak: 'emir', tabanGecti: a.tur === 'kalite' } })),
};
// Seyrek hâller: bölünmüş iş, resimde ölçüsü olmayan operasyon, reddedilmiş kontrol lotu.
const [TORNA, FREZE, , SON] = EMIR_CEVABI.adimlar;
// Ölçüm yazılırken 5 + 35 parçaya bölünmüş iş: 10. parça hiçbir partinin listesinde yoktur.
export const YENIDEN_BOLUNEN_EMIR: KmEmirKalitesi = { ...EMIR_CEVABI, adimlar: EMIR_CEVABI.adimlar.map((a) => (a !== TORNA ? a : {
  ...a, partisiz: 24, partiler: [ornekParti({ no: 1, adet: 5, kumeler: [HEPSI] }), ornekParti({ no: 2, adet: 35, kumeler: [HEPSI] })],
})) };
export const SEYREK_EMIR: KmEmirKalitesi = {
  ...EMIR_CEVABI, is: { kod: 'ret', opNo: 40, adet: null },
  adimlar: [
    { ...TORNA!, partiler: [
      { ...TORNA!.partiler[0]!, no: 1, adet: 24 },
      ornekParti({ no: 2, adet: 16, sayilan: 10, kumeler: [HEPSI], yapilan: 0, olculecek: 2, numuneler: [{ sira: 1, kume: 0, hal: 'bos', eksik: 12 }, { sira: 10, kume: 0, hal: 'bos', eksik: 12 }] }),
    ] },
    { ...FREZE!, durum: 'calisiyor', balonlar: [], hal: 'olcu-yok' },
    { ...SON!, durum: 'tamam', hal: 'ret', partiler: [{ ...SON!.partiler[0]!, sinirDisi: 1, siniflar: [{ sinif: 'Kritik', n: 40, ac: 0, bulunan: 1 }, { sinif: 'Majör', n: 13, ac: 0, bulunan: 0 }, { sinif: 'Minör', n: 8, ac: 1, bulunan: 0 }],
      karar: { no: 'LOT-2026-0007', sonuc: 'Ret', kisi: 'Deneme Kaliteci', tarih: '2026-12-04' } }] },
  ],
};
// Kaydı olmayan kalite operasyonu: lotlara bölünebilir.
const kalitePartisi = SON!.partiler[0]!;
const bosParti = (adet: number) => ({
  ...kalitePartisi, adet, yapilan: 0, olculecek: adet, numuneler: kalitePartisi.numuneler.slice(0, adet).map((n) => ({ ...n, hal: 'bos' as const, eksik: kalitePartisi.kumeler[n.kume]!.length })),
  siniflar: kalitePartisi.siniflar!.map((s) => ({ ...s, n: Math.min(s.n ?? 0, adet) })),
});
export const OLCULMEMIS_EMIR: KmEmirKalitesi = { ...EMIR_CEVABI, adimlar: EMIR_CEVABI.adimlar.map((a) => (a !== SON ? a : { ...a, hal: 'olculecek', halAdedi: 40, partiler: [bosParti(40)] })) };
const LISTE: KmEmirKaliteListesi = ornekListe([
  ornekSatir({ id: EMIR.id, emirNo: EMIR.no, parcaNo: EMIR.parcaNo, parcaAdi: EMIR.parcaAdi, adet: 40, termin: '2027-01-08', suAnki: { opNo: 10, ad: 'Tornalama', sayilan: 24 }, olcu: 12, planli: 2, olculen: 3,
    olcum: { yapilan: 41, toplam: 45, sinirDisi: 1 }, lot: { hal: 'verilmedi', kararli: 0, toplam: 1 }, is: { kod: 'olculecek', opNo: 10, adet: 2 } }),
  ornekSatir({ id: 8, emirNo: 'ORN-UE-0208', parcaNo: 'ORN-FLN-0009', parcaAdi: 'Uzun adlı deneme bağlantı flanşı, altı delikli', adet: 1250, termin: '2027-01-12', suAnki: { opNo: 10, ad: 'Dik işleme', sayilan: 0 }, is: { kod: 'olcu-yok', opNo: null, adet: null } }),
]);

const EMIR_PLANI: KmEmirPlani = {
  emir: null, parca: { kurallar: [kural('ilk'), kural('her', 10)], surum: 1 }, parcaYeri: { opNo: 10, operasyonId: 501 }, etkilenen: 3,
};
export const OZEL_PLAN: KmEmirPlani = { ...EMIR_PLANI, emir: { kurallar: [kural('ilk'), { ...kural('her', 5), balonlar: [1, 3, 14] }], surum: 2, kisi: 'Deneme Kaliteci', zaman: '2026-12-04T06:40:00.000Z' } };

// Dolu emir: ölçülecek adım, plansız adım, fason ve kararı bekleyen kontrol lotu. Yazılan ölçümler döner.
// Balonlar çizimden önce gelir: çekim, çizginin kendisi ekrana gelip bekleme kartı kalkınca alınır.
export async function cizimHazir(page: Page): Promise<void> {
  const cizim = page.locator('.km-ek-resim img.tc-ay5-pdf');
  await expect(cizim).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => cizim.evaluate((g: HTMLImageElement) => g.complete && g.naturalWidth > 0)).toBe(true);
  await expect(page.locator('.km-ek-resim .tc-ay5-mesgul')).toHaveCount(0, { timeout: 15_000 });
}

// Kontrol lotu ve verilen karar. Süren operasyonda reddedilen lot yeniden sunulur; `ayrilan`, terminalde retten sonra ayrılan,
// `gelmeyen`, bölünmüş operasyonun son lotunda istasyona daha gelmemiş parçadır.
interface LotHali { verilen: KontrolLotuKarari[]; ayrilan: number; gelmeyen: number; lotlar: number[] | null }
const reddedildi = (l: LotHali): boolean => l.verilen.at(-1)?.karar === 'Ret';
// Kararı bekleyen ilk turun yerine boş numunesiyle ikinci tur gelir.
const kararliEmir = (emir: KmEmirKalitesi, l: LotHali): KmEmirKalitesi => (!reddedildi(l) ? emir : {
  ...emir, adimlar: emir.adimlar.map((a) => (a.tur !== 'kalite' ? a : { ...a, hal: 'ret', partiler: a.partiler.map((p) => ({
    ...p, karar: { no: l.verilen.at(-1)!.no, sonuc: 'Ret' as const, kisi: 'Deneme Kaliteci', tarih: '2026-12-04' },
    yeniden: { onceki: l.verilen.at(-1)!.no, adet: p.adet - l.ayrilan, siniflar: p.siniflar!.map((s) => ({ ...s, n: Math.min(s.n ?? 0, p.adet - l.ayrilan), bulunan: 0 })), kumeler: p.kumeler,
      numuneler: p.numuneler.slice(0, p.adet - l.ayrilan).map((n) => ({ ...n, hal: 'bos' as const, eksik: p.kumeler[n.kume]!.length })), yapilan: 0, sinirDisi: 0, olculecek: p.adet - l.ayrilan },
  })) })),
});
const ILK_LOT_NO = 1001;
const bolunenEmir = (emir: KmEmirKalitesi, l: LotHali): KmEmirKalitesi => (l.lotlar === null ? emir : {
  ...emir, adimlar: emir.adimlar.map((a) => (a.tur !== 'kalite' ? a : { ...a, partiler: l.lotlar!.map((adet, i) => ({ ...bosParti(adet), no: ILK_LOT_NO + i, lot: { sira: i + 1, toplam: l.lotlar!.length } })) })),
});
async function lotSahte(page: Page, emir: KmEmirKalitesi, giden: unknown[], hal: LotHali): Promise<void> {
  const karar = (k: Partial<KontrolLotuKarari>): KontrolLotuKarari => ({ no: 'LOT-2026-0008', karar: 'Kabul', kisi: 'Deneme Kaliteci', bulunan: { Kritik: 0, Majör: 0, Minör: 0 }, not: null, redde: null, serbest: null, uyari: null, ...k });
  const { verilen } = hal;
  await page.route('**/api/arkon/kontrol-lotlari/**', (r) => {
    const { pathname } = new URL(r.request().url());
    if (pathname.endsWith('/karar')) {
      const g = kontrolLotuKararGovdesi.parse(r.request().postDataJSON());
      giden.push(g);
      verilen.push(karar({ karar: g.karar === 'ret' ? 'Ret' : 'Kabul', bulunan: g.bulunan, not: g.not, redde: g.karar === 'ret' ? String(g.lotAdedi) : null }));
      return r.fulfill({ json: kontrolLotuKararCevabi.parse({ karar: verilen.at(-1), sayilan: g.kabulAdedi }) });
    }
    if (pathname.endsWith('/bol') || pathname.endsWith('/birlestir')) {
      const g = pathname.endsWith('/bol') ? kontrolLotuBolmeGovdesi.parse(r.request().postDataJSON()) : null;
      giden.push(g);
      hal.lotlar = g?.adetler ?? null;
      return r.fulfill({ json: { lotSayisi: hal.lotlar?.length ?? 1 } });
    }
    const adim = bolunenEmir(emir, hal).adimlar.find((a) => pathname.endsWith(`/${String(a.isEmriId)}`));
    const lotlar = (adim?.partiler ?? []).map((p): KontrolLotu => {
      const kararlar = [...(p.karar === null ? [] : [karar({ no: p.karar.no, karar: p.karar.sonuc, redde: p.karar.sonuc === 'Ret' ? String(p.adet) : null })]), ...verilen];
      if (reddedildi(hal)) return { parti: p.no, lot: p.lot, adet: p.adet, kalan: p.adet - hal.ayrilan, ayrilan: hal.ayrilan, gelmeyen: 0, engel: null, sunum: { onceki: verilen.at(-1)!.no, adet: p.adet - hal.ayrilan, retAdedi: p.adet }, kararlar };
      return { parti: p.no, lot: p.lot, adet: p.adet, kalan: kararlar.length > 0 ? 0 : p.adet, ayrilan: 0, gelmeyen: p.lot !== null && p.lot.sira === p.lot.toplam ? hal.gelmeyen : 0, engel: kararlar.length > 0 ? 'bitti' : null, sunum: null, kararlar };
    });
    const bolme = adim?.tur !== 'kalite' ? null : { adet: adim.adet, bolunmus: hal.lotlar !== null, eksik: 0, engel: verilen.length > 0 || adim.partiler.some((p) => p.yapilan > 0) ? 'kayit-var' as const : null };
    return r.fulfill({ json: kontrolLotlariCevabi.parse({ lotlar, bolme }) });
  });
}

export async function doluEmirSahte(page: Page, emir: KmEmirKalitesi = EMIR_CEVABI, plan: KmEmirPlani = EMIR_PLANI): Promise<{ giden: unknown[]; lot: LotHali }> {
  const giden: unknown[] = [];
  const lot: LotHali = { verilen: [], ayrilan: 0, gelmeyen: 0, lotlar: null };
  await lotSahte(page, emir, giden, lot);
  await page.route('**/api/kalite-merkezi/parca-kaynaklari*', (r) => r.fulfill({ json: { parcalar: [{ malzemeNo: MALZEME_NO, kod: EMIR.parcaNo, ad: EMIR.parcaAdi, aktif: true }] } }));
  await page.route(`**/api/kalite-merkezi/studyo/parcalar/${String(MALZEME_NO)}`, (r) => r.fulfill({ json: PARCA }));
  await page.route('**/api/kalite-merkezi/studyo/resimler/1/dosya*', (r) => r.fulfill({ body: CIZIM, contentType: 'application/pdf' }));
  await page.route('**/api/kalite-merkezi/studyo/olcumler/yaz', (r) => { giden.push(r.request().postDataJSON()); return r.fulfill({ json: { olcumler: [] } }); });
  await page.route('**/api/kalite-merkezi/uretim-emirleri**', (r) => {
    const url = new URL(r.request().url());
    if (url.pathname.endsWith('/numune-plani')) {
      if (r.request().method() === 'POST') giden.push(kmEmirPlaniGovdesi.parse(r.request().postDataJSON()));
      return r.fulfill({ json: kmEmirPlani.parse(plan) });
    }
    if (url.pathname.endsWith('/olcumler')) {
      const sira = Number(url.searchParams.get('sira')), is = Number(/adimlar\/(\d+)/.exec(url.pathname)?.[1]);
      const kayit = (balonId: number, deger = '10') => ({ id: balonId, balonId, ...(OLCULER[balonId - 1] === 'M6' ? { deger: null, nitel: 'gecer' } : { deger, nitel: null }), uygun: Number(deger) <= 10.05, kaynak: 'operator', kisi: 'Deneme Operatör', zaman: '2026-12-04T06:40:00.000Z' });
      const olcumler = url.searchParams.has('yeniden') || emir === OLCULMEMIS_EMIR && is === 74 ? [] : is === 74 && emir.adimlar.some((a) => a.isEmriId === is && a.partiler.some((p) => p.yapilan > 0)) ? (sira <= 13 ? HEPSI : [1, 2]).map((no) => kayit(no)) : sira === 1 ? HEPSI.map((no) => kayit(no, no === 1 ? '10.2' : '10')) : sira === 10 ? [kayit(1, '10.01')] : [];
      return r.fulfill({ json: kmParcaOlcumleriCevabi.parse({ olcumler }) });
    }
    return r.fulfill({ json: /\/\d+$/.test(url.pathname) ? kmEmirKalitesi.parse(kararliEmir(bolunenEmir(emir, lot), lot)) : kmEmirKaliteListesi.parse(LISTE) });
  });
  return { giden, lot };
}
