import { kayitNoktasi, type Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { SiparisAcilisiCevabi, SiparisAcilisiSonucu } from '#paylasilan/sozlesme/siparis-acilisi.ts';
import type { EmirTuru } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { malzemeOzeti } from '../malzemeler/disari.ts';
import { projeKoduIleBul, projeSecenekleri, projeyeSiparisEkle, siparisinProjeleri, siparistenProjeAc } from '../projeler/disari.ts';
import { siparisAyrintisi, siparisKilitliAyrinti } from '../siparisler/disari.ts';
import type { SiparisDurumOlayi, SiparisOnaylandiOlayi } from '../siparisler/disari.ts';
import { musteriDegisimiKorumali } from './emir-musterisi.ts';
import { emirIptalBildir } from './emir-olaylari.ts';
import { rotaBekleyenEmirAc, takvimPartilerineDagit } from './is-emri-servis.ts';
import * as s from './sorgular.ts';
import { fazlaAcilisUyarisi } from './kurallar.ts';
import {
  PROJE_KODU_GECERSIZ, PROJE_KODU_KULLANILIYOR, TAKVIM_ROTA_BEKLIYOR, acilacakPartiler, dokunulmamisMi, eksikAcmaIslemleri, projeKoduGecerliMi,
  projeKoduOnerisi, reworkPartisiUyarisi, takvimDagitimi, takvimDagitimUyarisi, yenidenEsle, yetkiEksikIletisi, type AcilisPartisi,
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
    adet: number; teslim: string | null; baslangic?: string | null; oncelik: number; taslak: boolean; projeId: number | null; siparisSatiriId: number | null;
    siparisPartiId: number | null; emirTuru: EmirTuru; aciklama?: string | null; telafiKaynakEmirId?: number | null;
  }) => Promise<{ uretimEmriId: number }>;
  // tedarik: satın alma siparişi aşamasında (kilitler); talep: yalnız talep aşamasında (uyarır, 3272-2); stok: fişi olan (kilitler).
  emirBaglari: (db: Db, emirIdleri: readonly number[]) => Promise<{ tedarik: ReadonlySet<number>; talep: ReadonlySet<number>; stok: ReadonlySet<number> }>;
  // 3296 (Risk K1): emre stoktan ayrılmış malzeme var mı; bölmede ayrı emir açılırken ana emrin rezervesi yeni emre geçmez.
  rezervesiVar?: (db: Db, emirId: number) => Promise<boolean>;
}
let cozucu: SiparisAcilisiCozuculeri | null = null;
export function siparisAcilisiCozuculeriKaydet(c: SiparisAcilisiCozuculeri | null): void { cozucu = c; }
// 3296-2 a: bölme rotası aynı çözücüyü kullanır; kayıtlı değilse (kablolamasız test) bölme rotaya bakmaz.
export const bolmeCozuculeri = (): SiparisAcilisiCozuculeri | undefined => cozucu ?? undefined;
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

async function durumOku(db: Db, siparisId: number): Promise<Durum> {
  const siparis = await siparisAyrintisi(db, siparisId);
  const projeler = await siparisinProjeleri(db, siparisId);
  // 4612 D3: siparişin kendi projesi önce gelir; bağlı kalem projeleri de aynı listededir.
  const aktif = projeler.filter((p) => p.durum === 'aktif');
  const proje = aktif.find((p) => p.id === siparis.proje?.id) ?? aktif[0] ?? null;
  const uretilir = new Map<number, boolean>();
  for (const no of new Set(siparis.satirlar.map((k) => k.malzemeNo))) uretilir.set(no, await uretilebilirMi(db, no));
  const partiler = acilacakPartiler(siparis.satirlar, siparis.termin, (no) => uretilir.get(no) === true);
  const emirler = await s.siparisEmirleri(db, siparis.satirlar.map((k) => k.id), projeler.map((p) => p.id));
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
  return takvimDagitimUyarisi(p.kalemSira, 'ihlal' in d ? d.ihlal : e.rotaBekliyor ? TAKVIM_ROTA_BEKLIYOR : 'emir dağıtılmadı');
}

