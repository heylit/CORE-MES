import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { parcaStatusuMetni } from '#paylasilan/fason-parca-metni.ts';
import { FASON_SIPARISI_YOK, isEmriNumarasi } from '#paylasilan/sozlesme/emir-durumu.ts';
import { EN_COK_ARACLA } from '#paylasilan/toplu.ts';
import type { EmirMalzemeHazirlaCevabi, KaliteDurumu, HaritaOzetiCevabi, IsEylemiAnahtari, IsKutusuCevabi, IslerCevabi, IsSatiri, IsTuru, MalzemeIstegiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, FazlaPenceresi, Menu, OzetSeridi, Pencere, Rozet, SayiKarti, Sekmeler, Simge, Tablo, useBildirim, useIzgaraListesi, useTelefon, type RozetTonu, type SayiTonu, type Sekme, type Sutun } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { api } from '../../ortak/veri/api.ts';
import type { Siralama } from '../../ortak/veri/liste-durumu.ts';
import { tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { useDarTablo } from './dar-tablo.ts';
import { birimliMiktar } from './gorunum.ts';
import { Hareketler } from './Hareketler.tsx';
import { EtiketMerkeziDugmesi } from './Etiketler.tsx';
import { MalzemeFisleri } from './MalzemeFisleri.tsx';
import { RefakatKartlari } from './RefakatKartlari.tsx';
import { StokDegeriKarti } from './IsKutusu.tsx';
import { SayfaBasi, hataMetni, korumaliPost, nedenHucresi, useEsleyebilir, useIslem, useStokKomutu } from './ortak.tsx';
import { DepoSevk } from './DepoSevk.tsx';
import { EmirsizFasonPenceresi, FasonHurdaPenceresi, hurdaSatiri, type HurdaSatiri } from './EmirsizFason.tsx';
import { IstekTeslimi, MalzemeIstekleri } from './Hazirlik.tsx';
import { SayimDuzeltme } from './SayimDuzeltme.tsx';
import { SeriListeler } from './SeriListeler.tsx';
import { KomutKarti } from './KomutKarti.tsx';
import { kisaIs } from './kisa-is.tsx';
import { paneliAc, type PanelIstegi } from './panel-olayi.ts';
import { MalKabul } from './MalKabul.tsx';
import { ParcaHazirlaPenceresi } from './ParcaHazirla.tsx';
import { RafaYerlestirPenceresi } from './RafaYerlestir.tsx';
import { UretimeVerPenceresi } from './UretimeVer.tsx';
import type { HazirLot } from './teslim-plani.ts';
import { Sepet } from './Sepet.tsx';
import { AraclaGonderPenceresi } from './AraclaGonder.tsx';
import { isSatirindanGonderim, useFasonGonder, type FasonGonderimi } from './FasonGonder.tsx';
import { FasonTasimaPenceresi } from './FasonTasima.tsx';
import { FasonTeslimAlPenceresi } from './FasonTeslimAl.tsx';
import './stok.css';

// Depo işleri tek tabloda (4470): her satır bir bekleyen iştir; eylem düğmesi var olan pencereyi ya da kaydı açar.
// Pencere verilen eylemde iş bu sayfada yan pencerede yürür (seçim adreste durur); yoksa kaydın kendi sayfası ya da Okut paneli açılır.
export type IsPenceresi = 'mal-kabul' | 'transfer' | 'rafa' | 'uretime' | 'parca' | 'fason-alana' | 'fason-teslim' | 'sevk' | 'teslim' | 'komut-karti' | 'sayim' | 'seri-listeler' | 'istekler' | 'deger' | 'belgeler' | 'akis' | 'fazla';
export const PENCERELER: readonly IsPenceresi[] = ['mal-kabul', 'transfer', 'rafa', 'uretime', 'parca', 'fason-alana', 'fason-teslim', 'sevk', 'teslim', 'komut-karti', 'sayim', 'seri-listeler', 'istekler', 'deger', 'belgeler', 'akis', 'fazla'];
// Pencerenin adres parametreleri; pencere kapanınca hepsi silinir.
export const PENCERE_PARAMETRELERI = ['pencere', 'liste', 'kart', 'kabulSatiri', 'sevkKalemi', 'fasonIsEmri', 'istek', 'bakiye', 'parcaEmri', 'verilecek', 'sekme', 'logoDurumu', 'malzeme', 'fazlaSatiri', 'fazlaIsi'];
// 4638 D3: "Malzeme hazırla" pencere açmaz, emrin ilk adımı için istek açıp hazırlar (komut).
// Karar bekleyen lot karantinadadır (kabul ya da karantina alanında, kullanılamaz); kullanıcı dilinde "Karantina".
export const LOT_KALITESI: Record<KaliteDurumu, { ad: string; ton: RozetTonu; ipucu: string }> = {
  serbest: { ad: 'Serbest', ton: 'tamam', ipucu: 'Kullanılabilir' },
  sartli: { ad: 'Şartlı', ton: 'uyari', ipucu: 'Şartlı kabul: kullanılabilir, şartı izlenir' },
  karar_bekliyor: { ad: 'Karantina', ton: 'hata', ipucu: 'Kalite kararı bekliyor; kullanılamaz' },
  red: { ad: 'Red', ton: 'hata', ipucu: 'Reddedildi; kullanılamaz' },
};
export type IsHedefi = { pencere: IsPenceresi; ek?: Record<string, string> } | { yol: string } | { panel: PanelIstegi } | { hazirla: number; opNo?: number; malzemeId?: number } | { gonder: FasonGonderimi } | { hurda: HurdaSatiri };
// kisa: yan eylemin düğmede görünen adı; verilmezse yan eylem yalnız simgedir. telefonda: tam genişlikteki düğmede yazan adı.
interface EylemTanimi { etiket: string; kisa?: string; telefonda?: string; simge: SimgeAdi; birincil?: boolean; hedef: (s: IsSatiri, id: number | null) => IsHedefi | null }
// "Aç" satırın kaynağına göre: kaydın sayfası ya da bugünkü listesi (anahtar öneki sunucudaki kaynağın adıdır).
export function inceleHedefi(s: IsSatiri, id: number | null): IsHedefi | null {
  const [kaynak, alt] = s.anahtar.split(':');
  if (kaynak === 'toplama' && id !== null) return { yol: `/stok/hazirlik/${id}` };
  if (kaynak === 'teslim') return { panel: { sekme: 'al' } };
  if (kaynak === 'sayim-farki') return { pencere: 'sayim', ek: { sekme: 'onay' } };
  if (kaynak === 'fazla') return { pencere: 'fazla', ek: { [alt === 'is' ? 'fazlaIsi' : 'fazlaSatiri']: s.anahtar.split(':')[2] ?? '' } };
  if (kaynak === 'defter') return { yol: '/stok/malzemeler?gorunum=defter' };
  if (kaynak === 'kapali-eksi') return id === null ? null : { yol: `/stok/malzemeler/${String(id)}` };
  if (kaynak !== 'pano') return null;
  if (alt === 'eksi' || alt === 'kritik') return { yol: `/stok/malzemeler?durum=${alt}` };
  if (alt === 'logo-farki') return { pencere: 'mal-kabul', ek: { sekme: 'yapilanlar', logoDurumu: 'fark_var' } };
  if (alt === 'logo-hatasi') return { yol: yapilanAdresi('belgeler', 'logoDurumu=hata') };
  if (alt === 'fasonda-eksik') return { yol: '/stok/depo?bolum=fason' };
  return null;
}
export const EYLEM: Record<IsEylemiAnahtari, EylemTanimi> = {
  // Sevkin gelen kalemi mal kabulde kalem numarasıyla dolar; sipariş satırı satırın siparişiyle.
  'kabul-et': { etiket: 'Kabul et', simge: 'truck', birincil: true, hedef: (s, id): IsHedefi => {
    // 4746: siparişi ve sevkiyat kalemi olmayan dönüş, satırın fason işiyle.
    const ek: Record<string, string> = s.anahtar.startsWith('sevk:') ? { sevkKalemi: s.anahtar.slice(5) } : s.anahtar.startsWith('fasonda:') ? { fasonIsEmri: s.anahtar.slice(8) } : id === null ? {} : { kabulSatiri: String(id) };
    return { pencere: 'mal-kabul', ek };
  } },
  'sevk-et': { etiket: 'Sevk et', simge: 'upload', birincil: true, hedef: (s, id) => {
    // Stok taşıyan her gidiş gönderim penceresini açar; elle iş Depo sevk listesinden çıkar.
    const g = (s.tur === 'fason' || s.urunCikisi === true || s.siparisCikisi !== undefined || s.emirsizGidis === true) && id !== null ? isSatirindanGonderim(s, id) : null;
    return g === null ? { pencere: 'sevk' } : { gonder: g };
  } },
  'transfer-et': { etiket: 'Taşı', simge: 'pallet', birincil: true, hedef: () => ({ pencere: 'transfer' }) },
  // 4592: kabul alanındaki lotun bakiye satırı; pencere lotu, kaliteyi ve göz önerisini sunucudan okur.
  'rafa-yerlestir': { etiket: 'Rafa yerleştir', simge: 'pallet', birincil: true, hedef: (_s, id) => (id === null ? null : { pencere: 'rafa', ek: { bakiye: String(id) } }) },
  'teslim-et': { etiket: 'Teslim et', simge: 'box', birincil: true, hedef: (_s, id) => (id === null ? null : { pencere: 'teslim', ek: { istek: String(id) } }) },
  say: { etiket: 'Say', simge: 'check', birincil: true, hedef: () => ({ yol: '/stok/okut?kip=say' }) },
  incele: { etiket: 'Aç', simge: 'eye', hedef: inceleHedefi },
  'malzeme-hazirla': { etiket: 'Malzeme hazırla', simge: 'box', birincil: true, hedef: (_s, id) => (id === null ? null : { hazirla: id }) },
  // 4746: depodaki parça sıradaki adımın istasyonuna; satırın anahtarı `parca:<bakiye>:<emir>`.
  'parca-hazirla': { etiket: 'Malzeme hazırla', simge: 'box', birincil: true, hedef: (s, id) => (id === null ? null : { pencere: 'parca', ek: { bakiye: String(id), parcaEmri: s.anahtar.split(':')[2] ?? '' } }) },
  // 4682: aynı lot rafa konmadan üretime; "Rafa yerleştir"in yanında ikinci düğmedir.
  'uretime-ver': { etiket: 'Üretime ver', simge: 'box', hedef: (_s, id) => (id === null ? null : { pencere: 'uretime', ek: { bakiye: String(id) } }) },
  // 4699, 4708: önceki adımın ürettiği fasona gönderilir; adet yazılır, taşıma seçilir (Üretim emri işleriyle aynı pencere).
  'fasona-gonder': { etiket: 'Gönder', simge: 'upload', birincil: true, hedef: (s) => { const g = isSatirindanGonderim(s, null); return g === null ? null : { gonder: g }; } },
  // 5031: fasona gidecek parça firmaya gitmeden sevkiyat alanında bekler; gönderimin yanında ikinci düğmedir.
  'alana-al': { etiket: 'Sevkiyat alanına al', telefonda: 'Alana al', simge: 'pallet', hedef: (_s, id) => (id === null ? null : { pencere: 'fason-alana', ek: { fasonIsEmri: String(id) } }) },
  // 5415: operatörün bıraktığı ya da götürdüğü parça; satırda önce bu gelir, parça depoya geçmeden sorumlusu operatördür.
  'fason-teslim-al': { etiket: 'Teslim al', simge: 'check', birincil: true, hedef: (_s, id) => (id === null ? null : { pencere: 'fason-teslim', ek: { fasonIsEmri: String(id) } }) },
  // 4731: firmada kalan parçanın gelmeyecek kısmı.
  'fason-hurda': { etiket: 'Firmada hurda / kayıp', kisa: 'Hurda', simge: 'trash', hedef: (s, id) => (id === null ? null : { hurda: hurdaSatiri(s, id) }) },
  // 4746: biten ürün sevkiyat planlamayı beklemeden gönderilir; taşıma seçilir.
  'sevkiyata-birak': { etiket: 'Sevk et', simge: 'upload', birincil: true, hedef: (s) => { const g = isSatirindanGonderim(s, null); return g === null ? null : { gonder: g }; } },
  // 5812: bitmiş işin eksisi depodan iş adına gönderilerek kapanır; panel lot, iş ve istasyon seçili açılır.
  'ise-gonder': { etiket: 'Gönder', simge: 'upload', birincil: true, hedef: ({ iseGonder: g }) => (g === undefined ? null
    : { panel: { sekme: 'et', teslim: { konumId: g.konumId, malzemeId: g.malzemeId, partiId: g.partiId, statuId: null, is: { uretimEmriId: g.uretimEmriId, istasyonId: g.istasyonId, konumKod: g.konumKod, miktar: g.miktar } } } }) },
};

export const TUR: Record<IsTuru, { ad: string; simge: SimgeAdi }> = {
  mal_kabul: { ad: 'Mal kabul', simge: 'truck' },
  sevk: { ad: 'Sevk', simge: 'route' },
  transfer: { ad: 'Transfer', simge: 'pallet' },
  istek: { ad: 'Malzeme isteği', simge: 'list' },
  teslim: { ad: 'Teslim', simge: 'box' },
  fason: { ad: 'Fason', simge: 'building' },
  sayim: { ad: 'Sayım', simge: 'check' },
  uyari: { ad: 'Uyarı', simge: 'alert' },
  uretim: { ad: 'Emir', simge: 'gear' },
  fazla: { ad: 'Fazla', simge: 'alert' },
};

// Çip sırası TUR'un sırasıdır; sözleşmedeki liste değer olarak ithal edilmez (istemciye zod girmesin).
const IS_TURLERI = Object.keys(TUR) as IsTuru[];

const PENCERE_BASLIGI: Record<Exclude<IsPenceresi, 'teslim' | 'rafa' | 'uretime' | 'parca' | 'fason-alana' | 'fason-teslim' | 'fazla'>, string> = { 'mal-kabul': 'Mal kabul', transfer: 'Transfer', sevk: 'Depo sevk', 'komut-karti': 'Komut kartı',
  sayim: 'Sayım ve düzeltme', 'seri-listeler': 'Seri listeler', istekler: 'Malzeme istekleri', deger: 'Stok değeri', belgeler: 'Malzeme fişleri ve Logo', akis: 'Malzeme akışı (refakat kartları)' };
// `ac` verilirse pencere başka pencereye geçebilir (4682: rafa ya da üretime; üretime verilen lot teslim penceresinde seçili gelir).
export function IsPenceresiAc({ pencere, kabulSatiri, istek, bakiye, parcaEmri, fasonIsEmri, verilecek = null, fazlaSatiri = null, fazlaIsi = null, kapat, ac }: {
  pencere: IsPenceresi; kabulSatiri: number | null; istek: number | null; bakiye: number | null; parcaEmri: number | null; fasonIsEmri: number | null; verilecek?: string | null; fazlaSatiri?: number | null; fazlaIsi?: number | null; kapat: () => void; ac?: (h: IsHedefi) => void;
}) {
  const uretimeVerir = useIslem('stok.istek');
  if (pencere === 'teslim') return istek === null ? null : <IstekTeslimPenceresi id={istek} kapat={kapat} {...(bakiye === null ? {} : { lot: { bakiyeId: bakiye, enFazla: verilecek } })} />;
  if (pencere === 'rafa') return bakiye === null ? null : <RafaYerlestirPenceresi bakiyeId={bakiye} kapat={kapat} uretimeVer={ac && uretimeVerir ? () => ac({ pencere: 'uretime', ek: { bakiye: String(bakiye) } }) : undefined} />;
  if (pencere === 'fazla') return fazlaSatiri === null && fazlaIsi === null ? null : <FazlaPenceresi hedef={fazlaSatiri === null ? { isEmriId: fazlaIsi! } : { siparisSatirId: fazlaSatiri }} kapat={kapat} />;
  if (pencere === 'parca') return bakiye === null || parcaEmri === null ? null : <ParcaHazirlaPenceresi bakiyeId={bakiye} emirId={parcaEmri} kapat={kapat} />;
  if (pencere === 'fason-alana') return fasonIsEmri === null ? null : <FasonTasimaPenceresi isEmriId={fasonIsEmri} kapat={kapat} />;
  if (pencere === 'fason-teslim') return fasonIsEmri === null ? null : <FasonTeslimAlPenceresi isEmriId={fasonIsEmri} kapat={kapat} />;
  if (pencere === 'uretime') return bakiye === null || !ac ? null : <UretimeVerPenceresi bakiyeId={bakiye} kapat={kapat} teslimAc={(id, m) => ac({ pencere: 'teslim', ek: { istek: String(id), bakiye: String(bakiye), verilecek: m } })} />;
  return (
    <Pencere acik kapat={kapat} baslik={PENCERE_BASLIGI[pencere]} tur="yan" genis {...(pencere === 'mal-kabul' ? { formlu: true, simge: 'truck' as const } : {})}>
      {pencere === 'mal-kabul' ? <MalKabul gomulu {...(kabulSatiri === null ? {} : { siparisSatirId: kabulSatiri })} />
        : pencere === 'transfer' ? <Sepet gomulu /> : pencere === 'komut-karti' ? <KomutKarti /> : pencere === 'sayim' ? <SayimDuzeltme />
        : pencere === 'seri-listeler' ? <SeriListeler /> : pencere === 'istekler' ? <MalzemeIstekleri /> : pencere === 'deger' ? <StokDegeriKarti /> : pencere === 'belgeler' ? <MalzemeFisleri /> : pencere === 'akis' ? <RefakatKartlari /> : <DepoSevk gomulu />}
    </Pencere>
  );
}
// Malzeme isteğinin satırdaki teslimi İstekler listesindeki teslim penceresidir (adıma teslim dahil, 4475).
export function IstekTeslimPenceresi({ id, kapat, lot }: { id: number; kapat: () => void; lot?: HazirLot }) {
  const i = useQuery({ queryKey: anahtarlar.ayrinti('malzeme-istegi', id), queryFn: () => api.get<MalzemeIstegiCevabi>(`/stok/malzeme-istekleri/${id}`) });
  if (i.data) return <IstekTeslimi istek={i.data.istek} kapat={kapat} {...(lot ? { lot } : {})} />;
  return (
    <Pencere acik kapat={kapat} baslik="Malzeme isteği">
      {i.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(i.error)} yenile={() => void i.refetch()} /> : <DurumKutusu durum="yukleniyor" />}
    </Pencere>
  );
}

