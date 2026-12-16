import { useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { TALEP_STATU_ADLARI } from '#paylasilan/sozlesme/talep-statu-sabitleri.ts';
import { Bant, Dugme, Girdi, Pencere, Tablo, useBildirim, type Sutun } from '../../../ortak/arayuz/index.ts';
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

// 4542 a: onaycı talebi Talepler tablosundan ya da talep sayfasından küçük pencerede onaylar: kalemler, not, Onayla ve Reddet (ret notu
// zorunlu). Karar Onaylar sayfasındakiyle aynı uçtur; dört göz, vekalet ve sürüm sunucudadır.
type Kalem = Talebim['kalemler'][number];
const KALEM_SUTUNLARI: Sutun<Kalem>[] = [
  { anahtar: 'ad', baslik: 'Kalem', hucre: (k) => k.ad },
  { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true, hucre: (k) => `${k.miktar ?? '–'} ${k.birim}` },
];

export function useTalepOnayiPenceresi(): { ac: (t: Talebim) => void; pencere: ReactNode } {
  const qc = useQueryClient();
  const { bildir } = useBildirim();
  const [t, tYaz] = useState<Talebim | null>(null);
  const [not, notYaz] = useState('');
  const [hata, hataYaz] = useState<string | null>(null);
  const karar = useMutation({
    mutationFn: ({ talep, sonuc }: { talep: Talebim; sonuc: 'onay' | 'ret' }) =>
      cagri.post('/satin-alma-talepleri/:id/talep-onayi', { parametre: { id: talep.id }, govde: { sonuc, notlar: not.trim(), surum: talep.surum ?? 0 }, ...SURE }),
    onSuccess: (_c, { talep, sonuc }) => {
      void qc.invalidateQueries({ queryKey: anahtarlar.taleplerimHepsi });
      bildir('tamam', sonuc === 'onay' ? `${talep.no} onaylandı; satın almaya düştü.` : `${talep.no} reddedildi; talep sahibine döndü.`);
      tYaz(null);
    },
    onError: (h) => { hataYaz(hataIletisi(h, 'Karar kaydedilemedi.')); },
  });
  const ver = (sonuc: 'onay' | 'ret') => {
    if (!t) return;
    if (sonuc === 'ret' && !not.trim()) { hataYaz('Ret nedenini Not alanına yazın; talep sahibi görür.'); return; }
    hataYaz(null);
    karar.mutate({ talep: t, sonuc });
  };
  const kalemler = t?.kalemler ?? [];
  const pencere = (
    <Pencere acik={t !== null} kapat={() => tYaz(null)} baslik={t ? `Talebi onayla: ${t.no}` : 'Talebi onayla'}
      alt={<>
        <Dugme onClick={() => tYaz(null)}>Vazgeç</Dugme>
        <Dugme simge="x" disabled={karar.isPending} onClick={() => ver('ret')}>Reddet</Dugme>
        <Dugme tur="birincil" simge="check" yukleniyor={karar.isPending && karar.variables?.sonuc === 'onay'} onClick={() => ver('onay')}>Onayla</Dugme>
      </>}>
      <div className="sa-talep">
        <p className="sa-talep-not">Onaylanınca talep satın almaya düşer ve teklif istenir. Reddedilirse not talep sahibine gider.</p>
        {t && <p><b>{t.baslik}</b>{t.talepEdenAdi ? ` · ${t.talepEdenAdi}` : ''}</p>}
        <Tablo etiket="Talep kalemleri" kip="kayit" sutunlar={KALEM_SUTUNLARI} satirlar={kalemler} satirAnahtari={(k) => k.id ?? k.ad} bosMesaj="Kalem yok." />
        <Girdi etiket="Not (ret için zorunlu)" value={not} maxLength={1000} onChange={(e) => notYaz(e.target.value)} />
        {hata && <p className="sa-talep-hata" role="alert">{hata}</p>}
      </div>
    </Pencere>
  );
  return { ac: (x) => { tYaz(x); notYaz(''); hataYaz(null); }, pencere };
}
