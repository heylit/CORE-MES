import { useReducer, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Dugme } from '../../../ortak/arayuz/index.ts';
import { useAyrilmaUyarisi } from '../../../ortak/rota/ayrilma-uyarisi.tsx';
import { kaydedilecekKur, otomatikKur, quoteCalc, terminGunu, terminTabani, terminTarihi } from '../merkez/calc.ts';
import { DELIVERY } from '../merkez/constants.ts';
import { FIRMA_KARTLARI, S, backend, canWrite, saveRequest, settings } from '../merkez/store.ts';
import { girisAlaniGorunur, type GirisSonucu, type TabloSatiri } from '../merkez/teklif-tablosu.ts';
import { CURRENCIES, type PurchaseRequest } from '../merkez/tipler.ts';
import {
  alanaYaz, degerHatasi, fiyatYapistir, kayitHatasi, sutunTeklifi, topluKayit, topluSutunlari, type GirisAlani, type TopluHata, type TopluSutun,
} from '../merkez/toplu-teklif.ts';
import { closeModal, eylemCalistir, openModal, toast } from '../merkez/ui.ts';
import { isNum, money, nfx, numIn, parseNum, todayStr, uid } from '../merkez/util.ts';
import { pdfOkuAc, type PdfAktarimi } from '../pdf-teklif/ekran.ts';
import { dosyaYukle } from '../../belge-merkezi/disari.ts';

// Teklif tablosunun giriş kipi (4442; 4451 kullanıcı 13.12 madde 1: toplu değil, her tedarikçi kendi düğmesiyle). Seçilen
// tedarikçinin kalem fiyatları ve ticari şartları tablonun içinde, kendi sütununda girilir ve "Teklifi kaydet" ile yalnız o teklif
// yazılır. Denetim ve kayıt toplu tablonunkidir (toplu-teklif.ts); kutular denetimsizdir, yazılan metin kaydete basılınca sütundan
// okunur. Kademe ve alternatif tek teklifin ayrıntısında kalır. PDF'ten okunan teklif (3404) sütuna taslak yazılır; PDF, teklif
// kaydedildikten sonra ona eklenir.
export interface TeklifGirisi {
  acik: boolean;
  /** Girişi açık tedarikçi (teklif tablosunun sütun anahtarı); kapalıysa null. */
  firmaId: string | null;
  /** `kayitsizAdi`: teklifi henüz olmayan kayıtlı olmayan tedarikçinin adı (4532; anahtar "ad:<ad>"). */
  ac: (firmaId: string, kayitsizAdi?: string) => void;
  kapat: () => void;
  kaydet: () => void;
  /** Firma sütununun giriş hücresi; giriş satırı değilse null. */
  hucre: (x: TabloSatiri, firmaId: string) => ReactNode | null;
  /** Kaydet çubuğu (tablonun altında). */
  cubuk: ReactNode;
}

const firmaAdi = (id: string): string => S.suppliers[id]?.name ?? FIRMA_KARTLARI.find((f) => f.id === id)?.ad ?? '';
// Kayıtlı olmayan tedarikçinin sütununda ad sütunun kendisindedir.
const sutunAdi = (c: TopluSutun | undefined): string => (c ? firmaAdi(c.supplierId) || c.newName.trim() : '');
const kutuSecici = (j: number, alan: string, kalemId?: string) => `[data-tg-sutun="${String(j)}"][data-tg-alan="${alan}"]${kalemId ? `[data-tg-kalem="${kalemId}"]` : ''}`;

