import { type ReactNode, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BELGE_PAROLA_EN_UZUN, BELGE_TURU_ADLARI, BELGE_YER_TUTUCULARI } from '#paylasilan/sozlesme/belge-eposta-sabitleri.ts';
import type { BelgeSablonlariCevabi, PostaHesapSatiri, PostaHesaplariCevabi } from '#paylasilan/sozlesme/bildirim-belge-epostasi.ts';
import { Dugme, DurumKutusu, Girdi, Kart, OnayPenceresi, Pencere, Rozet, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import type { AyarListesiEki } from './SistemAyarlari.tsx';
import './eposta.css';

// 4425: satın alma belgelerinin (Teklif Talep Formu, Sipariş Emri) e-postası kişinin kendi hesabıyla gider. Bu sekmede özellik anahtarı,
// kişi hesapları (parola hiçbir zaman görünmez) ve belge şablonları (konu, metin, varsayılan CC, sabit ekler) durur.
export const BELGE_ANAHTARI = {
  hesaplar: ['ayarlar', 'eposta', 'belge', 'hesaplar'] as const,
  sablonlar: ['ayarlar', 'eposta', 'belge', 'sablonlar'] as const,
};

export function Adres({ a }: { a: string }) {
  const i = a.indexOf('@');
  return i < 0 ? <>{a}</> : <>{a.slice(0, i + 1)}<wbr />{a.slice(i + 1)}</>;
}
const zaman = (deger: string) => new Date(deger).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });

export function BelgeEpostasi({ ayarlar }: { ayarlar: (ek: AyarListesiEki) => ReactNode }) {
  const istemci = useQueryClient();
  return (
    <div className="tc-belge-eposta">
      {ayarlar({ kaydedilince: () => { void istemci.invalidateQueries({ queryKey: BELGE_ANAHTARI.hesaplar }); } })}
      <Hesaplar />
      <Sablonlar />
    </div>
  );
}

