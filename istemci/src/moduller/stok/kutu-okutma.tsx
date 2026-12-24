import { useEffect, useRef, useState, type ReactNode } from 'react';
import { kodTuru, okutmaDuzelt } from '#paylasilan/kod-sozlugu.ts';
import type { OkutCozCevabi } from '#paylasilan/sozlesme/stok.ts';
import { TUS_ARASI_MS, useMiktardaOkutma, type OkutmaTonu } from '../../ortak/arayuz/index.ts';
import { AgHatasi, api } from '../../ortak/veri/api.ts';
import type { useKontrol } from './kontrol.tsx';
import { kutuKomutu, kutuyaGirmez, yerKarari } from './kutu-okutma-kurallar.ts';
import { hataMetni } from './ortak.tsx';

type Kontrol = Pick<ReturnType<typeof useKontrol>, 'satirlar' | 'acikNo' | 'onayla' | 'kapat'>;
export const kodCoz = (kod: string): Promise<OkutCozCevabi> => api.get<OkutCozCevabi>(`/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(kod)}`);

const SERIT_SURESI = 5_000;
export interface Serit { ton: OkutmaTonu; metin: string }
// Okutmanın sonucu kutu açıkken kutunun içindeki şeritte yazar. Kişi satıra dokununca ya da okuyup geçecek kadar durunca kalkar.
export function useSerit(): { serit: ReactNode; soyle: (s: Serit | null) => void } {
  const [s, soyle] = useState<Serit | null>(null);
  useEffect(() => {
    if (s === null) return undefined;
    // Kaydedilmediğini söyleyen satır kendiliğinden kalkmaz: eli dolu kişi ekrana geç bakar. Sonraki okutma ya da dokunuş kaldırır.
    if (s.ton === 'hata') {
      const kaldir = (): void => soyle(null);
      document.addEventListener('pointerdown', kaldir, { once: true, capture: true });
      return () => document.removeEventListener('pointerdown', kaldir, { capture: true });
    }
    const t = setTimeout(() => soyle(null), SERIT_SURESI);
    return () => clearTimeout(t);
  }, [s]);
  return { soyle, serit: s === null ? null : <p className="tc-stok-bilgi tc-stok-onay-serit" data-ton={s.ton} role={s.ton === 'tamam' ? 'status' : 'alert'}>{s.metin}</p> };
}

// Açık kutuda okutulan kod: yer etiketi ve EVET onaylar, VAZGEÇ kapatır, malzeme `ekle` ile listeye girer. Sonucun tonu okuyucunun sesidir.
export function useKutuOkutmasi({ kontrol, istasyonId, ekle, soyle }: {
  kontrol: Kontrol; istasyonId: number | null; ekle: (c: OkutCozCevabi) => Serit; soyle: (s: Serit | null) => void;
}): (kod: string) => Promise<OkutmaTonu> {
  const son = useRef({ kontrol, istasyonId, ekle });
  son.current = { kontrol, istasyonId, ekle };
  const bildir = (s: Serit): OkutmaTonu => { soyle(s); return s.ton; };
  const onayla = async (anahtarlar?: ReadonlySet<string>): Promise<OkutmaTonu> => {
    soyle(null);
    const sonuc = await son.current.kontrol.onayla(anahtarlar);
    switch (sonuc) {
      case 'yazildi': return 'tamam';
      // Neden satırda yazar.
      case 'kaldi': return 'hata';
      case 'engelli': return bildir({ ton: 'uyari', metin: 'Kaydedilmedi: önce satırı tamamla.' });
      case 'degisti': return bildir({ ton: 'uyari', metin: 'Kaydedilmedi: kayıt değişti. Yeni hâline bak, yeniden onayla.' });
      case 'yok': return bildir({ ton: 'hata', metin: 'Kaydedilmedi: artık listede değil.' });
      case 'suruyor': return bildir({ ton: 'uyari', metin: 'Kaydediliyor; bitince yeniden okut.' });
    }
  };
  return async (kod) => {
    const no = son.current.kontrol.acikNo();
    const t = kodTuru(kod);
    if (t.tur === 'komut') {
      const k = kutuKomutu(t.komut, son.current.kontrol.satirlar(), son.current.istasyonId);
      if (k === 'onayla') return onayla();
      if (k === 'kapat') { son.current.kontrol.kapat(); return 'uyari'; }
      return bildir({ ton: 'hata', metin: k.ileti });
    }
    try {
      const c = await kodCoz(kod);
      // Kod okunurken kutu kapandı ya da yerine başkası açıldıysa okutma onun değildir.
      if (son.current.kontrol.acikNo() !== no) return 'uyari';
      if (c.tur === 'yer') {
        const y = yerKarari(c.yer, son.current.kontrol.satirlar());
        return await (y.tur === 'onayla' ? onayla(y.anahtarlar) : bildir({ ton: 'hata', metin: y.ileti }));
      }
      return bildir(c.tur === 'malzeme' || c.tur === 'teslim' ? son.current.ekle(c) : { ton: 'hata', metin: kutuyaGirmez(c) });
    } catch (h) {
      return bildir({ ton: 'hata', metin: h instanceof AgHatasi ? 'Bağlantı yok: okutma işlenmedi, kaydedilmedi.' : `Okutma işlenmedi. ${hataMetni(h)}` });
    }
  };
}

