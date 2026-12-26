import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { onayAyariCevabi } from '#paylasilan/sozlesme/finans.ts';
import type { z } from 'zod';
import { Dugme, DurumKutusu, Girdi, Kart } from '../../../../ortak/arayuz/index.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { useForm } from '../../../../ortak/veri/form.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';
import { tarihSaatMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { komutGonder } from '../veri.ts';
import { esikDenetimi, esikGovdesi, esikMetni, type EsikDegerleri } from './onay-esigi.ts';

// 3972 a: ikinci kişi onayının eşikleri. Boş eşik o işlem türünde onay istemez. Kaydet yalnız finans.onay-ayar'da
// (yönetici); Ayarlar'ı açan herkes eşikleri okur. Asıl denetim uçtadır.
export const ONAY_AYARI_ANAHTARI = ['finans', 'onay-ayari'] as const;
type OnayAyari = z.output<typeof onayAyariCevabi>['ayar'];
export const onayAyariOku = () => api.get<{ ayar: OnayAyari }>('/finans/onay-ayari');

export function OnayEsikleriSekmesi() {
  const q = useQuery({ queryKey: ONAY_AYARI_ANAHTARI, queryFn: onayAyariOku });
  if (q.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (q.isError) return <DurumKutusu durum="hata" hata={q.error} mesaj="Onay eşikleri alınamadı." yenile={() => { void q.refetch(); }} />;
  return <EsikFormu key={q.data.ayar.surum} ayar={q.data.ayar} />;
}

const ALANLAR: readonly [keyof EsikDegerleri, string, string][] = [
  ['esikOdeme', 'Ödeme eşiği (TL)', 'Bu tutar ve üstündeki ödeme, peşin belge ve verilen çek.'],
  ['esikIptal', 'İptal eşiği (TL)', 'Bu tutar ve üstündeki kaydın, ödemenin ya da çekin iptali.'],
  ['esikEsitleme', 'Bakiye eşitleme eşiği (TL)', 'Kasa ya da bankada bu tutar ve üstündeki fark.'],
];

function EsikFormu({ ayar }: { ayar: OnayAyari }) {
  const yazabilir = useYetki().var('finans.onay-ayar');
  const istemci = useQueryClient();
  const form = useForm<EsikDegerleri, unknown>({
    ilk: { esikOdeme: esikMetni(ayar.esikOdeme), esikIptal: esikMetni(ayar.esikIptal), esikEsitleme: esikMetni(ayar.esikEsitleme) },
    dogrula: esikDenetimi,
    kaydet: async (d) => {
      const cevap = await komutGonder({ uc: 'POST /finans/onay-ayari', govde: esikGovdesi(d, ayar.surum), tekrar: true, basari: '' });
      void istemci.invalidateQueries({ queryKey: ONAY_AYARI_ANAHTARI });
      return cevap;
    },
    hataIletisi: 'Onay eşikleri kaydedilemedi.',
  });
  return (
    <Kart baslik="Onay eşikleri" simge="clipboard-check"
      baslikEki={<span className="tc-fa-soluk">Eşiği aşan işlem ikinci kişinin (müdür) onayıyla kaydedilir. Boş bırakılan türde onay istenmez.</span>}>
      <form className="tc-fa-esik" onSubmit={form.gonder} aria-label="Onay eşikleri" noValidate>
        {ALANLAR.map(([ad, etiket, ipucu]) => (
          <Girdi key={ad} etiket={etiket} ipucu={ipucu} inputMode="decimal" placeholder="Onay istenmez" readOnly={!yazabilir} maxLength={19} {...form.alan(ad)} />
        ))}
        {form.genelHata && <DurumKutusu durum="hata" mesaj={form.genelHata} />}
        <div className="tc-fa-esik-alt">
          <span className="tc-fa-soluk">
            {ayar.guncelleme ? `Son değişiklik: ${ayar.guncelleyenAdi ?? 'bilinmiyor'}, ${tarihSaatMetni(ayar.guncelleme)}` : 'Eşik henüz girilmedi.'}
          </span>
          {yazabilir
            ? <Dugme type="submit" tur="birincil" simge="check" yukleniyor={form.gonderiliyor} tamam={form.kaydedildi}>Kaydet</Dugme>
            : <span className="tc-fa-soluk">Eşikleri yalnız yönetici değiştirir.</span>}
        </div>
      </form>
    </Kart>
  );
}
