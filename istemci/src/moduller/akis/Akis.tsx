import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type {
  EmirAkisiCevabi, EmirListesiCevabi, HammaddePartisi, Olcu, Serit, StatuKalisi,
} from '#paylasilan/sozlesme/akis.ts';
import { Dugme, DurumKutusu, FiltreCipleri, Girdi, Kart, Rozet, Sayfalama, SayiKarti, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, ApiHatasi, hataIletisi } from '../../ortak/veri/api.ts';
import { EMIR_DURUMU } from '#paylasilan/sozlesme/emir-durumu.ts';
import { ustKayitAdetMetni } from '#paylasilan/sozlesme/ust-kayit-listesi.ts';
import { sorguMetni, useListeDurumu } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { TARIHLER_TUTMUYOR, tarihMetni, tarihSaatMetni, zamanMetni } from '../../ortak/veri/zaman-metni.ts';
import { BOLUM_ADLARI, BOLUM_SIRASI, eksen, parcalar, sureMetni, yolculukDagilimi, yuzdeMetni } from './gorunum.ts';
import { AdimCubuklari, BilesimLejanti, bilesimBasligi, KilometreTaslari, SureCubugu } from './Bilesim.tsx';
import './akis.css';

type EmirSatiri = EmirListesiCevabi['satirlar'][number];

const olcuMetni = (o: Olcu): string => (o.ters === true ? TARIHLER_TUTMUYOR : o.dk === null ? 'Veri yok' : `${sureMetni(o.dk)}${o.acik ? ' (sürüyor)' : ''}`);
const olcuCsv = (o: Olcu): string | number => (o.ters === true ? TARIHLER_TUTMUYOR : o.dk ?? '');

const EMIR_SUTUNLARI: readonly Sutun<EmirSatiri>[] = [
  { anahtar: 'no', baslik: 'Emir', mono: true, kirilmaz: true, hucre: (e) => <Link to={`/akis/${String(e.id)}`}>{e.emirNo}</Link> },
  { anahtar: 'durum', baslik: 'Durum', hucre: (e) => <Rozet ton={EMIR_DURUMU[e.durum].ton}>{EMIR_DURUMU[e.durum].etiket}</Rozet> },
  // 4079: akış ölçüleri sunucuda sayfa başına hesaplanır; liste sayfalı olduğu için sıralanmaz.
  { anahtar: 'dagilim', baslik: 'Süre nereye gitti', kartta: true, kartTamSatir: true, suzgecsiz: true, csv: false,
    hucre: (e) => { const p = parcalar(e.ozet.dagilim); return p.length === 0 ? <span className="tc-akis-not">Zaman kaydı yok</span> : <SureCubugu parcalar={p} etiket={e.emirNo} />; } },
  { anahtar: 'uctanUca', baslik: 'Uçtan uca', hizala: 'sag', kirilmaz: true, kartta: true, suzgecsiz: true,
    hucre: (e) => olcuMetni(e.ozet.uctanUca), csv: (e) => olcuCsv(e.ozet.uctanUca) },
  { anahtar: 'uretimAkis', baslik: 'Üretim akışı', hizala: 'sag', kirilmaz: true, kartta: true, suzgecsiz: true,
    hucre: (e) => olcuMetni(e.ozet.uretimAkis), csv: (e) => olcuCsv(e.ozet.uretimAkis) },
  { anahtar: 'verim', baslik: 'Akış verimi', hizala: 'sag', kirilmaz: true, kartta: true, suzgecsiz: true,
    hucre: (e) => (e.ozet.akisVerimi === null ? '–' : yuzdeMetni(e.ozet.akisVerimi)), csv: (e) => e.ozet.akisVerimi ?? '' },
  { anahtar: 'enUzun', baslik: 'En uzun bekleme', kirilmaz: true, suzgecsiz: true,
    hucre: (e) => (e.ozet.enUzunBekleme === null ? '–' : <span className="tc-akis-enuzun">OP{e.ozet.enUzunBekleme.opNo} · {sureMetni(e.ozet.enUzunBekleme.dk)}</span>),
    csv: (e) => (e.ozet.enUzunBekleme === null ? '' : `OP${String(e.ozet.enUzunBekleme.opNo)} ${String(e.ozet.enUzunBekleme.dk)}`) },
  { anahtar: 'urun', baslik: 'Ürün', kartta: true, kes: true, hucre: (e) => e.urun },
  // 4388: dağıtılmış ana emir 0 adet değil, partileriyle.
  { anahtar: 'adet', baslik: 'Adet', hizala: 'sag', hucre: (e) => ustKayitAdetMetni(e) ?? e.adet, csv: (e) => e.adet },
  { anahtar: 'teslim', baslik: 'Teslim', kirilmaz: true, hucre: (e) => tarihMetni(e.teslim), csv: (e) => e.teslim ?? '' },
];
const IZGARA = 'akis-emirler';

