import { useQueryClient } from '@tanstack/react-query';
import type { HazirlikMaddeleriCevabi, HazirlikMaddesiDegistirGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useKorumaliKomut } from '../../ortak/veri/korumali-komut.ts';
import { anahtarlar } from './anahtarlar.ts';
import { useHazirlikMaddeleri } from './hazirlik-maddeleri.ts';

// 3968 a: Üretim Terminali ayarı "Başlatmadan önce talimat onayı iste" = "Talimat okundu" hazırlık maddesinin açık/kapalısı (varsayılan
// kapalı). Ayrı bir ayar tutulmaz: madde açıkken iş, talimat okunmadan başlamaz ve Üretim Hazırlık'ta onay sütun olarak görünür.
export const TALIMAT_OKUNDU_MADDESI = 'talimat-okundu';
const KOD = TALIMAT_OKUNDU_MADDESI;
export const TALIMAT_ONAYI_ETIKETI = 'Başlatmadan önce talimat onayı iste';

export const TALIMAT_ONAYI_ACIKLAMASI = 'Açıkken operatör "İşi başlat"a basınca talimat tam sayfa açılır; "Okudum, anladım" alınmadan iş başlamaz. '
  + 'Onay iş emri başına bir kezdir, talimat yeni revizyona geçince yeniden sorulur. Varsayılan kapalı.';
export interface TalimatOnayAyari { acik: boolean; yazabilir: boolean; bekliyor: boolean; degistir: (acik: boolean) => void }

// Ayar satırını çağıran ekran çizer (Arkon Ayarlar › Üretim); burada yalnız okuma ve yazma.
export function useTalimatOnayAyari(): TalimatOnayAyari {
  const { bildir } = useBildirim();
  const istemci = useQueryClient();
  const sorgu = useHazirlikMaddeleri();
  const m = sorgu.data?.maddeler.find((x) => x.kod === KOD);
  const yaz = useKorumaliKomut({
    gonder: (acik: boolean, deneme) => {
      if (m === undefined) throw new Error('Madde yok');
      const govde: HazirlikMaddesiDegistirGovdesi = { ad: m.ad, kisa: m.kisa, sira: m.sira, acik, surum: m.surum };
      return api.post<HazirlikMaddeleriCevabi>(`/hazirlik-maddeleri/${KOD}/degistir`, govde, deneme);
    },
    onSuccess: async (c, acik) => {
      istemci.setQueryData(anahtarlar.hazirlikMaddeleri, c);
      bildir('tamam', acik ? 'Talimat onayı açıldı: iş, talimat okunmadan başlamaz.' : 'Talimat onayı kapatıldı.');
      await istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
    },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Ayar kaydedilemedi.')); },
  });
  return { acik: m?.acik ?? false, yazabilir: sorgu.data?.yazabilir === true && m !== undefined, bekliyor: yaz.isPending, degistir: (v) => { yaz.mutate(v); } };
}
