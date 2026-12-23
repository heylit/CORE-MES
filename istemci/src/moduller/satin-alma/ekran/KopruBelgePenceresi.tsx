import { useKurumLogosu } from '../../../ortak/veri/kurum-logosu.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import type { HazirBelge } from '../merkez/belge-pdf.ts';
import type { BelgePenceresiAcilisi } from '../merkez/belge-epostasi-kopru.ts';
import { logodaKalanSatir, useSiparisinLogoEksigi } from '../../logo/disari.ts';
import { siparisListesi, type SiparisSatiri } from '../merkez/calc.ts';
import { S } from '../merkez/store.ts';
import { teklifTalepBelgesi } from '../merkez/teklif-talep-belgesi.ts';
import { teklifIstendiIsaretle } from '../merkez/ui.ts';
import { fiyatKilitli } from '../merkez/util.ts';
import type { BelgeEpostasiIstegi } from './BelgeEpostasiPenceresi.tsx';
import { BelgePenceresi } from './BelgePenceresi.tsx';
import { siparisEmriBelgesi } from './Siparisler.tsx';

// 4441: merkezin köprüsüyle (belgePenceresiAc) açılan belge penceresi; Teklifler ve Siparişler'deki pencereyle aynı belge ve PDF.
// eposta verilirse (belge e-postası açık) pencerede E-posta düğmesi: teklif formunda her zaman, Sipariş Emri'nde sipariş verilmişse.
interface Ozellikler {
  istek: BelgePenceresiAcilisi | null;
  kapat: () => void;
  eposta?: ((i: BelgeEpostasiIstegi) => void) | undefined;
}

const siparisSatiri = (a: BelgePenceresiAcilisi): SiparisSatiri | undefined =>
  (a.tur === 'siparis-emri' ? siparisListesi().find((x) => x.talepId === a.talepId && Number(x.supplierId) === a.firmaId) : undefined);

function belgeBul(a: BelgePenceresiAcilisi, logo: string | null, yazar: boolean, kalan: number): { belge: HazirBelge; epostaOlur: boolean } | null {
  if (a.tur === 'teklif-talebi') {
    const r = S.requests[a.talepId];
    const belge = r ? teklifTalepBelgesi(r, String(a.firmaId), logo) : null;
    return belge ? { belge, epostaOlur: true } : null;
  }
  // Sipariş Emri fiyat taşır (3401-1 a): fiyat görmeyende belge yok.
  if (fiyatKilitli()) return null;
  const s = siparisSatiri(a);
  const belge = s ? siparisEmriBelgesi(s, logo, yazar, kalan) : null;
  return belge && s ? { belge, epostaOlur: !s.onaylandi } : null;
}

export function KopruBelgePenceresi({ istek, kapat, eposta }: Ozellikler) {
  const yazar = useYetki().var('satin-alma.yaz');
  const logo = useKurumLogosu(istek !== null);
  // 4763: satırı Logo'da kalan siparişin emri "EKSİK BELGE" basılır.
  const s = istek === null ? undefined : siparisSatiri(istek);
  const kalan = logodaKalanSatir(useSiparisinLogoEksigi('satin-alma-siparisi', s?.logo?.logodanAlindi ? s.siparisId ?? 0 : 0).data?.eksik?.ozet ?? null);
  const bulunan = istek === null ? null : belgeBul(istek, logo.data?.logo ?? null, yazar, kalan);
  const baslik = istek?.tur === 'siparis-emri' ? 'Satınalma Sipariş Emri' : 'Teklif Talep Formu';
  return (
    <BelgePenceresi baslik={baslik} html={bulunan?.belge ?? null} kapat={kapat}
      {...(istek?.tur === 'teklif-talebi' ? { yazdirildi: () => { teklifIstendiIsaretle(istek.talepId, String(istek.firmaId), 'form'); } } : {})}
      {...(eposta && istek && bulunan?.epostaOlur ? { eposta: () => { eposta(istek); kapat(); } } : {})} />
  );
}
