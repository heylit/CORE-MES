import { Link } from 'react-router-dom';
import type { AcikSiparisSatiri } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, Rozet } from '../../ortak/arayuz/index.ts';
import type { Satir } from './MalKabul.tsx';
import { useIslem } from './ortak.tsx';

export const SiparisTuru = ({ tur }: { tur: 'malzeme' | 'fason' | 'hizmet' }) => (
  tur === 'malzeme' ? <Rozet ton="pasif">Malzeme</Rozet> : tur === 'fason' ? <Rozet ton="bilgi">Fason hizmet</Rozet> : <Rozet ton="pasif">Hizmet</Rozet>);
// İşe ve işlenen parçaya bağlı olmayan hizmet (kalibrasyon gibi) fason değildir.
export const siparisTuru = (x: Pick<AcikSiparisSatiri, 'malzemeTur' | 'isEmriId' | 'uygulananMalzeme'>): 'malzeme' | 'fason' | 'hizmet' =>
  (x.malzemeTur !== 'hizmet' ? 'malzeme' : x.isEmriId != null || x.uygulananMalzeme ? 'fason' : 'hizmet');
export const kalemTuru = (s: Satir): 'malzeme' | 'fason' | 'hizmet' => (s.hizmetKarti === '' ? 'malzeme' : s.siparisFasonIsi || s.fasonIsEmriId || s.islenen ? 'fason' : 'hizmet');

export const GONDERILMEDI = 'Bu iş için fasona parça gönderilmedi; dönecek parça görünmüyor.';
type Uyari = 'gonderilmedi' | 'iptal';
// Kutudan siparişin kendi işi seçildiyse parça gitmiştir (liste yalnız gönderilmiş işleri verir).
export function isUyarilari(s: Satir, x: AcikSiparisSatiri | undefined): Uyari[] {
  if (x === undefined || s.hizmetKarti === '') return [];
  return [
    ...(s.donus === 'fason' && x.fasonIsi != null && x.fasonIsi.gonderilen === 0 && s.fasonIsEmriId !== String(x.isEmriId) ? ['gonderilmedi' as const] : []),
    ...(x.emirIptal === true ? ['iptal' as const] : []),
  ];
}
// Onay o siparişin o uyarılarınadır: sipariş ya da uyarı değişince yeniden sorulur.
const onayAnahtari = (s: Satir, uyarilar: readonly Uyari[]): string => [s.siparisSatirId, ...uyarilar].join(':');
export const isOnaysiz = (s: Satir, x: AcikSiparisSatiri | undefined): boolean => {
  const u = isUyarilari(s, x);
  return s.donus === 'fason' && u.length > 0 && s.isOnayi !== onayAnahtari(s, u);
};

export function SiparisFasonIsi({ s, x, degistir }: { s: Satir; x: AcikSiparisSatiri | undefined; degistir: (d: Partial<Satir>) => void }) {
  const satinAlma = useIslem('satin-alma.oku');
  const is = s.hizmetKarti === '' ? null : x?.fasonIsi ?? null;
  const uyarilar = isUyarilari(s, x);
  const onaysiz = isOnaysiz(s, x);
  const siparisNo = x === undefined ? '' : x.siparisNo || x.talepNo;
  return (
    <>
      {is && (
        <p className="tc-stok-tam tc-stok-bilgi" data-siparis-isi=""><span>Fason işi: <strong>{is.emirNo}</strong> · OP {is.opNo}{is.adim ? ` ${is.adim}` : ''} · giden {is.gonderilen - is.cikacak}, dönen {is.donen}
          {is.hurda > 0 && `, hurda ${String(is.hurda)}`}, firmada kalan <strong>{is.firmada}</strong>{is.cikacak > 0 && `; depodan çıkmayı bekleyen ${String(is.cikacak)}`}</span></p>
      )}
      {uyarilar.length > 0 && (
        <div className="tc-stok-tam tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">
          <span>{[...(uyarilar.includes('gonderilmedi') ? [GONDERILMEDI] : []), ...(uyarilar.includes('iptal') ? [`${x?.emirNo ?? 'Siparişin'} emri iptal edildi.`] : [])].join(' ')}
            {s.donus === 'fason' && (onaysiz ? ' Parça yine de geldiyse onaylayın.' : ' Uyarı onaylandı.')}</span>
          {uyarilar.includes('iptal') && satinAlma && siparisNo !== '' && (
            <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={`/satin-alma/siparisler?ara=${encodeURIComponent(siparisNo)}`} target="_blank" rel="noopener noreferrer">Siparişi aç</Link>
          )}
          {s.donus === 'fason' && (onaysiz
            ? <Dugme tur="ikincil" onClick={() => degistir({ isOnayi: onayAnahtari(s, uyarilar) })}>Yine de kabul et</Dugme>
            : <Dugme tur="ikincil" onClick={() => degistir({ isOnayi: '' })}>Onayı kaldır</Dugme>)}
        </div>
      )}
    </>
  );
}
