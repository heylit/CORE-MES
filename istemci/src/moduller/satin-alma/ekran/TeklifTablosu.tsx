import { useImperativeHandle, useState, type Ref } from 'react';
import { Bant, Dugme, HucreTablosu, Pencere, Simge, type HucreTabloSutunu, type TabloMesaji, type YazmaOlayi } from '../../../ortak/arayuz/index.ts';
import { useAyrilmaUyarisi } from '../../../ortak/rota/ayrilma-uyarisi.tsx';
import { kaydedilecekKur, kiyaslanamaz, kurIstenir, oncekiAlislar } from '../merkez/calc.ts';
import { DELIVERY } from '../merkez/constants.ts';
import { karsilik, karsiTutar } from '../merkez/karsilik.ts';
import { settings } from '../merkez/store.ts';
import { teklifleriKaydet } from '../merkez/teklif-kaydi.ts';
import { fiyatSapmasi, type TeklifSutunu } from '../merkez/teklif-sutunlari.ts';
import { ALAN_ADI, alanHatasi, BOS_KALEM, gecerliKosul, istenmedi, KALEM_ALANLARI, kalemleriYaz, kalemYazimi, teklifTaslagi, type KalemAlani, type KalemYazimi } from '../merkez/teklif-yazimi.ts';
import { CURRENCIES, type Currency, type PurchaseRequest, type RequestItem } from '../merkez/tipler.ts';
import { toast } from '../merkez/ui.ts';
import { money, numIn, parseNum, todayStr } from '../merkez/util.ts';

/** Görünümden çıkma isteği: kaydedilmemiş hücre varsa sorar. */
export interface TabloKolu { cik: () => void }
interface TabloSatiri { id: string; s: TeklifSutunu; it: RequestItem | null }
interface Para { currency: Currency; kur: string }
const kimlik = (sutun: string, kalem: string) => `${sutun}|${kalem}`;

