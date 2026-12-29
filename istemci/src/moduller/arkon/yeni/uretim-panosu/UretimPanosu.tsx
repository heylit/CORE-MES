import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Dugme, DurumKutusu, FiltreCipleri, Menu, Simge, Tablo, useIzgaraListesi, type MenuOgesi } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { istasyonBul } from '../cekirdek/tesis.ts';
import { type PaketSekmesi, TABLODAN } from '../hazirlik/HazirlikOzeti.ts';
import { useSoyle, useTesisSecimi, useTvModu, useYerelSecim, VardiyaTanimsiz } from '../pano/ortak.tsx';
import { useArkon, useSimdi } from '../veri/baglam.ts';
import { BAKISLAR, baslamadi, baslikSatiri, dallar, kutuGorunumleri, kutuSatirlari, satirlar as satirlariKur, tesiseGore, yarinaCevir, type Bakis, type Eylem, type Gun, type Kutu, type KutuGorunumu, type Satir, type Ust } from './kurallar.ts';
import { haliSakla, saklananHal, type TabloHali } from './donus.ts';
import { useHazirlikGorunumleri } from './gorunumler.tsx';
import { gonderilir, secilebilirler, seciliKalanlar, secimAmaci, secimOzeti, type SecimAmaci } from './secim.ts';
import { SecimCubugu, secimliSutunlar } from './Secim.tsx';
import { BakimPenceresi, gonderAdresi, hazirlikAdresi, IsPenceresi, MakinePenceresi, SapmaPenceresi, topluAdresi, useGeriCek } from './pencereler.tsx';
import { KUME_ADI, kumeler, kumeSutunlari, seritTonu, sutunlariKur, type Kume } from './sutunlar.tsx';
import { usePaketEkranlariniTazele } from '../hazirlik/paket-tazeligi.ts';
import { useDar, useUretimPanosu, useYarininHedefi } from './veri.ts';
import './uretim-panosu.css';

// 4714: Üretim'in tek tablosu. Üstte yedi kutu, altta makine (ya da emir, kişi) ve altında işleri. Satıra basınca ayrıntısı ve işlemleri
// pencerede açılır; satırdaki düğme sıradaki adımdır.
const GUNLER = [{ deger: 'bugun', baslik: 'Bugün' }, { deger: 'yarin', baslik: 'Yarın' }] as const;
const BAKIS: Readonly<Record<Bakis, { baslik: string; simge: SimgeAdi }>> = { makine: { baslik: 'Makine', simge: 'cube' }, emir: { baslik: 'Emir', simge: 'layers' }, kisi: { baslik: 'Kişi', simge: 'user' } };

// Seçim adreste durur (bağlantı aynı görünümü açar) ve bu cihazda hatırlanır. Art arda iki seçimde ikincisi, adres daha çizilmeden
// birincisinin üstüne yazılır: son yazılan adres burada tutulur, yoksa ilk seçim kaybolur.
const KUMELER = Object.keys(KUME_ADI) as Kume[];
function useGorunum(gonderir: boolean): { bakis: Bakis; kume: Kume; yaz: (ad: 'satirlar' | 'sutunlar', v: string) => void } {
  const [arama, aramaYaz] = useSearchParams();
  const [son, sonYaz] = useYerelSecim<Record<string, string>>('uretimTablo', {});
  const adres = useRef({ arama, son });
  useEffect(() => { adres.current = { arama, son }; }, [arama, son]);
  // 5560: gönderebilen kişide açılış gönderme kümesidir. Eski `sutunlar` seçimi o kişide sayılmaz; bundan sonraki seçim `acilis` adıyla hatırlanır.
  const oku = <T extends string>(ad: string, gecerli: readonly T[], ilk: T): T => gecerli.find((x) => x === arama.get(ad)) ?? gecerli.find((x) => x === son[ad]) ?? ilk;
  return {
    bakis: oku('satirlar', BAKISLAR, 'makine'), kume: KUMELER.find((k) => k === arama.get('sutunlar')) ?? KUMELER.find((k) => k === son['acilis']) ?? (gonderir ? 'gonderme' : KUMELER.find((k) => k === son['sutunlar']) ?? 'ozet'),
    yaz: (ad, v) => {
      const y = new URLSearchParams(adres.current.arama);
      y.set(ad, v);
      adres.current = { arama: y, son: { ...adres.current.son, [ad === 'sutunlar' ? 'acilis' : ad]: v } };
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
          <span>{x.ad}</span><b>{x.deger}</b><small>{x.alt.split('\n').map((s, i) => <span key={s}>{i > 0 ? ' ' : ''}{s}</span>)}</small>
        </button>
      ))}
    </div>
  );
}

