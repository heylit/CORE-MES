import { z } from 'zod';
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { IkiliCevap } from '#cekirdek/uc.ts';
import { KM_MERKEZ_BICIMLERI, kmNumuneKurali } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import type {
  KmBalon, KmBalonAyrintisiGirdisi, KmBalonGirdisi, KmBalonGrubu, KmBalonYerKipi, KmGruplarGovdesi, KmKarakteristiklerGovdesi, KmKontrolTablosuGovdesi, KmMerkezBelgesi, KmNumune, KmNumunePlani, KmNumuneIstegi, KmNumuneKarari, KmOlcum, KmOlcumKaynagi, KmOlcumVerisi, KmResim, KmStudyoOzeti, KmStudyoParcaCevabi, KmIlkParcaKaynagiCevabi, KmNumunePlaniGecmisiCevabi, KmPfmeaCevabi, KmPfmeaKaynagi, KmKontrolPlaniYayinlaGovdesi,
} from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import type { BelgeKapisi } from '#paylasilan/yururluk-kapisi.ts';
import {
  alinanRevizyonDosyasi, kaydaBagliBelgeler, kayitlaraBagliYayindakiBelgeler, revizyonKodlari, yayindakiBelgeDosyasi, yayindakiBelgeler,
} from '../belge-merkezi/disari.ts';
import { komutGecmisi } from '../denetim/disari.ts';
import { olcumAletiGecerliMi } from '../kalibrasyon/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { malzemeOzeti } from '../malzemeler/disari.ts';
import { yururlukteOperasyonlar } from '../rota/disari.ts';
import { bolunmeAgaclari, emirAdimlari, emriStoktanOnceKilitle, isEmriOzeti, kapanisSonuclari, uretimEmriOzeti } from '../uretim-emirleri/disari.ts';
import {
  STUDYO_ILETILER, balonPlaniReddi, grupPlaniReddi, karakteristikPlaniReddi, tepkiPlaniReddi, kapanmisEmirReddi, eskiRevizyonlar, balonYeriReddi, numuneDurumu, numuneIstegiReddi, numuneKarariReddi, numunePlaniReddi, olcumIstegiReddi, plandanIlkParca, olcumSonucu, prosesKarakteristigiReddi, studyoResimTuru, kontrolPlaniIcerigi, icerikMetni,
} from './kurallar.ts';
import type { MuayeneAqlAyari, StudyoIletisi } from './kurallar.ts';
import { lotuKararliMi, olcumYeriVar } from './emir-kalitesi/servis.ts';
import { enYeni } from './ilk-parca-olcusu/kurallar.ts';
import { OLCUMLER_DEGISTI, goruntuEskiMi } from './olcum-isleri/kurallar.ts';
import { bugunkuOpNo, type RotaOperasyonu } from './numune-plani/kurallar.ts';
import { adimPlanlari, parcaPlanlari, type GecerliPlan, type ParcaPlani, type PlanAdimi } from './numune-plani/servis.ts';
import * as sorgular from './sorgular.ts';
import { kontrolPlaniFarki } from './yururluk-kurallari.ts';

// Teknik resim, balon, numune ve ölçüm (595 1 b, 597 a, 600 a). Kalite Merkezi'nin uçları ve Arkon (disari.ts) aynı işlevleri çağırır;
// yetki ve veri kapsamı çağıranın ucundadır. Yazan kişi her satırda tutulur.

const NUMUNE_SINIRI = 200;
const OLCUM_SINIRI = 2000;
const kurallarSemasi = z.array(kmNumuneKurali);

const ret = (anahtar: StudyoIletisi, alan?: string) => dogrulama(STUDYO_ILETILER[anahtar], alan);

interface Karakteristikler { kar: ReadonlyMap<number, sorgular.KarakteristikSatiri>; tepki: ReadonlyMap<number, string> }
async function karakteristikHaritasi(db: Db, balonlar: readonly sorgular.BalonSatiri[]): Promise<Karakteristikler> {
  const idler = balonlar.map((b) => b.id);
  return {
    kar: new Map((await sorgular.balonKarakteristikleri(db, idler)).map((k) => [k.balonId, k])),
    tepki: new Map((await sorgular.balonTepkileri(db, idler)).map((t) => [t.balonId, t.tepki])),
  };
}

function balonCevabi(b: sorgular.BalonSatiri, k: Karakteristikler): KmBalon {
  const kar = k.kar.get(b.id);
  return {
    sinif: kar?.sinif ?? null, olusturanOperasyonId: kar?.olusturanOperasyonId ?? null, tepkiPlani: k.tepki.get(b.id) ?? null,
    id: b.id, no: b.no, nominal: b.nominal, tolerans: b.tolerans, alt: b.alt, ust: b.ust, alet: b.alet, siklik: b.siklik, kritik: b.kritik,
    yontem: b.yontem, olcuAletiGerekir: b.olcuAletiGerekir, tur: b.tur, sayfa: b.sayfa, x: b.x, y: b.y, yaziKutusu: b.yaziKutusu, yer: b.yer, yerKipi: b.yerKipi,
    yerKontrol: b.yerKontrol, ayrinti: b.ayrinti, surum: b.surum,
  };
}

export async function parcaninEskiResimleri(db: Db, malzemeNo: number): Promise<Set<number>> {
  return eskiRevizyonlar(await sorgular.parcaResimleri(db, malzemeNo));
}

// 2138-2: gösterilen revizyon, alınan revizyonun Çizim Merkezi'ndeki güncel kodudur (resmin kodu, yoksa bağlı malzeme kartının revizyonu).
// Tablodaki revizyon alanı eski satırlarda merkezin iç harfini taşıyabilir; ekrana o çıkmaz, kod yoksa null döner.
export async function gosterilenRevizyonlar(db: Db, satirlar: readonly Pick<sorgular.ResimSatiri, 'id' | 'merkezBelgeId' | 'ozet'>[]): Promise<Map<number, string | null>> {
  const kodlar = await revizyonKodlari(db, satirlar.map((r) => ({ belgeId: r.merkezBelgeId, ozet: r.ozet })));
  return new Map(satirlar.map((r) => [r.id, kodlar.get(resimAnahtari(r.merkezBelgeId, r.ozet)) ?? null]));
}

