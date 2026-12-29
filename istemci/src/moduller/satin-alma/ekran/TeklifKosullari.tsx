import { useState, type KeyboardEvent } from 'react';
import { Bant, Dugme, Girdi, IsaretKutusu, Pencere, Secim, Simge } from '../../../ortak/arayuz/index.ts';
import { evaluate, kaydedilecekKur, kurIstenir, kurVar, odenecekNotlari, otomatikKur, planCost } from '../merkez/calc.ts';
import { DELIVERY } from '../merkez/constants.ts';
import { settings } from '../merkez/store.ts';
import { teklifleriKaydet } from '../merkez/teklif-kaydi.ts';
import type { TeklifSutunu } from '../merkez/teklif-sutunlari.ts';
import { alanHatasi, istenmedi, KALEM_ALANLARI, kalemleriYaz, kalemYazimi, kendiKosulundaKalan, teklifTaslagi, type KalemAlani, type KalemYazimi } from '../merkez/teklif-yazimi.ts';
import { CURRENCIES, type PurchaseRequest } from '../merkez/tipler.ts';
import { alanaYaz, GIRIS_ALANLARI, sutunTeklifi, type GirisAlani, type TopluSutun } from '../merkez/toplu-teklif.ts';
import { toast } from '../merkez/ui.ts';
import { money, nfx, numIn, parseNum, todayStr } from '../merkez/util.ts';
import { FormHatasi } from './FormHatasi.tsx';
import { TerminTarihi } from './TerminTarihi.tsx';

type MetinAlani = Exclude<GirisAlani, 'deliveryIncluded' | 'compliant'>;
const METIN_ALANLARI = GIRIS_ALANLARI.flatMap(([a, , t]) => (t === 'evet' ? [] : [[a as MetinAlani, t] as const]));
const metinleri = (c: TopluSutun): Record<MetinAlani, string> => Object.fromEntries(METIN_ALANLARI.map(([a, t]) => [a, t === 'sayi' || t === 'gun' ? numIn(c[a] as number | null) : String(c[a] ?? '')])) as Record<MetinAlani, string>;
const kendiNotu = (n: number, ne: string): { ipucu?: string } => (n ? { ipucu: `${String(n)} kalem kendi ${ne} kalır` } : {});
const DIGER: readonly MetinAlani[] = ['advancePct', 'discountPct', 'shipping', 'otherCost', 'thirdPartyCost', 'warrantyMonths', 'note'];

/** Enter aynı sütunun bir alt kutusuna iner; son kutudan sonra Kaydet düğmesine geçer. */
function altaGec(e: KeyboardEvent<HTMLTableElement>): void {
  if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return;
  e.preventDefault();
  const kutular = [...e.currentTarget.querySelectorAll<HTMLInputElement>(`input[data-alan="${e.target.dataset.alan ?? ''}"]`)];
  const sonraki = kutular[kutular.indexOf(e.target) + 1];
  if (sonraki) { sonraki.focus(); sonraki.select(); } else e.currentTarget.closest('.tc-pencere')?.querySelector<HTMLElement>('.tc-pencere-alt > button:last-of-type')?.focus();
}

/**
 * Teklifin bütününe ait koşullar. Teklif henüz yoksa ya da PDF'ten okunduysa kalem tablosu en üsttedir: fiyatsız teklif kaydedilemez.
 * Az kullanılan koşullar kapalı durur; tutarı değiştiren değer gizli kalmasın diye dolu olanlar kapalıyken de özet olarak yazar.
 */
