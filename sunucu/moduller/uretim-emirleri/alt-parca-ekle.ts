import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, eskiSurum, gecersiz } from '#cekirdek/hata.ts';
import { bagliTablolariSay, yerAdi } from '#cekirdek/kullanim-yerleri.ts';
import type { AltParcaSecimi } from '#paylasilan/alt-parca-karari.ts';
import type { AltParcaEkleDurumu } from '#paylasilan/sozlesme/siparis-acilisi.ts';
import { malzemeOzeti } from '../malzemeler/disari.ts';
import { siparisAyrintisi, siparisSatiriOzetleri } from '../siparisler/disari.ts';
import { ADIMLA_KAYBOLANLAR, bekleyeniSil, elleDegisenAdimlar, type IsEmriGirdisi } from './is-emri-servis.ts';
import { kontrolLotluAdimlar } from './kontrol-lotu.ts';
import { acilisKararlari, bolmeCozuculeri } from './siparis-acilisi.ts';
import type { AltParcaSonucu } from './siparis-alt-parcalari.ts';
import * as s from './sorgular.ts';

// 5666 (D10): alt parçalar gelmeden önce siparişten açılmış, hiç dokunulmamış taslak emre alt parçaları eklenir. Emrin kendisi (no, kalem, proje, öncelik,
// teslim) kalır; adımları aynı işlemde yürürlükteki rotayla yeniden kurulur. Adımla silinecek bir kayıt varsa eklenmez.

export type EskiRota = (revizyonId: number) => Promise<IsEmriGirdisi[]>;
export const ALT_PARCA_GEREKMIYOR = 'Bu emre eklenecek alt parça yok; sayfayı yenileyin.';
export const ALT_PARCA_SECILMEDI = 'Eklenecek alt parça seçilmedi: hepsi stoktan karşılanıyor.';
const lotluEngeli = (opNolar: readonly number[]): string => `Kalite operasyonu kontrol lotlarına bölünmüş: ${opNolar.map((x) => `OP ${String(x)}`).join(', ')}. Önce emrin kalite sayfasından tek lot yapın.`;
const kayitVar = (yerler: readonly string[]): string => `Emirde kayıt var: ${[...new Set(yerler)].join(', ')}.`;

// Emirle birlikte kalan ve adımlara bağlı olmayan kayıtlar engel değildir.
const EMIRDE_KALANLAR = [
  'uretim_emirleri_is_emri', 'emir_adimi', 'uretim_emirleri_oncelik_degisimi', 'uretim_emirleri_tur_degisimi', 'uretim_emirleri_adet_degisimi', 'toplantilar_toplanti', 'toplantilar_ilgili',
];
// Bağı silmeyi durdurmaz (CASCADE, SET NULL), ama kaydı ya da bağı adımla birlikte kaybolur.
export const ADIMIN_KAYITLARI: readonly string[] = [
  ...ADIMLA_KAYBOLANLAR, 'plan_yerlesimi', 'plan_yerlesim_parcasi', 'plan_fason_donusu', 'plan_senaryo_fason_donusu', 'uretim_emirleri_dis_islem_emri', 'satin_alma_talep_kalemi', 'satin_alma_on_talep_yoksay',
];
const EMRIN_KAYITLARI = ['uretim_emirleri_bilesen_ikamesi', 'takimhane_emir_takimi', 'takimhane_emir_hazirligi'];

