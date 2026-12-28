import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { SmartesEskiAcikCevabi, SmartesEskiAcikKapatCevabi, SmartesEskiAcikKapatGovdesi } from '#paylasilan/sozlesme/smartes-eski-acik.ts';
import { DurumKutusu, OnayPenceresi, Rozet, Simge, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useKorumaliKomut } from '../../ortak/veri/korumali-komut.ts';
import { anahtarlar } from './anahtarlar.ts';
import { YOK, sayiMetni, zamanMetni } from './gosterim.ts';

type Is = SmartesEskiAcikCevabi['satirlar'][number];

const NEDEN: Record<Is['neden'], string> = { bitti: 'Bitti', iptal: 'İptal', silindi: 'Adım silindi', 'liste-disi': 'Gönderilmiyor' };
const TARIH = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'short' });
const YOKLAMA_MS = 5_000;
// Uzun liste gönderilen emirleri aşağı itmesin: kapalı gelir.
const ACIK_GELEN = 10;
const smartesHali = (s: Is): string => (s.smartesAcik === null ? 'Bilinmiyor' : s.smartesAcik ? 'Açık' : 'Kapalı görünüyor');
const durumMetni = (s: Is): string => (s.durum === 'sirada' ? 'Kapatılıyor' : s.durum === 'olmadi' ? 'Kapatılamadı' : 'Açık kaldı');

const SUTUNLAR: readonly Sutun<Is>[] = [
  { anahtar: 'no', baslik: 'SmartES no', mono: true, kirilmaz: true, sabit: 'sol', kartta: true, kartTamSatir: true, hucre: (s) => s.smartesNo },
  {
    anahtar: 'adim', baslik: 'Üretim emri · adım', kartta: true, kartTamSatir: true, csv: (s) => (s.emirNo === null ? '' : `${s.emirNo} OP ${String(s.opNo)} ${s.ad ?? ''}`), hucre: (s) => (s.emirId === null ? YOK : (
      <span className="tc-gd-yigin">
        <Link className="tc-sg-baglanti" to={`/uretim-emirleri/${String(s.emirId)}`}>{s.emirNo}</Link>
        <span className="tc-sm-not">{`OP ${String(s.opNo)} ${s.ad ?? ''}`}</span>
      </span>
    )),
  },
  { anahtar: 'neden', baslik: 'CORE’da', kartta: true, hucre: (s) => NEDEN[s.neden] },
  { anahtar: 'planli', baslik: 'Planlı başlangıç', kirilmaz: true, kartta: true, hucre: (s) => (s.planli === null ? YOK : TARIH.format(new Date(s.planli))) },
  {
    anahtar: 'smartes', baslik: 'SmartES’te', kartta: true, csv: (s) => `${smartesHali(s)}${s.calisiyor ? ', çalışma sürüyor' : ''}`, hucre: (s) => (
      <span className="tc-gd-yigin"><span>{smartesHali(s)}</span>{s.calisiyor && <Rozet ton="uyari">Çalışma sürüyor</Rozet>}</span>
    ),
  },
  {
    anahtar: 'durum', baslik: 'Durum', kartta: true, kartTamSatir: true, csv: (s) => `${durumMetni(s)} ${s.hata ?? ''}`, hucre: (s) => (
      <span className="tc-gd-deneme">
        <Rozet ton={s.durum === 'sirada' ? 'bilgi' : s.durum === 'olmadi' ? 'hata' : 'uyari'}>{durumMetni(s)}</Rozet>
        {s.hata !== null && <span>{s.hata}</span>}
        {s.sonrakiDeneme !== null && <span className="tc-sm-not">{`Yeniden denenecek: ${zamanMetni(s.sonrakiDeneme)}`}</span>}
      </span>
    ),
  },
];
const secilmezNedeni = (s: Is): string | null => (s.durum === 'sirada' ? 'Kapatılıyor' : null);

