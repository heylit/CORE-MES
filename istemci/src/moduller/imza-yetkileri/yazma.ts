import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { isHatalari } from '#paylasilan/imza-yetkisi-denetim.ts';
import type { ImzaBelgesiGovdesi, ImzaIsEkleCevabi, ImzaIsi, ImzaRevizyonu, ImzaTaslakCevabi } from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { api } from '../../ortak/veri/api.ts';
import { isYazimi, type IsYazimi } from './is-formu.ts';

export type TaslakAnahtari = Pick<ImzaTaslakCevabi, 'taslakId' | 'surum'>;
export type Belge = Omit<ImzaBelgesiGovdesi, 'taslakId' | 'surum'>;
export const anahtarOku = (t: ImzaRevizyonu): TaslakAnahtari => ({ taslakId: t.id, surum: t.surum });
export const belgeOku = (t: ImzaRevizyonu): Belge => ({ belgeNo: t.belgeNo, belgeAdi: t.belgeAdi, belgeSahibi: t.belgeSahibi, kurallar: t.kurallar });

// Komutun sonucu ne olursa olsun ekran sunucudaki hali yeniden okur; reddedilen yazmada da başkasının değişikliği görünür.
export function useImzaYazma() {
  const istemci = useQueryClient();
  return async <T,>(yol: string, govde?: unknown): Promise<T> => {
    try {
      return await api.post<T>(`/imza-yetkileri${yol}`, govde);
    } finally {
      await istemci.invalidateQueries({ queryKey: ['imza-yetkileri'] });
    }
  };
}

type TersAdim =
  | { tur: 'guncelle'; id: number; is: IsYazimi }
  | { tur: 'sil'; id: number }
  | { tur: 'ekle'; id: number; is: IsYazimi; oncekiIsId: number | null }
  | { tur: 'belge'; belge: Belge };

const EN_COK_ADIM = 30;

// Taslağın bu ekranda yapılan değişiklikleri; geri alma, işlemin tersini yeni komut olarak gönderir.
export function useTaslakYazma(taslak: ImzaRevizyonu) {
  const yaz = useImzaYazma();
  const [adimlar, adimlarYaz] = useState<readonly TersAdim[]>([]);
  // Limitleri eksik şablon işi sunucuda kaydedilemez; öyle bir hale dönülemeyeceği için ondan önceki adımlar da bırakılır.
  const ekle = (a: TersAdim) => { adimlarYaz((s) => ('is' in a && isHatalari(a.is).length > 0 ? [] : [...s.slice(1 - EN_COK_ADIM), a])); };
  return {
    geriAlinabilir: adimlar.length > 0,
    isEkle: async (anahtar: TaslakAnahtari, is: IsYazimi) => {
      const c = await yaz<ImzaIsEkleCevabi>('/taslak/isler', { ...anahtar, is });
      ekle({ tur: 'sil', id: c.isId });
    },
    isGuncelle: async (anahtar: TaslakAnahtari, eski: ImzaIsi, is: IsYazimi) => {
      await yaz(`/taslak/isler/${String(eski.id)}/guncelle`, { ...anahtar, is });
      ekle({ tur: 'guncelle', id: eski.id, is: isYazimi(eski) });
    },
    isSil: async (anahtar: TaslakAnahtari, eski: ImzaIsi) => {
      await yaz(`/taslak/isler/${String(eski.id)}/sil`, anahtar);
      ekle({ tur: 'ekle', id: eski.id, is: isYazimi(eski), oncekiIsId: eski.oncekiIsId });
    },
    belgeYaz: async (anahtar: TaslakAnahtari, belge: Belge) => {
      const eski = belgeOku(taslak);
      await yaz('/taslak/belge', { ...anahtar, ...belge });
      ekle({ tur: 'belge', belge: eski });
    },
    geriAl: async () => {
      const a = adimlar.at(-1);
      if (a === undefined) return;
      const anahtar = anahtarOku(taslak);
      let yeniKimlik: number | null = null;
      try {
        if (a.tur === 'sil') await yaz(`/taslak/isler/${String(a.id)}/sil`, anahtar);
        else if (a.tur === 'guncelle') await yaz(`/taslak/isler/${String(a.id)}/guncelle`, { ...anahtar, is: a.is });
        else if (a.tur === 'belge') await yaz('/taslak/belge', { ...anahtar, ...a.belge });
        else yeniKimlik = (await yaz<ImzaIsEkleCevabi>('/taslak/isler', { ...anahtar, is: a.is, oncekiIsId: a.oncekiIsId })).isId;
      } catch (hata) {
        // Başkası araya girdi: elde kalan adımlar artık bu taslağın tersi değildir.
        adimlarYaz([]);
        throw hata;
      }
      // Yeniden eklenen iş yeni kimlik alır; ondan önceki adımlar o kimliği kullanır.
      adimlarYaz((s) => s.slice(0, -1).map((x) => ('id' in x && a.tur === 'ekle' && x.id === a.id && yeniKimlik !== null ? { ...x, id: yeniKimlik } : x)));
    },
  };
}
