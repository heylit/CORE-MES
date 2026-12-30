import type { ReactNode } from 'react';
import { Simge } from '../../../ortak/arayuz/index.ts';
import { secilemezAlternatif } from '../merkez/alternatif.ts';
import { basamakFiyati, itemLineCost, kiyaslanamaz, kurVar, odenecekTutar, vadeDusulmus, type EvalRow, type PriceEntry } from '../merkez/calc.ts';
import { birimTL, fiyatSapmasi, kalemGecikmesi, type TeklifSutunu } from '../merkez/teklif-sutunlari.ts';
import { gecerliKosul, istenmedi } from '../merkez/teklif-yazimi.ts';
import { karsiTutar, kisaPara, type Karsilik } from '../merkez/karsilik.ts';
import type { Currency, PurchaseRequest, Quote, RequestItem } from '../merkez/tipler.ts';
import { money, numIn } from '../merkez/util.ts';

export const yuzdeMetni = (n: number) => `${n > 0 ? '+' : '−'}%${Math.min(Math.abs(n), 999).toLocaleString('tr-TR', { maximumFractionDigits: 0 })}`;
/** Para tutarı kendi parasında, yanında parantezle öteki paradaki karşılığı. */
export function ParaTutari({ tl, birim, kur, k, kisa = false }: { tl: number; birim: Currency; kur: number; k: Karsilik; kisa?: boolean }) {
  const o = karsiTutar(tl, birim, k);
  return <span className="tk-para"><b>{kisa ? kisaPara(tl / kur, birim) : money(tl / kur, birim)}</b>{o && <>{' '}<span className="tk-karsi" title={o.not}>{`(${o.metin})`}</span></>}</span>;
}

/** Esas sayı ödenecek tutardır; öneri vadeyi de saydığından vade düşülmüş karşılığı ipucunda yazar. */
function Toplam({ x, it, k }: { x: EvalRow; it: RequestItem; k: Karsilik }) {
  const o = odenecekTutar(x, it) ?? 0, v = vadeDusulmus(o, itemLineCost(x, it) ?? o);
  return <span className="tk-toplam" title={`Toplam ${money(o / x.c.rate, x.q.currency)}: ödenecek tutar, KDV hariç${v ? `; ${v}` : ''}`}><small>Toplam</small><ParaTutari tl={o} birim={x.q.currency} kur={x.c.rate} k={k} kisa /></span>;
}
/** Teklifin kalemlerinin çoğunda geçerli teslim ve vade; başlıkta bir kez yazar, kutuda yalnız ayrılan kalem kendi koşulunu yazar. */
export function ortakKosul(q: Quote): { lead: number | null | undefined; pay: number | undefined } {
  const l = Object.keys(q.prices).map((id) => gecerliKosul(q, id));
  const cogu = <T,>(d: T[]): T | undefined => { const say = (x: T) => d.filter((y) => y === x).length, en = d.reduce<T | undefined>((a, x) => (a === undefined || say(x) > say(a) ? x : a), undefined); return en !== undefined && say(en) * 2 > d.length ? en : undefined; };
  return { lead: cogu(l.map((x) => x.lead)), pay: cogu(l.map((x) => x.pay)) };
}
function KosulSatiri({ q, id, gecikme, genis = false }: { q: Quote; id: string; gecikme: number | null; genis?: boolean }) {
  const k = gecerliKosul(q, id), baska = k.term !== '' && k.term !== q.deliveryTerm;
  const aciklama = [k.lead === null ? 'Teslim süresi yok' : `Teslim ${String(k.lead)} gün`, k.pay ? `${String(k.pay)} gün vade` : 'peşin', k.term || 'teslimat türü yok', k.disc ? `satır iskontosu %${numIn(k.disc)}` : '', gecikme === null ? '' : `bugün sipariş verilirse ihtiyaç tarihini ${String(gecikme)} gün geçer`].filter(Boolean).join(', ');
  // Geniş kutuda gün sayısının neyin günü olduğu yazar; telefonda yer yoktur, ipucunda durur.
  const ortak = ortakKosul(q), terminYaz = k.lead !== ortak.lead || gecikme !== null || baska, vadeYaz = k.pay !== ortak.pay;
  if (genis && !terminYaz && !vadeYaz) return null;
  if (genis) return <small className="tk-kosul" title={aciklama}>{terminYaz && <span data-gec={gecikme === null ? undefined : ''}>{baska && <Simge ad="truck" />}{k.lead === null ? 'Termin yok' : `${String(k.lead)} gün${gecikme === null ? ' teslim' : `, ${String(gecikme)} geç`}`}</span>}{' '}{vadeYaz && <span>{k.pay ? `${String(k.pay)} gün vade` : 'Peşin'}</span>}</small>;
  return <small className="tk-kosul" title={aciklama}>{baska && <Simge ad="truck" />}{gecikme !== null && <Simge ad="alert" />}<span data-gec={gecikme === null ? undefined : ''}>{k.lead === null ? 'termin yok' : `${String(k.lead)} g`}</span><span>{`· ${k.pay ? `${String(k.pay)} g vade` : 'peşin'}`}</span></small>;
}

