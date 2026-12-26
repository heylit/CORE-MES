import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  OdemeSecenegi, OdemeSecenegiEkleGovdesi, OdemeSecenegiGuncelleGovdesi, OdemeSecenegiTuru, OdemeSecenekleriCevabi,
} from '#paylasilan/sozlesme/siparisler.ts';
import { Dugme, DurumKutusu, Girdi, IsaretKutusu, Kart, Rozet, Tablo, kayitIziSutunu, useBildirim, useListeKipi, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import './siparis-birimleri.css';

// 4341: ödeme çeşitleri ve yöntemleri Sistem Ayarları > Siparişler'de; teklif ve sipariş formundaki seçici bu listeden gelir.
// Silme yok: kullanılmış seçenek pasife alınır, kayıtlı metinler değişmez. Yazma ucu ayarlar.yaz ister.
type Form = { kip: 'yeni'; tur: OdemeSecenegiTuru } | { kip: 'duzenle'; kayit: OdemeSecenegi };

const TUR_ADI: Record<OdemeSecenegiTuru, { tekil: string; ornek: string }> = {
  cesit: { tekil: 'ödeme çeşidi', ornek: 'Örnek: Fatura tarihinden itibaren' },
  yontem: { tekil: 'ödeme yöntemi', ornek: 'Örnek: Senet' },
};

function SecenekFormu({ form, bitti }: { form: Form; bitti: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const duzenle = form.kip === 'duzenle' ? form.kayit : null;
  const tur = form.kip === 'duzenle' ? form.kayit.tur : form.tur;
  const [ad, setAd] = useState(duzenle?.ad ?? '');
  const [vadeli, setVadeli] = useState(duzenle?.vadeli ?? false);
  const [aktif, setAktif] = useState(duzenle?.aktif ?? true);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const f = formRef.current;
    f?.closest('.tc-kart')?.scrollIntoView?.({ block: 'nearest' });
    f?.querySelector('input')?.focus({ preventScroll: true });
  }, []);
  const kaydet = useMutation({
    mutationFn: () => (duzenle
      ? api.post<OdemeSecenekleriCevabi>(`/siparisler/odeme-secenekleri/${String(duzenle.id)}/guncelle`, { ad: ad.trim(), vadeli, aktif, surum: duzenle.surum } satisfies OdemeSecenegiGuncelleGovdesi)
      : api.post<OdemeSecenekleriCevabi>('/siparisler/odeme-secenekleri/ekle', { tur, ad: ad.trim(), vadeli } satisfies OdemeSecenegiEkleGovdesi)),
    onSuccess: (cevap) => {
      istemci.setQueryData(anahtarlar.odemeSecenekleri, cevap);
      bildir('tamam', `${ad.trim()} kaydedildi.`);
      bitti();
    },
    onError: (hata) => { bildir('hata', hataIletisi(hata, 'Ödeme seçeneği kaydedilemedi.')); },
    onSettled: () => istemci.invalidateQueries({ queryKey: anahtarlar.odemeSecenekleri }),
  });
  const hazir = ad.trim() !== '';
  const gonder = (olay: FormEvent) => { olay.preventDefault(); if (hazir) kaydet.mutate(); };
  const onizleme = tur === 'cesit' && ad.trim() !== '' ? (vadeli ? `${ad.trim()} 30 gün vadeli` : ad.trim()) : null;
  return (
    <Kart baslik={duzenle ? `Düzenle: ${duzenle.ad}` : `Yeni ${TUR_ADI[tur].tekil}`} simge={duzenle ? 'edit' : 'plus'}>
      <form ref={formRef} className="tc-sb-form" onSubmit={gonder}>
        <Girdi
          etiket="Ad" value={ad} maxLength={60} required disabled={kaydet.isPending} placeholder={TUR_ADI[tur].ornek}
          ipucu={onizleme === null ? 'Teklif ve siparişte bu ad seçilir.' : `Formda: ${onizleme}`}
          onChange={(olay) => { setAd(olay.target.value); }}
        />
        {tur === 'cesit' && (
          <IsaretKutusu etiket="Vadeli (seçince süre ve gün/ay sorulur)" checked={vadeli} disabled={kaydet.isPending} onChange={(olay) => { setVadeli(olay.target.checked); }} />
        )}
        {duzenle && <IsaretKutusu etiket="Aktif (formda seçilebilir)" checked={aktif} disabled={kaydet.isPending} onChange={(olay) => { setAktif(olay.target.checked); }} />}
        {duzenle && <p className="tc-ayar-aciklama">Ad değişirse daha önce kaydedilmiş teklif ve siparişlerin metni değişmez.</p>}
        <div className="tc-sb-dugmeler">
          <Dugme onClick={bitti} disabled={kaydet.isPending}>Vazgeç</Dugme>
          <Dugme type="submit" tur="birincil" simge="check" disabled={!hazir} yukleniyor={kaydet.isPending}>Kaydet</Dugme>
        </div>
      </form>
    </Kart>
  );
}

