import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { YazicilarCevabi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import type { OlcuYazicisi, YaziciYolu } from './cihaz-yazicisi.ts';
import { eslesmisYazici, usbDestekli, type UsbAygit } from './web-usb.ts';

// Bu cihazdan basılabilen yollar: ağ yazıcısı (sunucu gönderir), bu bilgisayardaki USB yazıcı (2953 c), komut dosyası ve Windows yazdırma (2904).
export interface Yol { deger: string; tur: YaziciYolu; yaziciId: number | null; ad: string; baslik: string }
export const yolDegeri = (y: Pick<OlcuYazicisi, 'baglanti' | 'yaziciId'>): string => (y.baglanti === 'tarayici' ? 'tarayici' : `${y.baglanti}:${String(y.yaziciId)}`);

export function useYaziciYollari(etkin: boolean) {
  const liste = useQuery({ queryKey: anahtarlar.yazicilar, queryFn: () => api.get<YazicilarCevabi>('/etiket-merkezi/yazicilar'), enabled: etkin });
  const usbAcik = liste.data?.usbBaski === true && usbDestekli();
  const acik = liste.data?.dogrudanBaski.acik ?? false;
  const aktifler = (liste.data?.yazicilar ?? []).filter((y) => y.aktif);
  const yollar: Yol[] = [
    ...aktifler.filter((y) => y.baglanti === 'ag' && acik).map((y) => ({ deger: `ag:${String(y.id)}`, tur: 'ag' as const, yaziciId: y.id, ad: y.ad, baslik: `${y.ad} · ağ` })),
    ...aktifler.filter((y) => y.baglanti === 'dosya').map((y) => (usbAcik
      ? { deger: `usb:${String(y.id)}`, tur: 'usb' as const, yaziciId: y.id, ad: y.ad, baslik: `${y.ad} · USB, bu bilgisayar` }
      : { deger: `dosya:${String(y.id)}`, tur: 'dosya' as const, yaziciId: y.id, ad: y.ad, baslik: `${y.ad} · komut dosyası` })),
    { deger: 'tarayici', tur: 'tarayici', yaziciId: null, ad: 'Bu bilgisayar (Windows)', baslik: 'Bu bilgisayar · Windows yazdırma' },
  ];
  // Ağ yazıcısı tanımlı ama sunucudan doğrudan baskı kapalıysa neden söylenir: yazıcı listede yoktur.
  const agKapali = liste.data !== undefined && !acik && aktifler.some((y) => y.baglanti === 'ag') ? liste.data.dogrudanBaski.neden ?? 'Ağ yazıcısına doğrudan baskı kapalı.' : null;
  return { liste, yollar, agKapali };
}

// USB eşleşmesi tarayıcıdadır; bir kez eşleşen aygıt sonraki açılışta izin sormadan bulunur. undefined: henüz bakılmadı.
export function useUsb(acik: boolean) {
  const [usb, setUsb] = useState<UsbAygit | null | undefined>(undefined);
  useEffect(() => {
    if (!acik) return undefined;
    let gecerli = true;
    void eslesmisYazici().then((a) => { if (gecerli) setUsb(a); }, () => { if (gecerli) setUsb(null); });
    return () => { gecerli = false; };
  }, [acik]);
  return [usb, setUsb] as const;
}
