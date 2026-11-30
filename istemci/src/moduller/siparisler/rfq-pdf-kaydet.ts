import type { RfqFormTuru, RfqFormlari } from '#paylasilan/sozlesme/siparisler-rfq-formu.ts';
import type { KaynakKlasoruCevabi, OrtakDosya, YukleGovdesi } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import type { RfqAyrintisi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { api, ApiHatasi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { dosyaYukle } from '../../ortak/veri/dosya-aktarimi.ts';
import { rfqFormBelgesi, rfqFormDosyaAdi } from './rfq-pdf.ts';

export const FORM_ANAHTARI: Record<RfqFormTuru, keyof RfqFormlari> = { rfq: 'rfq', 'on-teknik': 'onTeknik', 'go-no-go': 'goNoGo' };

// PDF parçası (pdf-lib, yazı tipleri) yalnız PDF istenince yüklenir; RFQ sayfasının ilk açılışını ağırlaştırmaz.
const pdfParcasi = () => import('../../ortak/pdf/index.ts');

async function formPdf(rfq: RfqAyrintisi, tur: RfqFormTuru): Promise<Uint8Array | null> {
  const kayit = rfq.formlar[FORM_ANAHTARI[tur]];
  return kayit === null ? null : (await pdfParcasi()).belgePdf(rfqFormBelgesi(rfq, tur, kayit));
}

export async function rfqFormPdfIndir(rfq: RfqAyrintisi, tur: RfqFormTuru): Promise<void> {
  const veri = await formPdf(rfq, tur);
  const { pdfDosyaAdi, pdfIndir } = await pdfParcasi();
  if (veri !== null) pdfIndir(veri, pdfDosyaAdi(rfqFormDosyaAdi(rfq, tur)));
}

export type PdfKayitSonucu = 'kaydedildi' | 'yetki-yok' | 'klasor-yok';

// RFQ'nun belge klasörüne kişinin kendi Ortak Dosyalar hakkıyla yükler; aynı adlı dosya yeni sürüm olur (4001-6 a: RFQ'dan dosya ekle
// ve form PDF'i aynı yoldan). Hakkı ya da klasörü olmayana yüklenmez.
export async function rfqKlasoruneYukle(rfqId: number, ad: string, veri: Uint8Array, ilerleme: (oran: number) => void = () => {}): Promise<OrtakDosya | 'yetki-yok' | 'klasor-yok'> {
  const { klasorId } = await api.get<KaynakKlasoruCevabi>(`/ortak-dosyalar/kayit/rfq/${String(rfqId)}`);
  if (klasorId === null) return 'klasor-yok';
  const ozet = await dosyaYukle(veri, ilerleme);
  try {
    const govde: YukleGovdesi = { ad, ozet };
    return await api.post<OrtakDosya>(`/ortak-dosyalar/klasorler/${String(klasorId)}/yukle`, govde, { istekKimligi: yeniIstekKimligi() });
  } catch (h) {
    if (h instanceof ApiHatasi && h.durum === 403) return 'yetki-yok';
    throw h;
  }
}

// Form kaydedilince PDF'i RFQ'nun belge klasörüne yüklenir. Hakkı ya da klasörü olmayan kişide form yine kaydedilmiştir: ekran
// "PDF indir"i önerir.
export async function rfqFormPdfKaydet(rfq: RfqAyrintisi, tur: RfqFormTuru, ortakDosyalarVar: boolean): Promise<PdfKayitSonucu> {
  if (!ortakDosyalarVar) return 'yetki-yok';
  const veri = await formPdf(rfq, tur);
  if (veri === null) return 'klasor-yok';
  const { pdfDosyaAdi } = await pdfParcasi();
  const sonuc = await rfqKlasoruneYukle(rfq.id, pdfDosyaAdi(rfqFormDosyaAdi(rfq, tur)), veri);
  return typeof sonuc === 'string' ? sonuc : 'kaydedildi';
}
