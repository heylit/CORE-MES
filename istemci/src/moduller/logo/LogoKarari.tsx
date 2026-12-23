import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Islem } from '#paylasilan/islemler.ts';
import type { LogoAynaAlCevabi, LogoOtomatikAlmaTuru } from '#paylasilan/sozlesme/logo.ts';
import type { LogoBagAdaylariCevabi, LogoBekleyenBelge, LogoSiparisFarki, LogoVarOlanaBaglaCevabi, SiparisinLogoEksigiCevabi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { Bant, DurumKutusu, Dugme, OnayPenceresi, Pencere, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { tarihMetni } from '../../ortak/arayuz/LogoBelgeAramasi.tsx';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../ortak/veri/istek-kimligi.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { AYNA_TURU, aynaMiktarMetni, aynaParaMetni } from './AynaSatiri.tsx';

// 4763 S5: Logo ile CORE ayrışınca kişinin kararı. Sipariş olduktan sonra Logo'da değişen, silinen ya da iptal edilen siparişte uyarı ve
// "Gördüm"; çift sayım şüphesinde "Var olanla bağla" ya da "Yeni sipariş olarak al".

// Sunucunun izinleri (CORE_A_AL_YETKISI): satış siparişini almak fiyatını da görmeyi ister.
const YAZMA: Readonly<Record<LogoOtomatikAlmaTuru, Islem>> = {
  'satis-siparisi': 'siparisler.yaz', 'satis-teklifi': 'siparisler.yaz', 'satin-alma-siparisi': 'satin-alma.yaz', 'satin-alma-talebi': 'satin-alma.yaz',
};
function useIzinler(tur: LogoOtomatikAlmaTuru): { yazar: boolean; alir: boolean } {
  const yetki = useYetki();
  const yazar = yetki.var(YAZMA[tur]);
  return { yazar, alir: yazar && (tur.startsWith('satin-alma') || yetki.var('siparisler.fiyat-oku')) };
}

const FARK_ADI: Readonly<Record<LogoSiparisFarki['alan'], string>> = {
  durum: 'Durum', firma: 'Firma kodu', para: 'Döviz', malzeme: 'Malzeme kodu', miktar: 'Miktar', fiyat: 'Birim fiyat', termin: 'Termin', satir: 'Satır',
};
const SATIR_OLAYI: Readonly<Record<string, string>> = { eklendi: 'Logo\'da eklendi', silindi: 'Logo\'da silindi', iptal: 'Logo\'da iptal edildi' };
function farkDegeri(f: LogoSiparisFarki, d: string | null, paraBirimi: string | null): string {
  if (f.alan === 'satir') return d === null ? '—' : SATIR_OLAYI[d] ?? d;
  if (f.alan === 'durum') return d === 'oneri' ? 'Öneri' : '—';
  // Fiyatı görmeyen kişiye değer gelmez; değiştiğini yine görür.
  if (f.alan === 'fiyat' && f.eski === null && f.yeni === null) return 'Fiyat yetkisi gerekir';
  if (d === null) return f.alan === 'termin' ? 'Termin yok' : '—';
  if (f.alan === 'termin') return tarihMetni(d);
  if (f.alan === 'miktar') return aynaMiktarMetni({ miktar: d, birim: null }) ?? '—';
  return f.alan === 'fiyat' ? aynaParaMetni(d, paraBirimi) : d;
}

export function LogoFarkUyarisi({ tur, siparisId, fark, kapali, tazele }: {
  tur: LogoOtomatikAlmaTuru; siparisId: number; fark: NonNullable<SiparisinLogoEksigiCevabi['fark']>; kapali: boolean; tazele: () => void;
}) {
  const { yazar } = useIzinler(tur);
  const { bildir } = useBildirim();
  const istemci = useQueryClient();
  const goruldu = useMutation({
    mutationFn: () => api.post<SiparisinLogoEksigiCevabi>(`/logo/ayna/${tur}/siparis/${String(siparisId)}/fark-goruldu`, { okuma: fark.okuma }),
    onSuccess: (c) => { istemci.setQueryData(['logo', 'ayna', tur, 'siparis', siparisId], c); bildir('tamam', 'Uyarı kapatıldı; sipariş değişmedi.'); },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Uyarı kapatılamadı')); },
    onSettled: tazele,
  });
  const para = fark.farklar.find((f) => f.alan === 'para');
  const [eskiPara, yeniPara] = para === undefined ? [fark.paraBirimi, fark.paraBirimi] : [para.eski, para.yeni];
  return (
    <section className="tc-ayna-ayrinti" aria-label="Logo'da değişenler">
      <Bant ton={kapali ? 'bilgi' : 'uyari'} rol="note" baslik={`Logo ${fark.logoNo}: sipariş açıldıktan sonra Logo'da değişti`}
        eylem={yazar ? <Dugme simge="check" yukleniyor={goruldu.isPending} onClick={() => { goruldu.mutate(); }}>Gördüm</Dugme> : undefined}>
        {fark.iptal !== null && <p><b>{fark.iptal}</b></p>}
        <p>CORE siparişi kendiliğinden değiştirilmedi.{yazar && ' Gerekeni siparişte siz düzeltin; "Gördüm" yalnız bu uyarıyı kapatır.'}</p>
      </Bant>
      {fark.farklar.length > 0 && (
        <div className="tc-ayna-kaydir">
          <table className="tc-ayna-satirlar">
            <thead><tr><th>Malzeme</th><th>Değişen</th><th>Alındığında</th><th>Logo'da şimdi</th></tr></thead>
            <tbody>{fark.farklar.map((f) => (
              <tr key={`${f.alan}-${String(f.ref)}`}>
                <td data-baslik="Malzeme">{f.kod ?? (f.ref === null ? 'Sipariş' : '—')}</td><td data-baslik="Değişen">{FARK_ADI[f.alan]}</td>
                <td data-baslik="Alındığında">{farkDegeri(f, f.eski, eskiPara)}</td><td data-baslik="Logo'da şimdi"><b>{farkDegeri(f, f.yeni, yeniPara)}</b></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function CiftSayimKarari({ tur, belge, tazele }: { tur: LogoOtomatikAlmaTuru; belge: LogoBekleyenBelge; tazele: () => void }) {
  const { alir } = useIzinler(tur);
  const { bildir } = useBildirim();
  const [soru, soruYaz] = useState<'bagla' | 'yeni' | null>(null);
  const [secilen, secilenYaz] = useState('');
  const yol = `/logo/ayna/${tur}/${String(belge.logoKayitNo)}`;
  const adaylar = useQuery({
    queryKey: ['logo', 'ayna', tur, 'bag-adaylari', belge.logoKayitNo], queryFn: () => api.get<LogoBagAdaylariCevabi>(`${yol}/bag-adaylari`), enabled: soru === 'bagla',
  });
  const bitir = { onSettled: () => { soruYaz(null); tazele(); } };
  const bagla = useMutation({
    mutationFn: (siparisId: number) => tekrarKorumaliGonder((deneme) => api.post<LogoVarOlanaBaglaCevabi>(`${yol}/bagla`, { siparisId }, deneme)),
    onSuccess: (c) => { bildir('tamam', `Logo ${belge.logoNo}, ${c.coreNo} siparişine bağlandı.`); },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Bağlanamadı')); },
    ...bitir,
  });
  const yeni = useMutation({
    mutationFn: () => tekrarKorumaliGonder((deneme) => api.post<LogoAynaAlCevabi>(`${yol}/yeni-siparis`, {}, deneme)),
    onSuccess: (c) => { bildir('tamam', alinanMetni(tur, c)); },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Yeni sipariş olarak alınamadı')); },
    ...bitir,
  });
  if (!alir) return null;
  const firma = AYNA_TURU[tur].firma?.toLocaleLowerCase('tr') ?? 'firma';
  const liste = adaylar.data?.adaylar ?? [];
  return (
    <section className="tc-ayna-firma-eylem" aria-label="Çift sayım kararı">
      <p>Bu Logo belgesi CORE'daki bir siparişle aynı mı? Aynıysa ona bağlayın, değilse yeni sipariş olarak alın.</p>
      <div className="tc-ayna-kalem-eksik">
        <Dugme simge="tag" onClick={() => { secilenYaz(''); soruYaz('bagla'); }}>Var olanla bağla</Dugme>
        <Dugme simge="plus" onClick={() => { soruYaz('yeni'); }}>Yeni sipariş olarak al</Dugme>
      </div>
      <Pencere acik={soru === 'bagla'} kapat={() => { soruYaz(null); }} baslik={`Logo ${belge.logoNo}: var olan siparişe bağla`}
        alt={(
          <>
            <Dugme onClick={() => { soruYaz(null); }}>Vazgeç</Dugme>
            <Dugme tur="birincil" simge="tag" disabled={secilen === ''} yukleniyor={bagla.isPending} onClick={() => { bagla.mutate(Number(secilen)); }}>Bağla</Dugme>
          </>
        )}>
        {adaylar.isPending ? <DurumKutusu durum="yukleniyor" />
          : adaylar.isError ? <DurumKutusu durum="hata" mesaj="Siparişler alınamadı" hata={adaylar.error} yenile={() => { void adaylar.refetch(); }} />
            : liste.length === 0 ? <DurumKutusu durum="bos" mesaj={`Bu ${firma} için Logo kaydı olmayan CORE siparişi yok.`} />
              : (
                <div className="tc-ayna-ayrinti">
                  <Secim etiket="CORE siparişi" bosSecenek="Seçin" value={secilen} onChange={(o) => { secilenYaz(o.target.value); }}
                    secenekler={liste.map((x) => ({ deger: String(x.siparisId), baslik: [x.no, tarihMetni(x.tarih), x.aciklama].filter(Boolean).join(' · ') }))} />
                  <Bant ton="uyari" baslik="Bu bağ geri alınmaz">Sipariş değişmez, yalnız bu Logo belgesinin kaydı olur. Doğru siparişi seçtiğinizden emin olun.</Bant>
                </div>
              )}
      </Pencere>
      <OnayPenceresi acik={soru === 'yeni'} baslik={`Logo ${belge.logoNo}: yeni sipariş olarak al`} onayMetni="Yeni sipariş olarak al" yukleniyor={yeni.isPending}
        vazgec={() => { soruYaz(null); }} onayla={() => { yeni.mutate(); }}>
        CORE'daki siparişten ayrı, yeni bir sipariş açılır. Aynı siparişse iki kez sayılır; o durumda vazgeçip "Var olanla bağla"yı kullanın.
      </OnayPenceresi>
    </section>
  );
}

// "CORE'a al" ve "Yeni sipariş olarak al" cevabı: eksikli belge sipariş olmadan numara alıp bekleyebilir.
export function alinanMetni(tur: LogoOtomatikAlmaTuru, c: LogoAynaAlCevabi): string {
  const { belge } = AYNA_TURU[tur];
  return c.coreId === null ? `${c.coreNo ?? 'Belge'} listeye alındı; eksiği giderilince ${belge} olur.` : `CORE ${belge} açıldı: ${c.coreNo ?? ''}.`;
}
