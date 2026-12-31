import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQueries, useQuery } from '@tanstack/react-query';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import type {
  AcilanKart, AdimToplaGovdesi, CikisOnerisiCevabi, KodCozCevabi, IstekTeslimGovdesi, IzliIstek, LotBekleyenKartlarCevabi, MalzemeIstegi, MalzemeIstegiCevabi, MalzemeIstegiDurumu, MalzemeIstekleriCevabi, TeslimCevabi, TeslimGonderGovdesi, TeslimKutusuCevabi, ToplamaAcGovdesi,
  ToplamaAyrintiCevabi, ToplamaKapatGovdesi, ToplamalarCevabi, YerdekiStokCevabi,
} from '#paylasilan/sozlesme/stok.ts';
import {
  Dugme, DurumKutusu, eksikNotu, FormHucre, FormIzgara, Girdi, KodOkuyucu, Kart, Menu, OnayPenceresi, OzetliForm, Pencere, Rozet, Secim, Simge, Tablo, Yenile, useBildirim, useOkutmaGecmisi, useTelefon,
  type FormOzetSatiri, type KomutIsleyici, type OkutmaGecmisi, type OkutmaTonu, type RozetTonu, type Sutun,
} from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { api } from '../../ortak/veri/api.ts';
import type { Siralama } from '../../ortak/veri/liste-durumu.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { IstekAdimiSecimi, useIstekAdimi } from './adima-teslim.tsx';
import { anahtarlar } from './anahtarlar.ts';
import { belirsizMiktarVar, birimliMiktar, ISTEK_ACIK as ACIK, ISTEK_DURUMU, miktarGirdisi, miktarMetni, zamanMetni } from './gorunum.ts';
import { kalemEksigi } from './kalem-eksigi.ts';
import { RefakatKartPenceresi } from './RefakatKarti.tsx';
import { TeslimPenceresi } from './TeslimPenceresi.tsx';
import type { HazirLot } from './teslim-plani.ts';
import { KonumSecici, type KonumSecimi } from './KonumSecici.tsx';
import { MalzemeSecici } from './MalzemeSecici.tsx';
import { kiminSutunu, MusteriMali, useMalinSahibi } from './MusteriMali.tsx';
import { hataMetni, kaliteAdi, KaliteRozeti, korumaliPost, SayfaBasi, useIslem, useStokKomutu } from './ortak.tsx';
import { kaliteGovdesi, teslimeUygun } from './sepet-kalitesi.ts';
import { useKartBildirimi } from './kart-bildirimi.tsx';
import { useStatuAdi } from './statu.ts';
import { DENETIM_BASI, lotSonucu, okutmaEngeli, toplamaOkutmasi, type Denetim, type ToplamaDenetimi } from './toplama-okutmasi.ts';
import { StokIzgarasi } from './StokIzgarasi.tsx';
import './stok.css';
import { cevaptakiTeslimler, useMalzemeKartiBasimi, useTeslimEtiketi } from './teslim-etiketi.tsx';
import { baskaKac, isMetniTam, izliYap, kisaZaman, miktarli, takipDurumu } from './malzeme-takibi.ts';
import { Ayrinti, YolHucresi } from './SikSatir.tsx';

// Hazırlık: üretimden gelen malzeme istekleri ile toplama listeleri tek ekranda. Depocu istekleri seçip bir liste açar; liste
// en eski girişli gözlerden raf sırasıyla toplanır ve toplanan teslim yerine taşınır. Tek istek listesiz de teslim edilebilir.
type Suzgec = '' | MalzemeIstegiDurumu;
const SEKMELER: { anahtar: Suzgec; baslik: string }[] = [
  ...(['acik', 'stok_yok', 'hazirlaniyor', 'hazirlandi', 'teslim', 'iptal'] as const).map((d) => ({ anahtar: d, baslik: ISTEK_DURUMU[d].etiket })),
  { anahtar: '', baslik: 'Tümü' },
];
// Ekranın ne işe yaradığı ilk bakışta okunsun diye işin adımları sırasıyla, ikonla gösterilir; Taşı da aynı şeridi kullanır.
export interface AkisAdimi { simge: SimgeAdi; baslik: string; alt: string }
export function AkisSeridi({ etiket, adimlar }: { etiket: string; adimlar: readonly AkisAdimi[] }) {
  return (
    <ol className="tc-stok-akis" aria-label={etiket}>
      {adimlar.map((a) => <li key={a.baslik}><Simge ad={a.simge} /><span><strong>{a.baslik}</strong><span>{a.alt}</span></span></li>)}
    </ol>
  );
}
const HAZIRLIK_AKISI: readonly AkisAdimi[] = [
  { simge: 'list', baslik: 'İstek gelir', alt: 'Üretim, Okut panelinde "Malzeme iste" der' },
  { simge: 'check', baslik: 'Seç', alt: 'Tek istek: "Teslim et". Birkaç istek: işaretle, "Liste aç"' },
  { simge: 'route', baslik: 'Raf sırasıyla topla', alt: 'Liste gözleri yürüme sırasına dizer' },
  { simge: 'truck', baslik: 'Bitir', alt: 'Toplanan teslim yerine gider, istekler kapanır' },
];

// Akış her gün aynıdır; ilk açılışta yer kaplamasın diye düğmeyle açılır. Düğme sayfa başındaki Ara ile aynı satırdadır.
function IsteklerBasi() {
  const [acik, setAcik] = useState(false);
  return (
    <>
      <div className="tc-stok-bas">
        <p className="tc-stok-not">Üretimin istediği malzemeyi raftan toplayıp istasyona ya da kişiye götürün. İstek olmadan yer değiştirmek için Transfer.</p>
        <Dugme tur="ikincil" simge="help" aria-expanded={acik} onClick={() => setAcik((a) => !a)}>{acik ? 'Nasıl çalışır: gizle' : 'Nasıl çalışır'}</Dugme>
      </div>
      {acik && <AkisSeridi etiket="Nasıl çalışır" adimlar={HAZIRLIK_AKISI} />}
    </>
  );
}

const LISTE_DURUMU = { topluyor: { etiket: 'Topluyor', ton: 'bilgi' }, bitti: { etiket: 'Bitti', ton: 'tamam' }, iptal: { etiket: 'İptal', ton: 'pasif' } } as const;

type Hedef = { tur: 'istasyon'; istasyonId: string } | { tur: 'konum'; konum: KonumSecimi | null } | { tur: 'sevk' };
const hedefGovdesi = (h: Hedef): ToplamaAcGovdesi['hedef'] =>
  h.tur === 'istasyon' ? (h.istasyonId ? { istasyonId: Number(h.istasyonId) } : null) : h.tur === 'konum' ? (h.konum ? { konumId: h.konum.id } : null) : null;
const hedefHazir = (h: Hedef) => h.tur === 'sevk' || hedefGovdesi(h) !== null;
const useHedefIstasyonlari = () => useQuery({ queryKey: anahtarlar.liste('teslim-kutusu', {}), queryFn: () => api.get<TeslimKutusuCevabi>('/stok/teslim-kutusu') }).data?.hedefIstasyonlar ?? [];
// Çubukta sayının yanında yazar: sevk çıkışı stoktan düşürür, kişi nereye gönderdiğini basmadan görsün.
const hedefEki = (h: Hedef, istasyonlar: TeslimKutusuCevabi['hedefIstasyonlar']): string => {
  const ad = h.tur === 'sevk' ? 'sevk çıkışı' : h.tur === 'konum' ? h.konum?.etiket : istasyonlar.find((i) => String(i.id) === h.istasyonId)?.ad;
  return ad === undefined ? '' : `, ${ad}`;
};
const eksikSatiri = (eksik: boolean, ad: string): FormOzetSatiri[] => (eksik ? [{ ad, deger: null, zorunlu: true }] : []);

// Eksikse istek gitmez, imleç eksik alana gider. Pencere başarıdan sonra kart bildirimi bitene kadar açık kalır; o sürede ikinci basış
// da aynı isteği yeniden göndermez.
function useOzetliGonderim<G extends object>(komut: { isPending: boolean; isSuccess: boolean; mutate: (g: G, o: { onError: () => void }) => void }, satirlar: readonly FormOzetSatiri[]) {
  const [hataNo, setHataNo] = useState(0);
  const gitti = useRef(false);
  return {
    denendi: hataNo > 0,
    alanlar: { hataNo, suruyor: komut.isPending || komut.isSuccess },
    gonder: (govde: () => G) => {
      if (gitti.current) return;
      if (satirlar.length > 0) { setHataNo((n) => n + 1); return; }
      gitti.current = true;
      komut.mutate(govde(), { onError: () => { gitti.current = false; } });
    },
  };
}

