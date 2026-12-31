import { aqlMetni } from '../yeni/aql.ts';
import { balonOlcumleri } from '#paylasilan/olcum-gecerliligi.ts';
import type { KmCmmSatiri } from '#paylasilan/sozlesme/kalite-merkezi-cmm.ts';
import type { KmBalon, KmBalonlarGovdesi, KmNumune, KmNumuneKurali, KmOlcum, KmOlcumGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import type { Balon, Olcum } from '../../../ortak/cizim/kurallar.ts';
import type { YaziKutusu } from '../../../ortak/cizim/okuma.ts';

// Stüdyonun saf kuralları: ortak çizim parçasına çeviri, son ölçüm, emir kimliği ve numune planı metni.
type KmOlcumGirdisi = KmOlcumGovdesi['olcumler'][number];
type KmPlanGirdisi = KmBalonlarGovdesi['balonlar'][number];

// Ortak çizim parçası Arkon'un balon ve ölçüm biçimini konuşur (616 b); Kalite Merkezi kaydı ona çevrilir. Parçada balonun kimliği ekrandaki
// numarasıdır (`no`). İki tarafı da boş balon geçer/geçmez mastarıdır (Arkon'daki gibi 0/0); tek taraflı sınırın boş tarafı boştur ve
// sınırsızdır (sunucudaki sinirliMi ile aynı ayrım, 4207 3b).
export function cizimBalonu(b: KmBalon): Balon {
  const mastar = b.alt === null && b.ust === null;
  return {
    id: b.no, x: b.x ?? 0, y: b.y ?? 0, nom: b.nominal, min: mastar ? 0 : b.alt === null ? null : Number(b.alt), max: mastar ? 0 : b.ust === null ? null : Number(b.ust),
    gauge: mastar, crit: b.kritik,
    ...(b.yaziKutusu?.length === 5 ? { ar: b.yaziKutusu as YaziKutusu } : {}),
    ...(b.tolerans !== null ? { tol: b.tolerans } : {}),
    ...(b.alet !== null ? { tool: b.alet } : {}),
    ...(b.yontem !== null ? { m: b.yontem === 'cmm' ? 'cmm' as const : 'man' as const } : {}),
    ...(b.siklik !== null ? { freq: b.siklik } : {}),
    ...(b.tur !== null ? { l: b.tur } : {}),
    ...(b.yer ? { yer: [b.yer[0], b.yer[1]] as [number, number] } : {}),
    ...(b.yerKipi ? { yerKipi: b.yerKipi } : {}),
  };
}

// Tablolardaki sınır yazısı: iki taraf "alt – üst", tek taraf "≥ alt" ya da "≤ üst" (4207 3b); sınırsızda null.
export const balonSinirYazisi = (s: { alt: string | null; ust: string | null }): string | null =>
  s.alt !== null && s.ust !== null ? `${s.alt} – ${s.ust}` : s.alt !== null ? `≥ ${s.alt}` : s.ust !== null ? `≤ ${s.ust}` : null;

// Sınır sunucuya en çok altı ondalıklı metin gider; boş ya da sonlu olmayan taraf sınırsızdır, iki taraf da öyleyse balon mastardır.
const sinirMetni = (n: number | null): string | null => (n === null || !Number.isFinite(n) ? null : String(Number(n.toFixed(6))));

// Parçanın düzenlediği plan sunucuya bütün gider (603 a): numarası eski balonla aynı olan satır o balonun kimliğini taşır, öteki yeni balondur.
// Parçanın tutmadığı alanlar (ölçü aleti zorunluluğu, sayfa) eski balondan korunur.
export function planGirdileri(eski: readonly KmBalon[], balonlar: readonly Balon[]): KmPlanGirdisi[] {
  const noIle = new Map(eski.map((b) => [b.no, b]));
  return balonlar.map((b) => {
    const k = noIle.get(b.id);
    return {
      ...(k ? { id: k.id } : {}),
      no: b.id, nominal: b.nom, tolerans: b.tol ?? null,
      alt: b.gauge ? null : sinirMetni(b.min), ust: b.gauge ? null : sinirMetni(b.max),
      alet: b.tool ?? null, siklik: b.freq ?? null, kritik: b.crit === true,
      yontem: b.m === 'cmm' ? 'cmm' : b.m === 'man' ? 'elle' : null,
      olcuAletiGerekir: k?.olcuAletiGerekir ?? false, tur: b.l ?? null, sayfa: k?.sayfa ?? null,
      x: b.x, y: b.y, yaziKutusu: b.ar ?? null, yer: b.yer ?? null, yerKipi: b.yerKipi ?? null,
    };
  });
}

// Son ölçümler balon numarasına göre; değer sayı, mastar sonucu Arkon'daki gibi "Geçer" ya da "Geçmez".
export function cizimOlcumleri(balonlar: readonly KmBalon[], sonlar: ReadonlyMap<number, KmOlcum>): Record<number, Olcum> {
  const sonuc: Record<number, Olcum> = {};
  for (const b of balonlar) {
    const o = sonlar.get(b.id);
    if (!o) continue;
    sonuc[b.no] = { v: o.deger !== null ? Number(o.deger) : o.nitel === 'gecer' ? 'Geçer' : 'Geçmez', ok: o.uygun, at: Date.parse(o.zaman) };
  }
  return sonuc;
}

// Parçanın yazdığı ölçüm kaydından sunucuya gidecek satırlar: yalnız değişen balonlar; mastar nitel, öteki sayı (uygunluğu sunucu hesaplar).
export function yeniOlcumler(balonlar: readonly KmBalon[], onceki: Readonly<Record<number, Olcum>>, yeni: Readonly<Record<number, Olcum>>): KmOlcumGirdisi[] {
  const satirlar: KmOlcumGirdisi[] = [];
  for (const b of balonlar) {
    const o = yeni[b.no];
    if (!o || o === onceki[b.no]) continue;
    if (b.alt === null && b.ust === null) satirlar.push({ balonId: b.id, nitel: o.ok ? 'gecer' : 'gecmez' });
    else satirlar.push({ balonId: b.id, deger: String(o.v) });
  }
  return satirlar;
}

// Formun balon başına gösterdiği ölçüm. Form parça sırası yazmaz: emrin kalite sayfasında başka parçalara girilmiş sıralı ölçüm burada yalnız
// formun kendi numunesindeyse görünür, yoksa yazılan değer ekranda onun altında kalırdı.
export const formOlcumleri = (olcumler: readonly KmOlcum[], numuneId?: number): ReadonlyMap<number, KmOlcum> =>
  balonOlcumleri(olcumler.filter((o) => o.parcaSirasi === null || (numuneId !== undefined && o.numuneId === numuneId)));

// Kalite Merkezi'nin iş emri satırı 'ue-<kimlik>' biçimindedir (596); ölçüm ve numune üretim emri kimliğiyle tutulur.
export function uretimEmriKimligi(satirKimligi: string): number | null {
  const m = /^ue-([1-9][0-9]{0,9})$/.exec(satirKimligi);
  return m ? Number(m[1]) : null;
}

const ZAMAN_ADI: Record<KmNumuneKurali['ne'], (n: number | undefined) => string> = {
  ilk: () => 'İlk parça',
  her: (n) => `Her ${String(n ?? '')} parça`,
  sure: (n) => `${String(n ?? '')} dakikada bir`,
  vardiya: () => 'Vardiya başı',
  son: () => 'Son parça',
  aql: () => 'AQL lot',
};
export function numuneKuraliMetni(k: KmNumuneKurali): string {
  if (k.ne === 'aql' && k.aql) return `AQL lot · seviye ${k.aql.seviye} · kritik ${aqlMetni(k.aql.kr)}, majör ${aqlMetni(k.aql.mj)}, minör ${aqlMetni(k.aql.mn)}`;
  const kim = k.kim.map((x) => (x === 'kalite' ? 'Kalite' : 'Operatör')).join(' + ');
  const balon = k.balonlar === 'hepsi' ? 'tüm balonlar' : k.balonlar === 'kritik' ? 'kritik balonlar' : `balon ${k.balonlar.join(', ')}`;
  return [ZAMAN_ADI[k.ne](k.n), kim, balon, k.kapi ? 'kalite kararı bekler' : null].filter(Boolean).join(' · ');
}

export const NUMUNE_DURUMU: Record<KmNumune['durum'], { ad: string; ton: 'bilgi' | 'tamam' | 'uyari' | 'hata' }> = {
  bekliyor: { ad: 'Bekliyor', ton: 'uyari' },
  olculuyor: { ad: 'Ölçülüyor', ton: 'bilgi' },
  onay: { ad: 'Onaylandı', ton: 'tamam' },
  ret: { ad: 'Reddedildi', ton: 'hata' },
  sapma: { ad: 'Sapma onayı', ton: 'uyari' },
};

// CMM sonuç dosyası (1439 a): kodlama istemcide çözülür. Geçerli UTF-8 değilse Türkçe Windows kodlaması (1254) sayılır; sunucu metni alır.
export function cmmMetniCoz(bayt: Uint8Array): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bayt); } catch { return new TextDecoder('windows-1254').decode(bayt); }
}

