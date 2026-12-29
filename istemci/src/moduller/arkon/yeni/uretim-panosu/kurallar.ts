import type { HazirlikBolumu, PanoIsi, PanoIstasyonu, PanoMakinesi, SahaBolumu, SapmaBolumu, UretimPanosuCevabi } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { hedefSayaci, panoOzeti, type HedefToplami } from '#paylasilan/uretim-hedefi.ts';
import { ANOMALI_OLAY_ETIKETI, EKSIK_IS_ETIKETI, sureMetni } from '../../../../../../arkon/web/src/data/anomali.ts';
import { isHali, type IsDurumu } from '../hazirlik/kurallar.ts';
import { KAYNAK_BEKLIYOR } from '../hazirlik/toplu.ts';

// 4714: Üretim tablosunun saf kuralları. Sayılar sunucudan gelir; burada yalnız satıra dizilir, süzülür ve yazıya çevrilir.
export const BAKISLAR = ['makine', 'emir', 'kisi'] as const;
export type Bakis = (typeof BAKISLAR)[number];

// yapilan yalnız hedefle karşılaştırılan adettir; plan dışı ve hedefi çıkmayan ayrı yazılır (paylasilan/uretim-hedefi.ts).
export interface HedefSayisi { planlanan: number | null; yapilan: number; planDisi: number; hedefsiz: number; fark: number | null; kesin: number | null; neden: string | null }
const sayi = (n: number): string => n.toLocaleString('tr-TR');
type HazirlikIsi = HazirlikBolumu['isler'][number];
type IsSapmasi = SapmaBolumu['isler'][number];
type MakineDurumu = NonNullable<UretimPanosuCevabi['makine']>['durumlar'][number];

// Tablonun bir dalı: makine, makinesi olmayan ya da belli olmayan istasyon, emir ya da kişi. istasyon yalnız makinesiz istasyonda, kaynak
// (vardiya, doluluk) yalnız makine ve kişide doludur.
export interface Ust {
  anahtar: string; tur: Bakis | 'istasyon'; kod: string; ad: string;
  makine: PanoMakinesi | null; istasyon: PanoIstasyonu | null; kaynak: Kaynak | null; durum: MakineDurumu | null; hedef: HedefSayisi | null; isler: PanoIsi[];
}
// is null: dalın başlık satırı ya da işi olmayan makine. no: işin dalındaki sırası.
export interface Satir { anahtar: string; ust: Ust; is: PanoIsi | null; no: number; hedef: HedefSayisi | null; hazirlik: HazirlikIsi | null; sapma: IsSapmasi | null }

