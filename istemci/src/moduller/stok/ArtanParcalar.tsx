// Bitmiş işten artan işlenmiş parça (4985): o işin adıyla durur, başka iş onu Planlama ya da müdür onayıyla kullanır. Kart, Sahipsiz statülü
// görünümünün üstündedir; verilen parça kimse kullanmadıysa buradan geri alınır.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ArtanHedefleriCevabi, ArtanParcalarCevabi, ArtanVerCevabi, ArtanVerGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Girdi, Kart, OnayPenceresi, Pencere, Rozet, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { BELIRSIZ_MIKTAR, miktarGirdisi, miktarMetni, zamanMetni } from './gorunum.ts';
import { hataMetni, KaliteRozeti, korumaliPost, useIslem, useStokKomutu } from './ortak.tsx';
import { useStatuAdi } from './statu.ts';
import { binde } from './teslim-plani.ts';
import './stok.css';

type Artan = ArtanParcalarCevabi['satirlar'][number];
type Devir = ArtanParcalarCevabi['devirler'][number];
const adi = (s: { malzemeAd: string | null; malzemeKod: string | null; malzemeId: number }): string => s.malzemeAd ?? s.malzemeKod ?? `Kart ${String(s.malzemeId)}`;
// Yer ile lot arasından alta iner; lot numarası kendi içinde bölünmez.
const Yeri = ({ s }: { s: { konumKod: string; lotNo: string | null } }) => (
  <span className="tc-stok-mono">{s.konumKod}{s.lotNo !== null && <> · <span className="tc-stok-artan-lot">{s.lotNo}</span></>}</span>
);
const EKSI_KALAN = 'İşin eksik yazılmış parçası, bu parça işin istasyonunda teslim alınınca kapanır.';

