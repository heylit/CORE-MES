import type { KayitTuru, KaynakKlasoruCevabi, OrtakDosya, YukleGovdesi } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import { api, ApiHatasi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { dosyaYukle } from '../../ortak/veri/dosya-aktarimi.ts';

export type FormPdfSonucu = 'kaydedildi' | 'yetki-yok' | 'klasor-yok';

// 4026: satış formunun PDF'i kaydın Ortak Dosyalar klasörüne kişinin kendi hakkıyla yüklenir (sunucu klasör düzeyini denetler).
// Aynı adlı dosya klasörde yeni sürüm olur; eski sürüm Ortak Dosyalar'ın sürüm geçmişinde kalır. Hakkı ya da klasörü olmayan kişide
// yükleme yapılmaz; form ve kayıt bundan etkilenmez.
export async function kayitKlasorunePdfYukle(tur: KayitTuru, id: number, ad: string, pdf: () => Promise<Uint8Array>, ortakDosyalarVar: boolean): Promise<FormPdfSonucu> {
  if (!ortakDosyalarVar) return 'yetki-yok';
  const { klasorId } = await api.get<KaynakKlasoruCevabi>(`/ortak-dosyalar/kayit/${tur}/${String(id)}`);
  if (klasorId === null) return 'klasor-yok';
  const { pdfDosyaAdi } = await import('../../ortak/pdf/index.ts');
  const ozet = await dosyaYukle(await pdf(), () => {});
  try {
    const govde: YukleGovdesi = { ad: pdfDosyaAdi(ad), ozet };
    await api.post<OrtakDosya>(`/ortak-dosyalar/klasorler/${String(klasorId)}/yukle`, govde, { istekKimligi: yeniIstekKimligi() });
  } catch (h) {
    if (h instanceof ApiHatasi && h.durum === 403) return 'yetki-yok';
    throw h;
  }
  return 'kaydedildi';
}

// Bildirimde kullanılan tek kısa cümle (360 px %130'da da kısa kalsın); PDF'in neden eklenmediği söylenir.
export function formPdfIletisi(belge: string, klasor: string, s: FormPdfSonucu): { ton: 'tamam' | 'bilgi'; metin: string } {
  if (s === 'kaydedildi') return { ton: 'tamam', metin: `${belge} PDF'i ${klasor} klasörüne eklendi.` };
  if (s === 'yetki-yok') return { ton: 'bilgi', metin: "Hakkınız olmadığı için PDF Ortak Dosyalar'a eklenmedi." };
  return { ton: 'bilgi', metin: `${klasor.charAt(0).toLocaleUpperCase('tr')}${klasor.slice(1)} klasörü bulunamadığı için PDF Ortak Dosyalar'a eklenmedi.` };
}