/* ---------------- Tesis seçimi ---------------- */
// Seçili tesis dışında kalan makine, iş ve kayıt düşer; kutular aynı kuralla kalan kümeden sayılır. Listede işi olmayan sapma (biten iş)
// iş sayısına girmez, olayı durur: kutudaki iş sayısı süzülen iş sayısıdır.
export function tesiseGore(c: UretimPanosuCevabi, istasyondaMi: ((kod: string) => boolean) | null): UretimPanosuCevabi {
  const gorunur = (kod: string): boolean => istasyondaMi === null || istasyondaMi(kod);
  const makineler = c.makineler.filter((m) => gorunur(m.istasyon));
  // İstasyonu atanmamış işin tesisi yoktur, her tesiste durur.
  const isler = c.isler.filter((i) => i.istasyon === null || gorunur(i.istasyon));
  const istasyonlar = c.istasyonlar.filter((i) => gorunur(i.kod));
  const makineVar = new Set(makineler.map((m) => m.id));
  const makineKodlari = new Set(makineler.map((m) => m.kod));
  const isVar = new Set(isler.map((i) => i.isEmriId));
  const istasyonVar = new Set([...[...makineler, ...isler].map((x) => x.istasyonId), ...istasyonlar.map((x) => x.id)]);
  const hepsi = istasyondaMi === null;
  const kayitta = (k: { makineId: number | null; istasyonId: number | null }): boolean =>
    hepsi || (k.makineId === null ? k.istasyonId !== null && istasyonVar.has(k.istasyonId) : makineVar.has(k.makineId));
  // Plan olayının tesisi yoktur, her tesiste durur. Emir olayı, emrin listede işi varsa o işlerin tesisine göre süzülür.
  const olayda = (o: { isEmriId: number | null; uretimEmriId: number | null; istasyon: { id: number } | null }): boolean => {
    if (hepsi || (o.isEmriId !== null && isVar.has(o.isEmriId)) || (o.istasyon !== null && istasyonVar.has(o.istasyon.id))) return true;
    if (o.isEmriId !== null || o.istasyon !== null) return false;
    const emrinIsleri = c.isler.filter((i) => i.emirId === o.uretimEmriId);
    return emrinIsleri.length === 0 || emrinIsleri.some((i) => isVar.has(i.isEmriId));
  };
  const bolumler = {
    makine: c.makine === null ? null : {
      durumlar: c.makine.durumlar.filter((d) => makineVar.has(d.makineId)), cagrilar: c.makine.cagrilar.filter(kayitta),
      plansizDuruslar: c.makine.plansizDuruslar.filter((d) => hepsi || istasyonVar.has(d.istasyonId)),
      // Tesis toplamı bütün makinelerindir; seçili tesiste onun yerine sayı uydurulmaz.
      oee: { tesis: hepsi ? c.makine.oee.tesis : BOS_ORAN, vardiyasiz: hepsi ? c.makine.oee.vardiyasiz : 0, makineler: c.makine.oee.makineler.filter((m) => makineVar.has(m.makineId)) },
    },
    hedef: c.hedef === null ? null : { kaynaklar: c.hedef.kaynaklar.filter((k) => hepsi || (k.tur === 'makine' ? makineVar.has(k.id) : k.makineler.some((m) => makineKodlari.has(m)))) },
    sapma: c.sapma === null ? null : {
      isler: c.sapma.isler.filter((x) => isVar.has(x.isEmriId)), olaylar: c.sapma.olaylar.filter(olayda), eksikIsler: c.sapma.eksikIsler.filter(olayda),
    },
    hazirlik: c.hazirlik === null ? null : { isler: c.hazirlik.isler.filter((x) => isVar.has(x.isEmriId)) },
    bakim: c.bakim === null ? null : { arizalar: c.bakim.arizalar.filter(kayitta), planlar: c.bakim.planlar.filter((p) => hepsi || (p.makineId !== null && makineVar.has(p.makineId))) },
  };
  return { ...c, makineler, istasyonlar, isler, ...bolumler, saha: c.saha === null || hepsi ? c.saha : sahaSuz(c.saha, { makineVar, istasyonVar, isVar, emirVar: new Set(isler.map((i) => i.emirId)), kodlar: new Set([...makineKodlari, ...istasyonlar.map((i) => i.kod), ...makineler.map((m) => m.istasyon)]) }), ozet: panoOzeti(bolumler) };
}
// Seçili tesiste atanmış ama işi başka tesiste olan kişi boşta sayılmaz: başka yerde çalıştığı yazılır.
function sahaSuz(s: SahaBolumu, v: { makineVar: ReadonlySet<number>; istasyonVar: ReadonlySet<number | null>; isVar: ReadonlySet<number>; emirVar: ReadonlySet<number>; kodlar: ReadonlySet<string> }): SahaBolumu {
  return {
    makineler: s.makineler.filter((m) => v.makineVar.has(m.makineId)), istasyonlar: s.istasyonlar.filter((i) => v.istasyonVar.has(i.istasyonId)),
    arizaliIstasyonlar: s.arizaliIstasyonlar.filter((id) => v.istasyonVar.has(id)), sessizIstasyonlar: s.sessizIstasyonlar.filter((id) => v.istasyonVar.has(id)), projeler: s.projeler.filter((p) => v.emirVar.has(p.emirId)),
    kisiler: s.kisiler.flatMap((k) => {
      const isler = k.isler.filter((i) => v.isVar.has(i.isEmriId));
      const yerler = k.yerler.filter((kod) => v.kodlar.has(kod));
      if (isler.length === 0 && yerler.length === 0) return [];
      return [{ ...k, isler, yerler, hal: k.hal === 'iste' && k.isler.length > 0 && isler.length === 0 ? 'baska-merkez' as const : k.hal }];
    }),
  };
}
const BOS_ORAN = { oee: null, kullanilabilirlik: null, performans: null, kalite: null } as const;

/* ---------------- Dallar ve satırlar ---------------- */
type Kaynak = NonNullable<UretimPanosuCevabi['hedef']>['kaynaklar'][number];
type Sayac = ReturnType<typeof hedefSayaci>;
// Kesin hedef Günlük hedef'in kuralıyladır: başlayan işin kesini, bekleyenin planlananı; başlayan iş yoksa null. Neden yalnız hedef yokken
// yazılır; birden çok işte yalnız hepsinin nedeni aynıysa bellidir.
function sayiya({ planlanan, yapilan, planDisi, hedefsiz, planaGore }: HedefToplami, isler: Kaynak['isler'], kaynakNedeni: string | null = null): HedefSayisi {
  const plandaki = isler.filter((i) => !i.planDisi || i.planlanan !== null);
  const kesin = plandaki.some((i) => i.kesin !== null) ? plandaki.reduce((t, i) => t + (i.kesin ?? i.planlanan ?? 0), 0) : null;
  const nedenler = new Set(isler.map((i) => i.neden));
  return { planlanan, yapilan, planDisi, hedefsiz, fark: planaGore, kesin, neden: planlanan !== null ? null : kaynakNedeni ?? (nedenler.size === 1 ? [...nedenler][0]! : null) };
}
const kaynakHedefi = (say: Sayac, k: Kaynak | undefined): HedefSayisi | null => (k === undefined ? null : sayiya(say(k.isler), k.isler, k.neden));
// İşin hedefi, verilen kaynaklardaki paylarının toplamıdır (bölünmüş iş her makinede kendi payını taşır).
function isHedefi(say: Sayac, kaynaklar: readonly Kaynak[], isEmriId: number): HedefSayisi | null {
  const l = kaynaklar.flatMap((k) => k.isler.filter((i) => i.isEmriId === isEmriId));
  return l.length === 0 ? null : sayiya(say(l), l);
}
// Orana girmeyen adetler, adıyla: "90 plan dışı", "5 adet hedefsiz".
export const oranDisi = (h: Pick<HedefToplami, 'planDisi' | 'hedefsiz'>): string[] =>
  [...(h.planDisi === 0 ? [] : [`${sayi(h.planDisi)} plan dışı`]), ...(h.hedefsiz === 0 ? [] : [`${sayi(h.hedefsiz)} adet hedefsiz`])];
