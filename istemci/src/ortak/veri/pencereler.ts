import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { anahtarlar } from './anahtarlar.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';

// CORE MES aynı tarayıcıda birden çok pencerede açıktır (başlangıç penceresi, programın kendisi, öteki sekmeler). Oturum hepsinde
// birdir; birinde çıkan ya da giren kişiyi ötekiler buradan duyar.
const KANAL = 'tmi-oturum';
type Ileti = { tur: 'cikis' } | { tur: 'giris'; kisi: number };
const kanalAc = (): BroadcastChannel | null => (typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(KANAL));

// Oturum sorgusu yazıldıktan sonra çağrılır: duyuru bu pencereye de gelir, kendi yazdığını görüp geçer.
function duyur(ileti: Ileti): void {
  const kanal = kanalAc();
  kanal?.postMessage(ileti);
  kanal?.close();
}
export const cikisDuyur = (): void => { duyur({ tur: 'cikis' }); };
export const girisDuyur = (kisi: number): void => { duyur({ tur: 'giris', kisi }); };

// Oturum sıfırlanıp sunucudan yeniden okunur: cevap gelene kadar öncekinin ekranı da masaüstü penceresi de durmaz.
export function useOturumDuyurulari(baskasiGirdi?: () => void): void {
  const istemci = useQueryClient();
  const baskasiRef = useRef(baskasiGirdi);
  baskasiRef.current = baskasiGirdi;
  useEffect(() => {
    const kanal = kanalAc();
    if (kanal === null) return undefined;
    kanal.onmessage = (o: MessageEvent<Ileti>) => {
      const mevcut = istemci.getQueryData<Kullanici | null>(anahtarlar.oturum);
      if (o.data.tur === 'cikis' ? mevcut === null : mevcut?.id === o.data.kisi) return;
      if (o.data.tur === 'giris' && mevcut) baskasiRef.current?.();
      void istemci.resetQueries({ queryKey: anahtarlar.oturum, exact: true });
      istemci.removeQueries({ predicate: (s) => s.queryKey[0] !== anahtarlar.oturum[0] });
    };
    return () => { kanal.close(); };
  }, [istemci]);
}
