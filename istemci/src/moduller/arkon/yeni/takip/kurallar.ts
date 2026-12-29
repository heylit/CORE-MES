import type { TakipAdimi, TakipEylemi, TakipIsi, TakipMalzemesi, TakipSutunu } from '#paylasilan/sozlesme/is-takibi.ts';
import type { AdimStatusu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { adetSayisi, girdiOlcusu } from '../../../stok/disari.ts';
import { gunAy, gunAySaat, saat, sayi } from '../cekirdek/bicim.ts';

// 4705: operatörün iş panosunun ekran kuralları (saf). Sütun, düğme ve sayılar sunucudan gelir; burada yalnız süzme, toplama ve yazı var.
export type Kapsam = 'benim' | 'istasyon' | 'hepsi';
export type Yapilacak = 'teslim-al' | 'iste' | 'teslim-et' | 'hazirlik';
export const SUTUNLAR: readonly TakipSutunu[] = ['simdi', 'baslayabilir', 'gonderilmedi', 'malzeme', 'onceki'];
export const SUTUN_ADLARI: Readonly<Record<TakipSutunu, string>> = { simdi: 'Şimdi', baslayabilir: 'Başlayabilir', gonderilmedi: 'Terminale gönderilmedi', malzeme: 'Malzeme bekliyor', onceki: 'Önceki adımda' };
// Bir sütunda ilk çizilen iş sayısı; gerisi "Hepsini göster" ile.
export const SUTUNDA_ILK = 10;

export const adetMetni = (x: number | null | undefined): string => (x == null ? '—' : sayi(x));

const STATULER: Readonly<Record<TakipIsi['durum'], AdimStatusu>> = { bekliyor: 'baslayabilir', calisiyor: 'uretimde', durakli: 'duraklatildi', durdu: 'durdu', tamam: 'bitti' };
// Ekrandaki durum adı ve rengi Adım Durumu sayfasınınkidir; bekleyen işte neyi beklediği sütunundan okunur.
export const isStatusu = (s: Pick<TakipIsi, 'durum' | 'sutun'>): AdimStatusu =>
  (s.durum === 'bekliyor' && s.sutun === 'gonderilmedi' ? 'yayin' : s.durum === 'bekliyor' && s.sutun !== 'simdi' && s.sutun !== 'baslayabilir' && s.sutun !== 'gonderilmedi' ? s.sutun : STATULER[s.durum]);

export const kapsamdaMi = (s: TakipIsi, k: Kapsam): boolean => (k === 'benim' ? s.benim : k === 'istasyon' ? s.istasyonum : true);
export const eksikHazirlik = (s: TakipIsi): string[] => (s.hazirlik ?? []).filter((h) => h.tamam === false).map((h) => h.madde);

export const YAPILACAK_ADEDI: Readonly<Record<Yapilacak, (s: TakipIsi) => number>> = {
  'teslim-al': (s) => s.malzeme?.gelecek ?? 0,
  iste: (s) => s.malzeme?.istenecek?.adet ?? 0,
  'teslim-et': (s) => s.verilecek ?? 0,
  hazirlik: (s) => eksikHazirlik(s).length,
};
// Kutunun saydığı her işte o eylemin düğmesi vardır; hazırlık yalnız bilgidir.
export const yapilacakVarMi = (s: TakipIsi, y: Yapilacak): boolean => (y === 'hazirlik' ? eksikHazirlik(s).length > 0 : s.eylemler.includes(y));
export function yapilacakToplami(isler: readonly TakipIsi[], y: Yapilacak): { is: number; adet: number } {
  const l = isler.filter((s) => yapilacakVarMi(s, y));
  return { is: l.length, adet: l.reduce((t, s) => t + YAPILACAK_ADEDI[y](s), 0) };
}

const kucuk = (x: string): string => x.trim().toLocaleLowerCase('tr-TR');
export const aramayaUyar = (s: TakipIsi, ara: string): boolean =>
  kucuk(`${s.emirNo} OP ${String(s.opNo)} ${s.opAd} ${s.parcaNo ?? ''} ${s.parcaAd ?? ''} ${s.istasyon} ${s.makine ?? ''}`).includes(kucuk(ara));

export function eylemAdi(e: TakipEylemi, s: TakipIsi, uzun = false): string {
  if (e === 'gec') return uzun ? `OP ${String(s.opNo)} · ${s.opAd} işine geç` : 'İşe geç';
  if (e === 'ac') return uzun ? `OP ${String(s.opNo)} · ${s.opAd} işini aç` : 'İşi aç';
  const adet = YAPILACAK_ADEDI[e](s);
  const ad = e === 'teslim-al' ? 'Teslim al' : e === 'teslim-et' ? 'Teslim et' : 'Malzeme iste';
  // Bir parçaya yetmeyen gelen miktarın adedi yazılmaz: "0 adet" teslim alınacak şey yok sanılır.
  return adet > 0 ? `${ad}: ${sayi(adet)}${uzun ? ' adet' : ''}` : ad;
}

export interface MalzemeSozu { metin: string; ton: 'tamam' | 'uyari' | 'hata' | null; simge: 'check' | 'clock' | 'alert' | 'truck' | null }
export function malzemeSozu(s: Pick<TakipIsi, 'malzeme' | 'kalan' | 'sutun'>): MalzemeSozu | null {
  const m: TakipMalzemesi | null = s.malzeme;
  if (m === null || m.durum === 'girdi-yok') return null;
  if (m.durum === 'okunamadi' || m.eksik === null || m.elde === null) return { metin: 'Malzeme okunamadı', ton: 'uyari', simge: 'alert' };
  if (m.eksik > 0 && s.sutun === 'onceki') return { metin: `${sayi(m.eksik)} önceki adımda`, ton: null, simge: null };
  if (m.eksik > 0) return m.acikIstek === null ? { metin: `${sayi(m.eksik)} eksik`, ton: 'hata', simge: 'alert' } : { metin: `${sayi(m.eksik)} istendi`, ton: 'uyari', simge: 'clock' };
  if (m.elde < s.kalan) return { metin: 'Kalanı yolda', ton: null, simge: 'truck' };
  return { metin: 'Elde yeter', ton: 'tamam', simge: 'check' };
}

// Adımın yerinde duran parça (işlenen ve işlenmeyen): giren eksi hatalı eksi çıkan. Biri bilinmiyorsa null.
export const adimdaDuran = (a: Pick<TakipAdimi, 'giren' | 'hatali' | 'cikan'>): number | null => (a.giren === null || a.cikan === null ? null : Math.max(0, a.giren - a.hatali - a.cikan));

// "2026-04-05" -> "05/04" (gunAy ile aynı yazım); termin yoksa çizgi. Tarih gün olarak saklanır, saat dilimine çevrilmez.
export const terminMetni = (t: string | null): string => (t === null ? '—' : `${t.slice(8, 10)}/${t.slice(5, 7)}`);
// Plandaki yer; aynı gün biten işte gün bir kez yazılır.
export function planMetni(baslar: string | null, biter: string | null): string {
  if (baslar === null || biter === null) return 'Planda yeri yok';
  const [b, s] = [Date.parse(baslar), Date.parse(biter)];
  return `${gunAySaat(b)} – ${gunAy(b) === gunAy(s) ? saat(s) : gunAySaat(s)}`;
}

export interface MalzemeYeri { anahtar: string; tur: 'elde' | 'yolda' | 'baska' | 'yok'; ad: string; kod: string | null; yer: string; miktar: string | null; birim: string }
type YerSatiri = Pick<TakipMalzemesi['satirlar'][number], 'malzemeId' | 'kod' | 'ad' | 'birim' | 'birAdet' | 'elde' | 'tasinan' | 'istek' | 'yerler'> & { gelecek: string | null };
// Girdi başına bulunduğu yerler: elde, yolda, başka yerde. Çubuktan yapılmış ara adım parçası çubukla değil parçayla yazılır. Önceki adımın parçasında yalnız bu emrinki sayılır; onun başka istasyondaki
// miktarı "gelecek"e de dahildir, iki kez yazılmaz.
export const malzemeYerleri = (satirlar: readonly YerSatiri[], oncekiOp: number | null): MalzemeYeri[] => satirlar.flatMap((m) => {
  const ortak = { ad: m.ad ?? m.kod ?? 'Adsız malzeme', kod: m.ad === null ? null : m.kod, birim: m.birim ?? '' };
  const olcu = girdiOlcusu(m);
  const miktarMetni = (n: number): string => adetSayisi(String(n), olcu);
  const id = String(m.malzemeId);
  const baska = m.yerler.filter((y) => Number(y.miktar) > 0 && (!m.tasinan || y.buEmrin));
  const yolda = Math.max(0, Number(m.gelecek ?? '0') - (m.tasinan ? baska.reduce((t, y) => t + Number(y.miktar), 0) : 0));
  const l: MalzemeYeri[] = [
    ...(Number(m.elde) > 0 ? [{ ...ortak, anahtar: `${id}-elde`, tur: 'elde' as const, yer: 'Elde', miktar: miktarMetni(Number(m.elde)) }] : []),
    ...(yolda > 0 ? [{ ...ortak, anahtar: `${id}-yolda`, tur: 'yolda' as const, yer: 'Yolda', miktar: miktarMetni(yolda) }] : []),
    ...baska.map((y, i) => ({ ...ortak, anahtar: `${id}-${String(i)}`, tur: 'baska' as const, yer: y.konum, miktar: miktarMetni(Number(y.miktar)) })),
  ];
  if (l.length > 0) return l;
  const yer = m.tasinan ? (oncekiOp === null ? 'Önceki adım bitince gelir' : `OP ${String(oncekiOp)} bitince gelir`) : m.istek === null ? 'Stokta yok' : `İstendi · ${m.istek.no}`;
  return [{ ...ortak, anahtar: id, tur: 'yok', yer, miktar: null }];
});
