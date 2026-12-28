import { kayitNoktasi, vtGeciciCakisma, type Db } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import { bulunamadi, cakisma, dogrulama, gecersiz } from '#cekirdek/hata.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { LISTE_DEGISTI_NEDENI } from '#paylasilan/sevk-duragi.ts';
import type { EksikListelerCevabi, KontrolDoldurma, KontrolDurumu, KontrolKaydi, KontrolKaydiGovdesi, KontrolListesiCevabi, KontrolListesiSorgusu, KontrolMaddeleriCevabi, KontrolMaddeleriGovdesi } from '#paylasilan/sozlesme/sevkiyat-kontrol.ts';
import { bildirimGonder, bildirimKapat } from '../bildirim/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { firmaAdlari } from '../musteri-tedarikci/disari.ts';
import {
  AYNI_MADDE, doldurulanMaddeler, durakAnahtari, haberMetni, kapidanAnahtari, LISTE_DEGISTI, LISTE_TANIMSIZ, maddeFarki, MADDELER_ARADA_DEGISTI, plansizAnahtar, sadeMetinler, yinelenenMadde,
} from './kontrol-kurallari.ts';
import * as sorgu from './sorgular.ts';
import * as ks from './sorgular/kontrol-listesi/sorgular.ts';
import { urunKalemiSiparisleri } from './urun-musterisi.ts';

// 4935 (SVK-6 a): kontrol listesi teslimi durdurmaz. Listesiz ya da eksik listeyle giden mal işaretlenir, kaliteye bir kez haber gider.
const TUR = 'sevkiyat.kontrol-listesi-eksik';
const YOL = '/sevkiyat/tum-isler?kontrol=eksik';
const DURAK_DEGISTI = 'Bu durağın işleri bu sırada değişti. Sayfayı yenileyip listeyi yeniden kaydedin.';
const LISTE_YERI_DEGIL = 'Kontrol listesi yalnız yola çıkmış ya da teslim edilmiş giden malda doldurulur.';
const AYRI_DURAK = 'Listeye yazılan işler aynı durakta değil; sayfayı yenileyin.';
const ALINMAMIS = 'Bu kalemin çıkışı yapılmamış ya da geri alınmış; sayfayı yenileyin.';
const AYRI_FIRMA = 'Listeye yazılan kalemler aynı firmaya aynı gün verilmemiş; sayfayı yenileyin.';
const ARACLA_GIDER = 'Bu kalem araçla gidiyor; kontrol listesi durakta doldurulur.';

const varolan = <T>(x: readonly (T | null | undefined)[]): T[] => x.filter((y): y is T => y != null);

export async function kontrolMaddeleri(db: Db, kalemId?: number): Promise<KontrolMaddeleriCevabi> {
  if (kalemId === undefined) return { maddeler: await ks.etkinMaddeler(db), firmaAd: null };
  const kalemler = await ks.kapidanGiden(db, kalemId);
  if (kalemler.length === 0) return { maddeler: [], firmaAd: null };
  const firmaId = (await kalemFirmalari(db, kalemler))[0]!;
  return { maddeler: await ks.etkinMaddeler(db), firmaAd: firmaId === null ? null : (await firmaAdlari(db, [firmaId])).get(firmaId) ?? null };
}
export async function kontrolMaddeleriniKaydet(db: Db, kisiId: number, g: KontrolMaddeleriGovdesi): Promise<KontrolMaddeleriCevabi> {
  const metinler = sadeMetinler(g.maddeler);
  const yinelenen = yinelenenMadde(metinler);
  if (yinelenen !== null) throw dogrulama(AYNI_MADDE, `maddeler.${String(yinelenen)}`);
  await ks.maddeKilidi(db);
  const eski = await ks.etkinMaddeler(db);
  if (eski.length !== g.onceki.length || eski.some((m, i) => m.id !== g.onceki[i])) throw cakisma(MADDELER_ARADA_DEGISTI);
  await ks.maddeleriYaz(db, kisiId, maddeFarki(eski, metinler));
  return kontrolMaddeleri(db);
}

const durumu = (s: ks.KontrolDurumuSatiri): KontrolDurumu['durum'] => (s.eksik === null ? 'listesiz' : s.eksik > 0 ? 'eksik' : 'tam');
const kaydi = (s: ks.KontrolDurumuSatiri, adlar: ReadonlyMap<number, string>): KontrolKaydi | null =>
  (s.zaman === null ? null : { zaman: s.zaman, kisiAd: adlar.get(s.kisiId!) ?? null, not: s.not, maddeler: s.maddeler!, teslimdenSonra: s.teslimdenSonra === true });
