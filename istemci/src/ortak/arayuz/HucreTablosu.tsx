import {
  useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type PointerEvent, type ReactNode, type Ref,
} from 'react';
import { createPortal } from 'react-dom';
import { Menu } from './Menu.tsx';
import { Simge } from './Simge.tsx';
import type { SimgeAdi } from '../tasarim/simgeler.ts';
import { useAcilirKonum } from './acilir-konum.ts';
import { sade } from './duzenlenir-tablo.ts';
import {
  cizilecekler, doldurmaIstekleri, olayBosMu, panoYaz, secimAlani, tekHucre, yapistirmaOlayi, yapistirmaOzeti, yazmaOlayi,
  type CozumSonucu, type HucreSecimi, type SecimSutunu, type YazmaKaynagi, type YazmaOlayi, type YazmaOrtami,
} from './hucre-secimi.ts';
import './hucre-tablosu.css';

// Excel gibi seçilen, kopyalanan, yapıştırılan tablo. Basınca hücre seçilir, yazmaya başlayınca (ya da Enter, F2, çift tık) düzenlenir; bu yüzden `useHucreDuzeni`den
// ayrıdır (orada basmak hücreyi açar). Veri, kural ve geri alma ekranındır: tablo her hareketi tek `degistir` olayıyla bildirir, satır ekleme ve silmeyi yalnız ister.

export interface HucreOnerisi {
  // Hücreye yazılacak metin.
  metin: string;
  ad: string;
  ek?: string;
}
export interface HucreTabloSutunu<T> extends SecimSutunu {
  // 16 piksel kök yazıda sütunun eni (piksel); yazı büyüyünce sütun da büyür.
  en: number;
  sag?: boolean;
  ipucu?: string;
  // Yana kayınca satır numarasının yanında yerinde kalan sütun (geniş ekranda); önündeki sabit olmayanlar kayar.
  sabit?: boolean;
  sayi?: boolean;
  // Listede olmayan metin de yazılabilir: Enter işaretli öneriyi değil yazılanı alır.
  serbest?: boolean;
  // Metnin yerine çizilecek içerik; kopyalanan yine `oku`nun metnidir.
  ciz?: (t: T) => ReactNode;
}
export interface HucreHali { tur: 'hata' | 'eksik' | 'turetilen'; neden?: string }
export interface SatirHali { tur: 'iyi' | 'uyari' | 'hata' | 'bitti'; neden?: string }
export interface TabloMesaji { tur: 'bilgi' | 'uyari' | 'hata'; metin: string; geriAlinir?: boolean }
export type SatirIstegi = 'ekle' | 'cogalt' | 'sil' | 'yukari' | 'asagi';
export interface HucreTabloKolu {
  // Çizilmeyen satıra da gider ve hücreyi seçer. Satır ya da sütun tabloda yoksa false.
  git: (satir: string, sutun?: string) => boolean;
  yapistirMetin: (metin: string) => void;
  odakla: () => void;
}
export interface HucreTablosuOzellikleri<T> {
  etiket: string;
  satirlar: readonly T[];
  kimlik: (t: T) => string;
  sutunlar: readonly HucreTabloSutunu<T>[];
  // Gizliler dahil bütün sütunlar; başlıklı yapıştırmada gizli sütun tanınsın diye.
  tumSutunlar?: readonly SecimSutunu[];
  // Hücrede görünen metin. Yazılamadığı için bekleyen metni de ekran buradan verir.
  oku: (t: T, sutun: string) => string;
  yazabilir: boolean;
  degistir: (olay: YazmaOlayi) => void;
  kapali?: (t: T, sutun: string) => string | null;
  // `t` null ise yeni satırdır; hangi gruba ekleneceği `grup`tadır.
  coz?: (t: T | null, sutun: string, metin: string, grup: string | null) => CozumSonucu;
  oneriler?: (t: T, sutun: string) => readonly HucreOnerisi[];
  hucreHali?: (t: T, sutun: string) => HucreHali | null;
  satirHali?: (t: T) => SatirHali | null;
  satirBasligi?: (t: T, sira: number) => ReactNode;
  // Bütün eni kaplayan ara satır (parça başlığı): yapıştırma, doldurma ve kopyalama bu satırı atlar.
  araSatir?: (t: T) => ReactNode;
  // Boş hücrede soluk yazan örnek.
  ornek?: (t: T, sutun: string) => string | null;
  // Alt alta duran parçalar: seçim tek gruptaysa yapıştırma o grubun dışına taşmaz, sığmayan satır o gruba yeni satır olur. Seçim birden çok gruba yayılırsa hepsine
  // sırayla yazılır ve satır eklenmez. Ara satır için de sorulur: boş parçanın başlığı seçiliyken yapıştırılan o parçaya eklenir.
  grup?: (t: T) => string;
  yeniSatirSiniri?: number | ((grup: string | null) => number);
  satirIste?: (istek: SatirIstegi, satirlar: string[]) => void;
  // Enter ya da çift tıkta hücre düzenlenmeden önce sorulur; true dönerse ekran kendi penceresini açmıştır.
  hucreAc?: (t: T, sutun: string) => boolean;
  geriAl?: (() => void) | null;
  yinele?: (() => void) | null;
  mesaj: TabloMesaji | null;
  bildir: (m: TabloMesaji | null) => void;
  // Etkin satır değişince.
  etkinDegisti?: (satir: string, sutun: string) => void;
  // Ekranda görünen ilk ve son satır (kaydırınca).
  gorunenDegisti?: (ilk: string, son: string) => void;
  // Kişinin değiştirdiği sütun enleri (`en` ile aynı birim). Saklayan ekrandır; verilmezse tablo açık kaldıkça durur.
  enler?: Readonly<Record<string, number>>;
  enDegisti?: (enler: Record<string, number>) => void;
  aracEki?: ReactNode;
  ozet?: ReactNode;
  kol?: Ref<HucreTabloKolu>;
}

// `secti`: öneri ok tuşuyla seçildi; Enter yazılan metne bakmadan onu yazar. `etkin` -1 iken işaretli öneri yoktur.
interface Duzen { satir: string; sutun: string; metin: string; oynandi: boolean; secti: boolean; etkin: number }
type Yon = 'alt' | 'ust' | 'sag' | 'sol' | 'kal';

const SANAL_ESIK = 100;
const PAY = 20;
const SATIR_YEDEK = 28;
const EN_AZ_SUTUN = 44;
const EN_COK_SIGDIRMA = 480;
const ONERI_SINIRI = 40;
const PANO_KAPALI = 'Tarayıcı panoyu düğmeye vermiyor. Hücreyi seçip Ctrl+V bas.';

const rem = (px: number) => `${String(px / 16)}rem`;
const degisken = (ad: string, deger: string) => (el: HTMLElement | null) => { el?.style.setProperty(ad, deger); };

