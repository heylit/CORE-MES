import type { KmFasonGkkSatiri, KmGirisKaydi, KmGirisKarari, KmGkkTuru, KmIadeKarari, KmIadeKararSatiri, KmKaynaktaMuayeneSatiri } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { RozetTonu } from '../../../../ortak/arayuz/index.ts';
import { YOK } from '../bicim.ts';

export const girisKaydiAnahtari = (id: number) => ['kalite-merkezi', 'giris', 'kayit', id] as const;
export const GIRIS_KAYITLARI_ANAHTARI = ['kalite-merkezi', 'giris', 'kayitlar'] as const;

export const DURUM_ADI: Record<KmGirisKaydi['durum'], string> = { gkk_bekliyor: 'GKK bekliyor', karar_bekliyor: 'Karar bekliyor', kapandi: 'Kapandı' };
export const DURUM_TONU: Record<KmGirisKaydi['durum'], RozetTonu> = { gkk_bekliyor: 'uyari', karar_bekliyor: 'hata', kapandi: 'tamam' };
export const KARAR_ADI: Record<KmGirisKarari, string> = { kabul: 'Kabul', sartli_kabul: 'Şartlı kabul', red: 'Red (iade)' };

// Sunucu miktarı "7.000" verir; ekranda "7", ondalıkta "2,5".
export const miktarMetni = (m: string | null): string => (m === null || m.trim() === '' || Number.isNaN(Number(m.replace(',', '.')))
  ? YOK : Number(m.replace(',', '.')).toLocaleString('tr-TR', { maximumFractionDigits: 3 }));

export const GKK_TURU_ADI: Record<KmGkkTuru, string> = { hammadde: 'Hammadde', yari_mamul: 'Yarı mamul', mamul: 'Mamul', sarf: 'Sarf' };

// 4892: adetli kararda stoktan çıkan (hurda, geri gönderme) ve depoda kalan ayrı ayrı bakılır; biri ötekini gizlemesin.
function iadeSonucu(kabul: string | null, l: readonly KmIadeKararSatiri[]): GkkSonucu {
  const adet = (k: readonly KmIadeKarari[]): number => l.reduce((t, s) => t + (s.karar !== null && k.includes(s.karar) ? Number(s.miktar) : 0), 0);
  if (adet(['sartli_kabul']) > 0) return 'sartli';
  if (adet(['hurda', 'geri_gonder']) === 0) return 'kabul';
  return Number(kabul ?? 0) + adet(['kabul']) + l.reduce((t, s) => t + Number(s.saglam ?? 0), 0) > 0 ? 'kismi' : 'ret';
}

// Dört sonuç ayrı tutulmaz; kabul ve hatalı miktarıyla hatalının kararından çıkar (1251 a, 1252, 1253 a).
export type GkkSonucu = 'kabul' | 'kismi' | 'sartli' | 'ret';
export const SONUC_ADI: Record<GkkSonucu, string> = { kabul: 'Kabul', kismi: 'Kısmi kabul', sartli: 'Şartlı kabul', ret: 'Ret' };
export function gkkSonucu(k: Pick<KmGirisKaydi, 'kabulMiktar' | 'hataliMiktar' | 'karar' | 'iadeKarari'>): GkkSonucu | null {
  if (k.hataliMiktar === null) return null;
  if (Number(k.hataliMiktar) <= 0) return 'kabul';
  if (k.karar !== null && k.iadeKarari && k.iadeKarari.satirlar.length > 0) return iadeSonucu(k.kabulMiktar, k.iadeKarari.satirlar);
  if (k.karar === 'sartli_kabul') return 'sartli';
  if (k.karar === 'red') return Number(k.kabulMiktar ?? 0) > 0 ? 'kismi' : 'ret';
  if (k.karar === 'kabul') return 'kabul';
  return null;
}

export function sonucMetni(k: KmGirisKaydi): string {
  if (k.durum !== 'kapandi') return YOK;
  const s = gkkSonucu(k);
  if (s === null) return YOK;
  if (k.iadeKarari?.ozet) return SONUC_ADI[s];
  if (s === 'kabul' && k.karar === 'kabul') return `Kabul (${miktarMetni(k.hataliMiktar)} hatalı olduğu gibi)`;
  if (s === 'kismi') return `Kısmi kabul (${miktarMetni(k.hataliMiktar)} ret)`;
  if (s === 'sartli') return `Şartlı kabul (${miktarMetni(k.hataliMiktar)})`;
  return SONUC_ADI[s];
}

