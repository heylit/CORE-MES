import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AtlaCevabi, AtlaGovdesi, BaskilarCevabi, Bekleyen, BekleyenlerCevabi, KayitSecimi, KayitTuru, SablonlarCevabi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { Dugme, DurumKutusu, Kart, Pencere, Rozet, Sekmeler, Tablo, useBildirim, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import type { TopluEylem } from '../../ortak/arayuz/Tablo.tsx';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { dusumAdi, SONUC_ADLARI, SONUC_TONLARI, yenidenBasmaNedeni } from './baski-adlari.ts';
import { useCikmadi } from './cikmadi.tsx';
import { KAYIT_KAYNAKLARI, KAYIT_SIMGESI, KayitBaskisi, sayfaBaglantisi } from './EtiketMerkezi.tsx';
import { KAYIT_BASLIKLARI, KAYIT_NOTLARI, KAYIT_TURLERI, kayitSecimiOku, kayitSecimiYaz, secimSiniri } from './kayit-secimi.ts';
import { useDogrudanBasim } from './HizliBas.tsx';
import { KayitSecici } from './KayitSecici.tsx';
import { Simge } from './Onizleme.tsx';
import { TurListesi } from './TurListesi.tsx';
import './etiket-merkezi.css';

type Baski = BaskilarCevabi['baskilar'][number];
type Durum = 'basilacak' | 'basildi' | 'hata' | 'cikmadi';
// 4603: Basılacaklar (kayıt başına) ve baskı geçmişi (baskı başına) tek tabloda; durum ilk sütunlardadır, süzgeç çipleri durumdur.
export interface Satir {
  anahtar: string; tur: KayitTuru | null; kayit: string; ayrinti: string; durum: Durum; zaman: string;
  yazici: string | null; kisi: string | null; etiket: number; bekleyen: Bekleyen | null; baski: Baski | null;
}
const DURUM_ADLARI: Record<Durum, string> = { basilacak: 'Basılacak', basildi: 'Basıldı', hata: 'Hata', cikmadi: 'Çıkmadı' };
const DURUM_TONU: Record<Durum, RozetTonu> = { basilacak: 'uyari', basildi: 'tamam', hata: 'hata', cikmadi: 'hata' };
const SUZGECLER = ['basilacak', 'basildi', 'sorunlu', 'tumu'] as const;
type Suzgec = (typeof SUZGECLER)[number];

export const kayitOzeti = (b: readonly string[], n: number): string => (b.length === 0 ? `${String(n)} kayıt` : `${b.slice(0, 3).join(', ')}${n > 3 ? ` +${String(n - 3)}` : ''}`);

export function satirlariKur(bekleyenler: readonly Bekleyen[], baskilar: readonly Baski[], sablonlar: SablonlarCevabi | undefined): Satir[] {
  const b: Satir[] = bekleyenler.map((x) => ({
    anahtar: `b-${x.tur}-${String(x.id)}`, tur: x.tur, kayit: x.baslik, ayrinti: x.ayrinti, durum: 'basilacak', zaman: x.zaman,
    yazici: null, kisi: null, etiket: x.etiketSayisi, bekleyen: x, baski: null,
  }));
  const g: Satir[] = baskilar.map((x) => ({
    anahtar: `g-${String(x.id)}`, tur: x.kayitTuru, kayit: x.kayitSayisi === 0 ? 'Deneme' : kayitOzeti(x.kayitBasliklari ?? [], x.kayitSayisi),
    ayrinti: sablonlar?.sablonlar.find((y) => y.anahtar === x.sablonAnahtar)?.ad ?? x.sablonAnahtar, durum: x.dusum !== null ? 'cikmadi' : x.sonuc === 'hata' ? 'hata' : 'basildi', zaman: x.zaman,
    yazici: x.yazici ?? 'Bu bilgisayar (Windows)', kisi: x.kisi, etiket: x.adet * Math.max(1, x.kayitSayisi), bekleyen: null, baski: x,
  }));
  return [...b, ...g];
}
const uyar = (s: Satir, f: Suzgec): boolean => f === 'tumu' || (f === 'sorunlu' ? s.durum === 'hata' || s.durum === 'cikmadi' : s.durum === f);

function TurAdi({ tur }: { tur: KayitTuru | null }) {
  return (
    <span className="tc-etk-tur">
      <svg className="tc-etk-tur-simge" viewBox="0 0 48 48" aria-hidden="true"><Simge ad={tur === null ? 'yazici' : KAYIT_SIMGESI[tur]} karo="siyah" /></svg>
      {tur === null ? 'Deneme' : KAYIT_BASLIKLARI[tur]}
    </span>
  );
}

// Seçimdeki ayrı kayıt sayısı (deneme sayılmaz); sınırla kırpılan seçim kullanıcıya söylenir.
export const kayitSayisi = (satirlar: readonly Satir[]): number => turlereBol(satirlar, Infinity).reduce((n, x) => n + x.idler.length, 0);

// Seçim türlere bölünür: her tür kendi ölçüsü ve yazıcısıyla basılır (tek baskı tek tür). Tür başına en çok secimSiniri kayıt gider.
export function turlereBol(satirlar: readonly Satir[], sinir = secimSiniri): KayitSecimi[] {
  const m = new Map<KayitTuru, Set<number>>();
  for (const s of satirlar) {
    if (s.tur === null) continue;
    const ids = s.bekleyen ? [s.bekleyen.id] : s.baski?.kayitIdler ?? [];
    const k = m.get(s.tur) ?? new Set<number>();
    for (const i of ids) k.add(i);
    m.set(s.tur, k);
  }
  return [...m].map(([tur, idler]) => ({ tur, idler: [...idler].slice(0, sinir) }));
}

function BasPenceresi({ secimler, adet, kapat }: { secimler: KayitSecimi[]; adet: string | undefined; kapat: () => void }) {
  const [aktif, setAktif] = useState(secimler[0]?.tur ?? null);
  const [liste, setListe] = useState(secimler);
  const secim = liste.find((s) => s.tur === aktif) ?? liste[0];
  const cikar = (id: number) => setListe((l) => l.map((s) => (s === secim ? { ...s, idler: s.idler.filter((x) => x !== id) } : s)).filter((s) => s.idler.length > 0));
  const toplam = liste.reduce((n, s) => n + s.idler.length, 0);
  return (
    <Pencere acik kapat={kapat} tur="yan" genis baslik={`Bas · ${String(toplam)} kayıt`}>
      {liste.length > 1 && (
        <Sekmeler etiket="Etiket türü" secili={secim?.tur ?? ''} sec={(t) => setAktif(t as KayitTuru)}
          sekmeler={liste.map((s) => ({ anahtar: s.tur, baslik: `${KAYIT_BASLIKLARI[s.tur]} (${String(s.idler.length)})` }))} />
      )}
      {secim && (
        <p className="tc-etk-not">
          <TurAdi tur={secim.tur} /><span className="tc-etk-not-metin">{KAYIT_NOTLARI[secim.tur]}</span>
        </p>
      )}
      {secim ? <div className="tc-etk-bas-pencere"><KayitBaskisi key={secim.tur} kayit={secim} kayitCikar={cikar} adet={adet} /></div> : <DurumKutusu durum="bos" mesaj="Seçim kalmadı." />}
    </Pencere>
  );
}

// "Formdan seç": tabloda olmayan kayıt (raf, yer) seçilir; öteki türler kendi ekranındaki etiket düğmesiyle gelir.
function FormdanSec({ ilk, kapat, sec }: { ilk: KayitTuru; kapat: () => void; sec: (s: KayitSecimi) => void }) {
  const [tur, setTur] = useState<KayitTuru>(ilk);
  return (
    <Pencere acik kapat={kapat} tur="yan" genis baslik="Formdan seç">
      <ul className="tc-etk-turler" aria-label="Etiket türü">
        {KAYIT_TURLERI.map((t) => (
          <li key={t}>
            <button type="button" className="tc-etk-tur-karti" aria-pressed={t === tur} onClick={() => setTur(t)}>
              <svg className="tc-etk-tur-simge" viewBox="0 0 48 48" aria-hidden="true"><Simge ad={KAYIT_SIMGESI[t]} karo="siyah" /></svg>
              <span className="tc-etk-tur-ad">{KAYIT_BASLIKLARI[t]}</span>
            </button>
          </li>
        ))}
      </ul>
      {tur === 'raf' || tur === 'konum'
        ? <KayitSecici key={tur} ilk={tur} sec={sec} />
        : <p className="tc-etk-not">{KAYIT_BASLIKLARI[tur]} kaydı {sayfaBaglantisi(KAYIT_KAYNAKLARI[tur])} ekranındaki etiket düğmesiyle gelir; basılmamışsa tabloda "Basılacak" durur.</p>}
    </Pencere>
  );
}

// 2916 a: bu cihazda türün tek dokunuşu (varsayılan yazıcısı) varsa satırdaki Bas pencere açmadan o yazıcıya basar; yoksa bas penceresi
// açılır. Toplu basım her zaman pencereden geçer: yazıcı, ölçü ve adet basmadan önce görünür.
// Rozet durumdur (Basıldı / Hata / Çıkmadı); "Gönderildi" dışındaki sonuç altında düz yazıyla durur: "İndirildi" dosyanın indiğini,
// "Yazdırma açıldı" Windows penceresinin açıldığını söyler; hiçbiri etiketin çıktığını göstermez. Uzun rozet tabloyu karta çevirmesin diye yazı kırılır.
function DurumHucresi({ s }: { s: Satir }) {
  const b = s.baski;
  const d = b ? dusumAdi(b) : null;
  const rozet = <Rozet ton={b && d === null ? SONUC_TONLARI[b.sonuc] : DURUM_TONU[s.durum]}>{d ?? DURUM_ADLARI[s.durum]}</Rozet>;
  if (!b || d !== null) return rozet;
  const not = b.sonuc === 'hata' ? b.hata : b.sonuc === 'gonderildi' ? null : SONUC_ADLARI[b.sonuc];
  return not ? <span className="tc-etk-durum">{rozet}<span className="tc-etk-not">{not}</span></span> : rozet;
}

function SatirBas({ b, ac }: { b: Bekleyen; ac: () => void }) {
  const dogrudan = useDogrudanBasim(b.tur);
  const y = dogrudan.yazici;
  return (
    <Dugme simge="printer" aria-label={`${b.baslik} bas`} yukleniyor={y !== null && dogrudan.basiyor} {...(y ? { title: `Tek dokunuş: ${y.yaziciAd}` } : {})}
      onClick={() => { if (y) dogrudan.bas([b.id]); else ac(); }}>Bas</Dugme>
  );
}

export function EtiketTablosu() {
  const oturum = useOturum();
  const islemler = oturum.data?.islemler ?? [];
  const basar = islemler.includes('etiket-merkezi.bas');
  const okur = islemler.includes('etiket-merkezi.oku');
  const [adres, adresYaz] = useSearchParams();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const { isaretle } = useCikmadi();
  const suzgec = (SUZGECLER as readonly string[]).includes(adres.get('durum') ?? '') ? adres.get('durum') as Suzgec : 'basilacak';
  const [arama, setArama] = useState('');
  const [bas, setBas] = useState<KayitSecimi[] | null>(() => { const k = kayitSecimiOku(adres); return k ? [k] : null; });
  const [basAdedi, setBasAdedi] = useState<string | undefined>(() => adres.get('adet') ?? undefined);
  // Kimliksiz `?tur=raf` (pano tür kartı, eski Etiket bas adresi) formdan seçimi o türle açar.
  const [form, setForm] = useState<KayitTuru | null>(() => (adres.has('id') ? null : KAYIT_TURLERI.find((t) => t === adres.get('tur')) ?? null));
  const bekleyen = useQuery({ queryKey: anahtarlar.bekleyenler, queryFn: () => api.get<BekleyenlerCevabi>('/etiket-merkezi/bekleyenler'), enabled: okur });
  const baskilar = useQuery({ queryKey: anahtarlar.baskilar, queryFn: () => api.get<BaskilarCevabi>('/etiket-merkezi/baskilar'), enabled: okur });
  const sablonlar = useQuery({ queryKey: anahtarlar.sablonlar, queryFn: () => api.get<SablonlarCevabi>('/etiket-merkezi/sablonlar'), enabled: okur });
  const atla = useMutation({
    mutationFn: (g: AtlaGovdesi) => api.post<AtlaCevabi>('/etiket-merkezi/bekleyenler/atla', g, { istekKimligi: yeniIstekKimligi() }),
    onSuccess: () => { bildir('tamam', 'Basılmayacak olarak işaretlendi.'); void istemci.invalidateQueries({ queryKey: anahtarlar.bekleyenler }); },
    onError: (h) => bildir('hata', hataIletisi(h, 'İşaretlenemedi; yeniden deneyin.')),
  });
  const tum = useMemo(() => satirlariKur(bekleyen.data?.bekleyenler ?? [], baskilar.data?.baskilar ?? [], sablonlar.data), [bekleyen.data, baskilar.data, sablonlar.data]);
  const aranan = arama.trim().toLocaleLowerCase('tr');
  const satirlar = tum.filter((s) => uyar(s, suzgec) && (aranan === '' || `${s.kayit} ${s.ayrinti} ${s.tur ? KAYIT_BASLIKLARI[s.tur] : ''}`.toLocaleLowerCase('tr').includes(aranan)));
  const sayi = (f: Suzgec) => tum.filter((s) => uyar(s, f)).length;
  const suzgecSec = (d: string) => { const y = new URLSearchParams(adres); y.set('durum', d); adresYaz(y, { replace: true }); };
  const basAc = (s: KayitSecimi[], istenen?: number, adet?: string) => {
    if (s.length === 0) return;
    const giden = s.reduce((n, x) => n + x.idler.length, 0);
    if (istenen !== undefined && istenen > giden) bildir('uyari', `Bir baskıda tür başına en çok ${String(secimSiniri)} kayıt; ${String(giden)} kayıt pencereye alındı.`);
    setBasAdedi(adet);
    setBas(s);
  };
  const cikmadiYap = (b: Baski) => {
    isaretle(b.id, 'cikmadi').then(
      () => bildir('tamam', `"Çıkmadı" olarak işaretlendi; ${String(b.kayitSayisi)} kayıt Basılacak'a döndü.`),
      (h: unknown) => bildir('hata', hataIletisi(h, 'İşaretlenemedi; yeniden deneyin.')),
    );
  };
  const kapatBas = () => { setBas(null); const y = kayitSecimiYaz(adres, null); y.delete('adet'); adresYaz(y, { replace: true }); };
  // Yeniden bas önceki adetle açılır (refakat kartı hariç: kopya sayısı şablondadır); adet adreste durur, panel oradan okur.
  const yenidenBas = (s: Satir, b: Baski) => {
    const secim = turlereBol([s]);
    const y = kayitSecimiYaz(adres, secim[0] ?? null);
    const adet = b.kayitTuru === 'refakat-partisi' ? undefined : String(b.adet);
    if (adet) y.set('adet', adet);
    adresYaz(y, { replace: true });
    basAc(secim, undefined, adet);
  };
  const sutunlar: Sutun<Satir>[] = [
    { anahtar: 'durum', baslik: 'Durum', hucre: (s) => <DurumHucresi s={s} />, csv: (s) => DURUM_ADLARI[s.durum], suzgecMetni: (s) => DURUM_ADLARI[s.durum] },
    { anahtar: 'tur', baslik: 'Etiket', kartta: true, hucre: (s) => <TurAdi tur={s.tur} />, csv: (s) => (s.tur ? KAYIT_BASLIKLARI[s.tur] : 'Deneme'), suzgecMetni: (s) => (s.tur ? KAYIT_BASLIKLARI[s.tur] : 'Deneme') },
    { anahtar: 'kayit', baslik: 'Kayıt', mono: true, kes: true, kartta: true, hucre: (s) => s.kayit, suzgecsiz: true },
    { anahtar: 'ayrinti', baslik: 'Ayrıntı', hucre: (s) => s.ayrinti, kes: true, suzgecsiz: true },
    { anahtar: 'zaman', baslik: 'Zaman', kirilmaz: true, kartta: true, hucre: (s) => tesisSaati(new Date(s.zaman)), suzgecsiz: true },
    { anahtar: 'yazici', baslik: 'Yazıcı', hucre: (s) => s.yazici, bossaGizle: true },
    { anahtar: 'kisi', baslik: 'Basan', hucre: (s) => s.kisi, bossaGizle: true },
    { anahtar: 'etiket', baslik: 'Etiket', hizala: 'sag', hucre: (s) => s.etiket, suzgecsiz: true },
    ...(basar ? [{
      anahtar: 'islem', baslik: 'İşlem', csv: false as const, sabit: 'sag' as const, eylem: true, kartTamSatir: true, suzgecsiz: true,
      hucre: (s: Satir) => (
        <div className="tc-etk-dugmeler">
          {s.bekleyen && <SatirBas b={s.bekleyen} ac={() => basAc(turlereBol([s]))} />}
          {s.bekleyen && <Dugme simge="x" aria-label={`${s.kayit} basılmayacak`} disabled={atla.isPending} onClick={() => { const b = s.bekleyen; if (b) atla.mutate({ tur: b.tur, idler: [b.id] }); }}>Basılmayacak</Dugme>}
          {s.baski && (yenidenBasmaNedeni(s.baski) === null
            ? <Dugme simge="rotate" aria-label={`${s.ayrinti} yeniden bas`} onClick={() => { const b = s.baski; if (b) yenidenBas(s, b); }}>Yeniden bas</Dugme>
            : <span className="tc-etk-not">{yenidenBasmaNedeni(s.baski)}</span>)}
          {s.baski?.isaretlenebilir && (
            <Dugme simge="x" aria-label={`${s.ayrinti} Çıkmadı: ${String(s.baski.kayitSayisi)} kayıt Basılacak'a döner`} onClick={() => { const b = s.baski; if (b) cikmadiYap(b); }}>
              Çıkmadı ({String(s.baski.kayitSayisi)})
            </Dugme>
          )}
        </div>
      ),
    }] : []),
  ];
  const eylemler: TopluEylem<Satir>[] = basar ? [
    { anahtar: 'bas', baslik: 'Seçilenleri bas', simge: 'printer', ton: 'birincil', yap: (sec) => basAc(turlereBol(sec), kayitSayisi(sec)) },
    { anahtar: 'atla', baslik: 'Basılmayacak', simge: 'x', yap: (sec) => {
      for (const t of turlereBol(sec.filter((s) => s.bekleyen))) atla.mutate({ tur: t.tur as AtlaGovdesi['tur'], idler: t.idler });
    } },
  ] : [];
  const yukleniyor = bekleyen.isPending || baskilar.isPending;
  const formDugmesi = basar ? <Dugme tur="birincil" simge="plus" onClick={() => setForm('raf')}>Formdan seç</Dugme> : undefined;
  const pencereler = (<>
    {bas && <BasPenceresi secimler={bas} adet={basAdedi} kapat={kapatBas} />}
    {form && <FormdanSec ilk={form} kapat={() => { setForm(null); adresYaz(kayitSecimiYaz(adres, null), { replace: true }); }} sec={(s) => { setForm(null); basAc([s]); }} />}
  </>);
  // Okuma yetkisi olmayan (yalnız basan) liste göremez; türler ve formdan seçim kalır.
  if (!okur) return <Kart baslik="Etiketler" sag={formDugmesi}><TurListesi />{pencereler}</Kart>;
  if (bekleyen.isError || baskilar.isError) return <Kart baslik="Etiketler"><DurumKutusu durum="hata" yenile={() => { void bekleyen.refetch(); void baskilar.refetch(); }} /></Kart>;
  return (
    <Kart baslik="Etiketler" sag={formDugmesi}>
      <Tablo etiket="Etiketler" kip="kayit" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(s) => s.anahtar} yukleniyor={yukleniyor}
        bosMesaj={aranan !== '' ? 'Aramaya uyan etiket yok.' : suzgec === 'basilacak' ? 'Basılmayı bekleyen etiket yok.' : 'Kayıt yok.'}
        arac={{
          arama: { deger: arama, degistir: setArama, yerTutucu: 'Kayıt, ayrıntı ya da tür ara' },
          suzgec: { etiket: 'Durum', secili: suzgec, sec: suzgecSec, secenekler: [
            { deger: 'basilacak', baslik: `Basılacak ${String(sayi('basilacak'))}` },
            { deger: 'basildi', baslik: `Basıldı ${String(sayi('basildi'))}` },
            { deger: 'sorunlu', baslik: `Hata / çıkmadı ${String(sayi('sorunlu'))}` },
            { deger: 'tumu', baslik: `Tümü ${String(sayi('tumu'))}` },
          ] },
          csv: { ad: 'etiketler' },
        }}
        toplu={{ eylemler }} />
      {suzgec !== 'basilacak' && (
        <p className="tc-etk-not">Sonuç etiketin çıktığını göstermez; yazıcının başında bakın. {basar ? 'Çıkmadıysa "Çıkmadı" ile işaretleyin, kayıt Basılacak\'a döner.' : 'İşaretlemek ve yeniden basmak için basma yetkisi gerekir.'}</p>
      )}
      {pencereler}
    </Kart>
  );
}
