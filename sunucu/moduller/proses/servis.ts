import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, dogrulama, eskiSurum } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import type {
  NcKutuphaneCevabi, NcProgramCevabi, NcProgramYazmaCevabi, PfmeaAksiyonKaydi, PfmeaApKurali, PfmeaCevabi, ProsesNcProgrami, ProsesPanoCevabi, ProsesPanoHalkalariCevabi, ProsesPanoSatiri, ProsesParcaCevabi, ProsesRevizyonu, PfmeaYayinCevabi,
} from '#paylasilan/sozlesme/proses.ts';
import { pfmeaYayinCevabi } from '#paylasilan/sozlesme/proses.ts';
import type { ncProgramEkleGovdesi, ncProgramKaydetGovdesi, ncProgramOnaylaGovdesi, ncProgramOnRotaBaglaGovdesi, ncProgramOperasyonGovdesi, pfmeaApGovdesi, pfmeaKaydetGovdesi, pfmeaOperasyonTasiGovdesi, pfmeaPlanlamaGovdesi, pfmeaYapiGovdesi, pfmeaYayinlaGovdesi } from '#paylasilan/sozlesme/proses.ts';
import type { FarkSatiri } from '#paylasilan/icerik-farki.ts';
import { FIRMADA_MUAYENE_ADI } from '#paylasilan/kaynakta-muayene.ts';
import { VARSAYILAN_AP_KURALLARI } from '#paylasilan/pfmea.ts';
import type { BelgeKapisi } from '#paylasilan/yururluk-kapisi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type {
  OnRotaAktarCevabi, OnRotaAktarimCevabi, OnRotaCevabi, OnRotaListeCevabi, OnRotaMaddeleriCevabi, OnRotaSecenekleriCevabi, OnRotaYazmaCevabi, onRotaEkleGovdesi, onRotaKaydetGovdesi, onRotaMaddeleriKaydetGovdesi,
} from '#paylasilan/sozlesme/proses-on-rota.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { malzemelerinParcaCizimleri } from '../belge-merkezi/disari.ts';
import { yururluktekiParcaRevizyonlari } from '../degisiklik-yonetimi/disari.ts';
import { ilkParcaKararlari, studyoParcasi } from '../kalite-merkezi/disari.ts';
import { aktifIstasyonlar, aktifMakineler, istasyonAdlari, istasyonlar as istasyonlarListesi, makineGetir, operasyonTipleri } from '../istasyonlar/disari.ts';
import { kisiAdlari, kisiSecenekleri } from '../kisiler/disari.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import {
  durumRevizyonlari, gecerliTalimatlarToplu, onRotadanTaslakAc, operasyonDefteri, onRotadanTaslakOnizle, type OnRotaAktarimi, revizyonlarinOperasyonKimlikleri, revizyonOperasyonKimlikleri, revizyonYururlukleri, sureler, yururluktekiRevizyon, yururluktekiRevizyonIdleri,
} from '../rota/disari.ts';
import { pfmeaGoreviAc, pfmeaGoreviGuncelle, pfmeaGoreviKapat, pfmeaGorevleri, pfmeaGorevleriniKilitle } from '../projeler/disari.ts';
import type { PfmeaGorevDurumu } from '../projeler/disari.ts';
import { acikEmirler, malzemelerinAcikEmirleri } from '../uretim-emirleri/disari.ts';
import {
  akisSayilari, aksiyonGorevIslemi, aksiyonGorevReddi, apKurallariReddi, ncKimlikReddi, ncOnayReddi, ncOnayYeriReddi, ncOperasyonBagiReddi, ncSayilanDurum, ncYeri, onRotaBagReddi, onRotaNcReddi, ncYazimDurumu, pfmeaPanoOzeti, bosOperasyonReddi, oncekiGerekceler, operasyonBagiReddi, yayinEksikleri, YAYIN_EKSIK_ILETISI, pfmeaYapiReddi, zincirOgeReddi, ayniRevizyon, cizimHalkasi, eylemOnceligi, pfmeaReddi, gecerliProgramlar, ilkParcaHalkasi, kontrolHalkasi, ncHalkalari, operasyonlar, planKarakteristigi, plansizOperasyonlar, revizyonKoduGecerliMi,
  revizyonListesi, revizyonSec, rotaHalkasi, zincir, zincirNolariVer, agacReddi, agacSirasi, aktarimGirdisi, aktarimReddi, onRotaIstasyonu, onRotaKritiklikReddi, onRotaMaddeReddi, onRotaNcGerekir, onRotaOnayReddi, onRotaOzeti, onRotaReddi, onRotaYazimReddi,
} from './kurallar.ts';
import { prosesListeIzleri } from './iz.ts';
import * as sorgular from './sorgular.ts';
import { ncSurumFarki, pfmeaYayinFarki } from './yururluk-kurallari.ts';
import type { NcYeri, OperasyonBagi, OperasyonGirdisi } from './kurallar.ts';

const ACIK_TASLAK = new Set(['taslak', 'onay_bekliyor', 'onayli']);

// Adım kaynağının görünen adı: makine kodu, istasyon ve kişi adı; sahiplerinin disari okumasından.
async function tezgahAdlari(db: Db, kaynaklar: readonly { tur: 'makine' | 'kisi' | 'istasyon'; id: number }[]): Promise<Map<string, string>> {
  const idler = (tur: string) => [...new Set(kaynaklar.filter((k) => k.tur === tur).map((k) => k.id))];
  const sonuc = new Map<string, string>();
  for (const id of idler('makine')) {
    const m = await makineGetir(db, id);
    if (m) sonuc.set(`makine:${String(id)}`, m.kod);
  }
  for (const [id, ad] of await istasyonAdlari(db, idler('istasyon'))) sonuc.set(`istasyon:${String(id)}`, ad);
  for (const [id, ad] of await kisiAdlari(db, idler('kisi'))) sonuc.set(`kisi:${String(id)}`, ad);
  return sonuc;
}

// Parçanın teknik resim revizyonları: Belge Merkezi'nin parça çizimi (3755 emir revizyonuyla aynı kaynak) ve yürürlükteki parça revizyonu.
async function parcaRevizyonlari(db: Db, malzemeNo: number): Promise<{ liste: ProsesRevizyonu[]; yururlukte: string | null }> {
  const cizim = (await malzemelerinParcaCizimleri(db, [malzemeNo])).get(malzemeNo);
  const yururlukte = (await yururluktekiParcaRevizyonlari(db, [malzemeNo])).get(malzemeNo) ?? null;
  const liste = revizyonListesi((cizim?.revizyonlar ?? []).map((r) => ({ kod: r.revKodu, durum: r.durum, sira: r.sira })), yururlukte,
    (await sorgular.parcaninProgramlari(db, malzemeNo)).map((p) => p.revizyonKodu));
  return { liste, yururlukte };
}

// Seçili revizyonun NC programları; kart ve makine adları sahiplerinin okumasından.
async function makineKodlari(db: Db, idler: readonly (number | null)[]): Promise<Map<number, string>> {
  const makineler = new Map<number, string>();
  for (const id of new Set(idler.filter((x): x is number => x !== null))) {
    const m = await makineGetir(db, id);
    if (m) makineler.set(id, m.kod);
  }
  return makineler;
}

async function ncProgramlari(db: Db, malzemeNo: number, secili: string | null): Promise<ProsesNcProgrami[]> {
  const programlar = await yerlestir(db, await programAyrintilari(db, gecerliProgramlar(await sorgular.parcaninProgramlari(db, malzemeNo), secili)), () => malzemeNo);
  const defter = programlar.some((p) => p.operasyonDurumu === 'kalkan') ? await operasyonDefteri(db, malzemeNo) : [];
  return programlar.map((p) => ({
    ...p, opNo: p.opNo!, operasyonDurumu: p.operasyonDurumu!,
    kalkanAdi: p.operasyonDurumu === 'kalkan' ? defter.find((d) => d.operasyonId === p.operasyonId)?.ad ?? null : null,
  }));
}

// Yürürlükteki Standart rotanın operasyonları: parça -> (operasyon kimliği -> bugünkü numara). Rotası olmayan parça haritada yoktur.
async function bugunkuNumaralar(db: Db, malzemeIdleri: readonly number[]): Promise<Map<number, Map<number, number>>> {
  const revizyonlar = await yururluktekiRevizyonIdleri(db, [...new Set(malzemeIdleri)]);
  const kimlikler = await revizyonlarinOperasyonKimlikleri(db, [...revizyonlar.values()]);
  return new Map([...revizyonlar].map(([malzemeId, rev]) => [malzemeId, new Map([...kimlikler.get(rev)!].map(([opNo, id]) => [id, opNo]))]));
}

// Programın numarası ve yeri bugünkü rotadan okunur (4996).
export async function yerlestir<T extends OperasyonBagi>(db: Db, programlar: readonly T[], malzemesi: (p: T) => number | null): Promise<(T & NcYeri)[]> {
  const numaralar = await bugunkuNumaralar(db, programlar.flatMap((p) => malzemesi(p) ?? []));
  return programlar.map((p) => ({ ...p, ...ncYeri(p, numaralar.get(malzemesi(p) ?? 0) ?? new Map()) }));
}

// Programların takım, aparat, tezgâh ve onaylayan adıyla ayrıntısı; parça görünümü ve tek program okuması paylaşır.
async function programAyrintilari<T extends sorgular.NcProgramKaydi & { genelYerine: boolean }>(db: Db, programlar: readonly T[]) {
  const idler = programlar.map((p) => p.id);
  const [takimlar, aparatlar] = [await sorgular.takimlar(db, idler), await sorgular.aparatlar(db, idler)];
  const kartlar = await malzemeOzetleri(db, [...takimlar.map((t) => t.malzemeId), ...aparatlar.map((a) => a.malzemeId)]);
  const kart = (id: number) => {
    const k = kartlar.get(id);
    return { id, kod: k?.kod ?? `#${String(id)}`, ad: k?.ad ?? null };
  };
  const makineler = await makineKodlari(db, programlar.map((p) => p.makineId));
  const onaylayanlar = await kisiAdlari(db, programlar.flatMap((p) => (p.onaylayanId === null ? [] : [p.onaylayanId])));
  return programlar.map((p) => ({
    id: p.id, operasyonId: p.operasyonId, opNo: p.opNo as T['opNo'], programKimligi: p.programKimligi, revizyonKodu: p.revizyonKodu, ad: p.ad, kontrol: p.kontrol,
    makine: p.makineId === null ? null : { id: p.makineId, kod: makineler.get(p.makineId) ?? `#${String(p.makineId)}` },
    camYazilimi: p.camYazilimi, camDosyasi: p.camDosyasi, sifirNoktasi: p.sifirNoktasi, cevrimSuresiDk: p.cevrimSuresiDk, durum: p.durum,
    aciklama: p.aciklama, surum: p.surum, guncelleme: p.guncelleme, genelYerine: p.genelYerine,
    onay: p.onay, onaylayan: p.onaylayanId === null ? null : onaylayanlar.get(p.onaylayanId) ?? null,
    takimlar: takimlar.filter((t) => t.programId === p.id).map((t) => ({ tNo: t.tNo, kart: kart(t.malzemeId), tutucu: t.tutucu, cikintiMm: t.cikintiMm, islem: t.islem })),
    aparatlar: aparatlar.filter((a) => a.programId === p.id).map((a) => ({ kart: kart(a.malzemeId), aciklama: a.aciklama })),
  }));
}