// Hücrenin içindeki yazının kesilmemiş eni, dolgusuyla (piksel).
function icEn(h: HTMLElement): number {
  let en = 0;
  for (const n of h.querySelector('.tc-ht-ic')?.childNodes ?? []) {
    const r = document.createRange();
    r.selectNode(n);
    en += Math.max(r.getBoundingClientRect().width, n instanceof HTMLElement ? n.scrollWidth : 0);
  }
  const b = getComputedStyle(h);
  return en + [b.paddingLeft, b.paddingRight, b.borderRightWidth].reduce((t, x) => t + (Number.parseFloat(x) || 0), 0);
}
const kokYazi = () => Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

// Kodda noktalama anlamlıdır (T-11 ile T1-1, 10,5 ile 105): birebir eşleşme önce gelir, `sade` yalnız listeyi süzer.
const birebir = (x: HucreOnerisi, metin: string) => [x.metin, x.ad].some((y) => y.trim().toLocaleLowerCase('tr') === metin.trim().toLocaleLowerCase('tr'));

function suz(l: readonly HucreOnerisi[], d: Duzen): HucreOnerisi[] {
  const a = sade(d.metin);
  if (!d.oynandi || a === '') return l.slice(0, ONERI_SINIRI);
  const tam = l.filter((x) => birebir(x, d.metin));
  const basi = l.filter((x) => !tam.includes(x) && (sade(x.ad).startsWith(a) || sade(x.metin).startsWith(a)));
  return [...tam, ...basi, ...l.filter((x) => !tam.includes(x) && !basi.includes(x) && sade(`${x.ad} ${x.ek ?? ''}`).includes(a))].slice(0, ONERI_SINIRI);
}

