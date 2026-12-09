import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Rozet, Simge, Tablo, type RozetTonu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import type { EmirYonu } from '../ayarlar/alanlar.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { EtkiBolumu, useEtki } from './etki.tsx';
import { SUREN_TASIMA, sureYaz, type EmirDurumu, type KokpitEmri, type KokpitModeli } from './kurallar.ts';
import { KAYNAK_ADI, adimSatirlari, kaynakBaslangici, type AdimSatiri } from './plan-sirasi-adim.ts';
import {
  YON_YAZISI, basaAl, elleSira, emirBaslangici, elleSirayiKaldir, emirTasi, kartTasi, planYonuYazisi, satirYonu, secimEmirleri, secimKartlari, secimOzeti,
  siraIpucu, siraKomutu, siraSatirlari, siraliKartlar, yonKomutlari, type SiraIstegi, type SiraSatiri,
} from './plan-sirasi.ts';
import type { TaslakYazici } from './taslak.ts';
import type { SiraKarti } from './yerlestirme.ts';
import './plan-sirasi.css';

// Taşımadan sonra sıra taslak durulup bu kadar beklenince bildirilir; izleme en çok IZ_SURESI_MS sürer (bayat planda dizme uzun sürer).
const IZ_BEKLEME_MS = 300;
const IZ_SURESI_MS = 60_000;
const SIRA_ANAHTARI = 'coremes.kokpit-plan-sirasi';

// Plan sırası listesi (4211, karar 1 A, 2 a): Kokpit'in Emirler görünümünde sipariş ve emir satırları. Her satır ayrı seçilir (seçim çubuğu:
// Yerleştir, Baştan kur, Yön, Sırada başa al); her satırın yönü görünür; sıra tutamakla sürüklenir, klavyede ve telefonda ↑ ↓ ya da sıra no ile
// değişir. Sıra kesindir (termin ve öncelik kuralının önüne geçer); taslağa yazılır, etkisi Uygula'dan önce yazar, Geri al ile döner.
export interface PlanSirasiOzellikleri {
  c: PlanlamaCalismasi;
  m: Pick<KokpitModeli, 'isler' | 'tezgahlar' | 'acik' | 'simdi'>;
  kartlar: readonly SiraKarti[];
  // Süzgeç ya da arama açıkken liste daralır; sıra yalnız bütün listede değişir.
  suzgecli: boolean;
  zaman: (t: number) => string;
  taslak: TaslakYazici | null;
  // Planı yazamayan kişide liste salt okunur: seçim ve sıra değişmez.
  yazabilir: boolean;
  mesgul: boolean;
  secim: ReadonlySet<string>;
  secimYaz: (s: ReadonlySet<string>) => void;
  // Seçili plansız emirleri verilen yönle yerleştirir; plan yoksa null.
  yerlestir: ((emirler: readonly string[], yon: 'ileri' | 'geri') => void) | null;
  // Baştan kur penceresini seçimle açar (kartlar: bütün kartı seçili olanlar, emirler: tek tek seçilenler); plan yoksa null.
  bastanKur: ((kartlar: readonly string[], emirler: readonly string[]) => void) | null;
  bildir: (ileti: string) => void;
  // 4288: adımın kaynağını değiştirir (tahtadaki taşımanın aynısı: önizler, emri geç bırakıyorsa sorar, taslağa yazar); yazamayan kişide null.
  tasi?: ((isId: string, kaynak: string, baslangic: number) => void) | null;
  // 4288: Planda böl panelini verilen parça sayısıyla açar; yazamayan kişide null.
  bolAc?: ((isId: string, parca: number) => void) | null;
  // 4288: Planda böl paneli açıkken adımı ve seçilen parça sayısı; seçici paneldeki sayıyı "taslak" diye gösterir.
  bolAcik?: { isId: string; parca: number } | null;
}

const TON: Record<EmirDurumu, RozetTonu> = { gec: 'hata', risk: 'uyari', plansiz: 'uyari', iyi: 'tamam' };
const durumYazisi = (s: Pick<SiraSatiri, 'durum' | 'gecikme'>): string => (s.durum === 'gec' ? (s.gecikme !== null && s.gecikme > 0 ? `${sureYaz(s.gecikme)} geç` : 'Geç')
  : s.durum === 'risk' ? 'Riskli' : s.durum === 'plansiz' ? 'Plansız' : 'Zamanında');

type Tutulan = { anahtar: string; kart: string; emir: string | null };
type Birak = { anahtar: string; once: boolean };

