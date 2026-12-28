import type { Page } from '@playwright/test';
import { test } from './ortak.ts';

// Tek işli terminal: paket, stok cevapları ve adlar tarayıcıda uydurulur (ORN- sentetik); sunucuya yazma gitmez.
export const EMIR = 9908;
const paket = {
  no: 'UE-ORN-MALZEME', opType: 'cnc', st: {}, partNo: 'ORN-PRC-4', part: 'ORN burç', rev: 'A', op: 'Op 10 · Tornalama', machine: 'ORN-TORNA-1', target: 30, cycle: 30, due: '2026-12-31', priority: 'normal',
  material: '', note: '', files: [], primary: null, plan: [], samp: [], steps: [], tmi: { emirId: EMIR, isEmriId: 99800, opNo: 10 }, seq: 1, status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
};
const YERI = { id: 11, kod: 'ORN-TORNA-1', ad: 'ORN Torna' };
const uc = (kod: string, istasyonId: number | null) => ({ konumId: 40, kod, ad: null, istasyonId });
const girdi = (malzemeId: number, ad: string, ek: object = {}) => ({ malzemeId, kod: null, ad, birim: 'adet', birAdet: '1.000', gereken: '26.000', istasyonda: '4.000', emreVerilen: '0', yolda: '0', eksik: false, tasinan: false, yerler: [], istek: null, ...ek });
const gelen = { id: 81, no: 'TS-000081', malzemeId: 901, malzemeAd: 'ORN çubuk Ø50', birim: 'adet', miktar: '22.000', surum: 1, durum: 'yolda', partiId: null, statuId: null, uretimEmriId: EMIR, emirNo: 'ORN-UE-009908', istekId: null, aciklama: null,
  alinan: null, redNedeni: null, gonderenAd: 'Örnek Depocu', kapatanAd: null, aliciAd: null, gonderim: '2026-12-24T08:00:00Z', kapanis: null, kaynak: uc('ORN-DEPO', null), hedef: uc('ORN-TORNA-1', 11), kaliteDurumu: 'serbest' };
export const parca = { malzemeId: 905, kod: 'ORN-PRC-4', ad: 'ORN burç', partiId: 5, partiEtiketi: 'ORN-L5', statuId: 2, miktar: '4.000', yolda: '0', uretimEmriId: EMIR, emirNo: 'ORN-UE-009908', urunAd: 'ORN burç', getiren: null, gelis: null, koken: 'uretim',
  sonraki: { istasyonId: 12, kod: 'ORN-FREZE-1', ad: 'ORN Freze', opNo: 20 }, sonrakiYok: null, sonrakiAdim: null, kaliteDurumu: 'serbest' };

// Önceki istasyonda bekleyen, çubuk girdisinin malzemesi olan parça.
export const oncekinde = { ...parca, malzemeId: 901, kod: null, ad: 'ORN çubuk Ø50', partiId: null, partiEtiketi: null, statuId: null, miktar: '5.000', sonraki: null, kaynak: { id: 13, kod: 'ORN-TESTERE-1', ad: 'ORN Testere' } };

