import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { z } from 'zod';
import type { BildirimListeCevabi, BildirimSayacCevabi } from '#paylasilan/sozlesme/bildirim.ts';
import type { cihazDurumuCevabi } from '#paylasilan/sozlesme/oturum.ts';
import { DurumKutusu, Dugme, Pencere, Sekmeler, Simge } from '../../ortak/arayuz/index.ts';
import type { UstEylem, UstEylemOzellikleri } from '../../ortak/rota/ust-eylemler.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar, CIHAZ_ANAHTARI } from './anahtarlar.ts';
import { CIHAZ_LISTE_BOYU, cihazBildirimi, tarayiciCihazOrtami, yeniBildirimler, type CihazIzni, type CihazOrtami } from './cihaz.ts';
import { GecikmePenceresi } from './GecikmePenceresi.tsx';
import { SAYAC_YOKLAMA_MS, sayacMetni } from './gorunum.ts';
import { Bilgiler } from './merkez/Bilgiler.tsx';
import { Isler } from './merkez/Isler.tsx';
import {
  useBekleyenler, useBekleyenSayac, useBilgiler, useBilgileriOku, useSekmeAdlari, type GecikmeKaydi,
} from './merkez/veri.ts';
import { OrtadakiPencere } from './OrtadakiPencere.tsx';
import './bildirim.css';
import './merkez/merkez.css';

type CekmeceSekmesi = 'bekleyen' | 'bilgi';
// Çekmece kısa bakıştır; gerisi Bildirim Merkezi'ndedir.
const CEKMECE_BILGI = 40;

interface CihazIzinDugmesi { izin: CihazIzni | null; iste: () => void }

function Cekmece({ kapat, cihaz, ilkSekme, gecikmeAc }: { kapat: () => void; cihaz: CihazIzinDugmesi; ilkSekme: CekmeceSekmesi; gecikmeAc: (g: GecikmeKaydi) => void }) {
  const [sekme, sekmeYaz] = useState<CekmeceSekmesi>(ilkSekme);
  const git = useNavigate();
  const oku = useBilgileriOku();
  const sayac = useBekleyenSayac();
  const bekleyen = useBekleyenler();
  const bilgi = useBilgiler('', 1, sekme === 'bilgi');
  const okunan = sekme === 'bekleyen' ? bekleyen : bilgi;
  const yeniBilgi = sayac.data?.okunmamisBilgi ?? 0;
  const adlar = useSekmeAdlari(yeniBilgi);
  // 3456-2 a: telefon bildirimi anahtarı Profilim'dedir. Cihaz izni satırı ortak cihazda (terminal, istasyon) çıkmaz.
  const cihazDurumu = useQuery({ queryKey: CIHAZ_ANAHTARI, queryFn: () => api.get<z.output<typeof cihazDurumuCevabi>>('/oturum/cihaz'), staleTime: 600_000 });
  const kisisel = cihazDurumu.data?.ortak === false;
  return (
    <Pencere
      acik
      kapat={kapat}
      baslik="Bildirimler"
      tur="yan"
      alt={(
        <div className="tc-bildirim-cekmece-alt">
          {sekme === 'bilgi' && yeniBilgi > 0 && <Dugme simge="check" onClick={() => oku.mutate()} yukleniyor={oku.isPending}>Tümünü okundu yap</Dugme>}
          <Dugme simge="list" onClick={() => { kapat(); void git(`/bildirim-merkezi${sekme === 'bilgi' ? '?sekme=bilgi' : ''}`); }}>Hepsini gör</Dugme>
        </div>
      )}
    >
      <div className="bm-cekmece" data-acil={sayac.data?.acil === true ? '' : undefined}>
        {cihaz.izin === 'default' && kisisel && (
          <p className="tc-bildirim-cihaz-satiri">
            <Simge ad="bell" boyut="k" /><span>Bu cihazda bildirim kapalı.</span>
            <Dugme simge="bell" onClick={cihaz.iste}>Bu cihazda bildirimi aç</Dugme>
          </p>
        )}
        <Sekmeler
          etiket="Bildirimler" secili={sekme} sec={sekmeYaz}
          sekmeler={[{ anahtar: 'bekleyen', baslik: adlar.bekleyen, sayi: bekleyen.data?.toplam }, { anahtar: 'bilgi', baslik: adlar.bilgi }]}
        />
        {okunan.isError ? <DurumKutusu durum="hata" yenile={() => { void okunan.refetch(); }} />
          : okunan.data === undefined ? <DurumKutusu durum="yukleniyor" />
          : sekme === 'bilgi' ? <Bilgiler bilgiler={(bilgi.data?.satirlar ?? []).slice(0, CEKMECE_BILGI)} ilk={8} acildi={kapat} />
          : (
            <Isler
              isler={bekleyen.data?.isler ?? []} kisa ilk={5} acildi={kapat} gecikmeAc={gecikmeAc}
              bos={yeniBilgi > 0 ? <Dugme onClick={() => sekmeYaz('bilgi')}>{`${String(yeniBilgi)} yeni bilgiye bak`}</Dugme> : undefined}
            />
          )}
      </div>
    </Pencere>
  );
}
// Okunmamış sayısı değişince okunmamış listesi istenir ve son görülen kimlikten yenileri cihaza düşer. İlk okuma yalnız çizgiyi
// çeker: açılışta eski okunmamışlar cihaza yağmaz. İzin yoksa liste hiç istenmez.
export function useCihazBildirimi(okunmamis: number | undefined, ortam: CihazOrtami, izin: CihazIzni | null): void {
  const sonKimlik = useRef<number | null>(null);
  useEffect(() => {
    if (okunmamis === undefined || izin !== 'granted') return;
    if (okunmamis === 0) {
      sonKimlik.current ??= 0;
      return;
    }
    let iptal = false;
    api.get<BildirimListeCevabi>(`/bildirimler?durum=okunmamis&sayfaBoyu=${String(CIHAZ_LISTE_BOYU)}`).then((l) => {
      if (iptal) return;
      const onceki = sonKimlik.current;
      if (onceki !== null) {
        for (const b of yeniBildirimler(l.satirlar, onceki)) {
          const { baslik, secenek } = cihazBildirimi(b);
          ortam.goster(baslik, secenek).catch(() => undefined);
        }
      }
      sonKimlik.current = Math.max(onceki ?? 0, ...l.satirlar.map((b) => b.id));
    }, () => undefined);
    return () => { iptal = true; };
  }, [okunmamis, ortam, izin]);
}

