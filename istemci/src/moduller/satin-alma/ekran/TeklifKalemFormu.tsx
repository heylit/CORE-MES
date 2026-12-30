import { useState } from 'react';
import { useTelefon } from '../../../ortak/arayuz/telefon.ts';
import { Bant, Dugme, Girdi, IsaretKutusu, Pencere, Rozet, Secim, Simge } from '../../../ortak/arayuz/index.ts';
import { evaluate, itemCost, itemLineCost, kaydedilecekKur, kiyaslanamaz, KUR_ILETISI, KUR_IPUCU, kurIstenir, kurVar, odenecekTutar, oncekiAlislar, otomatikKur, vadeDusulmus } from '../merkez/calc.ts';
import { DELIVERY } from '../merkez/constants.ts';
import { karsilik } from '../merkez/karsilik.ts';
import { backend, settings } from '../merkez/store.ts';
import { teklifleriKaydet } from '../merkez/teklif-kaydi.ts';
import { birimTL, fiyatSapmasi, type TeklifSutunu } from '../merkez/teklif-sutunlari.ts';
import { alanHatasi, ALAN_ADI, hepsineUygula, KALEM_ALANLARI, kalemleriYaz, kalemYazimi, kosuluDegisenler, teklifTaslagi, type KalemAlani, type KalemYazimi } from '../merkez/teklif-yazimi.ts';
import { CURRENCIES, type Currency, type PurchaseRequest, type RequestItem } from '../merkez/tipler.ts';
import { sutunTeklifi } from '../merkez/toplu-teklif.ts';
import { toast } from '../merkez/ui.ts';
import { fmtDate, money, nfx, numIn, parseNum, todayStr } from '../merkez/util.ts';
import { FormHatasi } from './FormHatasi.tsx';
import { ParaTutari } from './TeklifHucresi.tsx';
import { TerminTarihi } from './TerminTarihi.tsx';

/**
 * Tek hücrenin formu: bir kalem, bir teklif. Sonuç yazarken görünür; Önceki ve Sonraki aynı tedarikçinin öteki kalemlerine kaydedip geçer.
 * Kayıt sürerken yazı ve geçiş durur: cevap gelmeden yazılan değer yenilenen kayıtla ezilmesin.
 */