// Sahte stok: alınan, istenen ve gönderilen sonraki okumaya yansır.
export interface SahteKayit { yazilan: string[]; okunan: string[]; olaylar: { state?: string }[] }
export interface SahteHal {
  // Çalışan işte bir dakikadır 4 parça sayılmıştır; başlamamış işte kayıt yoktur.
  durum?: 'queued' | 'running'; iyi?: number;
  gelen?: boolean; bekleyen?: object[]; cikan?: object[]; eksik?: boolean; maddeler?: object[]; stokBozuk?: boolean;
  // Aynı istasyonun ek işleri: paketin farkı ve işin hâli.
  digerleri?: readonly { ek: { no: string } & Record<string, unknown>; durum?: 'queued' | 'setup' | 'running' | 'paused' }[];
}
export async function sahteTerminal(page: Page, ek: object = {}, hal: SahteHal = {}): Promise<SahteKayit> {
  const { durum = 'running', iyi = 4, eksik = true, maddeler = [], stokBozuk = false, bekleyen = [], digerleri = [] } = hal;
  const id = `ekran-malzeme-${test.info().testId}-${String(Date.now())}`;
  const isler = [{ govde: { ...paket, id, ...ek }, durum: durum as string, iyi }, ...digerleri.map((d, i) => ({
    govde: { ...paket, id: `${id}-${String(i)}`, seq: i + 2, tmi: { emirId: EMIR + i + 1, isEmriId: 99801 + i, opNo: 10 }, ...d.ek }, durum: d.durum ?? 'queued', iyi: d.durum ? 3 : 0,
  }))];
  const kayit: SahteKayit = { yazilan: [], okunan: [], olaylar: [] };
  let gelenler = hal.gelen === false ? [] : [gelen], cikan: object[] = hal.cikan ?? [parca];
  const tam = { istasyonda: '30.000' };
  const malzemeler = eksik ? [girdi(901, 'ORN çubuk Ø50', hal.gelen === false ? {} : { yolda: '22.000' }), girdi(902, 'ORN pim'), girdi(903, 'ORN conta')] : [girdi(901, 'ORN çubuk Ø50', tam)];
  const istek = { id: 7, no: 'MI-000007', durum: 'acik', yoldaTeslim: null };
  await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: isler.map(({ govde }) => ({ kimlik: govde.id, surum: 1, govde })) } }));
  await page.route(/\/api\/arkon\/belgeler\/results(\?.*)?$/, (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { belgeler: isler.filter((x) => x.durum !== 'queued').map((x) => ({ kimlik: x.govde.id, surum: 1,
    govde: { id: x.govde.id, no: x.govde.no, state: x.durum, good: x.iyi, scrap: 0, meas: {}, pins: [], at: Date.now() - 60_000 } })) } }) : r.fulfill({ json: { surum: 2 } })));
  await page.route('**/api/arkon/belgeler/results/*/yaz', (r) => r.fulfill({ json: { sonuc: 'yazildi', surum: Date.now() } }));
  await page.route('**/api/arkon/kayitlar/*/ekle', (r) => {
    if (r.request().url().includes('/events/')) kayit.olaylar.push(...(r.request().postDataJSON() as { satirlar: SahteKayit['olaylar'] }).satirlar);
    return r.fulfill({ json: { eklenen: 1, reddedilen: [], uyarilar: [] } });
  });
  await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
  await page.route('**/api/stok/hatali-parcalar/teslim-bekleyenler*', (r) => r.fulfill({ json: { hataliParcalar: [] } }));
  await page.route('**/api/arkon/is-emirleri/*/sahne', (r) => r.fulfill({ json: { sahne: null } }));
  await page.route(`**/api/adimli-emirler/${String(EMIR)}/adim-durumu/terminal`, (r) => r.fulfill({ json: { emirId: EMIR, adimlar: [] } }));
  await page.route(`**/api/adimli-emirler/${String(EMIR)}/hazirlik`, (r) => r.fulfill({ json: { maddeler: [], muafiyetler: [], isEmirleri: [] } }));
  await page.route(`**/api/adimli-emirler/${String(EMIR)}/is-emirleri/*/giren-siniri`, (r) => r.fulfill({ json: { giren: null, sayilan: 0, kesin: false } }));
  await page.route(`**/api/uretim-emirleri/${String(EMIR)}*`, (r) => r.fulfill({ json: { adimlar: maddeler } }));
  for (const n of digerleri.keys()) await page.route(new RegExp(`/api/(adimli-emirler|uretim-emirleri)/${String(EMIR + n + 1)}(/hazirlik)?(\\?.*)?$`), (r) => r.fulfill({ json: { adimlar: [], maddeler: [], muafiyetler: [], isEmirleri: [] } }));
  await page.route(/\/api\/stok\/(teslim-kutusu|teslimler)/, (r) => {
    const yol = new URL(r.request().url()).pathname.replace('/api/stok/', '');
    if (r.request().method() === 'GET') {
      if (stokBozuk) return r.fulfill({ status: 503, json: { kod: 'HATA', mesaj: 'ORN deneme' } });
      kayit.okunan.push(yol);
      switch (yol) {
        case 'teslim-kutusu': return r.fulfill({ json: { gelenler, gonderdiklerim: [], isteklerim: [], istasyonlar: [YERI], hedefIstasyonlar: [], depoKonumlari: [], araAlanlar: [] } });
        case 'teslim-kutusu/is-malzemeleri': return r.fulfill({ json: { isler: [{ uretimEmriId: EMIR, emirNo: 'ORN-UE-009908', opNo: 10, adimAd: 'Tornalama', urunAd: 'ORN burç', urunKod: null, calisiyor: true, siradaki: true, kalanAdet: 26, malzemeler }] } });
        case 'teslim-kutusu/sepet': return r.fulfill({ json: { istasyon: YERI, emirler: [], satirlar: cikan } });
        case 'teslim-kutusu/sepet/gelecek': return r.fulfill({ json: { satirlar: bekleyen } });
        case 'teslim-kutusu/istasyon-sepetleri': return r.fulfill({ json: { istasyon: YERI, gelen: { bekleyen, yolda: gelenler }, cikan, edilen: [] } });
        case 'teslim-kutusu/istasyon-etiketleri': return r.fulfill({ json: { etiketler: [], hataliParcalar: [] } });
        default: return r.fallback();
      }
    }
    kayit.yazilan.push(yol);
    if (yol === 'teslimler/81/teslim-al') { gelenler = []; malzemeler[0] = girdi(901, 'ORN çubuk Ø50', { istasyonda: '26.000' }); return r.fulfill({ json: { teslim: { ...gelen, durum: 'teslim', alinan: '22.000', surum: 2 } } }); }
    if (yol === 'teslim-kutusu/is-malzemeleri/iste') {
      const { malzemeId } = r.request().postDataJSON() as { malzemeId: number };
      const i = malzemeler.findIndex((m) => m.malzemeId === malzemeId);
      malzemeler[i] = { ...malzemeler[i]!, istek: istek as never };
      return r.fulfill({ json: { isler: [] } });
    }
    if (yol === 'teslimler/gonder') { cikan = []; return r.fulfill({ json: { teslim: { ...gelen, id: 82, no: 'TS-000082', malzemeId: 905, malzemeAd: 'ORN burç', miktar: '4.000', kaynak: gelen.hedef, hedef: uc('ORN-FREZE-1', 12) } } }); }
    return r.fallback();
  });
  return kayit;
}
