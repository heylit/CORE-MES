import type {
  KmOlcuBirimi,
  KmBalon, KmBalonlarGovdesi, KmKontrolAsamasi, KmKontrolTablosuGovdesi, KmNumuneKurali, KmNumunePlani, KmPfmeaKaynagi,
  KmPfmeaZinciri, KmProsesKarakteristigi, KmProsesSatiri, KmResim,
} from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { OLCU_TURU_ADI } from '../../../ortak/cizim/okuma.ts';
import { operasyonMetni, opunPlani, type RotaOperasyonu } from './gruplar.ts';
import { ozelSinifMi } from './matris.ts';
import { olceniOku, OLCENLER, ZAMANLAR } from './numune-plani.ts';

// 3848-3 kontrol planı tablosu (AIAG biçimi): satır balon (karakteristik). Kontrol eden operasyon grup atamasıdır (3693), oluşturan
// operasyon ve sınıf karakteristik matrisinden (3848-1), numune op'un numune planından (3689-2). Yeni olan yalnız aşama ve tepki planıdır.
export const ASAMALAR: readonly { deger: KmKontrolAsamasi; ad: string }[] = [
  { deger: 'prototip', ad: 'Prototip' }, { deger: 'on_seri', ad: 'Ön seri' }, { deger: 'seri', ad: 'Seri' },
];
// 4250 / 4207-7d: Tip hücresinin öneri listesi (taslak; Excel'deki liste gelince değişir). Çizimden okunan balon tipi aynı
// adla yazıldığı için liste okuma adlarıyla başlar; listede olmayan tip (GD&T adı, eski değer) serbest kalır.
export const KARAKTERISTIK_TIPLERI: readonly string[] = [...new Set([...Object.values(OLCU_TURU_ADI), 'Geometrik tolerans', 'Görsel'])];
export const asamaAdi = (a: KmKontrolAsamasi | null | undefined): string => ASAMALAR.find((x) => x.deger === a)?.ad ?? 'Aşama seçilmedi';

export interface KontrolSatiri {
  no: number; olcu: string; tur: string | null; sinif: string | null; tolerans: string;
  olusturan: string | null; kontrolEden: string[]; olcum: string | null; numune: string[]; tepki: string | null;
}

const sayiMetni = (v: string | number | null): string | null => (v === null ? null : String(v));

// Tolerans yazılı metin; yoksa alt-üst sınırdan kurulur; ikisi de yoksa boş (uydurulmaz).
export function toleransMetni(b: Pick<KmResim['balonlar'][number], 'tolerans' | 'alt' | 'ust'>): string {
  if (b.tolerans) return b.tolerans;
  const alt = sayiMetni(b.alt), ust = sayiMetni(b.ust);
  if (alt !== null && ust !== null) return `${alt} – ${ust}`;
  if (alt !== null) return `≥ ${alt}`;
  if (ust !== null) return `≤ ${ust}`;
  return '';
}

function olcumMetni(b: KmResim['balonlar'][number]): string | null {
  const yontem = b.yontem === 'cmm' ? 'CMM' : b.yontem === 'elle' ? 'Elle' : null;
  const parca = [b.alet, yontem].filter((x): x is string => Boolean(x));
  return parca.length > 0 ? parca.join(' · ') : null;
}

const kuralKapsar = (k: KmNumuneKurali, b: KmResim['balonlar'][number]): boolean =>
  k.balonlar === 'hepsi' || (k.balonlar === 'kritik' ? b.kritik : k.balonlar.includes(b.no));

export function kuralMetni(k: KmNumuneKurali): string {
  const zaman = ZAMANLAR.find((z) => z.ne === k.ne)?.ad ?? k.ne;
  const ne = k.n === undefined ? zaman : zaman.replace('N', String(k.n));
  return `${ne} · ${OLCENLER.find((o) => o.deger === olceniOku(k.kim))?.ad ?? ''}`;
}