async function resimlerCevabi(db: Db, satirlar: readonly sorgular.ResimSatiri[]): Promise<KmResim[]> {
  const balonlar = await sorgular.resimBalonlari(db, satirlar.map((r) => r.id));
  const karakteristikler = await karakteristikHaritasi(db, balonlar);
  const eski = new Set<number>();
  for (const no of new Set(satirlar.map((r) => r.malzemeNo))) for (const id of await parcaninEskiResimleri(db, no)) eski.add(id);
  const revizyonlar = await gosterilenRevizyonlar(db, satirlar);
  const gruplar = await sorgular.resimGruplari(db, satirlar.map((r) => r.id));
  const proses = await sorgular.prosesKarakteristikleri(db, satirlar.map((r) => r.id));
  const opNolari = new Map<number, number>();
  const parcaKaynagi = new Map<number, { planlar: KmNumunePlani[]; operasyonlar: Awaited<ReturnType<typeof yururlukteOperasyonlar>> }>();
  for (const no of new Set(satirlar.map((r) => r.malzemeNo))) {
    const operasyonlar = await yururlukteOperasyonlar(db, [no]);
    for (const o of operasyonlar) opNolari.set(o.operasyonId, o.opNo);
    parcaKaynagi.set(no, { operasyonlar, planlar: (await parcaNumunePlanlari(db, no, operasyonlar)).planlar });
  }
  const yayinlar = new Map((await sorgular.resimlerinSonYayinlari(db, satirlar.map((r) => r.id))).map((y) => [y.resimId, y]));
  const cevaplar = satirlar.map(({ gruplarSurum, ...r }) => ({
    ...r, revizyon: revizyonlar.get(r.id) ?? null, eski: eski.has(r.id), balonlar: balonlar.filter((b) => b.resimId === r.id).map((b) => balonCevabi(b, karakteristikler)),
    gruplarSurum,
    prosesKarakteristikleri: proses.filter((p) => p.resimId === r.id).map(({ resimId: _r, ...p }) => ({ ...p, opNo: p.operasyonId === null ? null : opNolari.get(p.operasyonId) ?? null })),
    gruplar: gruplar.filter((g) => g.resimId === r.id).map((g): KmBalonGrubu => ({
      id: g.id, ad: g.ad, balonlar: g.balonlar, operasyonlar: g.operasyonlar.map((operasyonId) => ({ operasyonId, opNo: opNolari.get(operasyonId) ?? null })),
    })),
  }));
  // 3998-4: son yayın ve bugünkü planın ona eşitliği (yayınlanmamış değişiklik var mı).
  return cevaplar.map((r): KmResim => {
    const y = yayinlar.get(r.id);
    if (y === undefined) return { ...r, kontrolPlaniYayini: null };
    const k = parcaKaynagi.get(r.malzemeNo)!;
    const guncel = icerikMetni(kontrolPlaniIcerigi(r, k.planlar, k.operasyonlar)) === icerikMetni(y.icerik);
    return { ...r, kontrolPlaniYayini: { revizyon: y.revizyon, yayin: y.yayin, guncel } };
  });
}

// Malzeme kartına Çizim Merkezi'nde bağlı, yayındaki revizyonu olan PDF ve 3B modeller (alma süzgeciyle aynı).
async function kartinYayindakiBelgeleri(db: Db, malzemeNo: number) {
  return (await kaydaBagliBelgeler(db, 'malzemeler', malzemeNo)).flatMap((b) => {
    const tur = b.dosyaTuru === null ? null : studyoResimTuru(b.dosyaTuru);
    if (tur === null || b.revizyonId === null || b.harf === null || b.ozet === null) return [];
    return [{ id: b.id, ad: b.ad, revKodu: b.revKodu, ozet: b.ozet, tur }];
  });
}

const resimAnahtari = (merkezBelgeId: number, ozet: string) => `${String(merkezBelgeId)}:${ozet}`;

// Plan yalnız Kalite Merkezi'nin kuralıyla yazılır; okunamayan plan sessizce boş sayılmaz (hata olarak görünür). Plan operasyona bağlıdır;
// gösterilen numara rotanın bugünkü numarasıdır (3250 b). Numarasını bugün başka operasyon taşıyan, kendi operasyonu rotada olmayan plan
// `bagsiz`dadır: o operasyonun planı sayılmaz.
async function parcaNumunePlanlari(db: Db, malzemeNo: number, rota: readonly RotaOperasyonu[]): Promise<{ planlar: KmNumunePlani[]; bagsiz: KmNumunePlani[] }> {
  const planlar: KmNumunePlani[] = [], bagsiz: KmNumunePlani[] = [];
  for (const p of await sorgular.numunePlanlari(db, malzemeNo)) {
    const opNo = bugunkuOpNo(p, rota);
    (opNo === null ? bagsiz : planlar).push({ opNo: opNo ?? p.opNo, operasyonId: p.operasyonId, kurallar: kurallarSemasi.parse(p.kurallar), surum: p.surum });
  }
  return { planlar: planlar.sort((x, y) => x.opNo - y.opNo), bagsiz };
}

export async function studyoParcasi(db: Db, malzemeNo: number): Promise<KmStudyoParcaCevabi> {
  const resimler = await resimlerCevabi(db, await sorgular.parcaResimleri(db, malzemeNo));
  const rotaOperasyonlari = await yururlukteOperasyonlar(db, [malzemeNo]);
  const { planlar: numunePlanlari, bagsiz: bagsizNumunePlanlari } = await parcaNumunePlanlari(db, malzemeNo, rotaOperasyonlari);
  const alinan = new Set((await sorgular.parcaResimKaynaklari(db, malzemeNo)).map((r) => resimAnahtari(r.merkezBelgeId, r.ozet)));
  const alinmamis = (await kartinYayindakiBelgeleri(db, malzemeNo)).filter((b) => !alinan.has(resimAnahtari(b.id, b.ozet))).length;
  return { resimler, numunePlanlari, bagsizNumunePlanlari, alinmamis, operasyonlar: rotaOperasyonlari.map((o) => ({ operasyonId: o.operasyonId, opNo: o.opNo, ad: o.ad })) };
}

// Arkon taslak paketinin kendiliğinden planı: yalnız etkin balonlu resmi olan parçaların resimleri (balon ve grupla). Okuma yetkisinden bağımsızdır;
// çağıran paketin kendisidir, kişinin Kalite Merkezi'ni okuması gerekmez (3701).
export async function taslakResimleri(db: Db, malzemeNolari: readonly number[]): Promise<Map<number, KmResim[]>> {
  const sonuc = new Map<number, KmResim[]>();
  const nolar = [...new Set(malzemeNolari)];
  if (nolar.length === 0) return sonuc;
  for (const no of await sorgular.balonluResimParcalari(db, nolar)) sonuc.set(no, await resimlerCevabi(db, await sorgular.parcaResimleri(db, no)));
  return sonuc;
}

// Kartına bağlı yayındaki PDF ve 3B parçaya kendiliğinden alınır (1993 a; 1306'daki elle almanın yerine). Okuma yazmadığı için alma ayrı
// komuttur ve alan kişi satıra yazılır. Parçadan elle kaldırılmış revizyon geri getirilmez: kaldırma kalite onayıdır, eşitleme onu bozmaz.
export async function merkezdenEsitle(db: Db, kisiId: number, malzemeNo: number): Promise<{ eklenen: number }> {
  if ((await malzemeOzeti(db, malzemeNo)) === null) throw ret('parcaYok', 'malzemeNo');
  const alinan = new Set((await sorgular.parcaResimKaynaklari(db, malzemeNo)).map((r) => resimAnahtari(r.merkezBelgeId, r.ozet)));
  let eklenen = 0;
  for (const b of await kartinYayindakiBelgeleri(db, malzemeNo)) {
    if (alinan.has(resimAnahtari(b.id, b.ozet))) continue;
    await sorgular.resimEkle(db, { malzemeNo, tur: b.tur, merkezBelgeId: b.id, ozet: b.ozet, ad: b.ad, revizyon: b.revKodu, kisiId });
    eklenen += 1;
  }
  return { eklenen };
}

// Çizim Merkezi'nde malzeme kartına PDF ya da 3B model bağlanmış parça, Kalite Merkezi'nde kaydı olmasa da listede yer alır (1306);
// okuma bir şey yazmaz.
export async function studyoOzetleri(db: Db): Promise<KmStudyoOzeti[]> {
  const ozetler = await sorgular.studyoOzetleri(db);
  const merkez = await kayitlaraBagliYayindakiBelgeler(db, 'malzemeler', KM_MERKEZ_BICIMLERI);
  const sonuc = new Map<number, KmStudyoOzeti>(ozetler.map((o) => [o.malzemeNo, { ...o, merkezde: merkez.get(o.malzemeNo)?.length ?? 0 }]));
  for (const [malzemeNo, belgeler] of merkez) {
    if (!sonuc.has(malzemeNo)) sonuc.set(malzemeNo, { malzemeNo, resim: 0, model: 0, balon: 0, numunePlani: 0, merkezde: belgeler.length });
  }
  return [...sonuc.values()].sort((a, b) => a.malzemeNo - b.malzemeNo);
}

