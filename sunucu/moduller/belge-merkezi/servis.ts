import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { DenetimSecimi, IkiliCevap } from '#cekirdek/uc.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { SayfaliListe } from '#paylasilan/liste.ts';
import type { KayitAramaIstegi } from '#paylasilan/kayit-aramasi.ts';
import type { KayitAramaSonucu } from '#paylasilan/sayfa-tanimi.ts';
import type {
  BagModulu, BelgeAyrintisi, BelgeGuncelleGovdesi, BelgeSilmeCevabi, BelgeOlusturGovdesi, BelgeSatiri, BelgeTuru, KucukResim, Kullanim, YayinEtkisiCevabi,
  MalzemeBelgeEkleGovdesi, MalzemeBelgeleriCevabi, MalzemeRevizyonEkleGovdesi, MalzemeSecimiCevabi, OnizlemeGovdesi, RevizyonEkleGovdesi, TurevBagGovdesi,
  TurevGirdisi, TurevKaynagi,
} from '#paylasilan/sozlesme/belge-merkezi.ts';
import type { BelgelerSuzgeci } from '#paylasilan/sozlesme/belge-listesi.ts';
import { DIGER_BELGE_TURLERI } from '#paylasilan/sozlesme/belge-listesi-sabitleri.ts';
import { BELGE_TURLERI, ONIZLEME_SINIRLARI } from '#paylasilan/sozlesme/belge-merkezi.ts';
import type { BagliDosya, DosyaTuru } from '#paylasilan/sozlesme/dosya.ts';
import { bildirimGonder, bildirimKapat } from '../bildirim/disari.ts';
import { defterIzleri } from '../denetim/disari.ts';
import { denetimSatiri, dosyaTutamagi } from '../dosya/disari.ts';
import { istasyonAdlari, istasyonGetir } from '../istasyonlar/disari.ts';
import { izleriEkle, kisiAdlari, kisilerinIslemleri } from '../kisiler/disari.ts';
import { malzemeAra, malzemeKodSirasi, malzemeOzetleri, malzemeResimAnahtarlari } from '../malzemeler/disari.ts';
import {
  AZAMI_BAYT, modelYayinBekliyorMu, satirOnizlemesi, ILETILER, IZINLI_DOSYA_TURLERI, ONIZLEME_KARE_TURLERI, indirmeReddi, kucukResimSec, CIZIM_TURLERI, parcaCizimiSec, malzemeBelgesiResimNo, malzemedenYayinda, menuAnahtari, merkezAcmaReddi, merkezBagKaldirmaReddi, merkezBagReddi, onizlemeBoyutReddi,
  belgeIzi, belgeSilmeReddi, cizimOkurMu, kartRevizyonu, kaynakEskiMi, onizlemeKareReddi, onizlemeRevizyonReddi, revizyonHarfi, revizyonKodu, silmeReddi, turevReddi, yayinEtkisi, yayinReddi,
} from './kurallar.ts';
import type { AcikEmirCizimi, AdayBelge, KartAnahtari } from './kurallar.ts';
import { grupKosulu } from './liste/servis.ts';
import * as sorgular from './sorgular.ts';
import type { BelgeKaydi } from './sorgular.ts';

// `dosya_bagi`nda modül adı ve kayıt anahtarı: dosya belgeye bağlanır, revizyon dosyayı özetiyle anar.
export const MODUL = 'belge-merkezi';
const kayitAnahtari = (belgeId: number): string => String(belgeId);
// Önizleme kareleri revizyon dosyalarından ayrı kayıt anahtarında durur: belge ayrıntısındaki revizyon-dosya eşlemesine karışmaz.
const onizlemeKaydi = (belgeId: number, revizyonId: number): string => `${belgeId}/onizleme/${revizyonId}`;
const dosyaTutamak = dosyaTutamagi(MODUL);

type DenetimEki = (satirlar: readonly DenetimSecimi[]) => void;

const BELGE_ISLETILERI = {
  belge_merkezi_revizyon_dosya_tekil: { ileti: ILETILER.ayniDosya, alan: 'ozet' },
  belge_merkezi_revizyon_silinmez: ILETILER.taslakDegil,
  belge_merkezi_revizyon_tek_yayinda: 'Belgede aynı anda tek revizyon yayında olur; sayfayı yenileyip yeniden deneyin.',
} as const;

async function kilitliBelge(db: Db, id: number): Promise<BelgeKaydi> {
  const b = await sorgular.belgeKilitle(db, id);
  if (b === null) throw bulunamadi('Belge bulunamadı.');
  return b;
}

// CZ-08: arşivdeki belgeye revizyon eklenmez, yayın yapılmaz, bağ kurulmaz.
function etkinOlmali(b: BelgeKaydi): void {
  if (!b.aktif) throw cakisma(ILETILER.arsivde);
}

// CZ-10: belgeye dokunan her komut beklenen sürümle ana satırı ilerletir.
async function surumuIlerlet(db: Db, id: number, surum: number): Promise<void> {
  await surumluGuncelle({ guncelle: () => sorgular.belgeSurumuArtir(db, id, surum), varMi: () => sorgular.belgeVarMi(db, id) });
}

// CZ-03: dosya türü belge türüne uymalı; sınırı dosya modülü uygular (içeriği yükleyen bağlar, tür içerikten bulunur).
async function dosyayiBagla(db: Db, kullanici: Kullanici, belgeId: number, tur: BelgeTuru, ozet: string, dosyaAdi: string): Promise<BagliDosya> {
  return dosyaTutamak.dosyaBagla(
    db, kullanici,
    { ozet, kayit: kayitAnahtari(belgeId), ad: dosyaAdi, belgeTuru: tur },
    { turler: IZINLI_DOSYA_TURLERI[tur], azamiBayt: AZAMI_BAYT },
  );
}

async function revizyonYaz(
  db: Db, kullanici: Kullanici, b: { id: number; tur: BelgeTuru },
  g: { ozet: string; dosyaAdi: string; not?: string | null | undefined; antetRev?: string | null | undefined },
  denetimEki: DenetimEki,
): Promise<number> {
  // CZ-06: aynı dosya bir belgede iki revizyon olmaz. Bağ yazılmadan önce bakılır: bağ satırı aynı özette adı ezerdi.
  if ((await sorgular.revizyonlar(db, b.id)).some((r) => r.ozet === g.ozet)) throw dogrulama(ILETILER.ayniDosya, 'ozet');
  const bag = await dosyayiBagla(db, kullanici, b.id, b.tur, g.ozet, g.dosyaAdi);
  const sira = await sorgular.sonrakiSira(db, b.id);
  const revizyonId = await kisitKorumali(BELGE_ISLETILERI, () => sorgular.revizyonEkle(db, {
    belgeId: b.id, sira, ozet: g.ozet, dosyaTuru: bag.tur, not: g.not ?? null, antetRev: g.antetRev ?? null, kisiId: kullanici.id,
  }));
  denetimEki([{ ...denetimSatiri('bagla', bag), revizyon: revizyonHarfi(sira) }]);
  return revizyonId;
}

// 4966: yayını bekleyen 3B modelin görevi, belge başına tek. Yayınlayabilen kişinin eklediği model başkasına görev olmaz; bekleyiş bitince kapanır.
const MODEL_YAYINI = 'belge-merkezi.model-yayin-bekliyor';
async function modelYayinGorevi(db: Db, id: number, ekleyen: Kullanici | null): Promise<void> {
  const b = await sorgular.belge(db, id);
  if (b === null || b.tur !== '3b-model') return;
  if (!modelYayinBekliyorMu(b.aktif, (await sorgular.revizyonlar(db, id)).map((r) => r.durum))) {
    await bildirimKapat(db, { tur: MODEL_YAYINI, kaynakKimlik: kayitAnahtari(id) });
    return;
  }
  if (ekleyen === null || islemVarMi(ekleyen, 'belge-merkezi.yayinla')) return;
  const malzemeler = [...(await malzemeOzetleri(db, await bagliMalzemeler(db, id))).values()].map((m) => (m.ad ? `${m.kod} ${m.ad}` : m.kod));
  await bildirimGonder(db, {
    tur: MODEL_YAYINI, kayitNo: null, baslik: `3B model yayın bekliyor: ${malzemeler[0] ?? b.ad}`, metin: `${b.ad}. Yayınlanınca ölçülür ve atölyede geçerli olur.`,
    yol: `/cizimler/belge/${String(id)}`, kaynakKimlik: kayitAnahtari(id), haric: ekleyen.id,
  });
}

// Çizim ve model revizyonunu yayınlayabilen etkin kişilerin adları (4966): yayını bekleyene kimi beklediği yazılır.
export async function yayinlayabilenler(db: Db): Promise<string[]> {
  const idler = [...await kisilerinIslemleri(db)].filter(([, i]) => i.includes('belge-merkezi.yayinla')).map(([k]) => k);
  return [...(await kisiAdlari(db, idler)).values()].sort((a, b) => a.localeCompare(b, 'tr'));
}

// 3468-2: türev bağının denetimi. Kaynak satırı kilitlenir: aynı anda kaynağın kendisi türev yapılamaz (tetikleyici son savunma).
const TUREV_ISLETILERI = {
  belge_merkezi_turev_tek_seviye: { ileti: ILETILER.turevliBelge, alan: 'kaynakBelgeId' },
  belge_merkezi_belge_kaynak_fk: { ileti: ILETILER.turevRevizyonYok, alan: 'kaynakRevizyonId' },
} as const;

async function turevDenetle(db: Db, hedefId: number | null, hedefTur: BelgeTuru, t: TurevGirdisi): Promise<void> {
  const k = await sorgular.belgeKilitle(db, t.kaynakBelgeId);
  const r = k === null ? null : await sorgular.revizyon(db, k.id, t.kaynakRevizyonId);
  const ret = turevReddi({
    hedefId, hedefTur, hedefTurevSayisi: hedefId === null ? 0 : await sorgular.turevSayisi(db, hedefId),
    kaynak: k === null ? null : { id: k.id, tur: k.tur, aktif: k.aktif, turevMi: k.kaynakBelgeId !== null }, revizyonDurumu: r?.durum ?? null,
  });
  if (ret !== null) throw dogrulama(ILETILER[ret], ret === 'turevRevizyonYok' || ret === 'turevRevizyonTaslak' ? 'kaynakRevizyonId' : 'kaynakBelgeId');
}

export async function belgeOlustur(db: Db, kullanici: Kullanici, g: BelgeOlusturGovdesi, denetimEki: DenetimEki): Promise<BelgeAyrintisi> {
  const red = merkezAcmaReddi(g.tur);
  if (red !== null) throw dogrulama(red, 'tur');
  const turev = g.turev ?? null;
  if (turev !== null) await turevDenetle(db, null, g.tur, turev);
  const id = await kisitKorumali(TUREV_ISLETILERI, () => sorgular.belgeEkle(db, {
    ad: g.ad.trim(), tur: g.tur, aciklama: g.aciklama ?? null, resimNo: g.resimNo ?? null, kisiId: kullanici.id, turev,
  }));
  await revizyonYaz(db, kullanici, { id, tur: g.tur }, g, denetimEki);
  const yeni = await belgeAyrintisi(db, id);
  const cevap = g.malzemeNo == null ? yeni : await bagEkle(db, kullanici, id, { hedefModul: 'malzemeler', hedefId: g.malzemeNo, surum: yeni.surum });
  // Bağdan sonra: görevin başlığı bağlı malzemenin kodunu taşır.
  await modelYayinGorevi(db, id, kullanici);
  return cevap;
}

