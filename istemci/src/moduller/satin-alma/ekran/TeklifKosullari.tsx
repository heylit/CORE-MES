import { useMemo, useState, type ClipboardEvent } from 'react';
import { Bant, FormBolmesi, FormKarti, Girdi, HizliGirdi, IsaretKutusu, OzetliForm, ParcaliSecim, Pencere, Secim, Simge, tabloYapistir, type FormOzetSatiri } from '../../../ortak/arayuz/index.ts';
import { evaluate, KUR_ILETISI, KUR_IPUCU, kaydedilecekKur, kiyaslanamaz, kurIstenir, kurVar, odenecekNotlari, oncekiAlislar, otomatikKur, planCost, sonTeklif, terminTarihi, vsLast, type EvalRow, type Plan } from '../merkez/calc.ts';
import { DELIVERY } from '../merkez/constants.ts';
import { karsilik, toplamMetni } from '../merkez/karsilik.ts';
import { settings } from '../merkez/store.ts';
import { teklifleriKaydet } from '../merkez/teklif-kaydi.ts';
import { birimTL, fiyatSapmasi, type TeklifSutunu } from '../merkez/teklif-sutunlari.ts';
import { alanHatasi, istenmedi, KALEM_ALANLARI, kalemleriYaz, kalemYazimi, kendiKosulundaKalan, teklifTaslagi, type KalemAlani, type KalemYazimi } from '../merkez/teklif-yazimi.ts';
import { CURRENCIES, type Currency, type PurchaseRequest, type RequestItem } from '../merkez/tipler.ts';
import { alanaYaz, GIRIS_ALANLARI, sutunTeklifi, type GirisAlani, type TopluSutun } from '../merkez/toplu-teklif.ts';
import { toast } from '../merkez/ui.ts';
import { fmtDate, money, nfx, numIn, parseNum, SYM, todayStr } from '../merkez/util.ts';
import { FormHatasi } from './FormHatasi.tsx';
import { TerminTarihi } from './TerminTarihi.tsx';

type MetinAlani = Exclude<GirisAlani, 'deliveryIncluded' | 'compliant'>;
const METIN_ALANLARI = GIRIS_ALANLARI.flatMap(([a, , t]) => (t === 'evet' ? [] : [[a as MetinAlani, t] as const]));
const metinleri = (c: TopluSutun): Record<MetinAlani, string> => Object.fromEntries(METIN_ALANLARI.map(([a, t]) => [a, t === 'sayi' || t === 'gun' ? numIn(c[a] as number | null) : String(c[a] ?? '')])) as Record<MetinAlani, string>;
const kendiNotu = (n: number, ne: string): { ipucu?: string } => (n ? { ipucu: `${String(n)} kalem kendi ${ne} kalır` } : {});
const DIGER: readonly MetinAlani[] = ['advancePct', 'discountPct', 'shipping', 'otherCost', 'thirdPartyCost', 'warrantyMonths', 'note'];

const SUTUNLAR = ['fiyat', 'lead', 'pay'] as const;
type SutunAlani = (typeof SUTUNLAR)[number];
const PARA = CURRENCIES.map((x) => ({ deger: x, baslik: `${SYM[x] ?? ''} ${x}`.trim() }));
const TERMINLER = ['7', '15', '30', '45'].map((x) => ({ deger: x, ad: x }));
const VADELER = [{ deger: '0', ad: 'Peşin' }, ...['30', '60', '90'].map((x) => ({ deger: x, ad: x }))];
// Dar ekranda kutunun yanına sığan en uzun tutar yazısı ("999.999,99 €"); uzunu kendi satırına iner.
const UZUN_TUTAR = 12;
const yuzde = (n: number): string => `${yonu(n) === 'ayni' ? '' : n > 0 ? '+' : '−'}%${Math.abs(n).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}`;
const yonu = (n: number): 'artis' | 'azalis' | 'ayni' => (Math.abs(n) < 0.05 ? 'ayni' : n > 0 ? 'artis' : 'azalis');