// 4323 a: takvimli kalemin emri açılış işleminde partilere dağıtılır; ret kayıt noktasıyla geri alınır, onay ve emir kalır, uyarı döner.
async function takvimeDagit(db: Db, kullanici: Kullanici, emirId: number, p: AcilisPartisi, rotaBekliyor: boolean, uyarilar: string[]): Promise<void> {
  const d = takvimDagitimi(p.takvim);
  if (d === null) return;
  if ('ihlal' in d || rotaBekliyor) {
    uyarilar.push(takvimDagitimUyarisi(p.kalemSira, 'ihlal' in d ? d.ihlal : TAKVIM_ROTA_BEKLIYOR));
    return;
  }
  const r = await kayitNoktasi(db, () => takvimPartilerineDagit(db, kullanici, emirId, d.partiler, bolmeCozuculeri()));
  if (!r.tamam) uyarilar.push(takvimDagitimUyarisi(p.kalemSira, r.hata.message));
}

type AcilirParti = AcilisPartisi & { adet: number };
function acilisEslesmesi(d: Durum, projeId: number | null, yalnizKalemler?: readonly number[]) {
  const eksikler = d.partiler.filter((p): p is AcilirParti => p.atlama === null && p.adet !== null && partininEmri(d, p) === null
    && (yalnizKalemler === undefined || yalnizKalemler.includes(p.kalemId)));
  const siparisProjeleri = new Set<number | null>([projeId, ...d.siparis.satirlar.map((k) => k.proje?.id ?? projeId)]);
  const cozulmus = yalnizKalemler !== undefined ? [] : d.emirler.filter((e) => e.siparisSatiriId === null && e.durum === 'taslak' && !e.arsiv && siparisProjeleri.has(e.projeId));
  const esle = yenidenEsle(eksikler, cozulmus);
  // Çözülmüş "Rework" emri partisine yeniden bağlanır; yalnız yeni emir gerektiren parti emirsiz geçer.
  return { bagla: esle.bagla, iptal: esle.iptal, ac: esle.ac.filter((p) => p.emirTuru !== 'rework'), reworkler: esle.ac.filter((p) => p.emirTuru === 'rework') };
}

const projeAdi = (d: Durum): string => `${d.siparis.firmaAd ?? ''} ${d.siparis.no}`.trim().slice(0, 200);