// 3468-2: var olan belge türev olarak bağlanır (bugüne kadar ayrı belge açılmış düzenlemeler) ya da kaynağı/kullanımı değişir.
// İki satır kimlik sırasıyla kilitlenir: karşılıklı bağ denemesi kilitlenmeye düşmez.
export async function turevBagla(db: Db, id: number, g: TurevBagGovdesi): Promise<BelgeAyrintisi> {
  for (const k of [id, g.kaynakBelgeId].sort((a, b) => a - b)) await sorgular.belgeKilitle(db, k);
  const hedef = await kilitliBelge(db, id);
  etkinOlmali(hedef);
  const turev = { kaynakBelgeId: g.kaynakBelgeId, kaynakRevizyonId: g.kaynakRevizyonId, kullanim: g.kullanim };
  await turevDenetle(db, id, hedef.tur, turev);
  await surumuIlerlet(db, id, g.surum);
  await kisitKorumali(TUREV_ISLETILERI, () => sorgular.turevYaz(db, id, turev));
  return belgeAyrintisi(db, id);
}

// Bağ kalkınca belge orijinal olur; revizyonları ve dosyası değişmez.
export async function turevBaginiKaldir(db: Db, id: number, surum: number): Promise<BelgeAyrintisi> {
  const b = await kilitliBelge(db, id);
  if (b.kaynakBelgeId === null) throw cakisma(ILETILER.turevDegil);
  await surumuIlerlet(db, id, surum);
  await sorgular.turevYaz(db, id, null);
  return belgeAyrintisi(db, id);
}

export async function belgeGuncelle(db: Db, id: number, g: BelgeGuncelleGovdesi): Promise<BelgeAyrintisi> {
  etkinOlmali(await kilitliBelge(db, id));
  await surumluGuncelle({
    guncelle: () => sorgular.belgeGuncelle(db, id, g.surum, { ad: g.ad.trim(), aciklama: g.aciklama ?? null, resimNo: g.resimNo ?? null }),
    varMi: () => sorgular.belgeVarMi(db, id),
  });
  return belgeAyrintisi(db, id);
}

export async function belgeArsivi(db: Db, id: number, surum: number, aktif: boolean): Promise<BelgeAyrintisi> {
  const b = await kilitliBelge(db, id);
  await surumluGuncelle({ guncelle: () => sorgular.belgeAktifligi(db, id, surum, aktif), varMi: () => sorgular.belgeVarMi(db, id) });
  await modelYayinGorevi(db, id, null);
  await yururlukBildir(db, b, await bagliMalzemeler(db, id), aktif ? 'etkin' : 'arsivde');
  return belgeAyrintisi(db, id);
}

export async function revizyonEkle(db: Db, kullanici: Kullanici, id: number, g: RevizyonEkleGovdesi, denetimEki: DenetimEki): Promise<BelgeAyrintisi> {
  const b = await kilitliBelge(db, id);
  etkinOlmali(b);
  await surumuIlerlet(db, id, g.surum);
  await revizyonYaz(db, kullanici, b, g, denetimEki);
  await modelYayinGorevi(db, id, kullanici);
  return belgeAyrintisi(db, id);
}

export async function revizyonYayinla(db: Db, kullanici: Kullanici, id: number, revizyonId: number, surum: number, emirsizOnay = false): Promise<BelgeAyrintisi> {
  const b = await kilitliBelge(db, id);
  etkinOlmali(b);
  await surumuIlerlet(db, id, surum);
  const r = await sorgular.revizyon(db, id, revizyonId);
  if (r === null) throw bulunamadi('Revizyon bulunamadı.');
  const ret = yayinReddi(r.durum);
  if (ret !== null) throw cakisma(ILETILER[ret]);
  if (b.tur === 'teknik-resim') await teknikResimKapisi(db, kullanici, await bagliMalzemeler(db, id), b.tur, r, await sorgular.yayindakiRevizyon(db, id), { emirsizOnay, dursa: 'hata' });
  await kisitKorumali(BELGE_ISLETILERI, () => sorgular.revizyonYayinla(db, id, revizyonId, kullanici.id));
  await modelYayinGorevi(db, id, null);
  return belgeAyrintisi(db, id);
}

export type EmirCizimiCozucusu = (db: Db, belgeId: number, malzemeNolar: readonly number[]) => Promise<AcikEmirCizimi[]>;
let emirCizimiCozucusu: EmirCizimiCozucusu | null = null;
export function emirCizimiCozucusuKaydet(c: EmirCizimiCozucusu): () => void {
  const onceki = emirCizimiCozucusu;
  emirCizimiCozucusu = c;
  return () => { emirCizimiCozucusu = onceki; };
}

// 4951: yayın penceresi. Kartın yayından sonraki çizimi, bu revizyon yayında sayılarak seçilir. Yazmaz.
export async function yayinEtkisiGetir(db: Db, id: number, revizyonId: number): Promise<YayinEtkisiCevabi> {
  if ((await sorgular.revizyon(db, id, revizyonId)) === null) throw bulunamadi('Revizyon bulunamadı.');
  if (emirCizimiCozucusu === null) return { eskideKalan: [], secilmemis: [] };
  const nolar = await bagliMalzemeler(db, id);
  const [adaylar, kartlar] = [await sorgular.kucukResimAdaylari(db, 'malzemeler', nolar), await malzemeResimAnahtarlari(db, nolar)];
  const sonraki = kayitBelgeleri(adaylar.map((a) => (a.revizyonId === revizyonId ? { ...a, durum: 'yayinda' as const } : a)));
  const cizimiOlan = new Set(nolar.filter((no) => parcaCizimiSec(sonraki.get(no) ?? [], kartlar.get(no) ?? null) === id));
  return yayinEtkisi(await emirCizimiCozucusu(db, id, nolar), id, revizyonId, cizimiOlan);
}

// 3908: Değişiklik Yönetimi'nin ECO kapısı; o modül belge merkezini ithal ettiği için bağı kablolama.ts kurar. Kayıtsızsa kapı yoktur.
// Kapı ayara göre geçirir, sorar ya da durdurur (4952); 'don' istenmişse durdurduğunda neden döner.
export interface CizimEcoKapisiGirdisi {
  tur: 'cizim'; malzemeler: readonly { malzemeId: number; ilk: boolean }[]; revizyonId: number; yerineGecilenId: number | null;
  eskiEtiket: string | null; etiket: string; geriDonus: boolean; kisiId: number; emirsizOnay: boolean; dursa: 'hata' | 'don'; sorulamaz?: boolean;
  degisenler: () => Promise<{ yalnizSure: boolean; satirlar: { yer: string | null; alan: string; eski: string | null; yeni: string | null }[] }>;
}
export type CizimEcoKapisi = (db: Db, g: CizimEcoKapisiGirdisi) => Promise<object | null>;
let ecoKapisi: CizimEcoKapisi | null = null;
export function ecoKapisiKaydet(k: CizimEcoKapisi): () => void {
  const onceki = ecoKapisi;
  ecoKapisi = k;
  return () => { ecoKapisi = onceki; };
}

// 4952: teknik resmin yayındaki revizyonu bağ kaldırılınca ya da belge arşive alınınca o malzemelerde yürürlükten iner, arşivden çıkınca döner.
export type CizimYururlukDinleyicisi = (db: Db, g: { revizyonId: number; malzemeIdleri: readonly number[]; yururlukte: boolean }) => Promise<void>;
let yururlukDinleyicisi: CizimYururlukDinleyicisi | null = null;
export function cizimYururluguDinle(d: CizimYururlukDinleyicisi): () => void {
  const onceki = yururlukDinleyicisi;
  yururlukDinleyicisi = d;
  return () => { yururlukDinleyicisi = onceki; };
}
async function yururlukBildir(db: Db, b: { id: number; tur: BelgeTuru }, malzemeIdleri: readonly number[], hal: 'arsivde' | 'etkin' | 'kaldirildi'): Promise<void> {
  if (b.tur !== 'teknik-resim' || malzemeIdleri.length === 0) return;
  const yayinda = await sorgular.yayindakiRevizyon(db, b.id);
  if (yayinda === null) return;
  if (hal === 'kaldirildi') for (const malzemeId of malzemeIdleri) await sorgular.kaldirilanResimYaz(db, malzemeId, yayinda.id);
  await yururlukDinleyicisi?.(db, { revizyonId: yayinda.id, malzemeIdleri, yururlukte: hal === 'etkin' });
}

const revizyonEtiketi = (r: { sira: number; antetRev: string | null }): string => r.antetRev ?? revizyonHarfi(r.sira);
// Kapı yalnız teknik resimde, belgenin bağlı olduğu bütün malzemeler için bir kez sorulur: biri durursa hiçbirinde yürürlüğe girmez.
// Malzemede hiç teknik resim yayına girmediyse ilk revizyondur; ikinci belge de, kaldırılan ya da arşive alınan resmin yerine gelen de ilk sayılmaz. Yayınlayabilen kişinin
// kart ekranından eklediği revizyon da yayına hemen girdiği için aynı kapıdan geçer; orada durdurma hata değildir, revizyon taslak kalır (3937-1 a) ve
// değişiklik emrinde seçilip Belge Merkezi'nden yayınlanır. Dönen değer yayına girebilir mi.
async function teknikResimKapisi(
  db: Db, kullanici: Kullanici, malzemeIdleri: readonly number[], tur: BelgeTuru, r: { id: number; sira: number; antetRev: string | null; not: string | null; yayinlandi: string | null },
  yayindaki: { id: number; sira: number; antetRev: string | null } | null, g: { emirsizOnay: boolean; dursa: 'hata' | 'don'; sorulamaz?: boolean; baglama?: { geriDonus: boolean } },
): Promise<boolean> {
  if (ecoKapisi === null || tur !== 'teknik-resim' || malzemeIdleri.length === 0) return true;
  const malzemeler: { malzemeId: number; ilk: boolean }[] = [];
  for (const malzemeId of new Set(malzemeIdleri)) {
    malzemeler.push({ malzemeId, ilk: !(await sorgular.malzemedeResimYayinlandi(db, malzemeId)) });
  }
  // Antetteki revizyon değişmeden yüklenen resim yükleme sırasıyla ayrılır.
  const ayniAntet = yayindaki !== null && revizyonEtiketi(yayindaki) === revizyonEtiketi(r);
  const adi = (x: { sira: number; antetRev: string | null }): string => (ayniAntet ? `${revizyonEtiketi(x)} (yükleme ${revizyonHarfi(x.sira)})` : revizyonEtiketi(x));
  const [eskiEtiket, etiket] = [yayindaki === null ? null : adi(yayindaki), adi(r)];
  const durdu = await ecoKapisi(db, {
    tur: 'cizim', malzemeler, revizyonId: r.id, yerineGecilenId: yayindaki?.id ?? null, eskiEtiket, etiket, kisiId: kullanici.id, emirsizOnay: g.emirsizOnay, dursa: g.dursa, sorulamaz: g.sorulamaz === true,
    // Bağlanan resim yayındadır; bu malzemede daha önce yürürlükte olup olmadığını bağlayan söyler.
    geriDonus: g.baglama?.geriDonus ?? r.yayinlandi !== null,
    degisenler: () => Promise.resolve({
      yalnizSure: false,
      satirlar: [
        { yer: null, alan: 'Teknik resim', eski: eskiEtiket === null ? 'Yok' : `Revizyon ${eskiEtiket}`, yeni: `Revizyon ${etiket}` },
        ...(r.not === null ? [] : [{ yer: null, alan: 'Revizyon notu', eski: null, yeni: r.not }]),
      ],
    }),
  });
  return durdu === null;
}
// Yayındaki teknik resmi malzemeye bağlamak o malzemede yürürlüğe almaktır: bağdan önce aynı kapı sorulur.
async function baglamaKapisi(db: Db, kullanici: Kullanici, belgeId: number, tur: BelgeTuru, malzemeId: number, emirsizOnay: boolean): Promise<void> {
  if (tur !== 'teknik-resim') return;
  const yayinda = await sorgular.yayindakiRevizyon(db, belgeId);
  if (yayinda !== null) await teknikResimKapisi(db, kullanici, [malzemeId], tur, yayinda, null, { emirsizOnay, dursa: 'hata', baglama: { geriDonus: await sorgular.kaldirilanResimMi(db, malzemeId, yayinda.id) } });
}
const bagliMalzemeler = async (db: Db, belgeId: number): Promise<number[]> =>
  (await sorgular.baglar(db, belgeId)).filter((b) => b.hedefModul === 'malzemeler').map((b) => b.hedefId);