// Yalnız plan dışı üretimi olan satırda karşılaştırılacak yapılan yoktur; sıfır yazılmaz.
export const yapilanYok = (h: Pick<HedefToplami, 'planlanan' | 'yapilan' | 'planDisi' | 'hedefsiz'>): boolean => h.planlanan === null && h.yapilan === 0 && oranDisi(h).length > 0;
// Süzgeç ve CSV: orana girmeyen adet yoksa düz sayı.
export function yapilanDegeri(h: Pick<HedefToplami, 'planlanan' | 'yapilan' | 'planDisi' | 'hedefsiz'>): number | string {
  const ek = oranDisi(h);
  return ek.length === 0 ? h.yapilan : [...(yapilanYok(h) ? [] : [sayi(h.yapilan)]), ...ek].join(' · ');
}

export function dallar(c: UretimPanosuCevabi, bakis: Bakis): Ust[] {
  const kaynaklar = c.hedef?.kaynaklar ?? [];
  const isById = new Map(c.isler.map((i) => [i.isEmriId, i]));
  const bos = { makine: null, istasyon: null, durum: null, hedef: null } as const;
  if (bakis === 'makine') {
    const durum = new Map((c.makine?.durumlar ?? []).map((d) => [d.makineId, d]));
    const say = hedefSayaci(kaynaklar, 'makine');
    const kaynagi = new Map(kaynaklar.filter((k) => k.tur === 'makine').map((k) => [k.id, k]));
    const makineler = c.makineler.map((m): Ust => ({
      anahtar: `m${String(m.id)}`, tur: 'makine', kod: m.kod, ad: m.ad, makine: m, istasyon: null, kaynak: kaynagi.get(m.id) ?? null, durum: durum.get(m.id) ?? null,
      hedef: kaynakHedefi(say, kaynagi.get(m.id)), isler: m.isler.flatMap((id) => isById.get(id) ?? []),
    }));
    const makinesiz = new Set(c.istasyonlar.map((i) => i.id));
    const istasyonlar = [...c.istasyonlar, ...yersizSatiri(c)].map((i): Ust => ({
      ...bos, kaynak: null, anahtar: `s${String(i.id)}`, tur: 'istasyon', kod: i.kod, ad: i.id === YERSIZ ? i.ad : 'Makinesi yok', istasyon: i, isler: i.isler.flatMap((id) => isById.get(id) ?? []),
    }));
    return [...makineler, ...istasyonlar, ...grupla(c.isler.filter((i) => i.makineler.length === 0 && i.istasyonId !== null && !makinesiz.has(i.istasyonId)), (i) => [{ k: `s${String(i.istasyonId)}`, kod: i.istasyon ?? '', ad: 'Makinesi belli değil' }], 'istasyon')];
  }
  if (bakis === 'emir') {
    return grupla(c.isler, (i) => [{ k: `e${String(i.emirId)}`, kod: i.emirNo, ad: [i.parcaAd, i.parcaNo].filter(Boolean).join(' · ') }], 'emir')
      .map((u) => ({ ...u, isler: [...u.isler].sort((a, b) => a.opNo - b.opNo) }));
  }
  // Emir satırında adet toplanmaz (adımlar aynı parçayı sayar); kişinin toplamı sunucunun kişi satırıdır.
  const kisiler = grupla(c.isler, (i) => i.kisiler.map((k) => ({ k: `k${String(k.id)}`, kod: k.ad, ad: '' })), 'kisi');
  const hedefli = kaynaklar.filter((k) => k.tur === 'kisi');
  const say = hedefSayaci(kaynaklar, 'kisi');
  const isi = new Set(kisiler.map((u) => u.anahtar));
  return [
    ...kisiler.map((u) => {
      const kaynak = hedefli.find((k) => `k${String(k.id)}` === u.anahtar);
      return { ...u, ad: `${String(u.isler.length)} iş`, kaynak: kaynak ?? null, hedef: kaynakHedefi(say, kaynak) };
    }),
    ...hedefli.filter((k) => !isi.has(`k${String(k.id)}`)).map((k): Ust => ({ ...bos, anahtar: `k${String(k.id)}`, tur: 'kisi', kod: k.ad, ad: 'İş yok', isler: [], kaynak: k, hedef: kaynakHedefi(say, k) })),
  ].sort((a, b) => a.kod.localeCompare(b.kod, 'tr'))
    .concat(grupla(c.isler.filter((i) => i.kisiler.length === 0), () => [{ k: 'k0', kod: 'Atanmadı', ad: '' }], 'kisi').map((u) => ({ ...u, ad: `${String(u.isler.length)} iş` })));
}
function grupla(isler: readonly PanoIsi[], dal: (i: PanoIsi) => { k: string; kod: string; ad: string }[], tur: Ust['tur']): Ust[] {
  const g = new Map<string, Ust>();
  for (const i of isler) {
    for (const d of dal(i)) {
      const u = g.get(d.k) ?? { anahtar: d.k, tur, kod: d.kod, ad: d.ad, makine: null, istasyon: null, kaynak: null, durum: null, hedef: null, isler: [] };
      u.isler.push(i);
      g.set(d.k, u);
    }
  }
  return [...g.values()];
}

