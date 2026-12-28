// Proje maliyet kuralları (197 a, 194 a). Saf: veritabanı ve saat yok. Tutarlar TRY, KDV hariç; tarihler tesis günü (YYYY-AA-GG).
import { aylikFaizdenGunluk } from '#paylasilan/sozlesme/finansman.ts';
import { MALIYET_KALEMLERI } from '#paylasilan/sozlesme/proje-maliyet.ts';
import type { EksikVeri, HedefYuzdesiCevabi, HedefYuzdesiNedeni, KalemSatiri, MaliyetKalemi, ProjeMaliyetCevabi, SapanIsEmri } from '#paylasilan/sozlesme/proje-maliyet.ts';

export const SAPAN_IS_EMRI_SAYISI = 5;
// Sipariş tavanı boşken plan motoru da %10 kullanır (plan/motor/engine.betik CEZA_TAVANI_VARSAYILAN); rapor ile motor aynı
// sipariş için aynı cezayı vermeli.
export const CEZA_TAVANI_VARSAYILAN = 10;

// Anahtarı olmayan kalem o kayıtta yoktur (sıfır); null bilinmiyor demektir ve toplamı bozar.
export type KalemTutarlari = Partial<Record<MaliyetKalemi, number | null>>;

// Hesapta kullanılan ücretler: defter satırında saklanır (199 a), ücret sonradan değişse de dondurulan hesap açıklanabilir kalır.
export interface Ucretler {
  istasyonSaat?: number | null;
  kisiSaat?: { kisiId: number; saatMaliyeti: number | null }[];
  fason?: { tutar: string; paraBirimi: string }[];
  malzeme?: { malzemeId: number; birimMaliyet: number | null }[];
  genelGider?: GenelGiderOraniGirdisi | null;
}

export type FasonEksigi = Extract<EksikVeri, 'fason_siparisi_yok' | 'kur_yok'>;
export interface MaliyetKaydi {
  // Üretim emri düzeyindeki kayıt (malzeme) iş emrine bağlı değildir; sapan iş emirleri tablosuna girmez, üretim emriyle dondurulur (4116).
  isEmri: { isEmriId: number; emirNo: string; opNo: number; istasyonAd: string | null; bitisZamani: string | null } | null;
  uretimEmriId?: number;
  // Malzeme kaydında müşterinin malzemesi var; onun payı tutarda sıfırdır.
  musteriMalzemesi?: boolean;
  ucretler: Ucretler;
  bitti: boolean;
  adet: number;
  saglam: number | null;
  // Planın düştüğü gün (plan bitişi); yoksa haftalık eğriye girmez.
  planTarihi: string | null;
  // Gerçekleşenin düştüğü gün: bitiş ya da açık işte bugün.
  gercekTarihi: string | null;
  plan: KalemTutarlari;
  gercek: KalemTutarlari;
  // 4897: fason tutarının neden bilinmediği; tutar biliniyorsa yoktur. Uyarı defter uygulandıktan sonraki kayıttan üretilir.
  fasonEksigi?: FasonEksigi;
  // 2661 a: kaydın genel gider tutarı gizli aylık orandan geldi; dışarı çıkan pay ve toplamlar maskelenir (gizliMaskele).
  genelGiderGizli?: true;
}

// PM-01: süre x saat maliyeti. Süre ya da maliyet bilinmiyorsa null.
export function saatTutari(dakika: number | null, saatMaliyeti: number | null): number | null {
  return dakika === null || saatMaliyeti === null ? null : (dakika / 60) * saatMaliyeti;
}

// PM-01: kişi başına katılım dakikası x o kişinin saat maliyeti; birinin maliyeti bilinmiyorsa toplam da bilinmez.
// Katılımı olmayan iş emrinde işçilik yoktur (sıfır, bilinmiyor değil).
export function iscilikTutari(katilimlar: readonly { dakika: number; saatMaliyeti: number | null }[]): number | null {
  let toplam = 0;
  for (const k of katilimlar) {
    const t = saatTutari(k.dakika, k.saatMaliyeti);
    if (t === null) return null;
    toplam += t;
  }
  return toplam;
}

// PM-02: tamamlanma oranı. Bitmiş iş 1; açık işte sağlam / adet (0..1); sayımı yoksa 0.
export function tamamlanmaOrani(k: Pick<MaliyetKaydi, 'bitti' | 'adet' | 'saglam'>): number {
  if (k.bitti) return 1;
  if (k.saglam === null || !(k.adet > 0)) return 0;
  return Math.min(1, Math.max(0, k.saglam / k.adet));
}

const kalemDegeri = (t: KalemTutarlari, kalem: MaliyetKalemi): number | null => (kalem in t ? t[kalem] ?? null : 0);

// PM-03: bir kayıtta planı ya da gerçekleşeni bilinmeyen kalem toplamlara girmez; iki taraf aynı kalemlerle karşılaştırılır.
export function eksikKalemler(kayitlar: readonly MaliyetKaydi[]): MaliyetKalemi[] {
  return MALIYET_KALEMLERI.filter((kalem) => kayitlar.some((k) => kalemDegeri(k.plan, kalem) === null || kalemDegeri(k.gercek, kalem) === null));
}

// 4118 a: katkıya giren kalemler. Bitmiş kayıtta kalan plan yoktur; planı bilinmeyen kalem (işçilik, PM-B10) katkıyı bozmaz, gerçekleşeni
// yeter. Açık kayıtta planı ya da herhangi bir kayıtta gerçekleşeni bilinmeyen kalem girmez.
export function katkiKalemleri(kayitlar: readonly MaliyetKaydi[]): MaliyetKalemi[] {
  return MALIYET_KALEMLERI.filter((kalem) => kayitlar.every((k) => kalemDegeri(k.gercek, kalem) !== null && (k.bitti || kalemDegeri(k.plan, kalem) !== null)));
}

export interface KayitToplami { plan: number; gerceklesen: number; bugunePlan: number; kalanPlan: number }

// PM-04: kaydın dahil kalemlerdeki toplamı. Bugüne kadarki plan = plan x tamamlanma; kalan = plan - bugüne kadarki.
export function kayitToplami(k: MaliyetKaydi, dahil: readonly MaliyetKalemi[]): KayitToplami {
  const oran = tamamlanmaOrani(k);
  let plan = 0;
  let gerceklesen = 0;
  for (const kalem of dahil) {
    plan += kalemDegeri(k.plan, kalem) ?? 0;
    gerceklesen += kalemDegeri(k.gercek, kalem) ?? 0;
  }
  return { plan, gerceklesen, bugunePlan: plan * oran, kalanPlan: plan * (1 - oran) };
}

// 4322 D3: telafi emirlerinin (hurda/red yeniden üretimi) payı; toplamlara dahildir, yalnız ayrıca gösterilir. Telafi emri yoksa null;
// toplam bilinmiyorsa (gostergeler null) tutarlar da null. Bekleme finansmanı proje düzeyindedir, paya girmez.
export function telafiPayi(
  kayitlar: readonly MaliyetKaydi[], isEmriEmri: ReadonlyMap<number, number>, telafiEmirleri: ReadonlySet<number>, dahil: readonly MaliyetKalemi[],
  toplamBilinir: boolean,
): { emirSayisi: number; plan: number | null; gerceklesen: number | null } | null {
  if (telafiEmirleri.size === 0) return null;
  const emri = (k: MaliyetKaydi): number | undefined => (k.isEmri === null ? k.uretimEmriId : isEmriEmri.get(k.isEmri.isEmriId));
  let plan = 0;
  let gerceklesen = 0;
  for (const k of kayitlar) {
    const e = emri(k);
    if (e === undefined || !telafiEmirleri.has(e)) continue;
    const t = kayitToplami(k, dahil);
    plan += t.plan;
    gerceklesen += t.gerceklesen;
  }
  return { emirSayisi: telafiEmirleri.size, plan: toplamBilinir ? plan : null, gerceklesen: toplamBilinir ? gerceklesen : null };
}

const bolum = (pay: number, payda: number): number | null => (payda > 0 ? pay / payda : null);