// Parça proses dosyası (3290): halkalar sahiplerin disari.ts okumasıdır; NC, takım ve bağlama Proses'in kendi kaydıdır (3800).
export async function parcaDosyasi(db: Db, malzemeNo: number, istenenRev: string | null = null): Promise<ProsesParcaCevabi> {
  const kart = (await malzemeOzetleri(db, [malzemeNo])).get(malzemeNo);
  if (!kart) throw bulunamadi('Malzeme kartı bulunamadı.');

  const rota = await yururluktekiRevizyon(db, malzemeNo);
  const acikTaslak = (await durumRevizyonlari(db, malzemeNo)).some((r) => ACIK_TASLAK.has(r.durum));
  const olculen = new Map(rota === null ? [] : (await sureler(db, rota.id, null)).adimlar.map((a) => [a.opNo, a.ozet.islem]));
  const tezgahlar = await tezgahAdlari(db, (rota?.adimlar ?? []).flatMap((a) => (a.fason === null && a.kaynak !== null ? [a.kaynak] : [])));
  const adimlar: OperasyonGirdisi[] = (rota?.adimlar ?? []).map((a) => {
    const k = a.kaynak;
    const o = olculen.get(a.opNo) ?? null;
    return {
      opNo: a.opNo, ad: a.ad, fason: a.fason !== null,
      tezgah: a.fason !== null || k === null ? null : (tezgahlar.get(`${k.tur}:${String(k.id)}`) ?? null),
      ayarSuresiDk: a.ayarSuresiDk, birimSureDk: a.birimSureDk,
      gercek: o === null ? null : { ortancaDk: o.ortancaDk, n: o.n },
    };
  });
  // Talimat adımın operasyon kimliğiyle okunur; OP numarası rotada yeniden dizilse de doğru adımın talimatı (3250-2).
  const kimlikler = rota === null ? new Map<number, number>() : await revizyonOperasyonKimlikleri(db, rota.id);
  const talimatlar = await gecerliTalimatlarToplu(db, adimlar.map((a) => ({ malzemeId: malzemeNo, opNo: a.opNo, operasyonId: kimlikler.get(a.opNo) ?? null })));
  const talimatli = new Set(adimlar.filter((a) => talimatlar.has(`${String(malzemeNo)}:${String(a.opNo)}`)).map((a) => a.opNo));

  const studyo = await studyoParcasi(db, malzemeNo);
  const resimler = studyo.resimler.filter((r) => r.aktif && r.tur === 'resim' && r.eski !== true);
  const balonlar = studyo.resimler.filter((r) => r.aktif && r.eski !== true).flatMap((r) => r.balonlar);
  const planli = new Set(studyo.numunePlanlari.filter((p) => p.kurallar.length > 0).map((p) => p.opNo));
  const opKarakteristigi = new Map(studyo.numunePlanlari.filter((p) => planli.has(p.opNo))
    .map((p) => [p.opNo, planKarakteristigi(p.kurallar, balonlar)]));
  const karakteristik = balonlar.length;

  const revizyonlar = await parcaRevizyonlari(db, malzemeNo);
  const seciliRevizyon = revizyonSec(revizyonlar.liste, istenenRev);
  const nc = await ncProgramlari(db, malzemeNo, seciliRevizyon);
  const ncHalka = ncHalkalari(nc.map((p) => ({ ad: p.ad, durum: ncSayilanDurum(p.durum, p.operasyonDurumu), takimSayisi: p.takimlar.length, aparatSayisi: p.aparatlar.length })));

  const tumEmirler = await malzemelerinAcikEmirleri(db, [malzemeNo]);
  // Taslağın ilk parçası olmaz: üretime verilmemiştir.
  const emirler = tumEmirler.filter((e) => e.durum !== 'taslak');
  const kararlar = await ilkParcaKararlari(db, emirler.map((e) => e.id));
  const kararListesi = [...kararlar.values()];

  return {
    malzeme: { no: kart.id, kod: kart.kod, ad: kart.ad },
    parcaRevizyonu: revizyonlar.yururlukte,
    rota: rota === null ? null : { revizyon: rota.harf, acikTaslak },
    halkalar: zincir({
      cizim: cizimHalkasi({ revizyonlar: resimler.map((r) => r.revizyon), alinmamis: studyo.alinmamis }),
      rota: rotaHalkasi({ yururlukte: rota === null ? null : { harf: rota.harf, adimSayisi: rota.adimlar.length }, acikTaslak }),
      ...ncHalka,
      kontrol: kontrolHalkasi({ karakteristik, plansizOplar: plansizOperasyonlar(adimlar, planli) }),
      ilkParca: ilkParcaHalkasi({
        acikEmir: emirler.length, taslak: tumEmirler.length - emirler.length, onay: kararListesi.filter((k) => k.karar === 'onay').length, ret: kararListesi.filter((k) => k.karar === 'ret').length,
      }),
    }),
    operasyonlar: operasyonlar(adimlar, talimatli, opKarakteristigi, akisSayilari(studyo.resimler.filter((r) => r.aktif && r.eski !== true)), kimlikler),
    revizyonlar: revizyonlar.liste,
    seciliRevizyon,
    ncProgramlari: nc,
  };
}

/* ---------------- NC/CAM program yazma (3800) ---------------- */

type ProgramGirdisi = Omit<ReturnType<typeof ncProgramKaydetGovdesi.parse>, 'surum'>;

const KISITLAR = {
  proses_nc_programi_ad_tekil: { ileti: 'Bu operasyonda aynı revizyon için aynı adla bir program zaten var.', alan: 'ad' },
  proses_nc_programi_kimlik_tekil: { ileti: 'Bu program kimliği başka bir programda kullanılıyor.', alan: 'programKimligi' },
  proses_nc_takimi_t_no_tekil: { ileti: 'Aynı takım numarası listede iki kez var.', alan: 'takimlar' },
  proses_nc_aparati_kart_tekil: { ileti: 'Aynı aparat listede iki kez var.', alan: 'aparatlar' },
} as const;

// Kartlar Malzemeler'den doğrulanır: takım sarf ya da demirbaş kartı (Takımhane kütüphanesi), aparat demirbaş kartıdır; makine İstasyonlar'dan.
// Kayıtta revizyon değişmiyorsa (korunan) güncel listede aranmaz: teknik resimden kalkmış revizyonun programı da kaydedilir, eski yapılır.
// Kartı olmayan eBOM parçasının programı (4077 a) revizyona özel olamaz: revizyon parçanın teknik resminden gelir.
async function girdiDenetle(db: Db, malzemeNo: number | null, g: ProgramGirdisi, korunan: string | null = null): Promise<string | null> {
  const kimlikRed = ncKimlikReddi(g.programKimligi, g.durum);
  if (kimlikRed !== null) throw dogrulama(kimlikRed, 'programKimligi');
  if (malzemeNo === null && g.revizyonKodu !== null) throw dogrulama('Parça kartı olmayan programın revizyonu "Tüm revizyonlar"dır.', 'revizyonKodu');
  const rev = malzemeNo === null ? null
    : korunan !== null && g.revizyonKodu !== null && ayniRevizyon(korunan, g.revizyonKodu)
      ? korunan
      : revizyonKoduGecerliMi((await parcaRevizyonlari(db, malzemeNo)).liste, g.revizyonKodu);
  if (rev === false) throw dogrulama('Bu revizyon parçanın teknik resim revizyonları arasında yok.', 'revizyonKodu');
  if (g.makineId !== null && (await makineGetir(db, g.makineId)) === null) throw dogrulama('Tezgâh bulunamadı.', 'makineId');
  const kartlar = await malzemeOzetleri(db, [...g.takimlar.map((t) => t.malzemeId), ...g.aparatlar.map((a) => a.malzemeId)]);
  for (const t of g.takimlar) {
    const k = kartlar.get(t.malzemeId);
    if (k === undefined || (k.tur !== 'sarf' && k.tur !== 'demirbas')) throw dogrulama(`${t.tNo}: takım kartı sarf ya da demirbaş kartı olmalı.`, 'takimlar');
  }
  for (const a of g.aparatlar) {
    const k = kartlar.get(a.malzemeId);
    if (k === undefined || k.tur !== 'demirbas') throw dogrulama('Aparat kartı demirbaş kartı olmalı.', 'aparatlar');
  }
  return rev;
}

const yazim = (g: ProgramGirdisi, rev: string | null): sorgular.ProgramYazimi => ({
  programKimligi: g.programKimligi, revizyonKodu: rev, ad: g.ad, kontrol: g.kontrol, makineId: g.makineId, camYazilimi: g.camYazilimi, camDosyasi: g.camDosyasi,
  sifirNoktasi: g.sifirNoktasi, cevrimSuresiDk: g.cevrimSuresiDk, durum: g.durum, aciklama: g.aciklama,
});

// Operasyon tiplerinin katalog grubu (NC yalnız talaşlıda, 4183); pasif tip de grubunu korur.
async function tipGruplari(db: Db, idler: readonly (number | null)[]): Promise<Map<number, string>> {
  const istenen = new Set(idler.filter((x): x is number => x !== null));
  if (istenen.size === 0) return new Map();
  return new Map((await operasyonTipleri(db, { pasiflerDahil: true })).filter((t) => istenen.has(t.id)).map((t) => [t.id, t.grup]));
}

// Ön rota bağı denetimi (4077 a): ön rota satırı kilitlenir; aynı anda OP'yi silen ön rota kaydı ile bağ sıralanır.
async function onRotaBagiDenetle(db: Db, bag: { onRotaId: number; opNo: number }, programMalzemesi: number | null): Promise<number | null> {
  const r = await sorgular.onRotaBul(db, bag.onRotaId, true);
  if (r === null) throw bulunamadi('Ön rota bulunamadı.');
  const satir = (await sorgular.onRotaOperasyonlari(db, [bag.onRotaId])).find((o) => o.opNo === bag.opNo) ?? null;
  const op = satir === null ? null : { sinif: satir.sinif, tipGrubu: (await tipGruplari(db, [satir.operasyonTipiId])).get(satir.operasyonTipiId ?? 0) ?? null };
  const s = onRotaBagReddi({ onRota: r, operasyon: op, programMalzemesi });
  if ('red' in s) throw dogrulama(s.red, 'onRota');
  return s.malzemeId;
}