/** Kutudaki küçük etiketler: fiyatın olduğu gibi okunmaması gereken durumlar; ayrıntı ipucunda ve formdadır. */
function etiketler(q: Quote, it: RequestItem): { ad: string; aciklama: string }[] {
  const l: { ad: string; aciklama: string }[] = [], alt = q.altResults?.[it.id], basamak = q.tiers?.[it.id]?.length ?? 0, enAz = q.minQty?.[it.id] ?? null, degisen = q.talepDegisimi?.[it.id];
  if (degisen === 'fiyat') l.push({ ad: 'Talep değişti', aciklama: 'Fiyat talebin eski hâline verildi; yenileyin ya da geçerli sayın' });
  if (degisen === 'termin') l.push({ ad: 'Tarih değişti', aciklama: 'İhtiyaç tarihi değişti; teslim süresi eski' });
  if (alt && alt.sonuc !== 'ayni') l.push({ ad: 'Alternatif', aciklama: secilemezAlternatif(alt) ? 'Alternatif ürün, onaylanmadı' : 'İstenenden farklı ürün teklif edildi' });
  if (basamak) l.push({ ad: 'Kademeli', aciklama: 'Fiyat miktara göre değişir; bu miktarın fiyatı yazılıdır' });
  if (enAz !== null && enAz > (it.qty ?? 0)) l.push({ ad: `En az ${numIn(enAz)}`, aciklama: `En az ${numIn(enAz)} ${it.unit} alınır; tutar bununla hesaplanır` });
  return l;
}

