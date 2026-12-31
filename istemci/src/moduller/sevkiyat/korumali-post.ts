import { api } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi, yenidenDenenebilirMi } from '../../ortak/veri/istek-kimligi.ts';

// Sunucuda tekrar korumalı komut (kayıt açan ve durum değiştiren uçlar): cevabı yitirilen gönderim aynı kimlikle yeniden
// denenir. Sonucu bilinmeden tükenen komutu kullanıcı elle yeniden gönderirse de aynı kimlik gider, yoksa ağ dönünce ikinci
// iş açılırdı. Kimlik başarıda ya da sunucunun kararıyla (4xx) bırakılır.
const sonucuBilinmeyenler = new Map<string, string>();
// `formKimligi`: kayıt açan form kimliği kendisi taşır; cevap gelmeden değiştirilen gövde aynı kimlikle gider ve sunucu onu ikinci
// iş diye açmaz, reddeder.
export async function korumaliPost<T>(yol: string, govde?: unknown, formKimligi?: string): Promise<T> {
  if (formKimligi !== undefined) return tekrarKorumaliGonder((deneme) => api.post<T>(yol, govde, deneme), { istekKimligi: formKimligi });
  const anahtar = `${yol}\n${JSON.stringify(govde ?? null)}`;
  const istekKimligi = sonucuBilinmeyenler.get(anahtar) ?? yeniIstekKimligi();
  sonucuBilinmeyenler.set(anahtar, istekKimligi);
  try {
    const cevap = await tekrarKorumaliGonder((deneme) => api.post<T>(yol, govde, deneme), { istekKimligi });
    sonucuBilinmeyenler.delete(anahtar);
    return cevap;
  } catch (hata) {
    if (!yenidenDenenebilirMi(hata)) sonucuBilinmeyenler.delete(anahtar);
    throw hata;
  }
}