export function kontrolPlaniKur(resim: KmResim, rota: readonly RotaOperasyonu[], planlar: readonly KmNumunePlani[]): KontrolSatiri[] {
  const opAdi = new Map(rota.map((o) => [o.operasyonId, operasyonMetni(o)]));
  const kontrol = new Map<number, RotaOperasyonu[]>();
  for (const g of resim.gruplar ?? []) {
    for (const o of g.operasyonlar) {
      const r = rota.find((x) => x.operasyonId === o.operasyonId);
      if (!r) continue;
      for (const no of g.balonlar) kontrol.set(no, [...(kontrol.get(no) ?? []), r]);
    }
  }
  return [...resim.balonlar].sort((a, b) => a.no - b.no).map((b): KontrolSatiri => {
    const kontrolEden = [...(kontrol.get(b.no) ?? [])].sort((x, y) => x.opNo - y.opNo);
    const numune = kontrolEden.flatMap((o) => (opunPlani(planlar, o)?.kurallar ?? [])
      .filter((k) => kuralKapsar(k, b)).map((k) => `Op ${String(o.opNo)}: ${kuralMetni(k)}`));
    const olusturan = b.olusturanOperasyonId ?? null;
    return {
      no: b.no, olcu: b.nominal, tur: b.tur, sinif: b.sinif ?? (b.kritik ? 'Kritik' : null), tolerans: toleransMetni(b),
      olusturan: olusturan === null ? null : (opAdi.get(olusturan) ?? 'Rotada yok'),
      kontrolEden: kontrolEden.map(operasyonMetni), olcum: olcumMetni(b),
      numune: b.siklik ? [b.siklik, ...numune] : numune, tepki: b.tepkiPlani ?? null,
    };
  });
}

// 3970 a: PFMEA bağı. Ürün karakteristiği balon numarasıyla PFMEA zincirine eşleşir; proses karakteristiği Kalite'de yazılan satırdır ve
// zincire kararlı zincir numarasıyla bağlanır. Kontrol yöntemi zincirin önleme ve tespitinden canlı okunur (burada yazılmaz).
// Riskli zincir (AP Yüksek ya da balonu CC/SC) karşılıksızsa ya da karşılığında tepki (proseste numune de) yoksa satır "eksik"tir.
export type PlanCesidi = 'urun' | 'proses' | 'eksik';
export type PfmeaOnceligi = NonNullable<KmPfmeaZinciri['oncelik']>;
export interface PlanSatiri {
  anahtar: string; cesit: PlanCesidi;
  urun: KontrolSatiri | null; proses: KmProsesKarakteristigi | null; zincir: KmPfmeaZinciri | null;
  pfmeaYontemi: string | null; oncelik: PfmeaOnceligi | null; zincirler: number[]; pfmeadaYok: boolean; eksik: string | null;
}

const ONCELIK_SIRASI: readonly PfmeaOnceligi[] = ['yuksek', 'orta', 'dusuk'];
export const ONCELIK_ADI: Record<PfmeaOnceligi, string> = { yuksek: 'Yüksek', orta: 'Orta', dusuk: 'Düşük' };
const enYuksek = (z: readonly KmPfmeaZinciri[]): PfmeaOnceligi | null =>
  ONCELIK_SIRASI.find((o) => z.some((x) => x.oncelik === o)) ?? null;
const yontemMetni = (z: readonly KmPfmeaZinciri[]): string | null => {
  const parca = z.map((x) => [x.onleme ? `Önleme: ${x.onleme}` : null, x.tespit ? `Tespit: ${x.tespit}` : null].filter(Boolean).join(' · ')).filter((x) => x !== '');
  return parca.length > 0 ? [...new Set(parca)].join('; ') : null;
};
const bos = (v: string | null | undefined): boolean => v === null || v === undefined || v.trim() === '';