// Program önce eklenir (4077 a): parça kartı ya da ön rota bağından biri yeter; rota operasyonu ve ön rota operasyonu boş olabilir.
export async function ncProgramEkle(db: Db, kisiId: number, govde: ReturnType<typeof ncProgramEkleGovdesi.parse>): Promise<NcProgramYazmaCevabi> {
  if (govde.malzemeNo === null && govde.onRota === null) throw dogrulama('Parça ya da ön rota seçin.', 'malzemeNo');
  if (govde.malzemeNo === null && govde.operasyonId !== null) throw dogrulama('Rota operasyonu parça kartıyla seçilir.', 'operasyonId');
  if (govde.malzemeNo !== null && (await malzemeOzetleri(db, [govde.malzemeNo])).get(govde.malzemeNo) === undefined) throw bulunamadi('Malzeme kartı bulunamadı.');
  const d = ncYazimDurumu(null, govde.durum);
  if ('red' in d) throw dogrulama(d.red, 'durum');
  const malzemeId = govde.onRota === null ? govde.malzemeNo : await onRotaBagiDenetle(db, govde.onRota, govde.malzemeNo);
  const operasyon = govde.operasyonId === null || govde.malzemeNo === null ? null
    : (await operasyonDefteri(db, govde.malzemeNo)).find((x) => x.operasyonId === govde.operasyonId);
  if (operasyon === undefined) throw dogrulama('Bu operasyon parçanın rotasında yok; sayfayı yenileyin.', 'operasyonId');
  const rev = await girdiDenetle(db, malzemeId, govde);
  return kisitKorumali(KISITLAR, async () => {
    const s = await sorgular.programEkle(db, { malzemeId, operasyon: operasyon === null ? null : { id: operasyon.operasyonId, kayitliOpNo: operasyon.kayitliOpNo }, onRota: govde.onRota }, { ...yazim(govde, rev), durum: d.durum }, kisiId);
    await sorgular.altlariYaz(db, s.id, govde.takimlar, govde.aparatlar);
    return s;
  });
}

// Program, takım listesi ve aparatlar birlikte yazılır; arada başkası kaydettiyse 409 (sürüm). Program silinmez, "eski" yapılır.
export async function ncProgramKaydet(db: Db, kisiId: number, id: number, govde: ReturnType<typeof ncProgramKaydetGovdesi.parse>): Promise<NcProgramYazmaCevabi> {
  const mevcut = await sorgular.programKilitle(db, id);
  if (mevcut === null) throw bulunamadi('NC programı bulunamadı.');
  if (mevcut.surum !== govde.surum) throw eskiSurum();
  const d = ncYazimDurumu(mevcut.durum, govde.durum);
  if ('red' in d) throw dogrulama(d.red, 'durum');
  const rev = await girdiDenetle(db, mevcut.malzemeId, govde, mevcut.revizyonKodu);
  return kisitKorumali(KISITLAR, async () => {
    const s = await sorgular.programGuncelle(db, id, govde.surum, { ...yazim(govde, rev), durum: d.durum }, kisiId);
    if (s === null) throw eskiSurum();
    await sorgular.altlariYaz(db, id, govde.takimlar, govde.aparatlar);
    await onayDustu(db, mevcut);
    return s;
  });
}

// Ön rota operasyonunda seçim (4077 a): kütüphanedeki program ön rotanın OP'sine bağlanır ya da bağı kaldırılır. İçerik ve onay
// değişmez. Eski program bağlanmaz (kullanılmayan program seçilmez).
export async function ncProgramOnRotaBagla(
  db: Db, kisiId: number, id: number, govde: ReturnType<typeof ncProgramOnRotaBaglaGovdesi.parse>,
): Promise<NcProgramYazmaCevabi> {
  const mevcut = await sorgular.programKilitle(db, id);
  if (mevcut === null) throw bulunamadi('NC programı bulunamadı.');
  if (mevcut.surum !== govde.surum) throw eskiSurum();
  if (govde.onRota !== null && mevcut.durum === 'eski') throw dogrulama('Eski program operasyona bağlanmaz.', 'durum');
  if (govde.onRota === null && mevcut.malzemeId === null) throw dogrulama('Parça kartı olmayan programın ön rota bağı kaldırılamaz; başka operasyona bağlayın.', 'onRota');
  const malzemeId = govde.onRota === null ? mevcut.malzemeId : await onRotaBagiDenetle(db, govde.onRota, mevcut.malzemeId);
  const s = await sorgular.programOnRotaBagla(db, id, govde.surum, govde.onRota, malzemeId, kisiId);
  if (s === null) throw eskiSurum();
  return s;
}

// Rota operasyonu bağı (4996): operasyonu belirsiz, rotadan kalkmış ya da hiç seçilmemiş program yürürlükteki bir operasyona geçer.
export async function ncProgramOperasyonaBagla(
  db: Db, kisiId: number, id: number, govde: ReturnType<typeof ncProgramOperasyonGovdesi.parse>,
): Promise<NcProgramYazmaCevabi> {
  const mevcut = await sorgular.programKilitle(db, id);
  if (mevcut === null) throw bulunamadi('NC programı bulunamadı.');
  if (mevcut.surum !== govde.surum) throw eskiSurum();
  const red = ncOperasyonBagiReddi(mevcut, await ncDurumu(db, mevcut));
  if (red !== null) throw dogrulama(red, 'operasyonId');
  const hedef = (await parcaOperasyonlari(db, mevcut.malzemeId!)).hedef(govde.operasyonId);
  if (hedef === undefined) throw dogrulama('Seçilen operasyon yürürlükteki rotada yok; sayfayı yenileyin.', 'operasyonId');
  return kisitKorumali(KISITLAR, async () => {
    const s = await sorgular.programOperasyonaBagla(db, id, govde.surum, { id: hedef.operasyonId, kayitliOpNo: hedef.kayitliOpNo }, kisiId);
    if (s === null) throw eskiSurum();
    await onayDustu(db, mevcut);
    return s;
  });
}
const ncDurumu = async (db: Db, p: sorgular.NcProgramKaydi) => (await yerlestir(db, [p], (x) => x.malzemeId))[0]!.operasyonDurumu;

// Tek program (4077 a): ön rota görünümünde düzenlemek için; parçası ya da rota operasyonu olmayabilir.
export async function ncProgramGetir(db: Db, id: number): Promise<NcProgramCevabi> {
  const kayit = await sorgular.programGetir(db, id);
  if (kayit === null) throw bulunamadi('NC programı bulunamadı.');
  const p = (await yerlestir(db, [kayit], (x) => x.malzemeId))[0]!;
  const [a] = await programAyrintilari(db, [{ ...p, genelYerine: false }]);
  if (a === undefined) throw bulunamadi('NC programı bulunamadı.');
  const { genelYerine: _, ...program } = a;
  return { program: { ...program, operasyonDurumu: p.operasyonDurumu, malzemeNo: p.malzemeId, onRota: p.onRotaId === null || p.onRotaOpNo === null ? null : { onRotaId: p.onRotaId, opNo: p.onRotaOpNo } } };
}

// Onay (3923-5): okunan sürüm onaylanır; onaylayan ve zaman saklanır.
export async function ncProgramOnayla(db: Db, kisiId: number, id: number, { surum, emirsizOnay }: ReturnType<typeof ncProgramOnaylaGovdesi.parse>): Promise<NcProgramYazmaCevabi> {
  const mevcut = await sorgular.programKilitle(db, id);
  if (mevcut === null) throw bulunamadi('NC programı bulunamadı.');
  if (mevcut.surum !== surum) throw eskiSurum();
  const red = ncOnayReddi(mevcut.durum) ?? ncOnayYeriReddi(mevcut, await ncDurumu(db, mevcut));
  if (red !== null) throw dogrulama(red, 'durum');
  if (mevcut.malzemeId === null) throw dogrulama('Onay için parça kartı gerekir.', 'durum');
  const s = await sorgular.programOnayla(db, id, surum, kisiId);
  if (s === null) throw eskiSurum();
  await sorgular.ncSurumuYaz(db, id);
  if (ecoKapisi !== null) {
    const [yeni, eski] = await sorgular.sonNcSurumleri(db, id);
    const surumAdi = (x: { ad: string; surum: number }): string => `${x.ad} sürüm ${String(x.surum)}`;
    await ecoKapisi(db, {
      tur: 'nc-programi', malzemeId: mevcut.malzemeId, revizyonId: id, surum: s.surum, inenIdler: [id], etiket: surumAdi(yeni!), eskiEtiket: eski === undefined ? null : surumAdi(eski),
      kisiId, emirsizOnay: emirsizOnay === true, degisenler: () => ncDegisenleri(db, eski, yeni!),
    });
  }
  return s;
}

async function ncDegisenleri(db: Db, eski: sorgular.NcSurumIcerigi | undefined, yeni: sorgular.NcSurumIcerigi): Promise<FarkSatiri[]> {
  if (eski === undefined) return [];
  const icerikler = [eski, yeni];
  const kartlar = await malzemeOzetleri(db, icerikler.flatMap((x) => [...x.icerik.takimlar, ...x.icerik.aparatlar].map((t) => t.malzemeId)));
  const makineler = await makineKodlari(db, icerikler.map((x) => x.icerik.program.makineId));
  return ncSurumFarki(eski, yeni, { kart: (id) => kartlar.get(id)?.kod ?? null, makine: (id) => makineler.get(id) ?? null });
}

// ECO kapısı (3998-3; 4952): Değişiklik Yönetimi kablolamada bağlar.
let ecoKapisi: BelgeKapisi<Db> | null = null;
export function prosesEcoKapisiKaydet(k: BelgeKapisi<Db> | null): () => void {
  const onceki = ecoKapisi;
  ecoKapisi = k;
  return () => { ecoKapisi = onceki; };
}
// 4952: onaylı program düzenlenince ya da başka operasyona geçince onayı düşer; Değişiklik Yönetimi yürürlük kaydını buna göre kapatır.
export type NcOnayiDinleyicisi = (db: Db, g: { malzemeId: number; programId: number }) => Promise<void>;
let onayDinleyicisi: NcOnayiDinleyicisi | null = null;
export function ncOnayiDusunceDinle(d: NcOnayiDinleyicisi | null): () => void {
  const onceki = onayDinleyicisi;
  onayDinleyicisi = d;
  return () => { onayDinleyicisi = onceki; };
}
async function onayDustu(db: Db, onceki: Pick<sorgular.NcProgramKaydi, 'id' | 'durum' | 'malzemeId'>): Promise<void> {
  if (onceki.durum === 'onayli' && onceki.malzemeId !== null) await onayDinleyicisi?.(db, { malzemeId: onceki.malzemeId, programId: onceki.id });
}

