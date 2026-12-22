import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { DurumKutusu, FiltreCipleri, Menu, Simge, Tablo, useIzgaraListesi, type MenuOgesi } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { istasyonBul } from '../cekirdek/tesis.ts';
import { useTesisSecimi, useYerelSecim } from '../pano/ortak.tsx';
import { useArkon, useSimdi } from '../veri/baglam.ts';
import { BAKISLAR, baslikSatiri, dallar, kutudaMi, kutuGorunumleri, satirlar as satirlariKur, tesiseGore, type Bakis, type Kutu, type KutuGorunumu, type Satir, type Ust } from './kurallar.ts';
import { KUME_ADI, kumeler, kumeSutunlari, seritTonu, sutunlariKur, type Kume } from './sutunlar.tsx';
import { useDar, useUretimPanosu } from './veri.ts';
import './uretim-panosu.css';

// 4714: Üretim'in tek tablosu. Üstte yedi kutu, altta makine (ya da emir, kişi) ve altında işleri. Ekran yalnız okur ve gösterir.
const BAKIS: Readonly<Record<Bakis, { baslik: string; simge: SimgeAdi }>> = { makine: { baslik: 'Makine', simge: 'cube' }, emir: { baslik: 'Emir', simge: 'layers' }, kisi: { baslik: 'Kişi', simge: 'user' } };

// Seçim adreste durur (bağlantı aynı görünümü açar) ve bu cihazda hatırlanır. Art arda iki seçimde ikincisi, adres daha çizilmeden
// birincisinin üstüne yazılır: son yazılan adres burada tutulur, yoksa ilk seçim kaybolur.
function useGorunum(): { bakis: Bakis; kume: Kume; yaz: (ad: 'satirlar' | 'sutunlar', v: string) => void } {
  const [arama, aramaYaz] = useSearchParams();
  const [son, sonYaz] = useYerelSecim<Record<string, string>>('uretimTablo', {});
  const adres = useRef({ arama, son });
  useEffect(() => { adres.current = { arama, son }; }, [arama, son]);
  const oku = <T extends string>(ad: string, gecerli: readonly T[], ilk: T): T => gecerli.find((x) => x === arama.get(ad)) ?? gecerli.find((x) => x === son[ad]) ?? ilk;
  return {
    bakis: oku('satirlar', BAKISLAR, 'makine'), kume: oku('sutunlar', Object.keys(KUME_ADI) as Kume[], 'ozet'),
    yaz: (ad, v) => {
      const y = new URLSearchParams(adres.current.arama);
      y.set(ad, v);
      adres.current = { arama: y, son: { ...adres.current.son, [ad]: v } };
      sonYaz(adres.current.son);
      aramaYaz(y, { replace: true });
    },
  };
}

function Kutular({ l, secili, sec }: { l: readonly KutuGorunumu[]; secili: Kutu | null; sec: (k: Kutu | null) => void }) {
  return (
    <div className="tc-up-ozet" role="group" aria-label="Üretim özeti">
      {l.map((x) => (
        <button key={x.kutu} type="button" aria-pressed={secili === x.kutu} data-ton={x.ton ?? undefined} onClick={() => sec(secili === x.kutu ? null : x.kutu)}>
          <span>{x.ad}</span><b>{x.deger}</b><small>{x.alt}</small>
        </button>
      ))}
    </div>
  );
}

