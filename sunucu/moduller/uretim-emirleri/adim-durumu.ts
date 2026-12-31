import { kayitNoktasi } from '#cekirdek/db.ts';
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import type { DenetimSecimi, IkiliCevap } from '#cekirdek/uc.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ATLAMA_METNI, kalemKarari } from '#paylasilan/sozlesme/adim-matrisi-kurali.ts';
import { ADIM_STATULERI, ELLE_DEGISMEZ_MADDELER, ELLE_YAZILAN_STATULER } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type {
  AdimDurumuCevabi, AdimMatrisiCevabi, AdimSonDurumGovdesi, EmirElle, EmirStatuCevabi, EmirStatuGovdesi, EmirStatuKaldirGovdesi, AdimStatusu, CalismaDurumu, StatuTopluCevabi, StatuTopluGovdesi, StatuTopluSonucu, AdimDurumuTerminalCevabi, AdimTedariki, ElleStatuGovdesi, HazirlikElleEksikGovdesi, HazirlikMaddesi, HazirlikOnayiGovdesi,
  HazirlikOnayiKaldirGovdesi, HazirlikTopluGovdesi, IzlemeEmri, SonDurum, SonDurumGecmisiCevabi, SonDurumGovdesi,
  OpSablonFarkiGovdesi, OpSablonFarkiKaldirGovdesi, OpSablonFarklariCevabi, ListeEkleGovdesi, ListeKaldirGovdesi, ListeIsaretleGovdesi, ListeKontrolu,
} from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimSatiri, medyaTutamagi } from '../dosya/disari.ts';
import { denemeIsaretliKimlikler } from '../ayarlar/disari.ts';
import { istasyonAdlari, makineGetir, makineler } from '../istasyonlar/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { gorunenIsEmirleri } from './gizli-adim.ts';
import { emirlerinHazirliklari, hazirlik, isEmriHazirliklari, maddeUyarirMi } from './hazirlik.ts';
import { opSablonFarkiKaldir, opSablonFarkiYaz, opSablonFarklari } from './hazirlik-sablonu.ts';
import { OP_MADDE_TEKRARI, maddeAdiVarMi } from './hazirlik-sablonu-kurallari.ts';
import {
  ADIM_DURUMU_OKUMA_ISLEMLERI, emirElleStatuReddi, EMIR_STATU_ESKIDI,
  grupla, ADIM_BITTI_STATU, ADIM_KAPALI_EMIR, ELLE_DEGISMEZ, ELLE_STATU_YOK, ISARETLI_KALDIRILMAZ, acikElleEksikler, elleEksikNedeni, elleEksikReddi, LISTE_ADIM_BITTI, LISTE_DOLU, EMIR_BEKLEMEDE_STATU, EMIR_YOK, GEREKCE_GEREK, HAL_ESKIDI, IS_EMRI_EMIRDE_YOK, LISTE_MADDESI_YOK,
  ONAY_YOK, STATU_ESKIDI, acikElleStatu, acikOnaylar, adimSistemStatusu, calismaDurumu, hazirlikOnayiReddi, kanitMetni, listeEkleReddi, listeIsaretReddi, beklenenAdimlar, oncekiBekleniyor,
  bizdeMuayeneMi, listeKanitiReddi, listeKontrolu, muayeneAdimiMi, sinirDisiMi, beklemeBitisi, terminaleGiderMi, fasonMu,
} from './kurallar.ts';
import type { HazirlikHali, SistemStatusu } from './kurallar.ts';
import * as s from './sorgular.ts';
import { emirBeklemeleri } from './karar-bekleyen.ts';
import { kymTipiId } from './is-emri-servis.ts';
import { emirlerinIlerlemesi, emrinIlerlemesi, hazirligiDuranAdimlar, planBaslangiclari, type HazirligiDuranAdim } from './servis.ts';

// 2893 D2: açık tedarik satın almadan okunur (satın alma bu modülün üstündedir; kablolama bağlar). Bağlı değilse tedarik boştur ve
// malzeme eksiği "malzeme" görünür.
export interface EmirTedarikSatiri {
  uretimEmriId: number | null; isEmriId: number | null; malzemeNo: number | null; asama: 'talep' | 'siparis'; talepId?: string; talepNo: string; siparisNo: string | null; termin: string | null;
}
export type TedarikCozucusu = (db: Db, uretimEmriIdleri: readonly number[], isEmriIdleri: readonly number[]) => Promise<readonly EmirTedarikSatiri[]>;
let tedarikCozucusu: TedarikCozucusu | null = null;
export function tedarikCozucusuKaydet(c: TedarikCozucusu | null): TedarikCozucusu | null {
  const onceki = tedarikCozucusu;
  tedarikCozucusu = c;
  return onceki;
}
// 4711: emrin üretim lotlarının malzeme kartı; basımı Etiket Merkezi bilir (bu modülün üstündedir; kablolama bağlar). basilacak null: basıldı.
export interface EmirMalzemeKartiSatiri { uretimEmriId: number; lotNo: string; basilacak: { tur: 'malzeme-karti' | 'teslim'; id: number } | null }
export type MalzemeKartiCozucusu = (db: Db, uretimEmriIdleri: readonly number[]) => Promise<readonly EmirMalzemeKartiSatiri[]>;
let malzemeKartiCozucusu: MalzemeKartiCozucusu | null = null;
export function malzemeKartiCozucusuKaydet(c: MalzemeKartiCozucusu | null): MalzemeKartiCozucusu | null {
  const onceki = malzemeKartiCozucusu;
  malzemeKartiCozucusu = c;
  return onceki;
}
// 5363: iş emri terminalde mi; terminalin kapısını Arkon bilir (bu modülün üstündedir; kablolama bağlar). Bağlı değilse alan yazılmaz.
export type TerminalHalleriCozucusu = (db: Db, isEmriIdleri: readonly number[]) => Promise<ReadonlyMap<number, boolean>>;
let terminalHalleriCozucusu: TerminalHalleriCozucusu | null = null;
export function terminalHalleriCozucusuKaydet(c: TerminalHalleriCozucusu | null): TerminalHalleriCozucusu | null {
  const onceki = terminalHalleriCozucusu;
  terminalHalleriCozucusu = c;
  return onceki;
}
// 3576: iptal penceresinin uyarısı. Emre (ya da fason iş emrine) bağlı açık, siparişe dönmemiş talepler; bağlı değilse boş.
export async function acikTalepler(db: Db, emirIdleri: readonly number[], isEmriIdleri: readonly number[]): Promise<{ id: string | null; no: string }[]> {
  if (tedarikCozucusu === null || (emirIdleri.length === 0 && isEmriIdleri.length === 0)) return [];
  const emirler = new Set(emirIdleri);
  const isEmirleri = new Set(isEmriIdleri);
  const satirlar = await tedarikCozucusu(db, emirIdleri, isEmriIdleri);
  const talepler = new Map<string, string | null>();
  for (const r of satirlar) {
    if (r.asama === 'talep' && ((r.uretimEmriId !== null && emirler.has(r.uretimEmriId)) || (r.isEmriId !== null && isEmirleri.has(r.isEmriId)))) talepler.set(r.talepNo, r.talepId ?? null);
  }
  return [...talepler].map(([no, id]) => ({ id, no })).sort((x, y) => x.no.localeCompare(y.no));
}
// Hammadde talebi adımın girdisine (emir bağı + malzeme no) eşlenir; emre bağlanmamış ya da katalogsuz kalem eşlenmez. Fason satırı iş emrine.
// 4391: partide üst kayıt atalarına (dağıtımdan önce) bağlanmış talep ve sipariş de okunur: hammadde atanın emir bağıyla, fason atanın aynı
// OP numaralı adımıyla eşlenir. Yalnız görünümdür; veri yeniden yazılmaz, kilit ve iptal uyarısı (acikTalepler) atayı okumaz (Risk k4).
async function adimTedarikleri(db: Db, emirAdimlari: ReadonlyMap<number, readonly s.IsEmriSatiri[]>): Promise<Map<number, AdimTedariki[]>> {
  const adimlar = [...emirAdimlari.values()].flat();
  const sonuc = new Map<number, AdimTedariki[]>(adimlar.map((i) => [i.id, []]));
  if (tedarikCozucusu === null || adimlar.length === 0) return sonuc;
  const emirIdleri = [...emirAdimlari.keys()];
  const atalar = grupla(await s.ustKayitAtalariGetir(db, emirIdleri), (r) => r.emirId);
  const ataIdleri = [...new Set([...atalar.values()].flat().map((r) => r.ataId))];
  const ataAdimlari = grupla(ataIdleri.length === 0 ? [] : await s.isEmirleriGetir(db, ataIdleri), (a) => a.uretimEmriId);
  const kapsam = new Map([...emirAdimlari].map(([emirId, l]) => {
    const ataAdim = (atalar.get(emirId) ?? []).flatMap((r) => ataAdimlari.get(r.ataId) ?? []);
    return [emirId, {
      emirler: [emirId, ...(atalar.get(emirId) ?? []).map((r) => r.ataId)],
      esler: new Map(l.map((i) => [i.id, [i.id, ...ataAdim.filter((a) => a.opNo === i.opNo).map((a) => a.id)]] as const)),
    }] as const;
  }));
  const satirlar = await tedarikCozucusu(db, [...new Set([...emirIdleri, ...ataIdleri])], [...new Set([...kapsam.values()].flatMap((k) => [...k.esler.values()].flat()))]);
  const sirali = satirlar.map((r, sira) => ({ ...r, sira }));
  const fasonSatirlari = grupla(sirali.filter((r) => r.isEmriId !== null), (r) => r.isEmriId);
  const malzemeSatirlari = grupla(sirali.filter((r) => r.isEmriId === null && r.malzemeNo !== null), (r) => r.uretimEmriId);
  const girdiler = grupla(await s.adimGirdileriTopluGetir(db, adimlar.map((i) => i.id)), (g) => g.isEmriId);
  for (const { emirler, esler } of kapsam.values()) {
    for (const [id, es] of esler) {
      const girdi = new Set((girdiler.get(id) ?? []).map((g) => g.malzemeNo));
      // Satın almanın verdiği sıra korunur.
      const eslesen = [
        ...es.flatMap((i) => fasonSatirlari.get(i) ?? []),
        ...emirler.flatMap((e) => malzemeSatirlari.get(e) ?? []).filter((r) => girdi.has(r.malzemeNo!)),
      ].sort((a, b) => a.sira - b.sira);
      sonuc.set(id, eslesen.map((r) => ({ asama: r.asama, fason: r.isEmriId !== null, talepNo: r.talepNo, siparisNo: r.siparisNo, termin: r.termin })));
    }
  }
  return sonuc;
}

