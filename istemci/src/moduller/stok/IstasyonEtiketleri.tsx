import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { IstasyonEtiketleriCevabi, IstasyonSepetiSatiri } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici, Dugme, DurumKutusu, Pencere, Rozet, Simge, useBildirim, useYerindeBildirimler, type BildirimTonu, type RozetTonu } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { api } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { useDogrudanBasim } from '../etiket-merkezi/disari.ts';
import { miktarMetni, zamanMetni } from './gorunum.ts';
import { HataliParcalar } from './HataliParcalar.tsx';
import { adetSayisi } from './parca-adedi.ts';
import { TESLIM_KUTUSU } from './is-malzeme-durumu.ts';
import { buradaUretilen, useIstasyonSepetiSayilari, useIstasyonSepetleri } from './IstasyonSepetleri.tsx';
import { hataMetni } from './ortak.tsx';
import { satirAnahtari } from './sepet-kalitesi.ts';
import { SepetSatiri } from './sepet-satirlari.tsx';
import { EtiketBasilamadiMetni } from './uretim-etiketi.tsx';
import './istasyon-etiketleri.css';

// 4569 a (B): terminalde Çıkan tüpünün altında tek satır "Etiket etiketli/toplam · N basılacak"; dokununca Etiketler penceresi.
// Toplam, emrin bu istasyondan teslim edilen adedi ile çıkan sepetteki adettir; etiketli, teslim edilen (teslim etiketiyle gitmiştir) ile
// sepetin 4570 üretim etiketli payıdır. Basılacak satırlar çıkan sepetin etiketsiz satırlarıdır ve sepetin terminal kartıyla basılır
// (teslimle etiket ya da teslimsiz üretim etiketi); Basılan liste bu emrin bu istasyondan etiketleridir, Yeniden bas aynı kaydı basar.
export const istasyonEtiketleriAnahtari = (istasyonId: number, uretimEmriId: number) => [...TESLIM_KUTUSU, 'istasyon-etiketleri', istasyonId, uretimEmriId] as const;
const useIstasyonEtiketleri = (istasyonId: number, uretimEmriId: number) => useQuery({
  queryKey: istasyonEtiketleriAnahtari(istasyonId, uretimEmriId),
  queryFn: () => api.get<IstasyonEtiketleriCevabi>(`/stok/teslim-kutusu/istasyon-etiketleri?istasyonId=${istasyonId}&uretimEmriId=${uretimEmriId}`),
  refetchInterval: 60_000,
  retry: false,
});
const BAS_ISLEMI = 'etiket-merkezi.bas';
// Pencere ekranı kapladığı için (telefon, tablet) baskı iletileri köşede yüzmez, pencerenin içinde, listelerin üstünde durur.
export const PENCEREDE_BASILAMADI = 'Etiket açıldı, basılamadı; Basılan listesinden Yeniden bas.';
export const YENIDEN_BASILAMADI = 'Etiket basılamadı; yazıcıyı kontrol edip Yeniden bas.';

const binde = (m: string | undefined): number => Math.round(Number(m ?? '0') * 1000);
const etiketsizMi = (x: IstasyonSepetiSatiri): boolean => buradaUretilen(x) && binde(x.miktar) > binde(x.etiketlenen);

