import { useReducer, useState, type ClipboardEvent, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Dugme } from '../../../ortak/arayuz/index.ts';
import { useAyrilmaUyarisi } from '../../../ortak/rota/ayrilma-uyarisi.tsx';
import { otomatikKur, terminGunu, terminTabani, terminTarihi } from '../merkez/calc.ts';
import { DELIVERY } from '../merkez/constants.ts';
import { FIRMA_KARTLARI, S, backend, canWrite, saveRequest, settings } from '../merkez/store.ts';
import { teklifKilidi } from '../merkez/teklif-kilidi.ts';
import { girisAlaniGorunur, sartGirisleri, type SartGirisi } from '../merkez/teklif-tablosu.ts';
import type { TeklifTaslagi } from '../merkez/teklif-taslagi.ts';
import { CURRENCIES, type PurchaseRequest } from '../merkez/tipler.ts';
import {
  alanaYaz, degerHatasi, fiyatYapistir, kayitHatasi, topluKayit, topluSutunlari, type GirisAlani, type TopluHata, type TopluSutun,
} from '../merkez/toplu-teklif.ts';
import { closeModal, eylemCalistir, openModal, toast } from '../merkez/ui.ts';
import { nfx, numIn, parseNum, todayStr, uid } from '../merkez/util.ts';
import { pdfOkuAc, type PdfAktarimi } from '../pdf-teklif/ekran.ts';
import { dosyaYukle } from '../../belge-merkezi/disari.ts';

// Teklif tablosunda giriş (4442; 4451 kullanıcı 13.12 madde 1: her tedarikçi kendi düğmesiyle; 5130 kullanıcı 25.12: tablo değişmez).
// Seçilen tedarikçinin sütunu vurgulanır ve hücreleri kutuya döner; satırlar ve öteki tedarikçiler yerinde kalır. "Teklifi kaydet"
// yalnız o teklifi yazar. Denetim ve kayıt toplu tablonunkidir (toplu-teklif.ts); kutular denetimsizdir, yazılan metin sütuna işlenir.
// Kademe ve alternatif tek teklifin ayrıntısında kalır. PDF'ten okunan teklif (3404) sütuna taslak yazılır; PDF, teklif kaydedildikten
// sonra ona eklenir.
export interface TeklifGirisi {
  acik: boolean;
  /** Girişi açık tedarikçi (teklif tablosunun sütun anahtarı); kapalıysa null. */
  firmaId: string | null;
  /** Kaydedilmemiş değişiklik var mı (başka tedarikçiye geçmeden sorulur). */
  degisti: boolean;
  /** Giriş açıkken teklif kilitlendiyse nedeni (karar onaylandı, sipariş verildi, talep iptal edildi): yazılanlar durur, kaydedilmez. */
  kilit: string | null;
  /** Tablonun hesabına kayıtlı teklif yerine girecek sütun; kapalıysa null. */
  taslak: TeklifTaslagi | null;
  /** `kayitsizAdi`: teklifi henüz olmayan kayıtlı olmayan tedarikçinin adı (4532; anahtar "ad:<ad>"). */
  ac: (firmaId: string, kayitsizAdi?: string) => void;
  kapat: () => void;
  /** Giriş kapandıysa (kaydedildi ya da değişiklik yoktu) true; hata varsa false ve giriş açık kalır. */
  kaydet: () => boolean;
  paraKutusu: () => ReactNode;
  fiyatKutusu: (kalemId: string) => ReactNode;
  /** Şart satırının kutuları; satır hesaplanıyorsa null. */
  sartKutulari: (sart: string) => ReactNode | null;
  /** Kaydet çubuğu (tablonun altında). */
  cubuk: ReactNode;
}

const firmaAdi = (id: string): string => S.suppliers[id]?.name ?? FIRMA_KARTLARI.find((f) => f.id === id)?.ad ?? '';
// Kayıtlı olmayan tedarikçinin sütununda ad sütunun kendisindedir.
const sutunAdi = (c: TopluSutun | undefined): string => (c ? firmaAdi(c.supplierId) || c.newName.trim() : '');
const kutuSecici = (j: number, alan: string, kalemId?: string) => `[data-tg-sutun="${String(j)}"][data-tg-alan="${alan}"]${kalemId ? `[data-tg-kalem="${kalemId}"]` : ''}`;

