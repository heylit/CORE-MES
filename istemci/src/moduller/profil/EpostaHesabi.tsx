import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BELGE_PAROLA_EN_UZUN } from '#paylasilan/sozlesme/belge-eposta-sabitleri.ts';
import type { PostaDenemeCevabi, PostaHesabimCevabi } from '#paylasilan/sozlesme/bildirim-belge-epostasi.ts';
import { BilgiListesi, Dugme, DurumKutusu, Girdi, Kart, OnayPenceresi, Rozet, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { zamanMetni } from './gorunum.ts';

// 4425: kişinin belge e-postası hesabı. Teklif, sipariş ve satış teklifi belgeleri kişinin kendi adresinden gider; adres İK'daki iş e-postasıdır,
// parola şifreli saklanır ve geri gösterilmez. Kart yalnız belge gönderebilen kişide (satın almada ya da satışta yazan; 4519 a) görünür; uç da aynı işlemi ister.
export const adresParcali = (a: string) => {
  const i = a.indexOf('@');
  return i < 0 ? a : <>{a.slice(0, i + 1)}<wbr />{a.slice(i + 1)}</>;
};

export function EpostaHesabiKarti() {
  const islemler = useOturum().data?.islemler;
  const gonderebilir = islemler !== undefined && (islemler.includes('satin-alma.yaz') || islemler.includes('siparisler.yaz'));
  const hesap = useQuery({
    queryKey: anahtarlar.postaHesabi, queryFn: () => api.get<PostaHesabimCevabi>('/bildirimler/posta-hesabim'), enabled: gonderebilir,
  });
  const h = hesap.data;
  if (!gonderebilir) return null;
  return (
    <div id="eposta-hesabi">
      <Kart baslik="E-posta hesabı" baslikEki={<span className="tc-profil-soluk">Teklif, sipariş ve satış teklifi belgeleri sizin adresinizden gider</span>}>
        {hesap.isPending && <DurumKutusu durum="yukleniyor" />}
        {hesap.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(hesap.error, 'E-posta hesabı okunamadı.')} yenile={() => { void hesap.refetch(); }} />}
        {h && (
          <>
            <BilgiListesi satirlar={[
              ['Adres', h.adres === null ? 'İK kaydınızda iş e-postası yok' : adresParcali(h.adres)],
              ['Hesap', h.kayitli ? <Rozet ton="tamam">Kayıtlı</Rozet> : <Rozet ton="pasif" gorunum="cizgi">Kayıtlı değil</Rozet>],
              ['Son deneme', h.sonDeneme === null ? null : `${zamanMetni(h.sonDeneme)}, ${h.sonSonuc === 'gonderildi' ? 'gönderildi' : `gönderilemedi: ${h.sonHata ?? ''}`}`],
            ]} />
            {!h.ozellik.acik && <p className="tc-profil-soluk">{h.ozellik.neden}</p>}
            {h.adres !== null && <HesapEylemleri kayitli={h.kayitli} />}
          </>
        )}
      </Kart>
    </div>
  );
}

// Parola yalnız yazılır: alan kayıttan sonra boşalır, sunucu parolayı hiçbir cevapta döndürmez.
function HesapEylemleri({ kayitli }: { kayitli: boolean }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [form, formYaz] = useState(!kayitli);
  const [parola, parolaYaz] = useState('');
  const [silinsin, silinsinYaz] = useState(false);
  const yaz = (c: PostaHesabimCevabi) => { istemci.setQueryData(anahtarlar.postaHesabi, c); };
  const kaydet = useMutation({
    mutationFn: () => api.post<PostaHesabimCevabi>('/bildirimler/posta-hesabim/kaydet', { parola }),
    onSuccess: (c) => { parolaYaz(''); formYaz(false); yaz(c); bildir('tamam', 'Parola şifreli kaydedildi.'); },
    onError: (e) => { bildir('hata', hataIletisi(e, 'Parola kaydedilemedi.')); },
  });
  const sil = useMutation({
    mutationFn: () => api.post<PostaHesabimCevabi>('/bildirimler/posta-hesabim/sil', {}),
    onSuccess: (c) => { silinsinYaz(false); formYaz(true); yaz(c); bildir('tamam', 'E-posta hesabı silindi.'); },
    onError: (e) => { bildir('hata', hataIletisi(e, 'Hesap silinemedi.')); },
  });
  const dene = useMutation({
    mutationFn: () => api.post<PostaDenemeCevabi>('/bildirimler/posta-hesabim/dene', {}, { kayitDegil: true }),
    onSuccess: (r) => {
      bildir(r.sonuc === 'gonderildi' ? 'tamam' : 'hata', r.sonuc === 'gonderildi' ? 'Deneme postası adresinize gönderildi.' : `Deneme postası gitmedi: ${r.neden ?? ''}`);
      void istemci.invalidateQueries({ queryKey: anahtarlar.postaHesabi });
    },
    onError: (e) => { bildir('hata', hataIletisi(e, 'Deneme postası gönderilemedi.')); },
  });
  if (kayitli && !form) {
    return (
      <div className="tc-profil-eylemler">
        <Dugme simge="mail" yukleniyor={dene.isPending} onClick={() => { dene.mutate(); }}>Deneme postası gönder</Dugme>
        <Dugme simge="lock" onClick={() => { formYaz(true); }}>Parolayı değiştir</Dugme>
        <Dugme simge="trash" tur="tehlike" onClick={() => { silinsinYaz(true); }}>Hesabı sil</Dugme>
        {silinsin && (
          <OnayPenceresi acik baslik="E-posta hesabı silinsin mi?" tehlikeli onayMetni="Sil" yukleniyor={sil.isPending}
            onayla={() => { sil.mutate(); }} vazgec={() => { silinsinYaz(false); }}>
            <p>Kayıtlı parola silinir; belge e-postası göndermek için parolayı yeniden girmeniz gerekir.</p>
          </OnayPenceresi>
        )}
      </div>
    );
  }
  return (
    <form className="tc-profil-eylemler" onSubmit={(e) => { e.preventDefault(); if (parola !== '') kaydet.mutate(); }}>
      <Girdi etiket="E-posta parolası" type="password" autoComplete="new-password" value={parola} maxLength={BELGE_PAROLA_EN_UZUN}
        onChange={(e) => { parolaYaz(e.target.value); }}
        ipucu="Şifreli saklanır, bir daha gösterilmez. Posta hizmetiniz uygulama parolası veriyorsa onu girin." />
      {/* Profil sayfasının birincil düğmesi "Yeni yaz"dır (sayfa başına bir birincil). */}
      <Dugme simge="lock" type="submit" disabled={parola === ''} yukleniyor={kaydet.isPending}>Kaydet</Dugme>
      {kayitli && <Dugme onClick={() => { parolaYaz(''); formYaz(false); }}>Vazgeç</Dugme>}
    </form>
  );
}
