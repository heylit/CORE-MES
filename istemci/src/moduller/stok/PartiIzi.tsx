import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { IadeLotu, Parti, PartiIziCevabi, RefakatPartisi, RefakatSevki, YapildigiMalzeme } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Kart, Pencere, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { birimliMiktar, miktarMetni, zamanMetni } from './gorunum.ts';
import { EmirBagi, hataMetni } from './ortak.tsx';

type Sevk = PartiIziCevabi['sevkler'][number];
const SEVK_DURUMU: Record<Sevk['durum'], string> = { havuzda: 'Havuzda', planlandi: 'Planlandı', yolda: 'Yolda', tamamlandi: 'Teslim edildi' };
const GUN = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });

type EmirNo = (id: number) => string | null;
const sevkSutunlari = (emirNo: EmirNo): Sutun<Sevk>[] => [
  { anahtar: 'gun', baslik: 'Gün', sabit: 'sol', hucre: (x) => GUN.format(new Date(`${x.gun}T00:00:00Z`)) },
  { anahtar: 'is', baslik: 'Sevk işi', mono: true, hucre: (x) => (x.isId === null ? (x.bizimArac === true ? 'Bizim araç' : 'Firma aldı') : `#${x.isId}`) },
  { anahtar: 'emir', baslik: 'Emir', mono: true, hucre: (x) => <EmirBagi id={x.emirId} no={emirNo(x.emirId)} /> },
  { anahtar: 'musteri', baslik: 'Müşteri', kes: true, hucre: (x) => x.firmaAdi ?? '—' },
  { anahtar: 'adet', baslik: 'Adet', hucre: (x) => miktarMetni(x.adet) },
  { anahtar: 'durum', baslik: 'Durum', hucre: (x) => SEVK_DURUMU[x.durum] },
];

const kartDurumu = (k: RefakatPartisi): string =>
  (k.durum === 'iptal' ? 'İptal' : k.birlestigi ? `${k.birlestigi.etiket} kartına birleşti` : k.partiId === null ? 'Lot bekliyor' : 'Açık');
