import { AZAMI_DAGITIM_PARTISI, type EmirTuru } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { KapanistaKalmaNedeni, SiparisAcilisiAtlamasi } from '#paylasilan/sozlesme/siparis-acilisi.ts';
import { PROJE_KODU_BICIMI, PROJE_KODU_EN_COK } from '#paylasilan/sozlesme/projeler.ts';

// 3272: sipariş onayında proje ve emirlerin kendiliğinden açılması. Saf kurallar; okuma ve yazma siparis-acilisi.ts'tedir.

// UE-SA-01: proje numarası sipariş numarasından türetilir; proje kodunda yalnız A-Z, rakam, nokta, alt çizgi ve tire olur (PRJ-01), öteki
// karakterler alt çizgi olur. Numara kullanılıyorsa sonuna _2, _3 eklenir; uzunluk sınırı ekle birlikte korunur.
export function projeKoduOnerisi(siparisNo: string, kullaniliyor: (kod: string) => boolean): string {
  const kok = siparisNo.toLocaleUpperCase('tr').replaceAll('İ', 'I').replace(/[^A-Z0-9._-]/g, '_').slice(0, PROJE_KODU_EN_COK) || 'SIPARIS';
  if (!kullaniliyor(kok)) return kok;
  for (let n = 2; ; n++) {
    const ek = `_${n}`;
    const aday = `${kok.slice(0, PROJE_KODU_EN_COK - ek.length)}${ek}`;
    if (!kullaniliyor(aday)) return aday;
  }
}

export const projeKoduGecerliMi = (kod: string): boolean => PROJE_KODU_BICIMI.test(kod);

// UE-SA-02: her kalem partisi bir emirdir (3244 b); partisiz kalem tek seri partidir. Üretilmeyen malzemenin (ticari mal, hammadde)
// ve tam sayı olmayan adedin emri açılmaz: adet uydurulmaz, yuvarlanmaz.
export interface AcilisKalemi {
  id: number; sira: number; malzemeNo: number; miktar: string; termin: string | null;
  partiler: readonly { id: number; emirTuru: EmirTuru; adet: string; rotaId?: number | null | undefined }[];
  // 3429-3 F: "uret" dışındaki kalem emir açmaz (stoktan ya da satın alınarak karşılanır); verilmezse "uret".
  karsilama?: 'uret' | 'stok' | 'satin-al' | undefined;
  // 4323 a: kalemin teslim takvimi (sırasıyla); boşsa kalem tek terminlidir.
  teslimTakvimi?: readonly AcilisTakvimSatiri[] | undefined;
}
export interface AcilisTakvimSatiri { id: number; adet: string; termin: string }
export interface AcilisPartisi {
  kalemId: number; kalemSira: number; partiId: number | null; malzemeNo: number; emirTuru: EmirTuru; adet: number | null; teslim: string | null;
  // 3296-3 a: partide elle seçilen rota; boşsa türün rotası.
  rotaId: number | null;
  atlama: SiparisAcilisiAtlamasi | null;
  // 4323 a: partisiz kalemin teslim takvimi; emir onayda bu satırlarla partilere dağıtılır (takvimDagitimi). Partili eski kalemde boş.
  takvim: readonly AcilisTakvimSatiri[];
}
const tamSayi = (m: string): number | null => {
  const n = Number(m);
  return Number.isInteger(n) && n >= 1 && n <= 1_000_000 ? n : null;
};
export function acilacakPartiler(kalemler: readonly AcilisKalemi[], siparisTermini: string | null, uretilir: (malzemeNo: number) => boolean): AcilisPartisi[] {
  return [...kalemler].sort((a, b) => a.sira - b.sira).flatMap((k) => {
    const partiler = k.partiler.length === 0 ? [{ id: null, emirTuru: 'seri' as EmirTuru, adet: k.miktar, rotaId: null }] : k.partiler;
    return partiler.map((p) => {
      const adet = tamSayi(p.adet);
      const atlama: SiparisAcilisiAtlamasi | null = k.karsilama === 'stok' ? 'stoktan' : k.karsilama === 'satin-al' ? 'satin-alinir'
        : !uretilir(k.malzemeNo) ? 'uretilmez' : adet === null ? 'tam-sayi-degil' : null;
      return {
        kalemId: k.id, kalemSira: k.sira, partiId: p.id, malzemeNo: k.malzemeNo, emirTuru: p.emirTuru, adet, teslim: k.termin ?? siparisTermini,
        rotaId: p.rotaId ?? null, atlama, takvim: k.partiler.length === 0 ? k.teslimTakvimi ?? [] : [],
      };
    });
  });
}