// Operasyon tipinin emre gelen şablonu (rota) bu modülün üstündedir; kablolama.ts bağlar. Bağlı değilse şablon yoktur (yazma 409).
// 3494-3 a: Üretim Hazırlık ek maddesi artık emrin listesindedir (elle-madde.ts); ayrı ek madde kaynağı yoktur.
type DenetimEki = (satirlar: readonly DenetimSecimi[]) => void;
export type SablonOzetleyici = (db: Db, tipIdleri: readonly number[]) => Promise<ReadonlyMap<number, { id: number; kod: string; ad: string }>>;
export type SablonaEkleyici = (
  db: Db, kullanici: Kullanici, tipId: number, adim: { baslik: string; kontrol: ListeKontrolu; asama: 'on_hazirlik' | 'hazirlik' }, denetimEki: DenetimEki,
) => Promise<{ id: number; kod: string; surum: number }>;
const kaynak: { sablonOzet: SablonOzetleyici | null; sablonEkle: SablonaEkleyici | null } = { sablonOzet: null, sablonEkle: null };
const kaydedici = <K extends keyof typeof kaynak>(ad: K) => (c: (typeof kaynak)[K]): (typeof kaynak)[K] => {
  const onceki = kaynak[ad];
  kaynak[ad] = c;
  return onceki;
};
export const sablonOzetleyiciKaydet = kaydedici('sablonOzet');
export const sablonaEkleyiciKaydet = kaydedici('sablonEkle');
// Risk K2: şablona ekleme talimat yazma yetkisini de ister; uç yalnız adim-durumu-yaz'ı arar, ikinci yarı burada.
const sablonYazarMi = (k: Kullanici | null): boolean => k !== null && islemVarMi(k, 'rota.talimat-yaz');
export const SABLON_YETKISI = 'Şablona eklemek talimat yazma yetkisi de ister.';
export const SABLON_YOK = 'Bu adımın operasyon tipinin emre gelen şablonu yok.';
export const KALDIRILAMAZ = 'Yalnız elle eklenen madde kaldırılır; rota talimatından gelen madde talimatla değişir.';
// Liste fotoğrafı (Risk K4): yalnız resim, en çok 10 MB; tür içerikten bulunur (dosya modülü). Konum bilgisi istemcide silinir (UYUM-BORCU).
const fotoDeposu = medyaTutamagi('uretim-emirleri');
const FOTO_SINIRI = { turler: ['png', 'jpeg', 'webp'] as const, azamiBayt: 10 * 1024 ** 2 };

// Tabloda statü serbest metindir (liste sonradan değişebilir); listede olmayan eski değer 'diger' okunur.
const ACIK = new Set(['planli', 'basladi']);
const emrinBekletmesi = async (db: Db, emirId: number, durum: string): Promise<string | null> =>
  ACIK.has(durum) ? (await emirBeklemeleri(db, [emirId]))[0]?.ad ?? null : null;
const statuOku = (x: string): AdimStatusu => (ADIM_STATULERI as readonly string[]).includes(x) ? x as AdimStatusu : 'diger';

// Adım Durumu (2893): emrin her iş emri için sistem statüsü, açık elle statü, açık elle onaylar ve geçmiş. Elle statü sistem statüsü
// değişince düşer (yazıldığı andaki sistem statüsüyle saklanır); elle onay hazırlıkta muafiyet gibi sayılır (hazirlik.ts).
// Adımların sistem statüsü: Adım Durumu, matris ve toplu yazım aynı hesabı kullanır (3604); statü tek yerde türer.
interface SistemHesabi {
  isEmirleri: s.IsEmriSatiri[];
  calisma: ReadonlyMap<number, CalismaDurumu | null>;
  haller: Awaited<ReturnType<typeof isEmriHazirliklari>>;
  tedarik: ReadonlyMap<number, AdimTedariki[]>;
  // Kararı bekleyen kalite adımları; terminalden başlamaz.
  kalite: ReadonlySet<number>;
  // Bekleme nedeninin adı; beklemeyen emirde null.
  bekletme: string | null;
  // Terminal hâlleri; çözücü bağlı değilse null.
  terminalde: ReadonlyMap<number, boolean> | null;
  sistem: ReadonlyMap<number, SistemStatusu>;
}
async function sistemHesabi(db: Db, emirId: number, durum: string): Promise<SistemHesabi> {
  return (await sistemHesaplari(db, [{ id: emirId, durum }])).get(emirId)!;
}
// Bütün emirler için tek okuma: sorgu sayısı emir sayısıyla büyümez. İstenen her emir haritadadır.
async function sistemHesaplari(db: Db, emirler: readonly { id: number; durum: string }[]): Promise<Map<number, SistemHesabi>> {
  const idler = emirler.map((e) => e.id);
  const satirlar = grupla(await gorunenIsEmirleri(db, await s.isEmirleriGetir(db, idler), (i) => i.uretimEmriId), (i) => i.uretimEmriId);
  const adimlar = new Map(idler.map((id) => [id, [...(satirlar.get(id) ?? [])].sort((a, b) => a.sira - b.sira)]));
  const calisma = new Map((await s.adimDurumlariGetir(db, idler)).map((a) => [a.id, a.durum === 'calisiyor' && !a.bizdeMuayene ? calismaDurumu(a.sonOlay) : null]));
  const fason = new Map((await s.fasondakiAdetler(db, idler)).map((h) => [h.isEmriId, h.adet]));
  const haller = await emirlerinHazirliklari(db, new Map([...adimlar].map(([id, l]) => [id, l.map((i) => i.id)])));
  const tedarik = await adimTedarikleri(db, adimlar);
  const bekletmeler = new Map((await emirBeklemeleri(db, emirler.filter((e) => ACIK.has(e.durum)).map((e) => e.id))).map((b) => [b.uretimEmriId, b.ad]));
  const kalite = await s.acikKaliteAdimlari(db, idler);
  const terminalde = await terminalHalleriCozucusu?.(db, [...adimlar.values()].flat().map((i) => i.id)) ?? null;
  const hazirlikDuruslari = await hazirligiDuranAdimlar(db, [...adimlar.values()].flat().map((i) => i.id));
  const simdi = Date.now();
  return new Map([...adimlar].map(([id, isEmirleri]) => [id, emrinHesabi(isEmirleri, { calisma, fason, haller, tedarik, kalite, terminalde, bekletme: bekletmeler.get(id) ?? null, hazirlikDuruslari, simdi })]));
}
const elleTemeli = (x: SistemStatusu | undefined): AdimStatusu => x?.elleTemeli ?? x?.statu ?? 'diger';
const onculleri = (i: s.IsEmriSatiri) => ({ sira: i.sira, bagimlilik: i.bagimlilik, oncul: i.onculler?.map((o) => o.id) ?? null });
function emrinHesabi(isEmirleri: s.IsEmriSatiri[], { calisma, fason, haller, tedarik, kalite, terminalde, bekletme, hazirlikDuruslari, simdi }:
Omit<SistemHesabi, 'isEmirleri' | 'sistem'> & { fason: ReadonlyMap<number, number>; hazirlikDuruslari: ReadonlyMap<number, HazirligiDuranAdim>; simdi: number }): SistemHesabi {
  const suren = (i: s.IsEmriSatiri): number | null => {
    const b = i.durum === 'bekliyor' ? beklemeBitisi(isEmirleri, i) : null;
    return b === null || b.an <= simdi ? null : b.an;
  };
  const sistem = new Map(isEmirleri.map((i) => [i.id, adimSistemStatusu({
    durum: bizdeMuayeneMi(i) && i.durum === 'calisiyor' ? 'bekliyor' : i.durum, calisma: calisma.get(i.id) ?? null, fasonda: fasonMu(i) && i.durum !== 'tamam' && i.durum !== 'iptal' && (fason.get(i.id) ?? 0) > 0,
    hal: new Map<HazirlikMaddesi, HazirlikHali>([...(haller.get(i.id) ?? [])].map(([m, h]) => [m, h.hal])),
    oncekiBekleniyor: oncekiBekleniyor(onculleri(i), isEmirleri),
    tedarik: i.durum === 'tamam' || i.durum === 'iptal' ? [] : tedarik.get(i.id) ?? [],
    bekletme, beklemeBitisi: suren(i), kaliteKarari: kalite.has(i.id) || (bizdeMuayeneMi(i) && i.durum === 'calisiyor'),
    gonderilmedi: terminalHali(i, kalite, terminalde).terminal === 'gonderilmedi',
    hazirlikDurusu: hazirlikDuruslari.get(i.id)?.neden ?? null,
  })]));
  return { isEmirleri, calisma, haller, tedarik, kalite, terminalde, bekletme, sistem };
}