// PM-05: kalem kırılımı. Kalemin planı ya da gerçekleşeni bir kayıtta bilinmiyorsa o taraf null; sapma oranı bugüne kadarki plana göre.
// Kayıt yoksa bütün kalemler bilinmez (sıfır uydurulmaz).
export function kalemKirilimi(kayitlar: readonly MaliyetKaydi[]): KalemSatiri[] {
  if (kayitlar.length === 0) return MALIYET_KALEMLERI.map((kalem) => ({ kalem, plan: null, gerceklesen: null, sapmaOrani: null }));
  return MALIYET_KALEMLERI.map((kalem) => {
    let plan: number | null = 0;
    let bugune: number | null = 0;
    let gerceklesen: number | null = 0;
    for (const k of kayitlar) {
      const p = kalemDegeri(k.plan, kalem);
      const g = kalemDegeri(k.gercek, kalem);
      plan = plan === null || p === null ? null : plan + p;
      bugune = bugune === null || p === null ? null : bugune + p * tamamlanmaOrani(k);
      gerceklesen = gerceklesen === null || g === null ? null : gerceklesen + g;
    }
    const sapmaOrani = bugune === null || gerceklesen === null ? null : bolum(gerceklesen - bugune, bugune);
    return { kalem, plan, gerceklesen, sapmaOrani };
  });
}

const GUN_MS = 86_400_000;
const gunSayisi = (tarih: string): number => Date.parse(`${tarih}T00:00:00Z`) / GUN_MS;
const gundenTarih = (gun: number): string => new Date(gun * GUN_MS).toISOString().slice(0, 10);

// Haftanın pazartesisi (ISO hafta).
export function haftaBasi(tarih: string): string {
  const gun = gunSayisi(tarih);
  // 1970-01-01 perşembedir: pazartesiye uzaklık (gun + 3) mod 7.
  return gundenTarih(gun - (((gun + 3) % 7) + 7) % 7);
}

// PM-06: haftalık birikimli eğri. Plan plan tarihinin haftasına, gerçekleşen gerçek tarihinin haftasına düşer; tarihi olmayan
// taraf eğriye girmez. İlk haftadan son haftaya boşluksuz.
export function haftalikBirikim(kayitlar: readonly MaliyetKaydi[], dahil: readonly MaliyetKalemi[]): { hafta: string; planBirikimli: number; gerceklesenBirikimli: number }[] {
  const plan = new Map<string, number>();
  const gercek = new Map<string, number>();
  for (const k of kayitlar) {
    const t = kayitToplami(k, dahil);
    if (k.planTarihi !== null) plan.set(haftaBasi(k.planTarihi), (plan.get(haftaBasi(k.planTarihi)) ?? 0) + t.plan);
    if (k.gercekTarihi !== null) gercek.set(haftaBasi(k.gercekTarihi), (gercek.get(haftaBasi(k.gercekTarihi)) ?? 0) + t.gerceklesen);
  }
  const haftalar = [...plan.keys(), ...gercek.keys()].sort();
  const ilk = haftalar[0];
  const son = haftalar.at(-1);
  if (ilk === undefined || son === undefined) return [];
  const sonuc: { hafta: string; planBirikimli: number; gerceklesenBirikimli: number }[] = [];
  let p = 0;
  let g = 0;
  for (let gun = gunSayisi(ilk); gun <= gunSayisi(son); gun += 7) {
    const hafta = gundenTarih(gun);
    p += plan.get(hafta) ?? 0;
    g += gercek.get(hafta) ?? 0;
    sonuc.push({ hafta, planBirikimli: p, gerceklesenBirikimli: g });
  }
  return sonuc;
}

// PM-07: tahmini bitiş. Açık iş varsa açık işlerin en geç plan tarihi ile bugünün büyüğü; hepsi bittiyse en geç gerçek tarih.
// Kayıt yoksa ya da açık işin plan tarihi hiç yoksa bilinmez.
export function tahminiBitis(kayitlar: readonly MaliyetKaydi[], bugun: string): string | null {
  if (kayitlar.length === 0) return null;
  const aciklar = kayitlar.filter((k) => !k.bitti);
  if (aciklar.length > 0) {
    const planlar = aciklar.flatMap((k) => (k.planTarihi === null ? [] : [k.planTarihi])).sort();
    const enGec = planlar.at(-1);
    if (enGec === undefined) return null;
    return enGec > bugun ? enGec : bugun;
  }
  return kayitlar.flatMap((k) => (k.gercekTarihi === null ? [] : [k.gercekTarihi])).sort().at(-1) ?? null;
}

// PM-08: gecikme günü = tahmini bitiş - termin, en az 0.
export function gecikmeGunu(bitis: string | null, termin: string | null): number | null {
  return bitis === null || termin === null ? null : Math.max(0, Math.round(gunSayisi(bitis) - gunSayisi(termin)));
}

// PM-09 (194 a): kâr riski = katkı payı x günlük oran x gecikme günü. Zarardaki işin kâr riski sıfırdır (kaybedecek kâr yok).
export function karRiski(katkiPayi: number | null, gunlukOranYuzde: number, gecikme: number | null): number | null {
  return katkiPayi === null || gecikme === null ? null : Math.max(0, katkiPayi) * (gunlukOranYuzde / 100) * gecikme;
}

// PM-10: gecikme cezası = gelir x günlük ceza yüzdesi x gün; gelirin tavan yüzdesini aşmaz, tavan boşsa %10. Oran yoksa bilinmez.
export function gecikmeCezasi(gelir: number | null, cezaOraniGun: number | null, tavanOrani: number | null, gecikme: number | null): number | null {
  if (gelir === null || cezaOraniGun === null || gecikme === null) return null;
  const ceza = gelir * (cezaOraniGun / 100) * gecikme;
  return Math.min(ceza, gelir * ((tavanOrani ?? CEZA_TAVANI_VARSAYILAN) / 100));
}

// PM-11: en çok sapan iş emirleri: sapma = gerçekleşen - bugüne kadarki plan (dahil kalemlerde), yalnız artı sapma, büyükten
// küçüğe. Neden, kayıttaki en büyük artı sapmalı kalemdir.
export function sapanIsEmirleri(kayitlar: readonly MaliyetKaydi[], dahil: readonly MaliyetKalemi[], sinir = SAPAN_IS_EMRI_SAYISI): SapanIsEmri[] {
  const sonuc: SapanIsEmri[] = [];
  for (const k of kayitlar) {
    if (k.isEmri === null) continue;
    const t = kayitToplami(k, dahil);
    const sapma = t.gerceklesen - t.bugunePlan;
    if (!(sapma > 0)) continue;
    const oran = tamamlanmaOrani(k);
    let neden: MaliyetKalemi | null = null;
    let enBuyuk = 0;
    for (const kalem of dahil) {
      const s = (kalemDegeri(k.gercek, kalem) ?? 0) - (kalemDegeri(k.plan, kalem) ?? 0) * oran;
      if (s > enBuyuk) { enBuyuk = s; neden = kalem; }
    }
    if (neden === null) continue;
    sonuc.push({ ...k.isEmri, plan: t.bugunePlan, gerceklesen: t.gerceklesen, sapma, neden });
  }
  return sonuc.sort((a, b) => b.sapma - a.sapma || a.isEmriId - b.isEmriId).slice(0, sinir);
}

export interface Gostergeler {
  plan: number | null;
  gerceklesen: number | null;
  bugunePlan: number | null;
  kalanPlan: number | null;
  hedef: number | null;
  sapma: number | null;
  katkiPayi: number | null;
  katkiOrani: number | null;
  planlananKatkiOrani: number | null;
}

// PM-12: göstergeler. Hedef = bütçe, yoksa plan. Katkı payı = gelir - (gerçekleşen + kalan plan); oranlar gelire bölünür.
// 4118 a: katkı `katkiTam` ile ve katkiKalemleri üzerinden hesaplanır: bütün kayıtları bitmiş projede planı olmayan işçilik gerçekleşeniyle girer.
// Kayıt yoksa maliyet bilinmez (sıfır proje maliyeti uydurulmaz). Maliyet tam değilse (bir kalem bilinmiyor) katkı bilinmez: eksik
// maliyetle katkı gelirin tamamına yaklaşır ve yanıltır (#10).
export function gostergeler(
  kayitlar: readonly MaliyetKaydi[], dahil: readonly MaliyetKalemi[], gelir: number | null, butce: number | null, tam: boolean,
  katkiTam: boolean = tam,
): Gostergeler {
  // 3765 (CLAUDE.md kural 5): maliyet tam değilken toplama giren kalemlerin hiçbirinde tutar yoksa toplam bilinmez; dahil kalemlerin
  // sıfırı "proje maliyeti 0 TL" diye gösterilmez. Bütün kalemler bilinip sıfırsa toplam gerçekten sıfırdır.
  const tutarVar = kayitlar.some((k) => dahil.some((kalem) => (kalemDegeri(k.plan, kalem) ?? 0) !== 0 || (kalemDegeri(k.gercek, kalem) ?? 0) !== 0));
  if (kayitlar.length === 0 || (!tam && !tutarVar)) {
    const katkiYok = { plan: null, gerceklesen: null, bugunePlan: null, kalanPlan: null, sapma: null, katkiPayi: null, katkiOrani: null };
    const planlanan = gelir !== null && butce !== null ? bolum(gelir - butce, gelir) : null;
    return { ...katkiYok, hedef: butce, planlananKatkiOrani: planlanan };
  }
  const t = kayitlar.map((k) => kayitToplami(k, dahil)).reduce(
    (a, b) => ({ plan: a.plan + b.plan, gerceklesen: a.gerceklesen + b.gerceklesen, bugunePlan: a.bugunePlan + b.bugunePlan, kalanPlan: a.kalanPlan + b.kalanPlan }),
    { plan: 0, gerceklesen: 0, bugunePlan: 0, kalanPlan: 0 },
  );
  const hedef = butce ?? t.plan;
  const katkiDahil = katkiKalemleri(kayitlar);
  const maliyet = kayitlar.reduce((s, k) => { const kt = kayitToplami(k, katkiDahil); return s + kt.gerceklesen + kt.kalanPlan; }, 0);
  const katkiPayi = gelir === null || !katkiTam ? null : gelir - maliyet;
  return {
    ...t,
    hedef,
    sapma: t.gerceklesen - t.bugunePlan,
    katkiPayi,
    katkiOrani: gelir === null || katkiPayi === null ? null : bolum(katkiPayi, gelir),
    planlananKatkiOrani: gelir === null || (!tam && butce === null) ? null : bolum(gelir - hedef, gelir),
  };
}

