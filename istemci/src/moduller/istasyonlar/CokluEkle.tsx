import { useState } from 'react';
import type { KapasiteKaynagi, SurumluIstasyon } from '#paylasilan/sozlesme/istasyonlar.ts';
import { Girdi, Secim } from '../../ortak/arayuz/index.ts';
import { AranabilirSecim } from './AranabilirSecim.tsx';
import { CokluEklePenceresi } from './CokluEklePenceresi.tsx';
import { KAPASITE_KAYNAGI_SECENEKLERI } from './etiketler.ts';
import { istasyonSecenekleri } from './tesis.ts';
import { merkezBasligi } from './tesisSatirlari.ts';
import type { TesisVerisi } from './tesisVerisi.ts';
import { ilkMerkez, YeniIstasyonSecimi } from './YeniIstasyonSecimi.tsx';

interface Ortak { v: TesisVerisi; mesgul: boolean; ret: string | null; kapat: () => void }

export function IstasyonCokluEkle({ v, ilk, mesgul, ret, kaydet, kapat }: Ortak & {
  ilk: number | null; kaydet: (govde: { kayitlar: { kod: string; ad: string }[]; isMerkeziId: number; kapasiteKaynagi: KapasiteKaynagi }) => void;
}) {
  const aktifler = v.merkezler.filter((m) => m.aktif);
  const [secili, sec] = useState<number | null>(ilk ?? aktifler[0]?.id ?? null);
  const merkez = aktifler.find((m) => m.id === secili);
  const [kapasite, kapasiteYaz] = useState<KapasiteKaynagi | ''>('makine');
  return (
    <CokluEklePenceresi baslik="Çoklu istasyon ekle" kodOnerisi={merkez ? `${merkez.kod}-01` : ''} adOnerisi={merkez ? `${merkez.ad} hücresi` : ''}
      kullanilan={new Set(v.istasyonlar.map((i) => i.kod.toUpperCase()))} hazir={merkez !== undefined && kapasite !== ''} mesgul={mesgul} ret={ret} kapat={kapat}
      kaydet={(kayitlar) => { if (merkez && kapasite !== '') kaydet({ kayitlar, isMerkeziId: merkez.id, kapasiteKaynagi: kapasite }); }}>
      <Secim etiket="İş merkezi" required bosSecenek={aktifler.length === 0 ? 'Önce iş merkezi ekleyin' : 'Seçiniz'} secenekler={aktifler.map((m) => ({ deger: String(m.id), baslik: merkezBasligi(m) }))}
        value={merkez ? String(merkez.id) : ''} onChange={(o) => { sec(o.target.value === '' ? null : Number(o.target.value)); }} />
      <Secim etiket="Kapasite kaynağı" required bosSecenek="Seçiniz" secenekler={KAPASITE_KAYNAGI_SECENEKLERI} value={kapasite}
        onChange={(o) => kapasiteYaz(o.target.value as KapasiteKaynagi | '')} />
    </CokluEklePenceresi>
  );
}

export function MakineCokluEkle({ v, istasyon, mesgul, ret, kaydet, kapat }: Ortak & {
  istasyon: SurumluIstasyon | undefined;
  kaydet: (govde: { kayitlar: { kod: string; ad: string }[]; tur: string | null; istasyonId: number | null; yeniIstasyonIsMerkeziId?: number }) => void;
}) {
  const [tur, turYaz] = useState('');
  const [hedef, hedefYaz] = useState(istasyon?.aktif ? String(istasyon.id) : '');
  // Her makine kendi istasyonuyla açılır (2902 madde 6); işaret kalkarsa hepsi seçilen istasyona ya da istasyonsuz eklenir.
  const [yeni, yeniYaz] = useState(!istasyon?.aktif);
  const [merkez, merkezYaz] = useState(() => ilkMerkez(v));
  const [eksik, eksikYaz] = useState(false);
  const gonder = (kayitlar: { kod: string; ad: string }[]) => {
    const ortak = { kayitlar, tur: tur.trim() || null };
    if (!yeni) { kaydet({ ...ortak, istasyonId: hedef === '' ? null : Number(hedef) }); return; }
    if (merkez === '') { eksikYaz(true); return; }
    kaydet({ ...ortak, istasyonId: null, yeniIstasyonIsMerkeziId: Number(merkez) });
  };
  return (
    <CokluEklePenceresi baslik="Çoklu makine ekle" kodOnerisi={istasyon ? `${istasyon.kod}-M01` : 'CNC-01'} adOnerisi="CNC tezgah"
      kullanilan={new Set(v.makineler.map((x) => x.kod.toUpperCase()))} hazir mesgul={mesgul} ret={ret}
      kaydet={gonder} kapat={kapat}>
      <Girdi etiket="Tür" value={tur} onChange={(o) => turYaz(o.target.value)} placeholder="CNC torna, dik işleme…" autoComplete="off" />
      <YeniIstasyonSecimi v={v} acik={yeni} acikYaz={(a) => { yeniYaz(a); eksikYaz(false); }} merkez={merkez}
        merkezYaz={(m) => { merkezYaz(m); eksikYaz(false); }} eksik={yeni && eksik} />
      {!yeni && (
        <div className="tc-alan">
          <span className="tc-alan-etiket">İstasyon</span>
          <AranabilirSecim etiket="Eklenecek makinelerin istasyonu" tur="istasyon" deger={hedef} bos="İstasyonsuz" secenekler={istasyonSecenekleri(v.merkezler, v.istasyonlar)} sec={hedefYaz} />
        </div>
      )}
    </CokluEklePenceresi>
  );
}
