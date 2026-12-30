import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Dugme, Rozet, Simge, type RozetTonu } from '../../../../ortak/arayuz/index.ts';
import { isTasiOnizle } from '../motor/atolye/gonder.ts';
import type { Derleme, OkunanPlan } from '../motor/kurallar.ts';
import { AdimNedeni } from './AdimNedeni.tsx';
import { kaynaksizYazisi, useAdimNedenleri } from './adim-nedenleri.ts';
import { bolunemezNedeni } from './ElleBol.tsx';
import { EmirYonu, type EmirYonuOzellikleri } from './EmirYonu.tsx';
import { MalzemeSatirlari } from './MalzemeSatiri.tsx';
import { malzemeNedeni, malzemeVarsayimi, terminYazisi, type EmirMalzemeleri } from './malzeme.ts';
import { OdakPaneli } from './OdakPaneli.tsx';
import { planaAlOnizle, type PlanaAlOnizlemesi } from './plana-al.ts';
import { DURUS_OKUNMADI, adimBeklemeYazisi, adimSecimleri, adimUzamaYazisi, bagimlilik, durumYazisi, durusOkunmadi, firmaSatiri, eksikAdimlar, eksikNedeni, enCokBekleyen, fasonMu, ilkBosluk, kismiPlanli, onizlemeBitisi, sureYaz, tasimaSaati, tasinabilir, DURDURMA_BEKLIYOR, SUREN_TASIMA, type AdimBeklemesi, type AdimSecimi, type EmirDurumu, type FirmaYazisi, type KokpitEmri, type KokpitModeli, type KolNotlari, type TurAdayi } from './kurallar.ts';
import { bitisYazisi } from './tablo.ts';
import { adimYeri, bosYerler, siradakiAdim, tasimaAdaylari, uygunTezgahlar, type BosYer, type SiraKarti } from './yerlestirme.ts';
import { kisitYazisi, tezgahKisitlari, uyarisizlarOnce } from './kisit.ts';
import './yerlestirme.css';

// Kokpit'in yukarıdan aşağı düzeninin üst iki bölümü (3297 a): 1 sıra kartları, 2 seçilen kartın emirleri ve adımları. Plansız emirde
// kişi adım adım tezgâh seçer (adıma basar, boş yere basar); seçimler ekranda birikir, son tezgâh adımı seçilince emir tek değişiklik
// olarak taslağa yazılır (plana alma bir emrin bütün adımlarını tek komutla yerleştirir). Yerleri sunucu önizlemesi verir.

const TON: Record<EmirDurumu, RozetTonu> = { gec: 'hata', risk: 'uyari', plansiz: 'uyari', iyi: 'tamam' };
const KART_ADI: Record<EmirDurumu, string> = { gec: 'Geç', risk: 'Riskli', plansiz: 'Yeni', iyi: 'Planlı' };

export interface SiraSeridiOzellikleri {
  kartlar: readonly SiraKarti[];
  secili: string | null;
  sec: (kok: string) => void;
  // "28.10 Çar 17:00" biçiminde yazar (Kokpit'in zaman yazıcısı).
  zaman: (t: number) => string;
  // Karta bağlı değişikliklerin (saha olayı, geride kalan iş) sayısı (kök kimliğiyle); kartta yazar.
  olay?: ReadonlyMap<string, number>;
  // Başlığın sağındaki yer (bütün gelenleri açan düğme).
  sag?: ReactNode;
  // Sipariş bağı okunabildiyse true: siparişe bağlı olmayan emrin kartında "Siparişsiz" yazar. Okunamadıysa hiçbir kart öyle işaretlenmez.
  bagVar?: boolean;
}

