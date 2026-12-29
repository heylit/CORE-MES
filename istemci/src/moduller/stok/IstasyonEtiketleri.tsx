import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { IstasyonEtiketleriCevabi, IstasyonHataliParcasi, IstasyonSepetiSatiri, TeslimBekleyenHatalilarCevabi, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { AcilirBolum, BildirimSaglayici, Dugme, DurumKutusu, Pencere, Rozet, Simge, useBildirim, useYerindeBildirimler, type BildirimTonu, type RozetTonu } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { api } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { useEkranGorunur } from '../../ortak/rota/kalici.tsx';
import { useDogrudanBasim } from '../etiket-merkezi/disari.ts';
import { miktarMetni, zamanMetni } from './gorunum.ts';
import { HataliParcalar, guncelHatali } from './HataliParcalar.tsx';
import { adetSayisi } from './parca-adedi.ts';
import { TESLIM_KUTUSU, useIsMalzemeleri } from './is-malzeme-durumu.ts';
import { buradaUretilen, useIstasyonSepetiSayilari, useIstasyonSepetleri } from './IstasyonSepetleri.tsx';
import { hataMetni } from './ortak.tsx';
import { satirAnahtari } from './sepet-kalitesi.ts';
import { SepetSatiri } from './sepet-satirlari.tsx';
import { EtiketBasilamadiMetni } from './uretim-etiketi.tsx';
import './istasyon-etiketleri.css';

// 4569 a (B): terminalde Çıkan tüpünün altında tek satır "Etiket etiketli/toplam · N basılacak"; dokununca Etiketler penceresi.
// 5429: sayılar yalnız çıkan sepettedir (burada duran parça ve 4570 üretim etiketli payı); giden parça etiketiyle gitmiştir, sayılmaz.
// Basılacak satırlar çıkan sepetin etiketsiz satırlarıdır ve sepetin terminal kartıyla basılır (teslimle etiket ya da teslimsiz üretim
// etiketi). Basılan liste parçası burada duran ya da yolda olan etiketlerdir; alınmış teslimin etiketi ve işi biten hatalı kapalı "Önceki
// etiketler" bölümündedir. Yeniden bas ikisinde de aynı kaydı basar.
export const istasyonEtiketleriAnahtari = (istasyonId: number, uretimEmriId: number) => [...TESLIM_KUTUSU, 'istasyon-etiketleri', istasyonId, uretimEmriId] as const;
const useIstasyonEtiketleri = (istasyonId: number, uretimEmriId: number | null) => useQuery({
  queryKey: istasyonEtiketleriAnahtari(istasyonId, uretimEmriId ?? 0), enabled: uretimEmriId !== null,
  queryFn: () => api.get<IstasyonEtiketleriCevabi>(`/stok/teslim-kutusu/istasyon-etiketleri?istasyonId=${istasyonId}&uretimEmriId=${String(uretimEmriId)}`),
  refetchInterval: 60_000,
  retry: false,
});
// 5349: istasyonda ayrılıp kaliteye teslim edilmemiş hatalılar, hangi işin olursa olsun; iş kapalıyken de okunur.
const useTeslimBekleyenHatalilar = (istasyonId: number | null) => useQuery({
  queryKey: [...TESLIM_KUTUSU, 'teslim-bekleyen-hatalilar', istasyonId],
  queryFn: () => api.get<TeslimBekleyenHatalilarCevabi>(`/stok/hatali-parcalar/teslim-bekleyenler?istasyonId=${String(istasyonId)}`),
  enabled: istasyonId !== null, refetchInterval: 60_000, retry: false,
});
const BAS_ISLEMI = 'etiket-merkezi.bas';
// Pencere ekranı kapladığı için (telefon, tablet) baskı iletileri köşede yüzmez, pencerenin içinde, listelerin üstünde durur.
export const PENCEREDE_BASILAMADI = 'Etiket açıldı, basılamadı; Basılan listesinden Yeniden bas.';
export const YENIDEN_BASILAMADI = 'Etiket basılamadı; yazıcıyı kontrol edip Yeniden bas.';

const binde = (m: string | undefined): number => Math.round(Number(m ?? '0') * 1000);
const etiketsizMi = (x: IstasyonSepetiSatiri): boolean => buradaUretilen(x) && binde(x.miktar) > binde(x.etiketlenen);

// uretildi: burada duran yokken de bu işte parça çıktığı bilinir; gönderilmiştir ya da etiketi vardır (yerinde işlenen, karar bekleyen). null: etiket listesi
// okunmadan bilinmez, "üretim yok" denmez.
interface EtiketSayilari { etiketli: number; toplam: number; uretildi: boolean | null }
// Yenileme düştüyse eski sayı durur ama bugünkü sayılmaz: okunamadi. Hiç okunmamışken yeniden denenirken de öyledir; satır yanıp sönmez.
const dustu = (q: { isError: boolean; data: unknown; errorUpdateCount: number }): boolean => q.isError || (q.data === undefined && q.errorUpdateCount > 0);
function useEtiketOzeti(istasyonId: number, uretimEmriId: number | null, urunKodu: string | null): { okunamadi: boolean; sayilar: EtiketSayilari | null } {
  const s = useIstasyonSepetiSayilari(istasyonId, uretimEmriId, urunKodu);
  const liste = useIstasyonEtiketleri(istasyonId, uretimEmriId);
  const etiketVar = liste.data === undefined ? null : liste.data.etiketler.length > 0;
  const sepet = useIstasyonSepetleri(istasyonId, uretimEmriId), girdiler = useIsMalzemeleri(istasyonId, uretimEmriId);
  return {
    okunamadi: dustu(sepet) || dustu(girdiler),
    sayilar: s === null || s.cikanAdet === null || s.edilenAdet === null || s.etiketliAdet === null ? null : { etiketli: s.etiketliAdet, toplam: s.cikanAdet, uretildi: s.cikanAdet > 0 || s.edilenAdet > 0 ? true : etiketVar },
  };
}

export function EtiketSatiri({ istasyonId, uretimEmriId, urunKodu }: { istasyonId: number; uretimEmriId: number; urunKodu: string | null }) {
  const { okunamadi, sayilar } = useEtiketOzeti(istasyonId, uretimEmriId, urunKodu);
  const basabilir = (useOturum().data?.islemler ?? []).includes(BAS_ISLEMI);
  const liste = useIstasyonEtiketleri(istasyonId, uretimEmriId);
  const [acik, setAcik] = useState(false);
  const pencere = acik ? <EtiketlerYanPenceresi istasyonId={istasyonId} uretimEmriId={uretimEmriId} urunKodu={urunKodu} kapat={() => setAcik(false)} /> : null;
  if (okunamadi) {
    return (
      <>
        <button type="button" className="tc-et-satir" data-durum="okunamadi" onClick={() => setAcik(true)} aria-label="Etiketler: sayı okunamadı">
          <Simge ad="tag" boyut="k" /><span>Etiket</span><span className="tc-et-satir-hal"><small><Simge ad="alert" boyut="k" />Okunamadı</small></span><Simge ad="chev-right" boyut="k" />
        </button>
        {pencere}
      </>
    );
  }
  if (sayilar === null) return <>{null}{pencere}</>;
  const { etiketli, toplam, uretildi } = sayilar;
  const basilacak = Math.max(0, toplam - etiketli);
  const sayi = (n: number) => miktarMetni(String(n));
  // 5346 D5: hatalının etiketi sağlamlarınkinden ayrı sayılır; bekleyen ya da okunamayan hatalı varken satır "Tamam" demez.
  const hatali = liste.data?.hataliParcalar?.filter((h) => h.etiket === 'bekliyor').length ?? 0;
  const hataliOzeti = hatali === 0 ? null : `${sayi(hatali)} hatalı etiketi ${basabilir ? 'basılacak' : 'bekliyor'}`;
  const durum = uretildi === false ? 'bos' : !basabilir ? 'yetkisiz' : basilacak > 0 ? 'bekliyor' : hatali > 0 ? 'hatali' : liste.data === undefined || liste.isError ? 'okunmadi' : toplam === 0 ? 'gitti' : 'tamam';
  const SAGLAM_OZETI = { bos: 'henüz üretim yok', yetkisiz: 'yalnız görüntü', bekliyor: `${sayi(basilacak)} basılacak`, hatali: null, okunmadi: liste.isError ? 'hatalılar okunamadı' : 'okunuyor', gitti: 'sağlam parça yok', tamam: 'hepsi etiketli' };
  const ozet = [SAGLAM_OZETI[durum], hataliOzeti].filter((x) => x !== null).join(', ');
  return (
    <>
      <button type="button" className="tc-et-satir" data-durum={durum} onClick={() => setAcik(true)}
        aria-label={durum === 'gitti' ? `Etiketler: ${ozet}` : `Etiketler: ${sayi(etiketli)} / ${sayi(toplam)} etiketli, ${ozet}`}>
        <Simge ad="tag" boyut="k" />
        <span>Etiket{durum === 'gitti' ? null : <> <b>{sayi(etiketli)}</b>/{sayi(toplam)}</>}</span>
        <span className="tc-et-satir-hal">
          {durum === 'bos' ? (hatali > 0 ? null : <small>üretim yok</small>)
            : durum === 'yetkisiz' ? <small><Simge ad="lock" boyut="k" />yalnız görüntü</small>
            : durum === 'bekliyor' || durum === 'okunmadi' || durum === 'gitti' ? <small>{SAGLAM_OZETI[durum]}</small>
            : durum === 'tamam' ? <small><Simge ad="check" boyut="k" />Tamam</small> : null}
          {hataliOzeti === null ? null : <small data-hatali=""><Simge ad="alert" boyut="k" />{hataliOzeti}</small>}
        </span>
        {durum === 'bos' && hatali === 0 ? null : <Simge ad="chev-right" boyut="k" />}
      </button>
      {pencere}
    </>
  );
}

// 5349: kaliteye teslim edilmemiş hatalı parça işi durdurmaz ama istasyon ekranında durur; iş bitince ya da başka işe geçilince de kaybolmaz.
// Dokununca Etiketler penceresi açılır. İstasyon kişinin kapsamında değilse ya da stok.istek yoksa satır çizilmez.
export function HataliTeslimSatiri({ istasyonKodu, uretimEmriId, urunKodu }: { istasyonKodu: string | null; uretimEmriId: number | null; urunKodu: string | null }) {
  const yetkili = (useOturum().data?.islemler ?? []).includes('stok.istek');
  const kutu = useQuery({ queryKey: TESLIM_KUTUSU, queryFn: () => api.get<TeslimKutusuCevabi>('/stok/teslim-kutusu'), enabled: yetkili && istasyonKodu !== null, refetchInterval: 60_000, retry: false });
  const istasyonId = kutu.data?.istasyonlar.find((i) => i.kod === istasyonKodu)?.id ?? null;
  const hatalilar = useTeslimBekleyenHatalilar(istasyonId).data?.hataliParcalar ?? [];
  const [acik, setAcik] = useState(false);
  if (istasyonId === null) return null;
  const adet = hatalilar.reduce((t, h) => t + h.adet, 0);
  const oncekiler = uretimEmriId !== null && hatalilar.every((h) => h.uretimEmri.id !== uretimEmriId);
  return (
    <>
      {adet === 0 ? null : (
        <button type="button" className="tc-et-teslimsiz" onClick={() => setAcik(true)}>
          <Simge ad="alert" boyut="k" /><span>{oncekiler ? 'Önceki işten ' : ''}{miktarMetni(String(adet))} hatalı, kaliteye teslim edilmedi</span><Simge ad="chev-right" boyut="k" />
        </button>
      )}
      {acik ? <EtiketlerYanPenceresi istasyonId={istasyonId} uretimEmriId={uretimEmriId} urunKodu={urunKodu} kapat={() => setAcik(false)} /> : null}
    </>
  );
}

function EtiketlerYanPenceresi({ kapat, ...o }: { istasyonId: number; uretimEmriId: number | null; urunKodu: string | null; kapat: () => void }) {
  // Terminal başka sayfaya geçince kurulu kalır; haritaya giden bağlantıdan sonra pencere öndeki sayfayı örtmez, dönünce yerindedir.
  const gorunur = useEkranGorunur();
  return (
    <Pencere acik={gorunur} kapat={kapat} baslik="Etiketler" tur="yan">
      <BildirimSaglayici yerinde>
        <EtiketBasilamadiMetni.Provider value={PENCEREDE_BASILAMADI}>
          <EtiketlerPenceresi {...o} />
        </EtiketBasilamadiMetni.Provider>
      </BildirimSaglayici>
    </Pencere>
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
const HAL: Record<NonNullable<IstasyonEtiketleriCevabi['etiketler'][number]['hal']>, { ad: string; ton: RozetTonu }> = {
  'karar-bekliyor': { ad: 'Karar bekliyor', ton: 'uyari' }, kapandi: { ad: 'Kapandı', ton: 'pasif' },
};

// Açık işin hatalıları önce, başka işten kalıp teslim bekleyenler sonra.
const hepsi = (isin: readonly IstasyonHataliParcasi[], bekleyen: readonly IstasyonHataliParcasi[]): IstasyonHataliParcasi[] => [...isin, ...bekleyen.filter((h) => !isin.some((x) => x.id === h.id))];

function EtiketlerPenceresi({ istasyonId, uretimEmriId, urunKodu }: { istasyonId: number; uretimEmriId: number | null; urunKodu: string | null }) {
  const { okunamadi, sayilar } = useEtiketOzeti(istasyonId, uretimEmriId, urunKodu);
  const basabilir = (useOturum().data?.islemler ?? []).includes(BAS_ISLEMI);
  const liste = useIstasyonEtiketleri(istasyonId, uretimEmriId);
  const bekleyen = useTeslimBekleyenHatalilar(istasyonId);
  const istemci = useQueryClient();
  const hatalilar = hepsi(liste.data?.hataliParcalar ?? [], bekleyen.data?.hataliParcalar ?? []);
  const hataliOrtak = { uretimEmriId, basabilir, basildi: () => { void istemci.invalidateQueries({ queryKey: TESLIM_KUTUSU }); } };
  const hataliBolumu = <HataliParcalar {...hataliOrtak} hatalilar={hatalilar.filter((h) => guncelHatali(h, istasyonId))} />;
  const yetkisiz = basabilir ? null : <p className="tc-et-ileti"><Simge ad="lock" boyut="k" />Etiket basma yetkin yok. Listeyi görebilirsin; basmak için vardiya amirine sor.</p>;
  if (uretimEmriId === null) {
    return <div className="tc-et"><PenceredekiIletiler />{yetkisiz}{hataliBolumu}{hatalilar.length === 0 ? <p className="tc-et-bos">Kaliteye teslim edilecek hatalı parça kalmadı.</p> : null}</div>;
  }
  const etiketler = liste.data?.etiketler ?? [];
  const guncel = etiketler.filter((e) => e.durum !== 'teslim'), onceki = etiketler.filter((e) => e.durum === 'teslim');
  const oncekiHatali = hatalilar.filter((h) => !guncelHatali(h, istasyonId));
  return (
    <div className="tc-et">
      <PenceredekiIletiler />
      {okunamadi || sayilar === null ? null : <EtiketOzeti {...sayilar} />}
      {yetkisiz}
      {hataliBolumu}
      <Basilacak istasyonId={istasyonId} uretimEmriId={uretimEmriId} toplam={sayilar?.toplam ?? null} basabilir={basabilir} />
      <section aria-label="Basılan">
        <h3><Simge ad="check" boyut="k" />Basılan {liste.data ? <Rozet ton={guncel.length > 0 ? 'tamam' : 'pasif'}>{guncel.length}</Rozet> : null}</h3>
        {liste.isPending ? <DurumKutusu durum="yukleniyor" />
          : liste.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(liste.error)} yenile={() => { void liste.refetch(); }} />
          : guncel.length === 0 ? <p className="tc-et-bos">{onceki.length === 0 ? 'Henüz etiket basılmadı.' : 'Burada ya da yolda etiketli parça yok.'}</p>
          : <EtiketListesi etiketler={guncel} basabilir={basabilir} />}
      </section>
      {onceki.length + oncekiHatali.length === 0 ? null : (
        <AcilirBolum baslik="Önceki etiketler" sayi={onceki.length + oncekiHatali.length} simge="clock" className="tc-et-onceki">
          {onceki.length === 0 ? null : <EtiketListesi etiketler={onceki} basabilir={basabilir} />}
          <HataliParcalar {...hataliOrtak} hatalilar={oncekiHatali} onceki />
        </AcilirBolum>
      )}
    </div>
  );
}

function EtiketListesi({ etiketler, basabilir }: { etiketler: IstasyonEtiketleriCevabi['etiketler']; basabilir: boolean }) {
  return <ul className="tc-et-liste">{etiketler.map((e) => <BasilanEtiket key={`${e.tur}-${e.id}`} e={e} basabilir={basabilir} />)}</ul>;
}

function EtiketOzeti({ etiketli, toplam, uretildi }: EtiketSayilari) {
  const etiketsiz = Math.max(0, toplam - etiketli);
  return (
    <p className="tc-et-ozet">
      {toplam === 0 ? uretildi === false ? 'Bu işte henüz üretim yok; etiket üretimden sonra basılır.' : 'Burada etiketlenecek sağlam parça yok.'
        : <>Burada <b>{miktarMetni(String(etiketli))}</b> / {miktarMetni(String(toplam))} adet etiketli · {etiketsiz > 0 ? <><b data-bekliyor="">{miktarMetni(String(etiketsiz))}</b> adet etiketsiz</> : 'hepsi etiketli'}</>}
    </p>
  );
}

function Basilacak({ istasyonId, uretimEmriId, toplam, basabilir }: { istasyonId: number; uretimEmriId: number; toplam: number | null; basabilir: boolean }) {
  const sepet = useIstasyonSepetleri(istasyonId, uretimEmriId);
  const basilacak = (sepet.data?.cikan ?? []).filter(etiketsizMi);
  return (
    <section aria-label="Basılacak">
      <h3><Simge ad="tag" boyut="k" />Basılacak {sepet.isError ? null : <Rozet ton={basilacak.length > 0 ? 'uyari' : 'pasif'}>{basilacak.length}</Rozet>}</h3>
      {sepet.isPending ? <DurumKutusu durum="yukleniyor" />
        : sepet.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(sepet.error)} yenile={() => { void sepet.refetch(); }} />
        : basilacak.length === 0 ? <p className="tc-et-bos">{toplam === 0 ? 'Basılacak etiket yok.' : 'Bekleyen etiket yok; buradaki parçaların hepsi etiketli.'}</p>
        : <ul className="tc-et-sepet">{basilacak.map((x) => <SepetSatiri key={satirAnahtari(x)} istasyonId={istasyonId} x={x} emirler={[]} emirli kilitli={!basabilir} sade yalnizEtiket />)}</ul>}
    </section>
  );
}

function BasilanEtiket({ e, basabilir }: { e: IstasyonEtiketleriCevabi['etiketler'][number]; basabilir: boolean }) {
  const { bildir } = useBildirim();
  const basim = useDogrudanBasim(e.tur, { sessiz: true });
  const d = e.hal === undefined ? DURUM[e.durum] : HAL[e.hal];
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