// Sözleşmedeki EMIR_ARAMA_SINIRI; sözleşme zod taşıdığı için istemci değer olarak ithal edemez.
const ARAMA_SINIRI = 100;
const GOSTER = [{ deger: 'baslamis', baslik: 'Başlamış ve biten' }, { deger: 'hepsi', baslik: 'Hepsi' }] as const;

// Liste sunucuda sayfalanır ve aranır (AKS-5 a); sayfa ve arama adreste durur, geri tuşu listeyi olduğu yere getirir.
export function AkisEmirleri() {
  const git = useNavigate();
  const liste = useListeDurumu({
    suzgecler: { ara: '', goster: 'baslamis' as 'baslamis' | 'hepsi' }, suzgecDegerleri: { goster: ['baslamis', 'hepsi'] }, adres: true,
  });
  const { goster } = liste.suzgecler;
  const [ara, araYaz] = useState(liste.suzgecler.ara);
  useEffect(() => {
    const t = setTimeout(() => { if (ara !== liste.suzgecler.ara) liste.suzgecDegistir({ ara }); }, 300);
    return () => clearTimeout(t);
  }, [ara]);
  const l = useQuery({
    queryKey: [...anahtarlar.emirler, liste.sorgu],
    queryFn: () => api.get<EmirListesiCevabi>(`/akis/emirler${sorguMetni(liste.sorgu)}`),
    placeholderData: keepPreviousData,
  });
  useEffect(() => { if (l.data) liste.sayfaEsitle(l.data.sayfa, liste.sorgu.sayfa); }, [l.data]);
  return (
    <div className="tc-akis-sayfa">
      <p className="tc-akis-aciklama">Bir emri seçin: hammaddenin gelişinden sevke kadar her adımın bekleme, hazırlık, işleme ve duruş süreleri.</p>
      <Girdi etiket="Emir ya da ürün ara" value={ara} maxLength={ARAMA_SINIRI} onChange={(e) => araYaz(e.target.value)} />
      <FiltreCipleri etiket="Emir durumu" secenekler={GOSTER} secili={goster} sec={(g) => liste.suzgecDegistir({ goster: g })} />
      {l.isPending && <DurumKutusu durum="yukleniyor" />}
      {l.isError && <Hata hata={l.error} ekranIletisi="Emir listesi alınamadı." yenile={() => { void l.refetch(); }} />}
      {l.data && (
        <>
          <Tablo etiket="Üretim emirleri" kip="kayit" sabitSira izgara={{ anahtar: IZGARA }} arac={{ gorunum: { anahtar: IZGARA }, csv: { ad: 'akis-suresi' } }}
            sutunlar={EMIR_SUTUNLARI} satirlar={l.data.satirlar} satirAnahtari={(e) => e.id}
            satirSec={(e) => { void git(`/akis/${String(e.id)}`); }} bosMesaj={goster === 'hepsi' ? 'Emir yok' : 'Başlamış ya da biten emir bulunamadı.'}
            bosEylem={goster === 'hepsi' ? undefined : <Dugme onClick={() => { liste.suzgecDegistir({ goster: 'hepsi' }); }}>Hepsine bak</Dugme>} />
          <div className="tc-akis-lejant-liste"><Lejant hammadde /></div>
          <Sayfalama sayfa={l.data.sayfa} sayfaBoyu={l.data.sayfaBoyu} toplam={l.data.toplam} degistir={liste.sayfaDegistir} satirSayisi={l.data.satirlar.length} />
        </>
      )}
    </div>
  );
}

function Lejant({ hammadde = false }: { hammadde?: boolean }) {
  return (
    <div className="tc-akis-lejant" aria-hidden="true">
      {hammadde && <span><svg viewBox="0 0 10 6"><rect className="tc-akis-bolum-hammadde" width={10} height={6} /></svg>Hammadde bekleme</span>}
      {BOLUM_SIRASI.map((t) => (
        <span key={t}><svg viewBox="0 0 10 6"><rect className={`tc-akis-bolum-${t}`} width={10} height={6} /></svg>{BOLUM_ADLARI[t]}</span>
      ))}
    </div>
  );
}

