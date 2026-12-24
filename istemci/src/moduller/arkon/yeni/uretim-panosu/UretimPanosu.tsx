import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Dugme, DurumKutusu, FiltreCipleri, Menu, Simge, Tablo, useIzgaraListesi, type MenuOgesi } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { HazirlikMaddesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { istasyonBul } from '../cekirdek/tesis.ts';
import { TABLODAN } from '../hazirlik/HazirlikOzeti.ts';
import { useTesisSecimi, useTvModu, useYerelSecim, VardiyaTanimsiz } from '../pano/ortak.tsx';
import { useArkon, useSimdi } from '../veri/baglam.ts';
import { BAKISLAR, baslikSatiri, dallar, kutuGorunumleri, kutuSatirlari, satirlar as satirlariKur, tesiseGore, yarinaCevir, type Bakis, type Eylem, type Gun, type Kutu, type KutuGorunumu, type Satir, type Ust } from './kurallar.ts';
import { BakimPenceresi, gonderAdresi, hazirlikAdresi, IsPenceresi, MakinePenceresi, SapmaPenceresi, useGeriCek } from './pencereler.tsx';
import { KUME_ADI, kumeler, kumeSutunlari, seritTonu, sutunlariKur, type Kume } from './sutunlar.tsx';
import { URETIM_PANOSU, useDar, useUretimPanosu, useYarininHedefi } from './veri.ts';
import './uretim-panosu.css';

// 4714: Üretim'in tek tablosu. Üstte yedi kutu, altta makine (ya da emir, kişi) ve altında işleri. Satıra basınca ayrıntısı ve işlemleri
// pencerede açılır; satırdaki düğme sıradaki adımdır.
const GUNLER = [{ deger: 'bugun', baslik: 'Bugün' }, { deger: 'yarin', baslik: 'Yarın' }] as const;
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
  const { ayarlar, acilabilir, saltOkunur, yetkiVar } = useArkon();
  const gezin = useNavigate();
  const onbellek = useQueryClient();
  const veri = useUretimPanosu();
  const [gun, gunYaz] = useState<Gun>('bugun');
  const [tv, tvDegistir] = useTvModu();
  const yarin = useYarininHedefi(gun === 'yarin', veri.data?.tarih ?? tesisGunu(Date.now()));
  const simdi = useSimdi(30_000);
  const [wc] = useTesisSecimi('uretimWc');
  const { bakis, kume: istenenKume, yaz } = useGorunum();
  const cevap = useMemo(() => {
    if (veri.data === undefined) return null;
    const c = gun === 'yarin' ? yarinaCevir(veri.data, yarin.data?.kaynaklar ?? []) : veri.data;
    return tesiseGore(c, wc === '' ? null : (kod) => istasyonBul(ayarlar.tesis, kod).wc === wc);
  }, [veri.data, gun, yarin.data, wc, ayarlar.tesis]);
  const acikKumeler = useMemo(() => (cevap === null ? [] : kumeler(cevap)), [cevap]);
  const kume = acikKumeler.includes(istenenKume) ? istenenKume : 'ozet';
  const [kutu, kutuYaz] = useState<Kutu | null>(null);
  const [degisen, degisenYaz] = useState<ReadonlySet<string>>(new Set());
  const dar = useDar();

  const duz = useMemo((): Satir[] => {
    if (cevap === null) return [];
    return kutuSatirlari(cevap, bakis, kutu, gun);
  }, [cevap, bakis, kutu, gun]);
  // Pencere satırı kimliğiyle tutar: açıkken gelen yeni okuma pencereyi de tazeler, kalkan satırın penceresi kapanır.
  const [pencere, pencereYaz] = useState<{ tur: 'satir'; anahtar: string } | { tur: 'is'; isEmriId: number } | { tur: 'bakim' } | { tur: 'sapma' } | null>(null);
  const tazele = useCallback(() => { void onbellek.invalidateQueries({ queryKey: URETIM_PANOSU }); }, [onbellek]);
  const geriCek = useGeriCek(tazele);
  const gonderir = yetkiVar('pkg.publish') && !saltOkunur;
  const yetki = useMemo(() => ({ hazirlik: acilabilir('hazirlik') && !saltOkunur, gonder: gonderir, bakim: yetkiVar('maint.work') && !saltOkunur }), [acilabilir, gonderir, yetkiVar, saltOkunur]);
  const yap = useRef<(e: Eylem, s: Satir) => void>(() => undefined);
  yap.current = (e, s) => {
    if (e === 'ariza' || e === 'bakim') pencereYaz({ tur: 'satir', anahtar: s.anahtar });
    else if (s.is === null) return;
    else if (e === 'geri-cek') geriCek.sor(s.is.isEmriId);
    else if (e === 'gonder') void gezin(gonderAdresi(s.is.isEmriId));
    else void gezin(hazirlikAdresi(s.is.isEmriId), { state: TABLODAN });
  };
  const maddeAc = useCallback((m: HazirlikMaddesi, s: Satir) => { if (s.is !== null) void gezin(hazirlikAdresi(s.is.isEmriId, m), { state: TABLODAN }); }, [gezin]);
  const tum = useMemo(() => (cevap === null ? [] : sutunlariKur(cevap, bakis, simdi, gun, { yetki, yap: (e, s) => yap.current(e, s), maddeAc }, kutu)), [cevap, bakis, simdi, gun, yetki, kutu, maddeAc]);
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
    ...(dar && cevap.hedef !== null ? GUNLER.map((g): MenuOgesi => ({ anahtar: g.deger, baslik: `Hedef: ${g.baslik}`, ...(g.deger === gun ? { simge: 'check' } : {}), sec: () => gunYaz(g.deger) })) : []),
  ];
  const duruslar = yetkiVar('down.edit') || acilabilir('planlama');
  // Telefonda iki seçim tek düğmededir: ilk kart ekranın üst yarısında başlar.
  const araclar = dar
    ? <div className="tc-up-secim"><Menu etiket="Satırlar ve sütunlar" simge="grid" metin={`${BAKIS[bakis].baslik} · ${KUME_ADI[kume]}${gun === 'yarin' ? ' · Yarın' : ''}`} ogeler={secimler} /></div>
    : (
      <div className="tc-up-arac">
        <FiltreCipleri<Bakis> etiket="Satırlar" secili={bakis} sec={(b) => yaz('satirlar', b)} secenekler={BAKISLAR.map((b) => ({ deger: b, ...BAKIS[b] }))} />
        <label className="tc-up-kume"><span>Sütunlar</span>
          <select className="tc-alan-kutu" value={kume} onChange={(o) => yaz('sutunlar', o.target.value)}>{acikKumeler.map((k) => <option key={k} value={k}>{KUME_ADI[k]}</option>)}</select>
        </label>
        {cevap.hedef === null ? null : <FiltreCipleri<Gun> etiket="Hedef günü" secili={gun} sec={gunYaz} secenekler={GUNLER} />}
      </div>
    );
  const acKapa = (k: string) => degisenYaz((o) => { const y = new Set(o); if (y.has(k)) y.delete(k); else y.add(k); return y; });
  const hepsi = pencere?.tur !== 'is' && pencere?.tur !== 'satir' ? [] : [...satirlariKur(cevap, dallar(cevap, bakis)), ...(bakis === 'makine' ? [] : satirlariKur(cevap, dallar(cevap, 'makine')))];
  const secilen = pencere?.tur === 'is' ? hepsi.find((s) => s.is?.isEmriId === pencere.isEmriId) : pencere?.tur === 'satir' ? hepsi.find((s) => s.anahtar === pencere.anahtar) ?? dalSatiri(hepsi, pencere.anahtar) : undefined;
  const kapat = () => pencereYaz(null);
  return (
    <div className="tc-ay-tv-kap" data-tv={tv || undefined}>
      <section className="tc-up" aria-label="Üretim tablosu">
        {/* Görünen başlık sekmenin adıdır; sayfa adı ekran okuyucu için başlık olarak kalır. */}
        <h2 className="tc-gizli-etiket">Üretim tablosu</h2>
        {ayarlar.vardiyalar.length === 0 ? <VardiyaTanimsiz /> : null}
        <Kutular l={kutuGorunumleri(cevap, gun)} secili={kutu} sec={kutuYaz} />
        {kutu === 'sapma' && cevap.sapma !== null && !tv ? <div className="tc-up-dugmeler"><Dugme simge="flag" onClick={() => pencereYaz({ tur: 'sapma' })}>Açık sapmaları listele ({cevap.sapma.olaylar.length + cevap.sapma.eksikIsler.length})</Dugme></div> : null}
        {veri.isError ? <p className="tc-up-not" role="status"><Simge ad="alert" boyut="k" />Son okuma başarısız; {new Date(cevap.an).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })} hâli gösteriliyor.</p> : null}
        {gun === 'yarin' ? <p className="tc-up-not" role="status"><Simge ad={yarin.isError ? 'alert' : 'clock'} boyut="k" />{yarin.isError ? 'Yarının hedefi okunamadı.' : yarin.data === undefined ? 'Yarının hedefi okunuyor.' : 'Hedef yarının planındandır; durum, sıra ve hazırlık şu anı gösterir.'}</p> : null}
        <Tablo<Satir>
          etiket="Üretim" kip="kayit" sutunlar={sutunlar} satirlar={ustler} satirAnahtari={(s) => s.anahtar} {...(kume === 'ozet' ? {} : { izgara: izgara.izgara })}
          satirTuru={(s) => (s.is === null ? 'ust' : 'is')} altSatirlar={(s) => altlar.get(s.anahtar) ?? null}
          satirSec={(s) => { if (s.is === null && s.ust.makine === null && s.ust.istasyon === null) acKapa(s.anahtar); else pencereYaz({ tur: 'satir', anahtar: s.anahtar }); }}
          acikSatir={{ acik, degistir: acKapa }}
          serit={seritTonu} siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir}
          arac={{
            sol: araclar, ...(izgara.arama ? { arama: izgara.arama } : {}), gorunum: izgara.gorunum, csv: { ad: 'uretim-tablosu', satirlar: izgara.satirlar },
            sag: tv ? <Dugme simge="expand" onClick={tvDegistir}>TV modundan çık</Dugme> : (
              <>
                {cevap.bakim !== null || duruslar ? <Dugme simge="wrench" aria-label="Bakım ve planlı duruşlar" title="Bakım ve planlı duruşlar" onClick={() => pencereYaz({ tur: 'bakim' })}>{kume === 'bakim' ? 'Bakım' : undefined}</Dugme> : null}
                {dar ? null : <Dugme simge="expand" aria-label="TV modu" title="TV modu" onClick={tvDegistir} />}
              </>
            ),
          }}
          bosMesaj={kutu === null && !izgara.suzuluyor ? 'Makine ya da açık iş yok.' : 'Seçime uyan iş yok.'}
        />
        {cevap.makine === null ? null : <p className="tc-up-not"><Simge ad="clock" boyut="k" />OEE bugünün bütün vardiyalarından, OEE sayfasıyla aynı hesapla gelir.</p>}
      </section>
      {secilen === undefined ? null : secilen.is === null
        ? <MakinePenceresi c={cevap} s={secilen} simdi={simdi} kapat={kapat} isAc={(isEmriId) => pencereYaz({ tur: 'is', isEmriId })} />
        : <IsPenceresi c={cevap} s={secilen} kapat={kapat} geriCek={secilen.is.durum === 'bekliyor' && secilen.hazirlik?.paket === 'published' && gonderir ? () => geriCek.sor(secilen.is!.isEmriId) : null} />}
      {pencere?.tur === 'bakim' ? <BakimPenceresi bakim={cevap.bakim !== null} durus={duruslar} kapat={kapat} /> : null}
      {pencere?.tur === 'sapma' && cevap.sapma !== null ? <SapmaPenceresi sapma={cevap.sapma} kapat={kapat} /> : null}
      {geriCek.pencere}
    </div>
  );
}
const dalSatiri = (l: readonly Satir[], anahtar: string): Satir | undefined => { const u = l.find((s) => s.ust.anahtar === anahtar)?.ust; return u === undefined ? undefined : baslikSatiri(u); };

const hazirlikSirasi = (s: Satir): number | null => (s.hazirlik === null ? null : -s.hazirlik.eksik * 100 - s.hazirlik.uyari);
// Ekranda metin olan sütunların sıra değeri.
const SIRA: Readonly<Record<string, (s: Satir) => string | number | null>> = {
  baslar: (s) => s.is?.baslar ?? null, biter: (s) => s.is?.biter ?? null, termin: (s) => s.is?.termin ?? null, adet: (s) => (s.is === null ? null : s.is.adet - s.is.biten),
  sure: (s) => (s.ust.durum?.beri == null ? null : -Date.parse(s.ust.durum.beri)), hazirlik: hazirlikSirasi, isDurumu: hazirlikSirasi, sapma: (s) => s.sapma?.dakika ?? null,
  yapilan: (s) => s.hedef?.yapilan ?? null,
};