// fatura: payın siparişinin faturalanan oranı ve o kısmın ortalama fatura kuru (faturaDurumu); faturası yoksa null.
// kalemPayi: emrin gelire giren adedi (kalemGelirPaylari); yoksa adet olduğu gibi gelire girer (eski davranış).
export interface GelirPayi {
  adet: number; birimFiyat: number | null; kur: number | null; iptal: boolean; fatura: FaturaDurumu | null; kalemPayi?: number | null;
}
export interface FaturaDurumu { oran: number; kur: number }
// kurFarki: faturalanan kısmın bugünün kuruyla değeri eksi fatura kuruyla değeri (1398 a); gelire eklenmez, ayrı satırdır.
export interface ProjeGeliri { gelir: number | null; kurFarki: number | null }

// PM-36a (kullanıcı kararı 10.12, dağıtım Soru Merkezi a 11.12, 4370): proje geliri kalem adedini aşmaz. Kaleme bağlı emirlerin (iptal, telafi, rework hariç; bütün
// projelerden) gelire giren adedi kalem miktarından (M) en ilerideki emirden başlayarak dağıtılır: biten (önce biten), başlamış (önce
// başlayan), planlı, taslak; eşitte önce açılan. Bitmiş emrin payı sonradan biten emirle kaymaz (Risk k1). Fazla, en geride kalan emirdedir (henüz üretilmemiş ya da sonradan açılmış olan): onayın açtığı dokunulmamış taslak üretilen emrin
// gelirini bölmez. Toplam M'yi aşmaz; fazla gelir değildir, stokta kalır. Miktarı bilinmeyen (0 ya da boş) kalemde sınır yoktur.
const GELIR_SIRASI: Readonly<Record<string, number>> = { bitti: 0, basladi: 1, planli: 2, taslak: 3 };
export interface KalemEmri { emirId: number; durum: string; adet: number; baslama?: string | null; bitis?: string | null }
export function kalemGelirPaylari(miktar: number, emirler: readonly KalemEmri[]): Map<number, number> {
  const sonuc = new Map(emirler.map((e) => [e.emirId, e.adet]));
  if (!(miktar > 0)) return sonuc;
  let kalan = miktar;
  const sira = (d: string): number => GELIR_SIRASI[d] ?? 1;
  // Zaman sayıya çevrilip karşılaştırılır (metin sırası kesir ve ofsette yanılır); boşu en sona.
  const an = (e: KalemEmri): number => {
    const z = e.durum === 'bitti' ? e.bitis : e.durum === 'basladi' ? e.baslama : null;
    const n = z == null ? Number.NaN : Date.parse(z);
    return Number.isNaN(n) ? Number.POSITIVE_INFINITY : n;
  };
  for (const e of [...emirler].sort((a, b) => sira(a.durum) - sira(b.durum) || (an(a) === an(b) ? 0 : an(a) < an(b) ? -1 : 1) || a.emirId - b.emirId)) {
    const pay = Math.max(0, Math.min(e.adet, kalan));
    sonuc.set(e.emirId, pay);
    kalan -= pay;
  }
  return sonuc;
}
// Biten emrin adedi kapanış sağlamıdır (emir adedini aşmaz); hurdaya giden parça satılmaz. Telafi, biten emirlerin eksiğini kapatır: önce
// kaynağınınkini, artanı kalemin öteki biten emirlerininkini (kimlik sırasıyla). Telafi açıkken adediyle, bitince sağlamıyla sayılır ve ayrıca pay
// almaz. Açık emir ve sağlamı bilinmeyen eski emir (saglam null) adediyle girer.
export interface UretimEmri extends KalemEmri { saglam?: number | null }
export interface KalemTelafisi { emirId: number; kaynakEmirId: number; durum: string; adet: number; saglam: number | null }
const beklenenAdet = (e: { durum: string; adet: number; saglam?: number | null }): number =>
  (e.durum === 'bitti' && typeof e.saglam === 'number' ? Math.min(e.adet, e.saglam) : e.adet);
export interface TelafiDolgusu { telafiEmirId: number; emirId: number; adet: number }
export function telafiliAdetler(emirler: readonly UretimEmri[], telafiler: readonly KalemTelafisi[], dolgular: TelafiDolgusu[] = []): Map<number, number> {
  const sonuc = new Map(emirler.map((e) => [e.emirId, beklenenAdet(e)]));
  for (const t of telafiler) {
    let kalan = beklenenAdet(t);
    for (const e of [...emirler].sort((a, b) => Number(b.emirId === t.kaynakEmirId) - Number(a.emirId === t.kaynakEmirId) || a.emirId - b.emirId)) {
      const simdiki = sonuc.get(e.emirId) ?? 0;
      const ek = Math.min(kalan, e.adet - simdiki);
      sonuc.set(e.emirId, simdiki + ek);
      if (ek > 0) dolgular.push({ telafiEmirId: t.emirId, emirId: e.emirId, adet: ek });
      kalan -= ek;
    }
  }
  return sonuc;
}
// Kalemin emirleri, emir kimliğiyle: adet (üretilen ya da üretilecek) ve gelire giren pay.
export function kalemGelirleri(miktar: number, emirler: readonly UretimEmri[], telafiler: readonly KalemTelafisi[]): Map<number, { adet: number; pay: number }> {
  const adetler = telafiliAdetler(emirler, telafiler);
  const adet = (id: number): number => adetler.get(id) ?? 0;
  return new Map([...kalemGelirPaylari(miktar, emirler.map((e) => ({ ...e, adet: adet(e.emirId) })))].map(([id, pay]) => [id, { adet: adet(id), pay }]));
}
// Planın emir payları (5146): biten kaynak planda değildir; telafinin kapattığı adet kaynağın payından telafi emrine geçer. Toplam, kalemGelirleri
// toplamıyla aynıdır. Kaynağın kendi sağlamı önce sayılır; kapattığı eksik olmayan telafi haritada yoktur.
export function planGelirPaylari(miktar: number, emirler: readonly UretimEmri[], telafiler: readonly KalemTelafisi[]): Map<number, number> {
  const dolgular: TelafiDolgusu[] = [];
  telafiliAdetler(emirler, telafiler, dolgular);
  const paylar = new Map([...kalemGelirleri(miktar, emirler, telafiler)].map(([id, g]) => [id, g.pay]));
  for (const e of emirler) {
    let telafinin = Math.max(0, (paylar.get(e.emirId) ?? 0) - beklenenAdet(e));
    for (const d of dolgular.filter((x) => x.emirId === e.emirId)) {
      const gecen = Math.min(d.adet, telafinin);
      if (gecen <= 0) break;
      paylar.set(d.telafiEmirId, (paylar.get(d.telafiEmirId) ?? 0) + gecen);
      paylar.set(e.emirId, (paylar.get(e.emirId) ?? 0) - gecen);
      telafinin -= gecen;
    }
  }
  return paylar;
}
export function gelirAdedi(p: Pick<GelirPayi, 'adet' | 'kalemPayi'>): number {
  return p.kalemPayi ?? p.adet;
}
// Projenin kalemden fazla adedi: kendi emirlerinin adedi (bitende sağlam) eksi gelire giren adedi; iptal sipariş ve fazlasız durumda null (sıfır yazılmaz).
export function kalemdenFazlaAdet(paylar: readonly Pick<GelirPayi, 'adet' | 'kalemPayi' | 'iptal'>[]): number | null {
  const f = paylar.reduce((t, p) => (p.iptal ? t : t + p.adet - gelirAdedi(p)), 0);
  const yuvarlak = Math.round(f * 1000) / 1000;
  return yuvarlak > 0 ? yuvarlak : null;
}