async function dokunulmus(db: Db, emirId: number, kaynakRevizyonId: number, eskiRota: EskiRota): Promise<string | null> {
  const adimlar = await s.isEmirleriGetir(db, [emirId]);
  if (adimlar.some((i) => i.durum !== 'bekliyor')) return 'Emir başlamış.';
  if (adimlar.some((i) => i.tur !== 'rota')) return 'Emre elle adım eklenmiş.';
  const emrin = await bagliTablolariSay(db, { tablo: 'uretim_emri', sutun: 'id', deger: emirId, haric: EMIRDE_KALANLAR, ayrica: EMRIN_KAYITLARI });
  if (emrin.some((x) => x.tablo === 'uretim_emri')) return 'Emrin alt partisi ya da ona bağlı başka emir var.';
  if (emrin.length > 0) return kayitVar(emrin.map((x) => yerAdi(x.tablo)));
  const idler = adimlar.map((i) => i.id);
  if ((await s.hazirligiTamamlananEmirler(db, [emirId])).size > 0) return 'Emirde işaretlenmiş kontrol var.';
  // Birleştirilmiş lotun satırı yalnız numarayı tutar, adımla gider; açık lotlar bölmenin kendisidir.
  const lotlu = await kontrolLotluAdimlar(db, idler);
  if (lotlu.size > 0) return lotluEngeli(adimlar.filter((i) => lotlu.has(i.id)).map((i) => i.opNo));
  for (const id of idler) {
    if (await s.isaretliListeVar(db, id)) return 'Emirde işaretlenmiş kontrol var.';
    const l = await bagliTablolariSay(db, { tablo: 'uretim_emirleri_is_emri', sutun: 'id', deger: id, haric: ['emir_adimi'], ayrica: ADIMIN_KAYITLARI });
    if (l.length > 0) return kayitVar(l.map((x) => yerAdi(x.tablo)));
  }
  if ((await s.elleMaddeSayilari(db, idler)).size > 0) return 'Emrin hazırlık listesine elle madde eklenmiş.';
  if (await elleDegisenAdimlar(db, adimlar, await eskiRota(kaynakRevizyonId))) return 'Emrin adımları elle değiştirilmiş.';
  return null;
}

// adet: dağıtılmış emirde bütün partilerin toplamı (ana satırın adedi partilere geçmiştir).
interface Aday { e: s.UstEmirSatiri; adet: number; partiler: number[]; malzemeNo: number; satirId: number; kaynakRevizyonId: number }
// Rota bekleyen, çok katmanlı, bölünmüş ya da elle açılmış emir aday değildir.
async function aday(db: Db, emirId: number, kilitle: boolean): Promise<Aday | null> {
  const e = await s.ustEmirBul(db, emirId, kilitle);
  if (e === null) throw bulunamadi('Üretim emri bulunamadı.');
  if (e.malzemeNo === null || e.siparisSatiriId === null || e.kaynakRotaRevizyonId === null) return null;
  if (e.acilisKaynagi !== 'siparis_onayi' || e.durum !== 'taslak' || e.arsiv || e.rotaBekliyor || e.ustEmirId !== null) return null;
  if ((await s.emrinPatlatmasi(db, emirId)) !== null) return null;
  const partiler = (await s.altPartilerGetir(db, [emirId])).filter((x) => x.durum !== 'iptal');
  return { e, adet: partiler.reduce((t, x) => t + x.adet, e.adet), partiler: partiler.map((x) => x.id), malzemeNo: e.malzemeNo, satirId: e.siparisSatiriId, kaynakRevizyonId: e.kaynakRotaRevizyonId };
}
async function kalemi(db: Db, satirId: number) {
  const satir = (await siparisSatiriOzetleri(db, [satirId])).get(satirId);
  return satir === undefined ? null : (await siparisAyrintisi(db, satir.siparisId)).satirlar.find((k) => k.id === satirId) ?? null;
}
async function karar(db: Db, a: Aday, sira: number, kilitle: boolean, secimler?: ReadonlyMap<number, AltParcaSecimi>) {
  // Emrin açıldığı rota (elle seçilmiş olabilir) korunur, revizyonu yürürlüktekidir.
  const rotaId = await bolmeCozuculeri()?.revizyonunRotasi(db, a.kaynakRevizyonId) ?? null;
  const k = await acilisKararlari(db, [{ kalemSira: sira, malzemeNo: a.malzemeNo, emirTuru: a.e.emirTuru, adet: a.adet, rotaId, secimler }], { kilitle, haricEmirler: [a.e.id, ...a.partiler] });
  return { sonuc: k.sonuclar[0]!, stok: k.stok };
}
const uretilecek = (x: AltParcaSonucu): number => x.karar?.parcalar.filter((p) => p.gereken > 0 && p.secim === 'uret').length ?? 0;