export async function kontrolListesi(db: Db, q: KontrolListesiSorgusu): Promise<KontrolListesiCevabi> {
  const [maddeler, satirlar] = [await ks.etkinMaddeler(db), await ks.araliktakiDurumlar(db, q.baslangic, q.bitis)];
  const adlar = await kisiAdlari(db, [...new Set(varolan(satirlar.map((s) => s.kisiId)))]);
  return {
    maddeler,
    durumlar: satirlar.map((s) => ({
      isId: s.isId, kalemId: s.kalemId, anahtar: s.anahtar, durum: durumu(s), eksik: s.eksik ?? 0,
      kayit: kaydi(s, adlar),
    })),
  };
}

interface Hedef { isIdleri: readonly number[]; kalemIdleri: readonly number[] }
interface Yer { anahtar: string; gun: string }

const isYeri = (i: ks.KontrolIsi): Yer => ({ gun: i.tarih, anahtar: i.aracId === null ? plansizAnahtar(i.tarih, i.id) : durakAnahtari(i.tarih, i.aracId, i.noktaId, i.tur === 'aktarma', i.id, i.seferNo ?? 1) });
async function kalemFirmalari(db: Db, kalemler: readonly Omit<ks.KontrolKalemi, 'gun' | 'bizimArac'>[]): Promise<(number | null)[]> {
  const siparisler = await urunKalemiSiparisleri(db, kalemler);
  return kalemler.map((k) => k.firmaId ?? (k.kaynak === 'urun' && k.uretimEmriId !== null ? siparisler.get(k.uretimEmriId)?.firmaId ?? null : null));
}
async function kalemYerleri(db: Db, kalemler: readonly ks.KontrolKalemi[]): Promise<(Yer & { firmaId: number | null })[]> {
  const firmalar = await kalemFirmalari(db, kalemler);
  return kalemler.map((k, i) => ({ firmaId: firmalar[i]!, gun: k.gun, anahtar: kapidanAnahtari(k.gun, firmalar[i]!, k.id) }));
}

async function hedefinYeri(db: Db, h: Hedef): Promise<{ firmalar: string[]; durak: string | null; irsaliyeler: string[]; goturenler: ('firma' | 'biz')[] }> {
  const yerler = h.isIdleri.length === 0 ? [] : await ks.islerinYerleri(db, h.isIdleri);
  const cikanlar = h.kalemIdleri.length === 0 ? [] : await ks.alinanKalemler(db, h.kalemIdleri);
  const kalemler = await kalemYerleri(db, cikanlar);
  const firmaIdleri = [...new Set(varolan([...yerler, ...kalemler].map((y) => y.firmaId)))];
  const adlar = await firmaAdlari(db, firmaIdleri);
  return {
    firmalar: varolan(firmaIdleri.map((f) => adlar.get(f))), durak: varolan(yerler.map((y) => y.durak))[0] ?? null, irsaliyeler: [...new Set(varolan(yerler.map((y) => y.belgeNo)))],
    goturenler: [...new Set(cikanlar.map((k) => (k.bizimArac ? 'biz' as const : 'firma' as const)))].sort().reverse(),
  };
}
async function haberVer(db: Db, yer: Yer, h: Hedef, eksikler: readonly string[] | null, kisiId: number | null): Promise<void> {
  if (!await ks.haberAc(db, yer.anahtar)) return;
  await bildirimGonder(db, {
    tur: TUR, kayitNo: null, baslik: eksikler === null ? 'Sevkiyat kontrol listesi doldurulmadı' : 'Sevkiyat kontrol listesi eksik', yol: YOL, kaynakKimlik: yer.anahtar, haric: kisiId,
    metin: haberMetni({ ...await hedefinYeri(db, h), gun: yer.gun, eksikler }),
  });
}
// Kaliteye giden haberin karşılığı: listesi hâlâ eksik teslimler, yeniden eskiye. Tamamlanan işler satıra girmez.
export async function eksikListeler(db: Db): Promise<EksikListelerCevabi> {
  const maddeler = await ks.etkinMaddeler(db);
  const bagli = await ks.acikHaberliler(db);
  const gruplar = new Map<string, ks.KontrolDurumuSatiri[]>();
  for (const s of await ks.kontrolDurumlari(db, varolan(bagli.map((b) => b.isId)), varolan(bagli.map((b) => b.kalemId)))) {
    if (durumu(s) !== 'tam') gruplar.set(s.anahtar, [...gruplar.get(s.anahtar) ?? [], s]);
  }
  const adlar = await kisiAdlari(db, [...new Set(varolan([...gruplar.values()].flat().map((s) => s.kisiId)))]);
  const eksikler: EksikListelerCevabi['eksikler'] = [];
  for (const [anahtar, satirlar] of gruplar) {
    const h: Hedef = { isIdleri: varolan(satirlar.map((s) => s.isId)), kalemIdleri: varolan(satirlar.map((s) => s.kalemId)) };
    const listesiz = satirlar.some((s) => s.eksik === null);
    const son = satirlar.filter((s) => s.eksik !== null).sort((a, b) => (a.zaman! < b.zaman! ? 1 : -1))[0];
    const { firmalar, durak, irsaliyeler, goturenler } = await hedefinYeri(db, h);
    eksikler.push({
      anahtar, gun: satirlar[0]!.gun, yer: [...new Set([...firmalar, ...varolan([durak])])].join(', '), irsaliyeler, isIdleri: [...h.isIdleri], kalemIdleri: [...h.kalemIdleri], goturenler,
      durum: listesiz ? 'listesiz' : 'eksik', eksik: son?.eksik ?? 0, kayit: son === undefined ? null : kaydi(son, adlar),
    });
  }
  return { maddeler, eksikler: eksikler.sort((a, b) => (a.gun === b.gun ? a.anahtar.localeCompare(b.anahtar) : a.gun < b.gun ? 1 : -1)) };
}