// 5363: işin terminaldeki yeri; hazırlık şablonundan bağımsızdır. null: adım terminale gitmez.
function terminalHali(i: s.IsEmriSatiri, kalite: ReadonlySet<number>, terminalde: ReadonlyMap<number, boolean> | null): { terminal?: 'gonderildi' | 'gonderilmedi' | null } {
  if (!terminaleGiderMi(i) || kalite.has(i.id)) return { terminal: null };
  const hal = terminalde?.get(i.id);
  return hal === undefined ? {} : { terminal: hal ? 'gonderildi' : 'gonderilmedi' };
}

export async function adimDurumu(db: Db, emirId: number, kullanici: Kullanici | null = null): Promise<AdimDurumuCevabi> {
  const e = await s.ustEmirBul(db, emirId);
  if (e === null) throw bulunamadi(EMIR_YOK);
  const genel = await hazirlik(db, emirId);
  const { isEmirleri, calisma, haller, tedarik, kalite, terminalde, bekletme, sistem: sistemler } = await sistemHesabi(db, emirId, e.durum);
  const idler = isEmirleri.map((i) => i.id);
  const ilerleme = await emrinIlerlemesi(db, emirId, e.adet);
  const statuDefteri = await s.elleStatuDefteri(db, idler);
  const onayDefteri = await s.hazirlikOnayDefteri(db, idler);
  const uyarir = await maddeUyarirMi(db);
  const atlamalar = await s.talimatAtlamalari(db, idler);
  const liste = await s.listeSatirlari(db, idler);
  const opFarklari = await opSablonFarklari(db, emirId);
  const adimNotlari = new Map((await s.adimSonDurumlari(db, idler)).map((x) => [x.isEmriId, x]));
  const emirNotu = (await s.sonDurumlar(db, [emirId]))[0];
  const emirStatusu = (await s.emirStatuleri(db, [emirId]))[0];
  const sablonlar = kaynak.sablonOzet === null ? new Map<number, { id: number; kod: string; ad: string }>() : await kaynak.sablonOzet(db, isEmirleri.map((i) => i.operasyonTipiId));
  const adlar = await kisiAdlari(db, [...new Set([
    ...[...statuDefteri, ...onayDefteri, ...atlamalar].map((x) => x.kisiId),
    ...[...liste.flatMap((x) => [x.olayKisiId, x.ekleyenId]), ...[...adimNotlari.values()].map((x) => x.kisiId), emirNotu?.kisiId ?? null, emirStatusu?.kisiId ?? null].filter((k): k is number => k !== null),
  ])]);
  const ad = (id: number) => adlar.get(id) ?? null;
  // 4298: rotadaki dış muayene adımı da muayene sayılır (belge yükleme); tip yalnız dış kontrol adımı varsa okunur.
  const kym = isEmirleri.some((i) => i.kontrolDisi) ? await kymTipiId(db) : null;
  return {
    emirId, emirNo: e.emirNo, urun: { kod: e.parcaNo, ad: e.parcaAd }, adet: e.adet, teslim: e.teslim, durum: e.durum,
    rotaYuzde: ilerleme?.rota ?? null, hazirlik: genel,
    yetki: { sablon: sablonYazarMi(kullanici) },
    sonDurum: sonDurumOku(emirNotu, adlar), emirElle: emirElleOku(emirStatusu, adlar, bekletme !== null),
    adimlar: isEmirleri.map((i, sira) => {
      const sistem: SistemStatusu = sistemler.get(i.id) ?? { statu: 'diger', nedenler: [] };
      const statuSatirlari = statuDefteri.filter((x) => x.isEmriId === i.id);
      const onaySatirlari = onayDefteri.filter((x) => x.isEmriId === i.id);
      const elle = acikElleStatu(statuSatirlari, elleTemeli(sistem));
      const eksikler = [...acikElleEksikler(onaySatirlari).values()];
      const adim = ilerleme?.adimlar[sira];
      return {
        isEmriId: i.id, opNo: i.opNo, ad: i.ad, durum: i.durum, calisma: calisma.get(i.id) ?? null, bagimlilik: i.bagimlilik,
        fason: fasonMu(i), muayene: muayeneAdimiMi(i, kym), ...terminalHali(i, kalite, terminalde), hedef: adim?.hedef ?? 0, yapilan: adim?.yapilan ?? 0, yuzde: adim?.yuzde ?? 0, ...(adim?.sonradan === undefined ? {} : { sonradan: adim.sonradan }),
        sistemStatusu: sistem.statu,
        nedenler: [...eksikler.map((x) => elleEksikNedeni(x.madde as HazirlikMaddesi, ad(x.kisiId), uyarir)), ...sistem.nedenler],
        maddeler: [...(haller.get(i.id) ?? [])].map(([madde, h]) => ({ madde, hal: h.hal, ham: h.ham })),
        tedarik: i.durum === 'tamam' ? [] : tedarik.get(i.id) ?? [],
        elle: elle === null || elle.statu === null ? null : { statu: statuOku(elle.statu), not: elle.aciklama, kisiAdi: ad(elle.kisiId), zaman: elle.zaman },
        onaylar: [...acikOnaylar(onaySatirlari).values()].map((o) => ({
          madde: o.madde as HazirlikMaddesi, gerekce: o.gerekce, sistemHali: (o.sistemHali ?? 'bilinmiyor') as HazirlikHali, kisiAdi: ad(o.kisiId), zaman: o.zaman,
        })),
        elleEksikler: eksikler.map((o) => ({
          madde: o.madde as HazirlikMaddesi, gerekce: o.gerekce, sistemHali: (o.sistemHali ?? 'bilinmiyor') as HazirlikHali, kisiAdi: ad(o.kisiId), zaman: o.zaman,
        })),
        gecmis: [
          ...statuSatirlari.map((x) => ({ olay: x.olay === 'yaz' ? 'statu' as const : 'statu-kaldir' as const, deger: x.statu ?? '', not: x.aciklama, kisiAdi: ad(x.kisiId), zaman: x.zaman })),
          ...onaySatirlari.map((x) => ({ olay: x.olay === 'kaldir' ? 'onay-kaldir' as const : x.olay, deger: x.madde, not: x.gerekce, kisiAdi: ad(x.kisiId), zaman: x.zaman })),
          ...atlamalar.filter((x) => x.isEmriId === i.id).map((x) => ({ olay: 'talimat-atlama' as const, deger: x.eylem, not: x.maddeler.join(', '), kisiAdi: ad(x.kisiId), zaman: x.zaman })),
        ].sort((a, b) => Date.parse(b.zaman) - Date.parse(a.zaman)),
        liste: liste.filter((x) => x.isEmriId === i.id).map((x) => {
          const tamam = x.sonOlay === 'tamamla';
          const kontrol = listeKontrolu(x.kontrol);
          const olcum = tamam ? x.kanitOlcum : null;
          return {
            kontrol, olcum, secim: tamam ? x.kanitSecim : null, fotoOzet: tamam ? x.kanitFoto : null, sinirDisi: sinirDisiMi(kontrol, olcum),
            adimId: x.id, ad: x.ad, aciklama: x.aciklama, asama: x.asama, tamam,
            kisiAdi: x.olayKisiId === null ? null : ad(x.olayKisiId), zaman: x.olayZamani,
            kaynak: x.sonOlay === null ? null : x.olayKaynagi === 'adim-durumu' ? 'adim-durumu' as const : 'terminal' as const,
            kanit: tamam ? kanitMetni({ olcum: x.kanitOlcum, secim: x.kanitSecim, foto: x.kanitFoto }) : null,
            ekleyenAdi: x.ekleyenId === null ? null : ad(x.ekleyenId), eklenme: x.eklenme,
          };
        }),
        sablon: sablonlar.get(i.operasyonTipiId) ?? null,
        sablonFarklari: opFarklari.get(i.id) ?? [],
        sonDurum: adimNotuOku(adimNotlari.get(i.id), adlar),
      };
    }),
  };
}