export async function altParcaEkleDurumu(db: Db, emirId: number, eskiRota: EskiRota): Promise<AltParcaEkleDurumu | null> {
  const a = await aday(db, emirId, false);
  if (a === null || bolmeCozuculeri()?.altParca === undefined) return null;
  const kalem = await kalemi(db, a.satirId);
  if (kalem === null) return null;
  const { sonuc: x, stok } = await karar(db, a, kalem.sira, false);
  const eksik = uretilecek(x);
  if (eksik === 0 || x.rota?.revizyonId == null || x.karar === null) return null;
  const engeller = x.karar.engeller.map((g) => `${stok.get(g.malzemeNo)?.kod ?? `#${String(g.malzemeNo)}`} emre giremiyor: ${g.engel}.`);
  const kart = await malzemeOzeti(db, a.malzemeNo);
  return {
    eksik, surum: a.e.surum, revizyon: { id: x.rota.revizyonId, ad: x.rota.ad, harf: x.rota.harf ?? '' },
    engel: engeller.length > 0 ? engeller.join(' ') : await dokunulmus(db, emirId, a.kaynakRevizyonId, eskiRota),
    satir: {
      kalemId: a.satirId, kalemSira: kalem.sira, partiId: a.e.siparisPartiId, malzemeNo: a.malzemeNo, malzemeKodu: kart?.kod ?? null, malzemeAdi: kart?.ad ?? null, emirTuru: a.e.emirTuru,
      adet: a.adet, teslim: a.e.teslim, rota: { ad: x.rota.ad, harf: x.rota.harf ?? '' }, emir: null, atlama: null, altParcalar: { ileti: null, dugumler: x.dugumler },
    },
    altParcaStogu: [...stok].map(([malzemeNo, y]) => ({ malzemeNo, ...y })),
  };
}

// Emri kilitler, koşulları yeniden denetler ve adımlarını siler; adımları çağıran (rota) dönen revizyon ve kararla aynı işlemde kurar.
export async function altParcaEklemeyeHazirla(
  db: Db, emirId: number, g: { surum: number; secimler: ReadonlyMap<number, AltParcaSecimi> }, eskiRota: EskiRota,
): Promise<{ revizyonId: number; malzemeNo: number; emirTuru: s.UstEmirSatiri['emirTuru']; stoktanDugumler: string[]; uyarilar: string[] }> {
  const a = await aday(db, emirId, true);
  if (a !== null && a.e.surum !== g.surum) throw eskiSurum();
  const kalem = a === null ? null : await kalemi(db, a.satirId);
  if (a === null || kalem === null) throw cakisma(ALT_PARCA_GEREKMIYOR);
  const engel = await dokunulmus(db, emirId, a.kaynakRevizyonId, eskiRota);
  if (engel !== null) throw cakisma(`${engel} Alt parçalar eklenemez.`);
  const { sonuc: x } = await karar(db, a, kalem.sira, true, g.secimler);
  if (x.rota?.revizyonId == null || x.karar === null) throw cakisma(ALT_PARCA_GEREKMIYOR);
  if (!x.karar.cokKatmanli) throw gecersiz(x.karar.engeller.length > 0 ? x.uyarilar.slice(0, x.karar.engeller.length).join(' ') : ALT_PARCA_SECILMEDI);
  for (const i of await s.isEmirleriGetir(db, [emirId])) await bekleyeniSil(db, i.id);
  return { revizyonId: x.rota.revizyonId, malzemeNo: a.malzemeNo, emirTuru: a.e.emirTuru, stoktanDugumler: [...x.karar.stoktanDugumler], uyarilar: x.uyarilar };
}
