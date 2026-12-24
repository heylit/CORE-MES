import { GUN_ADLARI, type Dilim, type GunAdi, type MotorDevamsizligi, type MotorKisisi, type MotorTezgahi, type MotorVardiyasi, type MotorVerisi } from './tipler.ts';

// Kaynak dilimi (1716): takvim, tezgâh ve kişi. Saf: okuma (kaynaklar.ts) sahibi modüllerden gelir, elle veri açık çalışmadandır. Kurallar
// eski yolunkiyle (motor/girdi.betik tmiKaynakIle, rrCevir, tmiOperatorOrani, tmiDevamsizlik) aynıdır; eşdeğerliği kaynaklar.test.ts ve
// kaynaklar-vt.test.ts sınar. Sayı kimlikler motorun diline metin olarak geçer.

export const KAYNAK_ALANLARI = ['vardiyalar', 'calismaGunleri', 'tatiller', 'tezgahlar', 'personel', 'devamsizlik'] as const;
export type KaynakAlani = (typeof KAYNAK_ALANLARI)[number];

// Haftanın günü: 0 pazar ... 6 cumartesi (Vardiya'nın matrisinde 7 pazar, okuma 0'a çevirir).
export type HaftaGunu = 0 | 1 | 2 | 3 | 4 | 5 | 6;
const GUN_SIRASI: Readonly<Record<GunAdi, HaftaGunu>> = { pzt: 1, sal: 2, car: 3, per: 4, cum: 5, cmt: 6, paz: 0 };

export interface KaynakDilimiOkumasi {
  // Aktif vardiyalar, Vardiya'nın sırasıyla.
  vardiyalar: { id: number; bas: string; bit: string; molalar: { bas: string; bit: string }[] }[];
  tatiller: string[];
  // İstasyon okunamazsa (yetki yok) null.
  istasyon: {
    merkezler: { id: number }[];
    istasyonlar: { id: number; kod: string; ad: string; merkezId: number | null; verimYuzde: number | null; operatorOrani: number | null; insanli?: boolean }[];
    makineler: { id: number; kod: string; ad: string; istasyonId: number | null }[];
  } | null;
  // İş merkezi haftası ve kişinin vardiyası; okunmadıysa null (takvim bilinmez).
  // donemKisileri (4931): bekleyen bir düzen değişikliğinden sonra vardiyası olan kişiler.
  takvim: { hafta: { merkezId: number; gun: HaftaGunu; vardiyaId: number }[]; kisiVardiyasi: { kisiId: number; vardiyaId: number }[]; donemKisileri?: number[] } | null;
  // İstasyonun TL saat maliyeti; satırı olmayan ya da TL olmayan istasyon yoktur. Maliyet okunamazsa null.
  istasyonMaliyeti: ReadonlyMap<number, number> | null;
  // Aktif kişiler; kişi okunamazsa null. Yetkinlik, makine ve sınır istasyon okunamazsa boştur.
  kisiler: { id: number; ad: string; gorev: string | null; yetkinlikler: number[]; makineler: number[]; enCok: number | null }[] | null;
  // Onaylı izinli günler (İK ve Vardiya'nın kişi takvimi); okunamazsa null.
  izinler: { kisiId: string; gunler: string[] }[] | null;
}

// Açık çalışmanın aynı alanları, kayıttaki biçimiyle (tipsiz): motor ayarları aynı kimlikte korunur.
export interface KaynakElleVerisi {
  tezgahlar?: readonly Record<string, unknown>[];
  personel?: readonly Record<string, unknown>[];
  devamsizlik?: readonly Record<string, unknown>[];
}

const sirala = (ids: Iterable<number>, sira: ReadonlyMap<number, number>): string[] =>
  [...ids].filter((id) => sira.has(id)).sort((a, b) => sira.get(a)! - sira.get(b)!).map(String);

