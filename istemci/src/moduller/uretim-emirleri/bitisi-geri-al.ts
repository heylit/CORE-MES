import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AdimDurumuCevabi, BitisiGeriAlCevabi, IsEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { useBildirim, type MenuOgesi } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { fasonMu } from './UretimYerleri.tsx';

// 4695: eksik adetle bitirilmiş adım emir sayfasından da yeniden açılır (vardiya değişince iş terminal listesinden kalkar). Adım
// duraklamış döner; devam terminaldedir. Son sözü sunucu söyler (telafi, SmartES, kapsam).
// Son adımıyla biten emir de açılır; kapanışında onay varsa sunucu reddeder.
const ACILIR_EMIR: ReadonlySet<string> = new Set(['planli', 'basladi', 'bitti']);
export function useBitisiGeriAlOgesi(emirId: number): (is: IsEmri, durum: AdimDurumuCevabi | undefined) => MenuOgesi[] {
  const yetkili = ((useOturum().data?.islemler ?? []) as readonly string[]).includes('terminal.uret');
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const komut = useMutation({
    mutationFn: (g: { isEmriId: number; istekKimligi: string }) =>
      api.post<BitisiGeriAlCevabi>(`/adimli-emirler/${String(emirId)}/is-emirleri/${String(g.isEmriId)}/bitisi-geri-al`, undefined, { istekKimligi: g.istekKimligi }),
    onSuccess: (c) => { bildir('tamam', `Adım yeniden açıldı, duraklamış. Terminalden devam edilir.${c.uyari === null ? '' : ` ${c.uyari}`}`); },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Adım yeniden açılamadı.')); },
    onSettled: () => istemci.invalidateQueries({ queryKey: anahtarlar.hepsi }),
  });
  return (is, durum) => {
    const adim = durum?.adimlar.find((a) => a.isEmriId === is.id);
    if (!yetkili || durum === undefined || adim === undefined || !ACILIR_EMIR.has(durum.durum)) return [];
    if (is.durum !== 'tamam' || fasonMu(is) || is.istasyon === null || is.kontrolDisi === true || adim.yapilan >= adim.hedef) return [];
    return [{
      anahtar: 'bitisi-geri-al', simge: 'rotate', baslik: `Bitişi geri al (${String(adim.hedef - adim.yapilan)} eksik)`,
      ...(komut.isPending ? { pasif: true, pasifNedeni: 'Yeniden açılıyor' } : {}),
      sec: () => { komut.mutate({ isEmriId: is.id, istekKimligi: yeniIstekKimligi() }); },
    }];
  };
}
