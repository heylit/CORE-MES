import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { ProsesHalkaAnahtari, ProsesHalkaDurumu, ProsesPanoCevabi, ProsesPanoHalkalariCevabi, ProsesPanoSatiri } from '#paylasilan/sozlesme/proses.ts';
import { DurumKutusu, Kart, Rozet, Simge, Tablo, type Sutun, type TabloAraci, type TabloSuzgeci } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { PARCA_DOSYASI_YOLU } from './yollar.ts';
import { PANO_SUZGECLERI, panoSay, panoSuz, type PanoSuzgeci } from './pano.ts';
import './proses.css';

function PfmeaHucresi({ s }: { s: ProsesPanoSatiri }) {
  const p = s.pfmea;
  if (p === null) return <Rozet ton="pasif" gorunum="cizgi">Başlatılmadı</Rozet>;
  if (p.zincir === 0) return <Rozet ton="bilgi" gorunum="cizgi">Başlatıldı, zincir yok</Rozet>;
  return (
    <span className="tc-proses-pano-hucre">
      {p.yuksekAcik > 0 && <Rozet ton="hata">{p.yuksekAcik} Yüksek açık</Rozet>}
      {p.gecikenAksiyon > 0 && <Rozet ton="hata" gorunum="cizgi">{p.gecikenAksiyon} aksiyon gecikti</Rozet>}
      <span>Y {p.yuksek} · O {p.orta} · D {p.dusuk}</span>
      {p.oncelikYok > 0 && <Rozet ton="uyari" gorunum="cizgi">{p.oncelikYok} önceliksiz</Rozet>}
    </span>
  );
}

function NcHucresi({ s }: { s: ProsesPanoSatiri }) {
  if (s.nc === null) return <Rozet ton={s.acikEmir > 0 ? 'hata' : 'pasif'} gorunum="cizgi">Program yok</Rozet>;
  if (s.nc.onaysiz > 0) return <Rozet ton="uyari" gorunum="cizgi">{s.nc.onaysiz} / {s.nc.program} onaysız</Rozet>;
  return <Rozet ton="tamam" gorunum="cizgi">{s.nc.program} onaylı</Rozet>;
}

// Halka sırası parça dosyasındaki zincirle aynıdır (çizimden ilk parçaya).
const HALKA_ADI: Record<ProsesHalkaAnahtari, string> = {
  cizim: 'Çizim', rota: 'Rota', nc: 'NC program', takim: 'Takım listesi', baglama: 'Bağlama', kurulum: 'Kurulum', kontrol: 'Kontrol planı', 'ilk-parca': 'İlk parça',
};
const DURUM_ADI: Record<ProsesHalkaDurumu, string> = { tamam: 'Tamam', eksik: 'Eksik', yok: 'Yok', gerekmez: 'Henüz gerekmez', 'kaynak-yok': 'Kaynak yok' };
type Halkalar = ProsesPanoHalkalariCevabi['parcalar'][number]['halkalar'];

function HalkaHucresi({ halkalar }: { halkalar: Halkalar | undefined | null }) {
  if (halkalar === undefined) return <span className="tc-proses-not">…</span>;
  if (halkalar === null) return '—';
  const metin = halkalar.map((h) => `${HALKA_ADI[h.anahtar]}: ${DURUM_ADI[h.durum]}${h.ozet === null ? '' : ` (${h.ozet})`}`).join('\n');
  // Renk tek ipucu olmasın: kutuların yanında tamam sayısı yazar (gerekmeyen ve kaynağı olmayan halka sayılmaz).
  const sayilan = halkalar.filter((h) => h.durum !== 'gerekmez' && h.durum !== 'kaynak-yok');
  return (
    <span className="tc-proses-pano-zincir">
      <span className="tc-proses-pano-halkalar" role="img" aria-label={metin} title={metin}>
        {halkalar.map((h) => <i key={h.anahtar} data-durum={h.durum} title={`${HALKA_ADI[h.anahtar]}: ${DURUM_ADI[h.durum]}`} />)}
      </span>
      <small aria-hidden="true">{sayilan.filter((h) => h.durum === 'tamam').length}/{sayilan.length}</small>
    </span>
  );
}

const halkaSutunu = (harita: ReadonlyMap<number, Halkalar> | undefined, hata: boolean): Sutun<ProsesPanoSatiri> => ({
  anahtar: 'zincir', baslik: 'Zincir', kirilmaz: true,
  csv: (s) => (harita?.get(s.malzeme.no) ?? []).map((h) => `${HALKA_ADI[h.anahtar]}=${DURUM_ADI[h.durum]}`).join('; '),
  hucre: (s) => <HalkaHucresi halkalar={hata ? null : harita === undefined ? undefined : (harita.get(s.malzeme.no) ?? null)} />,
});