export function TeklifKosullari({ r, sutun, okunan, kilit, kapat }: { r: PurchaseRequest; sutun: TeklifSutunu; okunan: TopluSutun | null; /** Dolu ise kaydedilemez; nedeni üstte yazar. */ kilit: string | null; kapat: () => void }) {
  const set = settings(), c = okunan ?? teklifTaslagi(sutun.q, sutun.firmaId, sutun.ad, set), yeni = c.qid === null, fiyatli = yeni || okunan !== null;
  const [m, mYaz] = useState(() => metinleri(c));
  const [dahil, dahilYaz] = useState(c.deliveryIncluded);
  const [uygun, uygunYaz] = useState(c.compliant);
  const [satir, satirYaz] = useState<Record<string, KalemYazimi>>(() => Object.fromEntries(r.items.map((it) => [it.id, kalemYazimi(c, it.id)])));
  const [digerAcik, digerAcikYaz] = useState(!fiyatli);
  const [suruyor, suruyorYaz] = useState(false);
  const [hata, hataYaz] = useState<string | null>(null);
  const [deneme, denemeYaz] = useState(0);
  const kalemler = r.items.filter((it) => !istenmedi(r, sutun.firmaId, it.id)), ilkKalem = kalemler[0]?.id;
  const bozuk = (a: MetinAlani) => m[a].trim() !== '' && parseNum(m[a]) === null && METIN_ALANLARI.some(([x, t]) => x === a && (t === 'sayi' || t === 'gun'));
  const yaz = (a: MetinAlani) => (e: { target: { value: string } }) => { mYaz({ ...m, [a]: e.target.value }); };
  const sayi = (a: MetinAlani, etiket: string, ek: object = {}) => <Girdi etiket={etiket} inputMode="decimal" autoComplete="off" value={m[a]} readOnly={suruyor} hata={bozuk(a) ? 'Sayı yazın.' : undefined} onChange={yaz(a)} {...ek} />;
  const tarih = (a: MetinAlani, etiket: string) => <Girdi etiket={etiket} type="date" value={m[a]} readOnly={suruyor} onChange={yaz(a)} />;
  const doviz = m.currency !== 'TRY', otomatik = doviz ? otomatikKur(m.currency as TopluSutun['currency'], m.date || todayStr(), set) : null;

  const satirHatasi = (id: string, a: KalemAlani): string | undefined => {
    const y = satir[id]!, ilk = kalemYazimi(c, id);
    if (a === 'fiyat' && !y.fiyat.trim() && KALEM_ALANLARI.some((x) => x !== 'fiyat' && y[x] !== ilk[x])) return 'Birim fiyat yazın.';
    return alanHatasi(a, y[a]) ?? undefined;
  };
  const satirBozuk = fiyatli && kalemler.some((it) => KALEM_ALANLARI.some((a) => satirHatasi(it.id, a) !== undefined));
  const taslak = (): TopluSutun => {
    const n: TopluSutun = { ...c, deliveryIncluded: dahil, compliant: uygun };
    // Kutu yuvarlanmış gösterebilir: dokunulmayan alan kayıttaki değeriyle kalır.
    const eski = metinleri(c);
    for (const [a] of METIN_ALANLARI) if (m[a] !== eski[a]) alanaYaz(n, a, m[a], parseNum);
    if (doviz && m.currency !== c.currency && m.fxRate === eski.fxRate) n.fxRate = null;
    if (!fiyatli) return n;
    const yazilan = kalemler.filter((it) => { const ilk = kalemYazimi(c, it.id); return KALEM_ALANLARI.some((a) => satir[it.id]![a] !== ilk[a]); });
    return kalemleriYaz(n, r.items, Object.fromEntries(yazilan.map((it) => [it.id, satir[it.id]!])), true);
  };
  const toplam = ((): { tutar: string; not: string } => {
    const yok = (not: string) => ({ tutar: '–', not });
    if (satirBozuk || METIN_ALANLARI.some(([a]) => bozuk(a))) return yok('hatalı kutu düzelince hesaplanır');
    const n = taslak(), q = { ...sutunTeklifi(n), fxRate: kaydedilecekKur(n.currency, n.fxRate, set, n.date || todayStr()) }, sayisi = Object.keys(n.prices).length;
    if (sayisi === 0) return yok('fiyat yazınca hesaplanır');
    // Hesap kimlikle saklanır; taslak kayıtlı talebin sonucunu almasın diye kimliği içeriğidir.
    const x = evaluate({ ...r, id: `${r.id}~kosul~${JSON.stringify(q)}`, quotes: [q] }).all[0];
    if (!x || !kurVar(r, x.q)) return yok('kur yazınca hesaplanır');
    const p = planCost(r, [x], Object.fromEntries(Object.keys(n.prices).map((id) => [id, q.id])));
    return { tutar: money(p.odenecek, 'TRY', 0), not: [`${String(sayisi)}/${String(r.items.length)} kalem`, 'KDV hariç', ...odenecekNotlari(p)].join(' · ') };
  })();
  const ozet = [
    ...([['advancePct', 'Avans %'], ['discountPct', 'İskonto %']] as const).map(([a, ad]) => (parseNum(m[a]) === 0 || !m[a].trim() ? null : `${ad}${m[a]}`)),
    dahil ? null : `Nakliye ${m.shipping.trim() || '0'} ${m.currency}`,
    ...([['otherCost', 'Tedarikçiye masraf'], ['thirdPartyCost', 'Başkasına masraf']] as const).map(([a, ad]) => (parseNum(m[a]) === 0 || !m[a].trim() ? null : `${ad} ${m[a]} ${m.currency}`)),
    m.warrantyMonths.trim() ? `Garanti ${m.warrantyMonths} ay` : null, uygun ? null : 'Teknik şartlara uygun değil', m.note.trim() ? 'Not var' : null,
  ].filter((x) => x !== null);

  const kaydet = async () => {
    if (suruyor || kilit !== null) return;
    if (satirBozuk || METIN_ALANLARI.some(([a]) => bozuk(a))) { if (DIGER.some(bozuk)) digerAcikYaz(true); hataYaz(null); denemeYaz(deneme + 1); return; }
    suruyorYaz(true); hataYaz(null);
    const s = await teklifleriKaydet(r, [taslak()]);
    suruyorYaz(false);
    if (s.hata !== null) { hataYaz(s.hata); return; }
    toast(`${sutun.ad}: teklif kaydedildi.`);
    kapat();
  };
  const satirKutusu = (id: string, ad: string, a: 'fiyat' | 'lead' | 'pay', etiket: string, ek: object = {}) => {
    const h = satirHatasi(id, a);
    return <Girdi etiket={etiket} aria-label={`${ad}: ${etiket.toLocaleLowerCase('tr')}`} data-alan={a} inputMode="decimal" autoComplete="off" value={satir[id]![a]} readOnly={suruyor}
      hata={h === 'Birim fiyat yazın.' && deneme === 0 ? undefined : h} onChange={(e) => { satirYaz({ ...satir, [id]: { ...satir[id]!, [a]: e.target.value } }); }} {...ek} />;
  };
  const genelGun = (v: string) => ({ placeholder: v.trim() ? `genel: ${v}` : undefined });
  const teslimatlar = (deger: string) => [...new Set([...(deger ? [deger] : []), ...DELIVERY])].map((x) => ({ deger: x, baslik: x }));
  return (
    <Pencere acik tur="yan" kapat={kapat} baslik={`${sutun.ad}: ${yeni ? 'yeni teklif' : 'teklif koşulları'}`}
      alt={<>{fiyatli && <p className="tk-kf-toplam" role="status"><b>{toplam.tutar}</b><small>{toplam.not}</small></p>}<Dugme onClick={kapat}>Vazgeç</Dugme><Dugme tur="birincil" yukleniyor={suruyor} disabled={kilit !== null} onClick={() => { void kaydet(); }}>Kaydet</Dugme></>}>
      <form className="tk-kf tk-kf-teklif" onSubmit={(e) => { e.preventDefault(); void kaydet(); }}>
        {kilit !== null && <Bant ton="uyari">{kilit}</Bant>}
        <FormHatasi hata={hata} deneme={deneme} />
        {okunan && <Bant ton="bilgi">PDF’ten okunan değerler; kontrol edip kaydedin. Kaydedince PDF teklife eklenir.</Bant>}
        {fiyatli && <section aria-label="Birim fiyatlar">
          <table className="tk-kf-tablo" onKeyDown={altaGec}>
            <thead><tr><th scope="col">Kalem</th><th scope="col">Miktar</th><th scope="col">{`Birim fiyat (${m.currency})`}</th><th scope="col">Termin (gün)</th><th scope="col">Vade (gün)</th><th scope="col">Teslimat türü</th></tr></thead>
            <tbody>{r.items.map((it) => (istenmedi(r, sutun.firmaId, it.id) ? <tr key={it.id}><td colSpan={6} className="tk-not">{`${it.name}: bu tedarikçiden istenmedi`}</td></tr> : <tr key={it.id}>
              <th scope="row">{it.name}</th>
              <td data-miktar="">{`${numIn(it.qty)} ${it.unit}`}</td>
              <td>{satirKutusu(it.id, it.name, 'fiyat', 'Birim fiyat', { autoFocus: it.id === ilkKalem && kilit === null })}</td>
              <td>{satirKutusu(it.id, it.name, 'lead', 'Termin (gün)', genelGun(m.leadDays))}</td>
              <td>{satirKutusu(it.id, it.name, 'pay', 'Vade (gün)', genelGun(m.payDays))}</td>
              <td><Secim etiket="Teslimat" aria-label={`${it.name}: teslimat türü`} disabled={suruyor} value={satir[it.id]!.term} bosSecenek="Genel koşul" secenekler={teslimatlar(satir[it.id]!.term)}
                onChange={(e) => { satirYaz({ ...satir, [it.id]: { ...satir[it.id]!, term: e.target.value } }); }} /></td>
            </tr>))}</tbody>
          </table>
        </section>}
        <section aria-label="Genel koşullar">
          {fiyatli && <h3>Genel koşullar <small>Satırda boş bırakılan termin, vade ve teslimat buradan gelir.</small></h3>}
          <div className="tk-kf-sirali">
            <Secim etiket="Para birimi" disabled={suruyor} value={m.currency} secenekler={CURRENCIES.map((x) => ({ deger: x, baslik: x }))} onChange={yaz('currency')} />
            {doviz ? <div data-orta="">{sayi('fxRate', `Teklif günü kuru (1 ${m.currency})`, { required: kurIstenir(m.currency as TopluSutun['currency'], null, set, m.date || todayStr()), placeholder: otomatik === null ? undefined : `boşsa ${nfx.format(otomatik)}` })}</div> : null}
            {sayi('leadDays', 'Termin (gün)', kendiNotu(kendiKosulundaKalan(c, 'lead'), 'termininde'))}
            <TerminTarihi baz={m.date || todayStr()} gun={m.leadDays} okunur={suruyor} yaz={(leadDays) => { mYaz({ ...m, leadDays }); }} />
            {sayi('payDays', 'Vade (gün)', kendiNotu(kendiKosulundaKalan(c, 'pay'), 'vadesinde'))}
            <div data-teslimat=""><Secim etiket="Teslimat türü" disabled={suruyor} value={m.deliveryTerm} bosSecenek="Belirtilmedi" secenekler={teslimatlar(m.deliveryTerm)} {...kendiNotu(kendiKosulundaKalan(c, 'term'), 'teslimat türünde')} onChange={yaz('deliveryTerm')} /></div>
            {tarih('date', 'Teklif tarihi')}
            {tarih('validUntil', 'Geçerlilik')}
          </div>
        </section>
        <details className="tk-kf-diger" open={digerAcik} onToggle={(e) => { digerAcikYaz(e.currentTarget.open); }}>
          <summary><Simge ad="chev-right" boyut="k" /><b>Diğer koşullar</b><small data-dolu={ozet.length ? '' : undefined}>{ozet.length ? ozet.join(' · ') : 'avans, iskonto, nakliye, masraf, garanti, not'}</small></summary>
          <div className="tk-kf-sirali">
            {sayi('advancePct', 'Avans %')}
            {sayi('discountPct', 'Genel iskonto %')}
            {sayi('shipping', `Nakliye (${m.currency})`, { disabled: dahil, ...(dahil ? { value: '' } : {}) })}
            <IsaretKutusu etiket="Nakliye fiyata dahil" checked={dahil} disabled={suruyor} onChange={(e) => { dahilYaz(e.target.checked); }} />
            <div data-orta="">{sayi('otherCost', `Tedarikçiye ödenen masraf (${m.currency})`)}</div>
            <div data-orta="">{sayi('thirdPartyCost', `Başkasına ödenen masraf (${m.currency})`, { ipucu: 'Gümrükçü gibi; siparişe girmez, maliyete girer' })}</div>
            {sayi('warrantyMonths', 'Garanti (ay)')}
            <IsaretKutusu etiket="Teknik şartlara uygun" checked={uygun} disabled={suruyor} onChange={(e) => { uygunYaz(e.target.checked); }} />
            <div data-metin=""><Girdi etiket="Not" maxLength={500} value={m.note} readOnly={suruyor} onChange={yaz('note')} /></div>
          </div>
        </details>
        <button type="submit" hidden />
      </form>
    </Pencere>
  );
}
