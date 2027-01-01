// Siparişten fazla sevkin onayı: sunucu onaysız fazlayı yazmadan reddeder ve sayıları döner. Kanca o sayıları gösterir, onaylanırsa
// aynı komutu görülen fazlayla yeniden yollar; arada fazla büyüdüyse sunucu yeniden reddeder ve yeni sayılarla yeniden sorulur.
import { useState, type ReactNode } from 'react';
import type { FazlaSevkOnayi, FazlaSevkSatiri, TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import { AsimOnayi } from '../../ortak/arayuz/index.ts';
import type { AsimSatiri } from '../../ortak/arayuz/index.ts';
import { ApiHatasi } from '../../ortak/veri/api.ts';
import { tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';
import { miktarMetni, sayiMetni } from './bicim.ts';

export function fazlaSevkOku(hata: unknown): FazlaSevkSatiri[] | null {
  if (!(hata instanceof ApiHatasi) || hata.govde.kod !== 'ONAY_GEREKLI') return null;
  const satirlar = (hata.govde.ayrinti as { fazlaSevk?: FazlaSevkSatiri[] } | null | undefined)?.fazlaSevk;
  return Array.isArray(satirlar) && satirlar.length > 0 ? satirlar : null;
}

const asimNotu = (f: FazlaSevkSatiri): string => [
  f.iadeYerine === undefined ? null : `Siparişin üstüne ${miktarMetni(String(f.iadeYerine), f.birim)} iadenin yerine gider; fazlaya girmez.`,
  f.bekleyenIade === undefined ? null : `Bu kalemde ${miktarMetni(String(f.bekleyenIade), f.birim)} iade var; yenisi gönderiliyorsa önce siparişte karar verin.`,
  f.satirdaSayilan > 0 ? `Teslim satırlarındaki ${miktarMetni(String(f.satirdaSayilan), f.birim)} fazla bu sayıya girmez.` : null,
].filter((x) => x !== null).join(' ');
const asimSatiri = (f: FazlaSevkSatiri): AsimSatiri => ({
  anahtar: `${String(f.satirId)}:${String(f.takvimId)}`, ad: `${f.siparisNo} kalem ${String(f.kalemSira)}`,
  ...(f.teslimSira === null ? {} : { alt: `Teslim ${String(f.teslimSira)}/${String(f.teslimSayisi)}` }),
  siparis: f.siparis, onceki: f.onceki, simdiki: f.simdiki, fazla: f.fazla, birim: f.birim,
  ...(asimNotu(f) === '' ? {} : { not: asimNotu(f) }),
});

// Kaydedilmiş onayların iş ayrıntısındaki gösterimi; eskiden yeniye.
export const fazlaOnayiSatirlari = (r: Pick<TumIsSatiri, 'fazlaOnaylari' | 'birim'>): { adet: string; siparis: string; kisi: string; zaman: string; not: string | null }[] =>
  (r.fazlaOnaylari ?? []).map((o) => ({ adet: miktarMetni(o.fazla, r.birim), siparis: sayiMetni(o.siparisAdedi), kisi: o.kisiAd ?? '—', zaman: tarihSaatMetni(o.zaman), not: o.aciklama ?? null }));

interface Soru { satirlar: FazlaSevkSatiri[]; cevapla: (onaylandi: boolean) => void }

// sor: komutu yollar; vazgeçilirse null döner ve hiçbir şey yazılmamıştır, başka hata olduğu gibi yükselir.
export function useFazlaSevkOnayi(vazgecince = 'Vazgeçerseniz hiçbir şey kaydedilmez.'): { sor: <T>(gonder: (fazlaOnayi?: FazlaSevkOnayi) => Promise<T>) => Promise<T | null>; pencere: ReactNode } {
  const [sorular, setSorular] = useState<readonly Soru[]>([]);
  const onayAl = (satirlar: FazlaSevkSatiri[]) => new Promise<boolean>((coz) => {
    const soru: Soru = { satirlar, cevapla: (onaylandi) => { setSorular((l) => l.filter((s) => s !== soru)); coz(onaylandi); } };
    setSorular((l) => [...l, soru]);
  });
  const sor = async <T,>(gonder: (fazlaOnayi?: FazlaSevkOnayi) => Promise<T>): Promise<T | null> => {
    let onay: FazlaSevkOnayi | undefined;
    for (;;) {
      try {
        return await gonder(onay);
      } catch (h) {
        const fazlalar = fazlaSevkOku(h);
        if (fazlalar === null) throw h;
        if (!await onayAl(fazlalar)) return null;
        onay = fazlalar.map((f) => ({ satirId: f.satirId, takvimId: f.takvimId, fazla: f.fazla }));
      }
    }
  };
  const soru = sorular[0];
  const pencere = soru === undefined ? null : (
    <AsimOnayi acik baslik="Siparişten fazla sevk" aciklama={`Bu sevk siparişteki adedi aşıyor. ${vazgecince}`}
      satirlar={soru.satirlar.map(asimSatiri)} onayMetni="Yine de sevk et" onayla={() => soru.cevapla(true)} vazgec={() => soru.cevapla(false)} />
  );
  return { sor, pencere };
}