export interface HucreGirdisi {
  r: PurchaseRequest; s: TeklifSutunu; x: EvalRow | undefined; it: RequestItem; k: Karsilik; son: PriceEntry | undefined;
  fiyatGorur: boolean; secili: boolean; oneri: boolean;
  /** Onaylayanın seçtiği teklifte kutuda yazan söz ("ORN Onaylayan seçti"); mor çerçeveyle gelir. */
  onaylayanin?: string | undefined;
  /** Onaylayan bu kalemde başka teklif seçti; satın almanın seçimi yalnız çerçevesiyle durur. */
  eski?: boolean;
  /** Verilirse kutu formu açar ya da boş hücre teklif girer. */
  ac?: (() => void) | undefined;
  /** Verilirse sağdaki daire seçer; `secilmez` dolu ise daire pasiftir ve nedenini söyler. */
  sec?: (() => void) | undefined; secilmez?: string | null;
  /** Seçili daireye yeniden basınca ne olacağı; verilmezse seçim kalkar. */
  birakma?: string | undefined;
  /** Kutunun içinde tedarikçi adı da yazılsın (telefon). */
  adli?: boolean;
}
/** Kalem ile teklifin kesiştiği kutu. Gövdesi teklif formunu açar, sağındaki daire kalemi bu tedarikçiye verir. */
export function TeklifHucresi({ r, s, x, it, k, son, fiyatGorur, secili, oneri, onaylayanin, eski = false, ac, sec, secilmez = null, birakma, adli = false }: HucreGirdisi) {
  const ad = adli ? <span className="tk-ad" title={s.ad}>{s.kisa}</span> : null, q = s.q, bos = (metin: ReactNode) => <span className="tk-hucre tk-duz tk-bos">{ad}<span>{metin}</span></span>;
  if (istenmedi(r, s.firmaId, it.id) && q?.prices[it.id] === undefined) return bos('istenmedi');
  if (!fiyatGorur) return q ? <span className="tk-hucre tk-duz">{ad}<span>Teklif verdi</span><KosulSatiri q={q} id={it.id} gecikme={kalemGecikmesi(r, q, it)} genis={!adli} /></span> : bos('teklif yok');
  const fiyat = q?.prices[it.id], satir = x?.c.lines[it.id];
  if (!q || !x || fiyat === undefined || !satir) {
    return ac ? <button type="button" className="tk-hucre tk-bos" aria-label={`${it.name}: ${s.ad} teklif gir`} onClick={ac}>{ad}<span className="tk-gir"><Simge ad="plus" />Teklif gir</span></button> : bos('teklif yok');
  }
  const kurlu = kurVar(r, q), net = kurlu ? birimTL(x, it.id) : null, notlar = etiketler(q, it), gecikme = kalemGecikmesi(r, q, it);
  // Alternatif ürünün, başka birimden ya da kuru bilinmeyen alışın fiyatı kıyaslanmaz.
  const sonTL = son && son.unitTRY > 0 && kiyaslanamaz(it, son) === null && !notlar.some((n) => n.ad === 'Alternatif') ? son.unitTRY : null, fark = net !== null && sonTL !== null ? ((net - sonTL) / sonTL) * 100 : null;
  const sapma = fiyatSapmasi(net, sonTL);
  if (sapma !== null) notlar.unshift({ ad: 'Fiyatı kontrol edin', aciklama: sapma });
  const gecerli = basamakFiyati(q, it.id, it.qty ?? 0)?.unit ?? fiyat;
  const farkYazisi = fark !== null && Math.abs(fark) >= 0.5 && <small className="tk-fark" title="Son alışa göre" data-artis={fark > 0 ? '' : undefined}>{yuzdeMetni(fark)}</small>, birim = money(gecerli, q.currency);
  const isaretler = !adli && (oneri || farkYazisi !== false) && <span className="tk-isaret">{oneri && <small className="tk-oneri" title="Sistemin önerisi: peşin değeri en uygun teklif">Öneri</small>}{farkYazisi}</span>;
  const govde = <>{ad}
    <span className="tk-ust"><span className="tk-fiyat"><b>{birim}</b>{!adli && it.unit && <small>{`/${it.unit}`}</small>}</span>{adli && farkYazisi}</span>{isaretler}
    {kurlu ? <Toplam x={x} it={it} k={k} /> : <span className="tk-toplam"><small>Toplam</small><span>kur yok</span></span>}
    <KosulSatiri q={q} id={it.id} gecikme={gecikme} genis={!adli} />
    {notlar.length > 0 && <small className="tk-etiketler">{notlar.map((n) => <span key={n.ad} title={n.aciklama}>{n.ad}</span>)}</small>}
    {onaylayanin !== undefined && <small className="tk-secti" title={onaylayanin}>{onaylayanin}</small>}</>;
  const isaret = secili ? '' : undefined, oneriIsareti = oneri ? '' : undefined;
  const okunan = `${it.name}: ${s.ad}, ${money(gecerli, q.currency)}${oneri ? ', öneri' : ''}${secili ? ', seçili' : ''}${eski ? ', satın almanın seçimi' : ''}${onaylayanin === undefined ? '' : `, ${onaylayanin}`}${gecikme === null ? '' : `, ${String(gecikme)} gün geç`}${notlar.map((n) => `, ${n.ad}`).join('')}`;
  return (
    <span className="tk-kutu" data-secili={isaret} data-eski={eski ? '' : undefined} data-onaylayanin={onaylayanin === undefined ? undefined : ''} data-oneri={oneriIsareti} data-genis={adli ? undefined : ''} data-uzun={!adli && birim.length > 8 ? '' : undefined}>
      {ac ? <button type="button" className="tk-hucre" title="Teklifi aç" aria-label={`${okunan}, teklifi aç`} onClick={ac}>{govde}</button> : <span className="tk-hucre" aria-label={okunan} role="group">{govde}</span>}
      {sec ? <button type="button" className="tk-sec" aria-pressed={secili} disabled={secilmez !== null && !secili} title={secilmez !== null && !secili ? secilmez : secili ? birakma ?? 'Seçimi kaldır' : 'Bu tedarikçiyi seç'}
        aria-label={`${it.name}: ${s.ad} ${secilmez !== null && !secili ? `seçilemez, ${secilmez}` : 'seç'}${onaylayanin === undefined ? '' : `, ${onaylayanin}`}`} onClick={sec}>{adli && oneri && <small>Öneri</small>}<span><Simge ad={secilmez !== null && !secili ? 'lock' : 'check'} /></span></button>
        : (secili || (adli && oneri)) && <span className="tk-sec" data-duz="">{adli && oneri && <small>Öneri</small>}{secili && <span><Simge ad="check" /></span>}</span>}
    </span>
  );
}

/** Aynı talepten ayrılmış parçanın hücresi: yalnız okunur. */
export function GidenHucre({ q, x, it, k, fiyatGorur, secili, kurlu }: { q: Quote | null; x: EvalRow | undefined; it: RequestItem; k: Karsilik; fiyatGorur: boolean; secili: boolean; kurlu: boolean }) {
  const fiyat = q?.prices[it.id];
  if (!q || (fiyatGorur && fiyat === undefined)) return <span className="tk-hucre tk-duz tk-bos"><span>teklif yok</span></span>;
  return <span className="tk-hucre tk-duz" data-giden-secili={secili ? '' : undefined}>
    {fiyatGorur && fiyat !== undefined ? <><span className="tk-ust"><b>{money(basamakFiyati(q, it.id, it.qty ?? 0)?.unit ?? fiyat, q.currency)}</b>{secili && <span className="tk-secili"><Simge ad="check" /></span>}</span>{kurlu && x ? <Toplam x={x} it={it} k={k} /> : <small>kur yok</small>}</> : <span>Teklif verdi</span>}
    <KosulSatiri q={q} id={it.id} gecikme={null} genis /></span>;
}