// PM-36 (226 a, 225, 1398 a; PM-36a ile adet kalemle sınırlı): proje geliri = emir adedi (bitende kapanış sağlamı) x bağlı sipariş satırının birim fiyatı; siparişin faturalanan oranı fatura kuruyla,
// kalanı bugünün kuruyla TRY'ye çevrilir. Bugünün kuru bütün tutara uygulanırsa TL değer kaybettikçe döviz satışlı projenin katkısı
// kendiliğinden artardı. Aynı siparişin projeleri yalnız kendi emirlerinin payını alır (#9). İptal siparişin satırı gelir değildir (#38).
// Satıra bağlı emir yoksa, bir payın fiyatı ya da kuru bilinmiyorsa gelir de kur farkı da bilinmez.
export function projeGeliri(paylar: readonly GelirPayi[]): ProjeGeliri {
  if (paylar.length === 0) return { gelir: null, kurFarki: null };
  let gelir = 0;
  let kurFarki = 0;
  for (const p of paylar) {
    if (p.iptal) continue;
    if (p.birimFiyat === null || p.kur === null) return { gelir: null, kurFarki: null };
    const doviz = gelirAdedi(p) * p.birimFiyat;
    const oran = p.fatura?.oran ?? 0;
    const faturaKuru = p.fatura?.kur ?? p.kur;
    gelir += doviz * oran * faturaKuru + doviz * (1 - oran) * p.kur;
    kurFarki += doviz * oran * (p.kur - faturaKuru);
  }
  return { gelir, kurFarki };
}

// 4897: projenin payına düşen fatura (iadesi düşülmüş) ve iade tutarı, belgenin kendi kuruyla TL, KDV hariç. Gelire ve katkıya girmez, yanında
// gösterilir: gelir siparişten hesaplandığı için iade orada görünmez. Pay satır ağırlığıyla (satır tutarı / sipariş tutarı) ve satırın içinde
// projenin gelire giren adediyle bulunur. Payda satırın bütün emirlerinin toplamıdır, sipariş miktarı değil: 100 adetlik satır 97 sağlamla
// kapanıp 97 adet faturalandıysa faturanın tamamı projenindir. Belge yoksa ikisi de null; bütün fatura iade edildiyse tutar 0, iade doludur.
// İptal siparişin belgeleri de sayılır. Payı bilinmeyen (fiyatı ya da sipariş tutarı olmayan, emirlerinin adedi sıfır olan) satırda tutar bilinmez;
// `bilinmiyor` bunu "fatura yok"tan ayırır.
export interface FaturaPayi {
  siparisTutari: number | null; satirTutari: number | null; projeAdedi: number; satirAdedi: number;
  belgeler: readonly Pick<FaturaKaydi, 'tur' | 'tl'>[];
}
export function faturalananTutar(paylar: readonly FaturaPayi[]): { faturalanan: number | null; iade: number | null; bilinmiyor: boolean } {
  let net = 0;
  let iade = 0;
  let belgeVar = false;
  for (const p of paylar) {
    if (p.belgeler.length === 0) continue;
    if (p.siparisTutari === null || p.siparisTutari <= 0 || p.satirTutari === null || p.satirAdedi <= 0) return { faturalanan: null, iade: null, bilinmiyor: true };
    belgeVar = true;
    const oran = (p.satirTutari / p.siparisTutari) * (p.projeAdedi / p.satirAdedi);
    for (const b of p.belgeler) {
      net += (b.tur === 'iade' ? -b.tl : b.tl) * oran;
      if (b.tur === 'iade') iade += b.tl * oran;
    }
  }
  return belgeVar ? { faturalanan: net, iade: iade > 0 ? iade : null, bilinmiyor: false } : { faturalanan: null, iade: null, bilinmiyor: false };
}

// Siparişin faturası ve iadesi: doviz siparişin para birimiyle KDV hariç tutar (fatura başka para birimindeyse belge günü kuruyla çevrilmiş;
// o gün kur yoksa null), tl belge kuruyla KDV hariç TRY.
export interface FaturaKaydi { tur: 'fatura' | 'iade'; doviz: number | null; tl: number }

// 1398 a: faturalar satıra değil siparişe bağlıdır (finans_belge.siparis_id); faturalanan oran siparişin KDV hariç tutarına oranla bulunur
// ve siparişin bütün satırlarına aynı oranla dağılır. İade faturadan düşülür; oran 1'i geçmez. Fatura yoksa ya da net faturalanan sıfırsa
// null (hepsi bugünün kuruyla). Bir belgenin sipariş para birimindeki tutarı ya da siparişin tutarı bilinmiyorsa 'bilinmez'.
export function faturaDurumu(kayitlar: readonly FaturaKaydi[], siparisTutari: number | null): FaturaDurumu | null | 'bilinmez' {
  if (kayitlar.length === 0) return null;
  let doviz = 0;
  let tl = 0;
  for (const k of kayitlar) {
    if (k.doviz === null) return 'bilinmez';
    const isaret = k.tur === 'iade' ? -1 : 1;
    doviz += isaret * k.doviz;
    tl += isaret * k.tl;
  }
  if (doviz <= 0) return null;
  if (siparisTutari === null || siparisTutari <= 0) return 'bilinmez';
  return { oran: Math.min(1, doviz / siparisTutari), kur: tl / doviz };
}

// PM-16 (199 a): dondurulacak kayıtlar: bitmiş, iş emrine bağlı, bitiş zamanı bilinen ve defterde olmayan.
export function dondurulacaklar(kayitlar: readonly MaliyetKaydi[], defterde: ReadonlySet<number>): MaliyetKaydi[] {
  return kayitlar.filter((k) => k.bitti && k.isEmri !== null && k.isEmri.bitisZamani !== null && !defterde.has(k.isEmri.isEmriId));
}

export interface DefterSatiri { isEmriId: number; plan: KalemTutarlari; gercek: KalemTutarlari; genelGiderGizli: boolean }
export interface MalzemeDefterSatiri { uretimEmriId: number; plan: KalemTutarlari; gercek: KalemTutarlari }

// 4116: dondurulacak malzeme kayıtları: bitmiş (bütün iş emirleri tamam), üretim emrine bağlı ve malzeme defterinde olmayan.
export function dondurulacakMalzemeler(kayitlar: readonly MaliyetKaydi[], defterde: ReadonlySet<number>): MaliyetKaydi[] {
  return kayitlar.filter((k) => k.bitti && k.isEmri === null && k.uretimEmriId !== undefined && !defterde.has(k.uretimEmriId));
}

// 4897: defterde fasonu bilinmeyen (planı null) satırın fasonu güncel hesaptan okunur: siparişi ya da kuru sonradan girilen fason maliyete
// girer, siparişsiz donmuş 0 "bilinmiyor" olur. Defter satırı değişmez. Fason anahtarı hiç olmayan satır (makine adımı) defterdeki gibi kalır.
function defterdekiFason(d: DefterSatiri, k: MaliyetKaydi): Pick<MaliyetKaydi, 'plan' | 'gercek' | 'fasonEksigi'> {
  if (!('fason' in d.plan) || d.plan.fason !== null) return { plan: d.plan, gercek: d.gercek };
  return {
    plan: { ...d.plan, fason: k.plan.fason ?? null }, gercek: { ...d.gercek, fason: k.gercek.fason ?? null },
    ...(k.fasonEksigi === undefined ? {} : { fasonEksigi: k.fasonEksigi }),
  };
}

// 4897: fason tutarı bilinmeyen kayıtların nedenleri; defteriUygula'dan sonraki kayıtlarla sorulur (defterde tutarı duran fason uyarı vermez).
export function fasonEksikleri(kayitlar: readonly MaliyetKaydi[]): FasonEksigi[] {
  return [...new Set(kayitlar.flatMap((k) => (k.fasonEksigi === undefined ? [] : [k.fasonEksigi])))];
}

