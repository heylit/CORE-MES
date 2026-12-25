import { YONETIM_BELGESI_AZAMI_BAYT } from '#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts';
import { dosyaYukle } from '../../../ortak/veri/dosya-aktarimi.ts';
import { boyMetni } from '../ekler.ts';

const OFIS = /\.(docx?|xlsx?|pptx?|od[tsp]|rtf)$/i;
// Seçilen dosya alınamıyorsa nedeni. Uygulama Word ve Excel'i gösteremez; belge PDF olarak durur.
export function pdfReddi(d: File): string | null {
  if (OFIS.test(d.name)) return 'Word, Excel ya da sunum dosyası alınmaz; PDF olarak kaydedin.';
  if (!/\.pdf$/i.test(d.name)) return 'Yalnız PDF alınır.';
  if (d.size === 0) return 'Dosya boş.';
  return d.size > YONETIM_BELGESI_AZAMI_BAYT ? `Dosya ${boyMetni(d.size)}; en çok ${boyMetni(YONETIM_BELGESI_AZAMI_BAYT)} olabilir.` : null;
}

export async function pdfYukle(d: File): Promise<{ ozet: string; dosyaAdi: string }> {
  return { ozet: await dosyaYukle(new Uint8Array(await d.arrayBuffer()), () => undefined), dosyaAdi: d.name.slice(-120) };
}
