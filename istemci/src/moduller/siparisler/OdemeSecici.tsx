import { useQuery } from '@tanstack/react-query';
import type { OdemeSecenekleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { Girdi, Secim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import {
  DIGER, VADE_BIRIMLERI, cesitSecenekleri, odemeListeleri, odemeMetni, vadeliMi, yontemSecenekleri, type OdemeListeleri, type OdemeSecimi,
} from './odeme-kosulu.ts';

// 4341: listeler Sistem Ayarları > Siparişler'den; form, kayıtlı metni seçime çözebilmek için liste gelmeden açılmaz.
export function useOdemeListeleri() {
  const sorgu = useQuery({
    queryKey: anahtarlar.odemeSecenekleri,
    queryFn: () => api.get<OdemeSecenekleriCevabi>('/siparisler/odeme-secenekleri'),
    staleTime: 5 * 60_000,
  });
  return { ...sorgu, listeler: sorgu.data === undefined ? undefined : odemeListeleri(sorgu.data.secenekler) };
}

interface Ozellikler {
  deger: OdemeSecimi;
  listeler: OdemeListeleri;
  // Kullanıcının seçicide yaptığı değişiklik; çeşit değişince `cesitSecildi` true gelir (vade önerisi yalnız bunda; Risk r3).
  degistir: (p: Partial<OdemeSecimi>, cesitSecildi: boolean) => void;
  sureHatasi?: string | undefined;
}

// Teklif sürümü ve sipariş formunda aynı seçici: ödeme çeşidi, vadeliyse süre ve birim, "Diğer"de metin, ödeme yöntemi.
export function OdemeSecici({ deger, listeler, degistir, sureHatasi }: Ozellikler) {
  const metin = odemeMetni(deger, listeler);
  return (
    <>
      <Secim
        etiket="Ödeme çeşidi" bosSecenek="Belirtilmedi" secenekler={cesitSecenekleri(listeler, deger.cesit)} value={deger.cesit}
        onChange={(o) => { degistir({ cesit: o.target.value }, true); }}
      />
      <Secim
        etiket="Ödeme yöntemi" bosSecenek="Belirtilmedi" secenekler={yontemSecenekleri(listeler, deger.yontem)} value={deger.yontem}
        {...(metin === null ? {} : { ipucu: `Formda: ${metin}` })}
        onChange={(o) => { degistir({ yontem: o.target.value }, false); }}
      />
      {vadeliMi(deger, listeler) && (
        <div className="tc-sp-vade" role="group" aria-label="Vade seçimi">
          <Girdi
            etiket="Vade" inputMode="numeric" autoComplete="off" value={deger.sure} {...(sureHatasi === undefined ? {} : { hata: sureHatasi })}
            onChange={(o) => { degistir({ sure: o.target.value }, true); }}
          />
          <Secim etiket="Vade birimi" secenekler={VADE_BIRIMLERI} value={deger.birim} onChange={(o) => { degistir({ birim: o.target.value === 'ay' ? 'ay' : 'gun' }, true); }} />
        </div>
      )}
      {deger.cesit === DIGER && (
        <Girdi
          etiket="Ödeme koşulu metni" autoComplete="off" placeholder="Örnek: %50 avans, kalan teslimde" value={deger.metin}
          onChange={(o) => { degistir({ metin: o.target.value }, false); }}
        />
      )}
    </>
  );
}