// Tablonun düz satırları: iş başına bir satır, işi olmayan dal tek satır. Süzme, arama, sıralama ve CSV bunun üstündedir.
export function satirlar(c: UretimPanosuCevabi, l: readonly Ust[]): Satir[] {
  const kaynaklar = c.hedef?.kaynaklar ?? [];
  const makineKaynaklari = kaynaklar.filter((k) => k.tur === 'makine');
  const say = { makine: hedefSayaci(kaynaklar, 'makine'), kisi: hedefSayaci(kaynaklar, 'kisi') };
  const hazirlik = new Map((c.hazirlik?.isler ?? []).map((h) => [h.isEmriId, h]));
  const sapma = new Map((c.sapma?.isler ?? []).map((s) => [s.isEmriId, s]));
  return l.flatMap((ust): Satir[] => {
    if (ust.isler.length === 0) return [baslikSatiri(ust)];
    const kendi = ust.tur === 'makine' || ust.tur === 'kisi' ? kaynaklar.filter((k) => `${k.tur === 'makine' ? 'm' : 'k'}${String(k.id)}` === ust.anahtar) : makineKaynaklari;
    return ust.isler.map((is, n) => ({
      anahtar: `${ust.anahtar}-${String(is.isEmriId)}`, ust, is, no: n + 1, hedef: isHedefi(ust.tur === 'kisi' ? say.kisi : say.makine, kendi, is.isEmriId), hazirlik: hazirlik.get(is.isEmriId) ?? null, sapma: sapma.get(is.isEmriId) ?? null,
    }));
  });
}
export const baslikSatiri = (ust: Ust): Satir => ({ anahtar: ust.anahtar, ust, is: null, no: 0, hedef: ust.hedef, hazirlik: null, sapma: null });

/* ---------------- Kutular ---------------- */
export const KUTULAR = ['calisan', 'geride', 'duran', 'eksik', 'sapma', 'bakim', 'cagri'] as const;
export type Kutu = (typeof KUTULAR)[number];

// Makinesiz istasyonda id null'dur: yalnız istasyona yazılmış kayıtlar sayılır.
interface Yer { id: number | null; istasyonId: number }
const yerde = (m: Yer) => (x: { makineId: number | null; istasyonId: number | null }): boolean => (x.makineId === null ? (x.istasyonId ?? YERSIZ) === m.istasyonId : x.makineId === m.id);
// İstasyonu atanmamış işin, istasyonu tanınmayan çağrı ve arızanın satırı; kimlikler artıdır, 0 hiçbir istasyonla karışmaz.
export const YERSIZ = 0;
const yersizSatiri = (c: UretimPanosuCevabi): PanoIstasyonu[] => {
  const m = { id: null, istasyonId: YERSIZ };
  const [ariza, cagri] = [arizasi(c, m).length, cagrisi(c, m).length];
  const isler = c.isler.filter((i) => i.istasyonId === null).map((i) => i.isEmriId);
  if (ariza + cagri + isler.length === 0) return [];
  const ad = isler.length === 0 ? 'İstasyonu tanınmayan kayıt' : ariza + cagri === 0 ? KAYNAK_BEKLIYOR : 'Kaynak bekleyen iş ve istasyonu tanınmayan kayıt';
  return [{ id: YERSIZ, kod: 'Yeri belli değil', ad, isler, dikkat: ariza > 0 ? 'ariza' : cagri > 0 ? 'cagri' : null, planliDurus: null }];
};
const cagrisi = (c: UretimPanosuCevabi, m: Yer) => (c.makine?.cagrilar ?? []).filter(yerde(m));
const arizasi = (c: UretimPanosuCevabi, m: Yer) => (c.bakim?.arizalar ?? []).filter(yerde(m));
const yerBilgisi = (c: UretimPanosuCevabi, m: Yer) => ({
  cagrilar: cagrisi(c, m), arizalar: arizasi(c, m),
  // En yakın bakım: hiç yapılmamış plan (tarihi yok) önce gelir.
  bakim: (c.bakim?.planlar ?? []).filter((p) => p.makineId === m.id).sort((a, b) => (a.sonraki ?? '').localeCompare(b.sonraki ?? ''))[0] ?? null,
  oee: c.makine?.oee.makineler.find((o) => o.makineId === m.id) ?? null,
});
export type YerBilgisi = ReturnType<typeof yerBilgisi>;
export const ustBilgisi = (c: UretimPanosuCevabi, u: Pick<Ust, 'makine' | 'istasyon'>): YerBilgisi | null =>
  (u.makine !== null ? yerBilgisi(c, u.makine) : u.istasyon !== null ? yerBilgisi(c, { id: null, istasyonId: u.istasyon.id }) : null);
export const planliDurusu = (u: Pick<Ust, 'durum' | 'istasyon'>) => u.durum?.planliDurus ?? u.istasyon?.planliDurus ?? null;

