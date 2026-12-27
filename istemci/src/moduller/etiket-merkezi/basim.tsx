import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { komutBaytlari } from '#paylasilan/etiket-sabitleri.ts';
import type { AzOnceAyrintisi, BasCevabi, Basilmayan, BasilmayanAyrintisi, IndirCevabi, KayitSecimi, YazdirCevabi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { AgHatasi, api, ApiHatasi, hataIletisi, IstekKesildi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import type { OlcuYazicisi } from './cihaz-yazicisi.ts';
import { useCikmadi } from './cikmadi.tsx';
import { baskiyiKur, BaskiSayfalari } from './Yazdir.tsx';
import { eslesmisYazici, usbHatasi, usbyeGonder } from './web-usb.ts';
// Yazdırma sayfasının baskı kuralları: basımı çağıran ekran Etiket Merkezi olmayabilir.
import './etiket-merkezi.css';

// kayit yoksa yazıcı denemesidir (örnek değerli).
export interface Basim { sablonAnahtar: string; adet: number; kayit?: KayitSecimi; yazici: OlcuYazicisi }
export type AzOnceBasilan = AzOnceAyrintisi['azOnce'][number];
export type BasimCevabi =
  | { durum: 'gitti'; baskiId: number; etiketSayisi: number | null; basilmayanlar: Basilmayan[] }
  | { durum: 'gitmedi'; neden: string; basilmayanlar?: Basilmayan[] }
  // Yazıcıya gidip gitmediği bilinmiyor (süre doldu, bağlantı koptu): yeniden deneme aynı istek kimliğiyle gider, ikinci etiket çıkmaz.
  | { durum: 'belirsiz' }
  | { durum: 'sor'; azOnce: AzOnceBasilan[] };

function komutuIndir(c: Pick<IndirCevabi, 'komut' | 'dosyaAdi'>): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([komutBaytlari(c.komut)], { type: 'application/octet-stream' }));
  a.download = c.dosyaAdi;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const azOnceOku = (h: unknown): AzOnceBasilan[] | null => {
  if (!(h instanceof ApiHatasi) || h.govde.kod !== 'ONAY_GEREKLI') return null;
  const a = h.govde.ayrinti as Partial<AzOnceAyrintisi> | undefined;
  return Array.isArray(a?.azOnce) ? a.azOnce : null;
};

// Seçilenlerin hiçbiri basılamadıysa sunucunun saydığı kayıtlar (5346).
export function basilmayanlariOku(h: unknown): Basilmayan[] {
  const b = h instanceof ApiHatasi ? (h.govde.ayrinti as Partial<BasilmayanAyrintisi> | undefined)?.basilmayanlar : undefined;
  return Array.isArray(b) ? b : [];
}

// 4871: Etiket Merkezi'nin tek basım yolu. Dört yazıcı türü aynı cevabı verir; yetki, sınır ve defter her yolda sunucudadır.
// sor: kayıt az önce basıldıysa sunucu basmaz, ekran kişiye sorar.
export function useBasim() {
  const istemci = useQueryClient();
  const { isaretle } = useCikmadi();
  const kimlik = useRef<{ istek: string; deger: string } | null>(null);
  const [basiyor, setBasiyor] = useState(false);
  const [sayfa, setSayfa] = useState<{ baski: YazdirCevabi; a4: boolean } | null>(null);
  useEffect(() => (sayfa === null ? undefined : baskiyiKur(sayfa.baski, sayfa.a4, () => setSayfa(null))), [sayfa]);

  const gonder = async (b: Basim, sor: boolean): Promise<BasimCevabi> => {
    const { yazici: y } = b;
    const yol = `/etiket-merkezi/sablonlar/${encodeURIComponent(b.sablonAnahtar)}/${y.baglanti === 'ag' ? 'bas' : y.baglanti === 'tarayici' ? 'yazdir' : 'indir'}`;
    const govde = { ...(y.baglanti === 'tarayici' ? {} : { yaziciId: y.yaziciId }), adet: b.adet, ...(b.kayit ? { kayit: b.kayit } : {}), ...(y.olcu ? { olcu: y.olcu } : {}), ...(sor ? { azOnceSor: true } : {}) };
    const istek = yol + JSON.stringify(govde);
    if (kimlik.current?.istek !== istek) kimlik.current = { istek, deger: yeniIstekKimligi() };
    const secenek = { istekKimligi: kimlik.current.deger, zamanAsimiMs: 15000 };
    const gitti = (c: { baskiId: number; etiketSayisi?: number | undefined; basilmayanlar?: Basilmayan[] | undefined }): BasimCevabi => ({ durum: 'gitti', baskiId: c.baskiId, etiketSayisi: c.etiketSayisi ?? null, basilmayanlar: c.basilmayanlar ?? [] });
    if (y.baglanti === 'ag') {
      const c = await api.post<BasCevabi>(yol, govde, secenek);
      return c.sonuc === 'hata' ? { durum: 'gitmedi', neden: c.ileti ?? 'Yazıcı hata verdi.' } : gitti(c);
    }
    if (y.baglanti === 'tarayici') { const c = await api.post<YazdirCevabi>(yol, govde, secenek); setSayfa({ baski: c, a4: y.kagit === 'a4' }); return gitti(c); }
    if (y.baglanti === 'dosya') { const c = await api.post<IndirCevabi>(yol, govde, secenek); komutuIndir(c); return gitti(c); }
    // Aygıt önce aranır: bağlı değilse deftere "basıldı" satırı hiç yazılmaz.
    const aygit = await eslesmisYazici();
    if (aygit === null) return { durum: 'gitmedi', neden: 'Bu bilgisayarda eşleşmiş USB yazıcı yok.' };
    const c = await api.post<IndirCevabi>(yol, govde, secenek);
    try { await usbyeGonder(aygit, c.komut); return gitti(c); } catch (h) {
      // Komut USB'ye gidemedi ama defterde basılmış görünür; "Çıkmadı" yazılır ki kayıt Basılacaklar'da kalsın.
      await isaretle(c.baskiId, 'usb-hatasi').catch(() => undefined);
      return { durum: 'gitmedi', neden: usbHatasi(h).message };
    }
  };
  const bas = async (b: Basim, sor: boolean): Promise<BasimCevabi> => {
    setBasiyor(true);
    try {
      const c = await gonder(b, sor).catch((h: unknown): BasimCevabi => {
        if (h instanceof AgHatasi || h instanceof IstekKesildi) return { durum: 'belirsiz' };
        const azOnce = azOnceOku(h);
        return azOnce ? { durum: 'sor', azOnce } : { durum: 'gitmedi', neden: hataIletisi(h, 'Yazıcı hata verdi.'), basilmayanlar: basilmayanlariOku(h) };
      });
      if (c.durum !== 'belirsiz') kimlik.current = null;
      return c;
    } finally {
      setBasiyor(false);
      for (const queryKey of [anahtarlar.baskilar, anahtarlar.bekleyenler, anahtarlar.bul, anahtarlar.secim, anahtarlar.ciktilar]) void istemci.invalidateQueries({ queryKey });
    }
  };
  return { bas, basiyor, sayfalar: sayfa && createPortal(<BaskiSayfalari baski={sayfa.baski} a4={sayfa.a4} />, document.body) };
}
