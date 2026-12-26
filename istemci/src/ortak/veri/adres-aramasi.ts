import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { UNSAFE_NavigationContext, useLocation, useNavigate, type Location } from 'react-router-dom';

// Listenin arama metni adreste durur: Geri, yenileme ve paylaşılan bağlantı aramayı geri getirir. `useState('')` yerine geçer.
// Aynı sayfada iki arama varsa her biri kendi `ad`ını verir. Seçici penceredeki arama kapanınca boşalmalıdır, burayı kullanmaz.
// Yazılan metin yerelde tutulur, adres arkadan gelir: yönlendirici geç çizse de tuş kaybolmaz. Ekranın kendi adres değişikliği
// (kayıt açmak) aramayı düşürürse geri yazılır; dolu ve başka bir değerle gelen adres (bağlantı, Geri) aramayı değiştirir.
// Yazarken çizilen değil gerçek adres esas alınır: aynı tıklama aramayı da adresi de değiştirirse (sekme, süzgeç, bağlantı)
// çizim eski adresi gösterirken yazmak o geçişi geri alırdı.
export function useAdresAramasi(ad = 'ara'): [string, (metin: string) => void] {
  const { pathname, search } = useLocation();
  const { navigator } = useContext(UNSAFE_NavigationContext);
  const [yer] = useState(pathname);
  const git = useNavigate();
  const adreste = new URLSearchParams(search).get(ad) ?? '';
  const [metin, metinYaz] = useState(adreste);
  const [gorulen, gorulenYaz] = useState(adreste);
  const yazilan = useRef(new Set<string>());
  // Kapanmayan (kalıcı) ekran başka sayfanın adresini ne okur ne yazar.
  if (pathname === yer && adreste !== gorulen) {
    gorulenYaz(adreste);
    if (adreste !== '' && !yazilan.current.has(adreste)) metinYaz(adreste);
  }
  useEffect(() => {
    if (adreste === metin) { yazilan.current.clear(); return; }
    const { location: simdi } = navigator as unknown as { location: Location<unknown> };
    if (pathname !== yer || simdi.pathname !== yer) return;
    yazilan.current.add(metin);
    const p = new URLSearchParams(simdi.search);
    if ((p.get(ad) ?? '') === metin) return;
    if (metin === '') p.delete(ad); else p.set(ad, metin);
    void git({ search: p.toString(), hash: simdi.hash }, { replace: true, state: simdi.state });
  }, [ad, adreste, git, metin, navigator, pathname, search, yer]);
  return [metin, useCallback((m: string) => { metinYaz(m); }, [])];
}

// Aramayı öteki süzgeçlerle tek nesnede tutan liste için: yalnız `ara` adreste durur, ötekiler ekranda kalır.
export function useAramaliSuzgec<T extends { ara: string }>(ilk: T): [T, (suzgec: T) => void] {
  const [ara, araYaz] = useAdresAramasi();
  const [kalan, kalanYaz] = useState(ilk);
  const suzgec = useMemo(() => ({ ...kalan, ara }), [kalan, ara]);
  return [suzgec, useCallback((s: T) => { kalanYaz(s); araYaz(s.ara); }, [araYaz])];
}
