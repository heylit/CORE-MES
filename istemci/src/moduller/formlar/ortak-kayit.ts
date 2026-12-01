import type { OrtakDosyaCevabi, YayinlanmisSablonCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { api } from '../../ortak/veri/api.ts';
import { dosyaYukle } from '../../ortak/veri/dosya-aktarimi.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';

// 4102-5: yayınlanan revizyonun PDF'i Ortak Dosyalar > Form şablonları > <bölüm> klasörüne eklenir. PDF revizyonun kendi
// değişmez içeriğinden (revizyon ucu) üretilir; klasörü ve dosya adını sunucu verir, aynı ad yeni sürüm olur. Klasörü herkes
// gördüğü için hizmete özel form gönderilmez (null); sunucu da reddeder. Dönen gönderici her denemede aynı istek kimliğini ve
// yüklenmiş dosyayı kullanır: cevabı kaybolan istek yeniden denenince ikinci sürüm açılmaz.
export function ortakDosyaGondericisi(
  sablonId: number, revId: number, pdf: (r: YayinlanmisSablonCevabi) => Promise<Uint8Array>,
): () => Promise<OrtakDosyaCevabi | null> {
  const istekKimligi = yeniIstekKimligi();
  let ozet: string | null = null;
  return async () => {
    if (ozet === null) {
      const r = await api.get<YayinlanmisSablonCevabi>(`/formlar/tasarim/${String(sablonId)}/revizyonlar/${String(revId)}`);
      if (r.icerik.gizlilik === 'hizmete-ozel') return null;
      ozet = await dosyaYukle(await pdf(r), () => {});
    }
    return api.post<OrtakDosyaCevabi>(`/formlar/tasarim/${String(sablonId)}/revizyonlar/${String(revId)}/ortak-dosya`, { ozet }, { istekKimligi });
  };
}
