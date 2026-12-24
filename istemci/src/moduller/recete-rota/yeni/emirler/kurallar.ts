import type { DurumEmirleri, DurumRotaAdimi, MalzemeIhtiyaciSatiri } from '#paylasilan/sozlesme/recete-rota.ts';
import type { PlanOnTalep } from '#paylasilan/sozlesme/satin-alma.ts';
import { EMIR_DURUMU, emirDurumuGosterimi, type DurumGosterimi } from '#paylasilan/sozlesme/emir-durumu.ts';
import type { EmirDurumu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { EMIR_TURU_ADLARI } from '#paylasilan/sozlesme/emir-turleri.ts';
import type { DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';
import type { PlanCanliOzeti } from '#paylasilan/sozlesme/plan.ts';
import type { PatlatmaOnizlemeCevabi, UrunRevizyonlariCevabi } from '#paylasilan/sozlesme/rota.ts';
import type { SahipsizStatuluCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { StokOkumasi } from '../../kopru.ts';
import { sayi } from '../bicim.ts';
import type { EkranYerlesimi } from '../veri.ts';

// R3 saf hesapları (Üretim emirleri ve Stok). Ekran yalnız gösterir: kural, yetki ve sürüm sahibin ucundadır. Bugünkü çerçevenin ikinci
// plan motoru (`planRun`) taşınmaz (215 a): emir tarihleri plan motorunun yerleşiminden okunur, malzeme ihtiyacı burada ağaçtan çıkarılır.
export type Emir = DurumEmirleri['orders'][number];
type Durum = Pick<DurumCevabi, 'items' | 'routes' | 'routeRevs' | 'opdefs' | 'stations' | 'emirler'>;
type Malzeme = NonNullable<DurumCevabi['items']>[number];

const EPS = 1e-9;
const yuvarla6 = (x: number): number => Math.round(x * 1e6) / 1e6;

export const ONCELIK_ADI: Readonly<Record<number, string>> = { 1: 'Acil', 2: 'Yüksek', 3: 'Normal', 4: 'Düşük' };
// Durum adı ve tonu üretim emrinin tek sözlüğündendir (1389 a); prototipin durum anahtarı sunucuda emir durumundan çevrilir, burada geri çevrilir.
const EMIR_DURUMU_KARSILIGI: Readonly<Record<Emir['status'], EmirDurumu>> = { taslak: 'taslak', serbest: 'planli', uretimde: 'basladi', tamam: 'bitti', iptal: 'iptal' };
export const DURUM_ADI = Object.fromEntries(
  Object.entries(EMIR_DURUMU_KARSILIGI).map(([s, d]) => [s, EMIR_DURUMU[d].etiket]),
) as Readonly<Record<Emir['status'], string>>;
// 1082 a: son adımda emir "Üretimi bitti" olur; kalite ve müdür onayından sonra sahibinin kapanış sonucu yazılır.
// Başka emirle birleşen emir sunucuda iptal durumuyla kapanır; ekranda iptal görünmez.
type DurumAlanlari = Pick<Emir, 'status' | 'kapanisSonucu'> & Partial<Pick<Emir, 'birlestigiId'>>;
export const durumGosterimi = (o: DurumAlanlari): DurumGosterimi => ((o.birlestigiId ?? null) !== null
  ? { etiket: 'Birleşti', ton: 'pasif' }
  : emirDurumuGosterimi({ durum: EMIR_DURUMU_KARSILIGI[o.status], kapanisSonucu: o.kapanisSonucu ?? null }));
export const durumAdi = (o: DurumAlanlari): string => durumGosterimi(o).etiket;
const ACIK_DURUMLAR: ReadonlySet<Emir['status']> = new Set(['taslak', 'serbest', 'uretimde']);
export const acikMi = (o: Pick<Emir, 'status'>): boolean => ACIK_DURUMLAR.has(o.status);
// Plana giren emir: serbest ve üretimdeki (taslak plana girmez; bugünkü ekranla aynı).
export const plandaMi = (o: Pick<Emir, 'status'>): boolean => o.status === 'serbest' || o.status === 'uretimde';

// Liste süzgeci (1101 a): tek bölümlü çubuk; serbest ve üretimdeki emir satırdaki durum etiketinden okunur, süzgeçte ayrıca yoktur.
// kisa: dar ekranda (767 px altı) çubuk tek satıra sığsın diye; ekran okuyucu tam adı duyar.
export const DURUM_SUZGECLERI = [
  { deger: 'aktif', baslik: 'Aktif', kisa: 'Aktif' }, { deger: 'taslak', baslik: 'Taslak', kisa: 'Taslak' }, { deger: 'tamam', baslik: 'Üretimi biten', kisa: 'Biten' }, { deger: 'tum', baslik: 'Tümü', kisa: 'Tümü' },
] as const;
export type DurumSuzgeci = (typeof DURUM_SUZGECLERI)[number]['deger'];
export const durumUyar = (o: Emir, s: DurumSuzgeci): boolean =>
  (s === 'tum' ? true : s === 'aktif' ? acikMi(o) : o.status === s);

// Arama: emir no, ürün kodu ve adı, not; büyük-küçük harf ve i/ı farkı gözetilmez (kodlar ASCII yazılır, "MIL" "mil" ile bulunur). Boş arama her emre uyar.
const kucuk = (x: string): string => x.toLocaleLowerCase('tr-TR').replaceAll('ı', 'i');
export function aramaUyar(o: Emir, urun: { code: string; name: string } | null, arama: string): boolean {
  const a = kucuk(arama.trim());
  if (!a) return true;
  return [o.no, urun?.code ?? '', urun?.name ?? '', o.note ?? ''].some((x) => kucuk(x).includes(a));
}

export interface AgacSatiri { emir: Emir; derinlik: number; alt: boolean }

// Alt emirler (kol ve parti) ana emrin altında girintili; ana emri listede olmayan alt emir kendi başına satırdır. Kökler önce öncelik,
// sonra teslim sırasıyla. Süzgece uymayan ana emir, uyan alt emri varsa yine görünür (bugünkü ekran gibi).
export function emirAgaci(emirler: readonly Emir[], uyar: (o: Emir) => boolean): AgacSatiri[] {
  const kimlikler = new Set(emirler.map((o) => o.id));
  const cocuklar = new Map<string, Emir[]>();
  for (const o of emirler) {
    if (o.parentId !== null && kimlikler.has(o.parentId)) cocuklar.set(o.parentId, [...(cocuklar.get(o.parentId) ?? []), o]);
  }
  const dugum = (o: Emir, derinlik: number): AgacSatiri[] | null => {
    const alt = (cocuklar.get(o.id) ?? []).map((c) => dugum(c, derinlik + 1)).filter((x): x is AgacSatiri[] => x !== null).flat();
    return uyar(o) || alt.length ? [{ emir: o, derinlik, alt: derinlik > 0 }, ...alt] : null;
  };
  return emirler
    .filter((o) => o.parentId === null || !kimlikler.has(o.parentId))
    .sort((a, b) => a.priority - b.priority || String(a.due).localeCompare(String(b.due)))
    .map((o) => dugum(o, 0))
    .filter((x): x is AgacSatiri[] => x !== null)
    .flat();
}

export interface EmirAdimi { sira: number; opNo: number; ad: string; opId: string | null; stationId: string | null; durum: 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal' | null }

const urunRevizyonlari = (d: Durum, urunId: string) => (d.routeRevs ?? []).filter((r) => r.itemId === urunId);
// Urun duzeyindeki okuma Standart rotadir; emrin kendi revizyonu ise hangi rotada olursa olsun bulunur.
export const yururluktekiRevizyon = (d: Durum, urunId: string) => urunRevizyonlari(d, urunId).find((r) => r.status === 'yururlukte' && r.rotaStandart !== false) ?? null;
// Emrin açıldığı revizyon (yürürlükte ya da onaylı): sunucu emri onaylı revizyona da bağlı olabilir.
export const emirRevizyonu = (d: Durum, o: Emir) =>
  (o.rev === null ? null : urunRevizyonlari(d, o.itemId).find((r) => r.id === o.rev && (r.status === 'yururlukte' || r.status === 'onayli')) ?? null);

const siraliAdimlar = (adimlar: readonly DurumRotaAdimi[]): DurumRotaAdimi[] => [...adimlar].sort((a, b) => a.seq - b.seq);
// Ürünün yürürlükteki rotası (adımı varsa): ürün üretilir. Rotası olmayan ürün emirde "rotasız" açılır.
export const uretilirMi = (d: Durum, urunId: string): boolean => (d.routes?.[urunId]?.steps.length ?? 0) > 0;

// Emrin adımları 1 tabanlı sırayla: rotasız emirde emrin kendi adımları, öteki emirde açıldığı revizyonun (yoksa yürürlükteki) rotası.
export function emirAdimlari(d: Durum, o: Emir): EmirAdimi[] {
  if (o.rotasiz) {
    return [...(o.adimlar ?? [])].sort((a, b) => a.seq - b.seq)
      .map((a, i) => ({ sira: i + 1, opNo: a.opNo, ad: a.ad, opId: a.opId, stationId: a.stationId, durum: a.durum }));
  }
  const rota = emirRevizyonu(d, o)?.data ?? d.routes?.[o.itemId] ?? null;
  if (rota === null) return [];
  return siraliAdimlar(rota.steps).map((s, i) => ({ sira: i + 1, opNo: s.opNo, ad: s.name, opId: s.opId, stationId: s.stationId, durum: null }));
}

// Emrin kendi adım aralığı (1 tabanlı): kol emri N+1..M-1 adımlarını yapar, öteki emir bütün rotayı.
export const emirAraligi = (o: Pick<Emir, 'kol'>, adimSayisi: number): { ilk: number; son: number } =>
  (o.kol ? { ilk: o.kol.n + 1, son: o.kol.m - 1 } : { ilk: 1, son: adimSayisi });

// Adımın durumu: anahtar `<emir>|root|<emrin iş emri sırası>`; kolda iş emri sırası rota adımından ayrılma adımı kadar kayar.
export function adimDurumu(o: Pick<Emir, 'id' | 'kol'>, rotaSirasi: number, opStatus: Record<string, 'calisiyor' | 'tamam'>): 'bekliyor' | 'calisiyor' | 'tamam' {
  const sira = o.kol ? rotaSirasi - o.kol.n : rotaSirasi;
  return opStatus[`${o.id}|root|${String(sira)}`] ?? 'bekliyor';
}

// Çok katmanlı emirde alt düğüm adımları da emrin işidir: kökün rotasında yer almadıkları için emrin düğüm kaydından ayrıca sayılır.
export interface Ilerleme { biten: number; toplam: number }
export function ilerleme(d: Durum, o: Emir): Ilerleme {
  const adimlar = emirAdimlari(d, o);
  const { ilk, son } = emirAraligi(o, adimlar.length);
  const kendi = adimlar.filter((a) => a.sira >= ilk && a.sira <= son);
  const opStatus = d.emirler?.opStatus ?? {};
  const alt = (o.dugumler ?? []).filter((g) => g.dugum !== '0').flatMap((g) => g.adimlar);
  const biten = kendi.filter((a) => (a.durum ?? adimDurumu(o, a.sira, opStatus)) === 'tamam').length
    + alt.filter((a) => a.durum === 'tamam').length;
  return { biten, toplam: kendi.length + alt.length };
}

// Plan motorunun yerleşimi (215 a): anahtar `emirNo|opNo`, bölünmüş işte `emirNo|opNo~parça`. Adımın plan başlangıcı parçaların en
// erkeni, bitişi en geçidir (468/2 a); bir parçanın bitişi yoksa adımın bitişi bilinmez (null). Yerleşim okunamadıysa (null) tarih
// yoktur; yerleşimde olmayan adım plana yerleşmemiştir.
export interface AdimPlani { baslangic: string; bitis: string | null; makineIdler: string[] }
export function adimPlani(yerlesim: EkranYerlesimi | null, emirNo: string, opNo: number): AdimPlani | null {
  if (yerlesim === null) return null;
  const onek = `${emirNo}|${String(opNo)}`;
  const parcalar = Object.entries(yerlesim).filter(([k]) => k === onek || k.startsWith(`${onek}~`)).flatMap(([, l]) => l);
  if (parcalar.length === 0) return null;
  const baslangic = parcalar.map((p) => p.baslangic).sort()[0] as string;
  const bitisler = parcalar.map((p) => p.bitis ?? null);
  const bitis = bitisler.includes(null) ? null : (bitisler as string[]).sort().at(-1) as string;
  const makineIdler = [...new Set(parcalar.map((p) => p.makineId).filter((m): m is number => m !== null).map(String))];
  return { baslangic, bitis, makineIdler };
}

// B-2499-7: adımın canlı plandaki yeri (terminal ve Arkon Hazırlık bunu kullanır). Canlı kuyrukta yoksa null; motorun yerleşimi o zaman
// yalnız öneridir. Bölünmüş işte parçaların en erken başlangıcı, en geç bitişi ve bütün makineleri.
export function canliAdimPlani(canli: PlanCanliOzeti | undefined, emirNo: string, opNo: number): AdimPlani | null {
  if (canli === undefined) return null;
  const anahtar = `${emirNo}|${String(opNo)}`;
  const isler = canli.kuyruklar.flatMap((k) => k.isler.filter((x) => x.anahtar === anahtar).map((x) => ({ ...x, makineId: k.makineId })));
  const baslangiclar = isler.flatMap((x) => x.baslangic ?? []).sort();
  if (baslangiclar.length === 0) return null;
  const bitisler = isler.map((x) => x.bitis ?? null);
  return {
    baslangic: baslangiclar[0] as string,
    bitis: bitisler.includes(null) ? null : (bitisler as string[]).sort().at(-1) as string,
    makineIdler: [...new Set(isler.map((x) => String(x.makineId)))],
  };
}

// Emrin tampon durumu (477 a, eski ekranın hesabı): bolluk teslim günü sonuna kalan takvim günüdür (kesirli); plan ayarının tampon günüyle
// kıyaslanır. Tampon 0 ise geç olmayan emir yeterli sayılır.
export type TamponDurumu = 'gec' | 'kirmizi' | 'sari' | 'yesil';
const GUN_MS = 86_400_000;
const PAY = 1e-9;
export function tamponDurumu(bolluk: number, tamponGun: number): TamponDurumu {
  if (bolluk < -PAY) return 'gec';
  if (tamponGun <= PAY) return 'yesil';
  return bolluk < tamponGun / 3 ? 'kirmizi' : bolluk < (2 * tamponGun) / 3 ? 'sari' : 'yesil';
}
const teslimGunuSonu = (due: string): number => { const t = new Date(`${due}T00:00:00`); t.setDate(t.getDate() + 1); return t.getTime(); };

// Emrin plan özeti: ilk açık adımın başlangıcı ve açık adımların en geç bitişi (eski ekrandaki "Plan bitiş"). Yerleşen bir adımın bitişi
// yoksa emrin bitişi bilinmez (null) ve gecikme hesaplanmaz. Motorun yerleştiremediği açık adım varsa emir eski ekrandaki gibi
// planlanamaz ve geç sayılır; yerleşimde de listede de olmayan açık adımı (çalışan, fason) motor hesaba katmıştır. Bolluk ve tampon
// yalnız bitiş ve teslim biliniyorsa vardır (teslimsiz emre tarih uydurulmaz, 468/1 a).
// 487/1 c: `kok` motorun asıl nedeniyle bırakılan adımlardır; önceki adım ya da bağlı parti yerleşmediği için bırakılan ardıllar sayılmaz.
// 487/2 b: `calisanPlanDisi` plana girmemiş çalışan adımlardır (makinesi bilinmiyor ya da plan kapsamı dışında); tarih ve gecikme değişmez.
export type PlanOzeti =
  | { tur: 'tamam'; metin: string } | { tur: 'plan-disi' } | { tur: 'motor-yok' } | { tur: 'yerlesmedi'; acikAdim: number; calisanPlanDisi: number[] }
  | { tur: 'planlanamiyor'; adimlar: { opNo: number; neden: string }[]; kok: { opNo: number; neden: string }[] }
  | { tur: 'plan'; ilk: string; bitis: string | null; gecikiyor: boolean; bolluk: number | null; tampon: TamponDurumu | null; calisanPlanDisi: number[]; oneri?: boolean };
// Plan motorunun ardıl nedenleri: kök adım yerleşmeyince arkasındakiler bunlarla bırakılır. Sunucu motoru öncülü adıyla yazar
// ("Önceki adım (UE-1 OP 20) yerleşmedi.", plan-cozucusu.ts) ya da motorun öncül kodunu metne çevirir ("öncülü X yerleşmedi");
// bunlar kök sayılırsa tek kök "N adım planlanamadı" diye çoğalır.
const ARDIL_NEDENLERI: ReadonlySet<string> = new Set(['Önceki iş emri yerleşmedi.', 'Bağlı parti yerleşmedi.']);
const ardilNedeniMi = (neden: string): boolean =>
  ARDIL_NEDENLERI.has(neden) || neden.startsWith('Önceki adım') || /öncülü .+ yerleşmedi\.?$/.test(neden);
export function planOzeti(
  d: Durum & Pick<DurumCevabi, 'settings'> & { planYerlesmeyen?: Record<string, string> }, yerlesim: EkranYerlesimi | null, o: Emir,
  // B-2499-7: verilirse açık adımların hepsi canlıdaysa tarihler canlı plandan; biri bile yoksa motorun tarihleri "öneri"dir.
  canli?: PlanCanliOzeti,
): PlanOzeti {
  if (o.status === 'tamam') return { tur: 'tamam', metin: durumAdi(o) };
  if (!plandaMi(o)) return { tur: 'plan-disi' };
  if (yerlesim === null) return { tur: 'motor-yok' };
  const adimlar = emirAdimlari(d, o);
  const { ilk, son } = emirAraligi(o, adimlar.length);
  const opStatus = d.emirler?.opStatus ?? {};
  const durumu = (a: EmirAdimi) => a.durum ?? adimDurumu(o, a.sira, opStatus);
  const acik = adimlar.filter((a) => a.sira >= ilk && a.sira <= son && durumu(a) !== 'tamam');
  const yerlesmeyen = acik.flatMap((a) => { const neden = d.planYerlesmeyen?.[`${o.no}|${String(a.opNo)}`]; return neden === undefined ? [] : [{ opNo: a.opNo, neden }]; });
  if (yerlesmeyen.length > 0) {
    // Kök adım başka emirdeyse (bağlı parti) bu emirde yalnız ardıl kalır; o zaman ardıllar gösterilir, boş neden yazılmaz.
    const kok = yerlesmeyen.filter((y) => !ardilNedeniMi(y.neden));
    return { tur: 'planlanamiyor', adimlar: yerlesmeyen, kok: kok.length > 0 ? kok : yerlesmeyen };
  }
  const calisanPlanDisi = acik.filter((a) => durumu(a) === 'calisiyor' && adimPlani(yerlesim, o.no, a.opNo) === null).map((a) => a.opNo);
  const canlilar = canli === undefined ? [] : acik.map((a) => canliAdimPlani(canli, o.no, a.opNo));
  const hepsiCanli = canli !== undefined && acik.length > 0 && canlilar.every((p) => p !== null);
  const planlar = hepsiCanli ? canlilar as AdimPlani[] : acik.map((a) => adimPlani(yerlesim, o.no, a.opNo)).filter((p): p is AdimPlani => p !== null);
  if (planlar.length === 0) return { tur: 'yerlesmedi', acikAdim: acik.length, calisanPlanDisi };
  const bitisler = planlar.map((p) => p.bitis);
  const bitis = bitisler.includes(null) ? null : (bitisler as string[]).sort().at(-1) as string;
  // Teslim günü sonuna (yerel saat; teslim yerel tarihtir) kadar biten emir geç sayılmaz.
  const bolluk = o.due !== null && bitis !== null ? (teslimGunuSonu(o.due) - Date.parse(bitis)) / GUN_MS : null;
  const tampon = bolluk === null ? null : tamponDurumu(bolluk, d.settings.buffer);
  return {
    tur: 'plan', ilk: planlar.map((p) => p.baslangic).sort()[0] as string, bitis, gecikiyor: tampon === 'gec', bolluk, tampon, calisanPlanDisi,
    ...(canli !== undefined && !hepsiCanli ? { oneri: true } : {}),
  };
}

// Emir şeridinin renk numarası (0..9, ortak grafik renkleri) plan sırasından, eski ekranın sırasıyla: on rengin hepsi döner ve komşu
// emirler farklı renk alır (çarpan 10 ile aralarında asal).
export const SERIT_SAYISI = 10;
export const seritNo = (sira: number): number => (sira * 3 + 1) % SERIT_SAYISI;

// Emrin rotası yürürlüktekinden eskiyse: rotaya eklenen ve rotadan çıkan adımlar (OP numarasıyla).
export interface RotaFarki { eskiNo: string; yeniNo: string; eklenen: { opNo: number; ad: string }[]; cikan: number[] }
export function rotaFarki(d: Durum, o: Emir): RotaFarki | null {
  if (o.rotasiz === true || o.rev === null || !acikMi(o)) return null;
  const yeni = yururluktekiRevizyon(d, o.itemId);
  const eski = emirRevizyonu(d, o);
  if (yeni === null || eski === null || yeni.id === eski.id) return null;
  const eskiOp = new Set(eski.data.steps.map((s) => s.opNo));
  const yeniOp = new Set(yeni.data.steps.map((s) => s.opNo));
  const ad = (s: DurumRotaAdimi) => d.opdefs?.find((x) => x.id === s.opId)?.name ?? s.name;
  return {
    eskiNo: eski.no, yeniNo: yeni.no,
    eklenen: siraliAdimlar(yeni.data.steps).filter((s) => !eskiOp.has(s.opNo)).map((s) => ({ opNo: s.opNo, ad: ad(s) })),
    cikan: siraliAdimlar(eski.data.steps).filter((s) => !yeniOp.has(s.opNo)).map((s) => s.opNo),
  };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Malzeme ihtiyacı sunucudadır (GET /recete-rota/malzeme-ihtiyaci; 461 b kuralı orada, B-2484-3). Ekran yalnız plan sırasını kullanır.
// Plan sırası: başlamış emir önce, sonra öncelik, teslim ve açılış. Liste yalnız plana giren emirlerdir.
// opStatus ve opProg biten emirlerin adımlarını da taşır ve geçmişle büyür: bir kez taranır, sıralama içinde taranmaz (sunucudaki
// ihtiyacPlanSirasi ile aynı).
export function planSirasi(d: Durum): Emir[] {
  const e = d.emirler;
  if (!e) return [];
  const emirKimligi = (anahtar: string): string => anahtar.slice(0, anahtar.indexOf('|'));
  const baslamis = new Set(Object.keys(e.opStatus).map(emirKimligi));
  for (const [k, v] of Object.entries(e.opProg)) if (v > EPS) baslamis.add(emirKimligi(k));
  return e.orders.filter(plandaMi).sort((a, b) =>
    Number(baslamis.has(b.id)) - Number(baslamis.has(a.id))
    || a.priority - b.priority || String(a.due).localeCompare(String(b.due)) || a.created - b.created);
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Bölme (parti ve kol): yalnız seçim toplanır ve önizleme çizilir; geçerliliğe Üretim Emirleri'nin ucu karar verir.
export const AZAMI_PARTI = 20;
export const AZAMI_EK_ADIM = 20;

export type MiktarOkuma = { tamam: true; deger: number | null } | { tamam: false; ileti: string };
// Kutudaki miktar: boş null, virgül ondalık ayırıcıdır. Tek sayı olmalı.
export function miktarOku(metin: string): MiktarOkuma {
  const t = metin.trim();
  if (t === '') return { tamam: true, deger: null };
  const v = Number(t.replace(',', '.'));
  if (!Number.isFinite(v) || !/^\d+([.,]\d+)?$/.test(t)) return { tamam: false, ileti: `Miktar sayı olmalı: "${t}".` };
  return { tamam: true, deger: v };
}

export interface BolmeHucresi { miktar: number; bitti: boolean }
export interface BolmeSatiri { ad: string; tur: 'ana' | 'kol' | 'parti'; hucreler: (BolmeHucresi | null)[]; bos?: (string | null)[] }
export interface MevcutKol { n: number; m: number; miktar: number }
export interface BolmeGirdisi {
  anaAd: string;
  miktar: number;
  adimSayisi: number;
  aralik: { ilk: number; son: number };
  mevcutKollar: readonly MevcutKol[];
  // Bitmiş adım sırası (önizlemede işaretlenir).
  bitti: (sira: number) => boolean;
  // 4282: partilere dağıtılacak (üretilmemiş) adet ve bölünen adımda sayılmış, ana emirde kalan adet. Verilmezse miktar ve 0 (yeni emir).
  dagitilacak?: number;
  islenen?: number;
}
export type BolmeSecimi = { tur: 'parti'; partiler: readonly string[] } | { tur: 'kol'; n: number | null; m: number | null; miktar: string };
// siralar: partiler[i]'nin seçimdeki yeri (boş parti atlanır; parti türü bu yerden okunur). Kolda [0].
// Partide kalan "dağıtılmayan" adettir (dağıtılacak - partiler; eksi ise partiler fazla). engel: önizleme çizilir ama gönderilmez (neden).
export interface BolmeSonucu {
  hazir: boolean; ileti: string | null; bilgi: boolean; ipucu: string | null; kalan: number | null; satirlar: BolmeSatiri[]; partiler: number[]; siralar: number[];
  engel: string | null;
}

export function bolmeHesapla(g: BolmeGirdisi, s: BolmeSecimi): BolmeSonucu {
  const r: BolmeSonucu = { hazir: false, ileti: null, bilgi: false, ipucu: null, kalan: null, satirlar: [], partiler: [], siralar: [], engel: null };
  if (!(g.miktar > 0)) return { ...r, ileti: 'Emir miktarı sıfırdan büyük olmalı.', bilgi: true };
  const sutunlar = Array.from({ length: g.adimSayisi }, (_, i) => i + 1);
  const yukte = (kollar: readonly MevcutKol[], j: number) => kollar.filter((k) => j > k.n && j < k.m).reduce((t, k) => t + k.miktar, 0);
  const icinde = (j: number) => j >= g.aralik.ilk && j <= g.aralik.son;
  const satir = (ad: string, tur: BolmeSatiri['tur'], miktar: (j: number) => number | null, isaret: boolean): BolmeSatiri => ({
    ad, tur, hucreler: sutunlar.map((j) => { const q = miktar(j); return q === null ? null : { miktar: q, bitti: isaret && g.bitti(j) }; }),
  });
  if (s.tur === 'kol') {
    if (s.n === null) return { ...r, ipucu: 'Önce kolun ayrılacağı adımı seçin.' };
    if (s.m === null) return { ...r, ipucu: 'Şimdi ana emre birleşeceği adımı seçin.' };
    const o = miktarOku(s.miktar);
    if (!o.tamam) return { ...r, ileti: o.ileti };
    if (o.deger === null || !(o.deger > 0)) return { ...r, ileti: 'Kol miktarını girin.', bilgi: true };
    const q = o.deger;
    const tum = [...g.mevcutKollar, { n: s.n, m: s.m, miktar: q }];
    let yuk = 0;
    for (let j = s.n + 1; j < s.m; j++) yuk = Math.max(yuk, yukte(tum, j));
    const kol = satir('Yeni kol', 'kol', (j) => (j > s.n! && j < s.m! ? q : null), false);
    kol.bos = sutunlar.map((j) => (j <= s.n! ? 'ana emirde' : j >= s.m! ? 'katıldı' : null));
    return {
      ...r, hazir: true, kalan: yuvarla6(g.miktar - yuk), partiler: [q], siralar: [0],
      satirlar: [satir(g.anaAd, 'ana', (j) => (icinde(j) ? yuvarla6(g.miktar - yukte(tum, j)) : null), true), kol],
    };
  }
  const partiler: number[] = [];
  const sira: number[] = [];
  for (const [i, t] of s.partiler.entries()) {
    const o = miktarOku(t);
    if (!o.tamam) return { ...r, ileti: `Parti ${String(i + 1)}: ${o.ileti}` };
    if (o.deger !== null && !Number.isInteger(o.deger)) return { ...r, ileti: `Parti ${String(i + 1)}: adet tam sayı olmalı.` };
    if (o.deger !== null && o.deger < 1) return { ...r, ileti: `Parti ${String(i + 1)}: adet sıfırdan büyük olmalı.` };
    if (o.deger !== null) { partiler.push(o.deger); sira.push(i); }
  }
  if (partiler.length === 0) return { ...r, ileti: 'Parti adetlerini girin ya da hızlı doldurun.', bilgi: true };
  // 4282: emrin bütün (üretilmemiş) adedi partilere dağıtılır; ana emir üretmez, partilerin üst kaydı olur.
  const hedef = g.dagitilacak ?? g.miktar;
  const islenen = g.islenen ?? 0;
  const kalan = yuvarla6(hedef - partiler.reduce((a, b) => a + b, 0));
  const engel = partiler.length < 2 ? 'En az 2 parti girin.'
    : partiler.length > AZAMI_PARTI ? `En çok ${String(AZAMI_PARTI)} parti girilir.`
      : kalan === 0 ? null : dagitimToplamIletisi(hedef, kalan);
  const ana = satir(g.anaAd, 'ana', (j) => (icinde(j) && islenen > 0 ? islenen : null), true);
  ana.bos = ana.hucreler.map((_, k) => (icinde(k + 1) && islenen === 0 ? 'partilerde' : null));
  return {
    ...r, hazir: true, kalan, partiler, siralar: sira, engel,
    satirlar: [ana, ...partiler.map((q, i) => satir(`Parti ${String((sira[i] ?? i) + 1)}`, 'parti', (j) => (icinde(j) ? q : null), true))],
  };
}

// 4282: dağıtılmayan adedin iletisi (kalan = dağıtılacak - partiler); sunucunun iletisiyle aynı anlamda.
export const dagitimToplamIletisi = (hedef: number, kalan: number): string =>
  (kalan > 0
    ? `Dağıtılmayan ${sayiMetni(kalan)} adet; partilerin toplamı ${sayiMetni(hedef)} olmalı.`
    : `Partiler ${sayiMetni(-kalan)} adet fazla; toplam ${sayiMetni(hedef)} olmalı.`);
const sayiMetni = (n: number): string => n.toLocaleString('tr-TR', { maximumFractionDigits: 6 });

// 4282: mevcut emirde dağıtılacak adet, sunucunun kuralıyla (bölünen adım bitmemiş ilk adımdır): elde (ilk adımda emir miktarı, sonra
// önceki biten adımın sağlamı) eksi o adımda sayılmış adet. Sayılmış adet ana emirde kalır. Kesin toplamı sahibi denetler.
export function dagitimHedefi(
  o: Pick<Emir, 'id' | 'kol' | 'qty'>, siralar: readonly number[], opStatus: Record<string, 'calisiyor' | 'tamam'>,
  opProg: Record<string, number>, opSaglam: Record<string, number>,
): { dagitilacak: number; islenen: number } {
  const anahtar = (j: number) => `${o.id}|root|${String(o.kol ? j - o.kol.n : j)}`;
  const bolunen = siralar.find((j) => adimDurumu(o, j, opStatus) !== 'tamam');
  if (bolunen === undefined) return { dagitilacak: 0, islenen: 0 };
  const onceki = [...siralar].reverse().find((j) => j < bolunen);
  const elde = onceki === undefined ? o.qty : opSaglam[anahtar(onceki)] ?? o.qty;
  const islenen = Math.min(opProg[anahtar(bolunen)] ?? 0, elde);
  return { dagitilacak: Math.max(elde - islenen, 0), islenen };
}

// 4282: üst kaydın (partilere dağıtılmış ana emir) özeti: açık ya da kapanmış partileri (iptal ve birleşip kapananlar sayılmaz) ve adetleri.
// Üst kayıt değilse null.
export function ustKayitOzeti(orders: readonly Emir[], o: Pick<Emir, 'id' | 'ustKayit'>): { parti: number; adet: number } | null {
  if (o.ustKayit !== true) return null;
  const p = orders.filter((x) => x.parentId === o.id && x.kol === null && x.birlestigiId === null && x.status !== 'iptal');
  return { parti: p.length, adet: p.reduce((t, x) => t + x.qty, 0) };
}

// 4282 hızlı doldurma. Parti sayısıyla: eşit, artan son partiye (100/3 -> 33, 33, 34). Parti başına adetle: o adet, kalan son partiye
// (100/30 -> 30, 30, 30, 10). 2'den az ya da 20'den çok parti çıkarsa satır açılmaz, neden döner.
export type HizliDoldurma = { tamam: true; adetler: number[] } | { tamam: false; ileti: string };
export function partiSayisiylaDoldur(hedef: number, n: number): HizliDoldurma {
  if (!Number.isInteger(n) || n < 2) return { tamam: false, ileti: 'En az 2 parti.' };
  if (n > AZAMI_PARTI) return { tamam: false, ileti: `En çok ${String(AZAMI_PARTI)} parti; parti başına adedi büyütün.` };
  const pay = Math.floor(hedef / n);
  if (pay < 1) return { tamam: false, ileti: `${sayiMetni(hedef)} adet ${String(n)} partiye bölünmez; parti sayısını azaltın.` };
  return { tamam: true, adetler: Array.from({ length: n }, (_, i) => (i === n - 1 ? hedef - pay * (n - 1) : pay)) };
}
export function partiBasinaDoldur(hedef: number, k: number): HizliDoldurma {
  if (!Number.isInteger(k) || k < 1) return { tamam: false, ileti: 'Parti başına adet tam sayı ve en az 1 olmalı.' };
  const n = Math.ceil(hedef / k);
  if (n > AZAMI_PARTI) return { tamam: false, ileti: `En çok ${String(AZAMI_PARTI)} parti; parti başına adedi büyütün.` };
  if (n < 2) return { tamam: false, ileti: 'En az 2 parti; parti başına adedi küçültün.' };
  return { tamam: true, adetler: Array.from({ length: n }, (_, i) => (i === n - 1 ? hedef - k * (n - 1) : k)) };
}

// Kol: rotada en az 3 adım olmalı; ayrılma ile birleşme arasında en az bir adım kalır.
export const kolOlur = (adimSayisi: number): boolean => adimSayisi >= 3;
// Şeritte seçim: ilk dokunuş ayrılma, ikinci birleşme; birleşme ayrılmadan en az iki sonra olmalı, değilse seçim baştan başlar.
export function kolAdimiSec(n: number | null, m: number | null, j: number, adimSayisi: number): { n: number | null; m: number | null } {
  if (n === null || m !== null) return j < adimSayisi - 1 ? { n: j, m: null } : { n: null, m: null };
  if (j === n) return { n: null, m: null };
  if (j >= n + 2) return { n, m: j };
  return j < adimSayisi - 1 ? { n: j, m: null } : { n, m: null };
}

// Rotasız emre eklenen adımın OP numarası: son adımın onluğunun bir sonrakisi (bugünkü ekranla aynı).
export const yeniOpNo = (adimlar: readonly { opNo: number }[]): number => {
  const son = adimlar.at(-1);
  return son ? (Math.floor(son.opNo / 10) + 1) * 10 : 10;
};

// Süre kutusu: boş null (sıfır uydurulmaz), virgül noktaya.
export const sureMetni = (v: string): string | null => { const t = v.trim().replace(',', '.'); return t === '' ? null : t; };

// ---------------------------------------------------------------------------------------------------------------------------------
// Yeni emir tarihleri: başlangıç bugünden sonraki ilk iş günü, teslim dokuz iş günü sonrası. İş günü hafta içi ve tatil olmayan gündür
// (vardiya haftası durumda yok).
const isoGun = (t: Date): string => `${String(t.getFullYear())}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
export function isGunu(gun: string, tatiller: readonly string[]): boolean {
  const t = new Date(`${gun}T00:00:00`);
  const hg = t.getDay();
  return hg !== 0 && hg !== 6 && !tatiller.includes(gun);
}
export function isGunuEkle(gun: string, kac: number, tatiller: readonly string[]): string {
  const t = new Date(`${gun}T00:00:00`);
  let say = 0;
  for (let g = 0; g < 400; g++) {
    if (isGunu(isoGun(t), tatiller)) { if (say === kac) return isoGun(t); say++; }
    t.setDate(t.getDate() + 1);
  }
  return gun;
}
export const bugun = (simdi: Date = new Date()): string => isoGun(simdi);

// Emrin eksiklerinden Taleplerim'in yeni talep taslağı (Termin takibinin "Talep aç"ı gibi). Talebi ya da siparişi olan kalem yeniden
// istenmez; ön talepte kalan ya da hiç istenmemiş kalem eksik miktarla gelir. Gereken gün planın ilk başlangıcıdır; emir planda
// değilse boştur, teslim ya da sipariş termini gereken gün sayılmaz (4702).
// Eksik kalemin talebi ya da siparişi açıksa kapsanmıştır; ön talep kapsamaz. Satın alma okuması yoksa sunucu durumu göndermez (null):
// kapsandığı bilinemez, kalem kapsanmamış sayılır ve düğme eskisi gibi kalır.
export const talepKapsadiMi = (e: Pick<MalzemeIhtiyaciSatiri, 'satinAlma'>): boolean => e.satinAlma?.asama === 'talep' || e.satinAlma?.asama === 'siparis';
export function emirTalepTaslagi(emirNo: string, eksikler: readonly MalzemeIhtiyaciSatiri[], gerekenGun: string | null): PlanOnTalep[] {
  return eksikler.flatMap((e) => {
    const adet = Number(e.alinacak);
    if (!(adet > EPS) || talepKapsadiMi(e)) return [];
    return [{
      kaynak: 'plan' as const, malzeme: { no: e.malzemeNo, kod: e.kod ?? '', ad: e.ad ?? '' }, miktar: adet, birim: e.birim ?? '', gerekenTarih: gerekenGun,
      emirler: [emirNo], stokBilinmiyor: false, hesap: { eksik: adet, siparis: 0, talep: 0, yoksayilan: 0 },
    }];
  });
}
export const talepGunu = (planIlk: string | null): string | null => (planIlk === null ? null : isoGun(new Date(planIlk)));

// ---------------------------------------------------------------------------------------------------------------------------------
// Stok bölümü.
// Stok okuması en çok 200 kart içindir (köprünün sınırı); Stok ve emir ayrıntısı aynı listeyi kullanır ki okuma tek kez yapılsın.
export const AZAMI_STOK_KARTI = 200;
export const stokKartiIdleri = (items: readonly Malzeme[]): number[] => items.slice(0, AZAMI_STOK_KARTI).map((i) => i.kayitNo);
export interface StokSatiri { malzeme: Malzeme; serbest: number | null; minimumAlti: boolean }
// Serbest stok: stok okunabildiyse statü kırılımının statüsüz satırı, okunamadıysa durumdaki stok. Minimum altı yalnız minimumu olanda.
export function stokSatirlari(items: readonly Malzeme[], okuma: StokOkumasi | null): StokSatiri[] {
  return items.map((m) => {
    const kirilim = okuma?.malzemeler?.[m.id] ?? null;
    const serbest = kirilim ? Number(kirilim.kirilim.find((k) => k.statuId === null)?.miktar ?? 0) : m.stock;
    return { malzeme: m, serbest, minimumAlti: m.min !== null && m.min > 0 && serbest !== null && serbest < m.min };
  });
}

export interface StatuluSatir { malzeme: Malzeme; statuId: number; miktar: number }
export function statuluSatirlar(items: readonly Malzeme[], okuma: StokOkumasi | null): StatuluSatir[] {
  const m = okuma?.malzemeler;
  if (!m) return [];
  return items.flatMap((i) => (m[i.id]?.kirilim ?? []).filter((k) => k.statuId !== null).map((k) => ({ malzeme: i, statuId: k.statuId as number, miktar: Number(k.miktar) })));
}

// Statünün adı: serbest stok (null) "Serbest"; rotanın ara adımı ise tanımın adı; bilinmiyorsa numarasıyla.
export function statuAdi(okuma: StokOkumasi | null, statuId: number | null): string {
  if (statuId === null) return 'Serbest';
  const s = okuma?.statuler?.find((x) => x.id === statuId);
  return s ? s.ad : `Statü ${String(statuId)}`;
}

// Kalemin atlatılabileceği statüler: Reçete ve Rota'daki tanımları (malzeme no kalemin kodu); elle tanımlanan statü stokta yoktur.
export const statuHedefleri = (okuma: StokOkumasi | null, malzemeKodu: string): number[] =>
  (okuma?.statuler ?? []).filter((x) => x.malzemeNo === malzemeKodu).map((x) => x.id);

export interface SurecSatiri { anahtar: string; urun: string; opNo: number; miktar: number; emirler: string }

// Süreçteki malzeme (stok değildir): bir adımı geçmiş, sonraki adımı bekleyen miktar. Biten adımın çıktısı sonraki adımın işleyeceği
// adettir (sunucunun adım adedi, yoksa emir miktarı); bitmemiş adımın çıktısı terminalin sağlam sayacıdır. Sonraki adımın sağlam sayacı
// kadarı tüketilmiş sayılır. Rotanın son adımının çıktısı stoktur, burada yoktur.
export function surectekiMalzeme(d: Pick<DurumCevabi, 'emirler' | 'routes' | 'routeRevs' | 'adimAdetleri'>): SurecSatiri[] {
  const e = d.emirler;
  if (!e) return [];
  const satir = new Map<string, SurecSatiri & { emirMiktari: Map<string, number> }>();
  for (const o of e.orders.filter((x) => x.status === 'serbest' || x.status === 'uretimde')) {
    const rota = o.rotasiz ? null : (d.routeRevs?.find((r) => r.id === o.rev)?.data ?? d.routes?.[o.itemId]) ?? null;
    const adimlar: { opNo: number; bagimsiz: boolean }[] = o.rotasiz
      ? [...(o.adimlar ?? [])].sort((a, b) => a.seq - b.seq).map((a) => ({ opNo: a.opNo, bagimsiz: false }))
      : [...(rota?.steps ?? [])].sort((a, b) => a.seq - b.seq).map((a) => ({ opNo: a.opNo, bagimsiz: a.dep === 'bagimsiz' }));
    const ilk = o.kol ? o.kol.n + 1 : 1;
    const son = o.kol ? o.kol.m - 1 : adimlar.length;
    const anahtar = (j: number) => `${o.id}|root|${String(o.kol ? j - o.kol.n : j)}`;
    for (let j = ilk; j < son; j++) {
      const opNo = adimlar[j - 1]?.opNo;
      const sonrakiOp = adimlar[j]?.opNo;
      if (opNo === undefined || sonrakiOp === undefined) continue;
      // Çıktıyı tüketen sonraki adım bağımsız olmayan ilk adımdır (bağımsız adım önceki adımın parçasını beklemez; eski ekranın kuralı).
      let t = j + 1;
      while (t <= son && adimlar[t - 1]?.bagimsiz) t++;
      const biten = e.opStatus[anahtar(j)] === 'tamam';
      const uretilen = biten ? d.adimAdetleri?.[`${o.no}|${String(sonrakiOp)}`] ?? o.qty : e.opProg[anahtar(j)] ?? 0;
      const tuketilen = t > son ? 0 : e.opStatus[anahtar(t)] === 'tamam' ? uretilen : e.opProg[anahtar(t)] ?? 0;
      const kalan = uretilen - tuketilen;
      if (!(kalan > 1e-6)) continue;
      const k = `${o.itemId}|${String(opNo)}`;
      const s = satir.get(k) ?? { anahtar: k, urun: o.itemId, opNo, miktar: 0, emirler: '', emirMiktari: new Map<string, number>() };
      s.miktar += kalan;
      s.emirMiktari.set(o.no, (s.emirMiktari.get(o.no) ?? 0) + kalan);
      satir.set(k, s);
    }
  }
  return [...satir.values()].map(({ emirMiktari, ...s }) => ({ ...s, emirler: [...emirMiktari].map(([no, q]) => `${no}: ${sayi(q)}`).join(', ') }))
    .sort((a, b) => a.urun.localeCompare(b.urun) || a.opNo - b.opNo);
}

// 2553 b/3: statülü stok ile süreçteki malzeme tek tabloda. Statü rotanın bir adımının çıktısıdır (kaynak adım "<ürün>-<adım>"); ürün ve
// OP numarası üzerinden süreçteki satırla eşlenir. Depoda stoktaki statülü miktar, Emirlere göre açık emirlerin o adımı geçip sonrakini
// bekleyen miktarıdır, Fark ikisinin ayrımıdır. Statüsü olmayan süreç satırının deposu tutulmaz (null); emir verisi okunmuyorsa ya da
// statünün adımı rotada bulunmuyorsa emir tarafı bilinmez (null). Bilinmeyen sıfır sayılmaz; fark yalnız iki taraf da biliniyorsa yazılır.
export interface StokSurecSatiri {
  anahtar: string; urunId: string | null; opNo: number | null; kart: Malzeme | null; statuIdler: number[]; statu: string;
  depoda: number | null; emirlere: number | null; fark: number | null; emirler: string;
  // 2547 eki, 2561 a: açık emre ayrılmamış miktar, statüye son sokan emir ve statüdeki son hareket. Liste okunmadıysa null.
  // Veri koşulu: sahipsiz yalnız kullanılabilir kalitedir (serbest, şartlı; plan da böyle sayar); karar bekleyen ayrı tutulur.
  sahipsiz?: number | null; kararBekleyen?: number | null; kaynakEmir?: { id: number; no: string | null } | null; sonHareket?: string | null;
  // Tabloda karşılığı olmayan sahipsiz satırın malzemesi (kart yok).
  malzemeMetni?: string;
}
export function statuAdimi(d: Pick<DurumCevabi, 'routes' | 'routeRevs'>, kaynakAdim: string): { urunId: string; opNo: number } | null {
  const m = /^(\d+)-(.+)$/.exec(kaynakAdim);
  if (!m) return null;
  const urunId = m[1]!; const adimId = m[2]!;
  const rotalar = [d.routes?.[urunId], ...(d.routeRevs ?? []).filter((r) => r.itemId === urunId).map((r) => r.data)];
  for (const r of rotalar) {
    const a = r?.steps.find((x) => x.id === adimId);
    if (a) return { urunId, opNo: a.opNo };
  }
  return null;
}
export function stokVeSurec(
  d: Pick<DurumCevabi, 'routes' | 'routeRevs' | 'emirler' | 'adimAdetleri'>, statulu: readonly StatuluSatir[] | null, okuma: StokOkumasi | null,
): StokSurecSatiri[] {
  const surec = surectekiMalzeme(d);
  const satir = new Map<string, StokSurecSatiri>();
  for (const s of statulu ?? []) {
    const st = okuma?.statuler?.find((x) => x.id === s.statuId) ?? null;
    const yer = st ? statuAdimi(d, st.kaynakAdim) : null;
    const k = yer ? `${yer.urunId}|${String(yer.opNo)}` : `s${String(s.statuId)}`;
    const o = satir.get(k) ?? {
      anahtar: k, urunId: yer?.urunId ?? null, opNo: yer?.opNo ?? null, kart: s.malzeme, statuIdler: [], statu: st?.ad ?? `Statü ${String(s.statuId)}`,
      depoda: 0, emirlere: yer && d.emirler ? 0 : null, fark: null, emirler: '',
    };
    o.statuIdler.push(s.statuId);
    o.depoda = (o.depoda ?? 0) + s.miktar;
    satir.set(k, o);
  }
  for (const s of surec) {
    const o = satir.get(s.anahtar);
    if (o) { o.emirlere = s.miktar; o.emirler = s.emirler; continue; }
    satir.set(s.anahtar, {
      anahtar: s.anahtar, urunId: s.urun, opNo: s.opNo, kart: null, statuIdler: [], statu: `OP ${String(s.opNo)} çıktısı`,
      depoda: null, emirlere: s.miktar, fark: null, emirler: s.emirler,
    });
  }
  return [...satir.values()].map((o) => ({ ...o, fark: o.depoda !== null && o.emirlere !== null ? o.depoda - o.emirlere : null }))
    .sort((a, b) => (a.urunId ?? '~').localeCompare(b.urunId ?? '~') || (a.opNo ?? Infinity) - (b.opNo ?? Infinity) || a.anahtar.localeCompare(b.anahtar));
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Çok katmanlı emir (1476-F, 1483 a): stoktan karşılanan alt parça alt ağacıyla emre girmez. Seçim düğüm yoludur ("0.1"); gönderilen liste
// en üstteki seçilenlerdir (altı zaten çıkar). Kök stoktan seçilemez.
export const stoktanCikar = (dugum: string, stoktan: ReadonlySet<string>): boolean =>
  [...stoktan].some((x) => x !== '0' && (dugum === x || dugum.startsWith(`${x}.`)));

type OnizlemeDugumu = PatlatmaOnizlemeCevabi['dugumler'][number];
// Emir yalnız ürünün yürürlükteki revizyonundan açılır (emir-ac komutu da onu bulur); yoksa null.
// 3247 a: ürünün birden çok rotası varsa emir formunda "Rota" alanı; kullanıcı yürürlükte revizyonu olan başka rotayı seçebilir.
// 3411 a: varsayılan emir türünün yürürlükte rotasıdır; türün rotası yoksa ya da yürürlükte değilse Seri (Standart) gelir ve uyarı çıkar.
type UrunRotalari = Pick<UrunRevizyonlariCevabi, 'rotalar' | 'revizyonlar'>;
type UrunRotasi = UrunRevizyonlariCevabi['rotalar'][number];
export interface TurRotasi { rota: UrunRotasi; seriyeDustu: boolean; turunRotasi: UrunRotasi | null }
export function turRotasi(c: UrunRotalari, tur: string): TurRotasi | null {
  const standart = c.rotalar.find((r) => r.standart) ?? null;
  const turun = c.rotalar.find((r) => !r.standart && (r.emirTurleri as readonly string[]).includes(tur)) ?? null;
  const yururlukte = turun !== null && c.revizyonlar.some((r) => r.rotaId === turun.id && r.durum === 'yururlukte');
  const rota = turun !== null && (yururlukte || standart === null) ? turun : standart ?? c.rotalar[0] ?? null;
  if (rota === null) return null;
  return { rota, seriyeDustu: rota.standart && tur !== 'seri', turunRotasi: rota.standart ? turun : null };
}
export const seriyeDususMetni = (turAdi: string, turunRotasi: { ad: string } | null): string =>
  turunRotasi === null ? `${turAdi} türünün rotası yok` : `${turunRotasi.ad} rotası henüz yürürlükte değil`;

export interface EmirRotasi {
  secenekler: { deger: string; baslik: string }[];
  secili: string;
  revizyonId: number | null;
  ipucu: string;
  uyari: string | null;
  // 3411 a: emir Seri'ye düştüyse formdaki uyarı (hata değil; emir açılır).
  seriyeDusus: string | null;
}
export function emirRotasi(c: UrunRotalari | undefined, tur: string, turAdi: string, secilen: string): EmirRotasi | null {
  if (c === undefined || c.rotalar.length < 2) return null;
  const yururlukte = (id: number) => c.revizyonlar.find((r) => r.rotaId === id && r.durum === 'yururlukte') ?? null;
  const t = turRotasi(c, tur)!;
  const turun = t.rota;
  const secili = (secilen === '' ? undefined : c.rotalar.find((r) => String(r.id) === secilen)) ?? turun;
  const rev = yururlukte(secili.id);
  const seri = c.rotalar.find((r) => r.standart) ?? turun;
  return {
    secenekler: c.rotalar.filter((r) => r.id === secili.id || yururlukte(r.id) !== null).map((r) => {
      const y = yururlukte(r.id);
      return { deger: String(r.id), baslik: `${r.ad} · ${y === null ? 'yürürlükte değil' : `Rota ${y.harf}`}` };
    }),
    secili: String(secili.id),
    revizyonId: rev?.id ?? null,
    // Seri'ye düşüşte Seri "türün rotası" değildir: ipucu düşüşü söyler (ayrıntısı formdaki not kutusunda).
    ipucu: t.seriyeDustu
      ? (secili.id === turun.id ? `${turAdi} türü ${turun.ad} rotasından açılır` : `Elle seçildi; ${turAdi} türü ${turun.ad} rotasından açılır`)
      : (secili.id === turun.id ? `${turAdi} türünün rotası` : `Elle seçildi; ${turAdi} türünün rotası ${turun.ad}`),
    uyari: rev === null ? `${secili.ad} rotasının yürürlükte revizyonu yok; emri açmak için ${seri.ad} rotasını seçin.` : null,
    seriyeDusus: secili.id === turun.id && t.seriyeDustu && rev !== null
      ? `${seriyeDususMetni(turAdi, t.turunRotasi)}. Emir ${turun.ad} rotasıyla (Rota ${rev.harf}) açılır; emir ayrıntısında bu not kalır.` : null,
  };
}

// 3296: tek rotalı üründe formda salt okunur Rota satırı; emir her türde bu rotadan açılır. İki ya da daha çok rotada seçim emirRotasi'dir.
export function tekRotaMetni(c: Pick<UrunRevizyonlariCevabi, 'rotalar' | 'revizyonlar'> | undefined): string | null {
  if (c === undefined || c.rotalar.length !== 1) return null;
  const r = c.rotalar[0]!;
  const y = c.revizyonlar.find((x) => x.rotaId === r.id && x.durum === 'yururlukte');
  return `${r.ad} · ${y === undefined ? 'yürürlükte değil' : `Rota ${y.harf}`}`;
}

// 3578: bölmede partinin rotası. Parti rotası boşsa sunucunun kuralıyla aynı çözülür: tür ana emirle aynıysa (ya da türün rotası ana emrinkiyse)
// ana emrin rotası ve revizyonu kalır, değilse türün rotasının yürürlükteki revizyonu. Elle seçilen rota yalnız yürürlükte revizyonu olan
// ve boş seçeneğin rotasından başka bir rotadır. farkli: rota ana emrinkinden başka; parti o rotanın yürürlükteki revizyonundan ayrı emir olur
// (3296-2 a). Ana emrin rotası bilinmiyorsa (revizyon listede yok) farkli false kalır, karar sunucuda.
export interface AnaRota { rotaId: number; harf: string | null }
export interface PartiRotaSecimi {
  bosBaslik: string;
  secenekler: { deger: string; baslik: string }[];
  // Sonuçta kullanılacak rota; elle seçim (gönderilecek rotaId) yalnız secilenId doluyken vardır.
  rotaId: number; ad: string; harf: string | null; farkli: boolean; secilenId: number | null;
}
export function partiRotaSecimi(c: UrunRotalari | undefined, ana: AnaRota | null, anaTur: string, tur: string, secilen: string): PartiRotaSecimi | null {
  if (c === undefined || c.rotalar.length === 0) return null;
  const yururlukte = (id: number) => c.revizyonlar.find((r) => r.rotaId === id && r.durum === 'yururlukte') ?? null;
  const turun = turRotasi(c, tur)!.rota;
  const anaGibi = ana !== null && (tur === anaTur || ana.rotaId === turun.id);
  const bosRota = anaGibi ? c.rotalar.find((r) => r.id === ana.rotaId) ?? turun : turun;
  const bosHarf = anaGibi ? ana.harf : yururlukte(turun.id)?.harf ?? null;
  const metin = (ad: string, harf: string | null) => `${ad} · ${harf === null ? 'yürürlükte değil' : `Rota ${harf}`}`;
  const harfi = (id: number) => (ana !== null && id === ana.rotaId ? ana.harf : yururlukte(id)?.harf ?? null);
  const secenekler = c.rotalar.filter((r) => r.id !== bosRota.id && (yururlukte(r.id) !== null || r.id === ana?.rotaId))
    .map((r) => ({ deger: String(r.id), baslik: metin(r.ad, harfi(r.id)) }));
  const elle = secilen === '' ? undefined : c.rotalar.find((r) => String(r.id) === secilen && r.id !== bosRota.id && secenekler.some((s) => s.deger === secilen));
  const rota = elle ?? bosRota;
  const harf = elle === undefined ? bosHarf : harfi(elle.id);
  return {
    bosBaslik: `${anaGibi ? 'Ana emirle aynı' : 'Türün rotası'} (${metin(bosRota.ad, bosHarf)})`,
    secenekler, rotaId: rota.id, ad: rota.ad, harf, farkli: ana !== null && rota.id !== ana.rotaId, secilenId: elle?.id ?? null,
  };
}

// Bölmede partinin rotası ve (farklıysa) ayrı emrin adımları; ürünün rotaları okunamadıysa null. ana: emrin açıldığı rota (bilinmiyorsa null).
export interface BolmeTurRotasi extends PartiRotaSecimi { adimlar: EmirAdimi[] }
export function bolmeTurRotasi(
  d: Durum, c: UrunRotalari | undefined, o: Emir, ana: AnaRota | null, tur: string, secilen = '',
): BolmeTurRotasi | null {
  const s = partiRotaSecimi(c, ana, o.tur, tur, secilen);
  if (s === null || c === undefined) return null;
  const y = c.revizyonlar.find((r) => r.rotaId === s.rotaId && r.durum === 'yururlukte') ?? null;
  return { ...s, adimlar: y === null || !s.farkli ? [] : emirAdimlari(d, { ...o, rev: String(y.id), rotasiz: false }) };
}

// Emir ayrıntısında emrin açıldığı rota ve revizyonu (emrin revizyonundan); revizyon listede yoksa null.
export function anaRotasi(c: UrunRotalari | undefined, o: Pick<Emir, 'rev'>): AnaRota | null {
  const r = c === undefined || o.rev === null ? undefined : c.revizyonlar.find((x) => String(x.id) === o.rev);
  return r === undefined ? null : { rotaId: r.rotaId, harf: r.harf };
}
// Yeni emir formunda emrin açılacağı rota (Rota alanındaki seçim ya da türün rotası) ve yürürlükteki revizyonu.
export function yeniEmirAnaRotasi(c: UrunRotalari | undefined, tur: string, secilen: string): AnaRota | null {
  if (c === undefined || c.rotalar.length === 0) return null;
  const rotaId = c.rotalar.length < 2 ? c.rotalar[0]!.id : Number(emirRotasi(c, tur, tur, secilen)!.secili);
  return { rotaId, harf: c.revizyonlar.find((r) => r.rotaId === rotaId && r.durum === 'yururlukte')?.harf ?? null };
}
// Sonuç tablosunun ana emir satırı: "Rota adı · Rota X".
export function anaRotaMetni(c: UrunRotalari | undefined, ana: AnaRota | null): string | null {
  const r = ana === null ? undefined : c?.rotalar.find((x) => x.id === ana.rotaId);
  return ana === null || r === undefined ? null : `${r.ad} · ${ana.harf === null ? 'yürürlükte değil' : `Rota ${ana.harf}`}`;
}

export function yururlukteRevizyonId(d: Pick<DurumCevabi, 'routeRevs'>, urunId: string): number | null {
  const r = (d.routeRevs ?? []).find((x) => x.itemId === urunId && x.status === 'yururlukte' && x.rotaStandart !== false);
  return r === undefined ? null : Number(r.id);
}

export interface CokKatmanOzeti { parca: number; kokAdim: number; altAdim: number; stoktan: OnizlemeDugumu[]; gonderilecek: string[] }
export function cokKatmanOzeti(dugumler: readonly OnizlemeDugumu[], stoktan: ReadonlySet<string>): CokKatmanOzeti {
  const ustSecilen = dugumler.filter((d) => d.dugum !== '0' && stoktan.has(d.dugum) && !stoktanCikar(d.dugum.split('.').slice(0, -1).join('.'), stoktan));
  const kalan = dugumler.filter((d) => !stoktanCikar(d.dugum, stoktan));
  return {
    parca: kalan.length,
    kokAdim: kalan.filter((d) => d.dugum === '0').reduce((t, d) => t + d.adimlar.length, 0),
    altAdim: kalan.filter((d) => d.dugum !== '0').reduce((t, d) => t + d.adimlar.length, 0),
    stoktan: ustSecilen,
    gonderilecek: ustSecilen.map((d) => d.dugum),
  };
}

// Alt parçanın emir adedinde gereken miktarı (kök başına x emir adedi); çok katmanlı tablo ve 3843 uyarısı aynı sayıyı gösterir.
export const dugumGereken = (kokBasina: string, miktar: number): number => Math.round(Number(kokBasina) * miktar * 10_000) / 10_000;

// 3843 a: kendi rotası olan yarı mamulün serbest stoğu emre yetmiyorsa tek katmanlı emirde üretilmez, adım girdiyi bekler. Yalnız birinci
// kat alt parçalar sayılır (alttakiler üstleri üretilirse onların rotasıyla gelir). Aynı malzeme birden çok adımda girdiyse gereken toplanır.
// Adet tam sayı değilse ya da stok okunamıyorsa o parça sayılmaz: yanlış uyarı yerine sessiz kalır.
export interface YariMamulEksigi { malzemeId: number; kod: string | null; ad: string; gereken: number; stok: number; eksik: number }
export function yariMamulEksikleri(
  dugumler: readonly OnizlemeDugumu[], miktar: number | null, stokOku: (malzemeId: number) => number | null,
): YariMamulEksigi[] {
  if (miktar === null || !Number.isInteger(miktar) || miktar <= 0) return [];
  const toplam = new Map<number, { d: OnizlemeDugumu; gereken: number }>();
  for (const d of dugumler) {
    if (d.katman !== 1) continue;
    const g = dugumGereken(d.kokBasina, miktar);
    if (!Number.isFinite(g)) continue;
    const v = toplam.get(d.malzeme.id);
    toplam.set(d.malzeme.id, { d: v?.d ?? d, gereken: (v?.gereken ?? 0) + g });
  }
  const sonuc: YariMamulEksigi[] = [];
  for (const [id, { d, gereken }] of toplam) {
    const stok = stokOku(id);
    if (stok === null || !Number.isFinite(stok)) continue;
    const eksik = Math.round((gereken - Math.max(0, stok)) * 10_000) / 10_000;
    if (eksik > 0) sonuc.push({ malzemeId: id, kod: d.malzeme.stokKodu ?? null, ad: d.malzeme.ad, gereken, stok, eksik });
  }
  return sonuc;
}

// Çok katmanlı emirde adımın düğümü (1476-F C, 1553): emirdeki op numarası alt düğümün adımıysa dal adı ("K1.2"), düğüm ürünü ve rotadaki
// op numarası; kök adımı ya da tek katmanlı emirde null. Dal adı rota modülünün kuralıyla aynıdır ("0.1.2" -> "K1.2").
export interface AdimDugumu { dal: string; itemId: string; kaynakOpNo: number }
export function adimDugumu(o: Pick<Emir, 'dugumler'>, opNo: number): AdimDugumu | null {
  for (const d of o.dugumler ?? []) {
    if (d.dugum === '0') continue;
    const a = d.adimlar.find((x) => x.opNo === opNo);
    if (a) return { dal: `K${d.dugum.slice(2)}`, itemId: d.itemId, kaynakOpNo: a.kaynakOpNo };
  }
  return null;
}

// Çok katmanlı emrin alt düğüm adımları (1476-F C): emirAdimlari yalnız kökün rotasını verir (durum anahtarı kökün rota yeridir), alt
// adımlar ayrıca, iş sırasıyla (alt önce) gösterilir. Adı, operasyonu ve istasyonu düğüm ürününün yürürlükteki rotasından okunur; rotada
// bulunmazsa ad "OP <rotadaki no>" yazılır, alan uydurulmaz. Durum emrin kendi kaydındandır. sira 0: kök sırasına girmez.
export function altDugumAdimlari(d: Pick<Durum, 'routes'>, o: Pick<Emir, 'dugumler'>): EmirAdimi[] {
  return (o.dugumler ?? []).filter((g) => g.dugum !== '0').flatMap((g) => g.adimlar.map((a) => {
    const r = d.routes?.[g.itemId]?.steps.find((s) => s.opNo === a.kaynakOpNo);
    return { sira: 0, opNo: a.opNo, ad: r?.name ?? `OP ${String(a.kaynakOpNo)}`, opId: r?.opId ?? null, stationId: r?.stationId ?? null, durum: a.durum };
  }));
}

// 2547 eki, 2561 a: sahipsiz statülü stok tabloya eklenir. Satır statüleriyle eşleşir: serbest ve şartlı sahipsiz miktar toplanır (plan da
// bunları sayar), karar bekleyen ayrı toplanır; kaynak emir ve son hareket en yeni hareketli satırdandır. Statüsü olan satırda eşleşme yoksa sahipsiz
// 0'dır (stok o statüde tamamen açık emirlere ayrılmış); statüsüz satırda null. Tabloda karşılığı olmayan sahipsiz statü kendi satırı olur.
// Liste okunamadıysa (null) alanlar null kalır, sıfır uydurulmaz.
export type SahipsizSatir = SahipsizStatuluCevabi['satirlar'][number];
const KULLANILABILIR: ReadonlySet<string> = new Set(['serbest', 'sartli']);

// Atölye notu: tablo son harekete ya da sahipsiz miktara göre sıralanabilir; boş değer her yönde sonda kalır. Sıralama yoksa satırlar olduğu gibi.
export function stokSurecSirala(satirlar: readonly StokSurecSatiri[], siralama: { alan: string; yon: 'artan' | 'azalan' } | null): StokSurecSatiri[] {
  if (siralama === null || (siralama.alan !== 'sonHareket' && siralama.alan !== 'sahipsiz')) return [...satirlar];
  const deger = (s: StokSurecSatiri): string | number | null => (siralama.alan === 'sonHareket' ? s.sonHareket ?? null : s.sahipsiz ?? null);
  const yon = siralama.yon === 'artan' ? 1 : -1;
  return [...satirlar].sort((a, b) => {
    const x = deger(a); const y = deger(b);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return (x < y ? -1 : x > y ? 1 : 0) * yon;
  });
}
export function sahipsizEkle(satirlar: readonly StokSurecSatiri[], sahipsiz: readonly SahipsizSatir[] | null, okuma: StokOkumasi | null): StokSurecSatiri[] {
  if (sahipsiz === null) return satirlar.map((s) => ({ ...s, sahipsiz: null, kararBekleyen: null, kaynakEmir: null, sonHareket: null }));
  const kullanilan = new Set<number>();
  const ozet = (liste: readonly SahipsizSatir[]) => {
    const son = [...liste].filter((x) => (x.sonHareket ?? null) !== null).sort((a, b) => (b.sonHareket ?? '').localeCompare(a.sonHareket ?? ''))[0];
    const kaynak = son ?? liste.find((x) => (x.kaynakEmirId ?? null) !== null);
    return {
      sahipsiz: liste.filter((x) => KULLANILABILIR.has(x.kaliteDurumu)).reduce((t, x) => t + Number(x.sahipsiz), 0),
      kararBekleyen: liste.filter((x) => x.kaliteDurumu === 'karar_bekliyor').reduce((t, x) => t + Number(x.sahipsiz), 0),
      kaynakEmir: kaynak && (kaynak.kaynakEmirId ?? null) !== null ? { id: kaynak.kaynakEmirId as number, no: kaynak.kaynakEmirNo ?? null } : null,
      sonHareket: son?.sonHareket ?? null,
    };
  };
  const sonuc = satirlar.map((s) => {
    if (s.statuIdler.length === 0) return { ...s, sahipsiz: null, kararBekleyen: null, kaynakEmir: null, sonHareket: null };
    const eslesen = sahipsiz.filter((x) => s.statuIdler.includes(x.statuId) && (s.kart === null || x.malzemeId === s.kart.kayitNo));
    eslesen.forEach((x) => { kullanilan.add(sahipsiz.indexOf(x)); });
    return { ...s, ...ozet(eslesen) };
  });
  const artan = new Map<string, SahipsizSatir[]>();
  sahipsiz.forEach((x, i) => {
    if (kullanilan.has(i)) return;
    const k = `x${String(x.malzemeId)}|${String(x.statuId)}`;
    artan.set(k, [...(artan.get(k) ?? []), x]);
  });
  for (const [k, liste] of artan) {
    const x = liste[0]!;
    sonuc.push({
      anahtar: k, urunId: null, opNo: null, kart: null, statuIdler: [x.statuId], statu: statuAdi(okuma, x.statuId), depoda: null, emirlere: null, fark: null, emirler: '',
      malzemeMetni: [x.malzemeKod, x.malzemeAd].filter(Boolean).join(' ') || `Malzeme ${String(x.malzemeId)}`, ...ozet(liste),
    });
  }
  return sonuc;
}

// 2571: iş emrinin süre özeti adımın satırında. Ölçülemeyen süre "–" ile ve nedeniyle yazılır (sıfır uydurulmaz); nedenler arkon'un
// "Süre ölçülmedi" metinleriyle aynı dildedir (2567).
export interface AdimSureOzeti { saglam: number; hurda: number; hazirlikDk: number | null; brutBirimDk: number | null; netBirimDk: number | null }
export function sureOzetiNedenleri(o: AdimSureOzeti): { hazirlik: string | null; islem: string | null } {
  const islem = o.netBirimDk !== null ? null
    : o.saglam === 0 && o.hurda === 0 ? 'Sayım yok: işlem süresi ölçülmedi'
      : o.saglam === 0 ? 'Sağlam sayım yok: işlem süresi ölçülmedi' : 'İşlem süresi ölçülmedi';
  return { hazirlik: o.hazirlikDk === null ? 'Ayar basılmadı: hazırlık ölçülmedi' : null, islem };
}

// 3411 a: Seri dışı türdeki emir Seri (Standart) rotanın revizyonundan açıldıysa emir ayrıntısında not kalır (türün yürürlükte rotası
// yoktu ya da Seri elle seçildi). Not yalnız ürünün bu türe bağlı rotası varsa çıkar: türün rotası hiç yoksa Seri zaten olağan yoldur.
// Ürünün rotaları okunmadıysa, rotasız emirde ve revizyonu okunamayan emirde not yoktur.
export function seriRotasiNotu(
  d: Pick<DurumCevabi, 'routeRevs'>, o: { tur: string; rev: string | null; rotasiz?: boolean | undefined }, rotalar: UrunRotalari['rotalar'] | undefined,
): string | null {
  if (o.rotasiz === true || o.rev === null || o.tur === 'seri') return null;
  if (!(rotalar ?? []).some((r) => !r.standart && (r.emirTurleri as readonly string[]).includes(o.tur))) return null;
  const turAdi = (EMIR_TURU_ADLARI as Record<string, string>)[o.tur] ?? o.tur;
  const rev = d.routeRevs?.find((r) => r.id === o.rev);
  if (rev === undefined || rev.rotaStandart === false) return null;
  return `${turAdi} emri Seri rotasıyla açıldı (Rota ${rev.no}); ${turAdi} türünün kendi rotası kullanılmadı.`;
}

// 4309 D2b: seviyeyle çok katmanlı emirde seçilen seviyenin altında kalan (kesilen) rotalı parçalar. Patlatma önizlemesi seviyesizdir; katmanı
// seviyeden derin her düğüm kesilendir (sunucu kesilenDugumler ile aynı kural). Stoktan seçilen düğümün içindekiler ana emre de girmez, ayrı
// emir de açılamaz (sunucu 422); listede yoktur. Sıra ağaç sırasıdır.
export const patlatmaDerinligi = (o: Pick<PatlatmaOnizlemeCevabi, 'derinlik' | 'dugumler'>): number =>
  o.derinlik ?? o.dugumler.reduce((m, d) => Math.max(m, d.katman), 0);
const yolSayilari = (d: string): number[] => d.split('.').map(Number);
const agacKarsilastir = (a: OnizlemeDugumu, b: OnizlemeDugumu): number => {
  const x = yolSayilari(a.dugum); const y = yolSayilari(b.dugum);
  for (let i = 0; i < Math.min(x.length, y.length); i += 1) if (x[i] !== y[i]) return (x[i] ?? 0) - (y[i] ?? 0);
  return x.length - y.length;
};
export function kesilenDugumler(dugumler: readonly OnizlemeDugumu[], seviye: number | null, stoktan: ReadonlySet<string>): OnizlemeDugumu[] {
  if (seviye === null) return [];
  return dugumler.filter((d) => d.katman > seviye && !stoktanCikar(d.dugum, stoktan)).sort(agacKarsilastir);
}
// Seviye ya da stoktan seçimi değişince artık kesilmeyen düğümün ayrı emir seçimi düşer; kalanlar korunur.
export const ayriSecimiSuz = (secim: ReadonlySet<string>, kesilen: readonly OnizlemeDugumu[]): Set<string> =>
  new Set(kesilen.filter((d) => secim.has(d.dugum)).map((d) => d.dugum));

// Satır başına ara hal (statülü, açık hiçbir emre ayrılmamış, kullanılabilir kalite) stoğu en çok bu kadar statüyle yazılır; fazlası "+N statü".
export const ARA_HAL_STATU = 3;
export interface KesilenSatir {
  dugum: OnizlemeDugumu;
  // "K1 OP 1020 için": parçayı tüketen dal ve o adımın emirdeki numarası.
  besledigi: string | null;
  gereken: number | null;
  // Direkt stok: kartın serbest (statüsüz, kullanılabilir) stoğu. Ara hal: statü adı ve miktarı. Okunamıyorsa ya da bakiye yoksa null (sıfır
  // uydurulmaz).
  direkt: number | null;
  araHal: { statu: string; miktar: number }[] | null;
  araHalToplam: number | null;
  fazlaStatu: number;
  // Serbest stok gerekeni karşılamıyor: satır uyarı tonunda; kutu kendiliğinden seçilmez (3977 b).
  yetmez: boolean;
}
export function kesilenSatirlar(
  kesilen: readonly OnizlemeDugumu[], miktar: number | null, direkt: (malzemeId: number) => number | null,
  sahipsiz: readonly SahipsizSatir[] | null, statuAdi: (statuId: number) => string,
): KesilenSatir[] {
  return kesilen.map((d) => {
    const gereken = miktar === null ? null : dugumGereken(d.kokBasina, miktar);
    const s = direkt(d.malzeme.id);
    let araHal: KesilenSatir['araHal'] = null;
    if (sahipsiz !== null) {
      const statu = new Map<number, number>();
      for (const x of sahipsiz) {
        if (x.malzemeId !== d.malzeme.id || !KULLANILABILIR.has(x.kaliteDurumu)) continue;
        statu.set(x.statuId, (statu.get(x.statuId) ?? 0) + Number(x.sahipsiz));
      }
      const liste = [...statu].filter(([, m]) => m > 0).sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([id, m]) => ({ statu: statuAdi(id), miktar: m }));
      araHal = liste.length === 0 ? null : liste;
    }
    const t = d.tuketen;
    return {
      dugum: d,
      besledigi: t === null ? null : `${t.dal ?? 'Kök'} OP ${String(t.emirOpNo)} için`,
      gereken, direkt: s,
      araHal: araHal === null ? null : araHal.slice(0, ARA_HAL_STATU),
      araHalToplam: araHal === null ? null : araHal.reduce((x, y) => x + y.miktar, 0),
      fazlaStatu: araHal === null ? 0 : Math.max(0, araHal.length - ARA_HAL_STATU),
      yetmez: gereken !== null && s !== null && Math.max(s, 0) < gereken,
    };
  });
}

// Emir açmadan önceki özet (Risk p3 deseni): gövdeye giden ayrı emir kümesiyle aynı satırlardan kurulur. Seçilen parça stokta serbest ya da
// ara halde varsa uyarı yazılır, açılış durmaz (Uyarıyla geç).
export interface AyriEmirOzeti { secilen: KesilenSatir[]; secilmeyen: KesilenSatir[]; gonderilecek: string[]; uyarilar: string[] }
const parcaKodu = (d: OnizlemeDugumu): string => d.malzeme.stokKodu ?? d.malzeme.ad;
export function ayriEmirOzeti(satirlar: readonly KesilenSatir[], secim: ReadonlySet<string>): AyriEmirOzeti {
  const secilen = satirlar.filter((s) => secim.has(s.dugum.dugum));
  const uyarilar = secilen.flatMap((s) => {
    const bulunan = [
      ...(s.direkt !== null && s.direkt > 0 ? [`stokta ${sayi(s.direkt)}`] : []),
      ...(s.araHalToplam !== null && s.araHalToplam > 0 ? [`ara halde ${sayi(s.araHalToplam)}`] : []),
    ];
    return bulunan.length === 0 ? [] : [`${parcaKodu(s.dugum)} ${bulunan.join(', ')} var; yine de ayrı emir açılır.`];
  });
  return { secilen, secilmeyen: satirlar.filter((s) => !secim.has(s.dugum.dugum)), gonderilecek: secilen.map((s) => s.dugum.dugum), uyarilar };
}
export const ayriEmirMetni = (o: AyriEmirOzeti): string =>
  `${String(o.secilen.length)} parça için ayrı emir açılacak: ${o.secilen.map((s) => parcaKodu(s.dugum)).join(', ')}`;

// Gövde ve ekran aynı hesaptan (Risk p3): seviye seçiliyse ana emre seviyeye kadar olan düğümler girer; stoktan seçimi yalnız onlardan
// gider (seviyenin altındaki eski seçim gönderilmez, Tüm katlara dönünce yeniden geçerli olur). Ayrı emir kümesi o an kesilen düğümlerle
// kesişimdir.
export function cokKatmanGonderimi(
  dugumler: readonly OnizlemeDugumu[], s: { stoktan: ReadonlySet<string>; seviye?: number | null | undefined; ayri?: ReadonlySet<string> | undefined },
): { ozet: CokKatmanOzeti; seviye: number | null; kesilen: OnizlemeDugumu[]; ayri: string[] } {
  const seviye = s.seviye ?? null;
  const ozet = cokKatmanOzeti(seviye === null ? dugumler : dugumler.filter((d) => d.katman <= seviye), s.stoktan);
  const kesilen = kesilenDugumler(dugumler, seviye, new Set(ozet.gonderilecek));
  return { ozet, seviye, kesilen, ayri: [...ayriSecimiSuz(s.ayri ?? new Set(), kesilen)] };
}