// Taslağın sürümü sayfa boyunca tekildir: hesap önbelleği başka tedarikçinin ya da kapanıp açılan girişin eski hesabını vermesin.
let sonSurum = 0;
const yeniSurum = (): number => { sonSurum += 1; return sonSurum; };

/** Kutu görünmüyorsa (kısa ekranda tablo kendi içinde de kayar) ekrana gelir; sütun yapışık sütunların altında ya da kabın dışında
 *  kalmışsa tablo yana kayar, telefonda sütun tam görünür. */
function sutunuGoster(kutu: HTMLElement): void {
  kutu.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  yanaKaydir(kutu);
}
// Tab, Enter ya da dokunmayla odaklanan kutu da yapışık sütunun altında kalmaz; dikeyde tarayıcının kendi kaydırması yeter.
function yanaKaydir(kutu: HTMLElement): void {
  const kap = kutu.closest<HTMLElement>('.tc-tablo-kap'), hucre = kutu.closest<HTMLElement>('td');
  const yapisik = [...(hucre?.parentElement?.children ?? [])].filter((x) => x !== hucre && getComputedStyle(x).position === 'sticky');
  if (kap && hucre && yapisik.length) {
    const sol = Math.max(...yapisik.map((x) => x.getBoundingClientRect().right)), h = hucre.getBoundingClientRect(), sag = kap.getBoundingClientRect().right;
    if (h.left < sol || h.right > sag) kap.scrollLeft += h.left - sol;
  }
}