const KART_SUTUNLARI: Sutun<RefakatPartisi>[] = [
  { anahtar: 'kart', baslik: 'Kart', mono: true, sabit: 'sol', hucre: (k) => k.etiket },
  { anahtar: 'emir', baslik: 'Emir', mono: true, hucre: (k) => <EmirBagi id={k.uretimEmriId} no={k.emirNo} /> },
  { anahtar: 'ust', baslik: 'Üst kart', mono: true, hucre: (k) => k.ust?.etiket ?? '—' },
  { anahtar: 'verilen', baslik: 'Verilen', hucre: (k) => birimliMiktar(k.verilen, k.birim) },
  { anahtar: 'durum', baslik: 'Durum', kes: true, hucre: kartDurumu },
];
const malzemeAdi = (x: { malzemeId: number; malzemeKod: string | null; malzemeAd: string | null }): string => x.malzemeAd ?? x.malzemeKod ?? `Kart ${x.malzemeId}`;
interface Cikti { partiId: number; lotNo: string; malzemeId: number; malzemeKod: string | null; malzemeAd: string | null; birim: string | null; eldeki: string; kart: string | null; emirId: number | null; emirNo: string | null }
const CIKTI_SUTUNLARI: Sutun<Cikti>[] = [
  { anahtar: 'lot', baslik: 'Lot', mono: true, sabit: 'sol', hucre: (c) => <Link className="tc-stok-bag" to={`/stok?bolum=yapilanlar&partiId=${c.partiId}`}>{c.lotNo}</Link>, csv: (c) => c.lotNo },
  { anahtar: 'malzeme', baslik: 'Malzeme', kes: true, hucre: malzemeAdi },
  { anahtar: 'kart', baslik: 'Kart', mono: true, hucre: (c) => c.kart ?? '—' },
  { anahtar: 'emir', baslik: 'Emir', mono: true, hucre: (c) => (c.emirId === null ? '—' : <EmirBagi id={c.emirId} no={c.emirNo} />) },
  { anahtar: 'eldeki', baslik: 'Elde', hucre: (c) => birimliMiktar(c.eldeki, c.birim) },
];
// Kartla sayılan partide kart, ötekilerde yalnız emir bilinir.
const ciktilar = (iz: PartiIziCevabi): Cikti[] => {
  const kart = new Map(iz.kartlar.map((k) => [k.id, k]));
  return [
    ...iz.ciktilar.map((c) => { const k = kart.get(c.refakatPartisiId); return { ...c, kart: k?.etiket ?? `RP:${c.refakatPartisiId}`, emirId: k?.uretimEmriId ?? null, emirNo: k?.emirNo ?? null }; }),
    ...iz.emirCiktilari.map((c) => ({ ...c, kart: null })),
  ];
};
const kaynakMetni = (x: YapildigiMalzeme): string => {
  const no = x.emirNo ?? `#${x.emirId}`;
  if (x.kart) return 'Bu partinin kartı';
  return { emir: 'Emrin düşümü', birlesen: `Birleşen emir ${no}`, ust: `Üst emir ${no}`, devir: `Lotun önceki emri ${no}` }[x.kaynak];
};
const yapildigiSutunlari = (ac: (x: { partiId: number; lotNo: string }) => void): Sutun<YapildigiMalzeme>[] => [
  { anahtar: 'lot', baslik: 'Lot', mono: true, kirilmaz: true, sabit: 'sol', hucre: (x) => (x.partiId === null || x.lotNo === null ? 'Lotsuz'
    : <button type="button" className="tc-stok-bag" onClick={() => { ac({ partiId: x.partiId!, lotNo: x.lotNo! }); }}>{x.lotNo}</button>), csv: (x) => x.lotNo ?? 'Lotsuz' },
  { anahtar: 'malzeme', baslik: 'Malzeme', kes: true, kartta: true, hucre: malzemeAdi },
  { anahtar: 'dokum', baslik: 'Döküm no', mono: true, kartta: true, hucre: (x) => x.dokumNo ?? '—' },
  { anahtar: 'tedarikci', baslik: 'Tedarikçi parti', mono: true, kartta: true, hucre: (x) => x.tedarikciPartiNo ?? '—' },
  { anahtar: 'sertifika', baslik: 'Sertifika no', mono: true, kartta: true, hucre: (x) => x.sertifikaNo ?? '—' },
  { anahtar: 'miktar', baslik: 'Düşülen', kartta: true, hucre: (x) => (x.miktar === null ? 'Henüz düşülmedi' : birimliMiktar(x.miktar, x.birim)) },
  { anahtar: 'kaynak', baslik: 'Kaynak', kartta: true, hucre: kaynakMetni },
];
function LotKunyesi({ p }: { p: Parti }) {
  const alanlar: [string, string | null][] = [['Malzeme', p.malzemeAd], ['Döküm no', p.dokumNo], ['Tedarikçi parti', p.tedarikciPartiNo], ['Sertifika no', p.sertifikaNo]];
  return <Kart baslik="Lot"><dl className="tc-stok-ozet-serit">{alanlar.map(([ad, d]) => <div key={ad}><dt>{ad}</dt><dd>{d ?? '—'}</dd></div>)}</dl></Kart>;
}
const CIKIS_SUTUNLARI: Sutun<RefakatSevki>[] = [
  { anahtar: 'lot', baslik: 'Lot', mono: true, sabit: 'sol', hucre: (x) => x.lotNo },
  { anahtar: 'zaman', baslik: 'Zaman', hucre: (x) => zamanMetni(x.zaman) },
  { anahtar: 'malzeme', baslik: 'Malzeme', kes: true, hucre: malzemeAdi },
  { anahtar: 'miktar', baslik: 'Miktar', hucre: (x) => birimliMiktar(x.miktar, x.birim) },
  { anahtar: 'emir', baslik: 'Emir', mono: true, hucre: (x) => (x.emirId === null ? '—' : <EmirBagi id={x.emirId} no={x.emirNo} />) },
];

// 4892: iadenin lotu ayrıdır; geldiği sevkin lotuyla iki yönlü bağlanır.
const IADE_SUTUNLARI: Sutun<IadeLotu>[] = [
  { anahtar: 'lot', baslik: 'Lot', mono: true, sabit: 'sol', hucre: (x) => <Link to={`/stok?bolum=yapilanlar&partiId=${x.partiId}`}>{x.lotNo ?? `#${x.partiId}`}</Link>, csv: (x) => x.lotNo ?? `#${x.partiId}` },
  { anahtar: 'belge', baslik: 'İade belgesi', mono: true, hucre: (x) => <Link to={`/stok/mal-kabul/${x.malKabulId}`}>{x.malKabulNo}</Link> },
  { anahtar: 'zaman', baslik: 'Zaman', hucre: (x) => zamanMetni(x.zaman) },
  { anahtar: 'miktar', baslik: 'Miktar', hucre: (x) => miktarMetni(x.miktar) },
];

