import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { EMIR_DURUM_ADLARI, SINIF_ADLARI, TALEP_DURUM_ADLARI } from '#paylasilan/sozlesme/degisiklik-yonetimi-sabitleri.ts';
import type {
  AcikDegisiklik, BaselineSatiri, KonfigurasyonCevabi, KonfigurasyonEmri, KonfigurasyonGecmisSatiri, SonUrunlerCevabi,
} from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { EMIR_DURUMU } from '#paylasilan/sozlesme/emir-durumu.ts';
import { AsamaSeridi, DurumKutusu, Dugme, GitBaglantisi, Kart, Rozet, SayfaBasligi, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useKurumAdi } from '../../ortak/veri/kurum.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { AKIS_ASAMALARI, parcaAkisi } from './akis.ts';
import { analizAnahtarlari } from './analiz-anahtarlari.ts';
import { malzemeEtiketi, type AileDugumu } from './analiz.ts';
import { AileIpligiGrafigi } from './DijitalIplik.tsx';
import { ParcaRevizyonlari } from './ParcaRevizyonlari.tsx';
import { SeriSeridi } from './SeriSeridi.tsx';
import { YeniTalep } from './talep/YeniTalep.tsx';
import './analiz.css';

export const KOK = '/degisiklik-yonetimi';
export const konfigurasyonYolu = (malzemeId: number): string => `${KOK}/konfigurasyon/${malzemeId}`;
export const izlenebilirlikYolu = (malzemeId: number, seriNo?: string): string =>
  `${KOK}/izlenebilirlik?urun=${malzemeId}${seriNo ? `&seri=${encodeURIComponent(seriNo)}` : ''}`;
// Malzeme kartının kimlikle açılan sayfası yok; o düğümde "Kaydı aç" çizilmez.
function hedefYolu(urunId: number, h: NonNullable<AileDugumu['hedef']>): string | null {
  if (h.tur === 'uretim-emri') return `/uretim-emirleri/${h.id}`;
  if (h.tur === 'seri') return izlenebilirlikYolu(urunId, h.seriNo);
  return null;
}
const degisiklikYolu = (d: AcikDegisiklik): string => `${KOK}/degisiklikler/${d.tur === 'talep' ? 'talepler' : 'emirler'}/${d.id}`;

// Adresteki kimlik tam sayı değilse sorgu atılmaz; sunucu da aynı biçimi ister.
export function kimlikOku(deger: string | null | undefined): number | null {
  if (!deger || !/^[1-9]\d{0,9}$/.test(deger)) return null;
  const n = Number(deger);
  return n <= 2147483647 ? n : null;
}

export type SonUrun = SonUrunlerCevabi['sonUrunler'][number];

export function useSonUrunler() {
  return useQuery({ queryKey: analizAnahtarlari.sonUrunler(), queryFn: () => api.get<SonUrunlerCevabi>(`${KOK}/son-urunler`) });
}

export function useKonfigurasyon(malzemeId: number | null) {
  return useQuery({
    queryKey: analizAnahtarlari.konfigurasyon(malzemeId ?? 0),
    queryFn: () => api.get<KonfigurasyonCevabi>(`${KOK}/konfigurasyon/${malzemeId}`),
    enabled: malzemeId !== null,
  });
}

// Adreste ürün yoksa listenin ilki açılır (prototipteki gibi bir ürün her zaman seçili).
export function seciliUrun(adresteki: number | null, liste: readonly SonUrun[] | undefined): number | null {
  return adresteki ?? liste?.[0]?.malzemeId ?? null;
}

export function SonUrunSecici({ liste, secili, sec }: { liste: readonly SonUrun[]; secili: number | null; sec: (malzemeId: number) => void }) {
  return (
    <div className="tc-dy-urunler" role="group" aria-label="Son ürün">
      {liste.map((u) => (
        <Dugme key={u.malzemeId} tur="ikincil" aria-pressed={u.malzemeId === secili} onClick={() => sec(u.malzemeId)}>
          {u.kod ?? malzemeEtiketi(u)}
        </Dugme>
      ))}
    </div>
  );
}