// 4638: fason satırında depo sevk çıkışı "Gönder"dir (gidiş ve dönüş tek satır); eylem ve kayıt aynıdır.
export const eylemEtiketi = (s: IsSatiri, e: IsEylemiAnahtari): string => ((s.tur === 'fason' || s.emirsizGidis === true) && e === 'sevk-et' ? 'Gönder' : EYLEM[e].etiket);

const gonderirMi = (e: IsEylemiAnahtari): boolean => e === 'fasona-gonder' || e === 'sevk-et' || e === 'sevkiyata-birak';
type PasifEylem = NonNullable<IsSatiri['pasifEylemler']>[number];
// Firmada parça kalmadıysa defter eksik olabilir: gelen parça fason kutusundan yine alınır.
const pasifIpucu = (s: IsSatiri, p: PasifEylem): string =>
  (p.anahtar === 'kabul-et' && s.adetler?.firmada === 0 && (s.adetler.giden ?? 0) > 0 ? `${p.neden} Yine de parça geldiyse Mal kabul'de fason kutusu ve giden malzemeyle alınır.` : p.neden);
// Odak alır ki nedeni klavyeyle ve ekran okuyucuyla da okunsun; basılınca iş açmaz.
function PasifDugme({ simge, neden, children }: { simge: SimgeAdi | undefined; neden: string; children: ReactNode }) {
  const kimlik = useId();
  return <><Dugme simge={simge} aria-disabled aria-describedby={kimlik} title={neden}>{children}</Dugme><span id={kimlik} hidden>{neden}</span></>;
}

