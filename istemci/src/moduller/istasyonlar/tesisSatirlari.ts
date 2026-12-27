import type { MakineDurumu, SurumluIsMerkezi, SurumluIstasyon, SurumluMakine } from '#paylasilan/sozlesme/istasyonlar.ts';
import { MAKINE_DURUM_ADLARI } from './etiketler.ts';
import type { TesisVerisi } from './tesisVerisi.ts';

export const BAGSIZ_GRUBU = 'İstasyona bağlı olmayan makineler';
export const GIRILMEMIS = 'Girilmemiş';
export const ALINAMADI = 'Alınamadı';

export interface AtananKisi { kisiId: number; ad: string; yuzde: string; baslayacak: boolean; makine: string | null }
export interface AtananEkip { ad: string; uye: number }
export interface PlanAyari { verim: number; operator: number; surum: number; varsayilan: boolean }

interface Ortak { k: string; merkezId: number | null; grup: string; aktif: boolean; eksik: readonly string[]; altlar: readonly MakineSatiri[] }
export interface IstasyonSatiri extends Ortak {
  tur: 'istasyon'; istasyon: SurumluIstasyon;
  // null: okunamadı. Boş liste ise gerçekten kimse yok demektir.
  plan: PlanAyari | null; kisiler: readonly AtananKisi[] | null; ekipler: readonly AtananEkip[] | null;
}
// `alt` istasyonun altında açılan ya da istasyonsuz makine, `makine` makine süzgecindeki düz satır.
export interface MakineSatiri extends Ortak { tur: 'alt' | 'makine'; makine: SurumluMakine; istasyon: SurumluIstasyon | null; durum: MakineDurumu | null; durumAdi: string }
// Aktif istasyonu olmayan iş merkezi de satırdır; yoksa asıl eksik olan grup hiç görünmez.
export interface BosMerkezSatiri extends Ortak { tur: 'bos'; pasifIstasyonVar: boolean }
export type TesisSatiri = IstasyonSatiri | MakineSatiri | BosMerkezSatiri;

export const merkezBasligi = (m: Pick<SurumluIsMerkezi, 'kod' | 'ad'>): string => `${m.kod} ${m.ad}`;
export const istasyonBasligi = (i: Pick<SurumluIstasyon, 'kod' | 'ad'>): string => `${i.kod} ${i.ad}`;

const grupla = <T, K>(l: readonly T[], anahtar: (t: T) => K): Map<K, T[]> => {
  const m = new Map<K, T[]>();
  for (const x of l) { const k = anahtar(x); const v = m.get(k); if (v) v.push(x); else m.set(k, [x]); }
  return m;
};

// İnsan kapasiteli istasyonu plan kişiye göre yükler; makinesinin olmaması eksik değildir (1888 b). Okunamayan bilgi eksik sayılmaz.
export function istasyonEksikleri(r: Pick<IstasyonSatiri, 'istasyon' | 'kisiler' | 'ekipler'>, makineVar: boolean): string[] {
  const { istasyon: s, kisiler, ekipler } = r;
  if (!s.aktif) return [];
  const eksik: string[] = [];
  if (s.sorumluKisiId === null) eksik.push('Sorumlu');
  if (!makineVar && s.kapasiteKaynagi !== 'insan') eksik.push('Makine');
  if (s.kapasiteKaynagi === null) eksik.push('Kapasite');
  if (kisiler !== null && ekipler !== null && kisiler.length + ekipler.length === 0) eksik.push('Kişi');
  return eksik;
}

