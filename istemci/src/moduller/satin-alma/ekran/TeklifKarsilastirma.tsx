import { useEffect, useReducer, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AcilirBolum, Bant, CokSatir, Dugme, FormBolumu, IsaretKutusu, Menu, Pencere, Simge, Tablo, type MenuOgesi, type Sutun } from '../../../ortak/arayuz/index.ts';
import { useTelefon } from '../../../ortak/arayuz/telefon.ts';
import { useAyrilmaUyarisi } from '../../../ortak/rota/ayrilma-uyarisi.tsx';
import { digerParcalar } from '../merkez/aile.ts';
import { evaluate, faiziEksikler, hedefKurYokNedeni, itemCost, kiyaslanamaz, kurVar, matOf, odenecekNotlari, oncekiAlislar, planCost, supName, type EvalRow, type PriceEntry } from '../merkez/calc.ts';
import { parcaAdi, parcaMetni } from '../merkez/kalem-bagi.ts';
import { bolmeKapaliNedeni, bolPenceresi, bolunemezNedeni } from '../merkez/kalem-kalem.ts';
import {
  agirlikAnahtari, agirligiYaz, ayrilamazNedeni, firmaninTumunuSec, gerekceyiYaz, gonderiliyor, gonderim, kalemiSec, karardakiOneri, onaylayaninOnerisi, onaylayaninOnerisiniGizle, onayaGonder,
  onerilen, onerileriSec, paylastirmaDenemesi, secilemezNedeni, secimDegisti, secimFormu, secimiTemizle, taslak, teklifEngeli, temizligiGeriAl, topluSec, type Atama,
} from '../merkez/karar-matrisi.ts';
import { COMMITTED } from '../merkez/constants.ts';
import { kararOzeti } from '../merkez/karar-ozeti.ts';
import { karsilik, toplamMetni } from '../merkez/karsilik.ts';
import { gerekceyiAyir, KENDI_GEREKCE_SINIRI } from '../merkez/onay-onerisi.ts';
import { settings } from '../merkez/store.ts';
import { kararAtamasi, PARCA_DURUMU_ADI, parcaDurumu, type ParcaDurumu } from '../merkez/talep-ailesi.ts';
import { teklifKilidi } from '../merkez/teklif-kilidi.ts';
import type { FirmaSatiri } from '../merkez/teklif-listesi.ts';
import { PARA_ADI } from '../merkez/teklif-matrisi.ts';
import { teklifSartlari } from '../merkez/teklif-sartlari.ts';
import { masrafUyarilari, parcadakiTeklif, sutunUyarilari, teklifSutunlari, type TeklifSutunu } from '../merkez/teklif-sutunlari.ts';
import { gecerliKosul } from '../merkez/teklif-yazimi.ts';
import { CURRENCIES, type Currency, type PurchaseRequest, type Quote, type RequestItem } from '../merkez/tipler.ts';
import type { TopluSutun } from '../merkez/toplu-teklif.ts';
import { eylemCalistir, go } from '../merkez/ui.ts';
import { fmtDate, money, numIn, todayStr } from '../merkez/util.ts';
import { merkezAbone, merkezSurumu, PRESETS } from '../merkez/views.ts';
import { useDarTablo } from './dar-ekran.ts';
import { GidenHucre, ortakKosul, ParaTutari, TeklifHucresi } from './TeklifHucresi.tsx';
import { OzetSeridi, SiparisListesi } from './KararOzeti.tsx';
import { TeklifKalemFormu } from './TeklifKalemFormu.tsx';
import { TeklifKosullari } from './TeklifKosullari.tsx';
import { TeklifTablosu, type TabloKolu } from './TeklifTablosu.tsx';
import { teklifPdfOku } from './teklif-pdf.ts';
import './teklif-karsilastirma.css';

/** alici: girer, seçer, gönderir. onaylayan: yalnız karar verir. okur: bakar. fiyatsiz: fiyat yetkisi yok, tutar görünmez. */
export type KarsilastirmaRolu = 'alici' | 'onaylayan' | 'okur' | 'fiyatsiz';
/** Onaylayanın kalem işaretleri; kısmi onay verilemiyorsa hiç geçirilmez. */
export interface OnayIsaretleri { disarida: ReadonlySet<string>; degistir: (kalemId: string) => void }
/** Onaylayan geri göndermek için teklif seçerken: yalnız satın almanınkinden farklı kalemler ve dairenin işi. */
export interface OneriKipi { atama: Atama; sec: (kalemId: string, teklifId: string) => void }
type Satir = { tur: 'firma' } | { tur: 'kalem'; it: RequestItem } | { tur: 'secilen' } | { tur: 'bugunku' } | { tur: 'gidenler' } | { tur: 'giden'; it: RequestItem; p: PurchaseRequest };
interface Giden { p: PurchaseRequest; durum: ParcaDurumu; secim: Atama; all: readonly EvalRow[] }

/** Parantezde yazan karşılığın para birimi (TRY: kendiliğinden) oturum boyunca kalır (sayfa ve talep değişse de). */
export const tabloOturumu: { hedef: Currency } = { hedef: 'TRY' };

const aralik = (l: number[]) => { const a = Math.min(...l), b = Math.max(...l); return a === b ? String(a) : `${String(a)}–${String(b)}`; };
function kosulOzeti(q: Quote): string {
  const l = Object.keys(q.prices).map((id) => gecerliKosul(q, id));
  if (!l.length) return '';
  const t = l.flatMap((k) => (k.lead === null ? [] : [k.lead])), v = aralik(l.map((k) => k.pay));
  return `${t.length ? `${aralik(t)} gün` : 'termin yok'} · ${v === '0' ? 'peşin' : `${v} g vade`}`;
}
/** Başlıkta bir kez yazan ortak koşullar. */
function ortakYazisi(q: Quote): string {
  const { lead, pay } = ortakKosul(q);
  return [lead === undefined ? '' : lead === null ? 'Termin yok' : `${String(lead)} gün teslim`, pay === undefined ? '' : pay ? `${String(pay)} gün vade` : 'peşin'].filter(Boolean).join(' · ');
}
/** Teslimat türü kalem kalem farklıysa hangi türde kaç kalem olduğu yazar. */
function teslimatTurleri(q: Quote): string {
  const m = new Map<string, number>();
  for (const id of Object.keys(q.prices)) { const t = gecerliKosul(q, id).term || 'belirtilmedi'; m.set(t, (m.get(t) ?? 0) + 1); }
  return m.size <= 1 ? [...m.keys()][0] ?? '–' : [...m].map(([t, n]) => `${String(n)} kalem: ${t}`).join('; ');
}
const alisFiyati = (e: PriceEntry) => (e.kurlu ? money(e.unitTRY) : money(e.unit, e.currency));
const BUGUNKU_ACIKLAMASI = 'Teklifin bütün kalemlerinin toplamı, nakliye ve masraf dahil; vadeli ödemenin faizi düşülmüş bugünkü karşılığı';
const BOS = <span aria-hidden="true" />;
// Kutularda zaten yazan koşullar alttaki tabloda yinelenmez.
/** Geniş ekranda tek satıra sığan gerekçenin en çok harfi. */
const TEK_SATIR = 120;
/** Uzun söz kısaltılmış gelir, basınca açılır: karar satırları ekrandan çıkmasın. */
function UzunSoz({ metin }: { metin: string }) {
  const [acik, acikYaz] = useState(false);
  if (metin.length <= TEK_SATIR) return <>{`“${metin}”`}</>;
  return <>{`“${acik ? metin : `${metin.slice(0, TEK_SATIR).trimEnd()}…`}” `}<button type="button" className="tk-bag" aria-expanded={acik} onClick={() => { acikYaz(!acik); }}>{acik ? 'Kısalt' : 'Tamamını oku'}</button></>;
}
/** 1280 genişlikte kaydırmadan görünen tedarikçi sütunu. */
const SIGAN = 4;
const KUTUDAKI_SARTLAR = ['termin', 'odeme', 'teslim-sekli', 'teslim-tarihi'];