// 2893-3 b: operatör statüyü, nedenleri ve statünün elle yazıldığını görür; kişi, gerekçe ve geçmiş gitmez. Tedarik satırı yalnız adım
// malzeme, talep ya da sipariş beklerken gider: malzeme yerindeyken başka miktar için açık talep "malzeme yok" sanılmasın (Atölye N1).
const TEDARIK_GORUNEN = new Set<AdimStatusu>(['talep', 'siparis', 'malzeme']);
export async function adimDurumuTerminal(db: Db, emirId: number): Promise<AdimDurumuTerminalCevabi> {
  const d = await adimDurumu(db, emirId);
  const bekletme = await emrinBekletmesi(db, emirId, d.durum);
  const yer = await adimYerleri(db, emirId);
  const ayrilan = new Map((await s.adimKararSayaclariGetir(db, [emirId])).map((x) => [x.isEmriId, x.ayrilan]));
  return {
    emirId, bekletme,
    adimlar: d.adimlar.map((a) => ({
      isEmriId: a.isEmriId, opNo: a.opNo, ad: a.ad, statu: a.elle?.statu ?? a.sistemStatusu, elle: a.elle !== null, yuzde: a.yuzde, nedenler: a.nedenler,
      tedarik: TEDARIK_GORUNEN.has(a.elle?.statu ?? a.sistemStatusu) ? a.tedarik : [],
      istasyon: yer.get(a.isEmriId)?.istasyon ?? null, istasyonId: yer.get(a.isEmriId)?.istasyonId ?? null, makine: a.fason ? null : yer.get(a.isEmriId)?.makine ?? null, fason: a.fason,
      hedef: a.hedef, yapilan: a.yapilan, beklemeBitisi: yer.get(a.isEmriId)?.beklemeBitisi ?? null,
      ayrilan: ayrilan.get(a.isEmriId) ?? 0,
    })),
  };
}

// 4240 D4: adımın atanmış istasyonu ve makinesi (adla). Kaydı silinmiş ya da atanmamış yer null kalır; ad uydurulmaz. Fason firması okunmaz.
// 4366 a: bekleyen adımın sürmekte olan öncül beklemesinin bitişi aynı satırlardan (yoksa null).
async function adimYerleri(db: Db, emirId: number): Promise<Map<number, { istasyon: string | null; istasyonId: number | null; makine: string | null; beklemeBitisi: string | null }>> {
  const isEmirleri = await s.isEmirleriGetir(db, [emirId]);
  const istasyon = await istasyonAdlari(db, isEmirleri.flatMap((i) => (i.istasyonId === null ? [] : [i.istasyonId])));
  const makine = new Map<number, string>();
  for (const id of new Set(isEmirleri.flatMap((i) => (i.makineId === null || i.fasonFirmaId !== null ? [] : [i.makineId])))) {
    const m = await makineGetir(db, id);
    if (m !== null) makine.set(id, m.ad);
  }
  const simdi = Date.now();
  const bekleme = (i: (typeof isEmirleri)[number]): string | null => {
    const b = i.durum === 'bekliyor' ? beklemeBitisi(isEmirleri, i) : null;
    return b === null || b.an <= simdi ? null : new Date(b.an).toISOString();
  };
  return new Map(isEmirleri.map((i) => [i.id, {
    istasyon: i.istasyonId === null ? null : istasyon.get(i.istasyonId) ?? null,
    istasyonId: i.istasyonId,
    makine: i.makineId === null ? null : makine.get(i.makineId) ?? null,
    beklemeBitisi: bekleme(i),
  }]));
}

// Yazmalar emri ve iş emrini kilitler: aynı adıma eşzamanlı iki yazma sırayla girer ve ikincisi güncel duruma göre karar verir.
async function yazmaHazirla(db: Db, emirId: number, isEmriId: number, kullanici: Kullanici | null = null): Promise<AdimDurumuCevabi['adimlar'][number]> {
  const e = await s.ustEmirBul(db, emirId, true);
  if (e === null) throw bulunamadi(EMIR_YOK);
  if (e.durum === 'bitti' || e.durum === 'iptal') throw cakisma(ADIM_KAPALI_EMIR);
  if (!(await s.isEmriKilitle(db, isEmriId, emirId))) throw bulunamadi(IS_EMRI_EMIRDE_YOK);
  const adim = (await adimDurumu(db, emirId, kullanici)).adimlar.find((a) => a.isEmriId === isEmriId);
  if (adim === undefined) throw bulunamadi(IS_EMRI_EMIRDE_YOK);
  return adim;
}

export async function elleStatuYaz(db: Db, kullanici: Kullanici, emirId: number, isEmriId: number, g: ElleStatuGovdesi): Promise<AdimDurumuCevabi> {
  const adim = await yazmaHazirla(db, emirId, isEmriId);
  if (adim.sistemStatusu !== g.sistemStatusu) throw cakisma(STATU_ESKIDI);
  // 3050 a: beklemedeki adımın statüsü bekletmeden gelir; elle statü "Beklemede"yi örtmesin, bekletme kalkınca yazılır.
  if (adim.sistemStatusu === 'beklemede') throw cakisma(EMIR_BEKLEMEDE_STATU);
  // 3604: biten adımın sistem statüsü değişmez, elle statü hiç düşmezdi; yazılmaz (otomatiğe dön açık kalır).
  if (adim.sistemStatusu === 'bitti') throw cakisma(ADIM_BITTI_STATU);
  const temel = elleTemeli((await sistemHesabi(db, emirId, (await s.ustEmirBul(db, emirId))!.durum)).sistem.get(isEmriId));
  await s.elleStatuEkle(db, { isEmriId, olay: 'yaz', statu: g.statu, sistemStatusu: temel, aciklama: g.not === '' ? null : g.not, kisiId: kullanici.id });
  return adimDurumu(db, emirId, kullanici);
}

export async function elleStatuKaldir(db: Db, kullanici: Kullanici, emirId: number, isEmriId: number): Promise<AdimDurumuCevabi> {
  const adim = await yazmaHazirla(db, emirId, isEmriId);
  if (adim.elle === null) throw cakisma(ELLE_STATU_YOK);
  await s.elleStatuEkle(db, { isEmriId, olay: 'kaldir', statu: null, sistemStatusu: null, aciklama: null, kisiId: kullanici.id });
  return adimDurumu(db, emirId, kullanici);
}

// 2893-2 b: onay, istemcinin gördüğü hâl sunucudakiyle aynıysa yazılır; onaylanan sürüm (çizim revizyonu gibi) biliniyorsa saklanır.
export async function hazirlikOnayla(db: Db, kullanici: Kullanici, emirId: number, isEmriId: number, g: HazirlikOnayiGovdesi): Promise<AdimDurumuCevabi> {
  await hazirlikOnayiYaz(db, kullanici, emirId, isEmriId, g);
  return adimDurumu(db, emirId, kullanici);
}
async function hazirlikOnayiYaz(db: Db, kullanici: Kullanici, emirId: number, isEmriId: number, g: HazirlikOnayiGovdesi): Promise<void> {
  await yazmaHazirla(db, emirId, isEmriId);
  const madde = (await isEmriHazirliklari(db, emirId, [isEmriId])).get(isEmriId)?.get(g.madde);
  const hal = madde?.hal ?? 'bilinmiyor';
  if (hal !== g.sistemHali) throw cakisma(HAL_ESKIDI);
  const gerekce = g.gerekce === '' ? null : g.gerekce;
  const ret = hazirlikOnayiReddi(g.madde, hal, gerekce, await maddeUyarirMi(db));
  if (ret === GEREKCE_GEREK) throw dogrulama(ret, 'gerekce');
  if (ret !== null) throw cakisma(ret);
  await s.hazirlikOnayiEkle(db, { isEmriId, madde: g.madde, olay: 'onay', sistemHali: hal, gerekce, onaylananSurum: madde?.surum ?? null, kisiId: kullanici.id });
}

// 3322 (Risk K4): elle "hazır değil". Hâl denetimi onaydaki gibidir; gerekmeyen madde ve zaten elle eksik olan reddedilir. Kişi ve zaman
// sunucudan; kaynak sürümü bilgi için saklanır, düşürmez (K3).
export async function hazirlikElleEksik(db: Db, kullanici: Kullanici, emirId: number, isEmriId: number, g: HazirlikElleEksikGovdesi): Promise<AdimDurumuCevabi> {
  await hazirlikElleEksikYaz(db, kullanici, emirId, isEmriId, g);
  return adimDurumu(db, emirId, kullanici);
}
async function hazirlikElleEksikYaz(db: Db, kullanici: Kullanici, emirId: number, isEmriId: number, g: HazirlikElleEksikGovdesi): Promise<void> {
  const adim = await yazmaHazirla(db, emirId, isEmriId);
  const madde = (await isEmriHazirliklari(db, emirId, [isEmriId])).get(isEmriId)?.get(g.madde);
  const hal = madde?.hal ?? 'bilinmiyor';
  if (hal !== g.sistemHali) throw cakisma(HAL_ESKIDI);
  const ret = ELLE_DEGISMEZ_MADDELER.includes(g.madde) ? ELLE_DEGISMEZ : elleEksikReddi(madde?.ham ?? 'bilinmiyor', adim.elleEksikler.some((x) => x.madde === g.madde));
  if (ret !== null) throw cakisma(ret);
  const gerekce = g.gerekce === null || g.gerekce === '' ? null : g.gerekce;
  await s.hazirlikOnayiEkle(db, { isEmriId, madde: g.madde, olay: 'eksik', sistemHali: hal, gerekce, onaylananSurum: madde?.surum ?? null, kisiId: kullanici.id });
}