// Toplananın gideceği yer: istasyon (istasyonun stok konumu), depo içi bir konum ya da sevkiyat (stoktan düşer).
function HedefSecimi({ deger, degistir, sevkOlur, denendi }: { deger: Hedef; degistir: (h: Hedef) => void; sevkOlur: boolean; denendi: boolean }) {
  const istasyonlar = useHedefIstasyonlari();
  const turler = [
    { tur: 'istasyon', baslik: 'İstasyona', alt: 'Tezgahın stok konumuna taşınır' },
    { tur: 'konum', baslik: 'Konuma', alt: 'Raf gözü, zemin, kabul' },
    ...(sevkOlur ? [{ tur: 'sevk', baslik: 'Sevk çıkışı', alt: 'Toplanan stoktan düşer' }] : []),
  ] as const;
  return (
    <div className="tc-stok-form">
      <div className="tc-stok-ambalajlar" role="group" aria-label="Teslim yeri türü">
        {turler.map((t) => (
          <button key={t.tur} type="button" className="tc-stok-ambalaj" aria-pressed={deger.tur === t.tur}
            onClick={() => degistir(t.tur === 'istasyon' ? { tur: 'istasyon', istasyonId: '' } : t.tur === 'konum' ? { tur: 'konum', konum: null } : { tur: 'sevk' })}>
            <strong>{t.baslik}</strong><span>{t.alt}</span>
          </button>
        ))}
      </div>
      {deger.tur === 'istasyon' && <Secim etiket="İstasyon" bosSecenek="Seçin" value={deger.istasyonId} onChange={(e) => degistir({ tur: 'istasyon', istasyonId: e.target.value })}
        secenekler={istasyonlar.map((i) => ({ deger: String(i.id), baslik: `${i.ad} (${i.kod})` }))} required hata={denendi && deger.istasyonId === '' ? 'İstasyonu seçin.' : undefined} />}
      {deger.tur === 'konum' && <KonumSecici elleHedef etiket="Konum" deger={deger.konum} degistir={(konum) => degistir({ tur: 'konum', konum })} zorunlu hata={denendi && deger.konum === null ? 'Konumu seçin.' : undefined} />}
    </div>
  );
}

function ListeAcPenceresi({ istekler, kapat }: { istekler: MalzemeIstegi[]; kapat: () => void }) {
  const yonlendir = useNavigate();
  const istasyonlar = [...new Set(istekler.map((i) => i.istasyonId))];
  const tekIstasyon = istasyonlar.length === 1 && istasyonlar[0] !== null ? istasyonlar[0]! : null;
  const [ad, setAd] = useState(tekIstasyon !== null ? `${istekler[0]!.istasyonAd ?? 'İstasyon'} hazırlığı` : `${istekler.length} istek`);
  const [hedef, setHedef] = useState<Hedef>(tekIstasyon !== null ? { tur: 'istasyon', istasyonId: String(tekIstasyon) } : { tur: 'konum', konum: null });
  const { komut, onayPenceresi } = useStokKomutu((g: ToplamaAcGovdesi) => korumaliPost<ToplamaAyrintiCevabi>('/stok/toplamalar', g).then((c) => { kapat(); void yonlendir(`/stok/hazirlik/${c.toplama.id}`); return c; }), 'Toplama listesi açıldı.');
  const istasyonAdlari = useHedefIstasyonlari();
  const satirlar = [...eksikSatiri(ad.trim() === '', 'Liste adı'), ...eksikSatiri(!hedefHazir(hedef), hedef.tur === 'istasyon' ? 'İstasyon' : 'Konum')];
  const { denendi, alanlar, gonder } = useOzetliGonderim(komut, satirlar);
  return (
    <Pencere acik kapat={kapat} baslik={`${istekler.length} istek için liste`} tur="yan" formlu simge="list">
      <OzetliForm altta {...alanlar} kaydetAdi="Listeyi aç" gonder={() => { gonder(() => ({ ad, istekIdler: istekler.map((i) => i.id), hedef: hedefGovdesi(hedef) })); }}
        ozet={{ baslik: 'Toplama listesi', sonuc: `${istekler.length} istek${hedefEki(hedef, istasyonAdlari)}`, ...eksikNotu(satirlar, denendi), satirlar }}>
        <section className="tc-ozf-kart" aria-label="Liste">
          <ul className="tc-stok-satirlar">
            {istekler.map((i) => <li key={i.id}><strong className="tc-stok-mono">{i.no}</strong><span className="tc-stok-not">{i.malzemeAd ?? `Kart ${i.malzemeId}`} · {miktarMetni(i.miktar)} · {i.istasyonAd ?? i.kisiAd ?? '—'}</span> <MusteriMali malzemeId={i.malzemeId} /></li>)}
          </ul>
          <Girdi etiket="Liste adı" value={ad} onChange={(e) => setAd(e.target.value)} required hata={denendi && ad.trim() === '' ? 'Listeye ad verin.' : undefined} />
          <HedefSecimi deger={hedef} degistir={setHedef} sevkOlur={false} denendi={denendi} />
          <p className="tc-stok-not">Aynı malzemenin istekleri tek kalemde toplanır. Liste bitince toplanan isteklere açılış sırasıyla dağıtılır; karşılanmayan istek açık kalır.</p>
        </section>
      </OzetliForm>
      {onayPenceresi}
    </Pencere>
  );
}

function YeniListePenceresi({ kapat }: { kapat: () => void }) {
  const yonlendir = useNavigate();
  const [ad, setAd] = useState('');
  const [hedef, setHedef] = useState<Hedef>({ tur: 'sevk' });
  const [kalemler, setKalemler] = useState([{ k: 1, kart: '', miktar: '' }]);
  const { komut, onayPenceresi } = useStokKomutu((g: ToplamaAcGovdesi) => korumaliPost<ToplamaAyrintiCevabi>('/stok/toplamalar', g).then((c) => { kapat(); void yonlendir(`/stok/hazirlik/${c.toplama.id}`); return c; }), 'Toplama listesi açıldı.');
  const istasyonAdlari = useHedefIstasyonlari();
  // Satır silinemez: hiç yazılmamış satır listeye girmez, miktarı silinen satır da yeniden boş sayılır.
  const bosMu = (x: { kart: string; miktar: string }) => x.kart === '' && x.miktar.trim() === '';
  const dolu = kalemler.filter((x) => !bosMu(x));
  const kartsiz = (x: { kart: string; miktar: string }) => !bosMu(x) && !/^\d{1,9}$/.test(x.kart);
  const miktarsiz = (x: { kart: string; miktar: string }) => !bosMu(x) && x.miktar.trim() === '';
  const satirlar = [
    ...eksikSatiri(ad.trim() === '', 'Liste adı'), ...eksikSatiri(dolu.length === 0, 'Kalem'),
    ...kalemEksigi(kalemler, kartsiz, 'Malzeme', 'malzemesi'), ...kalemEksigi(kalemler, miktarsiz, 'Miktar', 'miktarı'),
    ...eksikSatiri(!hedefHazir(hedef), hedef.tur === 'istasyon' ? 'İstasyon' : 'Konum'),
  ];
  const { denendi, alanlar, gonder } = useOzetliGonderim(komut, satirlar);
  return (
    <Pencere acik kapat={kapat} baslik="İsteksiz liste" tur="yan" formlu simge="list">
      <OzetliForm altta {...alanlar} kaydetAdi="Listeyi aç ve rotayı çıkar"
        gonder={() => { gonder(() => ({ ad, hedef: hedefGovdesi(hedef), kalemler: dolu.map((x) => ({ malzemeId: Number(x.kart), miktar: miktarGirdisi(x.miktar) })) })); }}
        ozet={{ baslik: 'Toplama listesi', sonuc: `${dolu.length} kalem${hedefEki(hedef, istasyonAdlari)}`, ...eksikNotu(satirlar, denendi), satirlar }}>
        <section className="tc-ozf-kart" aria-label="Liste">
          <p className="tc-stok-not">Üretimden istek gelmeden malzeme toplamak için, örneğin sipariş sevki.</p>
          <Girdi etiket="Liste adı" placeholder="Örn. Sipariş 7781, hat 2" value={ad} onChange={(e) => setAd(e.target.value)} required hata={denendi && ad.trim() === '' ? 'Listeye ad verin.' : undefined} />
          {kalemler.map((x, i) => (
            <div key={x.k} className="tc-stok-iki">
              <MalzemeSecici etiket="Malzeme" zorunlu={i === 0} deger={x.kart} degistir={(kart) => setKalemler((l) => l.map((y) => (y.k === x.k ? { ...y, kart } : y)))}
                hata={denendi && (kartsiz(x) || (i === 0 && dolu.length === 0)) ? 'Malzemeyi listeden seçin.' : undefined} />
              <Girdi etiket="Miktar" inputMode="decimal" required={i === 0} value={x.miktar} onChange={(e) => setKalemler((l) => l.map((y) => (y.k === x.k ? { ...y, miktar: e.target.value } : y)))}
                hata={denendi && (miktarsiz(x) || (i === 0 && dolu.length === 0)) ? 'Miktarı girin.' : undefined} />
            </div>
          ))}
          <Dugme tur="ikincil" simge="plus" onClick={() => setKalemler((l) => [...l, { k: Math.max(...l.map((y) => y.k)) + 1, kart: '', miktar: '' }])}>Kalem ekle</Dugme>
          <HedefSecimi deger={hedef} degistir={setHedef} sevkOlur denendi={denendi} />
          <p className="tc-stok-not">Her kalem en eski girişli gözlerden ayrılır ve adımlar raf sırasıyla, koridorda yılan düzeninde dizilir.</p>
        </section>
      </OzetliForm>
      {onayPenceresi}
    </Pencere>
  );
}

