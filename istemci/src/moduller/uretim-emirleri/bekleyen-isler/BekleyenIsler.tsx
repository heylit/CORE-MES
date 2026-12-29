import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router-dom';
import type { BekleyenIs, BekleyenIslerCevabi } from '#paylasilan/sozlesme/bekleyen-isler.ts';
import { CokSatir, Dugme, DurumKutusu, KayitHatasi, OnayPenceresi, Rozet, Tablo, useBildirim, Yenile, type RozetTonu, type Sutun } from '../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../ortak/veri/api.ts';
import { useKorumaliKomut } from '../../../ortak/veri/korumali-komut.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import { tarihMetni, zamanMetni } from '../../../ortak/veri/zaman-metni.ts';
import { anahtarlar } from '../anahtarlar.ts';
import type { ListedenGelis } from '../gorunum.ts';
import { adetMetni, hataliAlanaGit, type IsAcmaYuvalari } from '../is-acma/ortak.tsx';
import './bekleyen-isler.css';

const TUR: Readonly<Record<BekleyenIs['tur'], { ad: string; ton: RozetTonu }>> = {
  oneri: { ad: 'Rework önerisi', ton: 'bilgi' }, doldur: { ad: 'Rework adımı boş', ton: 'uyari' }, telafi: { ad: 'Telafi gerekiyor', ton: 'hata' },
};
const isAnahtari = (s: BekleyenIs): string => (s.rework === null ? `t${String(s.emir.id)}` : `r${String(s.rework.hataliKaydiId)}`);

export function useBekleyenIsler() {
  const y = useYetki();
  const gorur = y.herhangi('uretim-emirleri.adim-yaz', 'uretim-emirleri.emir-ac');
  const sorgu = useQuery({ queryKey: anahtarlar.bekleyenIsler, queryFn: () => api.get<BekleyenIslerCevabi>('/adimli-emirler/bekleyen-isler'), enabled: gorur });
  return { gorur, sorgu };
}

function nedenMetni(s: BekleyenIs): string {
  if (s.rework !== null) return s.rework.neden;
  const t = s.telafi;
  return t === null ? '' : [`Hurda ${String(t.hurda)}, red ${String(t.red)}`, t.onceki > 0 && `telafi edilen ${String(t.onceki)}`, t.vazgecilen > 0 && `vazgeçilen ${String(t.vazgecilen)}`].filter(Boolean).join(', ');
}
const yerMetni = (s: BekleyenIs): string => (s.rework === null ? (s.emir.bitti ? 'Emir bitti, sipariş eksik kaldı' : 'Emir sürüyor')
  : [`OP ${String(s.rework.opNo)} ${s.rework.opAd}`, s.rework.oneri?.aciklama].filter(Boolean).join(', öneri: '));
const beklemeMetni = (s: BekleyenIs): string => [s.kisi, zamanMetni(s.bekliyor)].filter(Boolean).join(', ');