function Seritler({ seritler }: { seritler: readonly Serit[] }) {
  const e = eksen(seritler.flatMap((s) => s.bolumler));
  if (e === null) return <p className="tc-akis-not">Bu emirde henüz zaman kaydı yok.</p>;
  return (
    <div className="tc-akis-serit" role="group" aria-label="Emir yolculuğu şeridi">
      {seritler.map((s) => (
        <div key={s.anahtar} className="tc-akis-serit-satir">
          <div className="tc-akis-serit-ad"><b>{s.baslik}</b>{s.altBaslik !== null && <small>{s.altBaslik}</small>}</div>
          <svg className="tc-akis-serit-iz" viewBox="0 0 100 10" preserveAspectRatio="none" role="img"
            aria-label={`${s.baslik}: ${s.bolumler.map((b) => BOLUM_ADLARI[b.tur]).join(', ') || 'kayıt yok'}`}>
            {s.bolumler.map((b) => (
              <rect key={`${b.tur}-${b.baslangic}`} className={`tc-akis-bolum-${b.tur}${b.acik ? ' tc-akis-bolum-acik' : ''}`}
                x={e.x(b.baslangic)} width={Math.max(0.4, e.x(b.bitis) - e.x(b.baslangic))} y={1.5} height={7}>
                <title>{`${BOLUM_ADLARI[b.tur]}: ${zamanMetni(b.baslangic)} – ${b.acik ? 'sürüyor' : zamanMetni(b.bitis)} · ${sureMetni((Date.parse(b.bitis) - Date.parse(b.baslangic)) / 60_000)}`}</title>
              </rect>
            ))}
          </svg>
        </div>
      ))}
      <div className="tc-akis-serit-satir">
        <span />
        <div className="tc-akis-serit-eksen"><span>{zamanMetni(new Date(e.bas).toISOString())}</span><span>{zamanMetni(new Date(e.bit).toISOString())}</span></div>
      </div>
    </div>
  );
}

const STATU_SUTUNLARI: readonly Sutun<StatuKalisi>[] = [
  { anahtar: 'ad', baslik: 'Statü', hucre: (s) => <>{s.ad} {s.tur !== null && <Rozet ton="bilgi">{s.tur}</Rozet>}</> },
  { anahtar: 'giren', baslik: 'Giren', hizala: 'sag', hucre: (s) => s.girenAdet },
  { anahtar: 'cikan', baslik: 'Tüketilen', hizala: 'sag', hucre: (s) => s.cikanAdet },
  { anahtar: 'bekleyen', baslik: 'Bekleyen', hizala: 'sag', hucre: (s) => s.bekleyenAdet },
  { anahtar: 'ortalama', baslik: 'Ortalama kalış', hizala: 'sag', hucre: (s) => sureMetni(s.ortalamaKalisDk) },
  { anahtar: 'enuzun', baslik: 'En uzun', hizala: 'sag', hucre: (s) => sureMetni(s.enUzunKalisDk) },
  { anahtar: 'eski', baslik: 'En eski bekleyen', hizala: 'sag', hucre: (s) => sureMetni(s.enEskiBekleyenDk) },
];

const HAMMADDE_SUTUNLARI: readonly Sutun<HammaddePartisi>[] = [
  { anahtar: 'lot', baslik: 'Lot', mono: true, hucre: (h) => h.lotNo ?? `Parti ${String(h.partiId)}` },
  { anahtar: 'kabul', baslik: 'Mal kabul', kirilmaz: true, hucre: (h) => tarihSaatMetni(h.malKabul) },
  { anahtar: 'kullanim', baslik: 'İlk kullanım', kirilmaz: true, hucre: (h) => tarihSaatMetni(h.kullanim) },
  { anahtar: 'bekleme', baslik: 'Depoda bekleme', hizala: 'sag', hucre: (h) => (h.ters === true ? TARIHLER_TUTMUYOR : sureMetni(h.beklemeDk)) },
];

