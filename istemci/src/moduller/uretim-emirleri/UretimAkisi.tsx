import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import type { ElleDuzeltmeBilgisi } from '#paylasilan/sozlesme/elle-hareket.ts';
import type { UretimAkisiCevabi, UretimAkisiCsvCevabi, UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import {
  SORUNLU_SONUCLAR, URETIM_AKISI_ASAMA_ADLARI, URETIM_AKISI_ASAMALARI, URETIM_AKISI_KAYNAK_ADLARI, URETIM_AKISI_KAYNAKLARI, URETIM_AKISI_SAHIP_ADLARI, URETIM_AKISI_SUZULEN_SUTUNLAR,
  type UretimAkisiAraligi, type UretimAkisiSuzulenSutun, type UretimAkisiAsamasi, type UretimAkisiKaynagi, type UretimAkisiSahibi,
} from '#paylasilan/sozlesme/uretim-akisi-sabitleri.ts';
import {
  Bant, DurumKutusu, Dugme, Girdi, IsaretKutusu, Pencere, Rozet, Secim, Simge, Tablo, tabloCsvSatirlari, Yenile, useBildirim, useHucreDuzeni, useTelefon,
  type DuzenSutunu, type Sutun, type TabloGrubu,
} from '../../ortak/arayuz/index.ts';
import { useCihazTercihi } from '../../ortak/veri/cihaz-tercihi.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { csvIndir } from '../../ortak/veri/csv.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { bugun } from './adim-tablosu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { akisZamanMetni, zamanMetni } from './gorunum.ts';
import { emreGoreSirala, grupToplami, grupYolu } from './uretim-akisi-grup.ts';
import { BASTAN_BITISE, SONUC, girenMetni, yerYazisi } from './uretim-akisi-metin.ts';
import { UretimAkisiYerHucresi, type YerYetkisi } from './UretimAkisiYerHucresi.tsx';
import { UretimAkisiKayitDuzelt } from './UretimAkisiKayitDuzelt.tsx';
import { StokDuzeltMenusu } from './UretimAkisiStokDuzelt.tsx';
import { UretimEkle, useElleSecenekleri } from './UretimEkle.tsx';
import { useGenisKap } from './genis-kap.ts';
import { KayitRefakati } from './KayitRefakati.tsx';
import { RefakatEmirSecimi } from './RefakatEmirSecimi.tsx';
import { duzeltmeAdayi, duzeltmeGovdesi, duzeltmeHatalari, elleKomutGonder, hatadanSonraKimlik, type GirisTaslagi } from './uretim-akisi-giris.ts';
import './uretim-akisi.css';

// 4218 dilim 1 (karar madde 1 A): üretimin bütün girişleri ve reddedilen komutları tek listede. Liste sunucuda süzülür ve
// sayfalanır; satıra basınca sağda ayrıntı açılır.
// 4248 E2: aynı tablonun iki görünümü, "Saat sırası" ve "Emre göre" (emir > operasyon > kayıt, toplamlı); seçim tarayıcıda kalır.
// 5425: "Üretim ekle" form olarak açılır (UretimEkle.tsx). Tabloda yalnız Düzelt'in taslağı yazılır; telefonda taslak varken yalnız taslak kartları görünür.
// 5425: üçüncü görünüm Refakat: tek emrin kayıtları operasyon operasyon (KayitRefakati.tsx). Emrin sayfasında aynı liste o emre süzülü gelir.
// 4248 D6: Nereden/Nereye hücresinden yer seçilir, satırda onaylanır, sonra Geri al.

const YOK = '—';
const IZGARA = 'uretim-kayitlari';
const EMIR_IZGARASI = 'emrin-kayitlari';

// Düzeltme taslağı: asıl satır olduğu gibi gösterilir, yalnız türünün adedi ve neden yazılır.
// kimlik: tekrar korumalı komutun istek kimliği; taslak değişince yenilenir (kart 4269).
interface Taslak {
  anahtar: string; sayimId: number; emirId: number; tur: 'saglam' | 'hurda'; etkin: number; asil: UretimAkisiSatiri;
  adet: string; aciklama: string; sunucu: string | null; kimlik: string;
}
const TASLAK_ONEKI = 'duzelt-';

const KAYNAK_SIMGESI: Readonly<Record<UretimAkisiKaynagi, 'laptop' | 'edit' | 'cpu'>> = { terminal: 'laptop', elle: 'edit', smartes: 'cpu' };
const KAYNAK: Readonly<Record<UretimAkisiKaynagi, { ad: string; simge: 'laptop' | 'edit' | 'cpu' }>> = Object.fromEntries(
  URETIM_AKISI_KAYNAKLARI.map((k) => [k, { ad: URETIM_AKISI_KAYNAK_ADLARI[k], simge: KAYNAK_SIMGESI[k] }]),
) as Record<UretimAkisiKaynagi, { ad: string; simge: 'laptop' | 'edit' | 'cpu' }>;
const SAHIP: Readonly<Record<UretimAkisiSahibi, string>> = URETIM_AKISI_SAHIP_ADLARI;
const ARALIKLAR: readonly { deger: UretimAkisiAraligi; baslik: string }[] = [
  { deger: '24s', baslik: 'Son 24 saat' }, { deger: '7g', baslik: 'Son 7 gün' }, { deger: '30g', baslik: 'Son 30 gün' },
  { deger: 'tumu', baslik: 'Tümü' }, { deger: 'ozel', baslik: 'Tarih aralığı' },
];

// Düzeltme taslağında yazılan hücreler; Neden sütununda düzeltmenin nedeni yazılır.
const NEDEN_SUTUNU: DuzenSutunu = { anahtar: 'aciklama', baslik: 'Düzeltme nedeni' };
const DUZEN_SUTUNLARI: readonly DuzenSutunu[] = [{ anahtar: 'saglam', baslik: 'Sağlam', tur: 'sayi' }, { anahtar: 'hurda', baslik: 'Hurda', tur: 'sayi' }, NEDEN_SUTUNU];

const SUZULEN: ReadonlySet<string> = new Set(URETIM_AKISI_SUZULEN_SUTUNLAR);
const ARAMA_BEKLEME_MS = 300;

const sorunlu = (s: UretimAkisiSatiri): boolean => SORUNLU_SONUCLAR.includes(s.sonuc);
const sureMetni = (dk: number | null): string | null => (dk === null ? null : dk < 60 ? `${dk} dk` : `${Math.floor(dk / 60)} sa ${String(dk % 60).padStart(2, '0')} dk`);
const sonucMetni = (s: UretimAkisiSatiri): string => (s.sahip === null ? SONUC[s.sonuc].ad : `${SONUC[s.sonuc].ad} · sahip ${SAHIP[s.sahip]}`);
const adimMetni = (s: UretimAkisiSatiri): string | null => (s.adim === null ? null : `OP ${s.adim.opNo} ${s.adim.ad}`);
const ya = (d: string | number | null | undefined): ReactNode => (d === null || d === undefined || d === '' ? YOK : d);
// 4401: nötrlenen üretim satırı eski adedini üstü çizili gösterir (adım sayacından düştü; kayıt durur).
const adetHucresi = (s: UretimAkisiSatiri, d: number | null): ReactNode =>
  (s.asama === 'uretim' && s.sonuc === 'geri_alindi' && d !== null ? <s aria-label={`${String(d)}, nötrlendi`}>{d}</s> : ya(d));
const cikanMetni = (s: UretimAkisiSatiri): string | null => (s.cikan === null ? null : `${String(s.cikan)} ad`);

function SonucRozeti({ s }: { s: UretimAkisiSatiri }) {
  return <Rozet ton={SONUC[s.sonuc].ton}>{sonucMetni(s)}</Rozet>;
}
function ZamanHucresi({ s }: { s: UretimAkisiSatiri }) {
  const metin = akisZamanMetni(s) ?? YOK;
  const saat = / (\d{2}:\d{2})$/.exec(metin)?.[1];
  return saat === undefined ? <>{metin}</> : <span className="tc-ua-zaman">{metin.slice(0, -saat.length)}<span>{saat}</span></span>;
}
// Taşınan ya da harcanan malzeme hareketin altında yazar: stok satırında yalnız "Taşıma" neyin taşındığını söylemez.
function HareketHucresi({ s }: { s: UretimAkisiSatiri }) {
  const malzeme = girenMetni(s);
  if (malzeme === null && s.sonuc === 'yazildi') return <>{s.islem}</>;
  return <span className="tc-ua-hareket">{s.islem}{malzeme !== null && <small>{malzeme}</small>}{s.sonuc !== 'yazildi' && <Rozet ton={SONUC[s.sonuc].ton}>{SONUC[s.sonuc].ad}</Rozet>}</span>;
}
// Bitirme satırının süresi takvim süresidir (duruş ve gece içinde); operasyonun net süresi sanılmasın diye hücrede yazar.
function SureHucresi({ s }: { s: UretimAkisiSatiri }) {
  const metin = sureMetni(s.sureDk);
  if (metin === null) return <>{YOK}</>;
  return s.sureTuru !== 'calisma' ? <>{metin}</> : <span className="tc-ua-sure">{metin}<small>{BASTAN_BITISE}</small></span>;
}
function KaynakHucresi({ k }: { k: UretimAkisiKaynagi | null }) {
  if (k === null) return <>{YOK}</>;
  return <span className="tc-ua-kaynak"><Simge ad={KAYNAK[k].simge} boyut="k" />{KAYNAK[k].ad}</span>;
}

const emrinKayitlari = (id: number): string => `/uretim-emirleri/${String(id)}?sekme=kayitlar`;
// Bölünme ve katılma satırı öteki emre bağlantı verir.
const nedenMetni = (s: UretimAkisiSatiri): string | null => [s.bagliEmir?.no, s.neden].filter((x) => x != null && x !== '').join(' · ') || null;
function NedenHucresi({ s }: { s: UretimAkisiSatiri }) {
  if (s.bagliEmir === undefined) return <>{ya(s.neden)}</>;
  return <><Link to={emrinKayitlari(s.bagliEmir.id)} className="tc-emir-kod tc-ua-baglanti" onClick={(o) => { o.stopPropagation(); }}>{s.bagliEmir.no}</Link>{s.neden !== null && ` · ${s.neden}`}</>;
}
const yerAdi = (s: UretimAkisiSatiri): string | null => s.makine?.ad ?? s.istasyon?.ad ?? null;
const SUTUNLAR: readonly Sutun<UretimAkisiSatiri>[] = [
  { anahtar: 'zaman', baslik: 'Zaman', mono: true, kirilmaz: true, csv: akisZamanMetni, hucre: (s) => <ZamanHucresi s={s} /> },
  { anahtar: 'emir', kartta: true, baslik: 'Emir', mono: true, kirilmaz: true, csv: (s) => s.emir?.no ?? null,
    hucre: (s) => (s.emir === null ? (s.emirsiz === true ? <Rozet ton="pasif" gorunum="cizgi">Emirsiz</Rozet> : YOK) : <Link to={emrinKayitlari(s.emir.id)} className="tc-emir-kod" onClick={(o) => { o.stopPropagation(); }}>{s.emir.no}{s.parca !== null && <small className="tc-ua-parca">{s.parca.ad}</small>}</Link>) },
  { anahtar: 'adim', kartta: true, baslik: 'Operasyon', bossaGizle: true, csv: adimMetni, hucre: (s) => (s.adim === null ? null : <span className="tc-ua-op">OP {s.adim.opNo} <small>{s.adim.ad}</small></span>) },
  { anahtar: 'islem', kartta: true, baslik: 'Hareket', csv: (s) => s.islem, hucre: (s) => <HareketHucresi s={s} /> },
  { anahtar: 'saglam', kartta: true, baslik: 'Sağlam', hizala: 'sag', mono: true, kirilmaz: true, csv: (s) => s.saglam, hucre: (s) => adetHucresi(s, s.saglam) },
  { anahtar: 'hurda', kartta: true, baslik: 'Hurda', hizala: 'sag', mono: true, kirilmaz: true, csv: (s) => s.hurda, hucre: (s) => adetHucresi(s, s.hurda) },
  { anahtar: 'sure', kartta: true, baslik: 'Süre', mono: true, kirilmaz: true, csv: (s) => s.sureDk, hucre: (s) => <SureHucresi s={s} /> },
  { anahtar: 'makine', kartta: true, baslik: 'Makine / istasyon', csv: yerAdi, hucre: (s) => ya(yerAdi(s)) },
  { anahtar: 'ureten', kartta: true, baslik: 'Kim', csv: (s) => s.ureten?.ad ?? null, hucre: (s) => ya(s.ureten?.ad) },
  { anahtar: 'neden', kartta: true, kartTamSatir: true, baslik: 'Neden / ayrıntı', csv: nedenMetni, hucre: (s) => <NedenHucresi s={s} /> },
  { anahtar: 'durum', kartRozet: true, baslik: 'Sonuç', csv: sonucMetni, hucre: (s) => <SonucRozeti s={s} /> },
  { anahtar: 'asama', baslik: 'Aşama', ilkGizli: true, csv: (s) => URETIM_AKISI_ASAMA_ADLARI[s.asama], hucre: (s) => URETIM_AKISI_ASAMA_ADLARI[s.asama] },
  { anahtar: 'parca', baslik: 'Parça', ilkGizli: true, csv: (s) => (s.parca === null ? null : `${s.parca.no} ${s.parca.ad}`), hucre: (s) => (s.parca === null ? null : `${s.parca.no} ${s.parca.ad}`) },
  { anahtar: 'istasyon', baslik: 'İstasyon', ilkGizli: true, csv: (s) => s.istasyon?.ad ?? null, hucre: (s) => s.istasyon?.ad ?? null },
  { anahtar: 'baslangic', baslik: 'Başlangıç', mono: true, kirilmaz: true, ilkGizli: true, csv: (s) => zamanMetni(s.baslangic), hucre: (s) => zamanMetni(s.baslangic) },
  { anahtar: 'bitis', baslik: 'Bitiş', mono: true, kirilmaz: true, ilkGizli: true, csv: (s) => zamanMetni(s.bitis), hucre: (s) => zamanMetni(s.bitis) },
  { anahtar: 'giren', baslik: 'Giren', ilkGizli: true, csv: girenMetni, hucre: girenMetni },
  { anahtar: 'cikan', baslik: 'Çıkan', hizala: 'sag', mono: true, kirilmaz: true, ilkGizli: true, csv: (s) => s.cikan, hucre: cikanMetni },
  { anahtar: 'kaynak', baslik: 'Kaynak', ilkGizli: true, csv: (s) => (s.kaynak === null ? null : KAYNAK[s.kaynak].ad), hucre: (s) => <KaynakHucresi k={s.kaynak} /> },
];

function Ayrinti({ s, emirde }: { s: UretimAkisiSatiri; emirde: boolean }) {
  const satirlar: readonly (readonly [string, ReactNode])[] = [
    ['Sonuç', <SonucRozeti key="s" s={s} />],
    ['Zaman', akisZamanMetni(s)],
    ['Aşama', URETIM_AKISI_ASAMA_ADLARI[s.asama]],
    ['Emir', s.emir?.no ?? YOK],
    ['Parça', s.parca === null ? YOK : `${s.parca.no} ${s.parca.ad}`],
    ['Operasyon', ya(adimMetni(s))],
    ['Giren', ya(girenMetni(s))],
    ['Nereden', ya(yerYazisi(s.nereden))],
    ['Çıkan', ya(cikanMetni(s))],
    ['Nereye', ya(yerYazisi(s.nereye))],
    ['Makine', ya(s.makine?.ad)],
    ['İstasyon', ya(s.istasyon?.ad)],
    ['Kim', ya(s.ureten?.ad)],
    ['Başlangıç', ya(zamanMetni(s.baslangic))],
    ['Bitiş', ya(zamanMetni(s.bitis))],
    ['Süre', <SureHucresi key="u" s={s} />],
    ['Refakat kartı', ya(s.kart?.no)],
    ['Sağlam', ya(s.saglam)],
    ['Hurda', ya(s.hurda)],
    ['Kaynak', <KaynakHucresi key="k" k={s.kaynak} />],
    ['Neden / ayrıntı', <NedenHucresi key="neden" s={s} />],
  ];
  return (
    <>
      <dl className="tc-emir-liste">
        {satirlar.map(([b, d]) => <div key={b} className="tc-ua-satir"><dt>{b}</dt><dd>{d}</dd></div>)}
      </dl>
      {s.emir !== null && !emirde && <Link className="tc-dugme" to={emrinKayitlari(s.emir.id)}><Simge ad="next" />Emri aç</Link>}
    </>
  );
}

// Zaman aralığı adrestedir (yoksa Tümü): emre girip geri dönen, bağlantıyı paylaşan aynı aralığı görür.
const aralikOku = (d: string | null): UretimAkisiAraligi => ARALIKLAR.find((a) => a.deger === d)?.deger ?? 'tumu';
const gunOku = (d: string | null): string => (d !== null && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '');

const emirOku = (d: string | null): number | null => (d !== null && /^[1-9]\d{0,9}$/.test(d) ? Number(d) : null);

// emir: emrin sayfasındaki sekme (yalnız o emrin kayıtları); verilmezse bütün emirler. Refakat görünümü ve emri adrestedir.
export function UretimAkisi({ ara, emir }: { ara: string; emir?: { id: number; no: string } }) {
  const [adres, adresYaz] = useSearchParams();
  const [emreGoreTercihi, setEmreGore] = useCihazTercihi('uretim-akisi-emre-gore');
  const emreGore = emir === undefined && emreGoreTercihi;
  const refakat = adres.get('gorunum') === 'refakat';
  const emirId = emir?.id ?? emirOku(adres.get('emir'));
  // Tabloya geçilince adres temizlenir; sayfa açıkken Refakat'a dönen son seçtiği emri bulur.
  const sonEmir = useRef(emirId);
  const refakatYaz = (id: number | null) => {
    sonEmir.current = id;
    adresYaz((o) => { const y = new URLSearchParams(o); y.set('gorunum', 'refakat'); if (emir === undefined && id !== null) y.set('emir', String(id)); return y; }, { replace: true });
  };
  const tabloAc = (e: boolean) => {
    if (emir === undefined) setEmreGore(e);
    if (refakat) adresYaz((o) => { const y = new URLSearchParams(o); y.delete('gorunum'); y.delete('emir'); return y; }, { replace: true });
  };
  // Refakat tabloyu kapatır; yazılmamış düzeltme varken geçilmez.
  const gorunumler = (taslakVar: boolean) => (
    <div className="tc-tablo-cipler tc-ua-gorunum" role="group" aria-label="Görünüm">
      {emir !== undefined ? <Dugme aria-pressed={!refakat} simge="grid" onClick={() => { tabloAc(false); }}>Tablo</Dugme> : (
        <>
          <Dugme aria-pressed={!refakat && !emreGore} simge="clock" onClick={() => { tabloAc(false); }}>Saat sırası</Dugme>
          <Dugme aria-pressed={!refakat && emreGore} simge="layers" onClick={() => { tabloAc(true); }}>Emre göre</Dugme>
        </>
      )}
      <Dugme aria-pressed={refakat} simge="route" disabled={taslakVar} title={taslakVar ? 'Önce düzeltmeyi kaydedin ya da vazgeçin' : undefined} onClick={() => { refakatYaz(emirId ?? sonEmir.current); }}>Refakat</Dugme>
    </div>
  );
  if (!refakat) return <KayitTablosu ara={ara} emir={emir} emreGore={emreGore} gorunumler={gorunumler} />;
  return (
    <>
      <div className="tc-kr-ust">
        {emir === undefined && <div className="tc-kr-emir"><RefakatEmirSecimi emirId={emirId} sec={refakatYaz} /></div>}
        {gorunumler(false)}
      </div>
      {emirId === null ? <Bant ton="bilgi">Refakat görünümü tek emrindir; emri seçin.</Bant> : <KayitRefakati key={emirId} emirId={emirId} />}
    </>
  );
}

function KayitTablosu({ ara, emir, emreGore, gorunumler }: {
  ara: string; emir: { id: number; no: string } | undefined; emreGore: boolean; gorunumler: (taslakVar: boolean) => ReactNode;
}) {
  const [adres, adresYaz] = useSearchParams();
  const aralik = aralikOku(adres.get('aralik'));
  // 4276-3: tablo içi arama ve sütun süzgeçleri sunucuda; yazarken her harfte istek gitmesin diye kısa beklemeyle gönderilir.
  // Sayfanın üst aramasından gelen metin tablo aramasına yazılır.
  const [arama, setArama] = useState(ara);
  useEffect(() => { setArama(ara); }, [ara]);
  const [sutunSuzgeci, setSutunSuzgeci] = useState<Readonly<Record<string, string>>>({});
  const [giden, setGiden] = useState<{ ara: string; sutun: Readonly<Record<string, string>> }>({ ara, sutun: {} });
  useEffect(() => {
    const z = setTimeout(() => { setGiden({ ara: arama.trim(), sutun: sutunSuzgeci }); setSayfa(1); }, ARAMA_BEKLEME_MS);
    return () => { clearTimeout(z); };
  }, [arama, sutunSuzgeci]);
  // 4276: tarih aralığı tesis günüyle, iki uç dahil; seçilince bugün..bugün başlar.
  const gunler = { bas: gunOku(adres.get('bas')), bit: gunOku(adres.get('bit')) };
  const aralikYaz = (a: UretimAkisiAraligi, g: { bas: string; bit: string } = { bas: bugun(), bit: bugun() }) => {
    setSayfa(1);
    adresYaz((o) => {
      const y = new URLSearchParams(o);
      for (const k of ['aralik', 'bas', 'bit']) y.delete(k);
      if (a !== 'tumu') y.set('aralik', a);
      if (a === 'ozel') { y.set('bas', g.bas); y.set('bit', g.bit); }
      return y;
    }, { replace: true });
  };
  const gunHatasi = aralik !== 'ozel' ? null : gunler.bas === '' || gunler.bit === '' ? 'İki tarihi de seçin' : gunler.bit < gunler.bas ? 'Bitiş başlangıçtan önce olamaz' : null;
  const [asama, setAsama] = useState<UretimAkisiAsamasi | ''>('');
  const [kaynak, setKaynak] = useState<UretimAkisiKaynagi | ''>('');
  const [yalnizSorunlu, setYalnizSorunlu] = useState(false);
  const [sayfa, setSayfa] = useState(1);
  const [secili, setSecili] = useState<UretimAkisiSatiri | null>(null);
  // Açık "Üretim ekle" formunun ilk değerleri (Emre göre'deki "+" emri ve operasyonu seçili açar).
  const [ekle, setEkle] = useState<Partial<GirisTaslagi> | null>(null);
  const yetki = useYetki();
  const girebilir = yetki.var('uretim-emirleri.uretim-ekle');
  const sayimDuzeltebilir = yetki.var('uretim-emirleri.sayim-duzelt');
  const yerYetkisi: YerYetkisi = {
    istek: yetki.var('stok.istek'), fason: yetki.var('uretim-emirleri.fason'), geriAl: yetki.var('stok.geri-al'), istekIptal: yetki.var('stok.transfer'),
  };
  const telefon = useTelefon();
  const [suzgecAcik, setSuzgecAcik] = useState(false);
  const [kap, genisKap] = useGenisKap();
  const bildirim = useBildirim();
  const istemci = useQueryClient();
  const [taslaklar, setTaslaklar] = useState<readonly Taslak[]>([]);
  const [acilacak, setAcilacak] = useState<{ anahtar: string; sutun: string } | null>(null);
  const [kaydediliyor, setKaydediliyor] = useState(false);
  const q = new URLSearchParams({ sayfa: String(sayfa), aralik, sorunlu: yalnizSorunlu ? '1' : '0' });
  if (emir !== undefined) q.set('emirId', String(emir.id));
  if (asama !== '') q.set('asama', asama);
  if (kaynak !== '') q.set('kaynak', kaynak);
  if (giden.ara !== '') q.set('ara', giden.ara);
  for (const k of URETIM_AKISI_SUZULEN_SUTUNLAR) {
    const d = (giden.sutun[k] ?? '').trim();
    if (d !== '') q.set(`s_${k satisfies UretimAkisiSuzulenSutun}`, d);
  }
  if (aralik === 'ozel') { q.set('bas', gunler.bas); q.set('bit', gunler.bit); }
  const sorgu = useQuery({
    queryKey: anahtarlar.uretimAkisi(q.toString()),
    queryFn: () => api.get<UretimAkisiCevabi>(`/akis/uretim-akisi?${q.toString()}`),
    placeholderData: (onceki) => onceki,
    enabled: gunHatasi === null,
  });
  const ilkSayfa = <T,>(yaz: (d: T) => void) => (d: T) => { yaz(d); setSayfa(1); };
  const veri = sorgu.data;
  const toplam = veri === undefined ? 0 : URETIM_AKISI_ASAMALARI.reduce((t, a) => t + veri.asamalar[a].toplam, 0);
  const sorunluToplam = veri === undefined ? 0 : URETIM_AKISI_ASAMALARI.reduce((t, a) => t + veri.asamalar[a].sorunlu, 0);

  // Emre göre'de başlıktaki "+" yalnız girilebilir emirde ve operasyonda çıkar (4394).
  const secenek = useElleSecenekleri(girebilir && (emreGore || emir !== undefined)).data;
  const girilebilirEmir = (id: number) => secenek?.emirler.find((e) => e.id === id);

  const taslakBul = (id: string) => taslaklar.find((t) => t.anahtar === id);
  const taslakSatiri = (t: Taslak): UretimAkisiSatiri => ({ ...t.asil, id: t.anahtar, islem: 'Düzeltme', sonuc: 'bekliyor' });
  const hatalar = (t: Taslak) => duzeltmeHatalari(t.adet, t.aciklama, t.etkin);
  const duzen = useHucreDuzeni<UretimAkisiSatiri>({
    satirlar: taslaklar.map(taslakSatiri), sutunlar: DUZEN_SUTUNLARI, satirAnahtari: (r) => r.id, yazabilir: !kaydediliyor, etiket: () => 'Düzeltme',
    kapali: (r, a) => a !== taslakBul(r.id)?.tur && a !== 'aciklama',
    oku: (r, a) => { const t = taslakBul(r.id); return t === undefined ? '' : a === 'aciklama' ? t.aciklama : t.adet; },
    yaz: (k, a, v) => { setTaslaklar((l) => l.map((t) => (t.anahtar === k ? { ...t, [a === 'aciklama' ? 'aciklama' : 'adet']: v, sunucu: null, kimlik: yeniIstekKimligi() } : t))); },
  });
  useEffect(() => {
    if (acilacak === null) return;
    duzen.ac(acilacak.anahtar, acilacak.sutun);
    setAcilacak(null);
  });
  const duzeltmeAc = async (s: UretimAkisiSatiri) => {
    const aday = duzeltmeAdayi(s, sayimDuzeltebilir);
    if (aday === null) return;
    try {
      const b = await api.get<ElleDuzeltmeBilgisi>(`/adimli-emirler/elle-duzeltme/${String(aday.sayimId)}`);
      if (b.engel !== null) { bildirim.bildir('hata', b.engel); return; }
      const anahtar = `${TASLAK_ONEKI}${String(b.sayimId)}`;
      if (taslaklar.some((t) => t.anahtar === anahtar)) { setAcilacak({ anahtar, sutun: b.tur }); return; }
      const yeni: Taslak = {
        anahtar, sayimId: b.sayimId, emirId: b.emirId, tur: b.tur, etkin: b.adet, asil: { ...s, [b.tur]: b.adet },
        adet: String(b.adet), aciklama: '', sunucu: null, kimlik: yeniIstekKimligi(),
      };
      setTaslaklar((l) => [yeni, ...l]);
      setAcilacak({ anahtar, sutun: b.tur });
    } catch (h) {
      bildirim.bildir('hata', hataIletisi(h, 'Kayıt düzeltmeye açılamadı.'));
    }
  };
  const vazgec = () => { duzen.kapat(); setTaslaklar([]); };
  const hataSayisi = taslaklar.reduce((n, t) => n + Object.keys(hatalar(t)).length, 0);
  // Taslaklar sırayla gönderilir; reddedilen taslak sunucunun iletisiyle kalır, yazılanlar listeden çıkar.
  const kaydet = async () => {
    if (hataSayisi > 0) { bildirim.bildir('hata', `${String(hataSayisi)} hücre eksik; işaretli hücreleri doldurun.`); return; }
    duzen.kapat();
    setKaydediliyor(true);
    let yazilan = 0;
    try {
      for (const t of taslaklar) {
        const govde = duzeltmeGovdesi(t.sayimId, t.adet, t.aciklama, t.etkin);
        if (govde === null) continue;
        try {
          const c = await elleKomutGonder({ tur: 'duzeltme', emirId: t.emirId, govde }, t.kimlik);
          yazilan += 1;
          setTaslaklar((l) => l.filter((x) => x.anahtar !== t.anahtar));
          if (c.uyari !== null) bildirim.bildir('bilgi', c.uyari);
        } catch (h) {
          const ileti = hataIletisi(h, 'Düzeltme yazılamadı.');
          setTaslaklar((l) => l.map((x) => (x.anahtar === t.anahtar ? { ...x, sunucu: ileti, kimlik: hatadanSonraKimlik(h, x.kimlik) } : x)));
          bildirim.bildir('hata', ileti);
          break;
        }
      }
    } finally {
      setKaydediliyor(false);
      if (yazilan > 0) {
        bildirim.bildir('tamam', `${String(yazilan)} düzeltme yazıldı.`);
        await istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      }
    }
  };
  const taslakVar = taslaklar.length > 0;
  const girisKipi = telefon && taslakVar;

  // Aşama çipleri: satırı olan aşamalar ve seçili aşama; sorunlu sayısı varsa çip onu gösterir.
  const cipler = veri && (
    <div className="tc-tablo-cipler tc-emir-durum-cipleri tc-ua-cipler" role="group" aria-label="Aşamaya göre süz">
      <Dugme aria-pressed={asama === ''} onClick={() => { ilkSayfa(setAsama)(''); }}>Tüm aşamalar {toplam}</Dugme>
      {URETIM_AKISI_ASAMALARI.filter((a) => veri.asamalar[a].toplam > 0 || a === asama).map((a) => {
        const { toplam: n, sorunlu: h } = veri.asamalar[a];
        return (
          <Dugme key={a} aria-pressed={asama === a} simge={h > 0 ? 'alert' : undefined} data-sorunlu={h > 0 ? '' : undefined}
            aria-label={h > 0 ? `${URETIM_AKISI_ASAMA_ADLARI[a]} ${n}, ${h} sorunlu` : undefined}
            onClick={() => { ilkSayfa(setAsama)(a); }}>
            {URETIM_AKISI_ASAMA_ADLARI[a]} {h > 0 ? `${h} / ${n}` : n}
          </Dugme>
        );
      })}
    </div>
  );
  const satirlar = veri === undefined ? [] : emreGore ? emreGoreSirala(veri.satirlar) : veri.satirlar;
  // Düzeltme taslağı asıl satırın yerinde durur (satırda yerinde düzeltme, kart 4248 madde 1).
  const duzeltmeTaslagi = (id: string) => taslaklar.find((t) => t.asil.id === id);
  const gosterilen = girisKipi ? taslaklar.map(taslakSatiri) : satirlar.map((k) => { const t = duzeltmeTaslagi(k.id); return t === undefined ? k : taslakSatiri(t); });
  // Toplamlar listelenen satırlardandır (süzgeç ve sayfa); başlıktaki kayıt sayısı ortak sayının yerine kendi rozetindedir.
  const grup: TabloGrubu<UretimAkisiSatiri> | undefined = !emreGore || girisKipi ? undefined : {
    yol: grupYolu,
    // 4394: "+" yalnız girilebilir emirde (form emri seçili açar) ve girilebilir operasyonda (emir ve operasyon seçili): bitmiş işe form açılmasın.
    on: (yol, l) => {
      const ilk = l[0];
      const e = !girebilir || ilk?.emir == null ? undefined : girilebilirEmir(ilk.emir.id);
      if (e === undefined) return null;
      const dugme = (ad: string, d: Partial<GirisTaslagi>) => <Dugme simge="plus" aria-label={`${ad} üretim ekle`} onClick={(o) => { o.stopPropagation(); setEkle(d); }} />;
      if (yol.length === 1) return dugme(yol[0]!, { emir: String(e.id) });
      const adim = e.adimlar.find((a) => a.id === ilk!.adim?.id);
      return yol.length !== 2 || adim === undefined ? null : dugme(`${yol[0]!} ${yol[1]!}`, { emir: String(e.id), adim: String(adim.id) });
    },
    baslik: (yol) => {
      const t = grupToplami(satirlar, yol);
      const kayit = <Rozet ton="pasif">{t.kayit} kayıt</Rozet>;
      if (yol.length === 1) {
        const parca = satirlar.find((s) => s.emir?.no === yol[0] && s.parca !== null)?.parca;
        return (
          <span className="tc-ua-grup">
            <strong>{yol[0]}</strong>{parca ? <span>{parca.ad}</span> : null}
            <span className="tc-ua-grup-toplam" title={t.biten === null ? 'Biten: listede son operasyonun sağlam kaydı yok' : 'Biten: listede son operasyonun sağlamı'}>
              Biten {t.biten ?? YOK} · Hurda {t.hurda}
            </span>
            {kayit}
          </span>
        );
      }
      return <span className="tc-ua-grup">{yol[1]}<span className="tc-ua-grup-toplam">Sağlam {t.saglam} · Hurda {t.hurda}</span>{kayit}</span>;
    },
  };
  const durdur = (o: { stopPropagation: () => void }) => { o.stopPropagation(); };
  // Düzeltilebilen sayım satırında Düzelt ve yanındaki menü (4401: Kaydı düzelt, Nötrle) geniş ekranda satırın sağındaki sabit sütundadır,
  // dar kapta Zaman'ın yanında sabittir; satıra tık (ayrıntı) onlara geçmez. Telefon kartında altta, yazılıdır.
  const duzeltDugmesi = (r: UretimAkisiSatiri): ReactNode => {
    const aday = taslakBul(r.id) === undefined ? duzeltmeAdayi(r, sayimDuzeltebilir) : null;
    if (aday === null) return null;
    return (
      <span className="tc-ua-duzelt-eylem" onClick={durdur} onKeyDown={durdur}>
        <Dugme simge="edit" aria-label={`Düzelt: ${zamanMetni(r.zaman) ?? ''} ${aday.tur === 'saglam' ? 'Sağlam' : 'Hurda'}`} title="Düzelt" disabled={kaydediliyor}
          onClick={(o) => { o.stopPropagation(); void duzeltmeAc(r); }}>{telefon ? 'Düzelt' : null}</Dugme>
        <UretimAkisiKayitDuzelt satir={r} sayimId={aday.sayimId} tur={aday.tur} />
      </span>
    );
  };
  // 4500: Malzeme/Stok satırının düzeltmesi Nereye'nin yanındaki Düzelt menüsündedir (karar a, A pencere).
  const yerHucresi = (yon: 'nereden' | 'nereye') => (r: UretimAkisiSatiri): ReactNode => {
    if (taslakBul(r.id) !== undefined) return yerYazisi(r[yon]);
    const d = r.stokDuzelt;
    if (d !== undefined && yon === 'nereye') {
      return <span className="tc-ua-stok-yer"><span>{ya(yerYazisi(r.nereye))}</span><StokDuzeltMenusu satir={r} d={d} /></span>;
    }
    return <UretimAkisiYerHucresi satir={r} yon={yon} yetki={yerYetkisi} />;
  };
  const yerSutunlari: readonly Sutun<UretimAkisiSatiri>[] = [
    { anahtar: 'nereden', kartta: true, baslik: 'Nereden', csv: (r) => yerYazisi(r.nereden), hucre: yerHucresi('nereden') },
    { anahtar: 'nereye', kartta: true, baslik: 'Nereye', csv: (r) => yerYazisi(r.nereye), hucre: yerHucresi('nereye') },
    { anahtar: 'kart', kartta: true, baslik: 'Refakat kartı', mono: true, kirilmaz: true, bossaGizle: true, csv: (r) => r.kart?.no ?? null, hucre: (r) => r.kart?.no ?? null },
  ];
  // Dar kapta (tablet, 1024'te açık menü) sağdaki sabit sütun Sağlam'ın üstünü örter; orada İşlem sona değil Zaman'ın yanına gelir. 'sol' kişinin kayıtlı
  // sütun sırasından da önce gelir. Düzeltme sırasında hiçbiri sabit durmaz: yazılan hücrenin üstünü örterdi.
  const dar = !telefon && !genisKap;
  const islemSutunu: Sutun<UretimAkisiSatiri> = { anahtar: 'eylem', baslik: 'İşlem', ...(taslakVar ? {} : { sabit: dar ? 'sol' : 'sag' }), eylem: true, csv: false, suzgecsiz: true, hucre: duzeltDugmesi };
  // 4276-3: başlık menüsündeki süzgeç yalnız sunucunun süzdüğü sütunlarda çıkar.
  const [zamanSutunu, ...otekiSutunlar] = SUTUNLAR.filter((x) => emir === undefined || (x.anahtar !== 'emir' && x.anahtar !== 'parca'))
    .flatMap((x) => (x.anahtar === 'neden' ? [...yerSutunlari, x] : [x])).map((x) => (SUZULEN.has(x.anahtar) ? x : { ...x, suzgecsiz: true }));
  const tabanSutunlari: readonly Sutun<UretimAkisiSatiri>[] = !girebilir ? [zamanSutunu!, ...otekiSutunlar]
    : dar ? [{ ...zamanSutunu!, ...(taslakVar ? {} : { sabit: 'sol' }) }, islemSutunu, ...otekiSutunlar]
      : [zamanSutunu!, ...otekiSutunlar, islemSutunu];
  const duzenliHucre = (t: Taslak, r: UretimAkisiSatiri, d: DuzenSutunu, hata: string | undefined): ReactNode => {
    const hucre = duzen.hucre(r, d, { hata });
    return (
      <span className="tc-ua-hucre" onClick={durdur} onKeyDown={durdur}>
        {d === NEDEN_SUTUNU ? hucre : <span className="tc-ua-duzelt"><span className="tc-ua-eski" aria-label={`eski ${String(t.etkin)}`}>{t.etkin} →</span>{hucre}</span>}
      </span>
    );
  };
  const taslakHucresi = (x: Sutun<UretimAkisiSatiri>, t: Taslak, r: UretimAkisiSatiri): ReactNode => {
    switch (x.anahtar) {
      // Düzeltilen kaydın kimliği taslakta kalır: zamanı ve düzeltmeden önceki adet (Arayüz bakışı).
      case 'zaman': return (
        <span className="tc-ua-duzelt-kimlik">
          <Rozet ton="bilgi">Düzelt</Rozet>
          <small>{zamanMetni(t.asil.zaman)}</small>
          <small>eski {t.tur === 'saglam' ? 'sağlam' : 'hurda'} {t.etkin}</small>
        </span>
      );
      case 'islem': return r.islem;
      case 'durum': return t.sunucu === null ? <Rozet ton="pasif">Taslak</Rozet> : <span className="tc-ua-taslak-ret"><Rozet ton="hata">Yazılmadı</Rozet><small>{t.sunucu}</small></span>;
      case 'neden': return duzenliHucre(t, r, NEDEN_SUTUNU, hatalar(t).aciklama);
      default: return x.anahtar === t.tur ? duzenliHucre(t, r, DUZEN_SUTUNLARI.find((d) => d.anahtar === t.tur)!, hatalar(t).adet) : x.hucre(r);
    }
  };
  // Düzeltme sırasında Neden ve Sonuç adetlerin yanına gelir: yazılacak iki hücre ve sunucunun cevabı yana kaydırmadan görünür.
  const yanaGelen = (x: Sutun<UretimAkisiSatiri>) => x.anahtar === 'neden' || x.anahtar === 'durum';
  const sutunlar: readonly Sutun<UretimAkisiSatiri>[] = !taslakVar ? tabanSutunlari
    : tabanSutunlari.filter((x) => !yanaGelen(x)).flatMap((x) => (x.anahtar === 'hurda' ? [x, ...tabanSutunlari.filter(yanaGelen)] : [x])).map((x): Sutun<UretimAkisiSatiri> => ({
      ...x, hucre: (r) => { const t = taslakBul(r.id); return t === undefined ? x.hucre(r) : taslakHucresi(x, t, r); },
    }));
  // Emrin sayfasında form o emirle açılır; girişe kapalı emirde (bitmiş, bekletilmiş) düğme yoktur.
  const girisDugmeleri = !girebilir ? null : !taslakVar
    ? (emir !== undefined && girilebilirEmir(emir.id) === undefined ? null
      : <Dugme tur="birincil" simge="plus" onClick={() => { setEkle(emir === undefined ? {} : { emir: String(emir.id) }); }}>Üretim ekle</Dugme>)
    : (
      <div className="tc-ua-taslak">
        <small role="status">{taslaklar.length} taslak{hataSayisi > 0 ? ` · ${String(hataSayisi)} eksik` : ''}</small>
        <Dugme simge="x" disabled={kaydediliyor} onClick={vazgec}>Vazgeç</Dugme>
        <span className="tc-ua-kir" aria-hidden="true" />
        <Dugme tur="birincil" simge="check" disabled={kaydediliyor} onClick={() => { void kaydet(); }}>Kaydet ({taslaklar.length})</Dugme>
      </div>
    );
  // 4276-3: CSV ekrandaki süzgeçle bütün eşleşen satırları sunucudan alır (yalnız bu sayfa değil); çok kayıtta sunucu "daraltın" der.
  const [csvAliniyor, setCsvAliniyor] = useState(false);
  const csvIndirTumu = async () => {
    setCsvAliniyor(true);
    try {
      const c = await api.get<UretimAkisiCsvCevabi>(`/akis/uretim-akisi/csv?${q.toString()}`);
      const { basliklar, satirlar: veri } = tabloCsvSatirlari(tabanSutunlari, emreGore ? emreGoreSirala(c.satirlar) : c.satirlar);
      csvIndir('uretim-akisi', basliklar, veri);
    } catch (h) {
      bildirim.bildir('hata', hataIletisi(h, 'CSV alınamadı.'));
    } finally {
      setCsvAliniyor(false);
    }
  };
  const csvDugmesi = girisKipi ? null : (
    <Dugme simge="download" disabled={csvAliniyor || (veri?.toplam ?? 0) === 0} onClick={() => { void csvIndirTumu(); }}>
      {csvAliniyor ? 'CSV hazırlanıyor' : 'CSV'}
    </Dugme>
  );
  const suzgecAlanlari = (
    <>
      <Secim etiket="Zaman" value={aralik} secenekler={ARALIKLAR} onChange={(o) => { aralikYaz(o.target.value as UretimAkisiAraligi); }} />
      {aralik === 'ozel' && (
        <>
          <Girdi etiket="Başlangıç" type="date" value={gunler.bas} max={gunler.bit || undefined}
            onChange={(o) => { aralikYaz('ozel', { ...gunler, bas: o.target.value }); }} />
          <Girdi etiket="Bitiş" type="date" value={gunler.bit} min={gunler.bas || undefined} hata={gunHatasi ?? undefined}
            onChange={(o) => { aralikYaz('ozel', { ...gunler, bit: o.target.value }); }} />
        </>
      )}
      <Secim etiket="Kaynak" value={kaynak} bosSecenek="Tümü" secenekler={(Object.keys(KAYNAK) as UretimAkisiKaynagi[]).map((k) => ({ deger: k, baslik: KAYNAK[k].ad }))}
        onChange={(o) => { ilkSayfa(setKaynak)(o.target.value as UretimAkisiKaynagi | ''); }} />
      <IsaretKutusu etiket={`Yalnız sorunlu${veri ? ` (${sorunluToplam})` : ''}`} checked={yalnizSorunlu} onChange={(o) => { ilkSayfa(setYalnizSorunlu)(o.target.checked); }} />
    </>
  );
  // Telefonda süzgeçler listenin üstünde yer tutmaz: düğmeyle açılan penceredir, seçili olanların sayısı düğmede yazar.
  const suzgecSayisi = [aralik !== 'tumu', kaynak !== '', yalnizSorunlu].filter(Boolean).length;
  const suzgecler = (
    <div ref={kap} className="tc-ua-suzgec">
      {telefon ? <Dugme simge="suzgec" aria-haspopup="dialog" onClick={() => { setSuzgecAcik(true); }}>{suzgecSayisi > 0 ? `Zaman ve kaynak (${String(suzgecSayisi)})` : 'Zaman ve kaynak'}</Dugme> : suzgecAlanlari}
      {gorunumler(taslakVar)}
    </div>
  );

  const izgara = emir === undefined ? IZGARA : EMIR_IZGARASI;

  return (
    <>
      {/* Ters aralıkta sorgu gitmez: "Yükleniyor" yazısı görünmez ama yeri kalır (süzgeçler kaymaz). */}
      {/* 4394: telefonda giriş kipinde yalnız taslak kartları; süzgeçler listeyle birlikte gizlenir, ilk kart yukarı gelir. */}
      {!girisKipi && <div className={gunHatasi === null ? 'tc-ua-yenile' : 'tc-ua-yenile tc-ua-gizli'}><Yenile sorgu={sorgu} ad="Üretim kayıtları" /></div>}
      {!girisKipi && suzgecler}
      {sorgu.isPending && <DurumKutusu durum="yukleniyor" />}
      {sorgu.isError && !veri && <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Kayıtlar alınamadı.')} yenile={() => { void sorgu.refetch(); }} />}
      {veri && (
        <>
          {veri.toplamSinirli === true && (
            <p className="tc-ua-not" role="status">
              {`En az ${(veri.toplam ?? 0).toLocaleString('tr-TR')} kayıt var; sayım burada durdu, en yeniler listeleniyor. Aralığı ya da süzgeci daraltın.`}
            </p>
          )}
          {emreGore && <p className="tc-ua-not">Toplamlar listelenen kayıtlardan; süzgeç ve sayfa değişince değişir.</p>}
          <div className="tc-ua-liste">
            <Tablo etiket="Üretim kayıtları" kip="kayit" sutunlar={sutunlar} satirlar={gosterilen} satirAnahtari={(s) => s.id} grup={grup}
              serit={(s) => (taslakBul(s.id) ? (taslakBul(s.id)?.sunucu ? 'hata' : 'bilgi') : sorunlu(s) ? 'hata' : s.sonuc === 'bekliyor' || s.sonuc === 'engel_asildi' ? 'uyari' : null)}
              izgara={{ anahtar: izgara, suzgec: girisKipi ? undefined : { degerler: sutunSuzgeci, degistir: (k, d) => { setSutunSuzgeci((o) => ({ ...o, [k]: d })); } } }} arac={{
                sol: girisKipi ? null : cipler, sag: <>{csvDugmesi}{girisDugmeleri}</>, gorunum: { anahtar: izgara },
                arama: girisKipi ? undefined : { deger: arama, degistir: setArama, etiket: 'Kayıtlarda ara', yerTutucu: emir === undefined ? 'Emir, parça, kişi, makine, istasyon' : 'Kişi, makine, istasyon' },
              }}
              satirSec={(s) => { if (taslakBul(s.id) === undefined) setSecili(s); }} bosMesaj={yalnizSorunlu ? 'Bu aralıkta sorunlu kayıt yok' : 'Bu aralıkta kayıt yok'} mesgul={sorgu.isPlaceholderData}
              sayfalama={girisKipi ? undefined : { sayfa: veri.sayfa, sayfaBoyu: veri.sayfaBoyu, toplam: veri.toplam ?? 0, degistir: setSayfa, etiket: 'Kayıt sayfaları' }} />
          </div>
        </>
      )}
      <Pencere acik={telefon && suzgecAcik} kapat={() => { setSuzgecAcik(false); }} baslik="Zaman ve kaynak" tur="yan" alt={<Dugme tur="birincil" onClick={() => { setSuzgecAcik(false); }}>Sonuçları göster</Dugme>}>
        <div className="tc-ua-suzgec tc-ua-suzgec-pencere">{suzgecAlanlari}</div>
      </Pencere>
      <Pencere acik={secili !== null} kapat={() => { setSecili(null); }} baslik={secili === null ? 'Kayıt' : `${secili.islem}${secili.emir ? ` · ${secili.emir.no}` : ''}`} tur="yan">
        {secili !== null && <Ayrinti s={secili} emirde={emir !== undefined} />}
      </Pencere>
      {ekle !== null && <UretimEkle on={ekle} kapat={() => { setEkle(null); }} />}
    </>
  );
}
