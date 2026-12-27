import { eylemOnceligi, type ApKurali } from '#paylasilan/pfmea.ts';
import type { NcDurumu, NcOperasyonDurumu, ProsesHalkasi, ProsesOperasyonu, ProsesRevizyonu } from '#paylasilan/sozlesme/proses.ts';
import type {
  OnRotaAparati, OnRotaDisTuru, OnRotaDurumu, OnRotaOlcumAleti, OnRotaOperasyonGirdisi, OnRotaOzeti, OnRotaSinifi, OnRotaTakimi, OnRotaTeminTipi,
} from '#paylasilan/sozlesme/proses-on-rota.ts';
import { AZAMI_AGAC_SEVIYESI } from '#paylasilan/sozlesme/proses-on-rota.ts';
import { ON_ROTA_SERTIFIKA_ADLARI, ON_ROTA_SERTIFIKALARI, type OnRotaSertifikasi } from '#paylasilan/sozlesme/proses-on-rota-sabitleri.ts';
import { parcaAnahtari } from '#paylasilan/atolye-sabitleri.ts';
import type { BakilmamaNedeni } from '#paylasilan/sozlesme/proses-kural.ts';
import type { SureOnerisiSatiri } from '#paylasilan/sozlesme/proses-sure-onerisi.ts';
import type { OnerilenKesme, TakimGereksinimi, TakimOnerisi } from '#paylasilan/sozlesme/proses-takim-onerisi.ts';
import type { CepSayimi, GeometriTanimaDurumu, GeometriTipi, OzellikSayimi, OzetCebi, OzetDeligi, OzetKanali } from '../geometri/disari.ts';
import {
  DEGERLI_KOSULLAR, ESIKLI_KOSULLAR, KURAL_DELIK_TURLERI, KURAL_CEP_ORANI_EN_COK, KURAL_METIN_EN_KISA, KURAL_PARCA_TIPLERI,
  KURAL_YON_EN_AZ, KURAL_YON_EN_COK, type KuralKosulu,
} from '#paylasilan/sozlesme/proses-kural-sabitleri.ts';
import { capliSinif, type KesmeMalzemeGrubu, type KesmeTakimSinifi } from '#paylasilan/sozlesme/proses-kural-sabitleri.ts';

// Halka durumu sahibin okumasından türer; Proses kendi "hazır" kuralını koymaz (3277 Kurgu 1): burada yalnız sahibin verdiği
// yürürlük, onay ve kayıt varlığı halkaya çevrilir. Parça düzeyinde okunacak yeri olmayan halka "kaynak-yok" kalır (3291).

export interface CizimGirdisi {
  // Kalite Merkezi'ne alınmış teknik resimlerin revizyonları (eski olmayanlar) ve parçaya hiç alınmamış yayındaki belge sayısı.
  revizyonlar: readonly (string | null)[];
  alinmamis: number;
}

export function cizimHalkasi(g: CizimGirdisi): ProsesHalkasi {
  const ortak = { anahtar: 'cizim', sahip: 'Kalite Merkezi', yol: '/kalite-merkezi/parcalar' } as const;
  const revler = [...new Set(g.revizyonlar.map((r) => r ?? '-'))];
  if (revler.length === 0) {
    return { ...ortak, durum: g.alinmamis > 0 ? 'eksik' : 'yok', ozet: g.alinmamis > 0 ? `${String(g.alinmamis)} yayındaki belge alınmadı` : null };
  }
  const rev = `Rev ${revler.join(', ')}`;
  if (g.alinmamis > 0) return { ...ortak, durum: 'eksik', ozet: `${rev} · ${String(g.alinmamis)} yayındaki belge alınmadı` };
  return { ...ortak, durum: 'tamam', ozet: `${rev} alındı` };
}

export interface RotaGirdisi {
  yururlukte: { harf: string; adimSayisi: number } | null;
  acikTaslak: boolean;
}

export function rotaHalkasi(g: RotaGirdisi): ProsesHalkasi {
  const ortak = { anahtar: 'rota', sahip: 'Reçete ve Rota', yol: '/recete-rota/schema' } as const;
  if (g.yururlukte === null) return { ...ortak, durum: g.acikTaslak ? 'eksik' : 'yok', ozet: g.acikTaslak ? 'Taslak var, yürürlükte rota yok' : null };
  const ozet = `Rev ${g.yururlukte.harf} yürürlükte · ${String(g.yururlukte.adimSayisi)} op${g.acikTaslak ? ' · açık taslak var' : ''}`;
  return { ...ortak, durum: 'tamam', ozet };
}

export interface KontrolGirdisi {
  karakteristik: number;
  // Yürürlükteki rotanın numune planı olmayan operasyonları (fason adım sayılmaz).
  plansizOplar: readonly number[];
}

export function kontrolHalkasi(g: KontrolGirdisi): ProsesHalkasi {
  const ortak = { anahtar: 'kontrol', sahip: 'Kalite Merkezi', yol: '/kalite-merkezi/parcalar' } as const;
  if (g.karakteristik === 0) return { ...ortak, durum: 'yok', ozet: null };
  const kar = `${String(g.karakteristik)} karakteristik`;
  if (g.plansizOplar.length > 0) {
    return { ...ortak, durum: 'eksik', ozet: `${kar} · numune planı yok: ${g.plansizOplar.map((o) => `OP ${String(o)}`).join(', ')}` };
  }
  return { ...ortak, durum: 'tamam', ozet: kar };
}

export interface IlkParcaGirdisi {
  // Planlı ve başlamış emirler; pano da bunları sayar.
  acikEmir: number;
  taslak: number;
  onay: number;
  ret: number;
}

export function ilkParcaHalkasi(g: IlkParcaGirdisi): ProsesHalkasi {
  const ortak = { anahtar: 'ilk-parca', sahip: 'Kalite Merkezi', yol: '/kalite-merkezi' } as const;
  const taslak = g.taslak === 0 ? '' : ` · ${String(g.taslak)} taslak`;
  if (g.acikEmir === 0) return { ...ortak, durum: 'gerekmez', ozet: `Açık emir yok${taslak}` };
  if (g.ret > 0) return { ...ortak, durum: 'eksik', ozet: `${String(g.ret)} emirde ret${taslak}` };
  const bekleyen = g.acikEmir - g.onay;
  if (bekleyen > 0) return { ...ortak, durum: 'eksik', ozet: `${String(bekleyen)}/${String(g.acikEmir)} açık emirde karar yok${taslak}` };
  return { ...ortak, durum: 'tamam', ozet: `${String(g.onay)} açık emirde onay${taslak}` };
}

// Parça düzeyinde okunacak yeri bugün olmayan halka (Atölye ön bakışı 3277); kurulum sayfası 3800-3'te NC kaydından üretilir.
export const KAYNAKSIZ_HALKALAR: readonly ProsesHalkasi[] = [
  { anahtar: 'kurulum', durum: 'kaynak-yok', ozet: null, sahip: 'CNC Kurulum', yol: null },
];

// Zincir sırası Atölye ön bakışıyladır: çizim, rota, NC, takım, bağlama, kurulum, kontrol planı, ilk parça.
export function zincir(h: {
  cizim: ProsesHalkasi; rota: ProsesHalkasi; nc: ProsesHalkasi; takim: ProsesHalkasi; baglama: ProsesHalkasi; kontrol: ProsesHalkasi; ilkParca: ProsesHalkasi;
}): ProsesHalkasi[] {
  const kurulum = KAYNAKSIZ_HALKALAR.find((x) => x.anahtar === 'kurulum');
  if (!kurulum) throw new Error('Halka tanımsız: kurulum');
  return [h.cizim, h.rota, h.nc, h.takim, h.baglama, kurulum, h.kontrol, h.ilkParca];
}

/* ---------------- NC/CAM program kaydı ve teknik resim revizyonu (3800) ---------------- */

// Revizyon kodu büyük-küçük harf ve kenar boşluğu ayırmadan karşılaştırılır (3788 markalama tanımıyla aynı).
export const revizyonAnahtari = (kod: string | null): string => (kod === null ? '' : kod.trim().toUpperCase());
export const ayniRevizyon = (a: string | null, b: string | null): boolean => revizyonAnahtari(a) === revizyonAnahtari(b);

export interface CizimRevizyonuGirdisi { kod: string | null; durum: 'yayinda' | 'eski'; sira: number }

// Belge Merkezi'nin revizyonlarından seçici listesi: kodsuz revizyon listeye girmez, aynı kod tek satırdır, yeniden eskiye.
// Yürürlükteki parça revizyonu (Değişiklik Yönetimi) listede işaretlenir; çizimde yoksa da başa eklenir.
// Programı olan revizyon, parçanın çizimi başka belgeye geçince de listede kalır; yoksa programı hiçbir revizyonda görünmezdi.
export function revizyonListesi(cizim: readonly CizimRevizyonuGirdisi[], yururlukte: string | null, programKodlari: readonly (string | null)[] = []): ProsesRevizyonu[] {
  const sonuc: ProsesRevizyonu[] = [];
  for (const r of [...cizim].sort((a, b) => b.sira - a.sira)) {
    if (r.kod === null || r.kod.trim() === '' || sonuc.some((x) => ayniRevizyon(x.kod, r.kod))) continue;
    sonuc.push({ kod: r.kod.trim(), durum: r.durum });
  }
  if (yururlukte !== null && yururlukte.trim() !== '') {
    const i = sonuc.findIndex((x) => ayniRevizyon(x.kod, yururlukte));
    if (i >= 0) sonuc[i] = { kod: sonuc[i]!.kod, durum: 'yururlukte' };
    else sonuc.unshift({ kod: yururlukte.trim(), durum: 'yururlukte' });
  }
  for (const kod of programKodlari) {
    if (kod !== null && kod.trim() !== '' && !sonuc.some((x) => ayniRevizyon(x.kod, kod))) sonuc.push({ kod: kod.trim(), durum: 'eski' });
  }
  return sonuc;
}

// İstenen revizyon listede varsa o; yoksa yürürlükteki, o da yoksa ilk (en yeni) revizyon. Revizyonsuz parçada null.
export function revizyonSec(liste: readonly ProsesRevizyonu[], istenen: string | null): string | null {
  const bulunan = istenen === null ? undefined : liste.find((r) => ayniRevizyon(r.kod, istenen));
  return (bulunan ?? liste.find((r) => r.durum === 'yururlukte') ?? liste[0])?.kod ?? null;
}

// Yazılan revizyon kodu parçanın revizyonlarından biri olmalıdır; boş kod tüm revizyonlar demektir.
export function revizyonKoduGecerliMi(liste: readonly ProsesRevizyonu[], kod: string | null): string | null | false {
  if (kod === null) return null;
  const r = liste.find((x) => ayniRevizyon(x.kod, kod));
  return r === undefined ? false : r.kod;
}