export async function revizyonSil(db: Db, id: number, revizyonId: number, surum: number, denetimEki: DenetimEki): Promise<BelgeAyrintisi> {
  etkinOlmali(await kilitliBelge(db, id));
  await surumuIlerlet(db, id, surum);
  const r = await sorgular.revizyon(db, id, revizyonId);
  if (r === null) throw bulunamadi('Revizyon bulunamadı.');
  const ret = silmeReddi(r.durum, await sorgular.revizyonSayisi(db, id));
  if (ret !== null) throw cakisma(ILETILER[ret]);
  await kisitKorumali(BELGE_ISLETILERI, () => sorgular.revizyonSil(db, id, revizyonId));
  // Dosyanın bağı kalkar; bağı kalmayan dosyayı dosya modülü süresi dolunca siler.
  for (const kalkan of await dosyaTutamak.bagKaldir(db, kayitAnahtari(id), r.ozet)) {
    denetimEki([{ ...denetimSatiri('kaldir', kalkan), revizyon: revizyonHarfi(r.sira) }]);
  }
  await modelYayinGorevi(db, id, null);
  return belgeAyrintisi(db, id);
}

// 3324 a: yalnız hiç yayına girmemiş belge silinir; bağları birlikte kalkar. Denetim kaydı (belge, revizyonlar, bağlar, dosyalar)
// komutla aynı transaction'da yazılır. Belge satırı kilitli denetlenir: yayınlama da aynı satırı kilitler, arada yayın giremez.
// Dosyaların bağı kalkar; bağı kalmayan dosyayı dosya modülü süresi dolunca siler (revizyon silmedeki yol).
const SILME_ISLETILERI = {
  belge_merkezi_revizyon_silinmez: ILETILER.yayinlanmisBelge,
  kalite_merkezi_resim_belge: ILETILER.kaliteResmi,
} as const;

export async function belgeSil(db: Db, id: number, surum: number, denetimEki: DenetimEki): Promise<BelgeSilmeCevabi> {
  const b = await kilitliBelge(db, id);
  await surumuIlerlet(db, id, surum);
  const revizyonlar = await sorgular.revizyonlar(db, id);
  const ret = belgeSilmeReddi(revizyonlar.map((r) => r.durum));
  if (ret !== null) throw cakisma(ILETILER[ret]);
  const baglar = await sorgular.baglar(db, id);
  await kisitKorumali(SILME_ISLETILERI, () => sorgular.belgeSil(db, id));
  if (b.tur === '3b-model') await bildirimKapat(db, { tur: MODEL_YAYINI, kaynakKimlik: kayitAnahtari(id) });
  const kalkanlar = await dosyaTutamak.bagKaldir(db, kayitAnahtari(id), null);
  for (const r of revizyonlar) kalkanlar.push(...(await dosyaTutamak.bagKaldir(db, onizlemeKaydi(id, r.id), null)));
  denetimEki([
    {
      islem: 'belge-sil', belge: id, ad: b.ad, tur: b.tur, resimNo: b.resimNo, revizyon: revizyonlar.length,
      baglar: baglar.length === 0 ? null : baglar.map((g) => `${g.hedefModul}:${g.hedefId}`).join(','),
    },
    ...kalkanlar.map((d) => denetimSatiri('kaldir', d)),
  ]);
  return { id, ad: b.ad, tur: b.tur };
}

// Önizleme belgeyi değiştirmez: sürüm ilerlemez, eşzamanlı düzenleme çatışması çıkmaz. Yeniden üretim eski karelerin yerini alır.
export async function onizlemeYaz(
  db: Db, kullanici: Kullanici, id: number, revizyonId: number, g: OnizlemeGovdesi, denetimEki: DenetimEki,
): Promise<BelgeAyrintisi> {
  const belge = await kilitliBelge(db, id);
  etkinOlmali(belge);
  const r = await sorgular.revizyon(db, id, revizyonId);
  if (r === null) throw bulunamadi('Revizyon bulunamadı.');
  const revizyonRet = onizlemeRevizyonReddi(r, belge.tur);
  if (revizyonRet === 'onizlemeTaslak') throw cakisma(ILETILER.onizlemeTaslak);
  if (revizyonRet !== null) throw dogrulama(ILETILER[revizyonRet], 'revizyonId');
  const kareRet = onizlemeKareReddi(g.kareler);
  if (kareRet !== null) throw dogrulama(ILETILER[kareRet], 'kareler');

  const kayit = onizlemeKaydi(id, revizyonId);
  const kalkanlar = await dosyaTutamak.bagKaldir(db, kayit, null);
  await sorgular.onizlemeSil(db, revizyonId);
  // Aynı içerikli iki kare tek bağ olur (bağ özet başınadır); kare satırları yine ayrıdır.
  const bagli = new Map<string, BagliDosya>();
  for (const { kare, ozet } of g.kareler) {
    if (bagli.has(ozet)) continue;
    bagli.set(ozet, await dosyaTutamak.dosyaBagla(
      db, kullanici, { ozet, kayit, ad: `onizleme-${revizyonHarfi(r.sira)}-${kare}`, belgeTuru: null },
      { turler: ONIZLEME_KARE_TURLERI, azamiBayt: ONIZLEME_SINIRLARI.kareBayt },
    ));
  }
  const boyutRet = onizlemeBoyutReddi(g.kareler.map((k) => bagli.get(k.ozet) as BagliDosya));
  if (boyutRet !== null) throw dogrulama(ILETILER[boyutRet], 'kareler');
  for (const { kare, ozet } of g.kareler) await sorgular.onizlemeEkle(db, { revizyonId, kare, ozet, kisiId: kullanici.id });
  denetimEki([
    ...kalkanlar.map((d) => ({ ...denetimSatiri('kaldir', d), revizyon: revizyonHarfi(r.sira) })),
    ...[...bagli.values()].map((d) => ({ ...denetimSatiri('bagla', d), revizyon: revizyonHarfi(r.sira) })),
  ]);
  return belgeAyrintisi(db, id);
}

export async function onizlemeKaresi(db: Db, id: number, revizyonId: number, kare: number): Promise<IkiliCevap> {
  const k = await sorgular.onizlemeKaresi(db, id, revizyonId, kare);
  if (k === null) throw bulunamadi('Önizleme karesi bulunamadı.');
  const akis = await dosyaTutamak.dosyaAkisi(db, onizlemeKaydi(id, revizyonId), k.ozet);
  if (akis === null) throw bulunamadi('Önizleme karesi bulunamadı.');
  return akis;
}

async function bagYaz(db: Db, kullanici: Kullanici, id: number, hedefModul: BagModulu, hedefId: number): Promise<void> {
  await kisitKorumali({ belge_merkezi_bag_pkey: ILETILER.bagVar }, () => sorgular.bagEkle(db, id, hedefModul, hedefId, kullanici.id));
}

// Merkezden malzeme kartına (CM3 a) ve istasyona (CZ-14, makine eşleştirmesi) bağ kurulur; öbür modüller kendi ekranından
// `disari.ts` ile bağlar. İstasyon başına tek 3B model: haritanın göstereceği model belli olsun diye yeni bağ istasyonun öbür
// 3B model bağlarını kaldırır (atölyenin kendi seçicisi de böyle yapar).
export async function bagEkle(
  db: Db, kullanici: Kullanici, id: number, g: { hedefModul: BagModulu; hedefId: number; surum: number; emirsizOnay?: boolean | undefined },
): Promise<BelgeAyrintisi> {
  const b = await kilitliBelge(db, id);
  const red = merkezBagReddi(g.hedefModul, b.tur);
  if (red !== null) throw dogrulama(red, 'hedefModul');
  etkinOlmali(b);
  if (g.hedefModul === 'istasyonlar' && (await istasyonGetir(db, g.hedefId)) === null) throw dogrulama(ILETILER.hedefYok, 'hedefId');
  if (g.hedefModul === 'malzemeler' && !(await malzemeOzetleri(db, [g.hedefId])).has(g.hedefId)) throw dogrulama(ILETILER.hedefYok, 'hedefId');
  await surumuIlerlet(db, id, g.surum);
  if (g.hedefModul === 'malzemeler') await baglamaKapisi(db, kullanici, id, b.tur, g.hedefId, g.emirsizOnay === true);
  await bagYaz(db, kullanici, id, g.hedefModul, g.hedefId);
  if (g.hedefModul === 'istasyonlar') {
    for (const o of await sorgular.bagliBelgeler(db, 'istasyonlar', g.hedefId)) {
      if (o.id !== id && o.tur === '3b-model') await kayittanKaldir(db, o.id, 'istasyonlar', g.hedefId);
    }
  }
  return belgeAyrintisi(db, id);
}

const SECIM_SINIRI = 20;

export async function malzemeSecimi(db: Db, ara: string): Promise<MalzemeSecimiCevabi['malzemeler']> {
  const r = await malzemeAra(db, { metin: ara === '' ? null : ara, yalnizAktif: true, sayfa: 1, sayfaBoyu: SECIM_SINIRI });
  return r.satirlar.map((m) => ({ id: m.id, kod: m.kod, ad: m.ad, birim: m.birim }));
}

export async function bagKaldir(db: Db, id: number, g: { hedefModul: BagModulu; hedefId: number; surum: number }): Promise<BelgeAyrintisi> {
  const red = merkezBagKaldirmaReddi(g.hedefModul);
  if (red !== null) throw dogrulama(red, 'hedefModul');
  const b = await kilitliBelge(db, id);
  await surumuIlerlet(db, id, g.surum);
  if (!(await sorgular.bagSil(db, id, g.hedefModul, g.hedefId))) throw bulunamadi('Bağ bulunamadı.');
  if (g.hedefModul === 'malzemeler') await yururlukBildir(db, b, [g.hedefId], 'kaldirildi');
  return belgeAyrintisi(db, id);
}

// Bağın okunur adı, sahibinin disari.ts'inden toplu okunur (test raporu: "Malzeme kartı #54"). Adı veren yalnız malzemeler ve
// istasyonlar; öteki modüllerde ve silinmiş kayıtta null.
async function bagHedefAdlari(db: Db, baglar: readonly { hedefModul: BagModulu; hedefId: number }[]): Promise<(g: { hedefModul: BagModulu; hedefId: number }) => string | null> {
  const idler = (m: BagModulu) => baglar.filter((g) => g.hedefModul === m).map((g) => g.hedefId);
  const [malzemeler, istasyonlar] = [await malzemeOzetleri(db, idler('malzemeler')), await istasyonAdlari(db, idler('istasyonlar'))];
  return (g) => {
    if (g.hedefModul === 'istasyonlar') return istasyonlar.get(g.hedefId) ?? null;
    if (g.hedefModul !== 'malzemeler') return null;
    const m = malzemeler.get(g.hedefId);
    return m === undefined ? null : m.ad === null ? m.kod : `${m.kod} ${m.ad}`;
  };
}