// PM-17 (199 a, 4116): defterdeki iş emrinin ve bitmiş üretim emrinin malzemesinin planı ve gerçekleşeni güncel hesap yerine defterden okunur;
// açık kayıt güncel hesapla kalır.
export function defteriUygula(
  kayitlar: readonly MaliyetKaydi[], defter: ReadonlyMap<number, DefterSatiri>, malzemeDefteri: ReadonlyMap<number, MalzemeDefterSatiri> = new Map(),
): MaliyetKaydi[] {
  return kayitlar.map((k) => {
    if (k.isEmri === null) {
      const m = k.bitti && k.uretimEmriId !== undefined ? malzemeDefteri.get(k.uretimEmriId) : undefined;
      return m === undefined ? k : { ...k, plan: m.plan, gercek: m.gercek };
    }
    const d = k.isEmri === null || !k.bitti ? undefined : defter.get(k.isEmri.isEmriId);
    if (d === undefined) return k;
    // 2661 a: dondurulan iş emrinin gizliliği dondurma anındakidir; bugünün oranı gizli olsa da olmasa da defterdeki geçerlidir.
    const { genelGiderGizli: _bugunku, fasonEksigi: _guncel, ...kayit } = k;
    return { ...kayit, ...defterdekiFason(d, k), ...(d.genelGiderGizli ? { genelGiderGizli: true as const } : {}) };
  });
}

// H8 (K-D6): genel gider kuralı tek yerdedir; proje maliyeti ve teklif maliyeti (Siparişler, kablolamayla) aynı işlevleri kullanır.
export type AdimKaynagi = 'makine' | 'kisi' | 'fason' | null;
// gizli (2652 a, 2661 a): oran az kişili personel bileşeni içerir; hesapta kullanılır, ondan türeyen sayı dışarı çıkmaz.
export interface GenelGiderOraniGirdisi { saatBasi: number; amortismanDahil: boolean; gizli?: boolean }
export type GenelGiderEksigi = Extract<EksikVeri, 'genel_gider_orani_yok' | 'amortisman_dahil_degil'>;

// PM-21 (206 a): oran makine saatine bölündüğü için yükü makine ya da makinesi atanmamış adım alır (o da istasyon saatiyle hesaplanır);
// kişi ve fason adımı almaz.
export function genelGiderYukAlir(kaynak: AdimKaynagi): boolean {
  return kaynak !== 'fason' && kaynak !== 'kisi';
}

// PM-21: yük = (işleme + ayar) dakikası x saat başı oran. Oran ya da süre bilinmiyorsa null.
export function genelGiderTutari(dakika: number | null, oran: GenelGiderOraniGirdisi | null): number | null {
  return saatTutari(dakika, oran?.saatBasi ?? null);
}

// PM-22, PM-32 (211 a, E-9): yük alan adım varken oran yoksa kalem bilinmez; oran amortismanı içermiyorsa amortisman hiçbir kalemde yoktur
// ve bu bildirilir. Yük alan adım yoksa oranın yokluğu eksik sayılmaz.
export function genelGiderEksikleri(kaynaklar: readonly AdimKaynagi[], oran: GenelGiderOraniGirdisi | null): GenelGiderEksigi[] {
  if (oran === null) return kaynaklar.some(genelGiderYukAlir) ? ['genel_gider_orani_yok'] : [];
  return oran.amortismanDahil ? [] : ['amortisman_dahil_degil'];
}

export interface IsEmriGirdisi {
  isEmri: { isEmriId: number; emirNo: string; opNo: number; istasyonAd: string | null; bitisZamani: string | null };
  kaynakTur: AdimKaynagi;
  durum: 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal';
  adet: number;
  saglam: number | null;
  birimSureDk: number | null;
  ayarSureDk: number | null;
  sure: { islemeSn: number; ayarSn: number | null; katilim: readonly { kisiId: number; saniye: number }[] } | null;
  // TRY'ye çevrilmiş ücretler; null girilmemiş ya da kuru yok.
  istasyonSaat: number | null;
  // Finansın genel gider yük oranı (206 a); null girilmemiş.
  genelGider: GenelGiderOraniGirdisi | null;
  kisiSaat: ReadonlyMap<number, number | null>;
  // Bağlı fason satırları ve TRY toplamı (satır yoksa boş liste; kuru olmayan satır varsa toplam null).
  fason: { satirlar: { tutar: string; paraBirimi: string }[]; toplam: number | null };
  planBitisGunu: string | null;
  bitisGunu: string | null;
}

// PM-18: iş emrinin maliyet kaydı. Plan: işleme = birim süre x adet x istasyon saat maliyeti, ayar = rota ayar süresi x aynı maliyet;
// işçiliğin planı yoktur (null, toplamdan çıkar). Gerçek: makine kullanımı ve ayar süresi x istasyon maliyeti, katılım x kişi maliyeti.
// Başlamamış işin gerçeği sıfırdır; başlamış işte ayar olayı yoksa ayar bilinmez. Fasonun planı bağlı fason siparişidir; gerçeği
// siparişin adımın tamamlanma oranı kadarıdır (4113): sipariş açılınca tamamı gerçek yazılsaydı aynı tutar kalan planda da durur, katkıdan
// iki kez düşer ve başlamamış fason sahte aşım gösterirdi. Fason adımında sipariş yoksa plan bilinmez; gerçek, adım başlamadıysa sıfır,
// başladıysa ya da bittiyse bilinmez (4897: 0 yazılınca bitmiş projenin kârı fason kadar yüksek çıkıyordu). İptal adımın fasonu yoktur.
// Genel gider PM-21 işlevleriyle yüklenir.
export function isEmriKaydi(g: IsEmriGirdisi, bugun: string): MaliyetKaydi {
  const basladi = g.durum !== 'bekliyor';
  const plan: KalemTutarlari = {};
  const gercek: KalemTutarlari = {};
  if (g.kaynakTur !== 'fason') {
    plan.isleme = g.birimSureDk === null ? null : saatTutari(g.birimSureDk * g.adet, g.istasyonSaat);
    plan.ayar = g.ayarSureDk === null ? null : saatTutari(g.ayarSureDk, g.istasyonSaat);
    plan.iscilik = null;
    gercek.isleme = basladi ? saatTutari((g.sure?.islemeSn ?? 0) / 60, g.istasyonSaat) : 0;
    const ayarSn = g.sure?.ayarSn ?? null;
    gercek.ayar = !basladi ? 0 : ayarSn === null ? null : saatTutari(ayarSn / 60, g.istasyonSaat);
    gercek.iscilik = iscilikTutari((g.sure?.katilim ?? []).map((k) => ({ dakika: k.saniye / 60, saatMaliyeti: g.kisiSaat.get(k.kisiId) ?? null })));
  }
  const yukAlir = genelGiderYukAlir(g.kaynakTur);
  if (yukAlir) {
    const planDk = g.birimSureDk === null || g.ayarSureDk === null ? null : g.birimSureDk * g.adet + g.ayarSureDk;
    plan.genel_gider = genelGiderTutari(planDk, g.genelGider);
    const ayarSn = g.sure?.ayarSn ?? null;
    gercek.genel_gider = !basladi ? 0 : ayarSn === null ? null : genelGiderTutari(((g.sure?.islemeSn ?? 0) + ayarSn) / 60, g.genelGider);
  }
  if (g.fason.satirlar.length > 0) {
    plan.fason = g.fason.toplam;
    gercek.fason = g.fason.toplam === null ? null : g.fason.toplam * tamamlanmaOrani({ bitti: g.durum === 'tamam', adet: g.adet, saglam: g.saglam });
  } else if (g.kaynakTur === 'fason') {
    plan.fason = g.durum === 'iptal' ? 0 : null;
    gercek.fason = g.durum === 'calisiyor' || g.durum === 'tamam' ? null : 0;
  }
  const fasonEksigi: FasonEksigi | null = plan.fason !== null ? null : g.fason.satirlar.length > 0 ? 'kur_yok' : 'fason_siparisi_yok';
  const kisiSaat = (g.sure?.katilim ?? []).map((k) => ({ kisiId: k.kisiId, saatMaliyeti: g.kisiSaat.get(k.kisiId) ?? null }));
  return {
    isEmri: g.isEmri,
    ucretler: {
      ...(g.kaynakTur === 'fason' ? {} : { istasyonSaat: g.istasyonSaat }),
      ...(yukAlir ? { genelGider: g.genelGider } : {}),
      ...(kisiSaat.length > 0 ? { kisiSaat } : {}),
      ...(g.fason.satirlar.length > 0 ? { fason: g.fason.satirlar } : {}),
    },
    bitti: g.durum === 'tamam',
    adet: g.adet,
    saglam: g.saglam,
    planTarihi: g.planBitisGunu,
    gercekTarihi: g.durum === 'tamam' ? g.bitisGunu : basladi ? bugun : null,
    plan,
    gercek,
    ...(fasonEksigi === null ? {} : { fasonEksigi }),
    ...(yukAlir && g.genelGider?.gizli === true ? { genelGiderGizli: true as const } : {}),
  };
}