const SUTUNLAR: Sutun<ProsesPanoSatiri>[] = [
  {
    anahtar: 'parca', baslik: 'Parça', csv: (s) => s.malzeme.kod,
    hucre: (s) => <span className="tc-proses-pano-parca"><b className="tc-proses-mono">{s.malzeme.kod}</b>{s.malzeme.ad !== null && <small>{s.malzeme.ad}</small>}</span>,
  },
  { anahtar: 'rota', baslik: 'Rota', kirilmaz: true, kartta: false, csv: (s) => s.rotaRevizyonu ?? '', hucre: (s) => (s.rotaRevizyonu === null ? <Rozet ton="uyari" gorunum="cizgi">Yürürlükte yok</Rozet> : `Rev ${s.rotaRevizyonu}`) },
  { anahtar: 'pfmea', baslik: 'PFMEA', csv: (s) => (s.pfmea === null ? '' : `${String(s.pfmea.yuksek)}/${String(s.pfmea.orta)}/${String(s.pfmea.dusuk)}`), hucre: (s) => <PfmeaHucresi s={s} /> },
  { anahtar: 'aksiyon', baslik: 'Açık aksiyon', hizala: 'sag', mono: true, kartta: false, csv: (s) => String(s.pfmea?.acikAksiyon ?? ''), hucre: (s) => (s.pfmea === null ? '—' : s.pfmea.acikAksiyon) },
  { anahtar: 'nc', baslik: 'NC program', csv: (s) => String(s.nc?.program ?? 0), hucre: (s) => <NcHucresi s={s} /> },
  { anahtar: 'emir', baslik: 'Açık emir', hizala: 'sag', mono: true, kartta: false, csv: (s) => String(s.acikEmir), hucre: (s) => s.acikEmir },
];

function Pano({ veri }: { veri: ProsesPanoCevabi }) {
  const git = useNavigate();
  const halkaSorgusu = useQuery({ queryKey: anahtarlar.panoHalkalari(), queryFn: () => api.get<ProsesPanoHalkalariCevabi>('/proses/pano/halkalar') });
  const harita = useMemo(() => (halkaSorgusu.data === undefined ? undefined
    : new Map(halkaSorgusu.data.parcalar.map((p) => [p.malzemeNo, p.halkalar]))), [halkaSorgusu.data]);
  const sutunlar = useMemo(() => [SUTUNLAR[0]!, halkaSutunu(harita, halkaSorgusu.isError), ...SUTUNLAR.slice(1)], [harita, halkaSorgusu.isError]);
  const [arama, aramaYaz] = useAdresAramasi();
  const [suzgec, suzgecYaz] = useState<PanoSuzgeci>('hepsi');
  const satirlar = useMemo(() => panoSuz(veri.satirlar, suzgec, arama), [veri.satirlar, suzgec, arama]);
  const secenekler: TabloSuzgeci[] = PANO_SUZGECLERI.map((x) => ({ deger: x.deger, baslik: `${x.baslik} (${String(panoSay(veri.satirlar, x.deger))})` }));
  const arac: TabloAraci<ProsesPanoSatiri> = {
    arama: { deger: arama, degistir: aramaYaz, etiket: 'Parça ara', yerTutucu: 'Parça kodu ya da adı' },
    suzgec: { etiket: 'Göster', secenekler, secili: suzgec, sec: (d) => { suzgecYaz(d as PanoSuzgeci); } },
    csv: { ad: 'proses-panosu' },
    gorunum: { anahtar: 'proses-panosu' },
  };
  const ozet = [
    { ad: 'Parça', sayi: veri.satirlar.length, ton: 'bilgi' },
    { ad: 'Açık emirde eksik', sayi: panoSay(veri.satirlar, 'emirde-eksik'), ton: 'uyari' },
    { ad: 'Yüksek AP açık', sayi: panoSay(veri.satirlar, 'yuksek-acik'), ton: 'hata' },
    { ad: 'Geciken aksiyon', sayi: panoSay(veri.satirlar, 'aksiyon-geciken'), ton: 'hata' },
    { ad: 'NC onaysız ya da yok', sayi: panoSay(veri.satirlar, 'nc-onaysiz'), ton: 'uyari' },
  ] as const;
  return (
    <>
      <dl className="tc-proses-pano-ozet" aria-label="Proses özeti">
        {ozet.map((o) => <div key={o.ad} data-ton={o.sayi > 0 ? o.ton : 'bilgi'}><dt>{o.ad}</dt><dd>{o.sayi}</dd></div>)}
      </dl>
      {veri.apVarsayilan && (
        <p className="tc-proses-uyari" data-ton="bilgi">
          <Simge ad="help" />Öncelikler el kitabı varsayılan AP tablosuyla hesaplanıyor.
        </p>
      )}
      <details className="tc-proses-pano-anahtar">
        <summary>Zincir halkaları neyi gösterir?</summary>
        <p className="tc-proses-not">
          Soldan sağa: çizim, rota, NC program, takım listesi, bağlama, kurulum, kontrol planı, ilk parça. Yeşil tamam, turuncu eksik, kırmızı yok,
          gri gerekmez ya da kaynak yok. Yanındaki sayı tamam olan halkaların gereken halkalara oranıdır.
        </p>
      </details>
      <Tablo etiket="Proses panosu" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(s) => s.malzeme.no} arac={arac}
        satirSec={(s) => { void git(`${PARCA_DOSYASI_YOLU}?malzemeNo=${String(s.malzeme.no)}`); }}
        bosMesaj={veri.satirlar.length === 0 ? 'Henüz PFMEA, NC programı ya da açık emri olan parça yok.' : 'Bu süzgece uyan parça yok.'} />
      <p className="tc-proses-not">
        Listede PFMEA'sı, NC programı ya da açık üretim emri olan parçalar vardır. Listede olmayan parçayı, açtığınız parça dosyasındaki Parça seçicisinden açabilirsiniz.
      </p>
    </>
  );
}

export function ProsesPanosu() {
  const sorgu = useQuery({ queryKey: anahtarlar.pano(), queryFn: () => api.get<ProsesPanoCevabi>('/proses/pano') });
  return (
    <Kart baslik="Proses panosu" simge="grid">
      <div className="tc-proses">
        {sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
          : sorgu.isError ? <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />
          : <Pano veri={sorgu.data} />}
      </div>
    </Kart>
  );
}