// 2138-2: belge ve sıra başına gösterilen revizyon kodu (antet, yoksa bağlı malzeme kartlarının revizyonu), belgeler için tek seferde.
async function revizyonKodcusu(db: Db, belgeIdler: readonly number[]): Promise<(belgeId: number, sira: number | null) => string | null> {
  const benzersiz = [...new Set(belgeIdler)];
  if (benzersiz.length === 0) return () => null;
  const [antetler, baglar] = [await sorgular.antetRevizyonlari(db, benzersiz), await sorgular.malzemeBaglari(db, benzersiz)];
  const kartlar = await malzemeResimAnahtarlari(db, baglar.map((g) => g.malzemeNo));
  const kartRev = new Map(benzersiz.map((id) => [id, kartRevizyonu(baglar.filter((g) => g.belgeId === id).map((g) => kartlar.get(g.malzemeNo)?.revizyon ?? null))]));
  const antet = new Map(antetler.map((a) => [`${a.belgeId}/${a.sira}`, a]));
  return (belgeId, sira) => {
    const a = sira === null ? undefined : antet.get(`${belgeId}/${sira}`);
    return a === undefined ? null : revizyonKodu(a.antetRev, kartRev.get(belgeId), a.durum);
  };
}

// Başka modülün aldığı revizyonun (belge ve dosya özeti) gösterilen kodu: alan modül harfi kendi tablosunda tutmuş olsa da ekranda
// merkezin güncel kodu görünür (2138-2). Anahtar `belgeId:ozet`; belgede o özetli revizyon yoksa anahtar haritada yoktur.
export async function revizyonKodlari(db: Db, ciftler: readonly { belgeId: number; ozet: string }[]): Promise<Map<string, string | null>> {
  const sonuc = new Map<string, string | null>();
  const belgeIdler = [...new Set(ciftler.map((c) => c.belgeId))];
  if (belgeIdler.length === 0) return sonuc;
  const sira = new Map((await sorgular.antetRevizyonlari(db, belgeIdler)).map((r) => [`${r.belgeId}:${r.ozet}`, r.sira]));
  const kod = await revizyonKodcusu(db, belgeIdler);
  for (const c of ciftler) {
    const anahtar = `${c.belgeId}:${c.ozet}`;
    const s = sira.get(anahtar);
    if (s !== undefined) sonuc.set(anahtar, kod(c.belgeId, s));
  }
  return sonuc;
}

export async function belgeAyrintisi(db: Db, id: number): Promise<BelgeAyrintisi> {
  const b = await sorgular.belge(db, id);
  if (b === null) throw bulunamadi('Belge bulunamadı.');
  const [revizyonlar, baglar, dosyalar, kareler] = [
    await sorgular.revizyonlar(db, id), await sorgular.baglar(db, id), await dosyaTutamak.bagliDosyalar(db, kayitAnahtari(id)),
    await sorgular.onizlemeSayilari(db, id),
  ];
  const dosya = new Map(dosyalar.map((d) => [d.ozet, d]));
  const hedefAdi = await bagHedefAdlari(db, baglar);
  const turevSatirlari = b.kaynakBelgeId === null ? await sorgular.turevler(db, [id]) : [];
  const kod = await revizyonKodcusu(db, [id, ...turevSatirlari.map((t) => t.id), ...(b.kaynakBelgeId === null ? [] : [b.kaynakBelgeId])]);
  const adlar = await kisiAdlari(db, [
    b.olusturanId, ...revizyonlar.flatMap((r) => [r.yukleyenId, ...(r.yayinlayanId === null ? [] : [r.yayinlayanId])]), ...baglar.map((g) => g.ekleyenId),
  ]);
  return {
    id: b.id, ad: b.ad, tur: b.tur, aciklama: b.aciklama, resimNo: b.resimNo, aktif: b.aktif, olusturanAd: adlar.get(b.olusturanId) ?? null,
    olusturuldu: b.olusturuldu, guncellendi: b.guncellendi, surum: b.surum,
    revizyonlar: revizyonlar.map((r) => {
      const d = dosya.get(r.ozet);
      // Bağ revizyonla aynı transaction'da yazılır ve revizyon dururken kaldırılmaz; yoksa veri bozuktur.
      if (d === undefined) throw new Error(`Revizyonun dosya bağı yok: belge ${id}, revizyon ${r.id}`);
      return {
        id: r.id, sira: r.sira, harf: revizyonHarfi(r.sira), durum: r.durum, ozet: r.ozet, dosyaAdi: d.ad, dosyaTuru: r.dosyaTuru,
        boyut: d.boyut, not: r.not, yukleyenAd: adlar.get(r.yukleyenId) ?? null, yuklendi: r.yuklendi,
        yayinlayanAd: r.yayinlayanId === null ? null : adlar.get(r.yayinlayanId) ?? null, yayinlandi: r.yayinlandi,
        onizlemeKareSayisi: kareler.get(r.id) ?? 0, antetRev: r.antetRev, revKodu: kod(id, r.sira),
      };
    }),
    baglar: baglar.map((g) => ({
      hedefModul: g.hedefModul, hedefId: g.hedefId, hedefAdi: hedefAdi(g), ekleyenAd: adlar.get(g.ekleyenId) ?? null, eklendi: g.eklendi, kapak: g.kapak,
    })),
    kaynak: await turevKaynagi(db, b, kod),
    turevler: turevSatirlari.map((t) => ({
      id: t.id, ad: t.ad, kullanim: t.kullanim, aktif: t.aktif, kaynakRevizyonId: t.kaynakRevizyonId,
      yayindakiRevKodu: kod(t.id, t.yayindakiSira), yayindakiHarf: t.yayindakiSira === null ? null : revizyonHarfi(t.yayindakiSira),
      kaynakEski: kaynakEskiMi(t.kaynakDurumu),
    })),
  };
}

async function turevKaynagi(db: Db, b: BelgeKaydi, kod: (belgeId: number, sira: number | null) => string | null): Promise<TurevKaynagi | null> {
  if (b.kaynakBelgeId === null || b.kaynakRevizyonId === null || b.kullanim === null) return null;
  const [k, r] = [await sorgular.belge(db, b.kaynakBelgeId), await sorgular.revizyon(db, b.kaynakBelgeId, b.kaynakRevizyonId)];
  // Yabancı anahtar kaynağı korur; satır yoksa veri bozuktur.
  if (k === null || r === null) throw new Error(`Türevin kaynağı yok: belge ${String(b.id)}`);
  return {
    belgeId: k.id, ad: k.ad, aktif: k.aktif, revizyonId: r.id, harf: revizyonHarfi(r.sira), revKodu: kod(k.id, r.sira), kullanim: b.kullanim,
    eski: kaynakEskiMi(r.durum),
  };
}

type ListeSatiri = sorgular.BelgeListeSatiri;

// 4854: liste satırının bağı ve sahibinin verdiği adı; türevin kendi bağı yoksa kaynağının bağı.
async function satirBaglari(db: Db, satirlar: readonly ListeSatiri[]): Promise<(s: ListeSatiri) => BelgeSatiri['bag']> {
  const baglar = new Map((await sorgular.ilkBaglar(db, satirlar.flatMap((s) => (s.kaynakBelgeId === null ? [s.id] : [s.id, s.kaynakBelgeId])))).map((g) => [g.belgeId, g]));
  const idler = (m: BagModulu) => [...baglar.values()].filter((g) => g.hedefModul === m).map((g) => g.hedefId);
  const [malzemeler, istasyonlar] = [await malzemeOzetleri(db, idler('malzemeler')), await istasyonAdlari(db, idler('istasyonlar'))];
  return (s) => {
    const kendi = baglar.get(s.id);
    const g = kendi ?? (s.kaynakBelgeId === null ? undefined : baglar.get(s.kaynakBelgeId));
    if (g === undefined) return null;
    const m = g.hedefModul === 'malzemeler' ? malzemeler.get(g.hedefId) : undefined;
    const ad = g.hedefModul === 'istasyonlar' ? istasyonlar.get(g.hedefId) ?? null : m?.ad ?? null;
    return { hedefModul: g.hedefModul, hedefId: g.hedefId, kod: m?.kod ?? null, ad, kaynaktan: kendi === undefined };
  };
}

// `grup` verilmeyen istek eski listedir; araması yalnız ad ve resim no'dadır.
const listeninKosulu = async (db: Db, sorgu: BelgelerSuzgeci): Promise<sorgular.ListeKosulu> => {
  const { grup } = sorgu;
  return grup !== undefined ? grupKosulu(db, { ...sorgu, grup }) : sorgular.belgeKosulu({
    ara: sorgu.ara ?? null, tur: sorgu.tur ?? null, aktif: sorgu.arsiv !== 'evet', makine: sorgu.makine === undefined ? null : sorgu.makine === 'evet',
    kullanim: sorgu.kullanim ?? null,
  });
};

export async function belgeListesi(db: Db, sorgu: BelgelerSuzgeci): Promise<SayfaliListe<BelgeSatiri>> {
  const kosul = await listeninKosulu(db, sorgu);
  const malzemeSirasi = sorgu.sirala === 'malzeme' ? await malzemeKodSirasi(db) : [];
  return sayfaliListe(sorgu, {
    say: () => sorgular.belgeSay(db, kosul),
    satirlar: async (dilim) => {
      const satirlar = await sorgular.belgeSatirlari(db, kosul, sorgu, dilim, malzemeSirasi);
      const bag = await satirBaglari(db, satirlar);
      const kareli = await sorgular.karesiOlanlar(db, satirlar.map((s) => s.yayindakiRevizyonId ?? s.sonRevizyonId));
      const yukleyenler = await kisiAdlari(db, satirlar.map((s) => s.yukleyenId));
      const kod = await revizyonKodcusu(db, satirlar.flatMap((s) => (s.kaynakBelgeId === null ? [s.id] : [s.id, s.kaynakBelgeId])));
      const acanlar = await sorgular.belgeAcanlari(db, satirlar.map((s) => s.id));
      const defter = await defterIzleri(db, 'belge_merkezi_belge', acanlar.map((a) => ({ id: a.id })));
      return izleriEkle(db, satirlar.map((s) => ({
        id: s.id, ad: s.ad, tur: s.tur, aktif: s.aktif, yayindakiHarf: s.yayindakiSira === null ? null : revizyonHarfi(s.yayindakiSira),
        sonHarf: revizyonHarfi(s.sonSira), yayindakiRevKodu: kod(s.id, s.yayindakiSira), sonRevKodu: kod(s.id, s.sonSira),
        dosyaTuru: s.dosyaTuru, bagSayisi: s.bagSayisi, guncellendi: s.guncellendi, surum: s.surum,
        bag: bag(s), onizleme: satirOnizlemesi(s, kareli), yuklendi: s.yuklendi, yukleyenAd: yukleyenler.get(s.yukleyenId) ?? null,
        kullanim: s.kullanim, turevSayisi: s.turevSayisi,
        kaynak: s.kaynakBelgeId === null || s.kaynakDurumu === null ? null : {
          belgeId: s.kaynakBelgeId, ad: s.kaynakAd ?? '', revKodu: kod(s.kaynakBelgeId, s.kaynakSira), eski: kaynakEskiMi(s.kaynakDurumu),
        },
      })), acanlar.map((a, i) => belgeIzi(a, defter[i]!)));
    },
  });
}

