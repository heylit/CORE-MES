import { useState } from 'react';
import type { KmKontrolAsamasi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import type { PpapIcerik } from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';
import { Dugme, DurumKutusu, IsaretKutusu, Rozet, Tablo, useBildirim, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { asamaAdi } from '../../studyo/kontrol-plani.ts';
import { SinifRozeti } from '../../studyo/SinifRozeti.tsx';
import { DURUMLAR, endeksMetni, yeterlilikKur, type YeterlilikSatiri } from '../../studyo/yeterlilik.ts';
import { YOK, iki, trd } from '../bicim.ts';
import { grrDegeri, MSA_DURUMU, NUMUNE_KARARI, olcumSonucMetni, sinirMetni } from './ppap-kurallari.ts';
import { usePpapOgeIcerigi, usePpapSecimi } from './veri.ts';

// 4206 D1a, D1b: PPAP öğesinin ayrıntısında o adımın gerçek verisi: 1 balon listesi, 7 kontrol planı yayınları (pakete girecek yayın seçilir),
// 8 MSA, 9 boyutsal sonuçlar (pakete girecek numuneler seçilir), 11 ilk proses çalışmaları (Cpk), 14 numuneler.
export const ICERIKLI_OGELER: ReadonlySet<number> = new Set([1, 7, 8, 9, 11, 14]);

type Balon = Extract<PpapIcerik, { tur: 'resim' }>['balonlar'][number];
type Msa = Extract<PpapIcerik, { tur: 'msa' }>['calismalar'][number];
type Numune = Extract<PpapIcerik, { tur: 'numune' }>['numuneler'][number];

const BALON_SUTUNLARI: Sutun<Balon>[] = [
  { anahtar: 'no', baslik: 'Balon', kirilmaz: true, mono: true, hucre: (b) => String(b.no) },
  { anahtar: 'nominal', baslik: 'Ölçü', hucre: (b) => b.nominal, kartta: true },
  { anahtar: 'sinir', baslik: 'Tolerans', kirilmaz: true, hucre: (b) => sinirMetni(b), kartta: true },
  { anahtar: 'tur', baslik: 'Tür', hucre: (b) => b.tur ?? YOK },
  {
    anahtar: 'sinif', baslik: 'Sınıf', kirilmaz: true, csv: (b) => b.sinif ?? (b.kritik ? 'Kritik' : ''),
    hucre: (b) => (b.sinif !== null ? <SinifRozeti sinif={b.sinif} /> : b.kritik ? <SinifRozeti sinif="Kritik" /> : YOK),
  },
];
const MSA_SUTUNLARI: Sutun<Msa>[] = [
  { anahtar: 'balon', baslik: 'Balon', kirilmaz: true, mono: true, hucre: (c) => String(c.balonNo) },
  { anahtar: 'olcu', baslik: 'Ölçü', hucre: (c) => c.olcu ?? 'Balon kaldırıldı', kartta: true },
  { anahtar: 'alet', baslik: 'Alet', hucre: (c) => c.alet ?? YOK },
  {
    anahtar: 'grr', baslik: '%GRR', hizala: 'sag', kirilmaz: true, kartta: true,
    csv: (c) => { const g = grrDegeri(c); return g === null ? '' : `${iki(g.deger)} (${g.taban})`; },
    hucre: (c) => { const g = grrDegeri(c); return g === null ? YOK : <>{iki(g.deger)} <small className="km-ppap-grr-taban">{g.taban}</small></>; },
  },
  { anahtar: 'ndc', baslik: 'ndc', hizala: 'sag', kirilmaz: true, hucre: (c) => (c.ndc === null ? YOK : String(c.ndc)) },
  {
    anahtar: 'durum', baslik: 'Karar', kirilmaz: true, csv: (c) => (c.durum === null ? '' : MSA_DURUMU[c.durum].metin),
    hucre: (c) => (c.durum === null ? <Rozet ton="pasif" gorunum="cizgi">Değerlendirilmedi</Rozet> : <Rozet ton={MSA_DURUMU[c.durum].ton}>{MSA_DURUMU[c.durum].metin}</Rozet>),
  },
  { anahtar: 'tarih', baslik: 'Güncelleme', kirilmaz: true, hucre: (c) => trd(c.guncellendi) },
];
const NUMUNE_SUTUNLARI: Sutun<Numune>[] = [
  { anahtar: 'emir', baslik: 'Emir', kirilmaz: true, mono: true, hucre: (n) => n.emirNo ?? YOK },
  { anahtar: 'op', baslik: 'Op', kirilmaz: true, hucre: (n) => String(n.opNo) },
  { anahtar: 'neden', baslik: 'Neden', hucre: (n) => n.neden, kartta: true },
  { anahtar: 'balon', baslik: 'Ölçüm sayısı', hizala: 'sag', kirilmaz: true, hucre: (n) => String(n.balonSayisi) },
  { anahtar: 'parca', baslik: 'Parça', hizala: 'sag', kirilmaz: true, hucre: (n) => (n.parcaSayisi === null ? YOK : String(n.parcaSayisi)) },
  {
    anahtar: 'karar', baslik: 'Karar', kirilmaz: true, csv: (n) => (n.karar === null ? 'Kararsız' : NUMUNE_KARARI[n.karar].metin),
    hucre: (n) => (n.karar === null ? <Rozet ton="pasif" gorunum="cizgi">Kararsız</Rozet> : <Rozet ton={NUMUNE_KARARI[n.karar].ton}>{NUMUNE_KARARI[n.karar].metin}</Rozet>),
    kartta: true,
  },
  { anahtar: 'tarih', baslik: 'İstendi', kirilmaz: true, hucre: (n) => trd(n.istendi) },
];

type Yayin = Extract<PpapIcerik, { tur: 'kontrol-plani' }>['yayinlar'][number];
type Olcum = Extract<PpapIcerik, { tur: 'boyutsal' }>['olcumler'][number];
type IcerikOf<T extends PpapIcerik['tur']> = Extract<PpapIcerik, { tur: T }>;

const secenMetni = (s: { secenAd: string | null; secildi: string } | null): string | null => (s === null ? null : `Seçen ${s.secenAd ?? YOK} · ${trd(s.secildi)}`);

function useSecimYaz(dosyaId: number, oge: number) {
  const m = usePpapSecimi(dosyaId, oge);
  const { bildir } = useBildirim();
  const yaz = async (kayitlar: number[], surum: number): Promise<void> => {
    try {
      await m.mutateAsync({ kayitlar, surum });
      bildir('tamam', 'Pakete girecek seçim kaydedildi');
    } catch (e) {
      bildir('hata', hataIletisi(e, 'Seçim kaydedilemedi.'));
    }
  };
  return { yaz, mesgul: m.isPending };
}

// Öğe 7: seçim yoksa son yayın pakete girer (saklanmaz); seçimden sonra yayınlanan revizyon seçimi değiştirmez, uyarıyla gösterilir.
function KontrolPlaniIcerigi({ i, dosyaId, surum, yazilir }: { i: IcerikOf<'kontrol-plani'>; dosyaId: number; surum: number; yazilir: boolean }) {
  const { yaz, mesgul } = useSecimYaz(dosyaId, 7);
  const son = i.yayinlar[0]?.revizyon ?? null;
  const pakette = i.seciliRevizyon ?? son;
  const sutunlar: Sutun<Yayin>[] = [
    { anahtar: 'rev', baslik: 'Yayın', kirilmaz: true, mono: true, hucre: (y) => `Rev ${String(y.revizyon)}` },
    { anahtar: 'cizim', baslik: 'Çizim rev', kirilmaz: true, hucre: (y) => y.cizimRevizyonu ?? YOK },
    { anahtar: 'asama', baslik: 'Aşama', hucre: (y) => asamaAdi(y.asama as KmKontrolAsamasi | null), kartta: true },
    { anahtar: 'tarih', baslik: 'Yayın tarihi', kirilmaz: true, hucre: (y) => trd(y.yayin) },
    {
      anahtar: 'paket', baslik: 'Pakette', kirilmaz: true, kartta: true, csv: (y) => (y.revizyon === pakette ? 'Pakete girecek' : ''),
      hucre: (y) => (y.revizyon !== pakette
        ? (yazilir ? <Dugme simge="check" disabled={mesgul} onClick={() => void yaz([y.revizyon], surum)}>Pakete al</Dugme> : '')
        : i.seciliRevizyon === null ? <Rozet ton="bilgi" gorunum="cizgi">Son yayın (seçilmedi)</Rozet> : <Rozet ton="tamam">Pakete girecek</Rozet>),
    },
  ];
  return (
    <>
      {i.seciliRevizyon !== null && son !== null && son > i.seciliRevizyon && (
        <p className="km-ppap-uyari" role="status">Daha yeni yayın var (Rev {son}). Pakete girecek yayın değişmedi; gerekiyorsa yeni yayını alın.</p>
      )}
      {i.kapali && <p className="km-ppap-not">Gönderilen ya da kapanan dosyada seçim değişmez.</p>}
      <Tablo<Yayin> etiket="Kontrol planı yayınları" sutunlar={sutunlar} satirlar={i.yayinlar} satirAnahtari={(y) => y.revizyon}
        serit={(y) => (y.revizyon === pakette ? 'tamam' : null)} bosMesaj="Yayınlanmış kontrol planı yok." />
      {secenMetni(i.secim) && <p className="km-ppap-not">{secenMetni(i.secim)}</p>}
    </>
  );
}

// Öğe 9: numuneler seçilir; seçililerin balon başına son ölçümü, uygunsuz satır işaretli (öğe durumu değişmez; elle işaret ayrıdır).
function BoyutsalIcerik({ i, dosyaId, surum, yazilir }: { i: IcerikOf<'boyutsal'>; dosyaId: number; surum: number; yazilir: boolean }) {
  const { yaz, mesgul } = useSecimYaz(dosyaId, 9);
  const [secim, secimYaz] = useState<ReadonlySet<number>>(() => new Set(i.secili));
  const degisti = secim.size !== i.secili.length || i.secili.some((n) => !secim.has(n));
  const emir = new Map(i.numuneler.map((n) => [n.id, n.emirNo]));
  const degistir = (id: number, acik: boolean) => secimYaz((s) => { const y = new Set(s); if (acik) y.add(id); else y.delete(id); return y; });
  const numuneSutunlari: Sutun<Numune>[] = [
    {
      anahtar: 'sec', baslik: 'Pakette', kirilmaz: true, csv: (n) => (i.secili.includes(n.id) ? 'Seçili' : ''),
      hucre: (n) => (yazilir
        ? <IsaretKutusu etiket="Pakete al" checked={secim.has(n.id)} onChange={(e) => degistir(n.id, e.target.checked)} aria-label={`Numune ${n.emirNo ?? String(n.id)} op ${String(n.opNo)} pakete al`} />
        : i.secili.includes(n.id) ? <Rozet ton="tamam">Seçili</Rozet> : ''),
    },
    ...NUMUNE_SUTUNLARI.filter((x) => x.anahtar !== 'balon' && x.anahtar !== 'parca'),
  ];
  const olcumSutunlari: Sutun<Olcum>[] = [
    { anahtar: 'numune', baslik: 'Numune', kirilmaz: true, mono: true, hucre: (o) => emir.get(o.numuneId) ?? `#${String(o.numuneId)}` },
    { anahtar: 'balon', baslik: 'Balon', kirilmaz: true, mono: true, hucre: (o) => (o.balonNo === null ? YOK : String(o.balonNo)) },
    { anahtar: 'nominal', baslik: 'Ölçü', hucre: (o) => o.nominal ?? YOK, kartta: true },
    { anahtar: 'sinir', baslik: 'Tolerans', kirilmaz: true, hucre: (o) => sinirMetni(o) },
    { anahtar: 'olculen', baslik: 'Ölçülen', hizala: 'sag', kirilmaz: true, mono: true, hucre: (o) => olcumSonucMetni(o), kartta: true },
    {
      anahtar: 'sonuc', baslik: 'Sonuç', kirilmaz: true, kartta: true, csv: (o) => (o.uygun ? 'Uygun' : 'Uygun değil'),
      hucre: (o) => (o.uygun ? <Rozet ton="tamam">Uygun</Rozet> : <Rozet ton="hata">Uygun değil</Rozet>),
    },
  ];
  return (
    <>
      {i.kapali && <p className="km-ppap-not">Gönderilen ya da kapanan dosyada seçim değişmez.</p>}
      <h4 className="km-ppap-alt-baslik">Numuneler: pakete girecekleri işaretleyin</h4>
      <Tablo<Numune> etiket="Numuneler" sutunlar={numuneSutunlari} satirlar={i.numuneler} satirAnahtari={(n) => n.id}
        serit={(n) => (i.secili.includes(n.id) ? 'tamam' : null)} bosMesaj="Bu resmin balonları için istenmiş numune yok." />
      {yazilir && i.numuneler.length > 0 && (
        <div className="km-ppap-secim">
          <span className="km-ppap-not">{secim.size} numune seçili</span>
          <Dugme tur="birincil" simge="check" disabled={!degisti || secim.size === 0 || mesgul} yukleniyor={mesgul}
            onClick={() => void yaz([...secim], surum)}>Seçimi kaydet</Dugme>
        </div>
      )}
      {secenMetni(i.secim) && <p className="km-ppap-not">{secenMetni(i.secim)}</p>}
      <h4 className="km-ppap-alt-baslik">Seçili numunelerin ölçümleri</h4>
      {i.secili.length === 0
        ? <p className="km-ppap-not">Pakete girecek numune seçilmedi.</p>
        : <Tablo<Olcum> etiket="Boyutsal sonuçlar" sutunlar={olcumSutunlari} satirlar={i.olcumler} satirAnahtari={(o) => `${String(o.numuneId)}-${String(o.balonNo)}`}
            serit={(o) => (o.uygun ? null : 'hata')} bosMesaj="Seçili numunelerde ölçüm yok." />}
    </>
  );
}

const YETERLILIK_SUTUNLARI: Sutun<YeterlilikSatiri>[] = [
  { anahtar: 'no', baslik: 'Balon', kirilmaz: true, mono: true, hucre: (s) => String(s.no) },
  { anahtar: 'olcu', baslik: 'Ölçü', hucre: (s) => s.olcu, kartta: true },
  { anahtar: 'sinif', baslik: 'Sınıf', kirilmaz: true, csv: (s) => s.sinif ?? '', hucre: (s) => (s.sinif === null ? YOK : <SinifRozeti sinif={s.sinif} />) },
  { anahtar: 'tolerans', baslik: 'Tolerans', kirilmaz: true, hucre: (s) => s.tolerans || YOK },
  { anahtar: 'n', baslik: 'n', hizala: 'sag', kirilmaz: true, hucre: (s) => `${String(s.n)}${s.kirpildi ? ' (son)' : ''}` },
  { anahtar: 'cp', baslik: 'Cp', hizala: 'sag', kirilmaz: true, hucre: (s) => endeksMetni(s.cp) },
  { anahtar: 'cpk', baslik: 'Cpk', hizala: 'sag', kirilmaz: true, hucre: (s) => endeksMetni(s.cpk), kartta: true },
  { anahtar: 'ppk', baslik: 'Ppk', hizala: 'sag', kirilmaz: true, hucre: (s) => endeksMetni(s.ppk), kartta: true },
  {
    anahtar: 'durum', baslik: 'Durum', kirilmaz: true, kartta: true, csv: (s) => DURUMLAR[s.durum].ad,
    hucre: (s) => <Rozet ton={DURUMLAR[s.durum].ton}>{DURUMLAR[s.durum].ad}</Rozet>,
  },
];

export function OgeIcerigi({ dosyaId, oge, surum, yazilir }: { dosyaId: number; oge: number; surum: number; yazilir: boolean }) {
  const sorgu = usePpapOgeIcerigi(dosyaId, oge, ICERIKLI_OGELER.has(oge));
  if (!ICERIKLI_OGELER.has(oge)) return null;
  if (sorgu.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (sorgu.isError) return <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => void sorgu.refetch()} />;
  const i = sorgu.data.icerik;
  return (
    <section className="km-ppap-icerik" aria-label="Öğenin verisi">
      {i.tur === 'resim' && (
        <Tablo<Balon> etiket="Balon listesi" sutunlar={BALON_SUTUNLARI} satirlar={i.balonlar} satirAnahtari={(b) => b.no}
          bosMesaj="Bu resimde balon yok." />
      )}
      {i.tur === 'msa' && (
        <Tablo<Msa> etiket="MSA çalışmaları" sutunlar={MSA_SUTUNLARI} satirlar={i.calismalar} satirAnahtari={(c) => c.id}
          bosMesaj="Bu resimde MSA çalışması yok." />
      )}
      {i.tur === 'kontrol-plani' && <KontrolPlaniIcerigi i={i} dosyaId={dosyaId} surum={surum} yazilir={yazilir && !i.kapali} />}
      {i.tur === 'boyutsal' && <BoyutsalIcerik key={i.secili.join(',')} i={i} dosyaId={dosyaId} surum={surum} yazilir={yazilir && !i.kapali} />}
      {i.tur === 'yeterlilik' && (
        <Tablo<YeterlilikSatiri> etiket="İlk proses çalışmaları" sutunlar={YETERLILIK_SUTUNLARI} satirlar={yeterlilikKur({ balonlar: i.balonlar }, i.olcumler, i.esikler)}
          satirAnahtari={(s) => s.no} bosMesaj="Bu resimde balon yok." />
      )}
      {i.tur === 'yeterlilik' && i.balonlar.length > 0 && <p className="km-ppap-not">Özel sınıflı balonlar (CC, KK, SC, İç önemli) önce, sonra balon sırası.</p>}
      {i.tur === 'numune' && (
        <Tablo<Numune> etiket="Numuneler" sutunlar={NUMUNE_SUTUNLARI} satirlar={i.numuneler} satirAnahtari={(n) => n.id}
          bosMesaj="Bu resmin balonları için istenmiş numune yok." />
      )}
    </section>
  );
}