/** `digerAc`: hata gizli ("Diğer ayrıntılar" altındaki) bir alandaysa o satırlar açılır ki kutu görünsün. */
export function useTeklifGirisi(r: PurchaseRequest | undefined, digerAc: () => void = () => {}): TeklifGirisi {
  const [sutunlar, sutunlarYaz] = useState<TopluSutun[] | null>(null);
  const [anahtar, anahtarYaz] = useState<string | null>(null);
  // Kutular denetimsizdir; sütun dışarıdan değişince (yapıştırma) yeniden kurulur, yazarken kurulmaz.
  const [kurulum, yenidenKur] = useReducer(yeniSurum, 0);
  const [cizim, ciz] = useReducer(yeniSurum, 0);
  const [hata, hataYaz] = useState<TopluHata | null>(null);
  const [iptalUyarisi, iptalUyarisiYaz] = useState(false);
  const [degisti, degistiYaz] = useState(false);
  useAyrilmaUyarisi('Teklif fiyatları', degisti);
  const set = settings();
  const kapat = () => { sutunlarYaz(null); anahtarYaz(null); hataYaz(null); iptalUyarisiYaz(false); degistiYaz(false); };
  const odakla = (secici: string) => { requestAnimationFrame(() => { const k = document.querySelector<HTMLElement>(`.sa-tt-giris ${secici}`); if (k) { k.focus({ preventScroll: true }); sutunuGoster(k); } }); };
  const ac = (firmaId: string, kayitsizAdi = '') => {
    if (!r) return;
    sutunlarYaz(topluSutunlari(r, [firmaId], set, kayitsizAdi)); anahtarYaz(firmaId); yenidenKur(); hataYaz(null); iptalUyarisiYaz(false); degistiYaz(false);
    odakla(kutuSecici(0, 'fiyat'));
  };
  const dokunuldu = () => { degistiYaz(true); iptalUyarisiYaz(false); ciz(); };
  const vazgec = () => {
    // Girilenler kaybolmasın: kaydedilmemiş giriş varsa ilk basış uyarır, ikinci basış kapatır.
    if (degisti && !iptalUyarisi) { iptalUyarisiYaz(true); return; }
    kapat();
  };
  const kilit = r && sutunlar ? teklifKilidi(r, sutunlar[0]?.qid ?? null) : null;
  const kaydet = (): boolean => {
    if (!r || !sutunlar || kilit !== null || !canWrite()) return false;
    const h = degerHatasi(sutunlar) ?? kayitHatasi(sutunlar, set);
    if (h) {
      hataYaz(h);
      if (!girisAlaniGorunur(h.alan)) digerAc();
      if (h.sutun >= 0) odakla(kutuSecici(h.sutun, h.alan === 'basamak' || h.alan === 'tarih' ? (h.alan === 'tarih' ? 'leadDate' : 'fiyat') : h.alan, h.alan === 'fiyat' || h.alan === 'basamak' ? h.kalemId : undefined));
      return false;
    }
    const k = topluKayit(r, sutunlar, set, S.suppliers, firmaAdi);
    kapat();
    if (!k.eklenen && !k.guncellenen) { toast('Değişiklik yok.'); return true; }
    const ad = sutunAdi(sutunlar[0]);
    saveRequest(k.talep, k.gunluk);
    // Teklif sunucuya yazıldıktan sonra PDF ona bağlanır (taşıyıcı yazımı sıraya koyar).
    for (const x of k.pdfEkleri) void backend.teklifEkiBagla(k.talep.id, x.qid, uid(), { ozet: x.pdf.ozet, dosyaAdi: x.pdf.ad }).then((l) => { if (l) toast('PDF teklife eklendi'); });
    toast(k.eklenen ? `${ad} teklifi eklendi.` : `${ad} teklifi güncellendi.`);
    return true;
  };
  const sutun = sutunlar?.[0];
  if (!r || !sutunlar || !sutun || anahtar === null) {
    return { acik: false, firmaId: null, degisti: false, kilit: null, taslak: null, ac, kapat, kaydet, paraKutusu: () => null, fiyatKutusu: () => null, sartKutulari: () => null, cubuk: null };
  }

  const kalemIdleri = (r.items ?? []).map((k) => k.id);
  const hatali = (alan: string, kalemId?: string): true | undefined =>
    hata && hata.sutun === 0 && (hata.alan === alan || (alan === 'fiyat' && hata.alan === 'basamak') || ((alan === 'leadDays' || alan === 'leadDate') && hata.alan === 'tarih')) && (!kalemId || hata.kalemId === kalemId) ? true : undefined;
  // Enter aşağı, Shift+Enter yukarı, tablodaki sırayla; seçim kutusunda oklar seçeneği değiştirir. Kapalı "Diğer ayrıntılar"
  // satırlarının kutusu yoktur, kapalı kutu (nakliye dahilken bedeli) atlanır.
  const gecis = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Enter') return;
    const kutular = [...document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('.sa-tt-giris [data-tg-sutun]')].filter((x) => !x.disabled);
    const sonraki = kutular[kutular.findIndex((x) => x === e.currentTarget) + (e.shiftKey ? -1 : 1)];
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
  const yapistir = (e: ClipboardEvent<HTMLInputElement>, kalemId: string) => {
    const n = fiyatYapistir(sutunlar, kalemIdleri, kalemId, 0, e.clipboardData.getData('text'), parseNum);
    if (!n) return;
    e.preventDefault();
    sutunlar.forEach(istenmeyeniSil);
    dokunuldu(); yenidenKur();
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
    hataYaz(null); dokunuldu(); yenidenKur();
    toast(`${String(Object.keys(a.prices).length)} fiyat tabloya yazıldı; kontrol edip "Teklifi kaydet"e basın.`);
  };
  const pdfOku = () => {
    pdfOkuAc({
      r, firmalar: sutunlar.map((c) => ({ id: c.supplierId, ad: sutunAdi(c), vergiNo: S.suppliers[c.supplierId]?.taxNo ?? '' })),
      openModal: (html) => { openModal(html, 'wide', true); }, closeModal, toast,
      dosyaYukle: (veri) => dosyaYukle(veri, () => {}), aktar: pdfAktar,
    });
  };
  const ad = sutunAdi(sutun) || 'Tedarikçi';

  const fiyatKutusu = (kalemId: string): ReactNode => {
    const k = r.items?.find((x) => x.id === kalemId);
    const kademe = sutun.tiers?.[kalemId]?.length ?? 0;
    return (
      <>
        <input key={`${String(kurulum)}-f-${kalemId}`} className="tc-alan-kutu sa-tt-sayi" inputMode="decimal" defaultValue={numIn(sutun.prices[kalemId] ?? null)}
          aria-label={`${k?.name ?? ''}: ${ad} birim fiyat`} aria-invalid={hatali('fiyat', kalemId)} placeholder="Fiyat yok"
          data-tg-sutun={0} data-tg-alan="fiyat" data-tg-kalem={kalemId}
          onKeyDown={gecis} onFocus={(e) => { yanaKaydir(e.currentTarget); }} onPaste={(e) => { yapistir(e, kalemId); }}
          onChange={(e) => { const v = parseNum(e.target.value); if (v === null) delete sutun.prices[kalemId]; else sutun.prices[kalemId] = v; dokunuldu(); }} />
        {kademe > 0 && <small>{`${String(kademe)} kademe, ayrıntıda`}</small>}
      </>
    );
  };
  const ortak = (alan: string, satirAdi: string) => ({
    key: `${String(kurulum)}-${alan}`, 'aria-label': `${ad}: ${satirAdi}`, 'aria-invalid': hatali(alan), 'data-tg-sutun': 0, 'data-tg-alan': alan, onKeyDown: gecis,
    onFocus: (e: FocusEvent<HTMLElement>) => { yanaKaydir(e.currentTarget); },
  });
  const yaz = (alan: GirisAlani, deger: string | boolean) => { alanaYaz(sutun, alan, deger, parseNum); dokunuldu(); };
  const paraKutusu = (): ReactNode => {
    const { key, ...oz } = ortak('currency', 'Para birimi');
    return (
      <label className="sa-tt-giris-alan"><small>Para birimi</small>
        <select key={key} className="tc-alan-kutu" {...oz} defaultValue={sutun.currency} onChange={(e) => { yaz('currency', e.target.value); }}>{CURRENCIES.map((p) => <option key={p}>{p}</option>)}</select>
      </label>
    );
  };
  const sartKutusu = (x: SartGirisi): ReactNode => {
    const c = sutun;
    const { key, ...oz } = ortak(x.alan, x.ad);
    // Termin günü ve tarihi birbirini doldurur (kutular denetimsiz: karşı kutu yerinde güncellenir); taban teklif tarihidir.
    const terminKutusu = (alan: 'leadDays' | 'leadDate') => document.querySelector<HTMLInputElement>(`.sa-tt-giris ${kutuSecici(0, alan)}`);
    if (x.alan === 'leadDate') {
      return <input key={key} type="date" className="tc-alan-kutu" {...oz} defaultValue={terminTarihi(terminTabani(c.date), c.leadDays)}
        onChange={(e) => { const g = terminGunu(terminTabani(c.date), e.target.value); c.leadDays = g; const k = terminKutusu('leadDays'); if (k) k.value = g === null ? '' : String(g); dokunuldu(); }} />;
    }
    const alan = x.alan;
    const terminiYaz = () => { const k = terminKutusu('leadDate'); if (k) k.value = terminTarihi(terminTabani(c.date), c.leadDays); };
    if (x.girdi === 'evet') {
      return <label key={key} className="sa-tt-evet"><input type="checkbox" {...oz} defaultChecked={c[alan as 'compliant' | 'deliveryIncluded']} onChange={(e) => { yaz(alan, e.target.checked); }} /> {alan === 'deliveryIncluded' ? 'nakliye fiyata dahil' : 'evet'}</label>;
    }
    if (x.girdi === 'teslim') {
      const liste = c.deliveryTerm === '' || DELIVERY.includes(c.deliveryTerm) ? DELIVERY : [c.deliveryTerm, ...DELIVERY];
      return <select key={key} className="tc-alan-kutu" {...oz} defaultValue={c.deliveryTerm} onChange={(e) => { yaz('deliveryTerm', e.target.value); }}><option value="">Belirtilmedi</option>{liste.map((d) => <option key={d} value={d}>{d}</option>)}</select>;
    }
    if (x.girdi === 'tarih') return <input key={key} type="date" className="tc-alan-kutu" {...oz} defaultValue={String(c[alan as 'date' | 'validUntil'] ?? '')} onChange={(e) => { yaz(alan, e.target.value); if (alan === 'date') terminiYaz(); }} />;
    if (x.girdi === 'metin') return <input key={key} className="tc-alan-kutu" maxLength={500} {...oz} defaultValue={c.note} placeholder="Muadil, stok, opsiyon" onChange={(e) => { yaz('note', e.target.value); }} />;
    const v = c[alan as keyof TopluSutun] as number | null;
    if (alan === 'fxRate') {
      const oto = otomatikKur(c.currency, c.date || todayStr(), set);
      return <input key={key} className="tc-alan-kutu sa-tt-sayi" inputMode="decimal" {...oz} defaultValue={numIn(v)}
        placeholder={oto !== null ? `boşsa ${nfx.format(oto)}` : 'boşsa finanstan'} onChange={(e) => { yaz('fxRate', e.target.value); }} />;
    }
    const dahil = alan === 'shipping' && c.deliveryIncluded;
    return <input key={dahil ? `${key}-dahil` : key} className="tc-alan-kutu sa-tt-sayi" inputMode={x.girdi === 'gun' ? 'numeric' : 'decimal'} {...oz} disabled={dahil}
      placeholder={alan === 'thirdPartyCost' && v === null ? '' : '0'} defaultValue={dahil ? '' : numIn(v === 0 ? null : v)} onChange={(e) => { yaz(alan, e.target.value); if (alan === 'leadDays') terminiYaz(); }} />;
  };
  const sartKutulari = (sart: string): ReactNode | null => {
    const l = sartGirisleri(sart, sutun.currency);
    return l.length ? l.map((x) => <span key={x.alan} className="sa-tt-giris-alan">{x.kisa && <small>{x.kisa}</small>}{sartKutusu(x)}</span>) : null;
  };
  const cubuk = (
    <section className="sa-tt-giris-cubuk" aria-label="Teklif girişi">
      <span className={(hata || kilit) && !iptalUyarisi ? 'sa-tt-not sa-tt-giris-hata' : 'sa-tt-not'} aria-live="polite">
        {iptalUyarisi ? 'Kaydedilmemiş fiyatlar var. Kapatmak için tekrar basın.' : kilit ? kilit : hata ? (hata.sutun >= 0 ? `${ad}: ${hata.mesaj.replace(/^\d+\. sütun(da|:) /, '')}` : hata.mesaj)
          : <>{`${ad}: fiyatları KDV hariç girin.`}<span className="sa-tt-giris-ipucu"> Excel'den kopyalanan fiyat bloğu bir fiyat kutusuna yapıştırılır.</span></>}
      </span>
      <span className="sa-tt-eylem">
        <Dugme simge="file" disabled={kilit !== null} onClick={pdfOku}>PDF'ten oku</Dugme>
        {/* Kademe ve alternatif tek teklifin ayrıntı penceresinde girilir; kayıtlı teklifte giriş kapanıp o pencere açılır. */}
        {sutun.qid && !degisti && <Dugme simge="more" disabled={kilit !== null} onClick={() => { const qid = sutun.qid!; kapat(); eylemCalistir('edit-quote', { qid }); }}>Kademe ve alternatif</Dugme>}
        <Dugme tur={iptalUyarisi ? 'tehlike' : 'ikincil'} onClick={vazgec}>{iptalUyarisi ? 'Kaydetmeden kapat' : 'Vazgeç'}</Dugme>
        <Dugme tur="birincil" simge="check" disabled={kilit !== null} onClick={() => { kaydet(); }}>Teklifi kaydet</Dugme>
      </span>
    </section>
  );
  return { acik: true, firmaId: anahtar, degisti, kilit, taslak: { firmaId: anahtar, sutun, surum: Math.max(kurulum, cizim) }, ac, kapat, kaydet, paraKutusu, fiyatKutusu, sartKutulari, cubuk };
}