// Sayı belge türü anahtarıyla; "tumu" etkinlerin toplamı, "arsiv" arşivdekiler.
export async function menuSayaclari(db: Db): Promise<Record<string, number>> {
  const satirlar = await sorgular.sayaclar(db);
  const sayac: Record<string, number> = { tumu: 0, arsiv: 0 };
  for (const t of BELGE_TURLERI) sayac[menuAnahtari(t)] = 0;
  for (const s of satirlar) {
    if (s.aktif) {
      sayac[menuAnahtari(s.tur)] = (sayac[menuAnahtari(s.tur)] ?? 0) + s.n;
      sayac.tumu = (sayac.tumu ?? 0) + s.n;
    } else {
      sayac.arsiv = (sayac.arsiv ?? 0) + s.n;
    }
  }
  for (const t of DIGER_BELGE_TURLERI) sayac.digerleri = (sayac.digerleri ?? 0) + (sayac[menuAnahtari(t)] ?? 0);
  return sayac;
}

// Revizyonun dosyası: yalnız o belgeye bağlı dosya akar (dosya modülü kaydı ve özeti birlikte denetler).
// Okuyucunun indirme ucu: yayında olmayan revizyonu yalnız yazan ve yayınlamadan önce inceleyen yayıncı indirir (1885 b).
export async function revizyonDosyasiIndir(db: Db, kullanici: Kullanici, id: number, revizyonId: number): Promise<IkiliCevap> {
  const r = await sorgular.revizyon(db, id, revizyonId);
  if (r === null) throw bulunamadi('Revizyon bulunamadı.');
  const ret = indirmeReddi(r.durum, taslagiGorur(kullanici));
  if (ret !== null) throw yetkiYok(ILETILER[ret]);
  return revizyonDosyasi(db, id, revizyonId);
}

export async function revizyonDosyasi(db: Db, id: number, revizyonId: number): Promise<IkiliCevap> {
  const r = await sorgular.revizyon(db, id, revizyonId);
  if (r === null) throw bulunamadi('Revizyon bulunamadı.');
  const akis = await dosyaTutamak.dosyaAkisi(db, kayitAnahtari(id), r.ozet);
  if (akis === null) throw bulunamadi('Dosya bulunamadı.');
  return akis;
}

/* ---------------- Malzeme kartından (kart #688) ---------------- */

// Malzeme ekranı bu uçlarla yalnız o kartın belgelerine yazar; merkezdeki başka belgeye dokunamaz. Malzemeler sunucusu merkezi
// ithal edemez (merkez malzemelere bağımlı, ADR 0006): ekran bu uçları doğrudan çağırır.
async function malzemeOlmali(db: Db, no: number): Promise<void> {
  if (!(await malzemeOzetleri(db, [no])).has(no)) throw bulunamadi(ILETILER.malzemeYok);
}

async function malzemeBelgesiOlmali(db: Db, no: number, id: number): Promise<BelgeKaydi> {
  const b = await kilitliBelge(db, id);
  if (!(await sorgular.bagVarMi(db, id, 'malzemeler', no))) throw bulunamadi(ILETILER.malzemeyeBagliDegil);
  return b;
}

async function kartAnahtari(db: Db, no: number): Promise<KartAnahtari | null> {
  return (await malzemeResimAnahtarlari(db, [no])).get(no) ?? null;
}

export async function malzemeBelgeleri(db: Db, no: number): Promise<MalzemeBelgeleriCevabi> {
  await malzemeOlmali(db, no);
  const bagli = await sorgular.bagliBelgeler(db, 'malzemeler', no);
  const belgeler: MalzemeBelgeleriCevabi['belgeler'] = [];
  for (const s of bagli) {
    const a = await belgeAyrintisi(db, s.id);
    const kapak = a.baglar.some((g) => g.hedefModul === 'malzemeler' && g.hedefId === no && g.kapak);
    belgeler.push({ id: a.id, ad: a.ad, tur: a.tur, resimNo: a.resimNo, surum: a.surum, kapak, revizyonlar: a.revizyonlar });
  }
  const kart = await kartAnahtari(db, no);
  const oneriler = kart?.resimNo ? await sorgular.resimNoyaUyanBelgeler(db, kart.resimNo, 'malzemeler', no) : [];
  // 2138-1 a: kartın revizyonu yükleme formunda antet revizyonunun ön değeridir.
  return { belgeler, oneriler, kucukResim: (await kayitlarinKucukResimleri(db, 'malzemeler', [no])).get(no) ?? null, kartRevizyon: kart?.revizyon ?? null,
    kartResimNo: kart?.resimNo ?? null };
}

export async function malzemeBelgeEkle(
  db: Db, kullanici: Kullanici, no: number, g: MalzemeBelgeEkleGovdesi, denetimEki: DenetimEki,
): Promise<MalzemeBelgeleriCevabi> {
  await malzemeOlmali(db, no);
  const resimNo = malzemeBelgesiResimNo(g.resimNo, g.tur, (await kartAnahtari(db, no))?.resimNo);
  const id = await sorgular.belgeEkle(db, { ad: g.ad.trim(), tur: g.tur, aciklama: null, resimNo, kisiId: kullanici.id });
  const revizyonId = await revizyonYaz(db, kullanici, { id, tur: g.tur }, g, denetimEki);
  if (malzemedenYayinda(g.tur, islemVarMi(kullanici, 'belge-merkezi.yayinla')) || await acilistaModelYayinda(db, no, g)) {
    const r = await sorgular.revizyon(db, id, revizyonId);
    const yayinlanir = r === null || await teknikResimKapisi(db, kullanici, [no], g.tur, r, null, {
      // Kart açılırken seçilen dosyalar arka arkaya gider, kişiye sorulacak ekran yoktur: sorulması gereken resim taslak kalır.
      emirsizOnay: g.emirsizOnay === true, dursa: 'don', sorulamaz: g.acilis === true,
    });
    if (yayinlanir) await kisitKorumali(BELGE_ISLETILERI, () => sorgular.revizyonYayinla(db, id, revizyonId, kullanici.id));
  }
  await bagYaz(db, kullanici, id, 'malzemeler', no);
  await modelYayinGorevi(db, id, kullanici);
  return malzemeBelgeleri(db, no);
}

// 4343 a: malzeme açılışında (çizim rafı) yüklenen STEP, teknik resim gibi yayına girer; yalnız malzemenin hiç 3B modeli yoksa (taslak dahil;
// yeni belge bu denetimden sonra bağlanır): açılış işareti istemcinin beyanıdır, sonradan eklenen modeli ilk model diye yayına alamaz ve
// yürürlükteki bir modelin yerine geçemez (Risk n1). Sonradan eklenen 3B model ve 3D Atölyesi taslak kalır (3028 b).
async function acilistaModelYayinda(db: Db, no: number, g: Pick<MalzemeBelgeEkleGovdesi, 'tur' | 'acilis'>): Promise<boolean> {
  if (g.acilis !== true || g.tur !== '3b-model') return false;
  return (await sorgular.malzemeninBelgeRevizyonlari(db, no, '3b-model')).length === 0;
}

export async function malzemeRevizyonEkle(
  db: Db, kullanici: Kullanici, no: number, id: number, g: MalzemeRevizyonEkleGovdesi, denetimEki: DenetimEki,
): Promise<MalzemeBelgeleriCevabi> {
  const b = await malzemeBelgesiOlmali(db, no, id);
  etkinOlmali(b);
  await surumuIlerlet(db, id, g.surum);
  const revizyonId = await revizyonYaz(db, kullanici, b, g, denetimEki);
  if (malzemedenYayinda(b.tur, islemVarMi(kullanici, 'belge-merkezi.yayinla'))) {
    const r = await sorgular.revizyon(db, id, revizyonId);
    const yayinlanir = r === null || await teknikResimKapisi(
      db, kullanici, await bagliMalzemeler(db, id), b.tur, r, await sorgular.yayindakiRevizyon(db, id), { emirsizOnay: g.emirsizOnay === true, dursa: 'don' },
    );
    if (yayinlanir) await kisitKorumali(BELGE_ISLETILERI, () => sorgular.revizyonYayinla(db, id, revizyonId, kullanici.id));
  }
  await modelYayinGorevi(db, id, kullanici);
  return malzemeBelgeleri(db, no);
}

// Kapak bağın özelliğidir: aynı belge başka kayıtta kapak olmayabilir. Yayına girmiş revizyonu olmayan belge kapak olamaz.
export async function malzemeKapagi(db: Db, no: number, id: number, surum: number): Promise<MalzemeBelgeleriCevabi> {
  const b = await malzemeBelgesiOlmali(db, no, id);
  etkinOlmali(b);
  if ((await sorgular.revizyonlar(db, id)).every((r) => r.durum === 'taslak')) throw cakisma(ILETILER.kapakTaslak);
  await surumuIlerlet(db, id, surum);
  await sorgular.kapakYaz(db, 'malzemeler', no, id);
  return malzemeBelgeleri(db, no);
}

// Yalnız öneri bağlanır (teknik resim numarası kartınkine uyan belge): malzeme yetkisiyle merkezdeki rastgele belge bağlanamaz.
export async function malzemeyeOneriBagla(db: Db, kullanici: Kullanici, no: number, id: number, surum: number, emirsizOnay = false): Promise<MalzemeBelgeleriCevabi> {
  await malzemeOlmali(db, no);
  const b = await kilitliBelge(db, id);
  // Tür reddi öneri listesinden bağımsızdır: irsaliye listeden düşse de düşmese de bağlanmaz (3081 a).
  const red = merkezBagReddi('malzemeler', b.tur);
  if (red !== null) throw dogrulama(red, 'id');
  const kart = await kartAnahtari(db, no);
  const oneriler = kart?.resimNo ? await sorgular.resimNoyaUyanBelgeler(db, kart.resimNo, 'malzemeler', no) : [];
  if (!oneriler.some((o) => o.id === id)) throw bulunamadi(ILETILER.malzemeyeBagliDegil);
  etkinOlmali(b);
  await surumuIlerlet(db, id, surum);
  await baglamaKapisi(db, kullanici, id, b.tur, no, emirsizOnay);
  await bagYaz(db, kullanici, id, 'malzemeler', no);
  return malzemeBelgeleri(db, no);
}

export async function malzemeOnizlemesiYaz(
  db: Db, kullanici: Kullanici, no: number, id: number, revizyonId: number, g: OnizlemeGovdesi, denetimEki: DenetimEki,
): Promise<MalzemeBelgeleriCevabi> {
  await malzemeBelgesiOlmali(db, no, id);
  await onizlemeYaz(db, kullanici, id, revizyonId, g, denetimEki);
  return malzemeBelgeleri(db, no);
}

/* ---------------- Küçük resim (listeler) ---------------- */

function kayitBelgeleri(adaylar: readonly sorgular.KucukResimAdayi[]): Map<number, AdayBelge[]> {
  const kayitlar = new Map<number, Map<number, AdayBelge>>();
  for (const a of adaylar) {
    const belgeler = kayitlar.get(a.hedefId) ?? new Map<number, AdayBelge>();
    const b = belgeler.get(a.belgeId) ?? { belgeId: a.belgeId, tur: a.tur, resimNo: a.resimNo, kapak: a.kapak, eklendi: a.eklendi, revizyonlar: [] };
    belgeler.set(a.belgeId, { ...b, revizyonlar: [...b.revizyonlar, { id: a.revizyonId, durum: a.durum, sira: a.sira, antetRev: a.antetRev, kareSayisi: a.kareSayisi }] });
    kayitlar.set(a.hedefId, belgeler);
  }
  return new Map([...kayitlar].map(([hedefId, belgeler]) => [hedefId, [...belgeler.values()]]));
}

