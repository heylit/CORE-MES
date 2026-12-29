// 5416: depodan gönderimin sevkiyat yarısı: bırakma, taşıma ve işten ayrılma. Stok çıkışını stok yazar (stok/servis/depo-gonderim.ts), hepsi
// tek işlemdedir. Kilit sırası: plan, iş (gonderimIsiniKilitle), emir ve satış satırı (stok), kalem (gonderimiHazirla), stok.
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import type { DepoGonderimBilgisi } from '#paylasilan/sozlesme/stok.ts';
import type { Tasima } from '#paylasilan/sozlesme/sevkiyat.ts';
import { kisiAdlari, kisiSecenekleri } from '../kisiler/disari.ts';
import { aracAcikOlmali, idariDurumlar } from './arac-bagi.ts';
import { ayirmaEngeli, istenAyir, planiylaKilitle, type KilitliIs } from './is-ayirma.ts';
import {
  ARACI_FIRMA_SECMEZ, ARAC_ONAYLI_DEGISMEZ, ARAC_SECME_YETKISI, DEPO_SERBEST_ISLEMI, depodanGonderilebilir, depoIhlali, ELLE_BURADAN_GITMEZ, KALEM_ISI_DEGISTI, PLANDA_SOFOR_VAR, PLANA_BIZ_KALIR, ZATEN_ARAC_BEKLIYOR,
} from './kurallar.ts';
import * as sorgu from './sorgular.ts';
import { asamaOf, gonderimKalemi, hazirliklar, kilitliKalem, serbestBirak, type Yazan } from './tum-isler.ts';

// birak: bırakılmamış gidişin anahtarı; kalemId: bırakılmış kalem. Biri doludur.
export interface GonderimHedefi { birak: string | null; kalemId: number | null }
export interface GonderimIstegi extends GonderimHedefi { gorulenIsId: number | null; tasima: Tasima; eylem: 'gonder' | 'plana-birak'; aracId: number | null; soforKisiId: number | null }
export interface CikisAraci { aracId: number | null; soforKisiId: number | null }

export async function gonderimIsiniKilitle(db: Db, kalemId: number | null): Promise<KilitliIs | null> {
  if (kalemId === null) return null;
  const [k] = await sorgu.kalemlerGetir(db, [kalemId]);
  return k === undefined || k.isId === null || k.kaldirildi !== null ? null : planiylaKilitle(db, k.isId);
}

async function aciklariOku(db: Db): Promise<{ arac: sorgu.AracSatiri; durumlar: Awaited<ReturnType<typeof idariDurumlar>> }[]> {
  const araclar = (await sorgu.araclariGetir(db)).filter((a) => a.aktif);
  const durumlar = await idariDurumlar(db, araclar, await sorgu.bugun(db));
  return araclar.map((arac) => ({ arac, durumlar }));
}
async function aracDenetle(db: Db, { aracId, soforKisiId }: CikisAraci): Promise<void> {
  if (soforKisiId !== null && !(await kisiSecenekleri(db)).some((k) => k.id === soforKisiId)) throw gecersiz('Şoför aktif değil ya da yok.');
  if (aracId === null) return;
  const secilen = (await aciklariOku(db)).find((x) => x.arac.id === aracId);
  if (secilen === undefined) throw gecersiz('Araç aktif değil ya da yok.');
  aracAcikOlmali(secilen.arac, secilen.durumlar);
}

// Mal kabulde malı getiren araç: kayda yazılır, plan değişmez.
export async function getirenAraciDenetle(db: Db, yazan: Yazan, a: CikisAraci): Promise<void> {
  if (a.aracId === null && a.soforKisiId === null) return;
  if (!yazan.yetkili('sevkiyat.plan-yaz')) throw yetkiYok(ARAC_SECME_YETKISI);
  await aracDenetle(db, a);
}

// Onaylı ya da onaysız araçtaki kalem "Bizim araç" gönderimde işinde kalır ve yüklenir; onaysızken başka araç seçilirse ayrılır. Araca verilmemiş iş
// kapanır: parça bugün gidiyor, sonradan plana konmaz. Faturalı işin yükü işinden ayrılmaz.
const istenAyrilir = async (db: Db, is: Pick<sorgu.IsSatiri, 'id' | 'durum'>, tasima: Tasima, baskaArac = false): Promise<boolean> =>
  tasima === 'firma' || baskaArac || (is.durum === 'havuzda' && await ayirmaEngeli(db, is) === null);

