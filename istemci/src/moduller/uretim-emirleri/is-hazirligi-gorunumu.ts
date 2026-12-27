import {
  KONULAR, acikKonuMu, gunGrubu, GUN_GRUPLARI, ilkAcikKonu, konuDurumlari, siradakiAdim,
  type GunGrubu, type Konu, type KonuDurumlari, type KonuHali,
} from '#paylasilan/sozlesme/adim-matrisi-kurali.ts';
import type { ARKON_SEKME_KAPILARI } from '#paylasilan/arkon-sekmeleri.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { AdimMatrisiCevabi, HazirlikMaddesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import { kalemKur, type Kalem, type MatrisAdimi } from './adim-matrisi.ts';
import { MADDE } from './hazirlik-bilgisi.ts';

// 4711: Hazırlık listesinin görünüm kuralları (saf). Sıradaki iş, konu ve gün paylasilan/sozlesme/adim-matrisi-kurali.ts'ten gelir;
// burası satırı, süzmeyi ve satırın tek yapılacağını kurar.
export interface HazirlikIsi extends Kalem { konular: KonuDurumlari; grup: GunGrubu; gecikti: boolean }

export const KONU_BILGISI: Readonly<Record<Konu, { ad: string; kisa: string; dar: string; ozet: string; simge: SimgeAdi; onayla: string }>> = {
  malzeme: { ad: 'Malzeme', kisa: 'Malzeme', dar: 'Malz.', ozet: 'Malzeme eksik', simge: 'box', onayla: 'Malzemeyi onayla' },
  program: { ad: 'Program ve çizim', kisa: 'Program', dar: 'Prog.', ozet: 'Program eksik', simge: 'cpu', onayla: 'Programı onayla' },
  baglama: { ad: 'Takım ve bağlama', kisa: 'Bağlama', dar: 'Bağl.', ozet: 'Bağlama eksik', simge: 'wrench', onayla: 'Bağlamayı onayla' },
  kalite: { ad: 'Kalite', kisa: 'Kalite', dar: 'Kalite', ozet: 'Kalite eksik', simge: 'ruler', onayla: 'Kaliteyi onayla' },
  terminal: { ad: 'Terminal', kisa: 'Terminal', dar: 'Term.', ozet: 'Gönderilmeye hazır', simge: 'grid', onayla: 'Terminali onayla' },
};
export const HAL_BILGISI: Readonly<Record<KonuHali, { ad: string; simge: SimgeAdi }>> = {
  hazir: { ad: 'Hazır', simge: 'check' }, eksik: { ad: 'Eksik', simge: 'x' }, bekliyor: { ad: 'Bekliyor', simge: 'clock' },
  sirada: { ad: 'Sırada', simge: 'clock' }, bilinmiyor: { ad: 'Bilinmiyor', simge: 'help' }, gerekmez: { ad: 'Gerekmez', simge: 'minus' },
};
export const GRUP_ADI: Readonly<Record<GunGrubu, string>> = {
  bugun: 'Bugün', yarin: 'Yarın', 'bu-hafta': 'Bu hafta', sonra: 'Sonra', planlanmamis: 'Planlanmamış',
};

const siraMetni = (a: string | null | undefined, b: string | null | undefined): number => (a ?? '9999').localeCompare(b ?? '9999');
export function hazirlikIsleri(emirler: AdimMatrisiCevabi['emirler'], simdi: number): HazirlikIsi[] {
  return emirler.flatMap((e): HazirlikIsi[] => {
    const adim = siradakiAdim(e);
    return adim === null ? [] : [{ ...kalemKur(e, adim), konular: konuDurumlari(adim), ...gunGrubu(adim.planBaslangic, simdi) }];
  }).sort((a, b) => siraMetni(a.adim.planBaslangic, b.adim.planBaslangic) || siraMetni(a.emir.teslim, b.emir.teslim) || a.emir.emirNo.localeCompare(b.emir.emirNo, 'tr'));
}

// Kutular: konunun açığı (terminal, öteki konular kapanana dek "sırada"dır; açığı yalnız gönderilmesi kalan iştir) ve başlamaya hazır iş.
export type Kutu = Konu | 'hazir';
export const KUTULAR: readonly Kutu[] = [...KONULAR, 'hazir'];
// Eksiği kalmamış ama önceki adımı süren iş başlamaya hazır sayılmaz; listede "Hazırlığı tamam" yazar.
export const baslamayaHazirMi = (i: HazirlikIsi): boolean => ilkAcikKonu(i.konular) === null && i.adim.fason !== true && (i.adim.beklenen ?? []).length === 0;
export const kutudaMi = (i: HazirlikIsi, k: Kutu): boolean =>
  (k === 'hazir' ? baslamayaHazirMi(i) : acikKonuMu(i.konular[k].hal));