// Elle değeri (onay ya da hazır değil) kaldırır; madde otomatik hâline döner.
export async function hazirlikOnayKaldir(db: Db, kullanici: Kullanici, emirId: number, isEmriId: number, g: HazirlikOnayiKaldirGovdesi): Promise<AdimDurumuCevabi> {
  await hazirlikOnayiKaldirYaz(db, kullanici, emirId, isEmriId, g);
  return adimDurumu(db, emirId, kullanici);
}
async function hazirlikOnayiKaldirYaz(db: Db, kullanici: Kullanici, emirId: number, isEmriId: number, g: HazirlikOnayiKaldirGovdesi): Promise<void> {
  const adim = await yazmaHazirla(db, emirId, isEmriId);
  if (!adim.onaylar.some((o) => o.madde === g.madde) && !adim.elleEksikler.some((o) => o.madde === g.madde)) throw cakisma(ONAY_YOK);
  await s.hazirlikOnayiEkle(db, { isEmriId, madde: g.madde, olay: 'kaldir', sistemHali: null, gerekce: null, onaylananSurum: null, kisiId: kullanici.id });
}

// 3738 dilim 2: bir maddenin birçok adımda toplu elle işlemi. Kalem başına bağımsız karar (statuTopluYaz gibi): reddedilen ya da bayat kalem yalnız kendi
// yazısını geri alır (kayıt noktası), ötekiler yazılır. Kural her kalemde tek adımdaki işlemle aynıdır (hâl denetimi, durduran maddede gerekçe,
// hedef hâlde olana ikinci geçiş yok). Kilitler emir, iş emri sırasıyla alınır: iki eşzamanlı toplu yazım aynı sırada kilitler, birbirini beklemeden kilitlenmez.
export async function hazirlikTopluYaz(db: Db, kullanici: Kullanici, g: HazirlikTopluGovdesi): Promise<StatuTopluCevabi> {
  const sirali = [...g.kalemler.entries()].sort(([, x], [, y]) => x.emirId - y.emirId || x.isEmriId - y.isEmriId);
  const sonuc = new Map<number, { sonuc: StatuTopluSonucu; neden: string | null }>();
  for (const [sira, k] of sirali) {
    const r = await kayitNoktasi(db, async () => {
      if (k.islem === 'kaldir') await hazirlikOnayiKaldirYaz(db, kullanici, k.emirId, k.isEmriId, { madde: g.madde });
      else if (k.islem === 'onayla') await hazirlikOnayiYaz(db, kullanici, k.emirId, k.isEmriId, { madde: g.madde, gerekce: k.gerekce, sistemHali: k.sistemHali });
      else await hazirlikElleEksikYaz(db, kullanici, k.emirId, k.isEmriId, { madde: g.madde, gerekce: k.gerekce, sistemHali: k.sistemHali });
    });
    if (r.tamam) sonuc.set(sira, { sonuc: k.islem === 'kaldir' ? 'kaldirildi' : 'yazildi', neden: null });
    else if (r.hata.mesaj === HAL_ESKIDI) sonuc.set(sira, { sonuc: 'eski', neden: HAL_ESKIDI });
    // Kural reddi (hedef hâlde, gerekmeyen madde, kapalı emir, elle değer yok) kalemin atlanmasıdır; eksik gerekçe, olmayan emir ve iş emri ret'tir.
    else sonuc.set(sira, { sonuc: r.hata.kod === 'CAKISMA' ? 'atlandi' : 'ret', neden: r.hata.mesaj });
  }
  return { kalemler: g.kalemler.map((k, sira) => ({ emirId: k.emirId, isEmriId: k.isEmriId, ...(sonuc.get(sira) ?? { sonuc: 'ret' as const, neden: IS_EMRI_EMIRDE_YOK }) })) };
}

// 3249 b: ofisten hazırlık listesi işareti. Yalnız ön hazırlık ve hazırlık aşaması (Risk K5); kayıt kişi, zaman ve "Adım Durumu"
// kaynağıyla yazılır (K4). Kanıt istemez: ölçüm, seçim ve fotoğraf operatörün terminal kaydıdır (Dilim 2 ayrı karar).
// 3249-2 a: ölçüm, seçim ve fotoğraf maddesi kanıtla işaretlenir; tür eşleşmesi, seçenek ve fotoğraf bağı sunucuda (Risk K3). İşaretli
// maddeye yeni kanıt değeri değiştirir (yeni tamamla olayı). Sınır dışı ölçüm kaydolur; bayrağı okumada sunucu hesaplar.
export async function listeIsaretle(
  db: Db, kullanici: Kullanici, emirId: number, isEmriId: number, g: ListeIsaretleGovdesi, denetimEki: DenetimEki = () => undefined,
): Promise<AdimDurumuCevabi> {
  const adim = await yazmaHazirla(db, emirId, isEmriId);
  const madde = adim.liste.find((m) => m.adimId === g.adimId);
  if (madde === undefined) throw bulunamadi(LISTE_MADDESI_YOK);
  const ret = listeIsaretReddi(adim.durum === 'tamam', madde.tamam, g.tamam, g.kanit !== undefined);
  if (ret !== null) throw cakisma(ret);
  const kanitRet = listeKanitiReddi(madde.kontrol, g.tamam, g.kanit);
  if (kanitRet !== null) throw dogrulama(kanitRet, 'kanit');
  const foto = g.kanit?.foto;
  if (foto !== undefined) {
    const kayit = s.listeFotoKaydi(g.adimId);
    if (!(await fotoDeposu.bagliOlanlar(db, kayit, [foto.ozet])).includes(foto.ozet)) {
      denetimEki([denetimSatiri('bagla', await fotoDeposu.dosyaBagla(db, kullanici, { ozet: foto.ozet, kayit, ad: foto.ad, belgeTuru: null }, FOTO_SINIRI))]);
    }
  }
  const olayId = await s.listeOlayiEkle(db, g.adimId, kullanici.id, g.tamam ? 'tamamla' : 'geri-al');
  if (g.tamam && g.kanit !== undefined) {
    await s.adimKanitiEkle(db, olayId, { olcum: g.kanit.olcum ?? null, secim: g.kanit.secim ?? null, foto: foto?.ozet ?? null });
  }
  return adimDurumu(db, emirId, kullanici);
}

// Fotoğraf yalnız kendi maddesinin kaydından ve adımı emirde olan maddeden okunur.
export async function listeFotografi(db: Db, emirId: number, adimId: number, ozet: string): Promise<IkiliCevap> {
  if (!(await adimEmrinListesinde(db, emirId, adimId))) throw bulunamadi(LISTE_MADDESI_YOK);
  const akis = await fotoDeposu.dosyaAkisi(db, s.listeFotoKaydi(adimId), ozet);
  if (akis === null) throw bulunamadi('Fotoğraf bulunamadı.');
  return akis;
}
async function adimEmrinListesinde(db: Db, emirId: number, adimId: number): Promise<boolean> {
  return (await adimDurumu(db, emirId)).adimlar.some((a) => a.liste.some((m) => m.adimId === adimId));
}

// 3494-3 a: elle eklenen madde kaldırılabilir (yanlış ya da gereksiz eklenen); iz kalır, kaldırma geri alınmaz. Biten adımın listesi
// değişmez. Rota talimatından gelen madde talimatla değişir, burada kaldırılmaz. İşaretli madde önce geri alınır (yapılmış iş sessizce silinmez).
export async function listeMaddesiKaldir(db: Db, kullanici: Kullanici, emirId: number, isEmriId: number, g: ListeKaldirGovdesi): Promise<AdimDurumuCevabi> {
  const adim = await yazmaHazirla(db, emirId, isEmriId);
  const madde = adim.liste.find((m) => m.adimId === g.adimId);
  if (madde === undefined) throw bulunamadi(LISTE_MADDESI_YOK);
  if (adim.durum === 'tamam') throw cakisma(LISTE_ADIM_BITTI);
  if (madde.eklenme === null) throw cakisma(KALDIRILAMAZ);
  if (madde.tamam) throw cakisma(ISARETLI_KALDIRILMAZ);
  await s.listeOlayiEkle(db, g.adimId, kullanici.id, 'kaldir');
  return adimDurumu(db, emirId, kullanici);
}