export async function gonderimiHazirla(db: Db, yazan: Yazan, kilit: KilitliIs | null, g: GonderimIstegi): Promise<{ kalemId: number; arac: CikisAraci | null; uyarilar: string[] }> {
  const secim = g.aracId === null && g.soforKisiId === null ? null : { aracId: g.aracId, soforKisiId: g.soforKisiId };
  if (secim !== null && !yazan.yetkili('sevkiyat.plan-yaz')) throw yetkiYok(ARAC_SECME_YETKISI);
  if (secim !== null && (g.tasima !== 'biz' || g.eylem !== 'gonder')) throw dogrulama(ARACI_FIRMA_SECMEZ, 'aracId');
  if (g.eylem === 'plana-birak' && g.tasima !== 'biz') throw dogrulama(PLANA_BIZ_KALIR, 'tasima');
  if (secim !== null) await aracDenetle(db, secim);
  if (g.birak !== null) {
    // Ürün ve fason gidişini bırakmak gönderebilen kişinin de işidir; erken çıkış izni bu uçta yoktur.
    const gonderen: Yazan = { kisiId: yazan.kisiId, yetkili: (i) => i === DEPO_SERBEST_ISLEMI || yazan.yetkili(i) };
    const { kalemIdleri: [kalemId], uyarilar } = await serbestBirak(db, gonderen, { anahtarlar: [g.birak], tasima: g.tasima }, 'depo');
    return { kalemId: kalemId!, arac: secim, uyarilar };
  }
  const { k, asama } = await kilitliKalem(db, g.kalemId!);
  if (k.isId !== (kilit?.is.id ?? null) || k.isId !== g.gorulenIsId) throw cakisma(KALEM_ISI_DEGISTI);
  const gonderim = gonderimKalemi(k, asama);
  if (gonderim.elle) throw gecersiz(ELLE_BURADAN_GITMEZ);
  if (!depodanGonderilebilir(gonderim)) throw cakisma(depoIhlali({ yon: k.yon, asama }, 'cikis') ?? KALEM_ISI_DEGISTI);
  if (g.eylem === 'plana-birak') {
    if (k.tasima !== 'firma') throw cakisma(ZATEN_ARAC_BEKLIYOR);
    await sorgu.tasimaYaz(db, k.id, 'biz', 'depo', yazan.kisiId);
    return { kalemId: k.id, arac: null, uyarilar: [] };
  }
  const plandaki = kilit === null || kilit.is.durum === 'havuzda' ? null : (await sorgu.islerinAyrintilari(db, [kilit.is.id]))[0] ?? null;
  const baskaArac = plandaki !== null && g.aracId !== null && g.aracId !== plandaki.aracId;
  if (kilit?.is.durum === 'yolda' && plandaki !== null && (baskaArac || (g.soforKisiId !== null && g.soforKisiId !== plandaki.soforKisiId))) throw cakisma(ARAC_ONAYLI_DEGISMEZ);
  const ayrilir = kilit !== null && await istenAyrilir(db, kilit.is, g.tasima, baskaArac);
  if (kilit !== null && ayrilir) await istenAyir(db, k.id, kilit);
  else if (kilit !== null && k.isTetiklendi === null) await sorgu.tetikYaz(db, kilit.is.id, yazan.kisiId);
  if (k.tasima !== g.tasima) await sorgu.tasimaYaz(db, k.id, g.tasima, 'depo', yazan.kisiId);
  // Planında kalan yükün aracı ve şoförü plandadır; planda şoför yokken seçilen yalnız çıkış kaydına yazılır.
  if (plandaki === null || ayrilir) return { kalemId: k.id, arac: secim, uyarilar: [] };
  const baskaSofor = g.soforKisiId !== null && g.soforKisiId !== plandaki.soforKisiId;
  if (baskaSofor && plandaki.soforKisiId !== null) throw cakisma(PLANDA_SOFOR_VAR);
  return { kalemId: k.id, arac: baskaSofor ? { aracId: null, soforKisiId: g.soforKisiId } : null, uyarilar: [] };
}
export const cikisAraciniYaz = (db: Db, kalemId: number, a: CikisAraci): Promise<unknown> => sorgu.cikisAraciYaz(db, kalemId, a.aracId, a.soforKisiId);

// Pencerenin ön bilgisi. Bırakılmamış gidişte seçim yoktur.
export async function gonderimBilgisi(db: Db, h: GonderimHedefi): Promise<Omit<DepoGonderimBilgisi, 'maddeler' | 'teslim'>> {
  const araclar = (await aciklariOku(db)).filter((x) => x.durumlar.get(x.arac.id)?.engel == null).map(({ arac }) => ({ id: arac.id, ad: arac.ad, plaka: arac.plaka }));
  const bos = { tasima: null, secen: null, is: null, araclar };
  if (h.kalemId === null) return bos;
  const [k] = await sorgu.kalemlerGetir(db, [h.kalemId]);
  if (k === undefined || k.kaldirildi !== null) throw bulunamadi('Kalem bulunamadı.');
  if (!depodanGonderilebilir(gonderimKalemi(k, asamaOf(k, (await hazirliklar(db, [k])).get(k.id)!)))) throw cakisma('Bu kalem artık depodan gönderilecek durumda değil; listeyi yenileyin.');
  const secen = k.sonYazanYer === null || k.sonYazanZamani === null ? null
    : { yer: k.sonYazanYer, zaman: k.sonYazanZamani, kisiAd: k.sonYazanKisiId === null ? null : (await kisiAdlari(db, [k.sonYazanKisiId])).get(k.sonYazanKisiId) ?? null };
  if (k.isId === null) return { ...bos, tasima: k.tasima, secen };
  const is = (await sorgu.isGetir(db, k.isId))!;
  const [a] = await sorgu.islerinAyrintilari(db, [is.id]);
  const soforAd = a?.soforKisiId == null ? null : (await kisiAdlari(db, [a.soforKisiId])).get(a.soforKisiId) ?? null;
  return {
    ...bos, tasima: k.tasima, secen,
    is: {
      id: is.id, tarih: is.tarih, belgeNo: is.belgeNo, arac: a?.aracId == null ? null : { id: a.aracId, ad: a.aracAd!, plaka: a.plaka }, sofor: soforAd === null ? null : { id: a!.soforKisiId!, ad: soforAd }, onayli: is.durum === 'yolda',
      firmaEngeli: await ayirmaEngeli(db, is), bizdeKalir: !await istenAyrilir(db, is, 'biz'),
    },
  };
}