export function pfmeaPlaniKur(satirlar: readonly KontrolSatiri[], proses: readonly KmProsesKarakteristigi[], pfmea: KmPfmeaKaynagi | null): PlanSatiri[] {
  const zincirler = pfmea?.zincirler ?? [];
  const urun = satirlar.map((s, i): PlanSatiri => {
    const z = zincirler.filter((x) => x.balonNo === s.no);
    const riskli = z.length > 0 && (z.some((x) => x.oncelik === 'yuksek') || ozelSinifMi(s.sinif));
    return {
      anahtar: `b${String(s.no)}-${String(i)}`, cesit: 'urun', urun: s, proses: null, zincir: null,
      pfmeaYontemi: yontemMetni(z), oncelik: enYuksek(z), zincirler: z.map((x) => x.zincirNo), pfmeadaYok: false,
      eksik: riskli && bos(s.tepki) ? 'Tepki planı yok' : null,
    };
  });
  const pr = proses.map((p, i): PlanSatiri => {
    const z = p.zincirNo === null ? [] : zincirler.filter((x) => x.zincirNo === p.zincirNo);
    const riskli = z.some((x) => x.oncelik === 'yuksek');
    const eksikler = riskli ? [bos(p.numune) ? 'numune' : null, bos(p.tepki) ? 'tepki' : null].filter((x): x is string => x !== null) : [];
    return {
      anahtar: `p${String(i)}`, cesit: 'proses', urun: null, proses: p, zincir: null,
      pfmeaYontemi: yontemMetni(z), oncelik: enYuksek(z), zincirler: p.zincirNo === null ? [] : [p.zincirNo],
      pfmeadaYok: pfmea !== null && p.zincirNo !== null && z.length === 0,
      eksik: eksikler.length === 2 ? 'Numune ve tepki yazılmadı' : eksikler[0] === 'numune' ? 'Numune yazılmadı' : eksikler[0] === 'tepki' ? 'Tepki planı yok' : null,
    };
  });
  const balonlar = new Set(satirlar.map((s) => s.no));
  const bagliZincirler = new Set(proses.flatMap((p) => (p.zincirNo === null ? [] : [p.zincirNo])));
  const karsiliksiz = zincirler.filter((z) => z.oncelik === 'yuksek' && (z.balonNo === null ? !bagliZincirler.has(z.zincirNo) : !balonlar.has(z.balonNo)))
    .map((z): PlanSatiri => ({
      anahtar: `z${String(z.zincirNo)}`, cesit: 'eksik', urun: null, proses: null, zincir: z,
      pfmeaYontemi: yontemMetni([z]), oncelik: z.oncelik, zincirler: [z.zincirNo], pfmeadaYok: false,
      eksik: z.balonNo === null ? 'Proses satırı yok' : `Balon ${String(z.balonNo)} resimde yok`,
    }));
  return [...urun, ...pr, ...karsiliksiz];
}

// Proses satırına bağlanabilen zincirler: balonu olmayanlar (balonlu zincir ürün karakteristiğidir).
export const prosesZincirleri = (pfmea: KmPfmeaKaynagi | null): KmPfmeaZinciri[] => (pfmea?.zincirler ?? []).filter((z) => z.balonNo === null);

// Düzenleme taslağı: aşama, balon numarasıyla tepki metni ve proses satırları. Boş metin satır taşımaz (sunucuda tepki kalkar); adı boş
// proses satırı gönderilmez.
export interface ProsesTaslagi {
  anahtar: number; operasyon: string; kayitliOpNo: number; karakteristik: string; spesifikasyon: string; olcum: string; numune: string; siklik: string; tepki: string; zincirNo: string;
}
export interface KontrolTaslagi { asama: KmKontrolAsamasi | null; tepkiler: Record<number, string>; proses: ProsesTaslagi[]; balonlar: Record<number, BalonTaslagi> }
// Operasyon hücresinin değeri: operasyonun kimliği; kimliği bilinmeyen eski satırda yazıldığı numara.
export const operasyonDegeri = (p: Pick<KmProsesKarakteristigi, 'operasyonId' | 'kayitliOpNo'>): string => (p.operasyonId === null ? `no-${String(p.kayitliOpNo)}` : String(p.operasyonId));
// Operasyonu bilinmeyen ya da yürürlükteki rotada olmayan satır; öteki operasyonun adıyla gösterilmez.
export const prosesOperasyonMetni = (p: Pick<KmProsesKarakteristigi, 'operasyonId' | 'kayitliOpNo'>, rota: readonly RotaOperasyonu[]): { metin: string; bagli: boolean } => {
  const o = rota.find((x) => x.operasyonId === p.operasyonId);
  if (o) return { metin: operasyonMetni(o), bagli: true };
  return { metin: `${p.operasyonId === null ? 'Operasyonu belirsiz' : 'Operasyonu rotada yok'} (eski Op ${String(p.kayitliOpNo)})`, bagli: false };
};
export const prosesTaslagi = (p: Partial<KmProsesKarakteristigi>, anahtar: number): ProsesTaslagi => ({
  anahtar, operasyon: p.operasyonId === undefined || p.kayitliOpNo === undefined ? '' : operasyonDegeri({ operasyonId: p.operasyonId, kayitliOpNo: p.kayitliOpNo }),
  kayitliOpNo: p.kayitliOpNo ?? 0, karakteristik: p.karakteristik ?? '', spesifikasyon: p.spesifikasyon ?? '', olcum: p.olcum ?? '',
  numune: p.numune ?? '', siklik: p.siklik ?? '', tepki: p.tepki ?? '', zincirNo: p.zincirNo == null ? '' : String(p.zincirNo),
});
export const kontrolTaslagiKur = (resim: KmResim): KontrolTaslagi => ({
  asama: resim.kontrolAsamasi ?? null,
  tepkiler: Object.fromEntries(resim.balonlar.map((b) => [b.no, b.tepkiPlani ?? ''])),
  proses: (resim.prosesKarakteristikleri ?? []).map((p, i) => prosesTaslagi(p, i + 1)),
  balonlar: Object.fromEntries(resim.balonlar.map((b) => [b.no, balonTaslagiKur(b)])),
});
const metinVeyaNull = (v: string): string | null => (v.trim() === '' ? null : v.trim());
export const prosesGovdesi = (t: readonly ProsesTaslagi[]): KmProsesSatiri[] => t
  .filter((p) => p.karakteristik.trim() !== '' && p.operasyon !== '')
  .map((p) => ({
    operasyonId: p.operasyon.startsWith('no-') ? null : Number(p.operasyon), kayitliOpNo: p.kayitliOpNo, karakteristik: p.karakteristik.trim(), spesifikasyon: metinVeyaNull(p.spesifikasyon), olcum: metinVeyaNull(p.olcum),
    numune: metinVeyaNull(p.numune), siklik: metinVeyaNull(p.siklik), tepki: metinVeyaNull(p.tepki), zincirNo: p.zincirNo === '' ? null : Number(p.zincirNo),
  }));