export function HucreTablosu<T>(o: HucreTablosuOzellikleri<T>) {
  const { satirlar, sutunlar, kimlik, yazabilir, bildir } = o;
  const kok = useId();
  const kap = useRef<HTMLDivElement>(null);
  const cubuk = useRef<HTMLDivElement>(null);
  const [secim, secimYaz] = useState<HucreSecimi | null>(null);
  const [duzen, duzenYaz] = useState<Duzen | null>(null);
  const [kopya, kopyaYaz] = useState<HucreSecimi | null>(null);
  const [cekilen, cekilenYaz] = useState<number | null>(null);
  const [menu, menuYaz] = useState<{ x: number; y: number } | null>(null);
  const [enler, enlerYaz] = useState<Readonly<Record<string, number>>>({});
  const [pencere, pencereYaz] = useState({ ilk: 0, son: SANAL_ESIK });
  const sonYer = useRef({ r: 0, c: 0 });
  // Kutu kapanırken gelen odak kaybı ikinci kez yazmasın.
  const yaziyor = useRef(false);
  const surukle = useRef<'hucre' | 'satir' | 'sutun' | 'doldur' | null>(null);
  const sonKopya = useRef<{ metin: string; sutunlar: string[] } | null>(null);
  const satirBoyu = useRef(SATIR_YEDEK);

  const kimlikler = useMemo(() => satirlar.map(kimlik), [satirlar]);
  const harita = useMemo(() => new Map(satirlar.map((t, i) => [kimlikler[i]!, t])), [satirlar, kimlikler]);
  const sutunKimlikleri = sutunlar.map((x) => x.anahtar);
  const ara = (t: T) => o.araSatir?.(t) ?? null;
  const ilkSutun = Math.max(0, sutunlar.findIndex((x) => !x.kilitli));

  // Etkin satır ya da sütun kalkmışsa (kayıt, süzme) seçim aynı sıradaki hücreye geçer.
  let s = secim;
  let alan = secimAlani(s, kimlikler, sutunKimlikleri);
  if (alan === null && kimlikler.length > 0 && sutunlar.length > 0) {
    const ilkVeri = Math.max(0, satirlar.findIndex((t) => ara(t) === null));
    const yer = secim === null ? { r: ilkVeri, c: ilkSutun } : sonYer.current;
    s = tekHucre(kimlikler[Math.min(yer.r, kimlikler.length - 1)]!, sutunKimlikleri[Math.min(yer.c, sutunlar.length - 1)]!);
    alan = secimAlani(s, kimlikler, sutunKimlikleri);
  }
  const etkin = s === null ? { r: 0, c: 0 } : { r: kimlikler.indexOf(s.satir), c: sutunKimlikleri.indexOf(s.sutun) };
  sonYer.current = etkin;
  const a = alan ?? { r1: 0, r2: -1, c1: 0, c2: -1 };
  const tek = a.r1 === a.r2 && a.c1 === a.c2;
  const butunSatir = a.c1 === 0 && a.c2 === sutunlar.length - 1;
  const veriSatirlari = (r1: number, r2: number) => kimlikler.slice(r1, r2 + 1).filter((_, i) => ara(satirlar[r1 + i]!) === null);
  const secililer = veriSatirlari(a.r1, a.r2);
  const secilenSutunlar = sutunlar.slice(a.c1, a.c2 + 1);

  const oku = (satir: string, sutun: string) => { const t = harita.get(satir); return t === undefined ? '' : o.oku(t, sutun); };
  const kapaliNedeni = (satir: string, sutun: string): string | null => {
    const t = harita.get(satir);
    if (!yazabilir) return 'Bu tablo salt okunur.';
    if (t === undefined || ara(t) !== null || sutunlar.find((x) => x.anahtar === sutun)?.kilitli) return 'Bu hücre kendiliğinden dolar.';
    return o.kapali?.(t, sutun) ?? null;
  };
  const grubu = (satir: string): string | null => { const t = harita.get(satir); return t === undefined ? null : o.grup?.(t) ?? null; };
  const gruplari = (l: readonly string[]) => [...new Set(l.map(grubu))];
  const tekGrubu = (l: readonly string[]): string | null => { const g = gruplari(l); return g.length === 1 ? g[0]! : null; };
  // Aynı parça tabloda iki kez durabilir: grup yalnız adıyla değil, kendi başlığından sonraki yeriyle sınırlanır. Araya giren başka grubun satırları atlanır.
  const grupBasligi = (r: number, g: string | null) => o.grup !== undefined && ara(satirlar[r]!) !== null && grubu(kimlikler[r]!) === g;
  const grupSonu = (r: number, g: string | null) => { let i = r + 1; while (i < kimlikler.length && !grupBasligi(i, g)) i++; return i - 1; };
  const grupBasi = (r: number, g: string | null) => { let i = r - 1; while (i >= 0 && !grupBasligi(i, g)) i--; return i + 1; };
  const secimGruplari = gruplari(secililer.length > 0 ? secililer : kimlikler.slice(a.r1, a.r2 + 1));
  const secimGrubu = secimGruplari.length === 1 ? secimGruplari[0]! : null;
  const ortam: YazmaOrtami = {
    oku, kapali: kapaliNedeni,
    coz: (satir, sutun, metin) => o.coz?.(satir === null ? null : harita.get(satir) ?? null, sutun, metin, satir === null ? secimGrubu : grubu(satir)) ?? { deger: metin },
  };
  const uygula = (olay: YazmaOlayi) => { kopyaYaz(null); if (!olayBosMu(olay)) o.degistir(olay); };
  const yaz = (kaynak: YazmaKaynagi, istekler: readonly { satir: string; sutun: string; metin: string }[]) => { if (!yazabilir) return; if (o.mesaj !== null) bildir(null); uygula({ ...yazmaOlayi(kaynak, istekler, ortam), grup: tekGrubu(istekler.map((x) => x.satir)) }); };
  const seciliHucreler = (metin: string) => secililer.flatMap((satir) => secilenSutunlar.filter((x) => !x.kilitli).map((x) => ({ satir, sutun: x.anahtar, metin })));

  const odakla = () => { kap.current?.focus({ preventScroll: true }); };
  const hucreKimligi = (r: number, c: number) => `${kok}-${String(r)}-${String(c)}`;
  const gorundur = (r: number, c: number) => {
    const k = kap.current;
    if (!k) return;
    const boy = satirBoyu.current;
    // Çizilmeyen satırın yeri sırasından bulunur; çizilince yana da kaydırılır.
    if (r * boy < k.scrollTop) k.scrollTop = r * boy; else if ((r + 3) * boy > k.scrollTop + k.clientHeight) k.scrollTop = (r + 3) * boy - k.clientHeight;
    requestAnimationFrame(() => {
      const e = document.getElementById(hucreKimligi(r, c));
      if (!e) return;
      const [h, g] = [e.getBoundingClientRect(), k.getBoundingClientRect()];
      const sol = g.left + (k.querySelector('thead th')?.getBoundingClientRect().width ?? 0);
      if (h.left < sol) k.scrollLeft -= sol - h.left; else if (h.right > g.right - PAY) k.scrollLeft += h.right - g.right + PAY;
    });
  };
  // Başka hücreye geçince eski ileti kalkar; yerini seçili satırın nedeni alır.
  const sec = (y: HucreSecimi) => { if (o.mesaj !== null) bildir(null); secimYaz(y); o.etkinDegisti?.(y.satir, y.sutun); };
  const sinirla = (n: number, ust: number) => Math.max(0, Math.min(ust, n));
  const gec = (r0: number, c0: number, uzat = false) => {
    if (kimlikler.length === 0 || s === null) return;
    const [r, c] = [sinirla(r0, kimlikler.length - 1), sinirla(c0, sutunlar.length - 1)];
    const [satir, sutun] = [kimlikler[r]!, sutunKimlikleri[c]!];
    if (uzat) secimYaz({ ...s, ucSatir: satir, ucSutun: sutun }); else sec(tekHucre(satir, sutun));
    gorundur(r, c);
  };
  const alanSec = (r1: number, r2: number, c1: number, c2: number) => {
    if (kimlikler.length === 0) return;
    const son = kimlikler.length - 1;
    sec({ satir: kimlikler[sinirla(r1, son)]!, ucSatir: kimlikler[sinirla(r2, son)]!, sutun: sutunKimlikleri[c1]!, ucSutun: sutunKimlikleri[c2]! });
  };

  const kopyaMetni = () => panoYaz(secililer.map((satir) => secilenSutunlar.map((x) => oku(satir, x.anahtar))));
  const kopyala = (e: ClipboardEvent, kes: boolean) => {
    if (duzen || secililer.length === 0) return;
    e.preventDefault();
    const metin = kopyaMetni();
    e.clipboardData.setData('text/plain', metin);
    sonKopya.current = { metin, sutunlar: secilenSutunlar.map((x) => x.anahtar) };
    if (kes && yazabilir) yaz('kes', seciliHucreler('')); else kopyaYaz(s);
  };
  const yapistir = (metin: string) => {
    if (!yazabilir) { bildir({ tur: 'uyari', metin: 'Bu tablo salt okunur.' }); return; }
    if (metin === '' || s === null) return;
    const ayni = sonKopya.current !== null && sonKopya.current.metin === metin.replace(/\r\n?/g, '\n').replace(/\n$/, '');
    const cokGrup = secimGruplari.length > 1;
    // Seçim sonraki parçanın başlığında bitebilir: metin seçilen son veri satırının parçasında kalır.
    const son = secililer.length > 0 ? kimlikler.indexOf(secililer.at(-1)!) : a.r2;
    const sonGrup = grubu(kimlikler[son]!);
    const hedefler = [...secililer, ...veriSatirlari(son + 1, grupSonu(son, sonGrup)).filter((x) => grubu(x) === sonGrup)];
    const sinir = cokGrup ? 0 : typeof o.yeniSatirSiniri === 'function' ? o.yeniSatirSiniri(secimGrubu) : o.yeniSatirSiniri;
    const y = yapistirmaOlayi({
      ...ortam, metin, hedefler, sutunlar, tumSutunlar: o.tumSutunlar, basSutun: a.c1, seciliSatir: secililer.length, seciliSutun: a.c2 - a.c1 + 1,
      kopyaSutunlari: ayni ? sonKopya.current!.sutunlar : null, yeniSatirSiniri: sinir,
    });
    if (y.satirSayisi === 0) return;
    const ilk = hedefler[0];
    if (ilk !== undefined) secimYaz({ satir: ilk, ucSatir: hedefler[Math.min(y.satirSayisi, hedefler.length) - 1]!, sutun: sutunKimlikleri[y.ilkSutun]!, ucSutun: sutunKimlikleri[y.sonSutun]! });
    const ozet = yapistirmaOzeti(y.olay, y.satirSayisi);
    bildir({ ...ozet, geriAlinir: !olayBosMu(y.olay) });
    uygula({ ...y.olay, grup: secimGrubu });
  };
  // Pano izni beklenirken satırlar, seçim ya da yazma izni değişebilir: metin tablonun son hâline yazılır.
  const yapistirSimdi = useRef(yapistir);
  yapistirSimdi.current = yapistir;
  // Düz http ile açılan sayfada tarayıcı panoyu hiç vermez; o zaman son iç kopya sessizce yazılmaz, Ctrl+V istenir.
  const panodan = () => {
    odakla();
    const okuyucu = (navigator.clipboard as Clipboard | undefined)?.readText;
    if (okuyucu === undefined) { bildir({ tur: 'uyari', metin: PANO_KAPALI }); return; }
    okuyucu.call(navigator.clipboard).then((m) => { yapistirSimdi.current(m); }, () => { bildir({ tur: 'uyari', metin: PANO_KAPALI }); });
  };
  const komutla = (komut: 'copy' | 'cut') => {
    odakla();
    // `execCommand` tablonun kendi kopyala olayını çalıştırır; düz http'de de işler.
    if (typeof document.execCommand !== 'function' || !document.execCommand('copy')) { bildir({ tur: 'uyari', metin: `Tarayıcı panoya yazmadı. Ctrl+${komut === 'cut' ? 'X' : 'C'} bas.` }); return; }
    if (komut === 'cut') yaz('kes', seciliHucreler(''));
  };
  const doldur = (son: number, kaynakBoyu: number) => {
    yaz('doldur', doldurmaIstekleri(veriSatirlari(a.r1, son), kaynakBoyu, secilenSutunlar, oku));
  };
  // Tek satır seçiliyken üstündeki veri satırını alır (Excel'deki gibi); dokunmatikte çok satır seçilemediği için tek yol budur.
  const seciliSira = secililer.length === 1 ? kimlikler.indexOf(secililer[0]!) : -1;
  const ustSatir = seciliSira < 1 ? undefined : veriSatirlari(grupBasi(seciliSira, secimGrubu), seciliSira - 1).filter((x) => grubu(x) === secimGrubu).at(-1);
  const asagiDoldur = () => {
    if (secililer.length > 1) { doldur(a.r2, 1); return; }
    if (ustSatir === undefined) { bildir({ tur: 'bilgi', metin: 'Doldurmak için üstünde satır olan bir hücre seç.' }); return; }
    yaz('doldur', doldurmaIstekleri([ustSatir, secililer[0]!], 1, secilenSutunlar, oku));
  };
  const satirIste = (istek: SatirIstegi) => { if (yazabilir && secililer.length > 0) o.satirIste?.(istek, secililer); };
  const temizle = () => { if (butunSatir && o.satirIste) satirIste('sil'); else yaz('sil', seciliHucreler('')); };

  const duzenle = (ilk?: string) => {
    const t = s === null ? undefined : harita.get(s.satir);
    if (s === null || t === undefined || ara(t) !== null) return;
    if (ilk === undefined && o.hucreAc?.(t, s.sutun)) return;
    const neden = kapaliNedeni(s.satir, s.sutun);
    if (neden !== null) { bildir({ tur: 'bilgi', metin: neden }); return; }
    yaziyor.current = true;
    duzenYaz({ satir: s.satir, sutun: s.sutun, metin: ilk ?? oku(s.satir, s.sutun), oynandi: ilk !== undefined, secti: false, etkin: ilk === undefined ? -1 : 0 });
  };
  const duzenSutunu = duzen === null ? undefined : sutunlar.find((x) => x.anahtar === duzen.sutun);
  const duzenSatiri = duzen === null ? undefined : harita.get(duzen.satir);
  const oneriler = duzen === null || duzenSatiri === undefined ? [] : suz(o.oneriler?.(duzenSatiri, duzen.sutun) ?? [], duzen);
  const vazgec = () => { yaziyor.current = false; duzenYaz(null); odakla(); };
  // `isaretli`: klavyeyle bitince işaretli öneri yazılır. Başka yere basınca yalnız yazılan metin yazılır; görülmeden seçilmiş öneri kaydolmasın.
  const bitir = (yon: Yon, { isaretli = true, hepsi = false, secilen }: { isaretli?: boolean; hepsi?: boolean; secilen?: string } = {}) => {
    if (duzen === null || !yaziyor.current) return;
    yaziyor.current = false;
    duzenYaz(null);
    const yazilan = duzen.metin.trim();
    const tam = oneriler.find((x) => birebir(x, yazilan));
    const secti = duzen.secti && isaretli ? oneriler[duzen.etkin]?.metin : undefined;
    const metin = secilen ?? secti ?? (!duzen.oynandi || yazilan === '' ? yazilan : (tam ?? (isaretli && !duzenSutunu?.serbest ? oneriler[duzen.etkin] : undefined))?.metin ?? yazilan);
    if (hepsi) yaz('yaz', seciliHucreler(metin)); else yaz('yaz', [{ satir: duzen.satir, sutun: duzen.sutun, metin }]);
    if (yon !== 'kal' || hepsi) odakla();
    if (hepsi || yon === 'kal') return;
    const [r, c] = [kimlikler.indexOf(duzen.satir), sutunKimlikleri.indexOf(duzen.sutun)];
    gec(r + (yon === 'alt' ? 1 : yon === 'ust' ? -1 : 0), c + (yon === 'sag' ? 1 : yon === 'sol' ? -1 : 0));
  };
  const duzenTusu = (e: KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation();
    if (duzen === null || e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); if (e.ctrlKey || e.metaKey) bitir('kal', { hepsi: true }); else bitir(e.shiftKey ? 'ust' : 'alt'); return; }
    if (e.key === 'Tab') { e.preventDefault(); bitir(e.shiftKey ? 'sol' : 'sag'); return; }
    if (e.key === 'Escape') { e.preventDefault(); vazgec(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const adim = e.key === 'ArrowDown' ? 1 : -1;
    if (oneriler.length > 0) duzenYaz({ ...duzen, secti: true, etkin: sinirla(duzen.etkin + adim, oneriler.length - 1) }); else bitir(adim === 1 ? 'alt' : 'ust');
  };

  const tus = (e: KeyboardEvent<HTMLDivElement>) => {
    if (duzen !== null || e.target !== kap.current || s === null) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const harf = e.key.toLowerCase();
    const yap = (f: () => void) => { e.preventDefault(); e.stopPropagation(); f(); };
    if (ctrl && harf === 'z') { yap(() => { bildir(null); if (e.shiftKey) o.yinele?.(); else o.geriAl?.(); }); return; }
    if (ctrl && harf === 'y') { yap(() => { o.yinele?.(); }); return; }
    if (ctrl && harf === 'a') { yap(() => { alanSec(0, kimlikler.length - 1, 0, sutunlar.length - 1); }); return; }
    if (ctrl && harf === 'd') { yap(asagiDoldur); return; }
    if (ctrl && e.key === '-' && o.satirIste) { yap(() => { satirIste('sil'); }); return; }
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && o.satirIste) { yap(() => { satirIste(e.key === 'ArrowUp' ? 'yukari' : 'asagi'); }); return; }
    if (e.key === ' ' && e.shiftKey) { yap(() => { alanSec(a.r1, a.r2, 0, sutunlar.length - 1); }); return; }
    const uc = e.shiftKey ? { r: kimlikler.indexOf(s.ucSatir), c: sutunKimlikleri.indexOf(s.ucSutun) } : etkin;
    const sayfa = Math.max(1, Math.floor((kap.current?.clientHeight ?? 0) / satirBoyu.current) - 2);
    const yon: Readonly<Record<string, readonly [number, number]>> = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1], PageDown: [sayfa, 0], PageUp: [-sayfa, 0] };
    const y = yon[e.key];
    if (y !== undefined && !e.altKey) { const kat = ctrl ? kimlikler.length + sutunlar.length : 1; yap(() => { gec(uc.r + y[0] * kat, uc.c + y[1] * kat, e.shiftKey); }); return; }
    if (e.key === 'Home') { yap(() => { gec(ctrl ? 0 : uc.r, 0, e.shiftKey); }); return; }
    if (e.key === 'End') { yap(() => { gec(ctrl ? kimlikler.length - 1 : uc.r, sutunlar.length - 1, e.shiftKey); }); return; }
    // Tab hücreden hücreye geçer; tablodan klavyeyle çıkmak için Esc.
    if (e.key === 'Tab') { yap(() => { if (!e.shiftKey && etkin.c === sutunlar.length - 1) gec(etkin.r + 1, ilkSutun); else gec(etkin.r, etkin.c + (e.shiftKey ? -1 : 1)); }); return; }
    if (e.key === 'Enter' || e.key === 'F2') { yap(() => { duzenle(); }); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { yap(temizle); return; }
    // Esc önce kopya işaretini kaldırır, seçime dokunmaz.
    if (e.key === 'Escape') { if (kopya !== null) yap(() => { kopyaYaz(null); }); else kap.current?.blur(); return; }
    if (!ctrl && !e.altKey && e.key.length === 1) yap(() => { duzenle(e.key); });
  };

  const hedef = (e: Element | null): { r: number; c: number } => {
    const h = e?.closest<HTMLElement>('[data-r],[data-c]');
    return { r: Number(h?.dataset.r ?? -1), c: Number(h?.dataset.c ?? -1) };
  };
  // Dokunmatikte tutamağın basma alanı komşu hücrelerin üstüne taşar; altında hangi hücre olduğu tutamak sayılmadan bulunur.
  const altindaki = (e: PointerEvent) => hedef(document.elementsFromPoint(e.clientX, e.clientY).find((x) => !x.matches('.tc-ht-tutamak')) ?? null);
  const dokun = (y: { r: number; c: number }) => { if (tek && y.r === etkin.r && y.c === etkin.c) duzenle(); else gec(y.r, y.c); };
  const bas = (e: PointerEvent<HTMLDivElement>) => {
    const h = e.target as HTMLElement;
    // Hücredeki düğme, bağlantı ve yazı kutusu kendi işini yapar.
    if (h.closest('button, a, input, .tc-ht-boy') !== null && h !== kap.current) return;
    const y = hedef(h);
    if (e.button === 2) { if (y.r >= 0 && y.c >= 0 && (y.r < a.r1 || y.r > a.r2 || y.c < a.c1 || y.c > a.c2)) gec(y.r, y.c); return; }
    if (e.button !== 0) return;
    if (duzen !== null) bitir('kal', { isaretli: false });
    const fare = e.pointerType !== 'touch';
    if (h.closest('.tc-ht-tutamak') !== null) { surukle.current = 'doldur'; cekilenYaz(a.r2); } else if (y.r >= 0 && y.c >= 0) {
      // Dokunmatikte seçili hücreye ikinci dokunuş yazmayı açar; parmakla kaydırma seçim uzatmaz.
      if (!fare && tek && y.r === etkin.r && y.c === etkin.c) { e.preventDefault(); dokun(y); return; }
      if (fare) surukle.current = 'hucre';
      gec(y.r, y.c, e.shiftKey);
    } else if (y.r >= 0) { if (fare) surukle.current = 'satir'; alanSec(e.shiftKey ? etkin.r : y.r, y.r, 0, sutunlar.length - 1); } else if (y.c >= 0) {
      if (fare) surukle.current = 'sutun';
      alanSec(0, kimlikler.length - 1, e.shiftKey ? etkin.c : y.c, y.c);
    } else return;
    odakla();
    if (surukle.current !== null) { kap.current?.setPointerCapture?.(e.pointerId); e.preventDefault(); }
  };
  const cek = (e: PointerEvent<HTMLDivElement>) => {
    const k = kap.current;
    if (surukle.current === null || s === null || !k || (e.buttons & 1) === 0) return;
    const g = k.getBoundingClientRect();
    if (e.clientY > g.bottom - PAY) k.scrollTop += satirBoyu.current; else if (e.clientY < g.top + PAY) k.scrollTop -= satirBoyu.current;
    const y = altindaki(e);
    if (surukle.current === 'doldur') { if (y.r >= 0) cekilenYaz(Math.max(a.r2, y.r)); return; }
    if (surukle.current === 'sutun') { if (y.c >= 0) secimYaz({ ...s, ucSutun: sutunKimlikleri[y.c]! }); return; }
    if (y.r < 0) return;
    secimYaz({ ...s, ucSatir: kimlikler[y.r]!, ucSutun: surukle.current === 'hucre' && y.c >= 0 ? sutunKimlikleri[y.c]! : s.ucSutun });
  };
  // Hareketi tarayıcı keserse (kaydırma, gelen arama) hiçbir şey yazılmaz; yarım doldurma bitmiş sanılmasın.
  const kes = () => { cekilenYaz(null); surukle.current = null; };
  const birak = (e: PointerEvent<HTMLDivElement>) => {
    const doldurma = surukle.current === 'doldur';
    kes();
    if (!doldurma) return;
    if (cekilen !== null && cekilen > a.r2) { doldur(cekilen, secililer.length); alanSec(a.r1, cekilen, a.c1, a.c2); return; }
    const y = altindaki(e);
    if (e.pointerType === 'touch' && y.r >= 0 && y.c >= 0) dokun(y);
  };
  // Ekran saklıyorsa yerel en silinir ki ekranın verdiği (ör. "varsayılana dön") geçerli olsun.
  const enSakla = (sutun: string, y: number) => {
    enlerYaz((x) => { const { [sutun]: _eski, ...kalan } = x; return o.enler === undefined ? { ...kalan, [sutun]: y } : kalan; });
    o.enDegisti?.({ ...(o.enler ?? enler), [sutun]: y });
  };
  // Başlığın kenarına çift tık: sütun, çizilen satırlarının en uzun yazısı kadar olur.
  const sigdirSutun = (c: number) => {
    const l = [...(kap.current?.querySelectorAll<HTMLElement>(`tr > [data-c="${String(c)}"]`) ?? [])];
    enSakla(sutunKimlikleri[c]!, Math.min(EN_COK_SIGDIRMA, Math.max(EN_AZ_SUTUN, Math.ceil(Math.max(0, ...l.map(icEn)) * 16 / kokYazi()) + 1)));
  };
  const boyutla = (sutun: string, e: PointerEvent<HTMLElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const tutac = e.currentTarget;
    const [x0, en0] = [e.clientX, tutac.closest('th')!.getBoundingClientRect().width];
    const kok_ = kokYazi();
    let son: number | null = null;
    tutac.setPointerCapture?.(e.pointerId);
    const oynat = (v: globalThis.PointerEvent) => { const y = Math.max(EN_AZ_SUTUN, Math.round((en0 + v.clientX - x0) * 16 / kok_)); son = y; enlerYaz((x) => ({ ...x, [sutun]: y })); };
    const bitti = () => { tutac.removeEventListener('pointermove', oynat); tutac.removeEventListener('pointerup', bitti); tutac.removeEventListener('pointercancel', bitti); if (son !== null) enSakla(sutun, son); };
    tutac.addEventListener('pointermove', oynat);
    tutac.addEventListener('pointerup', bitti);
    tutac.addEventListener('pointercancel', bitti);
  };

  useImperativeHandle(o.kol, () => ({
    git: (satir, sutun) => {
      const r = kimlikler.indexOf(satir);
      const c = sutun === undefined ? etkin.c : sutunKimlikleri.indexOf(sutun);
      if (r < 0 || c < 0) return false;
      gec(r, c);
      odakla();
      return true;
    },
    yapistirMetin: yapistir,
    odakla,
  }));

  // Yazılırken satır başka bir yerden kalkarsa yazılan metin söylenir; sessizce kaybolmaz.
  const kalkan = duzen !== null && (duzenSatiri === undefined || !yazabilir) ? duzen.metin : null;
  useEffect(() => {
    if (kalkan === null) return;
    yaziyor.current = false;
    duzenYaz(null);
    if (kalkan.trim() !== '') bildir({ tur: 'uyari', metin: `${yazabilir ? 'Yazdığın satır tablodan kalktı' : 'Tablo salt okunur oldu, yazdığın kaydolmadı'}. Yazılan: ${kalkan}` });
  }, [kalkan]);

  const olc = () => {
    const k = kap.current;
    if (!k) return;
    const boy = k.querySelector<HTMLElement>('tbody tr[data-r]')?.offsetHeight;
    if (boy) satirBoyu.current = boy;
    const ilk = Math.floor(k.scrollTop / satirBoyu.current);
    const son = Math.min(kimlikler.length - 1, ilk + Math.ceil((k.clientHeight || SANAL_ESIK * SATIR_YEDEK / 2) / satirBoyu.current));
    // Pencere onar satırlık adımla kayar; her kaydırma pikselinde yeniden çizilmez.
    const y = { ilk: Math.floor(ilk / 10) * 10 - PAY, son: Math.ceil(son / 10) * 10 + PAY };
    pencereYaz((x) => (x.ilk === y.ilk && x.son === y.son ? x : y));
    if (kimlikler[ilk] !== undefined && kimlikler[son] !== undefined) o.gorunenDegisti?.(kimlikler[ilk], kimlikler[son]);
  };
  useLayoutEffect(olc, [kimlikler]);

  // Tablo, içinde kaydığı kutunun (uygulamada kabuğun içeriği, yoksa pencere) kalan boyuna sığar; durum satırı hep görünür.
  useLayoutEffect(() => {
    const k = kap.current;
    if (!k || typeof ResizeObserver === 'undefined') return undefined;
    const ustler: HTMLElement[] = [];
    let kutu = k.parentElement;
    while (kutu !== null && !/auto|scroll/.test(getComputedStyle(kutu).overflowY)) { ustler.push(kutu); kutu = kutu.parentElement; }
    const sigdir = () => {
      const ust = k.getBoundingClientRect().top + (kutu === null ? window.scrollY : kutu.scrollTop - kutu.getBoundingClientRect().top);
      const alt = k.nextElementSibling?.getBoundingClientRect().height ?? 0;
      k.style.setProperty('--ht-kalan', `${String(Math.floor((kutu?.clientHeight ?? window.innerHeight) - ust - alt - PAY))}px`);
    };
    sigdir();
    // Üstüne bant gelince ya da durum satırı ikiye inince tabloyu saran kutuların boyu değişir.
    const g = new ResizeObserver(sigdir);
    for (const e of [...ustler, k.nextElementSibling, kutu]) if (e) g.observe(e);
    window.addEventListener('resize', sigdir);
    return () => { g.disconnect(); window.removeEventListener('resize', sigdir); };
  }, []);

  const sira = satirlar.length > SANAL_ESIK
    ? cizilecekler(satirlar.length, pencere.ilk, pencere.son, [etkin.r, duzen === null ? -1 : kimlikler.indexOf(duzen.satir)])
    : satirlar.map((_, satir) => ({ satir }));
  // Düğme adları çubuk tek satıra sığdığı sürece yazar; ekranın kendi düğmeleri yer bırakmazsa yalnız simge kalır.
  useLayoutEffect(() => {
    const c = cubuk.current;
    if (!c || typeof ResizeObserver === 'undefined') return undefined;
    const olcCubuk = () => {
      delete c.dataset.dar;
      const [ilk, son] = [c.firstElementChild, c.lastElementChild];
      if (ilk && son && son.getBoundingClientRect().top >= ilk.getBoundingClientRect().bottom) c.dataset.dar = '';
    };
    olcCubuk();
    const g = new ResizeObserver(olcCubuk);
    g.observe(c);
    for (const e of c.children) if (e.matches('.tc-ht-ek')) g.observe(e);
    return () => { g.disconnect(); };
  }, [yazabilir, o.aracEki !== undefined]);
  const kopyaAlani = secimAlani(kopya, kimlikler, sutunKimlikleri);
  const en = (x: HucreTabloSutunu<T>) => enler[x.anahtar] ?? o.enler?.[x.anahtar] ?? x.en;
  const sabitSol = (c: number): number | null => (sutunlar[c]?.sabit ? sutunlar.slice(0, c).reduce((n, x) => n + (x.sabit ? en(x) : 0), 0) : null);
  const etkinSatir = satirlar[etkin.r];
  const hucreHali = etkinSatir === undefined || s === null ? null : o.hucreHali?.(etkinSatir, s.sutun) ?? null;
  const nedenli = hucreHali?.neden !== undefined ? hucreHali : etkinSatir === undefined ? null : o.satirHali?.(etkinSatir) ?? null;
  const nedenTuru = nedenli?.tur === 'hata' ? 'hata' : nedenli?.tur === 'eksik' || nedenli?.tur === 'uyari' ? 'uyari' : 'bilgi';
  const duzenVar = yazabilir && o.satirIste !== undefined;

  const arac = (simge: SimgeAdi, ad: string, ipucu: string, yap: () => void, acik: boolean, { yazili = true, ikincil = false } = {}) => (
    <button type="button" className="tc-ht-arac" data-ikincil={ikincil ? '' : undefined} data-yazi={ad === 'Yapıştır' ? '' : undefined} title={ipucu} aria-label={ad} disabled={!acik} onClick={() => { yap(); odakla(); }}><Simge ad={simge} boyut="k" />{yazili && <span>{ad}</span>}</button>
  );
  const menuSatirlari: readonly ({ ad: string; kisayol?: string; yap: () => void } | null)[] = [
    { ad: 'Kopyala', kisayol: 'Ctrl+C', yap: () => { komutla('copy'); } },
    ...(yazabilir ? [{ ad: 'Kes', kisayol: 'Ctrl+X', yap: () => { komutla('cut'); } }, { ad: 'Yapıştır', kisayol: 'Ctrl+V', yap: panodan }] : []),
    ...(duzenVar ? [null, { ad: 'Altına satır ekle', yap: () => { satirIste('ekle'); } }, { ad: 'Satırı çoğalt', yap: () => { satirIste('cogalt'); } }, { ad: 'Satırı sil', kisayol: 'Ctrl+-', yap: () => { satirIste('sil'); } }] : []),
    ...(yazabilir ? [null, { ad: 'Aşağı doldur', kisayol: 'Ctrl+D', yap: asagiDoldur }, { ad: 'İçeriği temizle', kisayol: 'Delete', yap: () => { yaz('sil', seciliHucreler('')); } }] : []),
  ];

  return (
    <div className="tc-ht">
      <div ref={cubuk} className="tc-ht-cubuk" role="toolbar" aria-label={`${o.etiket} araçları`}>
        {yazabilir && <span className="tc-ht-takim">
          {arac('clipboard-check', 'Yapıştır', 'Excel\'den kopyalananı seçili hücreden başlayarak yapıştırır (Ctrl+V)', panodan, true)}
          {o.satirIste && arac('plus', 'Satır', 'Seçimin altına satır ekler', () => { satirIste('ekle'); }, true)}
          {o.satirIste && arac('kopya', 'Çoğalt', 'Seçili satırları çoğaltır', () => { satirIste('cogalt'); }, true, { ikincil: true })}
          {arac('down', 'Doldur', 'Seçimin ilk satırını altına, tek hücrede üsttekini hücreye yazar (Ctrl+D)', asagiDoldur, secililer.length > 1 || ustSatir !== undefined, { ikincil: true })}
          {o.satirIste && arac('trash', 'Satırı sil', 'Seçili satırları siler (Ctrl+-)', () => { satirIste('sil'); }, true)}
        </span>}
        {yazabilir && <span className="tc-ht-takim">
          {arac('back', 'Geri al', 'Geri al (Ctrl+Z)', () => { bildir(null); o.geriAl?.(); }, Boolean(o.geriAl), { yazili: false })}
          {arac('forward', 'Yinele', 'Yinele (Ctrl+Y)', () => { o.yinele?.(); }, Boolean(o.yinele), { yazili: false, ikincil: true })}
        </span>}
        {yazabilir && <span className="tc-ht-daha"><Menu etiket="Öteki araçlar" ogeler={[
          ...(o.satirIste ? [{ anahtar: 'cogalt', baslik: 'Çoğalt', simge: 'kopya' as const, sec: () => { satirIste('cogalt'); } }] : []),
          { anahtar: 'doldur', baslik: 'Aşağı doldur', simge: 'down', sec: asagiDoldur },
          { anahtar: 'yinele', baslik: 'Yinele', simge: 'forward', sec: () => { o.yinele?.(); } },
        ]} /></span>}
        {o.aracEki !== undefined && <span className="tc-ht-ek">{o.aracEki}</span>}
      </div>
      <div ref={kap} className="tc-ht-kap" role="grid" aria-label={o.etiket} aria-rowcount={satirlar.length + 1} aria-colcount={sutunlar.length} aria-multiselectable="true" aria-readonly={!yazabilir}
        aria-activedescendant={duzen === null && etkinSatir !== undefined ? hucreKimligi(etkin.r, etkin.c) : undefined} tabIndex={0}
        onKeyDown={tus} onPointerDown={bas} onPointerMove={cek} onPointerUp={birak} onPointerCancel={kes} onScroll={olc}
        onDoubleClick={(e) => { if ((e.target as HTMLElement).closest('button, a, input, th') === null) duzenle(); }}
        onContextMenu={(e) => { if (duzen !== null) return; e.preventDefault(); menuYaz({ x: e.clientX, y: e.clientY }); }}
        onCopy={(e) => { kopyala(e, false); }} onCut={(e) => { kopyala(e, true); }}
        onPaste={(e) => { if (duzen !== null) return; e.preventDefault(); yapistir(e.clipboardData.getData('text/plain')); }}>
        <table ref={degisken('--ht-toplam', rem(sutunlar.reduce((t, x) => t + en(x), 0)))} className="tc-ht-tablo" role="presentation">
          <colgroup><col className="tc-ht-sira" />{sutunlar.map((x) => <col key={x.anahtar} ref={degisken('--ht-en', rem(en(x)))} className="tc-ht-sutun" />)}</colgroup>
          <thead><tr role="row" aria-rowindex={1}>
            <th className="tc-ht-kose" onPointerDown={(e) => { e.stopPropagation(); e.preventDefault(); odakla(); alanSec(0, kimlikler.length - 1, 0, sutunlar.length - 1); }}><span className="tc-gizli-etiket">Hepsini seç</span></th>
            {sutunlar.map((x, c) => { const sol = sabitSol(c); return (
              <th key={x.anahtar} ref={sol === null ? undefined : degisken('--ht-sol', rem(sol))} role="columnheader" scope="col" data-c={c} data-sabit={sol === null ? undefined : ''} data-sag={x.sag ? '' : undefined}
                data-secili={c >= a.c1 && c <= a.c2 ? '' : undefined} title={x.ipucu}><span className="tc-ht-ic">{x.baslik}</span><span className="tc-ht-boy" aria-hidden="true" title="Çekince genişler, çift tıklayınca yazıya sığar" onPointerDown={(e) => { boyutla(x.anahtar, e); }} onDoubleClick={() => { sigdirSutun(c); }} /></th>
            ); })}
          </tr></thead>
          <tbody>
            {sira.map((g) => { if ('bosluk' in g) return <tr key={`b${String(g.once)}`} ref={degisken('--ht-bosluk', `${String(g.bosluk * satirBoyu.current)}px`)} className="tc-ht-bosluk" aria-hidden="true"><td colSpan={sutunlar.length + 1} /></tr>;
              const r = g.satir; const t = satirlar[r]!; const id = kimlikler[r]!; const hal = o.satirHali?.(t); const secili = r >= a.r1 && r <= a.r2; const baslik = ara(t);
              const bas_ = <th data-r={r} role="rowheader" scope="row" data-secili={secili ? '' : undefined}>{o.satirBasligi?.(t, r) ?? r + 1}</th>;
              if (baslik !== null) return <tr key={id} role="row" aria-rowindex={r + 2} data-r={r} className="tc-ht-ara">{bas_}<td id={hucreKimligi(r, etkin.c)} role="gridcell" colSpan={sutunlar.length} data-secili={secili ? '' : undefined}><div className="tc-ht-araic">{baslik}</div></td></tr>;
              return (
                <tr key={id} role="row" aria-rowindex={r + 2} data-r={r} data-hal={hal?.tur} data-etkin={r === etkin.r ? '' : undefined}>
                  {bas_}
                  {sutunlar.map((x, c) => {
                    const ic = secili && c >= a.c1 && c <= a.c2; const hh = o.hucreHali?.(t, x.anahtar) ?? null; const metin = o.oku(t, x.anahtar); const sol = sabitSol(c);
                    const kapali = x.kilitli === true || (o.kapali?.(t, x.anahtar) ?? null) !== null; const yaziliyor = duzen !== null && duzen.satir === id && duzen.sutun === x.anahtar;
                    const ornek = metin === '' && !kapali ? o.ornek?.(t, x.anahtar) ?? null : null;
                    return (
                      <td key={x.anahtar} id={hucreKimligi(r, c)} ref={sol === null ? undefined : degisken('--ht-sol', rem(sol))} role="gridcell" data-r={r} data-c={c} aria-colindex={c + 1} aria-selected={ic}
                        aria-readonly={kapali || !yazabilir ? true : undefined} aria-invalid={hh?.tur === 'hata' ? true : undefined} title={hh?.neden ?? (metin === '' ? undefined : metin)}
                        data-secili={ic ? '' : undefined} data-odak={r === etkin.r && c === etkin.c ? '' : undefined} data-hal={hh?.tur} data-kapali={kapali ? '' : undefined} data-sag={x.sag ? '' : undefined} data-sabit={sol === null ? undefined : ''}
                        data-kopya={kopyaAlani !== null && r >= kopyaAlani.r1 && r <= kopyaAlani.r2 && c >= kopyaAlani.c1 && c <= kopyaAlani.c2 ? '' : undefined}
                        data-dolacak={cekilen !== null && r > a.r2 && r <= cekilen && c >= a.c1 && c <= a.c2 ? '' : undefined}>
                        {yaziliyor ? <HucreGirisi ad={`${x.baslik}, satır ${String(r + 1)}`} metin={duzen.metin} sayi={x.sayi === true} oneriler={oneriler} etkin={duzen.etkin}
                          yaz={(m) => { duzenYaz({ ...duzen, metin: m, oynandi: true, secti: false, etkin: 0 }); }} tus={duzenTusu} cik={() => { bitir('kal', { isaretli: false }); }} sec={(m) => { bitir('alt', { secilen: m }); }} />
                          : <span className="tc-ht-ic">{x.ciz?.(t) ?? (ornek === null ? metin : <span className="tc-ht-ornek">{ornek}</span>)}</span>}
                        {yazabilir && r === a.r2 && c === a.c2 && ic && duzen === null && !butunSatir && <i className="tc-ht-tutamak" title="Aşağı çekince doldurur" />}
                      </td>
                    ); })}
                </tr>
              ); })}
          </tbody>
        </table>
      </div>
      <div className="tc-ht-durum">
        <div className="tc-ht-durumic" role="status">
        {o.ozet}
        {o.mesaj !== null ? <span className="tc-ht-mesaj" data-tur={o.mesaj.tur}>{o.mesaj.metin}{o.mesaj.geriAlinir && o.geriAl && <button type="button" className="tc-ht-bag" onClick={() => { bildir(null); o.geriAl?.(); odakla(); }}>Geri al</button>}</span>
          : nedenli?.neden !== undefined ? <span className="tc-ht-mesaj" data-tur={nedenTuru}>Satır {etkin.r + 1}: {nedenli.neden}</span> : null}
        </div>
        <span className="tc-ht-ipucu">Enter alt satır · Tab yan hücre · Esc tablodan çıkar</span>
      </div>
      {menu !== null && <SagMenu yer={menu} satirlar={menuSatirlari} kapat={() => { menuYaz(null); odakla(); }} />}
    </div>
  );
}