// 5416: satırın gönderim düğmesi hangi yükü açıyorsa araçla toplu gönderim de onu alır; elle iş ve gönderilemeyen satır seçilmez.
export function satirinGonderimi(s: IsSatiri): FasonGonderimi | null {
  for (const e of s.eylemler) { const h = EYLEM[e.anahtar].hedef(s, e.kayitId); if (h !== null && 'gonder' in h) return h.gonder; }
  return null;
}
const aracaSecilmez = (s: IsSatiri): string | null => (satirinGonderimi(s) !== null ? null : satirNedeni(s) ?? 'Bu satır araçla gönderilecek iş değil.');

// Özet satırının (pano:) "no"su kayıt sayısıdır ve özet metninde zaten yazar; belge no gibi gösterilmez.
export const ozetSatiri = (s: IsSatiri): boolean => s.anahtar.startsWith('pano:');

const bekleme = (zaman: string): string => {
  const dk = Math.max(0, Math.round((Date.now() - new Date(zaman).getTime()) / 60000));
  if (dk < 60) return `${dk} dk`;
  if (dk < 1440) return `${Math.floor(dk / 60)} sa`;
  return `${Math.floor(dk / 1440)} gün`;
};

type Bolum = 'bekleyen' | 'yapilanlar';

export function Isler() {
  const [p, setP] = useSearchParams();
  const yonlendir = useNavigate();
  const bolum: Bolum = p.get('bolum') === 'yapilanlar' ? 'yapilanlar' : 'bekleyen';
  // Eski `?sayim=1` adresi (ana sayfa, mini pano) sayım işlerini süzer; sayım bekleyen konumlar tablodaki sayım satırlarıdır.
  const turAdi = p.get('sayim') === '1' ? 'sayim' : p.get('tur') ?? '';
  const tur = (IS_TURLERI as readonly string[]).includes(turAdi) ? (turAdi as IsTuru) : '';
  // 4708: `?emir=` ile gelen (Satın Alma > Dış operasyonlar) yalnız o emrin işlerini görür.
  const emirId = emirParametresi(p);
  const yaz = (d: Record<string, string>) => { const y = new URLSearchParams(p); y.delete('sayim'); for (const [k, v] of Object.entries(d)) { if (v) y.set(k, v); else y.delete(k); } setP(y, { replace: true }); };
  const malKabul = useIslem('stok.giris');
  const sayabilir = useIslem('stok.sayim');
  const sayimOnaylar = useIslem('stok.sayim-onayla');
  const sayimGorur = sayabilir || sayimOnaylar;
  const defterGorur = useIslem('stok.eksi-onayla');
  const transfer = useIslem('stok.transfer');
  const pencereAdi = p.get('pencere') ?? ESKI_LISTE[p.get('liste') ?? ''] ?? null;
  const pencere = PENCERELER.find((x) => x === pencereAdi) ?? null;
  const sayi = (ad: string): number | null => { const n = Number(p.get(ad)); return Number.isInteger(n) && n > 0 ? n : null; };
  // 4643 D2: "Malzeme hazırla" ara adımı açar: istek açılır açılmaz hazırlık (teslim) penceresi gelir; raf ve lot seçilir, refakat kartı
  // basılır. Pencere kapatılırsa istek hazırlanıyor kalır, satır "Malzeme teslim et" ile aynı pencereye döner. Çok malzemede ilki açılır.
  const hazirlanan = useRef<number | null>(null);
  const hazirla = useStokKomutu((g: { emirId: number }) => korumaliPost<EmirMalzemeHazirlaCevabi>(`/stok/uretim-emirleri/${g.emirId}/malzeme-hazirla`, { kaynakKimligi: yeniIstekKimligi() })
    .then((c) => { hazirlanan.current = c.istekler[0]?.id ?? null; return c; }),
  null, () => { if (hazirlanan.current !== null) yaz({ pencere: 'teslim', istek: String(hazirlanan.current) }); });
  const gonderim = useFasonGonder();
  const [emirsiz, setEmirsiz] = useState(false);
  const [hurda, setHurda] = useState<HurdaSatiri | null>(null);
  const hedefeGit = (h: IsHedefi) => {
    if ('gonder' in h) gonderim.ac(h.gonder);
    else if ('hurda' in h) setHurda(h.hurda);
    else if ('hazirla' in h) hazirla.komut.mutate({ emirId: h.hazirla });
    else if ('pencere' in h) yaz({ pencere: h.pencere, ...h.ek });
    else if ('panel' in h) paneliAc(h.panel);
    else void yonlendir(h.yol);
  };
  const istemci = useQueryClient();
  // Pencerede iş başkası tarafından yapılmış olabilir (409): kapanışta liste her durumda tazelenir; başarılı yazma zaten tazeler.
  const pencereyiKapat = () => { yaz(Object.fromEntries(PENCERE_PARAMETRELERI.map((k) => [k, '']))); void istemci.invalidateQueries({ queryKey: anahtarlar.liste('isler', {}) }); };
  const l = useQuery({ queryKey: anahtarlar.liste('isler', {}), queryFn: () => api.get<IslerCevabi>('/stok/isler') });
  const sekmeler: Sekme<Bolum>[] = [
    { anahtar: 'bekleyen', baslik: 'Bekleyen işler', simge: 'list', ...(l.data ? { sayi: l.data.satirlar.length } : {}) },
    { anahtar: 'yapilanlar', baslik: 'Yapılanlar', simge: 'clock' },
  ];
  return (
    <section className="tc-stok tc-stok-isler tc-stok-depo-isleri">
      <SayfaBasi baslik="Depo işleri" alt="Bekleyen her iş tek satırda, yapılacak düğme yanında."
        sag={<>
          {malKabul && <Dugme tur="birincil" simge="truck" onClick={() => hedefeGit({ pencere: 'mal-kabul' })}>Mal kabul</Dugme>}
          {transfer && <Dugme simge="pallet" onClick={() => hedefeGit({ pencere: 'transfer' })}>Transfer</Dugme>}
          <Menu etiket="Depo işleri: diğer işlemler" ipucu="Diğer işlemler" ogeler={[
            ...(transfer ? [{ anahtar: 'emirsiz-fason', baslik: 'Emirsiz fasona gönder', simge: 'building' as const, sec: () => setEmirsiz(true) }] : []),
            { anahtar: 'sayim', baslik: 'Sayım yap', simge: 'check', sec: () => { void yonlendir('/stok/okut?kip=say'); } },
            { anahtar: 'seri', baslik: 'Seri liste okut', simge: 'list', sec: () => { void yonlendir('/stok/okut?kip=seri'); } },
            { anahtar: 'komut', baslik: 'Komut kartını bas', simge: 'printer', sec: () => hedefeGit({ pencere: 'komut-karti' }) },
            { anahtar: 'istekler', baslik: 'Malzeme istekleri ve toplama', simge: 'list', sec: () => hedefeGit({ pencere: 'istekler' }) },
            ...(sayabilir ? [{ anahtar: 'acilis', baslik: 'Açılış sayımı', simge: 'pallet' as const, sec: () => { void yonlendir('/stok/acilis-sayimi'); } }] : []),
            ...(sayimGorur ? [{ anahtar: 'sayimlar', baslik: 'Sayım düzeltme ve onaylar', simge: 'check' as const, sec: () => hedefeGit({ pencere: 'sayim' }) }] : []),
            ...(defterGorur ? [{ anahtar: 'defter', baslik: 'Defter farkları', simge: 'alert' as const, sec: () => { void yonlendir('/stok/malzemeler?gorunum=defter'); } }] : []),
            { anahtar: 'fisler', baslik: 'Malzeme fişleri ve Logo', simge: 'file', sec: () => hedefeGit({ pencere: 'belgeler' }) },
            { anahtar: 'akis', baslik: 'Malzeme akışı (refakat kartları)', simge: 'target', sec: () => hedefeGit({ pencere: 'akis' }) },
            { anahtar: 'seri-listeler', baslik: 'Seri listeler', simge: 'list', sec: () => hedefeGit({ pencere: 'seri-listeler' }) },
            { anahtar: 'deger', baslik: 'Stok değeri', simge: 'chart', sec: () => hedefeGit({ pencere: 'deger' }) },
          ]} />
        </>} />
      <Sekmeler etiket="Depo işleri bölümleri" sekmeler={sekmeler} secili={bolum} sec={(b) => setP(b === 'bekleyen' ? {} : { bolum: b }, { replace: true })} />
      {bolum === 'yapilanlar' ? <Hareketler /> : <>
        {/* Tek emre süzülmüşken bütün deponun sayıları yanıltır; telefonda da satırı ilk ekranın altına iter. */}
        {emirId === null && <BilgiPanosu c={l.data} hata={l.isError} tur={tur} turSec={(t) => yaz({ tur: t })} />}
        {l.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(l.error)} yenile={() => void l.refetch()} />
          : l.isPending ? <DurumKutusu durum="yukleniyor" />
          : <Bekleyenler c={l.data} tur={tur} emirId={emirId} tumu={() => setP({}, { replace: true })} git={hedefeGit} />}
      </>}
      {hazirla.onayPenceresi}
      {gonderim.pencere}
      {emirsiz && <EmirsizFasonPenceresi kapat={() => setEmirsiz(false)} />}
      {hurda && <FasonHurdaPenceresi satir={hurda} kapat={() => setHurda(null)} />}
      {pencere && <IsPenceresiAc pencere={pencere} kabulSatiri={sayi('kabulSatiri')} istek={sayi('istek')} bakiye={sayi('bakiye')} parcaEmri={sayi('parcaEmri')} fasonIsEmri={sayi('fasonIsEmri')} verilecek={p.get('verilecek')} fazlaSatiri={sayi('fazlaSatiri')} fazlaIsi={sayi('fazlaIsi')} kapat={pencereyiKapat} ac={hedefeGit} />}
    </section>
  );
}