export function SiraSeridi({ kartlar, secili, sec, zaman, olay, sag, bagVar = false }: SiraSeridiOzellikleri) {
  // Seçili kart şeritte görünür kalır (dar ekranda şerit yatay kayar; seçim tahtadan da gelebilir).
  const liste = useRef<HTMLUListElement | null>(null);
  useEffect(() => {
    const k = liste.current, el = secili === null ? null : k?.querySelector<HTMLElement>('[aria-pressed="true"]');
    // Kart yarım kesilmesin diye seçili kart şeridin başına hizalanır.
    if (k && el && typeof k.scrollTo === 'function') k.scrollTo({ left: Math.max(0, (el.parentElement?.offsetLeft ?? el.offsetLeft) - (k.firstElementChild as HTMLElement | null ?? el).offsetLeft) });
  }, [secili, kartlar.length]);
  return (
    <section className="tc-pyq-bolum" aria-label="Siparişler, sırasıyla">
      <h2><b className="tc-pyq-bolum-no">1</b>Siparişler, sırasıyla<small>Sıra: termin</small>{sag}</h2>
      {kartlar.length === 0 ? <p className="tc-pyq-not">Planda ve sırada sipariş ya da emir yok.</p> : (
        <ul className="tc-pyq-sira" ref={liste}>
          {kartlar.map((k, i) => {
            const bas = k.emirler[0];
            const kismi = k.yerlesen > 0 && k.yerlesen < k.adim;
            const termin = k.termin === null ? 'termin yok' : `termin ${zaman(k.termin).slice(0, 9)}`;
            const siparissiz = k.siparis === null && bagVar;
            return (
              <li key={k.kok}>
                <button type="button" data-kart={k.kok} data-siparis={k.siparis ? '' : undefined} aria-pressed={secili === k.kok} title={siparissiz ? 'Siparişe bağlı değil (stok ya da elle açılan emir)' : undefined} onClick={() => { sec(k.kok); }}>
                  <span className="tc-pyq-sira-bas">
                    <b className="tc-pyq-sira-no">{i + 1}</b><b className="tc-pyq-mono">{k.siparis?.no ?? bas?.no ?? k.kok}</b>
                    <Rozet ton={kismi ? 'bilgi' : TON[k.durum]} gorunum="cizgi">{kismi ? `${String(k.yerlesen)} / ${String(k.adim)}` : KART_ADI[k.durum]}</Rozet>
                  </span>
                  <small>{k.siparis ? `${k.siparis.musteri !== null ? `${k.siparis.musteri} · ` : ''}${String(k.emirler.length)} emir` : `${siparissiz ? 'Siparişsiz · ' : ''}${bas?.urun ?? ''}`} · {termin}</small>
                  <progress max={Math.max(1, k.adim)} value={k.yerlesen} aria-hidden="true" />
                  <small>{`${String(k.yerlesen)} / ${String(k.adim)} operasyon yerleşti`}{(olay?.get(k.kok) ?? 0) > 0 ? <b data-olay=""> · {String(olay?.get(k.kok))} değişiklik</b> : null}</small>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

type Onizleme = { tezgah: string; oz: PlanaAlOnizlemesi };
// Teslimden geriye aramanın sonucu: yer (yazılacak hamle; S ilk adımın oturacağı saat), sigmaz (en erken yerleşim de termini geçiyor),
// bilinmez (emrin bitişi hesaplanamıyor), red (seçim emri yerleştirmiyor).
export type GeriSonucu =
  | { tur: 'yer'; aday: TurAdayi; tezgah: string; S: number; bitis: number | null }
  | { tur: 'sigmaz'; bitis: number } | { tur: 'bilinmez' } | { tur: 'red'; ileti: string };
// Geriye yerleştirmenin onay penceresinde yazılacak özet.
export interface GeriOzeti { tezgah: string; S: number; bitis: number | null }
// Bir adım için en çok bu kadar aday tezgâha sorulur (her soru sunucuda bütün çalışmayı okur); rota sırasındaki ilkler alınır.
export const ADAY_SINIRI = 6;
// Plansız emrin seç-yerleştir durumu. `etkin` değilken sunucuya sorulmaz (kartta birden çok emir olabilir; yalnız biri çalışır).
export function useYerlestirme(m: KokpitModeli, e: KokpitEmri, surum: number | null, etkin: boolean) {
  const [sec, setSec] = useState<Record<string, AdimSecimi>>({});
  const [adim, setAdim] = useState<string | null>(null);
  // Sistem seçimi: ilk adımın adayları sırayla denenir, emri en erken bitiren alınır (adım adım plana almayla aynı yol).
  const [sistem, setSistem] = useState<Onizleme | 'okunamadi' | null>(null);
  const [yerler, setYerler] = useState<{ adim: string; l: BosYer[]; oz: Onizleme[] } | null>(null);
  const ilk = e.adimlar[0];
  const plansiz = e.durum === 'plansiz';
  const ilkSaat = tasimaSaati(m.simdi, m.simdi);
  // Tabloda ilk adımın saati elle girilebilir (3318); girilmediyse şimdi.
  const ilkBas = (ilk ? sec[ilk.id]?.baslangic : undefined) ?? ilkSaat;
  const [ongoru, setOngoru] = useState<{ anahtar: string; oz: PlanaAlOnizlemesi | null } | null>(null);
  const secili = adim !== null && e.adimlar.some((a) => a.id === adim && adimYeri(m, a, {}) !== 'fason' && adimYeri(m, a, {}) !== 'yerli') ? adim : siradakiAdim(m, e, sec);
  // Emir ya da ortak çalışmanın sürümü değişince birikmiş seçimler düşer: eski plana göre seçilmiş yer yazılmaz. Önizlemeler sürüm
  // başına bellekte tutulur; aynı soru ikinci kez sunucuya gitmez.
  const bellek = useRef(new Map<string, Promise<PlanaAlOnizlemesi | null>>());
  useEffect(() => { setSec({}); setAdim(null); setSistem(null); setYerler(null); setOngoru(null); bellek.current.clear(); }, [e.id, surum]);
  // Süren soru da paylaşılır: iki etki aynı anda aynı tezgâhı sorarsa tek istek gider.
  const sor = (g: Parameters<typeof planaAlOnizle>[0], v: number): Promise<PlanaAlOnizlemesi | null> => {
    const k = JSON.stringify(g);
    const var_ = bellek.current.get(k);
    if (var_) return var_;
    const soz = planaAlOnizle(g, v).then((oz) => {
      // Okunamayan önizleme bellekte tutulmaz: sonraki denemede yeniden sorulur.
      if (oz === null && bellek.current.get(k) === soz) bellek.current.delete(k);
      return oz;
    });
    bellek.current.set(k, soz);
    return soz;
  };

  const calisir = etkin && plansiz && surum !== null && ilk !== undefined;
  useEffect(() => {
    if (!calisir) return undefined;
    let gecerli = true;
    void (async () => {
      let en: Onizleme | null = null;
      const bitis = (x: PlanaAlOnizlemesi): number => (x.gecerli ? x.bitis ?? Number.POSITIVE_INFINITY : Number.POSITIVE_INFINITY);
      for (const tezgah of ilk.adaylar.filter((t) => !fasonMu(t)).slice(0, ADAY_SINIRI)) {
        const oz = await sor({ emirId: e.id, tezgah, baslangic: ilkSaat }, surum);
        if (!gecerli) return;
        if (oz !== null && (en === null || (!en.oz.gecerli && oz.gecerli) || bitis(oz) < bitis(en.oz) - 0.01)) en = { tezgah, oz };
      }
      setSistem(en ?? 'okunamadi');
    })();
    return () => { gecerli = false; };
    // Emir, sürüm ve ilk saat değişince yeniden sorulur; aday listesi emre bağlıdır.
  }, [calisir, e.id, surum, ilkSaat]);

  const sistemIlk = sistem !== null && sistem !== 'okunamadi' ? sistem.tezgah : null;
  // İlk adımın boş yerleri sistemin seçtiği tezgâha bağlı değildir: sistem seçimi sonradan gelince liste yeniden sorulup bir an
  // boşalmasın diye anahtara yalnız sonraki adımlarda girer.
  const anahtar = JSON.stringify([e.id, secili, sec, secili === ilk?.id ? null : sistemIlk, ilkSaat]);
  useEffect(() => {
    if (!calisir || secili === null || !ilk) { setYerler(null); return undefined; }
    const ilkMi = secili === ilk.id;
    const ilkTezgah = sec[ilk.id]?.tezgah ?? sistemIlk;
    if (!ilkMi && ilkTezgah === null) return undefined;
    let gecerli = true;
    setYerler(null);
    void (async () => {
      const oz: Onizleme[] = [];
      for (const t of uygunTezgahlar(e, secili).slice(0, ADAY_SINIRI)) {
        // Boş yer, tezgâhın en erken yeridir: adımın satırda girilmiş saati bu soruya girmez (öteki adımların seçimleri girer).
        const deneme = { ...sec, [secili]: { tezgah: t } };
        const adimlar = adimSecimleri(e, deneme);
        const x = await sor({ emirId: e.id, tezgah: ilkMi ? t : ilkTezgah ?? t, baslangic: ilkMi ? ilkSaat : ilkBas, ...(adimlar.length > 0 ? { adimlar } : {}) }, surum);
        if (!gecerli) return;
        if (x !== null) oz.push({ tezgah: t, oz: x });
      }
      setYerler({ adim: secili, l: bosYerler(secili, oz.map((o) => ({ tezgah: o.tezgah, gecerli: o.oz.gecerli, isler: o.oz.isler }))), oz });
    })();
    return () => { gecerli = false; };
    // Seçimler anahtarda toplanır; nesneler her çizimde yenidir.
  }, [anahtar, calisir, surum]);

  // Tezgâh seçimi: seçim birikir; tezgâhı seçilmemiş adım kalmadıysa hazır hamle döner (çağıran taslağa yazar), kaldıysa null.
  const tezgahSec = (tezgah: string): { aday: TurAdayi; gecBirakir: boolean } | null => {
    if (secili === null || !ilk) return null;
    const yeni = { ...sec, [secili]: { ...sec[secili], tezgah } };
    setSec(yeni); setAdim(null);
    if (siradakiAdim(m, e, yeni) !== null) return null;
    const ilkTezgah = yeni[ilk.id]?.tezgah ?? sistemIlk;
    if (ilkTezgah === null) return null;
    const adimlar = adimSecimleri(e, yeni);
    const bitis = yerler?.oz.find((o) => o.tezgah === tezgah)?.oz.bitis ?? null;
    return { aday: { isId: ilk.id, tezgah: ilkTezgah, baslangic: ilkBas, planaAl: e.id, ...(adimlar.length > 0 ? { adimlar } : {}) }, gecBirakir: bitis !== null && e.termin !== null && bitis - e.termin > 0.01 };
  };
  // Tablodan giriş (3318): tezgâh ve saat satırda yazılır, seçim birikir ama kendiliğinden yazılmaz; birikenin sonucu sunucuya sorulur
  // (öngörü), kişi "Seçimlerle yerleştir" ile yazar. Boş bırakılan alanı sistem doldurur.
  const alanYaz = (adimId: string, alan: AdimSecimi): void => {
    setSec((o) => {
      const yeni = { ...o[adimId], ...alan }, hepsi = { ...o };
      if (yeni.tezgah === undefined && yeni.baslangic === undefined) delete hepsi[adimId]; else hepsi[adimId] = yeni;
      return hepsi;
    });
    setAdim(adimId);
  };
  const secimVar = Object.keys(sec).length > 0;
  const ongoruAnahtari = JSON.stringify([e.id, sec, sistemIlk, ilkSaat]);
  useEffect(() => {
    if (!calisir || !secimVar || !ilk) { setOngoru(null); return undefined; }
    const ilkTezgah = sec[ilk.id]?.tezgah ?? sistemIlk;
    if (ilkTezgah === null) return undefined;
    let gecerli = true;
    const adimlar = adimSecimleri(e, sec);
    void sor({ emirId: e.id, tezgah: ilkTezgah, baslangic: ilkBas, ...(adimlar.length > 0 ? { adimlar } : {}) }, surum).then((oz) => { if (gecerli) setOngoru({ anahtar: ongoruAnahtari, oz }); });
    return () => { gecerli = false; };
    // Seçimler anahtarda toplanır.
  }, [ongoruAnahtari, calisir, surum]);
  const guncelOngoru = ongoru !== null && ongoru.anahtar === ongoruAnahtari ? ongoru.oz : null;
  const secimle = (): { aday: TurAdayi; gecBirakir: boolean } | null => {
    if (!ilk || !secimVar || guncelOngoru === null || !guncelOngoru.gecerli) return null;
    const ilkTezgah = sec[ilk.id]?.tezgah ?? sistemIlk;
    if (ilkTezgah === null) return null;
    const adimlar = adimSecimleri(e, sec), bitis = guncelOngoru.bitis;
    return { aday: { isId: ilk.id, tezgah: ilkTezgah, baslangic: ilkBas, planaAl: e.id, ...(adimlar.length > 0 ? { adimlar } : {}) }, gecBirakir: bitis !== null && e.termin !== null && bitis - e.termin > 0.01 };
  };
  // Teslimden geriye (3318 2. dilim): ilk adımın, emri terminine yetiştiren en geç başlangıcı aranır. Sunucunun plana-al önizlemesi ileriye
  // hesaplar; başlangıç geciktikçe bitiş de gecikir, bu yüzden çeyrek saatlik ızgarada ikiye bölerek aranır (en çok on beş soru). Seçilen
  // tezgâhlar korunur. Termini olmayan ya da bitişi bilinmeyen (fason kuyruklu) emirde aranmaz.
  const geriAra = async (): Promise<GeriSonucu | null> => {
    if (!calisir || !ilk || e.termin === null) return null;
    const ilkTezgah = sec[ilk.id]?.tezgah ?? sistemIlk;
    if (ilkTezgah === null) return null;
    const adimlar = adimSecimleri(e, sec), termin = e.termin;
    const dene = (S: number): Promise<PlanaAlOnizlemesi | null> => sor({ emirId: e.id, tezgah: ilkTezgah, baslangic: S, ...(adimlar.length > 0 ? { adimlar } : {}) }, surum);
    const uyar = (x: PlanaAlOnizlemesi | null): boolean => x !== null && x.gecerli && x.bitis !== null && x.bitis <= termin + 0.01;
    const hamle = (S: number, x: PlanaAlOnizlemesi): GeriSonucu => ({ tur: 'yer', aday: { isId: ilk.id, tezgah: ilkTezgah, baslangic: S, planaAl: e.id, ...(adimlar.length > 0 ? { adimlar } : {}) }, tezgah: ilkTezgah, S: x.isler.find((i) => i.isId === ilk.id)?.S ?? S, bitis: x.bitis });
    const enErken = await dene(ilkBas);
    if (enErken === null) return null;
    if (!enErken.gecerli) return { tur: 'red', ileti: enErken.ileti ?? 'Bu seçimle emir yerleşmiyor.' };
    if (enErken.bitis === null) return { tur: 'bilinmez' };
    if (!uyar(enErken)) return { tur: 'sigmaz', bitis: enErken.bitis };
    // a: uyduğu bilinen, b: uymadığı bilinen ızgara adımı (ilkBas'tan çeyrek saat sayısı).
    let a = 0, b = Math.floor((termin - ilkBas) * 4) + 1, en: PlanaAlOnizlemesi = enErken;
    while (b - a > 1) {
      const o = Math.floor((a + b) / 2), x = await dene(ilkBas + o / 4);
      if (x !== null && uyar(x)) { a = o; en = x; } else b = o;
    }
    return hamle(ilkBas + a / 4, en);
  };
  // Hepsini en erken yere: seçimsiz plana alma; tezgâhı sistem seçer.
  const hepsi = (): { aday: TurAdayi; gecBirakir: boolean } | null => {
    if (!ilk || sistem === null || sistem === 'okunamadi' || !sistem.oz.gecerli) return null;
    const bitis = sistem.oz.bitis;
    return { aday: { isId: ilk.id, tezgah: sistem.tezgah, baslangic: ilkSaat, planaAl: e.id }, gecBirakir: bitis !== null && e.termin !== null && bitis - e.termin > 0.01 };
  };
  return { sec, secili, adimSec: setAdim, sistem, yerler: yerler !== null && yerler.adim === secili ? yerler.l : null, tezgahSec, hepsi, sifirla: () => { setSec({}); setAdim(null); }, alanYaz, ongoru: guncelOngoru, ongoruBekliyor: secimVar && guncelOngoru === null, secimle, sonAlan: adim, geriAra };
}

// Planlı adımın taşınabileceği yerler (3297-4): aday yerler sırayla sunucu önizlemesine sorulur, geçersiz yer listeye girmez. Sorular
// sürüm başına bellekte tutulur; adım, plan ya da sürüm değişince kalan sorular düşer. `isId` null iken sorulmaz.
// bitis: taşımadan sonra emrin biteceği an (itilen adımlarla); hesaplanamıyorsa null.
export interface TasimaYeri extends BosYer { baslangic: number; bitis: number | null }
export function useTasima(m: KokpitModeli, e: KokpitEmri, isId: string | null, surum: number | null): TasimaYeri[] | null {
  const [yerler, setYerler] = useState<{ anahtar: string; l: TasimaYeri[] } | null>(null);
  const bellek = useRef(new Map<string, ReturnType<typeof isTasiOnizle>>());
  useEffect(() => { bellek.current.clear(); }, [e.id, surum]);
  const adaylar = useMemo(() => (isId === null ? [] : tasimaAdaylari(m, e, isId, ADAY_SINIRI)), [m, e, isId]);
  const anahtar = JSON.stringify([isId, adaylar]);
  useEffect(() => {
    if (isId === null) { setYerler(null); return undefined; }
    let gecerli = true;
    setYerler(null);
    void (async () => {
      const oz: { tezgah: string; gecerli: boolean; isler: { isId: string; tezgah: string; S: number; C: number }[] }[] = [];
      for (const a of adaylar) {
        const k = `${isId}|${a.tezgah}|${String(a.baslangic)}`;
        let soz = bellek.current.get(k);
        if (!soz) {
          const yeni = isTasiOnizle({ isId, tezgah: a.tezgah, baslangic: a.baslangic }).then((x) => {
            if (x === null && bellek.current.get(k) === yeni) bellek.current.delete(k);
            return x;
          });
          bellek.current.set(k, yeni); soz = yeni;
        }
        const x = await soz;
        if (!gecerli) return;
        if (x !== null) oz.push({ tezgah: a.tezgah, gecerli: x.gecerli, isler: x.isler });
      }
      const baslangic = new Map(adaylar.map((a) => [a.tezgah, a.baslangic]));
      const bitis = (t: string): number | null => onizlemeBitisi(m, e, oz.find((o) => o.tezgah === t)?.isler ?? []);
      setYerler({ anahtar, l: bosYerler(isId, oz).map((b) => ({ ...b, baslangic: baslangic.get(b.tezgah) ?? b.S, bitis: bitis(b.tezgah) })) });
    })();
    return () => { gecerli = false; };
    // Aday yerler anahtarda toplanır; liste her hesapta yeni dizidir.
  }, [anahtar, surum]);
  return yerler !== null && yerler.anahtar === anahtar ? yerler.l : null;
}

// Yerleşmeyen adımın elle yerleştirileceği yerler (3488 a): planda satırı olmadığı için süresi bilinmez. Her uygun tezgâhta önce
// öncüllerinin bitişine sorulur (sunucu adımın o tezgâhtaki süresiyle yerleştirir), sonra o süreye yeten ilk boşluk sorulur; başka işi
// iterek yerleşen ilk yanıt yalnız boşluk bulunamazsa kalır. gerekli: adımın en kısa süresi (saat, hazırlık dahil); bilinmiyorsa null.
export function useElleYer(m: KokpitModeli, e: KokpitEmri, isId: string | null, surum: number | null): { yerler: TasimaYeri[] | null; gerekli: number | null } {
  const [sonuc, setSonuc] = useState<{ anahtar: string; yerler: TasimaYeri[]; gerekli: number | null } | null>(null);
  const k = isId === null ? -1 : e.adimlar.findIndex((a) => a.id === isId);
  const onceki = k < 0 ? m.simdi : e.adimlar.slice(0, k).reduce((t, a) => Math.max(t, m.isler[a.id]?.C ?? t), m.simdi);
  const tezgahlar = useMemo(() => (isId === null ? [] : uygunTezgahlar(e, isId).filter((t) => !fasonMu(t)).slice(0, ADAY_SINIRI)), [e, isId]);
  const anahtar = JSON.stringify([isId, tezgahlar, onceki, surum]);
  useEffect(() => {
    if (isId === null || m.isler[isId] !== undefined) { setSonuc(null); return undefined; }
    let gecerli = true;
    setSonuc(null);
    void (async () => {
      const oz: { tezgah: string; baslangic: number; gecerli: boolean; isler: { isId: string; tezgah: string; S: number; C: number }[] }[] = [];
      let gerekli: number | null = null;
      for (const t of tezgahlar) {
        const b0 = tasimaSaati(onceki, m.simdi);
        let x = await isTasiOnizle({ isId, tezgah: t, baslangic: b0 }), b = b0;
        if (!gecerli) return;
        const y = x?.gecerli ? x.isler.find((i) => i.isId === isId) : undefined;
        if (y) {
          gerekli = gerekli === null ? y.C - y.S : Math.min(gerekli, y.C - y.S);
          const b1 = tasimaSaati(ilkBosluk(m, t, y.C - y.S, onceki, isId), m.simdi);
          if (Math.abs(b1 - y.S) > 0.25) {
            const x1 = await isTasiOnizle({ isId, tezgah: t, baslangic: b1 });
            if (!gecerli) return;
            if (x1?.gecerli) { x = x1; b = b1; }
          }
        }
        if (x !== null) oz.push({ tezgah: t, baslangic: b, gecerli: x.gecerli, isler: x.isler });
      }
      const bas = new Map(oz.map((o) => [o.tezgah, o.baslangic]));
      const bitis = (t: string): number | null => onizlemeBitisi(m, e, oz.find((o) => o.tezgah === t)?.isler ?? []);
      setSonuc({ anahtar, yerler: bosYerler(isId, oz).map((b) => ({ ...b, baslangic: bas.get(b.tezgah) ?? b.S, bitis: bitis(b.tezgah) })), gerekli });
    })();
    return () => { gecerli = false; };
    // Tezgâhlar, öncüllerin bitişi ve sürüm anahtarda toplanır.
  }, [anahtar]);
  return sonuc !== null && sonuc.anahtar === anahtar ? { yerler: sonuc.yerler, gerekli: sonuc.gerekli } : { yerler: null, gerekli: null };
}

export interface EmirAdimlariOzellikleri {
  m: KokpitModeli;
  kart: SiraKarti;
  zaman: (t: number) => string;
  // Yazamayan kişide ve komut sürerken null: adımlar görünür, yerleştirilemez.
  // `geri` verilirse hamle teslimden geriye yerleştirmedir: emrin yönü de "Teslimden geriye" olur, çağıran önce onay sorar.
  uygula: ((a: TurAdayi, gecBirakir: boolean, geri?: GeriOzeti) => void) | null;
  surum: number | null;
  // Planda yeri olan adıma basılınca (tahtada gösterilir, taşınacak yerler listelenir).
  adimAc: (emirId: string, isId: string) => void;
  // Seçili adımın uygun tezgâhları ve boş yerleri (tahta işaretler); seçim yoksa null.
  hedef?: (h: YerlestirmeHedefi | null) => void;
  // Emrin planlama yönü (3282 1c, 3304 a): emrin satırında tek satır; verilmezse gösterilmez.
  yon?: Omit<EmirYonuOzellikleri, 'emirId' | 'no'>;
  // Tahtadan ya da Matristen seçilen iş: operasyonu bölümde işaretlenir (liste açılmaz).
  vurgu?: string | null;
  // Geç ya da riskli emrin en çok beklediği adım satırda yazılsın mı (Matris ve 3B: çözüm aranan görünümler).
  neden?: boolean;
  // Kişinin taslağında değişiklik varsa true: önizleme ortak plandan hesaplanır, taslaktaki değişiklikleri görmez; kişiye söylenir.
  taslakVar?: boolean;
  // Seçili planlı adım (3297-4): taşınabileceği yerler listelenir ve tahtada işaretlenir. `tasi` yazamayan kişide ve turda null.
  secIs?: string | null;
  tasi?: ((isId: string, tezgah: string, baslangic: number) => void) | null;
  // Planlı adım seçiliyken yerleşmemiş adıma basılınca seçimi bırakır (yerleştirme öne geçer).
  birak?: () => void;
  // Tablodaki başlangıç alanı (3318): planın eksenindeki saat ile gün-saat girdisi arasındaki çeviri. Verilmezse saat girilemez, yalnız okunur.
  saatGirdisi?: SaatGirdisi;
  // Bölümün açılış görünümü; verilmezse tablo.
  ilkGorunum?: OperasyonGorunumu;
  // Fason adımın firma tarihi yazısı (3330 a), adım kimliğiyle; verilmezse satır yazmaz (emir okunamadı).
  firma?: Record<string, FirmaYazisi> | null;
  // Çalışmanın planı: yeri olmayan adımın nedeni buradan okunur.
  plan?: Pick<OkunanPlan, 'fail' | 'failNeden'> | null;
  // 4236 K3: verilince taşınacak yerlerde uyarı (aparat, operatör) ve katlı "Uygun olmayan" bölümü (motor girdisi: kaynak ve kişi).
  cx?: Derleme | null;
  // "Planla" menüsünden gelen istek (3335-2): sıradaki plansız emre uygulanır. n her istekte artar; aynı istek bir kez işlenir.
  planla?: PlanlaIstegi | null;
  // Sıradaki plansız emrin durumu menüye bildirilir (işaretli adım sayısı; önizleme hazır mı). Plansız emir yoksa null.
  planlaDurumu?: (d: PlanlaDurumu | null) => void;
  // Adıma sorun bildirme (3335-3b): planda yeri olan, fason olmayan adımın satırındaki düğme. Yazamayan kişide ve turda null.
  adimSorunu?: ((isId: string) => void) | null;
  // Planda böl (3661): yerleşmiş adımın satırındaki düğme; açık panelin adımı ve kayıtlı bölmelerin parça sayısı. Yazamayan kişide ve turda null.
  bol?: ((isId: string) => void) | null;
  bolAcik?: string | null;
  bolunmus?: Readonly<Record<string, number>>;
  // Adıma bildirilmiş uzamalar (iş kimliği → ek saat); satırın bitişinde yazar.
  adimEk?: Readonly<Record<string, number>>;
  // Adıma bildirilen bekleme (3335-3c): iş kimliği → bekleme anı ve nedeni; Başlangıç hücresinde yazar.
  adimBekle?: Readonly<Record<string, AdimBeklemesi>>;
  // Adım ortasından bölünen partinin üst emirle bağı (3512): partinin satırında ve üst emrin katılma adımında yazar.
  kol?: Pick<KolNotlari, 'emir' | 'adim'>;
  // Emrin malzemesi (3369 a): rotadan önceki satır olarak yazar; verilmezse (eski plan kaydı) satır yoktur.
  malzeme?: EmirMalzemeleri | null;
}
export interface PlanlaIstegi { n: number; tur: 'ileri' | 'geri' | 'isaretli' }
export interface PlanlaDurumu { emirNo: string; adim: number; isaretli: number; ileriHazir: boolean; isaretliHazir: boolean; terminVar: boolean }
export interface SaatGirdisi { yaz: (t: number) => string; oku: (v: string) => number | null }
export type OperasyonGorunumu = 'tablo' | 'akis';
const GORUNUMLER: readonly (readonly [OperasyonGorunumu, string])[] = [['tablo', 'Tablo'], ['akis', 'Akış']];

export function EmirAdimlari({ m, kart, zaman, uygula, surum, adimAc, hedef, taslakVar = false, secIs = null, tasi = null, birak, yon, vurgu = null, neden = false, saatGirdisi, ilkGorunum = 'tablo', planla = null, planlaDurumu, firma = null, adimSorunu = null, bol = null, bolAcik = null, bolunmus, adimEk, adimBekle, kol, malzeme = null, plan = null, cx }: EmirAdimlariOzellikleri) {
  const [gorunum, setGorunum] = useState<OperasyonGorunumu>(ilkGorunum);
  // Kartta birden çok plansız emir varsa (çok katmanlı emir) sırayla çalışılır: etkin olan, kişinin dokunduğu ya da ilk plansız emirdir.
  const [dokunulan, setDokunulan] = useState<string | null>(null);
  // Planlı adım seçiliyken tahtadaki işaretler onundur; plansız emrin yerleştirmesi bekler (tahtada tek hedef olur).
  const tasinan = secIs !== null && m.isler[secIs] ? kart.emirler.find((e) => e.adimlar.some((a) => a.id === secIs))?.id ?? null : null;
  // Kısmen planlı emir plana alınmaz (sunucu reddeder); seç-yerleştir yalnız hiç planlanmamış emirde çalışır.
  const yeni = (e: KokpitEmri): boolean => e.durum === 'plansiz' && !kismiPlanli(m, e);
  const etkin = tasinan !== null ? null : kart.emirler.find((e) => e.id === dokunulan && yeni(e))?.id ?? kart.emirler.find(yeni)?.id ?? null;
  const bas = kart.emirler[0];
  useEffect(() => { if (etkin === null) planlaDurumu?.(null); }, [etkin, planlaDurumu]);
  useEffect(() => () => { planlaDurumu?.(null); }, [planlaDurumu]);
  return (
    <section className="tc-pyq-bolum" aria-label="Emirler ve operasyonlar">
      <h2>
        <b className="tc-pyq-bolum-no">2</b>{kart.siparis ? `${kart.siparis.no ?? bas?.no ?? ''} · ${String(kart.emirler.length)} emir ve operasyonları` : `${bas?.no ?? kart.kok} · operasyonlar`}
        <span className="tc-pyq-seg tc-pyq-bolum-sag" role="group" aria-label="Operasyon görünümü">
          {GORUNUMLER.map(([k, ad]) => <button type="button" key={k} aria-pressed={gorunum === k} onClick={() => { setGorunum(k); }}>{ad}</button>)}
        </span>
      </h2>
      <div className="tc-pyq-emirler">
        {kart.emirler.map((e) => (
          <EmirSatiri key={e.id} m={m} e={e} cx={cx} firma={firma} zaman={zaman} uygula={uygula} surum={surum} adimAc={adimAc} etkin={etkin === e.id} etkinlestir={() => { setDokunulan(e.id); birak?.(); }} taslakVar={taslakVar} secIs={tasinan === e.id ? secIs : null} tasi={tasi} vurgu={vurgu} neden={neden} gorunum={gorunum} planla={etkin === e.id ? planla : null} {...(etkin === e.id && planlaDurumu ? { planlaDurumu } : {})} {...(saatGirdisi ? { saatGirdisi } : {})} {...(yon ? { yon } : {})} {...(hedef ? { hedef } : {})} adimSorunu={adimSorunu} bol={bol} bolAcik={bolAcik} {...(bolunmus ? { bolunmus } : {})} {...(adimEk ? { adimEk } : {})} {...(adimBekle ? { adimBekle } : {})} {...(kol ? { kol } : {})} malzeme={malzeme} plan={plan} />
        ))}
      </div>
    </section>
  );
}

// Seçili adımın uygun tezgâhları ve boş yerleri; tahta bunları işaretler, boş yere basınca `yerlestir` çağrılır.
// fiil: yer planlı operasyonun taşınacağı yerse 'tasi' (tahtadaki yazı ona göre).
export interface YerlestirmeHedefi { emirId: string; adimId: string; tezgahlar: string[]; yerler: BosYer[]; yerlestir: (tezgah: string) => void; fiil?: 'tasi' }
interface EmirSatiriOzellikleri extends Omit<EmirAdimlariOzellikleri, 'kart' | 'ilkGorunum'> { e: KokpitEmri; etkin: boolean; etkinlestir: () => void; gorunum: OperasyonGorunumu }

// Odaklı tezgâh paneli geniş ekranda tablonun altında boydan boya, dar ekranda seçili satırın altında durur (zaman çizgisi geniş okunsun).
const GENIS = '(min-width: 1100px)';
function useGenis(): boolean {
  const [v, setV] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia(GENIS).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia(GENIS), f = (): void => { setV(mq.matches); };
    mq.addEventListener('change', f);
    return () => { mq.removeEventListener('change', f); };
  }, []);
  return v;
}

function EmirSatiri({ m, e, zaman, uygula, surum, adimAc, hedef, etkin, etkinlestir, taslakVar = false, secIs = null, tasi = null, yon, vurgu = null, neden = false, gorunum, saatGirdisi, planla = null, planlaDurumu, firma = null, adimSorunu = null, bol = null, bolAcik = null, bolunmus, adimEk, adimBekle, kol, malzeme = null, plan = null, cx }: EmirSatiriOzellikleri) {
  const { nedenler } = useAdimNedenleri();
  const y = useYerlestirme(m, e, surum, etkin);
  // Tabloda yerleşmiş operasyonun tezgâhı ya da saati değiştirilince (3318) önce sunucuya sorulur; uygunsa "Taşı", değilse nedeni satırda.
  const [duzen, setDuzen] = useState<{ isId: string; tezgah: string; baslangic: number } | null>(null);
  const [duzenOz, setDuzenOz] = useState<{ gecerli: boolean; ileti: string | null; bitis: number | null } | 'hesap' | 'okunamadi' | null>(null);
  useEffect(() => { setDuzen(null); }, [e.id, surum]);
  const duzenAnahtari = duzen ? `${duzen.isId}|${duzen.tezgah}|${String(duzen.baslangic)}` : null;
  useEffect(() => {
    if (!duzen) { setDuzenOz(null); return undefined; }
    let gecerli = true;
    setDuzenOz('hesap');
    void isTasiOnizle(duzen).then((x) => { if (gecerli) setDuzenOz(x === null ? 'okunamadi' : { gecerli: x.gecerli, ileti: x.ileti, bitis: onizlemeBitisi(m, e, x.isler) }); });
    return () => { gecerli = false; };
    // Düzenleme anahtarda toplanır.
  }, [duzenAnahtari, surum]);
  const tasinanIs = secIs !== null ? m.isler[secIs] : undefined;
  const engel = tasinanIs ? tasinabilir(tasinanIs) : null;
  const tasima = useTasima(m, e, tasinanIs && engel === null && tasi ? tasinanIs.id : null, surum);
  const kod = useMemo(() => new Map(m.tezgahlar.map((t) => [t.id, t.kod])), [m]);
  const tz = (id: string): string => kod.get(id) ?? id;
  // 4236 K3: taşınacak yerlerin uyarısı ve bu adımı yapmayan tezgâhlar (cx verilmezse liste bugünkü gibi).
  const kisit = useMemo(() => {
    if (cx === undefined || !tasinanIs || engel !== null) return null;
    const l = tezgahKisitlari(m, cx, e, tasinanIs, m.tezgahlar.map((t) => t.id));
    const uyari = new Map<string, string>();
    for (const [t, k] of l) {
      const u = k.tur === 'uyari' ? kisitYazisi(k, zaman, (id) => kod.get(id) ?? id, (j) => m.emirler.find((x) => x.id === j)?.no ?? j).uyariCumlesi : null;
      if (u) uyari.set(t, u);
    }
    return { uyari, degil: [...l].filter(([, k]) => k.tur === 'degil').map(([t]) => t) };
  }, [cx, tasinanIs, engel, m, e, zaman, kod]);
  const tasimaSirali = tasima === null || kisit === null ? tasima : uyarisizlarOnce(tasima, kisit.uyari);
  const an = (a: number, b: number): string => `${zaman(a).slice(6)} → ${bitisYazisi(zaman, a, b)}`;
  // Kısmen planlı emirde seç-yerleştir kapalıdır: eksik adımları yeniden planlama yerleştirir.
  const kismi = kismiPlanli(m, e), eksik = kismi ? eksikAdimlar(m, e) : [];
  const plansiz = e.durum === 'plansiz' && !kismi;
  // Geç ya da riskli emrin en çok bekleyen adımı malzemeyi bekleyerek yerleştiyse neden her görünümde yazar (3369): sıra beklemesi değildir.
  const enCok = e.durum === 'gec' || e.durum === 'risk' ? enCokBekleyen(m, e) : null;
  const malNeden = enCok && malzeme ? malzemeNedeni(e, enCok.k, malzeme.bekleyen, zaman) : null;
  const bekleyen = neden && malNeden === null ? enCok : null;
  const malSatirlari = malzeme?.satirlar[e.id];
  const varsayim = e.durum === 'iyi' && malzemeVarsayimi(malSatirlari);
  const adimAdi = (id: string): string | null => e.adimlar.find((a) => a.id === id)?.ad ?? null;
  const seciliAdim = etkin && plansiz ? y.secili : null;
  const tezgahlar = useMemo(() => uygunTezgahlar(e, seciliAdim), [e, seciliAdim]);
  const tasimaTezgahlari = useMemo(() => uygunTezgahlar(e, tasinanIs && engel === null ? tasinanIs.id : null), [e, tasinanIs?.id, engel]);
  const hedefAnahtari = tasinanIs ? JSON.stringify([e.id, tasinanIs.id, tasima, engel]) : seciliAdim === null ? null : JSON.stringify([e.id, seciliAdim, y.yerler]);
  useEffect(() => {
    if (!hedef || (!etkin && !tasinanIs)) return undefined;
    if (tasinanIs) hedef(engel !== null || !tasi ? null : { emirId: e.id, adimId: tasinanIs.id, tezgahlar: tasimaTezgahlari, yerler: tasima ?? [], yerlestir: (t) => { yerlestir.current(t); }, fiil: 'tasi' });
    else hedef(seciliAdim === null || !uygula ? null : { emirId: e.id, adimId: seciliAdim, tezgahlar, yerler: y.yerler ?? [], yerlestir: (t) => { yerlestir.current(t); } });
    return () => { hedef(null); };
    // Hedef anahtarda toplanır; yer listesi her hesapta yeni dizidir.
  }, [hedefAnahtari, etkin, hedef, uygula === null, tasi === null]);

  const yaz = (h: { aday: TurAdayi; gecBirakir: boolean } | null): void => { if (h && uygula) { uygula(h.aday, h.gecBirakir); y.sifirla(); } };
  // Teslimden geriye yerleştirme: arama sürerken 'ariyor'; yer bulunamadıysa nedeni yazılır. Emir, sürüm ya da seçim değişince düşer.
  const [geri, setGeri] = useState<'ariyor' | Exclude<GeriSonucu, { tur: 'yer' }> | null>(null);
  const geriAnahtari = JSON.stringify([e.id, surum, y.sec]);
  useEffect(() => { setGeri(null); }, [geriAnahtari]);
  const geriYerlestir = (): void => {
    if (!uygula || geri === 'ariyor') return;
    const anahtar = geriAnahtari;
    setGeri('ariyor');
    void y.geriAra().then((x) => {
      if (anahtar !== guncelGeri.current) return;
      if (x === null) { setGeri({ tur: 'red', ileti: 'Önizleme okunamadı; yeniden deneyin.' }); return; }
      if (x.tur !== 'yer') { setGeri(x); return; }
      setGeri(null);
      uygula(x.aday, false, { tezgah: x.tezgah, S: x.S, bitis: x.bitis });
    });
  };
  const guncelGeri = useRef(geriAnahtari);
  useEffect(() => { guncelGeri.current = geriAnahtari; });
  // Tahtadaki boş yere basılınca çağrılır; her çizimde güncel seçimleri görür.
  const yerlestir = useRef<(t: string) => void>(() => undefined);
  const tasiYere = (t: string): void => { const b = tasima?.find((x) => x.tezgah === t); if (b && tasinanIs && tasi) tasi(tasinanIs.id, t, b.baslangic); };
  useEffect(() => { yerlestir.current = tasinanIs ? tasiYere : (t) => { yaz(y.tezgahSec(t)); }; });
  // Taşımanın emre etkisi: yeni bitiş, bugünkü bitişe göre kazanç ve termine göre durum.
  const etki = (bitis: number | null): string => {
    if (bitis === null) return '';
    const kazanc = e.bitis !== null ? e.bitis - bitis : null, gec = e.termin !== null ? bitis - e.termin : null;
    return ` · emir ${zaman(bitis).slice(6)} biter${kazanc !== null && kazanc > 0.01 ? ` · ${sureYaz(kazanc)} erken` : ''}${gec === null ? '' : gec > 0.01 ? ` · ${sureYaz(gec)} geç` : ' · termine yetişir'}`;
  };
  const seciliAd = e.adimlar.find((a) => a.id === seciliAdim)?.ad;
  // Odaklı tezgâh paneli (3318 a): tabloda seçili operasyonun uygun tezgâhları. Yerleşmemiş adımda boş yere basınca tezgâh ve başlangıç
  // satıra yazılır (seçim birikir); yerleşmiş operasyonda yeni yer satırda önizlenir, "Taşı" ile yazılır.
  const genis = useGenis();
  const tasimaAcik = tasinanIs !== undefined && engel === null && tasi !== null;
  // Paneldeki boş yer, satırdaki seçim o yerin kendisiyse (aynı tezgâh; saat girilmemiş ya da yerin saati) seçili görünür.
  const secim = seciliAdim !== null ? y.sec[seciliAdim] : undefined;
  const seciliYer = secim?.tezgah !== undefined && y.yerler?.some((b) => b.tezgah === secim.tezgah && (secim.baslangic === undefined || Math.abs(b.S - secim.baslangic) < 0.01)) ? secim.tezgah : null;
  const odak = gorunum !== 'tablo' ? null
    : tasinanIs && tasimaAcik ? { adimId: tasinanIs.id, ad: tasinanIs.ad, isId: tasinanIs.id as string | null, tezgahlar: tasimaTezgahlari, yerler: tasima as readonly BosYer[] | null, secilen: duzen?.isId === tasinanIs.id && tasima?.some((b) => b.tezgah === duzen.tezgah && Math.abs(b.baslangic - duzen.baslangic) < 0.01) ? duzen.tezgah : null, fiil: 'Taşı' as const }
      : seciliAdim !== null && !tasinanIs ? { adimId: seciliAdim, ad: seciliAd ?? '', isId: null, tezgahlar, yerler: y.yerler as readonly BosYer[] | null, secilen: seciliYer, fiil: 'Yerleştir' as const }
        : null;
  const odakSec = (t: string): void => {
    if (!odak) return;
    if (tasinanIs && tasimaAcik) { const b = tasima?.find((x) => x.tezgah === t); if (b) setDuzen(t === tasinanIs.m && b.baslangic === tasinanIs.S ? null : { isId: tasinanIs.id, tezgah: t, baslangic: b.baslangic }); return; }
    const b = y.yerler?.find((x) => x.tezgah === t);
    if (b) y.alanYaz(odak.adimId, { tezgah: t, baslangic: b.S });
  };
  const odakPaneli = odak && <OdakPaneli m={m} ad={odak.ad} isId={odak.isId} tezgahlar={odak.tezgahlar} yerler={odak.yerler} secilen={odak.secilen} zaman={zaman} fiil={odak.fiil} sec={uygula || tasimaAcik ? odakSec : null} dar={!genis} />;
  // Fason adımda firma tarihi: sipariş varsa tarihi ve numarası, yoksa dönüşün tahmin olduğu yazar; emir okunamadıysa satır yazmaz.
  // Plan firma tarihi girilmeden önce dizildiyse dönüş günü tarihten farklıdır; satır farkın nedenini ve nasıl kapanacağını yazar.
  const firmaNotu = (id: string): ReactNode => {
    if (firma === null) return null;
    const f = firma[id], x = m.isler[id];
    if (!f) return <small data-firma="yok">Firma tarihi yok · dönüş tahmini</small>;
    const s = firmaSatiri(f, x && { S: x.S, donusGunu: zaman(x.C).slice(0, 5) });
    return <small data-firma="" data-gecti={s.tutmuyor ? '' : undefined} data-eski={s.eski ? '' : undefined}>{s.yazi}</small>;
  };
  const sistemHazir = y.sistem !== null && y.sistem !== 'okunamadi' && y.sistem.oz.gecerli;
  const secimVar = Object.keys(y.sec).length > 0;
  // "Planla" menüsü (3335-2): menü bu emrin durumunu okur, isteği buradaki düğmelerle aynı yoldan uygular.
  const isaretli = Object.keys(y.sec).length, isaretliHazir = secimVar && y.ongoru !== null && y.ongoru.gecerli;
  // Etkin emir her zaman plansızdır (EmirAdimlari); planlı emir menüye durum bildirmez.
  const menuyeAcik = etkin && uygula !== null;
  useEffect(() => {
    if (menuyeAcik) planlaDurumu?.({ emirNo: e.no, adim: e.adimlar.length, isaretli, ileriHazir: secimVar ? isaretliHazir : sistemHazir, isaretliHazir, terminVar: e.termin !== null });
  }, [menuyeAcik, planlaDurumu, e.no, e.adimlar.length, isaretli, secimVar, isaretliHazir, sistemHazir, e.termin]);
  const islenen = useRef(planla?.n ?? 0);
  useEffect(() => {
    if (!planla || planla.n === islenen.current || !menuyeAcik) return;
    islenen.current = planla.n;
    if (planla.tur === 'geri') geriYerlestir();
    else if (planla.tur === 'isaretli') yaz(y.secimle());
    else yaz(secimVar ? y.secimle() : y.hepsi());
    // İstek numarasıyla bir kez işlenir; işleyiciler her çizimde günceldir.
  }, [planla?.n, menuyeAcik]);
  return (
    <div className="tc-pyq-emir" data-emir={e.id} data-etkin={etkin ? '' : undefined} data-gorunum={gorunum}>
      <div className="tc-pyq-emir-ad">
        <b className="tc-pyq-mono">{e.no}</b> {e.urun}
        <small data-emir-ozet="">
          {`${String(e.adet)} adet · `}<b data-d={e.durum}>{kismi ? `kısmen planda, ${String(eksik.length)} adımın yeri yok` : durumYazisi(e)}{varsayim ? ' (malzeme varsayımıyla)' : ''}</b>
          {e.termin !== null && ` · termin ${zaman(e.termin)}`}{e.bitis !== null && ` · biter ${zaman(e.bitis)}`}
        </small>
        {durusOkunmadi(m, e) && <small data-durus-okunmadi="">{DURUS_OKUNMADI}</small>}
        {kol?.emir[e.id] !== undefined && <small data-emir-kol="">{kol.emir[e.id]}</small>}
        {kismi && <small data-emir-neden="kismi">Yeri olmayan: {eksik.map((x) => `${String(e.adimlar.indexOf(x) + 1)}. ${x.ad}: ${eksikNedeni(plan, x.id, nedenler)}`).join('; ')}. Yoldaki "Eksik adımları planla" ya da Planla menüsündeki "Seçili siparişi yeniden planla" yerleştirir.</small>}
        {malNeden !== null && <small data-emir-neden="malzeme">Neden {e.durum === 'gec' ? 'geç' : 'riskli'}: {malNeden}</small>}
        {bekleyen && <small data-emir-neden="">Neden {e.durum === 'gec' ? 'geç' : 'riskli'}: {bekleyen.k + 1}. adım ({e.adimlar[bekleyen.k]?.ad}) {tz(bekleyen.tezgah)} tezgâhında {sureYaz(bekleyen.bekleme.sure)} sıra bekliyor.</small>}
      </div>
      {gorunum === 'akis' ? (
        <ol className="tc-pyq-rota">
          {(malSatirlari ?? []).map((x, i) => (
            <li key={`m${String(i)}`} className="tc-pyq-rota-malzeme" data-malzeme={x.kod} data-durum={x.durum}>
              <b>Malzeme</b>
              <small>{x.ad}</small>
              <small data-malzeme-termin="">{terminYazisi(x, zaman, null).ana}</small>
            </li>
          ))}
          {e.adimlar.map((a) => {
            const yer = adimYeri(m, a, y.sec), x = m.isler[a.id], s = y.sec[a.id]?.tezgah;
            const secildi = seciliAdim === a.id || (tasinanIs?.id === a.id);
            return (
              <li key={a.id}>
                <button
                  type="button" data-adim={a.id} data-yer={yer} aria-pressed={secildi} aria-current={vurgu === a.id && !secildi ? 'true' : undefined} disabled={yer === 'fason' || (yer !== 'yerli' && !uygula)}
                  onClick={() => { if (x) adimAc(e.id, a.id); else { etkinlestir(); y.adimSec(a.id); } }}
                >
                  <b>{a.ad}</b>
                  {bagimlilik(e, a) && <small data-bag-kisa="">{bagimlilik(e, a)!.kisa}</small>}
                  <small>{x ? `${x.fason ? 'Fason' : tz(x.m)} · ${an(x.S, x.C)}` : yer === 'fason' ? 'Fason · sistem yerleştirir' : yer === 'yok' ? kaynaksizYazisi(nedenler.get(a.id)) : s !== undefined ? `${tz(s)} seçildi` : 'yerleşmedi'}</small>
                  {(yer === 'fason' || x?.fason) && firmaNotu(a.id)}
                  {x && !x.basladi && kol?.adim[a.id] !== undefined && <small data-adim-parti={a.id}>{kol.adim[a.id]}</small>}
                </button>
                {!x && <AdimNedeni id={a.id} />}
              </li>
            );
          })}
        </ol>
      ) : (
        <div className="tc-pyq-optablo-kap" data-altta={odak && genis ? '' : undefined}>
        <table className="tc-pyq-optablo">
          <thead><tr><th scope="col">#</th><th scope="col">Operasyon</th><th scope="col" data-ad="Bağımlılık">Bağımlılık</th><th scope="col">Süre</th><th scope="col">Tezgâh</th><th scope="col">Başlangıç</th><th scope="col">Bitiş</th><th scope="col">Durum</th></tr></thead>
          <tbody>
            {malSatirlari && <MalzemeSatirlari satirlar={malSatirlari} zaman={zaman} adimAdi={adimAdi} />}
            {e.adimlar.map((a, sira) => {
              const yer = adimYeri(m, a, y.sec), x = m.isler[a.id], s = y.sec[a.id];
              const secildi = seciliAdim === a.id || (tasinanIs?.id === a.id);
              const duzenli = x !== undefined && duzen?.isId === a.id ? duzen : null;
              const kilit = x ? tasinabilir(x) : null;
              // Yerleşmemiş adımda sistemin ya da birikmiş seçimin öngördüğü yer (yazılmamış; motor dizerken değiştirebilir).
              const og = y.ongoru ?? (y.sistem !== null && y.sistem !== 'okunamadi' && Object.keys(y.sec).length === 0 ? y.sistem.oz : null);
              const tahmin = !x && og?.gecerli ? og.isler.find((i) => i.isId === a.id) : undefined;
              const adaylar = uygunTezgahlar(e, a.id);
              const girilir = yer !== 'fason' && yer !== 'yok' && (x ? tasi !== null && kilit === null : plansiz && uygula !== null);
              const hata = duzenli && duzenOz !== null && duzenOz !== 'hesap' ? (duzenOz === 'okunamadi' ? 'Önizleme okunamadı; yeniden deneyin.' : duzenOz.gecerli ? null : duzenOz.ileti ?? 'Bu yer uygun değil.')
                : !x && y.sonAlan === a.id && y.ongoru !== null && !y.ongoru.gecerli ? y.ongoru.ileti ?? 'Bu seçimle emir yerleşmiyor.' : null;
              // Uymayan yerin yanında seçili tezgâhın en yakın boş yeri önerilir (tezgâh seçilmediyse en erken biten yer).
              const istenen = x ? duzenli?.tezgah : y.sec[a.id]?.tezgah;
              const yakin = hata === null || odak?.adimId !== a.id ? undefined : odak.yerler?.find((b) => (istenen ? b.tezgah === istenen : b.enErken));
              const saatDegisti = (v: string): void => {
                const h = saatGirdisi?.oku(v) ?? null, c = h === null ? null : Math.round(h * 4) / 4;
                if (x) { if (c !== null) setDuzen(c === x.S && (duzenli?.tezgah ?? x.m) === x.m ? null : { isId: a.id, tezgah: duzenli?.tezgah ?? x.m, baslangic: c }); } else { etkinlestir(); y.alanYaz(a.id, { baslangic: c ?? undefined }); }
              };
              const notKimligi = `tc-pyq-not-${a.id}`;
              const bag = bagimlilik(e, a);
              const tezgahDegisti = (v: string): void => {
                if (x) { const b0 = duzenli?.baslangic ?? x.S; setDuzen(v === x.m && b0 === x.S ? null : { isId: a.id, tezgah: v, baslangic: b0 }); } else { etkinlestir(); y.alanYaz(a.id, { tezgah: v === '' ? undefined : v }); }
              };
              return (
                <Fragment key={a.id}>
                <tr data-adim-satir={a.id} data-secili={secildi ? '' : undefined} data-bol-secili={bolAcik === a.id ? '' : undefined} data-degisti={duzenli || s ? '' : undefined}>
                  <td data-ad="#">{sira + 1}</td>
                  <td data-ad="Operasyon">
                    <button
                      type="button" data-adim={a.id} data-yer={yer} aria-pressed={secildi} aria-current={vurgu === a.id && !secildi ? 'true' : undefined} disabled={yer === 'fason' || (yer !== 'yerli' && !uygula)}
                      onClick={() => { if (x) adimAc(e.id, a.id); else { etkinlestir(); y.adimSec(a.id); } }}
                    ><b>{a.ad}</b></button>
                    {bag && <small className="tc-pyq-bag-kisa">{bag.kisa}</small>}
                  </td>
                  <td data-ad="Bağımlılık" data-bag={bag ? '' : 'yok'}>{bag ? bag.uzun : 'öncül yok'}</td>
                  <td data-ad="Süre" title="Yerleşimin başından sonuna geçen süre; vardiya dışı saatler içindedir.">{x ? sureYaz(x.C - x.S) : tahmin ? sureYaz(tahmin.C - tahmin.S) : '—'}</td>
                  <td data-ad="Tezgâh">
                    {yer === 'fason' || x?.fason ? <><span className="tc-pyq-not">Fason</span>{firmaNotu(a.id)}</> : (
                      <select className="tc-alan-kutu" aria-label={`${a.ad} tezgâhı`} aria-invalid={hata !== null || undefined} aria-describedby={hata !== null ? notKimligi : undefined} disabled={!girilir} title={kilit ?? undefined} value={x ? duzenli?.tezgah ?? x.m : s?.tezgah ?? ''} onChange={(ev) => { tezgahDegisti(ev.target.value); }}>
                        {!x && <option value="">{yer === 'yok' ? kaynaksizYazisi(nedenler.get(a.id)) : 'Sistem seçsin'}</option>}
                        {(x && !adaylar.includes(x.m) ? [x.m, ...adaylar] : adaylar).map((t) => <option key={t} value={t}>{tz(t)}</option>)}
                      </select>
                    )}
                  </td>
                  <td data-ad="Başlangıç">
                    {yer === 'fason' || x?.fason ? <span className="tc-pyq-not">{x ? zaman(x.S) : 'sistem yerleştirir'}</span>
                      : saatGirdisi ? <input className="tc-alan-kutu" type="datetime-local" step={900} aria-label={`${a.ad} başlangıcı`} aria-invalid={hata !== null || undefined} aria-describedby={hata !== null ? notKimligi : undefined} disabled={!girilir} title={kilit ?? undefined} value={x ? saatGirdisi.yaz(duzenli?.baslangic ?? x.S) : s?.baslangic !== undefined ? saatGirdisi.yaz(s.baslangic) : ''} onChange={(ev) => { saatDegisti(ev.target.value); }} />
                        : <span className="tc-pyq-mono">{x ? zaman(x.S) : '—'}</span>}
                    {x && !x.basladi && adimBekle?.[a.id] !== undefined && <small data-adim-bekle={a.id}>{adimBeklemeYazisi(m, adimBekle[a.id]!, zaman)}</small>}
                    {x && !x.basladi && kol?.adim[a.id] !== undefined && <small data-adim-parti={a.id}>{kol.adim[a.id]}</small>}
                    {x?.durdurmaBekliyor && <small data-durdurma-bekliyor={a.id}>{DURDURMA_BEKLIYOR}; canlıda eski yerinde</small>}
                    {!x && tahmin && s?.baslangic === undefined && <small data-ongoru="">öngörü {tz(tahmin.tezgah)} · {zaman(tahmin.S)}</small>}
                  </td>
                  <td data-ad="Bitiş">
                    {x ? <span className="tc-pyq-mono">{zaman(x.C)}</span> : tahmin ? <span className="tc-pyq-mono" data-ongoru="" title="Öngörü: yazılmadı">{zaman(tahmin.C)}</span> : '—'}
                    {x && adimEk?.[a.id] !== undefined && <small data-adim-ek={a.id}>{adimUzamaYazisi(adimEk[a.id]!)}</small>}
                  </td>
                  <td data-ad="Durum">
                    <Rozet ton={yer === 'yerli' ? 'tamam' : yer === 'fason' ? 'bilgi' : 'hata'} gorunum="cizgi">{yer === 'yerli' ? 'Yerleşti' : yer === 'fason' ? 'Fason' : 'Yerleşmedi'}</Rozet>
                    {!x && s && <small data-yazilmadi="">seçim yazılmadı</small>}
                    {adimSorunu && x && !x.fason && (
                      <button type="button" className="tc-pyq-adim-sorun" data-adim-sorun={a.id} aria-label={`${a.ad} için sorun bildir`} title="Sorun bildir: adım uzadı, malzeme yok, kişi yok" onClick={() => { adimSorunu(a.id); }}>
                        <Simge ad="flag" boyut="k" /><span aria-hidden="true">Sorun bildir</span>
                      </button>
                    )}
                    {bol && x && (() => {
                      const neden = bolunemezNedeni(x, e.adet);
                      return (
                        <span className="tc-pyq-bol-hucre" data-bol-satir={a.id}>
                          {bolunmus?.[a.id] !== undefined && <small data-bolunmus={a.id}><Simge ad="layers" boyut="k" />Bölünmüş · {String(bolunmus[a.id])} parça</small>}
                          <Dugme tur="ikincil" simge="layers" data-bol-ac={a.id} aria-pressed={bolAcik === a.id} disabled={neden !== null} onClick={() => { bol(a.id); }}>Planda böl</Dugme>
                          {neden !== null && <small data-bol-neden={a.id}>{neden}</small>}
                        </span>
                      );
                    })()}
                  </td>
                </tr>
                {!x && nedenler.has(a.id) && <tr className="tc-pyq-optablo-alt" data-satir-nedeni={a.id}><td colSpan={8}><AdimNedeni id={a.id} /></td></tr>}
                {(hata !== null || duzenli) && (
                  <tr className="tc-pyq-optablo-alt" data-satir-notu={a.id}>
                    <td colSpan={8}>
                      <div className="tc-pyq-optablo-not">
                      {hata !== null ? <><Simge ad="alert" boyut="k" /><span className="tc-pyq-ayar-hata" role="alert" id={notKimligi}>{hata}</span>{yakin && <span className="tc-pyq-not" data-yakin-bos={yakin.tezgah}>En yakın boş: {kod.get(yakin.tezgah) ?? yakin.tezgah} · {zaman(yakin.S)}</span>}</>
                        : duzenOz === 'hesap' || duzenOz === null ? <span className="tc-pyq-not" role="status">Hesaplanıyor</span>
                          : (
                            <>
                              <span className="tc-pyq-not">{tz(duzenli?.tezgah ?? '')} · {zaman(duzenli?.baslangic ?? 0)}{duzenOz !== 'okunamadi' ? etki(duzenOz.bitis) : ''}</span>
                              <Dugme tur="ikincil" simge="check" data-satir-tasi={a.id} onClick={() => { if (duzenli && tasi) { tasi(duzenli.isId, duzenli.tezgah, duzenli.baslangic); setDuzen(null); } }}>Taşı</Dugme>
                            </>
                          )}
                      {duzenli && <Dugme tur="ikincil" simge="x" onClick={() => { setDuzen(null); }}>Vazgeç</Dugme>}
                      </div>
                    </td>
                  </tr>
                )}
                {odak && !genis && odak.adimId === a.id && (
                  <tr className="tc-pyq-optablo-alt tc-pyq-optablo-odak" data-satir-odagi={a.id}><td colSpan={8}>{odakPaneli}</td></tr>
                )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        {odak && genis && odakPaneli}
        </div>
      )}
      {yon && e.termin !== null && <EmirYonu key={e.id} {...yon} emirId={e.id} no={e.no} />}
      {tasinanIs && (
        <div className="tc-pyq-yerler" role="group" aria-label={`${tasinanIs.ad} için taşınacak yerler`}>
          {!tasi ? <p className="tc-pyq-not">Operasyonu yalnız planı yazabilen kişi taşır.</p>
            : engel !== null ? <p className="tc-pyq-not">{engel}.</p>
              : tasima === null ? <p className="tc-pyq-not" role="status">Taşınacak yerler hesaplanıyor</p>
                : tasima.length === 0 ? <p className="tc-pyq-not" role="status">Bu operasyon için başka uygun boş yer bulunamadı.</p>
                  : (
                    <>
                      {tasinanIs.basladi && !tasinanIs.bitti && <p className="tc-pyq-not" data-suren-tasima="">{SUREN_TASIMA}</p>}
                      <p className="tc-pyq-not"><b>{tasinanIs.ad}</b> seçili ({tz(tasinanIs.m)} · {an(tasinanIs.S, tasinanIs.C)}). Taşımak için bir yer seçin.</p>
                      <ul>
                        {(tasimaSirali ?? tasima).map((b) => (
                          <li key={b.tezgah} data-ilk={b.enErken ? '' : undefined}>
                            <span><b className="tc-pyq-mono">{tz(b.tezgah)}</b> · {an(b.S, b.C)}</span>
                            <small>{b.tezgah === tasinanIs.m ? 'Aynı tezgâh' : 'Başka tezgâh'}{b.enErken ? ' · en erken biten yer' : ''}{etki(b.bitis)}</small>
                            {kisit?.uyari.has(b.tezgah) && <small className="tc-pyq-yer-uyari" data-yer-uyari={b.tezgah}><Simge ad="alert" boyut="k" />{kisit.uyari.get(b.tezgah)}</small>}
                            <Dugme tur="ikincil" simge="check" data-tasi-tezgah={b.tezgah} onClick={() => { tasiYere(b.tezgah); }}>Taşı</Dugme>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
          {tasi && engel === null && kisit !== null && kisit.degil.length > 0 && (
            <details className="tc-pyq-uygun-olmayan" data-uygun-olmayan="">
              <summary>Uygun olmayan {kisit.degil.length} tezgâh</summary>
              <p><Simge ad="x" boyut="k" /><span><b className="tc-pyq-mono">{kisit.degil.map(tz).join(', ')}</b><small>Bu adımı yapmaz: rotada bu tezgâhlar aday değil.</small></span></p>
            </details>
          )}
          {tasi && engel === null && taslakVar && <p className="tc-pyq-not" data-taslak-notu="">Taslağınızdaki değişiklikler bu yerlerde hesaba katılmadı; taşıyınca plan taslağınızla yeniden dizilir ve sonucu tahtada görünür.</p>}
        </div>
      )}
      {plansiz && etkin && (
        <div className="tc-pyq-yerler" role="group" aria-label={seciliAd ? `${seciliAd} için boş yerler` : 'Boş yerler'}>
          {!uygula ? <p className="tc-pyq-not">Emri yalnız planı yazabilen kişi yerleştirir.</p>
            : seciliAdim === null ? null
              : y.yerler === null ? <p className="tc-pyq-not" role="status">Boş yerler hesaplanıyor</p>
                : y.yerler.length === 0 ? (
                  <>
                    {plan?.failNeden?.[seciliAdim] || nedenler.has(seciliAdim) ? <p className="tc-pyq-not" data-yerlesmeme-nedeni={seciliAdim}>Son planlamada yerleşmedi: {eksikNedeni(plan, seciliAdim, nedenler)}</p> : null}
                    <p className="tc-pyq-not" role="status">Bu adım için uygun boş yer bulunamadı; "{gorunum === 'akis' ? 'Hepsini en erken yere yerleştir' : 'İleriye yerleştir'}" sistemin seçimini dener.</p>
                  </>
                )
                  : (
                    <>
                      <p className="tc-pyq-not"><b>{seciliAd}</b> seçili. Yere basın.</p>
                      <ul>
                        {y.yerler.map((b) => (
                          <li key={b.tezgah} data-ilk={b.enErken ? '' : undefined}>
                            <span><b className="tc-pyq-mono">{tz(b.tezgah)}</b> · {an(b.S, b.C)}</span>
                            <small>{b.enErken ? 'En erken biten yer' : 'Sonraki boş yer'}</small>
                            <Dugme tur="ikincil" simge="check" data-yer-tezgah={b.tezgah} onClick={() => { yaz(y.tezgahSec(b.tezgah)); }}>Yerleştir</Dugme>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
          {uygula && geri !== null && geri !== 'ariyor' && (
            <p className="tc-pyq-ayar-hata" role="alert" data-geri-sonucu={geri.tur}>
              <Simge ad="alert" boyut="k" />{' '}
              {geri.tur === 'sigmaz' ? `Teslimden geriye sığmıyor: en erken yerleşimde bile emir ${zaman(geri.bitis)} biter${e.termin !== null ? `, termin ${zaman(e.termin)}` : ''}. "İleriye yerleştir" en erken yere koyar.`
                : geri.tur === 'bilinmez' ? 'Emrin bitişi hesaplanamıyor (fason adımdan sonrası bilinmez); teslimden geriye yerleştirilemez. "İleriye yerleştir" kullanın.'
                  : geri.ileti}
            </p>
          )}
          {uygula && geri === 'ariyor' && <p className="tc-pyq-not" role="status">Termine yetişen en geç yer aranıyor</p>}
          {uygula && taslakVar && <p className="tc-pyq-not" data-taslak-notu="">Taslağınızdaki değişiklikler bu boş yerlerde hesaba katılmadı; yerleştirince plan taslağınızla yeniden dizilir ve sonucu tahtada görünür.</p>}
          {uygula && (
            <span className="tc-pyq-yerler-alt">
              {gorunum === 'akis' ? <Dugme tur="ikincil" simge="play" disabled={!sistemHazir} title={y.sistem === 'okunamadi' ? 'Önizleme okunamadı' : undefined} onClick={() => { yaz(y.hepsi()); }}>Hepsini en erken yere yerleştir</Dugme>
                : (
                  <>
                    <span className="tc-pyq-not" data-toplu-emir="">{e.no} için:</span>
                    <Dugme tur="ikincil" simge="play" disabled={secimVar ? y.ongoru === null || !y.ongoru.gecerli : !sistemHazir} aria-busy={y.ongoruBekliyor || undefined} title={y.sistem === 'okunamadi' ? 'Önizleme okunamadı' : 'İlk boş saate yerleştirir; girdiğiniz tezgâh ve saat korunur, boş bıraktığınızı sistem doldurur.'} onClick={() => { yaz(secimVar ? y.secimle() : y.hepsi()); }}>İleriye yerleştir</Dugme>
                    <Dugme tur="ikincil" simge="flag" disabled={e.termin === null || geri === 'ariyor' || (!secimVar && !sistemHazir)} aria-busy={geri === 'ariyor' || undefined} title={e.termin === null ? 'Emrin termini yok; geriye yerleştirilemez.' : 'Termine yetişecek en geç saate yerleştirir; emrin yönü "Teslimden geriye" olur.'} onClick={geriYerlestir}>Teslimden geriye yerleştir</Dugme>
                  </>
                )}
              {Object.keys(y.sec).length > 0 && <Dugme tur="ikincil" simge="x" onClick={y.sifirla}>Seçimleri sil</Dugme>}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
