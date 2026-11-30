import type { KayitTuru, KaynakKlasoruCevabi, OrtakDosya, YukleGovdesi } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import { api, ApiHatasi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { dosyaYukle } from '../../ortak/veri/dosya-aktarimi.ts';

export type FormPdfSonucu = 'kaydedildi' | 'yetki-yok' | 'klasor-yok';

// 4026: fiyatlı satış formunun PDF'i kayıt klasörünün "Fiyatlı formlar" alt klasörüne (4026 a; yalnız fiyat görenlerin klasörü) kişinin
// kendi hakkıyla yüklenir. Aynı adlı dosya klasörde yeni sürüm olur; eski sürüm Ortak Dosyalar'ın sürüm geçmişinde kalır. Ortak Dosyalar
// ya da fiyat hakkı olmayan kişide (yukleyebilir false) ve alt klasöre ekleyemeyen kişide yükleme hiç başlamaz; form ve kayıt etkilenmez.
export async function kayitKlasorunePdfYukle(tur: KayitTuru, id: number, ad: string, pdf: () => Promise<Uint8Array>, yukleyebilir: boolean): Promise<FormPdfSonucu> {
  if (!yukleyebilir) return 'yetki-yok';
  const kayit = await api.get<KaynakKlasoruCevabi>(`/ortak-dosyalar/kayit/${tur}/${String(id)}`);
  if (kayit.klasorId === null) return 'klasor-yok';
  const { klasorId } = await api.post<KaynakKlasoruCevabi>(`/ortak-dosyalar/kayit/${tur}/${String(id)}/fiyatli-formlar-ac`);
  if (klasorId === null) return 'yetki-yok';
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
  if (s === 'kaydedildi') return { ton: 'tamam', metin: `${belge} PDF'i ${klasor} klasöründe Fiyatlı formlar'a eklendi.` };
  if (s === 'yetki-yok') return { ton: 'bilgi', metin: "Hakkınız olmadığı için PDF Ortak Dosyalar'a eklenmedi." };
  return { ton: 'bilgi', metin: `${klasor.charAt(0).toLocaleUpperCase('tr')}${klasor.slice(1)} klasörü bulunamadığı için PDF Ortak Dosyalar'a eklenmedi.` };
}