export const kontrolGovdesi = (resim: KmResim, t: KontrolTaslagi): KmKontrolTablosuGovdesi => ({
  surum: resim.kontrolTablosuSurum ?? 1, planSurum: resim.surum, asama: t.asama,
  tepkiler: Object.entries(t.tepkiler).map(([no, tepki]) => ({ no: Number(no), tepki: tepki.trim() })).filter((x) => x.tepki !== '').sort((a, b) => a.no - b.no),
  // Proses satırlarını okumayan eski sunucu cevabında alan yoktur; o zaman satır da gönderilmez (sunucuda dokunulmaz).
  ...(resim.prosesKarakteristikleri !== undefined || t.proses.length > 0 ? { prosesKarakteristikleri: prosesGovdesi(t.proses) } : {}),
});
export const kontrolTaslagiDegisti = (resim: KmResim, t: KontrolTaslagi): boolean =>
  JSON.stringify(kontrolGovdesi(resim, kontrolTaslagiKur(resim))) !== JSON.stringify(kontrolGovdesi(resim, t));

// 4181 b: Proses'teki kontrol planı satırları PFMEA sırasıyla dizer: operasyon, sonra zincir numarası. Ürün satırının operasyonu bağlı
// zincirlerinden (en küçük op), proses satırınınki kendi operasyonundan, eksik satırınki zincirinden gelir. PFMEA'da karşılığı olmayan
// satır (zincirsiz balon) en sona düşer; operasyonsuz zincirli satır ondan önce, zincir sırasıyla. Eşitlikte bugünkü sıra korunur.
export function planOpNo(s: PlanSatiri, pfmea: KmPfmeaKaynagi | null): number | null {
  if (s.proses) return s.proses.opNo;
  if (s.zincir) return s.zincir.opNo;
  const oplar = (pfmea?.zincirler ?? []).filter((z) => s.zincirler.includes(z.zincirNo) && z.opNo !== null).map((z) => z.opNo as number);
  return oplar.length > 0 ? Math.min(...oplar) : null;
}

export function pfmeaSirasi(plan: readonly PlanSatiri[], pfmea: KmPfmeaKaynagi | null): PlanSatiri[] {
  const SON = Number.MAX_SAFE_INTEGER;
  const anahtar = plan.map((s, i) => ({ s, i, op: planOpNo(s, pfmea) ?? SON, z: s.zincirler.length > 0 ? Math.min(...s.zincirler) : SON }));
  return anahtar.sort((a, b) => a.op - b.op || a.z - b.z || a.i - b.i).map((x) => x.s);
}

// 4181-2: Düzenleme kipindeki tepki tablosu planla aynı sırada durur (Proses'te PFMEA sırası, KM sekmesinde balon sırası): balonlar plandaki
// ilk ürün satırlarının sırasıyla gelir; planda ürün satırı olmayan balon bugünkü sırasıyla sona düşer.
export function tepkiSirasi(satirlar: readonly KontrolSatiri[], plan: readonly PlanSatiri[]): KontrolSatiri[] {
  const sira = new Map<number, number>();
  for (const s of plan) if (s.urun !== null && !sira.has(s.urun.no)) sira.set(s.urun.no, sira.size);
  const SON = Number.MAX_SAFE_INTEGER;
  return satirlar.map((s, i) => ({ s, i, k: sira.get(s.no) ?? SON })).sort((a, b) => a.k - b.k || a.i - b.i).map((x) => x.s);
}