export interface ProgramKapsami extends OperasyonBagi { revizyonKodu: string | null; durum: NcDurumu }

// Seçili revizyonda geçerli programlar: bir operasyonun bu revizyona özel (eski olmayan) programı varsa yalnız özel olanlar;
// yoksa tüm revizyonlar programları "genel yerine" işaretiyle. Başka revizyonun programı hiç gösterilmez. Eskiler sonda kalır.
export function gecerliProgramlar<T extends ProgramKapsami>(programlar: readonly T[], secili: string | null): (T & { genelYerine: boolean })[] {
  const ozelOp = new Set(programlar.filter((p) => p.revizyonKodu !== null && p.durum !== 'eski' && secili !== null && ayniRevizyon(p.revizyonKodu, secili)).map(operasyonAnahtari));
  const sonuc = programlar.flatMap((p) => {
    if (p.revizyonKodu === null) {
      const op = operasyonAnahtari(p);
      return ozelOp.has(op) ? [] : [{ ...p, genelYerine: secili !== null && programlar.some((x) => operasyonAnahtari(x) === op && x.revizyonKodu !== null) }];
    }
    return secili !== null && ayniRevizyon(p.revizyonKodu, secili) ? [{ ...p, genelYerine: false }] : [];
  });
  return [...sonuc.filter((p) => p.durum !== 'eski'), ...sonuc.filter((p) => p.durum === 'eski')];
}

// Onay ayrı adımdır (3923 a): yazma "onaylı" yazamaz; onaylı program kaydedilince onay düşer, program "doğrulandı"ya iner ve yeniden
// onay ister (değişen program kanıtlanmış sayılmaz). mevcut null: yeni program.
export function ncYazimDurumu(mevcut: NcDurumu | null, istenen: NcDurumu): { durum: NcDurumu } | { red: string } {
  if (istenen !== 'onayli') return { durum: istenen };
  if (mevcut === 'onayli') return { durum: 'dogrulandi' };
  return { red: 'Onay ayrı adımdır: program doğrulandıktan sonra üretim müdürü onaylar.' };
}

// Yalnız doğrulanmış (ilk parçası denenmiş) program onaylanır.
export function ncOnayReddi(durum: NcDurumu): string | null {
  return durum === 'dogrulandi' ? null : 'Yalnız doğrulanmış program onaylanır.';
}

// Program kimliği (4077 a) yazılırken istenir; yalnız "eski" yapılan eski kayıt kimliksiz kalabilir.
export function ncKimlikReddi(kimlik: string | null, durum: NcDurumu): string | null {
  return kimlik === null && durum !== 'eski' ? 'Program kimliği boş olamaz (tezgâhtaki numara ya da dosya adı).' : null;
}

// Onay (4077 a, VARSAYIM): onaylı sürüm kaydı rota operasyonu ister; yalnız ön rotaya bağlı program rotaya aktarılınca onaylanır.
export function ncOnayYeriReddi(p: { malzemeId: number | null }, yer: NcOperasyonDurumu | null): string | null {
  if (p.malzemeId === null || yer === null) return 'Onay için program rotadaki bir operasyona bağlı olmalı; ön rotayı rotaya aktarın.';
  if (yer === 'belirsiz') return 'Programın operasyonu belirsiz; önce operasyonuna bağlayın.';
  return yer === 'kalkan' ? 'Programın operasyonu yürürlükteki rotada yok.' : null;
}

// Programın yeri (4996): kayıt operasyonun kimliğini taşır, numara bugünkü rotadan okunur. belirsiz: numarası var, hangi operasyona ait
// olduğu bilinmiyor. kalkan: operasyonu yürürlükteki rotada yok. Rota operasyonu olmayan programda durum null.
export interface NcYeri { opNo: number | null; operasyonDurumu: NcOperasyonDurumu | null }
export function ncYeri(p: OperasyonBagi, bugun: ReadonlyMap<number, number>): NcYeri {
  if (p.opNo === null) return { opNo: null, operasyonDurumu: null };
  if (p.operasyonId === null) return { opNo: p.opNo, operasyonDurumu: 'belirsiz' };
  const opNo = bugun.get(p.operasyonId);
  return opNo === undefined ? { opNo: p.opNo, operasyonDurumu: 'kalkan' } : { opNo, operasyonDurumu: 'rotada' };
}

// Halka ve pano: operasyonu belirsiz programın onayı hangi operasyona verildiği bilinmediği için sayılmaz.
export const ncSayilanDurum = (durum: NcDurumu, yer: NcOperasyonDurumu | null): NcDurumu => (durum === 'onayli' && yer === 'belirsiz' ? 'dogrulandi' : durum);

// Yalnız operasyonu belirsiz, rotadan kalkmış ya da hiç seçilmemiş program bağlanır; rotada duran programın operasyonu değişmez.
export function ncOperasyonBagiReddi(p: { malzemeId: number | null; durum: NcDurumu }, yer: NcOperasyonDurumu | null): string | null {
  if (p.malzemeId === null) return 'Rota operasyonu parça kartıyla seçilir.';
  if (p.durum === 'eski') return 'Eski program operasyona bağlanmaz.';
  return yer === 'rotada' ? 'Programın operasyonu yürürlükteki rotada; başka operasyon için yeni program ekleyin.' : null;
}

export interface OnRotaBagGirdisi {
  onRota: { durum: OnRotaDurumu; malzemeNo: number | null };
  // tipGrubu: operasyon tipinin katalog grubu; tipsiz satırda null (onRotaNcGerekir).
  operasyon: { sinif: OnRotaSinifi; tipGrubu: string | null } | null;
  programMalzemesi: number | null;
}

// Ön rota bağı (4077 a): operasyon ön rotada olmalı ve tezgâhta yapılmalı (dış operasyonun programı olmaz); aktarılmış ön rota
// donduğu için bağ almaz. Programın parça kartı ön rotanınkiyle aynı olmalı; kartsız program ön rotanın kartını alır.
export function onRotaBagReddi(g: OnRotaBagGirdisi): { red: string } | { malzemeId: number | null } {
  if (g.onRota.durum === 'aktarildi') return { red: 'Rotaya aktarılmış ön rotaya program bağlanmaz; programı rotadaki operasyona bağlayın.' };
  if (g.operasyon === null) return { red: 'Bu operasyon ön rotada yok.' };
  if (g.operasyon.sinif === 'dis') return { red: 'Dış operasyonun (ısıl işlem, kaplama gibi) NC programı olmaz.' };
  if (!onRotaNcGerekir(g.operasyon.sinif, g.operasyon.tipGrubu)) return { red: 'NC programı yalnız talaşlı imalat operasyonuna bağlanır (kaynak, montaj, kalite gibi işlerin programı olmaz).' };
  if (g.programMalzemesi !== null && g.onRota.malzemeNo !== null && g.programMalzemesi !== g.onRota.malzemeNo) {
    return { red: 'Program başka bir parçanın; ön rotanın parçasıyla aynı olmalı.' };
  }
  return { malzemeId: g.programMalzemesi ?? g.onRota.malzemeNo };
}

// Ön rota kaydı (4077 a): NC programı bağlı OP silinemez, dış operasyona çevrilemez; programı olan ön rotanın parça kartı başka
// karta değişemez. Eski programın bağı da korunur (geçmişi gösterir).
export function onRotaNcReddi(
  bagli: readonly { opNo: number; programKimligi: string | null; ad: string; malzemeId: number | null }[],
  yeni: { malzemeNo: number | null; operasyonlar: readonly { opNo: number; sinif: OnRotaSinifi; operasyonTipiId: number | null; tipGrubu: string | null }[] },
  // Kayıtlı satırlar: 4183 öncesi talaşlı olmayan OP'ye bağlanmış program, OP değişmedikçe kaydı durdurmaz (Risk 4183-2 D1).
  eski: ReadonlyMap<number, { sinif: OnRotaSinifi; operasyonTipiId: number | null }>,
): string | null {
  const ops = new Map(yeni.operasyonlar.map((o) => [o.opNo, o]));
  for (const p of bagli) {
    const ad = p.programKimligi ?? p.ad;
    const o = ops.get(p.opNo);
    const sinif = o?.sinif;
    if (o === undefined) return `OP ${String(p.opNo)}'e bağlı NC programı var (${ad}); önce programı başka operasyona bağlayın.`;
    if (sinif === 'dis') return `OP ${String(p.opNo)}'e bağlı NC programı var (${ad}); dış operasyona çevrilemez.`;
    const once = eski.get(p.opNo);
    const degisti = once === undefined || once.sinif !== o.sinif || once.operasyonTipiId !== o.operasyonTipiId;
    if (degisti && !onRotaNcGerekir(o.sinif, o.tipGrubu)) return `OP ${String(p.opNo)}'e bağlı NC programı var (${ad}); talaşlı olmayan operasyona çevrilemez.`;
    if (p.malzemeId !== null && yeni.malzemeNo !== p.malzemeId) return `NC programı ${ad} bu parçanın kartına bağlı; parça kartı değiştirilemez.`;
  }
  return null;
}

export interface NcHalkaGirdisi { ad: string; durum: NcDurumu; takimSayisi: number; aparatSayisi: number }

// NC, takım ve bağlama halkası seçili revizyonda geçerli (eski olmayan) programlardan türer. Hangi operasyonun NC istediği bugün
// bilinmez (3800 V): program yoksa "yok", onaysız program "eksik".
export function ncHalkalari(programlar: readonly NcHalkaGirdisi[]): { nc: ProsesHalkasi; takim: ProsesHalkasi; baglama: ProsesHalkasi } {
  const ortak = { sahip: 'Proses', yol: null } as const;
  const gecerli = programlar.filter((p) => p.durum !== 'eski');
  if (gecerli.length === 0) {
    return {
      nc: { ...ortak, anahtar: 'nc', durum: 'yok', ozet: null },
      takim: { ...ortak, anahtar: 'takim', durum: 'yok', ozet: null },
      baglama: { ...ortak, anahtar: 'baglama', durum: 'yok', ozet: null },
    };
  }
  const onaysiz = gecerli.filter((p) => p.durum !== 'onayli').length;
  const takimsiz = gecerli.filter((p) => p.takimSayisi === 0).length;
  const aparatsiz = gecerli.filter((p) => p.aparatSayisi === 0).length;
  const n = String(gecerli.length);
  return {
    nc: { ...ortak, anahtar: 'nc', durum: onaysiz > 0 ? 'eksik' : 'tamam', ozet: onaysiz > 0 ? `${n} program · ${String(onaysiz)} onaysız` : `${n} program onaylı` },
    takim: {
      ...ortak, anahtar: 'takim', durum: takimsiz > 0 ? 'eksik' : 'tamam',
      ozet: takimsiz > 0 ? `${String(takimsiz)} programda takım listesi yok` : `${String(gecerli.reduce((t, p) => t + p.takimSayisi, 0))} takım satırı`,
    },
    baglama: {
      ...ortak, anahtar: 'baglama', durum: aparatsiz > 0 ? 'eksik' : 'tamam',
      ozet: aparatsiz > 0 ? `${String(aparatsiz)} programda aparat yok` : `${String(gecerli.reduce((t, p) => t + p.aparatSayisi, 0))} aparat satırı`,
    },
  };
}

