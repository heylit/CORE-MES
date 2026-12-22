import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { AcilisOnarimiCevabi, AcilisOnarimiYazCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { Dugme, DurumKutusu, Kart, OnayPenceresi, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useKorumaliKomut } from '../../ortak/veri/korumali-komut.ts';
import { anahtarlar } from './anahtarlar.ts';
import { YOK, sayiMetni } from './gosterim.ts';

type Satir = AcilisOnarimiCevabi['satirlar'][number];

// Parçanın statüsü ilk girişte açılır; o ana kadar adı yoktur.
const statu = (s: Satir): string => (s.engel !== null ? YOK : s.statuAd ?? `OP ${String(s.oncekiOpNo)} çıktısı`);
const uyarilar = (s: Satir): string[] => (s.engel !== null ? [s.engel] : [
  ...(s.elle > 0 ? [`${sayiMetni(s.elle)} parça elle yazılmış, düşüldü.`] : []),
  ...(s.emirsiz !== null ? [`Emre bağlı olmayan ${s.emirsiz}${s.birim === null ? '' : ` ${s.birim}`} bu statüye elle çevrilmiş; düşülmedi. Aynı parçaysa yazmadan önce geri alın.`] : []),
  ...(s.gidisEksigi > 0 ? [`Fason gidişinin ${sayiMetni(s.gidisEksigi)} parçası stoktan düşmemiş; stoğa yazdıktan sonra gidişi düzeltip yeniden yazın.`] : []),
]);
const sonrasi = (s: Satir): string => (s.sonrakiOpNo === null
  ? `Bekleyen sayımlar bununla yazılmaz: OP ${String(s.opNo)} fasonunun gidişini, dönüşünü ve kalite kabulünü de yazın.`
  : `OP ${String(s.sonrakiOpNo)} sayımları bununla yazılmaz: OP ${String(s.opNo)} fasonunun gidişini, dönüşünü ve kalite kabulünü yazın, parçayı OP ${String(s.sonrakiOpNo)} istasyonuna teslim edin. Sayımlar ondan sonra kendiliğinden yazılır.`);

// 4679: fason önünde açılıştan önce bekleyen parçanın stok girişi yazılmamış eski emirler. Yalnız yönetici görür (sunucu karar verir);
// yazılacak satır yoksa bölüm görünmez.
export function AcilisOnarimi() {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [secili, seciliYaz] = useState<Satir | null>(null);
  const liste = useQuery({ queryKey: [...anahtarlar.kok, 'acilis-onarimi'], queryFn: () => api.get<AcilisOnarimiCevabi>('/smartes/acilis-onarimi') });
  const yaz = useKorumaliKomut<Satir, AcilisOnarimiYazCevabi>({
    gonder: (s, d) => api.post<AcilisOnarimiYazCevabi>('/smartes/acilis-onarimi/yaz', { isEmriId: s.isEmriId, adet: s.adet }, d),
    onSuccess: async (c, s) => {
      seciliYaz(null);
      await istemci.invalidateQueries({ queryKey: anahtarlar.kok });
      bildir('tamam', `${s.emirNo}: ${sayiMetni(c.yazilan)} parça stoğa yazıldı. Sırada OP ${String(s.opNo)} fason gidişi var.`);
    },
    onError: (x) => { seciliYaz(null); bildir('hata', hataIletisi(x, 'Stoğa yazılamadı')); void liste.refetch(); },
  });
  if (liste.isError) {
    return (
      <Kart baslik="Açılış devri onarımı">
        <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Açılış devri onarımı okunamadı')} yenile={() => { void liste.refetch(); }} />
      </Kart>
    );
  }
  if (liste.data === undefined || !liste.data.gorebilir || liste.data.satirlar.length === 0) return null;
  const sutunlar: Sutun<Satir>[] = [
    {
      anahtar: 'emir', baslik: 'Emir', sabit: 'sol', kirilmaz: true, kartTamSatir: true, csv: (s) => s.emirNo,
      hucre: (s) => <Link className="tc-sg-baglanti mono" to={`/uretim-emirleri/${String(s.uretimEmriId)}`}>{s.emirNo}</Link>,
    },
    { anahtar: 'adim', baslik: 'Fason adım', hucre: (s) => `OP ${String(s.opNo)} ${s.ad}` },
    { anahtar: 'adet', baslik: 'Yazılacak', hizala: 'sag', mono: true, hucre: (s) => (s.adet === null ? YOK : sayiMetni(s.adet)) },
    { anahtar: 'statu', baslik: 'Statü', hucre: statu },
    { anahtar: 'konum', baslik: 'Konum', hucre: (s) => s.konumAd ?? YOK },
    {
      anahtar: 'islem', baslik: 'İşlem', kartTamSatir: true, csv: (s) => uyarilar(s).join(' '), hucre: (s) => (
        <span className="tc-gd-islem">
          {s.engel === null && <Dugme simge="box" aria-label={`${s.emirNo} OP ${String(s.opNo)}: stoğa yaz`} onClick={() => { seciliYaz(s); }}>Stoğa yaz</Dugme>}
          {uyarilar(s).map((u) => <span key={u} className="tc-sm-not tc-sg-onarim-not">{u}</span>)}
        </span>
      ),
    },
  ];
  return (
    <Kart baslik="Açılış devri onarımı">
      <div className="tc-smartes">
        <p className="tc-smartes-aciklama">
          Bu emirler CORE’a alınırken fason önünde bekleyen parça stoğa yazılmamış. Stoğa yaz, parçayı bir kez girer; yazılan listeden düşer.
        </p>
        <Tablo etiket="Açılış devri onarımı" kip="uyarlanir" sutunlar={sutunlar} satirlar={liste.data.satirlar} satirAnahtari={(s) => s.isEmriId} />
      </div>
      {secili !== null && (
        <OnayPenceresi acik baslik="Fason önündeki parçayı stoğa yaz" onayMetni="Stoğa yaz" yukleniyor={yaz.isPending} onayla={() => { yaz.mutate(secili); }} vazgec={() => { seciliYaz(null); }}>
          <div className="tc-smartes">
            <p>
              {`${secili.emirNo}: ${sayiMetni(secili.adet)} parça (${secili.miktar ?? YOK}${secili.birim === null ? '' : ` ${secili.birim}`} ${secili.malzemeKod ?? secili.malzemeAd ?? ''}), ${statu(secili)} statüsünde ${secili.konumAd ?? YOK} konumuna girer. OP ${String(secili.oncekiOpNo)} açılışta ${sayiMetni(secili.onculTabani)}, fason sonrası ${sayiMetni(secili.fasonTabani)} parça saymıştı.`}
            </p>
            {uyarilar(secili).map((u) => <p key={u}>{u}</p>)}
            <p>{sonrasi(secili)}</p>
          </div>
        </OnayPenceresi>
      )}
    </Kart>
  );
}
