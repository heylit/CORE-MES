import { kayitNoktasi, type Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { AltParcaDugumu, AltParcaSecimi } from '#paylasilan/alt-parca-karari.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { SiparisAcilisiCevabi, SiparisAcilisiSonucu } from '#paylasilan/sozlesme/siparis-acilisi.ts';
import type { EmirTuru } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { malzemeOzeti } from '../malzemeler/disari.ts';
import { projeKoduIleBul, projeSecenekleri, projeyeSiparisEkle, siparisinProjeleri, siparistenProjeAc } from '../projeler/disari.ts';
import { siparisAyrintisi, siparisKilitliAyrinti, siparisSatiriOzetleri } from '../siparisler/disari.ts';
import type { SiparisDurumOlayi, SiparisKapandiOlayi, SiparisOnaylandiOlayi } from '../siparisler/disari.ts';
import { adediYaz, adetCozuculeri, bagUyarilari } from './adet-degisimi.ts';
import { musteriDegisimiKorumali } from './emir-musterisi.ts';
import { emirIptalBildir } from './emir-olaylari.ts';
import { emirlerinMalzemeIhtiyaci, rotaBekleyenEmirAc, takvimPartilerineDagit } from './is-emri-servis.ts';
import * as s from './sorgular.ts';
import { altParcaKararlari, type AltParcaIstegi, type AltParcaSonucu } from './siparis-alt-parcalari.ts';
import { fazlaAcilisUyarisi } from './kurallar.ts';
import {
  PROJE_KODU_GECERSIZ, PROJE_KODU_KULLANILIYOR, TAKVIM_ROTA_BEKLIYOR, acilacakPartiler, altParcalarEklenemedi, dokunulmamisMi, eksikAcmaIslemleri, essizKalanUyarisi, bolunmusAdetUyarisi, kapanistaAcikMi, MALZEMESI_VERILMIS, projeKoduGecerliMi,
  projeKoduOnerisi, reworkPartisiUyarisi, siparistenAcilmisMi, takvimDagitimi, takvimDagitimUyarisi, yenidenEsle, taslakKalmaNedeni, yetkiEksikIletisi, type AcilisPartisi,
} from './siparis-acilisi-kurallar.ts';
import { kalemdeKalanlar } from './siparis-adedi-kurallar.ts';

// 3272: sipariş onaylanınca proje ve her kalem partisi için taslak emir. Rota modülü bu modülün üstündedir (ADR 0006); emrin rotası ve
// rotadan emir açma kablolama.ts'te kaydedilen çözücüden gelir. Emir taşıyan satın alma ve stok bağları da öyle (iki modül de bunu ithal eder).
// 3296: secilenRotaId partide elle seçilen rotadır (elle: kullanıldı mı); revizyonunRotasi bölmede emrin rotasını bulur.
export interface SiparisAcilisiRotasi { rotaId: number; ad: string; harf: string | null; revizyonId: number | null; elle: boolean; seriyeDustu?: boolean }
export interface SiparisAcilisiCozuculeri {
  turunRotasi: (db: Db, malzemeNo: number, emirTuru: EmirTuru, secilenRotaId?: number | null) => Promise<SiparisAcilisiRotasi | null>;
  revizyonunRotasi: (db: Db, revizyonId: number) => Promise<number | null>;
  emreKopyala: (db: Db, kullanici: Kullanici, revizyonId: number, g: {
    adet: number; teslim: string | null; baslangic?: string | null; oncelik: number; taslak: boolean; projeId: number | null; siparisSatiriId: number | null; iadeSiparisSatiriId?: number | null;
    siparisPartiId: number | null; emirTuru: EmirTuru; aciklama?: string | null; telafiKaynakEmirId?: number | null;
    cokKatmanli?: boolean; stoktanDugumler?: readonly string[];
  }) => Promise<{ uretimEmriId: number }>;
  // tedarik: satın alma siparişi aşamasında (kilitler); talep: yalnız talep aşamasında (uyarır, 3272-2); stok: fişi olan (kilitler);
  // istasyon: malzemesi istasyona yolda ya da teslim alınmış (kilitler; emir kapansa malzeme istasyonda işsiz kalırdı).
  emirBaglari: (db: Db, emirIdleri: readonly number[]) => Promise<{ tedarik: ReadonlySet<number>; talep: ReadonlySet<number>; stok: ReadonlySet<number>; istasyon: ReadonlySet<number> }>;
  // 3296 (Risk K1): emre stoktan ayrılmış malzeme var mı; bölmede ayrı emir açılırken ana emrin rezervesi yeni emre geçmez.
  rezervesiVar?: (db: Db, emirId: number) => Promise<boolean>;
  // 5666: emrin alt parçaları (Rota) ve yeni işe kalan stok (Stok). Kayıtlı değilse emir tek katmanlı açılır.
  altParca?: {
    // Rotası yazılmış olanlar; rotasız girdi satın alınandır, alt parça sayılmaz.
    rotalilar: (db: Db, malzemeNolari: readonly number[]) => Promise<number[]>;
    agac: (db: Db, revizyonId: number, emirTuru: EmirTuru) => Promise<{ ileti: string | null; dugumler: AltParcaDugumu[] }>;
    serbest: (db: Db, malzemeNolari: readonly number[], g: {
      haricEmirler?: readonly number[]; ekKalemler?: readonly { satirId: number; malzemeNo: number; miktar: number }[];
    }) => Promise<Map<number, { serbest: number; bekleyen: number }>>;
    // Emrin henüz verilmemiş, kendisine de ayrılmamış ihtiyacı (5688).
    bekledigi: (db: Db, malzemeNolari: readonly number[], emirIdleri: readonly number[]) => Promise<{ emirId: number; malzemeNo: number; miktar: number }[]>;
  };
}
let cozucu: SiparisAcilisiCozuculeri | null = null;
export function siparisAcilisiCozuculeriKaydet(c: SiparisAcilisiCozuculeri | null): void { cozucu = c; }
// 3296-2 a: bölme rotası aynı çözücüyü kullanır; kayıtlı değilse (kablolamasız test) bölme rotaya bakmaz.
export const bolmeCozuculeri = (): SiparisAcilisiCozuculeri | undefined => cozucu ?? undefined;
// 5693: açık emre yeni girecek parçaların serbest stoğu; stok bağlı değilse boş harita.
export async function parcalarinSerbestStogu(db: Db, malzemeNolari: readonly number[], emirId: number): Promise<Map<number, number>> {
  const l = malzemeNolari.length === 0 ? undefined : await cozucu?.altParca?.serbest(db, malzemeNolari, { haricEmirler: [emirId] });
  return new Map([...(l ?? [])].map(([m, x]) => [m, x.serbest]));
}
function cozuculer(): SiparisAcilisiCozuculeri {
  if (cozucu === null) throw new Error('Sipariş açılışı için rota ve bağ çözücüsü kayıtlı değil (kablolama.ts).');
  return cozucu;
}

export const ayarAcik = (db: Db): Promise<boolean> => sistemAyariOku(db, 'uretim-emirleri.siparis-onayinda-ac');
const URETILEBILIR: readonly string[] = ['mamul', 'yarimamul'];

async function onerilenKod(db: Db, siparisNo: string): Promise<string> {
  const kullanilan = new Set<string>();
  for (let n = 0; n < 50; n++) {
    const aday = projeKoduOnerisi(siparisNo, (k) => kullanilan.has(k));
    if ((await projeKoduIleBul(db, aday)) === null) return aday;
    kullanilan.add(aday);
  }
  throw cakisma(PROJE_KODU_KULLANILIYOR);
}

export async function uretilebilirMi(db: Db, malzemeNo: number): Promise<boolean> {
  const m = await malzemeOzeti(db, malzemeNo);
  return m !== null && m.onayDurumu === 'aktif' && URETILEBILIR.includes(m.tur);
}

interface Durum {
  siparis: Awaited<ReturnType<typeof siparisAyrintisi>>;
  proje: { id: number; kod: string; ad: string } | null;
  partiler: AcilisPartisi[];
  emirler: s.SiparisEmriSatiri[];
}

// Kalemlerin emirleri ve bu siparişten çözülmüş olanlar. Geldiği sipariş yazılmadan çözülmüş eski emir, projenin tek siparişi buysa onundur;
// birden çok siparişi olan projede kimin olduğu bilinmez, dokunulmaz.
const siparisinEmirleri = (
  db: Db, siparis: { id: number; satirlar: readonly { id: number }[] }, projeler: Awaited<ReturnType<typeof siparisinProjeleri>>,
): Promise<s.SiparisEmriSatiri[]> => s.siparisEmirleri(db, siparis.satirlar.map((k) => k.id), {
  siparisId: siparis.id, sahipsizProjeleri: projeler.filter((p) => p.siparisIdleri.every((x) => x === siparis.id)).map((p) => p.id),
});

async function durumOku(db: Db, siparisId: number): Promise<Durum> {
  const siparis = await siparisAyrintisi(db, siparisId);
  const projeler = await siparisinProjeleri(db, siparisId);
  // 4612 D3: siparişin kendi projesi önce gelir; bağlı kalem projeleri de aynı listededir.
  const aktif = projeler.filter((p) => p.durum === 'aktif');
  const proje = aktif.find((p) => p.id === siparis.proje?.id) ?? aktif[0] ?? null;
  const uretilir = new Map<number, boolean>();
  for (const no of new Set(siparis.satirlar.map((k) => k.malzemeNo))) uretilir.set(no, await uretilebilirMi(db, no));
  const partiler = acilacakPartiler(siparis.satirlar, siparis.termin, (no) => uretilir.get(no) === true);
  const emirler = await siparisinEmirleri(db, siparis, projeler);
  return { siparis, proje: proje === null ? null : { id: proje.id, kod: proje.kod, ad: proje.ad }, partiler, emirler };
}

// Partinin emri: aynı kalem ve partideki açık emir; partisiz eski emir (acil sipariş yolu) bütün kalemi karşılar.
function partininEmri(d: Durum, p: AcilisPartisi): s.SiparisEmriSatiri | null {
  const kalemin = d.emirler.filter((e) => e.siparisSatiriId === p.kalemId && e.durum !== 'iptal');
  return kalemin.find((e) => e.siparisPartiId === p.partiId) ?? kalemin.find((e) => e.siparisPartiId === null) ?? null;
}

// 4323 a: açılmış, açık ve dağıtılmamış (açık alt partisi yok) emrin takvimi dağıtılacak durumdaysa uyarı; neden okumadan çıkar.
function dagitimUyarisi(p: AcilisPartisi, e: s.SiparisEmriSatiri): string | null {
  const d = takvimDagitimi(p.takvim);
  if (d === null || e.altVar || e.durum === 'iptal' || e.durum === 'bitti') return null;
  return takvimDagitimUyarisi(p.kalemSira, 'ihlal' in d ? d.ihlal : e.rotaBekliyor ? TAKVIM_ROTA_BEKLIYOR : 'emir dağıtılmadı', e.cokKatmanli);
}

const cokKatmanliMi = async (db: Db, emirId: number): Promise<boolean> => (await s.emrinPatlatmasi(db, emirId)) !== null;
// 4323 a: takvimli kalemin emri açılış işleminde partilere dağıtılır; ret kayıt noktasıyla geri alınır, onay ve emir kalır, uyarı döner.
async function takvimeDagit(db: Db, kullanici: Kullanici, emirId: number, p: Pick<AcilisPartisi, 'takvim' | 'kalemSira'>, rotaBekliyor: boolean, uyarilar: string[]): Promise<void> {
  const d = takvimDagitimi(p.takvim);
  if (d === null) return;
  if ('ihlal' in d || rotaBekliyor) {
    uyarilar.push(takvimDagitimUyarisi(p.kalemSira, 'ihlal' in d ? d.ihlal : TAKVIM_ROTA_BEKLIYOR, await cokKatmanliMi(db, emirId)));
    return;
  }
  const r = await kayitNoktasi(db, () => takvimPartilerineDagit(db, kullanici, emirId, d.partiler, bolmeCozuculeri()));
  if (!r.tamam) uyarilar.push(takvimDagitimUyarisi(p.kalemSira, r.hata.message, await cokKatmanliMi(db, emirId)));
}

const acilisProjeleri = (d: Durum, projeId: number | null): Set<number | null> => new Set([projeId, ...d.siparis.satirlar.map((k) => k.proje?.id ?? projeId)]);
type AcilirParti = AcilisPartisi & { adet: number };
async function acilisEslesmesi(db: Db, d: Durum, projeId: number | null, yalnizKalemler?: readonly number[]) {
  const eksikler = d.partiler.filter((p): p is AcilirParti => p.atlama === null && p.adet !== null && partininEmri(d, p) === null
    && (yalnizKalemler === undefined || yalnizKalemler.includes(p.kalemId)));
  const siparisProjeleri = acilisProjeleri(d, projeId);
  const cozulmus = yalnizKalemler !== undefined ? [] : d.emirler.filter((e) => e.siparisSatiriId === null && e.durum === 'taslak' && !e.arsiv
    && (e.cozulenSiparisId !== null || siparisProjeleri.has(e.projeId)));
  const esle = yenidenEsle(eksikler, cozulmus);
  // Beklerken satın alması, stoğu ya da partisi olan emir eşsiz kalsa da iptal olmaz; taslak bekler, kişi karar verir.
  const essiz = cozulmus.filter((e) => esle.iptal.includes(e.id));
  const iptal = (await dokunulmamisEmirler(db, essiz)).map((e) => e.id);
  // Çözülmüş "Rework" emri partisine yeniden bağlanır; yalnız yeni emir gerektiren parti emirsiz geçer.
  return { bagla: esle.bagla, iptal, kalan: essiz.filter((e) => !iptal.includes(e.id)), ac: esle.ac.filter((p) => p.emirTuru !== 'rework'), reworkler: esle.ac.filter((p) => p.emirTuru === 'rework') };
}

const projeAdi = (d: Durum): string => `${d.siparis.firmaAd ?? ''} ${d.siparis.no}`.trim().slice(0, 200);

async function acilmisAltParcalar(db: Db, emirIdleri: readonly number[]): Promise<Map<number, { altParca: { uretilen: number; stoktan: number } }>> {
  const l = await s.emirlerinAltParcalari(db, emirIdleri);
  const rotali = new Set(await cozuculer().altParca?.rotalilar(db, [...new Set(l.flatMap((x) => x.girdiler))]) ?? []);
  return new Map(l.flatMap((x) => {
    const stoktan = x.girdiler.filter((m) => rotali.has(m)).length;
    return x.uretilen.length + stoktan === 0 ? [] : [[x.emirId, { altParca: { uretilen: x.uretilen.length, stoktan } }] as const];
  }));
}

// Onay penceresi ve "Proje ve emirler" kartı: açılacak ya da açılmış proje ve her partinin emri, rotası ve atlama nedeni.
export async function siparisAcilisiDurumu(db: Db, kullanici: Kullanici, siparisId: number): Promise<SiparisAcilisiCevabi> {
  const d = await durumOku(db, siparisId);
  const r = cozuculer();
  const satirlar = [];
  const kalemler = new Map(d.siparis.satirlar.map((k) => [k.id, k]));
  const esle = await acilisEslesmesi(db, d, d.proje?.id ?? null);
  const reworkler = new Set<AcilisPartisi>(esle.reworkler);
  // Sipariş henüz onaylı değilken kendi "stoktan" kalemleri de sayılır: onaydan sonra o stoğu onlar bekler.
  const alt = await acilisKararlari(db, esle.ac, {
    kilitle: false, haricEmirler: esle.iptal,
    ekKalemler: d.siparis.satirlar.filter((k) => k.karsilama === 'stok').map((k) => ({ satirId: k.id, malzemeNo: k.malzemeNo, miktar: Number(k.miktar) })),
  });
  const altlari = new Map<AcilisPartisi, AltParcaSonucu>(esle.ac.map((p, i) => [p, alt.sonuclar[i]!]));
  const emirleri = new Map(d.partiler.map((p) => [p, partininEmri(d, p)]));
  const acilmisAlt = await acilmisAltParcalar(db, [...emirleri.values()].flatMap((e) => (e === null ? [] : [e.id])));
  for (const p of d.partiler) {
    const emir = emirleri.get(p) ?? null;
    const atlama = p.atlama ?? (reworkler.has(p) ? 'rework' as const : null);
    const a = altlari.get(p);
    const rota = a !== undefined ? a.rota : atlama === null ? await r.turunRotasi(db, p.malzemeNo, p.emirTuru, p.rotaId) : null;
    const k = kalemler.get(p.kalemId);
    satirlar.push({
      kalemId: p.kalemId, kalemSira: p.kalemSira, partiId: p.partiId, malzemeNo: p.malzemeNo, malzemeKodu: k?.malzemeKodu ?? null,
      malzemeAdi: k?.malzemeAdi ?? null, emirTuru: p.emirTuru, adet: p.adet, teslim: p.teslim,
      rota: rota?.revizyonId == null ? null : { ad: rota.ad, harf: rota.harf ?? '', elle: rota.elle, elleDustu: p.rotaId !== null && !rota.elle, seriyeDustu: rota.seriyeDustu === true },
      emir: emir === null ? null : { id: emir.id, no: emir.emirNo, durum: emir.durum, rotaBekliyor: emir.rotaBekliyor, ...acilmisAlt.get(emir.id) },
      atlama,
      takvim: p.takvim.map((t) => ({ id: t.id, adet: t.adet, termin: t.termin })),
      dagitimUyarisi: emir === null ? null : dagitimUyarisi(p, emir),
      ...(a === undefined || (a.ileti === null && a.dugumler.length === 0) ? {} : { altParcalar: { ileti: a.ileti, dugumler: a.dugumler } }),
    });
  }
  return {
    acik: await ayarAcik(db),
    proje: d.proje === null
      ? { id: null, kod: await onerilenKod(db, d.siparis.no), ad: projeAdi(d), bitis: d.siparis.termin }
      : { id: d.proje.id, kod: d.proje.kod, ad: d.proje.ad, bitis: null },
    adayProjeler: d.proje !== null || d.siparis.firmaId === null
      ? [] : (await projeSecenekleri(db, { firmaId: d.siparis.firmaId })).map((p) => ({ id: p.id, kod: p.kod, ad: p.ad })),
    satirlar,
    altParcaStogu: [...alt.stok].map(([malzemeNo, x]) => ({ malzemeNo, ...x })),
    eksikIslemler: eksikAcmaIslemleri((i) => islemVarMi(kullanici, i as Islem)),
    geriAlmaUyarilari: await geriAlmaUyarilari(db, d.emirler),
    ...(d.siparis.durum === 'onayli' ? { kapanis: await kapanisOnizlemesi(db, d) } : {}),
  };
}

// 3272-2: kalemden çözülecek ya da iptal olacak (dokunulmamış) emirlerin talep ve hazırlık uyarısı; kilitleyen bağı olan emir burada yoktur.
async function geriAlmaUyarilari(db: Db, emirler: readonly s.SiparisEmriSatiri[]): Promise<SiparisAcilisiCevabi['geriAlmaUyarilari']> {
  return (await uyarilariyla(db, await cozulecekler(db, emirler))).flatMap(({ e, nedenler }) => (nedenler.length === 0 ? [] : [{ emirId: e.id, emirNo: e.emirNo, nedenler }]));
}
async function uyarilariyla(db: Db, dokunulmamis: readonly s.SiparisEmriSatiri[]): Promise<{ e: s.SiparisEmriSatiri; nedenler: ('talep' | 'hazirlik')[] }[]> {
  if (dokunulmamis.length === 0) return [];
  const idler = dokunulmamis.map((e) => e.id);
  const { talep } = await cozuculer().emirBaglari(db, idler);
  const hazirlik = await s.hazirligiTamamlananEmirler(db, idler);
  return dokunulmamis.map((e) => ({ e, nedenler: [...(talep.has(e.id) ? ['talep' as const] : []), ...(hazirlik.has(e.id) ? ['hazirlik' as const] : [])] }));
}

// 5819: kapatma penceresinin iki listesi; iptal olacaklar kapanışın iptal ettikleriyle aynı ölçüttendir. Projedeki kalemsiz emir sayılmaz:
// aynı projedeki başka siparişin bekleyen emri olabilir.
async function kapanisOnizlemesi(db: Db, d: Durum): Promise<NonNullable<SiparisAcilisiCevabi['kapanis']>> {
  const adlar = new Map(d.siparis.satirlar.map((k) => [k.id, k.malzemeAdi]));
  const acik = [...d.emirler.filter((e) => e.siparisSatiriId !== null), ...await s.kalemlerinIadeEmirleri(db, [...adlar.keys()])].filter(kapanistaAcikMi);
  const iptal = await dokunulmamisEmirler(db, acik);
  const iptalIdleri = new Set(iptal.map((e) => e.id));
  const kalan = acik.filter((e) => !iptalIdleri.has(e.id));
  const bag = await cozuculer().emirBaglari(db, kalan.filter((e) => e.durum === 'taslak').map((e) => e.id));
  const satir = (e: s.SiparisEmriSatiri) => ({ emirId: e.id, emirNo: e.emirNo, malzemeAdi: adlar.get(e.siparisSatiriId ?? e.iadeSiparisSatiriId ?? 0) ?? null });
  return {
    iptalOlacak: (await uyarilariyla(db, iptal)).map(({ e, nedenler }) => ({ ...satir(e), nedenler })),
    acikKalacak: kalan.map((e) => ({ ...satir(e), durum: e.durum, neden: taslakKalmaNedeni({ ...e, tedarikVar: bag.tedarik.has(e.id), stokVar: bag.stok.has(e.id), istasyonVar: bag.istasyon.has(e.id) }) })),
  };
}

// Kalemin partisine siparişten taslak emir: yürürlükteki rotayla (partide elle seçilen önce gelir), rota yoksa rota bekler. Teslim kalemin
// terminine bağlıdır.
export interface AcilacakEmir {
  kalemId: number; partiId: number | null; malzemeNo: number; emirTuru: EmirTuru; adet: number; rotaId: number | null; projeId: number | null;
  // 5818: kalemin müşteriden dönen parçası yerine; emir kaleme bağlanmaz, işaretlenir.
  iadeYerine?: boolean;
}
// 5666: alt, acilisKararlari'nın bu emir için verdiği karardır (yazmadan önce, bütün emirler için birlikte hesaplanır). Çok katmanlı
// açılamayan emir tek katmanlı açılır, onay durmaz.
export async function kaleminEmriniAc(
  db: Db, kullanici: Kullanici, p: AcilacakEmir, alt: AltParcaSonucu, kalemSira: number, uyarilar: string[],
): Promise<{ uretimEmriId: number; rotaBekliyor: boolean }> {
  const r = cozuculer();
  const rota = alt.rota;
  uyarilar.push(...alt.uyarilar);
  const baslik = { adet: p.adet, teslim: null, oncelik: 3, taslak: true as const, projeId: p.projeId, siparisSatiriId: p.iadeYerine === true ? null : p.kalemId, ...(p.iadeYerine === true ? { iadeSiparisSatiriId: p.kalemId } : {}), siparisPartiId: p.partiId, emirTuru: p.emirTuru };
  if (rota?.revizyonId == null) return { ...await rotaBekleyenEmirAc(db, kullanici, { ...baslik, malzemeNo: p.malzemeNo }), rotaBekliyor: true };
  const revizyonId = rota.revizyonId;
  let uretimEmriId: number | null = null;
  if (alt.karar?.cokKatmanli === true) {
    const { stoktanDugumler } = alt.karar;
    const a = await kayitNoktasi(db, () => r.emreKopyala(db, kullanici, revizyonId, { ...baslik, cokKatmanli: true, stoktanDugumler }));
    if (a.tamam) uretimEmriId = a.deger.uretimEmriId;
    else uyarilar.push(altParcalarEklenemedi(kalemSira, a.hata.message));
  }
  uretimEmriId ??= (await r.emreKopyala(db, kullanici, revizyonId, baslik)).uretimEmriId;
  if (p.iadeYerine !== true) await s.acilisKaynagiYaz(db, uretimEmriId);
  return { uretimEmriId, rotaBekliyor: false };
}
export const acilisKararlari = (db: Db, istekler: readonly AltParcaIstegi[], g: Parameters<typeof altParcaKararlari>[3]): ReturnType<typeof altParcaKararlari> =>
  altParcaKararlari(db, cozuculer(), istekler, g);
export const acilisRotasi = (db: Db, malzemeNo: number, emirTuru: EmirTuru, rotaId: number | null): Promise<SiparisAcilisiRotasi | null> =>
  cozuculer().turunRotasi(db, malzemeNo, emirTuru, rotaId);

// UE-SA-02, UE-SA-05, UE-SA-06: projesi yoksa açılır, eksik partilerin emri açılır ya da çözülmüş emir yeniden bağlanır. Onayla aynı
// işlemdedir: bir emir açılamazsa onay da yazılmaz. Var olan proje ve emir ikinci kez açılmaz.
// yalnizKalemler (4763): onaylı siparişe sonradan eklenen kalemler. Kişinin iptal ettiği emir yeniden açılmaz, siparişten çözülmüş emre dokunulmaz.
interface ProjeSecimi { projeKodu?: string | undefined; projeId?: number | undefined; altParcaSecimleri?: readonly AltParcaSecimSatiri[] | undefined }
type AltParcaSecimSatiri = NonNullable<SiparisOnaylandiOlayi['altParcaSecimleri']>[number];
const partininSecimleri = (secimler: readonly AltParcaSecimSatiri[] | undefined, p: { kalemId: number; partiId: number | null }): Map<number, AltParcaSecimi> =>
  new Map((secimler ?? []).filter((x) => x.kalemId === p.kalemId && x.partiId === p.partiId).map((x) => [x.malzemeNo, x.secim]));
type Eslesme = Awaited<ReturnType<typeof acilisEslesmesi>>;
// Adedi değişecek ve iptal olacak emirlerin ayırma kilitleri ilk yazmadan önce tek sırada alınır: emir emir alınsaydı malzeme sırası
// başka işlerinkiyle ters düşebilirdi. Malzemesi verilmiş olanlar döner.
async function adetIcinKilitle(db: Db, emirler: ReadonlyMap<number, s.SiparisEmriSatiri>, esle: Eslesme): Promise<ReadonlySet<number>> {
  const degisen = esle.bagla.filter((b) => { const e = emirler.get(b.emirId); return e !== undefined && !e.altVar && e.adet !== b.parti.adet; });
  const idler = [...degisen.map((b) => b.emirId), ...esle.iptal].sort((a, b) => a - b);
  if (idler.length === 0) return new Set();
  const c = adetCozuculeri();
  const ihtiyac = await emirlerinMalzemeIhtiyaci(db, idler);
  const malzemeler = new Set([...ihtiyac.values()].flatMap((l) => (l ?? []).map((x) => x.malzemeNo)));
  for (const id of idler) for (const m of (await c.ayrilanlar(db, id)).keys()) malzemeler.add(m);
  const verilmis = new Set<number>();
  for (const id of idler) if (await c.malzemeCiktiMi(db, id, [...malzemeler], true)) verilmis.add(id);
  return verilmis;
}

// Kilitten önce okunan emir bu arada plana alınmış, adedi değişmiş ya da malzemesi yola çıkmış olabilir; eşleşme kilitli hâliyle kurulur.
async function kilitliEslesme(db: Db, d: Durum, projeId: number, yalnizKalemler?: readonly number[]) {
  const kilitli = new Map((await s.siparisEmirleriKilitle(db, d.emirler.filter((e) => e.siparisSatiriId === null).map((e) => e.id))).map((e) => [e.id, e]));
  d.emirler = d.emirler.map((e) => kilitli.get(e.id) ?? e);
  const esle = await acilisEslesmesi(db, d, projeId, yalnizKalemler);
  return { kilitli, esle, verilmis: await adetIcinKilitle(db, kilitli, esle) };
}

// Emrin adedi kaleme uyar; iz, stok ve plan haberi öteki adet yollarıyla aynı yazımdan gelir (4474, 4895). Onay hiçbir uyarıda durmaz.
async function adediUydur(db: Db, kullanici: Kullanici, siparisNo: string, e: s.SiparisEmriSatiri, adet: number, malzemesiVerilmis: boolean): Promise<string[]> {
  if (e.adet === adet) return [];
  if (e.altVar) return [`${e.emirNo}: ${bolunmusAdetUyarisi(e.adet, adet)}`];
  const guncel = await s.ustEmirBul(db, e.id);
  if (guncel === null) return [];
  await adediYaz(db, guncel, { adet, neden: `Sipariş ${siparisNo} yeniden onaylandı.`, kisiId: kullanici.id, ayrilanKalsin: malzemesiVerilmis });
  return [...(malzemesiVerilmis ? [MALZEMESI_VERILMIS] : []), ...await bagUyarilari(db, guncel, adet, adetCozuculeri())].map((u) => `${e.emirNo}: ${u}`);
}

async function ac(
  db: Db, kullanici: Kullanici, siparisId: number, { projeKodu, projeId: secilen, altParcaSecimleri, yalnizKalemler }: ProjeSecimi & { yalnizKalemler?: readonly number[] | undefined },
): Promise<SiparisAcilisiSonucu> {
  const d = await durumOku(db, siparisId);
  const on = await acilisEslesmesi(db, d, d.proje?.id ?? null, yalnizKalemler);
  const uyarilar = on.reworkler.map((p) => reworkPartisiUyarisi(p.kalemSira, p.adet));
  // Partisi "Rework" diye emirsiz geçen siparişin karşılıksız kalan taslağı yine iptal edilir.
  const bosta = on.reworkler.length > 0 && on.iptal.length > 0;
  if (d.proje !== null && on.ac.length === 0 && on.bagla.length === 0 && !bosta) {
    const { esle: son } = on.iptal.length === 0 ? { esle: on } : await kilitliEslesme(db, d, d.proje.id, yalnizKalemler);
    for (const id of son.iptal) await iptalEt(db, kullanici, id);
    return { projeId: d.proje.id, acilan: 0, baglanan: 0, uyarilar: [...uyarilar, ...son.kalan.map((e) => essizKalanUyarisi(e.emirNo))] };
  }
  const eksik = eksikAcmaIslemleri((i) => islemVarMi(kullanici, i as Islem));
  if (eksik.length > 0) throw yetkiYok(yetkiEksikIletisi(eksik));
  let projeId = d.proje?.id ?? null;
  // 4020 c: seçilen var olan projeye sipariş eklenir (kurallar Projeler'de: aynı firma, aktif proje, onaylı sipariş).
  if (projeId === null && secilen !== undefined) projeId = (await projeyeSiparisEkle(db, kullanici, secilen, siparisId)).projeId;
  if (projeId === null) {
    const kod = projeKodu === undefined ? await onerilenKod(db, d.siparis.no) : projeKodu.toLocaleUpperCase('tr').replaceAll('İ', 'I');
    if (!projeKoduGecerliMi(kod)) throw dogrulama(PROJE_KODU_GECERSIZ, 'projeKodu');
    if ((await projeKoduIleBul(db, kod)) !== null) throw cakisma(PROJE_KODU_KULLANILIYOR);
    projeId = (await siparistenProjeAc(db, kullanici, siparisId, {
      kod, ad: projeAdi(d), baslangic: null, bitis: null, aciklama: 'Sipariş onayıyla açıldı.', butceTutari: null, butceParaBirimi: null,
    })).projeId;
  }
  const { kilitli, esle, verilmis } = await kilitliEslesme(db, d, projeId, yalnizKalemler);
  // 4370 madde 4: açılan ve bağlanan partiler kalemi aşarsa kalem başına uyarı (açılış durmaz); telafi ve rework partisi kaleme sayılmaz.
  const yeniAdet = new Map<number, number>();
  for (const p of [...esle.bagla.map((b) => b.parti), ...esle.ac]) {
    if (p.emirTuru !== 'telafi' && p.emirTuru !== 'rework') yeniAdet.set(p.kalemId, (yeniAdet.get(p.kalemId) ?? 0) + p.adet);
  }
  const acikAdet = new Map((yeniAdet.size === 0 ? [] : await s.satirlarinGelirAdetleri(db, [...yeniAdet.keys()])).map((x) => [x.satirId, Number(x.adet)]));
  const kalemProjesi = (kalemId: number): number => d.siparis.satirlar.find((k) => k.id === kalemId)?.proje?.id ?? projeId;
  const projeleri = acilisProjeleri(d, projeId);
  for (const b of esle.bagla) {
    await musteriDegisimiKorumali(db, () => s.kalemeBagla(db, b.emirId, {
      satirId: b.parti.kalemId, partiId: b.parti.partiId, teslim: b.parti.teslim,
      projeId: projeleri.has(kilitli.get(b.emirId)?.projeId ?? null) ? null : kalemProjesi(b.parti.kalemId),
    }));
  }
  for (const b of esle.bagla) {
    uyarilar.push(...await adediUydur(db, kullanici, d.siparis.no, kilitli.get(b.emirId)!, b.parti.adet, verilmis.has(b.emirId)));
  }
  for (const id of esle.iptal) await iptalEt(db, kullanici, id);
  uyarilar.push(...esle.kalan.map((e) => essizKalanUyarisi(e.emirNo)));
  const alt = await acilisKararlari(db, esle.ac.map((p) => ({ ...p, secimler: partininSecimleri(altParcaSecimleri, p) })), {
    kilitle: true, eskiler: esle.bagla.map((b) => ({ emirId: b.emirId, kalemSira: b.parti.kalemSira })),
  });
  uyarilar.push(...[...alt.eskiUyarilari.values()].flat());
  // Stok hesabından sonra dağıtılır: hesap yeniden bağlanan emri kendi numarasıyla tanır.
  for (const b of esle.bagla) {
    const [e] = await s.siparisEmirleriKilitle(db, [b.emirId]);
    await takvimeDagit(db, kullanici, b.emirId, b.parti, e?.rotaBekliyor ?? false, uyarilar);
  }
  for (const [i, p] of esle.ac.entries()) {
    const { uretimEmriId, rotaBekliyor } = await kaleminEmriniAc(db, kullanici, { ...p, projeId: kalemProjesi(p.kalemId) }, alt.sonuclar[i]!, p.kalemSira, uyarilar);
    await takvimeDagit(db, kullanici, uretimEmriId, p, rotaBekliyor, uyarilar);
  }
  for (const k of d.siparis.satirlar) {
    const yeni = yeniAdet.get(k.id);
    const u = yeni === undefined ? null : fazlaAcilisUyarisi(Number(k.miktar), acikAdet.get(k.id) ?? 0, yeni, 'seri');
    if (u !== null) uyarilar.push(`Kalem ${String(k.sira)}: ${u}`);
  }
  return { projeId, acilan: esle.ac.length, baglanan: esle.bagla.length, uyarilar };
}

// Sipariş onaylandı olayı (kablolama.ts bağlar). Ayar kapalıysa hiçbir şey açılmaz.
export async function siparisOnaylandiAc(db: Db, olay: SiparisOnaylandiOlayi): Promise<void> {
  if (!(await ayarAcik(db))) return;
  const r = await ac(db, olay.kullanici, olay.siparisId, {
    projeKodu: olay.projeKodu, projeId: olay.projeId, altParcaSecimleri: olay.altParcaSecimleri, yalnizKalemler: olay.yalnizKalemler,
  });
  olay.uyarilar?.push(...r.uyarilar ?? []);
}

// Ayar kapalıyken ya da ayar açılmadan önce onaylanmış sipariş için aynı açılış; yalnız onaylı siparişte.
export const SIPARIS_ONAYLI_DEGIL = 'Proje ve emirler yalnız onaylı siparişte açılır.';
export async function siparisAcilisiYap(db: Db, kullanici: Kullanici, siparisId: number, secim: ProjeSecimi): Promise<SiparisAcilisiSonucu> {
  // Sipariş satırı işlem sonuna dek kilitli: eşzamanlı iki açma ya da açmayla yarışan "onayı geri al" sırayla yürür, emir çiftlenmez
  // (uretim_emri.siparis_parti_id tekil değildir; tekrar engeli bu kilit ve partininEmri okumasıdır).
  const sp = await siparisKilitliAyrinti(db, siparisId).catch(() => null);
  if (sp === null) throw bulunamadi('Sipariş bulunamadı.');
  if (sp.durum !== 'onayli') throw cakisma(SIPARIS_ONAYLI_DEGIL);
  return ac(db, kullanici, siparisId, secim);
}

// Satın alma ve stok bağı çözücüden; dokunulmamış (UE-SA-03) olanlar döner.
export async function dokunulmamisEmirler(db: Db, emirler: readonly s.SiparisEmriSatiri[]): Promise<s.SiparisEmriSatiri[]> {
  const adaylar = emirler.filter((e) => siparistenAcilmisMi(e) && e.durum === 'taslak' && !e.arsiv);
  if (adaylar.length === 0) return [];
  const bag = await cozuculer().emirBaglari(db, adaylar.map((e) => e.id));
  return adaylar.filter((e) => dokunulmamisMi({ ...e, tedarikVar: bag.tedarik.has(e.id), stokVar: bag.stok.has(e.id) || bag.istasyon.has(e.id) }));
}

// Onay geri alınınca çözülecekler: partisini dokunulmuş bir emirle paylaşan dokunulmamış emir kalemde kalır (4895 K4).
async function cozulecekler(db: Db, emirler: readonly s.SiparisEmriSatiri[]): Promise<s.SiparisEmriSatiri[]> {
  const dokunulmamis = await dokunulmamisEmirler(db, emirler);
  const kalan = kalemdeKalanlar(emirler, new Set(dokunulmamis.map((e) => e.id)));
  return dokunulmamis.filter((e) => !kalan.has(e.id));
}

async function siparisinKilitliEmirleri(db: Db, siparisId: number): Promise<s.SiparisEmriSatiri[]> {
  const sp = await siparisAyrintisi(db, siparisId);
  const emirler = await siparisinEmirleri(db, sp, await siparisinProjeleri(db, siparisId));
  return s.siparisEmirleriKilitle(db, emirler.map((e) => e.id));
}

export async function iptalEt(db: Db, kullanici: Kullanici, id: number): Promise<void> {
  const [e] = await s.siparisEmirleriKilitle(db, [id]);
  if (e === undefined || e.durum !== 'taslak') return;
  await s.ustIptalYaz(db, id, e.surum);
  await emirIptalBildir(db, { uretimEmriId: id, kisiId: kullanici.id });
}

// 3272-3 a: onayı geri alınan siparişin dokunulmamış emirleri kalemden çözülür; kalem değişebilir, yeniden onayda eşine bağlanır.
export async function siparisOnayiGeriAlindiCoz(db: Db, olay: SiparisDurumOlayi): Promise<void> {
  const emirler = (await cozulecekler(db, await siparisinKilitliEmirleri(db, olay.siparisId))).filter((e) => e.siparisSatiriId !== null);
  if (emirler.length > 0) await s.kalemdenCoz(db, emirler.map((e) => e.id), olay.siparisId);
}

// 3272-3 a: iptal edilen siparişin dokunulmamış emirleri iptal olur (silinmez).
export async function siparisIptalEdildiIptal(db: Db, olay: SiparisDurumOlayi): Promise<void> {
  for (const e of await dokunulmamisEmirler(db, await siparisinKilitliEmirleri(db, olay.siparisId))) await iptalEt(db, olay.kullanici, e.id);
}

// 5819: kapanan sipariş geri açılamaz; başlamamış emri iptaldeki kuralla iptal olur, başkasına dokunulmaz ve kapanış durmaz.
export async function siparisKapandiIptal(db: Db, olay: SiparisKapandiOlayi): Promise<void> {
  const kalemler = (await siparisAyrintisi(db, olay.siparisId)).satirlar.map((k) => k.id);
  const emirler = await s.siparisEmirleriKilitle(db, [...await s.siparisEmirleri(db, kalemler, null), ...await s.kalemlerinIadeEmirleri(db, kalemler)].map((e) => e.id));
  for (const e of await dokunulmamisEmirler(db, emirler)) {
    await iptalEt(db, olay.kullanici, e.id);
    olay.iptalEdilenEmirler.push(e.emirNo);
  }
}

// 5827: verilen emirlerden kesinlikle başka siparişin işi olanlar. Yollarından biri bu siparişe çıkan ya da siparişi bilinmeyen emir girmez.
export async function baskaSiparisinEmirleri(db: Db, siparisId: number, emirIdleri: readonly number[]): Promise<ReadonlySet<number>> {
  const sahipler = await s.emirSiparisSahipleri(db, emirIdleri);
  const satirlar = await siparisSatiriOzetleri(db, sahipler.flatMap((x) => (x.siparisSatiriId === null ? [] : [x.siparisSatiriId])));
  const bunun = new Set(sahipler.filter((x) => (x.siparisId ?? satirlar.get(x.siparisSatiriId!)?.siparisId ?? siparisId) === siparisId).map((x) => x.emirId));
  return new Set(sahipler.flatMap((x) => (bunun.has(x.emirId) ? [] : [x.emirId])));
}

// Sipariş iptal reddi (2103 a) dokunulmamış emri saymaz; kablolama.ts bağlı emir çözücüsünde bunu süzer.
export async function dokunulmamisEmirIdleri(db: Db, emirIdleri: readonly number[]): Promise<ReadonlySet<number>> {
  if (emirIdleri.length === 0) return new Set();
  return new Set((await dokunulmamisEmirler(db, await s.siparisEmirleriKilitle(db, emirIdleri))).map((e) => e.id));
}

// Rota yürürlüğe girince bekleyen emirler (UE-SA-04): taslak, arşivsiz, rota bekleyen; rota modülü kendi kuralıyla uygular.
export { rotaBekleyenEmirler } from './sorgular.ts';

// 5666: rotası yeni yürürlüğe giren bekleyen emrin alt parça kararı; açılıştaki kural, bu andaki stok. Yetkiyi çağıran korur. Kalem sırası
// uyarı metni içindir: siparişe bağlı olmayan emirde emrin numarası yazılır.
export async function bekleyenEmirAltParcalari(db: Db, emirId: number): Promise<{ cokKatmanli: boolean; stoktanDugumler: string[]; uyarilar: string[] }> {
  const e = await s.ustEmirBul(db, emirId);
  if (cozucu === null || e === null || e.malzemeNo === null) return { cokKatmanli: false, stoktanDugumler: [], uyarilar: [] };
  const kalem = await emrinKalemi(db, e.siparisSatiriId);
  const { sonuclar: [x] } = await acilisKararlari(db, [{ kalemSira: kalem?.sira ?? 1, malzemeNo: e.malzemeNo, emirTuru: e.emirTuru, adet: e.adet, rotaId: null }], { kilitle: true, haricEmirler: [emirId] });
  return { cokKatmanli: x?.karar?.cokKatmanli === true, stoktanDugumler: x?.karar?.stoktanDugumler ?? [], uyarilar: x?.uyarilar ?? [] };
}
async function emrinKalemi(db: Db, satirId: number | null) {
  const satir = satirId === null ? null : (await siparisSatiriOzetleri(db, [satirId])).get(satirId) ?? null;
  return satir === null ? null : (await siparisAyrintisi(db, satir.siparisId)).satirlar.find((k) => k.id === satirId) ?? null;
}
// Alt parçalarıyla dolan emir elle bölünmez (1476); teslim takvimi varsa partileri dolduğu işlemde açılır. Döner: açılamayan dağıtımın uyarısı.
export async function bekleyenEmriTakvimeDagit(db: Db, kullanici: Kullanici, emirId: number): Promise<string[]> {
  const e = await s.ustEmirBul(db, emirId);
  const kalem = e === null || e.siparisPartiId !== null ? null : await emrinKalemi(db, e.siparisSatiriId);
  const uyarilar: string[] = [];
  if (e !== null && kalem !== null && Number(kalem.miktar) === e.adet) {
    await takvimeDagit(db, kullanici, emirId, { kalemSira: kalem.sira, takvim: kalem.partiler.length === 0 ? kalem.teslimTakvimi ?? [] : [] }, false, uyarilar);
  }
  return uyarilar;
}
