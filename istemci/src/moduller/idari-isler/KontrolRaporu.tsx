import { useState } from 'react';
import type { Kontrol } from '#paylasilan/sozlesme/idari-isler.ts';
import { Dugme, Girdi, Pencere, useBildirim } from '../../ortak/arayuz/index.ts';
import { DosyaHatasi, dosyaYukle } from '../../ortak/veri/dosya-aktarimi.ts';
import { tarihMetni } from './gorunum.ts';
import { useKontrolKomutu, yazmaIletisi } from './yazma.ts';

const TURLER: readonly string[] = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
const AZAMI_BAYT = 20 * 1024 * 1024;

// Sunucu da reddeder; seçilen dosya yüklenmeden önce burada elenir.
export const raporReddi = (d: { type: string; size: number } | null): string | null => {
  if (d === null) return null;
  if (!TURLER.includes(d.type)) return 'Yalnız PDF ya da resim (JPEG, PNG, WEBP) eklenir.';
  return d.size > AZAMI_BAYT ? 'Dosya en çok 20 MB olabilir.' : null;
};

export const raporAdresi = (kontrolId: number, kayitId: number, ozet: string): string =>
  `/api/idari-isler/kontroller/${kontrolId}/kayitlar/${kayitId}/raporlar/${ozet}/dosya`;

// Rapor önce dosya ucuna yüklenir; dönen gövde kayıt ya da rapor komutuyla gider.
export async function raporYukle(d: File): Promise<{ ozet: string; dosyaAdi: string }> {
  return { ozet: await dosyaYukle(new Uint8Array(await d.arrayBuffer()), () => {}), dosyaAdi: d.name.slice(-120) };
}

export const raporIletisi = (h: unknown, varsayilan: string): string => (h instanceof DosyaHatasi ? h.message : yazmaIletisi(h, varsayilan));

export function RaporGirdisi({ rapor, sec, ipucu, zorunlu = false }: { rapor: File | null; sec: (d: File | null) => void; ipucu: string; zorunlu?: boolean }) {
  const red = raporReddi(rapor);
  return (
    <Girdi etiket={zorunlu ? 'Rapor' : 'Rapor (sonradan da eklenir)'} type="file" accept={TURLER.join(',')} required={zorunlu} ipucu={ipucu}
      onChange={(o) => sec(o.target.files?.[0] ?? null)} {...(red === null ? {} : { hata: red })} />
  );
}

export interface RaporsuzKayit { kayitId: number; belgeNo: string | null; yapilma: string; tamamlar: boolean }

// Kayda sonradan rapor eklenir (IDR-36); bekleyen kaydı tamamlayan rapor sonraki tarihi işler.
export function RaporPenceresi({ kontrol, kayit, kapat, yeniKayit }: { kontrol: Kontrol; kayit: RaporsuzKayit; kapat: () => void; yeniKayit?: () => void }) {
  const komut = useKontrolKomutu();
  const { bildir } = useBildirim();
  const [rapor, raporYaz] = useState<File | null>(null);
  const [hata, hataYaz] = useState<string | null>(null);
  const [bekliyor, bekliyorYaz] = useState(false);
  const gonder = async (d: File) => {
    bekliyorYaz(true);
    hataYaz(null);
    try {
      const { kontrol: yeni } = await komut(kontrol, `kayitlar/${kayit.kayitId}/rapor-ekle`, await raporYukle(d));
      bildir('tamam', kayit.tamamlar ? `${kontrol.ad} tamamlandı; sonraki tarih ${tarihMetni(yeni.sonrakiTarih)}.` : 'Rapor eklendi.');
      kapat();
    } catch (h) {
      hataYaz(raporIletisi(h, 'Rapor eklenemedi'));
    } finally {
      bekliyorYaz(false);
    }
  };
  return (
    <Pencere acik kapat={kapat} baslik={`Rapor ekle: ${kontrol.ad}`}
      alt={(
        <span className="tc-ii-dugmeler">
          <Dugme onClick={kapat}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="upload" disabled={rapor === null || raporReddi(rapor) !== null} yukleniyor={bekliyor}
            onClick={() => { if (rapor) void gonder(rapor); }}>Ekle</Dugme>
        </span>
      )}
    >
      <div className="tc-ii-yigin">
        <p className="tc-ii-soluk">
          {tarihMetni(kayit.yapilma)} kontrolü{kayit.belgeNo !== null && <> · {kayit.belgeNo}</>}.
          {kayit.tamamlar && ' Rapor eklenince kontrol tamamlanır ve sonraki tarih ilerler.'}
        </p>
        <RaporGirdisi rapor={rapor} sec={raporYaz} ipucu="PDF ya da resim, en çok 20 MB." zorunlu />
        {hata !== null && <p className="tc-ii-hata" role="alert">{hata}</p>}
        {yeniKayit && <span><Dugme disabled={bekliyor} onClick={yeniKayit}>Yeni kontrol kaydı</Dugme></span>}
      </div>
    </Pencere>
  );
}