export type Gun = 'bugun' | 'yarin';
// Yarın için hedefi çıkmayan makineler: planında iş yok ya da hesaplanamıyor.
const hedefsiz = (c: UretimPanosuCevabi): Set<number> => {
  const hedefli = new Set((c.hedef?.kaynaklar ?? []).filter((k) => k.tur === 'makine' && k.planlanan !== null).map((k) => k.id));
  return new Set(c.makineler.filter((m) => !hedefli.has(m.id)).map((m) => m.id));
};
// Makineye bağlı kutu, makinenin bütün işlerini bırakır; emir ve kişi bakışında işin makinelerinden biri uyuyorsa iş kalır.
export function kutudaMi(c: UretimPanosuCevabi, kutu: Kutu, gun: Gun = 'bugun'): (s: Satir) => boolean {
  if (kutu === 'eksik') return (s) => (s.hazirlik?.eksik ?? 0) > 0;
  if (kutu === 'sapma') return (s) => s.sapma !== null;
  const makine = (f: (m: Yer) => boolean) => {
    const uyan = new Set(c.makineler.filter(f).map((m) => m.id));
    const istasyonlar = new Set([...c.istasyonlar.map((i) => i.id), YERSIZ].filter((id) => f({ id: null, istasyonId: id })));
    return (s: Satir): boolean => (s.ust.makine !== null ? uyan.has(s.ust.makine.id) : s.ust.istasyon !== null ? istasyonlar.has(s.ust.istasyon.id)
      : s.is !== null && (s.is.makineler.some((id) => uyan.has(id)) || (s.is.makineler.length === 0 && s.is.istasyonId !== null && istasyonlar.has(s.is.istasyonId))));
  };
  const durumu = (d: MakineDurumu['durum']) => { const l = new Set((c.makine?.durumlar ?? []).filter((x) => x.durum === d).map((x) => x.makineId)); return makine((m) => m.id !== null && l.has(m.id)); };
  if (kutu === 'calisan') return durumu('calisiyor');
  if (kutu === 'duran') return durumu('durdu');
  if (kutu === 'geride' && gun === 'yarin') { const l = hedefsiz(c); return makine((m) => m.id !== null && l.has(m.id)); }
  if (kutu === 'geride') return (s) => (s.ust.tur === 'makine' || s.ust.tur === 'kisi' ? (s.ust.hedef?.fark ?? 0) < 0 : (s.hedef?.fark ?? 0) < 0);
  if (kutu === 'cagri') return makine((m) => cagrisi(c, m).length > 0);
  return makine((m) => arizasi(c, m).length > 0 || (m.id !== null && (c.bakim?.planlar ?? []).some((p) => p.makineId === m.id && p.durum === 'gecikti')));
}

// Tablonun kutuyla süzülmüş satırları. Emir ve kişi bakışında işi olmayan yerin ve istasyonu tanınmayan kaydın çağrısı ya da arızası satır
// bulamaz; kutunun saydığı kayıt eksik listelenmesin diye o yerler kendi satırlarıyla eklenir.
export function kutuSatirlari(c: UretimPanosuCevabi, bakis: Bakis, kutu: Kutu | null, gun: Gun = 'bugun'): Satir[] {
  const l = satirlar(c, dallar(c, bakis));
  if (kutu === null) return l;
  const uyan = kutudaMi(c, kutu, gun);
  return [...l.filter(uyan), ...((kutu === 'cagri' || kutu === 'bakim') && bakis !== 'makine' ? dallar(c, 'makine').filter((u) => u.isler.length === 0 || u.istasyon?.id === YERSIZ).map(baslikSatiri).filter(uyan) : [])];
}