// UE-SA-08 (4323 a): partisiz kalemin iki ya da daha çok satırlı teslim takvimi onayda açılan tek emri satır kadar partiye dağıtır; her
// parti satırın adedi ve terminidir, satıra bağlıdır. Tek satır ya da boş takvim dağıtılmaz (bugünkü tek emir). Tam sayı olmayan adet ve
// dağıtım sınırını aşan satır sayısı dağıtılamaz: onay geçer, emir dağıtılmadan kalır ve uyarı döner (yarım dağıtım yok).
export interface TakvimPartisi { takvimId: number; adet: number; termin: string }
export const TAKVIM_ADET_TAM_DEGIL = 'teslim takviminde tam sayı olmayan adet var';
export const TAKVIM_COK_SATIR = `teslim takviminde ${String(AZAMI_DAGITIM_PARTISI)} satırdan çok satır var`;
export const TAKVIM_ROTA_BEKLIYOR = 'emir rota bekliyor';
// Dağıtılan partilerden biri ayrı emir olarak açıldıysa (rota farkı) satırlar partilerle eşlenemez; dağıtım bütünüyle geri alınır.
export const TAKVIM_DAGITIMI_TUTMADI = 'takvim partileri emrin kendi partisi olarak açılamadı';
export function takvimDagitimi(takvim: readonly AcilisTakvimSatiri[]): { partiler: TakvimPartisi[] } | { ihlal: string } | null {
  if (takvim.length < 2) return null;
  if (takvim.length > AZAMI_DAGITIM_PARTISI) return { ihlal: TAKVIM_COK_SATIR };
  const partiler: TakvimPartisi[] = [];
  for (const t of takvim) {
    const adet = tamSayi(t.adet);
    if (adet === null) return { ihlal: TAKVIM_ADET_TAM_DEGIL };
    partiler.push({ takvimId: t.id, adet, termin: t.termin });
  }
  return { partiler };
}
// 4371 madde 1 (kullanıcı kararı 10.12): takvimi 2+ satırlı kalemin emri partilere dağıtılmadıysa (satıra bağlı değil, açık alt partisi
// yok) tek parça, en geç terminle kalır; ilk teslim satırı (en erken termin, eşitse önce girilen) işaretlenir. Dağıtım yapılınca, emir
// iptal ya da bitmişse, telafi ve rework emrinde (kalemin teslimini taşımaz; Risk 4371 D1 notu) işaret yoktur. Okunurken hesaplanır;
// kayıt tutulmaz.
export interface TakvimliEmir { durum: string; emirTuru: string; siparisTakvimId: number | null; altVar: boolean }
export interface DagitilmamisTakvim { ilkTermin: string; ilkAdet: number; satirSayisi: number }
export function dagitilmamisTakvim(e: TakvimliEmir, takvim: readonly AcilisTakvimSatiri[]): DagitilmamisTakvim | null {
  if (takvim.length < 2 || e.siparisTakvimId !== null || e.altVar || e.durum === 'iptal' || e.durum === 'bitti' || e.emirTuru === 'telafi' || e.emirTuru === 'rework') return null;
  const ilk = [...takvim].sort((a, b) => a.termin.localeCompare(b.termin) || a.id - b.id)[0]!;
  return { ilkTermin: ilk.termin, ilkAdet: Number(ilk.adet), satirSayisi: takvim.length };
}
// 5666: alt parçalarını da üreten emir elle bölünmez (1476); ona Bölme'yi göstermek çıkmaz yoldur, sonucu yazılır.
// Rota bekleyen emir rotası gelince kendiliğinden dolar ve dağıtılır.
export const takvimDagitimUyarisi = (kalemSira: number, neden: string, cokKatmanli = false): string => (neden === TAKVIM_ROTA_BEKLIYOR
  ? `Kalem ${String(kalemSira)}: emir rota bekliyor; teslim takvimi partileri rota yürürlüğe girince açılır.`
  : `Kalem ${String(kalemSira)}: teslim takvimi partileri açılamadı (${neden.replace(/[.\s]+$/u, '')}); ${
    cokKatmanli ? 'emir tek parça kaldı, plan son teslime bakar' : "emri Bölme'den dağıtın"}.`);

// 5666: alt parçanın emre girmemesi ya da stokta yetmemesi açılışı durdurmaz, uyarıdır.
export const altParcaEklenemedi = (kalemSira: number, kod: string, neden: string): string =>
  `Kalem ${String(kalemSira)}: ${kod} alt parçası emre eklenemedi: ${neden.replace(/[.\s]+$/u, '')}.`;
export const altParcalarEklenemedi = (kalemSira: number, neden: string): string =>
  `Kalem ${String(kalemSira)}: alt parçalar emre eklenemedi: ${neden.replace(/[.\s]+$/u, '')}.`;