// Kaynak göz ve parti: uzun konum listesi yerine kod ya da adla arama; o gözde istenen malzemenin serbest satırları seçilir.
// Konum boş açılmaz: en eski girişli konum önerilir (çıkış önerisi), tek parti satırı kendiliğinden seçilir; kullanıcı konumu bırakırsa öneri yeniden kurulmaz.
// Seçim satırın sırasıyla değil parti, statü ve kalitesiyle tutulur: liste yeniden gelip sırası değişse de seçilen parti değişmez, satırın
// kalitesi değişirse seçim düşer. Verilemeyen satır (karar bekleyen, red) seçeneklerde değil altında nedeniyle durur.
type YerdekiSatir = YerdekiStokCevabi['satirlar'][number];
const kaynakAnahtari = (r: YerdekiSatir): string => `${r.partiId ?? '-'}:${r.statuId ?? '-'}${kaliteAdi(r.kaliteDurumu) === null ? '' : `:${r.kaliteDurumu!}`}`;
// Kalitesi serbest olmayan statüsüz satıra "Serbest" yazılmaz; durumunu kalitesi söyler.
const satirMetni = (r: YerdekiSatir, statuAdi: (id: number | null) => string): string => [miktarMetni(r.miktar), r.statuId === null && kaliteAdi(r.kaliteDurumu) !== null ? null : statuAdi(r.statuId), r.partiEtiketi].filter(Boolean).join(' · ');
const VERILMEZ_NEDENI = { serbest: '', karar_bekliyor: 'Karar verilince teslim edilir.', red: 'Teslim edilmez.', sartli: 'Kişiye verilmez; istasyona teslim edilir.' } as const;
// Kişiye teslim yalnız serbest satırdan verilir (ucu öyledir); istasyona teslim şartlıyı da kendi kalitesiyle gönderir.
const kisiyeVerilir = (r: YerdekiSatir): boolean => kaliteAdi(r.kaliteDurumu) === null;
function KaynakSecimi({ verilir, malzemeId, istenen, konum, setKonum, satir, setSatir, denendi }: { verilir: (r: YerdekiSatir) => boolean; malzemeId: number; istenen: string; konum: KonumSecimi | null; setKonum: (k: KonumSecimi | null) => void; satir: string; setSatir: (s: string) => void; denendi: boolean }) {
  const statuAdi = useStatuAdi();
  const onerildi = useRef(false);
  const oneri = useQuery({
    queryKey: anahtarlar.liste('cikis-onerisi', { malzemeId, istenen }),
    queryFn: () => api.get<CikisOnerisiCevabi>(`/stok/malzemeler/${malzemeId}/cikis-onerisi?miktar=${encodeURIComponent(istenen)}`),
    retry: false,
  });
  useEffect(() => {
    const ilk = oneri.data?.oneriler[0];
    if (onerildi.current || ilk === undefined) return;
    onerildi.current = true;
    if (konum === null) setKonum({ id: ilk.konumId, etiket: ilk.konumKod });
  }, [oneri.data, konum, setKonum]);
  const yerdeki = useQuery({
    queryKey: anahtarlar.liste('yerdeki-stok', { konum: konum?.id }),
    queryFn: () => api.get<YerdekiStokCevabi>(`/stok/teslim-kutusu/yerdeki-stok?konumId=${konum!.id}`),
    enabled: konum !== null,
  });
  const hepsi = (yerdeki.data?.satirlar ?? []).filter((r) => r.malzemeId === malzemeId && Number(r.miktar) > 0);
  const satirlar = hepsi.filter(verilir);
  const verilmeyenler = hepsi.filter((r) => !verilir(r));
  const tekAnahtar = satirlar.length === 1 ? kaynakAnahtari(satirlar[0]!) : null;
  useEffect(() => { if (tekAnahtar !== null && satir === '') setSatir(tekAnahtar); }, [tekAnahtar, satir, setSatir]);
  const secimDustu = yerdeki.isSuccess && satir !== '' && !satirlar.some((r) => kaynakAnahtari(r) === satir);
  useEffect(() => { if (secimDustu) setSatir(''); }, [secimDustu, setSatir]);
  return (
    <>
      <FormHucre genislik="yarim"><KonumSecici etiket="Hangi konumdan" deger={konum} degistir={(k) => { setKonum(k); setSatir(''); }} zorunlu hata={!denendi ? undefined : konum === null ? 'Teslimin çıkacağı konumu seçin.' : yerdeki.isSuccess && satirlar.length === 0 ? 'Verilebilir malzemesi olan bir konum seçin.' : undefined} /></FormHucre>
      {konum !== null && <FormHucre genislik="yarim">{yerdeki.isPending ? <DurumKutusu durum="yukleniyor" />
        : yerdeki.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(yerdeki.error)} />
        : satirlar.length === 0 ? <DurumKutusu durum="bos" mesaj={hepsi.length === 0 ? 'Bu konumda istenen malzeme yok' : 'Bu konumda verilebilir malzeme yok'} />
        : <Secim etiket="Parti ve statü" bosSecenek="Seçin" value={satir} onChange={(o) => setSatir(o.target.value)} required
            hata={denendi && satir === '' ? 'Parti ve statüyü seçin.' : undefined}
            secenekler={satirlar.map((r) => ({ deger: kaynakAnahtari(r), baslik: [satirMetni(r, statuAdi), kaliteAdi(r.kaliteDurumu)].filter(Boolean).join(' · ') }))} />}</FormHucre>}
      {verilmeyenler.length > 0 && (
        <FormHucre genislik="tam"><ul className="tc-stok-satirlar" aria-label="Verilemeyen parça">
          {verilmeyenler.map((r) => <li key={kaynakAnahtari(r)}><span>{satirMetni(r, statuAdi)} <KaliteRozeti durum={r.kaliteDurumu} /></span><span className="tc-stok-not">{VERILMEZ_NEDENI[r.kaliteDurumu ?? 'serbest']}</span></li>)}
        </ul></FormHucre>
      )}
    </>
  );
}
// Kaynağın durumu çubukta da yazar. Verilebilir satır yoksa parti alanı çizilmez, eksik olan konumdur; stok okunurken parti eksik sayılmaz.
function useKaynak(malzemeId: number, konum: KonumSecimi | null, satir: string, verilir: (r: YerdekiSatir) => boolean): { secilen: YerdekiSatir | undefined; engel: string | null; eksik: string | null } {
  const yerdeki = useQuery({
    queryKey: anahtarlar.liste('yerdeki-stok', { konum: konum?.id }),
    queryFn: () => api.get<YerdekiStokCevabi>(`/stok/teslim-kutusu/yerdeki-stok?konumId=${konum!.id}`),
    enabled: konum !== null,
  });
  if (konum === null) return { secilen: undefined, engel: null, eksik: 'Konum' };
  if (yerdeki.isPending) return { secilen: undefined, engel: 'Bu konumdaki stok okunuyor.', eksik: null };
  if (yerdeki.isError) return { secilen: undefined, engel: 'Bu konumdaki stok okunamadı.', eksik: null };
  const uygun = yerdeki.data.satirlar.filter((r) => r.malzemeId === malzemeId && Number(r.miktar) > 0 && verilir(r));
  const secilen = uygun.find((r) => kaynakAnahtari(r) === satir);
  return { secilen, engel: null, eksik: uygun.length === 0 ? 'Verilebilir malzemesi olan konum' : secilen === undefined ? 'Parti ve statü' : null };
}