// Program kütüphanesi (3923-5): bütün parçaların programları, parça ve tezgâh adıyla; takım ve aparat ayrıntısı parça görünümündedir.
export async function ncKutuphanesi(db: Db): Promise<NcKutuphaneCevabi> {
  const programlar = await yerlestir(db, await sorgular.programKutuphanesi(db), (p) => p.malzemeId);
  const kartlar = await malzemeOzetleri(db, programlar.flatMap((p) => (p.malzemeId === null ? [] : [p.malzemeId])));
  const makineler = await makineKodlari(db, programlar.map((p) => p.makineId));
  const adlar = await kisiAdlari(db, programlar.flatMap((p) => (p.onaylayanId === null ? [] : [p.onaylayanId])));
  const onRotaIdleri = [...new Set(programlar.flatMap((p) => (p.onRotaId === null ? [] : [p.onRotaId])))];
  const onRotalar = new Map((await sorgular.onRotaTanimlari(db, onRotaIdleri)).map((r) => [r.id, r.tanim]));
  const izler = await prosesListeIzleri(db, 'nc');
  return {
    programlar: programlar.map((p) => {
      const k = p.malzemeId === null ? undefined : kartlar.get(p.malzemeId);
      return {
        id: p.id, programKimligi: p.programKimligi,
        malzeme: p.malzemeId === null ? null : { no: p.malzemeId, kod: k?.kod ?? `#${String(p.malzemeId)}`, ad: k?.ad ?? null },
        opNo: p.opNo, operasyonDurumu: p.operasyonDurumu,
        onRota: p.onRotaId === null || p.onRotaOpNo === null ? null : { id: p.onRotaId, tanim: onRotalar.get(p.onRotaId) ?? `#${String(p.onRotaId)}`, opNo: p.onRotaOpNo },
        revizyonKodu: p.revizyonKodu, ad: p.ad,
        kontrol: p.kontrol, makine: p.makineId === null ? null : { id: p.makineId, kod: makineler.get(p.makineId) ?? `#${String(p.makineId)}` },
        durum: p.durum, guncelleme: p.guncelleme, onay: p.onay, onaylayan: p.onaylayanId === null ? null : adlar.get(p.onaylayanId) ?? null,
        iz: izler.get(p.id),
      };
    }),
  };
}

/* ---------------- PFMEA (3848-2) ---------------- */

const kuralCevabi = (k: sorgular.ApKuraliKaydi): PfmeaApKurali => ({
  siddet: [k.siddetAlt, k.siddetUst], olasilik: [k.olasilikAlt, k.olasilikUst], tespit: [k.tespitAlt, k.tespitUst], oncelik: k.oncelik,
});

// Karakteristik seçimi için parçanın güncel (eski revizyon olmayan) resimlerindeki balonlar; numara tekil, ilk görülen ölçü.
async function parcaBalonlari(db: Db, malzemeNo: number): Promise<PfmeaCevabi['balonlar']> {
  const harita = new Map<number, PfmeaCevabi['balonlar'][number]>();
  for (const r of (await studyoParcasi(db, malzemeNo)).resimler) {
    if (r.eski === true) continue;
    for (const b of r.balonlar) if (!harita.has(b.no)) harita.set(b.no, { no: b.no, nominal: b.nominal, sinif: b.sinif ?? null, kritik: b.kritik });
  }
  return [...harita.values()].sort((a, b) => a.no - b.no);
}

// Geçerli AP kuralları (3923 a): yöneticinin ayar tablosu, boşsa el kitabı varsayılanı.
async function etkinApKurallari(db: Db): Promise<{ kurallar: PfmeaApKurali[]; varsayilan: boolean }> {
  const ayar = (await sorgular.apKurallari(db)).map(kuralCevabi);
  return ayar.length > 0 ? { kurallar: ayar, varsayilan: false } : { kurallar: VARSAYILAN_AP_KURALLARI.map((k) => ({ siddet: [k.siddet[0], k.siddet[1]], olasilik: [k.olasilik[0], k.olasilik[1]], tespit: [k.tespit[0], k.tespit[1]], oncelik: k.oncelik })), varsayilan: true };
}

// PFMEA ekranın gösterdiği rotayı, parçanın Standart rotasını kapsar; yürürlükteki alternatif rotanın adımı burada görünmez, gerekçe de istenmez.
async function pfmeaRotasi(db: Db, malzemeNo: number): Promise<{ operasyonId: number; opNo: number; ad: string }[]> {
  const rota = await yururluktekiRevizyon(db, malzemeNo);
  if (rota === null) return [];
  const kimlikler = await revizyonOperasyonKimlikleri(db, rota.id);
  return rota.adimlar.map((a) => ({ operasyonId: kimlikler.get(a.opNo)!, opNo: a.opNo, ad: a.ad }));
}

// Parçanın bütün operasyonları (numara defteri) ve yürürlükteki rotası. Okunan kayıt operasyonun bugünkü numarasını gösterir, yazılan
// kayıtta op_no operasyonun defterdeki değişmez numarasıdır; kimliği boş kalmış kayıt kendi numarasını korur.
async function parcaOperasyonlari(db: Db, malzemeNo: number) {
  const [rota, defter] = [await pfmeaRotasi(db, malzemeNo), await operasyonDefteri(db, malzemeNo)];
  const bugun = new Map<number, number>([...defter.map((d) => [d.operasyonId, d.kayitliOpNo] as const), ...rota.map((r) => [r.operasyonId, r.opNo] as const)]);
  const kayitli = new Map<number, number>(defter.map((d) => [d.operasyonId, d.kayitliOpNo]));
  const cevir = (harita: ReadonlyMap<number, number>) => <T extends { operasyonId: number | null; opNo: number | null }>(x: T): T =>
    (x.operasyonId === null ? x : { ...x, opNo: harita.get(x.operasyonId) ?? x.opNo });
  const hedef = (id: number) => (rota.some((r) => r.operasyonId === id) ? { operasyonId: id, kayitliOpNo: kayitli.get(id)! } : undefined);
  return { rota, defter, hedef, kimlikler: new Set<number>(kayitli.keys()), numarala: cevir(bugun), kayitla: cevir(kayitli) };
}

export async function pfmeaGetir(db: Db, malzemeNo: number): Promise<PfmeaCevabi> {
  if ((await malzemeOzetleri(db, [malzemeNo])).get(malzemeNo) === undefined) throw bulunamadi('Malzeme kartı bulunamadı.');
  const ap = await etkinApKurallari(db);
  const baslik = await sorgular.pfmeaBasligi(db, malzemeNo);
  const balonlar = await parcaBalonlari(db, malzemeNo);
  const ortak = { apKurallari: ap.kurallar, apVarsayilan: ap.varsayilan, balonlar };
  if (baslik === null) return { pfmea: null, ...ortak };
  const op = await parcaOperasyonlari(db, malzemeNo);
  const aksiyonlar = new Map<number, sorgular.AksiyonKaydi[]>();
  for (const { satirSira, ...a } of await sorgular.pfmeaAksiyonlari(db, malzemeNo)) aksiyonlar.set(satirSira, [...(aksiyonlar.get(satirSira) ?? []), a]);
  const gorevler = await pfmeaGorevleri(db, [...aksiyonlar.values()].flat().flatMap((a) => (a.gorevId === null ? [] : [a.gorevId])));
  const satirlar = (await sorgular.pfmeaSatirlari(db, malzemeNo)).map((x) => ({
    ...op.numarala(x), aksiyonlar: (aksiyonlar.get(x.sira) ?? []).map((a) => ({ ...a, gorevDurumu: gorevDurumuCevir(a.gorevId === null ? undefined : gorevler.get(a.gorevId)) })),
    oncelik: eylemOnceligi(ap.kurallar, x.siddet, x.olasilik, x.tespitPuani),
    sonraOncelik: eylemOnceligi(ap.kurallar, x.sonraSiddet, x.sonraOlasilik, x.sonraTespit),
  }));
  const yayinlar = await sorgular.pfmeaYayinlari(db, malzemeNo);
  const adlar = await kisiAdlari(db, [baslik.guncelleyenId, ...yayinlar.map((y) => y.yayinlayanId)]);
  const guncelleyen = adlar.get(baslik.guncelleyenId) ?? null;
  const isOgeleri = (await sorgular.pfmeaIsOgeleri(db, malzemeNo)).map(op.numarala);
  const islevler = (await sorgular.pfmeaIslevleri(db, malzemeNo)).map(op.numarala);
  const kayitli = new Set([...satirlar, ...isOgeleri, ...islevler].map((x) => x.operasyonId));
  return {
    pfmea: {
      surum: baslik.surum, guncelleme: baslik.guncelleme, guncelleyen, satirlar,
      yayinlar: yayinlar.map(({ yayinlayanId, ...y }) => ({ ...y, yayinlayan: adlar.get(yayinlayanId) ?? null })),
      bosOperasyonlar: oncekiGerekceler(op.rota, await sorgular.sonYayinBosOperasyonlari(db, malzemeNo)),
      rotadanKalkanlar: op.defter.filter((x) => kayitli.has(x.operasyonId) && !op.rota.some((r) => r.operasyonId === x.operasyonId))
        .map((x) => ({ operasyonId: x.operasyonId, opNo: x.kayitliOpNo, ad: x.ad })),
      kapsam: baslik.kapsam, baslangic: baslik.baslangic, hedefTarih: baslik.hedefTarih,
      ekip: await sorgular.pfmeaEkibi(db, malzemeNo), isOgeleri, islevler,
    },
    ...ortak,
  };
}

function gorevDurumuCevir(g: PfmeaGorevDurumu | undefined): PfmeaAksiyonKaydi['gorevDurumu'] {
  if (g === undefined) return null;
  return g.sorumluKisiId === null && g.durum !== 'bitti' && g.durum !== 'iptal' ? 'geri-cevrildi' : g.durum as PfmeaAksiyonKaydi['gorevDurumu'];
}

const PFMEA_KISITLARI = {
  proses_pfmea_satiri_operasyon: { ileti: 'Bu operasyon numarası parçanın rotasında hiç verilmemiş.', alan: 'satirlar' },
  proses_pfmea_satiri_neden_is_ogesi: { ileti: 'Bu iş öğesi bir hata zincirinin nedeni; önce zinciri değiştirin.', alan: 'isOgeleri' },
  proses_pfmea_is_ogesi_operasyon: { ileti: 'Bu operasyon numarası parçanın rotasında hiç verilmemiş.', alan: 'isOgeleri' },
  proses_pfmea_islev_operasyon: { ileti: 'Bu operasyon numarası parçanın rotasında hiç verilmemiş.', alan: 'islevler' },
  proses_pfmea_satiri_operasyon_kimligi: { ileti: 'Operasyon bulunamadı; sayfayı yenileyin.', alan: 'satirlar' },
  proses_pfmea_is_ogesi_operasyon_kimligi: { ileti: 'Operasyon bulunamadı; sayfayı yenileyin.', alan: 'isOgeleri' },
  proses_pfmea_islev_operasyon_kimligi: { ileti: 'Operasyon bulunamadı; sayfayı yenileyin.', alan: 'islevler' },
  proses_pfmea_tarihler: { ileti: 'Hedef tarih başlangıçtan önce olamaz.', alan: 'hedefTarih' },
  proses_pfmea_aksiyon_tamamlanma: { ileti: 'Tamamlanma tarihi yalnız tamamlanmış aksiyonda yazılır.', alan: 'satirlar' },
} as const;

