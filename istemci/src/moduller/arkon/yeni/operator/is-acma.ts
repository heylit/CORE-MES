import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { ArkonDeposu } from '../veri/depo.ts';
import { gorunenHal, kayitHali } from '../../../../../../arkon/web/src/data/biten-is.ts';
import { durumBaslangici, sunucuSuresiniAl, type SureBaslangici } from '../../../../../../arkon/web/src/data/durum-kaydi.ts';
import {
  EMIR_SEC_OLAYI, emirSeciminiAl, emirSirasi, isSeciminiAl, kartSeciminiAl, type EmirSecimiPenceresi,
} from '../../../../../../arkon/web/src/data/emir-secimi.ts';
import { siraAnahtari } from '../../../../../../arkon/web/src/data/is-gecisi.ts';
import type { secilebilirIstasyonlar } from '../../../../../../arkon/web/src/data/istasyon-sec.ts';
import {
  girdiAdaylari, isEmriIsi, KART_YENILEME_MS, kartEmirleri, kartOkutmaKarari, refakatIsi, type KartSecimNedeni, type RefakatKarti,
} from '../../../../../../arkon/web/src/data/refakat-karti.ts';
import { kodTuru } from '#paylasilan/kod-sozlugu.ts';
import { tmiEmirId } from '../../../../../../arkon/web/src/data/tmi-adim.ts';
import { AgHatasi } from '../../../../ortak/veri/api.ts';
import { bip } from '../cekirdek/ses.ts';
import { istasyonBul } from '../cekirdek/tesis.ts';
import type { useArkon } from '../veri/baglam.ts';
import { isTuru } from '../hazirlik/index.tsx';
import {
  BAGLANTISIZ_TESLIM, etiketinYerelKarti, KART_DEGIL_ILETISI, KART_YOK_ILETISI, terminalOkutmasi, TESLIM_YETKISIZ_ILETISI, URETIM_ETIKETI_KAYITSIZ,
  uretimEtiketiKarti, useElOkuyucu,
} from './el-okuyucu.ts';
import { kartNumarasiGibi } from '../../../../ortak/veri/kart-degistir.ts';
import { BASLADI_ILETI_SURESI_MS, basladiIletisi, isBasladiMi, NUMUNE_KART_TESLIMI_OLAYI, tmiOpNo } from './kurallar.ts';
import { acilmamaIletisi, acilmayanIs, type ArananIs } from './acilmayan-is.ts';
import { bulunmaEki } from './baslayacak-makine.ts';
import { lotEslesmesi } from './lot-eslesmesi.ts';
import { okutulanKoduCoz, useIsGirdileri, useIsim, useTerminalIstasyonu, useTerminalKartOkutmasi, type TeslimSonucu } from '../../../stok/disari.ts';
import { useBaslatmaMalzemesi } from '../../baglanti.ts';
import type { Is, Pkg, Result, Ton } from './tipler.ts';
import { kartCagrisi, type Ek, type Gorunum, type Okutma, type OkutulanKart, type Pencereler, type Say, type Yaz } from './operator-ortak.ts';

interface IsAcmaGirdisi {
  depo: ArkonDeposu;
  pv: boolean;
  tesis: ReturnType<typeof useArkon>['ayarlar']['tesis'];
  MACHINE: string;
  mvYaz: Yaz<Gorunum>;
  ai: number;
  iseYaz: (is: Is, f: (x: Is) => Partial<Is>) => void;
  isler: Is[];
  o: Is;
  sinceKaydiYaz: Yaz<SureBaslangici>;
  ov: Pencereler | null;
  ovYaz: Yaz<Pencereler | null>;
  awayYaz: Yaz<boolean>;
  scan: Okutma | null;
  gorunur: boolean;
  say: Say;
  pkgsRef: MutableRefObject<Record<string, Pkg>>;
  sonuclarRef: MutableRefObject<Record<string, Result>>;
  isGecIste: (i: number, sonra?: () => void) => void;
  yerIstasyonlari: ReturnType<typeof secilebilirIstasyonlar>;
  istasyonaGec: (id: string) => void;
}