export function PlanSirasi({ c, m, kartlar, suzgecli, zaman, taslak, yazabilir, mesgul, secim, secimYaz, yerlestir, bastanKur, bildir, tasi = null, bolAc = null, bolAcik = null }: PlanSirasiOzellikleri) {
  const elle = useMemo(() => elleSira(c), [c]);
  const sk = useMemo(() => siraliKartlar(kartlar, m.isler, elle), [kartlar, m.isler, elle]);
  const satirlar = useMemo(() => siraSatirlari(sk, m.isler), [sk, m.isler]);
  const emirSayisi = useMemo(() => new Set(satirlar.flatMap((x) => x.emirler.map((e) => e.id))).size, [satirlar]);
  const P = useMemo(() => sk.filter((s) => s.planli), [sk]);
  const { durum, dene, uygula, vazgec } = useEtki({ c, taslak, sonuc: () => undefined });
  const [ipucu, setIpucu] = useState('');
  const [tutulan, setTutulan] = useState<Tutulan | null>(null);
  const [birak, setBirak] = useState<Birak | null>(null);
  const [menu, setMenu] = useState<'yerlestir' | 'yon' | null>(null);
  const [siraNo, setSiraNo] = useState<{ kart: string; deger: string } | null>(null);
  const yaziyor = useRef(false);
  // 4233 D2: liste varsayılan katlıdır (Gantt'a yer kalır); kişinin son seçimi saklanır. Seçim ya da etki sürerken açık kalır.
  const [acik0, setAcik0] = useState<boolean>(() => { try { return localStorage.getItem(SIRA_ANAHTARI) === 'acik'; } catch { return false; } });
  const acSec = (a: boolean): void => { setAcik0(a); try { localStorage.setItem(SIRA_ANAHTARI, a ? 'acik' : 'kapali'); } catch { /* saklanamazsa yalnız bu oturumda */ } };
  const etkide = durum.tur === 'hesap' || durum.tur === 'etki';
  const siraKapali = !yazabilir || taslak === null || mesgul || etkide || c.plan === null;
  const siraNedeni = c.plan === null ? 'Henüz plan yok; önce planı kurun.' : suzgecli ? 'Sırayı değiştirmek için süzgeci ve aramayı kaldırın.' : null;
  const tasinabilir = !siraKapali && !suzgecli;
  const acik = acik0 || secim.size > 0 || etkide;

  const uygulaSira = (x: SiraIstegi | null, yazi: string): void => {
    if (x === null || !tasinabilir) return;
    setIpucu(yazi);
    void dene(siraKomutu(x), x.isler);
  };
  const kartKonumu = (kart: string): number => P.findIndex((s) => s.k.kok === kart);
  const kartinPlanlilari = (kart: string): string[] => (P.find((s) => s.k.kok === kart)?.emirler ?? []).filter((e) => emirBaslangici(e, m.isler) !== null).map((e) => e.id);
  const emirKonumu = (kart: string, emir: string): number => kartinPlanlilari(kart).indexOf(emir);
  const kartaTasi = (kart: string, hedef: number): void => { uygulaSira(kartTasi(sk, m.isler, kart, hedef), siraIpucu(sk, kart, hedef)); };
  const emreTasi = (kart: string, emir: string, hedef: number): void => {
    const no = P.find((s) => s.k.kok === kart)?.emirler.find((e) => e.id === emir)?.no ?? emir;
    uygulaSira(emirTasi(sk, m.isler, emir, hedef), `${no} siparişinin içinde ${String(hedef + 1)}. sıraya geçer.`);
  };
  const kaydir = (s: SiraSatiri, adim: -1 | 1): void => {
    if (s.alt) { const i = emirKonumu(s.kart, s.emirler[0]!.id); if (i >= 0) emreTasi(s.kart, s.emirler[0]!.id, i + adim); return; }
    const i = kartKonumu(s.kart); if (i >= 0) kartaTasi(s.kart, i + adim);
  };
  const tusla = (ev: KeyboardEvent, s: SiraSatiri): void => {
    if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
    ev.preventDefault(); kaydir(s, ev.key === 'ArrowUp' ? -1 : 1);
  };

  // Sürükle-bırak: kart satırı kartlar arasında, emir satırı yalnız kendi kartının emirleri arasında bırakılır.
  const uygunMu = (s: SiraSatiri): boolean => tutulan !== null && s.sira !== null && (tutulan.emir === null ? true : s.alt && s.kart === tutulan.kart);
  const ustunde = (ev: DragEvent, s: SiraSatiri): void => {
    if (!uygunMu(s)) return;
    ev.preventDefault();
    const r = ((ev.target as Element).closest?.('tr[data-satir]') ?? ev.currentTarget).getBoundingClientRect();
    const once = ev.clientY < r.top + r.height / 2;
    if (birak?.anahtar !== s.anahtar || birak.once !== once) setBirak({ anahtar: s.anahtar, once });
  };
  const birakildi = (ev: DragEvent, s: SiraSatiri): void => {
    ev.preventDefault();
    const t = tutulan, b = birak;
    setTutulan(null); setBirak(null);
    if (t === null || b === null || !uygunMu(s)) return;
    if (t.emir === null) {
      const i = kartKonumu(t.kart), h = kartKonumu(s.kart);
      if (i < 0 || h < 0) return;
      let j = b.once ? h : h + 1; if (i < j) j -= 1;
      kartaTasi(t.kart, j);
    } else {
      const i = emirKonumu(t.kart, t.emir), h = emirKonumu(s.kart, s.emirler[0]!.id);
      if (i < 0 || h < 0) return;
      let j = b.once ? h : h + 1; if (i < j) j -= 1;
      emreTasi(t.kart, t.emir, j);
    }
  };
  const birakIpucu = ((): string | null => {
    if (tutulan === null || birak === null) return null;
    const hedefSatir = satirlar.find((x) => x.anahtar === birak.anahtar);
    if (!hedefSatir) return null;
    if (tutulan.emir !== null) return 'Bırakınca emir siparişinin içinde yer değiştirir; etkisi Uygula\'dan önce yazar.';
    const i = kartKonumu(tutulan.kart), h = kartKonumu(hedefSatir.kart);
    let j = birak.once ? h : h + 1; if (i < j) j -= 1;
    return `Bırakınca: ${siraIpucu(sk, tutulan.kart, j)} Etkisi Uygula'dan önce yazar.`;
  })();

  const secKapa = (a: string): void => { const y = new Set(secim); if (y.has(a)) y.delete(a); else y.add(a); secimYaz(y); };
  const seciliEmirler = secimEmirleri(satirlar, secim);
  const seciliPlansiz = seciliEmirler.filter((e) => e.durum === 'plansiz');
  const yonYaz = async (emirler: readonly { id: string; termin: number | null }[], yon: EmirYonu): Promise<void> => {
    if (taslak === null || yaziyor.current) return;
    const { komutlar, terminsiz } = yonKomutlari(c, emirler, yon);
    if (komutlar.length === 0) { bildir(terminsiz > 0 ? 'Termini olmayan emre Geri verilemez.' : 'Yön zaten bu.'); return; }
    yaziyor.current = true;
    let yazilan = 0;
    try {
      for (const [i, k] of komutlar.entries()) { if (!(await taslak.yaz(k, i === komutlar.length - 1))) break; yazilan++; }
    } finally { yaziyor.current = false; }
    if (yazilan > 0) bildir(`${String(yazilan)} emrin yönü ${YON_YAZISI[yon].toLocaleLowerCase('tr-TR')} oldu${terminsiz > 0 ? `; termini olmayan ${String(terminsiz)} emir ileri kaldı` : ''}. Geri al ile alınır.`);
  };
  const kartSecimi = [...secimKartlari(satirlar, secim)];
  const bastanKurIstegi = (): void => {
    if (!bastanKur) return;
    const tamKartlar = satirlar.filter((s) => !s.alt && secim.has(s.anahtar)).map((s) => s.kart);
    const tam = new Set(tamKartlar);
    bastanKur(tamKartlar, satirlar.filter((s) => s.alt && secim.has(s.anahtar) && !tam.has(s.kart)).map((s) => s.emirler[0]!.id));
  };

  // 4288: liste ortak Tablo'dur. Sürükle-bırak satır olaylarıyla değil listenin kabıyla yakalanır (Tablo satıra olay vermez); satırın
  // durum, alt satır, seçim ve bırakma işaretleri Tablo'nun satırına (tr[data-satir]) yazılır.
  const liste = useRef<HTMLDivElement>(null);
  const satirHaritasi = useMemo(() => new Map(satirlar.map((x) => [x.anahtar, x])), [satirlar]);
  const satirOf = (ev: DragEvent): SiraSatiri | null => {
    const tr = (ev.target as Element).closest?.('tr[data-satir]');
    return tr ? satirHaritasi.get(tr.getAttribute('data-satir') ?? '') ?? null : null;
  };
  useLayoutEffect(() => {
    const kap = liste.current;
    if (!kap) return;
    for (const tr of kap.querySelectorAll<HTMLTableRowElement>(':scope > .tc-tablo-kap > table > tbody > tr[data-satir]')) {
      const x = satirHaritasi.get(tr.getAttribute('data-satir') ?? '');
      if (!x) continue;
      const ozellik: Record<string, string | undefined> = {
        'data-ps-satir': x.anahtar, 'data-d': x.durum, 'data-alt': x.alt ? '' : undefined,
        'data-ps-secili': secim.has(x.anahtar) || (x.alt && secim.has(`k:${x.kart}`)) ? '' : undefined,
        'data-tutulan': tutulan?.anahtar === x.anahtar ? '' : undefined,
        'data-birak': birak?.anahtar === x.anahtar ? (birak.once ? 'once' : 'sonra') : undefined,
      };
      for (const [k, v] of Object.entries(ozellik)) { if (v === undefined) tr.removeAttribute(k); else tr.setAttribute(k, v); }
    }
  });
  const planYon = planYonuYazisi(c);
  const sutunlar: Sutun<SiraSatiri>[] = [
    { anahtar: 'tut', baslik: '', csv: false, kartta: false, hucre: (s) => {
      if (!(tasinabilir && s.sira !== null)) return <span aria-hidden="true" />;
      return (
        <button
          type="button" className="tc-pyq-ps-tut" draggable aria-label={`${s.no} sırasını değiştir (yukarı ve aşağı ok)`} title="Sürükleyin ya da ↑ ↓"
          onDragStart={(ev) => { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', s.anahtar); setTutulan({ anahtar: s.anahtar, kart: s.kart, emir: s.alt ? s.emirler[0]!.id : null }); }}
          onDragEnd={() => { setTutulan(null); setBirak(null); }}
          onKeyDown={(ev) => { tusla(ev, s); }}
        ><Simge ad="sort" boyut="k" /></button>
      );
    } },
    ...(yazabilir ? [{ anahtar: 'sec', baslik: '', csv: false as const, kartRozet: true, hucre: (s: SiraSatiri) => {
      const kartSecili = s.alt && secim.has(`k:${s.kart}`);
      return <label className="tc-pyq-ps-kutu-yer"><input type="checkbox" className="tc-pyq-ps-kutu" checked={secim.has(s.anahtar) || kartSecili} disabled={kartSecili} aria-label={`${s.no} seç`} onChange={() => { secKapa(s.anahtar); }} /></label>;
    } }] : []),
    { anahtar: 'emir', baslik: 'Sıra ve emir', csv: (s) => `${s.sira ?? '-'} ${s.no}`, hucre: (s) => (
      <span className="tc-pyq-ps-emir">
        <span className="tc-pyq-ps-no">{siraHucresi(s)}{s.elle && s.sira !== null && !s.alt && <span className="tc-pyq-ps-elle" title="Elle sırada: termin ve öncelikten önce gelir"><Simge ad="pin" boyut="k" /></span>}</span>
        <span className="tc-pyq-ps-ad"><b className="tc-pyq-mono">{s.no}</b><small>{s.aciklama}</small></span>
      </span>
    ) },
    { anahtar: 'termin', baslik: 'Termin', kirilmaz: true, kartta: true, hucre: (s) => (s.termin === null ? 'yok' : zaman(s.termin)) },
    { anahtar: 'bitis', baslik: 'Plan bitiş', kirilmaz: true, kartta: true, hucre: (s) => (s.bitis === null ? '—' : zaman(s.bitis)) },
    { anahtar: 'yon', baslik: 'Yön', kartta: true, csv: (s) => satirYonu(c, s.emirler), hucre: (s) => {
      const yon = satirYonu(c, s.emirler), terminVar = s.emirler.some((e) => e.termin !== null);
      return (
        <select className="tc-pyq-ps-yon" value={yon} aria-label={`${s.no} yönü`} disabled={!yazabilir || taslak === null || mesgul} data-ayri={yon !== 'plan' ? '' : undefined}
          onChange={(ev) => { const y = ev.target.value; if (y === 'plan' || y === 'ileri' || y === 'geri') void yonYaz(s.emirler, y); }}>
          {yon === 'karisik' && <option value="karisik" disabled>Karışık</option>}
          <option value="plan">{`Plan gibi (${planYon})`}</option>
          <option value="ileri">İleri</option>
          <option value="geri" disabled={!terminVar}>{terminVar ? 'Geri' : 'Geri (termin yok)'}</option>
        </select>
      );
    } },
    { anahtar: 'durum', baslik: 'Durum', csv: (s) => durumYazisi(s), hucre: (s) => <Rozet ton={TON[s.durum]} gorunum="cizgi">{durumYazisi(s)}</Rozet> },
    { anahtar: 'oklar', baslik: '', csv: false, sabit: 'sag', hucre: (s) => {
      if (!(tasinabilir && s.sira !== null)) return <span aria-hidden="true" />;
      const konum = s.alt ? emirKonumu(s.kart, s.emirler[0]!.id) : kartKonumu(s.kart);
      const ilkMi = konum <= 0, sonMu = konum < 0 || konum >= (s.alt ? kartinPlanlilari(s.kart).length : P.length) - 1;
      return (
        <span className="tc-pyq-ps-oklar">
          <button type="button" className="tc-pyq-simge-dugme" aria-label={`${s.no} bir sıra yukarı`} disabled={ilkMi} onClick={() => { kaydir(s, -1); }}><Simge ad="up" boyut="k" /></button>
          <button type="button" className="tc-pyq-simge-dugme" aria-label={`${s.no} bir sıra aşağı`} disabled={sonMu} onClick={() => { kaydir(s, 1); }}><Simge ad="down" boyut="k" /></button>
        </span>
      );
    } },
  ];
  // Sıra no hücresi: elle sıraya basınca yazılır (yalnız sipariş satırında).
  const siraHucresi = (s: SiraSatiri): ReactNode => {
    const surulur = tasinabilir && s.sira !== null;
    if (siraNo?.kart === s.kart && !s.alt) {
      return (
        <input
          type="number" min={1} max={P.length} value={siraNo.deger} aria-label={`${s.no} sıra no`} autoFocus
          onChange={(ev) => { setSiraNo({ kart: s.kart, deger: ev.target.value }); }}
          onBlur={() => { setSiraNo(null); }}
          onKeyDown={(ev) => {
            if (ev.key === 'Escape') setSiraNo(null);
            if (ev.key !== 'Enter') return;
            const n = Number(siraNo.deger); setSiraNo(null);
            if (Number.isInteger(n) && n >= 1) kartaTasi(s.kart, n - 1);
          }}
        />
      );
    }
    if (s.sira === null) return <span title="Plansız emir sıraya girmez; önce yerleştirin">—</span>;
    if (!s.alt && surulur) return <button type="button" className="tc-pyq-ps-no-dugme" title="Sıra no yazın" aria-label={`${s.no} sıra no ${s.sira}; değiştir`} onClick={() => { setSiraNo({ kart: s.kart, deger: s.sira ?? '' }); }}>{s.sira}</button>;
    return <span>{s.sira}</span>;
  };
  // Adımları açılan satır: tek emirli sipariş satırı ve çok emirli siparişin emir satırları.
  const emirOf = (s: SiraSatiri): KokpitEmri | null => (s.emirler.length === 1 && s.emirler[0]!.adimlar.length > 0 && (s.alt || satirlar.every((y) => !y.alt || y.kart !== s.kart)) ? s.emirler[0]! : null);

  // 4288 (Arayüz bicim 1): kaynak değişince emrin ilk adım saati, dolayısıyla sırası değişebilir; satır gözden kaçmasın diye yeni yeri
  // bildirilir, liste satıra kayar ve satır kısa süre vurgulanır. İzleme bildirimle ya da süresi dolunca biter.
  const izlenen = useRef<{ anahtar: string; sira: string | null; no: string; t: number } | null>(null);
  const kaynakTasi = (isId: string, kaynak: string, baslangic: number): void => {
    const x = satirlar.find((y) => emirOf(y)?.adimlar.some((a) => a.id === isId) === true);
    izlenen.current = x ? { anahtar: x.anahtar, sira: x.sira, no: x.no, t: Date.now() } : null;
    tasi?.(isId, kaynak, baslangic);
  };
  // Taslağa yazma ve ardından gelen dizme sırayı birkaç kez değiştirebilir: taslak durulunca (mesgul bitince) bir kez bildirilir.
  const harita = useRef(satirHaritasi);
  harita.current = satirHaritasi;
  const izSaati = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (izSaati.current !== null) clearTimeout(izSaati.current); }, []);
  useEffect(() => {
    if (izSaati.current !== null) { clearTimeout(izSaati.current); izSaati.current = null; }
    const z = izlenen.current;
    if (!z || mesgul) return;
    if (Date.now() - z.t > IZ_SURESI_MS) { izlenen.current = null; return; }
    if (satirHaritasi.get(z.anahtar)?.sira === z.sira) return;
    izSaati.current = setTimeout(() => {
      izSaati.current = null;
      const x = harita.current.get(z.anahtar);
      if (izlenen.current !== z || !x || x.sira === z.sira) return;
      izlenen.current = null;
      bildir(`${z.no} ${z.sira ?? '—'}. sıradan ${x.sira ?? '—'}. sıraya geçti.`);
      const kap = liste.current?.querySelector<HTMLElement>(':scope > .tc-tablo-kap') ?? null;
      const tr = [...(kap?.querySelectorAll<HTMLElement>('tr[data-ps-satir]') ?? [])].find((y) => y.getAttribute('data-ps-satir') === z.anahtar);
      if (!kap || !tr) return;
      // Satır, yapışkan başlığın hemen altına gelir; açık adım tablosu altında görünür kalır.
      kap.scrollTop += tr.getBoundingClientRect().top - kap.getBoundingClientRect().top - (kap.querySelector('thead')?.getBoundingClientRect().height ?? 0);
      tr.setAttribute('data-vurgu', '');
      setTimeout(() => { tr.removeAttribute('data-vurgu'); }, 2400);
    }, IZ_BEKLEME_MS);
  }, [satirHaritasi, mesgul, bildir]);

  if (satirlar.length === 0) return null;
  return (
    <section className="tc-pyq-ps" aria-label="Plan sırası">
      <header className="tc-pyq-ps-ust">
        <h3>
          <button type="button" className="tc-pyq-ps-ac" aria-expanded={acik} aria-controls={acik ? 'tc-pyq-ps-icerik' : undefined} disabled={acik && !acik0} onClick={() => { acSec(!acik0); }}>
            <Simge ad="chev-right" boyut="k" /><Simge ad="list" boyut="k" />Plan sırası<small>{`${String(emirSayisi)} emir${elle.length > 0 ? ` · ${String(elle.length)} elle` : ''}`}</small>
          </button>
        </h3>
        {acik && <small>{siraNedeni ?? (yazabilir ? 'Tutamakla sürükleyin ya da ↑ ↓. Elle sıra termin ve öncelikten önce gelir; taslağa girer, Geri al ile döner.' : 'Planı yalnız yazabilen kişi değiştirir.')}</small>}
        {acik && yazabilir && elle.length > 0 && (
          <button type="button" className="tc-pyq-kucuk" disabled={!tasinabilir} onClick={() => { uygulaSira(elleSirayiKaldir(sk, m.isler), 'Elle sıra kalkar; emirler kuralla dizilir.'); }}>Elle sırayı kaldır</button>
        )}
      </header>
      {acik && (<div className="tc-pyq-ps-icerik" id="tc-pyq-ps-icerik">
      {secim.size > 0 && yazabilir && (
        <div className="tc-pyq-ps-secim" role="toolbar" aria-label="Seçilenler">
          <b>{secimOzeti(satirlar, secim)}</b>
          <div className="tc-pyq-ps-secim-dugmeler">
          <span className="tc-pyq-ps-menu-yer">
            <button type="button" className="tc-pyq-kucuk" data-ps-yerlestir="" aria-expanded={menu === 'yerlestir'} disabled={!yerlestir || seciliPlansiz.length === 0 || mesgul}
              title={seciliPlansiz.length === 0 ? 'Seçimde planda yeri olmayan emir yok' : `${String(seciliPlansiz.length)} plansız emir yerleşir`} onClick={() => { setMenu(menu === 'yerlestir' ? null : 'yerlestir'); }}>
              <Simge ad="play" boyut="k" />Yerleştir<Simge ad="down" boyut="k" />
            </button>
            {menu === 'yerlestir' && yerlestir && (
              <span className="tc-pyq-ps-menu" role="menu" aria-label="Yerleştir">
                <button type="button" role="menuitem" onClick={() => { setMenu(null); yerlestir(seciliPlansiz.map((e) => e.id), 'ileri'); }}>İleri<small>İlk boş saat</small></button>
                <button type="button" role="menuitem" disabled={seciliPlansiz.every((e) => e.termin === null)} onClick={() => { setMenu(null); yerlestir(seciliPlansiz.map((e) => e.id), 'geri'); }}>
                  Geri<small>{seciliPlansiz.every((e) => e.termin === null) ? 'Termini yok' : 'Termine yetişecek en geç saat'}</small>
                </button>
              </span>
            )}
          </span>
          <button type="button" className="tc-pyq-kucuk" data-ps-bastan="" disabled={!bastanKur || mesgul} onClick={bastanKurIstegi}><Simge ad="rotate" boyut="k" />Baştan kur</button>
          <span className="tc-pyq-ps-menu-yer">
            <button type="button" className="tc-pyq-kucuk" data-ps-yon="" aria-expanded={menu === 'yon'} disabled={taslak === null || mesgul} onClick={() => { setMenu(menu === 'yon' ? null : 'yon'); }}>Yön<Simge ad="down" boyut="k" /></button>
            {menu === 'yon' && (
              <span className="tc-pyq-ps-menu" role="menu" aria-label="Seçilenlerin yönü">
                {(['plan', 'ileri', 'geri'] as const).map((y) => (
                  <button type="button" key={y} role="menuitem" disabled={y === 'geri' && seciliEmirler.every((e) => e.termin === null)} onClick={() => { setMenu(null); void yonYaz(seciliEmirler, y); }}>
                    {y === 'plan' ? `Plan gibi (${planYon})` : YON_YAZISI[y]}<small>{y === 'geri' ? 'Termine yetişecek en geç saat' : y === 'ileri' ? 'İlk boş saat' : 'Tüm planın yönü'}</small>
                  </button>
                ))}
              </span>
            )}
          </span>
          <button type="button" className="tc-pyq-kucuk" data-ps-basa="" disabled={!tasinabilir} title={siraNedeni ?? undefined}
            onClick={() => { uygulaSira(basaAl(sk, m.isler, new Set(kartSecimi)), `${String(kartSecimi.length)} sipariş sırada başa geçer.`); }}>Sırada başa al</button>
          <button type="button" className="tc-pyq-kucuk" onClick={() => { setMenu(null); secimYaz(new Set()); }}>Seçimi bırak</button>
          </div>
        </div>
      )}
      {(durum.tur === 'hesap' || durum.tur === 'etki' || durum.tur === 'hata') && (
        <div className="tc-pyq-ps-etki" role="status">
          <p><b>{ipucu}</b>{durum.tur === 'hesap' && <small>Etkisi hesaplanıyor</small>}</p>
          {durum.tur === 'hata' && <p className="tc-pyq-ayar-hata" role="alert">{durum.ileti}</p>}
          {durum.tur === 'etki' && <EtkiBolumu ad="Sıranın etkisi" e={durum.e} uygula={() => { void uygula(durum.e); }} vazgec={() => { void vazgec(); }} />}
        </div>
      )}
      {birakIpucu !== null && <p className="tc-pyq-ps-ipucu" role="status">{birakIpucu}</p>}
      <div className="tc-pyq-ps-liste" ref={liste} onDragOver={(ev) => { const x = satirOf(ev); if (x) ustunde(ev, x); }} onDrop={(ev) => { const x = satirOf(ev); if (x) birakildi(ev, x); }}>
        <Tablo etiket="Plan sırası" kip="kayit" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(s) => s.anahtar}
          ayrinti={(s) => (emirOf(s) === null ? null : <AdimTablosu e={emirOf(s)!} m={m} zaman={zaman} yazabilir={yazabilir} kilitli={taslak === null || mesgul} tasi={tasi ? kaynakTasi : null} bolAc={bolAc} bolAcik={bolAcik} />)} />
      </div>
      </div>)}
    </section>
  );
}

