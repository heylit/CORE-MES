import kalinAdresi from '#paylasilan/pdf/yazi-tipleri/LiberationSans-Bold.ttf?url';
import normalAdresi from '#paylasilan/pdf/yazi-tipleri/LiberationSans-Regular.ttf?url';
import type { YaziTipleri } from '#paylasilan/pdf/belge-pdf.ts';

// Yazı tipleri uygulamayla gelen dosyalardır (dış adres yok); ilk PDF'te bir kez indirilir.
let bekleyen: Promise<YaziTipleri> | null = null;

async function oku(adres: string): Promise<ArrayBuffer> {
  const c = await fetch(adres);
  if (!c.ok) throw new Error(`PDF yazı tipi alınamadı (${String(c.status)}).`);
  return c.arrayBuffer();
}

export function yaziTipleriniYukle(): Promise<YaziTipleri> {
  bekleyen ??= Promise.all([oku(normalAdresi), oku(kalinAdresi)])
    .then(([normal, kalin]) => ({ normal, kalin }))
    .catch((h: unknown) => { bekleyen = null; throw h; });
  return bekleyen;
}