// 4637 (telefonda tek zil, a): Üretim Terminali telefonda kabuk zilinin yerine işin zilini koyar; sistem bildirimleri
// çekmecesi Daha penceresinden bu olayla açılır (zil gizli olsa da kurulu kalır).
export const BILDIRIM_CEKMECESI_AC = 'tc:bildirim-cekmecesi-ac';

export function ZilDugmesi({ cihaz }: UstEylemOzellikleri & { cihaz?: CihazOrtami }) {
  const [acik, acikYaz] = useState(false);
  const [gecikme, gecikmeYaz] = useState<GecikmeKaydi | null>(null);
  useEffect(() => {
    const ac = () => { acikYaz(true); };
    window.addEventListener(BILDIRIM_CEKMECESI_AC, ac);
    return () => { window.removeEventListener(BILDIRIM_CEKMECESI_AC, ac); };
  }, []);
  const ortam = useMemo(() => cihaz ?? tarayiciCihazOrtami(), [cihaz]);
  const [izin, izinYaz] = useState(() => ortam.izin());
  // Cihaz bildirimi açıkken arka sekmede de yoklanır (tarayıcı arka sekmede zamanlayıcıyı seyreltebilir).
  const sayac = useBekleyenSayac(izin === 'granted');
  // Cihaza düşen her yeni bildirimdir; zildeki sayı iş saydığından okunmamış sayısı yalnız bunun için ayrıca okunur.
  const okunmamis = useQuery({
    queryKey: anahtarlar.sayac,
    queryFn: () => api.get<BildirimSayacCevabi>('/bildirimler/sayac'),
    enabled: izin === 'granted',
    refetchInterval: SAYAC_YOKLAMA_MS,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: true,
    retry: false,
  });
  useCihazBildirimi(okunmamis.data?.okunmamis, ortam, izin);
  const izinIste = () => { ortam.izinIste().then(izinYaz, () => undefined); };
  const is = sayac.data?.bekleyenIs ?? 0;
  const yeni = sayac.data?.okunmamisBilgi ?? 0;
  const acil = sayac.data?.acil === true;
  const etiket = `Bildirimler${is > 0 ? `, senden bekleyen ${String(is)} iş` : ''}${yeni > 0 ? `, ${String(yeni)} yeni bilgi` : ''}`;
  return (
    <>
      <button type="button" className="tc-kabuk-tema tc-bildirim-zil" onClick={() => acikYaz(true)} aria-haspopup="dialog" aria-label={etiket} title={etiket}>
        <Simge ad="bell" />
        {is > 0 ? <span className={`tc-bildirim-sayac${acil ? ' tc-bildirim-sayac-acil' : ''}`} aria-hidden="true">{sayacMetni(is)}</span>
          : yeni > 0 && <span className="bm-zil-nokta" data-acil={acil ? '' : undefined} aria-hidden="true" />}
      </button>
      {acik && (
        <Cekmece
          kapat={() => acikYaz(false)} cihaz={{ izin, iste: izinIste }} ilkSekme={is === 0 && yeni > 0 ? 'bilgi' : 'bekleyen'}
          gecikmeAc={(g) => { acikYaz(false); gecikmeYaz(g); }}
        />
      )}
      {gecikme !== null && (
        <GecikmePenceresi kaynak={gecikme.kaynak} kayit={gecikme.kayit} kapat={() => gecikmeYaz(null)} />
      )}
      <OrtadakiPencere />
    </>
  );
}

// Herkesin üst çubuğunda (222 a): okuma ve işaretleme yalnız oturum ister, sunucu yalnız kişinin kendi satırlarını verir.
export const ustEylemler: readonly UstEylem[] = [{ anahtar: 'bildirimler', sira: 80, islem: 'oturum', seritte: true, dugme: ZilDugmesi }];