/** Toplu giriş: malzeme ve rota tablolarının aynısı. Her teklif kendi bölümünde; Excel'den kopyalanan blok o bölüme yapışır, tek Kaydet hepsini yazar. */
export function TeklifTablosu({ kol, r, kilit, sutunlar: teklifler, yalniz, yalnizYaz, kosulAc, kapat }: {
  kol?: Ref<TabloKolu>; r: PurchaseRequest; /** Dolu ise yazma durur; yazılanlar kalır, nedeni üstte yazar. */ kilit: string | null; sutunlar: readonly TeklifSutunu[]; yalniz: string | null; yalnizYaz: (anahtar: string | null) => void; kosulAc: (anahtar: string) => void; kapat: () => void;
}) {
  const set = settings(), k = karsilik(r, 'TRY', set);
  const taslaklar = new Map(teklifler.map((s) => [s.anahtar, teklifTaslagi(s.q, s.firmaId, s.ad, set)] as const));
  const butun = teklifler.flatMap((s) => r.items.map((it) => ({ s, it, id: kimlik(s.anahtar, it.id) })));
  const kayitli = new Map(butun.map((x) => [x.id, kalemYazimi(taslaklar.get(x.s.anahtar), x.it.id)] as const));
  // Yalnız değişen hücreler tutulur: koşullar penceresinde kaydedilen teklif, yazılmakta olan taslağı ezmez.
  const [gecmis, gecmisYaz] = useState<{ adimlar: readonly Record<string, string>[]; yer: number }>({ adimlar: [{}], yer: 0 });
  const [paralar, paralarYaz] = useState<Record<string, Para>>({});
  const [mesaj, mesajYaz] = useState<TabloMesaji | null>(null);
  const [suruyor, suruyorYaz] = useState(false);
  const [hata, hataYaz] = useState<string | null>(null);
  const [cikis, cikisYaz] = useState(false);
  const degisen = gecmis.adimlar[gecmis.yer]!;
  const kayittaki = (satir: string, a: KalemAlani) => (kayitli.get(satir) ?? BOS_KALEM)[a];
  const deger = (satir: string, a: KalemAlani) => degisen[`${satir}|${a}`] ?? kayittaki(satir, a);
  const degistiMi = (satir: string, a: KalemAlani) => deger(satir, a) !== kayittaki(satir, a);
  const satirDegisti = (satir: string) => KALEM_ALANLARI.some((a) => degistiMi(satir, a));
  const yazimi = (satir: string) => Object.fromEntries(KALEM_ALANLARI.map((a) => [a, deger(satir, a)])) as unknown as KalemYazimi;
  const gorunen = teklifler.filter((s) => yalniz === null || s.anahtar === yalniz);
  const satirlar: TabloSatiri[] = gorunen.flatMap((s) => [{ id: s.anahtar, s, it: null }, ...r.items.map((it) => ({ id: kimlik(s.anahtar, it.id), s, it }))]);
  const sayi = butun.reduce((t, x) => t + KALEM_ALANLARI.filter((a) => degistiMi(x.id, a)).length, 0);
  useAyrilmaUyarisi('Toplu teklif girişi', sayi > 0);
  const cik = () => { if (sayi) cikisYaz(true); else kapat(); };
  useImperativeHandle(kol, () => ({ cik }));
  // Fiyatı olmayan satıra yazılan koşul kaydedilemez; sessizce düşmesin diye kayıttan önce söylenir.
  const fiyatsiz = butun.find((x) => satirDegisti(x.id) && !deger(x.id, 'fiyat').trim() && KALEM_ALANLARI.some((a) => a !== 'fiyat' && degistiMi(x.id, a) && deger(x.id, a).trim() !== ''));
  const yeniMi = (s: TeklifSutunu) => Object.keys(taslaklar.get(s.anahtar)!.prices).length === 0;
  const parasi = (s: TeklifSutunu): Currency => (yeniMi(s) ? paralar[s.anahtar]?.currency : undefined) ?? taslaklar.get(s.anahtar)!.currency;
  const kuru = (s: TeklifSutunu) => { const c = taslaklar.get(s.anahtar)!; return kaydedilecekKur(parasi(s), yeniMi(s) ? parseNum(paralar[s.anahtar]?.kur ?? '') : c.fxRate, set, c.date || todayStr()); };
  const tutar = (x: TabloSatiri) => { const f = x.it ? parseNum(deger(x.id, 'fiyat')) : null; return x.it === null || f === null ? null : f * (1 - (parseNum(deger(x.id, 'isk')) ?? 0) / 100) * Math.max(x.it.qty ?? 0, parseNum(deger(x.id, 'min')) ?? 0); };
  const oku = (x: TabloSatiri, sutun: string): string => {
    if (!x.it) return '';
    if (sutun === 'kalem') return x.it.name;
    if (sutun === 'miktar') return `${numIn(x.it.qty)} ${x.it.unit}`;
    if (sutun === 'son') { const e = oncekiAlislar(r, x.it).at(-1); return e ? money(e.unitTRY) : ''; }
    if (sutun === 'tutar') { const t = tutar(x), kur = kuru(x.s), o = t === null || kur === null ? null : karsiTutar(t * kur, parasi(x.s), k); return t === null ? '' : `${money(t, parasi(x.s))}${o ? ` (${o.metin})` : ''}`; }
    return deger(x.id, sutun as KalemAlani);
  };
  const sapmasi = (x: TabloSatiri): string | null => {
    const e = x.it ? oncekiAlislar(r, x.it).at(-1) : undefined, f = x.it && e && kiyaslanamaz(x.it, e) === null ? parseNum(deger(x.id, 'fiyat')) : null;
    if (f === null) return null;
    const c = taslaklar.get(x.s.anahtar)!, kur = kuru(x.s);
    return kur === null ? null : fiyatSapmasi(f * kur * (1 - (parseNum(deger(x.id, 'isk')) ?? 0) / 100) * (1 - (c.discountPct || 0) / 100), e!.unitTRY);
  };
  const hucreAdi = (h: { satir: string; sutun: string }) => { const x = butun.find((y) => y.id === h.satir); return `${x ? `${x.s.ad}, ${x.it.name}` : ''}, ${ALAN_ADI[h.sutun as KalemAlani] ?? h.sutun}`; };
  const degistir = (o: YazmaOlayi) => {
    if (o.hucreler.length) gecmisYaz({ adimlar: [...gecmis.adimlar.slice(0, gecmis.yer + 1), { ...degisen, ...Object.fromEntries(o.hucreler.map((h) => [`${h.satir}|${h.sutun}`, h.deger])) }], yer: gecmis.yer + 1 });
    hataYaz(null);
    const tasan = o.sigmayanSatir + o.yeniSatirlar.length, yazildi = `${String(o.hucreler.length)} hücre yazıldı`;
    if (tasan || o.yazilmayan.length) {
      mesajYaz({ tur: 'uyari', geriAlinir: o.hucreler.length > 0, metin: [yazildi, tasan ? `${String(tasan)} satır talepte olmadığı için alınmadı` : '',
        o.yazilmayan.length ? `${String(o.yazilmayan.length)} hücre yazılmadı (${o.yazilmayan.slice(0, 2).map(hucreAdi).join('; ')}): ${o.yazilmayan[0]!.neden}` : ''].filter(Boolean).join(', ') });
    } else mesajYaz(o.hucreler.length > 1 ? { tur: 'bilgi', metin: yazildi, geriAlinir: true } : null);
  };
  const kaydet = async () => {
    if (fiyatsiz) { hataYaz(`${fiyatsiz.s.ad}, ${fiyatsiz.it.name}: birim fiyat yazın ya da satırın öteki değerlerini silin.`); return; }
    const degisenler = teklifler.filter((s) => r.items.some((it) => satirDegisti(kimlik(s.anahtar, it.id))));
    const cols = degisenler.map((s) => {
      const c = taslaklar.get(s.anahtar)!, p = yeniMi(s) ? paralar[s.anahtar] : undefined;
      return kalemleriYaz(p ? { ...c, currency: p.currency, fxRate: parseNum(p.kur) } : c, r.items, Object.fromEntries(r.items.map((it) => [it.id, kimlik(s.anahtar, it.id)] as const).filter(([, id]) => satirDegisti(id)).map(([id, satir]) => [id, yazimi(satir)])));
    });
    suruyorYaz(true); hataYaz(null);
    const s = await teklifleriKaydet(r, cols, (i) => degisenler[i]?.ad ?? '');
    suruyorYaz(false);
    if (s.hata !== null) { hataYaz(s.hata); return; }
    toast(`${String(degisenler.length)} tedarikçinin teklifi kaydedildi`);
    kapat();
  };
  const sayiSutunu = (a: KalemAlani, baslik: string, en: number, esAdlar: readonly string[]): HucreTabloSutunu<TabloSatiri> => ({ anahtar: a, baslik, ipucu: ALAN_ADI[a], en, sag: true, sayi: true, esAdlar });
  const sutunlar: HucreTabloSutunu<TabloSatiri>[] = [
    { anahtar: 'kalem', baslik: 'Kalem', en: 162, sabit: true, kilitli: true, esAdlar: ['malzeme', 'ürün'] }, { anahtar: 'miktar', baslik: 'Miktar', en: 84, sag: true, kilitli: true }, { anahtar: 'son', baslik: 'Son alış', en: 110, sag: true, kilitli: true },
    sayiSutunu('fiyat', 'Birim fiyat', 104, ['fiyat', 'b.fiyat', 'birim fiyatı']), sayiSutunu('lead', 'Termin', 72, ['termin (gün)', 'teslim süresi']), sayiSutunu('pay', 'Vade', 66, ['vade (gün)', 'ödeme vadesi']),
    { anahtar: 'term', baslik: ALAN_ADI.term, en: 132, serbest: true, esAdlar: ['teslim şekli', 'teslimat'] }, sayiSutunu('isk', 'İsk. %', 66, ['iskonto', 'iskonto %', 'isk']), sayiSutunu('min', 'En az', 70, ['en az miktar', 'min']),
    { anahtar: 'tutar', baslik: 'Toplam', en: 196, sag: true, kilitli: true },
  ];
  const genel = (x: TabloSatiri, a: KalemAlani): string | null => {
    const c = taslaklar.get(x.s.anahtar)!, k = gecerliKosul({ ...c, lineTerms: {} }, '');
    if (yeniMi(x.s) || !deger(x.id, 'fiyat')) return null;
    return a === 'lead' ? (k.lead === null ? null : String(k.lead)) : a === 'pay' ? String(k.pay) : a === 'term' ? k.term || null : null;
  };
  const bolum = (s: TeklifSutunu) => {
    const c = taslaklar.get(s.anahtar)!, p = paralar[s.anahtar] ?? { currency: c.currency, kur: '' };
    const paraYaz = (y: Partial<Para>) => { paralarYaz({ ...paralar, [s.anahtar]: { ...p, ...y } }); };
    return <span className="tk-toplu-firma"><Simge ad="truck" boyut="k" /><b>{s.ad}</b>
      {yeniMi(s) ? <>
        <select className="tc-alan-kutu" aria-label={`${s.ad}: para birimi`} value={p.currency} onChange={(e) => { paraYaz({ currency: e.target.value as Currency, kur: '' }); }}>{CURRENCIES.map((x) => <option key={x}>{x}</option>)}</select>
        {p.currency !== 'TRY' && <input className="tc-alan-kutu" inputMode="decimal" aria-label={`${s.ad}: teklif günü kuru`} placeholder={kurIstenir(p.currency, null, set, todayStr()) ? 'kur (zorunlu)' : 'kur (boşsa finanstan)'} value={p.kur} onChange={(e) => { paraYaz({ kur: e.target.value }); }} />}
        <small>ilk yazılan kalemin koşulu ötekilere de geçer</small>
      </> : <small>{[c.currency, c.deliveryIncluded ? 'nakliye dahil' : `nakliye ${numIn(c.shipping) || '0'}`, c.discountPct ? `genel iskonto %${numIn(c.discountPct)}` : '', c.advancePct ? `avans %${numIn(c.advancePct)}` : ''].filter(Boolean).join(' · ')}</small>}
      <button type="button" aria-label={`${s.ad}: teklif koşulları`} onClick={() => { kosulAc(s.anahtar); }}>Koşullar</button></span>;
  };
  return (
    <div className="tk-toplu">
      <div className="tk-suz" role="group" aria-label="Tedarikçi süz">
        <button type="button" aria-pressed={yalniz === null} onClick={() => { yalnizYaz(null); }}>Hepsi</button>
        {teklifler.map((s) => <button key={s.anahtar} type="button" aria-pressed={yalniz === s.anahtar} onClick={() => { yalnizYaz(s.anahtar); }}>{s.ad}<small>{`${String(r.items.filter((it) => deger(kimlik(s.anahtar, it.id), 'fiyat').trim()).length)}/${String(r.items.length)}`}</small></button>)}
      </div>
      {kilit !== null && <Bant ton="uyari">{kilit}</Bant>}
      {hata && <Bant ton="hata">{hata}</Bant>}
      <HucreTablosu<TabloSatiri> etiket="Toplu teklif girişi" satirlar={satirlar} kimlik={(x) => x.id} sutunlar={sutunlar} oku={oku} yazabilir={!suruyor && kilit === null} degistir={degistir} grup={(x) => x.s.anahtar} yeniSatirSiniri={0}
        araSatir={(x) => (x.it ? null : bolum(x.s))}
        coz={(x, sutun, metin) => {
          if (x?.it && istenmedi(r, x.s.firmaId, x.it.id)) return { neden: 'Bu tedarikçiden istenmedi.' };
          if (sutun === 'term') return { deger: metin.trim() };
          const h = alanHatasi(sutun as KalemAlani, metin), n = parseNum(metin);
          return h ? { neden: h } : { deger: n === null ? '' : numIn(n) };
        }}
        oneriler={(_x, sutun) => (sutun === 'term' ? DELIVERY.map((t) => ({ metin: t, ad: t })) : [])}
        hucreHali={(x, sutun) => {
          const sapma = sutun === 'fiyat' && x.it ? sapmasi(x) : null;
          if (sapma !== null) return { tur: 'eksik', neden: sapma };
          return x.it && (KALEM_ALANLARI as readonly string[]).includes(sutun) && degistiMi(x.id, sutun as KalemAlani) ? { tur: 'turetilen', neden: 'Değişti, kaydedilmedi' } : null;
        }}
        satirHali={(x) => (x.it && satirDegisti(x.id) ? { tur: 'uyari', neden: 'Kaydedilmemiş değişiklik' } : null)}
        ornek={(x, sutun) => (!x.it ? null : sutun === 'fiyat' ? (deger(x.id, 'fiyat') ? null : istenmedi(r, x.s.firmaId, x.it.id) ? 'istenmedi' : 'fiyat yok') : genel(x, sutun as KalemAlani))}
        geriAl={gecmis.yer > 0 ? () => { gecmisYaz({ ...gecmis, yer: gecmis.yer - 1 }); mesajYaz(null); } : null}
        yinele={gecmis.yer < gecmis.adimlar.length - 1 ? () => { gecmisYaz({ ...gecmis, yer: gecmis.yer + 1 }); } : null}
        mesaj={mesaj} bildir={mesajYaz}
        aracEki={<><Dugme disabled={suruyor} onClick={cik}>Vazgeç</Dugme><Dugme tur="birincil" simge="check" disabled={!sayi || kilit !== null} yukleniyor={suruyor} onClick={() => { void kaydet(); }}>{sayi ? `Kaydet (${String(sayi)})` : 'Kaydet'}</Dugme></>}
        ozet={<span>{sayi ? <><b>{sayi}</b> hücre değişti</> : 'Excel’den kopyalayıp yapıştırabilirsiniz. Soluk değer teklifin genelidir.'}</span>} />
      <Pencere acik={cikis} kapat={() => { cikisYaz(false); }} baslik="Kaydedilmemiş giriş var" yaziSorusu={false} alt={<><Dugme onClick={kapat}>Kaydetmeden çık</Dugme><Dugme tur="birincil" onClick={() => { cikisYaz(false); }}>Tabloda kal</Dugme></>}>
        <p className="tk-not">{`${String(sayi)} hücre değişti. Çıkarsanız yazdıklarınız silinir.`}</p>
      </Pencere>
    </div>
  );
}
