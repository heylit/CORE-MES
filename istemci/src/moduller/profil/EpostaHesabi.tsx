import { useQuery } from '@tanstack/react-query';
import type { PostaHesabimCevabi } from '#paylasilan/sozlesme/bildirim-belge-epostasi.ts';
import { BilgiListesi, DurumKutusu, Kart, Rozet } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { zamanMetni } from './gorunum.ts';

// 4425: kişinin belge e-postası hesabı. Teklif ve sipariş belgeleri kişinin kendi adresinden gider; adres İK'daki iş e-postasıdır,
// parola şifreli saklanır ve geri gösterilmez. Kart yalnız belge gönderebilen kişide (satın almada yazan) görünür; uç da aynı işlemi ister.
export const adresParcali = (a: string) => {
  const i = a.indexOf('@');
  return i < 0 ? a : <>{a.slice(0, i + 1)}<wbr />{a.slice(i + 1)}</>;
};

export function EpostaHesabiKarti() {
  const gonderebilir = useOturum().data?.islemler.includes('satin-alma.yaz') ?? false;
  const hesap = useQuery({
    queryKey: anahtarlar.postaHesabi, queryFn: () => api.get<PostaHesabimCevabi>('/bildirimler/posta-hesabim'), enabled: gonderebilir,
  });
  const h = hesap.data;
  if (!gonderebilir) return null;
  return (
    <div id="eposta-hesabi">
      <Kart baslik="E-posta hesabı" baslikEki={<span className="tc-profil-soluk">Teklif ve sipariş belgeleri sizin adresinizden gider</span>}>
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
          </>
        )}
      </Kart>
    </div>
  );
}
