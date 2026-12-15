import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { IsEylemiAnahtari, IslerCevabi, IsSatiri, IsTuru, MalzemeIstegiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, FiltreCipleri, Kart, Menu, Pencere, Rozet, Sekmeler, Simge, Tablo, type Sekme, type Sutun } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { Hareketler } from './Hareketler.tsx';
import { MalzemeFisleri } from './MalzemeFisleri.tsx';
import { RefakatKartlari } from './RefakatKartlari.tsx';
import { IsKutusu } from './IsKutusu.tsx';
import { SayfaBasi, hataMetni, useIslem } from './ortak.tsx';
import { DepoSevk } from './DepoSevk.tsx';
import { IstekTeslimi, MalzemeIstekleri } from './Hazirlik.tsx';
import { SayimDuzeltme } from './SayimDuzeltme.tsx';
import { SeriListeler } from './SeriListeler.tsx';
import { KomutKarti } from './KomutKarti.tsx';
import { paneliAc, type PanelIstegi } from './panel-olayi.ts';
import { MalKabul } from './MalKabul.tsx';
import { Sepet } from './Sepet.tsx';
import './stok.css';

// Depo işleri tek tabloda (4470): her satır bir bekleyen iştir; eylem düğmesi var olan pencereyi ya da kaydı açar.
// Pencere verilen eylemde iş bu sayfada yan pencerede yürür (seçim adreste durur); yoksa kaydın kendi sayfası ya da Okut paneli açılır.
type IsPenceresi = 'mal-kabul' | 'transfer' | 'sevk' | 'teslim' | 'komut-karti' | 'sayim' | 'seri-listeler' | 'istekler';
const PENCERELER: readonly IsPenceresi[] = ['mal-kabul', 'transfer', 'sevk', 'teslim', 'komut-karti', 'sayim', 'seri-listeler', 'istekler'];
// Pencerenin adres parametreleri; pencere kapanınca hepsi silinir.
const PENCERE_PARAMETRELERI = ['pencere', 'kabulSatiri', 'sevkKalemi', 'istek', 'sekme', 'logoDurumu', 'malzeme'];
export type IsHedefi = { pencere: IsPenceresi; ek?: Record<string, string> } | { yol: string } | { panel: PanelIstegi };
interface EylemTanimi { etiket: string; simge: SimgeAdi; birincil?: boolean; hedef: (s: IsSatiri, id: number | null) => IsHedefi | null }
// "Aç" satırın kaynağına göre: kaydın sayfası ya da bugünkü listesi (anahtar öneki sunucudaki kaynağın adıdır).
export function inceleHedefi(s: IsSatiri, id: number | null): IsHedefi | null {
  const [kaynak, alt] = s.anahtar.split(':');
  if (kaynak === 'toplama' && id !== null) return { yol: `/stok/hazirlik/${id}` };
  if (kaynak === 'teslim') return { panel: { sekme: 'al' } };
  if (kaynak === 'sayim-farki') return { pencere: 'sayim', ek: { sekme: 'onay' } };
  if (kaynak === 'defter') return { yol: '/stok/malzemeler?gorunum=defter' };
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
    const ek: Record<string, string> = s.anahtar.startsWith('sevk:') ? { sevkKalemi: s.anahtar.slice(5) } : id === null ? {} : { kabulSatiri: String(id) };
    return { pencere: 'mal-kabul', ek };
  } },
  'sevk-et': { etiket: 'Sevk et', simge: 'route', birincil: true, hedef: () => ({ pencere: 'sevk' }) },
  'transfer-et': { etiket: 'Taşı', simge: 'pallet', birincil: true, hedef: () => ({ pencere: 'transfer' }) },
  'teslim-et': { etiket: 'Teslim et', simge: 'box', birincil: true, hedef: (_s, id) => (id === null ? null : { pencere: 'teslim', ek: { istek: String(id) } }) },
  say: { etiket: 'Say', simge: 'check', birincil: true, hedef: () => ({ yol: '/stok/okut?kip=say' }) },
  incele: { etiket: 'Aç', simge: 'eye', hedef: inceleHedefi },
};