// Haber, aynı teslimin bütün işleri tamamlanınca kapanır; biri listesiz ya da eksik kaldıysa kalitede durur.
async function sorunKalmadiysaKapat(db: Db, anahtar: string): Promise<void> {
  const bagli = await ks.anahtarinKayitlari(db, anahtar);
  const durumlar = await ks.kontrolDurumlari(db, varolan(bagli.map((b) => b.isId)), varolan(bagli.map((b) => b.kalemId)));
  if (durumlar.some((d) => d.anahtar === anahtar && durumu(d) !== 'tam')) return;
  if (await ks.haberKapat(db, anahtar)) await bildirimKapat(db, { tur: TUR, kaynakKimlik: anahtar });
}
// Haber ve işaret teslimi düşürmez: yazılamazsa kendi ara noktasında geri alınır, hata günlüğe yazılır. Kilit yarışı hata değildir; komut yinelenir.
const YAZILAMADI = 'Sevkiyat kontrol listesi işareti ya da haberi yazılamadı';
async function guvenli(db: Db, gunluk: Gunluk | undefined, is: () => Promise<unknown>): Promise<void> {
  try {
    const r = await kayitNoktasi(db, is);
    if (!r.tamam) gunluk?.uyar(YAZILAMADI, r.hata);
  } catch (hata) {
    if (vtGeciciCakisma(hata)) throw hata;
    gunluk?.uyar(YAZILAMADI, hata);
  }
}
// Aynı teslimin işaretini yazan ile haberini kapatan sırayla çalışır.
const teslimKilidi = (db: Db, anahtar: string): Promise<void> => islemKilidiAl(db, `sevkiyat-kontrol:${anahtar}`);

async function kaydiYaz(db: Db, kisiId: number, yer: Yer, h: Hedef, g: KontrolDoldurma, teslimdenSonra: boolean, gunluk?: Gunluk): Promise<void> {
  const etkin = await ks.etkinMaddeler(db);
  if (etkin.length === 0) throw cakisma(LISTE_TANIMSIZ);
  const maddeler = doldurulanMaddeler(etkin, g.isaretler);
  if (maddeler === null) throw cakisma(LISTE_DEGISTI, { neden: LISTE_DEGISTI_NEDENI });
  const eksikler = maddeler.filter((m) => !m.isaretli).map((m) => m.metin);
  await teslimKilidi(db, yer.anahtar);
  await ks.kontrolKaydiEkle(db, { ...yer, maddeler, eksik: eksikler.length, not: g.not, kisiId, teslimdenSonra, isIdleri: h.isIdleri, kalemIdleri: h.kalemIdleri });
  await guvenli(db, gunluk, () => (eksikler.length > 0 ? haberVer(db, yer, h, eksikler, kisiId) : sorunKalmadiysaKapat(db, yer.anahtar)));
}