export const stokYetmiyor = (kalemSira: number, kod: string, eksik: number): string =>
  `Kalem ${String(kalemSira)}: ${kod} stoktan karşılanacak, ${String(eksik).replace('.', ',')} adet eksik.`;

// UE-SA-03 (3272-3 a): kendiliğinden açılmış emir işi başlamadıkça siparişi kilitlemez. Ölçüt durum değil emrin üstündeki iştir
// (Atölye): taslak, arşivlenmemiş, satın alma siparişi ya da stok hareketi bağlanmamış emir dokunulmamıştır (talep kilitlemez). Satın alma ya da stok
// bağı olan emir bugünkü gibi kilitler (Risk K4). 4282: açık alt emri (partisi ya da kolu) olan emir bölünmüştür, dokunulmuştur: sipariş
// yalnız kök emre dokunur, kök iptal edilseydi partileri sahipsiz açık kalırdı (dağıtılmış emirde üretim partilerdedir).
// 5818: müşteriden dönenin yerine açılan emir de siparişten açılmıştır.
export interface DokunmaBilgisi { acilisKaynagi: 'siparis_onayi' | null; iadeSiparisSatiriId?: number | null; durum: string; arsiv: boolean; tedarikVar: boolean; stokVar: boolean; altVar: boolean }
export const siparistenAcilmisMi = (e: Pick<DokunmaBilgisi, 'acilisKaynagi' | 'iadeSiparisSatiriId'>): boolean => e.acilisKaynagi === 'siparis_onayi' || e.iadeSiparisSatiriId != null;
export const dokunulmamisMi = (e: DokunmaBilgisi): boolean =>
  siparistenAcilmisMi(e) && e.durum === 'taslak' && !e.arsiv && !e.tedarikVar && !e.stokVar && !e.altVar;

// 5819: sipariş kapanırken emrin hâlâ açık olup olmadığı ve taslak emrin neden iptal olmayıp kaldığı. Planlı ve başlamışın durumu yeter.
export const kapanistaAcikMi = (e: { durum: string; arsiv: boolean }): boolean => !e.arsiv && e.durum !== 'bitti' && e.durum !== 'iptal';
export function taslakKalmaNedeni(e: DokunmaBilgisi & { istasyonVar: boolean }): KapanistaKalmaNedeni | null {
  if (e.durum !== 'taslak') return null;
  return e.altVar ? 'parti' : e.stokVar ? 'malzeme' : e.istasyonVar ? 'istasyon' : e.tedarikVar ? 'tedarik' : 'ayri';
}

// UE-SA-04 (3272-2 a): rota bekleyen emrin adımı yoktur; planlanmaz, rota yürürlüğe girince dolar.
export const ROTA_BEKLIYOR_PLANLANMAZ = 'Bu emir rota bekliyor; adımı olmadan plana alınmaz. Rota yürürlüğe girince emre uygulanır.';
export const rotaBekliyorIhlali = (rotaBekliyor: boolean): string | null => (rotaBekliyor ? ROTA_BEKLIYOR_PLANLANMAZ : null);

// UE-SA-05 (3272-3 a): yeniden onayda siparişten çözülmüş dokunulmamış emirler eksik partilere yeniden bağlanır: aynı malzeme ve emir
// türü; önce adedi de aynı olanlar (talebi ve ayrılanı o adede göredir), kalanlar açılış sırasıyla. Eşi kalmayan çözülmüş emir iptal olur, eşi olmayan parti yeni emir açar.
export interface CozulmusEmir { id: number; malzemeNo: number; emirTuru: EmirTuru; adet: number }
export function yenidenEsle<P extends { malzemeNo: number; emirTuru: EmirTuru; adet: number }>(
  eksikler: readonly P[], cozulmusler: readonly CozulmusEmir[],
): { bagla: { parti: P; emirId: number }[]; ac: P[]; iptal: number[] } {
  const bos = [...cozulmusler].sort((a, b) => a.id - b.id);
  const esi = new Map<P, number>();
  for (const adetli of [true, false]) {
    for (const p of eksikler) {
      if (esi.has(p)) continue;
      const i = bos.findIndex((e) => e.malzemeNo === p.malzemeNo && e.emirTuru === p.emirTuru && (!adetli || e.adet === p.adet));
      if (i < 0) continue;
      esi.set(p, bos[i]!.id);
      bos.splice(i, 1);
    }
  }
  return {
    bagla: eksikler.flatMap((p) => { const emirId = esi.get(p); return emirId === undefined ? [] : [{ parti: p, emirId }]; }),
    ac: eksikler.filter((p) => !esi.has(p)), iptal: bos.map((e) => e.id),
  };
}

