import { useRef } from 'react';
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { eskiSurumMu } from '#paylasilan/hata.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi, yenidenDenenebilirMi } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';

export const ESKI_SURUM_ILETISI = 'Kayıt başkası tarafından değişti, yeniden yükleyin.';

const useIslemVar = (islem: Islem): boolean => (useOturum().data?.islemler ?? []).includes(islem);

// Düğmeler yalnız işlemi olana görünür; asıl denetim ve durum kuralı sunucudadır, reddi ekranda yazılır.
export const useYazabilir = (): boolean => useIslemVar('siparisler.yaz');
export const useOnaylayabilir = (): boolean => useIslemVar('siparisler.onayla');
// 3829 dilim 3: RFQ açma ve düzenleme, ön teknik değerlendirme, GO / NO-GO ayrı işlemlerdir (Soru Merkezi A, 29.11).
export const useRfqYazar = (): boolean => useIslemVar('siparisler.rfq-yaz');
export const useRfqDegerlendirir = (): boolean => useIslemVar('siparisler.rfq-degerlendir');
export const useRfqKararVerir = (): boolean => useIslemVar('siparisler.rfq-karar');
// 291 a, 4935: onay isteyen teklif sürümünü (iskonto, fiyat indirimi, tutar) yalnız müdür onaylar.
export const useIskontoOnaylar = (): boolean => useIslemVar('siparisler.iskonto-onayla');
// 180: fiyat, tutar ve teklif sürümü yalnız fiyatı görene; sunucu da bu alanları boş döner.
export const useFiyatGorur = (): boolean => useIslemVar('siparisler.fiyat-oku');
// 44, 65 a: teklifi plana dener; maliyet dökümü ayrı işlemdir. 63 b, 871: geciktiren termini siparisler.termin-onayla yetkilisi onaylar.
export const useTerminDener = (): boolean => useIslemVar('siparisler.termin-dene');
// 3401-1 a: maliyet toplamı, birim maliyet ve kâr oranı satış fiyatını görmekle açılmaz; yalnız finans.maliyet-oku.
export const useMaliyetToplamiGorur = (): boolean => useIslemVar('finans.maliyet-oku');
export const useMaliyetOkur = (): boolean => useIslemVar('siparisler.maliyet-oku');
export const useTerminOnaylar = (): boolean => useIslemVar('siparisler.termin-onayla');
// 3401-1 a: çarpan geçmişini okuma ucu bu işlemlerden birini ister (sunucudaki PLAN_BEDELI_OKUR); hiçbiri olmayana kart çizilmez (403 kutusu çıkmaz).
const CARPAN_OKUMA: readonly Islem[] = ['finans.maliyet-oku', 'plan.bedel-ayari'];
export const useCarpanGorur = (): boolean => {
  const islemler = useOturum().data?.islemler ?? [];
  return CARPAN_OKUMA.some((i) => islemler.includes(i));
};

export const surumCakismasiMi = (hata: unknown): boolean => hata instanceof ApiHatasi && eskiSurumMu(hata.govde);

export function yazmaIletisi(hata: unknown, varsayilan: string): string {
  return surumCakismasiMi(hata) ? ESKI_SURUM_ILETISI : hataIletisi(hata, varsayilan);
}

// Tekrar korumalı komut: aynı gövde sonucu bilinmeyen bir hatadan sonra yeniden gönderilirse aynı kimlikle gider,
// kayıt en çok bir kez açılır. Gövde değişirse ya da sunucu karar verirse (4xx) yeni kimlik alınır.
export function useKorumaliGonderim() {
  const son = useRef<{ anahtar: string; kimlik: string } | null>(null);
  return async <T>(yol: string, govde: object): Promise<T> => {
    const anahtar = `${yol} ${JSON.stringify(govde)}`;
    const istekKimligi = son.current?.anahtar === anahtar ? son.current.kimlik : yeniIstekKimligi();
    son.current = { anahtar, kimlik: istekKimligi };
    try {
      const cevap = await tekrarKorumaliGonder((deneme) => api.post<T>(yol, govde, deneme), { istekKimligi });
      son.current = null;
      return cevap;
    } catch (hata) {
      if (!yenidenDenenebilirMi(hata)) son.current = null;
      throw hata;
    }
  };
}

// Sürüm çakışmasında ekranın kaydı sunucudaki güncel haliyle yeniden okunur.
export function eskiyseYenile(istemci: QueryClient, anahtar: QueryKey, hata: unknown): void {
  if (surumCakismasiMi(hata)) void istemci.invalidateQueries({ queryKey: anahtar });
}
