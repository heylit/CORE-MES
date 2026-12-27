import { useEffect, useRef, useState } from 'react';
import { useCihazTercihi } from '../veri/cihaz-tercihi.ts';
import { sesAdi } from './ses-adi.ts';

// Balondaki cümlenin sesi. Dosyalar paketin içindedir (sesler/, üreten: ses-uret.ts); dosya yoksa ya da çalınamazsa gösterim yazıyla sürer.
const DOSYALAR = import.meta.glob<string>('./sesler/*.mp3', { eager: true, query: '?url', import: 'default' });
export const sesDosyalari: readonly string[] = Object.keys(DOSYALAR).map((d) => d.replace(/^.*\/|\.mp3$/g, ''));
export const sesAdresi = (metin: string): string | null => DOSYALAR[`./sesler/${sesAdi(metin)}.mp3`] ?? null;

// Bu kadar süre ilerlemeyen ses (ağ kesildi, başka uygulama sesi aldı) beklenmez.
const TAKILMA_MS = 3000;

export interface Seslendirici {
  // Açılınca balondaki cümleyi baştan okur, kapanınca susar.
  acikYap: (acik: boolean) => void;
  // null: okunacak cümle yok.
  cumle: (metin: string | null) => void;
  akis: (oynuyor: boolean, hiz: number) => void;
  // Adım, cümle bitmeden geçmesin diye sorulur.
  okuyor: () => boolean;
  birak: () => void;
}

// engellendi: tarayıcı, kişi dokunmadan ses çalmaya izin vermedi.
export function seslendiriciKur(engellendi: () => void, adres: (metin: string) => string | null = sesAdresi): Seslendirici {
  let ses: HTMLAudioElement | null = null, blob: string | null = null;
  let acik = false, oynuyor = true, hiz = 1, metin: string | null = null;
  let sira = 0, surer = false, konum = 0, kipirti = 0;

  const sus = () => {
    sira += 1;
    surer = false;
    ses?.pause();
    if (blob !== null) URL.revokeObjectURL(blob);
    blob = null;
  };
  const cal = (benim: number) => {
    if (ses === null || !oynuyor) return;
    ses.playbackRate = hiz;
    ses.play().catch((h: unknown) => {
      if (benim !== sira || !oynuyor) return;
      sus();
      if (h instanceof DOMException && h.name === 'NotAllowedError') engellendi();
    });
  };
  const oku = async () => {
    sus();
    const yol = acik && metin !== null ? adres(metin) : null;
    if (yol === null) return;
    const benim = sira;
    surer = true;
    konum = 0;
    kipirti = performance.now();
    try {
      // Dosya bellekten çalınır: iPhone ve iPad, sunucunun parça parça göndermediği sesi adresinden çalmaz.
      const cevap = await fetch(yol);
      if (!cevap.ok) throw new Error(`HTTP ${String(cevap.status)}`);
      const veri = await cevap.arrayBuffer();
      if (benim !== sira) return;
      blob = URL.createObjectURL(new Blob([veri], { type: 'audio/mpeg' }));
      ses ??= new Audio();
      ses.onended = ses.onerror = () => { surer = false; };
      ses.src = blob;
      ses.defaultPlaybackRate = hiz;
      cal(benim);
    } catch {
      if (benim === sira) surer = false;
    }
  };
  return {
    acikYap(yeni) { if (yeni !== acik) { acik = yeni; void oku(); } },
    cumle(yeni) { metin = yeni; void oku(); },
    akis(yeniOynuyor, yeniHiz) {
      hiz = yeniHiz;
      if (ses !== null) ses.playbackRate = hiz;
      if (yeniOynuyor === oynuyor) return;
      oynuyor = yeniOynuyor;
      kipirti = performance.now();
      if (!surer) return;
      if (oynuyor && blob !== null) cal(sira); else ses?.pause();
    },
    okuyor() {
      if (!surer) return false;
      const simdi = performance.now(), yer = ses?.currentTime ?? 0;
      if (!oynuyor || yer !== konum) { konum = yer; kipirti = simdi; }
      if (simdi - kipirti > TAKILMA_MS) sus();
      return surer;
    },
    birak: sus,
  };
}

export interface Ses { acik: boolean; degistir: () => void; seslendirici: Seslendirici }

// Varsayılan kapalıdır; açan cihazda açık kalır. Tarayıcı izin vermediyse düğme kapalı görünür, dokununca açılır.
export function useSes(): Ses {
  const [tercih, tercihYaz] = useCihazTercihi('gosterim-sesi');
  const [engel, engelYaz] = useState(false);
  const kurulu = useRef<Seslendirici | null>(null);
  const seslendirici = kurulu.current ??= seslendiriciKur(() => { engelYaz(true); });
  const acik = tercih && !engel;
  useEffect(() => { seslendirici.acikYap(acik); }, [seslendirici, acik]);
  useEffect(() => () => { seslendirici.birak(); }, [seslendirici]);
  return { acik, degistir: () => { engelYaz(false); tercihYaz(!acik); }, seslendirici };
}