// 4892: müşteri iadesinin adetli kararı (adlar ve sınırlar sunucudaki iade-karari-kurallar.ts ile aynı).
export const IADE_KARARI_ADI: Record<KmIadeKarari, string> = {
  kabul: 'Olduğu gibi kabul', sartli_kabul: 'Şartlı kabul', yeniden_isle: 'Yeniden işle', hurda: 'Hurda', geri_gonder: 'Müşteriye geri gönder',
};
// Verilmiş karar listede olmuş iş gibi okunur; karar adı ("yeniden işle") yapılacak iş sanılmasın.
const IADE_KARARI_VERILDI: Record<KmIadeKarari, string> = {
  kabul: 'olduğu gibi kabul edildi', sartli_kabul: 'şartlı kabul edildi', yeniden_isle: 'yeniden işlemeye ayrıldı', hurda: 'hurdaya ayrıldı', geri_gonder: 'müşteriye geri gönderildi',
};
export const stoktanCikaran = (k: KmIadeKarari | ''): boolean => k === 'hurda' || k === 'geri_gonder';
export interface IadeKararGirdisi { no: number; karar: KmIadeKarari | ''; miktar: string; not: string; irsaliyeNo: string }
const girdiMetni = (m: string): string => m.replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1').replace('.', ',');
export const bosIadeSatiri = (no: number, miktar: string): IadeKararGirdisi => ({ no, karar: '', miktar: Number(miktar) > 0 ? girdiMetni(miktar) : '', not: '', irsaliyeNo: '' });
export const noktali = (m: string): string => m.trim().replace(',', '.');
const bindeOku = (m: string): number | null => (/^\d+(?:[.,]\d{1,3})?$/.test(m.trim()) ? Math.round(Number(noktali(m)) * 1000) : null);
const bindeToplam = (l: readonly string[]): number | null => l.reduce<number | null>((t, x) => { const b = bindeOku(x); return t === null || b === null ? null : t + b; }, 0);
export function iadeKalani(l: readonly IadeKararGirdisi[], bekleyen: string): string | null {
  const [t, b] = [bindeToplam(l.map((s) => s.miktar)), bindeOku(bekleyen)];
  return t === null || b === null ? null : String((b - t) / 1000);
}
export function iadeKarariIhlali(l: readonly IadeKararGirdisi[], bekleyen: string): string | null {
  if (l.some((s) => s.karar === '')) return 'Karar seçin.';
  if (l.some((s) => (bindeOku(s.miktar) ?? 0) <= 0)) return 'Her karara sıfırdan büyük miktar yazın.';
  const kalan = iadeKalani(l, bekleyen);
  if (kalan === null || Number(kalan) < 0) return `Karar verilen miktar bekleyeni (${miktarMetni(bekleyen)}) aşıyor.`;
  if (l.some((s) => s.karar === 'geri_gonder' && s.irsaliyeNo.trim() === '')) return 'Müşteriye geri göndermede irsaliye no yazın.';
  return l.some((s) => s.not.trim() === '') ? 'Her kararın gerekçesini yazın.' : null;
}
export function yenidenKontrolIhlali(saglam: string, hatali: string, islenen: string): string | null {
  const toplam = bindeToplam([saglam.trim() || '0', hatali.trim() || '0']);
  if (toplam === null) return 'Miktar en çok üç ondalıklı sayı olur.';
  if (toplam === 0) return 'Sağlam ya da hatalı miktarı girin.';
  return toplam > (bindeOku(islenen) ?? 0) ? `Kontrol edilen miktar yeniden işleneni (${miktarMetni(islenen)}) aşıyor.` : null;
}
export const iadeSatiriMetni = (s: { karar: KmIadeKarari; miktar: string; irsaliyeNo?: string | null | undefined }, birim: string, verildi = false): string =>
  `${miktarMetni(s.miktar)} ${birim} ${verildi ? IADE_KARARI_VERILDI[s.karar] : IADE_KARARI_ADI[s.karar].toLocaleLowerCase('tr-TR')}${s.irsaliyeNo ? ` (irsaliye ${s.irsaliyeNo})` : ''}`;

// Arama mal kabul no, malzeme, lot, tedarikçi ve siparişte; Türkçe harf duyarsız.
const sadeles = (m: string): string => m.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i');
export function girisAraniyor(k: KmGirisKaydi, q: string): boolean {
  const s = sadeles(q.trim());
  if (!s) return true;
  return [k.gkkNo, k.malKabulNo, k.malzemeKod, k.malzemeAd, k.partiEtiketi, k.tedarikciAdi, k.siparisNo].some((d) => d !== null && sadeles(d).includes(s));
}