// Sunucunun sınırı (KM_CMM_METIN_SINIRI); büyük dosya gönderilmeden söylenir. Sözleşme değer olarak ithal edilmez (zod istemciye girmez).
export const CMM_METIN_SINIRI = 900000;

// Son seçilen sütun eşlemesi aynı başlıklı dosya için tarayıcıda hatırlanır (sunucuda biçim profili tutulmaz).
export const CMM_ESLEME_ANAHTARI = 'km-cmm-esleme';
export const cmmBaslikImzasi = (basliklar: readonly string[]): string => basliklar.map((b) => b.trim().toLowerCase()).join('␟');

export const CMM_DURUMU = {
  eslesti: { ad: 'Yazılacak', ton: 'tamam' },
  nominalFarki: { ad: 'Nominal farklı', ton: 'uyari' },
  eslesmedi: { ad: 'Balon yok', ton: 'pasif' },
  belirsiz: { ad: 'Belirsiz', ton: 'uyari' },
  yinelenen: { ad: 'Yinelenen', ton: 'uyari' },
  degerYok: { ad: 'Değer yok', ton: 'pasif' },
  nitelBalon: { ad: 'Geçer/geçmez', ton: 'pasif' },
} as const satisfies Record<string, { ad: string; ton: 'tamam' | 'uyari' | 'pasif' }>;