// 4207 dilim 4: kontrol planı ızgarasında balonun Excel alanları (Balonlama_Listesi sütunları) hücre içinde yazılır. Taslak metindir;
// kayıtta balon planı resmin bütün balonlarıyla yazılır (yer, yöntem, kritik ve ayrıntının yazılmayan alanları olduğu gibi gider).
export interface BalonTaslagi {
  nominal: string; tolerans: string; alt: string; ust: string; tur: string; tanim: string; detay: string; musteriKodu: string;
  birim: string; datum: string; adet: string; alet: string; siklik: string; olcumNotu: string;
}
export type BalonAlani = keyof BalonTaslagi;
type KmBalonGirdisi = KmBalonlarGovdesi['balonlar'][number];

export const BIRIMLER: readonly { deger: KmOlcuBirimi; ad: string }[] = [
  { deger: 'mm', ad: 'mm' }, { deger: 'inc', ad: 'inç' }, { deger: 'derece', ad: 'derece' }, { deger: 'ra_um', ad: 'Ra µm' }, { deger: 'nm', ad: 'Nm' },
];

// Uzunluk sınırları sözleşme ve veritabanı kısıtıyla aynı (paylasilan/sozlesme/kalite-merkezi-studyo.ts kmBalonGirdisi).
export const BALON_ALAN_SINIRI: Readonly<Record<BalonAlani, number>> = {
  nominal: 80, tolerans: 80, alt: 17, ust: 17, tur: 40, tanim: 120, detay: 40, musteriKodu: 20, birim: 10, datum: 40, adet: 3, alet: 80, siklik: 80, olcumNotu: 300,
};

const yazi = (v: string | null | undefined): string => v ?? '';
export const balonTaslagiKur = (b: KmBalon): BalonTaslagi => ({
  nominal: b.nominal, tolerans: yazi(b.tolerans), alt: yazi(b.alt), ust: yazi(b.ust), tur: yazi(b.tur),
  tanim: yazi(b.ayrinti?.tanim), detay: yazi(b.ayrinti?.detay), musteriKodu: yazi(b.ayrinti?.musteriKodu), birim: yazi(b.ayrinti?.birim),
  datum: yazi(b.ayrinti?.datum), adet: b.ayrinti?.adet == null ? '' : String(b.ayrinti.adet), alet: yazi(b.alet), siklik: yazi(b.siklik),
  olcumNotu: yazi(b.ayrinti?.olcumNotu),
});

const SINIR = /^-?\d{1,9}([.,]\d{1,6})?$/;
const sinirSayisi = (v: string): number | null => (SINIR.test(v.trim()) ? Number(v.trim().replace(',', '.')) : null);

// Hücre hatası (alan -> ileti); hata varken Kaydet kapalıdır. Tek taraflı sınır geçerlidir (4207 3b); ikisi doluysa alt <= üst.
export function balonHatalari(t: BalonTaslagi): Partial<Record<BalonAlani, string>> {
  const h: Partial<Record<BalonAlani, string>> = {};
  for (const a of Object.keys(BALON_ALAN_SINIRI) as BalonAlani[]) {
    if (t[a].trim().length > BALON_ALAN_SINIRI[a]) h[a] = `En çok ${String(BALON_ALAN_SINIRI[a])} karakter.`;
  }
  if (t.nominal.trim() === '') h.nominal = 'Nominal zorunlu.';
  const alt = t.alt.trim() === '' ? null : sinirSayisi(t.alt);
  const ust = t.ust.trim() === '' ? null : sinirSayisi(t.ust);
  if (t.alt.trim() !== '' && alt === null) h.alt = 'Sayı olmalı (en çok altı ondalık).';
  if (t.ust.trim() !== '' && ust === null) h.ust = 'Sayı olmalı (en çok altı ondalık).';
  if (alt !== null && ust !== null && alt > ust) h.ust = 'Üst sınır alttan küçük.';
  if (t.adet.trim() !== '' && !/^\d{1,3}$/.test(t.adet.trim())) h.adet = '1 ile 999 arası tam sayı.';
  else if (t.adet.trim() !== '' && Number(t.adet) < 1) h.adet = '1 ile 999 arası tam sayı.';
  if (t.birim !== '' && !BIRIMLER.some((b) => b.deger === t.birim)) h.birim = 'Listeden seçin.';
  return h;
}