export interface OperasyonGirdisi {
  opNo: number;
  ad: string;
  fason: boolean;
  tezgah: string | null;
  ayarSuresiDk: string | null;
  birimSureDk: string | null;
  gercek: { ortancaDk: string; n: number } | null;
}

export type PlanBalonlari = 'hepsi' | 'kritik' | readonly number[];
export interface PlanBalonu { no: number; kritik: boolean }

// Numune planının kurallarının kapsadığı ayrı balonlar: "hepsi" bütün balonlar, "kritik" kritik olanlar, liste o numaralar.
export function planKarakteristigi(kurallar: readonly { balonlar: PlanBalonlari }[], balonlar: readonly PlanBalonu[]): number {
  const nolar = new Set<number>();
  for (const k of kurallar) {
    const secilen = k.balonlar === 'hepsi' ? balonlar.map((b) => b.no)
      : k.balonlar === 'kritik' ? balonlar.filter((b) => b.kritik).map((b) => b.no) : k.balonlar;
    for (const n of secilen) nolar.add(n);
  }
  return nolar.size;
}

export interface AkisResmi {
  balonlar: readonly { no: number; olusturanOperasyonId?: number | null | undefined }[];
  gruplar?: readonly { balonlar: readonly number[]; operasyonlar: readonly { operasyonId: number }[] }[] | undefined;
}
export interface AkisSayisi { olusan: number; kontrolEdilen: number }

// 3848-6: operasyon kimliği başına oluşturulan (karakteristik matrisi) ve kontrol edilen (grup ataması) karakteristik. Balon
// numarası resim içindedir; aynı balon iki grupta aynı op'a bağlıysa bir kez sayılır. Resim yoksa sayı bilinmez: null.
export function akisSayilari(resimler: readonly AkisResmi[]): Map<number, AkisSayisi> | null {
  if (resimler.length === 0) return null;
  const olusan = new Map<number, number>();
  const kontrol = new Map<number, Set<string>>();
  resimler.forEach((r, i) => {
    const nolar = new Set(r.balonlar.map((b) => b.no));
    for (const b of r.balonlar) {
      if (b.olusturanOperasyonId != null) olusan.set(b.olusturanOperasyonId, (olusan.get(b.olusturanOperasyonId) ?? 0) + 1);
    }
    for (const g of r.gruplar ?? []) {
      for (const o of g.operasyonlar) {
        const k = kontrol.get(o.operasyonId) ?? new Set<string>();
        for (const no of g.balonlar) if (nolar.has(no)) k.add(`${String(i)}:${String(no)}`);
        kontrol.set(o.operasyonId, k);
      }
    }
  });
  const sonuc = new Map<number, AkisSayisi>();
  for (const id of new Set([...olusan.keys(), ...kontrol.keys()])) sonuc.set(id, { olusan: olusan.get(id) ?? 0, kontrolEdilen: kontrol.get(id)?.size ?? 0 });
  return sonuc;
}

export function operasyonlar(
  adimlar: readonly OperasyonGirdisi[], talimatli: ReadonlySet<number>, karakteristik: ReadonlyMap<number, number>,
  akis: ReadonlyMap<number, AkisSayisi> | null = null, kimlikler: ReadonlyMap<number, number> = new Map(),
): ProsesOperasyonu[] {
  return adimlar.map((a) => {
    const id = kimlikler.get(a.opNo);
    const bilinmez = id === undefined || akis === null;
    const s = bilinmez ? undefined : akis.get(id);
    return {
      ...a, operasyonId: id ?? null, karakteristik: karakteristik.get(a.opNo) ?? null, talimat: talimatli.has(a.opNo), numunePlani: karakteristik.has(a.opNo),
      olusan: bilinmez ? null : (s?.olusan ?? 0), kontrolEdilen: bilinmez ? null : (s?.kontrolEdilen ?? 0),
    };
  });
}

export const plansizOperasyonlar = (adimlar: readonly OperasyonGirdisi[], planli: ReadonlySet<number>): number[] =>
  adimlar.filter((a) => !a.fason && !planli.has(a.opNo)).map((a) => a.opNo);

/* ---------------- PFMEA (3848-2) ---------------- */

export { eylemOnceligi } from '#paylasilan/pfmea.ts';

export function apKurallariReddi(kurallar: readonly ApKurali[]): string | null {
  return kurallar.some((k) => k.siddet[0] > k.siddet[1] || k.olasilik[0] > k.olasilik[1] || k.tespit[0] > k.tespit[1])
    ? 'Aralığın alt sınırı üst sınırından büyük olamaz.' : null;
}

// Satırların karakteristiği parçanın etkin resimlerindeki balondur. Adım 6 (3923-3): tamamlanma tarihi yalnız tamamlanmış aksiyonda;
// aksiyon sonrası puanlar (yeniden değerlendirme) yalnız en az bir aksiyonu tamamlanmış zincirde ve üçü birlikte yazılır.
export function pfmeaReddi(satirlar: readonly {
  balonNo: number | null; aksiyonlar: readonly { durum: string; tamamlanma: string | null }[];
  sonraSiddet: number | null; sonraOlasilik: number | null; sonraTespit: number | null;
}[], balonNolari: ReadonlySet<number>): { ileti: string; alan: string } | null {
  for (const [i, x] of satirlar.entries()) {
    const alan = `satirlar.${String(i)}`;
    if (x.balonNo !== null && !balonNolari.has(x.balonNo)) return { ileti: 'Karakteristik (balon) parçanın Kalite Merkezi resimlerinde yok.', alan: `${alan}.balonNo` };
    const j = x.aksiyonlar.findIndex((a) => a.durum !== 'tamam' && a.tamamlanma !== null);
    if (j >= 0) return { ileti: 'Tamamlanma tarihi yalnız tamamlanmış aksiyonda yazılır.', alan: `${alan}.aksiyonlar.${String(j)}.tamamlanma` };
    const sonra = [x.sonraSiddet, x.sonraOlasilik, x.sonraTespit];
    if (sonra.some((p) => p !== null)) {
      if (!x.aksiyonlar.some((a) => a.durum === 'tamam')) return { ileti: 'Aksiyon sonrası puan, en az bir aksiyon tamamlanınca verilir.', alan: `${alan}.sonraSiddet` };
      if (sonra.some((p) => p === null)) return { ileti: 'Aksiyon sonrası şiddet, olasılık ve tespit birlikte verilir.', alan: `${alan}.sonraSiddet` };
    }
  }
  return null;
}

// Aksiyonun görevi (4967): açık, sorumlusu listeden seçilmiş ve son günü yazılmış aksiyonun tek görevi olur. Görevi kapanmış aksiyon ancak
// sorumlusu ya da son günü değişince veya yeniden açılınca yeni görev alır; dokunulmadan yeniden kaydedilen aksiyon görev açmaz.
export interface GorevliAksiyon { metin: string; durum: string; sonGun: string | null; sorumluKisiId: number | null; gorevId: number | null }
export type AksiyonGorevIslemi = 'yok' | 'ac' | 'guncelle' | 'bitir' | 'iptal' | 'birak';
export function aksiyonGorevIslemi(a: GorevliAksiyon, onceki: GorevliAksiyon | null, gorevDurumu: string | null): AksiyonGorevIslemi {
  const gerekir = a.durum === 'acik' && a.sorumluKisiId !== null && a.sonGun !== null;
  if (a.gorevId === null || onceki === null) return gerekir ? 'ac' : 'yok';
  const gorevAcik = gorevDurumu !== null && gorevDurumu !== 'bitti' && gorevDurumu !== 'iptal';
  if (a.durum === 'tamam') return gorevAcik ? 'bitir' : 'yok';
  if (a.durum === 'iptal') return gorevAcik ? 'iptal' : 'yok';
  if (!gerekir) return 'birak';
  const yenilendi = a.sorumluKisiId !== onceki.sorumluKisiId || a.sonGun !== onceki.sonGun || onceki.durum !== 'acik';
  if (!gorevAcik) return yenilendi ? 'ac' : 'yok';
  // Geri çevrilen görev, yalnız metin düzeltildi diye geri çevirene yeniden atanmaz.
  if (gorevDurumu === 'geri-cevrildi' && !yenilendi) return 'yok';
  return yenilendi || a.metin !== onceki.metin ? 'guncelle' : 'yok';
}

// Görev bağı yalnız okunan aksiyondan geri gelir: başka parçanın ya da ikinci bir satırın görevi yazılamaz.
export function aksiyonGorevReddi(satirlar: readonly { aksiyonlar: readonly { gorevId: number | null }[] }[], bilinen: ReadonlySet<number>): { ileti: string; alan: string } | null {
  const gorulen = new Set<number>();
  for (const [i, x] of satirlar.entries()) for (const [j, a] of x.aksiyonlar.entries()) {
    if (a.gorevId === null) continue;
    if (!bilinen.has(a.gorevId) || gorulen.has(a.gorevId)) return { ileti: 'Aksiyonun görevi bu PFMEA\'nın değil; sayfayı yenileyin.', alan: `satirlar.${String(i)}.aksiyonlar.${String(j)}.metin` };
    gorulen.add(a.gorevId);
  }
  return null;
}

// Adım 7 yayın kapısı (3923-4, El Kitabı): zincir olmalı; her zincirin önceliği hesaplanmış olmalı; Yüksek AP'li zincirde iptal
// dışı aksiyon ya da aksiyonsuz bırakma gerekçesi olmalı. Eksikler tek tek döner (ekran kontrol listesi olarak gösterir).
export type YayinEksigi = 'planlama-eksik' | 'zincir-yok' | 'oncelik-eksik' | 'yuksek-gerekcesiz';
// Planlama (adım 1) kapsam ve ekip ister: yayınlanan PFMEA'da adım şeridi planlamayı eksik göstermez.
export function yayinEksikleri(p: {
  kapsam: string | null; ekip: readonly unknown[];
  satirlar: readonly { oncelik: string | null; aksiyonlar: readonly { durum: string }[]; gerekce: string | null }[];
}): YayinEksigi[] {
  const e: YayinEksigi[] = [];
  const zincirler = p.satirlar;
  if (p.kapsam === null || p.ekip.length === 0) e.push('planlama-eksik');
  if (zincirler.length === 0) e.push('zincir-yok');
  if (zincirler.some((z) => z.oncelik === null)) e.push('oncelik-eksik');
  if (zincirler.some((z) => z.oncelik === 'yuksek' && z.gerekce === null && !z.aksiyonlar.some((a) => a.durum !== 'iptal'))) e.push('yuksek-gerekcesiz');
  return e;
}
export const YAYIN_EKSIK_ILETISI: Record<YayinEksigi, string> = {
  'planlama-eksik': 'Planlamada kapsam ya da ekip yazılmadı.',
  'zincir-yok': 'PFMEA\'da hata zinciri yok.',
  'oncelik-eksik': 'Önceliği hesaplanmamış zincir var (şiddet, olasılık ve tespit puanı girilmeli).',
  'yuksek-gerekcesiz': 'Yüksek öncelikli zincirde aksiyon ya da aksiyonsuz bırakma gerekçesi yok.',
};