export function EtiketSatiri({ istasyonId, uretimEmriId, urunKodu }: { istasyonId: number; uretimEmriId: number; urunKodu: string | null }) {
  const s = useIstasyonSepetiSayilari(istasyonId, uretimEmriId, urunKodu);
  const basabilir = (useOturum().data?.islemler ?? []).includes(BAS_ISLEMI);
  const liste = useIstasyonEtiketleri(istasyonId, uretimEmriId);
  const [acik, setAcik] = useState(false);
  if (s === null || s.cikanAdet === null || s.edilenAdet === null || s.etiketliAdet === null) return null;
  const toplam = s.edilenAdet + s.cikanAdet;
  const etiketli = s.edilenAdet + s.etiketliAdet;
  const basilacak = Math.max(0, toplam - etiketli);
  const sayi = (n: number) => miktarMetni(String(n));
  // 5346 D5: hatalının etiketi sağlamlarınkinden ayrı sayılır; bekleyen ya da okunamayan hatalı varken satır "Tamam" demez.
  const hatali = liste.data?.hataliParcalar?.filter((h) => h.etiket === 'bekliyor').length ?? 0;
  const hataliOzeti = hatali === 0 ? null : `${sayi(hatali)} hatalı etiketi ${basabilir ? 'basılacak' : 'bekliyor'}`;
  const durum = toplam === 0 ? 'bos' : !basabilir ? 'yetkisiz' : basilacak > 0 ? 'bekliyor' : hatali > 0 ? 'hatali' : liste.data === undefined ? 'okunmadi' : 'tamam';
  const SAGLAM_OZETI = { bos: 'henüz üretim yok', yetkisiz: 'yalnız görüntü', bekliyor: `${sayi(basilacak)} basılacak`, hatali: null, okunmadi: liste.isError ? 'hatalılar okunamadı' : 'okunuyor', tamam: 'hepsi etiketli' };
  const ozet = [SAGLAM_OZETI[durum], hataliOzeti].filter((x) => x !== null).join(', ');
  return (
    <>
      <button type="button" className="tc-et-satir" data-durum={durum} onClick={() => setAcik(true)}
        aria-label={`Etiketler: ${sayi(etiketli)} / ${sayi(toplam)} etiketli, ${ozet}`}>
        <Simge ad="tag" boyut="k" />
        <span>Etiket <b>{sayi(etiketli)}</b>/{sayi(toplam)}</span>
        <span className="tc-et-satir-hal">
          {durum === 'bos' ? (hatali > 0 ? null : <small>üretim yok</small>)
            : durum === 'yetkisiz' ? <small><Simge ad="lock" boyut="k" />yalnız görüntü</small>
            : durum === 'bekliyor' || durum === 'okunmadi' ? <small>{SAGLAM_OZETI[durum]}</small>
            : durum === 'tamam' ? <small><Simge ad="check" boyut="k" />Tamam</small> : null}
          {hataliOzeti === null ? null : <small data-hatali=""><Simge ad="alert" boyut="k" />{hataliOzeti}</small>}
        </span>
        {durum === 'bos' && hatali === 0 ? null : <Simge ad="chev-right" boyut="k" />}
      </button>
      {acik ? (
        <Pencere acik kapat={() => setAcik(false)} baslik="Etiketler" tur="yan">
          <BildirimSaglayici yerinde>
            <EtiketBasilamadiMetni.Provider value={PENCEREDE_BASILAMADI}>
              <EtiketlerPenceresi istasyonId={istasyonId} uretimEmriId={uretimEmriId} etiketli={etiketli} toplam={toplam} basabilir={basabilir} />
            </EtiketBasilamadiMetni.Provider>
          </BildirimSaglayici>
        </Pencere>
      ) : null}
    </>
  );
}

const ILETI_SIMGESI: Record<BildirimTonu, SimgeAdi> = { tamam: 'check', bilgi: 'bell', uyari: 'alert', hata: 'alert' };

function PenceredekiIletiler() {
  const { kayitlar, kaldir } = useYerindeBildirimler();
  if (kayitlar.length === 0) return null;
  return (
    <ul className="tc-et-iletiler" aria-label="Baskı iletileri">
      {kayitlar.map((k) => (
        <li key={k.no} className="tc-et-bildirim" data-ton={k.ton} role={k.ton === 'hata' || k.ton === 'uyari' ? 'alert' : 'status'}>
          <Simge ad={ILETI_SIMGESI[k.ton]} boyut="k" />
          <span>{k.mesaj}</span>
          <button type="button" onClick={() => kaldir(k.no)} aria-label="İletiyi kapat"><Simge ad="x" boyut="k" /></button>
        </li>
      ))}
    </ul>
  );
}

const DURUM: Record<IstasyonEtiketleriCevabi['etiketler'][number]['durum'], { ad: string; ton: RozetTonu }> = {
  sepette: { ad: 'Sepette', ton: 'pasif' }, yolda: { ad: 'Yolda', ton: 'bilgi' }, teslim: { ad: 'Teslim edildi', ton: 'tamam' },
};