export type SiraKarari = 'isle' | 'sus' | 'kapandi' | 'kisi-degisti';
const AYNI_ETIKET_SURESI = 5_000;
// Okutmalar sırayla işlenir, hızlı okutulan kaybolmaz. Kutu açıkken okutulan, sırası gelince o kutu yoksa başka işe yazılmaz: kaydedilerek
// kapandıysa malzeme yeni iş sayılır, onay etiketi (çift tetik) sessizce düşer; vazgeçilerek kapandıysa işlenmez. Kamera onay etiketini
// kutu kapandıktan sonra yeniden okur; kısa süre içindeki tekrarı da sessizdir.
export function useOkutmaSirasi({ acikNo, yazilarakKapandi, kim }: { acikNo: () => number | null; yazilarakKapandi: (no: number) => boolean; kim: string }) {
  const son = useRef({ acikNo, yazilarakKapandi, kim });
  son.current = { acikNo, yazilarakKapandi, kim };
  const sira = useRef<Promise<unknown>>(Promise.resolve());
  const onay = useRef<{ kod: string; an: number } | null>(null);
  return <T,>(kod: string, isle: (k: SiraKarari) => Promise<T>): Promise<T> => {
    const no = son.current.acikNo(), kisi = son.current.kim;
    const tur = kodTuru(kod).tur;
    const onayKodu = tur === 'konum' || tur === 'komut';
    const karar = (): SiraKarari => {
      if (son.current.kim !== kisi) return 'kisi-degisti';
      const simdi = son.current.acikNo();
      if (onayKodu && simdi === null && onay.current?.kod === kod && Date.now() - onay.current.an < AYNI_ETIKET_SURESI) return 'sus';
      if (no === null || simdi === no) return 'isle';
      if (!son.current.yazilarakKapandi(no)) return 'kapandi';
      return onayKodu ? 'sus' : 'isle';
    };
    const is = sira.current.then(async () => {
      const k = karar();
      const onceki = son.current.acikNo();
      const c = await isle(k);
      if (onayKodu && k === 'isle' && onceki !== null) onay.current = { kod, an: Date.now() };
      return c;
    });
    sira.current = is.catch(() => undefined);
    return is;
  };
}

// Okut panelinin okuyucusu önünde pencere açılınca susar; onay kutusu açıkken el okuyucuyu bu dinler. Sayı ve neden alanına düşen etiket de
// buraya gelir. Odaktaki düğme okutmanın Enter'ıyla basılmasın diye tuşlar yakalama aşamasında alınır.
export function useKutudaElOkuyucu(acik: boolean, okundu: (kod: string) => void): void {
  const son = useRef({ acik, okundu });
  son.current = { acik, okundu };
  useMiktardaOkutma((kod) => { if (!son.current.acik) return false; son.current.okundu(kod); return true; });
  useEffect(() => {
    if (!acik) return undefined;
    let metin = '', an = -Infinity;
    const tus = (o: KeyboardEvent): void => {
      if (o.defaultPrevented || o.ctrlKey || o.altKey || o.metaKey || (o.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(o.target.tagName))) return;
      if (['Shift', 'CapsLock', 'AltGraph'].includes(o.key)) return;
      const hizli = o.timeStamp - an <= TUS_ARASI_MS;
      an = o.timeStamp;
      if (o.key === 'Enter') {
        const kod = metin.trim();
        metin = '';
        if (!hizli || kod.length < 3) return;
        o.preventDefault();
        o.stopPropagation();
        son.current.okundu(okutmaDuzelt(kod));
        return;
      }
      if (o.key.length !== 1) { metin = ''; return; }
      metin = hizli ? metin + o.key : o.key;
    };
    window.addEventListener('keydown', tus, true);
    return () => window.removeEventListener('keydown', tus, true);
  }, [acik]);
}
