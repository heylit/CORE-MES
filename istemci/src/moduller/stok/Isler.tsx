import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { HareketlerCevabi, IsEylemiAnahtari, IslerCevabi, IsSatiri, IsTuru } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, FiltreCipleri, Kart, Menu, Pencere, Rozet, Sekmeler, Simge, Tablo, type Sekme, type Sutun } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { HareketTablosu } from './Hareketler.tsx';
import { IsKutusu } from './IsKutusu.tsx';
import { SayfaBasi, hataMetni, useIslem } from './ortak.tsx';
import { DepoSevk } from './DepoSevk.tsx';
import { MalKabul } from './MalKabul.tsx';
import { Sepet } from './Sepet.tsx';
import './stok.css';

// Depo işleri tek tabloda (4470): her satır bir bekleyen iştir; eylem düğmesi var olan pencereyi ya da kaydı açar.
// Pencere verilen eylemde iş bu sayfada yan pencerede yürür; yoksa kaydın kendi sayfası açılır.
type IsPenceresi = 'mal-kabul' | 'transfer' | 'sevk';
interface EylemTanimi { etiket: string; simge: SimgeAdi; birincil?: boolean; pencere?: IsPenceresi; yol?: (s: IsSatiri, id: number | null) => string | null }
const INCELE_YOLU: Partial<Record<IsTuru, (id: number) => string>> = { mal_kabul: (id) => `/stok/mal-kabul/${id}`, istek: (id) => `/stok/hazirlik/${id}` };
const EYLEM: Record<IsEylemiAnahtari, EylemTanimi> = {
  'kabul-et': { etiket: 'Kabul et', simge: 'truck', birincil: true, pencere: 'mal-kabul' },
  'sevk-et': { etiket: 'Sevk et', simge: 'route', birincil: true, pencere: 'sevk' },
  'transfer-et': { etiket: 'Taşı', simge: 'pallet', birincil: true, pencere: 'transfer' },
  // 4475 birleşince malzeme isteği teslimi adım penceresini açar; o zamana dek isteğin kendi sayfası.
  'teslim-et': { etiket: 'Teslim et', simge: 'box', birincil: true, yol: (_s, id) => (id === null ? null : `/stok/hazirlik/${id}`) },
  say: { etiket: 'Say', simge: 'check', birincil: true, yol: () => '/stok/okut?kip=say' },
  incele: { etiket: 'Aç', simge: 'eye', yol: (s, id) => (id === null ? null : INCELE_YOLU[s.tur]?.(id) ?? null) },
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

const PENCERE_BASLIGI: Record<IsPenceresi, string> = { 'mal-kabul': 'Mal kabul', transfer: 'Transfer', sevk: 'Depo sevk' };
function IsPenceresiAc({ pencere, siparisSatirId, kapat }: { pencere: IsPenceresi; siparisSatirId?: number; kapat: () => void }) {
  return (
    <Pencere acik kapat={kapat} baslik={PENCERE_BASLIGI[pencere]} tur="yan" genis>
      {pencere === 'mal-kabul' ? <MalKabul gomulu {...(siparisSatirId === undefined ? {} : { siparisSatirId })} /> : pencere === 'transfer' ? <Sepet gomulu /> : <DepoSevk gomulu />}
    </Pencere>
  );
}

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
  const ilkPencere = p.get('pencere');
  const [pencere, setPencereDurumu] = useState<{ p: IsPenceresi; siparisSatirId?: number } | null>(ilkPencere === 'mal-kabul' || ilkPencere === 'transfer' || ilkPencere === 'sevk' ? { p: ilkPencere } : null);
  const setPencere = (p: IsPenceresi | null, siparisSatirId?: number) => setPencereDurumu(p === null ? null : { p, ...(siparisSatirId === undefined ? {} : { siparisSatirId }) });
  const l = useQuery({ queryKey: anahtarlar.liste('isler', {}), queryFn: () => api.get<IslerCevabi>('/stok/isler') });
  const sekmeler: Sekme<Bolum>[] = [
    { anahtar: 'bekleyen', baslik: 'Bekleyen işler', simge: 'list', ...(l.data ? { sayi: l.data.satirlar.length } : {}) },
    { anahtar: 'yapilanlar', baslik: 'Yapılanlar', simge: 'clock' },
  ];
  return (
    <section className="tc-stok tc-stok-isler">
      <SayfaBasi baslik="Depo işleri" alt="Mal kabul, sevk, transfer, malzeme isteği ve sayım: bekleyen her iş tek satırda, yanında yapılacak düğmeyle."
        sag={<>
          {malKabul && <Dugme tur="birincil" simge="truck" onClick={() => setPencere('mal-kabul')}>Mal kabul</Dugme>}
          {transfer && <Dugme simge="pallet" onClick={() => setPencere('transfer')}>Transfer</Dugme>}
          <Menu etiket="Depo işleri: diğer işlemler" ipucu="Diğer işlemler" ogeler={[
            { anahtar: 'sayim', baslik: 'Sayım yap', simge: 'check', sec: () => { void yonlendir('/stok/okut?kip=say'); } },
            { anahtar: 'seri', baslik: 'Seri liste okut', simge: 'list', sec: () => { void yonlendir('/stok/okut?kip=seri'); } },
            { anahtar: 'komut', baslik: 'Komut kartını bas', simge: 'printer', sec: () => { void yonlendir('/stok/komut-karti'); } },
            // Satırları D2 ve D3'te bu tabloya geçene dek eski listeler buradan açılır.
            { anahtar: 'istekler', baslik: 'Malzeme istekleri', simge: 'list', sec: () => { void yonlendir('/stok/hazirlik'); } },
            ...(sayimGorur ? [{ anahtar: 'sayimlar', baslik: 'Sayım düzeltme ve onaylar', simge: 'check' as const, sec: () => { void yonlendir('/stok/sayim-duzeltme'); } }] : []),
            ...(defterGorur ? [{ anahtar: 'defter', baslik: 'Defter farkları', simge: 'alert' as const, sec: () => { void yonlendir('/stok/defter-farklari'); } }] : []),
            { anahtar: 'hareketler', baslik: 'Bütün hareketler', simge: 'sort', sec: () => { void yonlendir('/stok/hareketler'); } },
            { anahtar: 'fisler', baslik: 'Malzeme fişleri', simge: 'file', sec: () => { void yonlendir('/stok/malzeme-fisleri'); } },
            { anahtar: 'akis', baslik: 'Malzeme akışı', simge: 'route', sec: () => { void yonlendir('/stok/refakat-kartlari'); } },
            { anahtar: 'seri-listeler', baslik: 'Seri listeler', simge: 'list', sec: () => { void yonlendir('/stok/seri-listeler'); } },
          ]} />
        </>} />
      <Sekmeler etiket="Depo işleri bölümleri" sekmeler={sekmeler} secili={bolum} sec={(b) => yaz({ bolum: b === 'bekleyen' ? '' : b })} />
      {bolum === 'yapilanlar' ? <Yapilanlar /> : <>
        {l.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(l.error)} yenile={() => void l.refetch()} />
          : l.data && <Bekleyenler c={l.data} tur={tur} turSec={(t) => yaz({ tur: t })} pencereAc={setPencere} />}
        <IsKutusu gomulu />
      </>}
      {pencere && <IsPenceresiAc pencere={pencere.p} {...(pencere.siparisSatirId === undefined ? {} : { siparisSatirId: pencere.siparisSatirId })} kapat={() => setPencere(null)} />}
    </section>
  );
}