function VerPenceresi({ artan, kapat }: { artan: Artan; kapat: () => void }) {
  const statuAdi = useStatuAdi();
  const sorgu = `eskiEmirId=${String(artan.eskiEmirId)}&statuId=${String(artan.statuId)}${artan.partiId === null ? '' : `&partiId=${String(artan.partiId)}`}`;
  const isler = useQuery({ queryKey: anahtarlar.liste('artan-hedefler', { sorgu }), queryFn: () => api.get<ArtanHedefleriCevabi>(`/stok/artan-parcalar/hedefler?${sorgu}`) });
  const [emirId, emirYaz] = useState<number | null>(null);
  const [miktar, miktarYaz] = useState(miktarMetni(artan.miktar).replace(/\./g, ''));
  const [verildi, verildiYaz] = useState<string | null>(null);
  const { komut, onayPenceresi } = useStokKomutu((g: ArtanVerGovdesi) => korumaliPost<ArtanVerCevabi>('/stok/artan-parcalar/ver', g).then((c) => {
    const soylenecek = [c.eksiKalan ? EKSI_KALAN : null, c.uyari ?? null].filter((x) => x !== null);
    if (soylenecek.length > 0) verildiYaz(`Parça ${isler.data?.isler.find((x) => x.uretimEmriId === emirId)?.emirNo ?? 'işe'} için ayrıldı. ${soylenecek.join(' ')}`);
    else kapat();
    return c;
  }), 'Parça işe verildi.');
  const yazilan = miktarGirdisi(miktar);
  const girilen = /^\d+(\.\d{1,3})?$/.test(yazilan) ? binde(yazilan) : null;
  const gecerli = girilen !== null && girilen > 0 && girilen <= binde(artan.miktar);
  const liste = [...isler.data?.isler ?? []].sort((a, b) => Number(a.engel !== null) - Number(b.engel !== null));
  const ver = (): void => {
    if (emirId === null || (artan.kaliteDurumu !== 'serbest' && artan.kaliteDurumu !== 'sartli')) return;
    komut.mutate({ malzemeId: artan.malzemeId, konumId: artan.konumId, partiId: artan.partiId, statuId: artan.statuId, kaliteDurumu: artan.kaliteDurumu, eskiEmirId: artan.eskiEmirId, uretimEmriId: emirId, miktar: yazilan });
  };
  return (
    <Pencere acik kapat={kapat} baslik="Artan parçayı başka işe ver"
      alt={verildi !== null ? <Dugme onClick={kapat}>Kapat</Dugme> : (
        <>
          <Dugme tur="birincil" simge="check" disabled={emirId === null || !gecerli} yukleniyor={komut.isPending} onClick={ver}>Onayla ve ver</Dugme>
          <Dugme onClick={kapat} disabled={komut.isPending}>Vazgeç</Dugme>
        </>
      )}>
      {verildi !== null ? <p role="status">{verildi}</p> : (
        <div className="tc-stok-form">
          <dl className="tc-stok-okunan-liste">
            <div><dt>Parça</dt><dd>{adi(artan)}, {statuAdi(artan.statuId)}</dd></div>
            <div><dt>Arttığı iş</dt><dd className="tc-stok-mono">{artan.eskiEmirNo ?? '—'}</dd></div>
            <div><dt>Yeri</dt><dd><Yeri s={artan} /></dd></div>
            <div><dt>Artan</dt><dd>{miktarMetni(artan.miktar)}</dd></div>
          </dl>
          {artan.kaliteDurumu === 'sartli' && <p className="tc-stok-bilgi tc-stok-bilgi-uyari">Parça şartlı kabul edildi; yeni işte de şartlı kalır.</p>}
          {isler.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(isler.error)} yenile={() => void isler.refetch()} />
            : isler.isPending ? <DurumKutusu durum="yukleniyor" />
            : liste.length === 0 ? <p className="tc-stok-bilgi">Bu ürünün açık işi yok.</p> : (
              <fieldset className="tc-stok-artan-isler">
                <legend>Hangi işe</legend>
                {liste.map((x) => (
                  <label key={x.uretimEmriId}>
                    <input type="radio" name="artan-is" checked={emirId === x.uretimEmriId} disabled={x.engel !== null} onChange={() => emirYaz(x.uretimEmriId)} />
                    <span><b className="tc-stok-mono">{x.emirNo}</b> iş {x.adet} adet{x.engel !== null && <small>{x.engel}</small>}</span>
                  </label>
                ))}
              </fieldset>
            )}
          {artan.butun ? <p className="tc-stok-bilgi">Numaralı üretim lotu bölünmeden, bütünüyle verilir.</p> : (
            <Girdi etiket="Verilecek adet" inputMode="decimal" value={miktar} onChange={(e) => miktarYaz(e.target.value)}
              hata={yazilan.startsWith('?') ? BELIRSIZ_MIKTAR : gecerli ? undefined : `Sıfırdan büyük, en çok ${miktarMetni(artan.miktar)} olur.`} />
          )}
        </div>
      )}
      {onayPenceresi}
    </Pencere>
  );
}

function GeriAlPenceresi({ devir, kapat }: { devir: Devir; kapat: () => void }) {
  const { komut, onayPenceresi } = useStokKomutu((_: object) => korumaliPost(`/stok/artan-devirleri/${String(devir.id)}/geri-al`, {}), 'Parça eski işine döndü.', kapat);
  return (
    <>
      <OnayPenceresi acik baslik="Verilen parça geri alınsın mı?" onayMetni="Geri al" yukleniyor={komut.isPending} onayla={() => komut.mutate({})} vazgec={kapat}>
        <p>{`${miktarMetni(devir.miktar)} adet ${adi(devir)} ${devir.yeniEmirNo ?? 'işten'} üzerinden alınır, yeniden ${devir.eskiEmirNo ?? 'eski işin'} artanı olur. Yerinde kalır.`}</p>
      </OnayPenceresi>
      {onayPenceresi}
    </>
  );
}

