import { useNavigate, useSearchParams } from 'react-router-dom';
import { DurumKutusu, useTelefon } from '../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../ortak/veri/api.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import { useBelgeSecenekleri, useBelgeler, useTasarimListesi, useTelefonProfili } from '../veri.ts';
import { YuklemeTablosu } from './YuklemeTablosu.tsx';

// 5680: dosya yükleme ve seçilen belgeleri toplu düzeltme. Düzeltilecekler adrestedir (?kayit=3,5): sayfa yenilenince seçim kalır.
export function YuklemeSayfasi() {
  const git = useNavigate();
  const yetki = useYetki();
  const telefon = useTelefon();
  const profil = useTelefonProfili();
  const [adres] = useSearchParams();
  const yazar = yetki.var('belge-merkezi.yonetim-yaz') && !profil;
  const formYazar = yetki.var('formlar.sablon-yaz');
  const belgeler = useBelgeler(yazar);
  const secenekler = useBelgeSecenekleri(yazar);
  // Tasarlanan formun kodu da doludur. Form hazırlama yetkisi olmayan yükleyende bunu kaydederken sunucu söyler.
  const formlar = useTasarimListesi(yazar && formYazar);
  if (!yazar) return <DurumKutusu durum="bos" mesaj={profil ? 'Dosya yükleme bilgisayar ve tablettedir.' : 'Dosya yükleme yetkiniz yok.'} />;
  if (telefon) return <DurumKutusu durum="bos" mesaj="Yükleme tablosu bu ekrana sığmaz; bilgisayar ya da tabletten açın." />;
  const hata = belgeler.error ?? secenekler.error ?? formlar.error;
  if (hata !== null) return <DurumKutusu durum="hata" mesaj={hataIletisi(hata, 'Kayıtlar alınamadı')} yenile={() => { void belgeler.refetch(); void secenekler.refetch(); if (formYazar) void formlar.refetch(); }} />;
  if (belgeler.data === undefined || secenekler.data === undefined || (formYazar && formlar.data === undefined)) return <DurumKutusu durum="yukleniyor" mesaj="Kayıtlar yükleniyor" />;
  const secilen = (adres.get('kayit') ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);
  return (
    <YuklemeTablosu key={secilen.join(',')} kayitlar={belgeler.data.belgeler} formKodlari={(formlar.data?.sablonlar ?? []).map((f) => f.kod)} geriCevrilenKodlar={belgeler.data.geriCevrilenKodlar} secenekler={secenekler.data} secilen={secilen}
      bolumAcar={yetki.var('formlar.ayar-yaz')} bitti={() => { void git('/formlar'); }} />
  );
}