// Eklenen madde yalnız bu iş emrinindir: terminalde operatörün hazırlık listesinde de görünür, talimatı ve şablonu değiştirmez.
// "Şablona da ekle" (Risk K2): talimat yazma yetkisi de aranır, hedef adımın tipinin emre gelen şablonudur; şablon yeni sürüm alır ve
// kaydı denetim satırında (şablon, sürüm) bu ucun kaydına eklenir. Emrin maddesi ve şablon aynı işlemde yazılır.
export async function listeMaddesiEkle(
  db: Db, kullanici: Kullanici, emirId: number, isEmriId: number, g: ListeEkleGovdesi, denetimEki: DenetimEki = () => undefined,
): Promise<AdimDurumuCevabi> {
  if (g.sablonaEkle && !sablonYazarMi(kullanici)) throw yetkiYok(SABLON_YETKISI);
  const adim = await yazmaHazirla(db, emirId, isEmriId, kullanici);
  const ret = listeEkleReddi(adim.durum === 'tamam', adim.liste.length, g.asama, g.kontrol);
  if (ret === LISTE_ADIM_BITTI || ret === LISTE_DOLU) throw cakisma(ret);
  if (ret !== null) throw dogrulama(ret, 'kontrol');
  if (maddeAdiVarMi(adim.liste.map((m) => m.ad), g.ad)) throw cakisma(OP_MADDE_TEKRARI);
  await s.listeMaddesiEkle(db, { emirId, isEmriId, ad: g.ad, asama: g.asama, kisiId: kullanici.id, kontrol: g.kontrol.tur === 'onay' ? null : g.kontrol });
  if (g.sablonaEkle) {
    const tipId = (await s.isEmirleriGetir(db, [emirId])).find((i) => i.id === isEmriId)?.operasyonTipiId;
    const ekle = kaynak.sablonEkle;
    if (ekle === null || tipId === undefined || adim.sablon === null) throw cakisma(SABLON_YOK);
    const yeni = await ekle(db, kullanici, tipId, { baslik: g.ad, kontrol: g.kontrol, asama: g.asama }, denetimEki);
    denetimEki([{ islem: 'sablona-ekle', sablon: yeni.kod, surum: yeni.surum, isEmriId }]);
  }
  return adimDurumu(db, emirId, kullanici);
}

// 3604: Adım Durumu matrisi. Açık emirlerin adımları tek okumada; hazırlık ayrıntısı, liste ve geçmiş yoktur. Sistem statüsü Adım Durumu'yla
// aynı hesaptan (sistemHesabi) gelir; elle statü sistem statüsü değişince düşmüş sayılır.
// Elle değer: onay ve elle "hazır değil" aynı maddede birlikte olmaz (son kayıt geçerlidir); adım detayındaki okumayla aynı kural.
function matrisMaddeleri(
  haller: ReadonlyMap<HazirlikMaddesi, { hal: HazirlikHali; ham: HazirlikHali }> | undefined, defter: readonly s.HazirlikOnaySatiri[], adlar: ReadonlyMap<number, string>,
): AdimMatrisiCevabi['emirler'][number]['adimlar'][number]['maddeler'] {
  const onay = acikOnaylar(defter);
  const eksik = acikElleEksikler(defter);
  return [...(haller ?? [])].map(([madde, h]) => {
    const e = eksik.get(madde);
    const o = onay.get(madde);
    const kayit = e ?? o;
    return {
      madde, hal: h.hal, ham: h.ham,
      elle: kayit === undefined ? null : { tur: e === undefined ? 'hazir' as const : 'eksik' as const, gerekce: kayit.gerekce, kisiAdi: adlar.get(kayit.kisiId) ?? null, zaman: kayit.zaman },
    };
  });
}
export async function adimMatrisi(db: Db, kullanici: Kullanici, istenen: readonly number[] | null): Promise<AdimMatrisiCevabi> {
  const gizli = new Set(await denemeIsaretliKimlikler(db, 'uretim_emri'));
  // 4391: üst kayıt (4282) satır olmaz; işi partilerindedir (izleme listesiyle aynı, servis.ts).
  const emirler = (istenen === null ? (await s.ustEmirler(db, false, null, false)).filter((e) => e.durum !== 'bitti' && e.durum !== 'iptal') : await s.ustEmirlerKimlikle(db, istenen))
    .filter((e) => !gizli.has(e.id) && !e.ustKayit);
  const hesaplar = await sistemHesaplari(db, emirler);
  const idler = [...hesaplar.values()].flatMap((h) => h.isEmirleri.map((i) => i.id));
  const defter = grupla(await s.elleStatuDefteri(db, idler), (x) => x.isEmriId);
  // 3738: hazırlık maddelerinin elle değeri tek toplu okumadır; madde hâlleri sistem hesabında zaten hesaplandı.
  const onayDefteri = grupla(await s.hazirlikOnayDefteri(db, idler), (x) => x.isEmriId);
  const adlar = await kisiAdlari(db, [...new Set([...[...defter.values()].flat(), ...[...onayDefteri.values()].flat()].map((x) => x.kisiId))]);
  // 3741: hücredeki "şablondan N fark": OP farkları ve elle eklenen maddeler tek toplu okumayla.
  const opFarklari = grupla(await s.ozelFarklar(db, emirler.map((e) => e.id)), (x) => x.is_emri_id);
  const elleMaddeler = await s.elleMaddeSayilari(db, idler);
  // 4293: emir sütunları ve son durum notu; emir başına tek toplu okuma (Risk s7).
  const emirIdler = emirler.map((e) => e.id);
  const sonDurumlar = new Map((await s.sonDurumlar(db, emirIdler)).map((x) => [x.emirId, x]));
  const sonHareketler = new Map((await s.emirlerinSonHareketi(db, emirIdler)).map((x) => [x.emirId, x.zaman]));
  const adimNotlari = new Map((await s.adimSonDurumlari(db, idler)).map((x) => [x.isEmriId, x]));
  const emirStatuleri = new Map((await s.emirStatuleri(db, emirIdler)).map((x) => [x.emirId, x]));
  const notAdlari = await kisiAdlari(db, [...new Set([...sonDurumlar.values(), ...adimNotlari.values(), ...emirStatuleri.values()].map((x) => x.kisiId).filter((k) => k !== null))]);
  const ilerlemeler = await emirlerinIlerlemesi(db, emirler);
  // 4711: yer ve plan başlangıcı bütün emirler için birer toplu okumadır; başlangıç yalnız başlamamış adımda sorulur.
  const hepsi = [...hesaplar.values()].flatMap((h) => h.isEmirleri);
  const istasyonAdi = await istasyonAdlari(db, hepsi.flatMap((i) => (i.istasyonId === null ? [] : [i.istasyonId])));
  const makineAdi = new Map((hepsi.some((i) => i.makineId !== null) ? await makineler(db, { pasiflerDahil: true }) : []).map((m) => [m.id, m.ad]));
  const baslangiclar = await planBaslangiclari(db, hepsi.filter((i) => i.durum === 'bekliyor').map((i) => i.id));
  const kartlar = grupla([...(await malzemeKartiCozucusu?.(db, emirIdler) ?? [])], (x) => x.uretimEmriId);
  const sonuc: AdimMatrisiCevabi['emirler'] = [];
  for (const e of emirler) {
    const h = hesaplar.get(e.id);
    if (h === undefined || h.isEmirleri.length === 0) continue;
    const ilerleme = ilerlemeler.get(e.id);
    sonuc.push({
      emirId: e.id, emirNo: e.emirNo, urun: { kod: e.parcaNo, ad: e.parcaAd }, durum: e.durum, teslim: e.teslim,
      adet: e.adet, revizyon: e.parcaRevizyonKodu, sonGuncelleme: sonHareketler.get(e.id) ?? null,
      sonDurum: sonDurumOku(sonDurumlar.get(e.id), notAdlari), beklemede: h.bekletme !== null,
      emirElle: emirElleOku(emirStatuleri.get(e.id), notAdlari, h.bekletme !== null),
      malzemeKartlari: (kartlar.get(e.id) ?? []).map(({ lotNo, basilacak }) => ({ lotNo, basilacak })),
      adimlar: h.isEmirleri.map((i, sira) => {
        const sistem = h.sistem.get(i.id)?.statu ?? 'diger';
        const elle = acikElleStatu(defter.get(i.id) ?? [], elleTemeli(h.sistem.get(i.id)));
        const adim = ilerleme?.adimlar[sira];
        const fason = fasonMu(i);
        return {
          isEmriId: i.id, opNo: i.opNo, ad: i.ad, operasyonTipiId: i.operasyonTipiId, dal: adim?.dal == null || adim.rotaOpNo == null ? null : { ad: adim.dal, kaynakOpNo: adim.rotaOpNo }, durum: i.durum, hedef: adim?.hedef ?? 0, yapilan: adim?.yapilan ?? 0, yuzde: adim?.yuzde ?? 0, ...(adim?.sonradan === undefined ? {} : { sonradan: adim.sonradan }), sistemStatusu: sistem,
          elle: elle === null || elle.statu === null ? null : { statu: statuOku(elle.statu), not: elle.aciklama, kisiAdi: adlar.get(elle.kisiId) ?? null, zaman: elle.zaman },
          sonDurum: adimNotuOku(adimNotlari.get(i.id), notAdlari),
          sablondanFark: (opFarklari.get(i.id)?.length ?? 0) + (elleMaddeler.get(i.id) ?? 0),
          istasyon: i.istasyonId === null ? null : istasyonAdi.get(i.istasyonId) ?? null,
          makine: i.makineId === null || fason ? null : makineAdi.get(i.makineId) ?? null,
          fason, ...terminalHali(i, h.kalite, h.terminalde), planBaslangic: baslangiclar.get(i.id) ?? null,
          beklenen: i.durum === 'bekliyor' ? beklenenAdimlar(onculleri(i), h.isEmirleri) : [],
          tedarik: i.durum === 'tamam' || i.durum === 'iptal' ? [] : h.tedarik.get(i.id) ?? [],
          maddeler: matrisMaddeleri(h.haller.get(i.id), onayDefteri.get(i.id) ?? [], adlar),
        };
      }),
    });
  }
  return { emirler: sonuc, yazabilir: islemVarMi(kullanici, 'uretim-emirleri.adim-durumu-yaz') };
}

