import type { ReactNode } from 'react';
import type { TeslimPerformansiCevabi, TeslimPerformansiSatiri } from '#paylasilan/sozlesme/teslim-performansi.ts';
import { tarihMetni } from '../veri/zaman-metni.ts';
import { DurumKutusu } from './DurumKutusu.tsx';
import { Kart } from './Kart.tsx';
import { OzetSeridi } from './OzetSeridi.tsx';
import { Rozet, type RozetTonu } from './Rozet.tsx';
import { SayiKarti } from './SayiKarti.tsx';
import { Tablo, type Sutun, type TabloAraci } from './Tablo.tsx';
import './teslim-performansi.css';

// 4324: teslim performansı (OTD, In-Full, OTIF) satır tablosu ve dönem özeti. Satış siparişi ve satın alma aynı parçayı kullanır;
// sonuçlar sunucudan gelir (paylasilan/otif.ts), ekran yalnız rozete ve orana çevirir.

type Sonuc = TeslimPerformansiSatiri['otd'];
const SONUC: Record<Sonuc, { ad: string; ton: RozetTonu }> = {
  evet: { ad: 'Evet', ton: 'tamam' },
  hayir: { ad: 'Hayır', ton: 'hata' },
  beklemede: { ad: 'Beklemede', ton: 'pasif' },
};
const rozet = (x: Sonuc, olcu?: string) => (
  <Rozet ton={SONUC[x].ton} gorunum="cizgi">{olcu === undefined ? SONUC[x].ad : `${olcu}: ${SONUC[x].ad}`}</Rozet>
);

const miktarMetni = (m: string) => Number(m).toLocaleString('tr-TR', { maximumFractionDigits: 4 });
export const oranMetni = (oran: number | null): string =>
  oran === null ? '—' : `%${(Math.round(oran * 1000) / 10).toLocaleString('tr-TR')}`;
export const sapmaMetni = (gun: number | null): string => (gun === null ? '—' : `${gun > 0 ? '+' : ''}${String(gun)} gün`);

// Dönem süzgeci: rapor gününe göre ay ve çeyrek; aralıkta iki gün elle girilir.
export type Donem = 'bu-ay' | 'gecen-ay' | 'bu-ceyrek' | 'gecen-ceyrek' | 'aralik';
export const DONEM_SECENEKLERI: readonly { deger: Donem; baslik: string }[] = [
  { deger: 'bu-ay', baslik: 'Bu ay' },
  { deger: 'gecen-ay', baslik: 'Geçen ay' },
  { deger: 'bu-ceyrek', baslik: 'Bu çeyrek' },
  { deger: 'gecen-ceyrek', baslik: 'Geçen çeyrek' },
  { deger: 'aralik', baslik: 'Aralık' },
];
const gunMetni = (yil: number, ay0: number, gun: number) => new Date(Date.UTC(yil, ay0, gun)).toISOString().slice(0, 10);
export function donemAraligi(donem: Exclude<Donem, 'aralik'>, bugun: string): { baslangic: string; bitis: string } {
  const yil = Number(bugun.slice(0, 4));
  const ay0 = Number(bugun.slice(5, 7)) - 1;
  const [bas, uzunluk] = donem === 'bu-ay' ? [ay0, 1] : donem === 'gecen-ay' ? [ay0 - 1, 1]
    : donem === 'bu-ceyrek' ? [ay0 - (ay0 % 3), 3] : [ay0 - (ay0 % 3) - 3, 3];
  // Date.UTC eksi ayı önceki yıla taşır; ayın 0. günü bir önceki ayın son günüdür.
  return { baslangic: gunMetni(yil, bas, 1), bitis: gunMetni(yil, bas + uzunluk, 0) };
}

const ikiTarih = (s: TeslimPerformansiSatiri) => (
  <span className="tc-tp-tarihler">
    <span>{`Termin ${tarihMetni(s.termin)}`}</span>
    <span>{`Son sevk ${tarihMetni(s.fiiliGun)}`}</span>
  </span>
);

