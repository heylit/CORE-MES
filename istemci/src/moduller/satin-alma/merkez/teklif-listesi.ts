import { TALEP_STATU_ADLARI } from '#paylasilan/sozlesme/talep-statu-sabitleri.ts';
import { onayiKalkti } from './talep-onayi.ts';
import type { KayitIzi } from '#paylasilan/kayit-izi.ts';
import { awardOrders } from './calc.ts';
import { OPEN, stLabel } from './constants.ts';
import type { PurchaseRequest, Quote, RequestStatus } from './tipler.ts';
import { dayDiff, norm } from './util.ts';

// 4418: Teklifler (RFQ) listesi; talep başına tek satır. Siparişten doğan teklif (source "siparis") teklif toplama değildir, sayılmaz.
// Fiyat görmeyen okuyucuya teklifler fiyatsız gelir (sunucu fiyatsizGorunum): fiyattan çıkan sayılar boş kalır, sıfır yazılmaz.
export type TeklifDurumGrubu = 'acik' | 'siparis' | 'iptal';
// sorulmadi: tabloya eklendi, form ya da e-posta henüz gitmedi (4450).
export type FirmaCevabi = 'fiyat' | 'bekleniyor' | 'gecti' | 'sorulmadi';
export interface FirmaSatiri {
  firmaId: string; ad: string; soruldu: string | null; sonGun: string | null; cevap: FirmaCevabi; teklifTarihi: string | null;
  fiyatKalem: number | null;
  /** 5047: firmanın tekliflerini ilk giren ve son değiştiren; teklifi yoksa null. */
  iz: KayitIzi | null;
}
export interface TeklifSatiri {
  talepId: string; talepNo: string; talepAdi: string; rfqNo: string | null; durum: RequestStatus; durumAdi: string; grup: TeklifDurumGrubu;
  tarih: string | null; kalem: number; fiyatAlinan: number | null; secilen: number | null; sipariste: number;
  sorulan: number; cevaplayan: number; sonGun: string | null; gecenGun: number | null; firmalar: FirmaSatiri[]; kalemAdlari: string;
  /** 4544: listede kalem adı ve miktarı yan yana (sıra talepteki gibi). */
  kalemListesi: { ad: string; miktar: number | null; birim: string }[];
  /** 4615: talebin projesi; projesiz talepte null. */
  proje: { kod: string; ad: string } | null;
  /** 5050: teklifin toplandığı talep Logo'dan geldi. */
  logodan: boolean;
  /** 5047: talebin bütün tekliflerinde ilk giren ve son değiştiren; teklif yoksa null. */
  iz: KayitIzi | null;
}

const durumGrubu = (d: RequestStatus): TeklifDurumGrubu => (d === 'cancelled' ? 'iptal' : OPEN.includes(d) ? 'acik' : 'siparis');
const enKucuk = (l: readonly string[]): string | null => (l.length ? [...l].sort()[0]! : null);

// 4532 (kullanıcı 16.12): kayıtlı olmayan tedarikçinin teklifi firmasız, adıyla tutulur (firma_id boş, tedarikci_adi dolu). Teklif tablosunda
// her ad ayrı sütundur: sütun anahtarı "ad:<küçük harf ad>" (sunucunun ad gruplamasıyla aynı kural). Anahtar yalnız tabloda yaşar; teklifin
// supplierId'si boş kalır, kayıtta firmasız gider.
export const KAYITSIZ_ONEKI = 'ad:';
export const kayitsizAnahtar = (ad: string): string => `${KAYITSIZ_ONEKI}${norm(ad)}`;
export const kayitsizMi = (firmaId: string): boolean => firmaId.startsWith(KAYITSIZ_ONEKI);
export const teklifFirmasi = (q: Pick<Quote, 'supplierId' | 'supplierName'>): string => q.supplierId || kayitsizAnahtar(q.supplierName ?? '');

