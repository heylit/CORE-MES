import { useRef, useState } from 'react';
import { ApiHatasi } from '../../../../ortak/veri/api.ts';
import type { Kayit } from '../tipler.ts';
import { okunanSurum, useYeniKayitYaz, yeniKimlik } from '../veri.ts';

const ILK_SURUM = 1;
const YAZILMIS_FARKLI = 'Bu kayıt önceki basışta yazılmış, ama yazdıklarınız ondan farklı. Yeniden Kaydet derseniz bunlar geçer.';
const SONRA_DEGISMIS = 'Kayıt önceki basışta yazılmış, sonra değiştirilmiş; bu basışta bir şey yazılmadı. Formu kapatıp kaydı listeden açın.';
const SONRA_SILINMIS = 'Kayıt önceki basışta yazılmış, sonra silinmiş; bu basışta bir şey yazılmadı. Gerekiyorsa formu kapatıp yeniden girin.';

/** Formdan açılan yeni kayıt: kimlik form açılınca bir kez üretilir, cevabı gelmeyen ilk deneme yazılmışsa ikinci basış ikinci kaydı açmaz. */
export function useTekrarsizYaz<K extends Kayit>(kind: Parameters<typeof yeniKimlik>[0]): { kimlik: string; yaz: (yazilan: K, ayniMi: (duran: K) => boolean) => Promise<void> } {
  const { yaz: yeniYaz } = useYeniKayitYaz();
  const [kimlik] = useState(() => yeniKimlik(kind));
  // Duran hali kullanıcıya söylenen kaydın sürümü: sonraki Kaydet yalnız onun üstüne yazar.
  const gorulen = useRef<number | null>(null);
  const yaz = async (yazilan: K, ayniMi: (duran: K) => boolean) => {
    const duranlar = await yeniYaz([yazilan], gorulen.current);
    if (duranlar === null) return;
    const duran = duranlar[0] as K | null;
    if (duran && ayniMi(duran)) return;
    const degistirilebilir = duran !== null && okunanSurum(duran) === ILK_SURUM;
    gorulen.current = degistirilebilir ? ILK_SURUM : null;
    throw new ApiHatasi(0, { kod: 'CAKISMA', mesaj: duran === null ? SONRA_SILINMIS : degistirilebilir ? YAZILMIS_FARKLI : SONRA_DEGISMIS });
  };
  return { kimlik, yaz };
}
