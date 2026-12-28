import { useRef, useState, type MutableRefObject } from 'react';
import type { ArkonDeposu } from '../veri/depo.ts';
import { siraAnahtari } from '../../../../../../arkon/web/src/data/is-gecisi.ts';
import type {
  HataliCevabi, HataliGovdesi, HataliIptalAdayiCevabi, HataliIptalCevabi, HataliLotSecimi, HataliSayilmayanSorusu,
} from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { sayi } from '../cekirdek/bicim.ts';
import { CAGRI_EKIPLERI } from '../cekirdek/sabitler.ts';
import { bip } from '../cekirdek/ses.ts';
import type { Perm } from '../cekirdek/tipler.ts';
import type { KusurluParca } from '../hazirlik/index.tsx';
import type { useTerminalVardiyasi } from './kancalar.ts';
import type { hataliIptalYeri} from './Pencereler.tsx';
import { hataliIstegi, hataliLotSecimi, hataliSayilmayanSorusu, type HataliGirdisi } from './Pencereler.tsx';
import type { GuvenceEylemi } from './KisiGuvencesi.tsx';
import { useHataliEtiketi } from './hatali-etiketi.ts';
import type { Is } from './tipler.ts';
import { SAGLAM_BEKLIYOR, type AsimGirisi, type CanliEkran, type Pencereler, type Say, type Yaz } from './operator-ortak.ts';

const NOT_UZUNLUGU = 300;
// `is`: parçanın bulunduğu iş; ekran başka işe geçtiyse kayıt ona yazılmaz.
interface AyrilanKusurlu extends KusurluParca { is: Is }

interface HataliKaydiGirdisi {
  depo: ArkonDeposu;
  yetkiVar: (k: Perm) => boolean;
  pv: boolean;
  o: Is;
  ovYaz: Yaz<Pencereler | null>;
  vardiyaSayilari: ReturnType<typeof useTerminalVardiyasi>;
  say: Say;
  kisiKartiGerekir: (e: GuvenceEylemi) => boolean;
  kisiKartiIste: (e: GuvenceEylemi, devam: () => void) => void;
  sonucuBosalt: (id: string) => Promise<void>;
  topluSaglamGitsin: (id: string) => Promise<void>;
  kartlariOku: MutableRefObject<() => Promise<void>>;
  parcaAyrildi: (olcuId: number | null, yaz: boolean) => boolean;
  olculeniAyirRef: MutableRefObject<(metin: string, id: number) => void>;
  hataliGidiyor: boolean;
  hataliGidiyorYaz: Yaz<boolean>;
  hataliEkYaz: Yaz<{ anahtar: string; adet: number }>;
  okununcaYaz: (id: string, f: ((x: Is) => Partial<Is>) | null) => void;
  // Ekranda olsun olmasın işin kaydını değiştirir ve sonuç belgesini hemen yazar.
  isKaydiYaz: (is: Is, f: (x: Is) => Partial<Is>) => void;
  isiOkut: (paket: string) => void;
  stokuYenile: () => void;
  ok: (k: Perm) => boolean;
  sayimOk: (k: Perm) => boolean;
  hataliTmi: boolean;
  hataliAnahtari: string;
  iptalYeri: ReturnType<typeof hataliIptalYeri>;
  hataliAdayi: HataliIptalAdayiCevabi | null;
  girenUyarisi: (g: AsimGirisi) => string | null;
  asimSor: (giris: AsimGirisi) => boolean;
  startCall: NonNullable<CanliEkran['startCall']>;
}