// 5424: sürüm kurulurken birikmiş kapanışlar. İş yoksa bölüm çizilmez.
export function EskiAcikIsler({ kapatir }: { kapatir: boolean }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [secilen, secilenYaz] = useState<readonly Is[] | null>(null);
  const [cevrildi, cevrildiYaz] = useState<boolean | null>(null);
  const liste = useQuery({
    queryKey: anahtarlar.eskiAcik, queryFn: () => api.get<SmartesEskiAcikCevabi>('/smartes/eski-acik'),
    refetchInterval: (q) => (q.state.data?.satirlar.some((s) => s.durum === 'sirada') === true ? YOKLAMA_MS : false),
  });
  const kapat = useKorumaliKomut<SmartesEskiAcikKapatGovdesi, SmartesEskiAcikKapatCevabi>({
    gonder: (g, d) => api.post<SmartesEskiAcikKapatCevabi>('/smartes/eski-acik/kapat', g, d),
    onSuccess: (c) => { bildir('tamam', `${sayiMetni(c.istenen)} iş SmartES’te kapatılıyor; kapanan listeden düşer.`); },
    onError: (x) => { bildir('hata', hataIletisi(x, 'Kapatma istenemedi')); },
    onSettled: () => { secilenYaz(null); void istemci.invalidateQueries({ queryKey: anahtarlar.kok }); },
  });
  const v = liste.data;
  const hata = liste.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'SmartES’te açık kalan eski işler okunamadı')} yenile={() => { void liste.refetch(); }} />;
  if (v === undefined) return hata || null;
  if (v.toplam === 0) return null;
  const acik = cevrildi ?? v.toplam <= ACIK_GELEN;
  const calisan = (secilen ?? []).filter((s) => s.calisiyor).length;
  const kapanmamis = (secilen ?? []).filter((s) => s.neden === 'liste-disi').length;
  return (
    <section className="tc-gd-emir" data-sorunlu="">
      <h3 className="tc-gd-baslik">
        <button type="button" className="tc-gd-ac tc-gd-ac-tek" aria-expanded={acik} onClick={() => { cevrildiYaz(!acik); }}>
          <Simge ad={acik ? 'down' : 'chev-right'} boyut="k" />
          <span>{`SmartES’te açık kalan eski işler (${sayiMetni(v.toplam)})`}</span>
        </button>
      </h3>
      {hata}
      {acik && <>
      <p className="tc-smartes-aciklama">
        {`CORE’da kapanmış ya da artık gönderilmeyen bu işler sürüm kurulmadan önce SmartES’te kapatılamamıştı; kendiliğinden kapanmaz. ${kapatir ? 'Kapatmak istediklerinizi seçin.' : 'Kapatmak için üretim emri açma yetkisi gerekir.'} Sonradan biten işler listeye düşmeden kapanır.`}
        {v.calismaOkumasi !== null && ` SmartES bilgisi ${zamanMetni(v.calismaOkumasi)} okumasından.`}
      </p>
      {v.toplam > v.satirlar.length && <p className="tc-smartes-aciklama">{`İlk ${sayiMetni(v.satirlar.length)} iş gösteriliyor; “Tümünü seç” yalnız bunları seçer. Kapananların yerine sıradakiler gelir.`}</p>}
      <Tablo etiket="SmartES’te açık kalan eski işler" sabitSira kip="uyarlanir" sutunlar={SUTUNLAR} satirlar={v.satirlar} satirAnahtari={(s) => s.isEmriId} bosMesaj="İş yok."
        {...(kapatir ? { toplu: {
          buyukSecim: true, tumunuSec: true, secilmez: { neden: secilmezNedeni, bildir: (_s: Is, neden: string) => { bildir('bilgi', neden); } },
          eylemler: [{ anahtar: 'kapat', baslik: 'SmartES’te kapat', simge: 'check' as const, ton: 'birincil' as const, yap: secilenYaz }],
        } } : {})} />
      </>}
      <OnayPenceresi acik={secilen !== null} baslik={`${sayiMetni(secilen?.length ?? 0)} iş SmartES’te kapatılsın mı?`} onayMetni="SmartES’te kapat" yukleniyor={kapat.isPending}
        vazgec={() => { secilenYaz(null); }} onayla={() => { if (secilen !== null) kapat.mutate({ isEmirleri: secilen.map((s) => s.isEmriId) }); }}>
        <p>Biten iş SmartES’te bitti, ötekiler pasif olur; kaydı ve sayımları silinmez.</p>
        {kapanmamis > 0 && <p><strong>{`${sayiMetni(kapanmamis)} iş CORE’da kapanmadı, yalnız gönderilmiyor.`}</strong></p>}
        {calisan > 0 && <p><strong>{`${sayiMetni(calisan)} işte çalışma sürüyor görünüyor.`}</strong> Tezgâhta bitirildiğinden emin değilseniz vazgeçin.</p>}
      </OnayPenceresi>
    </section>
  );
}
