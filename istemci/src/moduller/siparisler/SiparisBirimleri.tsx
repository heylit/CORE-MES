import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SiparisBirimi, SiparisBirimiEkleGovdesi, SiparisBirimiGuncelleGovdesi, SiparisBirimleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { Dugme, DurumKutusu, Girdi, IsaretKutusu, Kart, Rozet, Secim, Simge, Tablo, kayitIziSutunu, useBildirim, useListeKipi, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { miktarMetni, sayiGirdisi } from './gorunum.ts';
import './siparis-birimleri.css';

// 3996 a: Sistem Ayarları > Modül ayarları > Siparişler. Sipariş birimi satış siparişi kaleminde seçilir (örnek "Set (10)" = 10 adet);
// stok, emir, sevk ve Logo kartın birimini (temel) görür. Kalemde kullanılmış birimin katsayısı ve temel birimi değişmez: pasife alınır,
// yenisi açılır. Yazma ucu ayarlar.yaz ister; ekran da yalnız onda görünür.
type Form = { kip: 'yeni' } | { kip: 'duzenle'; kayit: SiparisBirimi };

const karsilik = (b: Pick<SiparisBirimi, 'katsayi' | 'temelBirim'>): string => `1 = ${miktarMetni(b.katsayi)} ${b.temelBirim}`;

function BirimFormu({ form, temelBirimler, bitti }: { form: Form; temelBirimler: readonly string[]; bitti: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const duzenle = form.kip === 'duzenle' ? form.kayit : null;
  const kilitli = duzenle !== null && duzenle.kalemSayisi > 0;
  const [ad, setAd] = useState(duzenle?.ad ?? '');
  const [katsayi, setKatsayi] = useState(duzenle === null ? '' : miktarMetni(duzenle.katsayi));
  const [temelBirim, setTemelBirim] = useState(duzenle?.temelBirim ?? (temelBirimler.includes('adet') ? 'adet' : (temelBirimler[0] ?? '')));
  const [aktif, setAktif] = useState(duzenle?.aktif ?? true);
  // Dar ekranda form listenin altında açılır: görünür olsun diye forma kaydırılır ve ilk alana odaklanılır.
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const f = formRef.current;
    f?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    f?.querySelector('input')?.focus({ preventScroll: true });
  }, []);
  const kaydet = useMutation({
    mutationFn: () => {
      const govde = { ad: ad.trim(), katsayi: sayiGirdisi(katsayi), temelBirim };
      return duzenle
        ? api.post<SiparisBirimleriCevabi>(`/siparisler/siparis-birimleri/${String(duzenle.id)}/guncelle`, { ...govde, aktif, surum: duzenle.surum } satisfies SiparisBirimiGuncelleGovdesi)
        : api.post<SiparisBirimleriCevabi>('/siparisler/siparis-birimleri/ekle', govde satisfies SiparisBirimiEkleGovdesi);
    },
    onSuccess: (cevap) => {
      istemci.setQueryData(anahtarlar.siparisBirimleri, cevap);
      bildir('tamam', `${ad.trim()} kaydedildi.`);
      bitti();
    },
    onError: (hata) => { bildir('hata', hataIletisi(hata, 'Sipariş birimi kaydedilemedi.')); },
    onSettled: () => istemci.invalidateQueries({ queryKey: anahtarlar.siparisBirimleri }),
  });
  const hazir = ad.trim() !== '' && katsayi.trim() !== '' && Number(sayiGirdisi(katsayi)) > 0 && temelBirim !== '';
  const gonder = (olay: FormEvent) => { olay.preventDefault(); if (hazir) kaydet.mutate(); };
  const secenekler = [...new Set([...temelBirimler, ...(duzenle ? [duzenle.temelBirim] : [])])].map((b) => ({ deger: b, baslik: b }));
  return (
    <Kart baslik={duzenle ? `Düzenle: ${duzenle.ad}` : 'Yeni satış birimi'} simge={duzenle ? 'edit' : 'plus'}>
      <form ref={formRef} className="tc-sb-form" onSubmit={gonder}>
        <Girdi
          etiket="Birim adı" value={ad} maxLength={40} required disabled={kaydet.isPending} placeholder="Örnek: Set (10)"
          ipucu="Kalemde ve siparişin kâğıdında bu ad yazılır."
          onChange={(olay) => { setAd(olay.target.value); }}
        />
        <div className="tc-sb-karsilik">
          <Girdi
            etiket="1 birim =" value={katsayi} inputMode="decimal" autoComplete="off" required disabled={kilitli || kaydet.isPending}
            onChange={(olay) => { setKatsayi(olay.target.value); }}
          />
          <Secim
            etiket="Temel birim" value={temelBirim} required disabled={kilitli || kaydet.isPending} secenekler={secenekler}
            onChange={(olay) => { setTemelBirim(olay.target.value); }}
          />
        </div>
        {kilitli && (
          <p className="tc-ayar-aciklama"><Simge ad="lock" boyut="k" />{` ${String(duzenle.kalemSayisi)} kalemde kullanıldı: katsayı ve temel birim değişmez. Farklı katsayı için bunu pasife alıp yeni birim açın.`}</p>
        )}
        {duzenle && <IsaretKutusu etiket="Aktif (kalemde seçilebilir)" checked={aktif} disabled={kaydet.isPending} onChange={(olay) => { setAktif(olay.target.checked); }} />}
        <div className="tc-sb-dugmeler">
          <Dugme onClick={bitti} disabled={kaydet.isPending}>Vazgeç</Dugme>
          <Dugme type="submit" tur="birincil" simge="check" disabled={!hazir} yukleniyor={kaydet.isPending}>Kaydet</Dugme>
        </div>
      </form>
    </Kart>
  );
}

