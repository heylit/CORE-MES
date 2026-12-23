import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { KesmeDegeriYazmaCevabi } from '#paylasilan/sozlesme/proses-kesme.ts';
import { useBildirim } from '../../ortak/arayuz/index.ts';
import { api, ApiHatasi, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { ayniMi, KESME_SUTUNLARI, satirGovdesi, satirHatalari, type KesmeHatalari, type KesmeSatiri, type KesmeSutunu } from './kesme-degeri.ts';

interface Taslak {
  satir: KesmeSatiri;
  // Değer değişince yenilenir: aynı kimlikle başka gövde gönderilmez, aynı satır yeniden denenince ikinci kez yazılmaz.
  istekKimligi: string;
  ret: { ileti: string; sutun: KesmeSutunu | null } | null;
  gonderiliyor: boolean;
}

export interface TaslakDurumu { satir: KesmeSatiri; hatalar: KesmeHatalari; ret: string | null; gonderiliyor: boolean }

// Hücrede yazılan satırlar (4409). Eksik ya da yanlış satır taslak kalır; bütün hücreler geçerli olunca kaydedilir. Aynı satırın
// kayıtları sırayla gider: ilk kayıt sürerken yazılan hücre, onun döndürdüğü sürümle ardından kaydedilir.
export function useKesmeTaslaklari() {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const guncel = useRef<ReadonlyMap<string, Taslak>>(new Map());
  const [taslaklar, taslaklarYaz] = useState(guncel.current);
  // Yeni satır kaydedilince numarası değişse de anahtarı kalır; yoksa o sırada açık olan hücre kapanır ve yazılan kaybolur.
  const kayitAnahtari = useRef(new Map<number, string>());

  const koy = (anahtar: string, t: Taslak | null) => {
    const m = new Map(guncel.current);
    if (t === null) m.delete(anahtar); else m.set(anahtar, t);
    guncel.current = m;
    taslaklarYaz(m);
  };

  const gonder = async (anahtar: string): Promise<void> => {
    const t = guncel.current.get(anahtar);
    if (t === undefined || t.gonderiliyor || Object.keys(satirHatalari(t.satir)).length > 0) return;
    const { satir } = t;
    koy(anahtar, { ...t, ret: null, gonderiliyor: true });
    let ret: Taslak['ret'] = null;
    let kayit = satir.kayit;
    try {
      const cevap = await tekrarKorumaliGonder((d) => {
        const secenek = { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) };
        return satir.kayit === null
          ? api.post<KesmeDegeriYazmaCevabi>('/proses/kesme-degerleri/ekle', satirGovdesi(satir), secenek)
          : api.post<KesmeDegeriYazmaCevabi>(`/proses/kesme-degerleri/${String(satir.kayit.id)}/kaydet`,
            { ...satirGovdesi(satir), surum: satir.kayit.surum, aktif: satir.aktif }, secenek);
      }, { istekKimligi: t.istekKimligi });
      kayit = { id: cevap.id, surum: cevap.surum };
      kayitAnahtari.current.set(cevap.id, anahtar);
    } catch (e) {
      const alan = e instanceof ApiHatasi ? e.govde.alan : undefined;
      ret = { ileti: hataIletisi(e, 'Kesme değeri kaydedilemedi.'), sutun: KESME_SUTUNLARI.find((s) => s.anahtar === alan)?.anahtar ?? null };
    }
    // Reddedilen satırda da liste tazelenir: başkası değiştirdiyse Vazgeç güncel satırı gösterir.
    await istemci.invalidateQueries({ queryKey: anahtarlar.kesmeDegerleri() });
    const son = guncel.current.get(anahtar);
    if (son === undefined) return;
    const degisti = son.satir !== satir;
    if (ret === null) bildirim.bildir('tamam', 'Kaydedildi.');
    else if (!degisti) bildirim.bildir('hata', ret.ileti);
    if (ret === null && !degisti) { koy(anahtar, null); return; }
    koy(anahtar, { ...son, satir: degisti ? { ...son.satir, kayit } : son.satir, ret: degisti ? null : ret, gonderiliyor: false });
    if (degisti) await gonder(anahtar);
  };

  return {
    anahtarOku: (id: number): string => kayitAnahtari.current.get(id) ?? String(id),
    yeniler: [...taslaklar.values()].flatMap((t) => (t.satir.kayit === null ? [t.satir] : [])),
    oku: (anahtar: string): TaslakDurumu | null => {
      const t = taslaklar.get(anahtar);
      if (t === undefined) return null;
      const hatalar = { ...(t.ret?.sutun ? { [t.ret.sutun]: t.ret.ileti } : {}), ...satirHatalari(t.satir) };
      return { satir: t.satir, hatalar, ret: t.ret !== null && t.ret.sutun === null ? t.ret.ileti : null, gonderiliyor: t.gonderiliyor };
    },
    yaz: (satir: KesmeSatiri, kayitli: KesmeSatiri | null) => {
      const onceki = guncel.current.get(satir.anahtar);
      // Yanlış yazılan hücre eski değerine döndüyse kaydedilecek bir şey kalmamıştır.
      if (kayitli !== null && onceki?.gonderiliyor !== true && ayniMi(satir, kayitli)) { koy(satir.anahtar, null); return; }
      koy(satir.anahtar, { satir, istekKimligi: yeniIstekKimligi(), ret: null, gonderiliyor: onceki?.gonderiliyor ?? false });
      void gonder(satir.anahtar);
    },
    yenidenGonder: (anahtar: string) => { void gonder(anahtar); },
    vazgec: (anahtar: string) => { koy(anahtar, null); },
  };
}