// İstenenden fazla verilebilir (kullanıcı kararı "Uyarıyla izin", kart #1413): veren uyarılır, sunucu kayda yazar.
function IstenenFazlaNotu({ istenen, girilen }: { istenen: string; girilen: string }) {
  const g = Number(miktarGirdisi(girilen));
  if (!Number.isFinite(g) || g <= Number(istenen)) return null;
  return <p className="tc-stok-not" role="status">İstenenden ({miktarMetni(istenen)}) fazla; teslim kaydına "istenenden fazla" yazılır.</p>;
}

const teslimSonucu = (ad: string, miktar: string): string => (miktar.trim() === '' ? 'Miktar yazılmadı' : `${ad} ${miktar.trim()}`);

// İstasyonsuz istek kişiye verilir: malzeme kişinin bulunduğu istasyona taşınır ve istek kapanır.
// İsteğin teslimi (İstekler listesi ve İşler satırı aynı pencereyi açar). 3187 a: istasyona giden istek teslim penceresinde (öneri,
// okutma, çok lot); statülü parça ve elle konum için bugünkü pencere kalır. Kişiye istek kişiye teslim penceresindedir.
// Bir kısmı yoldaysa pencere yalnız kalanı ister.
export function IstekTeslimi({ istek: acilan, kapat, lot }: { istek: MalzemeIstegi; kapat: () => void; lot?: HazirLot }) {
  const istek = acilan.yoldaKismi ? { ...acilan, miktar: acilan.yoldaKismi.kalan } : acilan;
  const [elle, setElle] = useState(false);
  if (istek.istasyonId === null) return <KisiyeTeslim istek={istek} kapat={kapat} />;
  return elle ? <IstasyonaTeslim istek={istek} istasyonId={istek.istasyonId} kapat={kapat} /> : <TeslimPenceresi istek={istek} kapat={kapat} elle={() => setElle(true)} {...(lot ? { hazirLot: lot } : {})} />;
}

function KisiyeTeslim({ istek, kapat }: { istek: MalzemeIstegi; kapat: () => void }) {
  const [konum, setKonum] = useState<KonumSecimi | null>(null);
  const [satir, setSatir] = useState('');
  const [istasyon, setIstasyon] = useState('');
  const [miktar, setMiktar] = useState(miktarMetni(istek.miktar).replace(/\./g, ''));
  const kutu = useQuery({ queryKey: anahtarlar.liste('teslim-kutusu', {}), queryFn: () => api.get<TeslimKutusuCevabi>('/stok/teslim-kutusu') });
  const { secilen: s, engel, eksik } = useKaynak(istek.malzemeId, konum, satir, kisiyeVerilir);
  const kartiSoyle = useKartBildirimi();
  const kartBas = useMalzemeKartiBasimi();
  // 4348 A3: bu teslimle açılan kart cevaptadır; reçete dışı uyarısı pencere kapanırken söylenir.
  const acilan = useRef<readonly AcilanKart[] | undefined>(undefined);
  const teslim = useStokKomutu((g: IstekTeslimGovdesi) => api.post<MalzemeIstegiCevabi>(`/stok/malzeme-istekleri/${istek.id}/teslim-et`, g).then((c) => {
    acilan.current = c.acilanKartlar;
    kartBas(c.acilanKartlar, `${istek.no} teslim edildi; malzeme istasyona taşındı.`);
    return c;
  }),
    null,
    () => { void kartiSoyle({ uretimEmriId: istek.uretimEmriId, partiId: s?.partiId ?? null, malzemeId: istek.malzemeId, acilanKartlar: acilan.current }).finally(kapat); });
  const satirlar = [...eksikSatiri(eksik !== null, eksik ?? ''), ...eksikSatiri(miktar.trim() === '', 'Miktar')];
  const { denendi, alanlar, gonder } = useOzetliGonderim(teslim.komut, satirlar);
  return (
    <Pencere acik kapat={kapat} baslik={`${istek.no} · kişiye teslim`} tur="yan" formlu simge="truck">
      <OzetliForm altta {...alanlar} kapali={engel !== null} kaydetAdi="Teslim edildi" ozet={{ baslik: 'Verilen', sonuc: teslimSonucu('Verilen', miktar), ...(engel === null ? eksikNotu(satirlar, denendi) : { not: engel }), satirlar }}
        gonder={() => { gonder(() => ({ surum: istek.surum, karsilanan: miktarGirdisi(miktar), kaynakKonumId: konum!.id, partiId: s!.partiId, statuId: s!.statuId, istasyonId: istasyon === '' ? null : Number(istasyon) })); }}>
        <section className="tc-ozf-kart" aria-label="Teslim">
        <p className="tc-stok-not">{istek.malzemeAd ?? `Kart ${istek.malzemeId}`} · {istek.kisiAd ?? '—'}. Malzeme kişinin bulunduğu istasyona taşınır.</p>
        <FormIzgara>
        <KaynakSecimi verilir={kisiyeVerilir} malzemeId={istek.malzemeId} istenen={istek.miktar} konum={konum} setKonum={setKonum} satir={satir} setSatir={setSatir} denendi={denendi} />
        <FormHucre genislik="yarim"><Secim etiket="Hangi istasyona" bosSecenek="Kişinin bulunduğu istasyon" value={istasyon} onChange={(o) => setIstasyon(o.target.value)}
          secenekler={(kutu.data?.hedefIstasyonlar ?? []).map((i) => ({ deger: String(i.id), baslik: `${i.ad} (${i.kod})` }))} /></FormHucre>
        <FormHucre genislik="kisa"><Girdi etiket="Verilen miktar" inputMode="decimal" value={miktar} onChange={(o) => setMiktar(o.target.value)} required hata={denendi && miktar.trim() === '' ? 'Miktarı girin.' : undefined} /></FormHucre>
        </FormIzgara>
        <IstenenFazlaNotu istenen={istek.miktar} girilen={miktar} />
        </section>
      </OzetliForm>
      {teslim.onayPenceresi}
    </Pencere>
  );
}

// İstasyona giden istek teslimle karşılanır; istasyon teslim alınca stok taşınır ve istek kapanır.
function IstasyonaTeslim({ istek, istasyonId, kapat }: { istek: MalzemeIstegi; istasyonId: number; kapat: () => void }) {
  const [konum, setKonum] = useState<KonumSecimi | null>(null);
  const [satir, setSatir] = useState('');
  const [miktar, setMiktar] = useState(miktarMetni(istek.miktar).replace(/\./g, ''));
  const [kimlik] = useState(yeniIstekKimligi);
  const { secilen: s, engel, eksik } = useKaynak(istek.malzemeId, konum, satir, teslimeUygun);
  const adimSecimi = useIstekAdimi(istek.uretimEmriId, istasyonId);
  const kartiSoyle = useKartBildirimi();
  const acilan = useRef<readonly AcilanKart[] | undefined>(undefined);
  const etiketle = useTeslimEtiketi();
  const gonderKomutu = useStokKomutu((g: TeslimGonderGovdesi) => korumaliPost<TeslimCevabi>('/stok/teslimler/gonder', g).then((c) => {
    acilan.current = c.acilanKartlar;
    etiketle(cevaptakiTeslimler(c), { on: `${istek.no} için teslim gönderildi.` });
    return c;
  }),
    null,
    () => { void kartiSoyle({ uretimEmriId: istek.uretimEmriId, partiId: s?.partiId ?? null, malzemeId: istek.malzemeId, acilanKartlar: acilan.current }).finally(kapat); });
  const satirlar = [...eksikSatiri(eksik !== null, eksik ?? ''), ...eksikSatiri(miktar.trim() === '', 'Miktar')];
  const { denendi, alanlar, gonder } = useOzetliGonderim(gonderKomutu.komut, satirlar);
  return (
    <Pencere acik kapat={kapat} baslik={`${istek.no} · ${istek.istasyonAd ?? 'istasyona'} teslim`} tur="yan" formlu simge="truck">
      <OzetliForm altta {...alanlar} kapali={engel !== null} kaydetAdi="Teslim et" ozet={{ baslik: 'Gönderilen', sonuc: teslimSonucu('Gönderilen', miktar), ...(engel === null ? eksikNotu(satirlar, denendi) : { not: engel }), satirlar }}
        gonder={() => {
          gonder(() => ({
            malzemeId: istek.malzemeId, miktar: miktarGirdisi(miktar), partiId: s!.partiId, statuId: s!.statuId, ...kaliteGovdesi(s!), kaynak: { konumId: konum!.id },
            hedef: { istasyonId }, istekId: istek.id, not: null, kaynakKimligi: kimlik, ...(adimSecimi.adim === null ? {} : { isEmriId: adimSecimi.adim.isEmriId }),
          }));
        }}>
        <section className="tc-ozf-kart" aria-label="Teslim">
        <p className="tc-stok-not">{istek.malzemeAd ?? `Kart ${istek.malzemeId}`} · istenen {miktarMetni(istek.miktar)}</p>
        <IstekAdimiSecimi t={adimSecimi} />
        <FormIzgara>
        <KaynakSecimi verilir={teslimeUygun} malzemeId={istek.malzemeId} istenen={istek.miktar} konum={konum} setKonum={setKonum} satir={satir} setSatir={setSatir} denendi={denendi} />
        <FormHucre genislik="kisa"><Girdi etiket="Gönderilen miktar" inputMode="decimal" value={miktar} onChange={(o) => setMiktar(o.target.value)} required hata={denendi && miktar.trim() === '' ? 'Miktarı girin.' : undefined} /></FormHucre>
        </FormIzgara>
        <IstenenFazlaNotu istenen={istek.miktar} girilen={miktar} />
        </section>
      </OzetliForm>
      {gonderKomutu.onayPenceresi}
    </Pencere>
  );
}