const bosNull = (v: string): string | null => (v.trim() === '' ? null : v.trim());
// Resmin bütün balonları: taslağı olan balonun yazılan alanları taslaktan, gerisi kayıtlı balondan.
export function balonGirdileri(resim: KmResim, taslak: Readonly<Record<number, BalonTaslagi>>): KmBalonGirdisi[] {
  return resim.balonlar.map((b): KmBalonGirdisi => {
    const t = taslak[b.no] ?? balonTaslagiKur(b);
    const a = b.ayrinti;
    return {
      id: b.id, no: b.no, nominal: t.nominal.trim(), tolerans: bosNull(t.tolerans), alt: bosNull(t.alt), ust: bosNull(t.ust),
      alet: bosNull(t.alet), siklik: bosNull(t.siklik), kritik: b.kritik, yontem: b.yontem, olcuAletiGerekir: b.olcuAletiGerekir, tur: bosNull(t.tur),
      sayfa: b.sayfa, x: b.x, y: b.y, yaziKutusu: b.yaziKutusu, yer: b.yer ?? null, yerKipi: b.yerKipi ?? null,
      // Ayrıntıyı göndermeyen sunucu cevabında alan yoktur; o zaman ayrıntı gönderilmez (sunucuda olduğu gibi kalır).
      ...(a === undefined ? {} : {
        ayrinti: {
          detay: bosNull(t.detay), musteriKodu: bosNull(t.musteriKodu), tanim: bosNull(t.tanim),
          birim: t.birim === '' ? null : t.birim as KmOlcuBirimi, datum: bosNull(t.datum),
          adet: t.adet.trim() === '' ? null : Number(t.adet), olcumNotu: bosNull(t.olcumNotu),
        },
      }),
    };
  });
}
export const balonlarDegisti = (resim: KmResim, t: KontrolTaslagi): boolean =>
  resim.balonlar.some((b) => { const k = balonTaslagiKur(b); const y = t.balonlar[b.no]; return y !== undefined && (Object.keys(k) as BalonAlani[]).some((a) => k[a].trim() !== y[a].trim()); });
export const balonTaslagiHatali = (t: KontrolTaslagi): boolean => Object.values(t.balonlar).some((b) => Object.keys(balonHatalari(b)).length > 0);

// Proses satırının hücre sınırları sözleşmeyle aynı (kmProsesKarakteristigi). Karakteristiği boş satır gönderilemez: sessizce düşmesin diye
// hücre hatasıdır (satır kaldırılır ya da doldurulur).
const PROSES_SINIRI: Readonly<Partial<Record<keyof ProsesTaslagi, number>>> = { karakteristik: 120, spesifikasyon: 120, olcum: 120, numune: 60, siklik: 60, tepki: 300 };
export function prosesHatalari(p: ProsesTaslagi): Partial<Record<keyof ProsesTaslagi, string>> {
  const h: Partial<Record<keyof ProsesTaslagi, string>> = {};
  for (const [a, n] of Object.entries(PROSES_SINIRI) as [keyof ProsesTaslagi, number][]) {
    if (String(p[a]).trim().length > n) h[a] = `En çok ${String(n)} karakter.`;
  }
  if (p.karakteristik.trim() === '') h.karakteristik = 'Karakteristik zorunlu; satırı doldurun ya da kaldırın.';
  return h;
}

// Kaydet kapalıyken nedeni görünür satırda söylenir (hatalı hücre yatay kaydırmada görünmeyebilir); adlar ızgaradaki hücre adlarıyla aynı.
const BALON_ALAN_ADI: Readonly<Record<BalonAlani, string>> = {
  nominal: 'Nominal', tolerans: 'Tolerans', alt: 'Alt sınır', ust: 'Üst sınır', tur: 'Tip', tanim: 'Tanım', detay: 'Sayfa / detay', musteriKodu: 'Müşteri kodu',
  birim: 'Birim', datum: 'Datum', adet: 'Adet', alet: 'Ölçüm ekipmanı', siklik: 'Sıklık', olcumNotu: 'Ölçüm notu',
};
const PROSES_ALAN_ADI: Readonly<Partial<Record<keyof ProsesTaslagi, string>>> = {
  karakteristik: 'Karakteristik', spesifikasyon: 'Spesifikasyon', olcum: 'Ölçüm', numune: 'Numune', siklik: 'Sıklık', tepki: 'Tepki planı',
};
export function hataliHucreler(t: KontrolTaslagi): string[] {
  const nolar = Object.keys(t.balonlar).map(Number).sort((a, b) => a - b);
  const balon = nolar.flatMap((no) => {
    const h = Object.keys(balonHatalari(t.balonlar[no]!)) as BalonAlani[];
    return [...h.map((a) => `Balon ${String(no)} ${BALON_ALAN_ADI[a]}`), ...((t.tepkiler[no] ?? '').trim().length > 300 ? [`Balon ${String(no)} Tepki planı`] : [])];
  });
  const proses = t.proses.flatMap((p, i) => (Object.keys(prosesHatalari(p)) as (keyof ProsesTaslagi)[]).map((a) => `Proses satırı ${String(i + 1)} ${PROSES_ALAN_ADI[a] ?? a}`));
  return [...balon, ...proses];
}
export function hataOzeti(t: KontrolTaslagi): string | null {
  const h = hataliHucreler(t);
  if (h.length === 0) return null;
  const ilk = h.slice(0, 4).join(', ');
  return `${String(h.length)} hücre hatalı: ${ilk}${h.length > 4 ? ` ve ${String(h.length - 4)} hücre daha` : ''}. Düzeltince Kaydet açılır.`;
}
export const kontrolTaslagiHatali = (t: KontrolTaslagi): boolean => balonTaslagiHatali(t)
  || t.proses.some((p) => Object.keys(prosesHatalari(p)).length > 0) || Object.values(t.tepkiler).some((x) => x.trim().length > 300);

