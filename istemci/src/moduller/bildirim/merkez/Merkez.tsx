import { useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import type { Bildirim } from '#paylasilan/sozlesme/bildirim.ts';
import type { BekleyenIs } from '#paylasilan/sozlesme/bildirim-is.ts';
import { Dugme, DurumKutusu, Sayfalama, Secim, Sekmeler, useBildirim } from '../../../ortak/arayuz/index.ts';
import { GecikmePenceresi } from '../GecikmePenceresi.tsx';
import { SecimKutusu } from '../ortak.tsx';
import { Bilgiler, BilgiSatiri } from './Bilgiler.tsx';
import { Isler } from './Isler.tsx';
import { Bos } from './parcalar.tsx';
import {
  secimDurumu, useBekleyenler, useBekleyenSayac, useBilgiler, useBilgileriOku, useGecmis, useIslem, useSecim, useSekmeAdlari,
  type GecikmeKaydi, type SecimKipi,
} from './veri.ts';
import './merkez.css';

type SekmeAdi = 'bekleyen' | 'bilgi' | 'gecmis';
const sekmeMi = (s: string | null): s is SekmeAdi => s === 'bekleyen' || s === 'bilgi' || s === 'gecmis';

const IS_SUZGECLERI: readonly { deger: string; baslik: string; uyar: (i: BekleyenIs) => boolean }[] = [
  { deger: 'okunmamis', baslik: 'Okunmamış', uyar: (i) => i.okunmamis },
  { deger: 'gecikti', baslik: 'Geciken', uyar: (i) => i.bolum === 'gecikti' },
  { deger: 'gorev', baslik: 'Görev', uyar: (i) => i.sinif === 'gorev' && i.bolum !== 'onay' },
  { deger: 'hatirlatma', baslik: 'Hatırlatma', uyar: (i) => i.sinif === 'hatirlatma' },
  { deger: 'onemli', baslik: 'Uyarı ve acil', uyar: (i) => i.onem !== 'bilgi' },
  { deger: 'onay', baslik: 'Okuyup onaylanacak', uyar: (i) => i.onayBekleyen.length > 0 },
];
const BILGI_SUZGECLERI: readonly { deger: string; baslik: string }[] = [
  { deger: 'okunmamis', baslik: 'Okunmamış' }, { deger: 'onemli', baslik: 'Uyarı ve acil' }, { deger: 'duyuru', baslik: 'Duyuru' }, { deger: 'bilgi', baslik: 'Bilgi' },
];
const SUZGECLER: Record<SekmeAdi, readonly { deger: string; baslik: string }[]> = {
  bekleyen: IS_SUZGECLERI.map(({ deger, baslik }) => ({ deger, baslik })), bilgi: BILGI_SUZGECLERI, gecmis: [{ deger: 'arsiv', baslik: 'Arşiv' }],
};

// Eski `?durum=` adresleri yer imlerinde ve gönderilmiş bağlantılarda durur; yeni sekme ve süzgecine gider.
const ESKI_DURUM: Record<string, string> = {
  okunmamis: '?goster=okunmamis', 'onay-bekleyen': '?goster=onay', gorev: '?goster=gorev', hatirlatma: '?goster=hatirlatma', onemli: '?goster=onemli',
  duyuru: '?sekme=bilgi&goster=duyuru', bilgi: '?sekme=bilgi', yapildi: '?sekme=gecmis', arsiv: '?sekme=gecmis&goster=arsiv',
};

const gecmisEtiketi = (b: Bildirim) => (b.sinif === 'bilgi' ? undefined : b.yapildi !== null ? 'Yapıldı' : 'İş bitmedi');

function TopluCubuk({ kip, kapat, hepsi, onayBekleyen, geciken }: {
  kip: SecimKipi; kapat: () => void; hepsi: readonly number[]; onayBekleyen: ReadonlySet<number>; geciken: ReadonlySet<number>;
}) {
  const islem = useIslem();
  const { bildir } = useBildirim();
  // Yenilemede listeden düşen satır seçili sayılmaz.
  const secili = hepsi.filter((i) => kip.secili.has(i));
  const yap = (is: 'okundu' | 'arsivle') => {
    const onayli = is === 'arsivle' ? secili.filter((i) => onayBekleyen.has(i)).length : 0;
    const suren = is === 'arsivle' ? secili.filter((i) => !onayBekleyen.has(i) && geciken.has(i)).length : 0;
    const idler = is === 'okundu' ? secili : secili.filter((i) => !onayBekleyen.has(i) && !geciken.has(i));
    islem.mutate({ idler, islem: is }, {
      onSuccess: () => {
        bildir('tamam', [
          `${String(idler.length)} bildirim ${is === 'okundu' ? 'okundu yapıldı' : 'arşive kaldırıldı'}.`,
          onayli > 0 ? `${String(onayli)} bildirim onay beklediği için kaldırılmadı; önce "Okudum, anladım" de.` : null,
          suren > 0 ? `${String(suren)} bildirim gecikmesi süren işin olduğu için kaldırılmadı.` : null,
        ].filter(Boolean).join(' '));
        kapat();
      },
    });
  };
  return (
    <div className="bm-toplu" role="toolbar" aria-label="Seçili bildirimler">
      <SecimKutusu etiket="Tümünü seç" durum={secimDurumu(kip, hepsi)} degistir={(a) => kip.degistir(hepsi, a)} />
      <span className="bm-toplu-sayi">{secili.length === 0 ? 'Tümünü seç' : `${String(secili.length)} bildirim seçili`}</span>
      <Dugme simge="check" disabled={secili.length === 0} yukleniyor={islem.isPending} onClick={() => yap('okundu')}>Okundu yap</Dugme>
      <Dugme simge="layers" disabled={secili.length === 0 || islem.isPending} onClick={() => yap('arsivle')}>Arşive kaldır</Dugme>
      <Dugme simge="x" onClick={kapat}>Vazgeç</Dugme>
    </div>
  );
}

export function Merkez() {
  const [ara] = useSearchParams();
  const eski = ara.get('durum');
  if (eski !== null) return <Navigate to={{ search: ESKI_DURUM[eski] ?? '' }} replace />;
  return <MerkezEkrani />;
}

function MerkezEkrani() {
  const [ara, araYaz] = useSearchParams();
  const secim = useSecim();
  const [sayfa, sayfaYaz] = useState(1);
  const [gecikme, gecikmeYaz] = useState<GecikmeKaydi | null>(null);
  const istenen = ara.get('sekme');
  const sekme: SekmeAdi = sekmeMi(istenen) ? istenen : 'bekleyen';
  const goster = SUZGECLER[sekme].find((x) => x.deger === ara.get('goster'))?.deger ?? '';
  const arsiv = sekme === 'gecmis' && goster === 'arsiv';
  const sayac = useBekleyenSayac();
  const oku = useBilgileriOku();
  const bekleyen = useBekleyenler();
  const bilgi = useBilgiler(goster, sayfa, sekme === 'bilgi');
  const gecmis = useGecmis(arsiv ? 'arsiv' : 'yapildi', sayfa, sekme === 'gecmis');
  const yeniBilgi = sayac.data?.okunmamisBilgi ?? 0;
  const adlar = useSekmeAdlari(yeniBilgi);
  const git = (s: SekmeAdi, g = '') => {
    secim.kapat();
    sayfaYaz(1);
    araYaz({ ...(s === 'bekleyen' ? {} : { sekme: s }), ...(g === '' ? {} : { goster: g }) }, { replace: true });
  };
  const okunan = sekme === 'bekleyen' ? bekleyen : sekme === 'bilgi' ? bilgi : gecmis;
  const suzgec = IS_SUZGECLERI.find((x) => x.deger === goster);
  const isler = (bekleyen.data?.isler ?? []).filter((i) => sekme !== 'bekleyen' || suzgec === undefined || suzgec.uyar(i));
  const liste = sekme === 'bilgi' ? bilgi.data : gecmis.data;
  const satirlar: readonly Bildirim[] = sekme === 'bekleyen' ? isler.flatMap((i) => i.olaylar) : liste?.satirlar ?? [];
  const kesik = (bekleyen.data?.toplam ?? 0) - (bekleyen.data?.isler.length ?? 0);

  const icerik = () => {
    if (okunan.isError) return <DurumKutusu durum="hata" yenile={() => { void okunan.refetch(); }} />;
    if (okunan.data === undefined) return <DurumKutusu durum="yukleniyor" />;
    if (sekme === 'bekleyen') {
      return (
        <>
          <Isler
            isler={isler} secim={secim.kip} gecikmeAc={gecikmeYaz} bosMetin={goster === '' ? undefined : 'Bu süzgece uyan iş yok.'}
            bos={goster === '' && yeniBilgi > 0 ? <Dugme onClick={() => git('bilgi')}>{`${String(yeniBilgi)} yeni bilgiye bak`}</Dugme> : undefined}
          />
          {kesik > 0 && <p className="bm-not">{`En acil ${String(bekleyen.data?.isler.length ?? 0)} iş gösteriliyor; ${String(kesik)} iş daha var.`}</p>}
        </>
      );
    }
    if (sekme === 'bilgi') return <Bilgiler bilgiler={satirlar} secim={secim.kip} bosMetin={goster === '' ? undefined : 'Bu süzgece uyan bilgi yok.'} />;
    if (satirlar.length === 0) return <Bos metin={arsiv ? 'Arşiv boş.' : 'Yapılmış iş yok.'} />;
    return (
      <section className="bm-bolum" aria-label={arsiv ? 'Arşiv' : 'Yapılanlar'}>
        <ul>{satirlar.map((b) => <BilgiSatiri key={b.id} b={b} secim={secim.kip} arsivle={!arsiv} etiket={gecmisEtiketi(b)} />)}</ul>
      </section>
    );
  };

  return (
    <div className="bm">
      <div className="bm-ust" data-acil={sayac.data?.acil === true ? '' : undefined}>
        <Sekmeler
          etiket="Bildirimlerim" secili={sekme} sec={(s) => git(s)}
          sekmeler={[{ anahtar: 'bekleyen', baslik: adlar.bekleyen, sayi: bekleyen.data?.toplam }, { anahtar: 'bilgi', baslik: adlar.bilgi }, { anahtar: 'gecmis', baslik: 'Geçmiş' }]}
        />
        {!secim.kip.acik && (satirlar.length > 0 || isler.length > 0 || goster !== '' || sekme === 'gecmis') && (
          <div className="bm-arac">
            <Secim etiket="Göster" value={goster} bosSecenek={sekme === 'gecmis' ? 'Yapılanlar' : 'Hepsi'} secenekler={SUZGECLER[sekme]} onChange={(o) => git(sekme, o.target.value)} />
            <span className="bm-bosluk" />
            {sekme === 'bilgi' && yeniBilgi > 0 && <Dugme simge="check" yukleniyor={oku.isPending} onClick={() => oku.mutate()}>Tümünü okundu yap</Dugme>}
            {satirlar.length > 0 && !arsiv && <Dugme simge="list" onClick={secim.ac}>Seç</Dugme>}
          </div>
        )}
      </div>
      {secim.kip.acik && (
        <TopluCubuk
          kip={secim.kip} kapat={secim.kapat} hepsi={satirlar.map((b) => b.id)}
          onayBekleyen={new Set(sekme === 'bekleyen' ? isler.flatMap((i) => i.onayBekleyen) : [])}
          geciken={new Set(sekme === 'bekleyen' ? isler.filter((i) => i.gecikme !== null).flatMap((i) => i.olaylar.map((b) => b.id)) : [])}
        />
      )}
      {icerik()}
      {sekme !== 'bekleyen' && liste !== undefined && (liste.toplam ?? 0) > liste.sayfaBoyu && (
        <Sayfalama sayfa={liste.sayfa} sayfaBoyu={liste.sayfaBoyu} toplam={liste.toplam} satirSayisi={liste.satirlar.length} degistir={(s) => { secim.kapat(); sayfaYaz(s); }} />
      )}
      {gecikme !== null && (
        <GecikmePenceresi kaynak={gecikme.kaynak} kayit={gecikme.kayit} kapat={() => gecikmeYaz(null)} />
      )}
    </div>
  );
}