function Yolculuk({ a }: { a: EmirAkisiCevabi }) {
  const { olculer: o } = a;
  const bilesim = parcalar(yolculukDagilimi(o, a.adimlar));
  return (
    <div className="tc-akis-sayfa">
      <div className="tc-akis-bas">
        <h2 className="tc-akis-baslik">{a.emir.emirNo}</h2>
        <span className="tc-akis-aciklama">{a.emir.adet} adet · {EMIR_DURUMU[a.emir.durum].etiket}{a.emir.teslim !== null ? ` · teslim ${tarihMetni(a.emir.teslim)}` : ''}</span>
        <Link to="/akis">Emir listesi</Link>
      </div>
      <div className="tc-akis-olculer">
        <SayiKarti baslik="Uçtan uca (mal kabul → sevk)" simge="clock" metin={olcuMetni(o.uctanUca)} />
        <SayiKarti baslik="Hammadde bekleme" simge="clock" metin={olcuMetni(o.hammaddeBekleme)} />
        <SayiKarti baslik="Üretim akış süresi" simge="clock" metin={olcuMetni(o.uretimAkis)} />
        <SayiKarti baslik="Sevk bekleme" simge="clock" metin={olcuMetni(o.sevkBekleme)} />
        <SayiKarti baslik="Akış verimi" simge="gauge"
          metin={o.akisVerimi === null ? 'Veri yok' : `%${(o.akisVerimi * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}`}
          altMetin={o.vardiyaSaatiyle === true
            ? `Vardiyadaki işleme ${sureMetni(o.islemeVardiyaDk ?? null)}`
            : `İşleme toplamı ${sureMetni(o.islemeToplamDk)}`} />
      </div>
      <Kart baslik="Süre nereye gitti">
        <p className="tc-akis-bulgu">{bilesimBasligi(bilesim)}</p>
        {bilesim.length > 0 && <><SureCubugu parcalar={bilesim} etiket="Süre bileşimi" buyuk /><BilesimLejanti parcalar={bilesim} /></>}
        <KilometreTaslari a={a} />
        <p className="tc-akis-not">Taşıma süresi ayrı ölçülmüyor: adımlar arası taşıma beklemenin içindedir.</p>
      </Kart>
      <Kart baslik="Adımlar">
        <AdimCubuklari adimlar={a.adimlar} />
      </Kart>
      <Kart baslik="Zaman şeridi">
        <Seritler seritler={a.seritler} />
        <Lejant />
        <p className="tc-akis-not">
          {o.vardiyaSaatiyle === true
            ? 'Bekleme ve akış süreleri vardiya saatiyle; işleme, çevrim ve uçtan uca takvim saatiyle. Şerit takvim saatiyle çizilir.'
            : 'Vardiya takvimi tanımlı değil: süreler takvim saatiyle (gece ve hafta sonu dahil).'}
          {' '}Soluk bölüm sürüyor demektir.
        </p>
      </Kart>
      <Kart baslik="Statüde kalış">
        <p className="tc-akis-not">Parçanın bir statüye girdiği andan sonraki adımın onu tükettiği ana kadar; ilk giren ilk çıkar.</p>
        <Tablo etiket="Statüde kalış" sutunlar={STATU_SUTUNLARI} satirlar={a.statuler} satirAnahtari={(s) => s.statuId} bosMesaj="Statülü stok hareketi yok" />
      </Kart>
      <Kart baslik="Hammadde">
        <Tablo etiket="Hammadde partileri" sutunlar={HAMMADDE_SUTUNLARI} satirlar={a.hammadde} satirAnahtari={(h) => h.partiId} bosMesaj="Emre bağlı hammadde partisi yok" />
      </Kart>
    </div>
  );
}

// Sunucunun iletisi gösterilir; istek hatası (4xx) yeniden denemekle düzelmez, düğme yalnız ağ ve sunucu hatasında çıkar.
function Hata({ hata, ekranIletisi, yenile, listeye = false }: { hata: unknown; ekranIletisi: string; yenile: () => void; listeye?: boolean }) {
  const kalici = hata instanceof ApiHatasi && hata.durum >= 400 && hata.durum < 500;
  return (
    <DurumKutusu durum="hata" mesaj={hataIletisi(hata, ekranIletisi)} {...(kalici ? {} : { yenile })}>
      {kalici && listeye && <Link to="/akis">Emir listesi</Link>}
    </DurumKutusu>
  );
}

const EMIR_YOK = 'Üretim emri bulunamadı.';

export function EmirYolculugu() {
  const id = Number(useParams().id);
  const gecerli = Number.isSafeInteger(id) && id > 0;
  const akis = useQuery({ queryKey: anahtarlar.emir(id), queryFn: () => api.get<EmirAkisiCevabi>(`/akis/emirler/${String(id)}`), enabled: gecerli });
  if (!gecerli) return <DurumKutusu durum="hata" mesaj={EMIR_YOK}><Link to="/akis">Emir listesi</Link></DurumKutusu>;
  if (akis.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (akis.isError) return <Hata hata={akis.error} ekranIletisi="Emirin akışı alınamadı." listeye yenile={() => { void akis.refetch(); }} />;
  return <Yolculuk a={akis.data} />;
}
