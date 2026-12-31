import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { GelecekSatiri, Malzeme360Cevabi, PartiSatiri } from '#paylasilan/sozlesme/malzeme-izi.ts';
import type { BakiyeSatiri, MalzemeAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu, GitBaglantisi, Kart, Rozet, Simge, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { useTelefon } from '../../../../ortak/arayuz/telefon.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { tarihMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { yerineIn } from '../ortak/yerine-in.ts';
import { STOK_GRUBU } from '../stok-gruplari.ts';
import { STOK_METNI } from '../stok-miktari.tsx';
import { Gidecek } from './Gidecek.tsx';
import type { KartGorunumu } from './kart-gorunumu.ts';
import { useGidecekOkumasi, useIzOkumasi, useStokOkumasi } from './okumalar.ts';
import { ayrilanOzeti, birimli, gelecekToplamlari, iseAyrilanlar } from './sayilar.ts';

type Rezerve = MalzemeAyrintiCevabi['rezerveler'][number];
type Beklenen = GelecekSatiri & { sira: number };
const gun = (z: string): string => tarihMetni(z.slice(0, 10));

// Bakiye satırı ile lotun kalitesi tek satırdadır. parti: 360 okumasındaki kaydı; okuma yoksa ya da lot eskiyse bilinmez.
interface LotSatiri { bakiye: BakiyeSatiri; parti: PartiSatiri | undefined }

// Lotun izi Stok'tadır; stok sayfasını açamayana lot düz yazıdır.
const lotBagi = (g: KartGorunumu, partiId: number | null, ad: string | null) =>
  (ad === null ? 'Parti bilinmiyor' : g.stokAcar && partiId !== null ? <Link className="tc-ms-bag" to={`/stok/malzemeler/${String(g.no)}?bolum=partiler&iz=${String(partiId)}`}>{ad}</Link> : ad);
function LotHali({ l, kisa = false }: { l: LotSatiri; kisa?: boolean }) {
  const { kaliteDurumu, serbestte } = l.bakiye;
  if (!l.parti?.acikNcr && kaliteDurumu !== 'sartli' && serbestte !== false) return kisa ? null : <>{l.parti ? 'Açık NCR yok' : '—'}</>;
  return (
    <span className="tc-ms-rozetler">
      {l.parti?.acikNcr && <Rozet ton="hata">Açık NCR</Rozet>}
      {kaliteDurumu === 'sartli' && <Rozet ton="uyari">Şartlı kabul</Rozet>}
      {serbestte === false && <Rozet ton="pasif">Serbest değil</Rozet>}
    </span>
  );
}
const miktarHucresi = (b: BakiyeSatiri, birim: string) => <strong className={Number(b.miktar) < 0 ? 'tc-ms-gec' : undefined}>{birimli(b.miktar, birim)}</strong>;

// Telefonda tablo satır başına kart olmaz: yer, lot ve tarih üst üste, miktar yanında.
const lotSutunlari = (g: KartGorunumu, telefon: boolean): readonly Sutun<LotSatiri>[] => (telefon ? [
  { anahtar: 'yer', baslik: 'Yer ve lot', hucre: (l) => (
    <span className="tc-ms-iki">
      <span className="tc-ms-mono">{l.bakiye.konumKod}</span><span className="tc-ms-mono">{lotBagi(g, l.bakiye.partiId, l.bakiye.partiEtiketi)}</span>
      <small>{[l.parti?.tedarikciPartiNo && `tedarikçi parti ${l.parti.tedarikciPartiNo}`, `giriş ${gun(l.bakiye.ilkGiris)}`].filter(Boolean).join(', ')}</small><LotHali l={l} kisa />
    </span>
  ) },
  { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true, hucre: (l) => miktarHucresi(l.bakiye, g.birim) },
] : [
  { anahtar: 'yer', baslik: 'Yer', mono: true, kirilmaz: true, hucre: (l) => l.bakiye.konumKod },
  { anahtar: 'lot', baslik: 'Lot', mono: true, hucre: (l) => lotBagi(g, l.bakiye.partiId, l.bakiye.partiEtiketi) },
  ...(g.izGorur ? [{ anahtar: 'tedarikci', baslik: 'Tedarikçi parti', mono: true, hucre: (l: LotSatiri) => l.parti?.tedarikciPartiNo ?? '—' }] : []),
  { anahtar: 'giris', baslik: 'İlk giriş', kirilmaz: true, hucre: (l) => gun(l.bakiye.ilkGiris) },
  { anahtar: 'hal', baslik: 'Kalite', hucre: (l) => <LotHali l={l} /> },
  { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true, hucre: (l) => miktarHucresi(l.bakiye, g.birim) },
]);
const partiSutunlari = (g: KartGorunumu, telefon: boolean): readonly Sutun<PartiSatiri>[] => {
  const ncr = (p: PartiSatiri) => (p.acikNcr ? <Rozet ton="hata">Açık NCR</Rozet> : 'Açık NCR yok');
  return telefon ? [
    { anahtar: 'lot', baslik: 'Lot', hucre: (p) => <span className="tc-ms-iki"><span className="tc-ms-mono">{lotBagi(g, p.partiId, p.lotNo)}</span><small>{[p.tedarikciPartiNo && `tedarikçi parti ${p.tedarikciPartiNo}`, `kayıt ${gun(p.kayitZamani)}`].filter(Boolean).join(', ')}</small></span> },
    { anahtar: 'kalite', baslik: 'Kalite', hizala: 'sag', hucre: ncr },
  ] : [
    { anahtar: 'lot', baslik: 'Lot', mono: true, kirilmaz: true, hucre: (p) => lotBagi(g, p.partiId, p.lotNo) },
    { anahtar: 'tedarikci', baslik: 'Tedarikçi parti', mono: true, hucre: (p) => p.tedarikciPartiNo ?? '—' },
    { anahtar: 'zaman', baslik: 'Kayıt', kirilmaz: true, hucre: (p) => gun(p.kayitZamani) },
    { anahtar: 'kalite', baslik: 'Kalite', hucre: ncr },
  ];
};
const gelecekSutunlari = (tedarikciGorunur: boolean, bugun: string, telefon: boolean): readonly Sutun<Beklenen>[] => {
  const teslim = (s: Beklenen) => (s.tarih === null ? 'tarih yok' : <>{tarihMetni(s.tarih)}{s.tarih < bugun && <> <Rozet ton="uyari">gecikti</Rozet></>}</>);
  const miktar: Sutun<Beklenen> = { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true, hucre: (s) => <strong>{birimli(s.miktar, s.birim)}</strong> };
  return telefon
    ? [{ anahtar: 'siparis', baslik: 'Sipariş', hucre: (s) => <span className="tc-ms-iki"><span className="tc-ms-mono">{s.siparisNo}</span>{tedarikciGorunur && s.tedarikciAdi && <small>{s.tedarikciAdi}</small>}<small>{teslim(s)}</small></span> }, miktar]
    : [
      { anahtar: 'siparis', baslik: 'Sipariş', mono: true, kirilmaz: true, hucre: (s) => s.siparisNo },
      ...(tedarikciGorunur ? [{ anahtar: 'tedarikci', baslik: 'Tedarikçi', kes: true, hucre: (s: Beklenen) => s.tedarikciAdi ?? '—' }] : []),
      { anahtar: 'tarih', baslik: 'Teslim', hucre: teslim }, miktar,
    ];
};
const REZERVE_SUTUNLARI: readonly Sutun<Rezerve>[] = [
  { anahtar: 'is', baslik: 'İş', mono: true, kirilmaz: true, hucre: (r) => <GitBaglantisi to={`/uretim-emirleri/${String(r.uretimEmriId)}`}>{r.emirNo ?? `#${String(r.uretimEmriId)}`}</GitBaglantisi> },
  { anahtar: 'miktar', baslik: 'Ayrılan', hizala: 'sag', kirilmaz: true, hucre: (r) => <strong>{r.miktar}</strong> },
];

// Malzeme sayfasının Stok ve ihtiyaç sekmesi: hangi lot nerede, ne geliyor, nereye gidecek; salt okunur. Ekran burada durur (modül kat
// kuralı: malzemeler başka modülün ekranını ithal etmez), veri ve yetki kendi modülünün ucundadır; işlemler Stok Merkezi'nde.
// Üstteki sayıda yazan burada yinelenmez; kaydı olmayan bölüm tablo açmaz, tek satırda söylenir.
export function StokSekmesi({ g }: { g: KartGorunumu }) {
  const telefon = useTelefon();
  const stok = useStokOkumasi(g.no, g.stokGorur);
  const iz = useIzOkumasi(g.no, g.izGorur);
  const gidecek = useGidecekOkumasi(g.no, g.izGorur).data;
  // Üstteki sayı ve Özet'teki "daha" bağları kendi bölümüne iner; bölümün yeri ancak okumalar bitince bellidir. Aynı bağa yeniden
  // basınca adres değişmez, yalnız gezinme anahtarı değişir.
  const { hash, key: gezinme } = useLocation();
  const hedef = hash.slice(1);
  const oturdu = !(g.stokGorur && stok.isPending) && !(g.izGorur && iz.isPending);
  useEffect(() => {
    const e = oturdu && hedef !== '' ? document.getElementById(hedef) : null;
    if (e === null) return;
    return yerineIn(e, e.closest('.tc-ms-govde'), 'start');
  }, [hedef, gezinme, oturdu]);
  if (!oturdu) return <DurumKutusu durum="yukleniyor" />;

  const v = stok.data;
  const ayrilanlar = v && !g.izGorur ? iseAyrilanlar(v.rezerveler) : [];
  const gelecek = iz.data?.gelecek ?? [];
  // Hesaba girmeyen iş ya da okunamayan ihtiyaç varken "bekleyen iş yok" denmez.
  const isYok = gidecek?.ihtiyacDurumu === 'okundu' && gidecek.satirlar.length === 0 && gidecek.ihtiyac === null && (gidecek.hesapsizIs ?? 0) === 0;
  const stogaBagli = v ? v.bakiyeler.length > 0 || Number(v.satir.toplam) !== 0 : (iz.data?.stok ?? null) !== null;
  const yok = [
    !stogaBagli && (v !== undefined || (iz.data !== undefined && !g.stokGorur)) && 'Stokta yok', iz.data && gelecek.length === 0 && 'Gelecek sipariş yok',
    isYok && 'Bu malzemeyi bekleyen açık iş yok', v && !g.izGorur && ayrilanlar.length === 0 && 'Hiçbir açık işe ayrılmamış',
  ].filter((t): t is string => typeof t === 'string');
  const stokMerkezi = g.stokGorur && g.stokAcar && <GitBaglantisi to={`/stok/malzemeler/${String(g.no)}`}>Stok Merkezi'nde aç</GitBaglantisi>;
  return (
    <>
      {g.stokGorur && stok.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(stok.error, 'Stok okunamadı')} yenile={() => { void stok.refetch(); }} />}
      {stogaBagli && (
        <Kart
          baslik="Lotlar ve yerleri" simge="box"
          sag={<span className="tc-ms-baglar">{g.kod !== '' && g.stokGorur && <GitBaglantisi to={`/atolye?${new URLSearchParams({ ara: g.kod }).toString()}`}>Depoda göster</GitBaglantisi>}{stokMerkezi}</span>}
        >
          <StokOzeti g={g} v={v} hal={iz.data?.stok ?? null} />
          {v && <Tablo etiket="Lotlar ve yerleri" sutunlar={lotSutunlari(g, telefon)} satirlar={v.bakiyeler.map((bakiye) => ({ bakiye, parti: iz.data?.partiler.find((p) => p.partiId === bakiye.partiId) }))} satirAnahtari={(l) => l.bakiye.id} bosMesaj="Bakiye satırı yok." />}
        </Kart>
      )}
      <Partiler g={g} partiler={iz.data?.partiler ?? []} v={v} telefon={telefon} />
      <div className="tc-ms-yan-yana" data-tek={isYok || (iz.data && gelecek.length === 0) ? '' : undefined}>
        {g.izGorur && !isYok && <div id="ayrilan" className="tc-ms-hedef"><Gidecek malzemeId={g.no} birim={g.birim} /></div>}
        {ayrilanlar.length > 0 && (
          <div id="ayrilan" className="tc-ms-hedef">
            <Kart baslik="İşlere ayrılan" simge="route"><Tablo etiket="İşlere ayrılan" sutunlar={REZERVE_SUTUNLARI} satirlar={ayrilanlar.map((r) => ({ ...r, miktar: birimli(r.miktar, g.birim) }))} satirAnahtari={(r) => r.uretimEmriId} bosMesaj="Hiçbir açık işe ayrılmamış." /></Kart>
          </div>
        )}
        {g.izGorur && (iz.isError || gelecek.length > 0) && (
          <div id="gelecek" className="tc-ms-hedef">
            <Kart baslik="Gelecek" simge="truck" {...(gelecek.length > 0 ? { sag: <span className="tc-ms-not">{`Toplam ${gelecekToplamlari(gelecek, g.birim).join(', ')}`}</span> } : {})}>
              {iz.data ? <Tablo etiket="Gelecek" sutunlar={gelecekSutunlari(iz.data.tedarikciGorunur, g.bugun, telefon)} satirlar={gelecek.map((s, sira) => ({ ...s, sira }))} satirAnahtari={(s) => s.sira} bosMesaj="Gelecek sipariş yok." />
                : <DurumKutusu durum="hata" mesaj={hataIletisi(iz.error, 'Gelecek siparişler okunamadı')} yenile={() => { void iz.refetch(); }} />}
            </Kart>
          </div>
        )}
      </div>
      {yok.length > 0 && <Kart><p className="tc-ms-tek"><Simge ad="box" /><span>{`${yok.join('. ')}.`}</span>{!stogaBagli && stokMerkezi}</p></Kart>}
    </>
  );
}