// alt: her satırı ayrı yazılır.
export interface KutuGorunumu { kutu: Kutu; ad: string; deger: string; alt: string; ton: 'run' | 'stop' | 'hold' | null }
export const yuzde = (o: number | null | undefined): string | null => (o == null ? null : `%${String(Math.round(o * 100))}`);
const oeeMetni = (c: UretimPanosuCevabi): string => {
  const vardiyasiz = c.makine?.oee.vardiyasiz ?? 0;
  return `OEE ${yuzde(c.makine?.oee.tesis.oee) ?? '—'}${vardiyasiz > 0 ? `, vardiyasız ${sayi(vardiyasiz)} makine hesapta yok` : ''}`;
};
// Kapalı bölümün kutusu çizilmez.
export function kutuGorunumleri(c: UretimPanosuCevabi, gun: Gun = 'bugun'): KutuGorunumu[] {
  const o = c.ozet;
  const uyari = (n: number, ton: 'stop' | 'hold'): KutuGorunumu['ton'] => (n > 0 ? ton : null);
  const durusDk = (c.makine?.plansizDuruslar ?? []).reduce((t, d) => t + d.dakika, 0);
  const hatali = (c.makine?.durumlar ?? []).reduce((t, d) => t + d.bugunHatali, 0);
  const geride = c.hedef?.kaynaklar.filter((k) => k.tur === 'makine' && (k.planaGore ?? 0) < 0).length ?? 0;
  return [
    ...(o.makine === null ? [] : [
      { kutu: 'calisan' as const, ad: 'Çalışan makine', deger: `${sayi(o.makine.calisiyor)} / ${sayi(o.makine.toplam)}`, alt: oeeMetni(c), ton: o.makine.calisiyor > 0 ? 'run' as const : null },
    ]),
    ...(o.hedef === null ? [] : gun === 'yarin' ? [{ kutu: 'geride' as const, ad: 'Yarının hedefi', deger: o.hedef.planlanan === null ? '—' : sayi(o.hedef.planlanan), alt: `${sayi(hedefsiz(c).size)} makine hedefsiz`, ton: null }] : [{ kutu: 'geride' as const, ad: 'Bugün yapılan', deger: `${sayi(o.hedef.yapilan)} / ${o.hedef.planlanan === null ? '—' : sayi(o.hedef.planlanan)}`, alt: [...oranDisi(o.hedef), ...(hatali > 0 ? [`${sayi(hatali)} hatalı`] : []), `${sayi(geride)} makine geride`].join('\n'), ton: uyari(geride, 'stop') }]),
    ...(o.makine === null ? [] : [
      { kutu: 'duran' as const, ad: 'Plansız duruş', deger: sayi(o.makine.plansizDurus), alt: [...(durusDk === 0 ? [] : [`Bugün ${sureMetni(durusDk)}`]), `${sayi(o.makine.planliDurus)} planlı duruş`].join('\n'), ton: uyari(o.makine.plansizDurus, 'stop') },
    ]),
    ...(o.hazirlik === null ? [] : [{ kutu: 'eksik' as const, ad: 'Hazırlığı eksik iş', deger: sayi(o.hazirlik.eksikIs), alt: `${sayi(o.hazirlik.uyariliIs)} iş uyarılı`, ton: uyari(o.hazirlik.eksikIs, 'hold') }]),
    ...(o.sapma === null ? [] : [{ kutu: 'sapma' as const, ad: 'Sapan iş', deger: sayi(o.sapma.is), alt: `${sayi(o.sapma.olay)} açık olay`, ton: uyari(o.sapma.is, 'hold') }]),
    ...(o.bakim === null ? [] : [{ kutu: 'bakim' as const, ad: 'Arıza ve bakım', deger: sayi(o.bakim.ariza + o.bakim.geciken), alt: `${sayi(o.bakim.ariza)} arıza, ${sayi(o.bakim.geciken)} geciken bakım`, ton: uyari(o.bakim.ariza + o.bakim.geciken, 'stop') }]),
    ...(o.makine === null ? [] : [{ kutu: 'cagri' as const, ad: 'Açık çağrı', deger: sayi(o.makine.acikCagri), alt: `${sayi(o.makine.yukseltilenCagri)} yükseltildi`, ton: uyari(o.makine.acikCagri, 'hold') }]),
  ];
}

/* ---------------- İşlem ---------------- */
// Satırın tek düğmesi: işi ilerletecek sıradaki adım. Kişinin yetkisi olmayan işlem yazılmaz; süren ve biten işte düğme yoktur.
export type Eylem = 'hazirla' | 'gonder' | 'geri-cek' | 'ariza' | 'bakim';
export interface EylemYetkisi { hazirlik: boolean; gonder: boolean; bakim: boolean }
// Düğmede kısa ad, ekran okuyucuda ve ipucunda tam ad.
export const EYLEM_ADI: Readonly<Record<Eylem, { kisa: string; tam: string }>> = {
  hazirla: { kisa: 'Hazırla', tam: 'Hazırla' }, gonder: { kisa: 'Gönder', tam: 'Gönder' }, 'geri-cek': { kisa: 'Geri çek', tam: 'Geri çek' }, ariza: { kisa: 'Arızayı kapat', tam: 'Arızayı kapat' }, bakim: { kisa: 'Bakım', tam: 'Bakım yapıldı olarak işle' },
};
// Hazırlığı durmuş iş durmuş görünür ama başlamamıştır: gönderme, geri çekme ve hazırlık bekleyen işteki gibidir.
export const baslamadi = (is: Pick<PanoIsi, 'durum' | 'hazirlikDurdu'>): boolean => is.durum === 'bekliyor' || is.hazirlikDurdu === true;
export function satirEylemi(c: UretimPanosuCevabi, s: Pick<Satir, 'is' | 'ust' | 'hazirlik'>, y: EylemYetkisi): Eylem | null {
  if (s.is === null) {
    const b = ustBilgisi(c, s.ust);
    if (b === null || !y.bakim) return null;
    return b.arizalar.length > 0 ? 'ariza' : b.bakim?.durum === 'gecikti' ? 'bakim' : null;
  }
  const h = s.hazirlik;
  if (h === null || h.paket === 'done' || s.is.durum === 'tamam') return null;
  // İstasyonu atanmamış iş terminale gidemez.
  const gonderilir = y.hazirlik && y.gonder && s.is.istasyonId !== null;
  if (!baslamadi(s.is)) return h.gonderilecek !== null && gonderilir ? 'gonder' : null;
  // "Terminale gönderildi" de bir maddedir: yalnız o eksikse iş hazırdır, sıradaki adım göndermektir. Şablonda kapalıysa yalnız denetimi kalkar,
  // iş yine gönderilir. Fason ve kaynağında muayene bu tabloya gelmez, kararı bekleyen kalite adımı gönderilmez.
  const eksik = h.maddeler.some((m) => m.hal === 'eksik' && m.madde !== 'yayin');
  const denetimsiz = h.maddeler.some((m) => m.madde === 'yayin' && m.hal === 'gerekmez');
  if (eksik) return y.hazirlik ? 'hazirla' : null;
  if (h.terminaleGitmez === true) return null;
  if (h.paket === 'published') return !y.gonder ? null : h.gonderilecek !== null && gonderilir ? 'gonder' : 'geri-cek';
  return !y.hazirlik ? null : gonderilir && (h.paket === 'draft' || (h.paket === null && denetimsiz)) ? 'gonder' : 'hazirla';
}