/**
 * Teklifin bütününe ait koşullar. Teklif henüz yoksa ya da PDF'ten okunduysa kalemler en üsttedir: fiyatsız teklif kaydedilemez.
 * Satır genel koşulu alır; kendi koşulu olan kalem satırını açar. Az kullanılan koşullar kapalı durur, dolu olanlar özette yazar.
 */
export function TeklifKosullari({ r, sutun, okunan, pdf, kilit, kapat }: { /** Teklifle birlikte kaydedilecek proforma. */ pdf?: { ozet: string; ad: string } | undefined; r: PurchaseRequest; sutun: TeklifSutunu; okunan: TopluSutun | null; /** Dolu ise kaydedilemez; nedeni üstte yazar. */ kilit: string | null; kapat: () => void }) {
  // Kayıt sürerken ve reddedilince teklif listeye geçici girip çıkar; form açıldığı gibi kalır, yoksa fiyat bölümü kalkıp geri gelir ve odak başa atlar.
  const [kaydedilen, kaydedilenYaz] = useState<TopluSutun | null>(null), suruyor = kaydedilen !== null;
  const set = settings(), c = kaydedilen ?? okunan ?? teklifTaslagi(sutun.q, sutun.firmaId, sutun.ad, set);
  const [yeni] = useState(c.qid === null), fiyatli = yeni || okunan !== null;
  const [m, mYaz] = useState(() => metinleri(c));
  const [dahil, dahilYaz] = useState(c.deliveryIncluded);
  const [uygun, uygunYaz] = useState(c.compliant);
  const [satir, satirYaz] = useState<Record<string, KalemYazimi>>(() => Object.fromEntries(r.items.map((it) => [it.id, kalemYazimi(c, it.id)])));
  const [digerAcik, digerAcikYaz] = useState(!fiyatli);
  // `kur`: ret kurun yokluğundandır; para birimi, kur ya da tarih değişince geçersizdir.
  const [hata, hataYaz] = useState<{ metin: string; kur: boolean } | null>(null);
  const kurHatasiniSil = () => { hataYaz((e) => (e?.kur ? null : e)); };
  const [deneme, denemeYaz] = useState(0);
  const [kuruAranan, kuruArananYaz] = useState<string | null>(null);
  const [kendi, kendiYaz] = useState<Record<string, boolean>>(() => Object.fromEntries(r.items.map((it) => { const y = kalemYazimi(c, it.id); return [it.id, y.lead !== '' || y.pay !== '' || y.term !== '']; })));
  const [acilan, acilanYaz] = useState<string | null>(null);
  const [artan, artanYaz] = useState({ satir: 0, sutun: 0 });
  const [dokunulan, dokunulanYaz] = useState<ReadonlySet<MetinAlani>>(new Set());
  const [ilkHal] = useState(() => JSON.stringify([m, satir, dahil, uygun]));
  const son = useMemo(() => (fiyatli ? sonTeklif(r, sutun.firmaId) : null), [fiyatli, r, sutun.firmaId]);
  const kalemler = r.items.filter((it) => !istenmedi(r, sutun.firmaId, it.id)), ilkKalem = kalemler[0]?.id;
  const bozuk = (a: MetinAlani) => m[a].trim() !== '' && parseNum(m[a]) === null && METIN_ALANLARI.some(([x, t]) => x === a && (t === 'sayi' || t === 'gun'));
  const degis = (y: Partial<Record<MetinAlani, string>>) => { mYaz((e) => ({ ...e, ...y })); dokunulanYaz((e) => new Set([...e, ...(Object.keys(y) as MetinAlani[])])); if ('currency' in y || 'fxRate' in y || 'date' in y) kurHatasiniSil(); };
  const satirDegis = (id: string, y: Partial<KalemYazimi>) => { satirYaz((e) => ({ ...e, [id]: { ...e[id]!, ...y } })); };
  const yaz = (a: MetinAlani) => (e: { target: { value: string } }) => { degis({ [a]: e.target.value }); };
  const sayi = (a: MetinAlani, etiket: string, ek: object = {}) => <Girdi etiket={etiket} inputMode="decimal" autoComplete="off" value={m[a]} readOnly={suruyor} hata={bozuk(a) ? 'Sayı yazın.' : undefined} onChange={yaz(a)} {...ek} />;
  const tarih = (a: MetinAlani, etiket: string) => <Girdi etiket={etiket} type="date" value={m[a]} readOnly={suruyor} onChange={yaz(a)} />;
  // Finansta olmadığı söylenen kur o para biriminin o günüdür; ikisinden biri değişince yeniden sunucu arar.
  const kurGunu = `${m.currency} ${m.date || todayStr()}`, kurEksik = kuruAranan === kurGunu;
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
  const hesap = ((): { yok: string } | { yok: null; x: EvalRow | null; kurlu: boolean; sayisi: number; plan: Plan | null } => {
    if (satirBozuk || METIN_ALANLARI.some(([a]) => bozuk(a))) return { yok: 'hatalı kutu düzelince hesaplanır' };
    const n = taslak(), q = { ...sutunTeklifi(n), fxRate: kaydedilecekKur(n.currency, n.fxRate, set, n.date || todayStr()) }, sayisi = Object.keys(n.prices).length;
    if (sayisi === 0) return { yok: 'fiyat yazınca hesaplanır' };
    // Hesap kimlikle saklanır; taslak kayıtlı talebin sonucunu almasın diye kimliği içeriğidir.
    const x = evaluate({ ...r, id: `${r.id}~kosul~${JSON.stringify(q)}`, quotes: [q] }).all[0] ?? null, kurlu = x !== null && kurVar(r, x.q);
    return { yok: null, x, kurlu, sayisi, plan: kurlu ? planCost(r, [x], Object.fromEntries(Object.keys(n.prices).map((id) => [id, q.id]))) : null };
  })();
  const x = hesap.yok === null ? hesap.x : null, kurlu = hesap.yok === null && hesap.kurlu;
  const satirTL = (id: string) => (x && kurlu ? birimTL(x, id) : null);
  const yazilanlar = kalemler.filter((it) => (parseNum(satir[it.id]!.fiyat) ?? null) !== null);
  // Kıyas ancak fiyatı yazılan her kalemin son alışı varsa bütünü anlatır.
  const farklar = yazilanlar.map((it) => { const tl = satirTL(it.id), f = tl === null ? null : vsLast(r, it, tl); return f ? { yeni: tl! * (parseNum(it.qty) ?? 0), eski: f.last.unitTRY * (parseNum(it.qty) ?? 0) } : null; });
  const eski = farklar.reduce((t, f) => t + (f?.eski ?? 0), 0), fark = eski > 0 && farklar.every((f) => f !== null) ? (farklar.reduce((t, f) => t + f!.yeni, 0) / eski - 1) * 100 : null;
  const ozet = [
    ...([['advancePct', 'Avans %'], ['discountPct', 'İskonto %']] as const).map(([a, ad]) => (parseNum(m[a]) === 0 || !m[a].trim() ? null : `${ad}${m[a]}`)),
    dahil ? null : `Nakliye ${m.shipping.trim() || '0'} ${m.currency}`,
    ...([['otherCost', 'Tedarikçiye masraf'], ['thirdPartyCost', 'Başkasına masraf']] as const).map(([a, ad]) => (parseNum(m[a]) === 0 || !m[a].trim() ? null : `${ad} ${m[a]} ${m.currency}`)),
    m.warrantyMonths.trim() ? `Garanti ${m.warrantyMonths} ay` : null, uygun ? null : 'Teknik şartlara uygun değil', m.note.trim() ? 'Not var' : null,
  ].filter((x) => x !== null);

  const kaydet = async () => {
    if (suruyor || kilit !== null) return;
    if (satirBozuk || METIN_ALANLARI.some(([a]) => bozuk(a))) { if (DIGER.some(bozuk)) digerAcikYaz(true); hataYaz(null); denemeYaz(deneme + 1); return; }
    // Fiyatlar boş teklif sanılarak yazıldı; araya giren teklifin fiyatını ve para birimini ezmesin.
    if (yeni && c.qid !== null) { hataYaz({ metin: 'Siz yazarken bu tedarikçiye teklif kaydedildi. Yazdıklarınız duruyor; pencereyi kapatıp kayıtlı teklifi açın.', kur: false }); return; }
    kaydedilenYaz(c); hataYaz(null);
    const s = await teklifleriKaydet(r, [pdf ? { ...taslak(), pdf } : taslak()]);
    kaydedilenYaz(null);
    if (s.hata !== null) { hataYaz({ metin: s.hata, kur: s.kurEksik === true }); if (s.kurEksik) { kuruArananYaz(kurGunu); denemeYaz(deneme + 1); } return; }
    toast(`${sutun.ad}: teklif kaydedildi.`);
    kapat();
  };
  const yapistir = (e: ClipboardEvent<HTMLFormElement>) => {
    const kap = (e.target as HTMLElement).closest<HTMLElement>('[data-hucre]');
    const tablo = kap === null || suruyor ? null : tabloYapistir(e);
    if (kap === null || tablo === null) return;
    const i0 = kalemler.findIndex((it) => it.id === kap.dataset.satir), j0 = SUTUNLAR.indexOf(kap.dataset.hucre as SutunAlani);
    tablo.forEach((hucreler, i) => {
      const it = kalemler[i0 + i];
      if (!it) return;
      satirDegis(it.id, Object.fromEntries(hucreler.flatMap((d, j) => { const a = SUTUNLAR[j0 + j]; return a ? [[a, d]] : []; })));
      if (j0 + hucreler.length > 1) kendiYaz((k) => ({ ...k, [it.id]: true }));
    });
    artanYaz({ satir: Math.max(0, i0 + tablo.length - kalemler.length), sutun: Math.max(0, j0 + Math.max(...tablo.map((x) => x.length)) - SUTUNLAR.length) });
  };
  const satirKutusu = (id: string, ad: string, a: SutunAlani, etiket: string, ek: object = {}) => {
    const h = satirHatasi(id, a);
    return <div data-sutun={a === 'fiyat' ? a : undefined} data-hucre={a} data-satir={id} className={a === 'fiyat' ? 'tk-tg-fiyat' : undefined}><Girdi etiket={etiket} aria-label={`${ad}: ${etiket.toLocaleLowerCase('tr')}`} inputMode="decimal" autoComplete="off" value={satir[id]![a]} readOnly={suruyor}
      hata={h === 'Birim fiyat yazın.' && deneme === 0 ? undefined : h} onChange={(e) => { satirDegis(id, { [a]: e.target.value }); }} {...ek} /></div>;
  };
  const genelGun = (v: string) => ({ placeholder: v.trim() ? `genel: ${v}` : undefined });
  const teslimatlar = (deger: string) => [...new Set([...(deger ? [deger] : []), ...DELIVERY])].map((d) => ({ deger: d, baslik: d }));
  const kalemSatiri = (it: RequestItem, i: number) => {
    if (istenmedi(r, sutun.firmaId, it.id)) return <li key={it.id}><i>{i + 1}</i><span className="tk-tg-ad"><small>{`${it.name}: bu tedarikçiden istenmedi`}</small></span></li>;
    const y = satir[it.id]!, tl = satirTL(it.id), f = tl === null ? null : vsLast(r, it, tl), alis = oncekiAlislar(r, it).at(-1), kiyassiz = alis ? kiyaslanamaz(it, alis) : null, uyari = f ? fiyatSapmasi(tl, f.last.unitTRY) : null;
    const kosullu = y.lead !== '' || y.pay !== '' || y.term !== '', acik = kendi[it.id] === true || satirHatasi(it.id, 'lead') !== undefined || satirHatasi(it.id, 'pay') !== undefined, tutar = x?.c.lines[it.id]?.line, tutarMetni = tutar === undefined ? '–' : money(tutar, m.currency);
    return (
      <li key={it.id} data-dolu={parseNum(y.fiyat) === null ? undefined : ''} data-uzun={tutarMetni.length > UZUN_TUTAR ? '' : undefined}>
        <i>{i + 1}</i>
        <span className="tk-tg-ad"><b>{it.name}</b><small>{[`${numIn(it.qty)} ${it.unit}`, alis ? `son alış ${money(alis.unitTRY)} (${fmtDate(alis.date)})` : null, kiyassiz === null ? null : `karşılaştırılamaz: ${kiyassiz}`].filter((z) => z !== null).join(' · ')}</small>{uyari !== null && <small data-uyari="">{uyari}</small>}</span>
        {satirKutusu(it.id, it.name, 'fiyat', 'Birim fiyat', { placeholder: '0,00', autoFocus: it.id === ilkKalem && kilit === null })}
        <span className="tk-tg-tutar"><b>{tutarMetni}</b>{f && <span className="tc-ozf-fark" data-yon={yonu(f.pct)} title="Son alışa göre"><b>{yuzde(f.pct)}</b></span>}</span>
        <button type="button" className="tk-tg-ac" aria-expanded={acik} aria-label={`${it.name}: ${kosullu ? 'kendi koşulu' : 'genel koşul'}`} data-dolu={kosullu ? '' : undefined} onClick={() => { kendiYaz({ ...kendi, [it.id]: !acik }); acilanYaz(acik ? null : it.id); }}><span>{kosullu ? <>Kendi<span className="tk-tg-uzun"> koşulu</span></> : <><span className="tk-tg-uzun">Genel </span>koşul</>}</span><Simge ad="chev-down" boyut="k" /></button>
        {acik && <div className="tk-tg-kendi">
          {satirKutusu(it.id, it.name, 'lead', 'Termin (gün)', { ...genelGun(m.leadDays), autoFocus: acilan === it.id })}
          {satirKutusu(it.id, it.name, 'pay', 'Vade (gün)', genelGun(m.payDays))}
          <Secim etiket="Teslimat türü" aria-label={`${it.name}: teslimat türü`} disabled={suruyor} value={y.term} bosSecenek="Genel koşul" secenekler={teslimatlar(y.term)} onChange={(e) => { satirDegis(it.id, { term: e.target.value }); }} />
        </div>}
      </li>
    );
  };
  const gunMetni = (a: 'leadDays' | 'payDays') => (alanHatasi('lead', m[a]) === null ? parseNum(m[a]) : null), termin = gunMetni('leadDays'), vade = m.payDays.trim() ? gunMetni('payDays') : 0;
  const getirilen = (a: MetinAlani) => yeni && okunan === null && !dokunulan.has(a);
  const kurGerek = doviz && (kurEksik || kurIstenir(m.currency as Currency, null, set, m.date || todayStr()));
  const satirlar: FormOzetSatiri[] = [
    ...(fiyatli ? [{ ad: 'Fiyatlar', deger: yazilanlar.length ? `${String(yazilanlar.length)}/${String(kalemler.length)}` : null, zorunlu: true, git: 'fiyat' }] : []),
    ...(fiyatli && kalemler.some((it) => oncekiAlislar(r, it).length > 0) ? [{ ad: 'Son alışa göre', deger: fark === null ? null : yuzde(fark), yon: yonu(fark ?? 0), git: 'fiyat' }] : []),
    ...(doviz ? [{ ad: 'Kur', deger: m.fxRate.trim() || (otomatik === null ? null : nfx.format(otomatik)), zorunlu: kurGerek, varsayilan: !m.fxRate.trim(), git: 'kur' }] : []),
    { ad: 'Termin', deger: termin === null ? null : `${String(termin)} gün (${fmtDate(terminTarihi(m.date || todayStr(), termin))})`, git: 'termin' },
    { ad: 'Vade', deger: vade === null ? null : vade === 0 ? 'Peşin' : `${String(vade)} gün`, varsayilan: getirilen('payDays'), git: 'vade' },
    { ad: 'Geçerlilik', deger: m.validUntil ? fmtDate(m.validUntil) : null, varsayilan: getirilen('validUntil'), git: 'gecerlilik' },
  ];
  const sonuc = hesap.yok === null && hesap.plan ? { sonuc: toplamMetni(hesap.plan.odenecek, karsilik(r, 'TRY', settings())), not: [`${String(hesap.sayisi)}/${String(r.items.length)} kalem`, 'KDV hariç', ...odenecekNotlari(hesap.plan)].join(' · ') } : { sonuc: '–', not: hesap.yok ?? 'kur yazınca hesaplanır' };
  // Para birimi o günün işidir, kopyalanmaz; kişinin seçtiği teslimat türü de korunur.
  const sonuAl = () => { if (son) degis({ ...(son.leadDays === null ? {} : { leadDays: numIn(son.leadDays) }), payDays: numIn(son.payDays || 0), ...(dokunulan.has('deliveryTerm') || !son.deliveryTerm ? {} : { deliveryTerm: son.deliveryTerm }) }); };
  return (
    <Pencere acik tur="yan" formlu kapat={kapat} baslik={yeni ? 'Teklif gir' : 'Teklif koşulları'} altBaslik={[sutun.ad, r.no].filter(Boolean).join(' · ')} simge="lira" degisti={JSON.stringify([m, satir, dahil, uygun]) !== ilkHal}>
      <OzetliForm ozet={{ baslik: 'Ödenecek tutar', ...sonuc, satirlar }} gonder={() => { void kaydet(); }} vazgec={kapat} suruyor={suruyor} kapali={kilit !== null} onPaste={yapistir}>
        {kilit !== null && <div className="tc-ozf-sabit"><Bant ton="uyari">{kilit}</Bant></div>}
        <FormHatasi hata={hata?.metin ?? null} deneme={deneme} />
        {pdf && <Bant ton="bilgi">{`${pdf.ad} teklifle birlikte kaydedilir.`}</Bant>}
        {okunan && <Bant ton="bilgi">PDF’ten okunan değerler; kontrol edip kaydedin. Kaydedince PDF teklife eklenir.</Bant>}
        {fiyatli && <FormKarti simge="tag" baslik="Birim fiyatlar" not={`${m.currency}, KDV hariç. Fiyatı boş kalan kalem teklife girmez.`}>
          {artan.satir > 0 && <Bant ton="uyari">{`Yapıştırılan son ${String(artan.satir)} satır yazılmadı: kalem sayısından fazla.`}</Bant>}
          {artan.sutun > 0 && <Bant ton="uyari">{`Yapıştırılan son ${String(artan.sutun)} sütun yazılmadı: sıra fiyat, termin, vade.`}</Bant>}
          <ol className="tk-tg-kalemler" data-git="fiyat">{r.items.map(kalemSatiri)}</ol>
        </FormKarti>}
        <FormKarti simge="calendar" baslik={fiyatli ? 'Genel koşullar' : 'Koşullar'} not="Termin teklif tarihinden sayılır."
          eylem={son ? <button type="button" className="tc-ozf-doldur" disabled={suruyor} onClick={sonuAl}><Simge ad="clock" boyut="k" /><span>Son teklifteki koşullar <small>{[fmtDate(son.date), son.leadDays === null ? 'termin yok' : `${String(son.leadDays)} gün termin`, son.payDays ? `${String(son.payDays)} gün vade` : 'peşin'].join(' · ')}</small></span></button> : undefined}>
          <div className="tk-tg-kosullar">
            <div data-git="termin" data-sutun-sonrasi=""><HizliGirdi etiket="Termin" birim="gün" deger={m.leadDays} okunur={suruyor} hazir={TERMINLER} hata={bozuk('leadDays') ? 'Sayı yazın.' : undefined} {...kendiNotu(kendiKosulundaKalan(c, 'lead'), 'termininde')} yaz={(leadDays) => { degis({ leadDays }); }} /></div>
            <div data-git="vade"><HizliGirdi etiket="Vade" birim="gün" deger={m.payDays} okunur={suruyor} hazir={VADELER} hata={bozuk('payDays') ? 'Sayı yazın.' : undefined} {...kendiNotu(kendiKosulundaKalan(c, 'pay'), 'vadesinde')} yaz={(payDays) => { degis({ payDays }); }} /></div>
            <ParcaliSecim etiket="Para birimi" deger={m.currency} secenekler={PARA} kapali={suruyor} yaz={(currency) => { degis({ currency, fxRate: currency === c.currency ? metinleri(c).fxRate : '' }); }} />
            <Secim etiket="Teslimat türü" disabled={suruyor} value={m.deliveryTerm} bosSecenek="Belirtilmedi" secenekler={teslimatlar(m.deliveryTerm)} {...kendiNotu(kendiKosulundaKalan(c, 'term'), 'teslimat türünde')} onChange={yaz('deliveryTerm')} />
            <div className="tk-tg-tarihler">
              {doviz && <div data-git="kur">{sayi('fxRate', `Teklif günü kuru (1 ${m.currency})`, { required: kurGerek, placeholder: otomatik === null ? undefined : `boşsa ${nfx.format(otomatik)}`,
                ...(m.fxRate.trim() || otomatik !== null ? {} : kurEksik ? { hata: KUR_ILETISI } : kurGerek ? {} : { ipucu: KUR_IPUCU }) })}</div>}
              <TerminTarihi baz={m.date || todayStr()} gun={m.leadDays} okunur={suruyor} ipucu="" yaz={(leadDays) => { degis({ leadDays }); }} />
              {tarih('date', 'Teklif tarihi')}
              <div data-git="gecerlilik">{tarih('validUntil', 'Geçerlilik')}</div>
            </div>
          </div>
        </FormKarti>
        <FormBolmesi baslik="Diğer koşullar" ozet={ozet.length ? ozet.join(' · ') : 'avans, iskonto, nakliye, masraf, garanti, not'} dolu={ozet.length > 0} acik={digerAcik} acikYaz={digerAcikYaz}>
          <div className="tk-tg-diger">
            {sayi('advancePct', 'Avans', { birim: '%' })}
            {sayi('discountPct', 'Genel iskonto', { birim: '%' })}
            {sayi('warrantyMonths', 'Garanti', { birim: 'ay' })}
            <div>{sayi('shipping', 'Nakliye', { birim: m.currency, disabled: dahil, ...(dahil ? { value: '' } : {}) })}<IsaretKutusu etiket="Nakliye fiyata dahil" checked={dahil} disabled={suruyor} onChange={(e) => { dahilYaz(e.target.checked); }} /></div>
            {sayi('otherCost', 'Tedarikçiye ödenen masraf', { birim: m.currency })}
            {sayi('thirdPartyCost', 'Başkasına ödenen masraf', { birim: m.currency, ipucu: 'Gümrükçü gibi; siparişe girmez, maliyete girer' })}
            <IsaretKutusu etiket="Teknik şartlara uygun" checked={uygun} disabled={suruyor} onChange={(e) => { uygunYaz(e.target.checked); }} />
            <div data-tam=""><Girdi etiket="Not" maxLength={500} value={m.note} readOnly={suruyor} onChange={yaz('note')} /></div>
          </div>
        </FormBolmesi>
      </OzetliForm>
    </Pencere>
  );
}