// 4967 PR-1: yürürlükteki rotanın zinciri olmayan her operasyonu gerekçe ister. Gerekçe yalnız o operasyona yazılır; araya giren
// zincir ya da rota değişikliğinde yazan kişi listeyi yeniden görür. Eşleme kimlikledir (4991): operasyonu belirsiz zincir hiçbirini doldurmaz.
export function bosOperasyonReddi(
  operasyonlar: readonly { opNo: number; operasyonId: number }[], satirlar: readonly { operasyonId: number | null }[], gerekceler: readonly { operasyonId: number }[],
): string | null {
  const dolu = new Set(satirlar.map((s) => s.operasyonId));
  const bos = operasyonlar.filter((o) => !dolu.has(o.operasyonId));
  const yazilan = new Set(gerekceler.map((g) => g.operasyonId));
  const eksik = bos.filter((o) => !yazilan.has(o.operasyonId));
  if (eksik.length > 0) return `Hata zinciri olmayan operasyonda gerekçe yazılmalı: ${eksik.map((o) => `OP ${String(o.opNo)}`).join(', ')}.`;
  if (yazilan.size !== gerekceler.length || yazilan.size !== bos.length) return 'Gerekçe listesi PFMEA ile uyuşmuyor; sayfayı yenileyin.';
  return null;
}

// Son yayının gerekçesi yalnız bugünkü rotada duran operasyona önerilir.
export function oncekiGerekceler(
  operasyonlar: readonly { operasyonId: number }[], sonYayin: readonly { operasyonId: number; gerekce: string }[],
): { operasyonId: number; gerekce: string }[] {
  return operasyonlar.flatMap((o) => sonYayin.filter((g) => g.operasyonId === o.operasyonId).map(({ operasyonId, gerekce }) => ({ operasyonId, gerekce })));
}

/* PFMEA kaydının operasyonu (4991) */

export interface OperasyonBagi { operasyonId: number | null; opNo: number | null }
// Aynı operasyondaki kayıtlar aynı anahtarı verir; kimliği boş kalmış kayıt yalnız aynı numaradaki kimliksizlerle birdir. Operasyonsuz kayıtta null.
export const operasyonAnahtari = (x: OperasyonBagi): string | null =>
  x.operasyonId !== null ? `k${String(x.operasyonId)}` : x.opNo !== null ? `n${String(x.opNo)}` : null;

// Yazılan operasyon parçanın kendi operasyonudur. Kimliksiz numara yalnız kayıtta zaten öyle duran satırda geri yazılır: yeni belirsiz kayıt doğmaz.
export function operasyonBagiReddi(
  yazilan: readonly (OperasyonBagi & { no: number | null })[], kayitli: readonly (OperasyonBagi & { no: number })[], parcaOperasyonlari: ReadonlySet<number>, alan: string,
): Red {
  const belirsiz = new Map(kayitli.filter((k) => k.operasyonId === null).map((k) => [k.no, k.opNo]));
  for (const [i, x] of yazilan.entries()) {
    const yol = `${alan}.${String(i)}.operasyonId`;
    if (x.operasyonId !== null) {
      if (!parcaOperasyonlari.has(x.operasyonId)) return { ileti: 'Operasyon bu parçanın rotasında hiç olmadı; sayfayı yenileyin.', alan: yol };
    } else if (x.opNo !== null && (x.no === null || belirsiz.get(x.no) !== x.opNo)) return { ileti: 'Operasyon seçilmeli; sayfayı yenileyin.', alan: yol };
  }
  return null;
}

/* ---------------- Proses panosu (3923-1) ---------------- */

// aksiyon: iptal olmayan aksiyon sayısı; acik: açık aksiyon sayısı; gerekce: aksiyonsuz bırakma gerekçesi yazılmış (3923-4).
export interface PanoPfmeaGirdisi { siddet: number | null; olasilik: number | null; tespitPuani: number | null; aksiyon: number; acik: number; geciken: number; gerekce: boolean }
export interface PanoPfmeaOzeti { zincir: number; yuksek: number; orta: number; dusuk: number; yuksekAcik: number; oncelikYok: number; acikAksiyon: number; gecikenAksiyon: number }

// Yüksek AP'li zincir aksiyonu yazılıp hepsi kapanana kadar "açık" sayılır (El Kitabı: Yüksek AP aksiyon ister; aksiyonsuz bırakılacaksa
// gerekçe yazılır, o zincir açık sayılmaz); öncelik uydurulmaz.
// Açık aksiyon sayısı aksiyon başınadır (zincir başına değil).
export function pfmeaPanoOzeti(kurallar: readonly ApKurali[], zincirler: readonly PanoPfmeaGirdisi[]): PanoPfmeaOzeti {
  const o: PanoPfmeaOzeti = { zincir: zincirler.length, yuksek: 0, orta: 0, dusuk: 0, yuksekAcik: 0, oncelikYok: 0, acikAksiyon: 0, gecikenAksiyon: 0 };
  for (const z of zincirler) {
    const ap = eylemOnceligi(kurallar, z.siddet, z.olasilik, z.tespitPuani);
    if (ap === null) o.oncelikYok += 1;
    else o[ap] += 1;
    if (ap === 'yuksek' && ((z.aksiyon === 0 && !z.gerekce) || z.acik > 0)) o.yuksekAcik += 1;
    o.acikAksiyon += z.acik;
    o.gecikenAksiyon += z.geciken;
  }
  return o;
}

/* ---------------- PFMEA adım 1-3 (3923-2) ---------------- */

type Red = { ileti: string; alan: string } | null;

// Yapı: öğe sırası tekil; işlevin öğesi listede ve aynı operasyonda; balon parçanın resimlerinde; nedeni bir zincire bağlı öğe başka
// operasyona taşınamaz (zincirin operasyonu boşsa her öğe uyar).
export function pfmeaYapiReddi(
  ogeler: readonly (OperasyonBagi & { sira: number })[], islevler: readonly (OperasyonBagi & { sira: number; isOgesiSira: number | null; balonNo: number | null })[],
  balonNolari: ReadonlySet<number>, zincirler: readonly (OperasyonBagi & { nedenIsOgesiSira: number | null })[],
): Red {
  const oge = new Map(ogeler.map((o) => [o.sira, operasyonAnahtari(o)]));
  if (oge.size !== ogeler.length) return { ileti: 'Aynı iş öğesi sırası iki kez var.', alan: 'isOgeleri' };
  if (new Set(islevler.map((i) => i.sira)).size !== islevler.length) return { ileti: 'Aynı işlev sırası iki kez var.', alan: 'islevler' };
  if (islevler.some((i) => i.isOgesiSira !== null && oge.get(i.isOgesiSira) !== operasyonAnahtari(i))) {
    return { ileti: 'İşlevin iş öğesi aynı operasyonda olmalı.', alan: 'islevler' };
  }
  if (islevler.some((i) => i.balonNo !== null && !balonNolari.has(i.balonNo))) {
    return { ileti: 'Karakteristik (balon) parçanın Kalite Merkezi resimlerinde yok.', alan: 'islevler' };
  }
  if (zincirler.some((z) => z.nedenIsOgesiSira !== null && operasyonAnahtari(z) !== null && oge.has(z.nedenIsOgesiSira) && oge.get(z.nedenIsOgesiSira) !== operasyonAnahtari(z))) {
    return { ileti: 'Hata zincirinin nedeni olan iş öğesi başka operasyona taşınamaz.', alan: 'isOgeleri' };
  }
  return null;
}

// Zincirin nedeni yapıdaki bir öğedir ve zincirle aynı operasyondadır.
export function zincirOgeReddi(zincirler: readonly (OperasyonBagi & { nedenIsOgesiSira: number | null })[], ogeler: readonly (OperasyonBagi & { sira: number })[]): Red {
  const oge = new Map(ogeler.map((o) => [o.sira, operasyonAnahtari(o)]));
  for (const z of zincirler) {
    if (z.nedenIsOgesiSira === null) continue;
    const op = oge.get(z.nedenIsOgesiSira);
    if (op === undefined) return { ileti: 'Nedenin iş öğesi yapıda yok.', alan: 'satirlar' };
    if (operasyonAnahtari(z) !== null && op !== operasyonAnahtari(z)) return { ileti: 'Nedenin iş öğesi zincirle aynı operasyonda olmalı.', alan: 'satirlar' };
  }
  return null;
}

// Zincir numarası (3966): var olan zincir okunan numarasını geri gönderir; yeni zincir (null) sayaçtan sırayla numara alır. Verilmemiş
// (sayacın üstündeki) ya da listede iki kez geçen numara reddedilir: kontrol planının bağı yanlış zincire kaymasın.
export function zincirNolariVer<T extends { zincirNo: number | null }>(satirlar: readonly T[], son: number):
  { tamam: true; satirlar: (T & { zincirNo: number })[]; son: number } | { tamam: false; ileti: string; alan: string } {
  const gorulen = new Set<number>();
  for (const [i, s] of satirlar.entries()) {
    if (s.zincirNo === null) continue;
    if (s.zincirNo > son) return { tamam: false, ileti: 'Zincir numarası bu PFMEA\'da verilmemiş; sayfayı yenileyin.', alan: `satirlar.${String(i)}.zincirNo` };
    if (gorulen.has(s.zincirNo)) return { tamam: false, ileti: 'Aynı zincir numarası iki satırda olamaz.', alan: `satirlar.${String(i)}.zincirNo` };
    gorulen.add(s.zincirNo);
  }
  let n = son;
  return { tamam: true, satirlar: satirlar.map((s) => ({ ...s, zincirNo: s.zincirNo ?? ++n })), son: n };
}

/* ---------------- Ön rota (3958) ---------------- */