// Eski yolun rrKur'u gibi: değeri undefined olan alan silinir, öteki yeni alanlar eskinin üstüne yazılır.
function ustuneYaz<T>(eski: Record<string, unknown> | undefined, yeni: Record<string, unknown>): T {
  const o: Record<string, unknown> = { ...(eski ?? {}) };
  for (const [k, v] of Object.entries(yeni)) { if (v === undefined) delete o[k]; else o[k] = v; }
  return o as T;
}
const kopya = <T>(x: T): T => structuredClone(x);
const kimlikle = (l: readonly Record<string, unknown>[] | undefined, id: string): Record<string, unknown> | undefined => {
  const x = l?.find((y) => String(y['id']) === id);
  return x === undefined ? undefined : kopya(x);
};

// 650 a: iş merkezinin haftası (gün adı -> vardiyalar). Haftası okunmayan merkezde tezgâh atölyenin takvimiyle çalışır (undefined).
function merkezHaftasi(o: KaynakDilimiOkumasi, merkezId: number | null, sira: ReadonlyMap<number, number>): MotorTezgahi['hafta'] {
  if (o.takvim === null || o.istasyon === null || merkezId === null || !o.istasyon.merkezler.some((m) => m.id === merkezId)) return undefined;
  const satir = o.takvim.hafta.filter((h) => h.merkezId === merkezId);
  return Object.fromEntries(GUN_ADLARI.map((g) => [g, sirala(satir.filter((h) => h.gun === GUN_SIRASI[g]).map((h) => h.vardiyaId), sira)]));
}

// Atölyenin tek takvimi aktif iş merkezlerinin haftalarının birleşimidir. Hiç vardiyası olmayan hafta boş nesnedir; istasyon ya da takvim
// okunamazsa da boştur (eski yol bu durumda da boş takvim yazar; yeni yol aynısını yapar, düzeltmek davranış değişikliğidir).
function calismaGunleri(o: KaynakDilimiOkumasi, sira: ReadonlyMap<number, number>): MotorVerisi['calismaGunleri'] {
  if (o.takvim === null || o.istasyon === null) return {};
  const merkez = new Set(o.istasyon.merkezler.map((m) => m.id));
  const satir = o.takvim.hafta.filter((h) => merkez.has(h.merkezId));
  const hafta = Object.fromEntries(GUN_ADLARI.map((g) => [g, sirala(new Set(satir.filter((h) => h.gun === GUN_SIRASI[g]).map((h) => h.vardiyaId)), sira)]));
  return GUN_ADLARI.some((g) => hafta[g]!.length > 0) ? hafta : {};
}

// 2601 a: tezgâh ücreti Finans'ın istasyon saat maliyetidir; elle girilmiş ücret de ezilir (proje maliyetiyle tek tanım). Finans'ta satır
// yoksa ücret bilinmez (null). Maliyet hiç okunamadıysa (yetki yok, harita null) son ücret kalır: okuyamayan kullanıcının açılışı ücreti silmesin.
function ucretIzle(a: Record<string, unknown>, o: KaynakDilimiOkumasi, istasyonId: number): void {
  if (o.istasyonMaliyeti === null) return;
  const maliyet = o.istasyonMaliyeti.get(istasyonId) ?? null;
  a['ucret'] = maliyet; a['ucretIst'] = maliyet;
}
// B-2483-15: verim ve tezgâhın vardiya listesi ücret gibi izlenir (girdi.betik verimIzle, vardiyaIzle ile aynı kural).
function verimIzle(a: Record<string, unknown>, verim: number): void {
  const izler = a['verimIst'] !== undefined ? a['verim'] === a['verimIst'] : a['verim'] === verim;
  if (izler) { a['verim'] = verim; a['verimIst'] = verim; }
}
const ayniListe = (x: unknown, y: readonly string[]): boolean => Array.isArray(x) && x.length === y.length && x.every((v, i) => String(v) === y[i]);
function vardiyaIzle(a: Record<string, unknown>, vardiyalar: readonly string[]): void {
  const izler = a['vardiyalarIst'] !== undefined ? ayniListe(a['vardiyalar'], (a['vardiyalarIst'] as unknown[]).map(String)) : ayniListe(a['vardiyalar'], vardiyalar);
  if (izler) { a['vardiyalar'] = [...vardiyalar]; a['vardiyalarIst'] = [...vardiyalar]; }
}
const istasyonVerimi = (yuzde: number | null | undefined): number => ((yuzde ?? 0) > 0 ? yuzde! : 100) / 100;