// 4293: emir başına son durum notu. Adım statülerine dokunmaz; temizle metinsiz satırdır (geçmiş kalır). Yazım emir kilidi altında
// istemcinin gördüğü son kaydı denetler; tekillik (emir, önceki) yarışta ikinci yazımı ayrıca durdurur (Risk s1).
const SON_DURUM_GECMIS_SINIRI = 10;
const SON_DURUM_ESKIDI = 'Bu sırada başka biri son durumu değiştirdi; güncel notu görüp yeniden yazın.';
const ETIKET_METINSIZ = 'Not yoksa neden seçilmez.';
const TEMIZLENECEK_YOK = 'Temizlenecek not yok.';
const etiketOku = (x: string | null): SonDurum['etiket'] => (x === null || !ELLE_YAZILAN_STATULER.includes(x as never) ? null : x as SonDurum['etiket']);
function sonDurumOku(r: s.SonDurumSatiri | undefined, adlar: ReadonlyMap<number, string>): SonDurum | null {
  return r === undefined ? null : { id: r.id, metin: r.metin, etiket: etiketOku(r.etiket), kisiAdi: adlar.get(r.kisiId) ?? null, zaman: r.zaman };
}
// 4293-2: Kokpit'in emir notları için emirlerin güncel son durumu, tek toplu okuma (Risk s7). Temizlenmiş (metinsiz) not gelmez; not
// yalnız kendi emrinindir, üst kayda ya da partiye taşınmaz (Risk s6).
export async function emirlerinSonDurumu(db: Db, emirIdler: readonly number[]): Promise<Map<number, SonDurum>> {
  if (emirIdler.length === 0) return new Map();
  const satirlar = (await s.sonDurumlar(db, emirIdler)).filter((x) => x.metin !== null);
  const adlar = await kisiAdlari(db, [...new Set(satirlar.map((x) => x.kisiId))]);
  return new Map(satirlar.flatMap((x) => { const d = sonDurumOku(x, adlar); return d === null ? [] : [[x.emirId, d] as const]; }));
}
export async function sonDurumGecmisiOku(db: Db, emirId: number): Promise<SonDurumGecmisiCevabi> {
  if ((await s.ustEmirBul(db, emirId)) === null) throw bulunamadi(EMIR_YOK);
  const satirlar = await s.sonDurumGecmisi(db, emirId, SON_DURUM_GECMIS_SINIRI);
  const adlar = await kisiAdlari(db, [...new Set(satirlar.map((x) => x.kisiId))]);
  return { kayitlar: satirlar.map((x) => sonDurumOku(x, adlar)).filter((x): x is SonDurum => x !== null) };
}
export async function sonDurumYaz(db: Db, kullanici: Kullanici, emirId: number, g: SonDurumGovdesi): Promise<SonDurumGecmisiCevabi> {
  if ((await s.ustEmirBul(db, emirId, true)) === null) throw bulunamadi(EMIR_YOK);
  if (g.metin === null && g.etiket !== null) throw dogrulama(ETIKET_METINSIZ);
  const son = (await s.sonDurumlar(db, [emirId]))[0] ?? null;
  if ((son?.id ?? null) !== g.oncekiId) throw cakisma(SON_DURUM_ESKIDI);
  if (g.metin === null && (son === null || son.metin === null)) throw dogrulama(TEMIZLENECEK_YOK);
  const id = await s.sonDurumEkle(db, { emirId, oncekiId: g.oncekiId, metin: g.metin, etiket: g.etiket, kisiId: kullanici.id });
  if (id === null) throw cakisma(SON_DURUM_ESKIDI);
  return sonDurumGecmisiOku(db, emirId);
}

// 5656: adımın notu. Kural emirdekiyle aynıdır; bitmiş adıma ve kapanmış emre de yazılır (not durum değildir). Adımın emirde oluşu kilitte denetlenir.
const adimNotuOku = (r: s.AdimSonDurumSatiri | undefined, adlar: ReadonlyMap<number, string>): SonDurum | null =>
  r === undefined ? null : { id: r.id, metin: r.metin, etiket: null, kisiAdi: adlar.get(r.kisiId) ?? null, zaman: r.zaman };
async function adimNotlariniOku(db: Db, isEmriId: number): Promise<SonDurumGecmisiCevabi> {
  const satirlar = await s.adimSonDurumGecmisi(db, isEmriId, SON_DURUM_GECMIS_SINIRI);
  const adlar = await kisiAdlari(db, [...new Set(satirlar.map((x) => x.kisiId))]);
  return { kayitlar: satirlar.map((x) => adimNotuOku(x, adlar)).filter((x): x is SonDurum => x !== null) };
}
const adimGorunurMu = async (db: Db, emirId: number, isEmriId: number): Promise<boolean> =>
  (await gorunenIsEmirleri(db, await s.isEmirleriGetir(db, [emirId]), (i) => i.uretimEmriId)).some((i) => i.id === isEmriId);
export async function adimSonDurumGecmisiOku(db: Db, emirId: number, isEmriId: number): Promise<SonDurumGecmisiCevabi> {
  if (!(await adimGorunurMu(db, emirId, isEmriId))) throw bulunamadi(IS_EMRI_EMIRDE_YOK);
  return adimNotlariniOku(db, isEmriId);
}
export async function adimSonDurumYaz(db: Db, kullanici: Kullanici, emirId: number, isEmriId: number, g: AdimSonDurumGovdesi): Promise<SonDurumGecmisiCevabi> {
  if ((await s.ustEmirBul(db, emirId, true)) === null) throw bulunamadi(EMIR_YOK);
  if (!(await s.isEmriKilitle(db, isEmriId, emirId)) || !(await adimGorunurMu(db, emirId, isEmriId))) throw bulunamadi(IS_EMRI_EMIRDE_YOK);
  const son = (await s.adimSonDurumlari(db, [isEmriId]))[0] ?? null;
  if ((son?.id ?? null) !== g.oncekiId) throw cakisma(SON_DURUM_ESKIDI);
  if (g.metin === null && (son === null || son.metin === null)) throw dogrulama(TEMIZLENECEK_YOK);
  if ((await s.adimSonDurumEkle(db, { isEmriId, oncekiId: g.oncekiId, metin: g.metin, kisiId: kullanici.id })) === null) throw cakisma(SON_DURUM_ESKIDI);
  return adimNotlariniOku(db, isEmriId);
}

