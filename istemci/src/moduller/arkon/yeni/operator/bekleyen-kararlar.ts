import { useEffect, useState, type MutableRefObject } from 'react';
import type { ArkonDeposu } from '../veri/depo.ts';
import { KUYRUK_BITTI_OLAYI, sayimGeriAlma, type SayimGeriAlma } from '../../../../../../arkon/web/src/data/biten-is.ts';
import { ILETI_GITMEDI } from '../../../../../../arkon/web/src/data/gonderim-hatasi.ts';
import { kesinlesmeOzeti, useBekleyenIslemler, type Bekleyen, type CozumYolu } from './BekleyenIslemler.tsx';
import type { Say } from './operator-ortak.ts';

interface BekleyenKararlarGirdisi {
  depo: ArkonDeposu;
  say: Say;
  sayRef: MutableRefObject<Say>;
  sayimiEkranaUygula: (g: SayimGeriAlma) => void;
}

// Bağlantı yokken biriken kayıtlar: kesinleşme özeti, karar bekleyenin çözümü ve gitmeyen ileti.
export function useBekleyenKararlar({
  depo, say, sayRef, sayimiEkranaUygula,
}: BekleyenKararlarGirdisi) {
  // Bağlantı yokken bekleyen işlemler (3158 a): sayaç üstünde çip, pencerede liste; kuyruk boşalınca tek özet bildirimi.
  const bekleyen = useBekleyenIslemler();
  const [bkAcik, bkAcikYaz] = useState(false);
  useEffect(() => {
    const f = (e: Event) => {
      const d = (e as CustomEvent<{ kesin?: number; karar?: number }>).detail;
      const ozet = { kesin: d?.kesin ?? 0, karar: d?.karar ?? 0 };
      const m = kesinlesmeOzeti(ozet);
      if (m === null) return;
      if (ozet.karar > 0) sayRef.current(m, 'alert', 'stop', { action: { l: 'Aç', fn: () => bkAcikYaz(true) } });
      else sayRef.current(m, 'check', 'run');
    };
    window.addEventListener(KUYRUK_BITTI_OLAYI, f);
    return () => window.removeEventListener(KUYRUK_BITTI_OLAYI, f);
  }, []);
  const bekleyenCoz = async (k: Bekleyen, y: CozumYolu, adet?: number): Promise<void> => {
    if (k.durum === 'reddedildi') {
      if (y === 'yeniden' && !(await bekleyen.reddedileniDene(k))) say('Şimdi denenemedi; bağlantı gelince yeniden deneyin.', 'alert', 'hold');
      return;
    }
    const tamam = await depo.Log.kararCoz(k.anahtar, y);
    if (!tamam && y === 'yeniden') say('Şimdi denenemedi; bağlantı gelince yeniden deneyin.', 'alert', 'hold');
    if (tamam && y === 'duzelt' && adet !== undefined && adet > 0) {
      // Düzeltilmiş adet yeni sayım kaydıdır: eski kaydın yeri, işi ve kartı korunur, kimliği ve zamanı yenidir.
      const g = sayimGeriAlma({ kind: 'counts', row: k.satir });
      if (g) {
        const fark = (g.fark < 0 ? 1 : -1) * adet;
        const { cid: _cid, at: _at, userId: _kisi, userName: _ad, ...yer } = k.satir;
        sayimiEkranaUygula({ ...g, fark });
        void depo.Log.add('counts', { ...yer, delta: fark, cycleMs: null });
      }
    }
    bekleyen.yenile();
  };
  useEffect(() => {
    const f = (e: Event) => sayRef.current(`${ILETI_GITMEDI} · ${(e as CustomEvent<{ msg?: string }>).detail?.msg || ''}`, 'alert', 'hold');
    window.addEventListener('arkon-ileti-gitmedi', f);
    return () => window.removeEventListener('arkon-ileti-gitmedi', f);
  }, []);
  return {
    bekleyen, bkAcik, bkAcikYaz, bekleyenCoz,
  };
}