// Alınabilecek belgeler: yalnız yayındaki PDF ve 3B model (alma kuralıyla aynı süzgeç); sayı sınırı belge merkezinin seçici sınırıdır.
// Parça verilirse kartına bağlı belgeler (aramaya uyanlar) başta gelir; aynı belge ikinci kez listelenmez.
export async function merkezBelgeleri(db: Db, ara: string | null, malzemeNo: number | null = null): Promise<KmMerkezBelgesi[]> {
  const uyar = (ad: string) => ara === null || ad.toLocaleLowerCase('tr').includes(ara.toLocaleLowerCase('tr'));
  const bagli: KmMerkezBelgesi[] = malzemeNo === null ? [] : (await kaydaBagliBelgeler(db, 'malzemeler', malzemeNo)).flatMap((b) => {
    const tur = b.dosyaTuru === null ? null : studyoResimTuru(b.dosyaTuru);
    if (tur === null || b.revizyonId === null || b.harf === null || b.ozet === null || !uyar(b.ad)) return [];
    return [{ id: b.id, ad: b.ad, harf: b.harf, revKodu: b.revKodu, tur, bicim: b.dosyaTuru as KmMerkezBelgesi['bicim'], ozet: b.ozet, bagli: true }];
  });
  const bagliIdler = new Set(bagli.map((b) => b.id));
  const diger = (await yayindakiBelgeler(db, ara === null ? {} : { ara })).flatMap((b) => {
    const tur = studyoResimTuru(b.dosyaTuru);
    if (tur === null || bagliIdler.has(b.id)) return [];
    return [{ id: b.id, ad: b.ad, harf: b.harf, revKodu: b.revKodu, tur, bicim: b.dosyaTuru as KmMerkezBelgesi['bicim'], ozet: b.ozet, bagli: false }];
  });
  return [...bagli, ...diger];
}

// Belge merkezindeki yayındaki revizyon parçaya alınır; içerik kopyalanmaz, belge kimliği ve revizyon özeti tutulur.
export async function resimMerkezdenEkle(
  db: Db, kisiId: number, g: { malzemeNo: number; merkezBelgeId: number; revizyon?: string | null | undefined },
): Promise<KmResim> {
  if ((await malzemeOzeti(db, g.malzemeNo)) === null) throw ret('parcaYok', 'malzemeNo');
  const kaynak = await yayindakiBelgeDosyasi(db, g.merkezBelgeId);
  if (kaynak === null) throw ret('belgeYok', 'merkezBelgeId');
  const tur = studyoResimTuru(kaynak.dosyaTuru);
  if (tur === null) throw ret('belgeTuru', 'merkezBelgeId');
  const id = await sorgular.resimEkle(db, {
    malzemeNo: g.malzemeNo, tur, merkezBelgeId: g.merkezBelgeId, ozet: kaynak.ozet, ad: kaynak.ad, revizyon: g.revizyon ?? null, kisiId,
  });
  // Kaldırılmış aynı revizyon yeniden alınınca balonlarıyla geri gelir; yinelenen satır açılmaz.
  await sorgular.resimEtkinlestir(db, id, kisiId);
  return resimOku(db, id);
}

async function resimOku(db: Db, id: number): Promise<KmResim> {
  const r = await sorgular.resim(db, id);
  if (r === null) throw bulunamadi(STUDYO_ILETILER.resimYok);
  return (await resimlerCevabi(db, [r]))[0]!;
}

// Resim parçadan kaldırılır (pasif): balonlar ve ölçümler kalır, stüdyoda ve Arkon'da görünmez.
export async function resimKaldir(db: Db, kisiId: number, resimId: number, surum: number): Promise<KmResim> {
  const r = await sorgular.resim(db, resimId);
  if (r === null) throw bulunamadi(STUDYO_ILETILER.resimYok);
  if (!(await sorgular.resimKaldir(db, resimId, surum, kisiId))) throw cakisma(STUDYO_ILETILER[r.aktif ? 'surumDegisti' : 'resimPasif']);
  return resimOku(db, resimId);
}

const balonYazimi = (b: KmBalonGirdisi): sorgular.BalonYazimi => ({
  no: b.no, nominal: b.nominal, tolerans: b.tolerans ?? null, alt: b.alt ?? null, ust: b.ust ?? null, alet: b.alet ?? null, siklik: b.siklik ?? null,
  kritik: b.kritik, yontem: b.yontem ?? null, olcuAletiGerekir: b.olcuAletiGerekir, tur: b.tur ?? null, sayfa: b.sayfa ?? null, x: b.x ?? null, y: b.y ?? null,
  yaziKutusu: b.yaziKutusu ?? null, yer: b.yer ?? null, yerKipi: b.yerKipi ?? null,
});

const ayrintiYazimi = (a: KmBalonAyrintisiGirdisi): sorgular.BalonAyrintisi => ({
  detay: a.detay ?? null, musteriKodu: a.musteriKodu ?? null, tanim: a.tanim ?? null, birim: a.birim ?? null, datum: a.datum ?? null,
  adet: a.adet ?? null, olcumNotu: a.olcumNotu ?? null,
});

// Kontrol planı resim başına bütün yazılır (603 a): resmin sürümü planın sürümüdür; önce o artırılır (satır kilitlenir), sonra
// listede olmayan etkin balon kaldırılır, kimlikli güncellenir, kimliksiz eklenir. Numara tekilliği transaction sonunda denetlenir.
export async function balonPlaniYaz(db: Db, kisiId: number, resimId: number, surum: number, girdiler: readonly KmBalonGirdisi[]): Promise<KmResim> {
  const r = await sorgular.resim(db, resimId);
  if (r === null) throw bulunamadi(STUDYO_ILETILER.resimYok);
  if (!r.aktif) throw ret('resimPasif');
  if ((await parcaninEskiResimleri(db, r.malzemeNo)).has(resimId)) throw ret('resimEski');
  if (!(await sorgular.resimSurumuArtir(db, resimId, surum, kisiId))) throw cakisma(STUDYO_ILETILER.surumDegisti);
  const etkinler = (await sorgular.resimBalonlari(db, [resimId])).map((b) => b.id);
  const acik = new Set(await sorgular.acikNumuneBalonlari(db, resimId));
  const red = balonPlaniReddi({ girdiler, etkinler, acikNumunedekiler: acik });
  if (red !== null) throw ret(red, 'balonlar');
  const kalan = new Set(girdiler.flatMap((g) => (g.id === undefined ? [] : [g.id])));
  await sorgular.balonlariKaldir(db, etkinler.filter((id) => !kalan.has(id)), kisiId);
  for (const g of girdiler) {
    if (g.id === undefined) await sorgular.balonEkle(db, resimId, balonYazimi(g), kisiId);
    else await sorgular.balonGuncelle(db, g.id, balonYazimi(g), kisiId);
  }
  await sorgular.balonAyrintilariYaz(db, resimId, girdiler.flatMap((g) => (g.ayrinti === undefined ? [] : [{ no: g.no, ayrinti: ayrintiYazimi(g.ayrinti) }])), kisiId);
  // Kaydedilen plan gözden geçirilmiştir: kopyadan kalan "yer kontrol bekliyor" işaretleri kalkar (1995 a).
  await sorgular.yerKontrolunuKaldir(db, resimId);
  return resimOku(db, resimId);
}