// Lot izi (bulgu 40, refakat kartı Dal 9; 4927): üretilen partinin yapıldığı malzeme ya da alınan lotun künyesi; lotun refakat kartları, lottan
// üretilen partiler ve eldekileri, sevk çıkışları, emirler ve sevk işleri. Malzeme lotuna basınca pencere o lotun izine geçer.
export function PartiIziPenceresi({ partiId, lotNo, kapat }: { partiId: number; lotNo: string | null; kapat: () => void }) {
  const [yol, setYol] = useState<{ partiId: number; lotNo: string | null }[]>([{ partiId, lotNo }]);
  const acik = yol[yol.length - 1]!, onceki = yol[yol.length - 2];
  const iz = useQuery({ queryKey: [...anahtarlar.hepsi, 'parti-izi', acik.partiId], queryFn: () => api.get<PartiIziCevabi>(`/stok/partiler/${acik.partiId}/iz`) });
  // Adresten açılan izin lot numarası cevapla gelir.
  const adi = acik.lotNo ?? iz.data?.parti.lotNo ?? null;
  const emirNo: EmirNo = (id) => iz.data?.emirNolari.find((e) => e.id === id)?.emirNo ?? null;
  return (
    <Pencere acik kapat={kapat} baslik={adi === null ? 'Lot izi' : `${adi} izi`} tur="yan">
      <div className="tc-stok">
        {onceki && <div><Dugme simge="back" onClick={() => { setYol((y) => y.slice(0, -1)); }}>{onceki.lotNo} izine dön</Dugme></div>}
        {iz.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(iz.error)} yenile={() => void iz.refetch()} /> : (
          <>
            {iz.data?.iadeninLotu && (
              <Kart baslik="Müşteri iadesiyle geldi">
                <Tablo kip="kaydir" etiket="Sevk edildiği lot" sutunlar={IADE_SUTUNLARI} satirlar={[iz.data.iadeninLotu]} satirAnahtari={(x) => x.partiId} />
              </Kart>
            )}
            {(iz.data?.iadeler?.length ?? 0) > 0 && (
              <Kart baslik="Bu lottan dönen iadeler">
                <Tablo kip="kaydir" etiket="Dönen iadeler" sutunlar={IADE_SUTUNLARI} satirlar={iz.data!.iadeler!} satirAnahtari={(x) => `${x.malKabulId}-${x.partiId}`} />
              </Kart>
            )}
            {iz.data && (iz.data.yapildigi === null ? <LotKunyesi p={iz.data.parti} /> : (
              <Kart baslik="Yapıldığı malzeme">
                <Tablo etiket="Yapıldığı malzeme" sutunlar={yapildigiSutunlari((x) => { setYol((y) => [...y.slice(0, -1), { ...acik, lotNo: adi }, x]); })} satirlar={iz.data.yapildigi}
                  satirAnahtari={(x) => `${x.emirId}-${x.partiId ?? 'yok'}-${x.malzemeId}`} bosMesaj="Bu emre düşülmüş malzeme yok." />
              </Kart>
            ))}
            <Kart baslik="Refakat kartları">
              <Tablo kip="kaydir" etiket="Refakat kartları" sutunlar={KART_SUTUNLARI} satirlar={iz.data?.kartlar ?? []} satirAnahtari={(k) => k.id}
                mesgul={iz.isPending} bosMesaj="Bu lotla açılmış refakat kartı yok." />
            </Kart>
            <Kart baslik="Üretilen partiler">
              <Tablo kip="kaydir" etiket="Üretilen partiler" sutunlar={CIKTI_SUTUNLARI} satirlar={iz.data ? ciktilar(iz.data) : []} satirAnahtari={(c) => c.partiId}
                mesgul={iz.isPending} bosMesaj="Bu lottan üretilmiş parti yok." />
              {iz.data && iz.data.emirCiktilari.length > 0 && (
                <p className="tc-stok-not tc-stok-tablo-notu">Kartı yazmayan parti, lotun düşüldüğü emirden çıkmıştır; lot o emrin hangi parçasına girdi ayrıca bilinmez.{iz.data.emirCiktilariKesildi && ` En yeni ${iz.data.emirCiktilari.length} parti gösteriliyor.`}</p>
              )}
            </Kart>
            <Kart baslik="Sevk çıkışları">
              <Tablo kip="kaydir" etiket="Sevk çıkışları" sutunlar={CIKIS_SUTUNLARI} satirlar={iz.data?.sevkCikislari ?? []} satirAnahtari={(x) => x.hareketId}
                mesgul={iz.isPending} bosMesaj="Bu lotun kartlarıyla üretilen partilerden sevk çıkışı yok." />
            </Kart>
            <Kart baslik="Üretim emirleri">
              {iz.data && iz.data.emirler.length === 0
                ? <p>Bu parti bir üretim emrine bağlı değil.</p>
                : <p>{iz.data?.emirler.map((id, i) => <span key={id}>{i > 0 && ', '}<EmirBagi id={id} no={emirNo(id)} /></span>)}</p>}
            </Kart>
            <Kart baslik="Sevkler">
              <Tablo kip="kaydir" etiket="Sevkler" sutunlar={sevkSutunlari(emirNo)} satirlar={iz.data?.sevkler ?? []} satirAnahtari={(x) => String(x.kalemId)}
                mesgul={iz.isPending} bosMesaj="Bu partinin emirleri için sevk yok." />
            </Kart>
          </>
        )}
      </div>
    </Pencere>
  );
}
