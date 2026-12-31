import type { KmEmirAdimi, KmEmirKalitesi, KmEmirKaliteSatiri, KmEmirKilidi, KmEmirNumunesi, KmEmirPartisi, KmKaliteIsi } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import type { KmBalon, KmNumuneKurali, KmOlcumGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import type { RozetTonu } from '../../../../ortak/arayuz/index.ts';
import { olcumDegerlendir, olcuOku, olcuOkunmadiIletisi } from '../../../../ortak/cizim/kurallar.ts';
import { aqlMetni } from '../aql.ts';
import { sayiMetni, YOK } from '../bicim.ts';

export interface Yazi { metin: string; ton: RozetTonu }
const opYazisi = (n: number | null): string => (n === null ? '' : `OP ${String(n)}: `);

export function isYazisi({ kod, opNo, adet }: KmKaliteIsi): Yazi {
  const op = opYazisi(opNo), n = sayiMetni(adet);
  switch (kod) {
    case 'olcu-yok': return { metin: 'Resimde ölçü seç', ton: 'hata' };
    case 'plan-yok': return { metin: `${op}numune planı yok`, ton: 'uyari' };
    case 'durduruldu': return { metin: `${op}kabul durduruldu`, ton: 'hata' };
    case 'olculecek': return { metin: `${op}${n} ölçülecek`, ton: 'uyari' };
    case 'karar': return { metin: `${op}lot kararı verilecek`, ton: 'uyari' };
    case 'ret': return { metin: `${op}lot reddedildi`, ton: 'hata' };
    case 'olculmedi': return { metin: `${op}${n} parça ölçülmeden geçti`, ton: 'uyari' };
    case 'bitti': return { metin: 'Kalite işi bitti', ton: 'tamam' };
    case 'uretim': return { metin: 'Üretim bekleniyor', ton: 'bilgi' };
  }
}

export function halYazisi({ hal, halAdedi }: Pick<KmEmirAdimi, 'hal' | 'halAdedi'>): Yazi {
  switch (hal) {
    case 'gkk': return { metin: 'GKK', ton: 'pasif' };
    case 'muayene': return { metin: 'Dış kontrol', ton: 'pasif' };
    case 'olcu-yok': return { metin: 'Ölçü yok', ton: 'hata' };
    case 'plan-yok': return { metin: 'Plan yok', ton: 'uyari' };
    case 'durduruldu': return { metin: 'Durduruldu', ton: 'hata' };
    case 'ret': return { metin: 'Ret', ton: 'hata' };
    case 'kabul': return { metin: 'Kabul', ton: 'tamam' };
    case 'olculecek': return { metin: `${sayiMetni(halAdedi)} ölçülecek`, ton: 'uyari' };
    case 'karar': return { metin: 'Karar bekliyor', ton: 'uyari' };
    case 'olculdu': return { metin: 'Ölçüldü', ton: 'tamam' };
    case 'suruyor': return { metin: 'Sürüyor', ton: 'bilgi' };
    case 'sirada': return { metin: 'Sırada', ton: 'bilgi' };
  }
}

export function lotYazisi({ hal, kararli, toplam }: KmEmirKaliteSatiri['lot']): Yazi {
  const sayac = toplam > 1 ? `${String(kararli)} / ${String(toplam)} ` : '';
  switch (hal) {
    case 'adim-yok': return { metin: 'Kalite adımı yok', ton: 'pasif' };
    case 'gonderilmedi': return { metin: 'Terminale gönderilmedi', ton: 'pasif' };
    case 'verilmedi': return { metin: 'Verilmedi', ton: 'pasif' };
    case 'kabul': return { metin: toplam > 1 ? `${sayac}kabul` : 'Kabul', ton: kararli === toplam ? 'tamam' : 'bilgi' };
    case 'ret': return { metin: 'Ret', ton: 'hata' };
  }
}

export const KAYNAK_ADI: Readonly<Record<NonNullable<KmEmirAdimi['plan']>['kaynak'], string>> = { emir: 'Bu emrin planı', parca: 'Parçanın planı', musteri: 'Müşteri kuralı', genel: 'Genel ayar' };
export const KILIT_NEDENI: Readonly<Record<KmEmirKilidi, string>> = {
  kapandi: 'Emrin kapanışı onaylandı; yeni ölçüm yazılamaz.',
  iptal: 'Emir iptal edildi; yeni ölçüm yazılamaz.',
  partilerde: 'Emir partilere dağıtıldı; ölçüm partinin kendi emrinde yazılır.',
};

const KURAL_ADI: Record<KmNumuneKurali['ne'], (n: string) => string> = {
  ilk: () => 'ilk parça', her: (n) => `her ${n} parçada bir`, sure: (n) => `${n} dakikada bir`, vardiya: () => 'vardiya başı', son: () => 'son parça', aql: () => 'AQL',
};
export function planYazisi({ tur, plan }: Pick<KmEmirAdimi, 'tur' | 'plan'>): string {
  if (plan === null) return 'Yok';
  if (tur !== 'kalite') {
    const yazi = plan.kurallar.filter((k) => k.ne !== 'aql').map((k) => KURAL_ADI[k.ne](String(k.n ?? ''))).join(', ') || 'Ölçüm yok';
    return yazi.charAt(0).toLocaleUpperCase('tr') + yazi.slice(1);
  }
  const a = plan.aql;
  return a === null ? 'Her parça' : `AQL ${a.seviye}, kritik ${aqlMetni(a.kr)}, majör ${aqlMetni(a.mj)}, minör ${aqlMetni(a.mn)}`;
}
// Kutudaki sıklığın yanında duran fazlası: kim ölçer, hangi ölçüler. Kurallar aynıysa tek yazı, ayrışıyorsa kural başına satır.
export function kuralAyrintisi({ tur, plan }: Pick<KmEmirAdimi, 'tur' | 'plan'>): string[] {
  if (plan === null || tur === 'kalite') return [];
  const satirlar = plan.kurallar.filter((k) => k.ne !== 'aql').map((k) => ({
    ad: KURAL_ADI[k.ne](String(k.n ?? '')),
    fazla: [
      `${k.kim.map((x) => (x === 'kalite' ? 'kalite' : 'operatör')).join(' ve ')} ölçer`,
      k.balonlar === 'hepsi' ? 'bütün ölçüler' : k.balonlar === 'kritik' ? 'kritik ölçüler' : `ölçü ${k.balonlar.join(', ')}`,
      ...(k.kapi ? ['kalite kararı beklenir'] : []),
    ].join(', '),
  }));
  const buyuk = (y: string): string => y.charAt(0).toLocaleUpperCase('tr') + y.slice(1);
  return new Set(satirlar.map((s) => s.fazla)).size === 1 ? [buyuk(satirlar[0]!.fazla)] : satirlar.map((s) => `${buyuk(s.ad)}: ${s.fazla}`);
}
export function kontrolLotuYazisi({ adet, partiler }: Pick<KmEmirAdimi, 'adet' | 'partiler'>): string {
  if (partiler.length <= 1) return `Emrin tamamı, ${sayiMetni(adet)} parça`;
  if (partiler.every((p) => p.lot === null)) return `${String(partiler.length)} parti, kararı ayrı`;
  const bekleyen = partiler.filter((p) => p.karar === null || p.yeniden !== null).length;
  return `${String(partiler.length)} lot, ${bekleyen === 0 ? 'hepsinin kararı verildi' : `${String(bekleyen)} karar bekliyor`}`;
}
export const partiAdi = ({ no, lot }: Pick<KmEmirPartisi, 'no' | 'lot'>): string => (lot === null ? `Parti ${String(no)}` : `Lot ${String(lot.sira)} / ${String(lot.toplam)}`);
export const olcumToplami = (partiler: readonly KmEmirPartisi[]): { yapilan: number; toplam: number; sinirDisi: number; olculecek: number } => partiler.reduce(
  (t, p) => ({ yapilan: t.yapilan + p.yapilan, toplam: t.toplam + p.numuneler.length, sinirDisi: t.sinirDisi + p.sinirDisi, olculecek: t.olculecek + p.olculecek }),
  { yapilan: 0, toplam: 0, sinirDisi: 0, olculecek: 0 },
);
export const oran = (a: number | null, b: number): string => (a === null ? YOK : `${sayiMetni(a)} / ${sayiMetni(b)}`);
export const adimAcilir = (a: Pick<KmEmirAdimi, 'tur'>): boolean => a.tur === 'uretim' || a.tur === 'kalite';

// Ölçüm yazılamıyorsa nedeni; sunucu da aynı durumlarda geri çevirir.
export function olcumEngeli(e: Pick<KmEmirKalitesi, 'kilit'>, a: Pick<KmEmirAdimi, 'durum'>, p: Pick<KmEmirPartisi, 'karar'>, yazar: boolean): string | null {
  if (e.kilit !== null) return KILIT_NEDENI[e.kilit];
  if (a.durum === 'iptal') return 'Bu operasyon iptal edildi.';
  if (p.karar !== null) return 'Lot kararı verildi; ölçümler değişmez.';
  if (a.durum === 'bekliyor') return 'Bu operasyon başlamadı. Ölçüm, iş Üretim Terminali\'nde başlayınca yazılır.';
  return yazar ? null : 'Ölçüm yazma yetkiniz yok.';
}

// Kalite adımına parça lot olarak gelir; üretim adımında ilk parça sayılmadan da ölçülür, onayı sayımdan önce istenir.
export const parcaSayildi = (a: Pick<KmEmirAdimi, 'tur'>, p: Pick<KmEmirPartisi, 'sayilan'>, sira: number): boolean => a.tur === 'kalite' || sira <= Math.max(1, p.sayilan ?? 1);

export const NUMUNE_YAZISI: Readonly<Record<KmEmirNumunesi['hal'], string>> = { bos: 'ölçülecek', eksik: 'eksik ölçüsü var', tamam: 'ölçüldü', bozuk: 'sınır dışı ölçü var' };

// Sıradaki ölçülecek parça: verilenden sonraki, yoksa baştan ilk eksik; sayılmamış parçaya kendiliğinden geçilmez.
export function sonrakiParca(a: Pick<KmEmirAdimi, 'tur'>, p: Pick<KmEmirPartisi, 'numuneler' | 'sayilan'>, simdiki: number | null): number | null {
  const eksik = p.numuneler.filter((n) => n.eksik > 0 && n.sira !== simdiki && parcaSayildi(a, p, n.sira));
  return (eksik.find((n) => n.sira > (simdiki ?? 0)) ?? eksik[0])?.sira ?? null;
}

// Çok numuneli lotta (yüzde yüz kontrol) yalnız açık parçanın çevresi çizilir; telefonda ölçülüp uygun çıkanlar toplanır.
export const NUMUNE_SINIRI = 60;
const CEVRE = 15;
export function gorunenNumuneler(numuneler: readonly KmEmirNumunesi[], simdiki: number, yalnizBekleyen: boolean): KmEmirNumunesi[] {
  const liste = yalnizBekleyen ? numuneler.filter((n) => n.sira === simdiki || n.eksik > 0 || n.hal === 'bozuk') : [...numuneler];
  if (liste.length <= NUMUNE_SINIRI) return liste;
  const yer = Math.max(0, liste.findIndex((n) => n.sira === simdiki));
  const bas = Math.min(Math.max(0, yer - CEVRE), liste.length - 2 * CEVRE - 1);
  return liste.slice(bas, bas + 2 * CEVRE + 1);
}

export type OlcumTaslagi = Readonly<Record<number, string>>;
export interface OkunanOlcu { uygun: boolean | null; hata: string | null; oneri: number | null; satir: KmOlcumGovdesi['olcumler'][number] | null }
const sinir = (m: string | null): number | null => (m === null ? null : Number(m));
export const mastarMi = (b: Pick<KmBalon, 'alt' | 'ust'>): boolean => b.alt === null && b.ust === null;
// Yazılan değer: sınır dışıysa ve virgül kayması olasıysa doğru değer önerilir; okunamayan değer gönderilmez.
export function olcuyuOku(b: Pick<KmBalon, 'id' | 'alt' | 'ust'>, yazi: string): OkunanOlcu {
  if (yazi.trim() === '') return { uygun: null, hata: null, oneri: null, satir: null };
  if (mastarMi(b)) return { uygun: yazi === 'gecer', hata: null, oneri: null, satir: { balonId: b.id, nitel: yazi === 'gecer' ? 'gecer' : 'gecmez' } };
  const v = olcuOku(yazi);
  if (v === null) return { uygun: null, hata: olcuOkunmadiIletisi(yazi), oneri: null, satir: null };
  const k = olcumDegerlendir({ gauge: false, min: sinir(b.alt), max: sinir(b.ust) }, yazi);
  return { uygun: k.tur === 'kaydet' && k.ok, hata: null, oneri: k.tur === 'oneri' ? k.alt : null, satir: { balonId: b.id, deger: String(v) } };
}