// 5047: birden çok teklif tek satırda: ilk açılan tekliften sonraki her açılış ve düzenleme satırı değiştirmiştir. Açılış anı bilinmeyen teklif
// defterden eskidir, ilk odur; açanı bilinmez kalır.
export function izleriTopla(izler: readonly KayitIzi[]): KayitIzi | null {
  const [ilk, ...sonraki] = [...izler].sort((a, b) => zamanSayisi(a.acan.zaman) - zamanSayisi(b.acan.zaman));
  if (!ilk) return null;
  const degisiklikler = [...sonraki.map((x) => x.acan), ...izler.flatMap((x) => (x.duzenleyen ? [x.duzenleyen] : []))].filter((x) => zamanSayisi(x.zaman) > zamanSayisi(ilk.acan.zaman));
  return { acan: ilk.acan, duzenleyen: degisiklikler.reduce<KayitIzi['duzenleyen']>((e, x) => (e === null || zamanSayisi(x.zaman) > zamanSayisi(e.zaman) ? x : e), null) };
}
const zamanSayisi = (z: string | null): number => (z === null ? 0 : Date.parse(z));

export type TeklifIzi = (talepId: string, teklifId: string) => KayitIzi | undefined;
export type FirmaAdi = (firmaId: string) => string | undefined;
// 4538: tablo başlığında uzun ticari unvan sütunu daraltmasın. Sondaki şirket türü ve "sanayi ticaret" kalıbı düşer,
// kalan ad yine uzunsa kelime sınırında "…" ile kesilir; tam ad ipucunda ve giriş çubuğunda görünür.
const UNVAN_EKI = new Set(['VE', 'SANAYİ', 'SANAYI', 'SAN', 'SAN.', 'TİCARET', 'TICARET', 'TİC', 'TİC.', 'TIC.', 'LİMİTED', 'LIMITED', 'LTD', 'LTD.',
  'ŞİRKETİ', 'SIRKETI', 'ŞTİ', 'ŞTİ.', 'STI.', 'ANONİM', 'ANONIM', 'A.Ş.', 'A.Ş', 'AŞ', 'AS.', 'LTD.ŞTİ.', 'SAN.VE', 'TİC.LTD.ŞTİ.', 'TİC.A.Ş.']);