// Kayıt başına küçük resim, tek sorguda (CZ-20). Malzemede kartın teknik resim numarası ve revizyonu karşılaştırılır; öbür
// kayıtlarda karşılaştırma yoktur. Resmi olmayan kayıt haritada yer almaz.
export async function kayitlarinKucukResimleri(db: Db, hedefModul: BagModulu, hedefIdler: readonly number[]): Promise<Map<number, KucukResim>> {
  const sonuc = new Map<number, KucukResim>();
  if (hedefIdler.length === 0) return sonuc;
  const adaylar = await sorgular.kucukResimAdaylari(db, hedefModul, hedefIdler);
  const kartlar = hedefModul === 'malzemeler' ? await malzemeResimAnahtarlari(db, [...new Set(adaylar.map((a) => a.hedefId))]) : new Map<number, KartAnahtari>();
  const kod: (belgeId: number, sira: number | null) => string | null = hedefModul === 'malzemeler' ? () => null : await revizyonKodcusu(db, adaylar.map((a) => a.belgeId));
  for (const [hedefId, belgeler] of kayitBelgeleri(adaylar)) {
    const s = kucukResimSec(belgeler, kartlar.get(hedefId) ?? null);
    if (s === null) continue;
    // Malzemede kod o kartın revizyonuna düşer; öbür kayıtlarda belgenin bağlı kartlarına.
    const durum = s.taslak ? 'taslak' : adaylar.find((a) => a.revizyonId === s.revizyonId)?.durum ?? 'eski';
    const revKodu = hedefModul === 'malzemeler' ? revizyonKodu(s.antetRev, kartlar.get(hedefId)?.revizyon, durum) : kod(s.belgeId, s.sira);
    sonuc.set(hedefId, { hedefId, belgeId: s.belgeId, revizyonId: s.revizyonId, harf: revizyonHarfi(s.sira), antetRev: s.antetRev, revKodu, kareSayisi: s.kareSayisi, revUyumu: s.revUyumu, taslak: s.taslak });
  }
  return sonuc;
}

// 3755, 4945: malzeme kartının parça çizimi (parcaCizimiSec) ve o belgenin yayına girmiş revizyonları, en yenisi önde. Önizlemenin olup
// olmaması sonucu değiştirmez. Kod ekrandakiyle aynıdır (antet, yoksa yalnız yayındakinde kartın revizyonu; 4013). Yayında çizimi olmayan
// kart haritada yoktur. Yetki denetlemez.
export interface ParcaCizimRevizyonu { revizyonId: number; sira: number; durum: 'yayinda' | 'eski'; revKodu: string | null; yayinlandi: string }
export interface ParcaCizimi { belgeId: number; ad: string; revizyonlar: ParcaCizimRevizyonu[] }
const cizimRevizyonu = (x: sorgular.CizimRevizyonuSatiri, kartRev: string | null | undefined): ParcaCizimRevizyonu =>
  ({ revizyonId: x.revizyonId, sira: x.sira, durum: x.durum, revKodu: revizyonKodu(x.antetRev, kartRev, x.durum), yayinlandi: x.yayinlandi });

export async function malzemelerinParcaCizimleri(db: Db, nolar: readonly number[]): Promise<Map<number, ParcaCizimi>> {
  const sonuc = new Map<number, ParcaCizimi>();
  if (nolar.length === 0) return sonuc;
  const kayitlar = kayitBelgeleri(await sorgular.kucukResimAdaylari(db, 'malzemeler', nolar));
  const kartlar = await malzemeResimAnahtarlari(db, [...kayitlar.keys()]);
  const secilen = [...kayitlar].flatMap(([no, belgeler]) => {
    const belgeId = parcaCizimiSec(belgeler, kartlar.get(no) ?? null);
    return belgeId === null ? [] : [{ no, belgeId }];
  });
  if (secilen.length === 0) return sonuc;
  const satirlar = await sorgular.yayinlanmisRevizyonlar(db, [...new Set(secilen.map((s) => s.belgeId))]);
  for (const { no, belgeId } of secilen) {
    const kendi = satirlar.filter((x) => x.belgeId === belgeId);
    if (kendi.length > 0) sonuc.set(no, { belgeId, ad: kendi[0]?.ad ?? '', revizyonlar: kendi.map((x) => cizimRevizyonu(x, kartlar.get(no)?.revizyon)) });
  }
  return sonuc;
}

// 4945: çizimi bağlı ama hiçbir revizyonu yayına girmemiş kartlar; baskı bunlarda kartın revizyonunu yazar. Hiç çizimi olmayan kart dönmez.
export async function cizimiTaslakKalanlar(db: Db, nolar: readonly number[]): Promise<Set<number>> {
  if (nolar.length === 0) return new Set();
  const kayitlar = kayitBelgeleri(await sorgular.kucukResimAdaylari(db, 'malzemeler', nolar));
  return new Set([...kayitlar].filter(([, b]) => parcaCizimiSec(b, null) === null && b.some((x) => CIZIM_TURLERI.includes(x.tur))).map(([no]) => no));
}

// 4945: karta bağlı belirli bir belgenin revizyonları; emir, bugün seçilen çizimden başka bir belgeye sabitlenmiş olabilir. Belge karttan
// kaldırıldı ya da arşivlendiyse boş.
export async function malzemeBelgesininRevizyonlari(db: Db, no: number, belgeId: number): Promise<ParcaCizimRevizyonu[]> {
  if (!(await sorgular.kucukResimAdaylari(db, 'malzemeler', [no])).some((a) => a.belgeId === belgeId)) return [];
  const kart = (await malzemeResimAnahtarlari(db, [no])).get(no);
  return (await sorgular.yayinlanmisRevizyonlar(db, [belgeId])).map((x) => cizimRevizyonu(x, kart?.revizyon));
}

// 3908: malzemeye bağlı teknik resimlerin bütün revizyonları (taslak dahil): ECO yeni revizyonu yayından önce seçer, yayın ECO
// kapısından geçer. Birden çok teknik resim belgesi varsa etikette belge adı da yazar. Teknik resmi olmayan kartta boş. Yetki denetlemez.
export interface TeknikResimRevizyonu { belgeId: number; revizyonId: number; durum: 'taslak' | 'yayinda' | 'eski'; etiket: string }
export async function malzemeninTeknikResimleri(db: Db, malzemeId: number): Promise<TeknikResimRevizyonu[]> {
  const satirlar = await sorgular.malzemeninTeknikResimRevizyonlari(db, malzemeId);
  const kart = (await malzemeResimAnahtarlari(db, [malzemeId])).get(malzemeId);
  const cokBelge = new Set(satirlar.map((x) => x.belgeId)).size > 1;
  return satirlar.map((x) => {
    const kod = x.durum === 'taslak' ? `Taslak ${revizyonHarfi(x.sira)}` : `Rev ${revizyonKodu(x.antetRev, kart?.revizyon, x.durum) ?? revizyonHarfi(x.sira)}`;
    return { belgeId: x.belgeId, revizyonId: x.revizyonId, durum: x.durum, etiket: cokBelge ? `${x.ad}: ${kod}` : kod };
  });
}

// 3998-5: malzemeye bağlı 3B modellerin (STEP/STL/IGES) bütün revizyonları, taslak dahil; Değişiklik Yönetimi konfigürasyonda gösterir
// ve kilitler. Parçada birden çok model olabildiği için belge kimliği ve adı ayrı gelir; etiket yalnız revizyon kodudur. Kod antetten;
// antet yoksa kartın revizyonu yalnız yayındaki revizyona yazılır (revizyonKodu, 4013), öbürleri sıradan harf.
// Modeli olmayan kartta boş. Yetki denetlemez.
export interface ModelRevizyonu {
  belgeId: number; ad: string; revizyonId: number; durum: 'taslak' | 'yayinda' | 'eski'; dosyaTuru: DosyaTuru; etiket: string;
}
export async function malzemeninModelRevizyonlari(db: Db, malzemeId: number): Promise<ModelRevizyonu[]> {
  const satirlar = await sorgular.malzemeninBelgeRevizyonlari(db, malzemeId, '3b-model');
  if (satirlar.length === 0) return [];
  const kartRev = (await malzemeResimAnahtarlari(db, [malzemeId])).get(malzemeId)?.revizyon;
  return satirlar.map((x) => {
    const kod = revizyonKodu(x.antetRev, kartRev, x.durum) ?? revizyonHarfi(x.sira);
    return { belgeId: x.belgeId, ad: x.ad, revizyonId: x.revizyonId, durum: x.durum, dosyaTuru: x.dosyaTuru, etiket: x.durum === 'taslak' ? `Taslak ${kod}` : `Rev ${kod}` };
  });
}

// 5316: malzemeye bağlı etkin belgelerin verilen dosya türlerindeki, bu kişinin indirebildiği ve eskimemiş revizyonları; kapak belgesi ve yeni revizyon
// önde. Türü belgeden değil dosyadan seçer: model, "3B model" dışındaki belgede de olabilir. Kapsamı (hangi malzeme) çağıran denetler.
export interface GorunurRevizyon { belgeId: number; belgeAdi: string; revizyonId: number; harf: string; revKodu: string | null; durum: 'taslak' | 'yayinda'; dosyaTuru: DosyaTuru }
export async function malzemeninGorunurRevizyonlari(db: Db, kullanici: Kullanici, no: number, turler: readonly DosyaTuru[]): Promise<GorunurRevizyon[]> {
  const { belgeler } = await malzemeBelgeleri(db, no);
  return [...belgeler].sort((a, b) => Number(b.kapak) - Number(a.kapak)).flatMap((b) => [...b.revizyonlar].sort((x, y) => y.sira - x.sira).flatMap((r) =>
    (r.durum === 'eski' || !turler.includes(r.dosyaTuru) || indirmeReddi(r.durum, taslagiGorur(kullanici)) !== null ? [] : [{
      belgeId: b.id, belgeAdi: b.ad, revizyonId: r.id, harf: r.harf, revKodu: r.revKodu ?? null, durum: r.durum, dosyaTuru: r.dosyaTuru,
    }])));
}
export async function malzemeninGorunurDosyasi(
  db: Db, kullanici: Kullanici, no: number, turler: readonly DosyaTuru[], belgeId: number, revizyonId: number,
): Promise<IkiliCevap> {
  const gorunur = await malzemeninGorunurRevizyonlari(db, kullanici, no, turler);
  if (!gorunur.some((r) => r.belgeId === belgeId && r.revizyonId === revizyonId)) throw bulunamadi('Revizyon bulunamadı.');
  return revizyonDosyasi(db, belgeId, revizyonId);
}

export async function kucukResimKaresi(db: Db, revizyonId: number, kare: number): Promise<IkiliCevap> {
  const k = await sorgular.kucukResimKaresi(db, revizyonId, kare);
  const akis = k === null ? null : await dosyaTutamak.dosyaAkisi(db, onizlemeKaydi(k.belgeId, revizyonId), k.ozet);
  if (akis === null) throw bulunamadi('Küçük resim bulunamadı.');
  return akis;
}

/* ---------------- Başka modüllere (disari.ts) ---------------- */

export interface BagliBelge {
  id: number;
  ad: string;
  tur: BelgeTuru;
  // Yayındaki revizyon yoksa (yalnız taslak) null.
  revizyonId: number | null;
  // Merkezin iç sırası; ekranda gösterilmez (2138-2). Gösterilen revKodu'dur: antet, yoksa bağlı malzeme kartının revizyonu, yoksa null.
  harf: string | null;
  revKodu: string | null;
  dosyaTuru: BagliDosya['tur'] | null;
  // Yayındaki dosyanın özeti: kullanan modül kendi kopyasının ya da hizalamasının eskidiğini bununla anlar.
  ozet: string | null;
}

