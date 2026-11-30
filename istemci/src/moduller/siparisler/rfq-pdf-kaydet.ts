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

// Form kaydedilince PDF'i RFQ'nun belge klasörüne kişinin kendi Ortak Dosyalar hakkıyla yüklenir; aynı adlı dosya yeni sürüm olur.
// Hakkı ya da klasörü olmayan kişide form yine kaydedilmiştir: ekran "PDF indir"i önerir.
export async function rfqFormPdfKaydet(rfq: RfqAyrintisi, tur: RfqFormTuru, ortakDosyalarVar: boolean): Promise<PdfKayitSonucu> {
  if (!ortakDosyalarVar) return 'yetki-yok';
  const { klasorId } = await api.get<KaynakKlasoruCevabi>(`/ortak-dosyalar/kayit/rfq/${String(rfq.id)}`);
  if (klasorId === null) return 'klasor-yok';
  const veri = await formPdf(rfq, tur);
  if (veri === null) return 'klasor-yok';
  const ozet = await dosyaYukle(veri, () => {});
  const { pdfDosyaAdi } = await pdfParcasi();
  try {
    const govde: YukleGovdesi = { ad: pdfDosyaAdi(rfqFormDosyaAdi(rfq, tur)), ozet };
    await api.post<OrtakDosya>(`/ortak-dosyalar/klasorler/${String(klasorId)}/yukle`, govde, { istekKimligi: yeniIstekKimligi() });
  } catch (h) {
    if (h instanceof ApiHatasi && h.durum === 403) return 'yetki-yok';
    throw h;
  }
  return 'kaydedildi';
}