// Kilit sırası iş durumundakiyle aynıdır: önce plan, sonra işler. Durak kilit altında yeniden okunur; arada başka araca geçen iş yazılmaz.
async function isKaydi(db: Db, kisiId: number, g: KontrolKaydiGovdesi, gunluk?: Gunluk): Promise<void> {
  const ilk = await ks.kontrolIsleri(db, g.isIdleri);
  if (ilk.length !== g.isIdleri.length) throw bulunamadi('İş bulunamadı ya da iptal edilmiş.');
  const planli = ilk.find((i) => i.aracId !== null);
  if (planli !== undefined) await sorgu.planKilitle(db, planli.tarih);
  for (const i of ilk) await sorgu.isKilitle(db, i.id);
  const isler = await ks.kontrolIsleri(db, g.isIdleri);
  if (isler.length !== ilk.length || isler.some((i, s) => isYeri(i).anahtar !== isYeri(ilk[s]!).anahtar)) throw cakisma(DURAK_DEGISTI);
  if (isler.some((i) => i.tur === 'alim' || (i.durum !== 'yolda' && i.durum !== 'tamamlandi'))) throw gecersiz(LISTE_YERI_DEGIL);
  const yer = isYeri(isler[0]!);
  if (isler.some((i) => isYeri(i).anahtar !== yer.anahtar)) throw gecersiz(AYRI_DURAK);
  await kaydiYaz(db, kisiId, yer, g, g, isler.some((i) => i.durum === 'tamamlandi'), gunluk);
}
async function kalemKaydi(db: Db, kisiId: number, g: KontrolKaydiGovdesi, teslimdenSonra: boolean, gunluk?: Gunluk): Promise<void> {
  const kalemler = await ks.alinanKalemler(db, g.kalemIdleri, true);
  if (kalemler.length !== g.kalemIdleri.length) throw gecersiz(ALINMAMIS);
  const yerler = await kalemYerleri(db, kalemler);
  if (yerler.some((y) => y.anahtar !== yerler[0]!.anahtar)) throw gecersiz(AYRI_FIRMA);
  await kaydiYaz(db, kisiId, yerler[0]!, g, g, teslimdenSonra, gunluk);
}
export async function kontrolKaydet(db: Db, kisiId: number, g: KontrolKaydiGovdesi, gunluk?: Gunluk): Promise<void> {
  if (g.isIdleri.length > 0) await isKaydi(db, kisiId, g, gunluk);
  else await kalemKaydi(db, kisiId, g, true, gunluk);
}

// Listesi hiç doldurulmadan teslim: iş ya da kalem işaretlenir. Eksik doldurulanın haberi doldurulurken gitmiştir.
async function listesizTeslim(db: Db, yer: Yer, h: { isId: number | null; kalemId: number | null }, kisiId: number | null): Promise<void> {
  await teslimKilidi(db, yer.anahtar);
  const hedef: Hedef = { isIdleri: varolan([h.isId]), kalemIdleri: varolan([h.kalemId]) };
  if ((await ks.kontrolDurumlari(db, hedef.isIdleri, hedef.kalemIdleri)).length > 0) return;
  await ks.listesizYaz(db, yer.anahtar, h);
  await haberVer(db, yer, hedef, null, kisiId);
}
// İşin teslimi değişti (kilit çağıranda). Geri alınan teslimin işareti silinir; giden haber durur, aynı teslim ikinci kez haber olmaz.
export function kontrolIsTeslimi(db: Db, isId: number, teslim: boolean, kisiId: number | null, gunluk?: Gunluk): Promise<void> {
  return guvenli(db, gunluk, async () => {
    if (!teslim) { await ks.listesiziSil(db, { isId, kalemId: null }); return; }
    const [is] = await ks.kontrolIsleri(db, [isId]);
    if (is === undefined || is.tur === 'alim' || is.malsiz || (await ks.etkinMaddeler(db)).length === 0) return;
    await listesizTeslim(db, isYeri(is), { isId, kalemId: null }, kisiId);
  });
}
// Firmanın aldığı kalemin çıkışı (çıkış yazıldıktan sonra). Liste doldurulduysa çıkışla aynı işlemde yazılır; maddeler değiştiyse çıkış da
// yazılmaz, kişi yeni listeyi görür.
export async function kontrolKalemCikisi(db: Db, kisiId: number, kalemId: number, doldurma: KontrolDoldurma | undefined, gunluk?: Gunluk): Promise<void> {
  if (doldurma !== undefined) {
    if ((await ks.alinanKalemler(db, [kalemId])).length === 0) throw gecersiz(ARACLA_GIDER);
    await kalemKaydi(db, kisiId, { ...doldurma, isIdleri: [], kalemIdleri: [kalemId] }, false, gunluk);
    return;
  }
  await guvenli(db, gunluk, async () => {
    if ((await ks.etkinMaddeler(db)).length === 0) return;
    const [yer] = await kalemYerleri(db, await ks.alinanKalemler(db, [kalemId]));
    if (yer !== undefined) await listesizTeslim(db, yer, { isId: null, kalemId }, kisiId);
  });
}
export const kontrolKalemGeriAlindi = (db: Db, kalemId: number): Promise<unknown> => ks.listesiziSil(db, { isId: null, kalemId });
