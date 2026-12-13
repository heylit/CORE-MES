import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { TALEP_STATU_ADLARI } from '#paylasilan/sozlesme/talep-statu-sabitleri.ts';
import { Bant, Dugme, useBildirim } from '../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../ortak/veri/api.ts';
import { DURUM, SURE, anahtarlar, cagri } from './ortak.ts';

// 4416 a: rozet sunucunun hesapladığı statüdür; reddedilen talep sahibindedir (ret notu yalnız sahibine gelir). Statü gelmezse saklanan durumun adı.
export const statuMetni = (t: Pick<Talebim, 'durum' | 'statu' | 'talepOnayiReddi'>): string =>
  (t.durum === 'talep_onayda' && t.talepOnayiReddi ? 'Reddedildi, sahibinde' : t.statu ? TALEP_STATU_ADLARI[t.statu] : DURUM[t.durum].metin);

// 4416 a: onay bekleyen talep salt okunur; reddedilen talebi sahibi düzeltir (Düzenle) ve yeniden onaya gönderir.
export function TalepOnayiBandi({ t }: { t: Talebim }) {
  const qc = useQueryClient();
  const { bildir } = useBildirim();
  const gonder = useMutation({
    mutationFn: () => cagri.post('/satin-alma-talepleri/:id/onaya-gonder', { parametre: { id: t.id }, govde: { surum: t.surum ?? 0 }, ...SURE }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: anahtarlar.taleplerimHepsi }); bildir('tamam', `${t.no} yeniden onaya gönderildi.`); },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Talep onaya gönderilemedi.')); },
  });
  if (t.talepOnayiReddi === null || t.talepOnayiReddi === undefined) {
    return <Bant ton="bilgi" baslik="Onay bekliyor">Talep onaylanınca satın almaya düşer; o zamana kadar teklif istenmez ve talep değişmez.</Bant>;
  }
  return (
    <Bant ton="uyari" baslik="Talep onayında reddedildi"
      eylem={t.surum === undefined ? undefined : <Dugme tur="birincil" simge="next" yukleniyor={gonder.isPending} onClick={() => gonder.mutate()}>Yeniden gönder</Dugme>}>
      Ret notu: {t.talepOnayiReddi}. Düzenleyip yeniden onaya gönderin.
    </Bant>
  );
}
