import type { TakimHareketi } from '#paylasilan/sozlesme/takimhane.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { IADE_ADI, iadeSonucuAdi } from './gosterim.ts';

// 4090 Geçmiş: Stok hareketi takımhanenin diliyle okunur. Teslim gönderilince stok yazılmaz; alan kabul edince raftan kişiye ya da tezgâha
// geçer (teslim). İade kişiden ya da tezgâhtan rafa döner;
// aşınmış ve kırıkta iade edenin seçtiği sonuca göre bileme bekleyene ya da hurdaya gider.
export type Olay = 'giris' | 'teslim' | 'iade' | 'sayim' | 'kullanildi' | 'geri-alma' | 'tasima';
export const OLAY_ADI: Record<Olay, string> = {
  giris: 'Giriş', teslim: 'Teslim', iade: 'İade', sayim: 'Sayım', kullanildi: 'Kullanıldı', 'geri-alma': 'Geri alma', tasima: 'Taşıma',
};
export const OLAY_SIMGESI: Record<Olay, SimgeAdi> = {
  giris: 'download', teslim: 'upload', iade: 'rotate', sayim: 'list', kullanildi: 'cpu', 'geri-alma': 'x', tasima: 'next',
};

const alanda = (u: TakimHareketi['kaynak']): boolean => u !== null && (u.tur === 'kisi' || u.tur === 'istasyon');

export function hareketOlayi(h: TakimHareketi): Olay {
  if (h.tur === 'geri_alma') return 'geri-alma';
  if (h.tur === 'sayim_fazla' || h.tur === 'sayim_eksik') return 'sayim';
  if (h.tur === 'cikis') return 'kullanildi';
  if (h.tur === 'giris') return 'giris';
  if (alanda(h.kaynak)) return 'iade';
  if (alanda(h.hedef)) return 'teslim';
  return 'tasima';
}

// İade edenin o günkü seçimi; takım sonradan taşınsa da değişmez. Eski iadede sonuç yoktur, yazılmaz.
export const iadeMetni = (i: NonNullable<TakimHareketi['iade']>, aparat: boolean): string =>
  [IADE_ADI[i.durum], i.neden, i.sonuc === null ? null : iadeSonucuAdi(i.sonuc, aparat)].filter((x) => x !== null).join(' · ');

// Uç adı: kişi ve tezgâh adıyla, raf gözü koduyla okunur.
export const ucMetni = (u: TakimHareketi['kaynak']): string => (u === null ? '—' : u.tur === 'raf_gozu' ? u.kod : (u.ad ?? u.kod));

// Raf gözündeki adedin oraya en son ne zaman geldiği: gözü hedef alan, geri alınmamış en yeni hareket. Liste yeniden eskiye gelir.
// Geçmişte yoksa (son 30 hareketin dışında kaldıysa) null: süre uydurulmaz.
export function gozGelisi(hareketler: readonly TakimHareketi[], gozKodu: string): string | null {
  return hareketler.find((h) => !h.geriAlindi && h.tur !== 'geri_alma' && h.hedef?.tur === 'raf_gozu' && h.hedef.kod === gozKodu)?.zaman ?? null;
}