// 4288: açılan emrin adımları. Kaynak sütunu istasyon makineliyse makine, insanlıysa kişi seçicisidir; seçim tahtadaki taşımadır (o kaynakta
// öncülden sonraki ilk boşluk, adım orada kilitlenir; önizleme emri geç bırakıyorsa sorulur; taslağa girer, Geri al ile döner). Parça sütunu
// adımın kaç parçaya bölüneceğidir: seçilince Planda böl paneli o sayıda eşit parçayla açılır, etkisi orada görülür.
interface AdimTablosuOzellikleri {
  e: KokpitEmri;
  m: Pick<KokpitModeli, 'isler' | 'tezgahlar' | 'acik' | 'simdi'>;
  zaman: (t: number) => string;
  yazabilir: boolean;
  // Taslak yokken ya da komut sürerken seçiciler geçici kapalıdır (neden yazılmaz).
  kilitli: boolean;
  tasi: ((isId: string, kaynak: string, baslangic: number) => void) | null;
  bolAc: ((isId: string, parca: number) => void) | null;
  bolAcik: { isId: string; parca: number } | null;
}
const ADIM_DURUMU: Readonly<Record<AdimSatiri['durum'], [string, RozetTonu]>> = {
  plansiz: ['Plansız', 'uyari'], bekliyor: ['Planlı', 'bilgi'], basladi: ['Başladı', 'bilgi'], bitti: ['Bitti', 'tamam'],
};
function AdimTablosu({ e, m, zaman, yazabilir, kilitli, tasi, bolAc, bolAcik }: AdimTablosuOzellikleri) {
  const l = adimSatirlari(m, e, yazabilir);
  const kaynakSec = (a: AdimSatiri, kaynak: string): void => {
    if (!tasi || kaynak === a.kaynak) return;
    const S = kaynakBaslangici(m, e, a.id, kaynak);
    if (S !== null) tasi(a.id, kaynak, S);
  };
  const sutunlar: Sutun<AdimSatiri>[] = [
    { anahtar: 'adim', baslik: 'Adım', hucre: (a) => <span className="tc-pyq-ps-adim"><b>{a.no}. {a.ad}</b>{a.istasyon && <small>{a.istasyon}</small>}</span> },
    { anahtar: 'kaynak', baslik: 'Makine / kişi', kartta: true, kartTamSatir: true, csv: (a) => (a.paylar.length ? a.paylar.map((p) => p.kaynak).join(' + ') : a.adaylar.find((y) => y.id === a.kaynak)?.ad ?? ''), hucre: (a) => {
      if (a.tur === 'fason') return <span className="tc-pyq-ps-kaynak-yazi">Fason</span>;
      if (a.paylar.length > 0) return <span className="tc-pyq-ps-kaynak-yazi" title={a.kaynakNedeni ?? undefined}>{a.paylar.map((p) => `${p.adet === null ? '' : `${String(p.adet)} · `}${p.kaynak}`).join(' + ')}</span>;
      return (
        <label className="tc-pyq-ps-kaynak">
          <Simge ad={a.tur === 'kisi' ? 'user' : 'cpu'} boyut="k" />
          <select value={a.kaynak ?? ''} aria-label={`${a.no}. adım ${KAYNAK_ADI[a.tur].toLocaleLowerCase('tr-TR')}`} disabled={a.kaynakNedeni !== null || !tasi || kilitli} title={a.kaynakNedeni ?? undefined}
            onChange={(ev) => { kaynakSec(a, ev.target.value); }}>
            {a.kaynak === null && <option value="" disabled>{`${KAYNAK_ADI[a.tur]} seçin`}</option>}
            {a.adaylar.map((y) => <option key={y.id} value={y.id}>{y.ad}</option>)}
          </select>
          {a.durum === 'basladi' && a.kaynakNedeni === null && <small className="tc-pyq-ps-suren" data-suren-tasima="">{SUREN_TASIMA}</small>}
        </label>
      );
    } },
    { anahtar: 'parca', baslik: 'Parça', kartta: true, kartTamSatir: true, csv: (a) => a.parca, hucre: (a) => {
      if (a.tur === 'fason') return null;
      const taslakta = bolAcik?.isId === a.id ? bolAcik.parca : null;
      return (
      <select className="tc-pyq-ps-parca" value={String(taslakta ?? a.parca)} data-taslak={taslakta !== null ? '' : undefined} aria-label={`${a.no}. adım kaç parça`} disabled={a.bolNedeni !== null || !bolAc || kilitli} title={a.bolNedeni ?? 'Adım bu kadar parçaya bölünür; her parça ayrı kaynakta'}
        onChange={(ev) => { bolAc?.(a.id, Number(ev.target.value)); }}>
        {Array.from({ length: Math.max(a.enCokParca, a.parca, taslakta ?? 1) }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{`${n === 1 ? 'Bölünmez' : `${String(n)} parça`}${n === taslakta ? ' (taslak)' : ''}`}</option>)}
      </select>
      );
    } },
    { anahtar: 'plan', baslik: 'Plan', kirilmaz: true, kartta: true, csv: (a) => (a.S === null ? '' : `${zaman(a.S)} - ${zaman(a.C ?? a.S)}`), hucre: (a) => (a.S === null ? null : `${zaman(a.S)} – ${zaman(a.C ?? a.S)}`) },
    { anahtar: 'durum', baslik: 'Durum', csv: (a) => ADIM_DURUMU[a.durum][0], hucre: (a) => <Rozet ton={ADIM_DURUMU[a.durum][1]} gorunum="cizgi">{ADIM_DURUMU[a.durum][0]}</Rozet> },
  ];
  return (
    <div className="tc-pyq-ps-adimlar">
      <Tablo etiket={`${e.no} adımları`} kip="kayit" sutunlar={sutunlar} satirlar={l} satirAnahtari={(a) => a.id} />
    </div>
  );
}