export function SiparisBirimleri() {
  const sorgu = useQuery({ queryKey: anahtarlar.siparisBirimleri, queryFn: () => api.get<SiparisBirimleriCevabi>('/siparisler/siparis-birimleri') });
  const [form, setForm] = useState<Form | null>(null);
  const kip = useListeKipi();
  const sutunlar: readonly Sutun<SiparisBirimi>[] = [
    { anahtar: 'ad', baslik: 'Birim', hucre: (b) => <b>{b.ad}</b> },
    { anahtar: 'karsilik', baslik: 'Karşılığı', kirilmaz: true, hucre: (b) => <span className="tc-sb-esit">{karsilik(b)}</span> },
    { anahtar: 'kullanim', baslik: 'Kullanım', hizala: 'sag', kirilmaz: true, hucre: (b) => `${String(b.kalemSayisi)} kalem` },
    { anahtar: 'durum', baslik: 'Durum', hucre: (b) => (b.aktif ? <Rozet ton="tamam">Aktif</Rozet> : <Rozet ton="pasif">Pasif</Rozet>) },
    kayitIziSutunu((b) => b.iz),
    {
      anahtar: 'islem', baslik: 'İşlem', sabit: 'sag',
      hucre: (b) => <Dugme simge="edit" aria-label={`${b.ad} düzenle`} onClick={() => { setForm({ kip: 'duzenle', kayit: b }); }}>Düzenle</Dugme>,
    },
  ];
  return (
    <div className="tc-sb">
      <Kart baslik="Satış birimleri" simge="box" sag={<Dugme simge="plus" onClick={() => { setForm({ kip: 'yeni' }); }}>Birim ekle</Dugme>}>
        <p className="tc-ayar-aciklama">
          Satış teklifi ve siparişi kaleminde seçilecek birimler. Kalemde miktar ve fiyat bu birimle girilir; stok, üretim emri, sevk ve Logo
          temel birimle (örnek 5 set = 50 adet) çalışır. Birim yalnız temel birimi kartın birimiyle aynı ürünlerde seçilir.
        </p>
        {sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
          : sorgu.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Sipariş birimleri alınamadı')} yenile={() => { void sorgu.refetch(); }} />
            : (
              <Tablo
                etiket="Satış birimleri" kip={kip} sutunlar={sutunlar} satirlar={sorgu.data.birimler} satirAnahtari={(b) => String(b.id)}
                bosMesaj="Satış birimi yok. Kalemler kartın birimiyle girilir."
              />
            )}
      </Kart>
      {form && sorgu.data && (
        <BirimFormu key={form.kip === 'yeni' ? 'yeni' : form.kayit.id} form={form} temelBirimler={sorgu.data.temelBirimler} bitti={() => { setForm(null); }} />
      )}
    </div>
  );
}