/** `digerAc`: hata gizli ("Diğer ayrıntılar" altındaki) bir alandaysa o satırlar açılır ki kutu görünsün. */
export function useTeklifGirisi(r: PurchaseRequest | undefined, digerAc: () => void = () => {}): TeklifGirisi {
  const [sutunlar, sutunlarYaz] = useState<TopluSutun[] | null>(null);
  const [anahtar, anahtarYaz] = useState<string | null>(null);
  // Kutular denetimsizdir; sütun dışarıdan değişince (yapıştırma) yeniden kurulur, yazarken kurulmaz.
  const [kurulum, yenidenKur] = useReducer((n: number) => n + 1, 0);
  const [, ciz] = useReducer((n: number) => n + 1, 0);
  const [hata, hataYaz] = useState<TopluHata | null>(null);
  const [iptalUyarisi, iptalUyarisiYaz] = useState(false);
  const [degisti, degistiYaz] = useState(false);
  useAyrilmaUyarisi('Teklif fiyatları', degisti);
  const set = settings();
  const kapat = () => { sutunlarYaz(null); anahtarYaz(null); hataYaz(null); iptalUyarisiYaz(false); degistiYaz(false); };
  const odakla = (secici: string) => { requestAnimationFrame(() => { document.querySelector<HTMLElement>(`.sa-tt-giris ${secici}`)?.focus(); }); };
  const ac = (firmaId: string, kayitsizAdi = '') => {
    if (!r) return;
    sutunlarYaz(topluSutunlari(r, [firmaId], set, kayitsizAdi)); anahtarYaz(firmaId); yenidenKur(); hataYaz(null); iptalUyarisiYaz(false); degistiYaz(false);
    const k = r.items?.[0]?.id;
    if (k) odakla(kutuSecici(0, 'fiyat', k));
  };
  const dokunuldu = () => { degistiYaz(true); iptalUyarisiYaz(false); ciz(); };
  const vazgec = () => {
    // Girilenler kaybolmasın: kaydedilmemiş giriş varsa ilk basış uyarır, ikinci basış kapatır.
    if (degisti && !iptalUyarisi) { iptalUyarisiYaz(true); return; }
    kapat();
  };
  const kaydet = () => {
    if (!r || !sutunlar || !canWrite()) return;
    const h = degerHatasi(sutunlar) ?? kayitHatasi(sutunlar, set);
    if (h) {
      hataYaz(h);
      if (!girisAlaniGorunur(h.alan)) digerAc();
      if (h.sutun >= 0) odakla(kutuSecici(h.sutun, h.alan === 'basamak' || h.alan === 'tarih' ? (h.alan === 'tarih' ? 'leadDate' : 'fiyat') : h.alan, h.alan === 'fiyat' || h.alan === 'basamak' ? h.kalemId : undefined));
      return;
    }
    const k = topluKayit(r, sutunlar, set, S.suppliers, firmaAdi);
    kapat();
    if (!k.eklenen && !k.guncellenen) { toast('Değişiklik yok.'); return; }
    const ad = sutunAdi(sutunlar[0]);
    saveRequest(k.talep, k.gunluk);
    // Teklif sunucuya yazıldıktan sonra PDF ona bağlanır (taşıyıcı yazımı sıraya koyar).
    for (const x of k.pdfEkleri) void backend.teklifEkiBagla(k.talep.id, x.qid, uid(), { ozet: x.pdf.ozet, dosyaAdi: x.pdf.ad }).then((l) => { if (l) toast('PDF teklife eklendi'); });
    toast(k.eklenen ? `${ad} teklifi eklendi.` : `${ad} teklifi güncellendi.`);
  };
  if (!r || !sutunlar) return { acik: false, firmaId: null, ac, kapat, kaydet, hucre: () => null, cubuk: null };

  const kalemIdleri = (r.items ?? []).map((k) => k.id);
  const hesaplar = sutunlar.map((c) => quoteCalc(r, sutunTeklifi(c), set));
  // Kalemin en uygun birim fiyatı (iskonto sonrası TL); iki fiyat yoksa işaret yok.
  const enIyi = new Map(kalemIdleri.map((k) => {
    const v = hesaplar.map((h) => { const b = h.lines[k]; return b ? b.unit * h.unitTRY : null; });
    const dolu = v.filter(isNum);
    return [k, dolu.length > 1 ? { v, min: Math.min(...dolu) } : null] as const;
  }));
  const hatali = (j: number, alan: string, kalemId?: string): true | undefined =>
    hata && hata.sutun === j && (hata.alan === alan || (alan === 'fiyat' && hata.alan === 'basamak') || ((alan === 'leadDays' || alan === 'leadDate') && hata.alan === 'tarih')) && (!kalemId || hata.kalemId === kalemId) ? true : undefined;
  const sira = (x: TabloSatiri): number => {
    if (x.tur === 'giris-kalem') return kalemIdleri.indexOf(x.kalemId);
    if (x.tur === 'giris-sart') return kalemIdleri.length + ['currency', 'leadDays', 'leadDate', 'deliveryTerm', 'payDays', 'fxRate', 'discountPct', 'advancePct', 'deliveryIncluded', 'shipping', 'otherCost', 'warrantyMonths', 'date', 'validUntil', 'compliant', 'note'].indexOf(x.alan);
    return -1;
  };
  // Enter aşağı, Shift+Enter yukarı (eski toplu tablo gibi); seçim kutusunda oklar seçeneği değiştirir. Kapalı "Diğer ayrıntılar"
  // satırlarının kutusu yoktur: sıradaki var olan kutuya geçilir.
  const gecis = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Enter') return;
    const t = e.currentTarget;
    const n = Number(t.dataset.tgSira), geri = e.shiftKey;
    const kutular = [...document.querySelectorAll<HTMLElement>(`.sa-tt-giris [data-tg-sutun="${String(t.dataset.tgSutun)}"][data-tg-sira]`)]
      .filter((x) => (geri ? Number(x.dataset.tgSira) < n : Number(x.dataset.tgSira) > n))
      .sort((a, b) => (Number(a.dataset.tgSira) - Number(b.dataset.tgSira)) * (geri ? -1 : 1));
    const sonraki = kutular[0];
    if (!sonraki) return;
    e.preventDefault(); sonraki.focus();
    if (sonraki instanceof HTMLInputElement) sonraki.select();
  };
  // 4508: firmadan istenmeyen kaleme fiyat yazılmaz (sunucu da reddeder); yapıştırma ve PDF aktarımı o hücreyi atlar.
  const istenmedi = (firmaId: string, kalemId: string): boolean => {
    const items = r.rfqs?.find((x) => x.supplierId === firmaId)?.items;
    return !!items && !items.includes(kalemId);
  };
  const istenmeyeniSil = (c: { supplierId: string; prices: Record<string, number> }) => { for (const k of Object.keys(c.prices)) if (istenmedi(c.supplierId, k)) delete c.prices[k]; };
  const yapistir = (e: ClipboardEvent<HTMLInputElement>, j: number, kalemId: string) => {
    const n = fiyatYapistir(sutunlar, kalemIdleri, kalemId, j, e.clipboardData.getData('text'), parseNum);
    if (!n) return;
    e.preventDefault();
    sutunlar.forEach(istenmeyeniSil);
    degistiYaz(true); yenidenKur();
    toast(`${String(n)} fiyat yapıştırıldı.`);
  };
  const pdfAktar = (a: PdfAktarimi) => {
    const c = sutunlar.find((x) => x.supplierId === a.supplierId);
    if (!c) { toast(`PDF ${firmaAdi(a.supplierId) || 'başka bir firmaya'} ait; o tedarikçinin "Teklif gir" düğmesini kullanın.`); return; }
    Object.assign(c, {
      currency: a.currency, discountPct: a.discountPct, payDays: a.payDays, shipping: a.shipping, deliveryIncluded: a.deliveryIncluded,
      leadDays: a.leadDays, prices: { ...a.prices }, note: a.note, pdf: a.pdf,
      ...(a.date ? { date: a.date } : {}), ...(a.validUntil ? { validUntil: a.validUntil } : {}),
    });
    istenmeyeniSil(c);
    hataYaz(null); degistiYaz(true); iptalUyarisiYaz(false); yenidenKur();
    toast(`${String(Object.keys(a.prices).length)} fiyat tabloya yazıldı; kontrol edip "Teklifi kaydet"e basın.`);
  };
  const pdfOku = () => {
    pdfOkuAc({
      r, firmalar: sutunlar.map((c) => ({ id: c.supplierId, ad: sutunAdi(c), vergiNo: S.suppliers[c.supplierId]?.taxNo ?? '' })),
      openModal: (html) => { openModal(html, 'wide', true); }, closeModal, toast,
      dosyaYukle: (veri) => dosyaYukle(veri, () => {}), aktar: pdfAktar,
    });
  };
  const firmaAd = (j: number) => sutunAdi(sutunlar[j]) || `${String(j + 1)}. sütun`;

  const fiyatHucresi = (j: number, kalemId: string): ReactNode => {
    const c = sutunlar[j]!, k = r.items?.find((x) => x.id === kalemId);
    const b = hesaplar[j]!.lines[kalemId];
    const ei = enIyi.get(kalemId);
    const enIyiMi = ei && ei.v[j] !== null && Math.abs(ei.v[j]! - ei.min) < 1e-9;
    const kademe = c.tiers?.[kalemId]?.length ?? 0;
    if (istenmedi(c.supplierId, kalemId)) return <span className="sa-tt-bos" data-istenmedi="">İstenmedi</span>;
    return (
      <span className="sa-tt-hucre sa-tt-giris-hucre" data-en-iyi={enIyiMi ? '' : undefined}>
        <input key={`${String(kurulum)}-f-${kalemId}`} className="tc-alan-kutu sa-tt-sayi" inputMode="decimal" defaultValue={numIn(c.prices[kalemId] ?? null)}
          aria-label={`${k?.name ?? ''}: ${firmaAd(j)} birim fiyat`} aria-invalid={hatali(j, 'fiyat', kalemId)} placeholder="Fiyat yok"
          data-tg-sutun={j} data-tg-alan="fiyat" data-tg-kalem={kalemId} data-tg-sira={sira({ tur: 'giris-kalem', anahtar: '', kalemId })}
          onKeyDown={gecis} onPaste={(e) => { yapistir(e, j, kalemId); }}
          onChange={(e) => { const v = parseNum(e.target.value); if (v === null) delete c.prices[kalemId]; else c.prices[kalemId] = v; dokunuldu(); }} />
        {b && k && <small className="sa-tt-sayi">{`${String(k.qty)} ${k.unit} · ${money(b.line, c.currency)}`}</small>}
        {kademe > 0 && <small>{`${String(kademe)} kademe, ayrıntıda`}</small>}
      </span>
    );
  };
  const sartHucresi = (x: Extract<TabloSatiri, { tur: 'giris-sart' }>, j: number): ReactNode => {
    const c = sutunlar[j]!;
    const ortak = {
      key: `${String(kurulum)}-${x.alan}`, 'aria-label': `${firmaAd(j)}: ${x.ad}`, 'aria-invalid': hatali(j, x.alan),
      'data-tg-sutun': j, 'data-tg-alan': x.alan, 'data-tg-sira': sira(x), onKeyDown: gecis,
    };
    const yaz = (alan: GirisAlani, deger: string | boolean) => { alanaYaz(c, alan, deger, parseNum); dokunuldu(); };
    // Termin günü ve tarihi birbirini doldurur (kutular denetimsiz: karşı kutu yerinde güncellenir); taban teklif tarihidir.
    const terminKutusu = (alan: 'leadDays' | 'leadDate') => document.querySelector<HTMLInputElement>(`.sa-tt-giris ${kutuSecici(j, alan)}`);
    if (x.girdi === 'termin') {
      return <input type="date" className="tc-alan-kutu" {...ortak} defaultValue={terminTarihi(terminTabani(c.date), c.leadDays)}
        onChange={(e) => { const g = terminGunu(terminTabani(c.date), e.target.value); c.leadDays = g; const k = terminKutusu('leadDays'); if (k) k.value = g === null ? '' : String(g); dokunuldu(); }} />;
    }
    const x2 = x as Extract<TabloSatiri, { tur: 'giris-sart' }> & { alan: GirisAlani };
    const terminiYaz = () => { const k = terminKutusu('leadDate'); if (k) k.value = terminTarihi(terminTabani(c.date), c.leadDays); };
    if (x.girdi === 'evet') {
      return <label className="sa-tt-evet"><input type="checkbox" {...ortak} defaultChecked={c[x.alan as 'compliant' | 'deliveryIncluded']} onChange={(e) => { yaz(x2.alan, e.target.checked); }} /> evet</label>;
    }
    if (x.girdi === 'para') {
      return <select className="tc-alan-kutu" {...ortak} defaultValue={c.currency} onChange={(e) => { yaz('currency', e.target.value); }}>{CURRENCIES.map((p) => <option key={p}>{p}</option>)}</select>;
    }
    if (x.girdi === 'teslim') {
      const liste = c.deliveryTerm === '' || DELIVERY.includes(c.deliveryTerm) ? DELIVERY : [c.deliveryTerm, ...DELIVERY];
      return <select className="tc-alan-kutu" {...ortak} defaultValue={c.deliveryTerm} onChange={(e) => { yaz('deliveryTerm', e.target.value); }}><option value="">Belirtilmedi</option>{liste.map((d) => <option key={d} value={d}>{d}</option>)}</select>;
    }
    if (x.girdi === 'tarih') return <input type="date" className="tc-alan-kutu" {...ortak} defaultValue={String(c[x.alan as 'date' | 'validUntil'] ?? '')} onChange={(e) => { yaz(x2.alan, e.target.value); if (x2.alan === 'date') terminiYaz(); }} />;
    if (x.girdi === 'metin') return <input className="tc-alan-kutu" maxLength={500} {...ortak} defaultValue={c.note} placeholder="Muadil, stok, opsiyon" onChange={(e) => { yaz('note', e.target.value); }} />;
    const v = c[x.alan as keyof TopluSutun] as number | null;
    if (x.alan === 'fxRate') {
      const oto = otomatikKur(c.currency, c.date || todayStr(), set);
      return <input className="tc-alan-kutu sa-tt-sayi" inputMode="decimal" {...ortak} disabled={c.currency === 'TRY'} defaultValue={c.currency === 'TRY' ? '' : numIn(v)}
        placeholder={c.currency === 'TRY' ? '' : oto !== null ? `boşsa ${nfx.format(oto)}` : 'boşsa finanstan'} onChange={(e) => { yaz('fxRate', e.target.value); }} />;
    }
    return <input className="tc-alan-kutu sa-tt-sayi" inputMode={x.girdi === 'gun' ? 'numeric' : 'decimal'} {...ortak} disabled={x.alan === 'shipping' && c.deliveryIncluded}
      placeholder="0" defaultValue={x.alan === 'shipping' && c.deliveryIncluded ? '' : numIn(v === 0 ? null : v)} onChange={(e) => { yaz(x2.alan, e.target.value); if (x2.alan === 'leadDays') terminiYaz(); }} />;
  };
  const sonucHucresi = (s: GirisSonucu, j: number): ReactNode => {
    const c = sutunlar[j]!, h = hesaplar[j]!;
    if (!Object.keys(c.prices).length) return <span className="sa-tt-bos">–</span>;
    if (s === 'toplam') return <b className="sa-tt-sayi">{money(h.total, c.currency)}</b>;
    // Kayıtta kullanılacak kur: girilen ya da teklif gününün kuru; ikisi de yoksa TL karşılığı bilinmez.
    const kur = kaydedilecekKur(c.currency, c.fxRate, set, c.date || todayStr());
    if (c.currency !== 'TRY' && kur === null) return <span className="sa-tt-bos">kur yok</span>;
    return <span className="sa-tt-sayi">{money(s === 'tl' ? h.totalTRY : h.pvTRY, 'TRY', 0)}</span>;
  };
  const hucre = (x: TabloSatiri, firmaId: string): ReactNode | null => {
    // Giriş tek tedarikçinindir (4451 madde 1); sütun tablonun anahtarıyla bulunur (kayıtsız tedarikçide "ad:<ad>").
    const j = firmaId === anahtar ? 0 : -1;
    if (j < 0 || !sutunlar[j]) return null;
    if (x.tur === 'giris-kalem') return fiyatHucresi(j, x.kalemId);
    if (x.tur === 'giris-sart') return sartHucresi(x, j);
    if (x.tur === 'giris-sonuc') return sonucHucresi(x.sonuc, j);
    if (x.tur === 'firma') return <small className="sa-tt-bos">{sutunlar[j]!.qid ? 'kayıtlı teklif' : 'yeni teklif'}</small>;
    return null;
  };
  const cubuk = (
    <section className="sa-tt-giris-cubuk" aria-label="Teklif girişi">
      <span className={hata && !iptalUyarisi ? 'sa-tt-not sa-tt-giris-hata' : 'sa-tt-not'} aria-live="polite">
        {iptalUyarisi ? 'Kaydedilmemiş fiyatlar var. Kapatmak için tekrar basın.' : hata ? (hata.sutun >= 0 ? `${firmaAd(hata.sutun)}: ${hata.mesaj.replace(/^\d+\. sütun(da|:) /, '')}` : hata.mesaj)
          : <>{`${firmaAd(0)}: fiyatları ve şartları girin.`}<span className="sa-tt-giris-ipucu"> Excel'den kopyalanan fiyat bloğu bir fiyat kutusuna yapıştırılır.</span></>}
      </span>
      <span className="sa-tt-eylem">
        <Dugme simge="file" onClick={pdfOku}>PDF'ten oku</Dugme>
        {/* Kademe ve alternatif tek teklifin ayrıntı penceresinde girilir; kayıtlı teklifte giriş kapanıp o pencere açılır. */}
        {sutunlar[0]?.qid && !degisti && <Dugme simge="more" onClick={() => { const qid = sutunlar[0]!.qid!; kapat(); eylemCalistir('edit-quote', { qid }); }}>Kademe ve alternatif</Dugme>}
        <Dugme tur={iptalUyarisi ? 'tehlike' : 'ikincil'} onClick={vazgec}>{iptalUyarisi ? 'Kaydetmeden kapat' : 'Vazgeç'}</Dugme>
        <Dugme tur="birincil" simge="check" onClick={kaydet}>Teklifi kaydet</Dugme>
      </span>
    </section>
  );
  return { acik: true, firmaId: anahtar, ac, kapat, kaydet, hucre, cubuk };
}