function sutunlar(firmaBasligi: string): Sutun<TeslimPerformansiSatiri>[] {
  return [
    {
      anahtar: 'belge', baslik: 'Sipariş / kalem', kirilmaz: true,
      hucre: (s) => (
        <span className="tc-tp-belge">
          <span>{s.takvimSira === null ? `${s.belgeNo} / ${String(s.kalemSira)}` : `${s.belgeNo} / ${String(s.kalemSira)}.${String(s.takvimSira)}`}</span>
          <small>{s.malzeme.kod ?? s.malzeme.ad ?? '—'}</small>
        </span>
      ),
      csv: (s) => `${s.belgeNo}/${String(s.kalemSira)}${s.takvimSira === null ? '' : `.${String(s.takvimSira)}`}`,
    },
    { anahtar: 'firma', baslik: firmaBasligi, kartta: true, hucre: (s) => s.firma.ad ?? '—', csv: (s) => s.firma.ad ?? '' },
    {
      anahtar: 'adet', baslik: 'Sevk / sipariş', hizala: 'sag', kartta: true,
      hucre: (s) => `${miktarMetni(s.teslimEdilen)} / ${miktarMetni(s.miktar)}`, csv: (s) => `${s.teslimEdilen}/${s.miktar}`,
    },
    {
      anahtar: 'tarih', baslik: 'Termin / son sevk', kartta: true, kartTamSatir: true, hucre: ikiTarih,
      csv: (s) => `${s.termin ?? ''}/${s.fiiliGun ?? ''}`,
    },
    { anahtar: 'sapma', baslik: 'Sapma', hizala: 'sag', kartta: true, kirilmaz: true, hucre: (s) => sapmaMetni(s.sapmaGun), csv: (s) => s.sapmaGun ?? '' },
    { anahtar: 'otd', baslik: 'OTD', hucre: (s) => rozet(s.otd), csv: (s) => SONUC[s.otd].ad },
    { anahtar: 'inFull', baslik: 'In-Full', hucre: (s) => rozet(s.inFull), csv: (s) => SONUC[s.inFull].ad },
    // Telefonda kartta yalnız OTIF kalır; rozet hangi ölçü olduğunu kendisi söyler (Arayüz 4324 tur 1).
    { anahtar: 'otif', baslik: 'OTIF', kartta: true, kartTamSatir: true, hucre: (s) => rozet(s.otif, 'OTIF'), csv: (s) => SONUC[s.otif].ad },
  ];
}

export function TeslimPerformansiGorunumu({ cevap, yukleniyor, hata, firmaBasligi, satirSec, arac, ek }: {
  cevap: TeslimPerformansiCevabi | undefined;
  yukleniyor: boolean;
  hata: unknown;
  firmaBasligi: string;
  satirSec?: (s: TeslimPerformansiSatiri) => void;
  arac?: TabloAraci<TeslimPerformansiSatiri>;
  ek?: ReactNode;
}) {
  const o = cevap?.ozet;
  const alt = o === undefined ? undefined : `${String(o.degerlendirilen)} satır değerlendirildi`;
  return (
    <>
      <OzetSeridi etiket="Teslim performansı özeti">
        <SayiKarti baslik="OTD (zamanında)" simge="chart" metin={oranMetni(o?.otd.oran ?? null)} altMetin={alt} />
        <SayiKarti baslik="In-Full (tam miktar)" simge="chart" metin={oranMetni(o?.inFull.oran ?? null)} altMetin={alt} />
        <SayiKarti baslik="OTIF (zamanında ve tam)" simge="chart" metin={oranMetni(o?.otif.oran ?? null)} altMetin={alt} />
        <SayiKarti baslik="Beklemede" simge="clock" sayi={o?.beklemede ?? null} altMetin="Termini gelmedi, ölçü dışı" />
      </OzetSeridi>
      {ek}
      <Kart baslik="Satırlar">
        {hata !== null && hata !== undefined ? <DurumKutusu durum="hata" hata={hata} mesaj="Teslim performansı okunamadı." /> : (
          <Tablo
            etiket="Teslim performansı satırları" kip="kayit" sutunlar={sutunlar(firmaBasligi)} satirlar={cevap?.satirlar ?? []}
            satirAnahtari={(s) => s.anahtar} yukleniyor={yukleniyor} satirSec={satirSec} arac={arac}
            bosMesaj="Bu dönemde termini olan sipariş satırı yok."
            serit={(s) => (s.otif === 'hayir' ? 'hata' : null)}
          />
        )}
      </Kart>
    </>
  );
}
