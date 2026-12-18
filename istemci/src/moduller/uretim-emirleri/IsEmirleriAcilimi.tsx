import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AdimliEmirCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { IS_EMRI_DURUMU, isEmriNumarasi } from '#paylasilan/sozlesme/emir-durumu.ts';
import { DurumKutusu, Dugme, Rozet, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { IsEmriDuzenle } from './IsEmriDuzenle.tsx';
import { EmirDuzenle } from './EmirDuzenle.tsx';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import './is-emirleri-acilimi.css';

type IsEmri = AdimliEmirCevabi['emir']['isEmirleri'][number];

// 4549: liste satırı açılınca emrin iş emirleri; numara SmartES'e gidenle aynıdır. Veri satır açılınca okunur (liste hızlı kalır).
export function IsEmirleriAcilimi({ emirId, emirNo }: { emirId: number; emirNo: string }) {
  const islemler = (useOturum().data?.islemler ?? []) as readonly string[];
  const duzenler = islemler.includes('uretim-emirleri.duzenle');
  const adimYazar = islemler.includes('uretim-emirleri.adim-yaz');
  const [acik, setAcik] = useState<number | null>(null);
  const [emirAcik, setEmirAcik] = useState(false);
  const d = useQuery({ queryKey: anahtarlar.adimli(emirId), queryFn: () => api.get<AdimliEmirCevabi>(`/adimli-emirler/${String(emirId)}`) });
  if (d.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (d.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(d.error, 'İş emirleri alınamadı.')} />;
  // SmartES'ten açılan emrin içeriğini yalnız senkron değiştirir; sunucu da reddeder (409).
  const kilitli = d.data.emir.smartesKaynakli === true;
  const sutunlar: Sutun<IsEmri>[] = [
    { anahtar: 'no', baslik: 'İş emri no', mono: true, kirilmaz: true, hucre: (i) => isEmriNumarasi(emirNo, i.opNo) },
    { anahtar: 'op', baslik: 'Op', mono: true, hizala: 'sag', kartta: true, hucre: (i) => i.opNo },
    { anahtar: 'operasyon', baslik: 'Operasyon', kartta: true, hucre: (i) => `${i.tip.kod} ${i.ad}` },
    // 4607 a: SmartES emrinde adımın sayımı SmartES'ten mi CORE terminalinden mi gelir; dar ekranda ilk görünenler arasında kalsın diye Op'un yanında.
    ...(kilitli ? [{ anahtar: 'sayim', baslik: 'Sayım', kartta: true, hucre: (i: IsEmri) => (i.smartesBagli === true
      ? <span title="Sayım SmartES'ten gelir"><Rozet ton="bilgi" gorunum="cizgi">SmartES</Rozet></span>
      : <span title="Sayım CORE terminalinden girilir"><Rozet ton="tamam" gorunum="cizgi">CORE</Rozet></span>) }] : []),
    { anahtar: 'kaynak', baslik: 'Makine / kişi', kartta: true, hucre: (i) => (i.kaynak === null ? null : (
      <span className="tc-ie-kaynaklar">
        <span>{i.kaynak.ad}</span>
        {i.adaylar.length > 0 && <Rozet ton="bilgi">+{i.adaylar.length}</Rozet>}
        {duzenler && !kilitli && (i.durum === 'bekliyor' || i.durum === 'calisiyor') && i.fason === null && (
          <Dugme simge="edit" className="tc-ie-kaynak-dugme" onClick={() => { setAcik(i.id); }}
            aria-label={`${isEmriNumarasi(emirNo, i.opNo)} düzenle`} title="İş emrini düzenle" />
        )}
      </span>
    )) },
    { anahtar: 'istasyon', baslik: 'İstasyon', kartta: true, hucre: (i) => i.istasyon?.ad ?? null },
    { anahtar: 'durum', baslik: 'Durum', hucre: (i) => <Rozet ton={IS_EMRI_DURUMU[i.durum].ton}>{IS_EMRI_DURUMU[i.durum].etiket}</Rozet> },
  ];
  const secili = d.data.emir.isEmirleri.find((i) => i.id === acik);
  const emirDuzenlenir = duzenler && !kilitli && ['taslak', 'planli', 'basladi'].includes(d.data.emir.durum) && !d.data.emir.arsiv;
  return (
    <div className="tc-ie-acilim">
      {emirDuzenlenir && (
        <div className="tc-ie-acilim-ust">
          <Dugme simge="edit" onClick={() => { setEmirAcik(true); }}>Emri düzenle</Dugme>
        </div>
      )}
      <Tablo etiket={`${emirNo} iş emirleri`} kip="kayit" sutunlar={sutunlar} satirlar={d.data.emir.isEmirleri} satirAnahtari={(i) => i.id}
        bosMesaj="Bu emrin iş emri yok." />
      {secili !== undefined && (
        <IsEmriDuzenle emir={d.data.emir} isEmri={secili} emirNo={emirNo} bolum={adimYazar ? 'hepsi' : 'makineler'} kapat={() => { setAcik(null); }} />
      )}
      {emirAcik && <EmirDuzenle emir={d.data.emir} kapat={() => { setEmirAcik(false); }} />}
    </div>
  );
}