function Istekler() {
  const yazabilir = useIslem('stok.transfer');
  const [durum, setDurum] = useState<Suzgec>('acik');
  const [iz, setIz] = useState<IzliIstek | null>(null);
  const [sayfa, setSayfa] = useState(1);
  const [siralama, setSiralama] = useState<Siralama | null>(null);
  const [secim, setSecim] = useState<Record<number, IzliIstek>>({});
  const [liste, setListe] = useState(false);
  const [teslim, setTeslim] = useState<IzliIstek | null>(null);
  const sorgu = new URLSearchParams({ sayfa: String(sayfa), ...(durum === '' ? {} : { durum }), ...(siralama === null ? {} : { sirala: siralama.alan, yon: siralama.yon }) });
  const l = useQuery({ queryKey: anahtarlar.liste('malzeme-istekleri', { durum, sayfa, ...siralama }), queryFn: () => api.get<MalzemeIstekleriCevabi>(`/stok/malzeme-istekleri?${sorgu}`) });
  const satirlar = useMemo(() => (l.data?.satirlar ?? []).map(izliYap), [l.data]);
  const sayilar = useBekleyenSayilari();
  const sekmeler = SEKMELER.map((k) => (k.anahtar in sayilar ? { ...k, sayi: sayilar[k.anahtar as BekleyenDurum] } : k));
  const [iptalEdilecek, setIptalEdilecek] = useState<IzliIstek | null>(null);
  const iptal = useStokKomutu((g: { id: number; surum: number }) => api.post(`/stok/malzeme-istekleri/${g.id}/iptal-et`, { surum: g.surum }), 'İstek iptal edildi.',
    () => setIptalEdilecek(null));
  // Hazırlanan isteğin lotu doğmuştur: listeye alınmaz, elle teslim ya da iptal edilmez (lot Okut'tan gider).
  const secilebilir = (i: IzliIstek) => yazabilir && ACIK.includes(i.durum) && i.durum !== 'hazirlandi' && i.toplamaId === null && !i.yoldaTeslim;
  // Bir kısmı yoldaysa liste bütün miktarı toplardı; kalan yalnız satırdan teslim edilir.
  const teslimEdilir = (i: IzliIstek) => secilebilir(i) || secilebilir({ ...i, yoldaTeslim: i.yoldaKismi ? null : i.yoldaTeslim });
  const secililer = Object.values(secim);
  const degistir = (i: IzliIstek) => setSecim((s) => { const y = { ...s }; if (y[i.id]) delete y[i.id]; else y[i.id] = i; return y; });
  const malzemeAdi = (i: IzliIstek) => i.malzemeAd ?? `Kart ${i.malzemeId}`;
  const telefon = useTelefon();
  const secimKutusu = (i: IzliIstek) => <input type="checkbox" aria-label={`${i.no} seç`} checked={secim[i.id] !== undefined} onChange={() => degistir(i)} />;
  const islemler = (i: IzliIstek) => (
    <span className="tc-mty-dugmeler">
      {teslimEdilir(i) && <Dugme simge="truck" aria-label={`${i.no}: teslim et`} title="Teslim et" onClick={() => setTeslim(i)}>{telefon && 'Teslim et'}</Dugme>}
      <Menu etiket={`${i.no}: ayrıntı ve diğer işlemler`} ipucu="Ayrıntı, diğer işlemler" ogeler={[
        { anahtar: 'ayrinti', baslik: 'Ayrıntıyı gör', simge: 'clock', sec: () => setIz(i) },
        ...(secilebilir(i) ? [{ anahtar: 'iptal', baslik: 'İsteği iptal et', simge: 'x' as const, ton: 'tehlike' as const, sec: () => setIptalEdilecek(i) }] : []),
      ]} />
    </span>
  );
  const yerAdi = (i: IzliIstek) => i.istasyonAd ?? `${i.kisiAd ?? '—'} (kişiye)`;
  // Hücre iki katlıdır: iş, kişi ve yer yana kaydırmadan okunur; tamamı ayrıntıda.
  const lotMetni = (i: IzliIstek): string | null => {
    const l = [...new Set(i.takip.t.parcalar.filter((p) => ['alindi', 'yolda', 'sepette'].includes(p.hal)).map((p) => p.lot).filter((x) => x !== null))];
    return l.length === 0 ? null : l.length > 1 ? `${String(l.length)} lot` : `Lot ${l[0]!}`;
  };
  const miktari = (i: IzliIstek) => (i.karsilanan === null ? miktarli(i.takip.t, i.miktar) : `${miktarMetni(i.karsilanan)}/${miktarMetni(i.miktar)} geldi`);
  const baska = (i: IzliIstek): string | null => { const { n, ad } = baskaKac(i.takip.t); return n === 0 ? null : `+${String(n)} ${ad} daha`; };
  const cift = (ust: ReactNode, alt: string | null, not: string | null = null) => <span className="tc-mty-iki"><span>{ust}</span>{alt && <small>{alt}</small>}{not && <em>{not}</em>}</span>;
  const sutunlar: Sutun<IzliIstek>[] = [
    ...(yazabilir && !telefon ? [{ anahtar: 'sec', baslik: '', sabit: 'sol' as const, csv: false as const, hucre: (i: IzliIstek) => (secilebilir(i) ? secimKutusu(i) : <span />) }] : []),
    { anahtar: 'no', sabit: 'sol', baslik: 'İstek, malzeme', sirala: true, csv: (i) => `${i.no}, ${malzemeAdi(i)}`, hucre: (i) => <>{telefon && secilebilir(i) && secimKutusu(i)}{cift(<strong>{malzemeAdi(i)}</strong>, [i.no, lotMetni(i)].filter(Boolean).join(' · '))}</> },
    { anahtar: 'miktar', kartta: true, baslik: 'Miktar', hizala: 'sag', csv: miktari, hucre: (i) => <strong>{miktari(i)}</strong> },
    { anahtar: 'durum', kartta: true, baslik: 'Şimdi', sirala: true, csv: (i) => takipDurumu(i.takip.t).etiket, hucre: (i) => <YolHucresi t={i.takip.t} /> },
    { anahtar: 'is', kartta: true, baslik: 'İş, nereye', csv: (i) => `${isMetniTam(i.takip.t)}, ${yerAdi(i)}`, hucre: (i) => cift([i.takip.t.emirNo ?? 'Emirsiz', i.takip.t.op].filter(Boolean).join(' · '), `→ ${yerAdi(i)}`) },
    { anahtar: 'kim', kartta: true, baslik: 'İsteyen', sirala: true, csv: (i) => i.kisiAd ?? '', hucre: (i) => cift(i.kisiAd ?? '—', kisaZaman(i.acilis), baska(i)) },
    { anahtar: 'acilis', baslik: 'Açılış', sirala: true, ilkGizli: true, hucre: (i) => zamanMetni(i.acilis) },
    { anahtar: 'aciklama', baslik: 'Açıklama', kes: true, bossaGizle: true, csv: (i) => i.aciklama ?? '', hucre: (i) => i.aciklama ?? '—' },
    ...(durum === 'acik' || durum === 'stok_yok' ? [] : [{ anahtar: 'toplama', baslik: 'Toplama listesi', mono: true, csv: (i: IzliIstek) => i.toplamaNo ?? '', hucre: (i: IzliIstek) => (i.toplamaId !== null ? <Link to={`/stok/hazirlik/${String(i.toplamaId)}`}>{i.toplamaNo}</Link> : '—') }]),
    { anahtar: 'islem', baslik: 'İşlem', eylem: true, sabit: 'sag', csv: false, hucre: islemler },
  ];
  return (
    <Kart baslik="Bekleyen istekler" sag={<Yenile sorgu={l} ad="Malzeme istekleri" />}>
      <div className="tc-stok-form tc-stok-istek-listesi">
        {yazabilir && <p className="tc-stok-not tc-stok-dar-gizli">Tek isteği hemen götürecekseniz satırdaki kamyon simgesine basın. Birkaç isteği aynı turda toplamak için kutucukla seçip "Liste aç".</p>}
        {secililer.length > 0 && (
          <div className="tc-stok-eylem">
            <span className="tc-stok-not"><strong>{secililer.length}</strong> istek seçildi</span>
            <Dugme tur="birincil" simge="list" onClick={() => setListe(true)}>Liste aç</Dugme>
            <Dugme tur="ikincil" onClick={() => setSecim({})}>Seçimi bırak</Dugme>
          </div>
        )}
        {l.isError && !l.data ? <DurumKutusu durum="hata" mesaj={hataMetni(l.error)} yenile={() => void l.refetch()} />
          : l.isPending ? <DurumKutusu durum="yukleniyor" />
          : <StokIzgarasi anahtar="stok:malzeme-istekleri" kip="kayit" sayfali etiket="Malzeme istekleri" serit={(i) => takipDurumu(i.takip.t).ton} sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(i) => i.id} bosMesaj={durum === 'acik' ? 'Bekleyen malzeme isteği yok. İstekler üretimden, Okut panelindeki "Malzeme iste" ile gelir.' : 'Bu durumda istek yok.'}
            siralama={siralama} siralamaDegistir={(y) => { setSiralama(y); setSayfa(1); }}
            gorunumler={{
              hazir: sekmeler.map((k) => ({ ad: k.baslik, deger: k.anahtar, etkin: durum === k.anahtar, sayi: 'sayi' in k && k.sayi ? k.sayi : null })),
              simdiki: () => durum,
              uygula: (d) => { const k = SEKMELER.find((x) => x.anahtar === d); if (k) { setDurum(k.anahtar); setSayfa(1); setSecim({}); } },
            }}
            {...(l.data ? { sayfalama: { sayfa: l.data.sayfa, sayfaBoyu: l.data.sayfaBoyu, toplam: l.data.toplam, degistir: setSayfa } } : {})} />}
      </div>
      {liste && <ListeAcPenceresi istekler={secililer} kapat={() => { setListe(false); setSecim({}); }} />}
      {iz && <Ayrinti t={iz.takip.t} kapat={() => setIz(null)} />}
      {teslim && <IstekTeslimi istek={teslim} kapat={() => setTeslim(null)} />}
      {iptal.onayPenceresi}
      <OnayPenceresi acik={iptalEdilecek !== null} tehlikeli baslik={`${iptalEdilecek?.no ?? ''} iptal edilsin mi?`} onayMetni="İsteği iptal et" yukleniyor={iptal.komut.isPending}
        onayla={() => { if (iptalEdilecek) iptal.komut.mutate({ id: iptalEdilecek.id, surum: iptalEdilecek.surum }); }} vazgec={() => setIptalEdilecek(null)}>
        <p>{iptalEdilecek ? `${malzemeAdi(iptalEdilecek)}, miktar ${miktarMetni(iptalEdilecek.miktar)}. ` : ''}İstek kapanır; malzeme yine gerekirse isteyen kişi yeni istek açar.</p>
      </OnayPenceresi>
    </Kart>
  );
}