// PFMEA bütün liste olarak yazılır. surum null ise kayıt başlatılır (zaten varsa 409); değilse okunan sürüm tutmalı. PFMEA zorunlu
// değildir (3277-3 a): başlatmak kullanıcının işidir, sistem kendiliğinden açmaz.
export async function pfmeaKaydet(db: Db, kisiId: number, malzemeNo: number, g: ReturnType<typeof pfmeaKaydetGovdesi.parse>): Promise<{ surum: number }> {
  if ((await malzemeOzetleri(db, [malzemeNo])).get(malzemeNo) === undefined) throw bulunamadi('Malzeme kartı bulunamadı.');
  const op = await parcaOperasyonlari(db, malzemeNo);
  const red = pfmeaReddi(g.satirlar, new Set((await parcaBalonlari(db, malzemeNo)).map((b) => b.no)))
    ?? operasyonBagiReddi(g.satirlar.map((s) => ({ ...s, no: s.zincirNo })), (await sorgular.pfmeaSatirlari(db, malzemeNo)).map((s) => ({ ...s, no: s.zincirNo })), op.kimlikler, 'satirlar')
    ?? zincirOgeReddi(g.satirlar, await sorgular.pfmeaIsOgeleri(db, malzemeNo));
  if (red !== null) throw dogrulama(red.ileti, red.alan);
  const surum = g.surum === null ? await sorgular.pfmeaBaslat(db, malzemeNo, kisiId) : await sorgular.pfmeaSurumuArtir(db, malzemeNo, g.surum, kisiId);
  if (surum === null) throw eskiSurum();
  // Okuma sürüm artışından sonradır: PFMEA satırı kilitlidir, aynı anda ikinci kayıt aynı aksiyona ikinci görevi açamaz.
  const satirlar = await aksiyonGorevleriniIsle(db, kisiId, malzemeNo, g.satirlar);
  const numara = zincirNolariVer(satirlar, await sorgular.sonZincirNo(db, malzemeNo));
  if (!numara.tamam) throw dogrulama(numara.ileti, numara.alan);
  return kisitKorumali(PFMEA_KISITLARI, async () => {
    await sorgular.pfmeaSatirlariYaz(db, malzemeNo, numara.satirlar.map(op.kayitla));
    await sorgular.sonZincirNoYaz(db, malzemeNo, numara.son);
    return { surum };
  });
}

const enCok = (s: string, n: number): string => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);

// 4967 PR-2: aksiyonların görevleri kayıtla aynı işlemde açılır, değişir ve kapanır; hangisinin gerektiği aksiyonGorevIslemi kuralıdır.
async function aksiyonGorevleriniIsle(db: Db, kisiId: number, malzemeNo: number, satirlar: ReturnType<typeof pfmeaKaydetGovdesi.parse>['satirlar']) {
  const eskiler = new Map((await sorgular.pfmeaAksiyonlari(db, malzemeNo)).flatMap((a) => (a.gorevId === null ? [] : [[a.gorevId, a] as const])));
  const red = aksiyonGorevReddi(satirlar, new Set(eskiler.keys()));
  if (red !== null) throw dogrulama(red.ileti, red.alan);
  const secilen = [...new Set(satirlar.flatMap((s) => s.aksiyonlar.flatMap((a) => (a.sorumluKisiId === null ? [] : [a.sorumluKisiId]))))];
  const adlar = await kisiAdlari(db, secilen);
  const etkin = new Set((secilen.length === 0 ? [] : await kisiSecenekleri(db)).map((k) => k.id));
  const durumlar = await pfmeaGorevleriniKilitle(db, [...eskiler.keys()]);
  const kart = (await malzemeOzetleri(db, [malzemeNo])).get(malzemeNo);
  const bugun = tesisGunu(new Date());
  const sonuc: typeof satirlar = [];
  for (const [i, s] of satirlar.entries()) {
    const aksiyonlar: typeof s.aksiyonlar = [];
    for (const [j, a] of s.aksiyonlar.entries()) {
      const onceki = a.gorevId === null ? null : eskiler.get(a.gorevId) ?? null;
      const islem = aksiyonGorevIslemi(a, onceki, a.gorevId === null ? null : gorevDurumuCevir(durumlar.get(a.gorevId)));
      if ((islem === 'ac' || islem === 'guncelle') && !etkin.has(a.sorumluKisiId!)) {
        throw dogrulama('Sorumlu kişi etkin değil; başka kişi seçin.', `satirlar.${String(i)}.aksiyonlar.${String(j)}.sorumluKisiId`);
      }
      const gorev = () => ({
        malzemeNo, ad: enCok(a.metin, 200), sorumluKisiId: a.sorumluKisiId!, planBaslangic: a.sonGun! < bugun ? a.sonGun! : bugun, planBitis: a.sonGun!,
        aciklama: `PFMEA aksiyonu · ${kart?.kod ?? ''} ${kart?.ad ?? ''}\nHata türü: ${s.hataTuru}\n${a.metin}`,
      });
      let gorevId = a.gorevId;
      if (islem === 'ac') gorevId = await pfmeaGoreviAc(db, kisiId, gorev());
      else if (islem === 'guncelle') await pfmeaGoreviGuncelle(db, kisiId, gorevId!, gorev());
      else if (islem === 'bitir') await pfmeaGoreviKapat(db, kisiId, gorevId!, 'bitti');
      else if (islem === 'iptal') await pfmeaGoreviKapat(db, kisiId, gorevId!, 'iptal');
      else if (islem === 'birak') { await pfmeaGoreviKapat(db, kisiId, gorevId!, 'iptal'); gorevId = null; }
      if (a.gorevId !== null) eskiler.delete(a.gorevId);
      aksiyonlar.push({ ...a, gorevId, sorumlu: a.sorumluKisiId === null ? a.sorumlu : enCok(adlar.get(a.sorumluKisiId) ?? '', 80) || null });
    }
    sonuc.push({ ...s, aksiyonlar });
  }
  for (const silinen of eskiler.keys()) await pfmeaGoreviKapat(db, kisiId, silinen, 'iptal');
  return sonuc;
}

// Eski donmuş içerikte olmayan alanlar bugünkü biçime boş değerle tamamlanır.
function aksiyonTamamla(x: { aksiyonlar?: unknown; [alan: string]: unknown }): unknown {
  return Array.isArray(x.aksiyonlar) ? { ...x, aksiyonlar: x.aksiyonlar.map((a: object) => ({ sorumluKisiId: null, gorevId: null, gorevDurumu: null, ...a })) } : x;
}
// Operasyon kimliği 4991'den önce yayınlanan revizyonda yoktur: numarası yazıldığı gibi kalır, kimlik uydurulmaz.
const kimliksiz = (liste: unknown, ek: object = {}): unknown => (Array.isArray(liste) ? liste.map((x: object) => ({ operasyonId: null, ...ek, ...x })) : liste);
function zincirNoTamamla(ham: unknown): unknown {
  const i = ham as { operasyonlar?: unknown; pfmea?: { satirlar?: unknown; isOgeleri?: unknown; islevler?: unknown } } | null;
  const satirlar = i?.pfmea?.satirlar;
  if (!Array.isArray(satirlar)) return ham;
  return {
    bosOperasyonlar: [], ...i, operasyonlar: kimliksiz(i?.operasyonlar, { rotada: true }),
    pfmea: {
      ...i?.pfmea, isOgeleri: kimliksiz(i?.pfmea?.isOgeleri), islevler: kimliksiz(i?.pfmea?.islevler),
      satirlar: satirlar.map((x: { sira?: unknown; zincirNo?: unknown; aksiyonlar?: unknown }) => aksiyonTamamla({ operasyonId: null, ...x, zincirNo: x.zincirNo ?? x.sira })),
    },
  };
}

// Donmuş içerik yazıldığı biçimle saklanır. Sözleşme ileride değişirse eski biçim burada bugünkü biçime çevrilir; bilinmeyen biçim açık hatadır.
const YAYIN_BICIMI = 1;
function yayinIceriginiOku(ham: unknown): PfmeaYayinCevabi['icerik'] {
  const bicim = (ham as { bicim?: unknown } | null)?.bicim;
  // 3966 öncesi donmuş içerikte zincir numarası yoktur; o gün numara sıraya eşitti (göç 20261130064400 aynı kuralla doldurur).
  if (bicim === YAYIN_BICIMI) return pfmeaYayinCevabi.shape.icerik.parse(zincirNoTamamla(ham));
  throw new Error(`PFMEA yayın içeriğinin biçimi tanınmıyor: ${String(bicim)}`);
}

// Adım 7 yayın (3923-4): okunan sürüm yayınlanır; kapı eksikse 400 (eksikler iletide). İçerik yayın anındaki okumadır ve donar.
export async function pfmeaYayinla(db: Db, kisiId: number, malzemeNo: number, g: ReturnType<typeof pfmeaYayinlaGovdesi.parse>): Promise<{ revizyon: number }> {
  const { surum } = g;
  const kilit = await sorgular.pfmeaKilitle(db, malzemeNo);
  if (kilit === null) throw bulunamadi('PFMEA başlatılmamış.');
  if (kilit.surum !== surum) throw eskiSurum();
  const v = await pfmeaGetir(db, malzemeNo);
  if (v.pfmea === null) throw bulunamadi('PFMEA başlatılmamış.');
  const eksik = yayinEksikleri(v.pfmea);
  if (eksik.length > 0) throw dogrulama(eksik.map((e) => YAYIN_EKSIK_ILETISI[e]).join(' '), 'surum');
  const rota = await pfmeaRotasi(db, malzemeNo);
  const bosRed = bosOperasyonReddi(rota, v.pfmea.satirlar, g.bosOperasyonlar);
  if (bosRed !== null) throw dogrulama(bosRed, 'bosOperasyonlar');
  const onceki = await sorgular.pfmeaYayinlari(db, malzemeNo);
  const { yayinlar: _y, bosOperasyonlar: _b, rotadanKalkanlar, ...canli } = v.pfmea;
  // Görev bağı canlı kaydındır; yayın o günkü aksiyonu dondurur, görevi izlemez.
  const pfmea = { ...canli, satirlar: canli.satirlar.map((s) => ({ ...s, aksiyonlar: s.aksiyonlar.map((a) => ({ ...a, gorevId: null, gorevDurumu: null })) })) };
  const operasyonlar = [
    ...rota.map((o) => ({ opNo: o.opNo, ad: o.ad, operasyonId: o.operasyonId, rotada: true })),
    ...rotadanKalkanlar.map((o) => ({ opNo: o.opNo, ad: o.ad ?? '', operasyonId: o.operasyonId, rotada: false })),
  ];
  const bosOperasyonlar = rota.flatMap((o) => g.bosOperasyonlar.filter((b) => b.operasyonId === o.operasyonId).map((b) => ({ ...b, opNo: o.opNo, ad: o.ad })));
  const icerik = { bicim: YAYIN_BICIMI, pfmea, balonlar: v.balonlar, operasyonlar, bosOperasyonlar };
  const revizyon = await kisitKorumali({
    proses_pfmea_yayin_surum_tekil: { ileti: 'Bu PFMEA sürümü zaten yayınlandı.', alan: 'surum' },
    proses_pfmea_yayin_pkey: { ileti: 'Aynı anda başka bir yayın yapıldı; sayfayı yenileyin.', alan: 'surum' },
  }, () => sorgular.pfmeaYayinYaz(db, malzemeNo, surum, kisiId, icerik));
  if (ecoKapisi !== null) {
    const son = onceki[0]?.revizyon ?? null;
    await ecoKapisi(db, {
      tur: 'pfmea', malzemeId: malzemeNo, revizyonId: revizyon, surum: null, inenIdler: onceki.map((y) => y.revizyon), etiket: `Rev ${String(revizyon)}`,
      eskiEtiket: son === null ? null : `Rev ${String(son)}`, kisiId, emirsizOnay: g.emirsizOnay === true,
      degisenler: async () => (son === null ? [] : pfmeaYayinFarki(yayinIceriginiOku((await sorgular.pfmeaYayini(db, malzemeNo, son))!.icerik), yayinIceriginiOku(icerik))),
    });
  }
  return { revizyon };
}

