import { KAPANIS_ADLARI, type SiparisKapanisi } from '#paylasilan/siparis-kapanisi.ts';
import { Rozet } from '../../../ortak/arayuz/index.ts';

// 5692: kalanı kapatılan siparişin rozeti ve yanında ne kadarının geldiği; teslim alınmış gibi yeşil çizilmez.
export function KapanisRozeti({ tur, gelen }: { tur: SiparisKapanisi; gelen?: string | null }) {
  return <span className="sa-kapanis"><Rozet ton="pasif">{KAPANIS_ADLARI[tur]}</Rozet>{gelen ? <small>{gelen}</small> : null}</span>;
}