export const essizKalanUyarisi = (emirNo: string): string =>
  `${emirNo} siparişte karşılıksız kaldı; satın alması, stok hareketi ya da partisi olduğu için iptal edilmedi. Gerekmiyorsa emri kendiniz iptal edin.`;

export const MALZEMESI_VERILMIS = 'Malzemesi verilmiş; ayrılanı ve miktarı denetleyin.';
export const bolunmusAdetUyarisi = (adet: number, istenen: number): string =>
  `Beklerken partilere bölünmüş; adedi ${String(adet)} kaldı, kalem ${String(istenen)} istiyor. Emri elle düzeltin.`;

// "Rework" türünde yeni emir açılmaz; bu çeşitte kayıtlı eski siparişin onayı bu yüzden durmaz, partisi emirsiz geçer.
export const reworkPartisiUyarisi = (kalemSira: number, adet: number): string =>
  `Kalem ${String(kalemSira)}: ${String(adet)} adet Rework partisi için emir açılmadı.`;

// UE-SA-06 (3272-1 b): onaylayanda proje ve emir açma işlemi yoksa onay reddedilir; ileti eksik işlemi söyler.
export const ACMA_ISLEMLERI = { proje: 'projeler.yaz', emir: ['uretim-emirleri.emir-ac', 'rota.emre-kopyala'] } as const;
export function eksikAcmaIslemleri(varMi: (islem: string) => boolean): string[] {
  return [
    ...(varMi(ACMA_ISLEMLERI.proje) ? [] : [ACMA_ISLEMLERI.proje]),
    ...(ACMA_ISLEMLERI.emir.some(varMi) ? [] : [ACMA_ISLEMLERI.emir[0]]),
  ];
}
export const yetkiEksikIletisi = (eksik: readonly string[]): string =>
  `Sipariş onaylanınca proje ve üretim emri açılır; bunun için şu yetkiler gerekir: ${eksik.join(', ')}. Yetkili biri onaylamalı.`;
export const PROJE_KODU_GECERSIZ = 'Proje numarasında yalnız harf (A-Z), rakam, nokta, alt çizgi ve tire olabilir; en çok 24 karakter.';
export const PROJE_KODU_KULLANILIYOR = 'Bu proje numarası kullanılıyor; başka bir numara yazın.';

// 4323 D3b: Bölme penceresinin varsayılanı onaydaki dağıtımla aynıdır (takvimDagitimi); satırlardan biri açık emre bağlıysa (dağıtılmış ya da
// elle bağlanmış) varsayılan yoktur, kullanıcı partileri kendisi girer.
export function takvimVarsayilani(takvim: readonly AcilisTakvimSatiri[], bagli: ReadonlySet<number>): TakvimPartisi[] {
  const d = takvimDagitimi(takvim);
  return d === null || 'ihlal' in d || takvim.some((t) => bagli.has(t.id)) ? [] : d.partiler;
}

// 4323 D3b: takvim satırına bağlanacak parti emrin sipariş kaleminin satırına, satırın adediyle bağlanır; satır bir partiye bir kez ve açık
// emre bağlı değilse. Parti teslimi verilmezse satırın terminidir.
export const TAKVIM_SATIRI_YABANCI = 'Teslim satırı bu emrin sipariş kaleminin değil; Bölme penceresini yeniden açın.';
export const TAKVIM_SATIRI_BAGLI = 'Bu teslim satırına açık bir emir bağlı; satırı seçmeden dağıtın.';
export const TAKVIM_SATIRI_IKI_KEZ = 'Aynı teslim satırı iki partiye bağlanamaz.';
export const takvimAdediFarkli = (parti: number): string => `Parti ${String(parti)} adedi teslim satırının adedinden farklı; satır bağını kaldırın ya da adedi satıra eşitleyin.`;
export function takvimBagiIhlali(
  partiler: readonly { adet: number; takvimId?: number | undefined }[], satirlar: ReadonlyMap<number, { adet: string }>, bagli: ReadonlySet<number>,
): string | null {
  const gorulen = new Set<number>();
  for (const [i, p] of partiler.entries()) {
    if (p.takvimId === undefined) continue;
    const t = satirlar.get(p.takvimId);
    if (t === undefined) return TAKVIM_SATIRI_YABANCI;
    if (bagli.has(p.takvimId)) return TAKVIM_SATIRI_BAGLI;
    if (gorulen.has(p.takvimId)) return TAKVIM_SATIRI_IKI_KEZ;
    gorulen.add(p.takvimId);
    if (Number(t.adet) !== p.adet) return takvimAdediFarkli(i + 1);
  }
  return null;
}