export async function pfmeaYayinGetir(db: Db, malzemeNo: number, revizyon: number): Promise<PfmeaYayinCevabi> {
  const kart = (await malzemeOzetleri(db, [malzemeNo])).get(malzemeNo);
  if (kart === undefined) throw bulunamadi('Malzeme kartı bulunamadı.');
  const y = await sorgular.pfmeaYayini(db, malzemeNo, revizyon);
  if (y === null) throw bulunamadi('Bu PFMEA revizyonu yok.');
  const yayinlayan = (await kisiAdlari(db, [y.yayinlayanId])).get(y.yayinlayanId) ?? null;
  return {
    revizyon: y.revizyon, pfmeaSurum: y.pfmeaSurum, yayin: y.yayin, yayinlayan, malzeme: { no: malzemeNo, kod: kart.kod, ad: kart.ad },
    icerik: yayinIceriginiOku(y.icerik),
  };
}

// Adım 1 planlama (3923-2): kapsam, tarihler ve ekip; surum null ise PFMEA'yı başlatır.
export async function pfmeaPlanlamaKaydet(db: Db, kisiId: number, malzemeNo: number, g: ReturnType<typeof pfmeaPlanlamaGovdesi.parse>): Promise<{ surum: number }> {
  if ((await malzemeOzetleri(db, [malzemeNo])).get(malzemeNo) === undefined) throw bulunamadi('Malzeme kartı bulunamadı.');
  const surum = g.surum === null ? await sorgular.pfmeaBaslat(db, malzemeNo, kisiId) : await sorgular.pfmeaSurumuArtir(db, malzemeNo, g.surum, kisiId);
  if (surum === null) throw eskiSurum();
  return kisitKorumali(PFMEA_KISITLARI, async () => {
    await sorgular.pfmeaPlanlamaYaz(db, malzemeNo, g, g.ekip);
    return { surum };
  });
}

// Adım 2-3 yapı ve işlev (3923-2): iş öğeleri ve işlevler birlikte yazılır; PFMEA başlatılmış olmalı.
export async function pfmeaYapiKaydet(db: Db, kisiId: number, malzemeNo: number, g: ReturnType<typeof pfmeaYapiGovdesi.parse>): Promise<{ surum: number }> {
  if ((await malzemeOzetleri(db, [malzemeNo])).get(malzemeNo) === undefined) throw bulunamadi('Malzeme kartı bulunamadı.');
  if ((await sorgular.pfmeaBasligi(db, malzemeNo)) === null) throw bulunamadi('PFMEA başlatılmamış.');
  const op = await parcaOperasyonlari(db, malzemeNo);
  const no = <T extends { sira: number }>(x: T) => ({ ...x, no: x.sira });
  const red = operasyonBagiReddi(g.isOgeleri.map(no), (await sorgular.pfmeaIsOgeleri(db, malzemeNo)).map(no), op.kimlikler, 'isOgeleri')
    ?? operasyonBagiReddi(g.islevler.map(no), (await sorgular.pfmeaIslevleri(db, malzemeNo)).map(no), op.kimlikler, 'islevler')
    ?? pfmeaYapiReddi(g.isOgeleri, g.islevler, new Set((await parcaBalonlari(db, malzemeNo)).map((b) => b.no)), await sorgular.pfmeaSatirlari(db, malzemeNo));
  if (red !== null) throw dogrulama(red.ileti, red.alan);
  const surum = await sorgular.pfmeaSurumuArtir(db, malzemeNo, g.surum, kisiId);
  if (surum === null) throw eskiSurum();
  return kisitKorumali(PFMEA_KISITLARI, async () => {
    await sorgular.pfmeaYapiYaz(db, malzemeNo, g.isOgeleri.map(op.kayitla), g.islevler.map(op.kayitla));
    return { surum };
  });
}

// 4991: operasyonu belirsiz kalan ya da rotadan kalkan operasyonda duran kayıtların tamamı yürürlükteki rotanın bir operasyonuna bağlanır.
export async function pfmeaOperasyonTasi(db: Db, kisiId: number, malzemeNo: number, g: ReturnType<typeof pfmeaOperasyonTasiGovdesi.parse>): Promise<{ surum: number }> {
  if ((await sorgular.pfmeaBasligi(db, malzemeNo)) === null) throw bulunamadi('PFMEA başlatılmamış.');
  const op = await parcaOperasyonlari(db, malzemeNo);
  const hedef = op.hedef(g.hedefOperasyonId);
  if (hedef === undefined) throw dogrulama('Seçilen operasyon yürürlükteki rotada yok; sayfayı yenileyin.', 'hedefOperasyonId');
  // Rotada duran iki operasyonun kayıtları birleşirse topluca geri ayrılamaz.
  if (g.kaynak.operasyonId !== null && op.hedef(g.kaynak.operasyonId) !== undefined) throw dogrulama('Kaynak operasyon yürürlükteki rotada; kayıtları topluca taşınmaz.', 'kaynak');
  const surum = await sorgular.pfmeaSurumuArtir(db, malzemeNo, g.surum, kisiId);
  if (surum === null) throw eskiSurum();
  if ((await sorgular.pfmeaOperasyonTasi(db, malzemeNo, g.kaynak, hedef)) === 0) throw dogrulama('Taşınacak kayıt yok; sayfayı yenileyin.', 'kaynak');
  return { surum };
}

// AP ayar tablosu (yalnız yönetici): bütün yazılır, sırası korunur.
export async function apKurallariKaydet(db: Db, kisiId: number, g: ReturnType<typeof pfmeaApGovdesi.parse>): Promise<{ kurallar: PfmeaApKurali[] }> {
  const red = apKurallariReddi(g.kurallar);
  if (red !== null) throw dogrulama(red, 'kurallar');
  await sorgular.apKurallariYaz(db, g.kurallar.map((k) => ({
    siddetAlt: k.siddet[0], siddetUst: k.siddet[1], olasilikAlt: k.olasilik[0], olasilikUst: k.olasilik[1], tespitAlt: k.tespit[0], tespitUst: k.tespit[1], oncelik: k.oncelik,
  })), kisiId);
  return { kurallar: (await sorgular.apKurallari(db)).map(kuralCevabi) };
}

/* ---------------- Proses panosu (3923-1) ---------------- */

// Panodaki parçalar: Proses'in kendi kaydı (PFMEA, NC) ve açık emri olan parçalar.
async function panoParcalari(db: Db) {
  const pfmea = new Map<number, Parameters<typeof pfmeaPanoOzeti>[1][number][]>();
  for (const r of await sorgular.pfmeaPanoSatirlari(db, tesisGunu(Date.now()))) {
    const liste = pfmea.get(r.malzemeId) ?? [];
    if (!r.bos) liste.push(r);
    pfmea.set(r.malzemeId, liste);
  }
  const nc = new Map((await sorgular.ncPanoSatirlari(db)).map((r) => [r.malzemeId, { program: r.program, onaysiz: r.onaysiz }]));
  const emir = new Map<number, number>();
  for (const e of await acikEmirler(db)) if (e.malzemeNo != null) emir.set(e.malzemeNo, (emir.get(e.malzemeNo) ?? 0) + 1);
  const idler = [...new Set([...pfmea.keys(), ...nc.keys(), ...emir.keys()])];
  return { pfmea, nc, emir, idler, kartlar: await malzemeOzetleri(db, idler) };
}

// Bütün parçaların proses durumu: rota ve emir sahiplerinin toplu okumasıyla.
export async function prosesPanosu(db: Db): Promise<ProsesPanoCevabi> {
  const ap = await etkinApKurallari(db);
  const kurallar = ap.kurallar;
  const { pfmea, nc, emir, idler, kartlar } = await panoParcalari(db);
  const rotaIdleri = await yururluktekiRevizyonIdleri(db, idler);
  const harfler = await revizyonYururlukleri(db, [...rotaIdleri.values()]);
  const izler = await prosesListeIzleri(db, 'pfmea');
  const satirlar: ProsesPanoSatiri[] = idler.flatMap((no) => {
    const k = kartlar.get(no);
    if (k === undefined) return [];
    const rotaId = rotaIdleri.get(no);
    const zincirler = pfmea.get(no);
    return [{
      malzeme: { no, kod: k.kod, ad: k.ad },
      rotaRevizyonu: rotaId === undefined ? null : (harfler.get(rotaId)?.harf ?? null),
      acikEmir: emir.get(no) ?? 0,
      pfmea: zincirler === undefined ? null : pfmeaPanoOzeti(kurallar, zincirler),
      nc: nc.get(no) ?? null,
      pfmeaIzi: izler.get(no),
    }];
  });
  satirlar.sort((a, b) => a.malzeme.kod.localeCompare(b.malzeme.kod, 'tr'));
  return { satirlar, apVarsayilan: ap.varsayilan };
}

// Panodaki her parçanın sekiz halkası (3923-1 b): parça dosyasının hesabı, yürürlükteki revizyonla; parça başına sahiplerin okumaları.
export async function prosesPanoHalkalari(db: Db): Promise<ProsesPanoHalkalariCevabi> {
  const { idler, kartlar } = await panoParcalari(db);
  const parcalar: ProsesPanoHalkalariCevabi['parcalar'] = [];
  for (const no of idler) {
    if (!kartlar.has(no)) continue;
    const d = await parcaDosyasi(db, no);
    parcalar.push({ malzemeNo: no, halkalar: d.halkalar.map(({ anahtar, durum, ozet }) => ({ anahtar, durum, ozet })) });
  }
  return { parcalar };
}