export function UretimPanosu() {
  const { ayarlar } = useArkon();
  const veri = useUretimPanosu();
  const simdi = useSimdi(30_000);
  const [wc] = useTesisSecimi('uretimWc');
  const { bakis, kume: istenenKume, yaz } = useGorunum();
  const cevap = useMemo(() => (veri.data === undefined ? null : tesiseGore(veri.data, wc === '' ? null : (kod) => istasyonBul(ayarlar.tesis, kod).wc === wc)), [veri.data, wc, ayarlar.tesis]);
  const acikKumeler = useMemo(() => (cevap === null ? [] : kumeler(cevap)), [cevap]);
  const kume = acikKumeler.includes(istenenKume) ? istenenKume : 'ozet';
  const [kutu, kutuYaz] = useState<Kutu | null>(null);
  const [degisen, degisenYaz] = useState<ReadonlySet<string>>(new Set());
  const dar = useDar();

  const duz = useMemo((): Satir[] => {
    if (cevap === null) return [];
    const l = satirlariKur(cevap, dallar(cevap, bakis));
    return kutu === null ? l : l.filter(kutudaMi(cevap, kutu));
  }, [cevap, bakis, kutu]);
  const tum = useMemo(() => (cevap === null ? [] : sutunlariKur(cevap, bakis, simdi)), [cevap, bakis, simdi]);
  const sutunlar = useMemo(() => {
    const l = kumeSutunlari(tum, kume);
    // Özet kutularla süzülür; sütun süzgeci ve sıralama öbür kümelerdedir, özet böylece yana kaymadan sığar.
    return kume === 'ozet' ? l.map((s) => ({ ...s, suzgecsiz: true, sirala: false })) : l;
  }, [tum, kume]);
  const izgara = useIzgaraListesi<Satir>({ anahtar: `uretim-tablosu-${kume}`, sutunlar, satirlar: duz, arama: { yerTutucu: 'Makine, emir, parça ara' }, siraDegeri: SIRA });

  // Süzülen ve sıralanan işler dallarına geri toplanır; dalın sırası ilk işinin sırasıdır.
  const { ustler, altlar } = useMemo(() => {
    const g = new Map<string, { ust: Ust; isler: Satir[] }>();
    for (const s of izgara.satirlar) {
      const d = g.get(s.ust.anahtar) ?? { ust: s.ust, isler: [] };
      if (s.is !== null) d.isler.push(s);
      g.set(s.ust.anahtar, d);
    }
    return { ustler: [...g.values()].map((d) => baslikSatiri(d.ust)), altlar: new Map([...g].map(([k, d]) => [k, d.isler])) };
  }, [izgara.satirlar]);

  if (veri.isError && cevap === null) return <DurumKutusu durum="hata" mesaj="Üretim tablosu okunamadı." />;
  if (cevap === null) return <DurumKutusu durum="yukleniyor" />;
  // Telefonda işler kapalı gelir; süzülen listede aranan iş görünsün diye açılır.
  const acikMi = !dar || kutu !== null || izgara.suzuluyor;
  const acik = new Set(ustler.map((s) => s.anahtar).filter((k) => degisen.has(k) !== acikMi));
  const secimler: MenuOgesi[] = [
    ...BAKISLAR.map((b): MenuOgesi => ({ anahtar: b, baslik: `Satırlar: ${BAKIS[b].baslik}`, ...(b === bakis ? { simge: 'check' } : {}), sec: () => yaz('satirlar', b) })),
    ...acikKumeler.map((k): MenuOgesi => ({ anahtar: `k-${k}`, baslik: `Sütunlar: ${KUME_ADI[k]}`, ...(k === kume ? { simge: 'check' } : {}), sec: () => yaz('sutunlar', k) })),
  ];
  // Telefonda iki seçim tek düğmededir: ilk kart ekranın üst yarısında başlar.
  const araclar = dar
    ? <div className="tc-up-secim"><Menu etiket="Satırlar ve sütunlar" simge="grid" metin={`${BAKIS[bakis].baslik} · ${KUME_ADI[kume]}`} ogeler={secimler} /></div>
    : (
      <div className="tc-up-arac">
        <FiltreCipleri<Bakis> etiket="Satırlar" secili={bakis} sec={(b) => yaz('satirlar', b)} secenekler={BAKISLAR.map((b) => ({ deger: b, ...BAKIS[b] }))} />
        <label className="tc-up-kume"><span>Sütunlar</span>
          <select className="tc-alan-kutu" value={kume} onChange={(o) => yaz('sutunlar', o.target.value)}>{acikKumeler.map((k) => <option key={k} value={k}>{KUME_ADI[k]}</option>)}</select>
        </label>
      </div>
    );
  return (
    <section className="tc-up" aria-label="Üretim tablosu">
      {/* Görünen başlık sekmenin adıdır; sayfa adı ekran okuyucu için başlık olarak kalır. */}
      <h2 className="tc-gizli-etiket">Üretim tablosu</h2>
      <Kutular l={kutuGorunumleri(cevap)} secili={kutu} sec={kutuYaz} />
      {veri.isError ? <p className="tc-up-not" role="status"><Simge ad="alert" boyut="k" />Son okuma başarısız; {new Date(cevap.an).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })} hâli gösteriliyor.</p> : null}
      <Tablo<Satir>
        etiket="Üretim" kip="kayit" sutunlar={sutunlar} satirlar={ustler} satirAnahtari={(s) => s.anahtar} {...(kume === 'ozet' ? {} : { izgara: izgara.izgara })}
        satirTuru={(s) => (s.is === null ? 'ust' : 'is')} altSatirlar={(s) => altlar.get(s.anahtar) ?? null}
        acikSatir={{ acik, degistir: (k) => degisenYaz((o) => { const y = new Set(o); if (y.has(k)) y.delete(k); else y.add(k); return y; }) }}
        serit={seritTonu} siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir}
        arac={{ sol: araclar, ...(izgara.arama ? { arama: izgara.arama } : {}), gorunum: izgara.gorunum, csv: { ad: 'uretim-tablosu', satirlar: izgara.satirlar } }}
        bosMesaj={kutu === null && !izgara.suzuluyor ? 'Makine ya da açık iş yok.' : 'Seçime uyan iş yok.'}
      />
      {cevap.makine === null ? null : <p className="tc-up-not"><Simge ad="clock" boyut="k" />OEE bugünün bütün vardiyalarından, OEE sayfasıyla aynı hesapla gelir; Pano sekmesi yalnız süren vardiyayı saydığı için oradaki sayı farklı olabilir.</p>}
    </section>
  );
}

// Ekranda metin olan sütunların sıra değeri.
const SIRA: Readonly<Record<string, (s: Satir) => string | number | null>> = {
  baslar: (s) => s.is?.baslar ?? null, biter: (s) => s.is?.biter ?? null, termin: (s) => s.is?.termin ?? null, adet: (s) => (s.is === null ? null : s.is.adet - s.is.biten),
  sure: (s) => (s.ust.durum?.beri == null ? null : -Date.parse(s.ust.durum.beri)), hazirlik: (s) => (s.hazirlik === null ? null : -s.hazirlik.eksik * 100 - s.hazirlik.uyari), sapma: (s) => s.sapma?.dakika ?? null,
};