function EtiketlerPenceresi({ istasyonId, uretimEmriId, etiketli, toplam, basabilir }: { istasyonId: number; uretimEmriId: number; etiketli: number; toplam: number; basabilir: boolean }) {
  const sepet = useIstasyonSepetleri(istasyonId, uretimEmriId);
  const liste = useIstasyonEtiketleri(istasyonId, uretimEmriId);
  const istemci = useQueryClient();
  const etiketsiz = Math.max(0, toplam - etiketli);
  const basilacak = (sepet.data?.cikan ?? []).filter(etiketsizMi);
  return (
    <div className="tc-et">
      <PenceredekiIletiler />
      <p className="tc-et-ozet">
        {toplam === 0 ? 'Bu işte henüz üretim yok; etiket üretimden sonra basılır.'
          : <><b>{miktarMetni(String(etiketli))}</b> / {miktarMetni(String(toplam))} adet etiketli · {etiketsiz > 0 ? <><b data-bekliyor="">{miktarMetni(String(etiketsiz))}</b> adet etiketsiz</> : 'hepsi etiketli'}</>}
      </p>
      {basabilir ? null : <p className="tc-et-ileti"><Simge ad="lock" boyut="k" />Etiket basma yetkin yok. Listeyi görebilirsin; basmak için vardiya amirine sor.</p>}
      <HataliParcalar hatalilar={liste.data?.hataliParcalar ?? []} basabilir={basabilir} basildi={() => { void istemci.invalidateQueries({ queryKey: istasyonEtiketleriAnahtari(istasyonId, uretimEmriId) }); }} />
      <section aria-label="Basılacak">
        <h3><Simge ad="tag" boyut="k" />Basılacak <Rozet ton={basilacak.length > 0 ? 'uyari' : 'pasif'}>{basilacak.length}</Rozet></h3>
        {sepet.isPending ? <DurumKutusu durum="yukleniyor" />
          : sepet.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(sepet.error)} yenile={() => { void sepet.refetch(); }} />
          : basilacak.length === 0 ? <p className="tc-et-bos">{toplam === 0 ? 'Basılacak etiket yok.' : 'Bekleyen etiket yok; buradaki parçaların hepsi etiketli.'}</p>
          : <ul className="tc-et-sepet">{basilacak.map((x) => <SepetSatiri key={satirAnahtari(x)} istasyonId={istasyonId} x={x} emirler={[]} emirli kilitli={!basabilir} sade />)}</ul>}
      </section>
      <section aria-label="Basılan">
        <h3><Simge ad="check" boyut="k" />Basılan {liste.data ? <Rozet ton="tamam">{liste.data.etiketler.length}</Rozet> : null}</h3>
        {liste.isPending ? <DurumKutusu durum="yukleniyor" />
          : liste.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(liste.error)} yenile={() => { void liste.refetch(); }} />
          : liste.data.etiketler.length === 0 ? <p className="tc-et-bos">Henüz etiket basılmadı.</p>
          : <ul className="tc-et-liste">{liste.data.etiketler.map((e) => <BasilanEtiket key={`${e.tur}-${e.id}`} e={e} basabilir={basabilir} />)}</ul>}
      </section>
    </div>
  );
}

function BasilanEtiket({ e, basabilir }: { e: IstasyonEtiketleriCevabi['etiketler'][number]; basabilir: boolean }) {
  const { bildir } = useBildirim();
  const basim = useDogrudanBasim(e.tur, { sessiz: true });
  const d = DURUM[e.durum];
  const yenidenBas = () => {
    if (basim.yazici === null) { bildir('uyari', `${e.no}: bu cihazda yazıcı seçili değil.`); return; }
    basim.bas([e.id], (gitti) => bildir(gitti ? 'tamam' : 'hata', gitti ? `Etiket yeniden basıldı · ${e.no}` : `${e.no}: ${YENIDEN_BASILAMADI}`));
  };
  return (
    <li>
      <span className="tc-et-ana">
        <b className="tc-et-kod">{e.no}</b>
        <small>{adetSayisi(e.miktar, e)} adet{e.hedef ? ` · ${e.hedef}` : ''} · {zamanMetni(e.zaman)}{e.kisiAd ? ` · ${e.kisiAd}` : ''}</small>
      </span>
      <span className="tc-et-eylem">
        <Rozet ton={d.ton}>{d.ad}</Rozet>
        {basabilir ? <Dugme simge="printer" yukleniyor={basim.basiyor} onClick={yenidenBas}>Yeniden bas</Dugme> : null}
      </span>
    </li>
  );
}