// 4548 (kullanıcı 16.12): sayfanın başında yalnız depo işlerinin sayısı. Kart tablonun iş türü süzgecidir (yeniden basınca kalkar);
// ilk dört tür her zaman, ötekiler yalnız işi varken görünür. Okunamayan türün sayısı "Veri yok" olur, sıfır uydurulmaz.
const PANO: readonly { tur: IsTuru; baslik: string; alt: string; hep?: boolean; ton?: SayiTonu }[] = [
  { tur: 'istek', baslik: 'Malzeme isteği', alt: 'Teslim bekliyor', hep: true },
  { tur: 'mal_kabul', baslik: 'Mal kabul', alt: 'Gelecek ve rafa yerleşecek', hep: true },
  { tur: 'sevk', baslik: 'Sevk', alt: 'Çıkış ya da kabul bekliyor', hep: true },
  { tur: 'transfer', baslik: 'Transfer', alt: 'Toplama ve taşıma', hep: true },
  { tur: 'teslim', baslik: 'Teslim', alt: 'Depoya geliyor' },
  { tur: 'sayim', baslik: 'Sayım', alt: 'Sayım ya da fark onayı', ton: 'uyari' },
  { tur: 'fason', baslik: 'Fason', alt: 'Gidecek ve dönecek', ton: 'uyari' },
  { tur: 'fazla', baslik: 'Fazla', alt: 'Siparişten çok gelen', ton: 'uyari' },
  { tur: 'uyari', baslik: 'Uyarı', alt: 'Eksi, kritik, Logo', ton: 'hata' },
];
function BilgiPanosu({ c, hata, tur, turSec }: { c: IslerCevabi | undefined; hata: boolean; tur: IsTuru | ''; turSec: (t: IsTuru | '') => void }) {
  const acik = PANO.filter((k) => k.hep || (c?.sayilar[k.tur] ?? 0) > 0 || tur === k.tur);
  // Telefonda sayılar tek ince sıradadır ve hepsi sığmaz: işi olan uyarı türü ekran dışında kalmasın diye öndedir, sayısı 0 olan sonda.
  // Okunamayan tür işi varmış gibi yerini korur.
  const isi = (k: (typeof PANO)[number]): number => (c === undefined || c.okunamayanlar.includes(k.tur) ? 1 : c.sayilar[k.tur]);
  const yeri = (k: (typeof PANO)[number]): number => (isi(k) === 0 ? 3 : k.ton === 'hata' ? 0 : k.ton === 'uyari' ? 1 : 2);
  const kartlar = useTelefon() ? [...acik].sort((a, b) => yeri(a) - yeri(b)) : acik;
  return (
    <OzetSeridi etiket="Depo işleri özeti" ince>
      {kartlar.map((k) => (
        <SayiKarti key={k.tur} baslik={k.baslik} simge={TUR[k.tur].simge} altMetin={k.alt} ton={k.ton ?? 'bilgi'} hata={hata}
          sayi={c === undefined ? undefined : c.okunamayanlar.includes(k.tur) ? null : c.sayilar[k.tur]}
          secili={tur === k.tur} sec={() => turSec(tur === k.tur ? '' : k.tur)} />
      ))}
    </OzetSeridi>
  );
}