function Gerekmiyor({ is, kapat }: { is: BekleyenIs; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const kok = useRef<HTMLDivElement>(null);
  const [neden, nedenYaz] = useState('');
  const [eksik, eksikYaz] = useState(false);
  const komut = useKorumaliKomut<string, unknown>({
    gonder: (n, deneme) => api.post(`/adimli-emirler/${String(is.emir.id)}/telafi-gerekmiyor`, { adet: is.adet, neden: n }, deneme),
    onSuccess: async () => {
      bildir('tamam', `${is.emir.emirNo}: ${adetMetni(is.adet)} için telafi gerekmiyor. Yeni hurda ya da red çıkarsa yeniden listeye gelir.`);
      kapat();
      await istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
    },
    // Eksik bu sırada değişmiş olabilir: pencere kapanınca satır yeni hâliyle durur.
    onError: () => { void istemci.invalidateQueries({ queryKey: anahtarlar.bekleyenIsler }); },
  });
  const gonder = () => {
    if (neden.trim() === '') { eksikYaz(true); hataliAlanaGit(kok.current); return; }
    komut.mutate(neden.trim());
  };
  return (
    <OnayPenceresi acik baslik={`${is.emir.emirNo}: telafi gerekmiyor`} onayMetni="Listeden kaldır" vazgec={kapat} onayla={gonder} yukleniyor={komut.isPending}>
      <div ref={kok} className="tc-emir-yigin">
        <p className="tc-emir-not">Eksik kalan {adetMetni(is.adet)} yeniden üretilmez; hurda ve red kayıtları değişmez.</p>
        <CokSatir etiket="Nedeni" required rows={2} maxLength={500} value={neden} hata={eksik ? 'Nedenini yazın.' : undefined} onChange={(o) => { nedenYaz(o.target.value); eksikYaz(false); }} />
        <KayitHatasi ileti={komut.isError ? hataIletisi(komut.error, 'Kaydedilemedi.') : null} />
      </div>
    </OnayPenceresi>
  );
}

// Planlamanın bekleyen işleri; satırları ve sırasını sunucu verir, kişiye yalnız yapabileceği iş gelir.
export function BekleyenIsler({ yuvalar, telafiAc }: { yuvalar: IsAcmaYuvalari; telafiAc: (emirId: number) => void }) {
  const { search } = useLocation();
  const { sorgu } = useBekleyenIsler();
  const [secili, seciliYaz] = useState<{ is: BekleyenIs; pencere: 'rework' | 'gerekmiyor' } | null>(null);
  const kapat = () => { seciliYaz(null); };
  const islem = (s: BekleyenIs) => {
    if (s.tur === 'telafi') {
      return (
        <span className="tc-emir-bekleyen-islem">
          <Dugme simge="rotate" onClick={() => { telafiAc(s.emir.id); }}>Telafi aç</Dugme>
          <Dugme onClick={() => { seciliYaz({ is: s, pencere: 'gerekmiyor' }); }}>Gerekmiyor</Dugme>
        </span>
      );
    }
    const yuva = s.tur === 'oneri' ? yuvalar.reworkOnayla : yuvalar.reworkDoldur;
    if (yuva === undefined) return <small className="tc-emir-alt-satir">Reçete ve Rota yetkisi gerekir</small>;
    return <Dugme simge={s.tur === 'oneri' ? 'check' : 'wrench'} onClick={() => { seciliYaz({ is: s, pencere: 'rework' }); }}>{s.tur === 'oneri' ? 'İncele ve onayla' : 'Adımı doldur'}</Dugme>;
  };
  const sutunlar: Sutun<BekleyenIs>[] = [
    { anahtar: 'emir', baslik: 'Emir', kirilmaz: true, csv: (s) => s.emir.emirNo, hucre: (s) => (
      <span className="tc-emir-yigin">
        <Link to={`/uretim-emirleri/${String(s.emir.id)}`} state={{ liste: search } satisfies ListedenGelis} className="tc-emir-kod tc-emir-no">{s.emir.emirNo}</Link>
        <small className="tc-emir-alt-satir">{s.emir.parcaAd}</small>
      </span>
    ) },
    { anahtar: 'tur', baslik: 'İş', kartRozet: true, csv: (s) => TUR[s.tur].ad, hucre: (s) => <Rozet ton={TUR[s.tur].ton}>{TUR[s.tur].ad}</Rozet> },
    { anahtar: 'adet', baslik: 'Adet', hizala: 'sag', mono: true, kartta: true, hucre: (s) => s.adet },
    // Bekleyen kişi ve süre ayrı sütun olsaydı satır daha geniş ekranda da karta dönerdi.
    { anahtar: 'neden', baslik: 'Neden', kartta: true, kartTamSatir: true, csv: (s) => [nedenMetni(s), yerMetni(s), beklemeMetni(s)].join('; '), hucre: (s) => (
      <span className="tc-emir-yigin">
        <span>{nedenMetni(s)}</span>
        <small className="tc-emir-alt-satir">{yerMetni(s)}</small>
        <small className="tc-emir-alt-satir">Bekliyor: {beklemeMetni(s)}</small>
        {(s.gecikti || s.musteriTermini !== null) && (
          <span className="tc-emir-bekleyen-rozet">
            {s.gecikti && <Rozet ton="hata">Gecikti</Rozet>}
            {s.musteriTermini !== null && <Rozet ton="uyari" gorunum="cizgi">Müşteri termini {tarihMetni(s.musteriTermini)}</Rozet>}
          </span>
        )}
      </span>
    ) },
    { anahtar: 'islem', baslik: 'İşlem', eylem: true, sabit: 'sag', csv: false, hucre: islem },
  ];
  const isler = sorgu.data?.isler;
  return (
    <>
      <Yenile sorgu={sorgu} ad="Bekleyen işler" />
      {sorgu.isPending && <DurumKutusu durum="yukleniyor" />}
      {sorgu.isError && isler === undefined && <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Bekleyen işler alınamadı.')} yenile={() => { void sorgu.refetch(); }} />}
      {/* `kip` verilmez: sığmayan satır yana kaymak yerine karta döner, düğmesi hep görünür. */}
      {isler !== undefined && <Tablo etiket="Bekleyen işler" sutunlar={sutunlar} satirlar={isler} satirAnahtari={isAnahtari} bosMesaj="Bekleyen rework ya da telafi yok" />}
      {secili?.pencere === 'gerekmiyor' && <Gerekmiyor is={secili.is} kapat={kapat} />}
      {secili?.pencere === 'rework' && secili.is.rework !== null && (secili.is.tur === 'oneri'
        ? yuvalar.reworkOnayla?.({ is: secili.is, kapat })
        : yuvalar.reworkDoldur?.({ emirId: secili.is.rework.hedefEmir.id, isEmriId: secili.is.rework.reworkIsEmriId, kapat }))}
    </>
  );
}