// 1952 (1953 a, 1954 a, 1957 a, 1959 a): insanlı istasyonun tezgâhları kişilerdir (girdi.betik rrCevir ile aynı kural). O istasyonda bugün
// yetkin ve vardiyası olan her aktif kişiye bir el tezgâhı; kimlik motorun önekiyle (emirler.betik kisiTezgahi). Atama yüzdesi kapasiteyi kesmez.
// 4300: kişi yetkin olduğu her insanlı istasyonda ayrı tezgâh alır; tezgâh o istasyonun iş merkezi haftasında ve kişinin vardiyasında çalışır.
// En küçük kimlikli istasyondaki tezgâh eski kimliği (kisi-<kişi>) taşır, kayıtlı plan değişmez; ötekiler kisi-<kişi>-<istasyon>.
export const KISI_TEZGAH_ONEKI = 'kisi-';
export function kisiTezgahiKimligi(kisiId: number | string, istasyonId: number | string | null = null, ilkIstasyonId: number | string | null = null): string {
  return `${KISI_TEZGAH_ONEKI}${String(kisiId)}${istasyonId === null || String(istasyonId) === String(ilkIstasyonId) ? '' : `-${String(istasyonId)}`}`;
}
// Motor tezgâh kimliğinden kişi ve istasyon: 'kisi-7-10' -> { 7, 10 }; 'kisi-7' -> { 7, null } (kişinin ilk istasyonu ya da eski kayıt).
export function kisiTezgahiCoz(m: string): { kisiId: number; istasyonId: number | null } | null {
  const r = /^kisi-(\d+)(?:-(\d+))?$/.exec(m);
  if (r === null) return null;
  const kisiId = Number(r[1]), istasyonId = r[2] === undefined ? null : Number(r[2]);
  return kisiId > 0 && (istasyonId === null || istasyonId > 0) ? { kisiId, istasyonId } : null;
}
// Aynı anda tek iş alan kaynak: kişinin bütün el tezgâhları tek kaynaktır (4840), makine kendisidir.
export function tekIsKaynagi(m: string): string {
  const k = kisiTezgahiCoz(m);
  return k === null ? m : `${KISI_TEZGAH_ONEKI}${String(k.kisiId)}`;
}
// 4931: bugün vardiyası olmayıp ileri dönemde olan kişinin tezgâhı da kurulur; o güne dek vardiyası yoktur (null), çalışmaz.
function elKisileri(o: KaynakDilimiOkumasi): { id: number; ad: string; vardiya: string | null; gruplar: number[] }[] {
  if (o.istasyon === null || o.kisiler === null) return [];
  const insanli = new Set(o.istasyon.istasyonlar.filter((i) => i.insanli === true).map((i) => i.id));
  const vardiya = new Map((o.takvim?.kisiVardiyasi ?? []).map((k) => [k.kisiId, String(k.vardiyaId)]));
  const donemli = new Set(o.takvim?.donemKisileri);
  return o.kisiler.flatMap((k) => {
    const gruplar = k.yetkinlikler.filter((g) => insanli.has(g)).sort((a, b) => a - b);
    const v = vardiya.get(k.id);
    return gruplar.length > 0 && (v !== undefined || donemli.has(k.id)) ? [{ id: k.id, ad: k.ad, vardiya: v ?? null, gruplar }] : [];
  });
}