// 1995 a: yeni revizyon boş başlar; eski revizyonun etkin planı tek komutla yeniye kopyalanır. Kaynak aynı parçada aynı belgenin eski
// revizyonudur, hedef balonsuz etkin güncel resimdir; kopyanın yeri olan balonları yer kontrolü bekler. Eski plan ve ölçümleri yerinde kalır.
export async function planKopyala(db: Db, kisiId: number, hedefId: number, g: { kaynakResimId: number; surum: number }): Promise<KmResim> {
  const hedef = await sorgular.resim(db, hedefId);
  if (hedef === null) throw bulunamadi(STUDYO_ILETILER.resimYok);
  if (!hedef.aktif) throw ret('resimPasif');
  const eski = await parcaninEskiResimleri(db, hedef.malzemeNo);
  if (eski.has(hedefId)) throw ret('resimEski');
  const kaynak = await sorgular.resim(db, g.kaynakResimId);
  if (kaynak === null || !kaynak.aktif || kaynak.malzemeNo !== hedef.malzemeNo || kaynak.merkezBelgeId !== hedef.merkezBelgeId || !eski.has(kaynak.id)) {
    throw ret('kopyaKaynakUygunsuz', 'kaynakResimId');
  }
  if (!(await sorgular.resimSurumuArtir(db, hedefId, g.surum, kisiId))) throw cakisma(STUDYO_ILETILER.surumDegisti);
  if ((await sorgular.resimBalonlari(db, [hedefId])).length > 0) throw ret('kopyaHedefDolu');
  if ((await sorgular.resimGrupKimlikleri(db, hedefId)).length > 0) throw ret('kopyaHedefGrupVar');
  await sorgular.balonlariKopyala(db, kaynak.id, hedefId, kisiId);
  await sorgular.gruplariKopyala(db, kaynak.id, hedefId, kisiId);
  await sorgular.karakteristikleriKopyala(db, kaynak.id, hedefId, kisiId);
  await sorgular.kontrolTablosunuKopyala(db, kaynak.id, hedefId, kisiId);
  return resimOku(db, hedefId);
}

// 3693: grup planı resim başına bütün yazılır; sürüm gruplarSurum'dur (kontrol planının sürümü artmaz). Eski revizyonun grupları değişmez;
// kopya yeni revizyona gider.
export async function gruplariYaz(db: Db, kisiId: number, resimId: number, g: KmGruplarGovdesi): Promise<KmResim> {
  const r = await sorgular.resim(db, resimId);
  if (r === null) throw bulunamadi(STUDYO_ILETILER.resimYok);
  if (!r.aktif) throw ret('resimPasif');
  if ((await parcaninEskiResimleri(db, r.malzemeNo)).has(resimId)) throw ret('resimEski');
  if (!(await sorgular.gruplarSurumuArtir(db, resimId, g.surum, kisiId))) throw cakisma(STUDYO_ILETILER.surumDegisti);
  const balonNolari = new Set((await sorgular.resimBalonlari(db, [resimId])).map((b) => b.no));
  const operasyonlar = new Set((await yururlukteOperasyonlar(db, [r.malzemeNo])).map((o) => o.operasyonId));
  const red = grupPlaniReddi({
    gruplar: g.gruplar, atamalar: g.atamalar, mevcutGruplar: new Set(await sorgular.resimGrupKimlikleri(db, resimId)), balonNolari, operasyonlar,
  });
  if (red !== null) throw ret(red, 'gruplar');
  // Benzersizlik indeksi lower(ad) ile kurulu; Türkçe I gibi harf farkları da aynı kuralla (veritabanıyla) elenir, genel 409 dönmez.
  if (await sorgular.grupAdiTekrariVar(db, g.gruplar.map((x) => x.ad))) throw ret('grupAdTekrar', 'gruplar');
  await sorgular.gruplariHazirla(db, resimId, g.gruplar.flatMap((x) => (x.id === undefined ? [] : [x.id])));
  const kimlikler = new Map<string, number>();
  for (const x of g.gruplar) kimlikler.set(x.ad.toLowerCase(), await sorgular.grupYaz(db, resimId, x.id ?? null, x.ad, x.balonlar, kisiId));
  await sorgular.atamalariYaz(db, resimId, g.atamalar.map((a) => ({ operasyonId: a.operasyonId, grupId: kimlikler.get(a.grup.toLowerCase())! })));
  return resimOku(db, resimId);
}

// 3848-1: karakteristik sınıfı ve oluşturan operasyon resim başına bütün yazılır; sürüm karakteristikSurum'dur (plan ve grup sürümü artmaz).
// Kontrol eden operasyon grup atamasıdır (3693), burada yazılmaz. Eski revizyonun tanımı değişmez; kopya yeni revizyona gider.
export async function karakteristikleriYaz(db: Db, kisiId: number, resimId: number, g: KmKarakteristiklerGovdesi): Promise<KmResim> {
  const r = await sorgular.resim(db, resimId);
  if (r === null) throw bulunamadi(STUDYO_ILETILER.resimYok);
  if (!r.aktif) throw ret('resimPasif');
  if ((await parcaninEskiResimleri(db, r.malzemeNo)).has(resimId)) throw ret('resimEski');
  if (!(await sorgular.karakteristikSurumuArtir(db, resimId, g.surum, kisiId))) throw cakisma(STUDYO_ILETILER.surumDegisti);
  // Sürüm artırımı resim satırını kilitledi; plan sürümü artık okunurken değişmez.
  if ((await sorgular.resim(db, resimId))!.surum !== g.planSurum) throw cakisma(STUDYO_ILETILER.surumDegisti);
  const balonNolari = new Set((await sorgular.resimBalonlari(db, [resimId])).map((b) => b.no));
  const operasyonlar = new Set((await yururlukteOperasyonlar(db, [r.malzemeNo])).map((o) => o.operasyonId));
  const red = karakteristikPlaniReddi({ girdiler: g.karakteristikler, balonNolari, operasyonlar });
  if (red !== null) throw ret(red, 'karakteristikler');
  await sorgular.karakteristikleriYaz(db, resimId, g.karakteristikler, kisiId);
  return resimOku(db, resimId);
}

// 3848-3: kontrol planı aşaması ve tepki planı resim başına bütün yazılır; sürüm kontrolTablosuSurum'dur (plan, grup ve matris sürümü artmaz).
// Öteki kontrol planı sütunları balon, grup ve numune planından okunur. Eski revizyonun tablosu değişmez; kopya yeni revizyona gider.
export async function kontrolTablosunuYaz(db: Db, kisiId: number, resimId: number, g: KmKontrolTablosuGovdesi): Promise<KmResim> {
  const r = await sorgular.resim(db, resimId);
  if (r === null) throw bulunamadi(STUDYO_ILETILER.resimYok);
  if (!r.aktif) throw ret('resimPasif');
  if ((await parcaninEskiResimleri(db, r.malzemeNo)).has(resimId)) throw ret('resimEski');
  const red = tepkiPlaniReddi({ girdiler: g.tepkiler, balonNolari: new Set((await sorgular.resimBalonlari(db, [resimId])).map((b) => b.no)) });
  if (red !== null) throw ret(red, 'tepkiler');
  let proses = g.prosesKarakteristikleri;
  if (proses !== undefined) {
    const rota = await yururlukteOperasyonlar(db, [r.malzemeNo]);
    const prosesRed = prosesKarakteristigiReddi(proses, new Set(rota.map((o) => o.operasyonId)), await sorgular.prosesKarakteristikleri(db, [resimId]));
    if (prosesRed !== null) throw ret(prosesRed, 'prosesKarakteristikleri');
    // Kayıtlı numara operasyonun defterdeki değişmez numarasıdır; rotada olmayan operasyonun satırı kayıtlı numarasını korur.
    proses = proses.map((x) => ({ ...x, kayitliOpNo: rota.find((o) => o.operasyonId === x.operasyonId)?.kayitliOpNo ?? x.kayitliOpNo }));
  }
  if (!(await sorgular.kontrolTablosuSurumuArtir(db, resimId, g.surum, g.asama, kisiId))) throw cakisma(STUDYO_ILETILER.surumDegisti);
  // Sürüm artırımı resim satırını kilitledi; plan sürümü artık okunurken değişmez.
  if ((await sorgular.resim(db, resimId))!.surum !== g.planSurum) throw cakisma(STUDYO_ILETILER.surumDegisti);
  await sorgular.tepkileriYaz(db, resimId, g.tepkiler, kisiId);
  if (proses !== undefined) await sorgular.prosesKarakteristikleriniYaz(db, resimId, proses, kisiId);
  return resimOku(db, resimId);
}