const SIRKET_TURU = new Set(['ŞİRKETİ', 'SIRKETI', 'ŞTİ', 'ŞTİ.', 'STI.', 'A.Ş.', 'A.Ş', 'AŞ', 'AS.', 'LTD.ŞTİ.', 'TİC.LTD.ŞTİ.', 'TİC.A.Ş.']);
export const BASLIK_AD_ENCOK = 40;
export function kisaFirmaAdi(ad: string): string {
  const kelimeler = ad.trim().split(/\s+/).filter(Boolean);
  // Yalnız şirket türüyle biten unvan kısalır ("ORN Takım Sanayi" gibi ad olduğu gibi kalır).
  if (kelimeler.length > 1 && SIRKET_TURU.has(kelimeler[kelimeler.length - 1]!.toLocaleUpperCase('tr'))) {
    while (kelimeler.length > 1 && UNVAN_EKI.has(kelimeler[kelimeler.length - 1]!.toLocaleUpperCase('tr'))) kelimeler.pop();
  }
  const kisa = kelimeler.join(' ');
  if (kisa.length <= BASLIK_AD_ENCOK) return kisa;
  const kes = kisa.slice(0, BASLIK_AD_ENCOK);
  const bosluk = kes.lastIndexOf(' ');
  return `${(bosluk > BASLIK_AD_ENCOK / 2 ? kes.slice(0, bosluk) : kes).trimEnd()}…`;
}
export function teklifSatiri(r: PurchaseRequest, bugun: string, fiyatGorur: boolean, firmaAdi: FirmaAdi = () => undefined, teklifIzi: TeklifIzi = () => undefined): TeklifSatiri | null {
  const teklifler = (r.quotes ?? []).filter((q) => q.source !== 'siparis');
  const istekler = r.rfqs ?? [];
  if (!teklifler.length && !istekler.length) return null;
  const kalemler = r.items ?? [];
  const izi = (l: readonly Quote[]) => izleriTopla(l.flatMap((q) => teklifIzi(r.id, q.id) ?? []));
  const firmaIdleri = [...new Set([...istekler.map((x) => x.supplierId), ...teklifler.map(teklifFirmasi)])];
  const acik = OPEN.includes(r.status);
  const firmalar = firmaIdleri.map((id): FirmaSatiri => {
    const istek = istekler.find((x) => x.supplierId === id);
    const t = teklifler.filter((q) => teklifFirmasi(q) === id);
    const sonGun = istek?.dueDate || null;
    const cevap: FirmaCevabi = t.length ? 'fiyat' : istek && !istek.sentAt ? 'sorulmadi' : acik && sonGun !== null && sonGun < bugun ? 'gecti' : 'bekleniyor';
    const fiyatli = new Set(t.flatMap((q) => Object.entries(q.prices).filter(([, p]) => p > 0).map(([k]) => k)));
    return {
      firmaId: id, ad: firmaAdi(id) || (t[0]?.supplierName || 'Bilinmeyen tedarikçi'), soruldu: istek?.sentAt || null, sonGun, cevap, teklifTarihi: enKucuk(t.map((q) => q.date).filter(Boolean)),
      fiyatKalem: fiyatGorur && t.length ? kalemler.filter((k) => fiyatli.has(k.id)).length : null,
      iz: izi(t),
    };
  });
  const fiyatli = new Set(teklifler.flatMap((q) => Object.entries(q.prices).filter(([, p]) => p > 0).map(([k]) => k)));
  const a = r.award;
  const karardaki = a?.mode === 'split' ? Object.keys(a.splits ?? {}).length
    : a?.quoteId && fiyatGorur ? kalemler.filter((k) => (teklifler.find((q) => q.id === a.quoteId)?.prices[k.id] ?? 0) > 0).length : null;
  // Fiyat görmeyende tek teklifli kararın kalemleri fiyattan çıkmaz; siparişin kalemleri sipariş satırlarından sayılır (siparisListesi ile aynı).
  const siparisKalemi = (o: ReturnType<typeof awardOrders>[number]): number => {
    const hatlar = (a?.lines ?? []).filter((l) => l.quoteId === o.qid);
    return o.items.length || !hatlar.length ? o.items.length : kalemler.filter((k) => hatlar.some((l) => l.itemId === k.id)).length;
  };
  const siparisli = ['ordered', 'received'].includes(r.status) ? awardOrders(r).reduce((t, o) => t + siparisKalemi(o), 0) : 0;
  const bekleyenGunler = firmalar.filter((f) => (f.cevap === 'bekleniyor' || f.cevap === 'gecti') && f.sonGun !== null).map((f) => f.sonGun!);
  const sonGun = acik ? enKucuk(bekleyenGunler) : null;
  return {
    talepId: r.id, talepNo: r.no, talepAdi: r.title, rfqNo: r.rfqNo ?? null, durum: r.status, durumAdi: onayiKalkti(r) ? TALEP_STATU_ADLARI.onayi_kaldirildi : stLabel(r.status), grup: durumGrubu(r.status),
    tarih: enKucuk([...istekler.flatMap((x) => (x.sentAt ? [x.sentAt] : [])), ...teklifler.map((q) => q.date)].filter(Boolean)),
    kalem: kalemler.length, fiyatAlinan: fiyatGorur ? kalemler.filter((k) => fiyatli.has(k.id)).length : null,
    secilen: a ? karardaki : 0, sipariste: siparisli,
    sorulan: firmalar.filter((f) => f.cevap !== 'sorulmadi').length, cevaplayan: firmalar.filter((f) => f.cevap === 'fiyat').length,
    sonGun, gecenGun: sonGun !== null && sonGun < bugun ? dayDiff(sonGun, bugun) : null, firmalar,
    kalemAdlari: kalemler.map((k) => k.name).join(', '),
    kalemListesi: kalemler.map((k) => ({ ad: k.name, miktar: k.qty, birim: k.unit })),
    proje: r.proje ? { kod: r.proje.kod, ad: r.proje.ad } : null, logodan: r.logodanAlindi === true,
    iz: izi(teklifler),
  };
}

export function teklifListesi(talepler: readonly PurchaseRequest[], bugun: string, fiyatGorur: boolean, firmaAdi?: FirmaAdi, teklifIzi?: TeklifIzi): TeklifSatiri[] {
  return talepler.flatMap((r) => teklifSatiri(r, bugun, fiyatGorur, firmaAdi, teklifIzi) ?? []);
}

// Satırdan talebe gidip dönünce Teklifler yeniden kurulur; seçili Durum oturum boyunca burada, arama adreste kalır.
export const tekliflerSecimi: { durum: string } = { durum: 'acik' };
