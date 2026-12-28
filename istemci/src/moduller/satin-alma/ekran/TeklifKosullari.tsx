import { useState } from 'react';
import { Bant, Dugme, FormHucre, FormIzgara, Girdi, IsaretKutusu, Pencere, Secim } from '../../../ortak/arayuz/index.ts';
import { kurIstenir, otomatikKur } from '../merkez/calc.ts';
import { DELIVERY } from '../merkez/constants.ts';
import { settings } from '../merkez/store.ts';
import { teklifleriKaydet } from '../merkez/teklif-kaydi.ts';
import type { TeklifSutunu } from '../merkez/teklif-sutunlari.ts';
import { alanHatasi, istenmedi, kalemleriYaz, kalemYazimi, kendiKosulundaKalan, teklifTaslagi } from '../merkez/teklif-yazimi.ts';
import { CURRENCIES, type PurchaseRequest } from '../merkez/tipler.ts';
import { alanaYaz, GIRIS_ALANLARI, type GirisAlani, type TopluSutun } from '../merkez/toplu-teklif.ts';
import { toast } from '../merkez/ui.ts';
import { nfx, numIn, parseNum, todayStr } from '../merkez/util.ts';
import { FormHatasi } from './FormHatasi.tsx';
import { TerminTarihi } from './TerminTarihi.tsx';

type MetinAlani = Exclude<GirisAlani, 'deliveryIncluded' | 'compliant'>;
const METIN_ALANLARI = GIRIS_ALANLARI.flatMap(([a, , t]) => (t === 'evet' ? [] : [[a as MetinAlani, t] as const]));
const metinleri = (c: TopluSutun): Record<MetinAlani, string> => Object.fromEntries(METIN_ALANLARI.map(([a, t]) => [a, t === 'sayi' || t === 'gun' ? numIn(c[a] as number | null) : String(c[a] ?? '')])) as Record<MetinAlani, string>;
const kendiNotu = (n: number, ne: string): { ipucu?: string } => (n ? { ipucu: `${String(n)} kalem kendi ${ne} kalır` } : {});