// Tek balonun yeri (894 a, 913 a): plan ve resmin sürümü değişmez, numune ve ölçüm etkilenmez. Kaldırılmış resmin ya da balonun yeri yazılmaz.
export async function balonYeriYaz(
  db: Db, kisiId: number, balonId: number, g: { surum: number; yer: readonly [number, number] | null; yerKipi: KmBalonYerKipi | null },
): Promise<KmBalon> {
  const red = balonYeriReddi(g);
  if (red !== null) throw ret(red, 'yer');
  const [b] = await sorgular.etkinBalonlar(db, [balonId]);
  if (!b) throw bulunamadi(STUDYO_ILETILER.balonYok);
  if ((await parcaninEskiResimleri(db, b.malzemeNo)).has(b.resimId)) throw ret('resimEski');
  if (!(await sorgular.balonYeriYaz(db, balonId, g.surum, g.yer, g.yerKipi, kisiId))) throw cakisma(STUDYO_ILETILER.surumDegisti);
  const [yeni] = await sorgular.etkinBalonlar(db, [balonId]);
  return balonCevabi(yeni!, await karakteristikHaritasi(db, [yeni!]));
}

// Numune planı parça ve operasyon başınadır; kuraldaki balon numaraları parçanın etkin resimlerinde olmalıdır.
export async function numunePlaniYaz(
  db: Db, kisiId: number, malzemeNo: number, opNo: number, surum: number | null, kurallar: KmNumunePlani['kurallar'], operasyonId?: number,
): Promise<KmNumunePlani> {
  if ((await malzemeOzeti(db, malzemeNo)) === null) throw ret('parcaYok', 'malzemeNo');
  const red = numunePlaniReddi(kurallar, new Set(await sorgular.parcaBalonNolari(db, malzemeNo)));
  if (red !== null) throw ret(red, 'kurallar');
  // 3689-2: plan yalnız parçanın yürürlükteki rotasındaki operasyona yazılır (op listesi rotadandır).
  const rota = await yururlukteOperasyonlar(db, [malzemeNo]);
  const o = rota.find((x) => (operasyonId === undefined ? x.opNo === opNo : x.operasyonId === operasyonId));
  if (o === undefined) throw ret('opRotadaYok', 'opNo');
  // Ekran açıkken rota yeniden dizildiyse kişi planı başka numarada görüyordur.
  if (o.opNo !== opNo) throw cakisma(STUDYO_ILETILER.surumDegisti);
  const operasyon = { id: o.operasyonId, kayitliOpNo: o.kayitliOpNo };
  const p = await sorgular.numunePlaniYaz(db, { malzemeNo, opNo, operasyon, kurallar, surum, kisiId });
  if (p === null) throw cakisma(STUDYO_ILETILER.surumDegisti);
  return { opNo, operasyonId: o.operasyonId, kurallar: kurallarSemasi.parse(p.kurallar), surum: p.surum };
}

// 3689-2: ilk parça onayının tek kaynağı numune planıdır. Parça ve rotanın bugünkü OP numarası başına: plan varsa ilk parça
// (ilk parça kuralı ve kapı) ve planın sürümü; planı olmayan op haritada yoktur (çağıran geçiş kuralıyla rotadaki eski seçime bakar).
// Plan operasyon kimliğiyle rotanın bugünkü numarasına eşlenir (`studyoParcasi` gibi). Yetki denetlemez.
// `ilkParca` null: plan var ama ilk parçayı belirlemez (kapılı ilk parça yok, kural var); rota seçimi geçerlidir.
// 4367 D4: aql, opun planında AQL lot kuralı olup olmadığıdır (rota adımı bilgi satırı).
export interface IlkParcaPlani { ilkParca: boolean | null; surum: number; aql: boolean }
const ilkParcaPlani = (p: ParcaPlani): IlkParcaPlani => ({ ilkParca: plandanIlkParca(p), surum: p.surum, aql: aqlKurali(p) !== undefined });
export const ilkParcaPlanlari = (db: Db, malzemeNolari: readonly number[]): Promise<Map<number, Map<number, IlkParcaPlani>>> =>
  opNumarasiyla(db, malzemeNolari, ilkParcaPlani);
// Aynı bilgi iş emri başına: açık emrin adımı planını OP numarasıyla değil operasyonuyla bulur (4999). Emre özel plan (5682) parçanınkinin
// bütünüyle yerine geçer ve kapı anlamıyla yazılmıştır: kapılı ilk parçası yoksa ilk parça istenmez, rotadaki eski seçime düşülmez.
export interface IsEmriIlkParcaPlani extends IlkParcaPlani { emreOzel: boolean; kurallar: KmNumunePlani['kurallar'] }
const isEmriIlkParcaPlani = (p: GecerliPlan): IsEmriIlkParcaPlani =>
  ({ ilkParca: p.emreOzel ? plandanIlkParca(p) === true : plandanIlkParca(p), surum: p.surum, aql: aqlKurali(p) !== undefined, emreOzel: p.emreOzel, kurallar: p.kurallar });
export async function isEmriIlkParcaPlanlari(db: Db, adimlar: readonly PlanAdimi[]): Promise<Map<number, IsEmriIlkParcaPlani>> {
  return new Map([...(await adimPlanlari(db, adimlar)).gecerli].map(([id, p]) => [id, isEmriIlkParcaPlani(p)]));
}

// 4367: opun AQL lot kuralı (numune planındaki 'aql' kuralı). Parça ve rotanın bugünkü OP numarası başına; kuralı olmayan op haritada yoktur
// (çağıran uygulamanın genel AQL ayarına düşer). Planda tek AQL kuralı olur (`numunePlaniReddi`). Yetki denetlemez.
const aqlKurali = (p: Pick<ParcaPlani, 'kurallar'>): MuayeneAqlAyari | undefined => {
  const aql = p.kurallar.find((k) => k.ne === 'aql')?.aql;
  return aql === undefined ? undefined : { ...aql };
};
export const aqlKurallari = (db: Db, malzemeNolari: readonly number[]): Promise<Map<number, Map<number, MuayeneAqlAyari>>> => opNumarasiyla(db, malzemeNolari, aqlKurali);
// Emre özel planın AQL kuralı parçanınkinin önündedir (5682); emre özel planda AQL kuralı yoksa lot kuralı değişmemiştir, parçanınki geçer.
export async function isEmriAqlKurallari(db: Db, adimlar: readonly PlanAdimi[]): Promise<Map<number, { emir?: MuayeneAqlAyari; parca?: MuayeneAqlAyari }>> {
  const { emir, parca } = await adimPlanlari(db, adimlar);
  return new Map(adimlar.flatMap(({ isEmriId }) => {
    const ozel = emir.get(isEmriId)?.kurallar ?? null, p = parca.get(isEmriId);
    const e = ozel === null ? undefined : aqlKurali({ kurallar: ozel }), o = p === undefined ? undefined : aqlKurali(p);
    return e === undefined && o === undefined ? [] : [[isEmriId, { ...(e === undefined ? {} : { emir: e }), ...(o === undefined ? {} : { parca: o }) }] as const];
  }));
}