export interface IsSuzgeci { ara: string; makine: string }
export function isleriSuz(isler: readonly HazirlikIsi[], s: IsSuzgeci): HazirlikIsi[] {
  const aranan = s.ara.trim().toLocaleLowerCase('tr');
  return isler.filter((i) => (s.makine === '' || i.adim.makine === s.makine)
    && (aranan === '' || `${i.emir.emirNo} ${i.emir.urun.kod} ${i.emir.urun.ad} op ${String(i.adim.opNo)} ${i.adim.ad}`.toLocaleLowerCase('tr').includes(aranan)));
}
export const makineAdlari = (isler: readonly HazirlikIsi[]): string[] =>
  [...new Set(isler.flatMap((i) => (i.adim.makine == null ? [] : [i.adim.makine])))].sort((a, b) => a.localeCompare(b, 'tr'));
export const gunGruplari = (isler: readonly HazirlikIsi[]): { grup: GunGrubu; isler: HazirlikIsi[] }[] =>
  GUN_GRUPLARI.map((grup) => ({ grup, isler: isler.filter((i) => i.grup === grup) })).filter((g) => g.isler.length > 0);

export const yerMetni = (a: MatrisAdimi): string => (a.fason === true ? 'Fason' : a.makine ?? a.istasyon ?? 'Makine seçilmedi');

// Süren önceki adım: "OP 20 bitince (18/36)". Birden çok beklenen varsa en son OP yazılır.
export function onceMetni(i: Kalem): string | null {
  const beklenen = i.emir.adimlar.filter((a) => (i.adim.beklenen ?? []).includes(a.isEmriId)).sort((a, b) => b.opNo - a.opNo)[0];
  return beklenen === undefined ? null : `OP ${String(beklenen.opNo)} bitince (${String(beklenen.yapilan)}/${String(beklenen.hedef)})`;
}

// Açık hammadde tedariği: siparişte teslim günüyle, talepte aşamasıyla yazılır (yıl ve numara iş penceresinde; hücre dardır).
export function tedarikMetni(a: MatrisAdimi): string | null {
  const l = (a.tedarik ?? []).filter((t) => !t.fason);
  const siparis = l.filter((t) => t.asama === 'siparis').sort((x, y) => siraMetni(y.termin, x.termin))[0];
  if (l.some((t) => t.asama === 'talep')) return 'Talep açık';
  if (siparis === undefined) return null;
  return siparis.termin === null ? 'Siparişte' : `Siparişte, ${tarihMetni(siparis.termin).slice(0, 5)}`;
}

// Malzemesi hazır işte üretim lotlarının kartı; lotu olmayan emirde (üretim lotu akışı kapalı) söylenecek bir şey yoktur. Kart işi durdurmaz:
// iş kart okutulmadan da başlar, konu hazır kalır.
export type KartHali = { basildi: boolean; lotlar: string[]; yol: string };
export function malzemeKarti(i: Kalem & { konular: KonuDurumlari }): KartHali | null {
  const kartlar = i.emir.malzemeKartlari ?? [];
  if (kartlar.length === 0 || i.konular.malzeme.hal !== 'hazir') return null;
  const basilacak = kartlar.flatMap((k) => (k.basilacak === null ? [] : [{ lotNo: k.lotNo, ...k.basilacak }]));
  // Etiket Merkezi tek türde seçim açar; iki tür birlikte bekliyorsa Basılacaklar listesi açılır.
  const tur = basilacak[0]?.tur;
  const yol = tur !== undefined && basilacak.every((k) => k.tur === tur) ? `/etiket-merkezi?tur=${tur}&id=${basilacak.map((k) => String(k.id)).join(',')}` : '/etiket-merkezi';
  return { basildi: basilacak.length === 0, lotlar: (basilacak.length === 0 ? kartlar : basilacak).map((k) => k.lotNo), yol };
}
export const kartMetni = (k: KartHali): string => (k.basildi ? 'Kart basıldı' : 'Kart basılmadı');
export const kartBasabilirMi = (yetki: IsYetkisi): boolean => yetki.var('sayfa.etiket-merkezi') && yetki.var('etiket-merkezi.bas');

// Hücredeki kısa söz: tek eksikte maddenin adı, birden çokta sayı.
export function konuMetni(i: Kalem & { konular: KonuDurumlari }, konu: Konu): string {
  const { hal, eksikler } = i.konular[konu];
  if (hal === 'bekliyor') return tedarikMetni(i.adim) ?? HAL_BILGISI.bekliyor.ad;
  if (hal !== 'eksik') return HAL_BILGISI[hal].ad;
  if (konu === 'terminal') return 'Gönderilmedi';
  return eksikler.length === 1 ? (eksikler[0] === 'malzeme' ? 'Eksik' : `${eksikler[0] === 'kontrol-plani' ? 'Plan' : MADDE[eksikler[0]!].kisa} yok`) : `${String(eksikler.length)} eksik`;
}