function HucreGirisi({ ad, metin, sayi, oneriler, etkin, yaz, tus, cik, sec }: {
  ad: string; metin: string; sayi: boolean; oneriler: readonly HucreOnerisi[]; etkin: number;
  yaz: (m: string) => void; tus: (e: KeyboardEvent<HTMLInputElement>) => void; cik: () => void; sec: (m: string) => void;
}) {
  const acik = oneriler.length > 0;
  const { capa, katman } = useAcilirKonum<HTMLDivElement, HTMLUListElement>(acik);
  const giris = useRef<HTMLInputElement>(null);
  const kok = useId();
  useLayoutEffect(() => { const g = giris.current; g?.focus({ preventScroll: true }); g?.setSelectionRange(g.value.length, g.value.length); }, []);
  useEffect(() => { document.getElementById(`${kok}-${String(etkin)}`)?.scrollIntoView?.({ block: 'nearest' }); }, [etkin, kok]);
  return (
    <div ref={capa} className="tc-ht-giris">
      <input ref={giris} value={metin} aria-label={ad} autoComplete="off" inputMode={sayi ? 'decimal' : undefined} role={acik ? 'combobox' : undefined} aria-expanded={acik || undefined} aria-controls={acik ? kok : undefined}
        aria-activedescendant={acik && etkin >= 0 ? `${kok}-${String(etkin)}` : undefined} onChange={(e) => { yaz(e.target.value); }} onKeyDown={tus} onBlur={cik} />
      {acik && createPortal(
        <ul ref={katman} id={kok} className="tc-acilir-katman tc-ht-oneri" role="listbox" aria-label={ad}>
          {oneriler.map((x, i) => <li key={`${x.metin}-${String(i)}`} id={`${kok}-${String(i)}`} role="option" aria-selected={i === etkin} onPointerDown={(e) => { e.preventDefault(); sec(x.metin); }}><b>{x.ad}</b>{x.ek !== undefined && <small>{x.ek}</small>}</li>)}
        </ul>, document.body)}
    </div>
  );
}