async function opNumarasiyla<T>(db: Db, malzemeNolari: readonly number[], deger: (p: ParcaPlani) => T | undefined): Promise<Map<number, Map<number, T>>> {
  const { planlar, rota } = await parcaPlanlari(db, malzemeNolari);
  return new Map([...planlar].flatMap(([malzemeNo, liste]): [number, Map<number, T>][] => {
    const harita = new Map(liste.flatMap((p): [number, T][] => {
      const opNo = bugunkuOpNo(p, rota.get(malzemeNo) ?? []), d = deger(p);
      return opNo === null || d === undefined ? [] : [[opNo, d]];
    }));
    return harita.size === 0 ? [] : [[malzemeNo, harita]];
  }));
}

// 3689-2: rota ekranının salt okunur ilk parça satırı: yürürlükteki rotadaki her op ve planının ilk parça durumu (plan yoksa null).
export async function ilkParcaOzeti(db: Db, malzemeNo: number): Promise<KmIlkParcaKaynagiCevabi> {
  const planlar = (await ilkParcaPlanlari(db, [malzemeNo])).get(malzemeNo);
  const operasyonlar = await yururlukteOperasyonlar(db, [malzemeNo]);
  return { operasyonlar: operasyonlar.map((o) => ({ opNo: o.opNo, ad: o.ad, plan: planlar?.get(o.opNo) ?? null })) };
}

// 3689-2: planın geçmişi; her yazım denetim kaydında gövdesiyle durur (ayrı geçmiş tablosu yok). Yazılan OP numarasıyla aranır.
export const NUMUNE_PLANI_YOLU = '/kalite-merkezi/studyo/parcalar/:malzemeNo/numune-planlari/:opNo';
const GECMIS_SINIRI = 50;
export async function numunePlaniGecmisi(db: Db, malzemeNo: number, opNo: number): Promise<KmNumunePlaniGecmisiCevabi> {
  const kayitlar = await komutGecmisi(db, { yol: NUMUNE_PLANI_YOLU, parametre: { malzemeNo, opNo }, sinir: GECMIS_SINIRI });
  return {
    kayitlar: kayitlar.map((k) => {
      const govde = k.govde !== null && typeof k.govde === 'object' ? (k.govde as Record<string, unknown>)['kurallar'] : undefined;
      const kurallar = kurallarSemasi.safeParse(govde);
      return { zaman: k.zaman, kisiAd: k.kisiAd, kurallar: kurallar.success ? kurallar.data : null };
    }),
  };
}

// Dosyanın sahibi belge merkezidir. Belge yeni revizyona geçince alınan revizyon verilmez (balonlar eski resmin üstündedir); yalnız
// yeni revizyon parçaya alınmışsa eski resim salt okunur görünsün diye alınan revizyonun dosyası verilir (1995 a).
export async function resimDosyasi(db: Db, resimId: number): Promise<IkiliCevap> {
  const r = await sorgular.resim(db, resimId);
  if (r === null || !r.aktif) throw bulunamadi(STUDYO_ILETILER.resimYok);
  if ((await parcaninEskiResimleri(db, r.malzemeNo)).has(r.id)) {
    const alinan = await alinanRevizyonDosyasi(db, r.merkezBelgeId, r.ozet);
    if (alinan === null) throw bulunamadi(STUDYO_ILETILER.belgeYok);
    return alinan.dosya;
  }
  const kaynak = await yayindakiBelgeDosyasi(db, r.merkezBelgeId);
  if (kaynak === null) throw bulunamadi(STUDYO_ILETILER.belgeYok);
  if (kaynak.ozet !== r.ozet) throw cakisma(STUDYO_ILETILER.revizyonDegisti);
  return kaynak.dosya;
}

// Malzemesiz emrin (null) balonu yoktur: ona ölçüm ve numune girilmez.
async function emirParcasi(db: Db, uretimEmriId: number): Promise<number | null> {
  const emir = await uretimEmriOzeti(db, uretimEmriId);
  if (emir === null) throw bulunamadi(STUDYO_ILETILER.emirYok);
  return emir.malzemeNo;
}

function olcumCevabi(o: sorgular.OlcumSatiri, adlar: Map<number, string>): KmOlcum {
  return {
    id: o.id, balonId: o.balonId, numuneId: o.numuneId, deger: o.deger, nitel: o.nitel, uygun: o.uygun, kaynak: o.kaynak,
    parcaSayisi: o.parcaSayisi, parcaSirasi: o.parcaSirasi, parti: o.parti, kisi: adlar.get(o.kisiId) ?? null, zaman: o.zaman,
  };
}

async function numunelerCevabi(db: Db, satirlar: readonly sorgular.NumuneSatiri[]): Promise<KmNumune[]> {
  const olcumler = await sorgular.numuneOlcumleri(db, satirlar.map((n) => n.id));
  const adlar = await kisiAdlari(db, [
    ...satirlar.flatMap((n) => (n.kararVerenId === null ? [n.isteyenId] : [n.isteyenId, n.kararVerenId])), ...olcumler.map((o) => o.kisiId),
  ]);
  return satirlar.map((n) => {
    const kendi = olcumler.filter((o) => o.numuneId === n.id);
    return {
      id: n.id, uretimEmriId: n.uretimEmriId, opNo: n.opNo, balonlar: n.balonlar, kritik: n.kritik, neden: n.neden, parcaSayisi: n.parcaSayisi,
      isteyen: adlar.get(n.isteyenId) ?? null, istendi: n.istendi, durum: numuneDurumu(n.karar, kendi.length),
      karar: n.karar === null ? null : {
        karar: n.karar, not: n.kararNotu, kisi: n.kararVerenId === null ? null : (adlar.get(n.kararVerenId) ?? null), zaman: n.kararZamani!,
      },
      olcumler: kendi.map((o) => olcumCevabi(o, adlar)),
    };
  });
}

export async function acikNumuneler(db: Db): Promise<KmNumune[]> {
  return numunelerCevabi(db, await sorgular.acikNumuneler(db, NUMUNE_SINIRI));
}

export async function emirNumuneleri(db: Db, uretimEmriId: number): Promise<KmNumune[]> {
  await emirParcasi(db, uretimEmriId);
  return numunelerCevabi(db, await sorgular.emirNumuneleri(db, uretimEmriId, NUMUNE_SINIRI));
}

export async function numuneleriOku(db: Db, idler: readonly number[]): Promise<KmNumune[]> {
  return idler.length === 0 ? [] : numunelerCevabi(db, await sorgular.numuneler(db, idler));
}

export async function numuneOku(db: Db, numuneId: number): Promise<KmNumune> {
  const n = await sorgular.numune(db, numuneId);
  if (n === null) throw bulunamadi(STUDYO_ILETILER.numuneYok);
  return (await numunelerCevabi(db, [n]))[0]!;
}

export async function emirOlcumleri(db: Db, uretimEmriId: number): Promise<KmOlcum[]> {
  await emirParcasi(db, uretimEmriId);
  const olcumler = await sorgular.emirOlcumleri(db, uretimEmriId, OLCUM_SINIRI);
  const adlar = await kisiAdlari(db, olcumler.map((o) => o.kisiId));
  return olcumler.map((o) => olcumCevabi(o, adlar));
}