export function TeklifKarsilastirma({ r, rol, firmalar, menuEki, ekle, onay, oneriKipi, proforma, cubuk, ayrintilar, uyarilar, tabloEki = [], girilecek = null, girilecekPdf = null }: {
  r: PurchaseRequest; rol: KarsilastirmaRolu; firmalar: readonly FirmaSatiri[];
  /** Tedarikçi menüsünün sayfaya ait işlemleri (belge, e-posta, kaldırma). */
  menuEki?: (s: TeklifSutunu) => readonly MenuOgesi[];
  ekle?: ReactNode; onay?: OnayIsaretleri | undefined; oneriKipi?: OneriKipi | undefined; proforma?: (s: TeklifSutunu) => ReactNode;
  /** Onaylayanın karar çubuğu; tablonun hemen altındadır. */
  cubuk?: ReactNode;
  /** Sayfanın altta, tabloyla aynı çerçevede duran bölümleri. */
  ayrintilar?: ReactNode;
  /** Sayfanın kararı ilgilendiren kısa uyarıları; masraf uyarısıyla aynı satırdadır. */
  uyarilar?: ReactNode;
  /** Tablonun üç nokta menüsüne sayfanın eklediği işlemler. */
  tabloEki?: readonly MenuOgesi[];
  /** Yeni eklenen sütun: teklif penceresi kendiliğinden açılır. */
  girilecek?: string | null;
  /** Teklif formu bu PDF eklenmiş olarak açılır; dosya teklifle birlikte kaydedilir. */
  girilecekPdf?: { sutun: string; pdf: { ozet: string; ad: string } } | null;
}) {
  useSyncExternalStore(merkezAbone, merkezSurumu);
  const telefon = useTelefon(), alici = rol === 'alici', fiyatGorur = rol !== 'fiyatsiz', birlesik = useDarTablo() && !telefon && fiyatGorur, set = settings(), items = r.items ?? [];
  const [, ciz] = useReducer((n: number) => n + 1, 0);
  const [form, formYaz] = useState<{ sutun: string; kalem: string } | null>(null);
  const [kosul, kosulYaz] = useState<{ sutun: string; okunan: TopluSutun | null; pdf?: { ozet: string; ad: string } } | null>(null);
  const [gorunum, gorunumYaz] = useState<'kutu' | 'tablo'>('kutu');
  const [yalniz, yalnizYaz] = useState<string | null>(null);
  const [gecmis, gecmisYaz] = useState<RequestItem | null>(null);
  const [sorulan, sorulanYaz] = useState<readonly string[] | null>(null);
  const [bolAcik, bolYaz] = useState(false), [tekAcik, tekYaz] = useState(false), [gerekceAcik, gerekceAcikYaz] = useState(false);
  const [hedefSecili, hedefYaz] = useState<Currency>(tabloOturumu.hedef);
  const tabloKolu = useRef<TabloKolu>(null), kipBasligi = useRef<HTMLHeadingElement>(null), kok = useRef<HTMLDivElement>(null), kipte = oneriKipi !== undefined;
  // Kip değişince tabloda ne yapılacağını söyleyen başlık okunur.
  useEffect(() => { if (kipte) kipBasligi.current?.focus(); }, [kipte]);
  useEffect(() => { if (girilecek !== null) kosulYaz({ sutun: girilecek, okunan: null }); }, [girilecek]);
  useEffect(() => { if (girilecekPdf !== null) kosulYaz({ sutun: girilecekPdf.sutun, okunan: null, pdf: girilecekPdf.pdf }); }, [girilecekPdf]);
  useAyrilmaUyarisi('Tedarikçi seçimi', alici && secimDegisti(r));

  const k = karsilik(r, hedefSecili, set);
  const ev = evaluate(r), sutunlar = teklifSutunlari(r, firmalar), satiri = (s: TeklifSutunu) => (s.q ? ev.all.find((x) => x.q.id === s.q!.id) : undefined);
  const karar = alici || !fiyatGorur ? null : r.award ? karardakiOneri(r) : { oneri: onerilen(r), bugunku: false };
  const oneri: Atama = !fiyatGorur ? {} : karar?.oneri ?? onerilen(r);
  const satinAlmaninki: Atama = !fiyatGorur ? {} : alici ? taslak(r).atama : kararAtamasi(r), secim: Atama = oneriKipi ? { ...satinAlmaninki, ...oneriKipi.atama } : satinAlmaninki;
  const kalkan = alici ? taslak(r).kalkan ?? [] : [], temizlenen = alici && taslak(r).temizlenen !== undefined, bekler = gonderiliyor(r);
  const g = alici ? gonderim(r) : null, seciliIdler = g?.secilen.map((it) => it.id) ?? [];
  const plan = g?.plan ?? planCost({ ...r, items: items.filter((it) => secim[it.id]) }, ev.all, secim);
  const grubu = (x: EvalRow | undefined) => (x ? plan.groups.find((y) => y.x.q.id === x.q.id) : undefined);
  const alislar = new Map(items.map((it) => [it.id, fiyatGorur ? oncekiAlislar(r, it) : []] as const));
  const gidenler: Giden[] = digerParcalar(r).map((p) => ({ p, durum: parcaDurumu(p), secim: fiyatGorur ? kararAtamasi(p) : {}, all: fiyatGorur ? evaluate(p).all : [] }));
  const ayrilmaz = ayrilamazNedeni(r), karsiOneri = alici ? onaylayaninOnerisi(r) : null;

  const karsi = Object.entries(karsiOneri?.atama ?? {}), alinacak = karsi.filter(([id, q]) => secim[id] !== q);
  const formuAc = (s: TeklifSutunu, it: RequestItem) => { formYaz({ sutun: s.anahtar, kalem: it.id }); };
  const hucre = (it: RequestItem, s: TeklifSutunu, adli = false) => {
    const q = s.q, secili = q !== null && secim[it.id] === q.id, satinAlma = q !== null && satinAlmaninki[it.id] === q.id;
    const onaylayanin = oneriKipi ? (secili && !satinAlma ? 'Sizin seçiminiz' : undefined) : q !== null && karsiOneri?.atama[it.id] === q.id ? `${karsiOneri.ad} seçti` : undefined;
    const sec = !q ? undefined : oneriKipi ? () => { oneriKipi.sec(it.id, q.id); } : alici ? () => { kalemiSec(r, it.id, q.id); } : undefined;
    return <TeklifHucresi r={r} s={s} x={satiri(s)} it={it} k={k} son={alislar.get(it.id)?.at(-1)} fiyatGorur={fiyatGorur} secili={secili} oneri={q !== null && oneri[it.id] === q.id} onaylayanin={onaylayanin} eski={oneriKipi !== undefined && satinAlma && !secili} adli={adli}
      ac={alici || (fiyatGorur && q?.prices[it.id] !== undefined) ? () => { formuAc(s, it); } : undefined} sec={sec} birakma={!oneriKipi ? undefined : satinAlma ? 'Satın almanın seçimi' : 'Satın almanın seçimine dön'} secilmez={!q ? null : oneriKipi ? teklifEngeli(r, it.id, q.id) : alici ? secilemezNedeni(r, it.id, q.id) : null} />;
  };
  const gidenHucre = (it: RequestItem, d: Giden, s: TeklifSutunu) => {
    const q = parcadakiTeklif(d.p, s);
    return <GidenHucre q={q} x={d.all.find((x) => x.q.id === q?.id)} it={it} k={k} fiyatGorur={fiyatGorur} secili={q !== null && d.secim[it.id] === q.id} kurlu={q !== null && kurVar(d.p, q)} />;
  };
  const gidenDurumu = (it: RequestItem, d: Giden) => {
    // Kararın tedarikçisi bu tabloda sütun değilse (kaldırılmış ya da yalnız o parçaya eklenmiş) adı durumun altında yazar.
    const q = d.p.quotes.find((x) => x.id === d.secim[it.id]), sutunda = q && sutunlar.some((s) => parcadakiTeklif(d.p, s)?.id === q.id);
    return <span className="tk-durum" data-durum={d.durum}><Simge ad={d.durum === 'onayda' ? 'clock' : d.durum === 'iptal' || d.durum === 'reddedildi' ? 'x' : d.durum === 'onayli' || d.durum === 'siparis' || d.durum === 'teslim' ? 'check' : 'tag'} /><span>{PARCA_DURUMU_ADI[d.durum]}{q && !sutunda && <small>{supName(q)}</small>}</span></span>;
  };
  const sonAlis = (it: RequestItem) => {
    const e = alislar.get(it.id)?.at(-1);
    if (!e) return <span className="tk-yok">alış yok</span>;
    const neden = kiyaslanamaz(it, e);
    return <button type="button" className="tk-son" title={neden === null ? 'Son satın almaları aç' : `Karşılaştırılamaz: ${neden}`} aria-label={`${it.name}: son alış ${alisFiyati(e)}${neden === null ? '' : `, karşılaştırılamaz, ${neden}`}, son satın almaları aç`} onClick={() => { gecmisYaz(it); }}>
      <b>{alisFiyati(e)}</b><small>{neden === null ? fmtDate(e.date) : 'karşılaştırılamaz'}</small></button>;
  };
  const verdigi = (s: TeklifSutunu) => items.filter((it) => s.q?.prices[it.id] !== undefined).length;
  const altYazi = (s: TeklifSutunu): string => {
    const istek = r.rfqs?.find((x) => x.supplierId === s.firmaId)?.items;
    if (!s.q) return !s.f.soruldu ? 'sorulmadı' : istek && istek.length < items.length ? `${String(istek.length)}/${String(items.length)} kalem istendi` : s.f.sonGun ? `son gün ${fmtDate(s.f.sonGun).slice(0, 5)}` : 'cevap bekleniyor';
    if (telefon && !alici && kosulOzeti(s.q)) return kosulOzeti(s.q);
    return fiyatGorur ? `${String(verdigi(s))}/${String(items.length)} kalem · ${s.q.currency === 'TRY' ? 'TL' : s.q.currency}` : 'teklif verdi';
  };
  const firmaKutusu = (s: TeklifSutunu) => {
    const uyari = sutunUyarilari(r, s, todayStr()), q = s.q, toplanan = q ? items.filter((it) => secilemezNedeni(r, it.id, q.id) === null).length : 0;
    const ogeler: MenuOgesi[] = [
      ...(alici ? [
        { anahtar: 'kosul', baslik: q ? 'Teklif koşulları' : 'Teklif gir', simge: 'edit', sec: () => { kosulYaz({ sutun: s.anahtar, okunan: null }); } },
        { anahtar: 'toplu', baslik: 'Toplu gir', simge: 'grid', pasif: telefon, pasifNedeni: 'Toplu giriş bilgisayarda açılır', sec: () => { yalnizYaz(s.anahtar); gorunumYaz('tablo'); } },
        { anahtar: 'hepsi', baslik: 'Tüm kalemlerini seç', simge: 'check', pasif: !toplanan, pasifNedeni: 'Seçilebilir fiyatı yok', sec: () => { firmaninTumunuSec(r, q!.id); } },
        { anahtar: 'pdf', baslik: 'PDF’ten oku', simge: 'file', sec: () => { teklifPdfOku(r, sutunlar, (anahtar, okunan) => { kosulYaz({ sutun: anahtar, okunan }); }); } },
      ] satisfies MenuOgesi[] : []),
      ...(alici && q ? [{ anahtar: 'kademe', baslik: 'Kademe ve alternatif', simge: 'more', sec: () => { eylemCalistir('edit-quote', { qid: q.id }); } } satisfies MenuOgesi] : []),
      ...(fiyatGorur && q ? [{ anahtar: 'hesap', baslik: 'Hesabı göster', simge: 'list', sec: () => { eylemCalistir('calc', { qid: q.id }); } } satisfies MenuOgesi] : []),
      ...(menuEki?.(s) ?? []),
    ];
    return (
      <span className="tk-firma" title={[s.ad, s.q ? kosulOzeti(s.q) : 'Teklif bekleniyor', ...uyari].filter(Boolean).join(' · ')}>
        <b>{s.kisa}</b><small>{altYazi(s)}</small>{!telefon && s.q && ortakYazisi(s.q) && <small data-tam="">{ortakYazisi(s.q)}</small>}{uyari.length > 0 && <small data-uyari="" data-tam="">{`${uyari[0]!}${uyari.length > 1 ? ` (+${String(uyari.length - 1)})` : ''}`}</small>}
        {ogeler.length > 0 && <Menu etiket={`${s.ad} işlemleri`} ogeler={ogeler} />}
      </span>
    );
  };
  // Tablo yana kayınca seçilen kutu görünmeyebilir; adı duran sütunda da yazar.
  const secilenAdi = (it: RequestItem) => sutunlar.find((s) => s.q !== null && s.q.id === secim[it.id])?.kisa ?? '';
  const kalemAdi = (it: RequestItem, p?: PurchaseRequest) => (
    <span className="tk-kalem">
      {onay && !p && <IsaretKutusu etiket="" aria-label={`${it.name}: onayla`} checked={!onay.disarida.has(it.id)} onChange={() => { onay.degistir(it.id); }} />}
      <span><b title={it.name}>{it.name}</b><small>{`${numIn(it.qty)} ${it.unit}${it.karsilik ? ` (${it.karsilik})` : ''}`}{!p && !telefon && sutunlar.length > SIGAN && secilenAdi(it) && <span className="tk-secilen-ad">{` · ${secilenAdi(it)}`}</span>}{p && <> · <button type="button" className="tk-bag" aria-label={`${p.no} talebini aç`} onClick={() => { eylemCalistir('open', { id: p.id }); }}>{p.no}</button></>}</small>{it.parca && <small title={parcaMetni(it) ?? undefined}>{parcaAdi(it.parca)}</small>}{birlesik && !p && sonAlis(it)}</span>
    </span>
  );
  const teki = (it: RequestItem) => (
    <Dugme disabled={bekler || !secim[it.id] || (ayrilmaz !== null && items.length > 1)} title={ayrilmaz !== null && items.length > 1 ? ayrilmaz : secim[it.id] ? 'Yalnız bu kalemi onaya gönder' : 'Önce tedarikçi seçin'} aria-label={`${it.name}: yalnız bunu onaya gönder`} onClick={() => { tekYaz(false); sorulanYaz([it.id]); }}>Gönder</Dugme>
  );
  const odenecekAciklamasi = (p: Parameters<typeof odenecekNotlari>[0], masrafli: boolean) => ['Ödenecek tutar, KDV hariç', ...(masrafli ? ['nakliye ve ek masraf dahil'] : []), ...odenecekNotlari(p)].join('; ');
  const nakliyesi = (x: EvalRow) => { const m = (x.c.ship + x.c.other) * x.c.rate; return m >= 0.5 ? `nakliye ve masraf ${money(m, 'TRY', 0)} dahil` : ''; };
  const secilen = (x: EvalRow | undefined) => {
    const y = grubu(x);
    return y ? <span className="tk-secilen" title={odenecekAciklamasi({ ...y, total: y.goods + y.extras }, y.extras > 0.5)}><ParaTutari tl={y.odenecek} birim={y.x.q.currency} kur={y.x.c.rate} k={k} kisa /><small>{[`${String(y.items.length)} kalem`, telefon ? '' : nakliyesi(y.x)].filter(Boolean).join(', ')}</small>{y.late ? <small data-uyari="">{`${String(y.late)} ${telefon ? 'g' : 'gün'} geç`}</small> : null}</span> : <span className="tk-yok">–</span>;
  };
  const tamami = (x: EvalRow | undefined) => (!x ? '–' : !kurVar(r, x.q) ? 'kur yok' : x.c.covered === items.length ? <span title={odenecekAciklamasi({ odenecek: x.c.totalTRY, total: x.c.pvTRY, baskasina: x.c.third * x.c.rate }, x.c.ship + x.c.other > 0)}><ParaTutari tl={x.c.totalTRY} birim={x.q.currency} kur={x.c.rate} k={k} /></span> : `${String(x.c.covered)}/${String(items.length)} kalem`);
  // Eksik teklifin toplamı ötekilerle kıyaslanmaz: kaç kaleme ait olduğu yazar, en düşük yalnız tam teklifler arasındadır.
  const tamlar = ev.all.filter((x) => x.c.covered === items.length && kurVar(r, x.q) && x.q.source !== 'siparis'), enDusuk = tamlar.length > 1 ? Math.min(...tamlar.map((x) => x.c.pvTRY)) : null;
  // Diğer teklif koşullarındaki net bugünkü maliyetin aynısıdır; tedarikçiler yan yana karşılaştırılsın diye her teklifte TL yazar.
  const bugunku = (x: EvalRow | undefined) => {
    if (!x || !x.c.covered) return <span className="tk-yok">–</span>;
    if (!kurVar(r, x.q)) return <span className="tk-yok">kur yok</span>;
    const tam = x.c.covered === items.length, en = tam && enDusuk !== null && x.c.pvTRY - enDusuk < 0.5;
    return <span className="tk-secilen" title={BUGUNKU_ACIKLAMASI}><ParaTutari tl={x.c.pvTRY} birim="TRY" kur={1} k={k} kisa /><small data-uyari={tam ? undefined : ''} data-iyi={en ? '' : undefined}>{en ? 'En düşük' : `${String(x.c.covered)}/${String(items.length)} kalem`}</small></span>;
  };
  // Telefonda kalemin teklifleri ucuzdan pahalıya dizilir.
  const ucuzdan = (it: RequestItem) => { const u = (s: TeklifSutunu) => { const x = satiri(s); return x ? itemCost(x, it) ?? Infinity : Infinity; }; return [...sutunlar].sort((a, b) => u(a) - u(b)); };
  const satirlar: Satir[] = [{ tur: 'firma' }, ...items.map((it): Satir => ({ tur: 'kalem', it })), ...(fiyatGorur ? [{ tur: 'secilen' }, { tur: 'bugunku' }] as const : []),
    ...(gidenler.length ? [{ tur: 'gidenler' } as const] : []), ...gidenler.flatMap((d) => d.p.items.map((it): Satir => ({ tur: 'giden', it, p: d.p })))];
  const gideni = (p: PurchaseRequest) => gidenler.find((d) => d.p.id === p.id)!;
  const tabloSutunlari: Sutun<Satir>[] = [
    { anahtar: 'kalem', baslik: 'Kalem', sabit: 'sol', hucre: (s) => (s.tur === 'kalem' ? kalemAdi(s.it) : s.tur === 'giden' ? kalemAdi(s.it, s.p) : s.tur === 'gidenler' ? <b>{`Ayrı giden kalemler (${String(gidenler.reduce((t, d) => t + d.p.items.length, 0))})`}</b>
      : s.tur === 'firma' ? <span className="tk-kalem-baslik"><b>Kalem</b>{birlesik && <b>Son alış</b>}</span> : s.tur === 'bugunku' ? <span className="tk-dip" title={BUGUNKU_ACIKLAMASI}><b>Net bugünkü maliyet</b><small>vadesi düşülmüş, KDV hariç</small></span> : <b>{alici ? 'Seçtikleriniz' : kipte ? 'Önerinizle' : 'Seçilenler'}</b>) },
    ...(fiyatGorur && !birlesik ? [{ anahtar: 'son', baslik: 'Son alış', hucre: (s: Satir) => (s.tur === 'kalem' ? sonAlis(s.it) : s.tur === 'firma' ? <b>Son alış</b> : BOS) }] : []),
    ...sutunlar.map((t): Sutun<Satir> => ({
      anahtar: `t-${t.anahtar}`, baslik: t.ad,
      hucre: (s) => (s.tur === 'kalem' ? hucre(s.it, t) : s.tur === 'giden' ? gidenHucre(s.it, gideni(s.p), t) : s.tur === 'gidenler' ? BOS : s.tur === 'firma' ? firmaKutusu(t) : s.tur === 'bugunku' ? bugunku(satiri(t)) : secilen(satiri(t))),
    })),
    ...(gidenler.length ? [{ anahtar: 'durum', baslik: 'Durum', hucre: (s: Satir) => (s.tur === 'giden' ? gidenDurumu(s.it, gideni(s.p)) : s.tur === 'firma' ? <b>Durum</b> : BOS) }] : []),
  ];
  const tedarikciSeridi = <div className="tk-serit">{sutunlar.map((s) => <div key={s.anahtar}>{firmaKutusu(s)}{grubu(satiri(s)) && <span className="tk-serit-secilen">Seçilen {secilen(satiri(s))}</span>}{fiyatGorur && satiri(s) && <span className="tk-serit-secilen">Net bugünkü maliyet {bugunku(satiri(s))}</span>}</div>)}</div>;
  const teklifi = (anahtar: string) => sutunlar.find((s) => s.anahtar === anahtar)?.q ?? null;
  const sartlar = teklifSartlari(r, sutunlar.map((s) => s.anahtar), fiyatGorur, todayStr(), teklifi).filter((s) => !KUTUDAKI_SARTLAR.includes(s.anahtar));
  const kosulSatirlari: { anahtar: string; ad: string; hucre: (s: TeklifSutunu) => ReactNode }[] = [
    ...(fiyatGorur ? [{ anahtar: 'tamami', ad: 'Teklifin tamamı', hucre: (s: TeklifSutunu) => tamami(satiri(s)) }] : []),
    { anahtar: 'tur', ad: 'Teslimat türü', hucre: (s) => (s.q ? teslimatTurleri(s.q) : '–') },
    ...sartlar.map((x) => ({ anahtar: x.anahtar, ad: x.ad, hucre: (s: TeklifSutunu) => { const h = x.hucreler[s.anahtar]; return h ? <span className="tk-dip" data-uyari={h.uyari ? '' : undefined}>{h.enIyi ? <b title="En iyisi">{h.metin}</b> : h.metin}{h.alt && <small>{h.alt}</small>}</span> : '–'; } })),
    ...(proforma ? [{ anahtar: 'proforma', ad: 'Proforma', hucre: proforma }] : []),
    { anahtar: 'uyari', ad: 'Uyarılar', hucre: (s) => { const l = sutunUyarilari(r, s, todayStr()); return l.length ? <span className="tk-dip">{l.map((u) => <span key={u}>{u}</span>)}</span> : '–'; } },
  ];
  const masraflar = fiyatGorur ? masrafUyarilari(r) : [], faizsiz = fiyatGorur ? faiziEksikler(r) : [];
  const gecerliTeklif = ev.elig.length, azTeklif = alici && gecerliTeklif > 0 && gecerliTeklif < set.minQuotes ? `${String(gecerliTeklif)} geçerli teklif var; en az ${String(set.minQuotes)} önerilir.` : null, bolmeKapali = bolmeKapaliNedeni(r), anahtar = agirlikAnahtari(r);
  const aciklama = !fiyatGorur ? <span className="tk-anahtar"><Simge ad="lock" /> Fiyatları satın alma fiyatı yetkisi olan görür.</span>
    : <span className="tk-anahtar"><span className="tk-ornek"><Simge ad="check" /></span>{alici ? 'Seçiminiz' : 'Satın almanın seçimi'}<span className="tk-oneri">Öneri</span>{karar?.bugunku ? <span title="Gönderildiği günün önerisi saklanmamış">Sistemin bugünkü önerisi</span> : 'Sistemin önerisi'}</span>;
  const paraOgeleri = CURRENCIES.map((c): MenuOgesi => {
    const yok = k.kuru(c) === null, ad = c === 'TRY' ? 'Otomatik (TL’de dolar, dövizde TL)' : PARA_ADI[c];
    return { anahtar: `para-${c}`, baslik: `${telefon ? '' : 'Karşılık: '}${ad}${c === hedefSecili ? ' (seçili)' : ''}`, pasif: yok, ...(yok ? { pasifNedeni: hedefKurYokNedeni(r) } : {}), sec: () => { tabloOturumu.hedef = c; hedefYaz(c); } };
  });
  const araclar = fiyatGorur && (
    <span className="tk-arac-sag">
      {alici && <Dugme simge="check" disabled={!Object.keys(oneri).some((id) => !secim[id])} title="Seçilmemiş kalemleri öneriyle doldurur" onClick={() => { onerileriSec(r, oneri); }}>Önerileri seç</Dugme>}
      {alici && seciliIdler.length > 0 && <Dugme onClick={() => { secimiTemizle(r); }}>Temizle</Dugme>}
      {temizlenen && seciliIdler.length === 0 && <Dugme simge="back" onClick={() => { temizligiGeriAl(r); }}>Seçimi geri getir</Dugme>}
      {ekle}
      {telefon && <Menu etiket="Parantezdeki karşılığın para birimi" simge="lira" metin={hedefSecili === 'TRY' ? 'Karşılık' : PARA_ADI[hedefSecili]} ogeler={paraOgeleri} />}
      <Menu etiket="Karşılaştırma işlemleri" ogeler={[
        ...tabloEki,
        ...(alici ? [...Object.entries(PRESETS).map(([ad, p]): MenuOgesi => ({ anahtar: ad, baslik: `Öneri: ${p.l}${ad === anahtar ? ' (seçili)' : ''}`, simge: 'flag', sec: () => { agirligiYaz(r, ad); } })),
          { anahtar: 'bol', baslik: 'Miktarı böl', simge: 'route', pasif: bolmeKapali !== null, ...(bolmeKapali === null ? {} : { pasifNedeni: bolmeKapali }), sec: () => { bolYaz(true); } } satisfies MenuOgesi,
          ...(telefon || items.length < 2 ? [] : [{ anahtar: 'tek', baslik: 'Tek kalem gönder', simge: 'upload', pasif: ayrilmaz !== null || !seciliIdler.length, pasifNedeni: ayrilmaz ?? 'Önce tedarikçi seçin', sec: () => { tekYaz(true); } } satisfies MenuOgesi]),
          { anahtar: 'paylastir', baslik: 'Paylaştırmayı dene', simge: 'grid', sec: () => { paylastirmaDenemesi(r); } } satisfies MenuOgesi] : []),
        { anahtar: 'form', baslik: 'Onay formu', simge: 'file', sec: () => { secimFormu(r); } },
        { anahtar: 'csv', baslik: 'Dışa aktar (CSV)', simge: 'download', sec: () => { eylemCalistir('csv'); } },
        ...(telefon ? [] : paraOgeleri),
      ]} />
    </span>
  );
  const s0 = sorulan ? gonderim(r, sorulan) : null, gerekceli = (x: NonNullable<typeof g>) => !x.gerekceIster || x.gerekce.trim() !== '';
  // Ayırmanın cevabı gelene kadar pencere durur: ikinci dokunuş alttaki kutuya geçmesin, reddedilirse kişi yeniden gönderebilsin.
  const gonder = () => {
    onayaGonder(r, sorulan!, (kalanId) => { sorulanYaz(null); if (kalanId) go('request', kalanId); });
    if (!gonderiliyor(r)) sorulanYaz(null);
  };
  const gerekceYaz = (metin: string) => { gerekceyiYaz(r, metin); ciz(); };
  const acikSutun = form && sutunlar.find((s) => s.anahtar === form.sutun), acikKalem = form && items.find((x) => x.id === form.kalem), kosulSutunu = kosul && sutunlar.find((s) => s.anahtar === kosul.sutun);
  const tablo = gorunum === 'tablo' && !telefon;
  // Seçim yokken şeritte boş kutu yerine sistemin önerisiyle ne çıkacağı yazar.
  const gorunen: Atama = onay ? Object.fromEntries(Object.entries(secim).filter(([id]) => !onay.disarida.has(id))) : secim, secimYok = !Object.keys(secim).length;
  const ozet = fiyatGorur ? kararOzeti(r, secimYok ? oneri : gorunen) : null;
  // Talep bu sırada onaylanır ya da iptal edilirse açık giriş kapanmaz: yazılan ekranda kalır, kaydetme durur ve nedeni yazar (5270).
  const kilidi = (q: Quote | null) => teklifKilidi(r, q?.id ?? null) ?? (alici ? null : 'Teklif yalnız okunur.');
  const gerekce = !alici && fiyatGorur ? r.award?.reason ?? '' : '';
  // Geniş ekranda uzun gerekçe tek satırda durur, basınca açılır: karar satırları ekrandan çıkmasın.
  const uzunGerekce = !telefon && gerekce.length > TEK_SATIR;
  const gerekcesi = gerekce !== '' && <p className="tk-not tk-gerekce" data-kisa={uzunGerekce && !gerekceAcik ? '' : undefined}><span><b>{gerekceyiAyir(gerekce).onaylayanlar.length === 0 ? 'Satın almanın gerekçesi:' : 'Gerekçe:'}</b> {gerekce}</span>
    {uzunGerekce && <button type="button" className="tk-bag" aria-expanded={gerekceAcik} onClick={() => { gerekceAcikYaz(!gerekceAcik); }}>{gerekceAcik ? 'Kısalt' : 'Tamamını oku'}</button>}</p>;
  return (
    <div className="tk" ref={kok} tabIndex={-1} data-rol={rol} data-gorunum={gorunum} data-birlesik={birlesik ? '' : undefined} data-oneriyor={kipte ? '' : undefined}>
      {karsiOneri && <div className="tk-donus"><Bant ton="uyari" baslik={!karsi.length ? `${karsiOneri.ad} gerekçesiyle geri gönderdi` : alinacak.length ? `${karsiOneri.ad} ${String(karsi.length)} kalemde başka teklif seçti` : `${karsiOneri.ad} önerisi seçildi`}
        eylem={<>{alinacak.length > 0 && <Dugme tur="birincil" simge="check" onClick={() => { topluSec(r, karsiOneri.atama); }}>Seçimlerini al</Dugme>}<Dugme onClick={() => { kok.current?.focus({ preventScroll: true }); onaylayaninOnerisiniGizle(karsiOneri.id); }}>Kapat</Dugme></>}>
        <UzunSoz metin={karsiOneri.gerekce} />{' '}{[alinacak.length ? `Sizin seçiminiz değişmedi; tek tek almak için “${karsiOneri.ad} seçti” yazan teklifin dairesine basın.` : '', karsiOneri.dusen.length ? `İşaretlenemeyen öneri: ${karsiOneri.dusen.join('; ')}.` : ''].filter(Boolean).join(' ')}</Bant></div>}
      {telefon && azTeklif !== null && <p className="tk-not tk-az" role="note"><Simge ad="alert" boyut="k" />{azTeklif}</p>}
      {telefon && gerekcesi}
      {telefon && masraflar.map((m) => <Bant key={m} ton="uyari">{m}</Bant>)}
      {faizsiz.length > 0 && <p className="tk-not" role="note">{`${faizsiz.join(', ')} faizi Finans’ta girilmemiş; bu yüzden vade hiçbir teklifte hesaba katılmadı.`}</p>}
      {!telefon && ozet && (ozet.kalem > 0 || !secimYok) && <OzetSeridi o={ozet} toplamKalem={items.length} k={k} oneriyle={secimYok} />}
      <div className="tk-kap">
      <div className="tk-arac">
        {kipte ? <h3 ref={kipBasligi} tabIndex={-1}>Önerdiğiniz tekliflerin dairesine basın</h3> : !alici && !telefon && <h3>Teklifler</h3>}
        {alici && !telefon && <span className="tk-gorunum" role="group" aria-label="Görünüm">
          <button type="button" aria-pressed={!tablo} onClick={() => { if (tablo) tabloKolu.current?.cik(); }}><Simge ad="list" boyut="k" />Karşılaştır</button>
          <button type="button" aria-pressed={tablo} onClick={() => { gorunumYaz('tablo'); }}><Simge ad="grid" boyut="k" />Toplu giriş</button></span>}
        {tablo ? <span className="tk-anahtar">Hücreye basıp yazın; Excel’den kopyalanan blok seçili hücreden başlayarak yapışır.</span> : aciklama}
        {!telefon && !tablo && azTeklif !== null && <p className="tk-not tk-az" role="note"><Simge ad="alert" boyut="k" />{azTeklif}</p>}
        {!telefon && gerekcesi}
        {!tablo && (araclar || (ekle && <span className="tk-arac-sag">{ekle}</span>))}
      </div>
      {!telefon && (uyarilar || masraflar.length > 0) && <div className="tk-uyarilar">{uyarilar}{masraflar.map((m) => <p key={m} className="tk-not" role="note"><Simge ad="alert" boyut="k" />{m}</p>)}</div>}
      {tablo ? <TeklifTablosu kol={tabloKolu} r={r} kilit={alici ? null : sutunlar.map((s) => teklifKilidi(r, s.q?.id ?? null)).find((x) => x !== null) ?? 'Teklif yalnız okunur.'} sutunlar={sutunlar} yalniz={yalniz} yalnizYaz={yalnizYaz} kosulAc={(a) => { kosulYaz({ sutun: a, okunan: null }); }} kapat={() => { gorunumYaz('kutu'); }} />
        : telefon ? (
          <ul className="tk-kartlar">
            {items.map((it) => <li key={it.id}><div className="tk-kart-ust">{kalemAdi(it)}{fiyatGorur && <span className="tk-kart-son"><small>Son alış</small>{sonAlis(it)}</span>}{alici && teki(it)}</div><div className="tk-kart-tek">{ucuzdan(it).map((s) => <div key={s.anahtar}>{hucre(it, s, true)}</div>)}</div></li>)}
            {gidenler.flatMap((d) => d.p.items.map((it) => { const q = d.p.quotes.find((x) => x.id === d.secim[it.id]); return <li key={`${d.p.id}-${it.id}`} data-giden=""><div className="tk-kart-ust">{kalemAdi(it, d.p)}{gidenDurumu(it, d)}</div>{q && <small>{supName(q)}</small>}</li>; }))}
          </ul>
        ) : <Tablo kip="kaydir" sabitSira etiket="Teklif karşılaştırma" sutunlar={tabloSutunlari} satirlar={satirlar} satirAnahtari={(s) => (s.tur === 'kalem' ? s.it.id : s.tur === 'giden' ? `${s.p.id}-${s.it.id}` : s.tur)} satirTuru={(s) => `tk-${s.tur}`} />}
      {telefon && <AcilirBolum baslik="Tedarikçiler" sayi={sutunlar.length} simge="truck" ilkAcik={sutunlar.every((s) => s.q === null)}>{tedarikciSeridi}</AcilirBolum>}
      {g && !tablo && (
        <section className="tk-cubuk" aria-label="Seçim ve onay">
          <div><b title={seciliIdler.length ? odenecekAciklamasi(g.plan, g.plan.extras > 0.5) : undefined}>{seciliIdler.length ? <>{`${String(seciliIdler.length)}/${String(items.length)} kalem · `}<span className="tk-bolunmez">{toplamMetni(g.odenecek, k)}</span></> : 'Kalemlere tedarikçi seçin'}</b>
            <small>{!seciliIdler.length ? telefon ? '' : 'Teklifin solundaki daireye basın; öneri kendiliğinden seçilmez.' : [plan.groups.length > 1 ? `${String(plan.groups.length)} tedarikçi, ${String(plan.groups.length)} ayrı sipariş` : '1 sipariş', g.onaylayan ? `${g.onaylayan} onaylar` : '', ...(telefon ? ['KDV hariç', ...odenecekNotlari(g.plan)] : [])].filter(Boolean).join(' · ')}</small>
            {g.neden !== null && seciliIdler.length > 0 && <small data-uyari="" role="status">{g.neden}</small>}
            {g.alinan && <small>Onaylayanın gerekçesi onun adıyla yazılır.</small>}
            {g.gerekceIster && <small>Öneri, vadesi de sayılan peşin değere göre karşılaştırılır.</small>}
            {kalkan.map((k) => <small key={k} data-uyari="" role="status">{k}</small>)}</div>
          {g.gerekceIster && <div className="tk-not-kutusu" data-genis=""><CokSatir etiket="Gerekçe (zorunlu: peşin değeri öneriden yüksek)" rows={1} maxLength={g.alinan ? KENDI_GEREKCE_SINIRI : 2000} value={g.gerekce} onChange={(e) => { gerekceYaz(e.target.value); }} /></div>}
          <Dugme tur="birincil" simge="upload" disabled={g.neden !== null || !gerekceli(g)} title={g.neden ?? undefined} onClick={() => { sorulanYaz(seciliIdler); }}>
            {items.length === 1 ? 'Onaya gönder' : seciliIdler.length === items.length ? telefon ? 'Hepsini gönder' : 'Hepsini onaya gönder' : !seciliIdler.length ? 'Onaya gönder' : telefon ? `Onaya gönder (${String(seciliIdler.length)})` : `${String(seciliIdler.length)} kalemi onaya gönder`}</Dugme>
        </section>
      )}
      {cubuk}
      </div>
      <section className="tk-ayrinti" aria-label="Ayrıntılar">
      {ozet && !secimYok && !(telefon && alici) && !COMMITTED.includes(r.status) && <SiparisListesi l={ozet.siparisler} baslik={alici ? 'Seçiminizden çıkacak siparişler' : kipte ? 'Önerinizden çıkacak siparişler' : 'Onaydan sonra verilecek siparişler'} k={k} acik={!alici} />}
      <AcilirBolum baslik="Diğer teklif koşulları" sayi={kosulSatirlari.length} simge="list">
        <Tablo kip="kaydir" sabitSira etiket="Diğer teklif koşulları" satirlar={kosulSatirlari} satirAnahtari={(s) => s.anahtar}
          sutunlar={[{ anahtar: 'ad', baslik: 'Koşul', sabit: 'sol', hucre: (s) => s.ad }, ...sutunlar.map((t) => ({ anahtar: t.anahtar, baslik: t.ad, hucre: (s: (typeof kosulSatirlari)[number]) => s.hucre(t) }))]} />
      </AcilirBolum>
      {ayrintilar}
      </section>
      {fiyatGorur && acikSutun && acikKalem && <TeklifKalemFormu key={`${acikSutun.anahtar}|${acikKalem.id}`} r={r} sutun={acikSutun} sutunlar={sutunlar} kalem={acikKalem} secili={acikSutun.q !== null && secim[acikKalem.id] === acikSutun.q.id}
        kilit={kilidi(acikSutun.q)} secimiYaz={(talep, teklifId) => { const neden = secilemezNedeni(talep, acikKalem.id, teklifId); if (neden === null) topluSec(talep, { [acikKalem.id]: teklifId }); return neden; }} git={(kalem) => { formYaz({ sutun: acikSutun.anahtar, kalem }); }} kapat={() => { formYaz(null); }} />}
      {fiyatGorur && kosul && kosulSutunu && <TeklifKosullari key={`${kosul.sutun}|${(kosul.pdf ?? kosul.okunan?.pdf)?.ozet ?? ''}`} r={r} sutun={kosulSutunu} okunan={kosul.okunan} pdf={kosul.pdf} kilit={kilidi(kosulSutunu.q)} kapat={() => { kosulYaz(null); }} />}
      <Pencere acik={gecmis !== null} kapat={() => { gecmisYaz(null); }} baslik={`Son satın almalar: ${gecmis?.name ?? ''}`} alt={<>{gecmis && matOf(gecmis) && <Dugme simge="box" onClick={() => { go('material', matOf(gecmis)); }}>Malzeme sayfasını aç</Dugme>}<Dugme tur="birincil" onClick={() => { gecmisYaz(null); }}>Kapat</Dugme></>}>
        {gecmis && <Tablo etiket="Son satın almalar" sabitSira satirlar={[...(alislar.get(gecmis.id) ?? [])].reverse()} satirAnahtari={(e) => `${e.reqId}-${e.supplierId}-${String(e.cAt)}`} sutunlar={[
          { anahtar: 't', baslik: 'Tarih', kirilmaz: true, hucre: (e) => fmtDate(e.date) }, { anahtar: 'f', baslik: 'Tedarikçi', hucre: (e) => e.supplier },
          { anahtar: 'm', baslik: 'Miktar', hizala: 'sag', hucre: (e) => `${numIn(e.qty)} ${e.birim}` }, { anahtar: 'b', baslik: 'Birim fiyat', hizala: 'sag', kirilmaz: true, hucre: alisFiyati }, { anahtar: 'n', baslik: 'Talep', hucre: (e) => e.no }]} />}
      </Pencere>
      <Pencere acik={bolAcik} kapat={() => { bolYaz(false); }} baslik="Hangi kalemin miktarı bölünsün?" yaziSorusu={false} alt={<Dugme onClick={() => { bolYaz(false); }}>Vazgeç</Dugme>}>
        <ul className="tk-liste">{items.map((it) => { const neden = bolunemezNedeni(it) ?? (ev.elig.filter((x) => itemCost(x, it) !== null).length < 2 ? 'En az iki geçerli teklif gerekir.' : null); return <li key={it.id}><span><b>{it.name}</b> <small>{neden ?? `${numIn(it.qty)} ${it.unit}`}</small></span><Dugme disabled={neden !== null} aria-label={`${it.name}: miktarı böl`} onClick={() => { bolYaz(false); bolPenceresi(r, it); }}>Böl</Dugme></li>; })}</ul>
      </Pencere>
      <Pencere acik={tekAcik} kapat={() => { tekYaz(false); }} baslik="Hangi kalem onaya gitsin?" yaziSorusu={false} alt={<Dugme onClick={() => { tekYaz(false); }}>Vazgeç</Dugme>}>
        <ul className="tk-liste">{items.map((it) => { const q = r.quotes.find((x) => x.id === secim[it.id]); return <li key={it.id}><span><b>{it.name}</b> <small>{q ? supName(q) : 'tedarikçi seçilmedi'}</small></span>{teki(it)}</li>; })}</ul>
        <p className="tk-not">Ötekilerin seçimi yerinde kalır.</p>
      </Pencere>
      <Pencere acik={s0 !== null} kapat={() => { sorulanYaz(null); }} baslik="Onaya gönder" yaziSorusu={false} alt={<><Dugme disabled={bekler} onClick={() => { sorulanYaz(null); }}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="upload" yukleniyor={bekler} disabled={s0 === null || s0.neden !== null || !gerekceli(s0)} onClick={gonder}>Onaya gönder</Dugme></>}>
        {s0 && <FormBolumu baslik={`${String(s0.secilen.length)} kalem, ${toplamMetni(s0.odenecek, k)}`} aciklama={['Ödenecek tutar, KDV hariç', ...odenecekNotlari(s0.plan)].join('; ')}>
          <ul className="tk-liste">{s0.plan.groups.map((x) => <li key={x.x.q.id}><b>{supName(x.x.q)}</b><span>{`${String(x.items.length)} kalem · `}<ParaTutari tl={x.odenecek} birim={x.x.q.currency} kur={x.x.c.rate} k={k} /></span></li>)}</ul>
          {s0.neden !== null && !bekler && <Bant ton="uyari">{s0.neden}</Bant>}
          {s0.onaylayan && <p className="tk-not">{`${s0.onaylayan} onaylar.`}{s0.plan.groups.length > 1 ? ' Onaydan sonra her tedarikçiye ayrı sipariş verilir.' : ''}</p>}
          {s0.kalan.length > 0 && (s0.neden === null || bekler) && <Bant ton="bilgi">{`Kalan ${String(s0.kalan.length)} kalem aynı numaranın ekiyle burada kalır, sonra gönderirsiniz.`}</Bant>}
          {s0.gerekceIster && <CokSatir etiket="Gerekçe (peşin değeri öneriden yüksek)" required rows={2} maxLength={s0.alinan ? KENDI_GEREKCE_SINIRI : 2000} value={s0.gerekce} onChange={(e) => { gerekceYaz(e.target.value); }} />}
        </FormBolumu>}
      </Pencere>
    </div>
  );
}