function SagMenu({ yer, satirlar, kapat }: { yer: { x: number; y: number }; satirlar: readonly ({ ad: string; kisayol?: string; yap: () => void } | null)[]; kapat: () => void }) {
  const kutu = useRef<HTMLDivElement>(null);
  const kapatRef = useRef(kapat);
  kapatRef.current = kapat;
  useLayoutEffect(() => {
    const k = kutu.current;
    if (!k) return undefined;
    k.style.setProperty('--ht-x', `${String(Math.max(0, Math.min(yer.x, window.innerWidth - k.offsetWidth)))}px`);
    k.style.setProperty('--ht-y', `${String(Math.max(0, Math.min(yer.y, window.innerHeight - k.offsetHeight)))}px`);
    k.querySelector('button')?.focus({ preventScroll: true });
    const disari = (e: globalThis.PointerEvent) => { if (!k.contains(e.target as Node)) kapatRef.current(); };
    document.addEventListener('pointerdown', disari, true);
    return () => { document.removeEventListener('pointerdown', disari, true); };
  }, [yer]);
  const tus = (e: KeyboardEvent<HTMLDivElement>) => {
    // Esc yalnız menüyü kapatır; tablonun seçimi durur.
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); kapat(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const l = [...(kutu.current?.querySelectorAll('button') ?? [])];
    l[(l.indexOf(document.activeElement as HTMLButtonElement) + (e.key === 'ArrowDown' ? 1 : -1) + l.length) % l.length]?.focus();
  };
  return createPortal(
    <div ref={kutu} className="tc-ht-menu" role="menu" onKeyDown={tus} onContextMenu={(e) => { e.preventDefault(); }}>
      {satirlar.map((m, i) => (m === null ? <hr key={`c${String(i)}`} /> : <button key={m.ad} type="button" role="menuitem" onClick={() => { kapat(); m.yap(); }}><span>{m.ad}</span>{m.kisayol !== undefined && <kbd>{m.kisayol}</kbd>}</button>))}
    </div>, document.body);
}