function Bekleyenler({ c, tur, turSec, pencereAc }: { c: IslerCevabi; tur: IsTuru | ''; turSec: (t: IsTuru | '') => void; pencereAc: (p: IsPenceresi, siparisSatirId?: number) => void }) {
  const yonlendir = useNavigate();
  const satirlar = useMemo(() => (tur ? c.satirlar.filter((s) => s.tur === tur) : c.satirlar), [c, tur]);
  const cipler = [{ deger: '' as const, baslik: `Tümü (${c.satirlar.length})` },
    ...IS_TURLERI.filter((t) => c.sayilar[t] > 0).map((t) => ({ deger: t, baslik: `${TUR[t].ad} (${c.sayilar[t]})`, simge: TUR[t].simge }))];
  const eylemDugmeleri = (s: IsSatiri) => (
    <span className="tc-stok-eylem">
      {s.eylemler.map((e) => {
        const t = EYLEM[e.anahtar];
        const yol = t.yol?.(s, e.kayitId) ?? null;
        if (!t.pencere && yol === null) return null;
        return (
          <Dugme key={e.anahtar} tur={t.birincil ? 'birincil' : undefined} simge={t.simge}
            onClick={() => { if (t.pencere) pencereAc(t.pencere, t.pencere === 'mal-kabul' && e.kayitId !== null ? e.kayitId : undefined); else if (yol) void yonlendir(yol); }}>{t.etiket}</Dugme>
        );
      })}
    </span>
  );
  const sutunlar: Sutun<IsSatiri>[] = [
    // Açıklama 1280'de tam okunsun diye belge no, durum ve bekleme iş hücresinde; miktar ve nereden -> nereye konu hücresinde.
    { anahtar: 'tur', baslik: 'İş', sabit: 'sol', kirilmaz: true, csv: (s) => `${TUR[s.tur].ad} ${s.no}`,
      hucre: (s) => <span className="tc-stok-is-ozet"><span className="tc-stok-is-tur"><Simge ad={TUR[s.tur].simge} boyut="k" />{TUR[s.tur].ad}</span><span className="tc-stok-alt tc-stok-mono">{s.no}</span><span><Rozet ton={s.ton}>{s.durum}</Rozet></span>{s.zaman !== null && <span className="tc-stok-alt">{bekleme(s.zaman)} bekliyor</span>}</span> },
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
  // D1-D2: satır kaynakları bağlanana dek boş tablo gösterilmez; bugünkü iş özeti altta durur.
  if (c.satirlar.length === 0) return okunamadi ? <Kart>{okunamadi}</Kart> : null;
  return (
    <Kart>
      {okunamadi}
      <Tablo etiket="Bekleyen depo işleri" kip="kayit" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(s) => s.anahtar}
        arac={{ sag: <FiltreCipleri etiket="İş türü" secenekler={cipler} secili={tur} sec={turSec} /> }} />
    </Kart>
  );
}

function Yapilanlar() {
  const h = useQuery({ queryKey: anahtarlar.liste('isler-yapilan', {}), queryFn: () => api.get<HareketlerCevabi>('/stok/hareketler?sayfaBoyu=50') });
  if (h.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(h.error)} yenile={() => void h.refetch()} />;
  if (h.isPending) return <DurumKutusu durum="yukleniyor" />;
  return <Kart baslik="Son hareketler ve fişler"><HareketTablosu satirlar={h.data.satirlar} saatle /></Kart>;
}
