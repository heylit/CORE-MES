import { YONETIM_BELGESI_AZAMI_BAYT, YONETIM_DOSYA_ADI_AZAMI, YONETIM_DOSYA_TURLERI } from '#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts';
import { dosyaYukle } from '../../../ortak/veri/dosya-aktarimi.ts';
import { boyMetni } from '../ekler.ts';

export const KABUL_EDILEN = YONETIM_DOSYA_TURLERI.map((t) => `.${t}`).join(',');
export const uzantiOf = (ad: string): string => /\.([^.]+)$/.exec(ad)?.[1]?.toLocaleLowerCase('en') ?? '';

// Alınamayan dosyanın nedeni ve ne yapılacağı. Son söz sunucudadır: tür orada içerikten bulunur.
export function dosyaReddi(ad: string, boyut: number): string | null {
  const u = uzantiOf(ad);
  if (u === 'doc' || u === 'xls' || u === 'ppt') return `Eski Office biçimi; .${u}x olarak kaydedip yükleyin.`;
  if (['docm', 'xlsm', 'pptm', 'xlsb'].includes(u)) return 'Makrolu dosya alınmaz; makrosuz kaydedip yükleyin.';
  if (!YONETIM_DOSYA_TURLERI.some((t) => t === u)) return 'Yalnız Word, Excel, PowerPoint ve PDF alınır.';
  if (boyut === 0) return 'Dosya boş.';
  return boyut > YONETIM_BELGESI_AZAMI_BAYT ? `Dosya ${boyMetni(boyut)}; en çok ${boyMetni(YONETIM_BELGESI_AZAMI_BAYT)} olabilir.` : null;
}

// Uzun ad ortadan değil sondan kısalır, uzantısı kalır: sunucu uzantıyı içerikle karşılaştırır.
export function kisaDosyaAdi(ad: string): string {
  const uzanti = uzantiOf(ad);
  return ad.length <= YONETIM_DOSYA_ADI_AZAMI ? ad : `${ad.slice(0, YONETIM_DOSYA_ADI_AZAMI - uzanti.length - 1)}.${uzanti}`;
}
export async function belgeDosyasiYukle(ad: string, d: Blob): Promise<{ ozet: string; dosyaAdi: string }> {
  return { ozet: await dosyaYukle(new Uint8Array(await d.arrayBuffer()), () => undefined), dosyaAdi: kisaDosyaAdi(ad) };
}

// Bir sürümde bir PDF ve onun düzenlenebilir bir hâli durur: yeni seçilen, aynı türden öncekinin ve alınamayan dosyanın yerine geçer.
export function dosyaSecimi(var_: readonly File[], yeni: readonly File[]): File[] {
  const pdfMi = (d: File) => uzantiOf(d.name) === 'pdf';
  const hepsi = [...var_.filter((d) => dosyaReddi(d.name, d.size) === null), ...yeni];
  return [hepsi.findLast(pdfMi), hepsi.findLast((d) => !pdfMi(d))].filter((d) => d !== undefined);
}