// PM-23: plan motorunun tahmini maliyeti = işleme + ayar + fason planı (Üretim emirleriyle anlaşılan sözleşme). İşçiliğin planı yok;
// genel gider katılsaydı oran girilmeden bütün plan bedelleri boşalırdı. Bu kalemlerden biri bilinmiyorsa null.
const TAHMINI_KALEMLER = ['isleme', 'ayar', 'fason'] as const;
export function tahminiIsEmriMaliyeti(plan: KalemTutarlari): number | null {
  let toplam = 0;
  for (const kalem of TAHMINI_KALEMLER) {
    const t = kalemDegeri(plan, kalem);
    if (t === null) return null;
    toplam += t;
  }
  return toplam;
}

export interface MalzemeBileseni {
  malzemeNo: number;
  // Brüt ihtiyaç, stok biriminde (fire dahil).
  brut: number;
  // Stok birimi başına TRY fiyat (kg fiyatından); null girilmemiş.
  tryBirimFiyati: number | null;
  // Kalitesi olan hammadde (kütük, çubuk): talaş yalnız bunlardan çıkar.
  hammadde: boolean;
  // Stok birimi başına kg; null bilinmiyor.
  kgBasina: number | null;
  tryTalasKgFiyati: number | null;
  // Bilinen toplam TRY tutar (PM-52 son alış); varsa brut x birim fiyat yerine doğrudan kullanılır, null bilinmiyor.
  tryTutar?: number | null;
  // Müşterinin gönderdiği malzeme (5459): sipariş ya da fiyat bulunsa da tutarı sıfırdır.
  musteriMalzemesi?: true;
}

// PM-51 (2613 2/2, 2720-2): gerçekleşen malzemenin bağlı satın alma siparişi fiyatı: önce emrin, sonra projenin siparişi. Sipariş fiyatı
// bilinmiyorsa listeye düşülmez (null). Fiyat emre çıkan miktarla çarpılır, siparişin tamamı yazılmaz (artan mal stokta kalır; 2637 a).
// PM-52 (2613-3 a, 2727): siparişin karşılamadığı çıkış, çıkış anındaki son alışla (stok `emirSarfSonAlisTutarlari`, genel giderdeki emirsiz
// çıkışla aynı fiyat). Son alışı bilinmeyen çift bilinmiyor sayılır, listeye düşülmez. Talaş liste kg fiyatından.
// PM-53 (2733 a, 2739): sipariş yalnız teslim alınan net miktarına kadar fiyatlar. Çift başına sırayla: emrin siparişi (teslimine kadar),
// projenin siparişi (projede kalan teslimine kadar; emirlere ilk sarf zamanı, eşitse emir no sırasıyla dağılır), kalan fazla son alıştan
// orantıyla (fazla / çıkış x çiftin son alış tutarı, kuruşa yuvarlanır). Miktarlar binde tam sayıyla: kalan kapasite kaymasın.
// Çıkışlar arası düşüm (Mimar N4): sağlayıcıların miktarı hedef toplamıdır. Bir emrin aynı malzemedeki bütün çıkışları tek çift (net sarf)
// olduğu için emrin siparişi bir kez tüketilir; projenin siparişi emirler arasında `projeKalan` ile düşülür, emrin kullandığı kısım bir
// sonraki emre kalmaz. Teslim ve sarf ikisi de stok birimindedir (2739-1); sipariş satırının kendi birimi kullanılmaz.
export interface SiparisFiyati { hedef: 'emir' | 'proje'; hedefId: number; malzemeNo: number; tryBirimFiyati: string | null; teslimMiktari: string }
export interface SonAlisTutari { emirId: number; malzemeId: number; miktar: string; tutar: string | null; ilkZaman?: string | null }
const ciftAnahtari = (emirId: number, malzemeNo: number): string => `${emirId}|${malzemeNo}`;
export function gercekCiftTutarlari(sonAlislar: readonly SonAlisTutari[], fiyatlar: readonly SiparisFiyati[], projeId: number): Map<string, number | null> {
  const bul = (hedef: 'emir' | 'proje', id: number, no: number) => fiyatlar.find((f) => f.hedef === hedef && f.hedefId === id && f.malzemeNo === no);
  const binde = (m: string): number => Math.round(Number(m) * 1000);
  const zaman = (z: string | null | undefined): number => (z == null ? Number.POSITIVE_INFINITY : Date.parse(z));
  const sirali = [...sonAlislar].sort((x, y) => zaman(x.ilkZaman) - zaman(y.ilkZaman) || x.emirId - y.emirId);
  const projeKalan = new Map<number, number>();
  const sonuc = new Map<string, number | null>();
  for (const a of sirali) {
    const cikis = binde(a.miktar);
    if (!(cikis > 0)) {
      sonuc.set(ciftAnahtari(a.emirId, a.malzemeId), cikis === 0 ? 0 : a.tutar === null ? null : Number(a.tutar));
      continue;
    }
    let kalan = cikis;
    let toplam = 0;
    let bilinmez = false;
    const katman = (f: SiparisFiyati | undefined, kapasite: number): number => {
      if (f === undefined || kalan === 0) return 0;
      const m = Math.min(kalan, Math.max(0, kapasite));
      if (m === 0) return 0;
      if (f.tryBirimFiyati === null) bilinmez = true;
      else toplam += (m / 1000) * Number(f.tryBirimFiyati);
      kalan -= m;
      return m;
    };
    const emrin = bul('emir', a.emirId, a.malzemeId);
    katman(emrin, emrin === undefined ? 0 : binde(emrin.teslimMiktari));
    const projenin = bul('proje', projeId, a.malzemeId);
    if (projenin !== undefined) {
      const kapasite = projeKalan.get(a.malzemeId) ?? binde(projenin.teslimMiktari);
      projeKalan.set(a.malzemeId, kapasite - katman(projenin, kapasite));
    }
    if (kalan > 0) {
      if (a.tutar === null) bilinmez = true;
      else toplam += Math.round((kalan / cikis) * Number(a.tutar) * 100) / 100;
    }
    sonuc.set(ciftAnahtari(a.emirId, a.malzemeId), bilinmez ? null : toplam);
  }
  return sonuc;
}
export function gercekBilesenFiyatlari(bilesenler: readonly MalzemeBileseni[], tutarlar: ReadonlyMap<string, number | null>, emirId: number): MalzemeBileseni[] {
  return bilesenler.map((b) => ({ ...b, tryTutar: b.musteriMalzemesi === true ? 0 : tutarlar.get(ciftAnahtari(emirId, b.malzemeNo)) ?? null }));
}
export const bilesenTutariBilinmiyor = (b: MalzemeBileseni): boolean => (b.tryTutar !== undefined ? b.tryTutar === null : b.tryBirimFiyati === null);

// PM-25 (208 a, 214 a): emrin planlanan malzemesi = Σ brüt x birim fiyat - talaş değeri. Birinin fiyatı yoksa malzeme bilinmez.
// Talaş kg = hammaddelerin kütük kg toplamı - adet x parça net kg (en az 0); değeri kütük kg'ı ağırlıklı talaş kg fiyatıyla. Kütük ağırlığı,
// parça net ağırlığı ya da talaş fiyatı bilinmiyorsa talaş düşülmez ve bildirilir (malzeme bilinmez sayılmaz; brüt tutar kalır).
// Gerçekte (PM-31) kütüğün yalnız işlenen payı talaşa döner: talaş kg = kütük kg x işlenen / adet - parça x net kg.
export function malzemePlani(
  bilesenler: readonly MalzemeBileseni[], adet: number, parcaNetKg: number | null, kullanim: TalasAdedi = { islenen: adet, parca: adet },
): { tutar: number | null; talas: number | null } {
  let brut = 0;
  for (const b of bilesenler) {
    const t = b.tryTutar !== undefined ? b.tryTutar : b.tryBirimFiyati === null ? null : b.brut * b.tryBirimFiyati;
    if (t === null) return { tutar: null, talas: null };
    brut += t;
  }
  const hammaddeler = bilesenler.filter((b) => b.hammadde);
  if (hammaddeler.length === 0) return { tutar: brut, talas: 0 };
  if (parcaNetKg === null || hammaddeler.some((b) => b.kgBasina === null || b.tryTalasKgFiyati === null)) return { tutar: brut, talas: null };
  let kutukKg = 0;
  let talasDegerKg = 0;
  for (const b of hammaddeler) {
    const kg = b.brut * (b.kgBasina ?? 0);
    kutukKg += kg;
    talasDegerKg += kg * (b.tryTalasKgFiyati ?? 0);
  }
  if (!(kutukKg > 0)) return { tutar: brut, talas: 0 };
  const islenenPay = adet > 0 ? Math.min(1, Math.max(0, kullanim.islenen / adet)) : 1;
  const talasKg = Math.max(0, kutukKg * islenenPay - kullanim.parca * parcaNetKg);
  const talas = talasKg * (talasDegerKg / kutukKg);
  return { tutar: brut - talas, talas };
}