// Yazılan satır ve yazılmayan sınır dışı satır; kural sunucunundur (cmm-kurallar.ts yazilacakSatirlar), ekran nedenini yazmadan önce gösterir.
export const cmmYazilir = (s: Pick<KmCmmSatiri, 'satir' | 'durum'>, onay: ReadonlySet<number>): boolean => s.durum === 'eslesti' || (s.durum === 'nominalFarki' && onay.has(s.satir));
export function cmmAtlananlar(satirlar: readonly KmCmmSatiri[], onay: ReadonlySet<number>) {
  const atlanan = satirlar.filter((s) => !cmmYazilir(s, onay));
  const kirmizi = atlanan.filter((s) => s.uygun === false);
  return {
    atlanan: atlanan.length, bilinmeyen: atlanan.filter((s) => s.olculen !== null && s.uygun === null).length, kirmizi: kirmizi.length,
    balonlar: [...new Set(kirmizi.map((s) => s.balonNo!))].sort((a, b) => a - b),
    nominal: kirmizi.some((s) => s.durum === 'nominalFarki'), yinelenen: kirmizi.some((s) => s.durum === 'yinelenen'),
  };
}

// 4061 d: çalışma alanındaki tablo satırının balon numarası. Matris ve Cp/Cpk satırı balon no'dur, kontrol planı ürün satırı "b<no>-<sıra>";
// proses satırı ("p<sıra>") ve başka anahtar balona bağlı değildir.
export function satirBalonu(anahtar: string | undefined): number | null {
  const m = /^b?(\d+)(?:-\d+)?$/.exec(anahtar ?? '');
  return m ? Number(m[1]) : null;
}

// 4207 C: Resim ve modeller iki kiplidir. Tablo parçasız yoktur: parça seçili değilken adres ne derse desin Balonlama açılır
// (başka görünümden parça geçişiyle gelindiğinde adreste henüz parça yoktur).
export type StudyoKipi = 'balon' | 'tablo';
export const studyoKipi = (malzemeNo: number | null, adrestekiKip: string | null): StudyoKipi =>
  (malzemeNo !== null && adrestekiKip === 'tablo' ? 'tablo' : 'balon');
