import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import {
  HAZIRLIK_MADDELERI, OPERASYONA_OZGU_MADDELER, type TerminalEtkisi, YALNIZ_GORUNUM_MADDELERI, hazirlikKurulumEtkisi, hazirlikUyarirMi,
} from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { makineDurumlari, makineler } from '../istasyonlar/disari.ts';
import type { HazirlikCevabi, HazirlikMaddesi, HazirlikMuafiyetiGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { hazirlikGerekmezleri, hazirlikGorevleri } from '../projeler/disari.ts';
import type { BaslatmaOlayi } from './baslatma-denetimi.ts';
import { gorunenIsEmirleri } from './gizli-adim.ts';
import {
  grupla, EMIR_YOK, MUAF_IS_EMRI_YOK, MUAF_KAPALI_EMIR, MUAF_MADDE_YOK, MUAF_TUTULUR, MUAF_ZATEN, hazirlikEngeli, hazirlikHali, hazirlikUyarisi, acikElleEksikler, acikOnaylar, elleEksikNedeni,
  makineHazirligi, onayGecerliMi, talimatHazirligi,
} from './kurallar.ts';
import type { HazirlikBilgisi, HazirlikHali, UyarirMi } from './kurallar.ts';
import { sablonGerekmezMaddeleri } from './hazirlik-sablonu.ts';
import { IS_EMRI_DUZEYI, durduranMaddeKodlari, kapaliSistemMaddeleri } from './hazirlik-maddeleri.ts';
import * as s from './sorgular.ts';
import { talimatHazirlikSayilari } from './sorgular/adim/sorgular.ts';

// Hazırlık durdurucuları (120-122 a, denetim #14): maddenin durumunu sahibi modül verir. Sahipler (cnc-kurulum, Arkon, Kalite Merkezi)
// bu modülü okuduğu için çözücüler kablolama.ts'te kaydedilir; kayıtsız madde emirde aranmaz. CNC kurulumu iş emri başınadır (266 a),
// çözücüsü iş emri kimliği alır; ötekiler üretim emri kimliği. Uyaran maddeler (2146-1 a) başlatmada sorulmaz, yalnız görünümde.
export type HazirlikCozucusu = (db: Db, idler: readonly number[]) => Promise<ReadonlyMap<number, HazirlikBilgisi>>;
const BASLATMADA_SORULMAZ: ReadonlySet<string> = new Set(YALNIZ_GORUNUM_MADDELERI);
const cozuculer = new Map<HazirlikMaddesi, HazirlikCozucusu>();
// Önceki çözücüyü döner: test kendi çözücüsünü koyup sonra geri yükler.
export function hazirlikCozucusuKaydet(madde: HazirlikMaddesi, cozucu: HazirlikCozucusu | null): HazirlikCozucusu | null {
  const onceki = cozuculer.get(madde) ?? null;
  if (cozucu) cozuculer.set(madde, cozucu); else cozuculer.delete(madde);
  return onceki;
}

const muafMi = (l: readonly s.MuafiyetSatiri[], madde: HazirlikMaddesi, isEmriId: number | null) =>
  l.some((x) => x.madde === madde && (x.isEmriId === null || x.isEmriId === isEmriId));

// Elle onay (2893-2 b) muafiyet gibi sayılır: başlatmayı açar. Onay iş emri başınadır; onaylanan sürüm biliniyorsa ve madde başka
// sürüme geçtiyse onay geçmez (Atölye, 2893). Emir düzeyindeki madde, açık iş emirlerinin hepsi onaylıysa emirde onaylı görünür.
type Onaylar = ReadonlyMap<number, ReadonlyMap<string, s.HazirlikOnaySatiri>>;
export async function elleOnaylar(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, Map<string, s.HazirlikOnaySatiri>>> {
  const idler = [...new Set(isEmriIdleri)];
  if (idler.length === 0) return new Map();
  const defter = grupla(await s.hazirlikOnayDefteri(db, idler), (x) => x.isEmriId);
  return new Map(idler.map((i) => [i, acikOnaylar(defter.get(i) ?? [])]));
}
// 3322: elle "hazır değil" iş emri başınadır, sürümle düşmez. Emir düzeyindeki madde (çizim, rota) açık iş emirlerinden biri elle eksikse
// emirde eksik görünür; başlatmada yalnız başlayan iş emrininki sorulur.
export async function elleEksikler(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, Map<string, s.HazirlikOnaySatiri>>> {
  const idler = [...new Set(isEmriIdleri)];
  if (idler.length === 0) return new Map();
  const defter = grupla(await s.hazirlikOnayDefteri(db, idler), (x) => x.isEmriId);
  return new Map(idler.map((i) => [i, acikElleEksikler(defter.get(i) ?? [])]));
}
const elleEksikMi = (e: Onaylar, madde: HazirlikMaddesi, isEmriId: number) => e.get(isEmriId)?.has(madde) ?? false;
// Gerekmeyen madde elle eksik olmaz (yazma da reddeder); öteki her hâl elle eksikle 'eksik' olur, muafiyet dahil.
const elleUygula = (hal: HazirlikHali, eksik: boolean): HazirlikHali => (eksik && hal !== 'gerekmez' ? 'eksik' : hal);
const onayliMi = (o: Onaylar, madde: HazirlikMaddesi, isEmriId: number, surum: string | null | undefined) => {
  const x = o.get(isEmriId)?.get(madde);
  return x !== undefined && onayGecerliMi(x.onaylananSurum, surum);
};
const hepsiOnayli = (o: Onaylar, madde: HazirlikMaddesi, isEmirleri: readonly number[], surum: string | null | undefined) =>
  isEmirleri.length > 0 && isEmirleri.every((i) => onayliMi(o, madde, i, surum));

// Emir görünümünde iş emri düzeyindeki madde en kötü iş emrinin hâlini alır.
const HAL_SIRASI: readonly HazirlikHali[] = ['eksik', 'bilinmiyor', 'muaf', 'tamam', 'gerekmez'];
const enKotu = (l: readonly HazirlikHali[]): HazirlikHali => HAL_SIRASI.find((h) => l.includes(h)) ?? 'gerekmez';

// isEmriId verilirse yalnız o iş emri ve yalnız durduran (başlatma engeli) ya da yalnız uyaran (başlatma uyarısı, UE-B13) maddeler,
// verilmezse emrin bitmemiş iş emirleri (görünüm) sorulur.
async function maddeler(
  db: Db, uretimEmriId: number, isEmriId: number | null, muaf: readonly s.MuafiyetSatiri[], baslatmada: 'durduran' | 'uyaran' = 'durduran',
): Promise<Map<HazirlikMaddesi, HazirlikHali>> {
  const sonuc = new Map<HazirlikMaddesi, HazirlikHali>();
  const isEmirleri = isEmriId === null
    ? (await gorunenIsEmirleri(db, await s.isEmirleriGetir(db, [uretimEmriId]), (i) => i.uretimEmriId)).filter((i) => i.durum !== 'tamam').map((i) => i.id)
    : [isEmriId];
  const onay = await elleOnaylar(db, isEmirleri);
  const eksik = await elleEksikler(db, isEmirleri);
  const kapali = await kapaliSistemMaddeleri(db);
  const uyarir = await maddeUyarirMi(db);
  // 3740: müdürün şablonda gerekçeyle kapattığı durduran madde o türün adımını başlatmayı engellemez (görünümle aynı kaynak).
  const sablonda = isEmriId === null ? undefined : (await sablonGerekmezMaddeleri(db, [isEmriId])).get(isEmriId);
  for (const m of HAZIRLIK_MADDELERI) {
    if (isEmriId !== null && ((baslatmada === 'durduran') === uyarir(m) || BASLATMADA_SORULMAZ.has(m) || sablonda?.has(m) === true)) continue;
    if (kapali.has(m)) { sonuc.set(m, 'gerekmez'); continue; }
    const c = cozuculer.get(m);
    if (!IS_EMRI_DUZEYI.has(m)) {
      const bilgi = c ? (await c(db, [uretimEmriId])).get(uretimEmriId) : undefined;
      const hal = hazirlikHali(bilgi, muafMi(muaf, m, isEmriId) || hepsiOnayli(onay, m, isEmirleri, bilgi?.surum));
      sonuc.set(m, elleUygula(hal, isEmirleri.some((i) => elleEksikMi(eksik, m, i))));
      continue;
    }
    const durum = c ? await c(db, isEmirleri) : null;
    sonuc.set(m, enKotu(isEmirleri.map((i) => elleUygula(hazirlikHali(durum?.get(i), muafMi(muaf, m, i) || onayliMi(onay, m, i, durum?.get(i)?.surum)), elleEksikMi(eksik, m, i)))));
  }
  return sonuc;
}

// Başlatma kancası (baslatmaDenetimi) iş emri başlamadan önce sorar.
// 3322 (Risk K1, K5): elle "hazır değil" durduran madde önce sorulur; engel kimin koyduğunu ve nereden kalkacağını söyler. Çözücü kayıtlı
// olmasa da geçerlidir (elle durdurma çözücüden bağımsızdır).
export async function hazirlikDenetimi(db: Db, olay: BaslatmaOlayi): Promise<string | null> {
  return (await hazirlikEngelBilgisi(db, olay))?.metin ?? null;
}

// 4273 (karar 07.12 madde 1, 3): maddenin başlatmadaki etkisi madde tablosundadır. Uyaran kod maddesi Uyarır iken bugünkü gibi yalnız
// başlatma uyarısıdır (UE-B13, iz yazılmaz); öteki her madde (Uyarır'daki durduran kod maddesi, Gerekçeyle geç ve Durdurur) başlatma
// kapısındadır. Satırı okunamayan madde kurulum varsayılanıyla davranır.
export type MaddeEtkileri = ReadonlyMap<string, TerminalEtkisi>;
export async function maddeEtkileri(db: Db): Promise<MaddeEtkileri> {
  return new Map((await s.hazirlikMaddeSatirlari(db)).map((x) => [x.kod, x.etki]));
}
const etkisi = (e: MaddeEtkileri, m: string): TerminalEtkisi => e.get(m) ?? hazirlikKurulumEtkisi(m);
const uyariciMi = (e: MaddeEtkileri): UyarirMi => (m) => hazirlikUyarirMi(m) && etkisi(e, m) === 'gec';
export async function maddeUyarirMi(db: Db): Promise<UyarirMi> {
  return uyariciMi(await maddeEtkileri(db));
}
// 4960: ekranın gördüğü etki başlatma kapısının uyguladığıdır: elle "hazır değil" durduran madde hiçbir ayarda geçilmez (elleDurdurmaNedeni).
const gorunenEtki = (e: MaddeEtkileri, m: HazirlikMaddesi, elleEksik: boolean): TerminalEtkisi =>
  (elleEksik && !uyariciMi(e)(m) && !BASLATMADA_SORULMAZ.has(m) ? 'durdur' : etkisi(e, m));

// 4213-2, 4273: elle "hazır değil" işareti, Durdurur etkili eksik madde ve çizim/yayın hiçbir etkide geçilmez. Kalan eksikler (Gerekçeyle
// geç ya da Uyarır'daki durduran kod maddesi, özel madde dahil) `gecilecekler` listesiyle döner; çağıran kural geçişine yazar.
export interface GecilecekMadde { madde: string; etki: 'sor' | 'gec'; metin: string }
// 4275: `maddeler` etkiden bağımsız bütün eksiklerdir (elle üretim girişi kendi kipini uygular); Hazırlık'ta elle "eksik" işaretlenen madde varsa null.
export async function hazirlikEngelBilgisi(db: Db, olay: BaslatmaOlayi): Promise<{
  metin: string; gecilecekler: GecilecekMadde[] | null; maddeler: { madde: string; metin: string }[] | null;
} | null> {
  const elle = await elleDurdurmaNedeni(db, olay.isEmriId);
  if (elle !== null) return { metin: elle, gecilecekler: null, maddeler: null };
  const etkiler = await maddeEtkileri(db);
  const uyarir = await maddeUyarirMi(db);
  const ozel = await ozelEksikler(db, olay, etkiler);
  const durum = cozuculer.size === 0 ? new Map<HazirlikMaddesi, HazirlikHali>() : await maddeler(db, olay.uretimEmriId, olay.isEmriId, await s.muafiyetler(db, olay.uretimEmriId));
  const eksikler = [...durum].filter(([, h]) => h === 'eksik').map(([m]) => m).filter((m) => !uyarir(m));
  const metin = hazirlikEngeli(eksikler, uyarir);
  const ozelMetin = ozel.length === 0 ? null : `Hazırlık eksik: ${ozel.map((x) => x.ad).join(', ')}. Tamamlanmadan başlamaz.`;
  if (metin === null && ozelMetin === null) return null;
  const hepsi = [...eksikler.map((m) => ({ madde: m as string, etki: etkisi(etkiler, m), metin: hazirlikEngeli([m], uyarir)! })),
    ...ozel.map((x) => ({ madde: x.kod, etki: x.etki, metin: `Hazırlık eksik: ${x.ad}. Tamamlanmadan başlamaz.` }))];
  const ozet = [metin, ozelMetin].filter((x) => x !== null).join(' ');
  const tumu = hepsi.map((x) => ({ madde: x.madde, metin: x.metin }));
  if (hepsi.some((x) => x.etki === 'durdur')) return { metin: ozet, gecilecekler: null, maddeler: tumu };
  return { metin: ozet, gecilecekler: hepsi.map((x) => ({ madde: x.madde, etki: x.etki as 'sor' | 'gec', metin: x.metin })), maddeler: tumu };
}

// 4273 (Risk u): özel hazırlık maddesinin hâlini hazırlık görevi verir. Uyarır'da başlatmada sorulmaz (bugünkü gibi); Durdurur ya da
// Gerekçeyle geç iken bu iş emrine düşen bitmemiş görev maddeyi eksik yapar.
async function ozelEksikler(db: Db, olay: BaslatmaOlayi, etkiler: MaddeEtkileri): Promise<{ kod: string; ad: string; etki: TerminalEtkisi }[]> {
  const tanimlar = (await s.hazirlikMaddeSatirlari(db)).filter((x) => !x.sistem && x.acik && etkisi(etkiler, x.kod) !== 'gec');
  if (tanimlar.length === 0) return [];
  const gorevler = await hazirlikGorevleri(db, [olay.uretimEmriId]);
  return tanimlar.filter((t) => gorevler.some((g) => g.madde === t.kod && g.durum !== 'bitti' && (
    g.isEmriId === olay.isEmriId || (g.isEmriId === null && (g.adimlar.length === 0 || g.adimlar.some((a) => a.isEmriId === olay.isEmriId && !a.yapildi)))
  ))).map((t) => ({ kod: t.kod, ad: t.ad, etki: etkisi(etkiler, t.kod) }));
}

// UE-B13 (3870): engel yoksa uyaran maddelerden eksik olanlar başlatma cevabına tek uyarı olarak girer; başlatma durmaz.
export async function hazirlikUyarilari(db: Db, olay: BaslatmaOlayi): Promise<string | null> {
  if (cozuculer.size === 0) return null;
  const durum = await maddeler(db, olay.uretimEmriId, olay.isEmriId, await s.muafiyetler(db, olay.uretimEmriId), 'uyaran');
  return hazirlikUyarisi([...durum].filter(([, h]) => h === 'eksik').map(([m]) => m), await maddeUyarirMi(db));
}

// Başlatmada sorulan durduran maddeler (çizim, CNC): yayın kapısı Arkon'dadır ve elle değeri yalnız görünümdür (3322 V3).
export async function elleDurdurmaNedeni(db: Db, isEmriId: number): Promise<string | null> {
  const uyarir = await maddeUyarirMi(db);
  const satirlar = [...((await elleEksikler(db, [isEmriId])).get(isEmriId)?.values() ?? [])]
    .filter((x) => (HAZIRLIK_MADDELERI as readonly string[]).includes(x.madde) && !uyarir(x.madde as HazirlikMaddesi) && !BASLATMADA_SORULMAZ.has(x.madde));
  const ilk = satirlar[0];
  if (ilk === undefined) return null;
  return elleEksikNedeni(ilk.madde as HazirlikMaddesi, (await kisiAdlari(db, [ilk.kisiId])).get(ilk.kisiId) ?? null, uyarir);
}

export async function hazirlik(db: Db, uretimEmriId: number): Promise<HazirlikCevabi> {
  const v = (await hazirliklar(db, [uretimEmriId])).get(uretimEmriId);
  if (v === undefined) throw bulunamadi(EMIR_YOK);
  return v;
}

// Emir ayrıntısı (tek emir) ve Üretim Hazırlık listesi (2227, birçok emir) aynı yoldan geçer: her çözücü bütün emirler için bir kez
// sorulur. Emir görünümündeki madde hâli bitmemiş iş emirlerinden, matris satırları bütün iş emirlerinden çıkar (2060 a).
// Bulunamayan ya da malzemesiz emir haritada yoktur.
export async function hazirliklar(db: Db, uretimEmriIdleri: readonly number[]): Promise<Map<number, HazirlikCevabi>> {
  const emirler: { id: number; muaf: s.MuafiyetSatiri[] }[] = [];
  for (const id of new Set(uretimEmriIdleri)) {
    const e = await s.ustEmirBul(db, id, false);
    if (e !== null && e.malzemeNo !== null) emirler.push({ id, muaf: await s.muafiyetler(db, id) });
  }
  const sonuc = new Map<number, HazirlikCevabi>();
  if (emirler.length === 0) return sonuc;
  const emirIdleri = emirler.map((e) => e.id);
  const isEmirleri = (await gorunenIsEmirleri(db, await s.isEmirleriGetir(db, emirIdleri), (i) => i.uretimEmriId)).sort((a, b) => a.sira - b.sira);
  const isEmriIdleri = isEmirleri.map((i) => i.id);
  const durumlar = new Map<HazirlikMaddesi, ReadonlyMap<number, HazirlikBilgisi> | null>();
  const kapali = await kapaliSistemMaddeleri(db);
  for (const m of HAZIRLIK_MADDELERI) {
    if (kapali.has(m)) continue;
    const c = cozuculer.get(m);
    const idler = IS_EMRI_DUZEYI.has(m) ? isEmriIdleri : emirIdleri;
    durumlar.set(m, c && idler.length > 0 ? await c(db, idler) : null);
  }
  const onay = await elleOnaylar(db, isEmriIdleri);
  const eksik = await elleEksikler(db, isEmriIdleri);
  const adlar = await kisiAdlari(db, [...new Set(emirler.flatMap((e) => e.muaf.map((x) => x.kisiId)))]);
  // 3642: emirde "gerekmez" işaretli madde emirde aranmaz; durduran madde işaretlenemez, kayıt olsa bile okunurken yok sayılır.
  const durduranlar = await durduranMaddeKodlari(db);
  const etkiler = await maddeEtkileri(db);
  const sablonda = await sablonGerekmezMaddeleri(db, isEmriIdleri);
  const gerekmez = new Set((await hazirlikGerekmezleri(db, emirIdleri)).filter((x) => !durduranlar.has(x.madde)).map((x) => `${String(x.emriId)}:${x.madde}`));
  for (const { id, muaf } of emirler) {
    const kendi = isEmirleri.filter((i) => i.uretimEmriId === id);
    const acik = kendi.filter((i) => i.durum !== 'tamam').map((i) => i.id);
    sonuc.set(id, {
      maddeler: HAZIRLIK_MADDELERI.map((madde) => {
        const d = durumlar.get(madde) ?? null;
        // Şablon (3688): türü gerekli saymayan madde o adımda aranmaz; emir düzeyindeki madde yalnız bütün açık adımlar saymıyorsa aranmaz.
        const sablonKapali = acik.length > 0 && acik.every((i) => sablonda.get(i)?.has(madde) === true);
        const durum: HazirlikHali = kapali.has(madde) || gerekmez.has(`${String(id)}:${madde}`) || (!IS_EMRI_DUZEYI.has(madde) && sablonKapali) ? 'gerekmez' : IS_EMRI_DUZEYI.has(madde)
          ? enKotu(acik.map((i) => sablonda.get(i)?.has(madde) === true ? 'gerekmez' as const : elleUygula(hazirlikHali(d?.get(i), muafMi(muaf, madde, i) || onayliMi(onay, madde, i, d?.get(i)?.surum)), elleEksikMi(eksik, madde, i))))
          : elleUygula(hazirlikHali(d?.get(id), muafMi(muaf, madde, null) || hepsiOnayli(onay, madde, acik, d?.get(id)?.surum)), acik.some((i) => elleEksikMi(eksik, madde, i)));
        return { madde, durum, muafTutulur: MUAF_TUTULUR.has(madde), isEmriDuzeyi: IS_EMRI_DUZEYI.has(madde), etki: gorunenEtki(etkiler, madde, acik.some((i) => elleEksikMi(eksik, madde, i))) };
      }),
      muafiyetler: muaf.map((x) => ({ ...x, kisiAdi: adlar.get(x.kisiId) ?? null })),
      isEmirleri: kendi.map((i) => ({
        isEmriId: i.id, opNo: i.opNo, ad: i.ad, bitti: i.durum === 'tamam',
        maddeler: HAZIRLIK_MADDELERI.filter((m) => IS_EMRI_DUZEYI.has(m))
          .map((madde) => {
            const b = durumlar.get(madde)?.get(i.id);
            if (kapali.has(madde) || gerekmez.has(`${String(id)}:${madde}`) || sablonda.get(i.id)?.has(madde) === true) return { madde, durum: 'gerekmez' as const };
            const elle = elleEksikMi(eksik, madde, i.id);
            return { madde, durum: elleUygula(hazirlikHali(b, muafMi(muaf, madde, i.id) || onayliMi(onay, madde, i.id, b?.surum)), elle), etki: gorunenEtki(etkiler, madde, elle) };
          }),
        emirMaddeleri: HAZIRLIK_MADDELERI.filter((m) => !IS_EMRI_DUZEYI.has(m)).map((madde) => {
          const b = durumlar.get(madde)?.get(id);
          const elle = elleEksikMi(eksik, madde, i.id);
          const aranmaz = kapali.has(madde) || gerekmez.has(`${String(id)}:${madde}`) || sablonda.get(i.id)?.has(madde) === true;
          return {
            madde, etki: gorunenEtki(etkiler, madde, elle),
            durum: aranmaz ? 'gerekmez' as const : elleUygula(hazirlikHali(b, muafMi(muaf, madde, i.id) || onayliMi(onay, madde, i.id, b?.surum)), elle),
          };
        }),
      })),
    });
  }
  return sonuc;
}

// 264 a: yalnız müdür (uretim-emirleri.hazirlik-muaf); kişi, gerekçe ve zamanla yazılır, silinmez.
export async function muafiyetVer(db: Db, kullanici: Kullanici, uretimEmriId: number, g: HazirlikMuafiyetiGovdesi): Promise<HazirlikCevabi> {
  const e = await s.ustEmirBul(db, uretimEmriId, true);
  if (e === null || e.malzemeNo === null) throw bulunamadi(EMIR_YOK);
  if (e.durum === 'bitti' || e.durum === 'iptal') throw cakisma(MUAF_KAPALI_EMIR);
  if (!(MUAF_TUTULUR as ReadonlySet<string>).has(g.madde)) throw dogrulama(MUAF_MADDE_YOK, 'madde');
  if (g.isEmriId !== null && !(await s.isEmirleriGetir(db, [uretimEmriId])).some((i) => i.id === g.isEmriId)) throw dogrulama(MUAF_IS_EMRI_YOK, 'isEmriId');
  if ((await s.muafiyetler(db, uretimEmriId)).some((x) => x.madde === g.madde && x.isEmriId === g.isEmriId)) throw cakisma(MUAF_ZATEN);
  await s.muafiyetEkle(db, { uretimEmriId, isEmriId: g.isEmriId, madde: g.madde, kisiId: kullanici.id, gerekce: g.gerekce });
  return hazirlik(db, uretimEmriId);
}

// Makine durumu (2146-1 a): sahibi İstasyonlar'dır; bu modül onu zaten okuduğu için çözücü burada kayıtlıdır (İstasyonlar üretim
// emirlerini okuyamaz, döngü olur). Durum satırı olmayan makine çalışır sayılır (İstasyonlar'daki kural).
export async function makineHazirlikDurumlari(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, HazirlikBilgisi>> {
  const planlar = await s.isEmriPlanBilgileriGetir(db, [...new Set(isEmriIdleri)]);
  if (planlar.length === 0) return new Map();
  const durum = new Map((await makineDurumlari(db)).map((d) => [d.makineId, d.durum]));
  const aktif = await makineler(db, { pasiflerDahil: false });
  const sonuc = new Map<number, HazirlikBilgisi>();
  for (const p of planlar) {
    const istasyonda = p.istasyonId === null ? [] : aktif.filter((m) => m.istasyonId === p.istasyonId);
    sonuc.set(p.id, p.fasonFirmaId !== null || (p.makineId === null && p.istasyonId === null)
      ? { durum: 'yok', secildi: false }
      : makineHazirligi({
        secili: p.makineId === null ? null : (durum.get(p.makineId) ?? 'calisir'),
        istasyondaMakine: istasyonda.length,
        calisir: istasyonda.filter((m) => (durum.get(m.id) ?? 'calisir') === 'calisir').length,
      }));
  }
  return sonuc;
}
hazirlikCozucusuKaydet('makine', makineHazirlikDurumlari);

// Talimat maddesi (2227-1): adımlar bu modülün tablosundadır, çözücü burada kayıtlıdır.
export async function talimatHazirlikDurumlari(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, HazirlikBilgisi>> {
  const idler = [...new Set(isEmriIdleri)];
  if (idler.length === 0) return new Map();
  const sayilar = new Map((await talimatHazirlikSayilari(db, idler)).map((x) => [x.isEmriId, x]));
  return new Map(idler.map((i) => [i, talimatHazirligi(sayilar.get(i))]));
}
hazirlikCozucusuKaydet('talimat', talimatHazirlikDurumlari);

// 3948: operasyona özgü madde (ayna, WPS, kontrol planı...) elle işaretlenir: kaynağı yoktur, her iş emrinde "hazır değil" der; Adım Durumu'ndaki
// elle onay (uyaran madde, gerekçesiz) geçirir. Grubu dışındaki türde şablon "gerekmez" sayar (sablonGerekmezMaddeleri).
export async function elleMaddeDurumlari(_db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, HazirlikBilgisi>> {
  return new Map([...new Set(isEmriIdleri)].map((i) => [i, { durum: 'yok', secildi: true }]));
}
for (const m of OPERASYONA_OZGU_MADDELER) hazirlikCozucusuKaydet(m, elleMaddeDurumlari);
// Başka konuyu ölçen test, operasyona özgü maddelerin her başlatmadaki uyarısını kapatır; dönen işlev geri yükler.
export function operasyonaOzguCozuculeriKaldir(): () => void {
  const onceki = OPERASYONA_OZGU_MADDELER.map((m) => [m, hazirlikCozucusuKaydet(m, null)] as const);
  return () => { for (const [m, c] of onceki) hazirlikCozucusuKaydet(m, c); };
}

// Adım Durumu (2893): her iş emri için madde hâli. Emir düzeyindeki madde (çizim, rota) emrin bilgisini, onayı iş emrinin kaydını
// alır. "ham" elle değersiz hâldir (onay da elle eksik de yok): elle değerin neyi değiştirdiğini ve kaynağın şimdi ne dediğini göstermek için.
export interface IsEmriMaddeHali { hal: HazirlikHali; ham: HazirlikHali; surum: string | null; etki: TerminalEtkisi }
export type IsEmriHalleri = Map<number, Map<HazirlikMaddesi, IsEmriMaddeHali>>;
export const isEmriHazirliklari = (db: Db, uretimEmriId: number, isEmriIdleri: readonly number[]): Promise<IsEmriHalleri> =>
  emirlerinHazirliklari(db, new Map([[uretimEmriId, isEmriIdleri]]));
// Emir kimliği -> iş emri kimlikleri. Her çözücü bütün emirler için bir kez sorulur; sorgu sayısı emir sayısıyla büyümez.
export async function emirlerinHazirliklari(db: Db, emirler: ReadonlyMap<number, readonly number[]>): Promise<IsEmriHalleri> {
  const emri = new Map([...emirler].flatMap(([emirId, l]) => l.map((i) => [i, emirId] as const)));
  const isEmriIdleri = [...emri.keys()];
  const muafiyetler = grupla(await s.emirlerinMuafiyetleri(db, [...emirler.keys()]), (x) => x.uretimEmriId);
  const onay = await elleOnaylar(db, isEmriIdleri);
  const eksik = await elleEksikler(db, isEmriIdleri);
  const sonuc = new Map(isEmriIdleri.map((i) => [i, new Map<HazirlikMaddesi, IsEmriMaddeHali>()]));
  const kapali = await kapaliSistemMaddeleri(db);
  const etkiler = await maddeEtkileri(db);
  const sablonda = await sablonGerekmezMaddeleri(db, isEmriIdleri);
  for (const m of HAZIRLIK_MADDELERI) {
    if (kapali.has(m)) {
      for (const i of isEmriIdleri) sonuc.get(i)?.set(m, { hal: 'gerekmez', ham: 'gerekmez', surum: null, etki: etkisi(etkiler, m) });
      continue;
    }
    const c = cozuculer.get(m);
    const emirde = !IS_EMRI_DUZEYI.has(m);
    const durum = c && isEmriIdleri.length > 0 ? await c(db, emirde ? [...emirler.keys()] : isEmriIdleri) : null;
    for (const [i, emirId] of emri) {
      if (sablonda.get(i)?.has(m)) { sonuc.get(i)?.set(m, { hal: 'gerekmez', ham: 'gerekmez', surum: null, etki: etkisi(etkiler, m) }); continue; }
      const b = durum?.get(emirde ? emirId : i);
      const muaf = muafiyetler.get(emirId) ?? [];
      const muafMu = muafMi(muaf, m, emirde ? null : i) || (emirde && muafMi(muaf, m, i));
      sonuc.get(i)?.set(m, {
        hal: elleUygula(hazirlikHali(b, muafMu || onayliMi(onay, m, i, b?.surum)), elleEksikMi(eksik, m, i)),
        ham: hazirlikHali(b, muafMu),
        surum: b?.surum ?? null,
        etki: gorunenEtki(etkiler, m, elleEksikMi(eksik, m, i)),
      });
    }
  }
  return sonuc;
}