// 4207 dilim 6b (kullanıcı kararı 06.12 13:10Z, Soru Merkezi 2 kartı "c Taslak tabloyla yazılsın"): sınıfa göre kontrol sıklığı önerisi.
// KAYNAKSIZ TASLAK: değerler bir kalite rehberinden alınmadı; kullanıcının Excel rehberi gelince bu tablo değişir. Öneri kendiliğinden
// yazılmaz: kullanıcı düğmeyle taslağa alır, yalnız sıklığı boş ve sınıfı tablodaki balona.
export const SINIF_SIKLIK_ONERISI: Readonly<Record<string, string>> = {
  CC: 'Her parça', KK: 'Her parça', SC: 'İlk parça + her 10', IC: 'İlk parça + her 25',
};
export function siklikOnerileri(t: KontrolTaslagi, siniflar: ReadonlyMap<number, string | null>): Map<number, string> {
  const sonuc = new Map<number, string>();
  for (const [no, b] of Object.entries(t.balonlar)) {
    const oneri = SINIF_SIKLIK_ONERISI[siniflar.get(Number(no)) ?? ''];
    if (oneri !== undefined && b.siklik.trim() === '') sonuc.set(Number(no), oneri);
  }
  return sonuc;
}

// 4250 / 4207-7c: sınıf ile PFMEA şiddeti tutarlılığı. Balona bağlı zincirlerin en yüksek şiddetine bakılır; şiddet yoksa uyarı yok.
// KAYNAKSIZ TASLAK (6b kararı gibi): eşikler bir rehberden alınmadı; kullanıcının Excel kritiklik rehberi gelince değişir. Uyarı kaydı durdurmaz.
export const SIDDET_ESIKLERI = { emniyet: 9, onemli: 5 } as const;
export function balonSiddetleri(pfmea: KmPfmeaKaynagi | null): Map<number, number> {
  const sonuc = new Map<number, number>();
  for (const z of pfmea?.zincirler ?? []) {
    if (z.balonNo === null || z.siddet === null) continue;
    sonuc.set(z.balonNo, Math.max(sonuc.get(z.balonNo) ?? 0, z.siddet));
  }
  return sonuc;
}
export interface SiddetUyarisiMetni { tam: string; kisa: string }
export function siddetUyarisi(sinif: string | null, siddet: number | undefined): SiddetUyarisiMetni | null {
  if (siddet === undefined) return null;
  const s = `PFMEA şiddeti ${String(siddet)}`;
  const k = `Şiddet ${String(siddet)}`;
  const emniyet = sinif === 'CC' || sinif === 'KK';
  if (siddet >= SIDDET_ESIKLERI.emniyet && !emniyet) return { tam: `${s}: CC ya da KK beklenir`, kisa: `${k} · CC/KK beklenir` };
  if (emniyet && siddet < SIDDET_ESIKLERI.emniyet) return { tam: `${s}: ${sinif ?? ''} için 9-10 beklenir`, kisa: `${k} · 9-10 beklenir` };
  if (sinif === 'SC' && siddet < SIDDET_ESIKLERI.onemli) return { tam: `${s}: SC için 5-8 beklenir`, kisa: `${k} · 5-8 beklenir` };
  return null;
}