// Hatalı ayırma: lot ve sayılmamış parça sorusu, gönderim ve kaydın geri alınması.
export function useHataliKaydi({
  depo, yetkiVar, pv, o, ovYaz, vardiyaSayilari, say, kisiKartiGerekir, kisiKartiIste, sonucuBosalt, topluSaglamGitsin, kartlariOku, parcaAyrildi,
  olculeniAyirRef, hataliGidiyor, hataliGidiyorYaz, hataliEkYaz, okununcaYaz, isKaydiYaz, isiOkut, stokuYenile, ok, sayimOk, hataliTmi, hataliAnahtari, iptalYeri,
  hataliAdayi, girenUyarisi, asimSor, startCall,
}: HataliKaydiGirdisi) {
  // Lot sorusu ve onu doğuran giriş: gerekçe ya da toplu girişten gelen hatalıda pencere kapalıdır, soru girilenle açılır.
  const [hataliLotSorusu, hataliLotSorusuYaz] = useState<{ lotlar: HataliLotSecimi['lotlar']; g: HataliGirdisi } | null>(null);
  // 4988: önceki operasyonda sayılmamış parça; nedeni yalnız sunucu sorunca istenir.
  const [sayilmayanSorusu, sayilmayanSorusuYaz] = useState<{ soru: HataliSayilmayanSorusu; g: HataliGirdisi; anahtar: string } | null>(null);
  // Toplu girişte hatalıdan önce yazılan sağlam: hatalı vazgeçilirse kaldığı söylenir.
  const topluSaglam = useRef(0);
  const ekrandakiIs = useRef('');
  ekrandakiIs.current = siraAnahtari(o);
  const hataliVazgec = () => {
    const saglam = topluSaglam.current;
    topluSaglam.current = 0;
    ayrilanOlcu.current = null;
    kusurluAyarla(null);
    ovYaz(null);
    hataliLotSorusuYaz(null);
    sayilmayanSorusuYaz(null);
    if (saglam > 0) say(`${sayi(saglam)} sağlam yazıldı, hatalı yazılmadı`, 'alert', 'hold', { islem: true });
  };
  // Hurda yalnız nedenle yazılır (116 a).
  const [hataliOlcu, hataliOlcuYaz] = useState<string | null>(null);
  const ayrilanOlcu = useRef<number | null>(null);
  // Panelde bulunan parça açık pencerenindir: pencere kapanınca ya da hatalı başka yoldan açılınca kalkar, sonraki kayda yapışmaz.
  const [kusurlu, kusurluYaz] = useState<AyrilanKusurlu | null>(null);
  const kusurluRef = useRef<AyrilanKusurlu | null>(null);
  const kusurluAyarla = (k: AyrilanKusurlu | null) => { kusurluRef.current = k; kusurluYaz(k); };
  const addScrap = () => { hataliAc(null); };
  const kusurluAyir = (k: KusurluParca) => { hataliAc(null, null, { ...k, not: k.not.slice(0, NOT_UZUNLUGU), is: o }); };
  const hataliAc = (olcu: string | null, id: number | null = null, k: AyrilanKusurlu | null = null) => {
    kusurluAyarla(k);
    topluSaglam.current = 0;
    hataliLotSorusuYaz(null);
    hataliOlcuYaz(olcu);
    ayrilanOlcu.current = id;
    if (!sayimOk('prod.run')) return;
    if (kisiKartiGerekir('scrap')) { kisiKartiIste('scrap', () => ovYaz('scrap')); return; }
    ovYaz('scrap');
  };
  olculeniAyirRef.current = hataliAc;
  // Gönderilmeyi bekleyen sayım varken CORE'un sayısı ekrandakinden geridedir; düşme o kayıtlardan sonra istenir.
  const sayilmisEngeli = (): string | null => (!yetkiVar('prod.fix') ? 'Sayım düzeltme yetkin yok'
    : depo.status().pending > 0 || !depo.status().online ? 'Bekleyen sayım gidince açılır' : null);
  const sayilmisParca = hataliTmi && !pv ? { iyi: o.good, engel: sayilmisEngeli() } : null;
  // Hatalı kaydı tekrar korumalıdır: cevabı kaybolan gönderim aynı kimlikle yinelenir, ikinci kol açılmaz. Ret metni TMI'nindir.
  const hataliEtiketi = useHataliEtiketi();
  const hataliGonder = (g: HataliGirdisi, gerekceli = false) => {
    const istek = hataliIstegi(o.pkg, g);
    // Lot cevabı aynı girişin devamıdır: gerekçesi alınmış adet yeniden sorulmaz, artırılan adet sorulur.
    const soruldu = gerekceli || (g.lotId !== undefined && hataliLotSorusu !== null && g.adet <= hataliLotSorusu.g.adet);
    if (istek === null || hataliGidiyor || (!soruldu && g.saglamdan !== true && asimSor({ tur: 'hatali', g }))) return;
    const bulunan = kusurluRef.current;
    if (bulunan !== null && siraAnahtari(bulunan.is) !== siraAnahtari(o)) { hataliVazgec(); bip('nok'); say('Ekrandaki iş değişti; hatalı yazılmadı', 'alert', 'hold', { islem: true }); return; }
    const engel = g.saglamdan === true ? sayilmisEngeli() : null;
    if (engel !== null) { bip('nok'); say(engel, 'alert', 'hold'); return; }
    const fazla = g.saglamdan === true ? null : girenUyarisi({ tur: 'hatali', g });
    hataliGidiyorYaz(true);
    // 4694: lot belli değilse sunucu adayları döner, pencere açık kalır ve sorar.
    const govde: HataliGovdesi = { ...istek.govde, ...(g.lotId === undefined ? { lotSorulur: true } : { refakatPartisiId: g.lotId }) };
    const paketId = o.pkg!.id, olcuId = ayrilanOlcu.current;
    const topluda = topluSaglam.current > 0;
    // Sunucu sonuç belgesini de değiştirir; bu cihazın bekleyen yazımı önce gider ki sayı eski belgeyle geri gelmesin.
    // Toplu girişin sağlamı da önce gider: sunucu hatalının payını o sayımla hesaplar.
    void (g.saglamdan === true ? sonucuBosalt(paketId) : topluda ? topluSaglamGitsin(paketId) : Promise.resolve()).then(() => tekrarKorumaliGonder((d) => api.post<HataliCevabi>(`/uretim-emirleri/${String(istek.emirId)}/hatali`, govde, {
      istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}),
    })))
      .then((c) => {
        ovYaz(null);
        hataliLotSorusuYaz(null);
        sayilmayanSorusuYaz(null);
        topluSaglam.current = 0;
        bip('call');
        hataliEkYaz((e) => ({ anahtar: hataliAnahtari, adet: (e.anahtar === hataliAnahtari ? e.adet : 0) + g.adet }));
        hataliSonrasiOku();
        const kapandi = parcaAyrildi(olcuId, g.saglamdan !== true);
        ayrilanOlcu.current = null;
        const kayit = bulunan === null ? null : (x: Is) => bulunan.kayit(x, g.adet);
        if (kusurluRef.current === bulunan) kusurluAyarla(null);
        if (g.saglamdan === true) { if (kapandi || kayit !== null) okununcaYaz(paketId, kayit); } else if (bulunan !== null && kayit !== null) isKaydiYaz(bulunan.is, kayit);
        isiOkut(paketId);
        const yer = c.kolAcildi ? ` · kol ${c.hedefEmir.emirNo}` : ' · adımlar emre eklendi';
        const etiket = hataliEtiketi(c);
        say(`${etiket.metin} · ${sayi(g.adet)} adet ${g.saglamdan === true ? 'iyi sayısından düştü, ' : ''}kaliteye ayrıldı${c.uyari ? ` · ${c.uyari}` : ''}${yer}${fazla === null ? '' : ` · ${fazla}`} · karar kalitede`, 'alert', 'hold',
          { action: { l: 'Kaliteyi çağır', fn: () => startCall(CAGRI_EKIPLERI.find((x) => x.k === 'kalite')!) }, islem: true, kisa: [`${sayi(g.adet)} adet kaliteye ayrıldı`, etiket.kisa, c.uyari, fazla].filter(Boolean).join(' · ') });
      }, (h: unknown) => {
        const lotlar = hataliLotSecimi(h);
        if (lotlar !== null && ekrandakiIs.current === siraAnahtari(o)) { hataliLotSorusuYaz({ lotlar, g }); ovYaz('scrap'); bip('call'); return; }
        const soru = hataliSayilmayanSorusu(h);
        if (soru !== null && ekrandakiIs.current === siraAnahtari(o)) { sayilmayanSorusuYaz({ soru, g, anahtar: siraAnahtari(o) }); ovYaz('sayilmayan'); bip('call'); return; }
        const kalan = topluSaglam.current > 0 ? `${sayi(topluSaglam.current)} sağlam yazıldı, hatalı yazılmadı · ` : '';
        topluSaglam.current = 0;
        if (h === SAGLAM_BEKLIYOR) { bip('nok'); say(SAGLAM_BEKLIYOR.message, 'alert', 'hold', { islem: true }); return; }
        bip('nok'); say(`${kalan}CORE kabul etmedi · ${hataIletisi(h, 'Hatalı kaydedilemedi.')}`, 'alert', 'stop');
      })
      .finally(() => { hataliGidiyorYaz(false); });
  };
  // Hatalı kaydı lotun numarasını, kartını ve kalan adedini sunucuda değiştirir; sayım kuyruğundan geçmediği için sepet ve kartlar burada
  // yeniden okunur (4751).
  const hataliSonrasiOku = () => { vardiyaSayilari.oku(); stokuYenile(); void kartlariOku.current(); };
  const hataliGeriAl = () => {
    const k = hataliAdayi?.kayit;
    if (iptalYeri === null || !k || hataliGidiyor || !ok('prod.fix')) return;
    const paketId = o.pkg!.id;
    hataliGidiyorYaz(true);
    void tekrarKorumaliGonder((d) => api.post<HataliIptalCevabi>(`/uretim-emirleri/${String(iptalYeri.emirId)}/hatali-kayitlari/${String(k.id)}/iptal`, undefined, {
      istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}),
    }))
      .then((c) => {
        hataliEkYaz((e) => ({ anahtar: hataliAnahtari, adet: (e.anahtar === hataliAnahtari ? e.adet : 0) - k.adet }));
        hataliSonrasiOku();
        isiOkut(paketId);
        const lot = c.karantinaLotu ? ` · lot ${c.karantinaLotu.lotNo} iptal` : '';
        say(`Hatalı −1 · ${sayi(k.adet)} adet geri alındı · sayılmadı durumunda, sağlamsa İyi +1 ile sayın · ${k.hurdaNedeni.ad}${lot}`, 'minus', 'idle', { islem: true });
      }, (h: unknown) => { bip('nok'); say(`CORE kabul etmedi · ${hataIletisi(h, 'Hatalı kaydı geri alınamadı.')}`, 'alert', 'stop'); })
      .finally(() => { hataliGidiyorYaz(false); });
  };
  return {
    hataliLotSorusu, sayilmayanSorusu, topluSaglam, hataliVazgec, hataliOlcu, hataliOlcuYaz, ayrilanOlcu, addScrap, hataliAc, kusurlu, kusurluRef, kusurluAyarla, kusurluAyir, sayilmisParca,
    hataliGonder, hataliGeriAl,
  };
}