export function ArtanParcalar() {
  const statuAdi = useStatuAdi();
  const verebilir = useIslem('stok.artan-ver');
  const [verilecek, verilecekYaz] = useState<Artan | null>(null);
  const [geri, geriYaz] = useState<Devir | null>(null);
  const liste = useQuery({ queryKey: anahtarlar.liste('artan-parcalar', {}), queryFn: () => api.get<ArtanParcalarCevabi>('/stok/artan-parcalar') });
  if (liste.isPending) return null;
  if (liste.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(liste.error)} yenile={() => void liste.refetch()} />;
  const { satirlar, devirler } = liste.data;
  if (satirlar.length === 0 && devirler.length === 0) return null;
  const parca = <S extends Artan | Devir>(): Sutun<S>[] => [
    { anahtar: 'malzeme', baslik: 'Parça', kartTamSatir: true, hucre: (s) => <>{adi(s)} <Rozet ton="bilgi">{statuAdi(s.statuId)}</Rozet>{'kaliteDurumu' in s && <> <KaliteRozeti durum={s.kaliteDurumu} /></>}</>, csv: (s) => adi(s) },
    { anahtar: 'yer', baslik: 'Yer', hucre: (s) => <Yeri s={s} />, csv: (s) => s.konumKod },
  ];
  const artanSutunlari: Sutun<Artan>[] = [
    ...parca<Artan>(),
    { anahtar: 'is', baslik: 'Arttığı iş', mono: true, kartTamSatir: true, hucre: (s) => s.eskiEmirNo ?? '—' },
    { anahtar: 'miktar', baslik: 'Artan', hizala: 'sag', hucre: (s) => <strong>{miktarMetni(s.miktar)}</strong>, csv: (s) => s.miktar },
    { anahtar: 'eylem', baslik: '', hizala: 'sag', sabit: 'sag', csv: false, hucre: (s) => (s.engel !== null ? <small>{s.engel}</small> : verebilir ? <Dugme onClick={() => verilecekYaz(s)}>Başka işe ver</Dugme> : 'Planlama onayı gerekir') },
  ];
  const devirSutunlari: Sutun<Devir>[] = [
    ...parca<Devir>(),
    { anahtar: 'eski', baslik: 'Hangi işten', mono: true, kartTamSatir: true, hucre: (s) => s.eskiEmirNo ?? '—' },
    { anahtar: 'yeni', baslik: 'Hangi işe', mono: true, kartTamSatir: true, hucre: (s) => s.yeniEmirNo ?? '—' },
    { anahtar: 'miktar', baslik: 'Verilen', hizala: 'sag', hucre: (s) => miktarMetni(s.miktar), csv: (s) => s.miktar },
    { anahtar: 'kim', baslik: 'Onaylayan', kartTamSatir: true, hucre: (s) => <>{s.kisiAd ?? '—'} <small>{zamanMetni(s.zaman)}</small></>, csv: (s) => s.kisiAd },
    ...(verebilir ? [{ anahtar: 'eylem', baslik: '', hizala: 'sag' as const, sabit: 'sag' as const, csv: false as const, hucre: (s: Devir) => <Dugme onClick={() => geriYaz(s)}>Geri al</Dugme> }] : []),
  ];
  return (
    <>
      {satirlar.length > 0 && (
        <Kart baslik="Bitmiş işten artan parça">
          <div className="tc-stok-form">
            <p className="tc-stok-bilgi">Bu parçalar bitmiş işin adıyla durur; başka iş ancak onayla kullanır. Aşağıdaki sahipsiz miktarın içindedir.</p>
            <Tablo etiket="Bitmiş işten artan parça" sutunlar={artanSutunlari} satirlar={satirlar} satirAnahtari={(s) => [s.malzemeId, s.statuId, s.konumId, s.partiId, s.kaliteDurumu, s.eskiEmirId].join('-')} />
          </div>
        </Kart>
      )}
      {devirler.length > 0 && (
        <Kart baslik="Başka işe verilen parça">
          <Tablo etiket="Başka işe verilen parça" sutunlar={devirSutunlari} satirlar={devirler} satirAnahtari={(s) => String(s.id)} />
        </Kart>
      )}
      {verilecek !== null && <VerPenceresi artan={verilecek} kapat={() => verilecekYaz(null)} />}
      {geri !== null && <GeriAlPenceresi devir={geri} kapat={() => geriYaz(null)} />}
    </>
  );
}