const bagliBelge = (s: sorgular.BagliBelgeSatiri, kod: (belgeId: number, sira: number | null) => string | null): BagliBelge => ({
  id: s.id, ad: s.ad, tur: s.tur, revizyonId: s.yayindakiRevizyonId,
  harf: s.yayindakiSira === null ? null : revizyonHarfi(s.yayindakiSira), revKodu: kod(s.id, s.yayindakiSira), dosyaTuru: s.dosyaTuru, ozet: s.ozet,
});

export async function kaydaBagliBelgeler(db: Db, hedefModul: BagModulu, hedefId: number): Promise<BagliBelge[]> {
  const satirlar = await sorgular.bagliBelgeler(db, hedefModul, hedefId);
  const kod = await revizyonKodcusu(db, satirlar.map((s) => s.id));
  return satirlar.map((s) => bagliBelge(s, kod));
}

// Liste ekranı (ör. fabrika yerleşimi) kayıt başına sorgu atmasın diye. Bağı olmayan kayıt haritada yoktur.
export async function kayitlaraBagliBelgeler(db: Db, hedefModul: BagModulu, hedefIdler: readonly number[]): Promise<Map<number, BagliBelge[]>> {
  const sonuc = new Map<number, BagliBelge[]>();
  if (hedefIdler.length === 0) return sonuc;
  const satirlar = await sorgular.bagliBelgelerToplu(db, hedefModul, hedefIdler);
  const kod = await revizyonKodcusu(db, satirlar.map((s) => s.id));
  for (const s of satirlar) {
    const liste = sonuc.get(s.hedefId) ?? [];
    liste.push(bagliBelge(s, kod));
    sonuc.set(s.hedefId, liste);
  }
  return sonuc;
}

// Bağlayan modül kendi komutunda çağırır; belge sürümü ilerler (beklenen sürüm sorulmaz: çağıranın kaydı değişiyor).
export async function kaydaBagla(db: Db, kullanici: Kullanici, belgeId: number, hedefModul: BagModulu, hedefId: number): Promise<void> {
  const b = await kilitliBelge(db, belgeId);
  etkinOlmali(b);
  await surumuIlerlet(db, belgeId, b.surum);
  await bagYaz(db, kullanici, belgeId, hedefModul, hedefId);
}

// CZ-13: başka modülün kaydına ait sertifika ya da rapor (ör. mal kabulde parti sertifikası): belge açılır, ilk revizyon yayınlanır
// ve kayda bağlanır. `belge-merkezi.yaz` ve `belge-merkezi.yayinla` sorulmaz; yetkiyi çağıran modülün ucu denetler, belge yalnız o
// kayıttan görünür. Dosyayı içeriği yükleyen kişi bağlar (CZ-04), tür belge türüne uyar (CZ-03).
export type KayitBelgesiTuru = Extract<BelgeTuru, 'sertifika' | 'rapor' | 'irsaliye'>;
export async function belgeAcVeBagla(
  db: Db, kullanici: Kullanici, g: { ad: string; tur: KayitBelgesiTuru; ozet: string; dosyaAdi: string },
  hedefModul: BagModulu, hedefId: number, denetimEki: DenetimEki,
): Promise<number> {
  const id = await sorgular.belgeEkle(db, { ad: g.ad.trim(), tur: g.tur, aciklama: null, resimNo: null, kisiId: kullanici.id });
  const revizyonId = await revizyonYaz(db, kullanici, { id, tur: g.tur }, g, denetimEki);
  await kisitKorumali(BELGE_ISLETILERI, () => sorgular.revizyonYayinla(db, id, revizyonId, kullanici.id));
  await bagYaz(db, kullanici, id, hedefModul, hedefId);
  return id;
}

export async function kayittanKaldir(db: Db, belgeId: number, hedefModul: BagModulu, hedefId: number): Promise<boolean> {
  const b = await sorgular.belgeKilitle(db, belgeId);
  if (b === null) return false;
  const silindi = await sorgular.bagSil(db, belgeId, hedefModul, hedefId);
  if (silindi) await surumuIlerlet(db, belgeId, b.surum);
  return silindi;
}

// Bağı kaldırır ve belgeyi arşive alır (3062 a: kaldırılan irsaliye merkezde arşivde saklanır; yayınlanmış dosya silinmez, ADR 0026 m.3).
// Belge o kayda bağlı değilse false. Kaydın kendisi değişmez; iz, çağıranın denetim ekindedir.
export async function kayittanKaldirVeArsivle(db: Db, belgeId: number, hedefModul: BagModulu, hedefId: number): Promise<{ ad: string; ozet: string | null } | null> {
  const b = await sorgular.belgeKilitle(db, belgeId);
  if (b === null) return null;
  const bagli = (await sorgular.bagliBelgeler(db, hedefModul, hedefId)).find((s) => s.id === belgeId);
  if (bagli === undefined || !(await sorgular.bagSil(db, belgeId, hedefModul, hedefId))) return null;
  await surumluGuncelle({ guncelle: () => sorgular.belgeAktifligi(db, belgeId, b.surum, false), varMi: () => sorgular.belgeVarMi(db, belgeId) });
  return { ad: bagli.ad, ozet: bagli.ozet };
}

// Bağlayan modülün okuma ucu için: belge o kayda bağlı değilse null (modül başka kaydın belgesini kendi ucundan veremez).
export async function kayittakiBelgeDosyasi(db: Db, hedefModul: BagModulu, hedefId: number, belgeId: number): Promise<IkiliCevap | null> {
  const bagli = (await sorgular.bagliBelgeler(db, hedefModul, hedefId)).find((s) => s.id === belgeId);
  if (bagli === undefined || bagli.yayindakiRevizyonId === null) return null;
  return revizyonDosyasi(db, belgeId, bagli.yayindakiRevizyonId);
}

export interface YayindakiBelge {
  id: number;
  ad: string;
  tur: BelgeTuru;
  revizyonId: number;
  // Merkezin iç sırası; ekranda gösterilmez (2138-2), gösterilen revKodu'dur.
  harf: string;
  revKodu: string | null;
  dosyaTuru: BagliDosya['tur'];
  ozet: string;
}

// Kayıt başına bağlı ve yayında olan belgeler (ör. Kalite Merkezi resim listesi: malzeme kartına bağlı PDF ve 3B modeller, 1306).
// Bağı olmayan kayıt haritada yoktur. Okuma yetkisi ve kapsam çağıran modülün ucundadır.
// Kapak bağın özelliğidir (kayıt başına seçilmiş belge); okuyan modül birden çok belge arasından seçerken kullanır.
export interface BagliYayindakiBelge extends YayindakiBelge { kapak: boolean }

export async function kayitlaraBagliYayindakiBelgeler(
  db: Db, hedefModul: BagModulu, dosyaTurleri: readonly BagliDosya['tur'][],
): Promise<Map<number, BagliYayindakiBelge[]>> {
  const sonuc = new Map<number, BagliYayindakiBelge[]>();
  const satirlar = await sorgular.bagliYayindakiBelgeler(db, hedefModul, dosyaTurleri);
  const kod = await revizyonKodcusu(db, satirlar.map((b) => b.id));
  for (const b of satirlar) {
    const liste = sonuc.get(b.hedefId) ?? [];
    liste.push({ id: b.id, ad: b.ad, tur: b.tur, revizyonId: b.yayindakiRevizyonId, harf: revizyonHarfi(b.yayindakiSira), revKodu: kod(b.id, b.yayindakiSira), dosyaTuru: b.dosyaTuru, ozet: b.ozet, kapak: b.kapak });
    sonuc.set(b.hedefId, liste);
  }
  return sonuc;
}

// 1885 b: yayında olmayan revizyonu yalnız yazan ve yayıncı görür; başka modül taslak gösterirken aynı kuralı buradan alır.
export const taslagiGorur = (kullanici: Kullanici): boolean =>
  islemVarMi(kullanici, 'belge-merkezi.yaz') || islemVarMi(kullanici, 'belge-merkezi.yayinla');

export interface BagliTaslakBelge {
  id: number;
  ad: string;
  tur: BelgeTuru;
  revizyonId: number;
  harf: string;
  revKodu: string | null;
  dosyaTuru: BagliDosya['tur'];
}

// Kayıt başına bağlı, hiç yayınlanmamış belgelerin son taslağı. Kimin görebileceğini çağıran `taslagiGorur` ile denetler.
export async function kayitlaraBagliTaslakBelgeler(
  db: Db, hedefModul: BagModulu, dosyaTurleri: readonly BagliDosya['tur'][],
): Promise<Map<number, BagliTaslakBelge[]>> {
  const sonuc = new Map<number, BagliTaslakBelge[]>();
  const satirlar = await sorgular.bagliTaslakBelgeler(db, hedefModul, dosyaTurleri);
  const kod = await revizyonKodcusu(db, satirlar.map((b) => b.id));
  for (const b of satirlar) {
    const liste = sonuc.get(b.hedefId) ?? [];
    liste.push({ id: b.id, ad: b.ad, tur: b.tur, revizyonId: b.taslakRevizyonId, harf: revizyonHarfi(b.taslakSira), revKodu: kod(b.id, b.taslakSira), dosyaTuru: b.dosyaTuru });
    sonuc.set(b.hedefId, liste);
  }
  return sonuc;
}

const SECICI_SINIRI = 200;

// Başka modülün seçicisi için (Arkon, atölye): yayındaki belgeler. Okuma yetkisi çağıran modülün ucundadır.
export async function yayindakiBelgeler(db: Db, s: { tur?: BelgeTuru; ara?: string; sinir?: number } = {}): Promise<YayindakiBelge[]> {
  const ara = s.ara?.trim() ? s.ara.trim() : null;
  const sinir = Math.min(Math.max(1, s.sinir ?? SECICI_SINIRI), SECICI_SINIRI);
  const satirlar = await sorgular.yayindakiBelgeler(db, { tur: s.tur ?? null, ara, sinir });
  const kod = await revizyonKodcusu(db, satirlar.map((b) => b.id));
  return satirlar.map((b) => ({
    id: b.id, ad: b.ad, tur: b.tur, revizyonId: b.yayindakiRevizyonId, harf: revizyonHarfi(b.yayindakiSira), revKodu: kod(b.id, b.yayindakiSira), dosyaTuru: b.dosyaTuru, ozet: b.ozet,
  }));
}

// Seçilen belgenin yayındaki dosyası; belge yoksa, arşivdeyse ya da yalnız taslaksa null (hata değil). İçerik akış olarak verilir:
// büyük dosya belleğe alınmaz; çağıran kendi ikili ucundan `dosya`yı döndürür ya da akışı okuyup kendi deposuna yazar.
export interface YayindakiBelgeDosyasi {
  ad: string;
  tur: BelgeTuru;
  ozet: string;
  dosyaTuru: BagliDosya['tur'];
  dosya: IkiliCevap;
}

export async function yayindakiBelgeDosyasi(db: Db, belgeId: number): Promise<YayindakiBelgeDosyasi | null> {
  const b = await sorgular.belge(db, belgeId);
  if (b === null || !b.aktif) return null;
  const r = await sorgular.yayindakiRevizyon(db, belgeId);
  if (r === null) return null;
  return { ad: b.ad, tur: b.tur, ozet: r.ozet, dosyaTuru: r.dosyaTuru, dosya: await revizyonDosyasi(db, belgeId, r.id) };
}