// Kontrol planı kaynağı (3970 a): Kalite Merkezi planı PFMEA zincirlerini (malzeme, zincir no) ile bağlar. Yalnız son yayınlı
// revizyon verilir: plan onaylı PFMEA'ya dayanır ve kalite-merkezi.oku sahibi proses.oku olmadan taslağı görmemelidir (3970 Risk N1).
// Öncelik yayın anında donan değerdir; operasyon bugünkü rotadaki numarasıyla verilir, kimliği olmayan ya da rotadan kalkmış operasyonda null.
// Yayın yoksa null. Yetki denetlemez, çağıran korur.
export async function pfmeaKontrolKaynagi(db: Db, malzemeId: number): Promise<PfmeaKontrolKaynagi | null> {
  const son = (await sorgular.pfmeaYayinlari(db, malzemeId))[0];
  if (son === undefined) return null;
  const y = await sorgular.pfmeaYayini(db, malzemeId, son.revizyon);
  if (y === null) return null;
  const icerik = yayinIceriginiOku(y.icerik);
  const bugun = new Map((await pfmeaRotasi(db, malzemeId)).map((o) => [o.operasyonId, o.opNo]));
  return {
    surum: y.pfmeaSurum,
    yayinliRevizyon: y.revizyon,
    zincirler: icerik.pfmea.satirlar.map((x) => ({
      zincirNo: x.zincirNo, opNo: x.operasyonId === null ? null : bugun.get(x.operasyonId) ?? null, balonNo: x.balonNo, hataTuru: x.hataTuru, etki: x.etki, siddet: x.siddet, neden: x.neden,
      onleme: x.onleme, tespit: x.tespit, oncelik: x.oncelik,
    })),
  };
}
export interface PfmeaKontrolKaynagi {
  surum: number;
  yayinliRevizyon: number;
  zincirler: {
    zincirNo: number; opNo: number | null; balonNo: number | null; hataTuru: string; etki: string | null; siddet: number | null; neden: string | null;
    onleme: string | null; tespit: string | null; oncelik: 'yuksek' | 'orta' | 'dusuk' | null;
  }[];
}

/* ---------------- Ön rota (3958) ---------------- */

const ON_ROTA_KISITLARI = {
  proses_on_rota_malzeme_no_fkey: { ileti: 'Malzeme kartı bulunamadı.', alan: 'malzemeNo' },
  proses_on_rota_operasyonu_operasyon_tipi_id_fkey: { ileti: 'Operasyon tipi bulunamadı.', alan: 'operasyonlar' },
  proses_on_rota_ust: { ileti: 'Üst parça bulunamadı.', alan: 'ustId' },
} as const;

// Katalog seçimleri istasyonlar modülünden; ön rota yeni kayıt tanımlamaz. Pasif kayıt seçilemez, eski kaydın adı yine görünür.
export async function onRotaSecenekleri(db: Db): Promise<OnRotaSecenekleriCevabi> {
  const [istasyonlar, makineler, tipler] = [await aktifIstasyonlar(db), await aktifMakineler(db), await operasyonTipleri(db)];
  // Pasif istasyon listede olmadığı için varsayılan olarak da verilmez (seçilemeyen kimlik forma yazılmasın, 4313-8 m3).
  const aktif = new Set(istasyonlar.map((i) => i.id));
  return {
    istasyonlar: istasyonlar.map((i) => ({ id: i.id, kod: i.kod, ad: i.ad })),
    makineler: makineler.map((m) => ({ id: m.id, kod: m.kod, ad: m.ad, istasyonId: m.istasyonId })),
    operasyonTipleri: tipler.map((t) => ({
      id: t.id, kod: t.kod, ad: t.ad, grup: t.grup,
      varsayilanIstasyonId: t.varsayilanIstasyonId !== null && aktif.has(t.varsayilanIstasyonId) ? t.varsayilanIstasyonId : null,
    })),
  };
}

interface OnRotaKunyeleri {
  kartlar: Map<number, { kod: string; ad: string | null }>;
  kisiler: Map<number, string>;
  istasyonlar: Map<number, { kod: string; ad: string }>;
  makineler: Map<number, string>;
  tipler: Map<number, { kod: string; ad: string; grup: string }>;
  onayliNc: Set<string>;
}

async function onRotaKunyeleri(db: Db, satirlar: readonly sorgular.OnRotaSatiri[], operasyonlar: readonly sorgular.OnRotaOperasyonSatiri[],
  makineSatirlari: readonly { makineId: number }[]): Promise<OnRotaKunyeleri> {
  const malzemeler = satirlar.flatMap((s) => (s.malzemeNo === null ? [] : [s.malzemeNo]));
  const kartlar = new Map([...(await malzemeOzetleri(db, malzemeler))].map(([id, k]) => [id, { kod: k.kod, ad: k.ad }]));
  const kisiler = await kisiAdlari(db, satirlar.flatMap((s) => (s.onaylayanId === null ? [s.guncelleyenId] : [s.guncelleyenId, s.onaylayanId])));
  const istasyonIdleri = new Set(operasyonlar.flatMap((o) => (o.istasyonId === null ? [] : [o.istasyonId])));
  const istasyonlar = new Map((await istasyonlarListesi(db, { pasiflerDahil: true })).filter((i) => istasyonIdleri.has(i.id)).map((i) => [i.id, { kod: i.kod, ad: i.ad }]));
  const makineler = await makineKodlari(db, makineSatirlari.map((m) => m.makineId));
  const tipIdleri = new Set(operasyonlar.flatMap((o) => (o.operasyonTipiId === null ? [] : [o.operasyonTipiId])));
  const tipler = tipIdleri.size === 0 ? new Map<number, { kod: string; ad: string; grup: string }>()
    : new Map((await operasyonTipleri(db, { pasiflerDahil: true })).filter((t) => tipIdleri.has(t.id)).map((t) => [t.id, { kod: t.kod, ad: t.ad, grup: t.grup }]));
  // Rotadan kalkmış operasyonun programı sayılmaz; yürürlükte rotası olmayan parçada numara defterindendir.
  const numaralar = await bugunkuNumaralar(db, malzemeler);
  const onayliNc = new Set((await sorgular.onayliNcOperasyonlari(db, [...new Set(malzemeler)])).flatMap((x) => {
    const rota = numaralar.get(x.malzemeId);
    const opNo = rota === undefined ? x.opNo : rota.get(x.operasyonId);
    return opNo === undefined ? [] : [`${String(x.malzemeId)}:${String(opNo)}`];
  }));
  return { kartlar, kisiler, istasyonlar, makineler, tipler, onayliNc };
}

function onRotaKur(s: sorgular.OnRotaSatiri & { seviye: number }, ops: readonly sorgular.OnRotaOperasyonSatiri[], makineSatirlari: readonly { onRotaId: number; opNo: number; makineId: number }[], k: OnRotaKunyeleri) {
  const kart = s.malzemeNo === null ? undefined : k.kartlar.get(s.malzemeNo);
  const operasyonlar = ops.filter((o) => o.onRotaId === s.id).map((o) => {
    const makineler = makineSatirlari.filter((m) => m.onRotaId === s.id && m.opNo === o.opNo)
      .map((m) => ({ id: m.makineId, kod: k.makineler.get(m.makineId) ?? `#${String(m.makineId)}` }));
    const tip = o.operasyonTipiId === null ? undefined : k.tipler.get(o.operasyonTipiId);
    const istasyon = o.istasyonId === null ? undefined : k.istasyonlar.get(o.istasyonId);
    const ncGerekir = onRotaNcGerekir(o.sinif, o.operasyonTipiId === null ? null : tip?.grup ?? null);
    return {
      opNo: o.opNo, sinif: o.sinif,
      operasyonTipi: o.operasyonTipiId === null ? null : { id: o.operasyonTipiId, kod: tip?.kod ?? `#${String(o.operasyonTipiId)}`, ad: tip?.ad ?? null },
      tanim: o.tanim, disIslem: o.disIslem, disTur: o.disTur, standart: o.standart,
      istasyon: o.istasyonId === null ? null : { id: o.istasyonId, kod: istasyon?.kod ?? `#${String(o.istasyonId)}`, ad: istasyon?.ad ?? null },
      makineler, aparat: o.aparat, takim: o.takim, takimNotu: o.takimNotu, olcumAleti: o.olcumAleti, ayarDk: o.ayarDk, birimDk: o.birimDk,
      onerilenAyarDk: o.onerilenAyarDk, onerilenBirimDk: o.onerilenBirimDk,
      ncGerekir,
      onayliNc: s.malzemeNo === null || !ncGerekir ? null : k.onayliNc.has(`${String(s.malzemeNo)}:${String(o.opNo)}`),
    };
  });
  return {
    id: s.id, tanim: s.tanim,
    malzeme: s.malzemeNo === null ? null : { id: s.malzemeNo, kod: kart?.kod ?? `#${String(s.malzemeNo)}`, ad: kart?.ad ?? null },
    hamMalzeme: s.hamMalzeme, hamOlcu: s.hamOlcu, sartnameNotu: s.sartnameNotu, ustId: s.ustId, seviye: s.seviye, balonNo: s.balonNo, miktar: s.miktar,
    teminTipi: s.teminTipi, sertifikalar: s.sertifikalar, notlar: s.notlar, durum: s.durum, surum: s.surum,
    guncelleme: s.guncelleme, guncelleyen: k.kisiler.get(s.guncelleyenId) ?? null,
    onay: s.onay, onaylayan: s.onaylayanId === null ? null : k.kisiler.get(s.onaylayanId) ?? null,
    ozet: onRotaOzeti(operasyonlar, s.malzemeNo !== null),
    operasyonlar,
  };
}

async function onRotalariKur(db: Db, satirlar: (sorgular.OnRotaSatiri & { seviye: number })[]) {
  const idler = satirlar.map((s) => s.id);
  const [ops, makineler] = [await sorgular.onRotaOperasyonlari(db, idler), await sorgular.onRotaMakineleri(db, idler)];
  const k = await onRotaKunyeleri(db, satirlar, ops, makineler);
  return satirlar.map((s) => onRotaKur(s, ops, makineler, k));
}

export async function onRotaListesi(db: Db): Promise<OnRotaListeCevabi> {
  const sirali = agacSirasi(await sorgular.onRotalar(db), (a, b) => b.guncelleme.localeCompare(a.guncelleme) || b.id - a.id);
  const izler = await prosesListeIzleri(db, 'onRota');
  return { onRotalar: (await onRotalariKur(db, sirali)).map(({ operasyonlar: _, ...o }) => ({ ...o, iz: izler.get(o.id) })) };
}

export async function onRotaGetir(db: Db, id: number): Promise<OnRotaCevabi> {
  const s = await sorgular.onRotaBul(db, id);
  if (s === null) throw bulunamadi('Ön rota bulunamadı.');
  const seviye = s.ustId === null ? 0 : (await sorgular.ustZinciri(db, s.ustId)).length;
  const [onRota] = await onRotalariKur(db, [{ ...s, seviye }]);
  if (!onRota) throw bulunamadi('Ön rota bulunamadı.');
  return { onRota };
}

type OnRotaGovdesi = ReturnType<typeof onRotaEkleGovdesi.parse>;

// Katalog denetimi kurallardadır; istasyonu boş, makinesi seçili operasyonun istasyonu makineden dolar.
async function onRotaOperasyonlariHazirla(db: Db, govde: OnRotaGovdesi): Promise<sorgular.OnRotaOperasyonYazimi[]> {
  const istasyonlar = new Set((await aktifIstasyonlar(db)).map((i) => i.id));
  const makineler = new Map((await aktifMakineler(db)).map((m) => [m.id, m.istasyonId]));
  const red = onRotaReddi({ operasyonlar: govde.operasyonlar, teminTipi: govde.teminTipi, istasyonlar, makineler });
  if (red !== null) throw dogrulama(red.ileti, red.alan);
  return govde.operasyonlar.map((o) => ({ ...o, istasyonId: onRotaIstasyonu(o.istasyonId, o.makineIdleri, makineler, o.sinif) }));
}