export interface OnRotaOperasyonKaydi {
  opNo: number;
  sinif: OnRotaSinifi;
  disIslem: string | null;
  disTur: OnRotaDisTuru | null;
  standart: string | null;
  makineler: readonly { id: number; kod: string }[];
  aparat: OnRotaAparati | null;
  takim: OnRotaTakimi | null;
  olcumAleti: OnRotaOlcumAleti | null;
  ayarDk: string | null;
  birimDk: string | null;
  // Operasyon NC programı ister mi (onRotaNcGerekir); istemeyen operasyon "yeni NC" saymaz.
  ncGerekir: boolean;
  // Kartı olan parçada bu OP için onaylı NC programı var mı; kartsız parçada ve NC gerekmeyen operasyonda null.
  onayliNc: boolean | null;
}

const TALASLI_SINIFLAR: ReadonlySet<OnRotaSinifi> = new Set(['torna', 'freze', 'bes-eksen', 'taslama']);

// Ön rota bütün operasyon türlerini taşır (kaynak, boya, montaj, kalite...); NC programı yalnız talaşlı imalatta olur (4183).
// Operasyon tipi seçilmişse tipin grubu karar verir; tipsiz eski satırda talaşlı sınıf.
export function onRotaNcGerekir(sinif: OnRotaSinifi, tipGrubu: string | null): boolean {
  if (sinif === 'dis') return false;
  return tipGrubu === null ? TALASLI_SINIFLAR.has(sinif) : tipGrubu === 'TAL';
}

// Ondalık metinler kuruş hassasiyetiyle toplanır (numeric(10,2)); kayan nokta artığı metne geçmez.
function ondalikTopla(degerler: readonly string[]): string | null {
  if (degerler.length === 0) return null;
  const yuzde = degerler.reduce((t, d) => t + Math.round(Number(d) * 100), 0);
  return (yuzde / 100).toFixed(2);
}

// Parça satırının sayıları (3958-4 a): operasyon satırında bir kez girilen detaydan hesaplanır. Dış operasyon NC, aparat ve takım
// saymaz; "bilinmiyor" seçilmiş alanlar ayrıca sayılır (boş alan sayılmaz: girilmemiştir).
export function onRotaOzeti(operasyonlar: readonly OnRotaOperasyonKaydi[], kartli: boolean): OnRotaOzeti {
  const ic = operasyonlar.filter((o) => o.sinif !== 'dis');
  const dis = operasyonlar.filter((o) => o.sinif === 'dis');
  const say = (f: (o: OnRotaOperasyonKaydi) => boolean) => operasyonlar.filter(f).length;
  const makineler = new Map<number, string>();
  for (const o of operasyonlar) for (const m of o.makineler) makineler.set(m.id, m.kod);
  const benzersiz = (liste: readonly (string | null)[]) => [...new Set(liste.filter((x): x is string => x !== null))];
  return {
    operasyon: operasyonlar.length,
    torna: say((o) => o.sinif === 'torna'),
    freze: say((o) => o.sinif === 'freze'),
    besEksen: say((o) => o.sinif === 'bes-eksen'),
    dis: { sayi: dis.length, islemler: benzersiz(dis.map((o) => o.disIslem)) },
    isilIslem: benzersiz(dis.filter((o) => o.disTur === 'isil-islem').map((o) => o.disIslem)),
    yuzeyKaplama: benzersiz(dis.filter((o) => o.disTur === 'yuzey-kaplama').map((o) => o.disIslem)),
    yeniAparat: ic.filter((o) => o.aparat === 'yeni').length,
    yeniTakim: ic.filter((o) => o.takim === 'yeni').length,
    yeniNc: kartli ? ic.filter((o) => o.ncGerekir && o.onayliNc !== true).length : null,
    olcumAleti: say((o) => o.olcumAleti === 'gerekli'),
    bilinmiyor: operasyonlar.reduce((t, o) => t + [o.aparat, o.takim, o.olcumAleti].filter((x) => x === 'bilinmiyor').length, 0),
    ayarDk: ondalikTopla(operasyonlar.flatMap((o) => (o.ayarDk === null ? [] : [o.ayarDk]))),
    birimDk: ondalikTopla(operasyonlar.flatMap((o) => (o.birimDk === null ? [] : [o.birimDk]))),
    sureEksik: say((o) => o.ayarDk === null || o.birimDk === null),
    makineler: [...makineler].map(([id, kod]) => ({ id, kod })).sort((a, b) => a.kod.localeCompare(b.kod, 'tr')),
    standartlar: benzersiz(operasyonlar.map((o) => o.standart)),
  };
}

export interface OnRotaDenetimGirdisi {
  operasyonlar: readonly Pick<OnRotaOperasyonGirdisi, 'opNo' | 'sinif' | 'disIslem' | 'disTur' | 'istasyonId' | 'makineIdleri' | 'takim' | 'takimNotu'>[];
  teminTipi: OnRotaTeminTipi;
  // Katalogda aktif istasyon kimlikleri ve aktif makinelerin istasyonu (istasyonsuz makinede null).
  istasyonlar: ReadonlySet<number>;
  makineler: ReadonlyMap<number, number | null>;
}

// Ön rota yazımının reddi; alan adıyla döner. Dış operasyonun istasyonu olmaz (fason), iç operasyonun dış işlemi olmaz;
// seçilen makine istasyonunda olmalıdır. Makinesi seçilip istasyonu boş bırakılan operasyonun istasyonu makineden dolar (ayrı adım).
export function onRotaReddi(g: OnRotaDenetimGirdisi): { ileti: string; alan: string } | null {
  if (g.teminTipi === 'alim' && g.operasyonlar.length > 0) return { ileti: 'Alım parçasının operasyonu olmaz.', alan: 'operasyonlar' };
  const goruldu = new Set<number>();
  for (const [i, o] of g.operasyonlar.entries()) {
    const alan = `operasyonlar.${String(i)}`;
    if (goruldu.has(o.opNo)) return { ileti: `OP ${String(o.opNo)} iki kez yazılmış.`, alan: `${alan}.opNo` };
    goruldu.add(o.opNo);
    if (o.sinif === 'dis' && o.istasyonId !== null) return { ileti: 'Dış operasyonun istasyonu olmaz.', alan: `${alan}.istasyonId` };
    if (o.sinif !== 'dis' && (o.disIslem !== null || o.disTur !== null)) return { ileti: 'Dış işlem yalnız dış operasyonda yazılır.', alan: `${alan}.disIslem` };
    if (o.takimNotu !== null && o.takim === null) return { ileti: 'Takım notu için takım durumu seçin.', alan: `${alan}.takim` };
    if (o.istasyonId !== null && !g.istasyonlar.has(o.istasyonId)) return { ileti: 'İstasyon bulunamadı ya da pasif.', alan: `${alan}.istasyonId` };
    if (new Set(o.makineIdleri).size !== o.makineIdleri.length) return { ileti: 'Aynı makine iki kez seçilmiş.', alan: `${alan}.makineIdleri` };
    for (const m of o.makineIdleri) {
      if (!g.makineler.has(m)) return { ileti: 'Makine bulunamadı ya da pasif.', alan: `${alan}.makineIdleri` };
      if (o.istasyonId !== null && g.makineler.get(m) !== o.istasyonId) return { ileti: 'Seçilen makine bu istasyonda değil.', alan: `${alan}.makineIdleri` };
    }
  }
  return null;
}

// İstasyonu boş, makinesi seçili iç operasyonun istasyonu makineden dolar: makinelerin tek ortak istasyonu varsa o, yoksa boş kalır.
export function onRotaIstasyonu(istasyonId: number | null, makineIdleri: readonly number[], makineler: ReadonlyMap<number, number | null>, sinif: OnRotaSinifi): number | null {
  if (istasyonId !== null || sinif === 'dis' || makineIdleri.length === 0) return istasyonId;
  const istasyonlar = new Set(makineIdleri.map((m) => makineler.get(m) ?? null));
  const [tek] = istasyonlar;
  return istasyonlar.size === 1 && tek !== undefined ? tek : null;
}

// Onaylı ya da rotaya aktarılmış ön rota düzenlenince: onaylı taslağa döner (onay düşer), aktarılmış düzenlenmez.
export function onRotaYazimReddi(durum: OnRotaDurumu): string | null {
  return durum === 'aktarildi' ? 'Rotaya aktarılmış ön rota düzenlenmez.' : null;
}

// eBOM madde listesi (4187 a): madde numarası parça içinde tekildir (yapıştırılan satırlar aynı numarayı getirebilir).
export function onRotaMaddeReddi(maddeler: readonly { maddeNo: number }[]): string | null {
  const gorulen = new Set<number>();
  for (const m of maddeler) {
    if (gorulen.has(m.maddeNo)) return `Madde numarası tekrar ediyor: ${String(m.maddeNo)}.`;
    gorulen.add(m.maddeNo);
  }
  return null;
}

// Ön rota kritiklik düzeyi (4313 madde 1-4): 1 Kritik, 2 Önemli, 3 Standart (Kalite Merkezi'nin adları). Sözleşme ve vt 1-99 tutar;
// daraltma burada: yeni ya da değişen maddede yalnız 1-3. Eski serbest sayı (4-99) aynı madde no'da aynen kalırsa kabul edilir
// (engel varsayılanı uyarıyla geç; kayıtlı veri dönüştürülmez).
export const ON_ROTA_KRITIKLIKLERI: readonly { deger: number; ad: string }[] = [{ deger: 1, ad: 'Kritik' }, { deger: 2, ad: 'Önemli' }, { deger: 3, ad: 'Standart' }];

export function onRotaKritiklikReddi(
  maddeler: readonly { maddeNo: number; kritiklik: number | null }[], kayitli: readonly { maddeNo: number; kritiklik: number | null }[],
): string | null {
  const eski = new Map(kayitli.map((m) => [m.maddeNo, m.kritiklik]));
  for (const m of maddeler) {
    if (m.kritiklik === null || ON_ROTA_KRITIKLIKLERI.some((k) => k.deger === m.kritiklik)) continue;
    if (eski.get(m.maddeNo) === m.kritiklik) continue;
    return `Madde ${String(m.maddeNo)}: kritiklik 1, 2 ya da 3 olmalı (1 Kritik, 2 Önemli, 3 Standart).`;
  }
  return null;
}

export function onRotaOnayReddi(durum: OnRotaDurumu, operasyonSayisi: number): string | null {
  if (durum !== 'taslak') return 'Yalnız taslak ön rota onaylanır.';
  if (operasyonSayisi === 0) return 'Operasyonu olmayan ön rota onaylanmaz.';
  return null;
}

