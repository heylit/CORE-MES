import { useBildirim } from '../../../../ortak/arayuz/index.ts';
import { ONAY } from '../sabitler/index.ts';
import * as K from '../kurallar/index.ts';
import type { KuralBaglami } from '../kurallar/index.ts';
import type { KatalogKarti, KartKaydi } from '../tipler.ts';
import { kayitHatasi, useKartIptal, useKartKaydet } from '../veri.ts';
import type { OnayIslemi, TalepIslemi } from './paneller.tsx';

// Kartın yazma işlemleri katalogda (toplu onay) ve malzeme sayfasında (onay, talep, birleştir, sil) aynıdır: iletiler ve yetki
// denetimi tek yerde kalsın. Denetim uçtadır; burada yalnız ekranın erken uyarısı var.
export function useKartIslemleri(b: KuralBaglami) {
  const kaydet = useKartKaydet();
  const iptal = useKartIptal();
  const { bildir } = useBildirim();

  const yaz = async (kayit: KartKaydi): Promise<boolean> => {
    try {
      await kaydet.mutateAsync({ kayit, ozet: K.kartOzeti(kayit, b) });
      return true;
    } catch (e) {
      bildir('hata', kayitHatasi(e).ileti);
      return false;
    }
  };

  const onayIslemi = async (x: KartKaydi, islem: OnayIslemi, neden?: string) => {
    if (islem === 'onayla' && !K.onayYetkili(x, b)) { bildir('hata', 'Bu kartı onaylama yetkin yok.'); return; }
    const it = K.onayUygula(x, islem, neden ?? '', b);
    if (await yaz(it)) bildir('tamam', `${it.com.kod}: ${ONAY[K.onayDurum(it, b)].ad}.`);
  };

  const talepIslemi = async (x: KartKaydi, islem: TalepIslemi, neden?: string) => {
    if (!K.talepVar(x, b)) return;
    if (islem === 'onayla' && !K.talepYetkili(x, b)) { bildir('hata', 'Bu talebi onaylama yetkin yok.'); return; }
    const y = K.talepUygula(x, islem, neden ?? '', b);
    if (await yaz(y)) bildir('tamam', islem === 'onayla' ? `${y.com.kod} güncellendi.` : islem === 'geri' ? 'Talep geri çekildi.' : 'Talep reddedildi.');
  };

  // true: bütün kartlar yazıldı; çağıran asıl kartı açar.
  const birlestir = async (asil: KartKaydi, diger: KartKaydi[], not: string): Promise<boolean> => {
    for (const it of K.birlestir(asil, diger, not, b)) if (!(await yaz(it))) return false;
    bildir('tamam', `${diger.length} kart ${asil.com.kod} ile birleştirildi.`);
    return true;
  };

  const sil = async (k: KatalogKarti): Promise<boolean> => {
    try {
      const c = await iptal.mutateAsync(k.kimlik);
      bildir('tamam', c.logodaPasifeAliniyor
        ? `${k.kayit.com.kod} Logo'da pasife alınmak üzere sıraya alındı; o sürede pasif. Sonucu Logo gönderimi sayfasında görünür.`
        : `${k.kayit.com.kod} silindi.`);
      return true;
    } catch (e) {
      bildir('hata', kayitHatasi(e).ileti);
      return false;
    }
  };

  return { yaz, onayIslemi, talepIslemi, birlestir, sil, kaydet, mesgul: kaydet.isPending || iptal.isPending };
}