const TUR: Record<IsTuru, { ad: string; simge: SimgeAdi }> = {
  mal_kabul: { ad: 'Mal kabul', simge: 'truck' },
  sevk: { ad: 'Sevk', simge: 'route' },
  transfer: { ad: 'Transfer', simge: 'pallet' },
  istek: { ad: 'Malzeme isteği', simge: 'list' },
  teslim: { ad: 'Teslim', simge: 'box' },
  fason: { ad: 'Fason', simge: 'building' },
  sayim: { ad: 'Sayım', simge: 'check' },
  uyari: { ad: 'Uyarı', simge: 'alert' },
};

// Çip sırası TUR'un sırasıdır; sözleşmedeki liste değer olarak ithal edilmez (istemciye zod girmesin).
const IS_TURLERI = Object.keys(TUR) as IsTuru[];

const PENCERE_BASLIGI: Record<Exclude<IsPenceresi, 'teslim'>, string> = { 'mal-kabul': 'Mal kabul', transfer: 'Transfer', sevk: 'Depo sevk', 'komut-karti': 'Komut kartı',
  sayim: 'Sayım ve düzeltme', 'seri-listeler': 'Seri listeler', istekler: 'Malzeme istekleri' };
function IsPenceresiAc({ pencere, kabulSatiri, istek, kapat }: { pencere: IsPenceresi; kabulSatiri: number | null; istek: number | null; kapat: () => void }) {
  if (pencere === 'teslim') return istek === null ? null : <IstekTeslimPenceresi id={istek} kapat={kapat} />;
  return (
    <Pencere acik kapat={kapat} baslik={PENCERE_BASLIGI[pencere]} tur="yan" genis>
      {pencere === 'mal-kabul' ? <MalKabul gomulu {...(kabulSatiri === null ? {} : { siparisSatirId: kabulSatiri })} />
        : pencere === 'transfer' ? <Sepet gomulu /> : pencere === 'komut-karti' ? <KomutKarti /> : pencere === 'sayim' ? <SayimDuzeltme />
        : pencere === 'seri-listeler' ? <SeriListeler /> : pencere === 'istekler' ? <MalzemeIstekleri /> : <DepoSevk gomulu />}
    </Pencere>
  );
}
// Malzeme isteğinin satırdaki teslimi İstekler listesindeki teslim penceresidir (adıma teslim dahil, 4475).
function IstekTeslimPenceresi({ id, kapat }: { id: number; kapat: () => void }) {
  const i = useQuery({ queryKey: anahtarlar.ayrinti('malzeme-istegi', id), queryFn: () => api.get<MalzemeIstegiCevabi>(`/stok/malzeme-istekleri/${id}`) });
  if (i.data) return <IstekTeslimi istek={i.data.istek} kapat={kapat} />;
  return (
    <Pencere acik kapat={kapat} baslik="Malzeme isteği">
      {i.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(i.error)} yenile={() => void i.refetch()} /> : <DurumKutusu durum="yukleniyor" />}
    </Pencere>
  );
}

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
  const tur = (IS_TURLERI as readonly string[]).includes(p.get('tur') ?? '') ? (p.get('tur') as IsTuru) : '';
  const yaz = (d: Record<string, string>) => { const y = new URLSearchParams(p); for (const [k, v] of Object.entries(d)) { if (v) y.set(k, v); else y.delete(k); } setP(y, { replace: true }); };
  const malKabul = useIslem('stok.giris');
  const sayabilir = useIslem('stok.sayim');
  const sayimOnaylar = useIslem('stok.sayim-onayla');
  const sayimGorur = sayabilir || sayimOnaylar;
  const defterGorur = useIslem('stok.eksi-onayla');
  const transfer = useIslem('stok.transfer');
  const pencereAdi = p.get('pencere');
  const pencere = PENCERELER.find((x) => x === pencereAdi) ?? null;
  const sayi = (ad: string): number | null => { const n = Number(p.get(ad)); return Number.isInteger(n) && n > 0 ? n : null; };
  const hedefeGit = (h: IsHedefi) => {
    if ('pencere' in h) yaz({ pencere: h.pencere, ...h.ek });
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
      <SayfaBasi baslik="Depo işleri" alt="Mal kabul, sevk, transfer, malzeme isteği ve sayım: bekleyen her iş tek satırda, yanında yapılacak düğmeyle."
        sag={<>
          {malKabul && <Dugme tur="birincil" simge="truck" onClick={() => hedefeGit({ pencere: 'mal-kabul' })}>Mal kabul</Dugme>}
          {transfer && <Dugme simge="pallet" onClick={() => hedefeGit({ pencere: 'transfer' })}>Transfer</Dugme>}
          <Menu etiket="Depo işleri: diğer işlemler" ipucu="Diğer işlemler" ogeler={[
            { anahtar: 'sayim', baslik: 'Sayım yap', simge: 'check', sec: () => { void yonlendir('/stok/okut?kip=say'); } },
            { anahtar: 'seri', baslik: 'Seri liste okut', simge: 'list', sec: () => { void yonlendir('/stok/okut?kip=seri'); } },
            { anahtar: 'komut', baslik: 'Komut kartını bas', simge: 'printer', sec: () => hedefeGit({ pencere: 'komut-karti' }) },
            { anahtar: 'istekler', baslik: 'Malzeme istekleri ve toplama', simge: 'list', sec: () => hedefeGit({ pencere: 'istekler' }) },
            ...(sayimGorur ? [{ anahtar: 'sayimlar', baslik: 'Sayım düzeltme ve onaylar', simge: 'check' as const, sec: () => hedefeGit({ pencere: 'sayim' }) }] : []),
            ...(defterGorur ? [{ anahtar: 'defter', baslik: 'Defter farkları', simge: 'alert' as const, sec: () => { void yonlendir('/stok/malzemeler?gorunum=defter'); } }] : []),
            { anahtar: 'hareketler', baslik: 'Bütün hareketler', simge: 'sort', sec: () => { void yonlendir(yapilanAdresi('hareketler')); } },
            { anahtar: 'fisler', baslik: 'Malzeme fişleri', simge: 'file', sec: () => { void yonlendir(yapilanAdresi('belgeler')); } },
            { anahtar: 'akis', baslik: 'Malzeme akışı', simge: 'route', sec: () => { void yonlendir(yapilanAdresi('akis')); } },
            { anahtar: 'seri-listeler', baslik: 'Seri listeler', simge: 'list', sec: () => hedefeGit({ pencere: 'seri-listeler' }) },
          ]} />
        </>} />
      <Sekmeler etiket="Depo işleri bölümleri" sekmeler={sekmeler} secili={bolum} sec={(b) => setP(b === 'bekleyen' ? {} : { bolum: b }, { replace: true })} />
      {bolum === 'yapilanlar' ? <Yapilanlar /> : <>
        {l.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(l.error)} yenile={() => void l.refetch()} />
          : l.isPending ? <DurumKutusu durum="yukleniyor" />
          : <Bekleyenler c={l.data} tur={tur} turSec={(t) => yaz({ tur: t })} git={hedefeGit} />}
        <IsKutusu gomulu />
      </>}
      {pencere && <IsPenceresiAc pencere={pencere} kabulSatiri={sayi('kabulSatiri')} istek={sayi('istek')} kapat={pencereyiKapat} />}
    </section>
  );
}