// İşin açılması: Ctrl K ve bağlantıyla gelen seçim, malzeme kartı ve etiket okutma, kartın birden çok işe uyması.
export function useIsAcma({
  depo, pv, tesis, MACHINE, mvYaz, ai, iseYaz, isler, o, sinceKaydiYaz, ov, ovYaz, awayYaz, scan, gorunur, say, pkgsRef, sonuclarRef, isGecIste,
  yerIstasyonlari, istasyonaGec,
}: IsAcmaGirdisi) {
  // Ctrl K'den gelen emir listede varsa seçilir; çalışan başka iş varsa seçim yapılmaz ve operatöre söylenir.
  // Malzeme Teslim'in "İş emrini aç"ı kartla gelir: emrin bu istasyondaki bitmemiş işi o kartla açılır; işi yoksa sıradaki adım söylenir.
  const emirIstegi = useRef<number | null>(null);
  const kartIstegi = useRef<number | null>(null);
  // 4704: iş emriyle gelen istek (`?is=`) yalnız o adımı açar; kartlı gelirse iş o kartla açılır.
  const isIstegi = useRef<number | null>(null);
  const paketVar = () => Object.keys(pkgsRef.current).length > 0;
  // Geçişte ekran baştan kurulur; istenen iş yeni istasyonda aynı istekle açılır.
  const oIstasyondaAc = (aranan: ArananIs, istasyon: string, kart: number | null = null) => {
    const w = window as unknown as EmirSecimiPenceresi;
    if ('isEmriId' in aranan) w.__tmiIsSec = aranan.isEmriId; else w.__tmiEmirSec = aranan.emirId;
    if (kart !== null) w.__tmiKartSec = kart;
    istasyonaGec(istasyon);
  };
  const acilmama = (aranan: ArananIs, kart: number | null): { metin: string; ek: Ek | undefined } => {
    const n = acilmayanIs(aranan, { istasyon: MACHINE, isler, paketler: Object.values(pkgsRef.current), sonuclar: sonuclarRef.current });
    const gidilir = n.neden === 'baska-istasyon' && yerIstasyonlari.some((x) => x.id === n.istasyon) ? n.istasyon : null;
    return {
      metin: acilmamaIletisi(n, (kod) => istasyonBul(tesis, kod).name),
      ek: gidilir === null ? undefined : { telefonda: `Bu iş ${gidilir}'${bulunmaEki(gidilir)}`, action: { l: 'Oraya geç', fn: () => oIstasyondaAc(aranan, gidilir, kart) } },
    };
  };
  const acilmadi = (aranan: ArananIs, kart: number | null, ton: Ton = 'stop') => { const n = acilmama(aranan, kart); say(n.metin, 'alert', ton, n.ek); };
  const emirSec = () => {
    const id = emirIstegi.current;
    const isEmriId = isIstegi.current;
    if ((id === null && isEmriId === null) || pv) return;
    const kart = kartIstegi.current;
    if (isEmriId !== null) {
      const r = isEmriIsi(isEmriId, isler, Object.values(pkgsRef.current));
      if (r.tur !== 'ac' && !paketVar()) return;
      emirIstegi.current = null;
      kartIstegi.current = null;
      isIstegi.current = null;
      if (r.tur !== 'ac') { bip('nok'); acilmadi({ isEmriId }, kart); return; }
      if (kart !== null) { kartlaAcilanIs(r.sira, kart); return; }
      isGecIste(r.sira, () => { mvYaz('prod'); });
      return;
    }
    if (id === null) return;
    if (kart !== null) {
      const r = refakatIsi(id, isler, Object.values(pkgsRef.current));
      if (r.tur !== 'ac' && !paketVar()) return;
      emirIstegi.current = null;
      kartIstegi.current = null;
      if (r.tur !== 'ac') { bip('nok'); acilmadi({ emirId: id }, kart); return; }
      kartlaAcilanIs(r.sira, kart);
      return;
    }
    const i = emirSirasi(isler, id);
    if (i < 0) { if (paketVar()) { emirIstegi.current = null; bip('nok'); acilmadi({ emirId: id }, null); } return; }
    emirIstegi.current = null;
    if (i === ai) return;
    isGecIste(i);
  };
  // 3744: başlamış iş yeniden açılmış gibi söylenmez; başka kart okutulduysa sayımın kartı değişir ve bu açıkça söylenir.
  const kartlaAcilanIs = (sira: number, kart: number) => {
    const hedef = isler[sira]!;
    const basladi = isBasladiMi(hedef.state);
    isGecIste(sira, () => {
      mvYaz('prod');
      iseYaz(hedef, () => ({ kart, kartSistemden: false, fresh: false }));
      say(basladi ? basladiIletisi(hedef.no, kartAdi(hedef.kart), kartAdi(kart)) : `İş emri açıldı: ${hedef.no} · malzeme kartıyla`, 'check', 'run', basladi ? { sure: BASLADI_ILETI_SURESI_MS } : undefined);
    });
  };
  const emirSecRef = useRef(emirSec);
  emirSecRef.current = emirSec;
  useEffect(() => {
    const al = () => {
      const w = window as unknown as EmirSecimiPenceresi;
      const id = emirSeciminiAl(w);
      const kart = kartSeciminiAl(w);
      const isEmriId = isSeciminiAl(w);
      if (id !== null || isEmriId !== null) { emirIstegi.current = id; kartIstegi.current = kart; isIstegi.current = isEmriId; emirSecRef.current(); }
    };
    al();
    window.addEventListener(EMIR_SEC_OLAYI, al);
    return () => window.removeEventListener(EMIR_SEC_OLAYI, al);
  }, []);
  useEffect(() => { emirSecRef.current(); }, [isler]);
  // Etkin iş ya da durumu değişince süre işin sunucudaki son durum kaydından (sunucu saati) okunur; önizleme de okur. Paketi olmayan iş
  // emir numarasıyla aranır. Kayıt bugünkü durumu tutmuyorsa elde olan kalır: bu cihazdaki durum değişikliği ya da "bilinmiyor".
  const pkgId = o.pkg ? o.pkg.id : null;
  const etkinAnahtar = siraAnahtari(o);
  useEffect(() => {
    if (o.empty || (!pkgId && !o.no)) return;
    let bitti = false;
    const durum = gorunenHal(o);
    const anahtar = etkinAnahtar;
    depo.Log.query('events', { ...(pkgId ? { pkg: pkgId } : { order: o.no }), limit: 200 }).then((k) => {
      const at = durumBaslangici(k, kayitHali(o), { pkgId, orderNo: o.no });
      if (!bitti && at !== null) sinceKaydiYaz((onceki) => sunucuSuresiniAl(onceki, { anahtar, durum, at }));
    }, () => undefined);
    return () => { bitti = true; };
  }, [etkinAnahtar, gorunenHal(o), pkgId, depo]);

  /* refakat kartları: bitmemiş işlerin kartları okunur; okunamazsa liste olduğu gibi kalır, iş kartsız da açılır */
  const [kartlar, kartlarYaz] = useState<RefakatKarti[]>([]);
  const kartAdi = (id: number | null | undefined, etiket?: string): { id: number; etiket: string | null } | null =>
    (id == null ? null : { id, etiket: etiket ?? kartlar.find((x) => x.id === id)?.etiket ?? null });
  const kartlariOku = useRef<() => Promise<void>>(() => Promise.resolve());
  const kartAnahtari = pv ? '' : kartEmirleri(isler.map((x) => ({ state: x.state, emirId: tmiEmirId(x.pkg) }))).join(',');
  useEffect(() => {
    if (!kartAnahtari) { kartlarYaz([]); return; }
    if (!gorunur) return;
    let bitti = false;
    const oku = () => depo.Server.refakatKartlari(MACHINE, kartAnahtari.split(',').map(Number)).then((l) => { if (!bitti) kartlarYaz(l); }, () => undefined);
    kartlariOku.current = oku;
    void oku();
    const t = setInterval(() => { void oku(); }, KART_YENILEME_MS);
    return () => { bitti = true; kartlariOku.current = () => Promise.resolve(); clearInterval(t); };
  }, [kartAnahtari, MACHINE, depo, gorunur]);
  // "Aç": iş o kartla açılır (başlatılmaz); aynı işte başka kart seçilirse iş o kartla sürer.
  // 4703: kartı bulunamayan teslim etiketi (id null) işi açar, işin kartını değiştirmez.
  const kartlaAc = (i: number, k: OkutulanKart, onEk = '') => {
    const hedef = isler[i]!;
    const basladi = isBasladiMi(hedef.state);
    isGecIste(i, () => {
      iseYaz(hedef, () => ({ ...(k.id === null ? {} : { kart: k.id, kartSistemden: false }), fresh: false }));
      mvYaz('prod');
      say(`${onEk}${basladi ? basladiIletisi(hedef.no, kartAdi(hedef.kart), k.id === null ? null : kartAdi(k.id, k.etiket)) : `İş emri açıldı: ${hedef.no} · ${k.etiket}`}`, 'check', 'run', basladi ? { sure: BASLADI_ILETI_SURESI_MS } : undefined);
    });
  };
  // 1337 a: el okuyucuyla okutulan refakat kartı işi o kartla açar, başlatmaz (1062). Özet açıksa kapanır; başka pencere açıkken dinlenmez.
  // Kişi kartı terminalin değildir: istasyonda kişiyi kabuk değiştirir (1898 a).
  // 1908 a: lot ya da malzeme etiketi çalışan işin rota girdisiyle karşılaştırılır; yalnız gösterilir, kayıt yazılmaz. Girdisi
  // bilinmeyen iş (rota girdisiz, yetkisiz ya da ağ yok) bugünkü gibi panele yönlendirir.
  const { girdiler, istasyonId: girdiIstasyonu } = useIsGirdileri(pv ? null : MACHINE, tmiEmirId(o.pkg), tmiOpNo(o.pkg));
  // 4876: Başlat'ın söyleyeceği eksik, basmadan önce; okuma istek açmaz.
  const baslamadi = o.state === 'queued' || o.state === 'setup';
  const baslatmaMalzeme = useBaslatmaMalzemesi(pv || !baslamadi ? null : MACHINE, tmiEmirId(o.pkg));
  // 4653: terminal açıkken Okut paneli bulunduğum istasyonu bu istasyondan alır (konum sorulmaz).
  useTerminalIstasyonu(pv ? null : MACHINE || null);
  const etiketOkutuldu = (kod: string) => {
    if (!girdiler || girdiler.length === 0 || girdiIstasyonu === null) { bip('nok'); say(KART_DEGIL_ILETISI, 'alert', 'hold'); return; }
    okutulanKoduCoz(kod).then(
      (c) => { const e = lotEslesmesi(girdiler, c, girdiIstasyonu); bip(e.ton === 'run' ? 'ok' : 'nok'); say(e.metin, e.ton === 'run' ? 'check' : 'alert', e.ton); },
      () => { bip('nok'); say('Etiket çözülemedi; bağlantıyı denetle', 'alert', 'stop'); },
    );
  };
  // 2928 a: okutulan kart önce karta bağlı, bu istasyona yoldaki teslimleri alır; iş yalnız belirsizlik yoksa açılır, belirsizse operatör
  // seçer. Teslimlerden biri alınamazsa iş açılmaz, alınamayanlar söylenir (alınanlar alınmış kalır). 2933 a: kartın emrinin burada işi
  // yoksa parçayı rota girdisi olarak kullanan işler önerilir; o iş kartsız açılır (kart alt parçanın emrinindir, montajın sayımına yazılmaz).
  // Stok okuması yoksa ya da çözüm alınamazsa bugünkü gibi yalnız bu istasyonun kartları tanınır.
  // Atölye N1: kapasite kaynağı terminal verisinde yok; istasyonda bitmemiş montaj işi varsa istasyon insanlı sayılır.
  const kartOkutma = useTerminalKartOkutmasi(pv ? null : MACHINE);
  // Yoldaki teslim alınınca kart listesi dakikası beklenmeden okunur: işin kartı ekranda hemen görünür.
  const oncekiGelenler = useRef(kartOkutma.gelenler);
  useEffect(() => {
    if (oncekiGelenler.current !== null && oncekiGelenler.current !== kartOkutma.gelenler) void kartlariOku.current();
    oncekiGelenler.current = kartOkutma.gelenler;
  }, [kartOkutma.gelenler]);
  // 4404 D5: başlatma penceresinde malzeme etiketi CORE işinde, stok yetkisiyle karta çevrilir (sunucu denetler); çevrimdışı ya da CORE dışı işte yok.
  const etiketCagri = kartCagrisi(o.pkg);
  const etiketCozucu = kartOkutma.yetkili && etiketCagri !== null && etiketCagri.isEmriId !== null
    ? (kod: string) => kartOkutma.teslimdenKart(kod, etiketCagri.emirId, etiketCagri.isEmriId!).catch((h: unknown) => {
      const t = terminalOkutmasi(kod);
      const k = h instanceof AgHatasi && t.tur === 'teslim' ? etiketinYerelKarti(t, kartlar.filter((x) => x.uretimEmriId === etiketCagri.emirId)) : null;
      if (k === null) throw h;
      return k.id;
    }) : null;
  // Adaylar iş anahtarıyla tutulur: pencere açıkken iş listesi yeniden okunup sırası değişse de aynı işler gösterilir.
  const [kartSecim, kartSecimYaz] = useState<{ kart: OkutulanKart; alinan: string | null; neden: KartSecimNedeni; adaylar: string[] } | null>(null);
  const isSirasi = (emirId: number, opNo: number): number => isler.findIndex((x) => {
    const tmi = (x.pkg as { tmi?: { emirId?: unknown; opNo?: unknown } } | undefined)?.tmi;
    return x.state !== 'done' && !!x.pkg && ((tmi?.emirId === emirId && tmi?.opNo === opNo) || x.pkg.id === `tmi-ue-${emirId}`);
  });
  // alinan: kartla alınan miktar birimiyle ("40 adet"); teslim alınmadıysa null.
  const kartKarari = (kart: OkutulanKart, emirId: number, alinan: string | null, buradakiMalzemeler: readonly number[]) => {
    const girdiler = (kartOkutma.isGirdileri ?? []).flatMap((x) => {
      const sira = isSirasi(x.uretimEmriId, x.opNo);
      return sira < 0 ? [] : [{ sira, malzemeIdler: x.malzemeIdler }];
    });
    const insanli = isler.some((x) => x.state !== 'done' && isTuru(x.pkg) === 'montaj');
    const r = kartOkutmaKarari(emirId, isler, Object.values(pkgsRef.current), { acikSira: ai, insanli, girdiAdaylari: girdiAdaylari(buradakiMalzemeler, girdiler) });
    const alindi = alinan !== null ? `${alinan} alındı · ` : '';
    if (r.tur === 'ac') { bip('ok'); if (ov === 'done') ovYaz(null); kartlaAc(r.sira, kart, alindi); return; }
    if (r.tur === 'sec') { bip('ok'); kartSecimYaz({ kart, alinan, neden: r.neden, adaylar: r.adaylar.map((i) => siraAnahtari(isler[i]!)) }); ovYaz('kartsec'); return; }
    if (alinan !== null) {
      bip('ok');
      const n = r.tur === 'yalniz-teslim' ? acilmama({ emirId }, kart.id) : { metin: insanli ? 'montaj işi bulunamadı' : 'bu emrin burada işi yok', ek: undefined };
      say(`${kart.etiket}: ${alinan} alındı · ${n.metin}`, 'check', 'hold', n.ek);
      return;
    }
    bip('nok');
    if (r.tur === 'yok') { say(KART_YOK_ILETISI, 'alert', 'stop'); return; }
    acilmadi({ emirId }, kart.id);
  };
  const kartKarariRef = useRef(kartKarari);
  kartKarariRef.current = kartKarari;
  const kartSecildi = (i: number) => {
    const k = kartSecim;
    ovYaz(null); kartSecimYaz(null);
    if (!k) return;
    if (k.neden !== 'montaj-girdisi') { kartlaAc(i, k.kart, k.alinan !== null ? `${k.alinan} alındı · ` : ''); return; }
    isGecIste(i, () => { mvYaz('prod'); say(`Montaj işi açıldı: ${isler[i]!.no}${k.alinan !== null ? ` · ${k.kart.etiket} ${k.alinan} alındı` : ''}`, 'check', 'run'); });
  };
  // 4870 T4: okutma kendiliğinden teslim almaz; bu istasyona yolda malzeme varsa stoğun onay kutusu açılır. İş, kutuda alınan malzemeyle açılır.
  // Alınamayan varsa ya da kutu kişi, istasyon değişince kapandıysa iş açılmaz; alınan alınmış kalır.
  const teslimBitti = (c: TeslimSonucu) => {
    if (c.alinanTeslimIdler.length > 0) window.dispatchEvent(new CustomEvent(NUMUNE_KART_TESLIMI_OLAYI, { detail: { teslimIdler: c.alinanTeslimIdler } }));
    const { id, etiket, uretimEmriId } = c.kart;
    if (!c.tamam) {
      bip('nok');
      say(`${etiket}: ${c.alinanMiktar ?? ''} alındı${c.hatalar.length > 0 ? `, ${String(c.hatalar.length)} teslim alınamadı` : ''}; iş açılmadı. ${c.hatalar.join(' · ')}`.trim(), 'alert', 'stop');
      return;
    }
    if (uretimEmriId === null) { bip('ok'); say(`${etiket}: ${c.alinanMiktar ?? ''} alındı; emirsiz malzeme, iş açılmadı.`, 'check', 'hold'); return; }
    kartKarariRef.current({ id, etiket }, uretimEmriId, c.alinanMiktar, c.buradakiMalzemeler);
  };
  const isim = useIsim({ istasyonKodu: pv ? null : MACHINE, uretimEmriId: tmiEmirId(o.pkg), opNo: tmiOpNo(o.pkg), bitti: teslimBitti });
  // `yerelde`: stok bu kodu kart olarak tanımadı ya da bağlantı yok; terminalin elindeki kart. Bağlantı yokken teslim alınmadığı da söylenir.
  const stokaOkut = (kod: string, yerelde: (baglantisiz: boolean) => void) => {
    const olmadi = (m: string) => { bip('nok'); say(m, 'alert', 'stop'); };
    isim.okut(kod).then((c) => {
      switch (c.hal) {
        case 'kutu': bip(c.ton === 'tamam' ? 'ok' : 'nok'); return;
        case 'baglanti-yok': yerelde(true); return;
        case 'benim-degil': yerelde(false); return;
        case 'yetki-yok': olmadi(TESLIM_YETKISIZ_ILETISI); return;
        case 'once-malzeme': olmadi(c.ileti); return;
        // Malzeme alınmadı ama iş kapalı değildir. Kişinin yapacağı başta yazar: telefonda uzun iletinin sonu kesilir.
        case 'okunamadi': olmadi(c.sunucu ? `Malzeme alınmadı; iş Sıradaki'den açılabilir. ${c.ileti}` : c.ileti); return;
        case 'yolda-yok': {
          const emirId = c.is?.kart.uretimEmriId ?? null;
          if (c.is === null || emirId === null) { olmadi(c.ileti ?? KART_YOK_ILETISI); return; }
          kartKarariRef.current({ id: c.is.kart.id, etiket: c.is.kart.etiket }, emirId, null, c.is.buradakiMalzemeler);
        }
      }
    }, () => { olmadi('Etiket çözülemedi; yeniden okut.'); });
  };
  const kartOkutuldu = (kod: string): boolean => {
    const t = terminalOkutmasi(kod);
    if (t.tur !== 'kart' && kartNumarasiGibi(kod)) return false;
    awayYaz(false);
    // Onay kutusu açıkken her etiket kutunundur: listeye ekler, yer etiketiyle onaylar ya da nedenini kutuda yazar.
    if (isim.acik) { stokaOkut(kod, () => { bip('nok'); say('Bağlantı yok, etiket işlenmedi; yeniden okut.', 'alert', 'hold'); }); return true; }
    if (t.tur === 'etiket') { etiketOkutuldu(t.kod); return true; }
    if (t.tur === 'uretim') {
      const k = uretimEtiketiKarti(t, kartlar);
      if (k === null) { bip('nok'); say(URETIM_ETIKETI_KAYITSIZ, 'alert', 'stop'); return true; }
      kartKarariRef.current(k, k.uretimEmriId, null, []);
      return true;
    }
    // Yer etiketi ve komut kartı tek başına iş görmez; stok önce malzemenin okutulacağını söyler.
    const onaylik = ['konum', 'komut'].includes(kodTuru(kod).tur);
    if (kartOkutma.yetkili && (t.tur === 'teslim' || onaylik)) {
      stokaOkut(kod, (baglantisiz) => {
        const k = baglantisiz && t.tur === 'teslim' ? etiketinYerelKarti(t, kartlar) : null;
        if (k !== null) { kartKarariRef.current({ id: k.id, etiket: `${k.etiket} · ${BAGLANTISIZ_TESLIM}` }, k.uretimEmriId, null, []); return; }
        bip('nok');
        say(baglantisiz ? 'Etiket çözülemedi; bağlantıyı denetle' : `Kod tanınmadı: ${kod}`, 'alert', 'stop');
      });
      return true;
    }
    if (t.tur !== 'kart') { bip('nok'); say(t.tur === 'teslim' ? TESLIM_YETKISIZ_ILETISI : KART_DEGIL_ILETISI, 'alert', 'hold'); return true; }
    const yerel = kartlar.find((x) => x.id === t.kartId);
    const yerelde = (baglantisiz: boolean) => {
      if (!yerel) { bip('nok'); say(KART_YOK_ILETISI, 'alert', 'stop'); return; }
      kartKarariRef.current(baglantisiz ? { id: yerel.id, etiket: `${yerel.etiket} · ${BAGLANTISIZ_TESLIM}` } : yerel, yerel.uretimEmriId, null, []);
    };
    if (!kartOkutma.yetkili) { yerelde(false); return true; }
    stokaOkut(`RP:${t.kartId}`, yerelde);
    return true;
  };
  // Okutmayı kendisi alan ya da numuneyi gönderen pencerede okutma onundur. Öteki pencerede kutu üstüne açılmaz, okutma sessiz de kalmaz.
  const anaEkran = ov === null || ov === 'done';
  const pencereOkutmasi = (kod: string): boolean => {
    if (terminalOkutmasi(kod).tur === 'baska') return false;
    bip('nok');
    say('Etiket işlenmedi: önce açık pencereyi kapat, sonra yeniden okut.', 'alert', 'hold');
    return true;
  };
  useElOkuyucu(!pv && (isim.acik || (scan === null && anaEkran)), kartOkutuldu);
  useElOkuyucu(!pv && !isim.acik && (scan !== null || (!anaEkran && ov !== 'numune' && ov !== 'kartbaslat')), pencereOkutmasi);
  return {
    oIstasyondaAc, acilmadi, kartlar, kartlarYaz, kartlariOku, kartlaAc, baslatmaMalzeme, kartOkutma, etiketCozucu, kartSecim, kartSecimYaz,
    kartSecildi, isim, kartOkutuldu,
  };
}