function tezgahlar(o: KaynakDilimiOkumasi, elle: KaynakElleVerisi, sira: ReadonlyMap<number, number>): MotorTezgahi[] {
  if (o.istasyon === null) return (elle.tezgahlar ?? []).map((t) => kopya(t) as unknown as MotorTezgahi);
  const istasyon = new Map(o.istasyon.istasyonlar.map((i) => [i.id, i]));
  const kisiTezgahlari = elKisileri(o).flatMap((k) => k.gruplar.map((g) => {
    const ist = istasyon.get(g)!;
    const id = kisiTezgahiKimligi(k.id, g, k.gruplar[0]!);
    const a = kimlikle(elle.tezgahlar, id);
    const maliyet = o.istasyonMaliyeti?.get(ist.id) ?? null;
    if (a !== undefined) { ucretIzle(a, o, ist.id); verimIzle(a, istasyonVerimi(ist.verimYuzde)); }
    const ilk = a === undefined ? { ucret: maliyet, ucretIst: maliyet, verim: istasyonVerimi(ist.verimYuzde), verimIst: istasyonVerimi(ist.verimYuzde) } : {};
    return ustuneYaz<MotorTezgahi>(a, {
      id, ad: k.ad, grup: String(ist.id), grupKod: ist.kod || undefined, grupAd: ist.ad || undefined, ...ilk, vardiyalar: k.vardiya === null ? [] : [k.vardiya],
      hafta: merkezHaftasi(o, ist.merkezId, sira), opOran: 1,
    });
  }));
  return [...makineTezgahlari(o.istasyon, o, elle, sira), ...kisiTezgahlari];
}

function makineTezgahlari(
  ist0: NonNullable<KaynakDilimiOkumasi['istasyon']>, o: KaynakDilimiOkumasi, elle: KaynakElleVerisi, sira: ReadonlyMap<number, number>,
): MotorTezgahi[] {
  const istasyon = new Map(ist0.istasyonlar.map((i) => [i.id, i]));
  return ist0.makineler.flatMap((m) => {
    const ist = m.istasyonId === null ? undefined : istasyon.get(m.istasyonId);
    if (ist === undefined) return [];
    const id = String(m.id);
    const maliyet = o.istasyonMaliyeti?.get(ist.id) ?? null;
    const a = kimlikle(elle.tezgahlar, id);
    const vl = o.vardiyalar.map((v) => String(v.id));
    if (a !== undefined) { ucretIzle(a, o, ist.id); verimIzle(a, istasyonVerimi(ist.verimYuzde)); vardiyaIzle(a, vl); }
    // 69 a: ilk kurulumda ücret istasyon maliyetinden (yoksa null), verim istasyonun verimi, vardiyalar takvimin bütün vardiyaları.
    const ilk = a === undefined
      ? { ucret: maliyet, ucretIst: maliyet, verim: istasyonVerimi(ist.verimYuzde), verimIst: istasyonVerimi(ist.verimYuzde), vardiyalar: vl, vardiyalarIst: [...vl] }
      : {};
    // 561 1 b: operatör oranı istasyonun plan ayarıdır; yoksa 1.
    const opOran = ist.operatorOrani === null || !Number.isFinite(ist.operatorOrani) ? 1 : ist.operatorOrani;
    // 1786 (PLN-7): ekran tezgâhı ve grubunu kimlikle değil kodu ve istasyonun adıyla yazar; boş kod yazılmaz (eski yol gibi).
    const adlar = { kod: m.kod || undefined, grupKod: ist.kod || undefined, grupAd: ist.ad || undefined };
    return [ustuneYaz<MotorTezgahi>(a, { id, ad: m.ad, ...adlar, grup: String(ist.id), ...ilk, hafta: merkezHaftasi(o, ist.merkezId, sira), opOran })];
  });
}