// Birçok belgenin yayındaki dosya özeti, dosya açılmadan; belge yoksa, arşivdeyse ya da yalnız taslaksa haritada yoktur.
export async function yayindakiOzetler(db: Db, belgeIdleri: readonly number[]): Promise<Map<number, string>> {
  const tekil = [...new Set(belgeIdleri)];
  return new Map(tekil.length === 0 ? [] : (await sorgular.yayindakiOzetler(db, tekil)).map((x) => [x.belgeId, x.ozet]));
}

// Özet, etkin bir belgenin yayındaki dosyası mı; arşivdeki belge ve taslak ya da eski revizyon false. Yetki denetlemez: çağıran,
// kişinin merkezden alma hakkını kendi ucunda denetler.
export function yayindaOzetMi(db: Db, ozet: string): Promise<boolean> {
  return sorgular.yayindaOzetMi(db, ozet);
}

// Başka modülün aldığı revizyon (belge kimliği ve özetle): belge sonradan yeni revizyona geçse de alınan revizyonun dosyası verilir
// (Kalite Merkezi balonları o resmin üstündedir, 597 a). Kural yayındaki dosyayla aynıdır: arşivdeki belge ve taslak revizyon null.
// Okuma yetkisi ve veri kapsamı çağıranın ucundadır.
export async function alinanRevizyonDosyasi(db: Db, belgeId: number, ozet: string): Promise<YayindakiBelgeDosyasi | null> {
  const b = await sorgular.belge(db, belgeId);
  if (b === null || !b.aktif) return null;
  const r = await sorgular.yayinlanmisRevizyonOzetle(db, belgeId, ozet);
  if (r === null) return null;
  return { ad: b.ad, tur: b.tur, ozet: r.ozet, dosyaTuru: r.dosyaTuru, dosya: await revizyonDosyasi(db, belgeId, r.id) };
}

export interface YayindakiOnizleme {
  belgeId: number;
  revizyonId: number;
  // Üretilmiş karelerin sırası (0'dan); çoğunlukla 0..n-1 ama çağıran bunu varsaymaz.
  kareler: number[];
}

// Saat gibi gösteren modüller için: kayda bağlı 3B model belgelerinden, yayındaki revizyonunun karesi olan İLKİ (bağın eklenme sırası,
// eşitse belge kimliği). Okuma yetkisi ve veri kapsamı çağıran modülün ucundadır.
export async function yayindakiOnizleme(db: Db, hedef: { hedefModul: BagModulu; hedefId: number }): Promise<YayindakiOnizleme | null> {
  return sorgular.kayitOnizlemesi(db, hedef.hedefModul, hedef.hedefId);
}

// Revizyon o kayda bağlı belgenin yayındaki revizyonu değilse ya da kare yoksa null: başka kaydın karesi bu yoldan okunamaz.
export async function yayindakiOnizlemeKaresi(
  db: Db, hedef: { hedefModul: BagModulu; hedefId: number }, revizyonId: number, kare: number,
): Promise<IkiliCevap | null> {
  const k = await sorgular.yayindakiOnizlemeKaresi(db, hedef.hedefModul, hedef.hedefId, revizyonId, kare);
  if (k === null) return null;
  return dosyaTutamak.dosyaAkisi(db, onizlemeKaydi(k.belgeId, revizyonId), k.ozet);
}

// Arama satırının ikinci satırı; ekrandaki tür adlarıyla aynı (istemci/src/moduller/belge-merkezi/gosterim.ts).
const ARAMA_TUR_ADI: Record<BelgeTuru, string> = {
  'teknik-resim': 'Teknik resim', '3b-model': '3B model', fotograf: 'Fotoğraf', makine: 'Makine dokümanı',
  sertifika: 'Sertifika', irsaliye: 'İrsaliye', rapor: 'Rapor', kroki: 'Kroki', diger: 'Diğer',
};

// Üst çubuktaki genel aramanın çizim kaynağı (kart 1240): yalnız yayında revizyonu olan etkin belge; arşiv ve yalnız taslak
// bulunmaz (seçicinin kuralı). Okuma yetkisini çekirdek arama ucu kaynağın `yetki` listesiyle denetler (disari.ts).
export async function cizimAra(db: Db, istek: KayitAramaIstegi): Promise<KayitAramaSonucu[]> {
  const satirlar = await sorgular.aramaSatirlari(db, { sade: istek.sade, icinde: istek.icindeDeseni, bas: istek.basDeseni, sinir: istek.sinir });
  const kod = await revizyonKodcusu(db, satirlar.map((b) => b.id));
  return satirlar.map((b) => {
    const k = kod(b.id, b.yayindakiSira);
    return {
      anahtar: String(b.id),
      baslik: b.resimNo === null ? b.ad : `${b.resimNo} ${b.ad}`,
      aciklama: k === null ? ARAMA_TUR_ADI[b.tur] : `${ARAMA_TUR_ADI[b.tur]} · Rev ${k}`,
      yol: `/cizimler/belge/${b.id}` as const,
    };
  });
}

/* ---------------- 3462 için: malzemenin çizimleri ve türevleri (3468-2) ---------------- */

// Talep ekranı malzemeye bağlı yayındaki çizimleri ve onların türevlerini tek okumada alır. Taslak (yayında revizyonu olmayan)
// belge ve türev, arşivdeki türev listelenmez. guncelMi: orijinalde her zaman true (yayındaki revizyon); türevde kaynağı yayında mı.
// Yetki denetlemez; okuma yetkisi çağıran modülündür.
export interface MalzemeCizimi {
  belgeId: number;
  ad: string;
  tur: BelgeTuru;
  revizyonId: number;
  ozet: string;
  dosyaTuru: BagliDosya['tur'] | null;
  revKodu: string | null;
  guncelMi: boolean;
  kullanim: Kullanim | null;
  kaynakBelgeId: number | null;
}

export async function malzemelerinCizimleri(db: Db, nolar: readonly number[]): Promise<Map<number, MalzemeCizimi[]>> {
  const sonuc = new Map<number, MalzemeCizimi[]>(nolar.map((no) => [no, []]));
  if (nolar.length === 0) return sonuc;
  const bagli = (await sorgular.bagliBelgelerToplu(db, 'malzemeler', nolar)).filter((b) => b.yayindakiRevizyonId !== null);
  const turevSatirlari = (await sorgular.turevler(db, [...new Set(bagli.map((b) => b.id))])).filter((t) => t.aktif && t.yayindakiRevizyonId !== null);
  const kod = await revizyonKodcusu(db, [...bagli.map((b) => b.id), ...turevSatirlari.map((t) => t.id)]);
  for (const b of bagli) {
    const liste = sonuc.get(b.hedefId);
    if (liste === undefined || b.yayindakiRevizyonId === null || b.ozet === null) continue;
    if (liste.some((c) => c.belgeId === b.id)) continue;
    liste.push({
      belgeId: b.id, ad: b.ad, tur: b.tur, revizyonId: b.yayindakiRevizyonId, ozet: b.ozet, dosyaTuru: b.dosyaTuru, revKodu: kod(b.id, b.yayindakiSira), guncelMi: true,
      kullanim: null, kaynakBelgeId: null,
    });
    for (const t of turevSatirlari.filter((x) => x.kaynakBelgeId === b.id)) {
      if (t.yayindakiRevizyonId === null || t.ozet === null || liste.some((c) => c.belgeId === t.id)) continue;
      liste.push({
        belgeId: t.id, ad: t.ad, tur: b.tur, revizyonId: t.yayindakiRevizyonId, ozet: t.ozet, dosyaTuru: t.dosyaTuru, revKodu: kod(t.id, t.yayindakiSira),
        guncelMi: !kaynakEskiMi(t.kaynakDurumu), kullanim: t.kullanim, kaynakBelgeId: b.id,
      });
    }
  }
  return sonuc;
}

/* ---------------- 3571: başka modülün seçicisi, kişinin okuma yetkisiyle ---------------- */

// Okuyucu yalnız yayındaki revizyonu indirir (1885 b); seçici yazan kişide de yalnız yayındakini verir: siparişe taslak ya da eski
// revizyon gitmesin (Risk K2). Yetkisiz kişiye null ya da boş döner; çağıran 404 verir.
export interface SecilenCizim {
  belgeId: number;
  revizyonId: number;
  ad: string;
  ozet: string;
  dosyaTuru: BagliDosya['tur'];
  revKodu: string | null;
}

// Arama yazılmadan liste dönmez: seçici önce önerileri gösterir, 200 satırlık liste her açılışta okunmaz.
export async function kisininSecebildigiCizimler(db: Db, k: Kullanici, ara: string | null): Promise<YayindakiBelge[] | null> {
  if (!cizimOkurMu(k.islemler)) return null;
  return ara === null || ara.trim() === '' ? [] : yayindakiBelgeler(db, { ara });
}

export async function kisininMalzemeCizimleri(db: Db, k: Kullanici, nolar: readonly number[]): Promise<Map<number, MalzemeCizimi[]>> {
  if (!cizimOkurMu(k.islemler)) return new Map();
  return malzemelerinCizimleri(db, nolar);
}

export async function kisininYayindakiCizimi(db: Db, k: Kullanici, belgeId: number, revizyonId: number): Promise<SecilenCizim | null> {
  if (!cizimOkurMu(k.islemler)) return null;
  const c = await bagliBelgeninYayindakiCizimi(db, belgeId);
  return c === null || c.revizyonId !== revizyonId ? null : c;
}

// 3571 (karar a): çağıranın kaydına daha önce bağlanmış belgenin şimdi yayındaki revizyonu. Kişinin okuma işlemi aranmaz; yetki o
// kaydın yetkisidir. Çağıran yalnız kendi kaydında bağlı belge kimliğiyle çağırır (belge listesi ya da arama için kullanılmaz).
export async function bagliBelgeninYayindakiCizimi(db: Db, belgeId: number): Promise<SecilenCizim | null> {
  const b = await sorgular.belge(db, belgeId);
  if (b === null || !b.aktif) return null;
  const r = await sorgular.yayindakiRevizyon(db, belgeId);
  if (r === null) return null;
  const kod = await revizyonKodcusu(db, [belgeId]);
  return { belgeId, revizyonId: r.id, ad: b.ad, ozet: r.ozet, dosyaTuru: r.dosyaTuru, revKodu: kod(belgeId, r.sira) };
}

// Bağlanmış belgelerin şimdi yayındaki revizyonu ("Yeni revizyon var"); yetkisiz kişiye boş, arşivdeki ya da yayını kalkan belge yok.
export async function kisininGuncelRevizyonlari(
  db: Db, k: Kullanici, belgeIdler: readonly number[],
): Promise<Map<number, { revizyonId: number; revKodu: string | null }>> {
  return cizimOkurMu(k.islemler) ? bagliBelgelerinGuncelRevizyonlari(db, belgeIdler) : new Map();
}

// 3571 (karar a): yalnız çağıranın kaydına bağlı belgeler için, kişinin okuma işlemi aranmadan (bagliBelgeninYayindakiCizimi ile aynı sınır).
export async function bagliBelgelerinGuncelRevizyonlari(
  db: Db, belgeIdler: readonly number[],
): Promise<Map<number, { revizyonId: number; revKodu: string | null }>> {
  const sonuc = new Map<number, { revizyonId: number; revKodu: string | null }>();
  if (belgeIdler.length === 0) return sonuc;
  const benzersiz = [...new Set(belgeIdler)];
  const kod = await revizyonKodcusu(db, benzersiz);
  for (const id of benzersiz) {
    const b = await sorgular.belge(db, id);
    const r = b !== null && b.aktif ? await sorgular.yayindakiRevizyon(db, id) : null;
    if (r !== null) sonuc.set(id, { revizyonId: r.id, revKodu: kod(id, r.sira) });
  }
  return sonuc;
}