// 4250 / 4207-7a: Excel'den panoyla yapıştırma. Satır balon numarasıyla resimdeki balona eşlenir; yalnız yapıştırılan sütunlar yazılır,
// öteki alanlar taslakta kalır. Balonu olmayan, resimde bulunmayan ya da iki kez gelen satır hatalıdır ve eklenmez.
export type YapistirmaAlani = BalonAlani | 'tepki';
export interface YapistirilanBalon { k: string; no: number | null; noMetni: string; alanlar: Partial<Record<YapistirmaAlani, string>> }
export function yapistirilanBalon(r: Record<string, string>, sira: number): YapistirilanBalon {
  const noMetni = (r['no'] ?? '').trim();
  const no = /^\d{1,6}$/.test(noMetni) ? Number(noMetni) : null;
  const alanlar: Partial<Record<YapistirmaAlani, string>> = {};
  // Boş hücre alanı değiştirmez: başlıksız yapıştırmada satırda olmayan sütunlar da boş gelir; silmek hücreden ya da toplu yazmadan yapılır.
  for (const [a, v] of Object.entries(r)) if (a !== 'no' && v.trim() !== '') alanlar[a as YapistirmaAlani] = v;
  return { k: String(sira), no, noMetni, alanlar };
}
export function yapistirmaHatalari(satirlar: readonly YapistirilanBalon[], t: KontrolTaslagi): Map<string, Partial<Record<string, string>>> {
  const sonuc = new Map<string, Partial<Record<string, string>>>();
  const sayi = new Map<number, number>();
  for (const s of satirlar) if (s.no !== null) sayi.set(s.no, (sayi.get(s.no) ?? 0) + 1);
  for (const s of satirlar) {
    const b = s.no === null ? undefined : t.balonlar[s.no];
    if (s.no === null) { sonuc.set(s.k, { no: s.noMetni === '' ? 'Balon numarası yok.' : `Balon numarası tam sayı olmalı: ${s.noMetni}` }); continue; }
    if (b === undefined) { sonuc.set(s.k, { no: `Resimde ${String(s.no)} numaralı balon yok.` }); continue; }
    if ((sayi.get(s.no) ?? 0) > 1) { sonuc.set(s.k, { no: `Balon ${String(s.no)} iki kez yapıştırıldı.` }); continue; }
    const { tepki, ...alanlar } = s.alanlar;
    const h: Partial<Record<string, string>> = {};
    const bh = balonHatalari({ ...b, ...alanlar });
    for (const a of Object.keys(alanlar) as BalonAlani[]) if (bh[a] !== undefined) h[a] = bh[a];
    if (tepki !== undefined && tepki.trim().length > 300) h['tepki'] = 'En çok 300 karakter.';
    if (Object.keys(h).length > 0) sonuc.set(s.k, h);
  }
  return sonuc;
}
export function yapistirmayiUygula(t: KontrolTaslagi, satirlar: readonly YapistirilanBalon[]): KontrolTaslagi {
  const balonlar = { ...t.balonlar };
  const tepkiler = { ...t.tepkiler };
  for (const s of satirlar) {
    const b = s.no === null ? undefined : balonlar[s.no];
    if (s.no === null || b === undefined) continue;
    const { tepki, ...alanlar } = s.alanlar;
    balonlar[s.no] = { ...b, ...alanlar };
    if (tepki !== undefined) tepkiler[s.no] = tepki;
  }
  return { ...t, balonlar, tepkiler };
}

// 4250 / 4207-7b: çoklu satır seçimi ve toplu doldurma. Shift ile seçimde son seçilenle bu satır arasındaki bütün satırlar
// (görünen sırayla) son seçilenin durumunu alır; Shift'siz tek satır açılır ya da kapanır.
export function aralikSec(sira: readonly number[], secili: ReadonlySet<number>, son: number | null, no: number, shift: boolean): Set<number> {
  const yeni = new Set(secili);
  const i = sira.indexOf(no);
  const j = son === null ? -1 : sira.indexOf(son);
  if (!shift || j < 0 || i < 0) {
    if (yeni.has(no)) yeni.delete(no); else yeni.add(no);
    return yeni;
  }
  const ac = secili.has(son as number);
  for (const n of sira.slice(Math.min(i, j), Math.max(i, j) + 1)) { if (ac) yeni.add(n); else yeni.delete(n); }
  return yeni;
}
export function topluYaz(t: KontrolTaslagi, nolar: Iterable<number>, alan: YapistirmaAlani, deger: string): KontrolTaslagi {
  const balonlar = { ...t.balonlar };
  const tepkiler = { ...t.tepkiler };
  for (const no of nolar) {
    const b = balonlar[no];
    if (b === undefined) continue;
    if (alan === 'tepki') tepkiler[no] = deger; else balonlar[no] = { ...b, [alan]: deger };
  }
  return { ...t, balonlar, tepkiler };
}
