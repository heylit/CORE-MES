import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { KURAL_DELIK_TURLERI, KURAL_KOSULLARI, KURAL_METIN_EN_KISA, KURAL_PARCA_TIPLERI, type KuralKosulu } from '#paylasilan/sozlesme/proses-kural-sabitleri.ts';
import type { OperasyonKurali, OperasyonKuraliYazmaCevabi } from '#paylasilan/sozlesme/proses-kural.ts';
import { ON_ROTA_SERTIFIKALARI } from '#paylasilan/sozlesme/proses-on-rota-sabitleri.ts';
import type { OnRotaSecenekleriCevabi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import { FormPenceresi, Girdi, IsaretKutusu, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useForm, type FormDurumu } from '../../ortak/veri/form.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { SERTIFIKA_ADI } from './on-rota.ts';
import { DELIK_TURU_ADI, degerliMi, ESIK_ETIKETI, ESIK_IPUCU, esikHatasi, esikliMi, KOSUL_ADI, kosulCumlesi, TIP_ADI } from './operasyon-kurali.ts';

export interface KuralDegerleri { sira: string; kosul: KuralKosulu; esik: string; deger: string; operasyonTipiId: string; tanim: string; aktif: boolean }

export function kuralIlk(k: OperasyonKurali | null, sonrakiSira: number): KuralDegerleri {
  if (k === null) return { sira: String(sonrakiSira), kosul: 'tip', esik: '', deger: 'donel', operasyonTipiId: '', tanim: '', aktif: true };
  return {
    sira: String(k.sira), kosul: k.kosul, esik: k.esik === null ? '' : String(k.esik).replace('.', ','), deger: k.deger ?? '',
    operasyonTipiId: String(k.operasyonTipi.id), tanim: k.tanim ?? '', aktif: k.aktif,
  };
}

// Ekranda ondalık virgülle yazılır.
const sayi = (x: string): number => (x.trim() === '' ? Number.NaN : Number(x.trim().replace(',', '.')));

const VARSAYILAN_DEGER: Partial<Record<KuralKosulu, string>> = { tip: 'donel', 'delik-ld': 'kor', sertifika: 'fai', metin: '' };

// Koşul türüne göre yalnız gereken alan görünür (eşik, değer); altta kuralın cümlesi canlı yazılır.
export function KuralAlanlari({ form, s, eskiTip, yeni }: {
  form: FormDurumu<KuralDegerleri>; s: OnRotaSecenekleriCevabi | undefined; eskiTip: OperasyonKurali['operasyonTipi'] | null; yeni: boolean;
}) {
  const d = form.degerler;
  const tipler = (s?.operasyonTipleri ?? []).map((t) => ({ deger: String(t.id), baslik: `${t.kod} · ${t.ad}` }));
  const eskiVar = eskiTip !== null && !eskiTip.aktif && d.operasyonTipiId === String(eskiTip.id);
  const girilen = sayi(d.esik);
  const esik = Number.isNaN(girilen) ? null : girilen;
  return (
    <div className="tc-proses-form-iki">
      <Secim etiket="Koşul" value={d.kosul} onChange={(e) => {
        const k = e.target.value as KuralKosulu;
        form.degistir({ kosul: k, esik: esikliMi(k) && ESIK_ETIKETI[k] === ESIK_ETIKETI[d.kosul] ? d.esik : '', deger: degerliMi(k) ? VARSAYILAN_DEGER[k] ?? '' : '' });
      }} secenekler={KURAL_KOSULLARI.map((k) => ({ deger: k, baslik: KOSUL_ADI[k] }))} />
      {d.kosul === 'tip' && (
        <Secim etiket="Parça tipi" {...form.alan('deger')} secenekler={KURAL_PARCA_TIPLERI.map((k) => ({ deger: k, baslik: TIP_ADI[k] ?? k }))} />
      )}
      {d.kosul === 'delik-ld' && (
        <Secim etiket="Delik türü" {...form.alan('deger')} secenekler={KURAL_DELIK_TURLERI.map((k) => ({ deger: k, baslik: DELIK_TURU_ADI[k] ?? k }))} />
      )}
      {d.kosul === 'sertifika' && (
        <Secim etiket="Sertifika" {...form.alan('deger')} secenekler={ON_ROTA_SERTIFIKALARI.map((k) => ({ deger: k, baslik: SERTIFIKA_ADI[k] }))} />
      )}
      {d.kosul === 'metin' && <Girdi etiket="Aranan kelime" ipucu="Büyük/küçük harf ve Türkçe harf farkı gözetilmez" {...form.alan('deger')} />}
      {esikliMi(d.kosul) && (
        <Girdi etiket={ESIK_ETIKETI[d.kosul] ?? 'Eşik (mm)'} {...(ESIK_IPUCU[d.kosul] === undefined ? {} : { ipucu: ESIK_IPUCU[d.kosul] })}
          inputMode={d.kosul === 'isleme-yonu' ? 'numeric' : 'decimal'} {...form.alan('esik')} />
      )}
      <Secim etiket="Önerilen operasyon tipi" {...form.alan('operasyonTipiId')} bosSecenek="Seçin"
        secenekler={[...tipler, ...(eskiVar ? [{ deger: String(eskiTip.id), baslik: `${eskiTip.kod} · ${eskiTip.ad ?? ''} (kullanımdan kalktı)` }] : [])]} />
      <Girdi etiket="Tanım" ipucu="Boşsa operasyon tipinin adı" {...form.alan('tanim')} />
      <Girdi etiket="Sıra" ipucu="Önerilen operasyonların sırası" inputMode="numeric" {...form.alan('sira')} />
      {/* Yeni kural aktif başlar; pasif yapmak (silmenin yerine) düzenlemededir. */}
      {!yeni && <IsaretKutusu etiket="Aktif (öneri verir)" checked={d.aktif} onChange={(e) => { form.degistir({ aktif: e.target.checked }); }} />}
      <p className="tc-proses-not" aria-live="polite">
        <b>{kosulCumlesi({ kosul: d.kosul, esik, deger: d.deger === '' ? null : d.deger })}</b>
        {' → '}
        {d.operasyonTipiId === '' ? 'operasyon tipi seçin' : (tipler.find((t) => t.deger === d.operasyonTipiId)?.baslik ?? eskiTip?.kod ?? '')}
      </p>
    </div>
  );
}

export function useKuralFormu(kural: OperasyonKurali | null, sonrakiSira: number, kaydedildi: () => void) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [istekKimligi] = useState(yeniIstekKimligi);
  return useForm<KuralDegerleri, OperasyonKuraliYazmaCevabi>({
    ilk: kuralIlk(kural, sonrakiSira),
    hataIletisi: 'Kural kaydedilemedi.',
    dogrula: (d) => {
      const esikIletisi = esikliMi(d.kosul) ? esikHatasi(d.kosul, sayi(d.esik)) : null;
      return {
      ...(d.operasyonTipiId === '' ? { operasyonTipiId: 'Operasyon tipi seçin.' } : {}),
      ...(esikIletisi === null ? {} : { esik: esikIletisi }),
      ...(d.kosul === 'metin' && [...d.deger.trim()].length < KURAL_METIN_EN_KISA ? { deger: `En az ${String(KURAL_METIN_EN_KISA)} harf yazın.` } : {}),
      ...(!/^\d{1,4}$/.test(d.sira.trim()) || Number(d.sira) < 1 ? { sira: '1 ile 9999 arasında bir sıra girin.' } : {}),
      };
    },
    kaydet: async (d) => {
      const govde = {
        sira: Number(d.sira), kosul: d.kosul, esik: esikliMi(d.kosul) ? sayi(d.esik) : null,
        deger: degerliMi(d.kosul) ? d.deger : null, operasyonTipiId: Number(d.operasyonTipiId), tanim: d.tanim,
      };
      const cevap = await tekrarKorumaliGonder((deneme) => {
        const secenek = { istekKimligi: deneme.istekKimligi, zamanAsimiMs: deneme.zamanAsimiMs, ...(deneme.sinyal ? { sinyal: deneme.sinyal } : {}) };
        return kural === null
          ? api.post<OperasyonKuraliYazmaCevabi>('/proses/operasyon-kurallari/ekle', govde, secenek)
          : api.post<OperasyonKuraliYazmaCevabi>(`/proses/operasyon-kurallari/${String(kural.id)}/kaydet`, { ...govde, surum: kural.surum, aktif: d.aktif }, secenek);
      }, { istekKimligi });
      await istemci.invalidateQueries({ queryKey: anahtarlar.operasyonKurallari() });
      return cevap;
    },
    basarili: () => { bildirim.bildir('tamam', 'Kural kaydedildi.'); kaydedildi(); },
  });
}

export function OperasyonKuraliFormu({ kural, sonrakiSira, s, kapat }: {
  kural: OperasyonKurali | null; sonrakiSira: number; s: OnRotaSecenekleriCevabi | undefined; kapat: () => void;
}) {
  const form = useKuralFormu(kural, sonrakiSira, kapat);
  return (
    <FormPenceresi acik kapat={kapat} baslik={kural === null ? 'Yeni operasyon kuralı' : 'Operasyon kuralı'} form={form}>
      <KuralAlanlari form={form} s={s} eskiTip={kural?.operasyonTipi ?? null} yeni={kural === null} />
    </FormPenceresi>
  );
}
