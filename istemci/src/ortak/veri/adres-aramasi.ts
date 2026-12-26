import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

// Listenin arama metni adreste durur: Geri, yenileme ve paylaşılan bağlantı aramayı geri getirir. `useState('')` yerine geçer.
// Aynı sayfada iki arama varsa her biri kendi `ad`ını verir. Seçici penceredeki arama kapanınca boşalmalıdır, burayı kullanmaz.
// Yazılan metin yerelde tutulur, adres arkadan gelir: yönlendirici geç çizse de tuş kaybolmaz. Ekranın kendi adres değişikliği
// (kayıt açmak) aramayı düşürürse geri yazılır; dolu ve başka bir değerle gelen adres (bağlantı, Geri) aramayı değiştirir.
export function useAdresAramasi(ad = 'ara'): [string, (metin: string) => void] {
  const { pathname, search, hash, state } = useLocation() as { pathname: string; search: string; hash: string; state: unknown };
  const yer = useRef(pathname);
  const git = useNavigate();
  const adreste = new URLSearchParams(search).get(ad) ?? '';
  const [metin, metinYaz] = useState(adreste);
  const [gorulen, gorulenYaz] = useState(adreste);
  const yazilan = useRef(new Set<string>());
  if (adreste !== gorulen) {
    gorulenYaz(adreste);
    if (adreste !== '' && !yazilan.current.has(adreste)) metinYaz(adreste);
  }
  useEffect(() => {
    if (adreste === metin) { yazilan.current.clear(); return; }
    // Kapanmayan (kalıcı) ekran başka sayfanın adresine yazmaz.
    if (pathname !== yer.current) return;
    yazilan.current.add(metin);
    const p = new URLSearchParams(search);
    if (metin === '') p.delete(ad); else p.set(ad, metin);
    void git({ search: p.toString(), hash }, { replace: true, state });
  }, [ad, adreste, git, hash, metin, pathname, search, state]);
  return [metin, useCallback((m: string) => { metinYaz(m); }, [])];
}

// Aramayı öteki süzgeçlerle tek nesnede tutan liste için: yalnız `ara` adreste durur, ötekiler ekranda kalır.
export function useAramaliSuzgec<T extends { ara: string }>(ilk: T): [T, (suzgec: T) => void] {
  const [ara, araYaz] = useAdresAramasi();
  const [kalan, kalanYaz] = useState(ilk);
  const suzgec = useMemo(() => ({ ...kalan, ara }), [kalan, ara]);
  return [suzgec, useCallback((s: T) => { kalanYaz(s); araYaz(s.ara); }, [araYaz])];
}