// Sekmelerdeki sayı, o sekmede görünecek satır sayısıdır: üç bekleyen durum için birer küçük sorgu (yalnız toplam okunur).
const BEKLEYEN_DURUMLAR = ['acik', 'stok_yok', 'hazirlaniyor', 'hazirlandi'] as const;
type BekleyenDurum = (typeof BEKLEYEN_DURUMLAR)[number];
function useBekleyenSayilari(): Partial<Record<BekleyenDurum, number>> {
  const sonuc = useQueries({
    queries: BEKLEYEN_DURUMLAR.map((d) => ({
      queryKey: anahtarlar.liste('malzeme-istekleri', { durum: d, sayi: true }),
      queryFn: () => api.get<MalzemeIstekleriCevabi>(`/stok/malzeme-istekleri?durum=${d}&sayfaBoyu=1`),
    })),
  });
  return Object.fromEntries(BEKLEYEN_DURUMLAR.flatMap((d, n) => {
    const t = sonuc[n]?.data?.toplam;
    return typeof t === 'number' ? [[d, t]] : [];
  }));
}

function Listeler() {
  const yetkili = useIslem('stok.toplama');
  const [yeni, setYeni] = useState(false);
  const l = useQuery({ queryKey: anahtarlar.liste('toplamalar', {}), queryFn: () => api.get<ToplamalarCevabi>('/stok/toplamalar?sayfaBoyu=20') });
  return (
    <Kart baslik="Toplama listeleri" sag={<Yenile sorgu={l} ad="Toplama listeleri" />}>
      <div className="tc-stok-form">
        <p className="tc-stok-not">Liste, seçilen malzemelerin raf sırasına dizilmiş toplama turudur; açık listeyi buradan sürdürün.</p>
        {yetkili && <div className="tc-stok-eylem"><Dugme tur="ikincil" simge="plus" onClick={() => setYeni(true)}>İsteksiz liste</Dugme></div>}
        {l.isError && !l.data ? <DurumKutusu durum="hata" mesaj={hataMetni(l.error)} /> : (
          <StokIzgarasi anahtar="stok:toplama-listeleri" etiket="Toplama listeleri" serit={(t) => LISTE_DURUMU[t.durum].ton} satirlar={l.data?.satirlar ?? []} satirAnahtari={(t) => t.id} mesgul={l.isPending} bosMesaj='Henüz liste yok. İstekleri seçip "Liste aç" deyin.'
            sutunlar={[
              { anahtar: 'no', baslik: 'Liste', mono: true, sabit: 'sol', csv: (t) => t.no, hucre: (t) => <Link to={`/stok/hazirlik/${t.id}`}>{t.no}</Link> },
              { anahtar: 'ad', baslik: 'Ad', kartta: true, kes: true, hucre: (t) => t.ad },
              { anahtar: 'z', baslik: 'Açılış', hucre: (t) => zamanMetni(t.acilis) },
              { anahtar: 'i', baslik: 'İlerleme', kartta: true, hizala: 'sag', hucre: (t) => `${t.toplanan}/${t.adimSayisi}` },
              { anahtar: 'd', baslik: 'Durum', kartRozet: true, hucre: (t) => <><Rozet ton={LISTE_DURUMU[t.durum].ton}>{LISTE_DURUMU[t.durum].etiket}</Rozet>{t.eksikVar && <Rozet ton="uyari">Eksik</Rozet>}</> },
            ]} />
        )}
      </div>
      {yeni && <YeniListePenceresi kapat={() => setYeni(false)} />}
    </Kart>
  );
}

// Okutma isteğe bağlıdır: okunan kod göz koduyla ya da parti etiketiyle eşleşmezse adım toplanmaz.
const DENETIM_ROZETI: Readonly<Record<OkutmaTonu, RozetTonu>> = { tamam: 'tamam', uyari: 'uyari', hata: 'hata' };
function DenetimRozeti({ ad, d }: { ad: string; d: Denetim }) {
  return <Rozet ton={d ? DENETIM_ROZETI[d.ton] : 'pasif'} gorunum="cizgi">{ad}: {d ? d.metin : 'okutulmadı'}</Rozet>;
}