// 3809: fason dönüşü kararı. Üç sonucun adedi tam sayı ve sıfırdan büyük toplamdadır, bekleyeni aşamaz; ihlal yoksa null.
export function fasonKararIhlali(a: { serbest: number; sartli: number; red: number }, bekleyen: number | null): string | null {
  if (bekleyen === null) return 'Dönüşün adet karşılığı bulunamadı; karar verilemez.';
  if ([a.serbest, a.sartli, a.red].some((x) => !Number.isInteger(x) || x < 0)) return 'Adetler sıfır ya da pozitif tam sayıdır.';
  const toplam = a.serbest + a.sartli + a.red;
  if (toplam === 0) return 'En az bir adede karar verin.';
  if (toplam > bekleyen) return `Toplam ${String(toplam)} adet, bekleyen ${String(bekleyen)} adedi aşıyor.`;
  return null;
}

// 3809: kaynağında muayene onayı. Sağlam ve red firmaya gönderilenin içindedir ve toplamı sıfır olamaz (sunucu kuralıyla aynı).
export function muayeneOnayIhlali(saglam: number, red: number, gonderilen: number): string | null {
  if (![saglam, red].every((x) => Number.isInteger(x) && x >= 0)) return 'Adetler sıfır ya da pozitif tam sayıdır.';
  if (saglam + red === 0) return 'Sağlam ya da red adedini girin.';
  if (saglam + red > gonderilen) return `Toplam ${String(saglam + red)} adet, firmaya gönderilen ${String(gonderilen)} adedi aşıyor.`;
  return null;
}

// Bekleyen sekmesi iki kaynağı tek tabloda gösterir: satın alma lotu (mal kabul satırı) ve fason dönüşü (fason adımı).
export type BekleyenSatir = { tur: 'satin_alma'; k: KmGirisKaydi } | { tur: 'fason'; f: KmFasonGkkSatiri };
export const bekleyenAnahtari = (s: BekleyenSatir): string => (s.tur === 'fason' ? `f${String(s.f.fasonIsEmriId)}` : `s${String(s.k.malKabulSatirId)}`);
export function fasonAraniyor(f: KmFasonGkkSatiri, q: string): boolean {
  const s = sadeles(q.trim());
  if (!s) return true;
  return [f.emirNo, `OP ${String(f.opNo)}`, f.parcaNo, f.parcaAd, f.firmaAdi, f.malKabulNo, f.malzemeKod].some((d) => d !== null && sadeles(d).includes(s));
}
export function muayeneAraniyor(m: KmKaynaktaMuayeneSatiri, q: string): boolean {
  const s = sadeles(q.trim());
  if (!s) return true;
  return [m.emirNo, `OP ${String(m.opNo)}`, m.parcaNo, m.parcaAd, m.firmaAdi].some((d) => d !== null && sadeles(d).includes(s));
}

// 4645: ölçüm satırının sınırdan sonucu. Ölçülen ve en az bir sınır sayıysa sınır dahil uygun, dışı uygun değil; biri sayı değilse
// null (kişi elle seçer). Virgül ondalık ayıracı kabul edilir.
const ondalik = (m: string | null | undefined): number | null => {
  const t = (m ?? '').trim().replace(',', '.');
  return /^[-+]?\d+(?:\.\d+)?$/.test(t) ? Number(t) : null;
};
export function olcumSinirSonucu(o: { alt: string; ust: string; olculen: string }): 'uygun' | 'uygun_degil' | null {
  const v = ondalik(o.olculen);
  const a = ondalik(o.alt);
  const u = ondalik(o.ust);
  if (v === null || (a === null && u === null)) return null;
  return (a !== null && v < a) || (u !== null && v > u) ? 'uygun_degil' : 'uygun';
}
// Alt sınır üst sınırdan büyükse satır yazılmaz (ters girilmiş sınır her ölçümü "uygun değil" yapardı).
export function olcumSinirHatasi(o: { alt: string; ust: string }): string | null {
  const a = ondalik(o.alt);
  const u = ondalik(o.ust);
  if ((o.alt.trim() !== '' && a === null) || (o.ust.trim() !== '' && u === null)) return 'Sınır sayı olmalı.';
  return a !== null && u !== null && a > u ? 'Alt sınır üst sınırdan büyük.' : null;
}
