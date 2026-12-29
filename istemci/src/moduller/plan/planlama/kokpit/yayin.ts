import { createContext } from 'react';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { CanliFarkiCevabi, TaslakCatismaKaynagi, TaslakCatismasi } from '#paylasilan/sozlesme/planlama.ts';
import { zamanMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { isFarklari, kaynakAdi } from '../motor/atolye/kurallar.ts';

// Canlıya alma şeridinin satırları (4838): her değişen iş, canlıdaki yeri ve bu plandaki yeriyle. Kişinin planında satırlar sunucunun farkıdır
// (canli-farki?taslak=1); onay bekleyen planda ve geçmiş sürümde iki planın yerleşimlerinden kurulur.
// saat: tezgâhı ve sırası aynı, yalnız başlangıcı değişen iş; degisti: tezgâhı ya da sırası değişen.
export type YayinTuru = 'yeni' | 'degisti' | 'saat' | 'cikti';
export interface YayinYeri { ad: string | null; baslangic: string }
export interface YayinSatiri { anahtar: string; emirNo: string; opNo: number; k: string | null; tur: YayinTuru; eski: YayinYeri | null; yeni: YayinYeri | null }

const sirala = (l: YayinSatiri[]): YayinSatiri[] => l.sort((a, b) => a.emirNo.localeCompare(b.emirNo, 'tr', { numeric: true }) || a.opNo - b.opNo);
type Yer = NonNullable<NonNullable<NonNullable<CanliFarkiCevabi>['isler'][number]['eski']>>;

// canli: tezgâh adları için okunan canlı plan; henüz gelmediyse yalnız saat yazılır.
// kisiYeri: işin Kokpit'teki kişi tezgâhının adı.
export function farkSatirlari(f: CanliFarkiCevabi | undefined, canli: PlanCevabi | null, kisiYeri: (k: string | null) => string | null = () => null): YayinSatiri[] {
  const yer = (y: Yer | null | undefined, ad: string | null = null): YayinYeri | null => (y == null ? null : { ad: ad ?? (canli === null ? null : kaynakAdi(canli, y.kaynak)), baslangic: y.baslangic });
  // Bölünmüş işin iki parçası da değişmişse iş bir kez yazılır.
  return sirala([...new Map((f?.isler ?? []).map((x) => [x.anahtar, x])).values()].map((x) => {
    const i = x.anahtar.lastIndexOf('|');
    return {
      anahtar: x.anahtar, emirNo: x.anahtar.slice(0, i), opNo: Number(x.anahtar.slice(i + 1)), k: x.k,
      tur: x.tur === 'yeni' ? 'yeni' : x.tur === 'eksik' ? 'cikti' : x.tur === 'saat' ? 'saat' : 'degisti', eski: yer(x.eski), yeni: yer(x.yeni, x.yeni?.kaynak.tur === 'kisi' ? kisiYeri(x.k) : null),
    };
  }));
}

// Önceki planda olup sonrakinde olmayan iş bitmediyse plandan çıkmıştır.
// simdi: canlıyla karşılaştırmada şimdi (geçmişteki saat fark sayılmaz); iki eski sürüm karşılaştırılırken verilmez.
export function planSatirlari(plan: PlanCevabi, once: PlanCevabi | null, simdi = 0): YayinSatiri[] {
  const oncekiler = new Map((once?.yerlesimler ?? []).map((y) => [y.isEmriId, y])), farklar = isFarklari(plan, once, simdi);
  const yer = (p: PlanCevabi, y: PlanCevabi['yerlesimler'][number]): YayinYeri => ({ ad: kaynakAdi(p, y.kaynak), baslangic: y.baslangic });
  const l: YayinSatiri[] = [];
  for (const y of plan.yerlesimler) {
    const e = oncekiler.get(y.isEmriId), fark = farklar.get(y.isEmriId);
    oncekiler.delete(y.isEmriId);
    if (fark === undefined) continue;
    l.push({ anahtar: String(y.isEmriId), emirNo: y.emirNo, opNo: y.opNo, k: null, tur: fark === 'yeni' || fark === 'saat' ? fark : 'degisti', eski: e === undefined || once === null ? null : yer(once, e), yeni: yer(plan, y) });
  }
  for (const e of oncekiler.values()) {
    if (once === null || e.durum === 'bitti' || e.durum === 'iptal') continue;
    l.push({ anahtar: String(e.isEmriId), emirNo: e.emirNo, opNo: e.opNo, k: null, tur: 'cikti', eski: yer(once, e), yeni: null });
  }
  return sirala(l);
}

// Başlığın yanındaki sayı: yeri değişenle yalnız saati kayan ayrı yazılır, biri ötekinin yerine okunmasın.
export function degisenOzeti(l: readonly YayinSatiri[]): string {
  const n = (t: YayinTuru): number => l.filter((x) => x.tur === t).length;
  return [[n('degisti'), 'tezgâh ya da sıra değişti'], [n('saat'), 'yalnız saat değişti'], [n('yeni'), 'yeni yerleşti'], [n('cikti'), 'plandan çıktı']]
    .filter(([a]) => a !== 0).map(([a, ad]) => `${String(a)} ${String(ad)}`).join(', ');
}

// Kapının ve şeridin ortak okuması: gönderilecek iş sayısı ve planın zaten canlıda olup olmadığı. Fark okunmadıysa ikisi de bilinmez.
export function yayinDurumu(f: CanliFarkiCevabi | undefined, bekleyen: number): { n: number | null; yayinda: boolean; planSurumu: number | null } {
  if (f === undefined || f === null) return { n: null, yayinda: false, planSurumu: null };
  return { n: f.isler.length, yayinda: f.yayinda && bekleyen === 0 && (f.gonderme?.komut ?? 0) === 0, planSurumu: f.planSurumu };
}

// Kaynaksız cevap (eski sunucu) başkasınınki sayılır.
export const baskasiVarMi = (l: readonly TaslakCatismasi[]): boolean => l.some((c) => c.kaynaklar === undefined || c.kaynaklar.some((k) => k.sinif === 'diger'));
export const SECENEKLER = [
  { deger: 'benim', ad: 'Benim taslağım', ipucu: 'Taslağınızdaki değişiklik kalır; araya giren değişikliğin üstüne geçer.' },
  { deger: 'onun', ad: 'Şimdiki plan', ipucu: 'Araya giren değişiklik kalır; taslağınızın bu satırdaki değişikliği düşer.' },
] as const;
export const kaynakYazisi = (k: TaslakCatismaKaynagi): string =>
  [k.kim, ...(k.zaman === null ? [] : [zamanMetni(k.zaman)]), k.ayrinti === '' ? k.ne : `${k.ne}: ${k.ayrinti}`].join(' · ');

// Şerit açıkken değişen işlerin emirleri Kokpit'in listelerinde işaretlenir.
export const YayinIsaretleri = createContext<ReadonlySet<string> | null>(null);