export function OdemeSecenekleri() {
  const sorgu = useQuery({ queryKey: anahtarlar.odemeSecenekleri, queryFn: () => api.get<OdemeSecenekleriCevabi>('/siparisler/odeme-secenekleri') });
  const [form, setForm] = useState<Form | null>(null);
  const kip = useListeKipi();
  const durum = (s: OdemeSecenegi) => (s.aktif ? <Rozet ton="tamam">Aktif</Rozet> : <Rozet ton="pasif">Pasif</Rozet>);
  const duzenleDugmesi = (s: OdemeSecenegi) => <Dugme simge="edit" aria-label={`${s.ad} düzenle`} onClick={() => { setForm({ kip: 'duzenle', kayit: s }); }}>Düzenle</Dugme>;
  const cesitSutunlari: readonly Sutun<OdemeSecenegi>[] = [
    { anahtar: 'ad', baslik: 'Çeşit', hucre: (s) => <b>{s.ad}</b> },
    { anahtar: 'vade', baslik: 'Vade', hucre: (s) => (s.vadeli ? 'Süre sorulur' : '—') },
    { anahtar: 'durum', baslik: 'Durum', hucre: durum },
    kayitIziSutunu((s) => s.iz),
    { anahtar: 'islem', baslik: 'İşlem', sabit: 'sag', hucre: duzenleDugmesi },
  ];
  const yontemSutunlari: readonly Sutun<OdemeSecenegi>[] = [
    { anahtar: 'ad', baslik: 'Yöntem', hucre: (s) => <b>{s.ad}</b> },
    { anahtar: 'durum', baslik: 'Durum', hucre: durum },
    kayitIziSutunu((s) => s.iz),
    { anahtar: 'islem', baslik: 'İşlem', sabit: 'sag', hucre: duzenleDugmesi },
  ];
  const liste = (tur: OdemeSecenegiTuru) => (sorgu.data?.secenekler ?? []).filter((s) => s.tur === tur);
  const icerik = (tur: OdemeSecenegiTuru, sutunlar: readonly Sutun<OdemeSecenegi>[], etiket: string) => (
    sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
      : sorgu.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Ödeme seçenekleri alınamadı')} yenile={() => { void sorgu.refetch(); }} />
        : <Tablo etiket={etiket} kip={kip} sutunlar={sutunlar} satirlar={liste(tur)} satirAnahtari={(s) => String(s.id)} bosMesaj="Seçenek yok. Formda yalnız elle yazılır." />
  );
  return (
    <div className="tc-sb">
      <div className="tc-sb-form">
        <Kart baslik="Ödeme çeşitleri" simge="calendar" sag={<Dugme simge="plus" onClick={() => { setForm({ kip: 'yeni', tur: 'cesit' }); }}>Çeşit ekle</Dugme>}>
          <p className="tc-ayar-aciklama">Teklif ve siparişte "Ödeme çeşidi" listesi. Vadeli çeşitte süre girilir; formda "Diğer (elle yazılır)" her zaman vardır.</p>
          {icerik('cesit', cesitSutunlari, 'Ödeme çeşitleri')}
        </Kart>
        <Kart baslik="Ödeme yöntemleri" simge="lira" sag={<Dugme simge="plus" onClick={() => { setForm({ kip: 'yeni', tur: 'yontem' }); }}>Yöntem ekle</Dugme>}>
          <p className="tc-ayar-aciklama">Teklif ve siparişte "Ödeme yöntemi" listesi; seçilen yöntem koşul metninin sonuna eklenir.</p>
          {icerik('yontem', yontemSutunlari, 'Ödeme yöntemleri')}
        </Kart>
      </div>
      {form && <SecenekFormu key={form.kip === 'yeni' ? `yeni-${form.tur}` : form.kayit.id} form={form} bitti={() => { setForm(null); }} />}
    </div>
  );
}