// 5656: emre elle yazılan durum. Beklemedeki emirde görünmez ("Beklemede"yi örtmesin), bekleme kalkınca yine görünür; emrin durumu
// değişince defterde kalıcı düşer (göçteki tetikleyici).
function emirElleOku(r: s.EmirStatuSatiri | undefined, adlar: ReadonlyMap<number, string>, beklemede: boolean): EmirElle | null {
  if (r === undefined || beklemede || r.olay !== 'yaz' || r.statu === null || r.kisiId === null) return null;
  return { id: r.id, statu: statuOku(r.statu), not: r.aciklama, kisiAdi: adlar.get(r.kisiId) ?? null, zaman: r.zaman };
}
// Emir listelerinin (açık ve biten) satırına not ve elle durum; emir sayısından bağımsız sayıda okuma. Liste başka sayfalara da açıktır: Adım
// Durumu okumayan kişiye yazılmaz.
export async function emirYazilariEkle<E extends Pick<IzlemeEmri, 'id' | 'bekletme'>>(db: Db, kullanici: Kullanici, emirler: E[]): Promise<(E & Pick<IzlemeEmri, 'sonDurum' | 'emirElle'>)[]> {
  if (emirler.length === 0 || !ADIM_DURUMU_OKUMA_ISLEMLERI.some((i) => islemVarMi(kullanici, i))) return emirler;
  const idler = emirler.map((e) => e.id);
  const notlar = new Map((await s.sonDurumlar(db, idler)).map((x) => [x.emirId, x]));
  const statuler = new Map((await s.emirStatuleri(db, idler)).map((x) => [x.emirId, x]));
  const adlar = await kisiAdlari(db, [...new Set([...notlar.values(), ...statuler.values()].map((x) => x.kisiId).filter((k) => k !== null))]);
  return emirler.map((e) => ({ ...e, sonDurum: sonDurumOku(notlar.get(e.id), adlar), emirElle: emirElleOku(statuler.get(e.id), adlar, e.bekletme != null) }));
}
const EMIR_STATU_GECMIS_SINIRI = 10;
export async function emirStatuOku(db: Db, emirId: number): Promise<EmirStatuCevabi> {
  const e = await s.ustEmirBul(db, emirId);
  if (e === null) throw bulunamadi(EMIR_YOK);
  const satirlar = await s.emirStatuGecmisi(db, emirId, EMIR_STATU_GECMIS_SINIRI);
  const adlar = await kisiAdlari(db, [...new Set(satirlar.map((x) => x.kisiId).filter((k) => k !== null))]);
  return {
    emirDurumu: e.durum, elle: emirElleOku(satirlar[0], adlar, (await emrinBekletmesi(db, emirId, e.durum)) !== null),
    gecmis: satirlar.map((x) => ({
      id: x.id, olay: x.olay, statu: x.statu === null ? null : statuOku(x.statu), not: x.aciklama, kisiAdi: x.kisiId === null ? null : adlar.get(x.kisiId) ?? null, zaman: x.zaman,
    })),
  };
}
// Emir satırı kilitlenir: durumu değiştiren işlem ile yazım sırayla girer, düşme satırı araya giremez.
async function emirStatuHazirla(db: Db, emirId: number, oncekiId: number | null): Promise<{ durum: string; sonId: number | null }> {
  const e = await s.ustEmirBul(db, emirId, true);
  if (e === null) throw bulunamadi(EMIR_YOK);
  const ret = emirElleStatuReddi({ durum: e.durum, ustKayit: e.ustKayit, beklemede: (await emrinBekletmesi(db, emirId, e.durum)) !== null });
  if (ret !== null) throw cakisma(ret);
  const son = (await s.emirStatuleri(db, [emirId]))[0] ?? null;
  if ((son?.olay === 'yaz' ? son.id : null) !== oncekiId) throw cakisma(EMIR_STATU_ESKIDI);
  return { durum: e.durum, sonId: son?.id ?? null };
}
export async function emirStatuYaz(db: Db, kullanici: Kullanici, emirId: number, g: EmirStatuGovdesi): Promise<EmirStatuCevabi> {
  const { durum, sonId } = await emirStatuHazirla(db, emirId, g.oncekiId);
  if (durum !== g.emirDurumu) throw cakisma(EMIR_STATU_ESKIDI);
  const id = await s.emirStatuEkle(db, { emirId, oncekiId: sonId, olay: 'yaz', statu: g.statu, aciklama: g.not === '' ? null : g.not, kisiId: kullanici.id });
  if (id === null) throw cakisma(EMIR_STATU_ESKIDI);
  return emirStatuOku(db, emirId);
}
export async function emirStatuKaldir(db: Db, kullanici: Kullanici, emirId: number, g: EmirStatuKaldirGovdesi): Promise<EmirStatuCevabi> {
  const { sonId } = await emirStatuHazirla(db, emirId, g.oncekiId);
  const id = await s.emirStatuEkle(db, { emirId, oncekiId: sonId, olay: 'kaldir', statu: null, aciklama: null, kisiId: kullanici.id });
  if (id === null) throw cakisma(EMIR_STATU_ESKIDI);
  return emirStatuOku(db, emirId);
}

// 3604: toplu elle statü. Kalem başına bağımsız karar (bayat ya da atlanan kalem ötekileri bozmaz); karar adim-matrisi-kurali.ts'in kararıdır,
// ekranın sayımıyla aynı. Her yazılan kalem statü defterine kendi satırını yazar (kişi, zaman, statü, not, o anki sistem statüsü). Emir ve iş
// emri kilitleri emir, iş emri sırasıyla alınır: iki eşzamanlı toplu yazım aynı sırada kilitler, birbirini beklemeden kilitlenmez.
export async function statuTopluYaz(
  db: Db, kullanici: Kullanici, g: StatuTopluGovdesi, denetimEki: DenetimEki = () => undefined,
): Promise<StatuTopluCevabi> {
  const sonuclar = new Map<string, { sonuc: StatuTopluSonucu; neden: string | null }>();
  const anahtar = (emirId: number, isEmriId: number): string => `${String(emirId)}:${String(isEmriId)}`;
  const emreGore = new Map<number, StatuTopluGovdesi['kalemler']>();
  for (const k of g.kalemler) emreGore.set(k.emirId, [...(emreGore.get(k.emirId) ?? []), k]);
  for (const emirId of [...emreGore.keys()].sort((a, b) => a - b)) {
    const kalemler = [...(emreGore.get(emirId) ?? [])].sort((a, b) => a.isEmriId - b.isEmriId);
    const e = await s.ustEmirBul(db, emirId, true);
    const emirRet = (neden: string, sonuc: StatuTopluSonucu = 'ret') => { for (const k of kalemler) sonuclar.set(anahtar(emirId, k.isEmriId), { sonuc, neden }); };
    if (e === null) { emirRet(EMIR_YOK); continue; }
    const hesap = await sistemHesabi(db, emirId, e.durum);
    const defter = await s.elleStatuDefteri(db, hesap.isEmirleri.map((i) => i.id));
    for (const k of kalemler) {
      const yer = anahtar(emirId, k.isEmriId);
      if (!hesap.sistem.has(k.isEmriId) || !(await s.isEmriKilitle(db, k.isEmriId, emirId))) { sonuclar.set(yer, { sonuc: 'ret', neden: IS_EMRI_EMIRDE_YOK }); continue; }
      const sistem = hesap.sistem.get(k.isEmriId)?.statu ?? 'diger';
      const elle = acikElleStatu(defter.filter((x) => x.isEmriId === k.isEmriId), elleTemeli(hesap.sistem.get(k.isEmriId)));
      if (k.statu !== null && k.sistemStatusu !== sistem) { sonuclar.set(yer, { sonuc: 'eski', neden: STATU_ESKIDI }); continue; }
      const karar = kalemKarari({ emirDurumu: e.durum, sistemStatusu: sistem, elleVar: elle !== null, statu: k.statu, calisanOnay: g.calisanOnay === true });
      if (!karar.yazilir) { sonuclar.set(yer, { sonuc: 'atlandi', neden: ATLAMA_METNI[karar.neden] }); continue; }
      if (k.statu === null) await s.elleStatuEkle(db, { isEmriId: k.isEmriId, olay: 'kaldir', statu: null, sistemStatusu: null, aciklama: null, kisiId: kullanici.id });
      else await s.elleStatuEkle(db, { isEmriId: k.isEmriId, olay: 'yaz', statu: k.statu, sistemStatusu: elleTemeli(hesap.sistem.get(k.isEmriId)), aciklama: k.not === null || k.not === '' ? null : k.not, kisiId: kullanici.id });
      sonuclar.set(yer, { sonuc: k.statu === null ? 'kaldirildi' : 'yazildi', neden: null });
    }
  }
  const kalemler = g.kalemler.map((k) => {
    const r = sonuclar.get(anahtar(k.emirId, k.isEmriId)) ?? { sonuc: 'ret' as const, neden: IS_EMRI_EMIRDE_YOK };
    return { emirId: k.emirId, isEmriId: k.isEmriId, sonuc: r.sonuc, neden: r.neden };
  });
  // Genel denetim kaydı gövdeyi (kalemleri) zaten tutar; sonuç kalem başına ek satırdır (en çok 100 satır, her biri 3 küçük alan).
  denetimEki(kalemler.map((k) => ({ isEmriId: k.isEmriId, sonuc: k.sonuc, statu: g.kalemler.find((x) => x.isEmriId === k.isEmriId)?.statu ?? null })));
  return { kalemler };
}

// 3741: operasyona özel şablon farkı yazma ve kaldırma. İkisi de emre özel farkla aynı yetkiyle (projeler.sablon-yaz) uçta aranır. Cevap yalnız o OP'nin farklarıdır: Adım Durumu'nu okuma yetkisi olmayan şablon yazarına Adım Durumu sızmaz.
export async function opSablonFarkiYazAkis(db: Db, kullanici: Kullanici, emirId: number, isEmriId: number, g: OpSablonFarkiGovdesi): Promise<OpSablonFarklariCevabi> {
  await opSablonFarkiYaz(db, kullanici, emirId, isEmriId, g);
  return { isEmriId, farklar: (await opSablonFarklari(db, emirId)).get(isEmriId) ?? [] };
}
export async function opSablonFarkiKaldirAkis(db: Db, kullanici: Kullanici, emirId: number, isEmriId: number, g: OpSablonFarkiKaldirGovdesi): Promise<OpSablonFarklariCevabi> {
  await opSablonFarkiKaldir(db, kullanici, emirId, isEmriId, g);
  return { isEmriId, farklar: (await opSablonFarklari(db, emirId)).get(isEmriId) ?? [] };
}