// 1907 a: okutma isteğe bağlıdır; okutulan göz ve lot denetlenir, yanlışı Toplandı'yı kapatır. Okuyucu alan seçmeden de okur.
// Son okutmalar listenin ekranındadır (`gecmis`): adım değişince şerit silinmez.
// Komut barkodları (1909): Kaydet Toplandı'dır; Miktar, Artı ve Eksi alınan miktarı yazar; Geri al okutma denetimini siler.
// Bu ekranın bilmediği komut `ustKomut`a gider (Okut panelinin Topla modu, 1912).
function SiradakiAdim({ id, t, gecmis, ustKomut }: { id: number; t: ToplamaAyrintiCevabi; gecmis: OkutmaGecmisi; ustKomut?: KomutIsleyici }) {
  const sira = t.adimlar.find((a) => !a.toplandi)!;
  const [miktar, setMiktar] = useState(miktarMetni(sira.miktar).replace(/\./g, ''));
  const [denetim, setDenetim] = useState<ToplamaDenetimi>(DENETIM_BASI);
  const lotCoz = useMutation({
    mutationFn: (v: { kod: string; ham: string }) => api.get<KodCozCevabi>(`/stok/kod-coz?kod=${encodeURIComponent(v.kod)}`),
    onSuccess: (c, v) => {
      const d = lotSonucu(sira, c);
      setDenetim((x) => ({ ...x, lot: d }));
      gecmis.bildir(v.ham, d.ton, d.metin);
    },
    onError: (e, v) => gecmis.bildir(v.ham, 'hata', hataMetni(e)),
  });
  const okundu = (ham: string) => {
    const o = toplamaOkutmasi(sira, ham);
    if (o.tur === 'lot-coz') { lotCoz.mutate({ kod: o.kod, ham }); return; }
    if (o.tur !== 'yabanci') setDenetim((x) => ({ ...x, [o.tur]: o.denetim }));
    gecmis.bildir(ham, o.denetim.ton, o.denetim.metin);
  };
  const topla = useStokKomutu((g: AdimToplaGovdesi & { adimId: number }) => {
    const { adimId, ...govde } = g;
    return korumaliPost<ToplamaAyrintiCevabi>(`/stok/toplamalar/${id}/adimlar/${adimId}/topla`, govde);
  }, 'Toplandı.');
  const yanlis = okutmaEngeli(denetim);
  const m = miktarGirdisi(miktar);
  const miktarGecerli = Number(m) > 0 || belirsizMiktarVar(m);
  const toplandi = () => topla.komut.mutate({ adimId: sira.id, surum: t.toplama.surum, ...(Number(m) !== Number(sira.miktar) ? { miktar: m } : {}) });
  const komut: KomutIsleyici = (k) => {
    switch (k.ad) {
      case 'KAYDET':
        if (yanlis) return { ton: 'hata', metin: 'Okunan kod adımla eşleşmiyor; doğrusunu okut' };
        if (!miktarGecerli) return { ton: 'uyari', metin: 'Alınan miktarı yaz' };
        if (topla.komut.isPending) return { ton: 'uyari', metin: 'Önceki kayıt sürüyor' };
        toplandi();
        return { ton: 'tamam', metin: `Toplandı: ${sira.konumKod}` };
      case 'MIKTAR': setMiktar(String(k.miktar)); return { ton: 'tamam', metin: `Alınan miktar ${k.miktar}` };
      case 'ARTI': case 'EKSI': {
        const yeni = Math.max(0, (Number(m) || 0) + (k.ad === 'ARTI' ? 1 : -1));
        setMiktar(String(yeni));
        return { ton: 'tamam', metin: `Alınan miktar ${yeni}` };
      }
      case 'GERI-AL': setDenetim(DENETIM_BASI); return { ton: 'tamam', metin: 'Okutma denetimi silindi' };
      case 'EVET': case 'VAZGEC': case 'MOD': return ustKomut?.(k) ?? null;
    }
  };
  return (
    <Kart baslik={`Sıradaki adım ${sira.sira}`}>
      <div className="tc-stok-form">
        <div className="tc-stok-adim">
          <strong className="tc-stok-adim-konum tc-stok-mono">{sira.konumKod}</strong>
          <div><strong>{sira.malzemeAd ?? `Kart ${sira.malzemeId}`}</strong> <MusteriMali malzemeId={sira.malzemeId} partiId={sira.partiId} /><p className="tc-stok-not">{sira.partiEtiketi ?? 'Parti bilinmiyor'}</p></div>
          <strong className="tc-stok-buyuk-miktar">{miktarMetni(sira.miktar)}</strong>
        </div>
        <p className="tc-stok-bilgi" role="status" aria-label="Okutma denetimi"><DenetimRozeti ad="Göz" d={denetim.goz} /><DenetimRozeti ad="Lot" d={denetim.lot} /></p>
        <div className="tc-stok-iki">
          <KodOkuyucu sik dokunmatikteOdakYok okundu={okundu} bekliyor={lotCoz.isPending} geribildirim={gecmis} komut={komut}
            ipucu="İsteğe bağlı: önce göz, sonra lot ya da malzeme etiketi. Okutulan kod denetlenir." />
          <Girdi etiket="Alınan miktar" inputMode="decimal" value={miktar} onChange={(e) => setMiktar(e.target.value)} ipucu="Azı kısmi toplamadır; eksik listede görünür." />
        </div>
        {yanlis && <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">Okunan kod bu adımın gözüyle ya da lotuyla eşleşmiyor; doğrusunu okut.</p>}
        <div className="tc-stok-sag">
          <Dugme tur="birincil" simge="check" disabled={yanlis || !miktarGecerli} yukleniyor={topla.komut.isPending} onClick={toplandi}>Toplandı</Dugme>
        </div>
      </div>
      {topla.onayPenceresi}
    </Kart>
  );
}

function ListeAyrintisi({ id }: { id: number }) {
  const sahibi = useMalinSahibi();
  const yetkili = useIslem('stok.toplama');
  const kartBas = useMalzemeKartiBasimi();
  const { bildir } = useBildirim();
  const t = useQuery({ queryKey: anahtarlar.ayrinti('toplama', id), queryFn: () => api.get<ToplamaAyrintiCevabi>(`/stok/toplamalar/${id}`) });
  const kapat = useStokKomutu((g: ToplamaKapatGovdesi) => korumaliPost<ToplamaAyrintiCevabi>(`/stok/toplamalar/${id}/kapat`, g).then((c) => {
    kartBas(c.acilanKartlar, 'Liste kapatıldı.');
    if (c.dusenIstekler?.length) bildir('bilgi', `Emri kapandığı için iptal olan istek: ${c.dusenIstekler.map((i) => `${i.no} (${i.emirNo ?? 'emir'})`).join(', ')}.`);
    return c;
  }), null);
  const gecmis = useOkutmaGecmisi();
  if (t.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (t.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(t.error)} yenile={() => void t.refetch()} />;
  const { toplama, adimlar, kalemler, hedef, istekler } = t.data;
  const sira = adimlar.find((a) => !a.toplandi);
  const acik = toplama.durum === 'topluyor';
  return (
    <section className="tc-stok">
      <SayfaBasi baslik={`Toplama listesi ${toplama.no}`} alt={`${toplama.ad} · ${zamanMetni(toplama.acilis)} · ${toplama.kisiAd ?? '—'}`}
        sag={<>
          <Rozet ton={LISTE_DURUMU[toplama.durum].ton}>{LISTE_DURUMU[toplama.durum].etiket}</Rozet>
          {acik && yetkili && <Dugme tur="birincil" onClick={() => kapat.komut.mutate({ surum: toplama.surum, durum: 'bitti' })}>Bitir</Dugme>}
          {acik && yetkili && <Dugme onClick={() => kapat.komut.mutate({ surum: toplama.surum, durum: 'iptal' })}>İptal</Dugme>}
        </>} />
      <p className="tc-stok-not">Teslim yeri: <strong>{hedef ? (hedef.ad ? `${hedef.kod} · ${hedef.ad}` : hedef.kod) : 'Sevk çıkışı (toplanan stoktan düşer)'}</strong>
        <Link to="/stok?pencere=istekler"> · Malzeme isteklerine dön</Link></p>
      <div className="tc-stok-ilerleme" role="progressbar" aria-valuemin={0} aria-valuemax={toplama.adimSayisi} aria-valuenow={toplama.toplanan} aria-label="Toplanan adım">
        <svg viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="6" rx="3" className="tc-stok-cubuk-zemin" /><rect width={toplama.adimSayisi ? (toplama.toplanan / toplama.adimSayisi) * 100 : 0} height="6" rx="3" className="tc-stok-cubuk-dolu" /></svg>
        <span className="tc-stok-not">{toplama.toplanan} / {toplama.adimSayisi} adım</span>
      </div>
      {toplama.eksikVar && <p className="tc-stok-bilgi tc-stok-bilgi-uyari">Bazı kalemler depoda yetmedi: {kalemler.filter((k) => Number(k.eksik) > 0).map((k) => `${k.malzemeAd ?? `kart ${k.malzemeId}`} ${miktarMetni(k.eksik)} eksik`).join(', ')}. Eksik için göz uydurulmadı.</p>}
      {acik && sira && yetkili && <SiradakiAdim key={sira.id} id={id} t={t.data} gecmis={gecmis} />}
      {acik && !sira && <DurumKutusu durum="bos" mesaj="Bütün adımlar toplandı; listeyi bitirebilirsin." />}
      <Kart baslik="Rota">
        <Tablo etiket="Toplama adımları" sabitSira kip="kaydir" satirlar={adimlar} satirAnahtari={(a) => a.id}
          sutunlar={[
            { anahtar: 's', baslik: '#', hizala: 'sag', hucre: (a) => a.sira },
            { anahtar: 'k', baslik: 'Konum', mono: true, hucre: (a) => <Link to={`/stok/konumlar/${a.konumId}`}>{a.konumKod}</Link> },
            { anahtar: 'm', baslik: 'Malzeme', kes: true, hucre: (a) => a.malzemeAd ?? `Kart ${a.malzemeId}` },
            { anahtar: 'p', baslik: 'Parti', kes: true, hucre: (a) => a.partiEtiketi ?? '—' },
            ...kiminSutunu(adimlar, sahibi),
            { anahtar: 'q', baslik: 'Miktar', hizala: 'sag', hucre: (a) => <strong>{a.toplanan !== null && a.toplanan !== a.miktar ? `${miktarMetni(a.toplanan)} / ` : ''}{miktarMetni(a.miktar)}</strong> },
            { anahtar: 'd', baslik: '', hucre: (a) => (a.toplandi ? <Rozet ton="tamam">Toplandı</Rozet> : a.id === sira?.id ? <Rozet ton="bilgi">Sırada</Rozet> : <span />) },
          ]} />
      </Kart>
      {istekler.length > 0 && (
        <Kart baslik="Karşılanan istekler">
          <ul className="tc-stok-satirlar">
            {istekler.map((i) => <li key={i.id}><strong className="tc-stok-mono">{i.no}</strong>
              <span className="tc-stok-not">{miktarMetni(i.miktar)}{i.karsilanan !== null ? ` · verilen ${miktarMetni(i.karsilanan)}` : ''} · {ISTEK_DURUMU[i.durum].etiket}</span></li>)}
          </ul>
          {acik && <p className="tc-stok-not">Liste bitince toplanan isteklere açılış sırasıyla dağıtılır; karşılanmayan istek açık kalır.</p>}
        </Kart>
      )}
      {kapat.onayPenceresi}
    </section>
  );
}

// Okut panelinin Topla modu (1912): açık listenin sıradaki adımı panelde. Tek açık liste varsa o açılır; liste kapatma ve rota
// Hazırlık sayfasında kalır.
export function ToplaModu({ ustKomut }: { ustKomut?: KomutIsleyici }) {
  const yetkili = useIslem('stok.toplama');
  const [secili, setSecili] = useState<number | null>(null);
  const l = useQuery({ queryKey: anahtarlar.liste('toplamalar', {}), queryFn: () => api.get<ToplamalarCevabi>('/stok/toplamalar?sayfaBoyu=20'), enabled: yetkili });
  if (!yetkili) return <DurumKutusu durum="hata" mesaj="Toplama için stok toplama yetkisi gerekir." />;
  if (l.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (l.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(l.error)} yenile={() => void l.refetch()} />;
  const acik = l.data.satirlar.filter((x) => x.durum === 'topluyor');
  const id = secili ?? (acik.length === 1 ? acik[0]!.id : null);
  if (acik.length === 0) return <DurumKutusu durum="bos" mesaj="Açık toplama listesi yok. Liste Malzeme istekleri sayfasında açılır." />;
  if (id === null) {
    return (
      <ul className="tc-stok-isler tc-stok-teslim-liste" aria-label="Açık toplama listeleri">
        {acik.map((x) => (
          <li key={x.id} className="tc-stok-is">
            <div><strong className="tc-stok-mono">{x.no}</strong><span>{x.ad} · {x.toplanan}/{x.adimSayisi} adım</span></div>
            <Dugme tur="birincil" simge="truck" onClick={() => setSecili(x.id)}>Topla</Dugme>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <>
      <div className="tc-stok-eylem">
        {acik.length > 1 && <Dugme simge="back" onClick={() => setSecili(null)}>Listeler</Dugme>}
        <Link to={`/stok/hazirlik/${id}`}>Listeyi sayfada aç</Link>
      </div>
      <PaneldeListe key={id} id={id} {...(ustKomut ? { ustKomut } : {})} />
    </>
  );
}

function PaneldeListe({ id, ustKomut }: { id: number; ustKomut?: KomutIsleyici }) {
  const t = useQuery({ queryKey: anahtarlar.ayrinti('toplama', id), queryFn: () => api.get<ToplamaAyrintiCevabi>(`/stok/toplamalar/${id}`) });
  const gecmis = useOkutmaGecmisi();
  if (t.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (t.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(t.error)} yenile={() => void t.refetch()} />;
  const { toplama, adimlar } = t.data;
  const sira = adimlar.find((a) => !a.toplandi);
  return (
    <>
      <p className="tc-stok-not"><strong className="tc-stok-mono">{toplama.no}</strong> · {toplama.ad} · {toplama.toplanan} / {toplama.adimSayisi} adım</p>
      {toplama.durum === 'topluyor' && sira
        ? <SiradakiAdim key={sira.id} id={id} t={t.data} gecmis={gecmis} {...(ustKomut ? { ustKomut } : {})} />
        : <DurumKutusu durum="bos" mesaj="Bütün adımlar toplandı; listeyi Malzeme istekleri sayfasında bitir." />}
    </>
  );
}

// Lot bekleyen kartlar (Soru 129): malzeme stokta yokken yapılan sayımın istisna kartları. Kart açılır, lota bağlanır ya da basılır.
function LotBekleyenKartlar() {
  const [acik, setAcik] = useState<number | null>(null);
  const l = useQuery({ queryKey: [...anahtarlar.hepsi, 'lot-bekleyen-kartlar'], queryFn: () => api.get<LotBekleyenKartlarCevabi>('/stok/lot-bekleyen-kartlar') });
  if (l.isPending || (l.isSuccess && l.data.kartlar.length === 0)) return null;
  type Satir = LotBekleyenKartlarCevabi['kartlar'][number];
  return (
    <Kart baslik="Lot bekleyen kartlar">
      {l.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(l.error)} yenile={() => void l.refetch()} /> : (
        <Tablo etiket="Lot bekleyen kartlar" kip="kaydir" satirlar={l.data.kartlar} satirAnahtari={(x: Satir) => x.refakat.id} bosMesaj="Lot bekleyen kart yok."
          sutunlar={[
            { anahtar: 'kart', baslik: 'Kart', mono: true, sabit: 'sol', hucre: (x: Satir) => x.refakat.etiket },
            { anahtar: 'malzeme', baslik: 'Malzeme', kes: true, hucre: (x: Satir) => x.refakat.malzemeAd ?? x.refakat.malzemeKod ?? `Kart ${x.refakat.malzemeId}` },
            { anahtar: 'bekleyen', baslik: 'Lotsuz düşülen', hizala: 'sag', hucre: (x: Satir) => birimliMiktar(x.bekleyen, x.refakat.birim) },
            { anahtar: 'zaman', baslik: 'Açıldı', hucre: (x: Satir) => zamanMetni(x.refakat.kayitZamani) },
            { anahtar: 'eylem', baslik: '', hizala: 'sag', sabit: 'sag', csv: false, hucre: (x: Satir) => <Dugme simge="tag" onClick={() => setAcik(x.refakat.id)}>Aç</Dugme> },
          ]} />
      )}
      {acik !== null && <RefakatKartPenceresi id={acik} kapat={() => { setAcik(null); void l.refetch(); }} />}
    </Kart>
  );
}

// 4470 D8b: istekler ve toplama listeleri Depo işleri'nin "Malzeme istekleri" penceresidir; yalnız toplama listesinin içi sayfadır.
export function Hazirlik() {
  const { id } = useParams();
  return <ListeAyrintisi id={Number(id)} />;
}

export function MalzemeIstekleri() {
  return (
    <section className="tc-stok">
      <IsteklerBasi />
      <Istekler />
      <Listeler />
      {/* Refakat kartı işi; isteklerle ilgisi yok, sayfayı o açmasın diye en altta. */}
      <LotBekleyenKartlar />
    </section>
  );
}

// Eski yollar (sipariş toplama, malzeme istekleri) yer imlerinde kalmış olabilir.
export function EskiToplamaYolu() {
  const { id } = useParams();
  return <Navigate to={id ? `/stok/hazirlik/${id}` : '/stok?pencere=istekler'} replace />;
}
