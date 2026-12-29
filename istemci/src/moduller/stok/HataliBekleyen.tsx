import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { BekleyenHatali, TeslimBekleyenHatalilarCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { miktarMetni } from './gorunum.ts';
import { adi, GeriCek, useHataliGonderimi } from './HataliParcalar.tsx';
import { TESLIM_KUTUSU } from './is-malzeme-durumu.ts';
import { etiketMetni, hataliNo, hataliSatirlari, teslimBekleyen, type HataliSatiri } from './isim-kurallar.ts';
import { isMetni } from './kontrol-kurallar.ts';
import { hataMetni } from './ortak.tsx';

const BOLUM = 'Hatalı, kalite bekliyor';
const BOS: readonly BekleyenHatali[] = [];

// İşim ekranında bu istasyonda ayrılmış hatalılar (5427): geri verilmez, kaliteye teslim edilir; karar verilene kadar nerede oldukları yazar.
// bekleyen: kaliteye teslim edilecek satır sayısı; okunamadıysa null.
export function useHataliBekleyen(istasyonId: number | null): { bolum: ReactNode; pencere: ReactNode; bekleyen: number | null; acik: boolean; suruyor: boolean; kapat: () => void } {
  const liste = useQuery({
    queryKey: [...TESLIM_KUTUSU, 'bekleyen-hatalilar', istasyonId], enabled: istasyonId !== null, refetchInterval: 60_000, retry: false,
    queryFn: () => api.get<TeslimBekleyenHatalilarCevabi>(`/stok/hatali-parcalar/teslim-bekleyenler?istasyonId=${String(istasyonId)}&hepsi=1`),
  });
  const hatalilar = liste.data?.hataliParcalar ?? BOS;
  const gonderim = useHataliGonderimi(hatalilar);
  const satirlar = hataliSatirlari(hatalilar);
  return {
    pencere: gonderim.pencere, bekleyen: liste.isSuccess ? teslimBekleyen(satirlar) : null, acik: gonderim.acik, suruyor: gonderim.suruyor, kapat: gonderim.kapat,
    bolum: liste.isError ? <DurumKutusu durum="hata" mesaj={`Hatalı parçalar okunamadı. ${hataMetni(liste.error)}`} yenile={() => { void liste.refetch(); }} />
      : satirlar.length === 0 ? null : (
        <div className="tc-isim">
          <section aria-label={BOLUM} className="tc-isim-bolum">
            <h4>{BOLUM} <span className="tc-stok-elimde-sayi">{satirlar.length}</span></h4>
            <ul className="tc-isim-liste" aria-label={BOLUM}>
              {satirlar.map((s) => <Satir key={s.anahtar} s={s} kapali={gonderim.suruyor} teslimEt={() => gonderim.sor(s.hatalilar[0]!, ...s.hatalilar.slice(1))} />)}
            </ul>
          </section>
        </div>
      ),
  };
}

function Satir({ s, kapali, teslimEt }: { s: HataliSatiri; kapali: boolean; teslimEt: () => void }) {
  const h = s.hatalilar[0]!, lotlar = s.hatalilar.map(adi);
  const kisa = lotlar.map(hataliNo).join(', '), etiket = etiketMetni(lotlar);
  const yer = h.karar !== 'red' && (h.yer?.durum === 'kalitede' || h.yer?.durum === 'karantinada') ? h.yer.ad : null;
  const is = isMetni({ urunAd: h.urunAd, emirNo: h.uretimEmri.emirNo });
  const adet = miktarMetni(String(s.adet));
  return (
    <li className="tc-isim-satir" data-ton={s.ton} data-uzun={s.kaliteye || h.yer?.teslim ? '' : undefined}>
      <span className="tc-isim-kac"><b>{adet}</b> <small>adet</small></span>
      <span className="tc-isim-ne">
        <strong>{kisa}</strong>
        <span>OP {h.opNo}{h.adimAd ? ` ${h.adimAd}` : ''}</span>
        <span><b className="tc-isim-hal" data-ton={s.ton}>{s.durum}</b>{yer === null ? null : <> <small>{yer}</small></>}</span>
        {etiket === null ? null : <small>Etiket: {etiket}</small>}
        {is === null ? null : <small>İş: {is}</small>}
      </span>
      {s.kaliteye ? <Dugme tur="birincil" simge="truck" disabled={kapali} aria-label={`Kaliteye teslim et: ${kisa}, ${adet} adet`} onClick={teslimEt}>Kaliteye teslim et</Dugme>
        : h.yer?.teslim ? <GeriCek h={h} teslim={h.yer.teslim} /> : null}
    </li>
  );
}
