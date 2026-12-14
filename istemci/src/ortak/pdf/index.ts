import { belgePdf as belgePdfCiz, bolumluBelgePdf as bolumluBelgePdfCiz, type BelgeModeli, type BolumluBelge, type YaziTipleri } from '#paylasilan/pdf/belge-pdf.ts';
import { satinAlmaFormPdf, type FormKagidi } from '#paylasilan/satin-alma-form-pdf.ts';
import { formYaziTipleriniYukle, yaziTipleriniYukle } from './yazi-tipi.ts';

export { EklenemeyenPdf, pdfDosyaAdi, satirlaraBol } from '#paylasilan/pdf/belge-pdf.ts';
export type { BelgeBilgisi, BelgeBolumu, BelgeLogosu, BelgeModeli, BelgeParcasi, BelgeSutunu, BolumluBelge, KagitBasligi, YaziTipleri } from '#paylasilan/pdf/belge-pdf.ts';
export { pdfIndir } from './indir.ts';

// Çizim paylaşılan parçadadır (sunucu da e-postaya eklenen belgeyi oradan üretir, 4425); tarayıcıda yazı tipi verilmezse
// uygulamayla gelen dosya ilk PDF'te bir kez indirilir.
export async function belgePdf(model: BelgeModeli, yaziTipleri?: YaziTipleri | 'yerlesik'): Promise<Uint8Array> {
  return belgePdfCiz(model, yaziTipleri ?? await yaziTipleriniYukle());
}
export async function bolumluBelgePdf(b: BolumluBelge, yaziTipleri?: YaziTipleri | 'yerlesik'): Promise<Uint8Array> {
  return bolumluBelgePdfCiz(b, yaziTipleri ?? await yaziTipleriniYukle());
}
// 4457: referans form düzenindeki kâğıt (satış teklifi; satın alma formlarıyla aynı çizici). Yazı tipi verilmezse Carlito indirilir.
export type { FormKagidi } from '#paylasilan/satin-alma-form-pdf.ts';
export async function formPdf(f: FormKagidi, yaziTipleri?: YaziTipleri | 'yerlesik'): Promise<Uint8Array> {
  return satinAlmaFormPdf(f, yaziTipleri ?? await formYaziTipleriniYukle());
}