// Ağaç satırları (istasyonlar, boş iş merkezleri, istasyonsuz makineler) ve makine süzgecinin düz satırları tek listede; süzgeç ayırır.
// Grup sırası satırların ilk göründüğü sıradır: iş merkezi, istasyon, en sonda istasyonsuz makineler.
export function tesisSatirlari(v: TesisVerisi): TesisSatiri[] {
  const durumlar = new Map((v.durumlar ?? []).map((d) => [d.makineId, d]));
  const ayarlar = new Map((v.ayarlar ?? []).map((a) => [a.istasyonId, a]));
  const merkezler = new Map(v.merkezler.map((m) => [m.id, m]));
  const istasyonlar = new Map(v.istasyonlar.map((i) => [i.id, i]));
  const merkezIstasyonlari = grupla(v.istasyonlar, (i) => i.isMerkeziId);
  const makineKodu = new Map(v.makineler.map((x) => [x.id, x]));
  const istasyonKisileri = grupla([
    ...(v.istasyonKisileri ?? []).map((a) => ({ istasyonId: a.istasyonId, kisi: { kisiId: a.kisiId, ad: a.kisiAd, yuzde: a.yuzde, baslayacak: a.baslayacak, makine: null } })),
    ...(v.makineKisileri ?? []).flatMap((a) => {
      const x = makineKodu.get(a.makineId);
      return x?.istasyonId == null ? [] : [{ istasyonId: x.istasyonId, kisi: { kisiId: a.kisiId, ad: a.kisiAd, yuzde: a.yuzde, baslayacak: a.baslayacak, makine: x.kod } }];
    }),
  ], (a) => a.istasyonId);
  const ekipler = grupla((v.ekipler ?? []).filter((e) => e.aktif), (e) => e.istasyonId);
  const kisilerOkundu = v.istasyonKisileri != null && v.makineKisileri != null;

  const grupAdi = (i: SurumluIstasyon | null) => {
    const m = i === null ? undefined : merkezler.get(i.isMerkeziId);
    return m === undefined ? BAGSIZ_GRUBU : merkezBasligi(m);
  };
  const makineSatiri = (x: SurumluMakine): MakineSatiri => {
    const istasyon = x.istasyonId === null ? null : istasyonlar.get(x.istasyonId) ?? null;
    const durum = durumlar.get(x.id) ?? null;
    return {
      k: `alt:${String(x.id)}`, tur: 'alt', makine: x, istasyon, merkezId: istasyon?.isMerkeziId ?? null, grup: grupAdi(istasyon), aktif: x.aktif,
      durum, durumAdi: v.durumlar == null ? ALINAMADI : durum === null ? GIRILMEMIS : MAKINE_DURUM_ADLARI[durum.durum],
      eksik: istasyon === null && x.aktif ? ['İstasyon'] : [], altlar: [],
    };
  };
  const makineler = v.makineler.map(makineSatiri).sort((a, b) => a.makine.kod.localeCompare(b.makine.kod, 'tr', { numeric: true }));
  const istasyonMakineleri = grupla(makineler, (r) => r.istasyon?.id ?? null);

  const agac = v.merkezler.flatMap((m): TesisSatiri[] => {
    const satirlar = (merkezIstasyonlari.get(m.id) ?? []).map((i): IstasyonSatiri => {
      const a = ayarlar.get(i.id);
      const altlar = istasyonMakineleri.get(i.id) ?? [];
      const r = {
        k: `ist:${String(i.id)}`, tur: 'istasyon' as const, istasyon: i, merkezId: m.id, grup: merkezBasligi(m), aktif: i.aktif, altlar,
        plan: v.ayarlar == null ? null : { verim: Number(a?.verimYuzde ?? 100), operator: Number(a?.operatorIhtiyaci ?? 1), surum: a?.surum ?? 0, varsayilan: a === undefined },
        kisiler: kisilerOkundu ? (istasyonKisileri.get(i.id) ?? []).map((x) => x.kisi) : null,
        ekipler: v.ekipler == null ? null : (ekipler.get(i.id) ?? []).map((e) => ({ ad: e.ad, uye: e.uyeSayisi })),
      };
      return { ...r, eksik: istasyonEksikleri(r, altlar.some((x) => x.aktif)) };
    });
    const aktifVar = satirlar.some((r) => r.aktif);
    if (aktifVar || (!m.aktif && satirlar.length > 0)) return satirlar;
    return [...satirlar, { k: `bos:${String(m.id)}`, tur: 'bos', merkezId: m.id, grup: merkezBasligi(m), aktif: m.aktif, eksik: [], altlar: [], pasifIstasyonVar: satirlar.length > 0 }];
  });
  const duz = [...v.merkezler.flatMap((m) => (merkezIstasyonlari.get(m.id) ?? []).flatMap((i) => istasyonMakineleri.get(i.id) ?? [])), ...(istasyonMakineleri.get(null) ?? [])]
    .map((r): MakineSatiri => ({ ...r, k: `mak:${String(r.makine.id)}`, tur: 'makine' }));
  return [...agac, ...(istasyonMakineleri.get(null) ?? []), ...duz];
}