// İşin terminal paketleri: bütün iş ya da elle bölünmüş işin parçaları (-p1, -p2).
export const isPaketiMi = (kimlik: string, isEmriId: number): boolean => { const k = `tmi-ie-${String(isEmriId)}`; return kimlik === k || (kimlik.startsWith(`${k}-p`) && /^\d+$/.test(kimlik.slice(k.length + 2))); };

/* ---------------- Yarın ---------------- */
// Yarında yalnız hedef değişir: durum, sıra ve hazırlık şu anındır. Kaynak listesi yarının hedef okumasıdır.
export function yarinaCevir(c: UretimPanosuCevabi, kaynaklar: readonly Kaynak[]): UretimPanosuCevabi {
  const bolumler = { makine: c.makine, hedef: c.hedef === null ? null : { kaynaklar: [...kaynaklar] }, sapma: c.sapma, hazirlik: c.hazirlik, bakim: c.bakim };
  return { ...c, ...bolumler, ozet: panoOzeti(bolumler) };
}

/* ---------------- Yazılar ---------------- */
// Süre satır sonunda bölünmez ("2 g 20 sa").
export const bolunmezSure = (m: string): string => m.replace(/\d+ (?:g|sa|dk)\b(?: \d+ (?:sa|dk)\b)*/g, (x) => x.replaceAll(' ', '\u00a0'));
export type Ton = 'run' | 'stop' | 'hold' | 'idle';
export const sapmaMetni = (s: IsSapmasi): string => {
  const ad = s.tur in ANOMALI_OLAY_ETIKETI ? ANOMALI_OLAY_ETIKETI[s.tur as keyof typeof ANOMALI_OLAY_ETIKETI] : EKSIK_IS_ETIKETI[s.tur as keyof typeof EKSIK_IS_ETIKETI];
  return s.dakika === null ? ad : `${ad} ${sureMetni(s.dakika)}`;
};
export const gecenSure = (an: string | null, simdi: number): string | null => (an === null ? null : sureMetni(Math.max(0, (simdi - Date.parse(an)) / 60_000)));

