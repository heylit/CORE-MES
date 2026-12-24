import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { FORM_EKI_AZAMI_BAYT } from '#paylasilan/sozlesme/formlar-sabitleri.ts';
import type { FormEki, FormEkleriCevabi, FormEkiVerisi, KayitCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { DosyaHatasi, dosyaYukle } from '../../ortak/veri/dosya-aktarimi.ts';
import { fotografHazirla, heicMi } from '../../ortak/veri/foto-hazirla.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';

// Doldurulan formun dosyaları (4886 D2b). Dosya önce yüklenir, sonra öğeye bağlanır; ikisinden biri düşerse forma girmez ve satırında
// "eklenmedi" yazar. Durum sayfadadır: taslak kaydedilip form yeniden çizilince süren yükleme kaybolmaz.
export interface Yukleme { kimlik: string; oge: string; dosya: File; oran: number; hata: string | null }
export interface EkIslemleri {
  kayit: KayitCevabi;
  yuklemeler: readonly Yukleme[];
  ekle: (oge: string, enCok: number, dosyalar: readonly File[]) => void;
  yeniden: (y: Yukleme) => void;
  birak: (y: Yukleme) => void;
  kaldir: (oge: string, ozet: string) => Promise<void>;
  geriKoy: (oge: string, ek: FormEki) => Promise<void>;
}
// Form kurarken denemede kayıt yoktur: null.
export const EkBaglami = createContext<EkIslemleri | null>(null);
export const useEkBaglami = () => useContext(EkBaglami);

export const boyMetni = (bayt: number): string =>
  (bayt >= 1024 * 1024 ? `${(bayt / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${String(Math.max(1, Math.round(bayt / 1024)))} KB`);

export const ekYolu = (kayitId: number, oge: string, ozet: string): string => `/formlar/kayitlar/${String(kayitId)}/ekler/${oge}/${ozet}`;

const pdfMi = (d: File) => d.type === 'application/pdf' || (d.type === '' && /\.pdf$/i.test(d.name));
export const resimMi = (d: File) => d.type.startsWith('image/') || heicMi(d);
export const TUR_UYMAZ = 'Yalnız fotoğraf (PNG, JPEG, WEBP) ya da PDF eklenir.';
async function icerik(d: File): Promise<{ veri: Uint8Array; ad: string }> {
  if (resimMi(d)) return fotografHazirla(d);
  if (!pdfMi(d)) throw new DosyaHatasi(TUR_UYMAZ);
  if (d.size > FORM_EKI_AZAMI_BAYT) throw new DosyaHatasi(`Dosya ${boyMetni(d.size)}; en çok ${boyMetni(FORM_EKI_AZAMI_BAYT)} olabilir.`);
  return { veri: new Uint8Array(await d.arrayBuffer()), ad: d.name.slice(-120) };
}

export function useEkler(kayit: KayitCevabi | undefined): EkIslemleri | null {
  const istemci = useQueryClient();
  const [yuklemeler, yuklemelerYaz] = useState<readonly Yukleme[]>([]);
  // Dosyalar sırayla gider: telefonda on fotoğraf birden belleğe açılmaz.
  const kuyruk = useRef<Promise<void>>(Promise.resolve());
  const id = kayit?.id;
  const eklerYaz = useCallback((kayitId: number, c: FormEkleriCevabi) => {
    istemci.setQueryData<KayitCevabi>(anahtarlar.kayit(kayitId), (k) => (k === undefined ? k : { ...k, ekler: c.ekler, ekGecmisi: c.ekGecmisi }));
  }, [istemci]);
  const gonder = useCallback((kayitId: number, y: Yukleme) => {
    const degis = (d: Partial<Yukleme>) => yuklemelerYaz((l) => l.map((x) => (x.kimlik === y.kimlik ? { ...x, ...d } : x)));
    kuyruk.current = kuyruk.current.then(async () => {
      try {
        const { veri, ad } = await icerik(y.dosya);
        const ozet = await dosyaYukle(veri, (oran) => degis({ oran }));
        const govde: FormEkiVerisi = { oge: y.oge, ozet, ad: ad.trim() || 'dosya' };
        // Kimlik satırındır: cevabı kaybolan bağlama yinelenince ikinci dosya olmaz.
        eklerYaz(kayitId, await api.post<FormEkleriCevabi>(`/formlar/kayitlar/${String(kayitId)}/ek-ekle`, govde, { istekKimligi: y.kimlik }));
        yuklemelerYaz((l) => l.filter((x) => x.kimlik !== y.kimlik));
      } catch (h) {
        degis({ hata: h instanceof DosyaHatasi ? h.message : hataIletisi(h, 'Bağlantı kesildi') });
      }
    });
  }, [eklerYaz]);
  return useMemo(() => {
    if (kayit === undefined || id === undefined) return null;
    return {
      kayit, yuklemeler,
      ekle: (oge, enCok, dosyalar) => {
        // Türü uymayan dosya yer tutmaz: yanında seçilen fotoğraf eklenir.
        let bos = enCok - (kayit.ekler[oge]?.length ?? 0) - yuklemeler.filter((y) => y.oge === oge && y.hata === null).length;
        const yeni = dosyalar.map((dosya): Yukleme => {
          const hata = !resimMi(dosya) && !pdfMi(dosya) ? TUR_UYMAZ : bos > 0 ? null : `Bu alana en çok ${String(enCok)} dosya eklenir.`;
          if (hata === null) bos -= 1;
          return { kimlik: yeniIstekKimligi(), oge, dosya, oran: 0, hata };
        });
        yuklemelerYaz((l) => [...l, ...yeni]);
        for (const y of yeni) if (y.hata === null) gonder(id, y);
      },
      yeniden: (y) => {
        yuklemelerYaz((l) => l.map((x) => (x.kimlik === y.kimlik ? { ...x, hata: null, oran: 0 } : x)));
        gonder(id, y);
      },
      birak: (y) => {
        yuklemelerYaz((l) => l.filter((x) => x.kimlik !== y.kimlik));
        // Bağlanıp cevabı kaybolmuş olabilir: kayıttaki dosya ekranda eksik kalıp fark edilmeden onaya gitmesin.
        void istemci.invalidateQueries({ queryKey: anahtarlar.kayit(id) });
      },
      kaldir: async (oge, ozet) => { eklerYaz(id, await api.post<FormEkleriCevabi>(`${ekYolu(id, oge, ozet)}/kaldir`)); },
      // Silinen dosyanın içeriği sunucuda durur; yeniden yüklenmeden bağlanır.
      geriKoy: async (oge, ek) => {
        const govde: FormEkiVerisi = { oge, ozet: ek.ozet, ad: ek.ad };
        eklerYaz(id, await api.post<FormEkleriCevabi>(`/formlar/kayitlar/${String(id)}/ek-ekle`, govde, { istekKimligi: yeniIstekKimligi() }));
      },
    };
  }, [istemci, kayit, id, yuklemeler, gonder, eklerYaz]);
}