export interface TesisSuzgeci { deger: string; baslik: string; makine: boolean; uyar: (r: TesisSatiri) => boolean }
const agacta = (r: TesisSatiri) => r.tur !== 'makine';
const makinede = (kosul: (r: MakineSatiri) => boolean) => (r: TesisSatiri) => r.tur === 'makine' && r.aktif && kosul(r);
// İlk süzgeç varsayılandır; adreste yazmaz. `makine` süzgecinde satır makinenin kendisidir.
export const TESIS_SUZGECLERI: readonly [TesisSuzgeci, ...TesisSuzgeci[]] = [
  { deger: '', baslik: 'Hepsi', makine: false, uyar: (r) => agacta(r) && r.aktif },
  { deger: 'eksik', baslik: 'Eksiği var', makine: false, uyar: (r) => agacta(r) && r.aktif && r.eksik.length > 0 },
  { deger: 'makine', baslik: 'Makineler', makine: true, uyar: makinede(() => true) },
  { deger: 'ariza', baslik: 'Arızalı', makine: true, uyar: makinede((r) => r.durum?.durum === 'ariza') },
  { deger: 'bakim', baslik: 'Bakımda', makine: true, uyar: makinede((r) => r.durum?.durum === 'bakim') },
  { deger: 'girilmemis', baslik: 'Durumu girilmemiş', makine: true, uyar: makinede((r) => r.durumAdi === GIRILMEMIS) },
  { deger: 'istasyonsuz', baslik: 'İstasyonsuz', makine: true, uyar: makinede((r) => r.istasyon === null) },
  { deger: 'pasif-istasyon', baslik: 'Pasif istasyon', makine: false, uyar: (r) => (r.tur === 'istasyon' || r.tur === 'bos') && !r.aktif },
  { deger: 'pasif-makine', baslik: 'Pasif makine', makine: true, uyar: (r) => r.tur === 'makine' && !r.aktif },
];
export const tesisSuzgeci = (deger: string | null): TesisSuzgeci => TESIS_SUZGECLERI.find((s) => s.deger === (deger ?? '')) ?? TESIS_SUZGECLERI[0];

// "Hepsi" istasyonları sayar: boş iş merkezi satırı ve istasyonsuz makine istasyon değildir. Pasif süzgeci boş pasif iş merkezini de
// sayar; yoksa sayı sıfır kalır, süzgeç gizlenir ve merkez geri açılamaz. Makine durumları okunamadıysa sayı bilinmez (null).
const DURUM_SUZGECLERI: ReadonlySet<string> = new Set(['ariza', 'bakim', 'girilmemis']);
export function suzgecSayisi(s: TesisSuzgeci, satirlar: readonly TesisSatiri[], durumlarOkundu: boolean): number | null {
  if (!durumlarOkundu && DURUM_SUZGECLERI.has(s.deger)) return null;
  return satirlar.filter((r) => (r.tur !== 'bos' || s.deger === 'pasif-istasyon') && (s.deger !== '' || r.tur === 'istasyon') && s.uyar(r)).length;
}

// Kalkan iki sayfanın adresi (yer imi, arama sonucu, bildirim, denetim kaydı) tek tabloya gider; değişmeyen adreste null.
// `istasyon` ya da `makine` verilmişse o kazanır (ikisi birden gelirse istasyon): satır kimliğiyle işaretlenir (kodla aramak T-1 için
// T-10'u da getirirdi), süzgeç kaydın göründüğü süzgece döner. Bilinmeyen kimlik adresten düşer, bütün liste açılır.
type Bulunur = Pick<SurumluIstasyon, 'id' | 'aktif'>;
export function tesisAdresi(bolum: string | undefined, sorgu: URLSearchParams, v: { istasyonlar: readonly Bulunur[]; makineler: readonly Bulunur[] }): string | null {
  const eskiBolum = bolum === 'is-merkezleri' || bolum === 'makineler';
  if (bolum !== undefined && !eskiBolum) return null;
  const p = new URLSearchParams(sorgu);
  p.delete('sekme');
  if (p.has('istasyon')) {
    const istasyon = v.istasyonlar.find((i) => String(i.id) === p.get('istasyon'));
    if (istasyon === undefined) p.delete('istasyon');
    else {
      p.delete('makine');
      if (istasyon.aktif) p.delete('suzgec');
      else p.set('suzgec', 'pasif-istasyon');
    }
  }
  if (p.has('makine')) {
    const makine = v.makineler.find((m) => String(m.id) === p.get('makine'));
    if (makine === undefined) p.delete('makine');
    else p.set('suzgec', makine.aktif ? 'makine' : 'pasif-makine');
  }
  if (bolum === 'makineler' && !p.has('istasyon') && !p.has('suzgec')) p.set('suzgec', 'makine');
  if (!eskiBolum && p.toString() === new URLSearchParams(sorgu).toString()) return null;
  return `/istasyonlar${p.size === 0 ? '' : `?${p.toString()}`}`;
}
