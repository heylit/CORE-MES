import { Tablo, type Sutun } from '../../../ortak/arayuz/index.ts';
import { awardOrders, iadeBekleyenler, kalemKapanisi, orderDue, siparisKalemFiyati, siparisKalemTutari, type IadeBekleyen } from '../merkez/calc.ts';
import type { SiparisKapanisi } from '#paylasilan/siparis-kapanisi.ts';
import { S } from '../merkez/store.ts';
import { IadeBekliyor } from './SiparisFazlasi.tsx';
import type { ExcessLine, RequestItem } from '../merkez/tipler.ts';
import { fiyatKilitli, fmtDate, isNum, money, nfx } from '../merkez/util.ts';

// 3798 (Öneri A): Siparişler satırı açılınca altında kalemleri; satır seçimi (talebi açmak) değişmez.
const miktarYaz = (qty: number | null | undefined, birim: string | undefined) => (isNum(qty) ? `${nfx.format(qty)} ${birim ?? ''}`.trim() : '–');

interface SiparisKalemi { it: RequestItem; qty: number | null; birim: string; fiyat: number | null; gelen: number | null; termin: string }

/** 4438: Siparişler listesinde kalem satırları ana tablonun sütunlarında; para birimi siparişinki. */
export interface KalemBilgisi { sira: number; ad: string; miktar: number | null; birim: string; fiyat: number | null; /** İskontolu, KDV hariç satır tutarı. */ tutar: number | null; para: string; gelen: number | null; termin: string; fazla: ExcessLine | null; iade: IadeBekleyen | null; iadeBekleme: string | null; kapanis: SiparisKapanisi | null }
export function siparisKalemBilgileri(talepId: string, anahtar: string): KalemBilgisi[] {
  const r = S.requests[talepId];
  const qid = anahtar.slice(talepId.length + 1);
  const o = r ? awardOrders(r).find((x) => x.qid === qid) : undefined;
  if (!r || !o) return [];
  const hatlar = (r.award?.lines ?? []).filter((l) => l.quoteId === qid);
  const iadeler = iadeBekleyenler(r, o);
  return o.items.map((it, i) => {
    const h = hatlar.find((l) => l.itemId === it.id);
    return { sira: i + 1, ad: it.name, miktar: h?.qty ?? it.qty, birim: h?.unit ?? it.unit, fiyat: siparisKalemFiyati(r, o, it).fiyat, tutar: siparisKalemTutari(r, o, it), para: o.q.currency, gelen: h?.received ?? (o.deliveredDate ? null : 0), termin: h?.expectedDate || orderDue(o), fazla: o.excess.find((f) => f.satirId === h?.id) ?? null,
      iade: iadeler.find((x) => x.itemId === it.id) ?? null, iadeBekleme: h?.iadeBekleme ?? null, kapanis: kalemKapanisi(o, h) };
  });
}

/** Siparişin kalemleri: miktar, birim fiyat (fiyat görene), satır termini (boşsa siparişin) ve gelen. */
export function SiparisKalemleri({ talepId, anahtar }: { talepId: string; anahtar: string }) {
  const r = S.requests[talepId];
  const qid = anahtar.slice(talepId.length + 1);
  const o = r ? awardOrders(r).find((x) => x.qid === qid) : undefined;
  if (!r || !o) return null;
  const hatlar = (r.award?.lines ?? []).filter((l) => l.quoteId === qid);
  const iadeler = iadeBekleyenler(r, o);
  const satirlar: SiparisKalemi[] = o.items.map((it) => {
    const h = hatlar.find((l) => l.itemId === it.id);
    return { it, qty: h?.qty ?? it.qty, birim: h?.unit ?? it.unit, fiyat: siparisKalemFiyati(r, o, it).fiyat, gelen: h?.received ?? null, termin: h?.expectedDate || orderDue(o) };
  });
  const sutunlar: Sutun<SiparisKalemi>[] = [
    { anahtar: 'kalem', baslik: 'Kalem', kartTamSatir: true, hucre: (x) => x.it.name },
    { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true, hucre: (x) => miktarYaz(x.qty, x.birim) },
    ...(fiyatKilitli() ? [] : [{ anahtar: 'fiyat', baslik: 'Birim fiyat', hizala: 'sag', kirilmaz: true, hucre: (x) => (x.fiyat === null ? '–' : money(x.fiyat, o.q.currency)) } satisfies Sutun<SiparisKalemi>]),
    { anahtar: 'termin', baslik: 'Termin', kirilmaz: true, hucre: (x) => (x.termin ? fmtDate(x.termin) : '–') },
    { anahtar: 'gelen', baslik: 'Gelen', hizala: 'sag', kirilmaz: true, bossaGizle: true, hucre: (x) => (x.gelen === null ? null : miktarYaz(x.gelen, x.birim)) },
    { anahtar: 'iade', baslik: 'İade', bossaGizle: true, hucre: (x) => { const b = iadeler.filter((y) => y.itemId === x.it.id); return b.length === 0 ? null : <IadeBekliyor iadeler={b} />; } },
  ];
  return (
    <div className="sa-ekran-ayrinti">
      {o.logo?.logodanAlindi && <p className="sa-ekran-not" role="note">{`Bu sipariş Logo'dan alındı (Logo kayıt ${o.logo.kayitNo ?? '—'}). Satır, miktar, fiyat, iptal ve kapatma Logo'da yapılır; CORE Logo'ya yazmaz. Termin, not ve mal kabul burada.`}</p>}
      <Tablo etiket={`${o.orderNo || r.no} kalemleri`} sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(x) => x.it.id} bosMesaj="Kalem yok." />
    </div>
  );
}