// Onay penceresi ve "Proje ve emirler" kartı: açılacak ya da açılmış proje ve her partinin emri, rotası ve atlama nedeni.
export async function siparisAcilisiDurumu(db: Db, kullanici: Kullanici, siparisId: number): Promise<SiparisAcilisiCevabi> {
  const d = await durumOku(db, siparisId);
  const r = cozuculer();
  const satirlar = [];
  const kalemler = new Map(d.siparis.satirlar.map((k) => [k.id, k]));
  const reworkler = new Set<AcilisPartisi>(acilisEslesmesi(d, d.proje?.id ?? null).reworkler);
  for (const p of d.partiler) {
    const emir = partininEmri(d, p);
    const atlama = p.atlama ?? (reworkler.has(p) ? 'rework' as const : null);
    const rota = atlama === null ? await r.turunRotasi(db, p.malzemeNo, p.emirTuru, p.rotaId) : null;
    const k = kalemler.get(p.kalemId);
    satirlar.push({
      kalemId: p.kalemId, kalemSira: p.kalemSira, partiId: p.partiId, malzemeNo: p.malzemeNo, malzemeKodu: k?.malzemeKodu ?? null,
      malzemeAdi: k?.malzemeAdi ?? null, emirTuru: p.emirTuru, adet: p.adet, teslim: p.teslim,
      rota: rota?.revizyonId == null ? null : { ad: rota.ad, harf: rota.harf ?? '', elle: rota.elle, elleDustu: p.rotaId !== null && !rota.elle, seriyeDustu: rota.seriyeDustu === true },
      emir: emir === null ? null : { id: emir.id, no: emir.emirNo, durum: emir.durum, rotaBekliyor: emir.rotaBekliyor },
      atlama,
      takvim: p.takvim.map((t) => ({ id: t.id, adet: t.adet, termin: t.termin })),
      dagitimUyarisi: emir === null ? null : dagitimUyarisi(p, emir),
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
    eksikIslemler: eksikAcmaIslemleri((i) => islemVarMi(kullanici, i as Islem)),
    geriAlmaUyarilari: await geriAlmaUyarilari(db, d.emirler),
  };
}

// 3272-2: kalemden çözülecek ya da iptal olacak (dokunulmamış) emirlerin talep ve hazırlık uyarısı; kilitleyen bağı olan emir burada yoktur.
async function geriAlmaUyarilari(db: Db, emirler: readonly s.SiparisEmriSatiri[]): Promise<SiparisAcilisiCevabi['geriAlmaUyarilari']> {
  const dokunulmamis = await cozulecekler(db, emirler);
  if (dokunulmamis.length === 0) return [];
  const idler = dokunulmamis.map((e) => e.id);
  const { talep } = await cozuculer().emirBaglari(db, idler);
  const hazirlik = await s.hazirligiTamamlananEmirler(db, idler);
  return dokunulmamis.flatMap((e) => {
    const nedenler = [...(talep.has(e.id) ? ['talep' as const] : []), ...(hazirlik.has(e.id) ? ['hazirlik' as const] : [])];
    return nedenler.length === 0 ? [] : [{ emirId: e.id, emirNo: e.emirNo, nedenler }];
  });
}

// Kalemin partisine siparişten taslak emir: yürürlükteki rotayla (partide elle seçilen önce gelir), rota yoksa rota bekler. Teslim kalemin
// terminine bağlıdır.
export interface AcilacakEmir {
  kalemId: number; partiId: number | null; malzemeNo: number; emirTuru: EmirTuru; adet: number; rotaId: number | null; projeId: number | null;
}
export async function kaleminEmriniAc(db: Db, kullanici: Kullanici, p: AcilacakEmir): Promise<{ uretimEmriId: number; rotaBekliyor: boolean }> {
  const r = cozuculer();
  const rota = await r.turunRotasi(db, p.malzemeNo, p.emirTuru, p.rotaId);
  const baslik = { adet: p.adet, teslim: null, oncelik: 3, taslak: true as const, projeId: p.projeId, siparisSatiriId: p.kalemId, siparisPartiId: p.partiId, emirTuru: p.emirTuru };
  if (rota?.revizyonId == null) return { ...await rotaBekleyenEmirAc(db, kullanici, { ...baslik, malzemeNo: p.malzemeNo }), rotaBekliyor: true };
  const { uretimEmriId } = await r.emreKopyala(db, kullanici, rota.revizyonId, baslik);
  await s.acilisKaynagiYaz(db, uretimEmriId);
  return { uretimEmriId, rotaBekliyor: false };
}
export const acilisRotasi = (db: Db, malzemeNo: number, emirTuru: EmirTuru, rotaId: number | null): Promise<SiparisAcilisiRotasi | null> =>
  cozuculer().turunRotasi(db, malzemeNo, emirTuru, rotaId);

// UE-SA-02, UE-SA-05, UE-SA-06: projesi yoksa açılır, eksik partilerin emri açılır ya da çözülmüş emir yeniden bağlanır. Onayla aynı
// işlemdedir: bir emir açılamazsa onay da yazılmaz. Var olan proje ve emir ikinci kez açılmaz.
// yalnizKalemler (4763): onaylı siparişe sonradan eklenen kalemler. Kişinin iptal ettiği emir yeniden açılmaz, siparişten çözülmüş emre dokunulmaz.
interface ProjeSecimi { projeKodu?: string | undefined; projeId?: number | undefined }
async function ac(
  db: Db, kullanici: Kullanici, siparisId: number, { projeKodu, projeId: secilen, yalnizKalemler }: ProjeSecimi & { yalnizKalemler?: readonly number[] | undefined },
): Promise<SiparisAcilisiSonucu> {
  const d = await durumOku(db, siparisId);
  const on = acilisEslesmesi(d, d.proje?.id ?? null, yalnizKalemler);
  const uyarilar = on.reworkler.map((p) => reworkPartisiUyarisi(p.kalemSira, p.adet));
  // Partisi "Rework" diye emirsiz geçen siparişin karşılıksız kalan taslağı yine iptal edilir.
  const bosta = on.reworkler.length > 0 && on.iptal.length > 0;
  if (d.proje !== null && on.ac.length === 0 && on.bagla.length === 0 && !bosta) return { projeId: d.proje.id, acilan: 0, baglanan: 0, uyarilar };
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
  const esle = acilisEslesmesi(d, projeId, yalnizKalemler);
  // 4370 madde 4: açılan ve bağlanan partiler kalemi aşarsa kalem başına uyarı (açılış durmaz); telafi ve rework partisi kaleme sayılmaz.
  const yeniAdet = new Map<number, number>();
  for (const p of [...esle.bagla.map((b) => b.parti), ...esle.ac]) {
    if (p.emirTuru !== 'telafi' && p.emirTuru !== 'rework') yeniAdet.set(p.kalemId, (yeniAdet.get(p.kalemId) ?? 0) + p.adet);
  }
  const acikAdet = new Map((yeniAdet.size === 0 ? [] : await s.satirlarinGelirAdetleri(db, [...yeniAdet.keys()])).map((x) => [x.satirId, Number(x.adet)]));
  for (const b of esle.bagla) {
    await musteriDegisimiKorumali(db, () => s.kalemeBagla(db, b.emirId, { satirId: b.parti.kalemId, partiId: b.parti.partiId, adet: b.parti.adet, teslim: b.parti.teslim }));
    const [e] = await s.siparisEmirleriKilitle(db, [b.emirId]);
    await takvimeDagit(db, kullanici, b.emirId, b.parti, e?.rotaBekliyor ?? false, uyarilar);
  }
  for (const id of esle.iptal) await iptalEt(db, kullanici, id);
  for (const p of esle.ac) {
    const kalemProjesi = d.siparis.satirlar.find((k) => k.id === p.kalemId)?.proje?.id ?? projeId;
    const { uretimEmriId, rotaBekliyor } = await kaleminEmriniAc(db, kullanici, { ...p, projeId: kalemProjesi });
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
  await ac(db, olay.kullanici, olay.siparisId, { projeKodu: olay.projeKodu, projeId: olay.projeId, yalnizKalemler: olay.yalnizKalemler });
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
  const adaylar = emirler.filter((e) => e.acilisKaynagi === 'siparis_onayi' && e.durum === 'taslak' && !e.arsiv);
  if (adaylar.length === 0) return [];
  const bag = await cozuculer().emirBaglari(db, adaylar.map((e) => e.id));
  return adaylar.filter((e) => dokunulmamisMi({ ...e, tedarikVar: bag.tedarik.has(e.id), stokVar: bag.stok.has(e.id) }));
}

// Onay geri alınınca çözülecekler: partisini dokunulmuş bir emirle paylaşan dokunulmamış emir kalemde kalır (4895 K4).
async function cozulecekler(db: Db, emirler: readonly s.SiparisEmriSatiri[]): Promise<s.SiparisEmriSatiri[]> {
  const dokunulmamis = await dokunulmamisEmirler(db, emirler);
  const kalan = kalemdeKalanlar(emirler, new Set(dokunulmamis.map((e) => e.id)));
  return dokunulmamis.filter((e) => !kalan.has(e.id));
}

async function siparisinKilitliEmirleri(db: Db, siparisId: number): Promise<s.SiparisEmriSatiri[]> {
  const sp = await siparisAyrintisi(db, siparisId);
  const projeler = await siparisinProjeleri(db, siparisId);
  const emirler = await s.siparisEmirleri(db, sp.satirlar.map((k) => k.id), projeler.map((p) => p.id));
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
  if (emirler.length > 0) await s.kalemdenCoz(db, emirler.map((e) => e.id));
}

// 3272-3 a: iptal edilen siparişin dokunulmamış emirleri iptal olur (silinmez).
export async function siparisIptalEdildiIptal(db: Db, olay: SiparisDurumOlayi): Promise<void> {
  for (const e of await dokunulmamisEmirler(db, await siparisinKilitliEmirleri(db, olay.siparisId))) await iptalEt(db, olay.kullanici, e.id);
}

// Sipariş iptal reddi (2103 a) dokunulmamış emri saymaz; kablolama.ts bağlı emir çözücüsünde bunu süzer.
export async function dokunulmamisEmirIdleri(db: Db, emirIdleri: readonly number[]): Promise<ReadonlySet<number>> {
  if (emirIdleri.length === 0) return new Set();
  return new Set((await dokunulmamisEmirler(db, await s.siparisEmirleriKilitle(db, emirIdleri))).map((e) => e.id));
}

// Rota yürürlüğe girince bekleyen emirler (UE-SA-04): taslak, arşivsiz, rota bekleyen; rota modülü kendi kuralıyla uygular.
export { rotaBekleyenEmirler } from './sorgular.ts';