// Ağaç (3958-5 b): üst parça kendisi ya da kendi altı olamaz (döngü), derinlik sınırı aşılmaz, kök miktar taşımaz.
// ustZinciri: seçilen üstten köke kadar kimlikler (üstün kendisi ilk). id: düzenlenen kayıt, yeni kayıtta null.
// altDerinlik: düzenlenen kaydın altındaki en derin dal (yeni kayıtta 0).
export function agacReddi(g: { id: number | null; ustId: number | null; miktar: number | null; ustZinciri: readonly number[]; altDerinlik: number }): { ileti: string; alan: string } | null {
  if (g.ustId === null) return g.miktar === null ? null : { ileti: 'Kök parçanın miktarı olmaz.', alan: 'miktar' };
  if (g.miktar === null) return { ileti: 'Alt parçanın üst başına miktarı yazılmalı.', alan: 'miktar' };
  if (g.ustZinciri.length === 0) return { ileti: 'Üst parça bulunamadı.', alan: 'ustId' };
  if (g.id !== null && g.ustZinciri.includes(g.id)) return { ileti: 'Parça kendi altına bağlanamaz.', alan: 'ustId' };
  // Kök seviye 0: en derin düğümün seviyesi zincir uzunluğu + alt derinliktir; seviye sayısı bir fazlasıdır.
  if (g.ustZinciri.length + g.altDerinlik + 1 > AZAMI_AGAC_SEVIYESI) return { ileti: `Ağaç en çok ${String(AZAMI_AGAC_SEVIYESI)} seviye olur.`, alan: 'ustId' };
  return null;
}

// Liste ağaç sırasında: her kökün ardından altları (balon, sonra kimlik). Üstü listede olmayan düğüm kök sayılır.
export function agacSirasi<T extends { id: number; ustId: number | null; balonNo: number | null }>(satirlar: readonly T[], kokSirasi: (a: T, b: T) => number): (T & { seviye: number })[] {
  const idler = new Set(satirlar.map((s) => s.id));
  const altlar = new Map<number, T[]>();
  for (const s of satirlar) if (s.ustId !== null && idler.has(s.ustId)) altlar.set(s.ustId, [...(altlar.get(s.ustId) ?? []), s]);
  const altSirasi = (a: T, b: T) => (a.balonNo ?? Number.MAX_SAFE_INTEGER) - (b.balonNo ?? Number.MAX_SAFE_INTEGER) || a.id - b.id;
  const sonuc: (T & { seviye: number })[] = [];
  const gez = (s: T, seviye: number) => {
    sonuc.push({ ...s, seviye });
    for (const a of [...(altlar.get(s.id) ?? [])].sort(altSirasi)) gez(a, seviye + 1);
  };
  for (const k of satirlar.filter((s) => s.ustId === null || !idler.has(s.ustId)).sort(kokSirasi)) gez(k, 0);
  return sonuc;
}

/* ---------------- Rotaya aktarım (3958-6 b) ---------------- */

// Yalnız onaylı, kartı olan, alım olmayan ön rota aktarılır. Alım parçasının rotası olmaz; üstünün girdisidir.
export function aktarimReddi(g: { durum: OnRotaDurumu; malzemeNo: number | null; teminTipi: OnRotaTeminTipi }): string | null {
  if (g.durum === 'aktarildi') return 'Bu ön rota rotaya zaten aktarıldı.';
  if (g.durum !== 'onayli') return 'Yalnız onaylı ön rota aktarılır.';
  if (g.malzemeNo === null) return 'Parça kartı olmayan ön rota aktarılamaz; önce parçayı karta bağlayın.';
  if (g.teminTipi === 'alim') return 'Alım parçasının rotası olmaz; üst parçanın girdisidir.';
  return null;
}

export interface AktarimAdimi {
  opNo: number; operasyonTipiId: number | null; tanim: string | null; istasyonId: number | null; makineIdleri: number[];
  ayarDk: number | null; birimDk: number | null; dis: { islem: string; tur: OnRotaDisTuru } | null;
}

// Ön rota operasyonları rota adımlarına; doğrudan alt parçalardan kartı olanlar bileşen olur (üst başına miktar), kartsız alt
// parça bileşen olamaz ve uyarı olarak döner (aktarımı durdurmaz). Aparat, takım ve ölçüm durumları rotaya taşınmaz.
export function aktarimGirdisi(
  operasyonlar: readonly (Pick<OnRotaOperasyonGirdisi, 'opNo' | 'sinif' | 'operasyonTipiId' | 'tanim' | 'istasyonId' | 'disIslem' | 'disTur'> & { makineIdleri: readonly number[]; ayarDk: string | null; birimDk: string | null })[],
  altlar: readonly { tanim: string; malzemeNo: number | null; miktar: string | null }[],
): { adimlar: AktarimAdimi[]; bilesenler: { malzemeId: number; miktar: number }[]; uyarilar: string[] } {
  const sayi = (x: string | null) => (x === null ? null : Number(x));
  return {
    adimlar: [...operasyonlar].sort((a, b) => a.opNo - b.opNo).map((o) => ({
      opNo: o.opNo, operasyonTipiId: o.operasyonTipiId, tanim: o.tanim, istasyonId: o.sinif === 'dis' ? null : o.istasyonId, makineIdleri: [...o.makineIdleri],
      ayarDk: sayi(o.ayarDk), birimDk: sayi(o.birimDk), dis: o.sinif === 'dis' ? { islem: o.disIslem ?? o.tanim ?? 'Dış operasyon', tur: o.disTur ?? 'diger' } : null,
    })),
    bilesenler: altlar.flatMap((a) => (a.malzemeNo === null || a.miktar === null ? [] : [{ malzemeId: a.malzemeNo, miktar: Number(a.miktar) }])),
    uyarilar: altlar.filter((a) => a.malzemeNo === null).map((a) => `${a.tanim}: parça kartı yok, girdi olarak aktarılmaz.`),
  };
}

/* ---------------- Parça SOP'si (3957) ---------------- */

// Operasyonun SOP kaynağı: kendi talimatı varsa kökenine göre (varsayılan şablondan, başka şablondan ya da elle); yoksa emre operasyon
// tipinin varsayılan şablonu gelir (rota 3249 b), o da yoksa kontrol listesi gitmez.
export function sopKaynagi(
  talimat: { koken: { sablonId: number } | null } | null, varsayilanId: number | null,
): 'varsayilan' | 'baska-sablon' | 'elle' | 'sablon' | 'yok' {
  if (talimat === null) return varsayilanId === null ? 'yok' : 'sablon';
  if (talimat.koken === null) return 'elle';
  return talimat.koken.sablonId === varsayilanId ? 'varsayilan' : 'baska-sablon';
}

/* ---------------- Operasyon kuralları (4406, CAPP K2) ---------------- */

export interface KuralParametresi { kosul: KuralKosulu; esik: number | null; deger: string | null }

const KURAL_DEGER_LISTESI: Partial<Record<KuralKosulu, readonly string[]>> = {
  tip: KURAL_PARCA_TIPLERI, 'delik-ld': KURAL_DELIK_TURLERI, sertifika: ON_ROTA_SERTIFIKALARI,
};

// PRS-K2-1: koşula göre eşik ve değer. Eşiksiz koşulda eşik, değersiz koşulda değer gelirse reddedilir (sessizce atılmaz: kullanıcı
// yanlış koşulu seçmiş olabilir). Veritabanı kısıtı aynı kuralın ikinci savunmasıdır; değer listesi yalnız burada.
export function kuralParametreReddi(k: KuralParametresi): { ileti: string; alan: 'esik' | 'deger' } | null {
  const esikli = ESIKLI_KOSULLAR.includes(k.kosul);
  const degerli = DEGERLI_KOSULLAR.includes(k.kosul);
  if (esikli && k.esik === null) return { ileti: 'Bu koşul eşik ister.', alan: 'esik' };
  if (!esikli && k.esik !== null) return { ileti: 'Bu koşul eşik almaz.', alan: 'esik' };
  if (k.kosul === 'delik-ld' && k.esik !== null && (k.esik < 1 || k.esik > 50)) return { ileti: 'L/D eşiği 1 ile 50 arasında olmalı.', alan: 'esik' };
  if (k.kosul === 'isleme-yonu' && k.esik !== null && (!Number.isInteger(k.esik) || k.esik < KURAL_YON_EN_AZ || k.esik > KURAL_YON_EN_COK)) {
    return { ileti: `Yön sayısı ${String(KURAL_YON_EN_AZ)} ile ${String(KURAL_YON_EN_COK)} arasında tam sayı olmalı.`, alan: 'esik' };
  }
  if (k.kosul === 'serbest-yuzey' && k.esik !== null && k.esik > 100) return { ileti: 'Yüzde en çok 100 olabilir.', alan: 'esik' };
  if (k.kosul === 'cep-derinlik-orani' && k.esik !== null && k.esik > KURAL_CEP_ORANI_EN_COK) {
    return { ileti: `Oran en çok ${String(KURAL_CEP_ORANI_EN_COK)} olabilir.`, alan: 'esik' };
  }
  if (degerli && k.deger === null) return { ileti: 'Bu koşul değer ister.', alan: 'deger' };
  if (!degerli && k.deger !== null) return { ileti: 'Bu koşul değer almaz.', alan: 'deger' };
  if (k.deger === null) return null;
  const liste = KURAL_DEGER_LISTESI[k.kosul];
  if (liste !== undefined && !liste.includes(k.deger)) return { ileti: 'Değer listede yok.', alan: 'deger' };
  if (k.kosul === 'metin' && [...k.deger].length < KURAL_METIN_EN_KISA) {
    return { ileti: `Aranan kelime en az ${String(KURAL_METIN_EN_KISA)} harf olmalı.`, alan: 'deger' };
  }
  return null;
}

// PRS-K2-2: katalogda pasif operasyon tipiyle yeni kural yazılmaz, var olan kural başka pasif tipe taşınmaz. Tipi kullanımdan kalkmış
// kural yalnız pasif yapılarak kaydedilebilir (kapatmanın yolu kapanmasın; tipi değiştirmek de serbesttir, yeni tip aktifse).
export function kuralTipReddi(tipAktif: boolean | null, mevcut: { operasyonTipiId: number } | null, yeni: { operasyonTipiId: number; aktif: boolean }): string | null {
  if (tipAktif === null) return 'Operasyon tipi bulunamadı.';
  if (tipAktif) return null;
  if (mevcut !== null && mevcut.operasyonTipiId === yeni.operasyonTipiId && !yeni.aktif) return null;
  return 'Operasyon tipi kullanımdan kalktı; başka tip seçin ya da kuralı pasif yapın.';
}

// PRS-K2-4: tek kuralın parçaya uyup uymadığı ve okunur nedeni. Şekil verisi yoksa (model yok, analiz yok, tanıma yok) şekil kuralı
// "değerlendirilmedi"dir, "tutmadı" değil. Ölçüsü bilinmeyen delik koşulda atlanır (null 0 sayılmaz). Birden çok delik grubunda tutan kural
// tek sonuç verir; neden en uç değerle yazılır. Metin Türkçe harf ve büyük/küçük farkı gözetmeden aranır.
export interface OneriSekli {
  tip: GeometriTipi | null;
  ozellik: OzellikSayimi | null;
  tanima: GeometriTanimaDurumu | null;
  cep: CepSayimi | null;
  serbestYuzeyYuzde: number | null;
}
export interface OneriMetinleri { hamMalzeme: string | null; sartnameNotu: string | null; notlar: string | null }
export type KuralSonucu = { tur: 'tuttu'; neden: string } | { tur: 'tutmadi' } | { tur: 'degerlendirilmedi'; neden: BakilmamaNedeni };