function Bekleyenler({ c, tur, turSec, git }: { c: IslerCevabi; tur: IsTuru | ''; turSec: (t: IsTuru | '') => void; git: (h: IsHedefi) => void }) {
  const satirlar = useMemo(() => (tur ? c.satirlar.filter((s) => s.tur === tur) : c.satirlar), [c, tur]);
  const cipler = [{ deger: '' as const, baslik: `Tümü (${c.satirlar.length})` },
    ...IS_TURLERI.filter((t) => c.sayilar[t] > 0).map((t) => ({ deger: t, baslik: `${TUR[t].ad} (${c.sayilar[t]})`, simge: TUR[t].simge }))];
  const eylemDugmeleri = (s: IsSatiri) => (
    <span className="tc-stok-eylem">
      {s.eylemler.map((e) => {
        const t = EYLEM[e.anahtar];
        const h = t.hedef(s, e.kayitId);
        return h === null ? null : <Dugme key={e.anahtar} tur={t.birincil ? 'birincil' : undefined} simge={t.simge} onClick={() => git(h)}>{t.etiket}</Dugme>;
      })}
    </span>
  );
  const sutunlar: Sutun<IsSatiri>[] = [
    // Açıklama 1280'de tam okunsun diye belge no, durum ve bekleme iş hücresinde; miktar ve nereden -> nereye konu hücresinde.
    { anahtar: 'tur', baslik: 'İş', sabit: 'sol', kirilmaz: true, csv: (s) => (ozetSatiri(s) ? TUR[s.tur].ad : `${TUR[s.tur].ad} ${s.no}`),
      hucre: (s) => <span className="tc-stok-is-ozet"><span className="tc-stok-is-tur"><Simge ad={TUR[s.tur].simge} boyut="k" />{TUR[s.tur].ad}</span>{!ozetSatiri(s) && <span className="tc-stok-alt tc-stok-mono">{s.no}</span>}<span><Rozet ton={s.ton}>{s.durum}</Rozet></span>{s.zaman !== null && <span className="tc-stok-alt">{bekleme(s.zaman)} bekliyor</span>}</span> },
    { anahtar: 'ozet', baslik: 'Malzeme / konu', kartTamSatir: true, hucre: (s) => (
      <span className="tc-stok-is-ozet"><strong>{s.ozet}</strong>{(s.malzeme || s.miktar !== null) && <span className="tc-stok-alt">{[s.malzeme, s.miktar === null ? null : `${s.miktar} ${s.birim ?? ''}`].filter(Boolean).join(' · ')}</span>}
        {(s.nereden || s.nereye) && <span className="tc-stok-alt">{s.nereden ?? '—'} → {s.nereye ?? '—'}</span>}</span>
    ), csv: (s) => s.ozet },
    { anahtar: 'aciklama', baslik: 'Açıklama', kartTamSatir: true, hucre: (s) => <span className="tc-stok-is-aciklama">{s.aciklama}</span>, csv: (s) => s.aciklama },
    { anahtar: 'eylem', baslik: '', sabit: 'sag', csv: false, hucre: eylemDugmeleri },
  ];
  const okunamadi = c.okunamayanlar.length > 0 && (
    <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">Okunamadı: {c.okunamayanlar.map((t) => TUR[t].ad).join(', ')}. Diğer işler aşağıda.</p>
  );
  if (c.satirlar.length === 0) return <Kart>{okunamadi}<DurumKutusu durum="bos" mesaj="Bekleyen depo işi yok." /></Kart>;
  return (
    <Kart>
      {okunamadi}
      <Tablo etiket="Bekleyen depo işleri" kip="kayit" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(s) => s.anahtar}
        arac={{ sag: <FiltreCipleri etiket="İş türü" secenekler={cipler} secili={tur} sec={turSec} /> }} />
    </Kart>
  );
}