// Malzeme adının altındaki soluk satır: fason satırında işlenen malzeme (4661 D3; kodu içindedir), öbür işte malzemenin kodu (4690).
// Aramada ve CSV'de de bu metin geçer: kodla bulunan satırda kod görünür. Kartın adı yoksa malzeme zaten koddur, yinelenmez.
// 4699: fasona gidecek satırda önce firma (ve siparişi yoksa o): Nereye sütunu 1280'in ilk ekranına sığmaz.
export const malzemeAltYazisi = (s: IsSatiri): { metin: string; ipucu: string } | null => {
  const alt = malzemeKimligi(s);
  if (s.emirsizDonus === true) return { metin: [s.nereden, s.aciklama].filter(Boolean).join(' · '), ipucu: `Fason firması: ${s.nereden ?? 'bilinmiyor'}` };
  // 5812: eksinin kimin olduğu ilk ekranda okunur; Konu sütunu oraya sığmaz.
  if (s.anahtar.startsWith('kapali-eksi:')) return { metin: [s.ozet, alt?.metin].filter(Boolean).join(' · '), ipucu: [s.ozet, alt?.ipucu].filter(Boolean).join(' · ') };
  if (!/^(fasona|fason|sevk):/.test(s.anahtar) || s.tur !== 'fason') return alt;
  const firma = `${s.nereye ?? 'Firma seçilmedi'}${s.aciklama === FASON_SIPARISI_YOK ? ' · sipariş yok' : ''}`;
  // 5415: bırakılan parçada depocunun ilk aradığı yeridir; Nereden sütunu da ilk ekrana sığmaz.
  const birakilan = birakilanYeri(s);
  return { metin: [...birakilan, firma, alt?.metin].filter(Boolean).join(' · '), ipucu: [...birakilan, `Fason firması: ${firma}`, alt?.ipucu].filter(Boolean).join(' · ') };
};
const birakilanYeri = (s: IsSatiri): string[] => (s.birakilan && s.nereden !== null ? [s.nereden] : []);
// 5695: satırın kendi nedeni ve pasif düğmelerinki, düğmesinin adıyla. İki düğmenin nedeni birse ad yazılmaz, cümle bir kez geçer.
export function satirNedeni(s: IsSatiri): string | null {
  const l = s.pasifEylemler ?? [], kendi = l.some((p) => p.neden === s.neden) ? '' : s.neden ?? '';
  const ortak = l.length > 1 && l.every((p) => p.neden === l[0]!.neden);
  const adli = (p: PasifEylem) => (ortak || p.neden.startsWith('Gönderilemez') ? p.neden : `${eylemEtiketi(s, p.anahtar)}: ${p.neden.charAt(0).toLocaleLowerCase('tr-TR')}${p.neden.slice(1)}`);
  return [...new Set([kendi, ...l.filter((p) => !kendi.includes(p.neden)).map(adli)])].filter(Boolean).join(' ') || null;
}
// Satırın bekleme cümlesi: bırakılan parçada önce eksik almanın nedeni.
const nedenMetni = (s: IsSatiri): string | null => [s.birakilan?.bilgi, satirNedeni(s)].filter(Boolean).join(' · ') || null;
const malzemeKimligi = (s: IsSatiri): { metin: string; ipucu: string } | null =>
  s.islenen ? { metin: `İşlenen: ${s.islenen}`, ipucu: `İşlenen malzeme: ${s.islenen}` }
    : s.malzemeKod && s.malzemeKod !== s.malzeme ? { metin: s.malzemeKod, ipucu: `Malzeme kodu: ${s.malzemeKod}` } : null;

// 5455: fason satırında parçanın hangi operasyondan çıktığı; kart adı ve kodu bunu söylemez.
export const parcaStatusu = (s: IsSatiri): string | null => (s.parcaHali === undefined ? null : parcaStatusuMetni(s.parcaHali));

const malzemeMetni = (s: IsSatiri): string | null => [s.malzeme, parcaStatusu(s), malzemeAltYazisi(s)?.metin].filter(Boolean).join(' · ') || null;
const miktarMetni = (s: IsSatiri): string | null => (s.miktar === null ? null : birimliMiktar(s.miktar, s.birim));
const durumMetni = (s: IsSatiri): string => (s.emirIptal ? 'Emri iptal' : s.durum);

// 5695: işin adetleri. Dönen, sağlam ve hurdanın toplamıdır: giden eksi dönen firmadakini verir. Dönüş satırı işin öteki satırlarının
// göndereceğini de sayar; gidiş satırının hazırı yalnız kendisinindir.
const donusSatiri = (s: IsSatiri): boolean => s.tur === 'fason' && /^(siparis|fasonda):/.test(s.anahtar);
export const ADETLER: readonly { anahtar: 'hazir' | 'giden' | 'donen' | 'firmada'; baslik: string; deger: (s: IsSatiri) => number | null; ipucu: (s: IsSatiri) => string | null }[] = [
  { anahtar: 'hazir', baslik: 'Hazır', deger: (s) => s.adetler?.hazir ?? null, ipucu: (s) => (donusSatiri(s) ? isinToplami(s) : null) },
  { anahtar: 'giden', baslik: 'Giden', deger: (s) => s.adetler?.giden ?? null, ipucu: (s) => isinToplami(s) },
  { anahtar: 'donen', baslik: 'Dönen', deger: (s) => (s.adetler?.donen == null ? null : s.adetler.donen + (s.adetler.hurda ?? 0)),
    ipucu: (s) => [s.adetler?.donen == null || s.adetler.hurda === null ? null : `Sağlam ${String(s.adetler.donen)}, hurda ${String(s.adetler.hurda)}`, isinToplami(s)].filter(Boolean).join('. ') || null },
  { anahtar: 'firmada', baslik: 'Firmada', deger: (s) => s.adetler?.firmada ?? null, ipucu: (s) => isinToplami(s) },
];
const isinToplami = (s: IsSatiri): string | null => (s.adetler?.isinToplami ? 'İşin toplamı' : null);
const adetSutunlari: readonly Sutun<IsSatiri>[] = ADETLER.map((a) => ({
  anahtar: a.anahtar, baslik: a.baslik, hizala: 'sag', kirilmaz: true, sirala: true, kartta: true, bossaGizle: true,
  csv: (s) => { const n = a.deger(s); return n === null ? null : String(n); },
  hucre: (s) => { const n = a.deger(s); return n === null ? null : <span title={a.ipucu(s) ?? undefined}>{n}</span>; },
}));
const isEmriMetni = (s: IsSatiri): string | null => (s.emir && s.emir.opNo !== null ? isEmriNumarasi(s.emir.no, s.emir.opNo) : null);