export function SonUrunDurumu({ sorgu }: { sorgu: ReturnType<typeof useSonUrunler> }) {
  if (sorgu.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (sorgu.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Son ürünler alınamadı')} yenile={() => { void sorgu.refetch(); }} />;
  return <DurumKutusu durum="bos" mesaj="Henüz değişiklik kaydı olan son ürün yok." />;
}

const tire = (m: string | null): string => m ?? '—';
const anGunu = (zaman: string): string => new Date(zaman).toLocaleDateString('tr-TR');

// Tasarım otoritesi müşteri değilse firmanın kendisidir: adı Sistem Ayarları > Firma adı'ndan (1942 a), girilmemişse "Firma".
const baselineSutunlari = (firma: string): readonly Sutun<BaselineSatiri>[] => [
  { anahtar: 'oge', baslik: 'Konfigürasyon öğesi', kes: true, hucre: (b) => malzemeEtiketi(b.malzeme), csv: (b) => malzemeEtiketi(b.malzeme) },
  { anahtar: 'rev', baslik: 'Rev', mono: true, kirilmaz: true, kartta: true, hucre: (b) => tire(b.cizimRevizyonu) },
  { anahtar: 'rota', baslik: 'Rota', mono: true, kirilmaz: true, kartta: true, hucre: (b) => tire(b.rotaRevizyonu) },
  {
    anahtar: 'durum', baslik: 'Durum',
    hucre: (b) => (b.durum === null ? '—' : b.durum === 'aktif' ? <Rozet ton="tamam">Aktif</Rozet> : <Rozet ton="pasif">Yalnız yedek</Rozet>),
    csv: (b) => (b.durum === null ? null : b.durum === 'aktif' ? 'Aktif' : 'Yalnız yedek'),
  },
  {
    anahtar: 'nc', baslik: 'NC (güncel sürüm)', kartta: true, kartTamSatir: true,
    hucre: (b) => (b.ncProgramlari === null || b.ncProgramlari.length === 0 ? '—'
      : <span className="tc-dy-rozetler">{b.ncProgramlari.map((n) => <Rozet key={n} ton="pasif" gorunum="cizgi">{n}</Rozet>)}</span>),
    csv: (b) => (b.ncProgramlari ?? []).join(', '),
  },
  {
    anahtar: 'otorite', baslik: 'Tasarım otoritesi',
    hucre: (b) => (b.tasarimOtoritesi === null ? '—' : b.tasarimOtoritesi === 'musteri' ? <Rozet>Müşteri</Rozet> : firma),
    csv: (b) => (b.tasarimOtoritesi === null ? null : b.tasarimOtoritesi === 'musteri' ? 'Müşteri' : firma),
  },
];

// Liste son yayından başlar: ilk satır yürürlükteki revizyondur.
type GecmisSatiri = KonfigurasyonGecmisSatiri & { yururlukte: boolean };
const gecmisSutunlari: readonly Sutun<GecmisSatiri>[] = [
  { anahtar: 'rev', baslik: 'Parça rev', mono: true, kirilmaz: true, hucre: (g) => tire(g.parcaRevizyonu) },
  {
    // İlk kilidin (3998) emri yoktur.
    anahtar: 'no', baslik: 'Getiren değişiklik', mono: true, kartta: true,
    hucre: (g) => (g.emirId === null ? 'İlk kilit'
      : <Link to={`${KOK}/degisiklikler/emirler/${g.emirId}`} className="mono tc-dy-emir-baglantisi">{g.degisiklikNo}</Link>),
    csv: (g) => g.degisiklikNo ?? 'İlk kilit',
  },
  {
    // 3832: tam ECN emrin ECN sekmesinde; burada yalnız teyit sayısı ve bağlantı.
    anahtar: 'ecn', baslik: 'Bildirim', kartta: true, bossaGizle: true,
    hucre: (g) => (g.ecn === null || g.emirId === null ? '' : (
      <Link to={`${KOK}/degisiklikler/emirler/${g.emirId}?sekme=ecn`} className="tc-dy-emir-baglantisi">
        {`${g.ecn.uygulandi}/${g.ecn.toplam} bölüm uyguladı`}
      </Link>
    )),
    csv: (g) => (g.ecn === null ? '' : `${g.ecn.uygulandi}/${g.ecn.toplam}`),
  },
  { anahtar: 'yururluk', baslik: 'Yürürlük', kirilmaz: true, kartta: true, hucre: (g) => anGunu(g.yururluk), csv: (g) => g.yururluk },
  {
    anahtar: 'durum', baslik: 'Durum',
    hucre: (g) => (g.yururlukte ? <Rozet ton="tamam">Yürürlükte</Rozet> : <Rozet ton="pasif">Eski</Rozet>),
    csv: (g) => (g.yururlukte ? 'Yürürlükte' : 'Eski'),
  },
];

// Rota uyumu: emir açıldığı rotanın yürürlükteki revizyonuyla mı; çizim revizyonu emre seçilirken kopyalanan koddur (3755).
const emirSutunlari: readonly Sutun<KonfigurasyonEmri>[] = [
  { anahtar: 'emir', baslik: 'Emir', mono: true, hucre: (e) => <Link to={`/uretim-emirleri/${e.id}`} className="mono tc-dy-emir-baglantisi">{e.emirNo}</Link>, csv: (e) => e.emirNo },
  { anahtar: 'durum', baslik: 'Durum', hucre: (e) => <Rozet ton={EMIR_DURUMU[e.durum].ton}>{EMIR_DURUMU[e.durum].etiket}</Rozet>, csv: (e) => EMIR_DURUMU[e.durum].etiket },
  { anahtar: 'adet', baslik: 'Adet', hizala: 'sag', kartta: true, hucre: (e) => e.adet },
  { anahtar: 'cizim', baslik: 'Çizim rev', mono: true, kirilmaz: true, kartta: true, hucre: (e) => tire(e.cizimRevizyonu) },
  {
    anahtar: 'rota', baslik: 'Rota rev', kartta: true,
    hucre: (e) => (e.rotaRevizyonu === null ? '—'
      : <span className="tc-dy-rozetler"><span className="mono">{e.rotaRevizyonu}</span>{e.rotaYururlukte === false && <Rozet ton="uyari">Eski rota</Rozet>}</span>),
    csv: (e) => (e.rotaRevizyonu === null ? null : `${e.rotaRevizyonu}${e.rotaYururlukte === false ? ' (eski)' : ''}`),
  },
];

const ILK_EMIR_SAYISI = 5;

function ParcaEmirleri({ emirler }: { emirler: readonly KonfigurasyonEmri[] }) {
  const [hepsi, setHepsi] = useState(false);
  const gorunen = hepsi ? emirler : emirler.slice(0, ILK_EMIR_SAYISI);
  return (
    <>
      <Tablo
        etiket="Bu parçanın emirleri" kip="kayit" sutunlar={emirSutunlari} satirlar={gorunen}
        satirAnahtari={(e) => e.id} bosMesaj="Bu parçanın üretim emri yok."
      />
      {emirler.length > ILK_EMIR_SAYISI && (
        <Dugme tur="ikincil" onClick={() => setHepsi(!hepsi)} aria-expanded={hepsi}>
          {hepsi ? 'Daha az göster' : `Tümünü göster (${emirler.length})`}
        </Dugme>
      )}
    </>
  );
}

function AcikDegisiklikler({ liste }: { liste: readonly AcikDegisiklik[] }) {
  if (liste.length === 0) return <p className="tc-dy-bos">Bu ürün ailesinde açık değişiklik yok.</p>;
  return (
    <ul className="tc-dy-degisiklikler">
      {liste.map((d) => (
        <li key={`${d.tur}-${d.id}`}>
          <Link to={degisiklikYolu(d)} className="tc-dy-degisiklik">
            <span className="tc-dy-degisiklik-no">
              <span className="mono">{d.no}</span>
              {d.sinif !== null && <span className="tc-dy-soluk">{SINIF_ADLARI[d.sinif]}</span>}
            </span>
            <span>{d.baslik}</span>
            <Rozet>{d.tur === 'talep' ? TALEP_DURUM_ADLARI[d.durum] : EMIR_DURUM_ADLARI[d.durum]}</Rozet>
          </Link>
        </li>
      ))}
    </ul>
  );
}

// Parçanın en ileri açık değişikliği tek şeritte (3832); öbürleri Açık değişiklikler kartındadır.
function DegisiklikAkisi({ liste }: { liste: readonly AcikDegisiklik[] }) {
  const a = parcaAkisi(liste);
  if (a === null) return null;
  const d = a.degisiklik;
  return (
    <Kart baslik="Değişiklik akışı" simge="route" baslikEki={<Link to={degisiklikYolu(d)} className="mono tc-dy-emir-baglantisi">{d.no}</Link>}>
      <p className="tc-dy-soluk">{d.baslik}{a.digerleri > 0 && ` · ${a.digerleri} açık değişiklik daha, aşağıda`}</p>
      <AsamaSeridi etiket={`${d.no} aşamaları`} asamalar={AKIS_ASAMALARI} sira={a.sira} bilgi={a.bilgi} durdu={a.durdu} />
    </Kart>
  );
}

// Class I değişikliği yayınlanana kadar şeritte sınır çizilmez; açık olduğu şeridin üstünde söylenir.
function YayinBekleyen({ liste }: { liste: readonly AcikDegisiklik[] }) {
  const d1 = liste.filter((d) => d.sinif === 'D1' && (d.tur === 'talep' || ['acik', 'revizyon_hazirlaniyor', 'yayina_hazir'].includes(d.durum)));
  if (d1.length === 0) return null;
  return (
    <p className="tc-dy-not" data-ton="uyari">
      <strong>Açık değişiklik:</strong>{' '}
      {d1.map((d, i) => <span key={`${d.tur}-${d.id}`}>{i > 0 && '; '}<Link to={degisiklikYolu(d)} className="mono">{d.no}</Link> {d.baslik}</span>)}.
      {' '}Yayınlandığında geçerlilik sınırı şeritte görünür.
    </p>
  );
}

export function Konfigurasyon() {
  const kurumAdi = useKurumAdi();
  const adresteki = kimlikOku(useParams().malzemeId);
  const git = useNavigate();
  const oturum = useOturum();
  const talepAcabilir = oturum.data?.islemler.includes('degisiklik-yonetimi.talep-ac') === true;
  const [yeni, yeniYaz] = useState(false);
  const urunler = useSonUrunler();
  const malzemeId = seciliUrun(adresteki, urunler.data?.sonUrunler);
  const sorgu = useKonfigurasyon(malzemeId);
  const veri = sorgu.data;
  // Alt satır tek satırda kesilir: telefonda parça adı öne gelsin diye yalnız parça yazılır.
  const alt = veri ? malzemeEtiketi(veri.sonUrun) : 'Tasarlanan, planlanan ve üretilen konfigürasyon tek ekranda.';
  return (
    <div className="tc-dy">
      <SayfaBasligi
        baslik="Konfigürasyon" simge="layers" alt={alt}
        birincil={talepAcabilir && veri ? { etiket: 'Değişiklik talebi aç', simge: 'file', yap: () => { yeniYaz(true); } } : undefined}
      />
      {yeni && veri && <YeniTalep key={veri.sonUrun.malzemeId} kapat={() => { yeniYaz(false); }} parca={{ malzemeId: veri.sonUrun.malzemeId, etiket: malzemeEtiketi(veri.sonUrun) }} />}
      {urunler.data && urunler.data.sonUrunler.length > 0 && (
        <SonUrunSecici liste={urunler.data.sonUrunler} secili={malzemeId} sec={(id) => { void git(konfigurasyonYolu(id)); }} />
      )}
      {malzemeId === null ? <SonUrunDurumu sorgu={urunler} />
        : sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
          : sorgu.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Konfigürasyon alınamadı')} yenile={() => { void sorgu.refetch(); }} />
            : (
              <>
                <DegisiklikAkisi liste={sorgu.data.acikDegisiklikler} />
                <ParcaRevizyonlari malzemeId={sorgu.data.sonUrun.malzemeId} talepAc={talepAcabilir ? () => { yeniYaz(true); } : undefined} />
                {sorgu.data.seriler === null
                  ? <p className="tc-dy-not">{malzemeEtiketi(sorgu.data.sonUrun)} seri numarasıyla izlenmiyor; konfigürasyon emir ve lot bazında izlenir.</p>
                  : (
                    <Kart baslik="Seri konfigürasyon şeridi" simge="grid" baslikEki={<span className="tc-dy-soluk">Hangi seri hangi revizyonla yapıldı, hangisi sahada, hangisi yolda.</span>}>
                      <YayinBekleyen liste={sorgu.data.acikDegisiklikler} />
                      <SeriSeridi
                        seriler={sorgu.data.seriler} gecerlilikler={sorgu.data.gecerlilikler}
                        sec={(s) => { void git(izlenebilirlikYolu(sorgu.data.sonUrun.malzemeId, s.seriNo)); }}
                      />
                    </Kart>
                  )}
                <Kart baslik="Dijital iplik" simge="route" baslikEki={<span className="tc-dy-soluk">Tasarlanan, planlanan, emirdeki ve üretilen</span>}>
                  {sorgu.data.aileIpligi === null
                    ? <p className="tc-dy-bos">Ürün ailesinin ipliği bağlı değil (rota, üretim emri ya da seri kaydı).</p>
                    : <AileIpligiGrafigi iplik={sorgu.data.aileIpligi} baglanti={(h) => hedefYolu(sorgu.data.sonUrun.malzemeId, h)} />}
                </Kart>
                <Kart baslik="Yürürlükteki konfigürasyon" simge="list">
                  {sorgu.data.baseline === null
                    ? <p className="tc-dy-bos">Konfigürasyon öğeleri (revizyon, rota, NC programları) bağlı değil.</p>
                    : (
                      <>
                        {sorgu.data.baseline.some((b) => b.degisiklikNo !== null) && (
                          <p className="tc-dy-soluk">Parça revizyonu son değişiklik kaydından; çizim, rota ve NC programları bugün yürürlükte olanlardır.</p>
                        )}
                        <div className="tc-dy-baseline">
                          <Tablo
                            etiket="Yürürlükteki konfigürasyon" kip="kayit" sutunlar={baselineSutunlari(kurumAdi ?? 'Firma')} satirlar={sorgu.data.baseline}
                            satirAnahtari={(b) => b.malzeme.malzemeId} bosMesaj="Yayımlı konfigürasyon öğesi yok."
                          />
                        </div>
                      </>
                    )}
                </Kart>
                <Kart baslik="Bu parçanın emirleri" simge="list" baslikEki={<span className="tc-dy-soluk">Son 20 emir ve emre sabitlenen revizyonlar</span>}>
                  <ParcaEmirleri emirler={sorgu.data.emirler} />
                </Kart>
                <Kart baslik="Açık değişiklikler" simge="edit">
                  <AcikDegisiklikler liste={sorgu.data.acikDegisiklikler} />
                </Kart>
                <Kart baslik="Revizyon geçmişi" simge="clock">
                  <Tablo
                    etiket="Revizyon geçmişi" kip="kayit" sutunlar={gecmisSutunlari} satirlar={sorgu.data.revizyonGecmisi.map((g, i) => ({ ...g, yururlukte: i === 0 }))}
                    satirAnahtari={(g) => g.sira} bosMesaj="Bu parça henüz bir değişiklikle revize edilmedi."
                  />
                </Kart>
              </>
            )}
    </div>
  );
}

// Malzeme sayfasının Geçmiş sekmesindeki değişiklikler (3839): bu ekranın aynı ucundan açık değişiklikler ve revizyon geçmişi; seri şeridi, iplik ve
// baseline için tam ekrana bağlantı.
export function MalzemeDegisiklikleri({ malzemeId }: { malzemeId: number }) {
  const sorgu = useKonfigurasyon(malzemeId);
  if (sorgu.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (sorgu.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Değişiklikler alınamadı')} yenile={() => { void sorgu.refetch(); }} />;
  const konfigurasyon = <GitBaglantisi to={konfigurasyonYolu(malzemeId)}>Konfigürasyonu aç</GitBaglantisi>;
  // İkisi de boşken iki boş kart yerine tek satır.
  if (sorgu.data.acikDegisiklikler.length === 0 && sorgu.data.revizyonGecmisi.length === 0) {
    return <Kart baslik="Değişiklik ve revizyon" simge="edit" sag={konfigurasyon}><p className="tc-dy-bos">Açık değişiklik talebi yok, parça hiç revize edilmedi.</p></Kart>;
  }
  return (
    <div className="tc-dy-malzeme">
      <Kart baslik="Açık değişiklikler" simge="edit" sag={konfigurasyon}>
        <AcikDegisiklikler liste={sorgu.data.acikDegisiklikler} />
      </Kart>
      <Kart baslik="Revizyon geçmişi" simge="clock">
        <Tablo
          etiket="Revizyon geçmişi" kip="kayit" sutunlar={gecmisSutunlari} satirlar={sorgu.data.revizyonGecmisi.map((g, i) => ({ ...g, yururlukte: i === 0 }))}
          satirAnahtari={(g) => g.sira} bosMesaj="Bu parça henüz bir değişiklikle revize edilmedi."
        />
      </Kart>
    </div>
  );
}