const sayiMetni = (x: number, basamak = 2): string => x.toLocaleString('tr-TR', { maximumFractionDigits: basamak, useGrouping: false });
const adetli = (adet: number): string => (adet > 1 ? ` (${String(adet)} adet)` : '');
const PARCA_TIPI_ADI: Readonly<Record<GeometriTipi, string>> = { donel: 'dönel', prizmatik: 'prizmatik', plaka: 'plaka' };
const deligin = (d: OzetDeligi): string => (d.gecis === true ? 'Geçiş deliği' : d.gecis === false ? 'Kör delik' : 'Delik');
const METIN_ALANLARI: readonly [keyof OneriMetinleri, string][] = [['hamMalzeme', 'Ham malzemede'], ['sartnameNotu', 'Şartname notunda'], ['notlar', 'Notlarda']];

function enUc<T>(liste: readonly T[], deger: (x: T) => number, buyuk: boolean): T | undefined {
  let en: T | undefined;
  for (const x of liste) if (en === undefined || (buyuk ? deger(x) > deger(en) : deger(x) < deger(en))) en = x;
  return en;
}

const tuttu = (neden: string): KuralSonucu => ({ tur: 'tuttu', neden });
const tutmadi: KuralSonucu = { tur: 'tutmadi' };
const bakilmadi = (neden: BakilmamaNedeni): KuralSonucu => ({ tur: 'degerlendirilmedi', neden });

const toplamAdet = (adet: number, uc: string): string => (adet > 1 ? ` (${String(adet)} adet, ${uc})` : '');
const cepOlcusu = (x: OzetCebi): string => {
  const p = [x.derinlikMm === null ? null : `derinlik ${sayiMetni(x.derinlikMm)}`, x.keskin ? 'köşe keskin' : x.koseRadyusuMm === null ? null : `köşe R${sayiMetni(x.koseRadyusuMm)}`]
    .filter((m) => m !== null);
  return p.length === 0 ? '' : ` ${p.join(', ')}`;
};
// Delik içindeki kanal broş, vargel ya da erozyon işi olabilir: kural tutar ama neden yerini söyler.
const yeri = (x: { delikIcinde: boolean }): string => (x.delikIcinde ? ' (delik içinde)' : '');
function kanalSonucu(ad: string, kanallar: readonly OzetKanali[]): KuralSonucu {
  const d = enUc(kanallar, (x) => x.genislikMm ?? Infinity, false);
  if (d === undefined) return tutmadi;
  return tuttu(`${ad}${yeri(d)}${d.genislikMm === null ? '' : ` ${sayiMetni(d.genislikMm)} mm`}${d.derinlikMm === null ? '' : `, derinlik ${sayiMetni(d.derinlikMm)}`}${toplamAdet(kanallar.length, 'en darı')}`);
}

// Cep, kanal ve yön koşulları (4408): tanıma eski modelde yoksa sonuç "tutmadı" değil, nedeniyle bakılmadı.
function cepKosulu(kosul: 'cep' | 'cep-derinlik-orani' | 'kanal' | 'cevresel-kanal' | 'isleme-yonu', esik: number, sekil: OneriSekli): KuralSonucu {
  const c = sekil.cep;
  if (c === null) return bakilmadi(sekil.tanima === 'okunamadi' ? 'okunamadi' : sekil.tanima === 'guncel' ? 'duz-yuz-yok' : 'yeniden-okunuyor');
  switch (kosul) {
    case 'cep': {
      const d = enUc(c.cepler, (x) => x.derinlikMm ?? -1, true);
      return d === undefined ? tutmadi : tuttu(`Cep${yeri(d)}${cepOlcusu(d)}${toplamAdet(c.cepler.length, 'en derini')}`);
    }
    case 'cep-derinlik-orani': {
      // Köşesi olmayan açık cepte oran aranmaz; ölçüsü okunamayan cep "tutmadı" sayılmaz.
      const oran = (x: OzetCebi): number | null => (x.derinlikMm === null || x.koseRadyusuMm === null || x.koseRadyusuMm <= 0 ? null : x.derinlikMm / x.koseRadyusuMm);
      const keskin = c.cepler.find((x) => x.keskin);
      if (keskin !== undefined) return tuttu(`Cep${yeri(keskin)}${keskin.derinlikMm === null ? '' : `: derinlik ${sayiMetni(keskin.derinlikMm)}`}, köşe keskin`);
      const d = enUc(c.cepler.filter((x) => (oran(x) ?? 0) >= esik), (x) => oran(x) ?? 0, true);
      if (d !== undefined) return tuttu(`Cep${yeri(d)}${cepOlcusu(d)}: oran ${sayiMetni(oran(d) ?? 0, 1)} ≥ ${sayiMetni(esik, 1)}`);
      return c.cepler.some((x) => oran(x) === null && (x.kapali || x.koseRadyusuMm !== null)) ? bakilmadi('olcu') : tutmadi;
    }
    case 'kanal': return kanalSonucu('Kanal', c.kanallar);
    case 'cevresel-kanal': return sekil.tip === 'donel' ? kanalSonucu('Çevresel kanal', c.cevreselKanallar) : tutmadi;
    case 'isleme-yonu': return c.islemeYonu >= esik ? tuttu(`${String(c.islemeYonu)} işleme yönü (delik, cep, kanal) ≥ ${sayiMetni(esik)}`) : tutmadi;
  }
}

export function kuralEslesmesi(
  k: { kosul: KuralKosulu; esik: number | null; deger: string | null }, sekil: OneriSekli, metinler: OneriMetinleri, sertifikalar: readonly string[],
): KuralSonucu {
  if (k.kosul === 'metin') {
    const aranan = parcaAnahtari(k.deger ?? '');
    if (aranan === '') return tutmadi;
    const alan = METIN_ALANLARI.find(([a]) => parcaAnahtari(metinler[a] ?? '').includes(aranan));
    return alan === undefined ? tutmadi : tuttu(`${alan[1]} "${k.deger ?? ''}"`);
  }
  if (k.kosul === 'sertifika') {
    const s = k.deger as OnRotaSertifikasi | null;
    return s !== null && sertifikalar.includes(s) ? tuttu(`Sertifika gereksinimi: ${ON_ROTA_SERTIFIKA_ADLARI[s] ?? s}`) : tutmadi;
  }
  if (k.kosul === 'tip') {
    if (sekil.tip === null) return bakilmadi('sekil');
    return sekil.tip === k.deger ? tuttu(`Parça tipi ${PARCA_TIPI_ADI[sekil.tip]}`) : tutmadi;
  }
  const o = sekil.ozellik;
  if (o === null) return bakilmadi('sekil');
  const esik = k.esik ?? 0;
  switch (k.kosul) {
    case 'delik-ld': {
      const uyan = o.delikler.filter((d) => d.ldOrani !== null && d.ldOrani >= esik
        && (k.deger === 'hepsi' || (k.deger === 'kor' && d.gecis === false) || (k.deger === 'gecis' && d.gecis === true)));
      const d = enUc(uyan, (x) => x.ldOrani ?? 0, true);
      if (d === undefined) return tutmadi;
      const olcu = d.capMm === null ? '' : ` Ø${sayiMetni(d.capMm)}${d.derinlikMm === null ? '' : `, derinlik ${sayiMetni(d.derinlikMm)}`}`;
      return tuttu(`${deligin(d)}${olcu}: L/D ${sayiMetni(d.ldOrani ?? 0, 1)} ≥ ${sayiMetni(esik, 1)}${adetli(d.adet)}`);
    }
    case 'delik-cap-alti':
    case 'delik-cap-ustu': {
      const alti = k.kosul === 'delik-cap-alti';
      const uyan = o.delikler.filter((d) => d.capMm !== null && (alti ? d.capMm <= esik : d.capMm >= esik));
      const d = enUc(uyan, (x) => x.capMm ?? 0, !alti);
      return d === undefined ? tutmadi : tuttu(`Delik Ø${sayiMetni(d.capMm ?? 0)} ${alti ? '≤' : '≥'} ${sayiMetni(esik)} mm${adetli(d.adet)}`);
    }
    case 'dis-adayi': {
      const uyan = o.delikler.filter((d) => d.disAdayi !== null);
      const adet = uyan.reduce((t, d) => t + d.adet, 0);
      return uyan.length === 0 ? tutmadi : tuttu(`Diş adayı delik: ${[...new Set(uyan.map((d) => d.disAdayi))].join(', ')}${adetli(adet)}`);
    }
    case 'ic-radyus-alti':
      return o.icRadyusEnKucukMm !== null && o.icRadyusEnKucukMm <= esik
        ? tuttu(`İç köşe radyüsü R${sayiMetni(o.icRadyusEnKucukMm)} ≤ ${sayiMetni(esik)} mm`) : tutmadi;
    case 'pah':
      return o.pahSayisi > 0 ? tuttu(`${String(o.pahSayisi)} pah`) : tutmadi;
    case 'havsa':
      return o.havsaSayisi > 0 ? tuttu(`${String(o.havsaSayisi)} havşa ya da kademe`) : tutmadi;
    case 'serbest-yuzey': {
      // Şekil okunduysa pay yalnız IGES'te bilinmez.
      const y = sekil.serbestYuzeyYuzde;
      if (y === null) return bakilmadi('iges');
      return y >= esik ? tuttu(`Serbest yüzey %${sayiMetni(y, 1)} ≥ %${sayiMetni(esik, 1)}`) : tutmadi;
    }
    case 'cep':
    case 'cep-derinlik-orani':
    case 'kanal':
    case 'cevresel-kanal':
    case 'isleme-yonu':
      return cepKosulu(k.kosul, esik, sekil);
  }
}

/* ---------------- Süre önerisi (4407, CAPP K3) ---------------- */

// Benzer parçanın yürürlükteki rotasındaki adım: tipi, dışarıda mı ve ölçüm ortancaları (son 5 ölçüm; rota disari).
export interface SureAdayAdimi {
  opNo: number; operasyonTipiId: number; disarida: boolean;
  islemDk: number | null; islemAdedi: number; hazirlikDk: number | null; hazirlikAdedi: number;
}
export interface SureAdayi { malzeme: { id: number; kod: string; ad: string | null }; benzerlik: number; adimlar: readonly SureAdayAdimi[] }

// 2564 a ile aynı eşik: ortanca bundan az ölçüme dayanıyorsa ekran uyarır.
export const SURE_AZ_OLCUM = 3;