// Bekleme finansmanının tabanı: bağlanan para. Genel gider, işten bağımsız ödenen yük olduğu için tabana girmez.
export const FINANSMAN_TABANI = ['malzeme', 'isleme', 'ayar', 'fason', 'iscilik'] as const satisfies readonly MaliyetKalemi[];

// PM-28, 1383 a: aylık faiz yüzdesinden günlük oran (kesir), finansmanın tek tanımıyla (basit faiz, 365 gün). Faiz yoksa null.
export function gunlukFaizOrani(aylikYuzde: number | null): number | null {
  return aylikYuzde === null ? null : aylikFaizdenGunluk(aylikYuzde) / 100;
}

// PM-29 (212 a, 213 a, ödeme vadesi üretim bitişinden): bekleme finansmanı = kaydın taban tutarı x günlük faiz x kaydın gününden tahsilata
// gün. Plan tahsilatı en geç plan tarihi + vade; gerçekte bütün işler bittiyse en geç gerçek tarih + vade, bugünle sınırlı; açık projede bugün.
// Taban yalnız toplamlara giren (dahil) kalemlerdir; tarihi olmayan kayıt, haftalık eğride olduğu gibi, sayılmaz. Faiz ya da hiç plan tarihi yoksa
// o taraf bilinmez.
// Proje düzeyinde tek kayıttır: iş emrine bağlı değildir, dondurulmaz, tahmini bitişe girmez.
export function beklemeFinansmani(
  kayitlar: readonly MaliyetKaydi[], dahil: readonly MaliyetKalemi[], gunlukOran: number | null, vadeGun: number, bugun: string,
): MaliyetKaydi | null {
  if (kayitlar.length === 0) return null;
  const taban = FINANSMAN_TABANI.filter((k) => dahil.includes(k));
  const toplam = (t: KalemTutarlari): number => taban.reduce((s, k) => s + (kalemDegeri(t, k) ?? 0), 0);
  const bitti = kayitlar.every((k) => k.bitti);
  const enGec = (tarihler: (string | null)[]): string | null => tarihler.filter((t): t is string => t !== null).sort().at(-1) ?? null;
  const ekle = (tarih: string, gun: number): string => gundenTarih(gunSayisi(tarih) + gun);
  const planSonu = enGec(kayitlar.map((k) => k.planTarihi));
  const planTahsilat = planSonu === null ? null : ekle(planSonu, vadeGun);
  const gercekSonu = bitti ? enGec(kayitlar.map((k) => k.gercekTarihi)) : null;
  const gercekTahsilat = gercekSonu === null ? null : ekle(gercekSonu, vadeGun);
  const gercekBitis = gercekTahsilat !== null && gercekTahsilat < bugun ? gercekTahsilat : bugun;
  const finansman = (kendi: (k: MaliyetKaydi) => [string | null, KalemTutarlari], son: string | null): number | null => {
    if (gunlukOran === null || son === null) return null;
    let tutar = 0;
    for (const k of kayitlar) {
      const [tarih, t] = kendi(k);
      if (tarih === null) continue;
      tutar += toplam(t) * gunlukOran * Math.max(0, gunSayisi(son) - gunSayisi(tarih));
    }
    return tutar;
  };
  return {
    isEmri: null, ucretler: {}, bitti, adet: 1, saglam: null,
    planTarihi: planTahsilat, gercekTarihi: gercekBitis,
    plan: { finansman: finansman((k) => [k.planTarihi, k.plan], planTahsilat) },
    gercek: { finansman: finansman((k) => [k.gercekTarihi, k.gercek], gercekBitis) },
  };
}

// PM-31 (E-5): gerçek talaşın adetleri. Açık emirde işlenen ve parçada kalan, ilk adımı geçen adettir: sarf edilip henüz işlenmemiş kütük
// talaş sayılmaz. Bitmiş emirde bütün kütük işlenmiştir, parçada kalan son adımın sağlamıdır: hurda parçanın metali talaş gibi değerlenir.
// Sayım yoksa 0.
export interface TalasAdedi { islenen: number; parca: number }
export function gercekTalasAdedi(bitti: boolean, adet: number, ilkSaglam: number | null, sonSaglam: number | null): TalasAdedi {
  if (bitti) return { islenen: adet, parca: sonSaglam ?? 0 };
  const baslanan = ilkSaglam ?? 0;
  return { islenen: baslanan, parca: baslanan };
}

// --- Taban fotoğrafı (934, 936 a) ve üretim dışı masraf (911 b, 940 c) ---

export const TABAN_EMIRSIZ = 'Projenin iş emri yok; plan maliyeti olmadan taban alınamaz.';
export const TABAN_GEREKCE = 'Taban yenileniyor: gerekçe zorunlu.';
export const MASRAF_YOK = 'Gider belgesi bulunamadı.';
export const MASRAF_IPTAL = 'İptal edilmiş belge projeye bağlanamaz.';
export const MASRAF_SATIN_ALMA = 'Satın alma siparişine bağlı belge üretim maliyetine satın almadan girer; projeye ayrıca bağlanamaz.';
export const MASRAF_KATEGORI = 'Bu gider türü proje masrafı sayılmaz; projeye yalnız lojistik, pazarlama ve diğer gider bağlanır.';
export const MASRAF_KAPALI_PROJE = 'Tamamlanmış ya da iptal edilmiş projeye masraf bağlanamaz.';
export const HEDEF_YUZDESI_YETKISI = 'Harcama yüzdesini yalnız projeleri görebilen kişi görür.';
export const MASRAF_KALDIRMA_YETKISI = 'Masraf bağını yalnız proje maliyetini gören kaldırabilir.';

// PM-45 (K18 a): masraf yalnız aktif projeye bağlanır.
export function projeMasrafReddi(durum: string): string | null {
  return durum === 'aktif' ? null : MASRAF_KAPALI_PROJE;
}

// PM-40: taban yalnız iş emri olan projede alınır; ilk taban gerekçesiz, yenileme gerekçeli. İlk tabanda verilen gerekçe yazılmaz
// (veritabanı da ilk satırı gerekçesiz ister).
export function tabanKarari(oncekiSayisi: number, isEmriSayisi: number, gerekce: string | null): { ret: string } | { sira: number; gerekce: string | null } {
  if (isEmriSayisi === 0) return { ret: TABAN_EMIRSIZ };
  if (oncekiSayisi === 0) return { sira: 1, gerekce: null };
  if (gerekce === null || gerekce.trim() === '') return { ret: TABAN_GEREKCE };
  return { sira: oncekiSayisi + 1, gerekce: gerekce.trim() };
}

// PM-41: projeye yalnız iptal edilmemiş, satın almaya bağlı olmayan ve proje masrafı sayılan türdeki gider belgesi bağlanır.
export function masrafReddi(
  belge: { durum: string; kategori: string; satinAlmaBagli: boolean } | undefined, kategoriler: readonly string[],
): string | null {
  if (belge === undefined) return MASRAF_YOK;
  if (belge.durum === 'iptal') return MASRAF_IPTAL;
  if (belge.satinAlmaBagli) return MASRAF_SATIN_ALMA;
  if (!kategoriler.includes(belge.kategori)) return MASRAF_KATEGORI;
  return null;
}

// PM-49 (2599 a): bağ, türü bugünkü proje masrafı listesinde değilse sayılmaz. Belge bağdan sonra satın alma siparişine bağlandıysa da
// sayılmaz: tutar projeye satın almadan girer, ikinci kez sayılmasın (masrafReddi yalnız bağlama anına bakar). Bağ silinmez; listede kalır.
export function masrafSayilmaz(belge: { kategori: string; satinAlmaBagli: boolean }, kategoriler: readonly string[]): boolean {
  return belge.satinAlmaBagli || !kategoriler.includes(belge.kategori);
}