// Sahibi başka modül olmayan madde kişinin onayıyla kapanır; ötekini sahibi olan sayfa kapatır.
export const elleOnaylananMi = (m: HazirlikMaddesi): boolean => MADDE[m].sahip === 'Elle onay';

export type Yapilacak =
  | { tur: 'onayla'; ad: string; maddeler: HazirlikMaddesi[] }
  | { tur: 'git'; ad: string; yol: string; simge: SimgeAdi }
  | { tur: 'bekle'; ad: string }
  | { tur: 'hazir'; ad: string };
export interface IsYetkisi { var: (islem: Islem) => boolean; yazabilir: boolean }

const bekle = (ad: string): Yapilacak => ({ tur: 'bekle', ad });
type HazirlikKapisi = (typeof ARKON_SEKME_KAPILARI)['hazirlik-isler'];
// Üretim tablosunun hazırlık kapısı; kapı değişirse tip denetimi burada durur.
const GONDERENLER = Object.keys({ 'arkon.hazirlik': true, 'arkon.planlama': true, 'arkon.yonetici': true } satisfies Record<HazirlikKapisi['islem'] | HazirlikKapisi['veya'][number], true>) as Islem[];
// İstasyonu da makinesi de olmayan iş terminale gidemez; planlama atayınca gider. Gönderen, Üretim tablosunda "Gönder"i gören kişidir.
export function terminalYapilacagi(i: Kalem, yetki: IsYetkisi, ad = 'Terminale gönder'): Yapilacak {
  if (i.adim.istasyon === null && i.adim.makine === null) return bekle('Planlamada kaynak bekliyor');
  return GONDERENLER.some((x) => yetki.var(x)) ? { tur: 'git', ad, yol: `/arkon/hazirlik?gonder=${String(i.adim.isEmriId)}`, simge: 'grid' } : bekle('Hazırlık sorumlusu gönderir');
}
// Depo o emrin satırından hazırlar ya da teslim eder (hangisi olduğuna Stok Merkezi karar verir); depoya giremeyen oradan ister.
export function malzemeYapilacagi(i: Kalem, yetki: IsYetkisi): Yapilacak {
  const ad = yetki.var('stok.transfer') ? 'Malzeme hazırla' : yetki.var('stok.istek') ? 'Depodan iste' : null;
  return ad !== null && yetki.var('sayfa.stok') ? { tur: 'git', ad, yol: `/stok/uretim-emri-isleri?emir=${String(i.emir.emirId)}`, simge: 'box' } : bekle('Depo hazırlar');
}
// Maddenin kapanacağı yer: elle onay düğmesi, sahibi olan sayfa ya da (yetki yoksa) kimin yapacağı.
export function maddeYapilacagi(m: HazirlikMaddesi, i: Kalem, yetki: IsYetkisi): Yapilacak {
  if (m === 'yayin') return terminalYapilacagi(i, yetki);
  if (m === 'malzeme') return malzemeYapilacagi(i, yetki);
  if (elleOnaylananMi(m)) return yetki.yazabilir ? { tur: 'onayla', ad: 'Onayla', maddeler: [m] } : bekle('Onay bekliyor');
  const { git, sahip } = MADDE[m];
  return git !== null && yetki.var(git.islem as Islem) ? { tur: 'git', ad: git.ad, yol: git.yol, simge: 'ok' } : bekle(`${sahip} yapar`);
}
// Satırın tek yapılacağı ilk açık konununkidir. Konuda sahibi başka sayfa olan eksik varsa önce o kapanır, elle onay sona kalır.
export function yapilacak(i: HazirlikIsi, yetki: IsYetkisi): Yapilacak {
  const konu = ilkAcikKonu(i.konular);
  if (konu === null) {
    if (i.adim.fason === true) return bekle('Fasona gidecek');
    return { tur: 'hazir', ad: baslamayaHazirMi(i) ? 'Başlamaya hazır' : 'Hazırlığı tamam' };
  }
  if (i.konular[konu].hal === 'bekliyor') return bekle(konuMetni(i, konu));
  const { eksikler } = i.konular[konu];
  const sahipli = eksikler.find((m) => !elleOnaylananMi(m));
  if (sahipli !== undefined) return maddeYapilacagi(sahipli, i, yetki);
  return yetki.yazabilir ? { tur: 'onayla', ad: KONU_BILGISI[konu].onayla, maddeler: eksikler } : bekle('Onay bekliyor');
}