// Numune isteği: operatör, Arkon'un numune kuralı ya da kalite açar. Balonlar emrin parçasının etkin resimlerindendir.
export async function numuneIste(
  db: Db, kisiId: number, g: KmNumuneIstegi,
): Promise<KmNumune> {
  const malzemeNo = await emirParcasi(db, g.uretimEmriId);
  await kapanmisEmreYazma(db, g.uretimEmriId);
  const balonlar = await sorgular.etkinBalonlar(db, g.balonlar);
  const red = numuneIstegiReddi({ emirMalzemeNo: malzemeNo, istenen: g.balonlar, balonlar });
  if (red !== null) throw ret(red, 'balonlar');
  const id = await sorgular.numuneEkle(db, {
    uretimEmriId: g.uretimEmriId, opNo: g.opNo, balonlar: g.balonlar, kritik: balonlar.some((b) => b.kritik), neden: g.neden,
    parcaSayisi: g.parcaSayisi ?? null, kisiId,
  });
  return numuneOku(db, id);
}

// Kapanış sonucu yalnız onaylı kapanışı tamamlanmış emirde doludur (açık ya da onay bekleyen kapanış null).
async function kapanmisEmreYazma(db: Db, uretimEmriId: number): Promise<void> {
  const red = kapanmisEmirReddi((await kapanisSonuclari(db, [uretimEmriId])).get(uretimEmriId) != null);
  if (red !== null) throw cakisma(STUDYO_ILETILER[red]);
}

// Ölçümün adımı: verildiyse emrin ya da bölünme kollarının adımı olmalı; verilmediyse numunenin op numarasını taşıyan adım
// (op numarası emirde tektir). Yoksa boş kalır. Başlamamış adım da yazılmaz: ölçüm değişmediği için o adım bir daha silinemez, rota yenileme,
// emir kapatma ve hurda kararı takılırdı.
async function olcumunAdimi(db: Db, uretimEmriId: number, isEmriId: number | undefined, opNo: number | null): Promise<number | null> {
  if (isEmriId !== undefined) {
    const adim = await isEmriOzeti(db, isEmriId);
    const emirId = adim?.uretimEmriId;
    if (emirId === undefined) throw ret('isEmriEmirDisi', 'isEmriId');
    if (emirId !== uretimEmriId && !((await bolunmeAgaclari(db, [uretimEmriId])).get(uretimEmriId) ?? []).some((e) => e.id === emirId)) throw ret('isEmriEmirDisi', 'isEmriId');
    return adim?.durum === 'bekliyor' ? null : isEmriId;
  }
  return opNo === null ? null : (await emirAdimlari(db, [uretimEmriId])).find((a) => a.opNo === opNo && a.durum !== 'bekliyor')?.isEmriId ?? null;
}

// Ölçüm yalnız eklenir; uygunluk balonun sınırından sunucuda hesaplanır. Numuneye giren ölçü numunenin kilidini alır: aynı anda
// verilen kararla yarışmaz. Makineyi yalnız terminal bilir; bilinmeyen makine ve alet boş yazılır.
// `aletDenetimsiz`: tezgah ölçümü yapılmıştır ve terminalde kalır; aleti sonradan geçersiz olduysa da yazılır ki uygunsuz aletin ölçümleri eksik sayılmasın.
export async function olcumYaz(db: Db, kisiId: number, kaynak: KmOlcumKaynagi, g: KmOlcumVerisi, { makineId = null, aletDenetimsiz = false }: { makineId?: number | null; aletDenetimsiz?: boolean } = {}): Promise<KmOlcum[]> {
  const malzemeNo = await emirParcasi(db, g.uretimEmriId);
  await kapanmisEmreYazma(db, g.uretimEmriId);
  let numune: sorgular.NumuneSatiri | null = null;
  if (g.numuneId !== undefined) {
    if (!(await sorgular.numuneKilitle(db, g.numuneId))) throw bulunamadi(STUDYO_ILETILER.numuneYok);
    numune = await sorgular.numune(db, g.numuneId);
  }
  const istenen = g.olcumler.map((o) => o.balonId);
  const balonlar = await sorgular.etkinBalonlar(db, istenen);
  const red = olcumIstegiReddi({ uretimEmriId: g.uretimEmriId, emirMalzemeNo: malzemeNo, istenen, balonlar, numune });
  if (red !== null) throw ret(red, red === 'numuneEmirDisi' || red === 'numuneKararli' ? 'numuneId' : 'olcumler');
  if (!aletDenetimsiz) for (const id of new Set(g.olcumler.flatMap((o) => o.aletId ?? []))) if (!(await olcumAletiGecerliMi(db, id))) throw ret('aletGecersiz', 'olcumler');
  const isEmriId = await olcumunAdimi(db, g.uretimEmriId, g.isEmriId, numune?.opNo ?? null);
  // Başlamamış adımın iş emri yazılmaz, partisi de yazılamaz. Parça sırasını söyleyen ölçüm ise adıma sayılacaktır: adım başlamadan alınmaz.
  if (g.parcaSirasi !== undefined && g.isEmriId !== undefined && isEmriId === null) throw ret('olcumAdimBaslamadi', 'parcaSirasi');
  if (g.parcaSirasi !== undefined && isEmriId !== null) {
    const yer = { uretimEmriId: (await isEmriOzeti(db, isEmriId))?.uretimEmriId ?? g.uretimEmriId, isEmriId, parti: g.parti ?? null };
    // Lot kararı emri kilitler: karar verilirken yazılan ölçüm ya karardan önce görülür ya da reddedilir.
    await emriStoktanOnceKilitle(db, g.uretimEmriId);
    if (!(await olcumYeriVar(db, { ...yer, sira: g.parcaSirasi }))) throw cakisma(STUDYO_ILETILER.olcumYeriYok);
    if (await lotuKararliMi(db, { ...yer, uretimEmriId: g.uretimEmriId, sira: g.parcaSirasi })) throw cakisma(STUDYO_ILETILER.olcumLotKararli);
  }
  const balonHaritasi = new Map(balonlar.map((b) => [b.id, b]));
  const satirlar = g.olcumler.map((o) => {
    const sonuc = olcumSonucu(balonHaritasi.get(o.balonId)!, o);
    if ('ret' in sonuc) throw ret(sonuc.ret, 'olcumler');
    return {
      balonId: o.balonId, uretimEmriId: g.uretimEmriId, numuneId: g.numuneId ?? null, deger: o.deger ?? null, nitel: o.nitel ?? null,
      uygun: sonuc.uygun, kaynak, parcaSayisi: g.parcaSayisi ?? null, parcaSirasi: g.parcaSirasi ?? null, parti: isEmriId === null ? null : g.parti ?? null, kisiId, isEmriId, makineId, aletId: o.aletId ?? null,
    };
  });
  const idler = new Set(await sorgular.olcumleriEkle(db, satirlar));
  const yazilan = (await sorgular.emirOlcumleri(db, g.uretimEmriId, OLCUM_SINIRI)).filter((o) => idler.has(o.id));
  const adlar = await kisiAdlari(db, [kisiId]);
  return yazilan.map((o) => olcumCevabi(o, adlar));
}