// PM-42: son gerçekleşen = üretim gerçekleşeni + iptal edilmemiş ve sayılan (PM-49) bağlı masraf; tahmini son = son gerçekleşen + kalan plan;
// fark = tahmini son - taban planı. Bilinmeyen taraf varsa sonuç bilinmez (sıfır uydurulmaz). Masrafın planı yoktur.
export function maliyetFarki(
  tabanPlan: number | null, uretimGerceklesen: number | null, kalanPlan: number | null,
  masraflar: readonly { tutarTl: number; iptal: boolean; sayilmaz: boolean }[],
): { masrafToplami: number; sonGerceklesen: number | null; tahminiSon: number | null; fark: number | null } {
  const masrafToplami = masraflar.reduce((t, m) => (m.iptal || m.sayilmaz ? t : t + m.tutarTl), 0);
  const sonGerceklesen = uretimGerceklesen === null ? null : uretimGerceklesen + masrafToplami;
  const tahminiSon = sonGerceklesen === null || kalanPlan === null ? null : sonGerceklesen + kalanPlan;
  const fark = tahminiSon === null || tabanPlan === null ? null : tahminiSon - tabanPlan;
  return { masrafToplami, sonGerceklesen, tahminiSon, fark };
}

// PM-43 (198 a): proje bütçesi TRY'ye bugünün kuruyla çevrilir; bütçe yoksa null (hedef plan maliyetidir), kuru yoksa bilinmez.
export function butceTl(tutar: string | null, paraBirimi: string | null, kur: number | null): { butce: number | null; kurYok: boolean } {
  if (tutar === null) return { butce: null, kurYok: false };
  if (paraBirimi === null || paraBirimi === 'TRY') return { butce: Number(tutar), kurYok: false };
  return kur === null ? { butce: null, kurYok: true } : { butce: Number(tutar) * kur, kurYok: false };
}

// PM-57 (4947 madde 25 a): planlamanın gördüğü tek sayı, hedefin harcanan yüzdesi. Harcanan, gerçekleşenin bütün kalemleridir; birinin
// gerçekleşeni bilinmiyorsa yüzde eksik çıkar ve yanıltır, o yüzden boş kalır.
export function harcananMaliyet(kayitlar: readonly MaliyetKaydi[]): number | null {
  if (kayitlar.length === 0) return null;
  let toplam = 0;
  for (const k of kayitlar) {
    for (const kalem of MALIYET_KALEMLERI) {
      const t = kalemDegeri(k.gercek, kalem);
      if (t === null) return null;
      toplam += t;
    }
  }
  return toplam;
}

// Bütçe girilmişse planın eksiği yüzdeyi engellemez (K9); bütçe yoksa hedef plandır ve planın tam olması gerekir. Yüzde aşağı yuvarlanır:
// 99,9 "bitti" diye görünmez; aşım kuruşla bile olsa ayrıca bildirilir.
export function hedefYuzdesi(g: {
  emirVar: boolean; gizli: boolean; butce: number | null; butceKuruYok: boolean; plan: number | null; harcanan: number | null;
}): HedefYuzdesiCevabi {
  const bos = (neden: HedefYuzdesiNedeni): HedefYuzdesiCevabi => ({ yuzde: null, asildi: false, neden });
  if (!g.emirVar) return bos('emir_yok');
  if (g.butceKuruYok) return bos('kur_yok');
  if (g.gizli) return bos('gizli');
  const hedef = g.butce ?? g.plan;
  if (hedef === null) return bos('plan_eksik');
  if (!(hedef > 0)) return bos('hedef_yok');
  if (g.harcanan === null) return bos('gerceklesen_eksik');
  // Kayan noktada 29/100 28,999… çıkar; aşağı yuvarlama bir eksik göstermesin.
  return { yuzde: Math.max(0, Math.floor((g.harcanan / hedef) * 100 + 1e-9)), asildi: g.harcanan - hedef > 0.005, neden: null };
}

// PM-47: projenin üretim kayıtlarından biri canlı planda değilse (plan tarihi yok) bekleme finansmanının planı eksiktir.
export function planTarihiEksik(kayitlar: readonly MaliyetKaydi[]): boolean {
  return kayitlar.some((k) => k.planTarihi === null);
}

// PM-48 (PM-1 a, 4118 a): açık kayıtta işçiliğin planı yoksa (rotada kişi süresi yok, PM-B10) kalan maliyet bilinmez; katkı ve kâr riski
// uydurulmaz, nedeni bildirilir. Bitmiş kayıtta kalan plan olmadığı için bildirilmez.
export function iscilikPlaniEksik(kayitlar: readonly MaliyetKaydi[]): boolean {
  return kayitlar.some((k) => !k.bitti && 'iscilik' in k.plan && k.plan.iscilik === null);
}

// 4947 madde 24: süren projede yalnız işçiliğin planı eksikse katkı bilinmez; işçilik dışındaki maliyetle hesaplanan sayı ayrı alanda ve "işçilik
// hariç" adıyla verilir. Gerçekleşen işçilik de girmez (yarım işçilik adı yalanlar). Başka kalem ya da finansman bilinmiyorsa verilmez. Kâr riski
// bu sayıdan hesaplanmaz.
export function iscilikHaricKatki(kayitlar: readonly MaliyetKaydi[], gelir: number | null, finansmanBilinir: boolean): number | null {
  if (gelir === null || !finansmanBilinir || !iscilikPlaniEksik(kayitlar)) return null;
  const haric = MALIYET_KALEMLERI.filter((kalem) => kalem !== 'iscilik');
  const bilinen = katkiKalemleri(kayitlar);
  if (haric.some((kalem) => !bilinen.includes(kalem))) return null;
  return gelir - kayitlar.reduce((s, k) => { const t = kayitToplami(k, haric); return s + t.gerceklesen + t.kalanPlan; }, 0);
}

// Seçici araması: joker karakterler kaçırılır; boş arama süzmez.
export function aramaKalibi(ara: string): string | null {
  const m = ara.trim();
  return m === '' ? null : `%${m.replace(/[\\%_]/g, (k) => `\\${k}`)}%`;
}

// 2661 a, 2663: genel gider oranı gizli olan ayın payı ve ondan türeyen her sayı dışarı çıkmaz; hesap içeride gerçek oranla yapılmıştır.
// Maskelenen: genel gider kalemi, bütün toplamlar (plan, gerçekleşen, bugüne ve kalan plan, sapma), bütçe yokken hedef ve planlanan katkı,
// katkı, kâr riski tutarı, haftalık birikim ve sapan iş emirleri (sıralaması da toplamdan türer). Genel gidersiz kalemler, gelir, bütçe ve
// ceza oranla değişmez, kalır. Genel gider bekleme finansmanının tabanına girmediği için (FINANSMAN_TABANI) finansman kalemi de kalır.
export type MaskelenecekMaliyet = Pick<ProjeMaliyetCevabi,
  'butce' | 'hedef' | 'plan' | 'gerceklesen' | 'bugunePlan' | 'kalanPlan' | 'sapma' | 'katkiPayi' | 'iscilikHaricKatki' | 'katkiOrani' | 'planlananKatkiOrani'
  | 'karRiski' | 'kalemler' | 'haftalar' | 'sapanIsEmirleri' | 'fiyatsizMalzemeler' | 'telafi'>;
export function genelGiderGizliMaskesi<T extends MaskelenecekMaliyet>(h: T): T {
  return {
    ...h,
    hedef: h.butce,
    plan: null,
    gerceklesen: null,
    bugunePlan: null,
    kalanPlan: null,
    sapma: null,
    katkiPayi: null,
    iscilikHaricKatki: null,
    katkiOrani: null,
    planlananKatkiOrani: h.butce === null ? null : h.planlananKatkiOrani,
    karRiski: { ...h.karRiski, tutar: null },
    kalemler: h.kalemler.map((k) => (k.kalem === 'genel_gider' ? { ...k, plan: null, gerceklesen: null, sapmaOrani: null } : k)),
    haftalar: [],
    sapanIsEmirleri: [],
    telafi: h.telafi === null ? null : { ...h.telafi, plan: null, gerceklesen: null },
    // 3384-c a: gizli ayda fiyatı bilinmeyen malzeme listesi ve Logo önerisi de gösterilmez.
    ...(h.fiyatsizMalzemeler === undefined ? {} : { fiyatsizMalzemeler: [] }),
  };
}

export function genelGiderGizliMi(kayitlar: readonly MaliyetKaydi[]): boolean {
  return kayitlar.some((k) => k.genelGiderGizli === true);
}

// Taban fotoğrafı gizli ayda alındıysa planı ve genel gider kalemi gizlidir (Veri 2663); öteki kalemler oranla değişmez.
export function tabanMaskesi<T extends { plan: number | null; kalemler: { kalem: MaliyetKalemi; plan: number | null }[] }>(t: T, gizli: boolean): T {
  if (!gizli) return t;
  return { ...t, plan: null, kalemler: t.kalemler.map((k) => (k.kalem === 'genel_gider' ? { ...k, plan: null } : k)) };
}
