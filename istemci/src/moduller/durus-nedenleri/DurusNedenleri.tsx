import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { NEDEN_KULLANIM_GUNU } from '#paylasilan/sozlesme/durus-nedenleri-sabitleri.ts';
import type {
  DurusNedeni, DurusNedenleriCevabi, HurdaNedeni, HurdaNedenleriCevabi, NedenKullanimiCevabi, NedenTasiGovdesi,
} from '#paylasilan/sozlesme/durus-nedenleri.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { Dugme, DurumKutusu, Kart, Rozet, Simge, Tablo, type Sutun, type TabloAraci, type TabloSuzgeci, useBildirim, kayitIziSutunu, useListeKipi } from '../../ortak/arayuz/index.ts';
import { SIMGELER, type SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { DurusNedeniFormu, EKIP_ADLARI, HurdaNedeniFormu, KATEGORI_ADLARI } from './NedenFormlari.tsx';
import './durus-nedenleri.css';

// Bölümü kabuğun ikinci menüsü seçer (paylasilan/sayfalar/durus-nedenleri.ts); her bölüm kendi adresindedir.
type Bolum = 'durus' | 'hurda';

const simgeMi = (ad: string): ad is SimgeAdi => ad in SIMGELER;
const durumRozeti = (aktif: boolean) => <Rozet ton={aktif ? 'tamam' : 'pasif'}>{aktif ? 'Aktif' : 'Pasif'}</Rozet>;

const DURUS_SUTUNLARI: readonly Sutun<DurusNedeni>[] = [
  { anahtar: 'kod', baslik: 'Kod', mono: true, sabit: 'sol', hucre: (n) => n.kod },
  {
    anahtar: 'ad',
    baslik: 'Ad',
    hucre: (n) => <span className="tc-neden-ad">{n.simge !== null && simgeMi(n.simge) && <Simge ad={n.simge} boyut="k" />}{n.ad}</span>,
  },
  { anahtar: 'kategori', baslik: 'Kategori', hucre: (n) => <Rozet ton={n.kategori === 'planli' ? 'bilgi' : 'uyari'}>{KATEGORI_ADLARI[n.kategori]}</Rozet> },
  { anahtar: 'ekip', baslik: 'Çağrı ekibi', hucre: (n) => (n.cagriEkibi === null ? null : EKIP_ADLARI[n.cagriEkibi]) },
  { anahtar: 'gecikme', baslik: 'Gecikme', hucre: (n) => (n.cagriGecikmeDk === null ? null : `${n.cagriGecikmeDk} dk`) },
  { anahtar: 'durum', baslik: 'Durum', hucre: (n) => durumRozeti(n.aktif) },
];

const IZ_SUTUNU = kayitIziSutunu<DurusNedeni>((n) => n.iz);

const HURDA_SUTUNLARI: readonly Sutun<HurdaNedeni>[] = [
  { anahtar: 'kod', baslik: 'Kod', mono: true, hucre: (n) => n.kod },
  { anahtar: 'ad', baslik: 'Ad', hucre: (n) => n.ad },
  { anahtar: 'durum', baslik: 'Durum', hucre: (n) => durumRozeti(n.aktif) },
];

interface Neden { id: number; ad: string; aktif: boolean }

// Sayı okunamazsa ya da daha gelmediyse hücre boş kalır; "kullanılmadı" yalnız okunan listede olmayan nedene yazılır.
function useKullanimSutunu<N extends Neden>(bolum: Bolum): Sutun<N> {
  const kullanim = useQuery({ queryKey: anahtarlar.kullanim, queryFn: () => api.get<NedenKullanimiCevabi>('/neden-kullanimi') });
  const adetler = kullanim.data === undefined ? null : new Map(kullanim.data[bolum].map((k) => [k.nedenId, k.adet]));
  const birim = bolum === 'durus' ? 'kez' : 'parça';
  return {
    anahtar: 'kullanim', baslik: `Son ${NEDEN_KULLANIM_GUNU} gün`, kirilmaz: true, csv: (n) => adetler?.get(n.id) ?? (adetler === null ? null : 0),
    hucre: (n) => {
      if (adetler === null) return null;
      const adet = adetler.get(n.id);
      return adet === undefined ? <span className="tc-neden-yok">Kullanılmadı</span> : `${adet.toLocaleString('tr-TR')} ${birim}`;
    },
  };
}

// Komşu ekranda görünen satırdır: ok yalnız arama boşken ve tek etkinlik süzülmüşken çıkar.
function useSiraSutunu<N extends Neden>(bolum: Bolum, satirlar: readonly N[], gorunur: boolean): readonly Sutun<N>[] {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const tasi = useMutation({
    mutationFn: ({ id, yon }: { id: number } & NedenTasiGovdesi) =>
      api.post<DurusNedenleriCevabi | HurdaNedenleriCevabi>(`/${bolum}-nedenleri/${id}/tasi`, { yon } satisfies NedenTasiGovdesi),
    onSuccess: (cevap) => { istemci.setQueryData(anahtarlar[bolum], cevap); },
    onError: (hata) => { bildir('hata', hataIletisi(hata, 'Sıra değişmedi.')); },
  });
  if (!gorunur) return [];
  return [{
    anahtar: 'sira', baslik: 'Sıra', csv: false, eylem: true, sabit: 'sag',
    hucre: (n) => {
      const yer = satirlar.findIndex((s) => s.id === n.id);
      return (
        <span className="tc-neden-sira">
          <Dugme simge="up" aria-label={`${n.ad} yukarı`} title="Yukarı taşı" disabled={tasi.isPending || yer <= 0}
            onClick={(o) => { o.stopPropagation(); tasi.mutate({ id: n.id, yon: 'yukari' }); }} />
          <Dugme simge="down" aria-label={`${n.ad} aşağı`} title="Aşağı taşı" disabled={tasi.isPending || yer === satirlar.length - 1}
            onClick={(o) => { o.stopPropagation(); tasi.mutate({ id: n.id, yon: 'asagi' }); }} />
        </span>
      );
    },
  }];
}

type DurumSuzgeci = 'hepsi' | 'aktif' | 'pasif';
const DURUM_SUZGECLERI: readonly TabloSuzgeci[] = [
  { deger: 'hepsi', baslik: 'Tümü' },
  { deger: 'aktif', baslik: 'Aktif' },
  { deger: 'pasif', baslik: 'Pasif' },
];

const kucuk = (metin: string) => metin.toLocaleLowerCase('tr');

// Liste küçüktür ve tamamı gelir; arama (kod ya da ad) ve durum süzgeci istemcide uygulanır.
function useSuzulmus<N extends { kod: string; ad: string; aktif: boolean }>(nedenler: readonly N[] | undefined, aramaEtiketi: string) {
  const [ara, araYaz] = useAdresAramasi();
  const [durum, durumYaz] = useState<DurumSuzgeci>('aktif');
  const aranan = kucuk(ara.trim());
  const satirlar = (nedenler ?? []).filter((n) =>
    (durum === 'hepsi' || n.aktif === (durum === 'aktif'))
    && (aranan === '' || kucuk(n.kod).includes(aranan) || kucuk(n.ad).includes(aranan)));
  const arac: TabloAraci<N> = {
    arama: { deger: ara, degistir: araYaz, etiket: aramaEtiketi, yerTutucu: 'Kod ya da ad' },
    suzgec: { etiket: 'Durum', secenekler: DURUM_SUZGECLERI, secili: durum, sec: (d) => durumYaz(d as DurumSuzgeci) },
  };
  const bos = ara.trim() !== '' || durum !== 'hepsi';
  return { satirlar, arac, bos, siralanir: aranan === '' && durum !== 'hepsi' };
}

// null: pencere kapalı; { neden: null }: yeni kayıt.
type Duzenlenen<N> = { neden: N | null } | null;

function DurusBolumu({ yazabilir }: { yazabilir: boolean }) {
  const [duzenlenen, duzenlenenYaz] = useState<Duzenlenen<DurusNedeni>>(null);
  const liste = useQuery({ queryKey: anahtarlar.durus, queryFn: () => api.get<DurusNedenleriCevabi>('/durus-nedenleri') });
  const suzulmus = useSuzulmus(liste.data?.nedenler, 'Duruş nedeni ara');
  const kullanim = useKullanimSutunu<DurusNedeni>('durus');
  const kip = useListeKipi();
  const sira = useSiraSutunu('durus', suzulmus.satirlar, yazabilir && suzulmus.siralanir);
  if (liste.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (liste.isError) return <DurumKutusu durum="hata" yenile={() => { void liste.refetch(); }} />;
  return (
    <div className="tc-nedenler-liste">
      {yazabilir && <div><Dugme tur="birincil" simge="plus" onClick={() => duzenlenenYaz({ neden: null })}>Yeni duruş nedeni</Dugme></div>}
      <Tablo
        etiket="Duruş nedenleri"
        sutunlar={[...DURUS_SUTUNLARI, kullanim, IZ_SUTUNU, ...sira]}
        kip={kip}
        satirlar={suzulmus.satirlar}
        satirAnahtari={(n) => n.id}
        satirSec={yazabilir ? (n) => duzenlenenYaz({ neden: n }) : undefined}
        bosMesaj={suzulmus.bos ? 'Süzgece uyan duruş nedeni yok' : 'Duruş nedeni yok'}
        arac={suzulmus.arac}
      />
      {duzenlenen && (
        <DurusNedeniFormu key={duzenlenen.neden?.id ?? 'yeni'} neden={duzenlenen.neden} onerilenKod={liste.data.onerilenKod} kapat={() => duzenlenenYaz(null)} />
      )}
    </div>
  );
}

function HurdaBolumu({ yazabilir }: { yazabilir: boolean }) {
  const [duzenlenen, duzenlenenYaz] = useState<Duzenlenen<HurdaNedeni>>(null);
  const liste = useQuery({ queryKey: anahtarlar.hurda, queryFn: () => api.get<HurdaNedenleriCevabi>('/hurda-nedenleri') });
  const suzulmus = useSuzulmus(liste.data?.nedenler, 'Hurda nedeni ara');
  const kullanim = useKullanimSutunu<HurdaNedeni>('hurda');
  const sira = useSiraSutunu('hurda', suzulmus.satirlar, yazabilir && suzulmus.siralanir);
  if (liste.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (liste.isError) return <DurumKutusu durum="hata" yenile={() => { void liste.refetch(); }} />;
  return (
    <div className="tc-nedenler-liste">
      {yazabilir && <div><Dugme tur="birincil" simge="plus" onClick={() => duzenlenenYaz({ neden: null })}>Yeni hurda nedeni</Dugme></div>}
      <Tablo
        etiket="Hurda nedenleri"
        sutunlar={[...HURDA_SUTUNLARI, kullanim, ...sira]}
        satirlar={suzulmus.satirlar}
        satirAnahtari={(n) => n.id}
        satirSec={yazabilir ? (n) => duzenlenenYaz({ neden: n }) : undefined}
        bosMesaj={suzulmus.bos ? 'Süzgece uyan hurda nedeni yok' : 'Hurda nedeni yok'}
        arac={suzulmus.arac}
      />
      {duzenlenen && (
        <HurdaNedeniFormu key={duzenlenen.neden?.id ?? 'yeni'} neden={duzenlenen.neden} onerilenKod={liste.data.onerilenKod} kapat={() => duzenlenenYaz(null)} />
      )}
    </div>
  );
}

export function DurusNedenleri({ bolum = 'durus' }: { bolum?: Bolum }) {
  const oturum = useOturum();
  const yazabilir = oturum.data?.islemler.includes('durus-nedenleri.yaz') === true;
  return (
    <Kart baslik={bolum === 'durus' ? 'Duruş nedenleri' : 'Hurda nedenleri'}>
      <div className="tc-nedenler-liste">
        {bolum === 'durus' ? <DurusBolumu yazabilir={yazabilir} /> : <HurdaBolumu yazabilir={yazabilir} />}
      </div>
    </Kart>
  );
}

export const HurdaNedenleri = () => <DurusNedenleri bolum="hurda" />;