export function TeklifKalemFormu({ r, sutun, sutunlar, kalem, secili, kilit, secimiYaz, git, kapat }: {
  r: PurchaseRequest; sutun: TeklifSutunu; sutunlar: readonly TeklifSutunu[]; kalem: RequestItem; secili: boolean;
  /** Dolu ise form yalnız okunur; nedeni üstte yazar. */
  kilit: string | null;
  /** Kalemi teklife verir; verilemiyorsa nedenini döner. */
  secimiYaz: (r: PurchaseRequest, teklifId: string) => string | null; git: (kalemId: string) => void; kapat: () => void;
}) {
  const set = settings(), c = teklifTaslagi(sutun.q, sutun.firmaId, sutun.ad, set), yeni = Object.keys(c.prices).length === 0;
  const items = r.items, sira = items.findIndex((x) => x.id === kalem.id), ilk = kalemYazimi(c, kalem.id);
  const [y, yYaz] = useState<KalemYazimi>(ilk);
  const [para, paraYaz] = useState<{ currency: Currency; kur: string }>({ currency: c.currency, kur: numIn(c.fxRate) });
  const [hepsine, hepsineYaz] = useState(false);
  const [deneme, denemeYaz] = useState(0);
  const [suruyor, suruyorYaz] = useState(false);
  const [kuruAranan, kuruArananYaz] = useState<Currency | null>(null);
  // `kur`: ret kurun yokluğundandır; para birimi, kur ya da tarih değişince geçersizdir.
  const [hata, hataYaz] = useState<{ metin: string; kur: boolean } | null>(null);
  const kurHatasiniSil = () => { hataYaz((e) => (e?.kur ? null : e)); };
  const telefon = useTelefon(), teklifGunu = c.date || todayStr(), sonAlis = oncekiAlislar(r, kalem).at(-1) ?? null;
  const okunur = kilit !== null, durur = okunur || suruyor;
  const degisti = hepsine || KALEM_ALANLARI.some((a) => y[a] !== ilk[a]);
  const alanIletisi = (a: KalemAlani) => alanHatasi(a, y[a]) ?? (deneme > 0 && a === 'fiyat' && !y.fiyat.trim() ? 'Birim fiyat yazın.' : undefined);
  const gecerli = KALEM_ALANLARI.every((a) => alanHatasi(a, y[a]) === null);
  const taban = yeni ? { ...c, currency: para.currency, fxRate: parseNum(para.kur) } : c;
  const yazilan = gecerli ? kalemleriYaz(taban, items, { [kalem.id]: y }) : taban, n = hepsine && gecerli ? hepsineUygula(yazilan, y) : yazilan;
  const ezilen = kosuluDegisenler(c, n).filter((id) => id !== kalem.id).length;
  const taslakQ = { ...sutunTeklifi(n), fxRate: kaydedilecekKur(n.currency, n.fxRate, set, n.date || todayStr()) };
  // Hesap kimlikle saklanır; taslak kayıtlı talebin sonucunu almasın diye kimliği içeriğidir.
  const ev = evaluate({ ...r, id: `${r.id}~${kalem.id}~${sutun.anahtar}~${String(hepsine)}~${JSON.stringify([y, para])}`, quotes: [...r.quotes.filter((x) => x.id !== taslakQ.id), taslakQ] });
  const sirali = sutunlar.flatMap((s) => {
    const x = ev.all.find((z) => z.q.id === (s.anahtar === sutun.anahtar ? taslakQ.id : s.q?.id)), u = x && kurVar(r, x.q) ? itemCost(x, kalem) : null;
    return x && u !== null ? [{ s, x, u }] : [];
  }).sort((a, b) => a.u - b.u);
  const yer = sirali.findIndex((x) => x.s.anahtar === sutun.anahtar), bu = sirali[yer], odenecek = bu ? odenecekTutar(bu.x, kalem) : null, enPahali = Math.max(...sirali.map((x) => x.u), 1);
  const tutarYok = !gecerli ? 'hatalı kutu düzelince hesaplanır' : n.prices[kalem.id] !== undefined && !kurVar(r, taslakQ) ? 'kur yazınca hesaplanır' : 'fiyat yazınca hesaplanır';
  const kiyassiz = sonAlis ? kiyaslanamaz(kalem, sonAlis) : null, sapma = fiyatSapmasi(bu ? birimTL(bu.x, kalem.id) : null, sonAlis && kiyassiz === null ? sonAlis.unitTRY : null);
  const yaz = async (sonra: 'kapat' | 'sec' | 'geri' | 'ileri') => {
    if (suruyor) return;
    const gecis = sonra === 'geri' || sonra === 'ileri', gec = () => { if (gecis) git(items[sira + (sonra === 'ileri' ? 1 : -1)]!.id); else kapat(); };
    if (gecis && (okunur || !degisti)) { gec(); return; }
    if (okunur) return;
    // Fiyatı olan kalemde boş fiyat teklifi geri alır; hiç fiyatı olmayanda boş kayıt yapılmaz.
    if (!gecerli || (!y.fiyat.trim() && (sonra === 'sec' || !ilk.fiyat))) { hataYaz(null); denemeYaz(deneme + 1); return; }
    suruyorYaz(true); hataYaz(null);
    const s = await teklifleriKaydet(r, [n]);
    suruyorYaz(false);
    if (s.hata !== null) { hataYaz({ metin: s.hata, kur: s.kurEksik === true }); if (s.kurEksik) { kuruArananYaz(n.currency); denemeYaz(deneme + 1); } return; }
    const qid = s.kimlikler[0];
    const secilmedi = sonra === 'sec' && qid ? secimiYaz(s.talep, qid) : null;
    if (secilmedi !== null) toast(`${sutun.ad}: ${degisti ? 'teklif kaydedildi, seçilmedi' : 'seçilmedi'}. ${secilmedi}.`);
    else if (degisti) toast(`${sutun.ad}: teklif kaydedildi.`);
    gec();
  };
  const alan = (a: KalemAlani, etiket: string, ek: object = {}) => <Girdi etiket={etiket} inputMode="decimal" autoComplete="off" value={y[a]} readOnly={durur} hata={okunur ? undefined : alanIletisi(a)} onChange={(e) => { yYaz({ ...y, [a]: e.target.value }); }} {...ek} />;
  // Kendi değeri olmayan kalemde teklifin geneli soluk durur; boş kutu "genel gibi" demektir, 0 gün vade peşindir.
  const gun = (g: number | null, bos: string) => (yeni ? undefined : { placeholder: g === null ? bos : `genel: ${String(g)}` });
  const otomatik = para.currency === 'TRY' ? null : otomatikKur(para.currency, teklifGunu, set);
  const kurEksik = kuruAranan === para.currency, kurGerek = kurEksik || kurIstenir(para.currency, null, set, teklifGunu);
  const eskiFiyatli = sutun.q?.talepDegisimi?.[kalem.id] === 'fiyat';
  return (
    <Pencere acik kapat={kapat} baslik={`${kalem.name} · ${sutun.ad}`}
      alt={okunur ? <Dugme tur="birincil" onClick={kapat}>Kapat</Dugme> : <>{!telefon && <Dugme onClick={kapat}>Vazgeç</Dugme>}{!secili && <Dugme simge="check" disabled={suruyor} onClick={() => { void yaz('sec'); }}>Kaydet ve seç</Dugme>}<Dugme tur="birincil" yukleniyor={suruyor} onClick={() => { void yaz('kapat'); }}>Kaydet</Dugme></>}>
      <form className="tk-kf tk-kf-kalem" onSubmit={(e) => { e.preventDefault(); void yaz('kapat'); }}>
        <div className="tk-kf-gez">
          <Dugme simge="chev-left" disabled={sira <= 0 || suruyor} onClick={() => { void yaz('geri'); }}>{degisti && !okunur ? 'Kaydet, önceki' : 'Önceki kalem'}</Dugme>
          <small>{`${String(sira + 1)}/${String(items.length)}`}</small>
          <Dugme simge="chev-right" disabled={sira >= items.length - 1 || suruyor} onClick={() => { void yaz('ileri'); }}>{degisti && !okunur ? 'Kaydet, sonraki' : 'Sonraki kalem'}</Dugme>
        </div>
        {okunur && <Bant ton="bilgi">{degisti ? `${kilit} Yazdığınız kaydedilmez.` : kilit}</Bant>}
        <FormHatasi hata={hata?.metin ?? null} deneme={deneme} />
        {eskiFiyatli && !okunur && <Bant ton="uyari" baslik="Talep değişti" eylem={<Dugme disabled={suruyor} onClick={() => { void backend.fiyatGecerli(r.id, sutun.q!.id, [kalem.id]).then((tamam) => { if (tamam) { toast('Eski fiyat geçerli sayıldı'); kapat(); } }); }}>Eski fiyat geçerli</Dugme>}>
          Bu fiyat talebin eski hâline verildi. Yeni fiyatı yazın ya da tedarikçi onayladıysa eski fiyatı geçerli sayın.</Bant>}
        <div className="tk-kf-kutular">
          <span><small>Miktar</small><b>{`${numIn(kalem.qty)} ${kalem.unit}`}</b></span>
          <span><small>Son alış</small><b>{sonAlis ? money(sonAlis.unitTRY) : 'yok'}</b>{sonAlis && <small title={sonAlis.supplier}>{`${fmtDate(sonAlis.date)} · ${sonAlis.supplier}`}</small>}{kiyassiz !== null && <small data-uyari="">{`Karşılaştırılamaz: ${kiyassiz}`}</small>}</span>
          <span data-ana=""><small>Toplam</small>{odenecek === null ? <b>–</b> : <ParaTutari tl={odenecek} birim={bu!.x.q.currency} kur={bu!.x.c.rate} k={karsilik(r, 'TRY', set)} />}<small>{odenecek === null ? tutarYok : ['KDV hariç', vadeDusulmus(odenecek, itemLineCost(bu!.x, kalem) ?? odenecek)].filter(Boolean).join('; ')}</small></span>
        </div>
        <div className="tk-kf-iki">
          <div className="tk-kf-alanlar">
            {yeni && <Secim etiket="Para birimi" disabled={durur} value={para.currency} secenekler={CURRENCIES.map((x) => ({ deger: x, baslik: x }))} onChange={(e) => { paraYaz({ currency: e.target.value as Currency, kur: '' }); kurHatasiniSil(); }} />}
            {yeni && para.currency !== 'TRY' && <Girdi etiket={`Teklif günü kuru (1 ${para.currency})`} inputMode="decimal" value={para.kur} readOnly={durur} required={kurGerek}
              {...(para.kur.trim() || otomatik !== null ? {} : kurEksik ? { hata: KUR_ILETISI } : kurGerek ? {} : { ipucu: KUR_IPUCU })}
              placeholder={otomatik === null ? undefined : `boşsa ${nfx.format(otomatik)}`} onChange={(e) => { paraYaz({ ...para, kur: e.target.value }); kurHatasiniSil(); }} />}
            {alan('fiyat', `Birim fiyat (${n.currency})`, { autoFocus: !okunur, required: true, ...(sapma === null ? {} : { ipucu: sapma }) })}
            {alan('isk', ALAN_ADI.isk)}
            {alan('lead', ALAN_ADI.lead, gun(c.leadDays, 'genel: yok'))}
            <TerminTarihi baz={teklifGunu} gun={y.lead} okunur={durur} yaz={(lead) => { yYaz({ ...y, lead }); }} />
            {alan('pay', ALAN_ADI.pay, { ...gun(c.payDays || 0, ''), ipucu: yeni ? '0 ya da boş: peşin' : '0: peşin, boş: teklifin geneli' })}
            <Secim etiket={ALAN_ADI.term} disabled={durur} value={y.term} onChange={(e) => { yYaz({ ...y, term: e.target.value }); }}
              secenekler={[{ deger: '', baslik: `${yeni ? '' : 'Genel: '}${c.deliveryTerm || 'belirtilmedi'}` }, ...[...new Set([...(y.term ? [y.term] : []), ...DELIVERY])].filter((x) => x !== c.deliveryTerm).map((x) => ({ deger: x, baslik: x }))]} />
            {alan('min', `En az miktar (${kalem.unit})`)}
            {!yeni && !okunur && items.length > 1 && <div data-tam=""><IsaretKutusu etiket={`Termin, vade ve teslimat türünü bu teklifin bütün kalemlerine uygula`} checked={hepsine} disabled={suruyor} onChange={(e) => { hepsineYaz(e.target.checked); }} />
              {hepsine && <small>{ezilen ? `${String(ezilen)} kalemin değeri değişir.` : 'Değeri değişen başka kalem yok.'}</small>}</div>}
          </div>
          {sirali.length > 0 && <section className="tk-kf-sira" aria-label="Bu kalemin teklifleri">
            <h3>Bu kalemin teklifleri{bu && sirali.length > 1 ? <Rozet ton={yer === 0 ? 'tamam' : 'bilgi'}>{yer === 0 ? 'En uygun' : `${String(yer + 1)}. sırada`}</Rozet> : null}</h3>
            <ul>{sirali.map((x) => <li key={x.s.anahtar} data-bu={x.s.anahtar === sutun.anahtar ? '' : undefined}><span>{x.s.anahtar === sutun.anahtar && <Simge ad="edit" boyut="k" />}<span title={x.s.ad}>{x.s.ad}</span></span><meter min={0} max={enPahali} value={x.u} aria-label={`${x.s.ad} birim maliyet`} /><b>{money(x.u)}</b></li>)}</ul>
            <small>Birim TL; iskonto ve vade düşülmüş, KDV hariç.</small>
          </section>}
        </div>
        <button type="submit" hidden />
      </form>
    </Pencere>
  );
}
