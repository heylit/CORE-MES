import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { smartesUretimi } from '../../../../../../arkon/web/src/data/biten-is.ts';
import { tmiBekletme } from '../../../../../../arkon/web/src/data/bekleyen-emir.ts';
import { siraAnahtari } from '../../../../../../arkon/web/src/data/is-gecisi.ts';
import { isTuru } from '../hazirlik/index.tsx';
import type { Say } from './operator-ortak.ts';
import type { GorevEylemi, Is } from './tipler.ts';

// İş kartının düğmesi. Başlat yalnız başlamamış ve buradan başlatılabilen iştedir; engeli önceden bilinen iş nedenini yazar.
export type KartDugmesi = { tur: 'baslat'; engel: string | null } | { tur: 'ac'; not: string | null };
export function kartDugmesi(is: Is, k: { uretir: boolean; istasyonTuru: string; ekranda: boolean; bekletmeKilitler: (neden: string) => boolean }): KartDugmesi | null {
  if (is.empty || is.state === 'done') return null;
  const ac = (not: string | null = null): KartDugmesi | null => (k.ekranda ? null : { tur: 'ac', not });
  if (!k.uretir || (is.state !== 'queued' && is.state !== 'setup')) return ac();
  const elle = (t: string) => t === 'depo' || t === 'kalite';
  if (elle(k.istasyonTuru) || elle(isTuru(is.pkg))) return ac();
  if (smartesUretimi(is)) return ac('SmartES’te başlatılır');
  const neden = tmiBekletme(is.pkg);
  return { tur: 'baslat', engel: neden !== null && k.bekletmeKilitler(neden) ? `Emir beklemede · ${neden}` : null };
}

export const BILGI_BEKLEME_MS = 8000;
const VAZGEC_BEKLEME_MS = 400;

export interface ListeBaslatma {
  is: string; no: string;
  // Son adımda durdurulacak işler ve başlatmadan vazgeçilince ekrana dönecek çalışan iş (anahtarlarıyla).
  durdur: readonly string[]; onceki: string | null;
}
// kaldi: kişi eksiği tamamlamak için işte kaldı; büyük tuşla başlatınca durdurma seçimi geçerlidir.
interface Suren extends ListeBaslatma { asama: 'geliyor' | 'okunuyor' | 'soruluyor' | 'kaldi' }

// Listeden başlatma: seçilen iş ekrana gelir, bilgisi okununca büyük tuşun yoluna girer. Sorular bitene kadar çalışan iş durmaz;
// durdurma, başlatmanın yazıldığı adımdadır. Yalnız seçilen iş başlar: ekrana başka iş gelirse hiçbiri başlamaz.
export function useListedenBaslat({ o, isler, okundu, pencereAcik, soruluyor, actRef, ekranaAl, bilgisiz, say }: {
  o: Is; isler: readonly Is[];
  // Ekrandaki işin talimat, bekletme, hazırlık ve makine bilgisi geldi ya da okunamadı.
  okundu: boolean; pencereAcik: boolean; soruluyor: () => boolean;
  actRef: MutableRefObject<(a: GorevEylemi) => void>; ekranaAl: (sira: number) => void; bilgisiz: () => void; say: Say;
}) {
  const [suren, surenYaz] = useState<Suren | null>(null);
  const [sureDoldu, sureDolduYaz] = useState(false);
  const ekranda = siraAnahtari(o);
  const birak = (s: Suren) => {
    surenYaz(null);
    const donulecek = isler.findIndex((x) => siraAnahtari(x) === s.onceki && x.state === 'running');
    if (donulecek < 0) return;
    ekranaAl(donulecek);
    say(`${s.no} başlamadı · ${isler[donulecek]!.no} çalışıyor`, 'alert', 'hold');
  };
  // Başlatmanın yazıldığı an ile yeni çizim arasına düşen yoklama vazgeçme sayılmaz.
  const yazilan = useRef<Suren | null>(null);
  const birakRef = useRef(birak);
  birakRef.current = birak;
  const soruluyorRef = useRef(soruluyor);
  soruluyorRef.current = soruluyor;
  useEffect(() => {
    if (suren === null) return;
    if (ekranda !== suren.is) { surenYaz(null); if (suren.asama !== 'kaldi') say(`${suren.no} ekrandan kalktı; başlatılmadı`, 'alert', 'hold'); return; }
    // İlk çizimde okunan bilgi hâlâ önceki işindir; okumalar bu çizimin ardından sıfırlanır.
    if (suren.asama === 'geliyor') { surenYaz({ ...suren, asama: 'okunuyor' }); return; }
    if (suren.asama === 'okunuyor' && (okundu || sureDoldu)) { surenYaz({ ...suren, asama: 'soruluyor' }); bilgisiz(); actRef.current('start'); }
  }, [suren, ekranda, okundu, sureDoldu]);
  const okunuyor = suren !== null && (suren.asama === 'geliyor' || suren.asama === 'okunuyor');
  useEffect(() => {
    sureDolduYaz(false);
    if (!okunuyor) return undefined;
    const t = setTimeout(() => { sureDolduYaz(true); }, BILGI_BEKLEME_MS);
    return () => { clearTimeout(t); };
  }, [okunuyor, suren?.is]);
  // Açık soru ve süren sorgu kalmadığı hâlde iş başlamadıysa kişi vazgeçmiş ya da bir engel söylenmiştir.
  const bosta = suren !== null && suren.asama === 'soruluyor' && !pencereAcik;
  useEffect(() => {
    if (!bosta) return undefined;
    const t = setInterval(() => { if (!soruluyorRef.current() && yazilan.current !== suren) birakRef.current(suren); }, VAZGEC_BEKLEME_MS);
    return () => { clearInterval(t); };
  }, [bosta, suren]);
  return {
    suren: suren === null || suren.asama === 'kaldi' ? null : { is: suren.is, no: suren.no },
    okunuyor,
    basla: (b: ListeBaslatma) => { surenYaz({ ...b, asama: 'geliyor' }); },
    kal: () => { surenYaz((s) => (s === null ? null : { ...s, asama: 'kaldi' })); },
    // Başlatma yazılırken çağrılır: durdurulacak işlerden hâlâ çalışanlar.
    yazildi: (is: string): Is[] => {
      if (suren === null || suren.is !== is) return [];
      yazilan.current = suren;
      surenYaz(null);
      return isler.filter((x) => suren.durdur.includes(siraAnahtari(x)) && x.state === 'running');
    },
  };
}