// Yönetici kişi adına parola girer ya da hesabı siler; parola hiçbir zaman gösterilmez ve yönetici o hesapla gönderemez.
function Hesaplar() {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const liste = useQuery({ queryKey: BELGE_ANAHTARI.hesaplar, queryFn: () => api.get<PostaHesaplariCevabi>('/bildirimler/eposta/hesaplar') });
  const [parolaKisi, parolaKisiYaz] = useState<PostaHesapSatiri | null>(null);
  const [silinecek, silinecekYaz] = useState<PostaHesapSatiri | null>(null);
  const sil = useMutation({
    mutationFn: (h: PostaHesapSatiri) => api.post<PostaHesaplariCevabi>(`/bildirimler/eposta/hesaplar/${String(h.kisiId)}/sil`, {}),
    onSuccess: (c, h) => { istemci.setQueryData(BELGE_ANAHTARI.hesaplar, c); silinecekYaz(null); bildir('tamam', `${h.ad} hesabı silindi.`); },
    onError: (e) => { bildir('hata', hataIletisi(e, 'Hesap silinemedi.')); },
  });
  const sutunlar: Sutun<PostaHesapSatiri>[] = [
    { anahtar: 'kisi', baslik: 'Kişi', hucre: (h) => <b>{h.ad}</b> },
    { anahtar: 'adres', baslik: 'Adres', kartta: true, hucre: (h) => (h.adres === null ? 'İK\'da iş e-postası yok' : <Adres a={h.adres} />), csv: (h) => h.adres ?? '' },
    {
      anahtar: 'durum', baslik: 'Hesap', kartta: true, csv: (h) => (h.kayitli ? 'Kayıtlı' : 'Yok'),
      hucre: (h) => (
        <span className="tc-eposta-hesap">
          {h.kayitli ? <Rozet ton={h.sonHata ? 'hata' : 'tamam'}>{h.sonHata ? 'Hata' : 'Kayıtlı'}</Rozet> : <Rozet ton="pasif" gorunum="cizgi">Yok</Rozet>}
          {h.sonHata && <small>{`Son hata: ${h.sonHata}`}</small>}
        </span>
      ),
    },
    { anahtar: 'son', baslik: 'Son gönderim', kartta: true, hucre: (h) => (h.sonGonderim === null ? '–' : zaman(h.sonGonderim)), csv: (h) => h.sonGonderim ?? '' },
    {
      anahtar: 'eylem', baslik: '', sabit: 'sag', csv: false,
      hucre: (h) => h.adres !== null && (
        <span className="tc-eposta-eylemler">
          <Dugme simge="lock" onClick={() => { parolaKisiYaz(h); }}>{h.kayitli ? 'Parolayı değiştir' : 'Parola gir'}</Dugme>
          {h.kayitli && <Dugme simge="trash" aria-label={`${h.ad} hesabını sil`} onClick={() => { silinecekYaz(h); }} />}
        </span>
      ),
    },
  ];
  return (
    <Kart baslik="Hesaplar">
      {liste.isPending && <DurumKutusu durum="yukleniyor" />}
      {liste.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Hesaplar okunamadı.')} yenile={() => { void liste.refetch(); }} />}
      {liste.data && (
        <>
          {!liste.data.ozellik.acik && <p className="tc-ayar-aciklama">{liste.data.ozellik.neden}</p>}
          <Tablo etiket="E-posta hesapları" sutunlar={sutunlar} satirlar={liste.data.hesaplar} satirAnahtari={(h) => String(h.kisiId)} bosMesaj="Satın almada yazan kişi yok." />
        </>
      )}
      {parolaKisi && <ParolaPenceresi kisi={parolaKisi} kapat={() => { parolaKisiYaz(null); }} />}
      {silinecek && (
        <OnayPenceresi acik baslik="E-posta hesabı silinsin mi?" tehlikeli onayMetni="Sil" yukleniyor={sil.isPending}
          onayla={() => { sil.mutate(silinecek); }} vazgec={() => { silinecekYaz(null); }}>
          <p>{`${silinecek.ad} kişisinin kayıtlı parolası silinir; kişi belge e-postası göndermek için parolayı yeniden girer.`}</p>
        </OnayPenceresi>
      )}
    </Kart>
  );
}

function ParolaPenceresi({ kisi, kapat }: { kisi: PostaHesapSatiri; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [parola, parolaYaz] = useState('');
  const kaydet = useMutation({
    mutationFn: () => api.post<PostaHesaplariCevabi>(`/bildirimler/eposta/hesaplar/${String(kisi.kisiId)}/parola`, { parola }),
    onSuccess: (c) => { istemci.setQueryData(BELGE_ANAHTARI.hesaplar, c); bildir('tamam', `${kisi.ad} için parola şifreli kaydedildi.`); kapat(); },
    onError: (e) => { bildir('hata', hataIletisi(e, 'Parola kaydedilemedi.')); },
  });
  const formKimligi = `belge-parola-${String(kisi.kisiId)}`;
  return (
    <Pencere acik kapat={kapat} baslik={`${kisi.ad}: e-posta parolası`} alt={(
      <>
        <Dugme onClick={kapat} disabled={kaydet.isPending}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="lock" type="submit" form={formKimligi} disabled={parola === ''} yukleniyor={kaydet.isPending}>Kaydet</Dugme>
      </>
    )}>
      <form id={formKimligi} onSubmit={(e) => { e.preventDefault(); if (parola !== '') kaydet.mutate(); }}>
        <Girdi etiket="E-posta parolası" type="password" autoComplete="new-password" value={parola} maxLength={BELGE_PAROLA_EN_UZUN}
          onChange={(e) => { parolaYaz(e.target.value); }}
          ipucu={kisi.adres === null ? undefined : `Kullanıcı adı ${kisi.adres}. Şifreli saklanır, bir daha gösterilmez; siz de göremezsiniz.`} />
      </form>
    </Pencere>
  );
}

function Sablonlar() {
  const liste = useQuery({ queryKey: BELGE_ANAHTARI.sablonlar, queryFn: () => api.get<BelgeSablonlariCevabi>('/bildirimler/eposta/belge-sablonlari') });
  return (
    <Kart baslik="Belge şablonları">
      {liste.isPending && <DurumKutusu durum="yukleniyor" />}
      {liste.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Şablonlar okunamadı.')} yenile={() => { void liste.refetch(); }} />}
      {liste.data?.sablonlar.map((s) => (
        <section key={s.tur} className="tc-belge-sablon" aria-label={BELGE_TURU_ADLARI[s.tur]}>
          <h3 className="tc-alici-alt-baslik">{BELGE_TURU_ADLARI[s.tur]}</h3>
          <p><b>{s.konu}</b></p>
          <p className="tc-belge-metin">{s.metin}</p>
        </section>
      ))}
      <p className="tc-ayar-aciklama">{`Kullanılabilen alanlar: ${BELGE_YER_TUTUCULARI.join(', ')}`}</p>
    </Kart>
  );
}