// Satırın tek uyarısı. Hangisinin yazılacağına sunucu karar verir (dikkat alanı); burada yalnız adı yazılır. Birim hep yazılır.
// Açık çağrı süzgecinde makinenin çağrısı yazılır: arıza önde olsa da satırın neden listelendiği görünür.
export function dikkatMetni(c: UretimPanosuCevabi, s: Satir, kisalar: Readonly<Record<string, { kisa: string }>>, simdi: number, ekipAdi: (k: string) => string, kutu: Kutu | null = null): { metin: string; ton: Ton } | null {
  if (s.is !== null) {
    const h = s.hazirlik;
    switch (s.is.dikkat) {
      case 'sapma': return s.sapma === null ? null : { metin: sapmaMetni(s.sapma), ton: 'stop' };
      case 'eksik': {
        const l = h?.maddeler.filter((m) => m.hal === 'eksik') ?? [];
        if (l.length === 1 && l[0]!.madde === 'yayin') return { metin: 'Terminale gönderilmedi', ton: 'hold' };
        return { metin: l.length === 1 ? `${kisalar[l[0]!.madde]?.kisa ?? l[0]!.madde} yok` : `${String(l.length)} madde yok`, ton: 'stop' };
      }
      case 'uyari': return { metin: `${String(h?.uyari ?? 0)} madde uyarılı`, ton: 'hold' };
      case 'ilk-parca': return { metin: 'İlk parça bekliyor', ton: 'hold' };
      case null: return null;
    }
  }
  const b = ustBilgisi(c, s.ust);
  const sapan = s.ust.isler.flatMap((i) => c.sapma?.isler.find((x) => x.isEmriId === i.isEmriId) ?? []);
  const sapmaYazisi = sapan.length === 1 ? sapmaMetni(sapan[0]!) : `${String(sapan.length)} iş saptı`;
  if (b === null) return sapan.length > 0 ? { metin: sapmaYazisi, ton: 'stop' } : null;
  switch (kutu === 'cagri' && b.cagrilar.length > 0 ? 'cagri' : (s.ust.makine ?? s.ust.istasyon)?.dikkat ?? null) {
    case 'ariza': return { metin: b.arizalar[0]?.baslik ? `Arıza: ${b.arizalar[0].baslik}` : 'Arıza', ton: 'stop' };
    case 'sapma': return sapan.length === 0 ? null : { metin: sapmaYazisi, ton: 'stop' };
    case 'cagri': return { metin: `Çağrı: ${ekipAdi(b.cagrilar[0]?.ekip ?? '')} ${gecenSure(b.cagrilar[0]?.acilis ?? null, simdi) ?? ''}`.trim(), ton: 'hold' };
    case 'bakim': return { metin: b.bakim?.durum === 'gecikti' ? 'Bakım gecikti' : 'Bakım yaklaştı', ton: 'hold' };
    case null: return null;
  }
}
// Dikkat yazısının okuduğu bölümler. Kapalı bölüm varken boş hücre "sorun yok" diye okunur; hangi bilginin görünmediği yazılır.
const DIKKAT_BOLUMU = { bakim: 'arıza ve bakım', sapma: 'sapma', makine: 'çağrı', hazirlik: 'hazırlık' } as const;
type DikkatBolumu = keyof typeof DIKKAT_BOLUMU;
const dikkatBolumleri = (tur: Ust['tur'], isMi: boolean): readonly DikkatBolumu[] => (isMi ? ['sapma', 'hazirlik'] : tur === 'makine' ? ['bakim', 'sapma', 'makine'] : ['sapma']);
export const dikkatAcikMi = (c: UretimPanosuCevabi, bakis: Bakis): boolean => [...dikkatBolumleri(bakis, false), ...dikkatBolumleri(bakis, true)].some((b) => c[b] !== null);
export function dikkatKapali(c: UretimPanosuCevabi, s: Satir): string | null {
  const l = dikkatBolumleri(s.ust.istasyon !== null ? 'makine' : s.ust.tur, s.is !== null).filter((b) => c[b] === null);
  return l.length === 0 ? null : `Yetki dışı: ${l.map((b) => DIKKAT_BOLUMU[b]).join(', ')}`;
}
// Hazırlık listesindeki iş durumu, aynı işlevden. Kaydedilmemiş paket taslaktır.
export function isinDurumu(s: Pick<Satir, 'is' | 'hazirlik'>): IsDurumu | null {
  const h = s.hazirlik;
  if (s.is === null || h === null) return null;
  const durum = h.paket === 'published' && !baslamadi(s.is) ? 'production' : h.paket === null || h.paket === 'review' ? 'draft' : h.paket;
  const maddeler = h.maddeler.map((m) => ({ madde: m.madde, hal: m.hal === 'uyari' ? 'eksik' : m.hal, uyarir: m.hal === 'uyari' }));
  return isHali({ paket: { dirty: h.gonderilecek === 'degisti' }, durum, bitti: durum === 'done', sonuc: null }, maddeler, String).durum;
}
// Başlamamış işin gönderilmesi kaldıysa ve hazırlık sayısı bunu söylemiyorsa (madde şablonda kapalı) ayrıca yazılır.
const sessizBekleyen = (is: PanoIsi, h: HazirlikIsi): boolean => baslamadi(is) && h.terminaleGitmez !== true && h.paket !== 'published' && h.paket !== 'done'
  && h.maddeler.every((m) => m.madde !== 'yayin' || m.hal === 'gerekmez' || m.hal === 'muaf');
// Gereken maddesi olmayan işte sayılacak madde yoktur; işin terminalde olup olmadığı yazılır.
function gonderimMetni(is: PanoIsi, h: HazirlikIsi): { metin: string; ton: Ton } | null {
  if (h.terminaleGitmez === true) return null;
  if (h.paket === 'done' || is.durum === 'tamam') return { metin: 'Bitti', ton: 'run' };
  // Başlamış iş gönderilecek sayılmaz.
  if (h.paket !== 'published') return baslamadi(is) ? { metin: 'Gönderilmedi', ton: 'idle' } : null;
  return h.gonderilecek !== null ? { metin: 'Değişti, gönderilmedi', ton: 'hold' } : { metin: 'Terminalde', ton: 'run' };
}
// Dalın hazırlık yazısı iş sayar, işinki madde; birimi yazılır.
export function hazirlikMetni(c: UretimPanosuCevabi, s: Satir): { metin: string; ton: Ton } | null {
  if (c.hazirlik === null) return null;
  if (s.is !== null) {
    const h = s.hazirlik;
    if (h === null) return null;
    if (h.gerekli === 0) return gonderimMetni(s.is, h);
    const metin = `${String(h.tamam)} / ${String(h.gerekli)} madde`;
    if (h.eksik > 0) return { metin, ton: 'stop' };
    if (h.uyari > 0) return { metin, ton: 'hold' };
    return sessizBekleyen(s.is, h) ? { metin: `${metin}, gönderilmedi`, ton: 'idle' } : { metin, ton: 'run' };
  }
  const l = s.ust.isler.flatMap((is) => { const h = c.hazirlik!.isler.find((x) => x.isEmriId === is.isEmriId); return h === undefined ? [] : [{ is, h }]; });
  if (l.length === 0) return null;
  const eksik = l.filter(({ h }) => h.eksik > 0).length;
  if (eksik > 0) return { metin: `${String(eksik)} iş eksik`, ton: 'stop' };
  const uyari = l.filter(({ h }) => h.uyari > 0).length;
  if (uyari > 0) return { metin: `${String(uyari)} iş uyarılı`, ton: 'hold' };
  const bekleyen = l.filter(({ is, h }) => sessizBekleyen(is, h)).length;
  return bekleyen > 0 ? { metin: `${String(bekleyen)} iş gönderilmedi`, ton: 'idle' } : { metin: 'Tamam', ton: 'run' };
}
