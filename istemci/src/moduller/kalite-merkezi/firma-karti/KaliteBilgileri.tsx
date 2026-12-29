import './kalite-bilgileri.css';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { KmKaliteBilgisi, KmKaliteBilgisiCevabi, KmKaliteBilgisiGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-td-kalite-bilgisi.ts';
import {
  BilgiListesi, CokSatir, Dugme, DurumKutusu, FormHucre, FormIzgara, FormPenceresi, Girdi, IsaretKutusu, Secim, useBildirim,
} from '../../../ortak/arayuz/index.ts';
import { useAcilisFormu } from '../../../ortak/veri/acilis-kaydi.ts';
import { api } from '../../../ortak/veri/api.ts';
import { useForm } from '../../../ortak/veri/form.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import { tarihMetni, zamanMetni } from '../../../ortak/veri/zaman-metni.ts';
import { SERTS } from '../yeni/sabitler.ts';

// 4524 D3 (karar 1 a): tedarikçinin kalite bilgisi firma kartının "Kalite bilgileri" sekmesidir (eski Kalite Merkezi > Tedarikçiler
// kaydından kopyalandı; o kayıt salt okunur kaldı). Okuma Kalite Merkezi okuyanın; yazma tedarikçi kaydı yetkisiyle (sunucu söyler).
const KRITIKLIK = ['Kritik', 'Önemli', 'Standart'] as const;
const YETKILI = ['Uygulanamaz', 'Evet', 'Hayır'] as const;
export const kaliteBilgisiAnahtari = (firmaId: number) => ['kalite-merkezi', 'firma', firmaId, 'kalite-bilgisi'] as const;

interface FormVerisi {
  kritiklik: string; yetkiliDistributor: string; sertifikaBitisi: string; sonDenetim: string; kaliteIrtibati: string; flowDownNotu: string;
}
const formVerisi = (b: KmKaliteBilgisi | null): FormVerisi => ({
  kritiklik: b?.kritiklik ?? '', yetkiliDistributor: b?.yetkiliDistributor ?? '', sertifikaBitisi: b?.sertifikaBitisi ?? '',
  sonDenetim: b?.sonDenetim ?? '', kaliteIrtibati: b?.kaliteIrtibati ?? '', flowDownNotu: b?.flowDownNotu ?? '',
});
const bosNull = (v: string): string | null => (v.trim() === '' ? null : v.trim());

function DuzenlePenceresi({ firmaId, bilgi, kapat }: { firmaId: number; bilgi: KmKaliteBilgisi | null; kapat: () => void }) {
  // Zarf boş olmaz: bilgi ilk kez girilirken başkası girdiyse de "Kaydı yenile" çıkar.
  const f = useAcilisFormu({ bilgi }, { surumu: (z) => z.bilgi?.surum ?? null });
  return <DuzenleFormu key={f.anahtar} firmaId={firmaId} bilgi={f.kayit.bilgi} yenile={f.yenile} kapat={kapat} />;
}

function DuzenleFormu({ firmaId, bilgi, yenile, kapat }: { firmaId: number; bilgi: KmKaliteBilgisi | null; yenile: (() => void) | undefined; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [sertifikalar, sertifikalarYaz] = useState<string[]>(bilgi?.sertifikalar ?? []);
  const form = useForm<FormVerisi, KmKaliteBilgisiCevabi>({
    ilk: formVerisi(bilgi),
    kaydet: (d) => api.post<KmKaliteBilgisiCevabi>(`/kalite-merkezi/firmalar/${firmaId}/kalite-bilgisi/kaydet`, {
      kritiklik: (KRITIKLIK as readonly string[]).includes(d.kritiklik) ? d.kritiklik as KmKaliteBilgisiGovdesi['kritiklik'] : null,
      yetkiliDistributor: (YETKILI as readonly string[]).includes(d.yetkiliDistributor) ? d.yetkiliDistributor as KmKaliteBilgisiGovdesi['yetkiliDistributor'] : null,
      sertifikalar, sertifikaBitisi: bosNull(d.sertifikaBitisi), sonDenetim: bosNull(d.sonDenetim),
      kaliteIrtibati: bosNull(d.kaliteIrtibati), flowDownNotu: bosNull(d.flowDownNotu), surum: bilgi?.surum ?? null,
    } satisfies KmKaliteBilgisiGovdesi),
    basarili: (cevap) => {
      istemci.setQueryData(kaliteBilgisiAnahtari(firmaId), cevap);
      bildir('tamam', 'Kalite bilgisi kaydedildi.');
      kapat();
    },
    hatada: () => { void istemci.invalidateQueries({ queryKey: kaliteBilgisiAnahtari(firmaId) }); },
    hataIletisi: 'Kalite bilgisi kaydedilemedi.',
  });
  const secenekler = [...new Set([...SERTS, ...sertifikalar])];
  const ilkSert = bilgi?.sertifikalar ?? [];
  const sertDegisti = ilkSert.length !== sertifikalar.length || ilkSert.some((s) => !sertifikalar.includes(s));
  return (
    <FormPenceresi acik kapat={kapat} baslik="Kalite bilgilerini düzenle" form={form} {...(yenile ? { yenile } : {})} {...(sertDegisti ? { kirli: true } : {})}>
      <FormIzgara>
        <FormHucre genislik="yarim"><Secim etiket="Kritiklik" bosSecenek="Seçilmedi" secenekler={KRITIKLIK.map((k) => ({ deger: k, baslik: k }))} {...form.alan('kritiklik')} /></FormHucre>
        <FormHucre genislik="yarim">
          <Secim etiket="Yetkili üretici / distribütör" bosSecenek="Seçilmedi" secenekler={YETKILI.map((k) => ({ deger: k, baslik: k }))}
            ipucu="Elektronik komponentte sahte parça riski için" {...form.alan('yetkiliDistributor')} />
        </FormHucre>
        <FormHucre genislik="tam">
          <fieldset className="km-fk-sertler">
            <legend className="tc-alan-etiket">Sertifikalar</legend>
            {secenekler.map((s) => (
              <IsaretKutusu key={s} etiket={s} checked={sertifikalar.includes(s)}
                onChange={(o) => sertifikalarYaz((eski) => (o.target.checked ? [...eski, s] : eski.filter((x) => x !== s)))} />
            ))}
          </fieldset>
        </FormHucre>
        <FormHucre genislik="yarim"><Girdi etiket="En yakın sertifika bitişi" type="date" {...form.alan('sertifikaBitisi')} /></FormHucre>
        <FormHucre genislik="yarim"><Girdi etiket="Son tedarikçi denetimi" type="date" {...form.alan('sonDenetim')} /></FormHucre>
        <FormHucre genislik="tam"><Girdi etiket="Kalite irtibatı" maxLength={500} {...form.alan('kaliteIrtibati')} /></FormHucre>
        <FormHucre genislik="tam"><CokSatir etiket="Not / şartlar (flow-down)" maxLength={10000} {...form.alan('flowDownNotu')} /></FormHucre>
      </FormIzgara>
    </FormPenceresi>
  );
}

export function KaliteBilgileri({ firmaId }: { firmaId: number }) {
  const [duzenle, duzenleYaz] = useState(false);
  const kayitAcar = useYetki().var('sayfa.kalite-merkezi');
  const q = useQuery({ queryKey: kaliteBilgisiAnahtari(firmaId), queryFn: () => api.get<KmKaliteBilgisiCevabi>(`/kalite-merkezi/firmalar/${firmaId}/kalite-bilgisi`) });
  if (q.isError) return <DurumKutusu durum="hata" hata={q.error} yenile={() => void q.refetch()} />;
  if (!q.data) return <DurumKutusu durum="yukleniyor" />;
  const { bilgi, eskiKayitlar, yazabilir } = q.data;
  return (
    <section className="km-fk" aria-label="Kalite bilgileri">
      <div className="km-fk-ust">
        <p className="km-fk-not">
          {bilgi === null ? 'Bu tedarikçi için kalite bilgisi girilmemiş.' : `Son değişiklik: ${zamanMetni(bilgi.zaman)}${bilgi.kisiAdi ? ` · ${bilgi.kisiAdi}` : ''}${bilgi.kaynak === 'gecis' ? ' (eski Kalite kaydından)' : ''}`}
        </p>
        {yazabilir && <Dugme simge="edit" onClick={() => duzenleYaz(true)}>{bilgi === null ? 'Kalite bilgisi gir' : 'Düzenle'}</Dugme>}
      </div>
      <BilgiListesi satirlar={[
        ['Kritiklik', bilgi?.kritiklik ?? null],
        ['Yetkili üretici / distribütör', bilgi?.yetkiliDistributor ?? null],
        ['Sertifikalar', bilgi && bilgi.sertifikalar.length > 0 ? bilgi.sertifikalar.join(', ') : null],
        ['En yakın sertifika bitişi', bilgi?.sertifikaBitisi ? tarihMetni(bilgi.sertifikaBitisi) : null],
        ['Son tedarikçi denetimi', bilgi?.sonDenetim ? tarihMetni(bilgi.sonDenetim) : null],
        ['Kalite irtibatı', bilgi?.kaliteIrtibati ?? null],
        ['Not / şartlar (flow-down)', bilgi?.flowDownNotu ?? null],
      ]} />
      {eskiKayitlar.length > 0 && (
        <div className="km-fk-kayit">
          <p className="km-fk-not">Skor, risk ve onayların Kalite Merkezi kaydı:{kayitAcar ? '' : ` ${eskiKayitlar.map((k) => k.ad).join(', ')}`}</p>
          {kayitAcar && eskiKayitlar.map((k) => (
            <Link key={k.kimlik} className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={`/kalite-merkezi/tedarikciler?ac=${encodeURIComponent(k.kimlik)}`}>{k.ad}</Link>
          ))}
        </div>
      )}
      {duzenle && <DuzenlePenceresi firmaId={firmaId} bilgi={bilgi} kapat={() => duzenleYaz(false)} />}
    </section>
  );
}