// 4470 D8c: eski Hareketler, Belgeler ve Malzeme akışı sayfaları Yapılanlar'ın listeleridir; liste adreste (`liste`), her listenin
// kendi süzgeçleri de adreste kalır (eski adresler sorgusuyla buraya gelir).
type YapilanListe = 'hareketler' | 'belgeler' | 'akis';
const YAPILAN_LISTELER: readonly { deger: YapilanListe; baslik: string; simge: SimgeAdi }[] = [
  { deger: 'hareketler', baslik: 'Hareketler', simge: 'sort' },
  { deger: 'belgeler', baslik: 'Belgeler', simge: 'file' },
  { deger: 'akis', baslik: 'Malzeme akışı', simge: 'route' },
];
export const yapilanAdresi = (liste: YapilanListe, sorgu = ''): string =>
  `/stok?bolum=yapilanlar${liste === 'hareketler' ? '' : `&liste=${liste}`}${sorgu ? `&${sorgu}` : ''}`;

function Yapilanlar() {
  const [p, setP] = useSearchParams();
  const liste = YAPILAN_LISTELER.find((l) => l.deger === p.get('liste'))?.deger ?? 'hareketler';
  const sec = (l: YapilanListe) => setP(new URLSearchParams(yapilanAdresi(l).split('?')[1]), { replace: true });
  return (
    <>
      <div className="tc-stok-sekmeler-sar"><FiltreCipleri etiket="Yapılanlar listesi" secenekler={YAPILAN_LISTELER} secili={liste} sec={sec} /></div>
      {liste === 'belgeler' ? <MalzemeFisleri /> : liste === 'akis' ? <RefakatKartlari /> : <Hareketler />}
    </>
  );
}
