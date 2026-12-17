import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SARTNAME_EKI_AZAMI_BAYT, SARTNAME_EKI_AZAMI_SAYFA } from '#paylasilan/sozlesme/belge-eposta-sabitleri.ts';
import type { SartnameEkiCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { DurumKutusu, Dugme, Girdi, Kart, useBildirim } from '../../../ortak/arayuz/index.ts';
import { ApiHatasi } from '../../../ortak/veri/api.ts';
import { DosyaHatasi, dosyaYukle } from '../../../ortak/veri/dosya-aktarimi.ts';
import { SURE, cagri } from '../talep/ortak.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../../ortak/veri/istek-kimligi.ts';
import { boyutMetni } from '../ekran/BelgeEpostasiPenceresi.tsx';

// 4441 (referans 2b, "ekli sipariş emri"): kurumun Genel Satınalma Şartnamesi PDF'i. Yüklenince Sipariş Emri PDF'inin (Yazdır / PDF ve
// e-posta eki) arkasına olduğu gibi eklenir; şartnamenin bandı ve dok. no'su dosyanın içindedir. Kaydet beklemez: seçince bağlanır.
const ANAHTAR = ['satin-alma', 'siparis-emri-sartnamesi'] as const;
const YOL = '/satin-alma-siparis-emri-sartnamesi';
const iletisi = (h: unknown) => (h instanceof DosyaHatasi ? h.message : h instanceof ApiHatasi && h.sunucuIletisi ? h.sunucuIletisi : 'Şartname yüklenemedi; yeniden deneyin.');

export function SartnameEki({ metinli = false }: { metinli?: boolean }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const ek = useQuery({ queryKey: ANAHTAR, queryFn: () => cagri.get(YOL, SURE) });
  const [oran, oranYaz] = useState<number | null>(null);
  const [hata, hataYaz] = useState<string | null>(null);
  const yaz = (c: SartnameEkiCevabi) => { istemci.setQueryData(ANAHTAR, c); hataYaz(null); };
  const yukle = useMutation({
    mutationFn: async (d: File) => {
      if (d.size > SARTNAME_EKI_AZAMI_BAYT) throw new DosyaHatasi(`Şartname en çok ${boyutMetni(SARTNAME_EKI_AZAMI_BAYT)} olabilir.`);
      oranYaz(0);
      try {
        const ozet = await dosyaYukle(new Uint8Array(await d.arrayBuffer()), oranYaz);
        return await tekrarKorumaliGonder((deneme) => cagri.post(`${YOL}/bagla`, { govde: { ozet, dosyaAdi: d.name }, ...deneme, ...SURE }), { ...SURE, istekKimligi: yeniIstekKimligi() });
      } finally { oranYaz(null); }
    },
    onSuccess: (c) => { yaz(c); bildir('tamam', 'Şartname Sipariş Emri\'ne eklendi.'); },
    onError: (h) => { hataYaz(iletisi(h)); },
  });
  const kaldir = useMutation({
    mutationFn: (ozet: string) => cagri.post(`${YOL}/:ozet/kaldir`, { parametre: { ozet }, ...SURE }),
    onSuccess: (c) => { yaz(c); bildir('tamam', 'Şartname kaldırıldı; Sipariş Emri tek başına basılır.'); },
    onError: (h) => { hataYaz(iletisi(h)); },
  });
  const dosya = ek.data?.dosya ?? null;
  const mesgul = yukle.isPending || kaldir.isPending;
  return (
    <Kart baslik="Şartname PDF'i" simge="file">
      <div className="sa-ifa-alanlar">
        {metinli && <p className="sa-ifa-not" role="note">Şartname metni yazılı olduğu için Sipariş Emri'nin arkasına şartname formu basılır; buradaki PDF
          kullanılmaz. Metni silerseniz yüklü PDF yeniden eklenir.</p>}
        <p className="sa-ifa-not">Şartname metni boşken yüklenen PDF, Sipariş Emri PDF'inin arkasına olduğu gibi eklenir (Yazdır / PDF ve e-posta eki). Şartnamenin kendi bandı,
          doküman no'su ve sayfa numarası dosyanın içindedir. Tek dosya tutulur; yenisi eskisinin yerine geçer. En çok {String(SARTNAME_EKI_AZAMI_SAYFA)} sayfa.</p>
        {ek.isPending && <DurumKutusu durum="yukleniyor" />}
        {ek.isError && <DurumKutusu durum="hata" mesaj="Şartname bilgisi alınamadı." yenile={() => { void ek.refetch(); }} />}
        {ek.isSuccess && (dosya
          ? (
            <div className="sa-ifa-sartname">
              <a href={`/api${YOL}/${dosya.ozet}/dosya`} target="_blank" rel="noopener">{dosya.ad}</a>
              <span className="sa-ifa-not">{`${String(dosya.sayfa)} sayfa, ${boyutMetni(dosya.boyut)}`}</span>
              <Dugme simge="trash" disabled={mesgul} yukleniyor={kaldir.isPending} onClick={() => { kaldir.mutate(dosya.ozet); }}>Kaldır</Dugme>
            </div>
          )
          : <p className="sa-ifa-not" role="note">{metinli ? 'PDF yüklü değil.' : 'Şartname yüklü değil; Sipariş Emri tek başına basılır.'}</p>)}
        <Girdi etiket={dosya ? 'Yeni şartname PDF\'i seç' : 'Şartname PDF\'i seç'} type="file" accept="application/pdf,.pdf" disabled={mesgul}
          ipucu={oran === null ? undefined : `Yükleniyor: %${String(Math.round(oran * 100))}`}
          onChange={(e) => { const d = e.target.files?.[0]; e.target.value = ''; if (d) yukle.mutate(d); }} />
        {hata && <p className="sa-ifa-hata" role="alert">{hata}</p>}
      </div>
    </Kart>
  );
}