// PRS-K3-2: ortanca rota olcumOzeti ile aynı tanım (çift sayıda ortadaki ikisinin ortalaması); iki haneye yuvarlanır, 0,00 olursa null
// (ön rota sütunu sıfırdan büyük ister; sıfır süre uydurulmaz).
export function sureOrtancasi(x: readonly number[]): number | null {
  if (x.length === 0) return null;
  const s = [...x].sort((a, b) => a - b);
  const o = Math.floor(s.length / 2);
  const m = s.length % 2 === 1 ? s[o]! : (s[o - 1]! + s[o]!) / 2;
  const r = Math.round(m * 100) / 100;
  return r > 0 ? r : null;
}

type SureKaynagi = SureOnerisiSatiri['birim'] extends infer D ? D extends { kaynaklar: (infer K)[] } ? K : never : never;
function sureDegeri(kaynaklar: SureKaynagi[]): SureOnerisiSatiri['birim'] {
  const dk = sureOrtancasi(kaynaklar.map((k) => k.olcumDk));
  if (dk === null) return null;
  const olcumAdedi = kaynaklar.reduce((t, k) => t + k.olcumAdedi, 0);
  return { dk, olcumAdedi, azOlcum: olcumAdedi < SURE_AZ_OLCUM, kaynaklar };
}

// PRS-K3-1, 3: ön rotanın iç operasyon tipleri (form sırasıyla) adayların rotasındaki aynı tip adımla sırayla eşleşir (k'ıncı Freze, adayın
// k'ıncı Freze adımı); adayda o sırada adım yoksa aday o satıra katkı vermez. Dışarıdaki (fason, dış kontrol) adım eşleşmez.
// PRS-K3-2: birim işlem, ayar hazırlık ölçümlerinden; neden yalnız ikisi de boşken: eşleşen adım yok "operasyon-yok", var ama ölçüm yok "olcum-yok".
export function sureOnerileriEsle(tipler: readonly number[], adaylar: readonly SureAdayi[]): SureOnerisiSatiri[] {
  const sirali = adaylar.map((a) => {
    const m = new Map<number, SureAdayAdimi[]>();
    for (const x of a.adimlar) if (!x.disarida) m.set(x.operasyonTipiId, [...(m.get(x.operasyonTipiId) ?? []), x]);
    return { a, m };
  });
  const sayac = new Map<number, number>();
  return tipler.map((t, sira) => {
    const k = sayac.get(t) ?? 0;
    sayac.set(t, k + 1);
    const eslesen = sirali.flatMap(({ a, m }) => { const x = m.get(t)?.[k]; return x === undefined ? [] : [{ a, x }]; });
    const kaynak = (dk: number | null, n: number, a: SureAdayi, x: SureAdayAdimi): SureKaynagi[] =>
      (dk === null ? [] : [{ malzeme: a.malzeme, benzerlik: a.benzerlik, opNo: x.opNo, olcumDk: dk, olcumAdedi: n }]);
    const birim = sureDegeri(eslesen.flatMap(({ a, x }) => kaynak(x.islemDk, x.islemAdedi, a, x)));
    const ayar = sureDegeri(eslesen.flatMap(({ a, x }) => kaynak(x.hazirlikDk, x.hazirlikAdedi, a, x)));
    const neden = birim !== null || ayar !== null ? null : eslesen.length === 0 ? 'operasyon-yok' as const : 'olcum-yok' as const;
    return { sira, operasyonTipiId: t, ayar, birim, neden };
  });
}

// PRS-K5-1 (4409): kesici uçta çap parçanındır, aralık yazılmaz; ötekilerde iki uç da gerekir ve uçlar aralığa dahildir.
export function kesmeKapsamReddi(
  g: { takimSinifi: KesmeTakimSinifi; capAlt: number | null; capUst: number | null },
): { ileti: string; alan: 'capAlt' | 'capUst' } | null {
  if (!capliSinif(g.takimSinifi)) {
    if (g.capAlt === null && g.capUst === null) return null;
    return { ileti: 'Kesici uçta çap aralığı yazılmaz; çap parçanındır.', alan: g.capAlt === null ? 'capUst' : 'capAlt' };
  }
  if (g.capAlt === null) return { ileti: 'En küçük çapı girin.', alan: 'capAlt' };
  if (g.capUst === null) return { ileti: 'En büyük çapı girin.', alan: 'capUst' };
  return g.capAlt > g.capUst ? { ileti: 'En büyük çap, en küçük çaptan küçük olamaz.', alan: 'capUst' } : null;
}

// Aralığın uçları dahildir (PRS-K5-1): 5-10 ile 10-12 on milimetrede çakışır. Kesici uçta aralık yoktur, aynı kapsam tek başına çakışmadır.
export type KesmeAraligi = {
  malzemeGrubu: KesmeMalzemeGrubu; takimSinifi: KesmeTakimSinifi; takimMalzemesi: string; isleme: string; capAlt: number | null; capUst: number | null;
};
export function cakisanKesmeSatiri<S extends KesmeAraligi & { id: number; aktif: boolean }>(g: KesmeAraligi, kendiId: number | null, satirlar: readonly S[]): S | null {
  // Denetimden önce açılmış kesişen satırda hız düzeltilebilsin: aktif satırın kapsamı ve aralığı değişmiyorsa yeni kesişme doğmaz.
  const kendi = satirlar.find((s) => s.id === kendiId);
  if (kendi?.aktif === true && (['malzemeGrubu', 'takimSinifi', 'takimMalzemesi', 'isleme', 'capAlt', 'capUst'] as const).every((a) => kendi[a] === g[a])) return null;
  return satirlar.find((s) => s.aktif && s.id !== kendiId && s.malzemeGrubu === g.malzemeGrubu && s.takimSinifi === g.takimSinifi
    && s.takimMalzemesi === g.takimMalzemesi && s.isleme === g.isleme
    && (g.capAlt === null || g.capUst === null || s.capAlt === null || s.capUst === null || (g.capAlt <= s.capUst && s.capAlt <= g.capUst))) ?? null;
}

export interface OnerilecekTakim {
  kod: string; ad: string; sinif: 'matkap' | 'freze'; capMm: number; kesiciSayisi: number | null; malzemeGruplari: readonly string[]; yenidenBilenir: boolean;
  // Raftan alınıp kullanılabilecek adet.
  raf: number;
}

// Çaplar mikron tam sayıyla karşılaştırılır: ondalık farkta 8,05 - 8 payın dışına düşer.
const mikron = (mm: number): number => Math.round(mm * 1000);
const MATKAP_PAYI_MIKRON = 50;
export const AZAMI_FREZE_ONERISI = 10;

export type KesmeKapsami = Pick<OnerilenKesme, 'takimMalzemesi' | 'isleme' | 'vc' | 'ilerleme' | 'kaynak'>
  & { malzemeGrubu: KesmeMalzemeGrubu; takimSinifi: KesmeTakimSinifi; capAlt: number | null; capUst: number | null };

// PRS-K5-4, 5: aralığı tutan bütün satırlar döner, sistem seçmez. Devir ve ilerleme hızı hesaptır; frezede kesici sayısı yoksa ilerleme hızı null.
export function takimKesmeDegerleri(
  t: Pick<OnerilecekTakim, 'sinif' | 'capMm' | 'kesiciSayisi'>, grup: KesmeMalzemeGrubu, satirlar: readonly KesmeKapsami[],
): OnerilenKesme[] {
  const cap = mikron(t.capMm);
  return satirlar.flatMap((s) => {
    if (s.malzemeGrubu !== grup || s.takimSinifi !== t.sinif || s.capAlt === null || s.capUst === null) return [];
    if (cap < mikron(s.capAlt) || cap > mikron(s.capUst)) return [];
    const devir = (1000 * s.vc) / (Math.PI * t.capMm);
    const agiz = t.sinif === 'freze' ? t.kesiciSayisi : 1;
    return [{
      takimMalzemesi: s.takimMalzemesi, isleme: s.isleme, vc: s.vc, ilerleme: s.ilerleme, kaynak: s.kaynak,
      devir: Math.round(devir), ilerlemeHizi: agiz === null ? null : Math.round(devir * s.ilerleme * agiz),
    }];
  });
}

// PRS-K5-2, 3: delik grubu matkap, en küçük iç köşe freze ister. Rafta olan önce; matkapta en az farklı, frezede en büyük çap üstte.
export function takimGereksinimleri(
  oz: Pick<OzellikSayimi, 'delikler' | 'icRadyusEnKucukMm'>, takimlar: readonly OnerilecekTakim[], grup: KesmeMalzemeGrubu | null, kesme: readonly KesmeKapsami[],
): TakimGereksinimi[] {
  const uygun = takimlar.filter((t) => grup === null || t.malzemeGruplari.length === 0 || t.malzemeGruplari.includes(grup));
  const rafSirasi = (a: OnerilecekTakim, b: OnerilecekTakim) => Number(b.raf > 0) - Number(a.raf > 0);
  const oneri = (t: OnerilecekTakim, farkMm: number | null): TakimOnerisi => ({
    kod: t.kod, ad: t.ad, capMm: t.capMm, farkMm, raf: t.raf, grupYazili: t.malzemeGruplari.length > 0, bilenmisOlabilir: t.yenidenBilenir,
    kesme: grup === null ? [] : takimKesmeDegerleri(t, grup, kesme),
  });
  const matkap = oz.delikler.map((d): TakimGereksinimi => {
    const fark = (t: OnerilecekTakim) => (d.capMm === null ? Infinity : mikron(t.capMm) - mikron(d.capMm));
    const tutan = uygun.filter((t) => t.sinif === 'matkap' && Math.abs(fark(t)) <= MATKAP_PAYI_MIKRON)
      .sort((a, b) => rafSirasi(a, b) || Math.abs(fark(a)) - Math.abs(fark(b)) || a.kod.localeCompare(b.kod, 'tr'));
    return {
      tur: 'matkap', capMm: d.capMm, derinlikMm: d.derinlikMm, gecis: d.gecis, ldOrani: d.ldOrani, disAdayi: d.disAdayi, adet: d.adet,
      takimlar: tutan.map((t) => oneri(t, fark(t) / 1000)), gosterilmeyen: 0,
    };
  });
  const r = oz.icRadyusEnKucukMm;
  if (r === null) return matkap;
  const freze = uygun.filter((t) => t.sinif === 'freze' && mikron(t.capMm) <= mikron(2 * r))
    .sort((a, b) => rafSirasi(a, b) || b.capMm - a.capMm || a.kod.localeCompare(b.kod, 'tr'));
  return [...matkap, {
    tur: 'freze', radyusMm: r, takimlar: freze.slice(0, AZAMI_FREZE_ONERISI).map((t) => oneri(t, null)), gosterilmeyen: Math.max(0, freze.length - AZAMI_FREZE_ONERISI),
  }];
}