function personel(o: KaynakDilimiOkumasi, elle: KaynakElleVerisi): MotorKisisi[] {
  if (o.kisiler === null) return (elle.personel ?? []).map((p) => kopya(p) as unknown as MotorKisisi);
  const vardiya = new Map((o.takvim?.kisiVardiyasi ?? []).map((k) => [k.kisiId, String(k.vardiyaId)]));
  const el = new Map(elKisileri(o).map((k) => [k.id, k.gruplar]));
  return o.kisiler.map((k) => {
    const id = String(k.id);
    const a = kimlikle(elle.personel, id);
    const gruplar = el.get(k.id) ?? [];
    const makineler = [...k.makineler.map(String), ...gruplar.map((g) => kisiTezgahiKimligi(k.id, g, gruplar[0]!))];
    return ustuneYaz<MotorKisisi>(a, {
      id, ad: k.ad, vardiya: vardiya.get(k.id) ?? '', gruplar: k.yetkinlikler.map(String), makineler, enCok: k.enCok,
      // 2513 a (1716): ayarcılık her okumada kişinin görevindendir (girdi.betik rrCevir ile aynı).
      ayar: k.gorev === 'Ayarcı',
    });
  });
}

// 13.4: onaylı izin motorda devamsızlıktır; sunucu satırı işaretlidir ve her okumada yeniden kurulur, elle satır kalır.
function devamsizlik(o: KaynakDilimiOkumasi, elle: KaynakElleVerisi): MotorDevamsizligi[] | undefined {
  if (o.izinler === null) return elle.devamsizlik === undefined ? undefined : elle.devamsizlik.map((d) => kopya(d) as unknown as MotorDevamsizligi);
  const elleSatir = (elle.devamsizlik ?? []).filter((d) => !d['sunucu']).map((d) => kopya(d) as unknown as MotorDevamsizligi & { kisi?: string });
  const elleGun = new Set(elleSatir.map((d) => `${d.personel || d.kisi || ''}@${d.gun}`));
  const sunucu = o.izinler.flatMap((p) => p.gunler.filter((g) => !elleGun.has(`${p.kisiId}@${g}`)).map((gun) => ({ personel: p.kisiId, gun, sunucu: true as const })));
  return [...elleSatir, ...sunucu];
}

export function kaynakDilimiKur(o: KaynakDilimiOkumasi, elle: KaynakElleVerisi): Pick<MotorVerisi, KaynakAlani> {
  const sira = new Map(o.vardiyalar.map((v, i) => [v.id, i]));
  const vardiyalar: MotorVardiyasi[] = o.vardiyalar.map((v) => ({ id: String(v.id), bas: v.bas, bit: v.bit, molalar: v.molalar.map((m) => ({ bas: m.bas, bit: m.bit })) }));
  const d = devamsizlik(o, elle);
  return {
    vardiyalar, calismaGunleri: calismaGunleri(o, sira), tatiller: o.tatiller.slice(), tezgahlar: tezgahlar(o, elle, sira), personel: personel(o, elle),
    ...(d === undefined ? {} : { devamsizlik: d }),
  };
}

// Planın kapasite okumasındaki (planlama-servis.ts kapasite) onaylı izinli günler; eski yol da devamsızlığı aynı okumadan kurar.
export function kapasitedenIzinler(kp: { kisiler: readonly { id: string; izinli: readonly string[] }[] | null } | null | undefined): KaynakDilimiOkumasi['izinler'] {
  return kp?.kisiler ? kp.kisiler.map((k) => ({ kisiId: k.id, gunler: k.izinli.slice() })) : null;
}

// 1744 a: okunamayan dilimden kurulan alanı tipli yol belirlemez, eski yolun değeri kalır (Reçete ve Rota kaydında makine ya da kişi varsa
// oradan, yoksa açık çalışmadaki gibi, 1742). Kıyas setinde kısıtlı kullanıcıda da fark çıkmaz.
export function kaynakDilimiKapsami(o: KaynakDilimiOkumasi): KaynakAlani[] {
  return KAYNAK_ALANLARI.filter((a) => {
    if (a === 'tezgahlar' || a === 'calismaGunleri') return o.istasyon !== null && o.takvim !== null;
    if (a === 'personel') return o.kisiler !== null;
    return true;
  });
}

export const KAYNAK_DILIMI = {
  ad: 'kaynaklar', kart: 1716, alanlar: KAYNAK_ALANLARI, kur: kaynakDilimiKur,
} as const satisfies Dilim<KaynakDilimiOkumasi, KaynakElleVerisi, KaynakAlani>;