const gelisMetni = (s: IsSatiri): string | null => [s.zaman === null ? null : tarihSaatMetni(s.zaman), s.kimden].filter(Boolean).join(' · ') || null;

// Bekleme süresi uzun olan büyük sayıdır; anı bilinmeyen iş sonda kalır.
const SIRA_DEGERI = {
  zaman: (s: IsSatiri) => (s.zaman === null ? null : Date.parse(s.zaman)),
  bekleme: (s: IsSatiri) => (s.zaman === null ? null : -Date.parse(s.zaman)),
  miktar: (s: IsSatiri) => (s.miktar === null ? null : Number(s.miktar)),
  ...Object.fromEntries(ADETLER.map((a) => [a.anahtar, a.deger])),
};

// 5823: tablette ve dizüstünde yapışık iki sütunun arasına az sütun sığar. Satırın kimliği ne ve ne kadardır: malzeme, miktar ve no tek hücrede
// başta durur; No sütunu yinelenmesin diye sondadır. Malzemesi olmayan işte (sayım, özet uyarısı) işin konusu yazar.
function darSutunlar(l: readonly Sutun<IsSatiri>[]): Sutun<IsSatiri>[] {
  const bul = (a: string) => l.filter((s) => s.anahtar === a);
  const [malzeme, no, islem] = [bul('malzeme'), bul('no'), bul('islem')];
  const onde = [...bul('tur'), ...bul('durum')];
  const kimlik = malzeme.map((s): Sutun<IsSatiri> => ({ ...s, baslik: 'Malzeme ve no', kes: false, bossaGizle: false, sabit: 'sol',
    // Satırın seçim kutusu adını buradan alır: aynı malzemenin iki işi numarasıyla ayrılır.
    csv: (x) => [malzemeMetni(x) ?? x.ozet, ozetSatiri(x) ? null : x.no].filter(Boolean).join(' · '),
    suzgecMetni: malzemeMetni,
    hucre: (x) => {
      const alt = malzemeAltYazisi({ ...x, birakilan: undefined }), statu = parcaStatusu(x);
      return (<span className="tc-stok-dar-is">
        <strong>{x.malzeme ?? x.ozet}</strong>
        {statu !== null && <small className="tc-stok-parca-statusu">{statu}</small>}
        {alt !== null && <small title={alt.ipucu}>{alt.metin}</small>}
        {!ozetSatiri(x) && <span>{x.miktar !== null && <b>{miktarMetni(x)}</b>}<small className="tc-stok-dar-no">{x.no}</small></span>}
      </span>);
    } }));
  const basta = new Set(['malzeme', 'no', 'islem', 'tur', 'durum']);
  return [...kimlik, ...onde, ...l.filter((s) => !basta.has(s.anahtar)), ...no.map(({ sabit: _sabit, ...s }) => s), ...islem];
}

const SON_GELEN_ONCE: Siralama = { alan: 'zaman', yon: 'azalan' };

