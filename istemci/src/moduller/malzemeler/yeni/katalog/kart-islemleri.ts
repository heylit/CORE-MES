import { useBildirim } from '../../../../ortak/arayuz/index.ts';
import { ONAY } from '../sabitler/index.ts';
import * as K from '../kurallar/index.ts';
import type { KuralBaglami } from '../kurallar/index.ts';
import type { KatalogKarti, KartKaydi } from '../tipler.ts';
import type { KartKullanimAyrintisi } from '#paylasilan/sozlesme/malzemeler.ts';
import type { BirimKilidi } from '../sayfa/BirimKilidi.tsx';
import { birimKilidiHatasi, kayitHatasi, kullanimHatasi, useKartIptal, useKartKaydet } from '../veri.ts';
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
    const eksik = islem === 'gonder' ? K.onayEksikleri(x, b) : [];
    if (eksik.length > 0) { bildir('hata', `${b.genel.onayAkisi ? 'Onaya göndermek' : 'Aktifleştirmek'} için doldur: ${eksik.map((e) => e.ad).join(', ')}.`); return; }
    const it = K.onayUygula(x, islem, neden ?? '', b);
    if (await yaz(it)) bildir('tamam', `${it.com.kod}: ${ONAY[K.onayDurum(it, b)].ad}.`);
  };

  // Kart talep açıkken kullanılmaya başladıysa talepteki birim artık yazılamaz (4946); dönen kilidi çağıran pencerede gösterir.
  const talepIslemi = async (x: KartKaydi, islem: TalepIslemi, neden?: string): Promise<BirimKilidi | null> => {
    if (!K.talepVar(x, b)) return null;
    if (islem === 'onayla' && !K.talepYetkili(x, b)) { bildir('hata', 'Bu talebi onaylama yetkin yok.'); return null; }
    const y = K.talepUygula(x, islem, neden ?? '', b);
    try {
      await kaydet.mutateAsync({ kayit: y, ozet: K.kartOzeti(y, b) });
      bildir('tamam', islem === 'onayla' ? `${y.com.kod} güncellendi.` : islem === 'geri' ? 'Talep geri çekildi.' : 'Talep reddedildi.');
    } catch (e) {
      const kullanim = birimKilidiHatasi(e);
      if (kullanim !== null) return { kod: x.com.kod, eski: x.com.birim ?? '', yeni: y.com.birim ?? '', kullanim };
      bildir('hata', kayitHatasi(e).ileti);
    }
    return null;
  };

  // true: bütün kartlar yazıldı; çağıran asıl kartı açar.
  const birlestir = async (asil: KartKaydi, diger: KartKaydi[], not: string): Promise<boolean> => {
    for (const it of K.birlestir(asil, diger, not, b)) if (!(await yaz(it))) return false;
    bildir('tamam', `${diger.length} kart ${asil.com.kod} ile birleştirildi.`);
    return true;
  };

  // 4359: kullanılan kart silinemeyince ret kartın nerede kullanıldığını taşır; çağıran onu pencerede listeler, aynı ileti bildirimde
  // ikinci kez gösterilmez. Ayrıntısız ret (Logo, yetki) bildirimde kalır.
  const sil = async (k: KatalogKarti): Promise<{ tamam: true } | { tamam: false; kullanim: KartKullanimAyrintisi | null }> => {
    try {
      const c = await iptal.mutateAsync(k.kimlik);
      bildir('tamam', c.logodaPasifeAliniyor
        ? `${k.kayit.com.kod} Logo'da pasife alınmak üzere sıraya alındı; o sürede pasif. Sonucu Logo gönderimi sayfasında görünür.`
        : `${k.kayit.com.kod} silindi.`);
      return { tamam: true };
    } catch (e) {
      const kullanim = kullanimHatasi(e);
      if (kullanim === null) bildir('hata', kayitHatasi(e).ileti);
      return { tamam: false, kullanim };
    }
  };

  return { yaz, onayIslemi, talepIslemi, birlestir, sil, kaydet, mesgul: kaydet.isPending || iptal.isPending };
}
