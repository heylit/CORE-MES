import { useRef, useState, type MutableRefObject } from 'react';
import type { BitisEksigi } from '../../../../../../arkon/web/src/data/bitis-eksigi.ts';
import { isinKartAlani } from '../../../../../../arkon/web/src/data/refakat-karti.ts';
import { siraAnahtari } from '../../../../../../arkon/web/src/data/is-gecisi.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../../../ortak/veri/istek-kimligi.ts';
import type { ArkonDeposu } from '../veri/depo.ts';
import { bip } from '../cekirdek/ses.ts';
import { tmiIsEmriId } from './kurallar.ts';
import type { Is } from './tipler.ts';
import type { CanliEkran, Pencereler, Say, Yaz } from './operator-ortak.ts';

// CORE bu sürede cevap vermezse bitirme bugünkü yoldan sürer; uyarıyı bitişten sonra CORE verir.
const SORU_SURESI_MS = 4000;
// Kısa beklemede yazı çıkıp kaybolmasın.
const BEKLEME_YAZISI_MS = 400;

interface EksikSayimGirdisi {
  depo: ArkonDeposu;
  pv: boolean;
  o: Is;
  live: MutableRefObject<CanliEkran>;
  autoRef: MutableRefObject<{ state: boolean; cnt: boolean }>;
  islerYaz: (f: (l: Is[]) => Is[]) => void;
  ovYaz: Yaz<Pencereler | null>;
  say: Say;
  // Eksik yoksa ya da sorulamadıysa bitirmenin hedef denetimi.
  surdur: () => void;
  bitirildi: () => void;
  // Ayar Durdur ve adet eklense de hedefe varılmıyor: soru bitirmeyi açmaz.
  durdurur: (adet: number) => boolean;
  kayit: () => Record<string, unknown>;
  mcs: () => readonly string[] | null | undefined;
}
// Kimlikler soruyla doğar: cevabı gelmeyen "Evet" yeniden basılınca aynı kayıtlardır, CORE ikinci kez yazmaz.
export interface EksikSayim { anahtar: string; eksik: BitisEksigi; kimlik: { sayim: string; bitis: string }; hata: string | null; gidiyor: boolean }
const soruKur = (anahtar: string, eksik: BitisEksigi, hata: string | null = null): EksikSayim =>
  ({ anahtar, eksik, kimlik: { sayim: yeniIstekKimligi(), bitis: yeniIstekKimligi() }, hata, gidiyor: false });

// 5479: sonraki operasyon bu operasyonda sayılandan çok parça aldıysa bitirmeden önce sorulur; "Evet" eksik adedi sayıp bitirir.
export function useEksikSayim(g: EksikSayimGirdisi) {
  const son = useRef(g);
  son.current = g;
  const [eksikSayim, eksikSayimYaz] = useState<EksikSayim | null>(null);
  const soruluyor = useRef(false);
  const ekranda = (anahtar: string): boolean => { const x = son.current.live.current.o; return !!x && siraAnahtari(x) === anahtar && x.state !== 'done'; };

  // true: bitirmeyi soru üstlendi.
  const eksikSayimiSor = (): boolean => {
    const { depo, pv, o } = g;
    if (soruluyor.current) return true;
    if (pv || !o.pkg || tmiIsEmriId(o.pkg) === null || depo.status().mode !== 'server') return false;
    const anahtar = siraAnahtari(o), paket = o.pkg.id;
    soruluyor.current = true;
    const oku = async (): Promise<BitisEksigi | null> => {
      // Bekleyen ya da yolda olan sayım CORE'da görünmez; sayılmış parça eksik diye sorulurdu. Yoldaki kayıt bekleyen sayısına girmez.
      while (soruluyor.current && (await depo.Log.bekleyenler()).some((k) => k.durum === 'gonderiliyor')) await new Promise((r) => { setTimeout(r, 50); });
      if (depo.status().pending > 0) await depo.Server.flush();
      return depo.status().pending > 0 ? null : (await depo.Server.bitisEksigi(paket)).eksik;
    };
    let sure: ReturnType<typeof setTimeout> | undefined;
    const yazi = setTimeout(() => { if (ekranda(anahtar)) son.current.say('Sonraki operasyonun aldığı adede bakılıyor', 'clock', 'idle'); }, BEKLEME_YAZISI_MS);
    void Promise.race([oku(), new Promise<null>((coz) => { sure = setTimeout(() => { coz(null); }, SORU_SURESI_MS); })]).catch(() => null).then((eksik) => {
      clearTimeout(sure);
      clearTimeout(yazi);
      soruluyor.current = false;
      if (!ekranda(anahtar)) return;
      if (eksik === null || son.current.durdurur(eksik.adet)) { son.current.surdur(); return; }
      eksikSayimYaz(soruKur(anahtar, eksik));
      son.current.ovYaz('eksiksayim');
    });
    return true;
  };

  const sayarakBitir = (): void => {
    const soru = eksikSayim;
    if (soru === null || soru.gidiyor || !ekranda(soru.anahtar)) return;
    const { o } = g, { adet } = soru.eksik, at = Date.now(), ortak = { at, ...g.kayit() };
    eksikSayimYaz({ ...soru, gidiyor: true, hata: null });
    void g.depo.Server.sayarakBitir({
      sayim: { cid: soru.kimlik.sayim, kind: 'good', delta: adet, cycleMs: null, toplu: true, ...ortak, state: o.state, ...isinKartAlani(o) },
      bitis: { cid: soru.kimlik.bitis, ...ortak, mcs: g.mcs(), state: 'done', reason: null, planned: null },
      adet,
    }).then((c) => {
      if (c.sonuc === 'yazildi') {
        eksikSayimYaz(null);
        const x = son.current.live.current.o;
        if (!x || !ekranda(soru.anahtar)) return;
        // CORE iki kaydı da yazdı: ekranın değişmesi yeni kayıt doğurmaz. Yankısı önce geldiyse adet yeniden eklenmez.
        const iyi = Math.max(x.good, o.good + adet);
        if (iyi !== x.good) son.current.autoRef.current.cnt = true;
        son.current.autoRef.current.state = true;
        son.current.islerYaz((l) => l.map((y) => (siraAnahtari(y) === soru.anahtar ? { ...y, good: iyi } : y)));
        son.current.bitirildi();
        if (c.uyari) son.current.say(c.uyari, 'alert', 'hold');
        return;
      }
      if (c.eksik === null) { eksikSayimYaz(null); son.current.ovYaz(null); son.current.say('Eksik parça bu arada sayıldı · işi yeniden bitirin', 'check', 'run'); return; }
      eksikSayimYaz(soruKur(soru.anahtar, c.eksik, 'Sayılar bu arada değişti, eksik adet yenilendi. Hiçbir şey yazılmadı.'));
    }, (h: unknown) => {
      bip('nok');
      eksikSayimYaz({ ...soru, gidiyor: false, hata: hataIletisi(h, 'CORE’a ulaşılamadı; yeniden deneyin.') });
    });
  };
  const eksikSayimiKapat = (): void => { if (eksikSayim?.gidiyor === true) return; eksikSayimYaz(null); g.ovYaz(null); };
  return { eksikSayim, eksikSayimiSor, eksikSayimiKapat, sayarakBitir };
}