const onRotaYazimi = (g: OnRotaGovdesi): sorgular.OnRotaYazimi => ({
  tanim: g.tanim, malzemeNo: g.malzemeNo, hamMalzeme: g.hamMalzeme, hamOlcu: g.hamOlcu, sartnameNotu: g.sartnameNotu, ustId: g.ustId,
  balonNo: g.ustId === null ? null : g.balonNo, miktar: g.miktar, teminTipi: g.teminTipi, sertifikalar: [...new Set(g.sertifikalar)], notlar: g.notlar,
});

async function agacDenetle(db: Db, id: number | null, g: OnRotaGovdesi): Promise<void> {
  const ustZinciri = g.ustId === null ? [] : await sorgular.ustZinciri(db, g.ustId);
  const red = agacReddi({ id, ustId: g.ustId, miktar: g.miktar, ustZinciri, altDerinlik: id === null ? 0 : await sorgular.altDerinlik(db, id) });
  if (red !== null) throw dogrulama(red.ileti, red.alan);
}

export async function onRotaEkle(db: Db, kisiId: number, govde: OnRotaGovdesi): Promise<OnRotaYazmaCevabi> {
  await agacDenetle(db, null, govde);
  const ops = await onRotaOperasyonlariHazirla(db, govde);
  return kisitKorumali(ON_ROTA_KISITLARI, async () => {
    const s = await sorgular.onRotaEkle(db, onRotaYazimi(govde), kisiId);
    await sorgular.onRotaOperasyonlariYaz(db, s.id, ops);
    return s;
  });
}

// Bütün yazılır; arada başkası kaydettiyse 409. Onaylı ön rota düzenlenince taslağa döner, aktarılmış düzenlenmez.
export async function onRotaKaydet(db: Db, kisiId: number, id: number, govde: ReturnType<typeof onRotaKaydetGovdesi.parse>): Promise<OnRotaYazmaCevabi> {
  const mevcut = await sorgular.onRotaBul(db, id, true);
  if (mevcut === null) throw bulunamadi('Ön rota bulunamadı.');
  if (mevcut.surum !== govde.surum) throw eskiSurum();
  const red = onRotaYazimReddi(mevcut.durum);
  if (red !== null) throw dogrulama(red, 'durum');
  await agacDenetle(db, id, govde);
  const ops = await onRotaOperasyonlariHazirla(db, govde);
  // Eski program tezgâhta koşmaz; bağı geçmiş kaydıdır ve operasyonun silinmesini ya da kartın değişmesini engellemez.
  const bagli = (await sorgular.onRotaProgramlari(db, [id])).flatMap((p) => (p.onRotaOpNo === null || p.durum === 'eski' ? [] : [{ ...p, opNo: p.onRotaOpNo }]));
  const gruplar = await tipGruplari(db, govde.operasyonlar.map((o) => o.operasyonTipiId));
  const ncRed = onRotaNcReddi(bagli, {
    malzemeNo: govde.malzemeNo,
    operasyonlar: govde.operasyonlar.map((o) => ({
      opNo: o.opNo, sinif: o.sinif, operasyonTipiId: o.operasyonTipiId, tipGrubu: o.operasyonTipiId === null ? null : gruplar.get(o.operasyonTipiId) ?? null,
    })),
  }, new Map((await sorgular.onRotaOperasyonlari(db, [id])).map((o) => [o.opNo, { sinif: o.sinif, operasyonTipiId: o.operasyonTipiId }])));
  if (ncRed !== null) throw dogrulama(ncRed, 'operasyonlar');
  return kisitKorumali(ON_ROTA_KISITLARI, async () => {
    const s = await sorgular.onRotaGuncelle(db, id, govde.surum, onRotaYazimi(govde), kisiId);
    if (s === null) throw eskiSurum();
    await sorgular.onRotaOperasyonlariYaz(db, id, ops);
    return s;
  });
}

export async function onRotaOnayla(db: Db, kisiId: number, id: number, surum: number): Promise<OnRotaYazmaCevabi> {
  const mevcut = await sorgular.onRotaBul(db, id, true);
  if (mevcut === null) throw bulunamadi('Ön rota bulunamadı.');
  if (mevcut.surum !== surum) throw eskiSurum();
  const red = onRotaOnayReddi(mevcut.durum, (await sorgular.onRotaOperasyonlari(db, [id])).length);
  if (red !== null) throw dogrulama(red, 'durum');
  const s = await sorgular.onRotaOnayla(db, id, surum, kisiId);
  if (s === null) throw eskiSurum();
  return s;
}

/* ---------------- Rotaya aktarım (3958-6 b) ---------------- */

// Aktarım girdisi ön rotanın bugünkü hâlinden kurulur; rota tarafı (Reçete ve Rota) aynı girdiyle önizler ve açar.
async function aktarimKur(db: Db, s: sorgular.OnRotaSatiri): Promise<{ g: OnRotaAktarimi | null; uyarilar: string[] }> {
  if (s.malzemeNo === null) return { g: null, uyarilar: [] };
  const [ops, makineler] = [await sorgular.onRotaOperasyonlari(db, [s.id]), await sorgular.onRotaMakineleri(db, [s.id])];
  const k = aktarimGirdisi(ops.map((o) => ({ ...o, makineIdleri: makineler.filter((m) => m.opNo === o.opNo).map((m) => m.makineId) })), await sorgular.onRotaAltlari(db, s.id));
  return {
    g: { urunId: s.malzemeNo, rotaId: null, kaynak: { onRotaId: s.id, onRotaSurumu: s.surum }, adimlar: k.adimlar, bilesenler: k.bilesenler },
    uyarilar: k.uyarilar,
  };
}

export async function onRotaAktarimOnizlemesi(db: Db, id: number): Promise<OnRotaAktarimCevabi> {
  const s = await sorgular.onRotaBul(db, id);
  if (s === null) throw bulunamadi('Ön rota bulunamadı.');
  const red = aktarimReddi(s);
  const { g, uyarilar } = await aktarimKur(db, s);
  if (red !== null || g === null) return { red: red ?? 'Parça kartı yok.', hedef: null, adimlar: [], hatalar: [], uyarilar };
  const o = await onRotadanTaslakOnizle(db, g);
  const istasyonIdleri = o.adimlar.flatMap((a) => (a.kaynak?.tur === 'istasyon' ? [a.kaynak.id] : []));
  const istasyonlar = new Map((await istasyonlarListesi(db, { pasiflerDahil: true })).filter((i) => istasyonIdleri.includes(i.id)).map((i) => [i.id, i.kod]));
  const makineler = await makineKodlari(db, o.adimlar.flatMap((a) => a.makineIdleri));
  const muayeneTipleri = new Set((await operasyonTipleri(db, { pasiflerDahil: true })).filter((t) => t.kaynaktaMuayene === true).map((t) => t.id));
  const kartlar = await malzemeOzetleri(db, o.adimlar.flatMap((a) => a.bilesenler.map((b) => b.malzemeId)));
  return {
    red: null, hedef: o.hedef, hatalar: o.hatalar, uyarilar,
    adimlar: o.adimlar.map((a) => ({
      opNo: a.opNo, ad: a.ad, ayarDk: a.ayarDk, islemDk: a.islemDk,
      kaynak: a.kontrolDisi ? (muayeneTipleri.has(a.operasyonTipiId) ? FIRMADA_MUAYENE_ADI : 'Dış kontrol') : a.kaynak === null ? null : a.kaynak.tur === 'fason' ? 'Fason' : istasyonlar.get(a.kaynak.id) ?? `#${String(a.kaynak.id)}`,
      makineler: a.makineIdleri.map((m) => makineler.get(m) ?? `#${String(m)}`),
      bilesenler: a.bilesenler.map((b) => ({ kod: kartlar.get(b.malzemeId)?.kod ?? `#${String(b.malzemeId)}`, miktar: b.miktar })),
    })),
  };
}

// Rota taslağı ve "aktarıldı" aynı işlemde: biri kalıp öteki düşmez. Rota yetkisini (rota.taslak-ac) Reçete ve Rota denetler.
export async function onRotaAktar(db: Db, kullanici: Kullanici, id: number, surum: number): Promise<OnRotaAktarCevabi> {
  const s = await sorgular.onRotaBul(db, id, true);
  if (s === null) throw bulunamadi('Ön rota bulunamadı.');
  if (s.surum !== surum) throw eskiSurum();
  const red = aktarimReddi(s);
  if (red !== null) throw dogrulama(red, 'durum');
  const { g } = await aktarimKur(db, s);
  if (g === null) throw dogrulama('Parça kartı yok.', 'malzemeNo');
  const r = await onRotadanTaslakAc(db, kullanici, g);
  const y = await sorgular.onRotaAktarildi(db, id, surum, kullanici.id);
  if (y === null) throw eskiSurum();
  return { ...y, revizyonId: r.revizyonId, rotaId: r.rotaId };
}

/* ---------------- eBOM madde listesi (4187 a) ---------------- */

export async function onRotaMaddeleriGetir(db: Db, id: number): Promise<OnRotaMaddeleriCevabi> {
  const s = await sorgular.onRotaBul(db, id);
  if (s === null) throw bulunamadi('Ön rota bulunamadı.');
  return { id: s.id, surum: s.surum, durum: s.durum, maddeler: await sorgular.onRotaMaddeleri(db, id) };
}

// Bütün liste yazılır; arada başkası kaydettiyse 409. Ön rota kaydıyla aynı kural: onaylı taslağa döner, aktarılmış yazılmaz.
export async function onRotaMaddeleriKaydet(
  db: Db, kisiId: number, id: number, govde: ReturnType<typeof onRotaMaddeleriKaydetGovdesi.parse>,
): Promise<OnRotaYazmaCevabi> {
  const mevcut = await sorgular.onRotaBul(db, id, true);
  if (mevcut === null) throw bulunamadi('Ön rota bulunamadı.');
  if (mevcut.surum !== govde.surum) throw eskiSurum();
  const durumRed = onRotaYazimReddi(mevcut.durum);
  if (durumRed !== null) throw dogrulama(durumRed, 'durum');
  const maddeRed = onRotaMaddeReddi(govde.maddeler);
  if (maddeRed !== null) throw dogrulama(maddeRed, 'maddeler');
  const kritiklikRed = onRotaKritiklikReddi(govde.maddeler, await sorgular.onRotaMaddeleri(db, id));
  if (kritiklikRed !== null) throw dogrulama(kritiklikRed, 'maddeler');
  const s = await sorgular.onRotaSurumIlerlet(db, id, govde.surum, kisiId);
  if (s === null) throw eskiSurum();
  await sorgular.onRotaMaddeleriYaz(db, id, govde.maddeler);
  return s;
}