// Numunenin tek kararı vardır (600 a: kararın sahibi Kalite Merkezi'dir). Kural Arkon kalite istasyonunun düğmeleriyle aynıdır.
export async function numuneKarari(db: Db, kisiId: number, numuneId: number, karar: KmNumuneKarari, not: string | null, gorulenOlcumId?: number | null): Promise<KmNumune> {
  if (!(await sorgular.numuneKilitle(db, numuneId))) throw bulunamadi(STUDYO_ILETILER.numuneYok);
  const n = (await sorgular.numune(db, numuneId))!;
  await kapanmisEmreYazma(db, n.uretimEmriId);
  if (n.karar !== null) throw cakisma(STUDYO_ILETILER.kararVar);
  const olcumler = await sorgular.numuneOlcumleri(db, [numuneId]);
  if (goruntuEskiMi(gorulenOlcumId, enYeni(olcumler))) throw cakisma(OLCUMLER_DEGISTI);
  const red = numuneKarariReddi(karar, not, n.balonlar, olcumler);
  if (red !== null) throw ret(red, red === 'redGerekcesiz' ? 'not' : 'karar');
  if (!(await sorgular.numuneKarariYaz(db, { numuneId, karar, not, kisiId }))) throw cakisma(STUDYO_ILETILER.kararVar);
  return numuneOku(db, numuneId);
}

// 3970 a: parçanın PFMEA zincirleri proses modülündedir; okuyucu kablolamada bağlanır (proses kalite-merkezi'ni ithal ettiği için doğrudan
// ithal döngü olur). Bağ yoksa kontrol planı bugünkü gibi çalışır ve ekran "PFMEA bağlı değil" der. Okuyucu yetki denetlemez.
export type PfmeaKaynagiCozucusu = (db: Db, malzemeNo: number) => Promise<KmPfmeaKaynagi | null>;
let pfmeaCozucu: PfmeaKaynagiCozucusu | null = null;
export const pfmeaKaynagiCozucusuKaydet = (c: PfmeaKaynagiCozucusu | null): void => { pfmeaCozucu = c; };

export async function parcaPfmeasi(db: Db, malzemeNo: number): Promise<KmPfmeaCevabi> {
  if (pfmeaCozucu === null) return { pfmea: null, bagli: false };
  return { pfmea: await pfmeaCozucu(db, malzemeNo), bagli: true };
}

// 3998-4: kontrol planı yayını. Ekranda görülen tablo ve plan sürümü bugünküyse plan içeriği donmuş revizyon olarak deftere yazılır.
// Değişmemiş plan ikinci kez yayınlanmaz. Değişiklik Yönetimi kapısı kablolamada bağlanır (DY tarafı ECO öğesini tanıyınca); bağ yoksa
// yayın serbesttir.
let kontrolPlaniKapisi: BelgeKapisi<Db> | null = null;
export const kontrolPlaniKapisiKaydet = (k: BelgeKapisi<Db> | null): void => { kontrolPlaniKapisi = k; };

export async function kontrolPlaniniYayinla(db: Db, kisiId: number, resimId: number, g: KmKontrolPlaniYayinlaGovdesi): Promise<KmResim> {
  if ((await sorgular.resmiKilitle(db, resimId)) === null) throw bulunamadi(STUDYO_ILETILER.resimYok);
  const r = (await sorgular.resim(db, resimId))!;
  if (!r.aktif) throw ret('resimPasif');
  const eskiResimler = await parcaninEskiResimleri(db, r.malzemeNo);
  if (eskiResimler.has(resimId)) throw ret('resimEski');
  if (r.kontrolTablosuSurum !== g.kontrolTablosuSurum || r.surum !== g.planSurum) throw cakisma(STUDYO_ILETILER.surumDegisti);
  const [cevap] = await resimlerCevabi(db, [r]);
  if (cevap!.kontrolPlaniYayini?.guncel === true) throw ret('kontrolPlaniDegismedi');
  const operasyonlar = await yururlukteOperasyonlar(db, [r.malzemeNo]);
  const icerik = kontrolPlaniIcerigi(cevap!, (await parcaNumunePlanlari(db, r.malzemeNo, operasyonlar)).planlar, operasyonlar);
  const revizyon = await sorgular.sonrakiYayinRevizyonu(db, r.malzemeNo);
  await sorgular.kontrolPlaniYayinEkle(db, { malzemeNo: r.malzemeNo, revizyon, resimId, kontrolTablosuSurum: r.kontrolTablosuSurum, kisiId, icerik });
  if (kontrolPlaniKapisi !== null) {
    // Parçanın başka güncel resminin yayını yürürlükte kalır; yalnız bu resmin ve eski ya da kaldırılmış resimlerin yayınları iner.
    const guncelDigerleri = new Set((await sorgular.parcaResimleri(db, r.malzemeNo)).map((x) => x.id).filter((id) => id !== resimId && !eskiResimler.has(id)));
    const inenler = (await sorgular.parcaninKontrolPlaniYayinlari(db, r.malzemeNo)).filter((y) => y.revizyon !== revizyon && !guncelDigerleri.has(y.resimId));
    const onceki = inenler[0];
    await kontrolPlaniKapisi(db, {
      tur: 'kontrol-plani', malzemeId: r.malzemeNo, revizyonId: revizyon, surum: null, inenIdler: inenler.map((y) => y.revizyon), etiket: `Rev ${String(revizyon)}`,
      eskiEtiket: onceki === undefined ? null : `Rev ${String(onceki.revizyon)}`, kisiId, emirsizOnay: g.emirsizOnay === true,
      degisenler: async () => (onceki === undefined ? [] : kontrolPlaniFarki(await sorgular.kontrolPlaniYayinIcerigi(db, r.malzemeNo, onceki.revizyon), icerik)),
    });
  }
  return resimOku(db, resimId);
}

// 3998-4: Değişiklik Yönetimi'nin parça revizyonları ekranı için yayın listesi (yeni önce). Okuyucu yetki denetlemez.
export interface KontrolPlaniSurumu {
  revizyon: number; resimId: number; resimAdi: string; cizimRevizyonu: string | null; kontrolTablosuSurum: number; yayinlayanKisiId: number; yayin: string;
}
export async function parcaninKontrolPlaniSurumleri(db: Db, malzemeId: number): Promise<{ surumler: KontrolPlaniSurumu[]; yayinlanmamisDegisiklik: boolean }> {
  const yayinlar = await sorgular.parcaninKontrolPlaniYayinlari(db, malzemeId);
  const resimler = await resimlerCevabi(db, await sorgular.parcaResimleri(db, malzemeId));
  // Parçadan kaldırılmış resmin yayını da listede kalır; adı ve revizyonu resim satırından okunur.
  const adlar = new Map(resimler.map((x): [number, { ad: string; revizyon: string | null }] => [x.id, { ad: x.ad, revizyon: x.revizyon }]));
  for (const id of new Set(yayinlar.map((y) => y.resimId))) {
    if (adlar.has(id)) continue;
    const x = await sorgular.resim(db, id);
    if (x !== null) adlar.set(id, { ad: x.ad, revizyon: (await gosterilenRevizyonlar(db, [x])).get(id) ?? null });
  }
  // Yayınlanmamış değişiklik: güncel (eski olmayan) resimlerden biri balonluysa ve yayını yoksa ya da yayındakinden farklıysa.
  const yayinlanmamisDegisiklik = resimler.some((x) => x.eski !== true && x.balonlar.length > 0 && x.kontrolPlaniYayini?.guncel !== true);
  return {
    surumler: yayinlar.map((y) => ({
      revizyon: y.revizyon, resimId: y.resimId, resimAdi: adlar.get(y.resimId)?.ad ?? '', cizimRevizyonu: adlar.get(y.resimId)?.revizyon ?? null,
      kontrolTablosuSurum: y.kontrolTablosuSurum, yayinlayanKisiId: y.yayinlayanKisiId, yayin: y.yayin,
    })),
    yayinlanmamisDegisiklik,
  };
}