// Üretilen parçanın başlığında ayrılan yazmaz, stok okuması olmayanda serbest yazmaz: eksik kalan sayı burada durur.
function StokOzeti({ g, v, hal }: { g: KartGorunumu; v: MalzemeAyrintiCevabi | undefined; hal: Malzeme360Cevabi['stok'] }) {
  const o = v && ayrilanOzeti(v);
  const s = v?.satir ?? hal;
  if (!s) return null;
  const sayilar: [string, string | number][] = [
    ...(v ? [] : [['Stokta serbest', s.serbest] as [string, string]]), ['Toplam', s.toplam],
    ...(o && g.uretilen ? [['İşlere ayrılan', o.ayrilan], o.ayrilmamis < 0 ? ['Ayrılan serbestten fazla', -o.ayrilmamis] : ['Ayrılmamış', o.ayrilmamis]] as [string, number][] : []),
    ...(v && Number(v.satir.statude) > 0 ? [['Ara durumda', v.satir.statude] as [string, string]] : []),
    ...(o && o.aradan > 0 ? [['Ara durumdakinden ayrılan', o.aradan] as [string, number]] : []),
  ];
  const gruplar = hal?.gruplar ?? [];
  return (
    <div className="tc-ms-stok-ozeti">
      <dl className="tc-ms-sayilar">{sayilar.map(([ad, m]) => <div key={ad}><dt>{ad}</dt><dd>{birimli(m, g.birim)}</dd></div>)}</dl>
      {gruplar.some((x) => x.grup !== 'kullanilabilir') && (
        <div className="tc-ms-hal">
          <span className="tc-ms-not">{gruplar.some((x) => x.grup === 'hurda') ? 'Toplamın hâli (hurda dahil)' : 'Toplamın hâli'}</span>
          <ul aria-label="Toplamın hâli">{gruplar.map((x) => <li key={x.grup}><Rozet ton={STOK_GRUBU[x.grup].ton}>{`${STOK_GRUBU[x.grup].ad} ${birimli(x.miktar, g.birim)}`}</Rozet></li>)}</ul>
        </div>
      )}
      <p className="tc-ms-not">{STOK_METNI.serbest}</p>
    </div>
  );
}

// Bakiyesi olan lot yukarıdadır; stokta kalmayan son lotlar kapalı durur. Stok okuması olmayanda bütün son lotlar açık görünür.
function Partiler({ g, partiler, v, telefon }: { g: KartGorunumu; partiler: readonly PartiSatiri[]; v: MalzemeAyrintiCevabi | undefined; telefon: boolean }) {
  const l = v ? partiler.filter((p) => !v.bakiyeler.some((b) => b.partiId === p.partiId)) : partiler;
  if (l.length === 0) return null;
  const tablo = <Tablo etiket="Son lotlar" sutunlar={partiSutunlari(g, telefon)} satirlar={l} satirAnahtari={(p) => p.partiId} bosMesaj="Lot kaydı yok." />;
  if (!v) return <Kart baslik="Son lotlar" simge="lab">{tablo}</Kart>;
  const ncr = l.filter((p) => p.acikNcr).length;
  return <details className="tc-ms-acilir"><summary>{`Stokta kalmayan lotlar (${String(l.length)})`}{ncr > 0 && <> <Rozet ton="hata">{`${String(ncr)} açık NCR`}</Rozet></>}</summary>{tablo}</details>;
}