/** Teklifin bütününe ait koşullar. Teklif henüz yoksa ya da PDF'ten okunduysa kalem fiyatları da buradadır: fiyatsız teklif kaydedilemez. */
export function TeklifKosullari({ r, sutun, okunan, kilit, kapat }: { r: PurchaseRequest; sutun: TeklifSutunu; okunan: TopluSutun | null; /** Dolu ise kaydedilemez; nedeni üstte yazar. */ kilit: string | null; kapat: () => void }) {
  const set = settings(), c = okunan ?? teklifTaslagi(sutun.q, sutun.firmaId, sutun.ad, set), yeni = c.qid === null, fiyatli = yeni || okunan !== null;
  const [m, mYaz] = useState(() => metinleri(c));
  const [dahil, dahilYaz] = useState(c.deliveryIncluded);
  const [uygun, uygunYaz] = useState(c.compliant);
  const [fiyat, fiyatYaz] = useState<Record<string, string>>(() => Object.fromEntries(r.items.map((it) => [it.id, kalemYazimi(c, it.id).fiyat])));
  const [suruyor, suruyorYaz] = useState(false);
  const [hata, hataYaz] = useState<string | null>(null);
  const [deneme, denemeYaz] = useState(0);
  const yaz = (a: MetinAlani) => (e: { target: { value: string } }) => { mYaz({ ...m, [a]: e.target.value }); };
  const sayi = (a: MetinAlani, etiket: string, ek: object = {}) => <FormHucre genislik="yarim"><Girdi etiket={etiket} inputMode="decimal" value={m[a]} readOnly={suruyor} hata={m[a].trim() && parseNum(m[a]) === null ? 'Sayı yazın.' : undefined} onChange={yaz(a)} {...ek} /></FormHucre>;
  const tarih = (a: MetinAlani, etiket: string) => <FormHucre genislik="yarim"><Girdi etiket={etiket} type="date" value={m[a]} readOnly={suruyor} onChange={yaz(a)} /></FormHucre>;
  const doviz = m.currency !== 'TRY', otomatik = doviz ? otomatikKur(m.currency as TopluSutun['currency'], m.date || todayStr(), set) : null;
  const kaydet = async () => {
    if (suruyor || kilit !== null) return;
    const hatali = METIN_ALANLARI.some(([a, t]) => (t === 'sayi' || t === 'gun') && m[a].trim() !== '' && parseNum(m[a]) === null) || Object.values(fiyat).some((x) => alanHatasi('fiyat', x) !== null);
    if (hatali) { hataYaz(null); denemeYaz(deneme + 1); return; }
    let n: TopluSutun = { ...c, deliveryIncluded: dahil, compliant: uygun };
    // Kutu yuvarlanmış gösterebilir: dokunulmayan alan kayıttaki değeriyle kalır.
    const eski = metinleri(c);
    for (const [a] of METIN_ALANLARI) if (m[a] !== eski[a]) alanaYaz(n, a, m[a], parseNum);
    if (doviz && m.currency !== c.currency && m.fxRate === eski.fxRate) n.fxRate = null;
    if (fiyatli) {
      const kosul = { leadDays: n.leadDays, payDays: n.payDays, deliveryTerm: n.deliveryTerm };
      n = { ...kalemleriYaz(n, r.items, Object.fromEntries(r.items.filter((it) => fiyat[it.id] !== kalemYazimi(c, it.id).fiyat).map((it) => [it.id, { ...kalemYazimi(c, it.id), fiyat: fiyat[it.id] ?? '' }]))), ...kosul };
    }
    suruyorYaz(true); hataYaz(null);
    const s = await teklifleriKaydet(r, [n]);
    suruyorYaz(false);
    if (s.hata !== null) { hataYaz(s.hata); return; }
    toast(`${sutun.ad}: teklif kaydedildi.`);
    kapat();
  };
  return (
    <Pencere acik tur="yan" kapat={kapat} baslik={`${sutun.ad}: ${yeni ? 'yeni teklif' : 'teklif koşulları'}`} alt={<><Dugme onClick={kapat}>Vazgeç</Dugme><Dugme tur="birincil" yukleniyor={suruyor} disabled={kilit !== null} onClick={() => { void kaydet(); }}>Kaydet</Dugme></>}>
      <form className="tk-kf" onSubmit={(e) => { e.preventDefault(); void kaydet(); }}>
        {kilit !== null && <Bant ton="uyari">{kilit}</Bant>}
        <FormHatasi hata={hata} deneme={deneme} />
        {okunan && <Bant ton="bilgi">PDF’ten okunan değerler; kontrol edip kaydedin. Kaydedince PDF teklife eklenir.</Bant>}
        <FormIzgara>
          <FormHucre genislik="yarim"><Secim etiket="Para birimi" disabled={suruyor} value={m.currency} secenekler={CURRENCIES.map((x) => ({ deger: x, baslik: x }))} onChange={yaz('currency')} /></FormHucre>
          {doviz ? sayi('fxRate', `Teklif günü kuru (1 ${m.currency})`, { required: kurIstenir(m.currency as TopluSutun['currency'], null, set, m.date || todayStr()), placeholder: otomatik === null ? undefined : `boşsa ${nfx.format(otomatik)}` }) : null}
          {sayi('leadDays', 'Termin (gün)', kendiNotu(kendiKosulundaKalan(c, 'lead'), 'termininde'))}
          <FormHucre genislik="yarim"><TerminTarihi baz={m.date || todayStr()} gun={m.leadDays} okunur={suruyor} yaz={(leadDays) => { mYaz({ ...m, leadDays }); }} /></FormHucre>
          {sayi('payDays', 'Vade (gün)', kendiNotu(kendiKosulundaKalan(c, 'pay'), 'vadesinde'))}
          <FormHucre genislik="yarim"><Secim etiket="Teslimat türü" disabled={suruyor} value={m.deliveryTerm} bosSecenek="Belirtilmedi" secenekler={[...new Set([...(m.deliveryTerm ? [m.deliveryTerm] : []), ...DELIVERY])].map((x) => ({ deger: x, baslik: x }))} {...kendiNotu(kendiKosulundaKalan(c, 'term'), 'teslimat türünde')} onChange={yaz('deliveryTerm')} /></FormHucre>
          {sayi('advancePct', 'Avans %')}
          {sayi('discountPct', 'Genel iskonto %')}
          {sayi('shipping', `Nakliye (${m.currency})`, { disabled: dahil, ...(dahil ? { value: '' } : {}) })}
          <FormHucre genislik="tam"><IsaretKutusu etiket="Nakliye fiyata dahil" checked={dahil} disabled={suruyor} onChange={(e) => { dahilYaz(e.target.checked); }} /></FormHucre>
          {sayi('otherCost', `Tedarikçiye ödenen masraf (${m.currency})`)}
          {sayi('thirdPartyCost', `Başkasına ödenen masraf (${m.currency})`, { ipucu: 'Gümrükçü gibi; siparişe girmez, maliyete girer' })}
          {sayi('warrantyMonths', 'Garanti (ay)')}
          {tarih('date', 'Teklif tarihi')}
          {tarih('validUntil', 'Geçerlilik')}
          <FormHucre genislik="tam"><IsaretKutusu etiket="Teknik şartlara uygun" checked={uygun} disabled={suruyor} onChange={(e) => { uygunYaz(e.target.checked); }} /></FormHucre>
          <FormHucre genislik="tam"><Girdi etiket="Not" maxLength={500} value={m.note} readOnly={suruyor} onChange={yaz('note')} /></FormHucre>
        </FormIzgara>
        {fiyatli && <section className="tk-kf-sira" aria-label="Birim fiyatlar">
          <h3>{`Birim fiyatlar (${m.currency}, KDV hariç)`}</h3>
          <div className="tk-kf-fiyatlar">{r.items.map((it) => (istenmedi(r, sutun.firmaId, it.id) ? <p key={it.id} className="tk-not">{`${it.name}: bu tedarikçiden istenmedi`}</p>
            : <Girdi key={it.id} etiket={it.name} ipucu={`${numIn(it.qty)} ${it.unit}`} inputMode="decimal" value={fiyat[it.id] ?? ''} readOnly={suruyor} hata={alanHatasi('fiyat', fiyat[it.id] ?? '') ?? undefined} onChange={(e) => { fiyatYaz({ ...fiyat, [it.id]: e.target.value }); }} />))}</div>
        </section>}
        <button type="submit" hidden />
      </form>
    </Pencere>
  );
}