export function UretimPanosu() {
  const { ayarlar, acilabilir, saltOkunur, yetkiVar } = useArkon();
  const gezin = useNavigate();
  const { key: yer } = useLocation();
  const [ilk] = useState(() => saklananHal(yer));
  const soyle = useSoyle();
  const veri = useUretimPanosu();
  const [gun, gunYaz] = useState<Gun>(ilk?.gun ?? 'bugun');
  const [tv, tvDegistir] = useTvModu();
  const yarin = useYarininHedefi(gun === 'yarin', veri.data?.tarih ?? tesisGunu(Date.now()));
  const simdi = useSimdi(30_000);
  const [wc] = useTesisSecimi('uretimWc');
  const gonderir = yetkiVar('pkg.publish') && !saltOkunur;
  const { bakis, kume: istenenKume, yaz } = useGorunum(gonderir && acilabilir('hazirlik'));
  const cevap = useMemo(() => {
    if (veri.data === undefined) return null;
    const c = gun === 'yarin' ? yarinaCevir(veri.data, yarin.data?.kaynaklar ?? []) : veri.data;
    return tesiseGore(c, wc === '' ? null : (kod) => istasyonBul(ayarlar.tesis, kod).wc === wc);
  }, [veri.data, gun, yarin.data, wc, ayarlar.tesis]);
  const acikKumeler = useMemo(() => (cevap === null ? [] : kumeler(cevap)), [cevap]);
  // TV makine durumunu gösterir; gönderme sütunları uzaktan izlenen ekran için değildir.
  const kume = acikKumeler.includes(istenenKume) && !(tv && istenenKume === 'gonderme') ? istenenKume : 'ozet';
  const [kutu, kutuYaz] = useState<Kutu | null>(ilk?.kutu ?? null);
  const [degisen, degisenYaz] = useState<ReadonlySet<string>>(ilk?.degisen ?? new Set());
  const [isaretli, isaretliYaz] = useState<ReadonlyMap<number, SecimAmaci>>(ilk?.secim ?? new Map());
  const [suzulen, suzulenYaz] = useState(0);
  const dar = useDar();

  const duz = useMemo((): Satir[] => {
    if (cevap === null) return [];
    return kutuSatirlari(cevap, bakis, kutu, gun);
  }, [cevap, bakis, kutu, gun]);
  // Pencere satırı kimliğiyle tutar: açıkken gelen yeni okuma pencereyi de tazeler, kalkan satırın penceresi kapanır.
  const [pencere, pencereYaz] = useState<{ tur: 'satir'; anahtar: string } | { tur: 'is'; isEmriId: number } | { tur: 'bakim' } | { tur: 'sapma' } | null>(null);
  const tazele = usePaketEkranlariniTazele();
  const topluCekiliyor = useRef(false);
  const geriCek = useGeriCek((cekildi) => { if (cekildi && topluCekiliyor.current) isaretliYaz(new Map()); tazele(); });
  const yetki = useMemo(() => ({ hazirlik: acilabilir('hazirlik') && !saltOkunur, gonder: gonderir, bakim: yetkiVar('maint.work') && !saltOkunur }), [acilabilir, gonderir, yetkiVar, saltOkunur]);
  const yap = useRef<(e: Eylem, s: Satir) => void>(() => undefined);
  yap.current = (e, s) => {
    if (e === 'ariza' || e === 'bakim') pencereYaz({ tur: 'satir', anahtar: s.anahtar });
    else if (s.is === null) return;
    else if (e === 'geri-cek') { topluCekiliyor.current = false; geriCek.sor([s.is.isEmriId]); }
    else if (e === 'gonder') void gezin(gonderAdresi([s.is.isEmriId]), { state: TABLODAN });
    else void gezin(hazirlikAdresi(s.is.isEmriId), { state: TABLODAN });
  };
  const paketAc = useCallback((sekme: PaketSekmesi, s: Satir) => { if (s.is !== null) void gezin(hazirlikAdresi(s.is.isEmriId, sekme), { state: TABLODAN }); }, [gezin]);
  const tum = useMemo(() => (cevap === null ? [] : sutunlariKur(cevap, bakis, simdi, gun, { yetki, yap: (e, s) => yap.current(e, s), paketAc }, kutu)), [cevap, bakis, simdi, gun, yetki, kutu, paketAc]);
  const sutunlar = useMemo(() => {
    const l = kumeSutunlari(tum, kume);
    // Özet kutularla süzülür; sütun süzgeci ve sıralama öbür kümelerdedir, özet böylece yana kaymadan sığar.
    return kume === 'ozet' ? l.map((s) => ({ ...s, suzgecsiz: true, sirala: false })) : l;
  }, [tum, kume]);
  const izgara = useIzgaraListesi<Satir>({ anahtar: `uretim-tablosu-${kume}`, sutunlar, satirlar: duz, arama: { yerTutucu: 'Makine, emir, parça ara' }, siraDegeri: SIRA, ...(ilk === null ? {} : { ilkSuzgec: ilk.suzgec, ilkArama: ilk.arama, ilkSiralama: ilk.siralama }) });
  const gorunumler = useHazirlikGorunumleri(kume === 'hazirlik' && !tv, sutunlar, izgara);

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

  // 5560: kutular her kümede açıktır. Süzgeçle gizlenen ya da artık seçilemeyen iş seçili kalmaz.
  const secimYetkisi = useMemo(() => ({ gonder: yetki.hazirlik && yetki.gonder, duzenle: yetki.hazirlik && yetkiVar('pkg.edit') }), [yetki, yetkiVar]);
  const secilir = (secimYetkisi.gonder || secimYetkisi.duzenle) && !tv && cevap?.hazirlik != null;
  const secenek = useMemo(() => (secilir ? secilebilirler(izgara.satirlar, secimYetkisi) : new Map<number, Satir>()), [secilir, izgara.satirlar, secimYetkisi]);
  const kalan = useMemo(() => seciliKalanlar(isaretli, secenek), [isaretli, secenek]);
  const secili = useMemo(() => new Set(kalan.keys()), [kalan]);
  const gonderilecekler = useMemo(() => (secimYetkisi.gonder ? [...secenek].flatMap(([id, s]) => (gonderilir(s) ? [id] : [])) : []), [secenek, secimYetkisi]);
  const gonderSec = `Gönderilecekleri seç (${String(gonderilecekler.length)})`;
  useEffect(() => {
    if (cevap === null || kalan.size === isaretli.size) return;
    // Bitmiş, başlamış ya da bu arada başkasının gönderdiği (çektiği) iş sessizce düşer; süzgecin gizlediği söylenir.
    const suzulen = secilir ? secilebilirler(satirlariKur(cevap, dallar(cevap, bakis)), secimYetkisi) : new Map<number, Satir>();
    const cikan = seciliKalanlar(isaretli, suzulen).size - kalan.size;
    // Çubuk duruyorsa sayının yanında yazar: bildirim gönder düğmesini örterdi. Telefonda ve çubuk kalkınca bildirimle söylenir.
    if (cikan > 0 && (dar || kalan.size === 0)) soyle(`${String(cikan)} iş süzgeç dışında kaldı, seçimden çıktı`, 'bilgi');
    else if (cikan > 0) suzulenYaz((o) => o + cikan);
    isaretliYaz(kalan);
  }, [cevap, bakis, secilir, secimYetkisi, isaretli, kalan, soyle, dar]);
  const isaretle = useCallback((isler: readonly number[], acik: boolean) => {
    suzulenYaz(0);
    isaretliYaz((o) => {
      const y = new Map(o);
      for (const id of isler) { const s = secenek.get(id); if (acik && s !== undefined) y.set(id, secimAmaci(s)); else y.delete(id); }
      return y;
    });
  }, [secenek]);
  const gosterilen = useMemo(() => (secilir ? secimliSutunlar(sutunlar, { secili, secenek, altlar, yetki: secimYetkisi, isaretle, soyle: (m) => soyle(m, 'bilgi') }) : sutunlar), [secilir, sutunlar, secili, secenek, altlar, secimYetkisi, isaretle, soyle]);

  const hal = useRef<{ yer: string; hal: TabloHali } | null>(null);
  hal.current = { yer, hal: { suzgec: izgara.izgara.suzgec!.degerler, siralama: izgara.siralama, arama: izgara.arama?.deger ?? '', kutu, gun, degisen, secim: isaretli } };
  useEffect(() => () => { if (hal.current !== null) haliSakla(hal.current.yer, hal.current.hal); }, []);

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
  const bakimVar = cevap.bakim !== null || duruslar;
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
        {gorunumler.serit}
        <Tablo<Satir>
          etiket="Üretim" kip="kayit" sutunlar={gosterilen} satirlar={ustler} satirAnahtari={(s) => s.anahtar} {...(kume === 'ozet' ? {} : { izgara: izgara.izgara })}
          satirTuru={(s) => (s.is === null ? 'ust' : 'is')} altSatirlar={(s) => altlar.get(s.anahtar) ?? null}
          satirSec={(s) => { if (s.is === null && s.ust.makine === null && s.ust.istasyon === null) acKapa(s.anahtar); else pencereYaz({ tur: 'satir', anahtar: s.anahtar }); }}
          acikSatir={{ acik, degistir: acKapa }}
          serit={seritTonu} siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir}
          arac={{
            sol: araclar, ...(izgara.arama ? { arama: izgara.arama } : {}), gorunum: izgara.gorunum, csv: { ad: 'uretim-tablosu', satirlar: izgara.satirlar },
            ...(gorunumler.kaydet === null ? {} : { gorunumKaydet: gorunumler.kaydet }),
            // Araç satırı tek sıra kalsın: seyrek kullanılan araçlar menüdedir.
            ...(tv ? {} : { secenekler: [
              ...(dar && bakimVar ? [{ anahtar: 'bakim', baslik: 'Bakım ve planlı duruşlar', simge: 'wrench' as const, sec: () => pencereYaz({ tur: 'bakim' }) }] : []),
              ...(dar ? [] : [{ anahtar: 'tv', baslik: 'TV modu', simge: 'expand' as const, sec: tvDegistir }]),
            ] }),
            sag: tv ? <Dugme simge="expand" onClick={tvDegistir}>TV modundan çık</Dugme> : (
              <>
                {gonderilecekler.length === 0 ? null : (
                  <Dugme simge="check" className="tc-up-gonderilecek" aria-label={gonderSec} title={gonderSec} disabled={gonderilecekler.every((id) => kalan.get(id) === 'gonder')} onClick={() => isaretle(gonderilecekler, true)}>
                    <span>Gönderilecek<span className="tc-up-uzun">leri seç</span> ({gonderilecekler.length})</span>
                  </Dugme>
                )}
                {bakimVar && !dar ? <Dugme simge="wrench" aria-label="Bakım ve planlı duruşlar" title="Bakım ve planlı duruşlar" onClick={() => pencereYaz({ tur: 'bakim' })}>{kume === 'bakim' ? 'Bakım' : undefined}</Dugme> : null}
              </>
            ),
          }}
          bosMesaj={kutu === null && !izgara.suzuluyor ? 'Makine ya da açık iş yok.' : 'Seçime uyan iş yok.'}
        />
        {secili.size === 0 ? null : (
          <SecimCubugu ozet={secimOzeti(kalan, secenek, secimYetkisi)} yetki={secimYetkisi} dar={dar} suzulen={suzulen} bitir={() => isaretle([...secili], false)} gonder={(l) => { void gezin(gonderAdresi(l), { state: TABLODAN }); }}
            cek={(l) => { topluCekiliyor.current = true; geriCek.sor(l); }} doldur={(islem, l) => { void gezin(topluAdresi(islem, l), { state: TABLODAN }); }} />
        )}
        {cevap.makine === null ? null : <p className="tc-up-not"><Simge ad="clock" boyut="k" />OEE bugünün bütün vardiyalarından, OEE sayfasıyla aynı hesapla gelir.</p>}
      </section>
      {secilen === undefined ? null : secilen.is === null
        ? <MakinePenceresi c={cevap} s={secilen} simdi={simdi} kapat={kapat} isAc={(isEmriId) => pencereYaz({ tur: 'is', isEmriId })} />
        : <IsPenceresi c={cevap} s={secilen} kapat={kapat} geriCek={baslamadi(secilen.is) && secilen.hazirlik?.paket === 'published' && gonderir ? () => { topluCekiliyor.current = false; geriCek.sor([secilen.is!.isEmriId]); } : null} />}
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
  gonderme: (s) => s.hazirlik?.gonderim?.an ?? null,
  baslar: (s) => s.is?.baslar ?? null, biter: (s) => s.is?.biter ?? null, termin: (s) => s.is?.termin ?? null, adet: (s) => (s.is === null ? null : s.is.adet - s.is.biten),
  sure: (s) => (s.ust.durum?.beri == null ? null : -Date.parse(s.ust.durum.beri)), hazirlik: hazirlikSirasi, isDurumu: hazirlikSirasi, sapma: (s) => s.sapma?.dakika ?? null,
  yapilan: (s) => s.hedef?.yapilan ?? null,
};