const emirParametresi = (p: URLSearchParams): number | null => { const n = Number(p.get('emir')); return Number.isInteger(n) && n > 0 ? n : null; };
function Bekleyenler({ c, tur, emirId, tumu, git }: { c: IslerCevabi; tur: IsTuru | ''; emirId: number | null; tumu: () => void; git: (h: IsHedefi) => void }) {
  // 4643: liste düzdür (açılır satır yok, aramada ve süzgeçte her iş görünür); tür süzgecinde yalnız o tür. 4655 D5: emir satırı
  // Üretim emri işleri sayfasındadır, burada yoktur.
  const satirlar = useMemo(() => c.satirlar.filter((s) => (!tur || s.tur === tur) && (emirId === null || s.emir?.id === emirId)), [c, tur, emirId]);
  const emirNo = emirId === null ? null : c.satirlar.find((s) => s.emir?.id === emirId)?.emir?.no ?? null;
  // Fason gönderiminde eksik giden parça tablodaki bir işe bağlı değildir; yalnız varken tek satır uyarı (eski "Diğer bekleyenler").
  const kutu = useQuery({ queryKey: anahtarlar.isKutusu, queryFn: () => api.get<IsKutusuCevabi>('/stok/is-kutusu') });
  const fasonEksik = kutu.data?.fasonEksikGonderimi ?? 0;
  // Okuma sayfası yazmaz: eşlenmemiş harita yeri yalnız tanım yetkilisine söylenir, eşleme Konumlar'daki düğmeyle koşar (#686).
  const tanimlar = useEsleyebilir();
  const harita = useQuery({ queryKey: [...anahtarlar.hepsi, 'harita-ozeti'], queryFn: () => api.get<HaritaOzetiCevabi>('/stok/harita-ozeti'), enabled: tanimlar });
  const eslenmemis = tanimlar ? harita.data?.eslenmemis ?? 0 : 0;
  const telefon = useTelefon();
  const darTablo = useDarTablo();
  // Aracı onaylayabilen kişi satırları işaretleyip araç ve şoförü bir kez seçer. Telefonda seçim kartları uzatır; tablo menüsünden açılır.
  const cikisYapar = useIslem('stok.cikis'), planYazar = useIslem('sevkiyat.plan-yaz'), aracOnaylar = useIslem('sevkiyat.onayla');
  const topluVar = cikisYapar && planYazar && aracOnaylar;
  const [topluSecim, setTopluSecim] = useState(false);
  const [araclaGidenler, setAraclaGidenler] = useState<readonly FasonGonderimi[]>([]);
  const { bildir } = useBildirim();
  const araclaGonder = (secili: readonly IsSatiri[]) => {
    if (secili.length > EN_COK_ARACLA) bildir('uyari', `Bir seferde en çok ${String(EN_COK_ARACLA)} satır gönderilir; ${String(secili.length)} satır seçili.`);
    else setAraclaGidenler(secili.flatMap((s) => satirinGonderimi(s) ?? []));
  };
  // Yazılı düğme satırın asıl işidir, öbürleri yalnız simge, adı ipucunda. 5695: fason işinde "Gönder" ve "Kabul et" hep yazılı ve aynı
  // yerdedir; şimdi yapılamayan silinmez, nedeniyle pasif durur ve basılınca iş açmaz. Birincil en çok birdir.
  const eylemDugmeleri = (s: IsSatiri) => {
    const l = s.eylemler.flatMap((e) => { const t = EYLEM[e.anahtar]; const h = t.hedef(s, e.kayitId); return h === null ? [] : [{ e, t, h }]; });
    const pasifler = s.pasifEylemler ?? [];
    const ikili = [l.find((x) => gonderirMi(x.e.anahtar)) ?? pasifler.find((x) => gonderirMi(x.anahtar)), l.find((x) => x.e.anahtar === 'kabul-et') ?? pasifler.find((x) => x.anahtar === 'kabul-et')].filter((x) => x !== undefined);
    const adetli = s.adetler !== undefined && ikili.length > 0;
    const teslim = l.find((x) => x.e.anahtar === 'fason-teslim-al');
    const ana = adetli ? teslim ?? l.find((x) => x.e.anahtar === 'kabul-et') ?? l.find((x) => gonderirMi(x.e.anahtar)) : l.find((x) => x.t.birincil) ?? l[0];
    // Depodan yapılacak bir şey yoksa (or. istek hazırlanıyor, toplama listesinde) boş hücre yerine çizgi.
    // 5416: beklemenin nedeni düğmenin altındadır; yalnız bu sütun 768'de ve 1280'de hep görünür. Telefonda kartın kendi satırıdır.
    // 5415: bırakılan parçanın yeri de buradadır; depocu nereye gideceğini satırdan okur.
    const neden = telefon ? null : nedenHucresi([...birakilanYeri(s), nedenMetni(s)].filter(Boolean).join(' · ') || null);
    if (ana === undefined && pasifler.length === 0) return neden ?? <span className="tc-stok-alt" title="Bu işte depodan yapılacak adım yok">—</span>;
    const yazili = (x: (typeof l)[number], pay = '', simgesiz = false) => <Dugme key={x.e.anahtar} className={pay} tur={x === ana && x.t.birincil ? 'birincil' : undefined} simge={simgesiz ? undefined : x.t.simge} onClick={() => git(x.h)}>{eylemEtiketi(s, x.e.anahtar)}</Dugme>;
    const simgeli = (x: (typeof l)[number]) => <Dugme key={x.e.anahtar} simge={x.t.simge} aria-label={eylemEtiketi(s, x.e.anahtar)} title={eylemEtiketi(s, x.e.anahtar)} onClick={() => git(x.h)}>{x.t.kisa ?? (telefon ? x.t.telefonda : undefined)}</Dugme>;
    const otekiler = l.filter((x) => x !== teslim && !ikili.includes(x));
    const dugmeler = adetli ? (
      <span className="tc-stok-eylem tc-stok-eylem-ikili">
        {/* Yan yana düğmeler simgesizdir: sağda sabit duran sütun 768'de Durum'u örtmesin. */}
        {teslim && <span className="tc-stok-eylem">{yazili(teslim, 'tc-stok-eylem-ana', !telefon)}{!telefon && otekiler.map(simgeli)}</span>}
        {ikili.map((x) => ('h' in x ? yazili(x, '', !telefon && ikili.length > 1) : <PasifDugme key={x.anahtar} simge={telefon || ikili.length < 2 ? EYLEM[x.anahtar].simge : undefined} neden={pasifIpucu(s, x)}>{eylemEtiketi(s, x.anahtar)}</PasifDugme>))}
        {(telefon || !teslim) && otekiler.length > 0 && <span className="tc-stok-eylem">{otekiler.map(simgeli)}</span>}
      </span>
    ) : <span className="tc-stok-eylem">{l.map((x) => (x === ana ? yazili(x) : simgeli(x)))}</span>;
    // 5695: adet sütunları 1280'de ilk ekrana sığmaz; iki düğmenin sayısı (gidecek ve dönecek) hep görünen bu hücrede de yazar.
    const sayilar = telefon ? '' : ADETLER.filter((a) => (a.anahtar === 'hazir' || a.anahtar === 'firmada') && a.deger(s) !== null).map((a) => `${a.baslik} ${String(a.deger(s))}`).join(' · ');
    return <>{dugmeler}{sayilar !== '' && <span className="tc-stok-neden tc-stok-eylem-adet">{sayilar}</span>}{neden}</>;
  };
  const tamSutunlar: Sutun<IsSatiri>[] = [
    // Özet satırının (pano:) "no"su kayıt sayısıdır, belge no gibi gösterilmez.
    { anahtar: 'no', baslik: 'No', mono: true, kirilmaz: true, sabit: 'sol', sirala: true, csv: (s) => (ozetSatiri(s) ? null : s.no),
      hucre: (s) => (ozetSatiri(s) ? <span className="tc-stok-alt">—</span> : s.no) },
    // 5136 (kullanıcı): iş depoya ne zaman ve kimden düştü; liste son gelen üstte açılır. Tek sütun: 1280'de Malzeme ilk ekranda kalsın.
    // Sıralama tarihe, değer süzgeci kişiye göredir.
    { anahtar: 'zaman', baslik: 'Tarih, kimden', kirilmaz: true, sirala: true, kartta: true, bossaGizle: true, csv: (s) => gelisMetni(s), suzgecMetni: (s) => s.kimden ?? null,
      hucre: (s) => (gelisMetni(s) === null ? null : (
        <span className="tc-stok-islenen-hucre">{s.zaman === null ? 'Tarihi yok' : <time dateTime={s.zaman}>{tarihSaatMetni(s.zaman)}</time>}{s.kimden ? <small title={`Kimden: ${s.kimden}`}>{s.kimden}</small> : s.zaman !== null && s.anahtar.startsWith('sayim:') && <small>Sayım süresi doldu</small>}</span>
      )) },
    // 4615: işin projesi (siparişin talebi ya da emri, emrin projesi); projesiz işte boş, listede projeli iş yoksa sütun çizilmez.
    // No'nun hemen yanında: 768'de ve 1280'in ilk ekranında görünsün diye.
    { anahtar: 'proje', baslik: 'Proje', kirilmaz: true, sirala: true, kartta: true, bossaGizle: true, csv: (s) => s.proje?.kod ?? null,
      hucre: (s) => (s.proje ? <span title={s.proje.ad}>{s.proje.kod}</span> : null) },
    { anahtar: 'tur', baslik: 'İş', kirilmaz: true, sirala: true, kartta: true, csv: (s) => TUR[s.tur].ad,
      hucre: (s) => <span className="tc-stok-is-tur"><Simge ad={TUR[s.tur].simge} boyut="k" />{TUR[s.tur].ad}</span> },
    { anahtar: 'durum', baslik: 'Durum', kirilmaz: true, sirala: true, kartRozet: true, csv: durumMetni, hucre: (s) => <Rozet ton={s.emirIptal ? 'uyari' : s.ton}>{durumMetni(s)}</Rozet> },
    // Depocunun ilk baktığı ne ve ne kadar: 1280'de Malzeme ve Miktar ilk ekranda, uzun Konu kesilerek sonra.
    { anahtar: 'malzeme', baslik: 'Malzeme', kes: true, sirala: true, kartta: true, bossaGizle: true,
      csv: malzemeMetni,
      hucre: (s) => {
        const alt = malzemeAltYazisi(telefon ? s : { ...s, birakilan: undefined }), statu = parcaStatusu(s);
        return alt === null && statu === null ? s.malzeme : <span className="tc-stok-islenen-hucre">{s.malzeme}{statu !== null && <small className="tc-stok-parca-statusu">{statu}</small>}{alt !== null && <small title={alt.ipucu}>{alt.metin}</small>}</span>;
      } },
    // 4643: malzemenin kalitesi ve ölçüsü (karttan); hiçbir işte yoksa sütun çizilmez.
    { anahtar: 'kalite', baslik: 'Kalite', kirilmaz: true, sirala: true, kartta: true, bossaGizle: true, csv: (s) => s.kalite ?? null, hucre: (s) => s.kalite ?? null },
    { anahtar: 'olcu', baslik: 'Ölçü', kirilmaz: true, sirala: true, kartta: true, bossaGizle: true, csv: (s) => s.olcu ?? null, hucre: (s) => s.olcu ?? null },
    // 4643 b: lotun kalite durumu; lotu belli olmayan işte boş, hiçbir işte yoksa sütun çizilmez.
    { anahtar: 'lotKalite', baslik: 'Lot kalitesi', kirilmaz: true, sirala: true, kartta: true, bossaGizle: true,
      csv: (s) => (s.lotKalite == null ? null : LOT_KALITESI[s.lotKalite].ad),
      hucre: (s) => (s.lotKalite == null ? null : <span title={LOT_KALITESI[s.lotKalite].ipucu}><Rozet ton={LOT_KALITESI[s.lotKalite].ton} gorunum="cizgi">{LOT_KALITESI[s.lotKalite].ad}</Rozet></span>) },
    { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true, sirala: true, kartta: true, bossaGizle: true, csv: miktarMetni,
      hucre: (s) => (donusSatiri(s) && s.adetler !== undefined && s.miktar !== null ? <span title="Siparişin kalanı">{miktarMetni(s)}</span> : miktarMetni(s)) },
    ...adetSutunlari,
    // 5416: işin neyi, kimden beklediği. Tabloda İşlem sütununda yazar; bu sütun telefonun kartı, arama ve CSV içindir.
    { anahtar: 'neden', baslik: 'Neyi bekliyor', kartta: true, bossaGizle: true, csv: nedenMetni, hucre: (s) => (telefon ? nedenHucresi(nedenMetni(s)) : null) },
    // Malzeme, kalite, ölçü ve miktardan sonra: 1280'de bunlar ilk ekranda kalsın, 768'de İş ve Durum görünsün (aramada ikisi de bulunur).
    // 4638/4643: işin üretim emri (emir satırında da) ve adımın iş emri numarası (emir no-OP); ipucunda ürün. Emirsiz işte boş,
    // listede emirli iş yoksa sütunlar çizilmez.
    { anahtar: 'emir', baslik: 'Üretim emri', mono: true, kirilmaz: true, sirala: true, kartta: true, bossaGizle: true, csv: (s) => s.emir?.no ?? null,
      hucre: (s) => (s.emir ? <span title={s.emir.urun ?? undefined}>{s.emir.no}</span> : null) },
    { anahtar: 'isEmri', baslik: 'İş emri', mono: true, kirilmaz: true, sirala: true, kartta: true, bossaGizle: true, csv: isEmriMetni, hucre: isEmriMetni },
    { anahtar: 'ozet', baslik: 'Konu', kes: true, sirala: true, kartta: true, csv: (s) => s.ozet, hucre: (s) => <strong>{s.ozet}</strong> },
    { anahtar: 'nereden', baslik: 'Nereden', kes: true, sirala: true, kartta: true, bossaGizle: true, csv: (s) => s.nereden, hucre: (s) => s.nereden },
    { anahtar: 'nereye', baslik: 'Nereye', kes: true, sirala: true, kartta: true, bossaGizle: true, csv: (s) => s.nereye, hucre: (s) => s.nereye },
    { anahtar: 'bekleme', baslik: 'Bekleme', kirilmaz: true, sirala: true, kartta: true, bossaGizle: true, csv: (s) => (s.zaman === null ? null : bekleme(s.zaman)),
      hucre: (s) => (s.zaman === null ? null : <time dateTime={s.zaman}>{bekleme(s.zaman)}</time>) },
    { anahtar: 'aciklama', baslik: 'Açıklama', kes: true, kartta: true, csv: (s) => s.aciklama, hucre: (s) => s.aciklama },
    // 4600: işin malzemesinin lot etiketi (bas ya da yeniden bas); lotu belli olmayan işte (sipariş, istek, sayım) boş.
    { anahtar: 'etiket', baslik: 'Etiket', kirilmaz: true, kartta: true, bossaGizle: true, csv: (s) => s.etiket?.no ?? null, hucre: (s) => (s.etiket == null ? null
      : <EtiketMerkeziDugmesi tur="lot" idler={[s.etiket.partiId]} ad={`${s.etiket.no} etiketi`}>{s.etiket.no}</EtiketMerkeziDugmesi>) },
    { anahtar: 'islem', baslik: 'İşlem', eylem: true, sabit: 'sag', csv: false, hucre: eylemDugmeleri },
  ];
  const sutunlar = darTablo ? darSutunlar(tamSutunlar) : tamSutunlar;
  const izgara = useIzgaraListesi<IsSatiri>({ anahtar: 'stok-depo-isleri', sutunlar, satirlar, degerListesi: true, siraDegeri: SIRA_DEGERI, ilkSiralama: SON_GELEN_ONCE,
    arama: { yerTutucu: 'No, emir, iş emri, malzeme adı ya da kodu, proje, konum' } });
  // Satır sınırı aşılınca bazı işler listede yoktur; sessizce eksilmesin. Gerçek sayı bilinmiyorsa yalnız gösterilen yazılır.
  const eksikler = IS_TURLERI.flatMap((t) => {
    const n = c.satirlar.filter((s) => s.tur === t).length;
    return c.sinirAsan?.includes(t) ? [`${TUR[t].ad} (${String(n)} iş gösteriliyor)`] : c.sayilar[t] > n ? [`${TUR[t].ad} (${String(c.sayilar[t])} işin ${String(n)} tanesi gösteriliyor)`] : [];
  });
  const okunamadi = c.okunamayanlar.length > 0 && (
    <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">Okunamadı: {c.okunamayanlar.map((t) => TUR[t].ad).join(', ')}. Diğer işler aşağıda.</p>
  );
  return (
    <>
      {okunamadi}
      {eksikler.length > 0 && (
        <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="status">Liste doldu, bütün işler görünmüyor: {eksikler.join(', ')}. Bekleyenler bitince ötekiler gelir.</p>
      )}
      {emirId !== null && (
        <p className="tc-stok-bilgi" role="status">
          <span>{emirNo === null ? 'Bu emrin bekleyen depo işi yok.' : `Yalnız ${emirNo} emrinin ${tur ? `${TUR[tur].ad.toLocaleLowerCase('tr-TR')} ` : ''}işleri gösteriliyor.`}</span>
          <Dugme onClick={tumu}>Bütün işleri göster</Dugme>
        </p>
      )}
      {fasonEksik > 0 && (
        <p className="tc-stok-bilgi tc-stok-bilgi-uyari">{fasonEksik} fason gönderiminde parça eksik gitti; istasyonda yeterli parça yoktu. <Link to={yapilanAdresi('hareketler')}>Hareketler</Link></p>
      )}
      {eslenmemis > 0 && (
        <p className="tc-stok-bilgi">{eslenmemis} harita yeri stok konumu değil; Sistem Ayarları &gt; Stok ve malzeme &gt; Raf kodlama ve harita konusunda "Eksik konumları tamamla" ile eklenir. <Link to="/ayarlar?bolum=stok&konu=raf">Sistem Ayarları</Link></p>
      )}
      <Tablo etiket="Bekleyen depo işleri" kip="kayit" kisa={kisaIs} sutunlar={sutunlar} satirlar={izgara.satirlar} satirAnahtari={(s) => s.anahtar} izgara={izgara.izgara}
        siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir}
        bosMesaj={izgara.suzuluyor ? 'Aramaya ya da süzgece uyan iş yok.' : emirId !== null ? 'Bu emrin burada bekleyen işi yok.' : tur ? 'Bu türde bekleyen iş yok.' : 'Bekleyen depo işi yok.'}
        {...(topluVar && (!telefon || topluSecim) ? { toplu: { secilmez: { neden: aracaSecilmez, bildir: (_s: IsSatiri, neden: string) => bildir('bilgi', neden) }, eylemler: [{ anahtar: 'aracla-gonder', baslik: 'Araçla gönder', simge: 'truck' as const, ton: 'birincil' as const, yap: araclaGonder }] } } : {})}
        arac={{ ...(izgara.arama ? { arama: izgara.arama } : {}), csv: { ad: 'depo-isleri' }, gorunum: izgara.gorunum, ...(topluVar && telefon ? { topluSec: () => setTopluSecim((x) => !x) } : {}) }} />
      {araclaGidenler.length > 0 && <AraclaGonderPenceresi gonderimler={araclaGidenler} kapat={() => setAraclaGidenler([])} />}
    </>
  );
}

// 4600: Yapılanlar tek tablodur (Hareketler.tsx); Belgeler (malzeme fişi ve Logo takibi) ve Malzeme akışı (refakat kartı analizi) bu
// sayfada yan penceredir. Eski `liste=belgeler|akis` adresleri (bağlantılar, /stok/malzeme-fisleri, /stok/refakat-kartlari) o pencereyi açar.
type YapilanListe = 'hareketler' | 'belgeler' | 'akis';
export const yapilanAdresi = (liste: YapilanListe, sorgu = ''): string =>
  `/stok?bolum=yapilanlar${liste === 'hareketler' ? '' : `&pencere=${liste}`}${sorgu ? `&${sorgu}` : ''}`;
const ESKI_LISTE: Readonly<Record<string, IsPenceresi>> = { belgeler: 'belgeler', akis: 'akis' };
